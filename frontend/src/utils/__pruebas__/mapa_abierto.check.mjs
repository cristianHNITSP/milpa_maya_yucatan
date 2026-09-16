// Dónde salen los avisos: abajo SOLO con el mapa grande y nada encima.
//
// Reportado: "en el mapa principal abajo, en las demás secciones arriba […]
// sucede que en modales donde haya el mapa se abre abajo entorpeciendo mis
// botones […] hay secciones donde llamo mapas, pero no es el mapa grande".
import { strict as assert } from 'node:assert';
import {
    marcarMapaAbierto, marcarMapaCerrado, mapaEstaAbierto,
    mapaPrincipalAbierto, onCambioMapaPrincipal,
} from '../mapaAbierto.js';

// Nada abierto: los avisos arriba.
assert.equal(mapaPrincipalAbierto(), false);
assert.equal(mapaEstaAbierto(), false);

// Solo el mapa grande: abajo.
marcarMapaAbierto('map-page');
assert.equal(mapaPrincipalAbierto(), true, 'el mapa grande solo → abajo');

// Un modal con mapa ENCIMA del mapa grande: arriba otra vez. Es el caso que
// tapaba "Guardar la propuesta" y "Generar el documento".
marcarMapaAbierto('mecate-detalle');
assert.equal(mapaPrincipalAbierto(), false, 'con un modal encima, arriba');
assert.equal(mapaEstaAbierto(), true, 'pero sigue habiendo un mapa (el gesto de borde sí lo necesita)');

// Se cierra el modal: vuelve abajo.
marcarMapaCerrado('mecate-detalle');
assert.equal(mapaPrincipalAbierto(), true);

// Un mapa de OTRA sección, sin el grande: arriba.
marcarMapaCerrado('map-page');
marcarMapaAbierto('otra-seccion');
assert.equal(mapaPrincipalAbierto(), false, 'un mapa que no es el grande no manda el aviso abajo');
assert.equal(mapaEstaAbierto(), true);
marcarMapaCerrado('otra-seccion');

// La suscripción avisa de los cambios y da el valor de entrada.
const vistos = [];
const soltar = onCambioMapaPrincipal((v) => vistos.push(v));
assert.deepEqual(vistos, [false], 'cb se llama de entrada con el valor actual');
marcarMapaAbierto('map-page');
marcarMapaAbierto('mecate-detalle');
marcarMapaCerrado('mecate-detalle');
marcarMapaCerrado('map-page');
assert.deepEqual(vistos, [false, true, false, true, false], `cambios vistos: ${vistos}`);
soltar();

// Y darse de baja de verdad.
const antes = vistos.length;
marcarMapaAbierto('map-page');
assert.equal(vistos.length, antes, 'tras soltar no se recibe nada más');
marcarMapaCerrado('map-page');

console.log('mapa_abierto: OK — abajo solo con el mapa grande y nada encima');

// ── La posición se decide al CREAR el aviso, según el contexto ────────
import { posicionAvisos } from '../mapaAbierto.js';
assert.equal(posicionAvisos(), 'top-center', 'sin mapa grande, arriba');
marcarMapaAbierto('map-page');
assert.equal(posicionAvisos(), 'bottom-center', 'con el mapa grande, abajo');
marcarMapaAbierto('mecate-detalle');
assert.equal(posicionAvisos(), 'top-center', 'con un modal encima, arriba');
marcarMapaCerrado('mecate-detalle');
marcarMapaCerrado('map-page');
console.log('mapa_abierto: OK — y la posición del aviso se decide al nacer');
