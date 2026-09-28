// hubSocket.js — conexión única al hub de avisos en vivo.
//
// Qué llega por aquí: AVISOS, no datos. Un mensaje dice "el panel cambió" o
// "tu reporte 42 está listo"; quien lo escucha vuelve a pedir por HTTP lo que
// necesite. Es el mismo reparto que usa RSBOApp y se mantiene a propósito:
// el endpoint HTTP ya está paginado, autorizado y filtrado por rol, y
// duplicar eso dentro del socket sería mantener dos caminos al mismo dato
// con el segundo peor protegido.
//
// Una sola conexión para toda la app (de ahí el módulo, no un hook): abrir un
// socket por componente multiplicaría las conexiones por pantalla montada, y
// el hub tendría que repartir el mismo aviso N veces al mismo navegador.

// Los suscriptores viven en un Map de tipo → Set de funciones. Set y no array
// para que desuscribirse sea O(1) y para que el mismo callback registrado dos
// veces no se llame dos veces.
import { notificarSesionRevocada } from './apiCliente';

const suscriptores = new Map();

let socket = null;
let reintento = null;
let intentos = 0;
let yaConectoAlgunaVez = false;

// Espera entre reintentos, con techo. Crece para no martillear un backend que
// está caído, pero nunca deja de intentar: si se rindiera, la pestaña quedaría
// abierta y muda hasta que alguien la recargara, sin ninguna señal de que ya
// no se entera de nada.
const ESPERA_BASE_MS = 2000;
const ESPERA_MAX_MS = 30000;

// Evento local que se emite al RECONECTAR (nunca en la primera conexión).
// Durante el corte pudieron perderse avisos, así que quien escucha debe
// revalidar como si le hubieran dicho que todo cambió. Mismo recurso que
// usa RSBOApp al reabrir el socket.
export const RECONECTADO = 'HUB_RECONECTADO';

function repartir(tipo, payload) {
  const oyentes = suscriptores.get(tipo);
  if (!oyentes) return;
  oyentes.forEach((fn) => {
    try {
      fn(payload);
    } catch (err) {
      // Un suscriptor que revienta no puede impedir que los demás se
      // enteren, ni tumbar la conexión.
      console.warn('[hub] suscriptor de', tipo, 'falló:', err);
    }
  });
}

function urlDelHub() {
  const protocolo = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  // Mismo origen SIEMPRE: es lo que hace que la cookie de sesión viaje sola
  // en el handshake (el hub la exige) y que el `Origin` sea uno de los que
  // permite. En desarrollo, Vite reenvía /ws al hub; en producción, Nginx.
  return `${protocolo}//${window.location.host}/ws`;
}

// ── Sin sesión, sin socket ───────────────────────────────────────────────
//
// El hub exige la cookie de sesión y, sin ella, contesta 401 al handshake. El
// navegador no deja ver ese 401 (solo un `onclose` 1006), así que se tomaba
// por una caída de red y se reintentaba para siempre: un "WebSocket connection
// to …/ws failed" cada 2-30 s en la consola, en toda la sesión, con el mapa
// abierto sin haber entrado (log del usuario, 16 fallos y un solo
// `/api/auth/me` 401). Ahora quien sabe si hay sesión (context/AuthContext.jsx)
// lo dice con `hubConSesion`, y hasta entonces `iniciarHub` solo queda
// apuntado.
let conSesion = false;
let pedido = false;

/** Lo llama AuthContext cada vez que cambia la sesión. */
export function hubConSesion(hay) {
  conSesion = Boolean(hay);
  if (!conSesion) { detenerHub(); return; }
  if (pedido) conectar();
}

function conectar() {
  if (socket || typeof window === 'undefined' || !conSesion) return;
  try {
    socket = new WebSocket(urlDelHub());
  } catch {
    programarReintento();
    return;
  }

  socket.onopen = () => {
    intentos = 0;
    if (yaConectoAlgunaVez) repartir(RECONECTADO, {});
    yaConectoAlgunaVez = true;
  };

  socket.onmessage = (evento) => {
    let mensaje;
    try {
      mensaje = JSON.parse(evento.data);
    } catch {
      return; // basura: se ignora, no se cierra la conexión por ello
    }
    if (!mensaje?.tipo || mensaje.tipo === 'BIENVENIDA') return;
    repartir(mensaje.tipo, mensaje.payload || {});
  };

  socket.onclose = (evento) => {
    socket = null;
    // 1008 con este motivo lo manda el HUB cuando cerraron esta sesión desde
    // otro dispositivo (hub/servidor.py::_cerrar_sesiones). Reintentar sería
    // aporrear la puerta con una llave que acaban de cambiar: el handshake
    // rechazaría cada intento. Quien avisa a la app de que se acabó es el
    // 401 de la primera petición HTTP (utils/apiCliente.js), y ese camino
    // ya manda al login.
    if (evento?.code === 1008 && evento?.reason === 'sesion cerrada') {
      clearTimeout(reintento);
      // Y se avisa YA, sin esperar a que la persona pulse algo: el socket
      // se entera antes que nadie de que la sesión se acabó.
      notificarSesionRevocada();
      return;
    }
    programarReintento();
  };

  // onerror siempre viene seguido de onclose; cerrar aquí sería reintentar
  // dos veces por la misma caída.
  socket.onerror = () => {};
}

function programarReintento() {
  clearTimeout(reintento);
  const espera = Math.min(ESPERA_BASE_MS * 2 ** intentos, ESPERA_MAX_MS);
  intentos += 1;
  reintento = setTimeout(conectar, espera);
}

/** Abre la conexión si no está abierta. Idempotente: llamarlo de más no cuesta. */
export function iniciarHub() {
  if (typeof window === 'undefined') return;
  pedido = true;
  conectar();
}

/** Cierra y deja de reintentar. Se usa al cerrar sesión: el socket se
 *  autenticó con la cookie que acaba de dejar de ser válida. */
export function detenerHub() {
  clearTimeout(reintento);
  intentos = 0;
  yaConectoAlgunaVez = false;
  const s = socket;
  socket = null;
  try {
    // 1000 = cierre normal. Sin esto, `onclose` dispararía un reintento con
    // la sesión ya cerrada y el hub devolvería 401 en bucle.
    s?.close(1000, 'sesion cerrada');
  } catch {
    /* el socket ya estaba muerto */
  }
}

/**
 * Escucha un tipo de aviso. Devuelve la función para dejar de escuchar.
 *
 *   useEffect(() => suscribir('PANEL_CAMBIO', recargar), [recargar]);
 *
 * Devolverla directamente permite ese `return` de una línea en un efecto,
 * que es donde se olvida más a menudo limpiar.
 */
export function suscribir(tipo, callback) {
  if (!suscriptores.has(tipo)) suscriptores.set(tipo, new Set());
  suscriptores.get(tipo).add(callback);
  return () => {
    const oyentes = suscriptores.get(tipo);
    if (!oyentes) return;
    oyentes.delete(callback);
    if (oyentes.size === 0) suscriptores.delete(tipo);
  };
}
