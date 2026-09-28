// Si hay un mapa interactivo a la vista (lo usa el gesto de borde del panel
// de Preferencias para no pelear con los gestos del mapa). Conjunto y no un
// booleano: el mapa grande y un modal con mapa pueden estar abiertos a la vez.
import { strict as assert } from 'node:assert';
import {
    marcarMapaAbierto, marcarMapaCerrado, mapaEstaAbierto, onCambioMapaAbierto,
} from '../mapaAbierto.js';

assert.equal(mapaEstaAbierto(), false);
marcarMapaAbierto('map-page');
marcarMapaAbierto('mecate-detalle');
marcarMapaCerrado('mecate-detalle');
assert.equal(mapaEstaAbierto(), true, 'cerrar el modal no apaga el mapa grande que sigue abierto');
marcarMapaCerrado('map-page');
assert.equal(mapaEstaAbierto(), false);

const vistos = [];
const soltar = onCambioMapaAbierto((v) => vistos.push(v));
marcarMapaAbierto('map-page');
marcarMapaAbierto('map-page'); // repetido: no avisa dos veces
marcarMapaCerrado('map-page');
assert.deepEqual(vistos, [false, true, false], `cambios vistos: ${vistos}`);
soltar();
marcarMapaAbierto('map-page');
assert.equal(vistos.length, 3, 'tras soltar no se recibe nada más');
marcarMapaCerrado('map-page');

console.log('mapa_abierto: OK — el registro de mapas abiertos, para el gesto del panel');
