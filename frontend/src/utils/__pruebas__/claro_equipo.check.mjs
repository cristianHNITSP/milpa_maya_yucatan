// Prueba de mesa de `claroDelEquipo` (utils/claroEquipo.js) — el disco bajo
// el que se aplastan los árboles que tapan la instalación.
//
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs \
//        src/utils/__pruebas__/claro_equipo.check.mjs
import assert from 'node:assert/strict';
import { claroDelEquipo } from '../claroEquipo';
import { MARGEN_CLARO_EQUIPO_M, RADIO_CLARO_EQUIPO_MIN_M } from '../../data/riegoAjustes';

const fc = (...features) => ({ type: 'FeatureCollection', features });
const recinto = (anillo) => ({
    type: 'Feature', properties: { tipo: 'zona_equipo' },
    geometry: { type: 'Polygon', coordinates: [anillo] },
});
const bomba = (lng, lat) => ({
    type: 'Feature', properties: { tipo: 'bomba' },
    geometry: { type: 'Point', coordinates: [lng, lat] },
});

// ── Sin trazado, sin claro: no hay nada que despejar ────────────────────
assert.equal(claroDelEquipo(null), null);
assert.equal(claroDelEquipo(fc()), null);
// Un trazado con emisores pero sin equipo tampoco abre claro.
assert.equal(claroDelEquipo(fc({
    type: 'Feature', properties: { tipo: 'aspersor' },
    geometry: { type: 'Point', coordinates: [-89.6, 20.9] },
})), null);

// ── El recinto manda: centro en su centro, radio que lo CUBRE ───────────
{
    // Un cuadrado de ~20 m de lado a la latitud de Mérida.
    const lat = 20.97;
    const mLat = 111320;
    const mLng = 111320 * Math.cos((lat * Math.PI) / 180);
    const dLat = 10 / mLat;    // 10 m -> medio lado
    const dLng = 10 / mLng;
    const cx = -89.62, cy = lat;
    const claro = claroDelEquipo(fc(recinto([
        [cx - dLng, cy - dLat], [cx + dLng, cy - dLat],
        [cx + dLng, cy + dLat], [cx - dLng, cy + dLat], [cx - dLng, cy - dLat],
    ])));
    assert.ok(claro, 'con recinto dibujado tiene que haber claro');
    assert.ok(Math.abs(claro.centro[0] - cx) < 1e-9, 'centro en X');
    assert.ok(Math.abs(claro.centro[1] - cy) < 1e-9, 'centro en Y');
    // Media diagonal de un cuadrado de semilado 10 m = 10·√2 ≈ 14.14 m.
    const esperado = Math.hypot(10, 10) + MARGEN_CLARO_EQUIPO_M;
    assert.ok(Math.abs(claro.radioM - esperado) < 0.5,
              `radio ${claro.radioM} debería rondar ${esperado}`);
    // Y lo importante: el disco CUBRE la esquina del rectángulo. Con el
    // semilado (10 m) en vez de la media diagonal, las cuatro esquinas se
    // quedaban fuera y ahí volvía a crecer el monte.
    assert.ok(claro.radioM > Math.hypot(10, 10), 'el disco no cubre las esquinas');
}

// ── Recinto diminuto: manda el suelo del radio ──────────────────────────
{
    const claro = claroDelEquipo(fc(recinto([
        [-89.62, 20.97], [-89.61999, 20.97], [-89.61999, 20.97001], [-89.62, 20.97],
    ])));
    assert.equal(claro.radioM, RADIO_CLARO_EQUIPO_MIN_M,
                 'un recinto de centímetros no puede dar un claro de centímetros');
}

// ── Sin recinto, la bomba de respaldo ───────────────────────────────────
{
    const claro = claroDelEquipo(fc(bomba(-89.615, 20.965)));
    assert.deepEqual(claro.centro, [-89.615, 20.965]);
    assert.equal(claro.radioM, RADIO_CLARO_EQUIPO_MIN_M);
}

// El recinto GANA a la bomba cuando están los dos: es el área de verdad.
{
    const lat = 20.97;
    const d = 20 / 111320;
    const claro = claroDelEquipo(fc(
        bomba(-89.0, 20.0),
        recinto([[-89.62 - d, lat - d], [-89.62 + d, lat - d],
                 [-89.62 + d, lat + d], [-89.62 - d, lat + d], [-89.62 - d, lat - d]]),
    ));
    assert.ok(Math.abs(claro.centro[0] + 89.62) < 1e-9, 'el recinto manda sobre la bomba');
}

// ── MultiPolygon (varias zonas con equipo) entra entero en la caja ──────
{
    const claro = claroDelEquipo(fc({
        type: 'Feature', properties: { tipo: 'zona_equipo' },
        geometry: {
            type: 'MultiPolygon',
            coordinates: [
                [[[-89.63, 20.96], [-89.629, 20.96], [-89.629, 20.961], [-89.63, 20.96]]],
                [[[-89.61, 20.98], [-89.609, 20.98], [-89.609, 20.981], [-89.61, 20.98]]],
            ],
        },
    }));
    assert.ok(claro.centro[0] > -89.63 && claro.centro[0] < -89.609,
              'el centro cae entre los dos recintos');
    assert.ok(claro.radioM > 100, 'dos recintos separados piden un disco grande');
}

// ── Coordenadas basura no revientan ni envenenan la caja ───────────────
{
    const claro = claroDelEquipo(fc(recinto([
        [NaN, NaN], [-89.62, 20.97], [-89.6199, 20.97], [-89.6199, 20.9701], [-89.62, 20.97],
    ])));
    assert.ok(claro && Number.isFinite(claro.radioM) && Number.isFinite(claro.centro[0]),
              'un vértice inválido no puede dar un radio NaN');
}

console.log('claro_equipo: OK');
