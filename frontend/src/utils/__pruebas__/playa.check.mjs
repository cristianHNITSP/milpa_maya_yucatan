// Sin vegetación sobre la arena de playa (reportado con captura del malecón de
// Progreso). WorldCover da la arena como pastizal (30) o suelo desnudo (60);
// `marcarPlaya` (utils/usoSueloClases.js) la marca como CLASE_PLAYA cerca del
// agua, y BAJA_POR_CLASE no siembra nada ni en playa ni en suelo desnudo.
import { marcarPlaya, CLASE_PLAYA } from '../usoSueloClases.js';
import { BAJA_POR_CLASE, CLASE } from '../arbolesMuestreo.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const Z = 14; const Y = 7054; // tesela z14 de Progreso (lat ≈ 21.28): ~9.3 m por píxel a 256 px
const N = 256;
const tesela = (f) => { const c = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) c[y * N + x] = f(x, y); return { clases: c, ancho: N, alto: N }; };

// Mar arriba (y < 100), arena (pastizal) de y=100 a 140, monte (10) abajo; y un
// pastizal lejos del agua en y ≥ 200.
const base = tesela((x, y) => (y < 100 ? 80 : y < 140 ? 30 : y < 200 ? 10 : 30));
const r = marcarPlaya(base, {}, Z, Y);
const en = (x, y) => r.clases[y * N + x];
assert(en(50, 100) === CLASE_PLAYA && en(50, 106) === CLASE_PLAYA, 'la arena pegada al mar es playa');
assert(en(50, 139) === 30, 'a ~370 m del agua el pastizal sigue siendo pastizal');
assert(en(50, 150) === 10, 'el monte no se toca');
assert(en(50, 220) === 30, 'el pastizal tierra adentro no se toca');
assert(en(50, 50) === 80, 'el agua no se toca');

// El mar en la tesela VECINA (norte) también cuenta: el borde de tesela puede
// caer justo entre la arena y el mar.
const soloArena = tesela(() => 60);
const conVecina = marcarPlaya(soloArena, { norte: tesela(() => 80) }, Z, Y);
assert(conVecina.clases[3 * N + 10] === CLASE_PLAYA, 'arena al borde norte con mar en la tesela vecina → playa');
assert(conVecina.clases[100 * N + 10] === 60, 'lejos del borde sigue siendo suelo desnudo');
assert(marcarPlaya(soloArena, {}, Z, Y) === soloArena, 'sin agua cerca no cambia nada');

// Humedal herbáceo (90): playa si está entre arena y mar; ciénaga si bordea
// una laguna sin arena.
{
    const costa = marcarPlaya(tesela((x, y) => (y < 100 ? 80 : y < 104 ? 60 : y < 108 ? 90 : 10)), {}, Z, Y);
    assert(costa.clases[105 * N + 20] === CLASE_PLAYA, 'humedal pegado a la arena y al mar → playa');
    const cienaga = marcarPlaya(tesela((x, y) => (y < 100 ? 80 : y < 160 ? 90 : 10)), {}, Z, Y);
    assert(cienaga.clases[102 * N + 20] === 90, 'humedal junto a una laguna sin arena sigue siendo ciénaga');
}

// Playa ancha (malecón de Progreso, ~140 m de arena): el parche de humedal
// metido en la arena a 12 píxeles (~110 m) del agua también es playa; el mismo
// humedal lejos de la arena, no.
{
    const ancha = marcarPlaya(tesela((x, y) => (y < 100 ? 80 : y < 116 ? (y === 112 && x === 30 ? 90 : 60) : 10)), {}, Z, Y);
    assert(ancha.clases[112 * N + 30] === CLASE_PLAYA, 'humedal dentro de una playa ancha → playa');
    const tierra = marcarPlaya(tesela((x, y) => (y < 100 ? 80 : y < 116 ? 10 : y < 130 ? 90 : 10)), {}, Z, Y);
    assert(tierra.clases[118 * N + 30] === 90, 'humedal sin arena alrededor sigue siendo humedal');
}

assert(!BAJA_POR_CLASE[CLASE_PLAYA], 'en la playa no se siembra vegetación baja');
assert(!BAJA_POR_CLASE[CLASE.DESNUDO], 'en suelo desnudo no se siembra vegetación baja');
assert(BAJA_POR_CLASE[CLASE.CIENAGA]?.length && BAJA_POR_CLASE[CLASE.MANGLAR]?.length, 'la ciénaga y el manglar conservan su vegetación');
console.log('playa: OK');

// Una vecina sin agua (80) ni arena (60) no cambia NADA: por eso el worker no
// la vuelve a pedir (`inertes` en utils/usoSueloClases.js).
{
    const costa = tesela((x, y) => (y < 100 ? 80 : y < 140 ? 30 : 10));
    const inerte = tesela((x) => (x % 3 === 0 ? 30 : x % 3 === 1 ? 10 : 90));
    const sin = marcarPlaya(costa, {}, Z, Y).clases;
    const con = marcarPlaya(costa, { norte: inerte, sur: inerte, oeste: inerte, este: inerte }, Z, Y).clases;
    assert(sin.every((v, i) => v === con[i]), 'vecinas sin agua ni arena dan exactamente el mismo resultado');
}
