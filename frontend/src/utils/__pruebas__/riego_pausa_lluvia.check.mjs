// El riego se pone en PAUSA con lluvia sobre el equipo y vuelve al escampar
// (utils/riegoCapa3d.js::fijarLluvia), con histéresis: una llovizna que va y
// viene no lo prende y apaga a cada rato.
import assert from 'node:assert/strict';
import { CapaRiego3D } from '../riegoCapa3d.js';

const capa = new CapaRiego3D();
let repintes = 0;
capa.map = { triggerRepaint: () => { repintes += 1; } };

assert.equal(capa._metaEncendido, 1, 'arranca regando');
capa.fijarLluvia(0.15);
assert.equal(capa._metaEncendido, 1, 'una llovizna (0.15) no lo apaga');
capa.fijarLluvia(0.5);
assert.equal(capa._metaEncendido, 0, 'con lluvia de verdad, pausa');
assert.ok(repintes > 0, 'pide un cuadro para empezar a apagarse');
capa.fijarLluvia(0.12);
assert.equal(capa._metaEncendido, 0, 'a media lluvia (0.12) no vuelve a arrancar');
capa.fijarLluvia(0.05);
assert.equal(capa._metaEncendido, 1, 'al escampar, vuelve a regar');
assert.equal(capa.centro(), null, 'sin trazado no hay centro');
console.log('riego_pausa_lluvia: ok');
