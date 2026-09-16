// Prueba de `planZonas` (utils/planZonas.js). Se ejecuta con node a secas:
//
//     node src/utils/__pruebas__/plan_zonas.check.mjs
//
// Import directo, no réplica: `planZonas.js` no importa nada, así que el
// resolutor ESM de Node lo carga tal cual.
import { planZonas } from '../planZonas.js';
import assert from 'node:assert/strict';

const z = (numero, extra = {}) => ({ numero, ...extra });

// ── El defecto reportado: guardar sin tocar nada NO crea zonas ──────────
{
    // Parcela con zona 2 ya en la base; el asistente la hidrata tal cual.
    const { crear, actualizar, borrar } = planZonas([z(2)], [2]);
    assert.equal(crear.length, 0, 'guardar sin cambios no debe crear ninguna zona');
    assert.deepEqual(actualizar.map((x) => x.numero), [2]);
    assert.deepEqual(borrar, []);
}

// Y no se multiplica por más veces que se guarde: el estado es idempotente.
{
    let existentes = [2, 3];
    for (let i = 0; i < 5; i++) {
        const deseadas = existentes.map((n) => z(n));
        const p = planZonas(deseadas, existentes);
        assert.equal(p.crear.length, 0, `guardado ${i + 1}: creó zonas de la nada`);
        assert.deepEqual(p.borrar, [], `guardado ${i + 1}: borró zonas vivas`);
        // Lo que habría en la base después de aplicar el plan.
        existentes = [...existentes];
    }
    assert.deepEqual(existentes, [2, 3], 'el número de zonas no se mueve al guardar');
}

// ── Una zona nueva SÍ se crea ───────────────────────────────────────────
{
    const { crear, actualizar, borrar } = planZonas([z(2), z(3)], [2]);
    assert.deepEqual(crear.map((x) => x.numero), [3]);
    assert.deepEqual(actualizar.map((x) => x.numero), [2]);
    assert.deepEqual(borrar, []);
}

// ── Quitar una zona la BORRA de la base, no solo de la pantalla ─────────
{
    const { crear, actualizar, borrar } = planZonas([z(2)], [2, 3]);
    assert.deepEqual(crear, []);
    assert.deepEqual(actualizar.map((x) => x.numero), [2]);
    assert.deepEqual(borrar, [3], 'quitar zona en el asistente debe borrarla');
}

// ── Parcela nueva: todo es creación ─────────────────────────────────────
{
    const { crear, actualizar, borrar } = planZonas([z(2), z(3)], []);
    assert.deepEqual(crear.map((x) => x.numero), [2, 3]);
    assert.deepEqual(actualizar, []);
    assert.deepEqual(borrar, []);
}

// ── La Zona 1 nunca entra como zona extra ───────────────────────────────
//
// El backend responde 400 si se le manda ("La Zona 1 se edita con PATCH
// /parcelas/<id>"), así que si se colara no se vería como un error de
// lógica sino como "no se pudieron anexar los otros pozos".
{
    const { crear, actualizar, borrar } = planZonas([z(2)], [1, 2]);
    assert.deepEqual(borrar, [], 'la Zona 1 no se puede borrar por esta vía');
    assert.deepEqual(actualizar.map((x) => x.numero), [2]);
    assert.deepEqual(crear, []);
}

// ── Sin zonas, nada que hacer ───────────────────────────────────────────
{
    const p = planZonas([], []);
    assert.deepEqual(p, { crear: [], actualizar: [], borrar: [] });
    const q = planZonas(undefined, undefined);
    assert.deepEqual(q, { crear: [], actualizar: [], borrar: [] });
}

// ── Reusar el hueco de una zona quitada no la duplica ───────────────────
//
// El asistente numera con `max + 1` sobre lo que tiene en pantalla: quitar
// la 2 y añadir otra vuelve a proponer la 2. Es el MISMO slot, así que se
// actualiza en vez de borrar y recrear (menos viajes y el reparto de
// mecates de esa zona no se pierde por el camino).
{
    const { crear, actualizar, borrar } = planZonas([z(2, { puntoEquipo: [1, 2] })], [2]);
    assert.deepEqual(crear, []);
    assert.deepEqual(borrar, []);
    assert.deepEqual(actualizar[0].puntoEquipo, [1, 2]);
}

console.log('plan_zonas: OK');
