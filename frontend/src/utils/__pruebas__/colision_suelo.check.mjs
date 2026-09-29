// Colisión de la cámara al ras (utils/colisionSuelo.js).
import {
    crearMundo, agregarCirculo, agregarPoligono, mover, resolver, brazoLibre, RADIO_CAMARA_M,
} from '../colisionSuelo.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const R = RADIO_CAMARA_M;

// 1. Sin túnel: 7.5 m de un solo cuadro contra el tronco más delgado.
{
    const m = crearMundo();
    agregarCirculo(m, 5, 0, 0.12, 0, 4);
    const p = { x: 0, y: 0 };
    mover(m, p, 7.5, 0, 2);
    assert(p.x < 5 - 0.12 - R + 1e-6, `atravesó el tronco (quedó en x=${p.x.toFixed(3)})`);
    console.log(`OK: 7.5 m de un solo cuadro contra un tronco de 12 cm: se detiene en x=${p.x.toFixed(2)}, sin atravesarlo`);
}

// 2. Solo cuenta lo que está a la altura de la cámara: por encima se pasa.
{
    const m = crearMundo();
    agregarPoligono(m, [[2, -5], [4, -5], [4, 5], [2, 5]], 6);
    const baja = { x: 0, y: 0 }; mover(m, baja, 8, 0, 3);
    const alta = { x: 0, y: 0 }; mover(m, alta, 8, 0, 9);
    assert(baja.x <= 2 - R + 1e-6, `a 3 m debía chocar con el edificio de 6 m (x=${baja.x.toFixed(2)})`);
    assert(Math.abs(alta.x - 8) < 1e-9, 'a 9 m debía pasar por encima del edificio de 6 m');
    const c = crearMundo();
    agregarCirculo(c, 5, 0, 3, 4, 12); // núcleo de una copa de 4 a 12 m
    const bajoCopa = { x: 0, y: 0 }; mover(c, bajoCopa, 8, 0, 2);
    const enCopa = { x: 0, y: 0 }; mover(c, enCopa, 8, 0, 8);
    assert(Math.abs(bajoCopa.x - 8) < 1e-9 && enCopa.x < 5 - 3, 'bajo la copa se pasa; a su altura, no');
    console.log('OK: a la altura del edificio o de la copa choca; por encima o por debajo, pasa');
}

// 3. Deslizamiento contra una pared en diagonal, y esquina interior.
{
    const m = crearMundo();
    agregarPoligono(m, [[2, -50], [4, -50], [4, 50], [2, 50]], 6);
    const p = { x: 0, y: 0 };
    for (let i = 0; i < 60; i++) mover(m, p, 0.1, 0.1, 2);
    assert(p.x <= 2 - R + 1e-6 && p.y > 5.5, `debía deslizar a lo largo del muro (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
    const e = crearMundo();
    agregarPoligono(e, [[0, 3], [10, 3], [10, 5], [0, 5]], 6);
    agregarPoligono(e, [[3, -10], [5, -10], [5, 5], [3, 5]], 6);
    const q = { x: 0, y: 0 };
    for (let i = 0; i < 100; i++) mover(e, q, 0.2, 0.2, 2);
    assert(q.x <= 3 - R + 1e-6 && q.y <= 3 - R + 1e-6, `se coló en la esquina (${q.x.toFixed(2)}, ${q.y.toFixed(2)})`);
    console.log(`OK: se desliza a lo largo de un muro (y=${p.y.toFixed(1)} m) y no se cuela por una esquina`);
}

// 4. Metida dentro (un salto de cámara que cae en un edificio): sale.
{
    const m = crearMundo();
    agregarPoligono(m, [[-3, -3], [3, -3], [3, 3], [-3, 3]], 6);
    const p = { x: 2.5, y: 0.5 };
    resolver(m, p, 2);
    assert(p.x >= 3 + R - 1e-6, `no salió del edificio (x=${p.x.toFixed(3)})`);
    console.log('OK: si la cámara cae dentro de un edificio, sale por el lado más cercano');
}

// 5. Brazo de cámara (modo a pie, desactivado): se acorta antes de un muro
//    detrás, pasa bajo una copa y choca con ella desde arriba.
{
    const m = crearMundo();
    agregarPoligono(m, [[-1, -8], [1, -8], [1, -6], [-1, -6]], 10);
    const largo = brazoLibre(m, 0, 0, 1.5, 0, 1, (80 * Math.PI) / 180, 12);
    assert(largo < 6 && largo > 4.5, `el brazo debía acortarse antes del muro a 6 m (dio ${largo.toFixed(2)})`);
    const c = crearMundo();
    agregarCirculo(c, 0, -5, 3, 6, 12);
    assert(brazoLibre(c, 2, 0, 1.5, 0, 1, (82 * Math.PI) / 180, 10) === 10, 'bajo la copa el brazo no se acorta');
    assert(brazoLibre(c, 2, 0, 1.5, 0, 1, (40 * Math.PI) / 180, 14) < 14, 'desde arriba la copa sí lo acorta');
    console.log(`OK: el brazo se acorta a ${largo.toFixed(2)} m antes de un muro a 6 m, pasa bajo una copa y choca con ella desde arriba`);
}

// 6. Coste: 5 000 troncos con copa, 300 edificios; 60 movimientos.
{
    const m = crearMundo();
    let s = 1;
    const az = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 5000; i++) {
        const x = az() * 300 - 150; const y = az() * 300 - 150;
        agregarCirculo(m, x, y, 0.2 + az() * 0.5, 0, 4);
        agregarCirculo(m, x, y, 2, 4, 10);
    }
    for (let i = 0; i < 300; i++) { const x = az() * 300 - 150; const y = az() * 300 - 150; agregarPoligono(m, [[x, y], [x + 6, y], [x + 6, y + 8], [x, y + 8]], 6); }
    const p = { x: 0, y: 0 };
    const t0 = performance.now();
    for (let f = 0; f < 60; f++) mover(m, p, 0.1, 0.07, 3);
    const ms = (performance.now() - t0) / 60;
    assert(ms < 1, `un movimiento no puede pasar de 1 ms (tardó ${ms.toFixed(3)})`);
    console.log(`OK: ${ms.toFixed(3)} ms por movimiento con 5 000 árboles y 300 edificios`);
}
console.log('colision_suelo.check.mjs: OK — sin túnel, por altura, desliza, esquinas, sale de dentro, < 1 ms');

// Losa de puente (base > 0): por debajo se pasa, a su altura se choca.
{
    const { crearMundo: cm, agregarPoligono: ap, resolver: rs } = await import('../colisionSuelo.js');
    const m = cm();
    ap(m, [[-5, -3], [5, -3], [5, 3], [-5, 3]], 7, 5);
    const abajo = { x: 0, y: 0 };
    if (rs(m, abajo, 2)) throw new Error('FALLÓ: bajo el puente no debe chocar');
    const enLosa = { x: 0, y: 0 };
    if (!rs(m, enLosa, 6) || Math.abs(enLosa.y) < 3) throw new Error('FALLÓ: a la altura del tablero debe salir de la losa');
    const encima = { x: 0, y: 0 };
    if (rs(m, encima, 9)) throw new Error('FALLÓ: por encima del parapeto se pasa');
    console.log('colision_suelo: losa de puente ok');
}
