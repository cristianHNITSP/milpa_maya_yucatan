// Árboles encimados en la COSTURA entre dos chunks: se funden en uno.
//
// Reportado: "en una misma coordenada se le ponen encima muchos árboles".
// Medido en monte cerrado (Tekax, zoom 18.6): 29 pares de árboles con los
// troncos a menos de la separación mínima, y 27 de ellos a menos de 3 m de un
// borde de chunk. La causa: cada chunk se muestrea por su cuenta
// (arbolesMuestreo.js) y su regla de separación solo ve SUS candidatos, así
// que dos chunks vecinos aceptan árboles que chocan justo en el borde.
//
// En el worker no se puede evitar —un chunk no tiene el dosel del vecino para
// saber qué aceptó—, así que se resuelve al JUNTAR los chunks, con la misma
// regla que el muestreo: gana el de menor rango global (el hash de su celda
// z21, idéntico en cualquier chunk y nivel), y el que pierde no se borra: se
// FUNDE en el ganador, que suma sus individuos (`fundidos`) y agranda la copa
// para cubrir el área de los dos. Un árbol grande con más copa, no dos troncos
// en el mismo sitio (pedido: "interprétalo como un conjunto, un árbol grande").
//
// Determinista: no depende de qué chunk llegó primero. Solo se revisa la
// franja junto a cada borde (≤ 14.4 m), así que cuesta poco aunque la vista
// tenga miles de árboles. La vegetación baja (zacate, arbustos) no entra: está
// debajo de las copas a propósito.
//
// Puro: lo prueba __pruebas__/costuras_arboles.check.mjs.
import { ESPECIES, SEPARACION_MIN, RADIO_MAX_MASA } from './arbolesMuestreo.js';

const MARGEN_M = SEPARACION_MIN * RADIO_MAX_MASA;
const esBaja = (p) => ESPECIES[p.especie]?.comunidad === 'baja';

function bordesTesela(z, x, y) {
    const n = 2 ** z;
    const lat = (t) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / n))) * 180) / Math.PI;
    return { oeste: (x / n) * 360 - 180, este: ((x + 1) / n) * 360 - 180, norte: lat(y), sur: lat(y + 1) };
}

// Prioridad del muestreo; sin `rango` (un punto de otra fuente) se desempata
// igual de forma estable, por posición.
const antes = (a, b) => ((a.rango ?? 2) - (b.rango ?? 2)) || (a.lng - b.lng) || (a.lat - b.lat);

/**
 * @param {Array<Array|null>} listas  árboles de cada chunk (los de `emitir`)
 * @param {Array<{z,x,y}>} teselas   la tesela de cada lista, mismo índice
 * @returns {Array<Array|null>} las mismas listas; solo cambian (copia) las que
 *   pierden un árbol o ganan uno fundido.
 */
export function fundirCosturas(listas, teselas) {
    const lat0 = listas.find((l) => l?.length)?.[0]?.lat;
    if (lat0 == null) return listas;
    const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
    const ky = 110_574;
    const margenLng = MARGEN_M / kx;
    const margenLat = MARGEN_M / ky;

    // Los árboles de la franja del borde de su propio chunk.
    const franja = [];
    for (let i = 0; i < listas.length; i++) {
        const l = listas[i];
        if (!l?.length || !teselas[i]) continue;
        const b = bordesTesela(teselas[i].z, teselas[i].x, teselas[i].y);
        for (let k = 0; k < l.length; k++) {
            const p = l[k];
            if (esBaja(p)) continue;
            if (p.lng - b.oeste < margenLng || b.este - p.lng < margenLng
                || b.norte - p.lat < margenLat || p.lat - b.sur < margenLat) {
                franja.push({ p, i, k, x: p.lng * kx, y: p.lat * ky });
            }
        }
    }
    if (franja.length < 2) return listas;
    franja.sort((a, b) => antes(a.p, b.p));

    const rejilla = new Map();
    // Clave numérica (como en arbolesMuestreo.js): sin cadenas por árbol.
    const clave = (cx, cy) => cx * 1_048_576 + cy;
    const quitar = new Map();  // lista -> Set de índices
    const fundido = new Map(); // entrada ganadora -> { radio2, fundidos }
    for (const e of franja) {
        const cx = Math.floor(e.x / MARGEN_M);
        const cy = Math.floor(e.y / MARGEN_M);
        let ganador = null;
        for (let dx = -1; dx <= 1 && !ganador; dx++) {
            for (let dy = -1; dy <= 1 && !ganador; dy++) {
                for (const o of rejilla.get(clave(cx + dx, cy + dy)) ?? []) {
                    if (o.i === e.i) continue; // dentro de un chunk ya se respetan
                    const sep = SEPARACION_MIN * Math.max(e.p.radio, o.p.radio);
                    if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 < sep * sep) { ganador = o; break; }
                }
            }
        }
        if (!ganador) {
            const k = clave(cx, cy);
            (rejilla.get(k) ?? rejilla.set(k, []).get(k)).push(e);
            continue;
        }
        const f = fundido.get(ganador) ?? { radio2: ganador.p.radio ** 2, fundidos: ganador.p.fundidos ?? 1 };
        f.radio2 += e.p.radio ** 2;
        f.fundidos += e.p.fundidos ?? 1;
        fundido.set(ganador, f);
        (quitar.get(e.i) ?? quitar.set(e.i, new Set()).get(e.i)).add(e.k);
    }
    if (!quitar.size) return listas;

    // Copias SOLO de lo que cambia: los objetos punto de las listas son los
    // de la caché y no se tocan (volverían a crecer en cada emisión).
    const cambios = new Map();
    for (const [g, f] of fundido) {
        (cambios.get(g.i) ?? cambios.set(g.i, new Map()).get(g.i)).set(g.k, {
            ...g.p, radio: Math.min(RADIO_MAX_MASA, Math.sqrt(f.radio2)), fundidos: f.fundidos,
        });
    }
    return listas.map((l, i) => {
        const q = quitar.get(i);
        const c = cambios.get(i);
        if (!q && !c) return l;
        const salida = [];
        for (let k = 0; k < l.length; k++) {
            if (q?.has(k)) continue;
            salida.push(c?.get(k) ?? l[k]);
        }
        return salida;
    });
}
