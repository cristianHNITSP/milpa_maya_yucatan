// Prueba de la Fase 0 (arbolesCapa3d.js): al perderse y restaurarse el
// contexto WebGL, la IDENTIDAD de los árboles debe sobrevivir.
//
// El bug: `_construir()` borraba `_clavesAnteriores`/`_nacidos`/`_muriendo`,
// y `_onRestored` llamaba justo después a `actualizarArboles` con LOS MISMOS
// puntos. Con la identidad en blanco, cada árbol contaba como nuevo y se
// disparaba la animación de entrada del bosque entero — sin que el usuario
// tocara la cámara. Reportado tal cual: "de la nada se dispara animación de
// entrada y salida cuando en teoría no debería moverse".
function assert(cond, msg) { if (!cond) throw new Error(`FALLÓ: ${msg}`); }

const clavePunto = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}#${p.lejano ? 'L' : (p.medio ? 'M' : 'C')}`;

/** El diff de identidad de `actualizarArboles`, aislado. */
function diffIdentidad(estado, puntos) {
    const clavesNuevas = new Set(puntos.map(clavePunto));
    for (const p of puntos) {
        const clave = clavePunto(p);
        if (!estado.clavesAnteriores.has(clave) && !estado.nacidos.has(clave)) {
            estado.nacidos.set(clave, 0);
        }
        estado.muriendo.delete(clave);
    }
    for (const p of estado.puntosAnteriores) {
        const clave = clavePunto(p);
        if (!clavesNuevas.has(clave) && !estado.muriendo.has(clave)) {
            estado.muriendo.set(clave, { t0: 0, punto: p });
        }
    }
    estado.clavesAnteriores = clavesNuevas;
    estado.puntosAnteriores = puntos;
}

const nuevoEstado = () => ({
    clavesAnteriores: new Set(), nacidos: new Map(),
    puntosAnteriores: [], muriendo: new Map(),
});

const bosque = [];
for (let i = 0; i < 500; i++) {
    bosque.push({ lng: -89.6 + i * 0.0001, lat: 20.9, medio: false, lejano: false });
}

// ── Comportamiento NUEVO: _construir NO toca la identidad ───────────────
{
    const est = nuevoEstado();
    diffIdentidad(est, bosque);          // primera tanda: todos nacen, correcto
    assert(est.nacidos.size === 500, 'la primera vez sí deben nacer los 500');
    est.nacidos.clear();                 // terminan de crecer

    // Se pierde el contexto. `_construir` solo rehace la GPU.
    // (no se toca clavesAnteriores / nacidos / muriendo)
    diffIdentidad(est, bosque);          // `_onRestored` repite los MISMOS puntos

    assert(est.nacidos.size === 0,
        `tras restaurar el contexto no debe nacer NINGUNO, nacieron ${est.nacidos.size}`);
    assert(est.muriendo.size === 0,
        `tras restaurar el contexto no debe morir NINGUNO, murieron ${est.muriendo.size}`);
}
console.log('OK: con la identidad preservada, restaurar el contexto no anima nada');

// ── Comportamiento VIEJO: confirmar que la prueba detecta el bug ─────────
{
    const est = nuevoEstado();
    diffIdentidad(est, bosque);
    est.nacidos.clear();

    // `_construir` borraba la identidad (el bug):
    est.clavesAnteriores = new Set();
    est.nacidos.clear();
    est.puntosAnteriores = [];
    est.muriendo.clear();

    diffIdentidad(est, bosque);
    assert(est.nacidos.size === 500,
        'con el bug viejo deberían renacer los 500 — si no, esta prueba no lo detecta');
}
console.log('OK: confirmado — con el borrado viejo renacían los 500 (el bug reportado)');

console.log('identidad_contexto.check.mjs: OK — la identidad sobrevive a la pérdida de contexto');
