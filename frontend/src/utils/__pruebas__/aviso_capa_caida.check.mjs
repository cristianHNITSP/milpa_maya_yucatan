// Qué tumba "Ciudad 3D" y qué no.
//
// Reportado: "dice que Ciudad 3D no está disponible pero luego de la nada
// sí me deja seleccionarlo […] solo cuando de plano no hay capa 3D no puede
// seleccionarse". Dos causas: un fallo TRANSITORIO de red contaba como capa
// caída, y una capa DECORATIVA (agua, rótulos) tumbaba la base entera.
import { strict as assert } from 'node:assert';

import { esFaltaDefinitiva, crearRegistroCapas } from '../capasCaidas.js';

// El mismo contrato que usa avisoCapaCaida.js, sin el toast.
const reg = crearRegistroCapas();
const avisarCapaCaida = (u, e) => reg.registrar(u, e);
const ciudad3DEstaCaida = () => reg.ciudad3DCaida();
const capaEstaCaida = (n) => reg.estaCaida(n);
const fallosTransitorios = () => reg.transitorios();
const reiniciarAvisosCapaCaida = () => reg.reiniciar();

// ── 1. Clasificación del error ──────────────────────────────────────────
assert.equal(esFaltaDefinitiva(new Error('Bad response code: 404')), true, '404: no existe');
assert.equal(esFaltaDefinitiva(new Error('Bad response code: 403')), true, '403: no se puede');
assert.equal(esFaltaDefinitiva(new Error('Bad response code: 502')), false, '502: Nginx reiniciando, transitorio');
assert.equal(esFaltaDefinitiva(new Error('Bad response code: 503')), false);
assert.equal(esFaltaDefinitiva(new TypeError('Failed to fetch')), false, 'red caída: transitorio');
assert.equal(esFaltaDefinitiva(new Error('Failed to read response stream')), false);
assert.equal(esFaltaDefinitiva(null), false);

// ── 2. Un fallo transitorio NO declara nada caído ───────────────────────
reiniciarAvisosCapaCaida();
avisarCapaCaida('https://x/api/relieve/31_edificios.pmtiles', new TypeError('Failed to fetch'));
assert.equal(capaEstaCaida('Edificios'), false, 'una red que parpadea no tumba los edificios');
assert.equal(ciudad3DEstaCaida(), false);
assert.deepEqual(fallosTransitorios(), { Edificios: 1 }, 'pero queda contado para el pulso');

// ── 3. Un 404 sí, y solo si es ESENCIAL tumba la base ───────────────────
avisarCapaCaida('https://x/api/relieve/31_agua.pmtiles', new Error('Bad response code: 404'));
assert.equal(capaEstaCaida('Agua'), true, 'el agua falta de verdad…');
assert.equal(ciudad3DEstaCaida(), false, '…pero un río sin dibujar no es "sin Ciudad 3D"');
avisarCapaCaida('https://x/api/relieve/31_puentes3d.pmtiles', new Error('Bad response code: 404'));
avisarCapaCaida('https://x/api/relieve/31_rotulos.pmtiles', new Error('Bad response code: 404'));
assert.equal(ciudad3DEstaCaida(), false, 'ni puentes ni rótulos la tumban');
avisarCapaCaida('https://x/api/relieve/31_edificios.pmtiles', new Error('Bad response code: 404'));
assert.equal(ciudad3DEstaCaida(), true, 'sin EDIFICIOS ya no es Ciudad 3D');

// ── 4. Sin error (llamadas viejas): definitivo, como antes ─────────────
reiniciarAvisosCapaCaida();
avisarCapaCaida('31_calles.pmtiles');
assert.equal(ciudad3DEstaCaida(), true, 'sin calles tampoco');

// ── 5. Reiniciar limpia las dos cuentas ─────────────────────────────────
reiniciarAvisosCapaCaida();
assert.equal(ciudad3DEstaCaida(), false);
assert.deepEqual(fallosTransitorios(), {});

console.log('aviso_capa_caida: OK — solo un 4xx en edificios o calles tumba Ciudad 3D');
