// utils/simbolosCercanos.js: en picado no filtra; inclinada suelta lo que
// está a más de 2 niveles; al ras, a más de 1; histéresis al enderezar.
import assert from 'node:assert/strict';
import { umbralCercania, conCercania, filtroCercano } from '../simbolosCercanos.js';

assert.equal(umbralCercania(15.7, 0).umbral, 0, 'picado: sin filtro');
assert.equal(umbralCercania(15.7, 45).umbral, 0, '45°: sin filtro');
assert.equal(umbralCercania(15.7, 60).umbral, 13, 'inclinada: 2 niveles');
assert.equal(umbralCercania(17.2, 85).umbral, 16, 'al ras: 1 nivel');
assert.equal(umbralCercania(15, 52, true).umbral, 13, 'histéresis: sigue inclinada a 52°');
assert.equal(umbralCercania(15, 52, false).umbral, 0, 'y no entra a 52°');
assert.deepEqual(conCercania(null), filtroCercano(0));
assert.deepEqual(conCercania(['has', 'x'], 1), ['all', ['has', 'x'], filtroCercano(1)]);
console.log('simbolos_cercanos: ok');
