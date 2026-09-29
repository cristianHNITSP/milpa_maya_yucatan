// Las parcelas del usuario, como puntos del mapa grande.
import { strict as assert } from 'node:assert';
import { coleccionDeParcelas, encuadreDeParcelas, grupoDeParcela } from '../misParcelasEnMapa.js';

const parcelas = [
    { id: 'PRC-10', nombre: 'La milpa', coords: [-89.6, 21.0], areaM2: 24000, estadoProyecto: 'Calculado' },
    { id: 'PRC-11', nombre: 'Progreso', coords: [-89.5, 21.2], areaM2: null, estadoProyecto: 'Recalculado' },
    { id: 'PRC-12', nombre: 'Sin trazo', coords: null, estadoProyecto: 'Borrador' },
    { id: 'PRC-13', nombre: 'Revisión', coords: [-89.7, 20.9], estadoProyecto: 'Revisión' },
    { id: 'PRC-14', nombre: 'Rota', coords: [NaN, 21.0], estadoProyecto: 'Borrador' },
];

// ── 1. Solo las que se pueden colocar ───────────────────────────────────
const c = coleccionDeParcelas(parcelas);
assert.equal(c.features.length, 3, 'una parcela sin centroide (o con uno roto) no se puede pintar');
assert.deepEqual(c.features.map((f) => f.id), [10, 11, 13], 'el id del rasgo es el numérico del backend');

// ── 2. El estado, en un grupo ───────────────────────────────────────────
assert.equal(grupoDeParcela({ estadoProyecto: 'Calculado' }), 'calculada');
assert.equal(grupoDeParcela({ estadoProyecto: 'Recalculado' }), 'calculada');
assert.equal(grupoDeParcela({ estadoProyecto: 'Revisión' }), 'revision');
assert.equal(grupoDeParcela({ estadoProyecto: 'Inactivo' }), 'inactiva');
assert.equal(grupoDeParcela({ estadoProyecto: 'Borrador' }), 'borrador');
assert.equal(grupoDeParcela({}), 'borrador', 'sin estado, borrador (no revienta)');

// ── 3. La que ya se está viendo no lleva chincheta ──────────────────────
const sin10 = coleccionDeParcelas(parcelas, 10);
assert.deepEqual(sin10.features.map((f) => f.id), [11, 13], 'la parcela abierta no duplica su propio trazo');
assert.deepEqual(coleccionDeParcelas(parcelas, '10').features.map((f) => f.id), [11, 13],
    'y da igual que el id llegue como texto');

// ── 4. Hectáreas para el rótulo ─────────────────────────────────────────
assert.equal(c.features[0].properties.hectareas, 2.4);
assert.equal(c.features[1].properties.hectareas, null, 'sin área, sin hectáreas (no un 0 que miente)');

// ── 5. El encuadre que las contiene a todas ─────────────────────────────
assert.deepEqual(encuadreDeParcelas(c), [[-89.7, 20.9], [-89.5, 21.2]]);
assert.equal(encuadreDeParcelas({ features: [] }), null, 'sin parcelas no hay encuadre que enseñar');
assert.equal(encuadreDeParcelas(null), null);

// ── 6. Nada de entrada, nada de salida (no revienta) ────────────────────
assert.deepEqual(coleccionDeParcelas(null).features, []);
assert.deepEqual(coleccionDeParcelas(undefined).features, []);

console.log('mis_parcelas_mapa: OK — una chincheta por parcela, con su estado y sin la que ya se ve');

// ── 7. Ubicables: por cercanía, con su distancia ───────────────────────
//
// El caso que lo obliga: "uno puede estar en Mérida y otra en Progreso".
import { parcelasPorCercania, distanciaLegible } from '../misParcelasEnMapa.js';

const merida = [-89.62, 20.97];
const progreso = [-89.66, 21.28];
const mias = [
    { id: 'PRC-1', nombre: 'Progreso', coords: progreso },
    { id: 'PRC-2', nombre: 'Mérida centro', coords: merida },
    { id: 'PRC-3', nombre: 'Sin trazo', coords: null },
];

