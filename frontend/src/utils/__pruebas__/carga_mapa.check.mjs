// El estado de carga del mapa: que no sea invasivo y que no se quede colgado.
//
// Pedido: "un toast donde diga qué data está cargando […] hazlo lo menos
// invasivo posible", y después: "no toma en cuenta el espacio de la sidebar,
// en detalles sigue saliendo, y su blur es muy pesado; trátalo como un
// elemento tipo leyenda que se adapta siempre al mapa".
//
// Este módulo ya no pinta nada —lo hace components/EstadoCargaMapa.jsx, un
// div dentro del contenedor del mapa—: aquí solo vive la CUENTA de lo que
// hay en curso. Lo que se comprueba es lo que se puede romper sin que nadie
// lo note: que un trabajo rápido NO llegue a enseñarse, que varios a la vez
// sean UNA línea, y que terminar deje el estado limpio.
import { strict as assert } from 'node:assert';

globalThis.performance ??= { now: () => Date.now() };
const {
    marcarCarga, onCargaMapa, cargaActual, cargaVisible, textoDeFuente,
    PRIORIDAD, limpiarCargaMapa, RETARDO_MS, MINIMO_VISIBLE_MS,
} = await import('../cargaMapa.js');

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const pintados = [];
const soltar = onCargaMapa((e) => pintados.push(e));

// ── 1. Nada en curso, nada que enseñar ──────────────────────────────────
assert.equal(cargaActual(), null, 'sin trabajos no hay estado');
assert.equal(cargaVisible(), null, 'y no hay nada que pintar');
assert.deepEqual(pintados, [null], 'el oyente recibe el estado actual al suscribirse');

// ── 2. Lo que dura poco NO llega a verse ────────────────────────────────
//
// Es la regla que hace que esto no sea invasivo: la mayoría de las teselas
// se resuelven en decenas de ms y no deben pintar nada.
const rapido = marcarCarga('rapido', 'Trayendo algo…', PRIORIDAD.base);
assert.deepEqual(cargaActual(), { texto: 'Trayendo algo…', cuantos: 1 }, 'la cuenta sí lo sabe');
rapido();
await esperar(RETARDO_MS + 120);
assert.equal(cargaVisible(), null, 'un trabajo corto nunca se pinta');
assert.deepEqual(pintados, [null], 'y el pintor ni se entera');

// ── 3. Lo que dura, sí ──────────────────────────────────────────────────
const finA = marcarCarga('a', 'Trayendo los mecates…', PRIORIDAD.parcela);
assert.equal(cargaVisible(), null, 'todavía no: no ha pasado el retardo');
await esperar(RETARDO_MS + 120);
assert.deepEqual(cargaVisible(), { texto: 'Trayendo los mecates…', cuantos: 1 }, 'pasado el retardo, se pinta');

// ── 4. Varios a la vez: UNA línea, la de mayor prioridad, y los demás se
//      cuentan. Apilar cuatro avisos es justo lo invasivo que se evita.
const finB = marcarCarga('b', 'Trayendo las calles…', PRIORIDAD.base);
const finC = marcarCarga('c', 'Dimensionando…', PRIORIDAD.trabajo);
assert.deepEqual(cargaVisible(), { texto: 'Dimensionando…', cuantos: 3 },
    'manda el de menor prioridad, y el resto se cuenta');

// ── 5. La misma clave no apila: actualiza ───────────────────────────────
marcarCarga('b', 'Trayendo los edificios…', PRIORIDAD.base);
assert.equal(cargaVisible().cuantos, 3, 'volver a marcar la misma clave no añade otro trabajo');

// ── 6. Terminar es idempotente (se llama desde un `finally`, y puede
//      llamarse dos veces sin dejar el contador en negativo).
finC(); finC();
assert.deepEqual(cargaVisible(), { texto: 'Trayendo los mecates…', cuantos: 2 });
finA(); finB();
assert.equal(cargaActual(), null, 'al terminar todos, no queda trabajo');
await esperar(MINIMO_VISIBLE_MS + 150);
assert.equal(cargaVisible(), null, 'y la etiqueta se va sola, sin que nadie la cierre');

// ── 7. `limpiarCargaMapa` es la red de seguridad del desmontaje ─────────
marcarCarga('x', 'Trayendo…');
limpiarCargaMapa();
assert.equal(cargaActual(), null, 'limpiar deja el estado vacío');

// ── 8. Cada fuente de MapLibre se lee en castellano; lo desconocido no se
//      inventa, cae al genérico.
assert.equal(textoDeFuente('celdas'), 'Trayendo los mecates…');
assert.equal(textoDeFuente('ciudad3d-calles'), 'Trayendo las calles…');
assert.equal(textoDeFuente('dosel'), 'Trayendo la vegetación…');
assert.equal(textoDeFuente('fuente-que-no-existe'), 'Trayendo datos del mapa…');

// ── 9. El pintor solo se entera de cambios REALES ───────────────────────
//
// `cargaActual()` devuelve un objeto nuevo cada vez; avisar por eso haría
// repintar el mapa sin que nada hubiera cambiado, que es lo contrario de lo
// que se busca aquí.
const antes = pintados.length;
marcarCarga('y', 'Trayendo los mecates…', PRIORIDAD.parcela);
await esperar(RETARDO_MS + 120);
marcarCarga('y', 'Trayendo los mecates…', PRIORIDAD.parcela);
marcarCarga('y', 'Trayendo los mecates…', PRIORIDAD.parcela);
assert.equal(pintados.length, antes + 1, 'tres marcas iguales, un solo repintado');
limpiarCargaMapa();
await esperar(MINIMO_VISIBLE_MS + 150);
soltar();

console.log('carga_mapa: OK — lo corto no se ve, lo largo sí, una sola línea y sin estado colgado');

// ── 8. Tope: un trabajo que nadie termina (el mapa se ocultó o se soltó una
//      fuente a mitad de la carga) no puede quedarse «Trayendo…» para siempre.
{
    const { TOPE_MS } = await import('../cargaMapa.js');
    assert.ok(TOPE_MS >= 10000 && TOPE_MS <= 60000, 'tope razonable');
}
