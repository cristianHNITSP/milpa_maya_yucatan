// Las cascadas de lluvia de utils/cieloCapa.js: las gotas se quedan en su
// sitio del MUNDO al mover la cámara (no la siguen: "lluvia cum"), caen a la
// velocidad de su capa, nunca por encima de la base de las nubes ni bajo el
// suelo, y desde lo alto sigue habiendo capas que se ven caer.
import assert from 'node:assert/strict';
import { capasLluvia, gotaDeCapa, CAPAS_LLUVIA, LAMINAS } from '../cieloCapa.js';

const BASE = LAMINAS[0];
const cam0 = { altSuelo: 2, pitch: 80, foco: [0, -11], camX: 9_300_123.25, camY: 4_000_456.5, tanV: 0.333, aspecto: 0.56, t: 1234.5 };
const semillas = Array.from({ length: 300 }, (_, i) => [((i * 0.6180339) % 1), ((i * 0.4142135) % 1), ((i * 0.7320508) % 1)]);
const mundo = (cam, capa, s) => {
    const g = gotaDeCapa(capa, s);
    return [g[0] + cam.camX, g[1] + cam.camY, g[2] + cam.altSuelo];
};

// 1 · Al ras: capas cercanas activas, y ninguna gota fuera de la columna.
const alRas = capasLluvia(cam0);
assert.ok(alRas.some((c) => c.lado === CAPAS_LLUVIA[0].lado), 'al ras está la capa de al lado');
for (const c of alRas) {
    for (const s of semillas) {
        const z = mundo(cam0, c, s)[2];
        assert.ok(z >= -1e-6 && z <= BASE + 1e-6, `capa ${c.lado}: gota a ${z} m (fuera de suelo..base)`);
    }
}

// 2 · Anclaje: la cámara se mueve 1.3 m y gira; la MISMA gota queda en el
//     mismo punto del mundo (salvo las que cruzan el borde de la caja).
const cam1 = { ...cam0, camX: cam0.camX + 1.3, camY: cam0.camY - 0.4, foco: [-3, -10] };
for (const c0 of alRas.filter((c) => c.lado >= 36)) {
    const c1 = capasLluvia(cam1).find((c) => c.k === c0.k);
    let quietas = 0;
    for (const s of semillas) {
        const a = mundo(cam0, c0, s); const b = mundo(cam1, c1, s);
        if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6) quietas += 1;
    }
    assert.ok(quietas / semillas.length > 0.85, `capa ${c0.lado}: solo ${quietas} de ${semillas.length} gotas se quedaron en su sitio`);
}

// 3 · Caída: medio segundo después, la gota bajó caida·0.5 m y el viento la
//     corrió en la misma proporción (misma inclinación en todas las capas).
const cam2 = { ...cam0, t: cam0.t + 0.5 };
const inclinaciones = new Set();
for (const c0 of alRas) {
    const c2 = capasLluvia(cam2).find((c) => c.k === c0.k);
    // Una gota con margen para caer medio segundo sin cruzar el fondo.
    const s = semillas.find((x) => gotaDeCapa(c0, x)[2] - c0.zBase > -c0.vel[2] * 0.5 + 1e-3);
    if (!s) continue;
    const a = mundo(cam0, c0, s); const b = mundo(cam2, c2, s);
    if (Math.abs(b[0] - a[0] - c0.vel[0] * 0.5) > 1e-4) continue; // cruzó el borde en planta
    assert.ok(Math.abs(b[2] - a[2] - c0.vel[2] * 0.5) < 1e-4, `capa ${c0.lado}: bajó ${a[2] - b[2]} m en 0.5 s (esperado ${-c0.vel[2] * 0.5})`);
    inclinaciones.add((c0.vel[0] / c0.vel[2]).toFixed(6));
}
assert.equal(inclinaciones.size, 1, 'la lluvia se inclina igual en todas las capas');

// 4 · Desde lo alto (3 km, por encima de las nubes, mirando abajo): nada de
//     capas chicas, sí de las que caen rápido, y nada por encima de la base.
const arriba = capasLluvia({ ...cam0, altSuelo: 3000, pitch: 0, foco: [0, 0] });
assert.ok(arriba.length > 0, 'desde 3 km sigue lloviendo (antes: gotas "suspendidas")');
assert.ok(arriba.every((c) => c.lado >= 3000), `desde 3 km solo capas grandes: ${arriba.map((c) => c.lado)}`);
// Alguna capa ve la lluvia desde la base de las nubes (su hueco interior no
// la tapa); las más grandes cubren solo lo lejano, a propósito.
assert.ok(arriba.some((c) => c.dentro < 3000 - BASE), `desde 3 km ninguna capa ve la lluvia cercana: ${arriba.map((c) => c.dentro)}`);
for (const c of arriba) {
    for (const s of semillas) {
        const z = mundo({ ...cam0, altSuelo: 3000 }, c, s)[2];
        assert.ok(z >= -1e-6 && z <= BASE + 1e-6, `desde arriba, gota a ${z} m`);
    }
}
// Y las gotas de lejos se ven CAER: ≥ 100 px/s a la distancia de su banda.
const focal = 667 / 2 / 0.333;
for (const c of arriba) {
    const d = Math.max(3000 - BASE, c.dentro * 1.2);
    assert.ok((-c.vel[2] / d) * focal > 100, `capa ${c.lado} a ${d} m: ${((-c.vel[2] / d) * focal).toFixed(0)} px/s`);
}
assert.equal(capasLluvia({ ...cam0, altSuelo: 20000 }).length, 0, 'desde 20 km no hay gotas');

console.log(`lluvia_capas: ok (al ras ${alRas.map((c) => c.lado).join('/')}, desde 3 km ${arriba.map((c) => c.lado).join('/')})`);
