// `pozoADistancia` (utils/planTuberia.js): el pozo puesto "a tantos metros,
// hacia tal lado" queda con la orilla más cercana a esos metros, en ese lado.
import assert from 'node:assert/strict';
import { pozoADistancia, bordeMasCercano } from '../planTuberia.js';
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';

const lat0 = 21.0, lng0 = -89.6;
const mLat = metrosPorGradoLat(lat0), mLng = metrosPorGradoLng(lat0);
const cuadro = (lado) => [[0, 0], [lado, 0], [lado, lado], [0, lado]]
    .map(([x, y]) => [lng0 + x / mLng, lat0 + y / mLat]);
const v = cuadro(20);

for (const metros of [15, 60, 250]) {
    for (const rumbo of ['N', 'E', 'SO']) {
        const r = pozoADistancia(v, metros, rumbo);
        const d = bordeMasCercano(v, r.punto).distanciaM;
        assert.ok(Math.abs(d - metros) < 0.05, `${rumbo} ${metros}: ${d}`);
    }
}
// Norte: más al norte que el trazo; Oeste... la orilla al este no.
assert.ok(pozoADistancia(v, 30, 'N').punto[1] > v[2][1]);
assert.ok(pozoADistancia(v, 30, 'O').punto[0] < v[0][0]);
// Sin rumbo: el lado de lo sembrado (aquí, el este).
const sembrado = [lng0 + 18 / mLng, lat0 + 10 / mLat];
assert.equal(pozoADistancia(v, 30, null, sembrado).rumbo, 'E');
assert.equal(pozoADistancia(v, 0, 'N'), null);
console.log('pozo_a_distancia OK');
