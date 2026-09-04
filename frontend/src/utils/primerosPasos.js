// "Primeros pasos" — el único tipo de aviso real que existe hoy (los demás,
// en components/NotificacionesModal.jsx, seguían siendo ejemplos). No hace
// falta backend push ni WebSocket para esto: la comunicación que hacía
// falta era del servidor hacia el cliente avisando "ya pasó algo", pero acá
// no pasa nada del lado del servidor que el cliente no pueda simplemente
// PREGUNTAR — perfil, parcelas y proyectos ya se piden por HTTP normal. Cada
// paso se deriva del estado real y desaparece SOLO cuando su condición deja
// de cumplirse: no hay "marcar como visto" ni una tabla de avisos aparte,
// se recalcula siempre desde los datos de verdad.
//
// Mismo patrón pub-sub que utils/catalogos.js / utils/parcelasGuardadas.js.

import { leafOutline, locationOutline, personOutline, personAddOutline } from 'ionicons/icons';
import { apiFetch } from './apiCliente';
import { obtenerParcelasTrazadas, onCambioParcelasTrazadas, recargarParcelasTrazadas } from './parcelasGuardadas';

export const PASOS = [
    {
        id: 'municipio',
        icono: locationOutline,
        titulo: 'Agrega tu municipio',
        // Decía "lo usamos para calcular el clima de tu zona en cada propuesta",
        // y no es cierto: el dimensionamiento saca el clima de las COORDENADAS
        // DE LA PARCELA (ver backend/app/calculos/brain.py, que prefiere lat/lng
        // y solo cae al municipio si no las hay). Vivir en Telchac y trazar una
        // parcela en Sierra Papacal no debe calcular con el clima de Telchac, y
        // no lo hace. Este campo alimenta el panel de clima de Mi Resumen, que
        // es un resumen de TU zona, y eso es lo que dice ahora.
        cuerpo: 'Para mostrarte el clima de tu zona en Mi Resumen. Cada propuesta usa el clima de su propia parcela.',
        ruta: '/perfil',
        completo: ({ perfil }) => Boolean(perfil?.municipio_id),
    },
    {
        id: 'info',
        icono: personOutline,
        titulo: 'Completa tu información',
        cuerpo: 'Teléfono, organización o apellidos. Lo que le falte a tu perfil.',
        ruta: '/perfil',
        completo: ({ perfil }) => Boolean(perfil?.telefono || perfil?.organizacion || perfil?.apellido_paterno),
    },
    {
        id: 'dimensionar',
        icono: leafOutline,
        titulo: 'Dimensiona tu primera parcela',
        cuerpo: 'Traza un mecate en Mis Parcelas y calcula su sistema de riego solar.',
        ruta: '/Parcelas',
        completo: ({ proyectos }) => proyectos.length > 0,
    },
];

/**
 * Pasos para quien entró SIN CUENTA.
 *
 * Antes el invitado no tenía ninguno: `calcular()` devolvía la lista vacía en
 * cuanto no había perfil, así que la campana estaba muda justo para quien más
 * le hace falta una pista de qué hacer. Y no era por falta de nada que decir —
 * al invitado le falta lo más importante de todo.
 *
 * Es un paso solo, a propósito. Al invitado le falta UNA cosa; llenarle la
 * bandeja de tareas que no puede hacer sin cuenta sería ruido, no ayuda.
 *
 * No lleva `completo`: mientras seas invitado está pendiente por definición, y
 * en cuanto dejes de serlo esta lista ya no es la que se usa.
 */
export const PASOS_INVITADO = [
    {
        id: 'crear-cuenta',
        icono: personAddOutline,
        titulo: 'Crea una cuenta y no pierdas tu parcela',
        // El texto de antes decía "puedes ver el mapa y medir, pero lo que
        // marques no se guarda", y eso dejó de ser cierto: un invitado con
        // sesión traza SU parcela, la dimensiona y descarga su propuesta.
        // Lo que no puede es tener más de una ni conservarla, porque su
        // sesión caduca.
        //
        // Y se dice lo importante: al registrarse NO empieza de cero. Su
        // fila de usuario se convierte en la cuenta (ver `adjudicado_en` en
        // auth/models.py), así que la parcela y el cálculo se quedan donde
        // están. Callarlo hacía que crear cuenta pareciera volver a
        // empezar, que es justo lo que frena a alguien con el trabajo ya
        // hecho.
        cuerpo: 'Ya trazaste y calculaste sin cuenta. Al crearla se queda todo '
            + 'lo que hiciste; sin ella, se pierde cuando caduque la sesión.',
        // `accion` en vez de `ruta`: este aviso lleva DIRECTO al formulario de
        // REGISTRO, que es lo que propone. Antes apuntaba a /perfil, y ahí un
        // invitado solo encuentra otro cartel con un botón "Entrar con mi
        // cuenta" — dos pasos de más, y el segundo además para iniciar sesión
        // con una cuenta que por definición todavía no tiene.
        //
        // Es una acción y no un destino porque no hay ruta a la que apuntar:
        // acceso y registro se alternan con estado dentro de App.jsx, no con
        // rutas, ya que sin sesión no hay router montado. Ver
        // utils/accesoInicial.js.
        accion: 'registro',
    },
];

