// Qué parte de la rejilla de mecates se puede dibujar por SHADER.
//
// La rejilla se dibujaba como un tubo 3D por segmento: cientos de geometrías
// que se rehacían en cada cambio y que durante Mover/Rotar se muestreaban solo
// 1 de cada 3 cuadros (se veían ir detrás del contorno) o se ocultaban. Las
// líneas de la retícula base de 20 m son periódicas: un shader sobre el
// polígono de la parcela las calcula en cada píxel, con grosor constante en
// pantalla y antialias, sin geometría que rehacer (utils/trazadoCapa3d.js).
//
// Lo que NO es retícula —mecates partidos en 4 (líneas a 10 m) y lados de los
// micromecates del borde— sigue como segmentos sueltos, que son pocos.
// Puro: lo prueba __pruebas__/rejilla_shader.check.mjs.

import { MECATE_LADO_M, metrosPorGradoLat, metrosPorGradoLng } from './mecates';

const TOLERANCIA_M = 0.05;

/** Conversión [lng, lat] → metros en el plano de la rejilla (sin girar). */
export function conversorRejilla(origen, angulo) {
    const [lngO, latO] = origen;
    const mLat = metrosPorGradoLat(latO);
    const mLng = metrosPorGradoLng(latO);
    const cos = Math.cos(angulo), sin = Math.sin(angulo);
    return ([lng, lat]) => {
        const x = (lng - lngO) * mLng, y = (lat - latO) * mLat;
        return [x * cos + y * sin, -x * sin + y * cos];
    };
}

const enReticula = (v) => {
    const r = v / MECATE_LADO_M;
    return Math.abs(r - Math.round(r)) * MECATE_LADO_M < TOLERANCIA_M;
};

/**
 * @param {Array<[number,number]>} vertices  anillo de la parcela (ancla = vertices[0])
 * @param {Array<Array<[number,number]>>|null} rejilla  segmentos que manda quien llama, o null
 * @param {number} anguloDado  ángulo de la rejilla si no hay segmentos de los que deducirlo
 * @returns {{ angulo: number, reticula: boolean, extras: Array<Array<[number,number]>> }}
 *   `reticula`: se puede dibujar la base de 20 m por shader. `extras`: lo que
 *   hay que seguir dibujando como segmentos.
 */
export function analizarRejilla(vertices, rejilla, anguloDado = 0) {
    if (!Array.isArray(vertices) || vertices.length < 3) return { angulo: anguloDado, reticula: false, extras: [] };
    if (!rejilla) return { angulo: anguloDado, reticula: true, extras: [] };
    if (!rejilla.length) return { angulo: anguloDado, reticula: false, extras: [] };

    // El ángulo sale del segmento más largo (una línea de la retícula casi
    // seguro), reducido a [0, 90°): la retícula es cuadrada, girarla 90° es la
    // misma. Así no hace falta que cada pantalla pase el ángulo.
    const plano = conversorRejilla(vertices[0], 0);
    let largo = -1, angulo = anguloDado;
    for (const [a, b] of rejilla) {
        const [ax, ay] = plano(a), [bx, by] = plano(b);
        const l = Math.hypot(bx - ax, by - ay);
        if (l > largo) { largo = l; angulo = Math.atan2(by - ay, bx - ax); }
    }
    const cuarto = Math.PI / 2;
    angulo = ((angulo % cuarto) + cuarto) % cuarto;

    const aRejilla = conversorRejilla(vertices[0], angulo);
    const extras = [];
    let enBase = 0;
    for (const seg of rejilla) {
        const [ax, ay] = aRejilla(seg[0]), [bx, by] = aRejilla(seg[1]);
        const horizontal = Math.abs(ay - by) < TOLERANCIA_M && enReticula(ay);
        const vertical = Math.abs(ax - bx) < TOLERANCIA_M && enReticula(ax);
        if (horizontal || vertical) enBase++;
        else extras.push(seg);
    }
    // Validación: si la mayoría no cae en la retícula (otra ancla, otro
    // tamaño), el shader dibujaría una rejilla que no es la de verdad. Todo
    // como segmentos, como antes.
    if (enBase < Math.max(1, rejilla.length * 0.6)) return { angulo, reticula: false, extras: rejilla };
    return { angulo, reticula: true, extras };
}
