/**
 * Dónde estaba mirando el mapa la última vez.
 *
 * ── Por qué hace falta ──────────────────────────────────────────────────────
 * El mapa se monta con unas coordenadas FIJAS —el centro de Yucatán, zoom 8—
 * cada vez. Al ir a Mis Parcelas y volver, o al abrir cualquier pantalla que
 * cambie de ruta, el mapa se desmonta y vuelve a nacer ahí: se pierde el
 * encuadre en el que estabas y el terreno se pide otra vez para esa vista
 * inicial. Reportado como "si salgo del mapa no se mantiene en las coordenadas
 * y posiciones donde estaba".
 *
 * ── En sessionStorage, no en localStorage ───────────────────────────────────
 * Esto es "dónde iba", no una preferencia. Guardado para siempre, abrir la app
 * un mes después te dejaría en la parcela que mirabas aquella vez, sin que
 * nada lo explique. En la sesión del navegador dura lo que dura el trabajo:
 * sobrevive a recargar y a moverse por la app, y se olvida al cerrar.
 *
 * Se guarda solo lo que define el encuadre. Nada de capas ni de estado de UI:
 * eso ya tiene sus propios módulos (doselEstilo, rasterCapaEstilo…).
 */

const CLAVE = 'simdes:vista-mapa';

/** El encuadre guardado, o `null` si no hay. */
export function leerVista() {
    try {
        const crudo = sessionStorage.getItem(CLAVE);
        if (!crudo) return null;
        const v = JSON.parse(crudo);
        // Se valida antes de devolver: un valor corrupto le pasaría un `center`
        // inválido a MapLibre, que lanza y deja la pantalla en blanco. Más vale
        // arrancar en el centro del estado que no arrancar.
        const ok = Array.isArray(v?.center) && v.center.length === 2
            && v.center.every(Number.isFinite) && Number.isFinite(v.zoom);
        return ok ? v : null;
    } catch {
        return null;
    }
}

/** Guarda el encuadre. Silencioso: no poder recordar no es motivo para fallar. */
export function guardarVista(mapa) {
    try {
        const c = mapa.getCenter();
        sessionStorage.setItem(CLAVE, JSON.stringify({
            center: [c.lng, c.lat],
            zoom: mapa.getZoom(),
            pitch: mapa.getPitch(),
            bearing: mapa.getBearing(),
        }));
    } catch {
        // Modo privado o cuota llena.
    }
}
