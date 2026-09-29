// utils/resolucionDinamica.js: arranque por presupuesto de GPU y ajuste por
// lo que tarda cada cuadro.
import assert from 'node:assert/strict';
import { relacionInicial, siguienteRelacion, RELACION_MIN } from '../resolucionDinamica.js';

// La portátil del usuario: R9 200 (0.5), 1735×901 CSS a 1.25×.
const lap = relacionInicial({ dpr: 1.25, anchoCss: 1735, altoCss: 901, gpu: 0.5, tactil: false });
assert.ok(lap.relacion <= 1.25 && lap.relacion >= 1.1, JSON.stringify(lap));
// Con el modo responsive a 2×: de 7.1 Mpx a ~2.5.
const a2x = relacionInicial({ dpr: 2, anchoCss: 1954, altoCss: 904, gpu: 0.5, tactil: false });
assert.ok(a2x.relacion < 1.35 && (a2x.relacion ** 2) * 1954 * 904 < 3.1e6, JSON.stringify(a2x));
// GPU fuerte: la nativa.
assert.equal(relacionInicial({ dpr: 2, anchoCss: 1440, altoCss: 900, gpu: 1, tactil: false }).relacion, 2);
// Nunca por debajo del mínimo.
assert.equal(relacionInicial({ dpr: 3, anchoCss: 3840, altoCss: 2160, gpu: 0, tactil: false }).relacion, RELACION_MIN);

const lim = { min: 0.75, max: 1.25 };
assert.equal(siguienteRelacion(1.2, 50, lim).relacion, 1.06, 'lento: baja');
assert.equal(siguienteRelacion(0.8, 80, lim).relacion, 0.75, 'con piso');
const uno = siguienteRelacion(1.0, 12, lim);
assert.equal(uno.relacion, 1.0, 'un gesto holgado no basta para subir');
assert.equal(siguienteRelacion(1.0, 12, lim, uno.holgados).relacion, 1.08, 'dos, sí');
assert.equal(siguienteRelacion(1.24, 12, lim, 1).relacion, 1.25, 'con techo');
assert.equal(siguienteRelacion(1.0, 25, lim).relacion, 1.0, 'en medio, quieta');
console.log('resolucion_dinamica: ok', lap.relacion, a2x.relacion);