let perfilActual = null;
// Entró sin cuenta. Se guarda aparte de `perfilActual` porque "invitado" y "sin
// sesión" son cosas distintas que antes se confundían en un mismo `null`: el
// primero está usando la app y merece su paso; el segundo ni siquiera ha
// llegado a la pantalla.
let esInvitadoActual = false;
let proyectos = [];
let parcelas = obtenerParcelasTrazadas();
let cargando = true;
const oyentes = new Set();

function calcular() {
    if (esInvitadoActual) return PASOS_INVITADO;
    if (!perfilActual) return [];
    // Los 3 pasos (municipio, info de perfil, dimensionar TU primera
    // parcela) hablan como si la cuenta fuera de un agricultor dueño de
    // parcelas propias — un técnico administra las de otros, así que
    // "dimensiona tu primera parcela" no aplica y el resto suena a onboarding
    // que no le corresponde. Pedido explícito: a un técnico no se le muestra
    // el mensaje de primeros pasos.
    if (perfilActual.rol === 'tecnico') return [];
    return PASOS.filter((p) => !p.completo({ perfil: perfilActual, parcelas, proyectos }));
}

const avisar = () => {
    const pasos = calcular();
    oyentes.forEach((cb) => cb(pasos, cargando));
};

export function onCambioPrimerosPasos(cb) {
    oyentes.add(cb);
    cb(calcular(), cargando);
    return () => oyentes.delete(cb);
}

// Suscripción permanente: este módulo es un singleton de toda la sesión de
// la app, igual que parcelasGuardadas.js — cuando cambian las parcelas
// (trazar una nueva, borrar una), el paso "dimensionar" se recalcula solo.
onCambioParcelasTrazadas((lista) => {
    parcelas = lista;
    avisar();
});

/** Se llama cada vez que cambia la sesión (login, registro, refresco al abrir
 * la app, logout → null) — ver AuthContext.jsx.
 *
 * @param {object|null} perfil      el del usuario con cuenta; `null` si no hay.
 * @param {boolean} [esInvitado]    entró sin cuenta. Es distinto de "sin
 *        sesión": el invitado sí tiene un paso (crear cuenta), y sin este
 *        segundo argumento los dos casos caían en el mismo `null` y se quedaba
 *        sin ninguno.
 */
export async function cargarPrimerosPasos(perfil, esInvitado = false) {
    perfilActual = perfil;
    esInvitadoActual = esInvitado;
    if (!perfil) {
        // Ni invitado ni sin sesión tienen proyectos que consultar: los dos
        // endpoints piden cuenta. Nada de red, y `cargando` se apaga ya — si
        // no, el panel del invitado se quedaría girando para siempre.
        proyectos = [];
        cargando = false;
        avisar();
        return;
    }
    cargando = true;
    avisar();
    try {
        const [, resProyectos] = await Promise.all([
            recargarParcelasTrazadas(),
            apiFetch('/api/calculos/proyectos'),
        ]);
        proyectos = resProyectos.proyectos ?? [];
    } catch {
        proyectos = [];
    }
    cargando = false;
    avisar();
}

/** Re-consulta solo los proyectos (no todo el perfil) — para el momento
 * exacto en que se termina de dimensionar+guardar una parcela
 * (MecateDetalleModal.jsx), sin esperar a que cambie la sesión. */
export async function recargarPrimerosPasos() {
    if (!perfilActual) return;
    try {
        const { proyectos: p } = await apiFetch('/api/calculos/proyectos');
        proyectos = p;
    } catch {
        // sin red: se deja lo que ya había, no se borra un paso completado por error de conexión
    }
    avisar();
}
