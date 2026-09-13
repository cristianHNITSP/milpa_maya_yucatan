// Prueba de la lógica de reinicio del reloj en aplastarDentroDe()
// (arbolesCapa3d.js). Bug real: "el árbol rebota al pasar la malla para
// dimensionar" — el reloj se reiniciaba en CADA cambio de firma (cada
// pointermove al arrastrar un vértice), no solo al empezar/terminar de
// aplastar. Replica la lógica corregida tal cual, sin Three.js.
function assert(cond, msg) { if (!cond) throw new Error(`FALLÓ: ${msg}`); }

function crearCapaFalsa() {
    return {
        _firmaAplastar: undefined,
        _anilloAplastar: null,
        _aplastando: false,
        _tAplastar: 0,
        _dentroCache: new Map(),
        _reinicios: 0, // cuántas veces se reinició _tAplastar, para medir
        aplastarDentroDe(anillo) {
            const nuevo = Array.isArray(anillo) && anillo.length >= 3 ? anillo : null;
            const firma = nuevo ? nuevo.map((v) => `${v[0]},${v[1]}`).join(';') : null;
            if (firma === this._firmaAplastar) return;
            this._firmaAplastar = firma;
            if (nuevo) this._anilloAplastar = nuevo;

            const aplastandoAhora = !!nuevo;
            const cambioDeEstado = aplastandoAhora !== this._aplastando;
            this._aplastando = aplastandoAhora;
            if (cambioDeEstado) { this._tAplastar = 1000 + this._reinicios; this._reinicios++; }
            this._dentroCache.clear();
        },
    };
}

// Un polígono de 4 vértices que se arrastra: 20 posiciones distintas,
// SIEMPRE cerrado (nunca pasa por null) — el caso real de un drag continuo.
const capa = crearCapaFalsa();
for (let i = 0; i < 20; i++) {
    capa.aplastarDentroDe([[0, 0], [1, i], [1, 1], [0, 1]]); // el vértice 2 se mueve cada vez
}
assert(capa._reinicios === 1, `el reloj debe reiniciarse UNA sola vez (al entrar en aplastando), se reinició ${capa._reinicios} veces`);
assert(capa._aplastando === true, 'sigue aplastando al terminar el arrastre');

// Terminar de arrastrar (null) SÍ debe reiniciar — cambia de estado.
capa.aplastarDentroDe(null);
assert(capa._reinicios === 2, `soltar el polígono es un cambio de estado real, debe reiniciar (van ${capa._reinicios})`);
assert(capa._aplastando === false, 'ya no aplasta tras soltar');

// Volver a dibujar un polígono nuevo: otro cambio de estado real.
capa.aplastarDentroDe([[5, 5], [6, 5], [6, 6], [5, 6]]);
assert(capa._reinicios === 3, `empezar a aplastar de nuevo es un cambio de estado, debe reiniciar (van ${capa._reinicios})`);

console.log('reloj_aplastado.check.mjs: OK — el reloj solo se reinicia al cambiar de estado, no en cada vértice arrastrado');
