// datosFaltantes: sin tendido dibujado hay que decir cómo va la tubería
// (preset o accesorios propios) antes de calcular; con tendido, no.
import assert from 'node:assert/strict';
import { datosFaltantes } from '../dimensionamiento.js';

const base = { reparto: [{ nombre: 'Maíz', metodo_riego_id: 2, metodo_riego: 'aspersion' }], longitud_tuberia_m: 60 };
const claves = (p) => datosFaltantes(p).map((f) => f.clave);

assert.deepEqual(claves(base), ['accesorios'], 'FALLÓ: sin preset ni tendido debe pedir accesorios');
assert.deepEqual(claves({ ...base, accesorios_preset_id: 3 }), [], 'FALLÓ: con preset no falta nada');
assert.deepEqual(claves({ ...base, accesorios: { codo_90: 2 } }), [], 'FALLÓ: con accesorios propios no falta nada');
assert.deepEqual(claves({ ...base, red_conduccion: { longitud_m: 40 } }), [], 'FALLÓ: con tendido dibujado se cuentan del dibujo');
assert.deepEqual(claves({ ...base, longitud_tuberia_m: null, accesorios_preset_id: 1 }), ['punto_equipo'], 'FALLÓ: sin distancia debe pedirla');
console.log('faltantes_accesorios OK');