// Desde Mérida, la de Mérida primero; desde Progreso, al revés.
assert.deepEqual(parcelasPorCercania(mias, merida).map((p) => p.nombre),
    ['Mérida centro', 'Progreso'], 'desde Mérida manda la de Mérida');
assert.deepEqual(parcelasPorCercania(mias, progreso).map((p) => p.nombre),
    ['Progreso', 'Mérida centro'], 'desde Progreso, al revés');

// Las 30 y pico km entre las dos salen bien.
const [, lejana] = parcelasPorCercania(mias, merida);
assert(lejana.metros > 30000 && lejana.metros < 40000, `Mérida→Progreso: ${Math.round(lejana.metros / 1000)} km`);
assert.equal(distanciaLegible(lejana.metros), 'a 35 km');

// Sin punto de referencia: alfabético, que es un orden predecible, y sin
// distancias inventadas.
const sinRef = parcelasPorCercania(mias, null);
assert.deepEqual(sinRef.map((p) => p.nombre), ['Mérida centro', 'Progreso']);
assert.equal(sinRef[0].metros, null);

// Los formatos de distancia.
assert.equal(distanciaLegible(320), 'a 320 m');
assert.equal(distanciaLegible(1450), 'a 1.4 km'); // toFixed(1) trunca hacia abajo en .45
assert.equal(distanciaLegible(null), null);
assert.equal(distanciaLegible(NaN), null);

console.log('mis_parcelas_mapa: OK — y ubicables por cercanía, con Mérida y Progreso a la vez');

// ── 8. La parcela a la vista es la que se TOCA ─────────────────────────
import { parcelaEnPunto, contornosDeParcelas } from '../misParcelasEnMapa.js';

const dosVecinas = [
    { id: 'PRC-1', nombre: 'A', coords: [-89.600, 21.000], vertices: [[-89.601, 20.999], [-89.599, 20.999], [-89.599, 21.001], [-89.601, 21.001]] },
    { id: 'PRC-2', nombre: 'B', coords: [-89.604, 21.000], vertices: [[-89.605, 20.999], [-89.603, 20.999], [-89.603, 21.001], [-89.605, 21.001]] },
    { id: 'PRC-3', nombre: 'Progreso', coords: progreso, vertices: null },
    // Una chica DENTRO de A: tocarla elige la chica, no la que la rodea.
    { id: 'PRC-4', nombre: 'Dentro de A', coords: [-89.6, 21.0], vertices: [[-89.6002, 20.9998], [-89.5998, 20.9998], [-89.5998, 21.0002], [-89.6002, 21.0002]] },
];
assert.equal(parcelaEnPunto(dosVecinas, [-89.6008, 21.0008])?.nombre, 'A');
assert.equal(parcelaEnPunto(dosVecinas, [-89.604, 21.0])?.nombre, 'B');
assert.equal(parcelaEnPunto(dosVecinas, [-89.6, 21.0])?.nombre, 'Dentro de A', 'encimadas: la de caja más chica');
assert.equal(parcelaEnPunto(dosVecinas, [-89.602, 21.0]), null, 'entre las dos: ninguna');
assert.equal(parcelaEnPunto(dosVecinas, progreso), null, 'sin trazo no se puede tocar');
assert.equal(parcelaEnPunto(null, [-89.6, 21.0]), null, 'sin lista, sin error');

// Los contornos: todas las que tienen trazo, menos la que ya se mira.
const cont = contornosDeParcelas(dosVecinas, 1);
assert.deepEqual(cont.features.map((f) => f.properties.nombre), ['B', 'Dentro de A'], 'A se omite (ya se dibuja entera), Progreso no tiene trazo');
assert.equal(cont.features[0].geometry.coordinates[0].length, 5, 'anillo cerrado');
assert.equal(contornosDeParcelas(dosVecinas).features.length, 3);

console.log('mis_parcelas_mapa: OK — la parcela a la vista es la que se toca, y todas conservan su contorno');
