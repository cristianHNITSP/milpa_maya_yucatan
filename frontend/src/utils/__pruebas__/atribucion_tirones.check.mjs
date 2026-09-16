// El pulso reparte el peor tirón entre el trabajo síncrono que cayó dentro de
// ese cuadro (utils/perfLog.js::atribuir). En Firefox, sin `longtask`, es lo
// único que dice si un tirón fue MapLibre, los árboles o algo sin medir (GPU,
// recolector).
import { atribuir } from '../perfLog.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// Cuadro de 400 ms que termina en t=1000: ventana (600, 1000].
const eventos = [
    { fin: 950, cat: 'mapa', ms: 300 },    // 650..950, dentro entero
    { fin: 620, cat: 'árboles', ms: 60 },   // 560..620, solo 20 ms dentro
    { fin: 500, cat: 'puentes', ms: 80 },   // antes de la ventana
];
const r = atribuir(1000, 400, eventos);
assert(r === 'mapa 300ms, árboles 20ms, sin atribuir 80ms', `reparto: ${r}`);
assert(atribuir(1000, 200, []) === 'sin atribuir 200ms', 'sin eventos, todo sin atribuir');
console.log('atribucion_tirones OK');
