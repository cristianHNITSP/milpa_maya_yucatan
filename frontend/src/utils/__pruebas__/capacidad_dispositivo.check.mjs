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
const { nucleosEstimados } = await import('../capacidadDispositivo.js');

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

console.log(`capacidad_dispositivo: OK (${casos.length + 2} comprobaciones)`);
