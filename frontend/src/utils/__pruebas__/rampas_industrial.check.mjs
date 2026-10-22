// La rampa industrial y la de cada variable: mismos stops en el mapa y la leyenda.
import assert from 'node:assert/strict';

// rasterColorRampas lee el DOM solo en `rampaIndustrial`; aquí se prueba lo puro.
const { RAMPAS, colorEnRampa, colorEnStops, gradienteCss, claveDeRampa, rampaDeClave } =
    await import('../rasterColorRampas.js');

for (const id of ['arcilla', 'arena', 'ph', 'pendiente', 'nivel_freatico']) {
    assert.equal(RAMPAS[id].length, 5, `${id}: cinco pasos`);
}
const clave = claveDeRampa(['#A7A9AD', '#D9821F', '#FFE600']);
assert.deepEqual(rampaDeClave(clave), ['#A7A9AD', '#D9821F', '#FFE600']);
assert.deepEqual(colorEnStops(rampaDeClave(clave), 0).map(Math.round), [167, 169, 173]);
assert.deepEqual(colorEnStops(rampaDeClave(clave), 1).map(Math.round), [255, 230, 0]);
assert.deepEqual(colorEnRampa('arcilla', 0, clave), colorEnStops(rampaDeClave(clave), 0), 'la clave industrial manda');
assert.ok(gradienteCss('arcilla', clave).includes('#D9821F'));
assert.ok(gradienteCss('arcilla').includes(RAMPAS.arcilla[0]));
console.log('rampas_industrial: OK');
