// Vista previa del paso 4 (utils/planTuberia.js), la que corre en el worker:
// con dos pozos cada zona se queda sus mecates y la tubería de la activa no
// llega a los de la otra; quitar la tubería a un mecate lo saca de la red; el
// reparto a mano manda.
import { planTuberia, bordeMasCercano } from '../planTuberia.js';
import { celdasMecate } from '../rejillaMecates.js';
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const LNG = -89.65, LAT = 21.05;
const ll = (x, y) => [LNG + x / metrosPorGradoLng(LAT), LAT + y / metrosPorGradoLat(LAT)];
const vertices = [ll(0, 0), ll(120, 0), ll(120, 60), ll(0, 60)];
const celdasParcela = celdasMecate(vertices, vertices[0], 0).map((c) => ({ clave: c.clave, esquinas: c.esquinas }));
const sembradas = celdasParcela.map((c) => c.clave);
const base = { celdasParcela, sembradas, numeroZonaActiva: 1, vertices, puntoEquipo: ll(-10, 30) };

// Una zona: sin reparto, red a todos.
const una = planTuberia(base);
assert(una.zonaDeCelda === null && una.conduccion?.bloques >= 1, 'una zona: red sin reparto');
const todos = Object.keys(una.conduccion.bloqueDeCelda).length;
assert(todos === sembradas.length, `la red llega a los ${sembradas.length} mecates (${todos})`);

// Dos zonas: la otra se queda los del este y la red de la activa no los toca.
const dos = planTuberia({ ...base, otrasZonas: [{ numero: 2, puntoEquipo: ll(130, 30) }] });
const deOtra = Object.keys(dos.zonaDeCelda ?? {});
assert(deOtra.length > 0 && deOtra.length < sembradas.length, `reparto entre dos pozos (${deOtra.length} a la zona 2)`);
assert(deOtra.every((k) => !(k in dos.conduccion.bloqueDeCelda)), 'la tubería de la zona 1 no llega a los mecates de la 2');

// Quitar tubería a mano: ese mecate sale de la red.
const quitado = sembradas[0];
const sin = planTuberia({ ...base, sinTuberia: [quitado] });
assert(!(quitado in sin.conduccion.bloqueDeCelda) && Object.keys(sin.conduccion.bloqueDeCelda).length === todos - 1, 'sin tubería a mano');

// Reparto a mano manda sobre el automático.
const manual = planTuberia({ ...base, otrasZonas: [{ numero: 2, puntoEquipo: ll(130, 30) }], zonasManuales: { [quitado]: 2 } });
assert(manual.zonaDeCelda[quitado] === 2, 'la reasignación a mano se respeta');

// Borde más cercano: pozo al oeste del trazo → entra por x = 0.
const b = bordeMasCercano(vertices, ll(-10, 30));
assert(Math.abs(b.distanciaM - 10) < 0.05, `entrada por el borde más cercano (${b.distanciaM.toFixed(2)} m)`);
console.log('plan_tuberia OK');
