// node --import ./src/utils/__pruebas__/_vite_en_node.mjs src/utils/__pruebas__/calculoZonas.check.mjs
// (o `npm run pruebas:arboles`, que las corre todas con ese cargador)
import assert from 'node:assert/strict';

const {
    zonaValida, escenarioDe, trazadoDelResumen, precalculoManda, claveDeDetalle, zonasConDatos,
} = await import('../calculoZonas.js');

const f = (tipo, etiqueta) => ({ type: 'Feature', properties: { tipo, etiqueta }, geometry: null });
const resumen = {
    origen: 'precalculo', parcela_id: 7, firma: 'abc', calculado_en: '2026-09-14T10:00:00Z',
    zonas: [
        { numero: 1, escenarios: { neutro: {}, estudio: {} },
          trazado: { neutro: { equipo: { features: [f('bomba', 'Bomba'), f('cultivo', 'Maíz')] }, emisores: { features: [f('aspersor')] } } } },
        { numero: 2, vacia: true, escenarios: {}, trazado: {} },
        { numero: 3, escenarios: { neutro: {} },
          trazado: { neutro: { equipo: { features: [f('bomba', 'Bomba')] }, emisores: { features: [] } } } },
    ],
};

// Zona pedida que existe, aunque esté vacía: se respeta (se dice que está vacía).
assert.equal(zonaValida(resumen, 2), 2);
// Zona que ya no existe: la primera con datos.
assert.equal(zonaValida(resumen, 9), 1);
assert.equal(zonaValida({ zonas: [] }, 1), null);
assert.deepEqual(zonasConDatos(resumen).map((z) => z.numero), [1, 3]);

// Escenario que la zona no tiene: cae al prudente.
assert.equal(escenarioDe(resumen.zonas[2], 'estudio'), 'neutro');
assert.equal(escenarioDe(resumen.zonas[0], 'estudio'), 'estudio');

// Varias zonas: todo el equipo, con sufijo de zona salvo en los cultivos.
const t = trazadoDelResumen(resumen, 'estudio');
assert.deepEqual(t.equipo.features.map((x) => x.properties.etiqueta),
    ['Bomba (zona 1)', 'Maíz', 'Bomba (zona 3)']);
assert.equal(t.emisores.features.length, 1);

// Una zona: su trazado tal cual, sin sufijos.
const una = { zonas: [resumen.zonas[0]] };
assert.equal(trazadoDelResumen(una, 'neutro'), resumen.zonas[0].trazado.neutro);
assert.equal(trazadoDelResumen({ zonas: [] }, 'neutro'), null);

// El precálculo manda si no hay guardado, si está obsoleto o si es más nuevo.
assert.equal(precalculoManda(null, null), false);
assert.equal(precalculoManda(resumen, null), true);
assert.equal(precalculoManda(resumen, { obsoleta: true, actualizadoEn: '2030-01-01' }), true);
assert.equal(precalculoManda(resumen, { actualizadoEn: '2026-09-14T09:00:00Z' }), true);
assert.equal(precalculoManda(resumen, { actualizadoEn: '2026-09-14T11:00:00Z' }), false);

// La clave de caché cambia con el cálculo: un detalle viejo no se reutiliza.
const k1 = claveDeDetalle(resumen, 1, 'neutro');
const k2 = claveDeDetalle({ ...resumen, firma: 'otra' }, 1, 'neutro');
assert.notEqual(k1, k2);
assert.notEqual(claveDeDetalle({ origen: 'guardado', proyecto_id: 5, calculado_en: 'x' }, 1, 'neutro'), k1);

console.log('calculoZonas: ok');
