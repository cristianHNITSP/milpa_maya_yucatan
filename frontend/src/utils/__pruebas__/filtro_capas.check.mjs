// El filtro de capas: filas solo para lo que existe, "solo esto" y mecates por cultivo.
import assert from 'node:assert/strict';
import {
    gruposDisponibles, soloEste, visiblesRiego3D, visiblesTrazado3D, celdasVisibles, claveCultivo,
} from '../filtroCapas.js';

const pt = (tipo) => ({ geometry: { type: 'Point' }, properties: { tipo } });
const celdas = [{ cultivoId: 3 }, { cultivoId: 5 }, { cultivoId: 3 }, { cultivoId: null }];
const trazado = {
    equipo: { features: [pt('bomba'), pt('zona_equipo'), { geometry: { type: 'LineString' }, properties: { tipo: 'tuberia' } }] },
    emisores: { features: [{ geometry: { type: 'LineString' }, properties: { tipo: 'cinta' } }] },
};
const grupos = gruposDisponibles({
    celdas, rejilla: [1], trazado, hayLinderos: true,
    nombreCultivo: (id) => ({ 3: 'Frijol', 5: 'Maíz' })[id],
});
assert.deepEqual(grupos.map((g) => g.clave),
    ['linderos', 'rejilla', 'cultivo:3', 'cultivo:5', 'cultivo:sin', 'tuberia', 'equipo', 'zona', 'goteo'],
    'FALLÓ: filas de lo que hay (sin cables ni aspersores, que no existen)');
assert.equal(grupos.find((g) => g.clave === 'cultivo:3').nombre, 'Frijol');

// "Solo frijol": se esconde todo lo demás, y en los mecates solo queda frijol.
const solo = soloEste(grupos, claveCultivo(3));
assert.equal(solo['cultivo:3'], undefined, 'FALLÓ: la fila elegida quedó oculta');
assert.equal(solo.tuberia, true);
assert.deepEqual(celdasVisibles(celdas, solo).map((c) => c.cultivoId), [3, 3], 'FALLÓ: solo frijol');
assert.equal(celdasVisibles(celdas, { tuberia: true }), celdas, 'FALLÓ: sin cultivo oculto debe ser el mismo array');

// La capa 3D del riego: goteo apaga cintas Y goteros.
const vis = visiblesRiego3D({ goteo: true });
assert.equal(vis.cinta, false);
assert.equal(vis.goteros, false);
assert.equal(vis.tuberia, true);
// El trazado 3D lleva lindero y malla juntos: "solo rejilla" deja la malla.
assert.deepEqual(visiblesTrazado3D(soloEste(grupos, 'rejilla')), { linderos: false, rejilla: true },
    'FALLÓ: solo rejilla debe apagar el lindero y dejar la malla del 3D');
console.log('filtro_capas OK');
