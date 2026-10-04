import assert from 'node:assert/strict';
import { colocarRotulos } from '../rotulosSinChoque.js';

const ancho = (t) => t.length * 6;
const caja = (r) => ({ x0: r.x - ancho(r.texto) / 2 - 5, x1: r.x + ancho(r.texto) / 2 + 5, y0: r.y - 8.5, y1: r.y + 8.5 });
const chocan = (a, b) => { const p = caja(a); const q = caja(b); return p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1; };

// El caso de la captura: todo apilado en el mismo sitio.
const puestos = colocarRotulos([
    { texto: '20 m al bloque 1', x: 100, y: 100, prioridad: 2 },
    { texto: '20 m al bloque 1', x: 104, y: 102, prioridad: 2 },
    { texto: 'Bloque 1', x: 100, y: 104, prioridad: 1 },
    { texto: 'Aquí tu pozo y tu bomba', x: 100, y: 98, prioridad: 0 },
    { texto: 'Aquí los paneles', x: 102, y: 100, prioridad: 0 },
    { texto: '7.8 m desde el pozo', x: 99, y: 101, prioridad: 2 },
], ancho);
for (let i = 0; i < puestos.length; i++) for (let j = i + 1; j < puestos.length; j++) {
    if (i < 2 && j < 2) continue; // los dos de prioridad 0 pueden forzarse
    assert.ok(!chocan(puestos[i], puestos[j]), `se enciman: ${puestos[i].texto} × ${puestos[j].texto}`);
}
assert.ok(puestos.some((p) => p.texto === 'Aquí tu pozo y tu bomba'), 'el pozo siempre va');
assert.ok(puestos.some((p) => p.texto === 'Aquí los paneles'), 'los paneles siempre van');
assert.ok(puestos.filter((p) => p.texto === '20 m al bloque 1').length <= 1, 'el mismo texto no se repite al lado');
// Con sitio arriba o abajo, un rótulo que caía encima se corre en vez de perderse.
const dos = colocarRotulos([{ texto: 'Bloque 1', x: 0, y: 0, prioridad: 1 }, { texto: '20 m al bloque 1', x: 0, y: 2, prioridad: 2 }], ancho);
assert.equal(dos.length, 2, 'se corre y se ve');
assert.ok(!chocan(dos[0], dos[1]), 'sin encimarse');
// Lejos, sí se repite.
assert.equal(colocarRotulos([{ texto: 'Bloque 2', x: 0, y: 0 }, { texto: 'Bloque 2', x: 400, y: 0 }], ancho).length, 2);
console.log(`rotulos_sin_choque: ok (${puestos.length} de 6 en pantalla)`);
