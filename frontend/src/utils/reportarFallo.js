// Un fallo de render atrapado por `LimiteDeError`, al log del servidor
// (backend/app/diagnostico). Sin esto solo quedaba en la consola del
// navegador donde pasó: en producción, ni rastro (reportado).
//
// Una vez por fallo y sesión, y como mucho TOPE por sesión: un fallo que se
// repite a cada render no inunda nada. En desarrollo no se manda: la recarga
// en caliente de Vite provoca fallos pasajeros que no son de la app.
import { ENTORNO } from './entorno';

const TOPE = 10;
const vistos = new Set();

export function reportarFallo(donde, error, componentes = '', { tambienEnDesarrollo = false } = {}) {
    try {
        if (import.meta.env.DEV && !tambienEnDesarrollo) return;
        const mensaje = String(error?.message ?? error ?? '').slice(0, 500);
        const clave = `${donde}|${mensaje}`;
        if (!mensaje || vistos.has(clave) || vistos.size >= TOPE) return;
        vistos.add(clave);
        const cuerpo = JSON.stringify({
            donde, mensaje,
            pila: String(error?.stack ?? '').slice(0, 4000),
            componentes: String(componentes ?? '').slice(0, 2000),
            ruta: window.location.pathname,
        });
        const url = `${ENTORNO.API_BASE}/api/diagnostico/fallos`;
        // `sendBeacon` sale aunque la página se esté cerrando o recargando.
        if (navigator.sendBeacon?.(url, new Blob([cuerpo], { type: 'application/json' }))) return;
        fetch(url, { method: 'POST', body: cuerpo, headers: { 'Content-Type': 'application/json' }, keepalive: true })
            .catch(() => { /* sin red: no hay a quién contarlo */ });
    } catch { /* informar de un fallo nunca debe causar otro */ }
}
