// Que la gama del aparato no dependa del navegador que lo abre.
//
// Reportado: "sigue detectando mi iPhone 13 como gama baja, estaba usando
// Brave y es posible que en Safari también; hazlo multiplataforma".
//
// `nucleosEstimados` es la parte pura de utils/capacidadDispositivo.js: lo
// que tardó el bucle entra, la estimación de núcleos sale. Los números de
// referencia salen de medir con Playwright sobre la MISMA máquina de 8 hilos
// (400 000 vueltas, la mejor de cinco tras calentar el JIT):
//
//   Chromium 2.0 ms · WebKit 2.0 ms · Firefox 2.0 ms   (los tres IGUALES)
//   con la CPU frenada: ×2 → 4.1 · ×4 → 9.0 · ×6 → 13.7 · ×10 → 23.2
import { strict as assert } from 'node:assert';

// El módulo toca `navigator` al importarse (es lo que mide el aparato real).
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8, userAgent: 'node', platform: 'Linux' }, configurable: true });
const { nucleosEstimados, puntajeGpu, puntajeCpu, puntajeHilos } = await import('../capacidadDispositivo.js');

const casos = [
    // [ms normalizado, informados, esTelefono, esperado, por qué ]
    [2.0, 2, false, 8, 'Brave de escritorio en modo estricto informa 2: se mide y sale gama alta'],
    [2.0, 4, true, 6, 'iPhone 13 en Safari o Brave: WebKit informa 4, la medida dice gama alta, tope de teléfono 6'],
    [2.0, 4, false, 8, 'Safari de escritorio: WebKit informa 4, la medida lo desmiente'],
    [4.1, 4, false, 6, 'CPU frenada ×2 — un equipo sano pero modesto: gama media-alta'],
    [9.0, 4, false, 4, 'CPU frenada ×4 — de verdad más lento: gama media'],
    [13.7, 4, false, 4, 'CPU frenada ×6: gama media, se queda en lo informado'],
    [23.2, 2, false, 2, 'CPU frenada ×10: no se le inventa potencia, manda lo informado'],
    [23.2, 4, true, 4, 'teléfono lento: lo informado'],
    [1.0, 8, false, 8, 'nunca por encima del techo de escritorio'],
    [1.0, 12, false, 12, 'nunca POR DEBAJO de lo informado, aunque el techo sea 8'],
    [40, 4, true, 4, 'medida pésima por contención: no baja de lo informado'],
];

for (const [ms, informados, telefono, esperado, porQue] of casos) {
    const v = nucleosEstimados(ms, informados, telefono);
    assert.equal(v, esperado, `${porQue}: nucleosEstimados(${ms}, ${informados}, ${telefono}) = ${v}, se esperaba ${esperado}`);
}

// El fallo reportado, en una línea: con los hilos INFORMADOS (4 en cualquier
// iPhone, sea un 8 o un 15 Pro) el aparato caía en gama baja; con la medida,
// sale el que es. Es la diferencia entre 16 y 48 chunks, y entre el modo
// visual 'plano' y el 'detallado'.
assert.equal(nucleosEstimados(2.0, 4, true), 6, 'un iPhone moderno sale en su gama real, no en la topada');
assert(nucleosEstimados(2.0, 4, true) > 4, 'y por encima de lo que el navegador informa');

// ── La GPU, por su nombre (los del log del usuario incluidos) ──────────
const gpus = [
    ['ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11 vs_5_0 ps_5_0, D3D11)', 0.3, 'Cyborg 15 pintando con la integrada'],
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028A1) Direct3D11 vs_5_0 ps_5_0, D3D11)', 1, 'la misma, con la 4050'],
    ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 0.55, 'Iris Xe'],
    ['AMD Radeon R9 200 Series', 0.5, 'la Radeon vieja de otro log'],
    ['Apple GPU', null, 'iOS lo enmascara: decide la CPU'],
    ['Apple M2', 1, 'Mac con chip M'],
    ['Adreno (TM) 610', 0.45, 'Android de gama media-baja'],
    ['Adreno (TM) 740', 1, 'Android de gama alta'],
    ['Mali-G52 MC2', 0.25, 'Redmi de gama baja'],
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 0, 'render por software'],
    ['', null, 'sin dato'],
];
for (const [nombre, esperado, porQue] of gpus) {
    assert.equal(puntajeGpu(nombre), esperado, `${porQue}: puntajeGpu(${JSON.stringify(nombre)})`);
}

// ── El iPhone 13 ya no es gama media por construcción ──────────────────
// A15: el bucle tarda lo que un escritorio (~2 ms), WebKit informa 4 hilos, la
// medida estima 6. Antes: (6 − 2) / 6 = 0.67 como techo de CUALQUIER teléfono.
assert.equal(puntajeCpu(2.0), 1, 'A15 / escritorio: CPU al máximo');
assert.equal(puntajeHilos(nucleosEstimados(2.0, 4, true)), 1, 'iPhone 13: sus 6 núcleos estimados bastan para el máximo');
assert.equal(puntajeCpu(20), 0, 'Helio G25: CPU al mínimo');
assert(puntajeCpu(4.1) > 0.8 && puntajeCpu(9.0) < 0.35, 'la escala sigue la calibración (×2 casi alta, ×4 baja)');

console.log(`capacidad_dispositivo: OK (${casos.length + 2 + gpus.length + 4} comprobaciones)`);
