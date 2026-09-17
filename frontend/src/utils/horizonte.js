// Dónde está el horizonte en pantalla, y si un punto proyectado cae más allá.
//
// Con la cámara inclinada, `map.project()` de un punto que queda POR DETRÁS
// de la cámara (o más allá del horizonte) no da NaN: da una coordenada finita
// y del lado contrario — la división homogénea con w < 0 la refleja. Un trazo
// que pasa por ahí se dispara hacia arriba y fuera del lienzo. Reportado con
// capturas en el paso del pozo: "el trazo rojo se buggea y se sale de
// pantalla" — la tubería subía por encima de la regla y se perdía.
//
// La geometría: la cámara mira el centro a distancia `cameraToCenterDistance`
// (en píxeles) con inclinación `pitch`. El horizonte está a 90° − pitch del
// eje de vista, o sea a `d / tan(pitch)` píxeles por ENCIMA del centro. Todo
// lo que se proyecte por encima de esa línea no es un punto del suelo delante
// de la cámara. Con pitch 0 no hay horizonte (todo está delante).

/** `y` en píxeles del horizonte, o -Infinity si la vista no está inclinada. */
export function yHorizonte(map) {
    const pitch = map.getPitch();
    if (!(pitch > 0.5)) return -Infinity;
    const d = map.transform?.cameraToCenterDistance;
    if (!Number.isFinite(d)) return -Infinity;
    const cy = map.getContainer().clientHeight / 2;
    return cy - d / Math.tan((pitch * Math.PI) / 180);
}

/** ¿El punto proyectado `p` ({x, y}) está delante de la cámara? Se deja un
 *  margen bajo el horizonte: justo en él la proyección ya es inestable. */
export function delanteDeCamara(p, yHor, margenPx = 4) {
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) && p.y > yHor + margenPx;
}

/**
 * Recorta una polilínea proyectada a lo que está delante de la cámara: los
 * vértices por detrás se quitan y el segmento que cruza el horizonte se corta
 * en él (interpolación en pantalla, suficiente para dibujar). Devuelve una
 * lista de tramos (cada uno una lista de puntos), porque un trazo puede
 * entrar y salir varias veces.
 */
export function recortarAlHorizonte(puntos, yHor, margenPx = 4) {
    const limite = yHor + margenPx;
    const tramos = [];
    let actual = [];
    for (let i = 0; i < puntos.length; i++) {
        const p = puntos[i];
        const dentro = delanteDeCamara(p, yHor, margenPx);
        if (i > 0) {
            const q = puntos[i - 1];
            const qDentro = delanteDeCamara(q, yHor, margenPx);
            if (dentro !== qDentro && Number.isFinite(p.y) && Number.isFinite(q.y) && p.y !== q.y) {
                const t = (limite - q.y) / (p.y - q.y);
                const corte = { x: q.x + (p.x - q.x) * t, y: limite };
                if (dentro) { actual = [corte]; } else { actual.push(corte); tramos.push(actual); actual = []; }
            }
        }
        if (dentro) actual.push(p);
    }
    if (actual.length > 1) tramos.push(actual);
    return tramos.filter((t) => t.length > 1);
}
