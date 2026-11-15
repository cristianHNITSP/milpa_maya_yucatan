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

export function bordesTesela(z, x, y) {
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
// SIMDES (client): medido en Firefox, ~24 ms por emisión, rehaciendo lo mismo una y otra vez.
//   · Los árboles de BORDE de cada lista (con su x/y en metros) se calculan una vez por lista y se
//     guardan (la lista de un chunk no cambia: si cambia, es otro arreglo).
//   · Se ordena por una clave NUMÉRICA (mismo orden que `antes`: rango, lng, lat), no con un
//     comparador de objetos.
//   · Si llegan EXACTAMENTE las mismas listas y teselas que la vez anterior, el resultado es el
//     mismo: se devuelve sin recalcular.
const bordesPorLista = new WeakMap(); // lista -> { firma, entradas: [{p, k, x, y}] }
let memo = null; // { listas, teselas: 'z/x/y|…', salida }
function bordesDeLista(l, t, kx, ky, margenLng, margenLat) {
    const firma = `${t.z}/${t.x}/${t.y}/${kx.toFixed(1)}`;
    const ya = bordesPorLista.get(l);
    if (ya && ya.firma === firma) return ya.entradas;
    const b = bordesTesela(t.z, t.x, t.y);
    const entradas = [];
    for (let k = 0; k < l.length; k++) {
        const p = l[k];
        if (esBaja(p)) continue;
        if (p.lng - b.oeste < margenLng || b.este - p.lng < margenLng
            || b.norte - p.lat < margenLat || p.lat - b.sur < margenLat) {
            entradas.push({ p, k, x: p.lng * kx, y: p.lat * ky });
        }
    }
    bordesPorLista.set(l, { firma, entradas });
    return entradas;
}
// SIMDES (client, fase 2 de rendimiento): POR VECINDARIO, como los mosaicos de deck.gl o 3D Tiles.
//   Antes, si cambiaba UN chunk se volvían a fundir todas las costuras y TODAS las listas salían como
//   arreglos nuevos, así que `planosDe` (arbolesDatos.js) rehacía sus arreglos de cero: medido, las dos
//   eran lo más caro del hilo principal al recorrer (~1.9 s y ~2.6 s en el perfil). Ahora la salida de
//   cada chunk depende solo de él y de los chunks que tocan su franja; se guarda con las listas de ese
//   vecindario y, si ninguna cambió, se devuelve EL MISMO arreglo (planosDe lo encuentra hecho).
//   ponytail: en una esquina donde se tocan tres o más chunks el reparto puede diferir del global en
//   un árbol (se decide por vecindario); visualmente nada. Si importara, decidir la esquina una vez.
const porTesela = new Map(); // 'z/x/y' -> { refs: [lista propia, vecinas…], salida }
const cajas = new Map(); // 'z/x/y' -> bordesTesela con margen
function cajaDe(t, mLng, mLat) {
    const k = `${t.z}/${t.x}/${t.y}`;
    let c = cajas.get(k);
    if (!c) {
        const b = bordesTesela(t.z, t.x, t.y);
        c = { oeste: b.oeste - mLng, este: b.este + mLng, sur: b.sur - mLat, norte: b.norte + mLat };
        cajas.set(k, c);
    }
    return c;
}
const tocan = (a, b) => a.oeste <= b.este && b.oeste <= a.este && a.sur <= b.norte && b.sur <= a.norte;
export function fundirCosturas(listas, teselas) {
    const firmaTeselas = teselas.map((t) => (t ? `${t.z}/${t.x}/${t.y}` : '')).join('|');
    if (memo && memo.teselas === firmaTeselas && memo.listas.length === listas.length && memo.listas.every((l, i) => l === listas[i])) return memo.salida;
    const lat0 = listas.find((l) => l?.length)?.[0]?.lat;
    if (lat0 == null) return listas;
    // Redondeada a 0.1°: la escala apenas cambia y la memoria de bordes sigue sirviendo entre llamadas.
    const latRedondeada = Math.round(lat0 * 10) / 10
    const mLng = MARGEN_M / (111_320 * Math.cos((lat0 * Math.PI) / 180)), mLat = MARGEN_M / 110_574;
    const caja = teselas.map((t, i) => (t && listas[i]?.length ? cajaDe(t, mLng, mLat) : null));
    const vivas = new Set();
    const salida = listas.map((l, i) => {
        if (!caja[i]) return l;
        const t = teselas[i], k = `${t.z}/${t.x}/${t.y}`;
        vivas.add(k);
        const grupo = [i];
        for (let j = 0; j < listas.length; j++) if (j !== i && caja[j] && tocan(caja[i], caja[j])) grupo.push(j);
        const refs = grupo.map((g) => listas[g]);
        const ya = porTesela.get(k);
        if (ya && ya.refs.length === refs.length && ya.refs.every((r, n) => r === refs[n])) return ya.salida;
        const propia = grupo.length === 1 ? l : fundirCosturasReal(refs, grupo.map((g) => teselas[g]), latRedondeada)[0];
        porTesela.set(k, { refs, salida: propia });
        return propia;
    });
    for (const k of porTesela.keys()) if (!vivas.has(k)) porTesela.delete(k);
    memo = { listas: [...listas], teselas: firmaTeselas, salida };
    return salida;
}
// `lat0`: la misma para todos los vecindarios de una llamada (si no, la escala en metros cambiaba
// de grupo a grupo y la memoria de bordes de cada lista nunca acertaba).
function fundirCosturasReal(listas, teselas, latFija = null) {
    const lat0 = latFija ?? listas.find((l) => l?.length)?.[0]?.lat;
    if (lat0 == null) return listas;
    const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
    const ky = 110_574;
    const margenLng = MARGEN_M / kx;
    const margenLat = MARGEN_M / ky;
    const franja = [];
    for (let i = 0; i < listas.length; i++) {
        const l = listas[i];
        if (!l?.length || !teselas[i]) continue;
        for (const e of bordesDeLista(l, teselas[i], kx, ky, margenLng, margenLat)) franja.push({ p: e.p, i, k: e.k, x: e.x, y: e.y });
    }
    if (franja.length < 2) return listas;
    // El orden de `antes` (rango, lng, lat) con una clave numérica: rango en los miles, lng y lat
    // desplazados a positivos. Empates exactos de lng (raros) se resuelven por lat.
    const orden = new Float64Array(franja.length), idx = new Uint32Array(franja.length);
    for (let n = 0; n < franja.length; n++) { const p = franja[n].p; orden[n] = (p.rango ?? 2) * 1000 + (p.lng + 180); idx[n] = n }
    idx.sort((a, b) => (orden[a] - orden[b]) || (franja[a].p.lat - franja[b].p.lat));
    const ordenada = Array.from(idx, (n) => franja[n]);
    franja.length = 0;
    for (const e of ordenada) franja.push(e);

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

/**
 * La MISMA fusión de costuras sobre arreglos planos, para el worker del reparto (fase 2: fuera del
 * hilo principal). Entrada: por árbol `lng`, `lat`, `radio`, `rango`, `baja` (1 = vegetación baja, no
 * entra), `fundidos` y `lista` (índice de su chunk); por chunk, `bordes` [oeste, este, norte, sur]×L.
 * Salida: `quitar[k]` = 1 si se funde en otro; `radio[k]`/`fundidos[k]` nuevos (0 = sin cambio) para
 * los ganadores. Mismo orden (rango, lng, lat) y misma regla que `fundirCosturasReal`.
 */
export function fundirCosturasPlano({ n, lng, lat, radio, rango, baja, fundidos, lista, bordes }) {
    const quitar = new Uint8Array(n), radioNuevo = new Float32Array(n), fundNuevo = new Uint16Array(n);
    if (!n) return { quitar, radio: radioNuevo, fundidos: fundNuevo };
    const kx = 111_320 * Math.cos((lat[0] * Math.PI) / 180), ky = 110_574;
    const mLng = MARGEN_M / kx, mLat = MARGEN_M / ky;
    const franja = [];
    for (let k = 0; k < n; k++) {
        if (baja[k]) continue;
        const b = lista[k] * 4;
        if (lng[k] - bordes[b] < mLng || bordes[b + 1] - lng[k] < mLng || bordes[b + 2] - lat[k] < mLat || lat[k] - bordes[b + 3] < mLat) franja.push(k);
    }
    if (franja.length < 2) return { quitar, radio: radioNuevo, fundidos: fundNuevo };
    franja.sort((a, b) => ((rango[a] * 1000 + lng[a] + 180) - (rango[b] * 1000 + lng[b] + 180)) || (lat[a] - lat[b]));
    const rejilla = new Map();
    const clave = (cx, cy) => cx * 1_048_576 + cy;
    const radio2 = new Map(); // ganador -> suma de radios²
    for (const k of franja) {
        const x = lng[k] * kx, y = lat[k] * ky;
        const cx = Math.floor(x / MARGEN_M), cy = Math.floor(y / MARGEN_M);
        let g = -1;
        for (let dx = -1; dx <= 1 && g < 0; dx++) {
            for (let dy = -1; dy <= 1 && g < 0; dy++) {
                for (const o of rejilla.get(clave(cx + dx, cy + dy)) ?? []) {
                    if (lista[o] === lista[k]) continue; // dentro de un chunk ya se respetan
                    const sep = SEPARACION_MIN * Math.max(radio[k], radio[o]);
                    if ((lng[o] * kx - x) ** 2 + (lat[o] * ky - y) ** 2 < sep * sep) { g = o; break; }
                }
            }
        }
        if (g < 0) { const c = clave(cx, cy); (rejilla.get(c) ?? rejilla.set(c, []).get(c)).push(k); continue; }
        radio2.set(g, (radio2.get(g) ?? radio[g] ** 2) + radio[k] ** 2);
        fundNuevo[g] = (fundNuevo[g] || fundidos[g] || 1) + (fundidos[k] || 1);
        quitar[k] = 1;
    }
    for (const [g, r2] of radio2) radioNuevo[g] = Math.min(RADIO_MAX_MASA, Math.sqrt(r2));
    return { quitar, radio: radioNuevo, fundidos: fundNuevo };
}
