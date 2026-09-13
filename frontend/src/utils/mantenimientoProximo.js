// Cuenta atrás del aviso PREVIO al mantenimiento — ver
// components/AvisoMantenimientoProximo.jsx para el porqué del aviso en sí
// (el hub publica `MANTENIMIENTO_PROXIMO` un minuto antes del bloqueo real,
// para dar tiempo a guardar lo que se tenga a medias).
//
// Vivía como estado local de App.jsx, montado a nivel de app y sin ningún
// contenedor de scroll del que colgar — por eso el aviso se pintaba como una
// barra suelta, encima de TODO (incluidos los controles flotantes del
// mapa), en vez de vivir dentro del contenido de cada página como
// AvisoUbicacion. Aquí se mueve a un módulo con el mismo patrón pub-sub que
// ya usan utils/parcelasGuardadas.js y utils/mapaAbierto.js — así
// AppLayout.jsx puede montar el aviso junto a AvisoUbicacion, DENTRO de
// IonContent, sin que App.jsx tenga que pasarle el estado a cada página.
//
// Mismo módulo, otra cosa que resuelve: cuando la cuenta llega a 0, en vez
// de esperar a que la próxima petición protegida choque con el 503 (que es
// lo único que existía antes: ver alEntrarEnMantenimiento en apiCliente.js),
// se fuerza una recarga del navegador. El aviso ya dijo "guarda lo que
// estés haciendo" un minuto antes, así que no sorprende — y al recargar,
// la propia comprobación de `/api/estado/mantenimiento` que ya corre al
// arrancar la app (App.jsx) toma el relevo sola: si el mantenimiento de
// verdad empezó, se ve la pantalla de bloqueo desde el primer pintado, no
// un instante después.
import { suscribir } from './hubSocket';

let segundos = null;
const oyentes = new Set();

const avisar = () => oyentes.forEach((cb) => cb(segundos));

export const obtenerAvisoProximo = () => segundos;

export function onCambioAvisoProximo(cb) {
    oyentes.add(cb);
    cb(segundos);
    return () => oyentes.delete(cb);
}

/** El bloqueo real ya llegó por otro camino (una petición chocó con el
 * 503 antes de que esta cuenta atrás terminara) — el aviso de "quedan Xs"
 * sobra encima de la pantalla que lo reemplaza. Llamado desde App.jsx. */
export function cancelarAvisoProximo() {
    segundos = null;
    avisar();
}

let temporizador = null;

suscribir('MANTENIMIENTO_PROXIMO', ({ segundos: recibidos }) => {
    clearTimeout(temporizador);
    segundos = recibidos;
    avisar();

    const tic = () => {
        if (segundos == null) return;
        if (segundos <= 0) {
            // Ver el porqué largo arriba: recargar en vez de esperar un
            // 503 cualquiera.
            window.location.reload();
            return;
        }
        segundos -= 1;
        avisar();
        temporizador = setTimeout(tic, 1000);
    };
    temporizador = setTimeout(tic, 1000);
});
