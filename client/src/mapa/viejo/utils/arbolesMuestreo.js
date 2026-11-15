// Muestreo de árboles de un chunk: DÓNDE va cada árbol, qué altura, qué copa
// y qué especie. Puro — sin DOM, sin worker, sin MapLibre — para que el worker
// lo ejecute y las pruebas de Node lo importen tal cual, sin espejos.
//
// ── Por qué se reescribió ───────────────────────────────────────────────
//
// El muestreo anterior era una RETÍCULA con parches encima, y cada parche
// dejaba su firma visible. Reportado con capturas: "llega un punto donde
// claramente se ven los chunks y la distribución es demasiado geométrica".
// Leído en el código, cinco causas:
//
//   1. Jitter recortado contra el borde de la tesela: los puntos que el jitter
//      sacaba se apilaban en la fila del borde. Una línea recta de árboles en
//      cada frontera de chunk.
//   2. Altura y radio con `azar(px + 7, py + 13)`, SIN la tesela en la
//      semilla: todas las teselas repetían el mismo patrón.
//   3. El recorte al cupo, igual: `azar(px + 31, py + 17)`. Y además un
//      `.slice(0, cupo)` que cortaba por orden de fila — el sur de cada tesela
//      salía más pelón.
//   4. La rejilla de muestreo no encajaba entre teselas vecinas (`pasoBase` no
//      era divisor del lado), así que la fase se rompía en la costura.
//   5. La fusión agrupaba por cuadrados de rejilla y ponía la copa en el
//      centroide, que cae cerca del centro del cuadrado: masas en retícula.
//
// ── Cómo es ahora ───────────────────────────────────────────────────────
//
// Celdas GLOBALES de nivel fijo (las teselas z21, ~18 m), con coordenadas
// enteras en todo el mundo e independientes del nivel del chunk. Cada celda
// aporta una secuencia de candidatos con jitter uniforme DENTRO de la celda —
// nunca se sale, así que no hay nada que recortar ni nada que duplicar con la
// tesela vecina. Dos teselas vecinas, o una z15 y una z17 superpuestas, son
// trozos de la misma rejilla global.
//
// Cada candidato lleva un RANGO global. El cupo se queda con los rangos más
// bajos, así que el conjunto con cupo N es un subconjunto EXACTO del de cupo
// 2N: cambiar el cupo — o el nivel del chunk — añade o quita árboles, nunca
// los cambia de sitio. Eso sustituye al truco de "paso en potencias de 2", que solo
// anidaba entre potencias y a costa de toda la retícula.
//
// Sin fusión por grupos: cada árbol dibujado REPRESENTA a cierto número de
// individuos reales, y su copa crece hasta cubrir el dosel que les toca. La
// posición es la de un individuo concreto, no un centroide, así que no hay
// retícula de masas.

import { esquinaTile, ALTURA_MINIMA } from './arbolesGeom.js';

// ── Hash entero de calidad ──────────────────────────────────────────────
//
// El `azar` de arbolesGeom.js es el hash de `sin()` de los shaders. Con
// coordenadas enteras grandes (celdas globales a z25 llegan a 2^25) su parte
// fraccionaria pierde calidad y deja correlación entre celdas vecinas. Este es
// un mezclador de 32 bits (constantes de murmur3/xxhash): barato, sin coma
// flotante hasta el final, y sin patrones entre vecinos.
export function hash01(a, b, sal) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
    h ^= Math.imul(b ^ 0xc2b2ae35, 0x27d4eb2f);
    h ^= Math.imul(sal | 0, 0x165667b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}

// Sales: una por cada cosa que se sortea de una celda, para que el jitter X no
// esté correlacionado con el rango ni con la altura.
const SAL = { jx: 1, jy: 2, rango: 3, altura: 4, copa: 5, especie: 6, emergente: 7, forma: 8 };

// Nivel de las celdas globales: las de la tesela z21, ~18 m a la latitud de
// Yucatán. FIJO, independiente del nivel del chunk (ver `muestrearChunk`).
export const NIVEL_CELDA_GLOBAL = 21;
// Umbral de ÁRBOL dentro del manglar (ver `minimoArbol` en muestrearChunk).
export const ALTURA_MINIMA_MANGLAR = 1.2;
// Nivel de chunk desde el que se muestrea vegetación baja (ver muestrearBaja).
export const NIVEL_MIN_BAJA = 16;
// Árboles candidatos por celda: hasta 16 en 320 m² son ~500 por hectárea, muy
// por encima de lo que el presupuesto de dibujo pide en cualquier zoom.
export const CANDIDATOS_POR_CELDA = 16;

// ── Ecología de la selva yucateca ───────────────────────────────────────
//
// Selva baja y mediana subcaducifolia sobre karst. Los números salen de la
// descripción dada por el usuario y se usan tal cual:
//
//   · Altura máxima por mecánica (criterio de Greenhill, raíces someras sobre
//     laja): selva BAJA al norte 8-12 m, MEDIANA al sur 15-25 m.
//   · Densidad de individuos (DAP > 5 cm): 1 500-3 500 por hectárea.
//   · Emergentes: la ceiba rompe el techo y llega a 40 m, pero es rara.
//
// El dato de dosel (ETH, 10 m) ya trae la altura REAL de cada píxel; esto no
// la inventa, la ACOTA: el modelo de dosel sobreestima en bordes y
// en picos aislados, y aquí se sabe mecánicamente que un chaká de 30 m al
// norte de Mérida no existe.

// Latitud a partir de la cual se considera selva baja (norte de la península).
// La transición baja→mediana es gradual; se interpola en ±0.35°.
const LAT_TRANSICION = 20.3;
const ANCHO_TRANSICION = 0.35;
const H_MAX_BAJA = 12;
const H_MAX_MEDIANA = 25;
const H_EMERGENTE = 40;
// Una ceiba cada ~2 000 individuos dibujados, y solo donde el dosel ya es alto.
const P_EMERGENTE = 0.0005;

export const DENSIDAD_INDIVIDUOS_HA = 2500;   // centro del rango 1 500-3 500

export function alturaMaximaRegional(lat) {
    const t = Math.min(1, Math.max(0, (LAT_TRANSICION + ANCHO_TRANSICION - lat) / (2 * ANCHO_TRANSICION)));
    return H_MAX_BAJA + (H_MAX_MEDIANA - H_MAX_BAJA) * t;
}

// ── Especies, por COMUNIDAD ──────────────────────────────────────────────
//
// Tres comunidades con su propio reparto, y la que toca la decide el uso de
// suelo de WorldCover bajo cada árbol (utils/usoSueloClases.js):
//
//   · SELVA baja/mediana subcaducifolia: la de siempre, más el álamo (Ficus
//     cotinifolia, el que abraza las rocas y baja por los cenotes) y el
//     flamboyán (Delonix regia, introducido pero abundante — sobre todo junto a
//     pueblos y cultivos, ver `especieEn`).
//   · MANGLAR (clase 95, y la ciénaga arbolada 90): mangle rojo, negro y
//     blanco, y botoncillo. Zonación de la costa hacia tierra: el rojo en el
//     borde del agua, el negro detrás, el blanco y el botoncillo tierra
//     adentro — `grupo` reparte los parches en ese orden.
//   · BAJA (sin dosel): arbusto, zacate en macollos, henequén y sibal de
//     ciénaga, según la clase (ver BAJA_POR_CLASE).
//
// `grupo` agrupa las que crecen juntas (chaká y chechén "casi siempre crecen
// juntos"). `forma` es la geometría que construye utils/arbolesModelos.js; el
// índice es el mismo en PERFILES de ese archivo.
export const ESPECIES = [
    { nombre: 'chaká', cientifico: 'Bursera simaruba', comunidad: 'selva', forma: 'arbol', proporcion: 0.28, grupo: 0 },
    { nombre: 'chechén', cientifico: 'Metopium brownei', comunidad: 'selva', forma: 'arbol', proporcion: 0.21, grupo: 0 },
    { nombre: 'jabín', cientifico: 'Piscidia piscipula', comunidad: 'selva', forma: 'arbol', proporcion: 0.19, grupo: 1 },
    { nombre: 'ramón', cientifico: 'Brosimum alicastrum', comunidad: 'selva', forma: 'arbol', proporcion: 0.17, grupo: 2 },
    { nombre: 'ceiba', cientifico: 'Ceiba pentandra', comunidad: 'selva', forma: 'arbol', proporcion: 0.09, grupo: 3 },
    { nombre: 'álamo', cientifico: 'Ficus cotinifolia', comunidad: 'selva', forma: 'arbol', proporcion: 0.03, grupo: 2 },
    { nombre: 'flamboyán', cientifico: 'Delonix regia', comunidad: 'selva', forma: 'arbol', proporcion: 0.03, grupo: 3 },
    { nombre: 'mangle rojo', cientifico: 'Rhizophora mangle', comunidad: 'manglar', forma: 'mangle', proporcion: 0.40, grupo: 0, altoMax: 9 },
    { nombre: 'mangle negro', cientifico: 'Avicennia germinans', comunidad: 'manglar', forma: 'mangle', proporcion: 0.35, grupo: 1, altoMax: 8 },
    { nombre: 'mangle blanco', cientifico: 'Laguncularia racemosa', comunidad: 'manglar', forma: 'mangle', proporcion: 0.17, grupo: 2, altoMax: 7 },
    { nombre: 'botoncillo', cientifico: 'Conocarpus erectus', comunidad: 'manglar', forma: 'arbusto', proporcion: 0.08, grupo: 3, altoMax: 4, alto: [1.5, 4], ancho: [0.55, 0.75] },
    { nombre: 'tsiuché', cientifico: 'Pithecellobium keyense', comunidad: 'baja', forma: 'arbusto', alto: [1.2, 3], ancho: [0.55, 0.75] },
    { nombre: 'zacate', cientifico: 'Megathyrsus maximus', comunidad: 'baja', forma: 'zacate', alto: [0.5, 1.1], ancho: [0.6, 0.8] },
    { nombre: 'henequén', cientifico: 'Agave fourcroydes', comunidad: 'baja', forma: 'agave', alto: [1.1, 1.6], ancho: [0.8, 0.95] },
    { nombre: 'sibal', cientifico: 'Cladium jamaicense', comunidad: 'baja', forma: 'mata', alto: [0.7, 1.6], ancho: [0.5, 0.7] },
];
export const INDICE_ESPECIE = Object.fromEntries(ESPECIES.map((e, i) => [e.nombre, i]));
const indicesDe = (comunidad) => ESPECIES.map((e, i) => (e.comunidad === comunidad ? i : -1)).filter((i) => i >= 0);
export const POOL_SELVA = indicesDe('selva');
export const POOL_MANGLAR = indicesDe('manglar');

// Clases WorldCover (ver utils/usoSueloClases.js).
export const CLASE = { ARBOLADO: 10, MATORRAL: 20, PASTIZAL: 30, CULTIVO: 40, CONSTRUIDO: 50, DESNUDO: 60, AGUA: 80, CIENAGA: 90, MANGLAR: 95 };

// Qué vegetación BAJA crece donde no hay dosel, por clase. Cantidades
// relativas: el sorteo por individuo elige dentro de la clase.
export const BAJA_POR_CLASE = {
    [CLASE.ARBOLADO]: [['tsiuché', 0.75], ['zacate', 0.25]],
    [CLASE.MATORRAL]: [['tsiuché', 0.62], ['zacate', 0.30], ['henequén', 0.08]],
    [CLASE.PASTIZAL]: [['zacate', 0.85], ['tsiuché', 0.15]],
    // El cultivo de hoy es sobre todo milpa y potrero; el henequén queda en
    // parcelas (en hileras, ver `plantaDeHilera`).
    [CLASE.CULTIVO]: [['zacate', 0.52], ['henequén', 0.30], ['tsiuché', 0.18]],
    // Suelo desnudo (60) sin nada: en la costa es la ARENA de playa, y ahí
    // salían henequenes y matas (reportado con captura del malecón de
    // Progreso). Tierra adentro son sascaberas, bancos de material y caminos
    // blancos: tampoco crece nada.
    [CLASE.CIENAGA]: [['sibal', 0.8], ['botoncillo', 0.2]],
    [CLASE.MANGLAR]: [['sibal', 0.45], ['botoncillo', 0.55]],
};

// Tamaño de los parches de especie, en metros. Un parche de monte dominado por
// chaká/chechén mide del orden de una hectárea.
const LADO_PARCHE_M = 90;

/**
 * Campo de parches suave (ruido de valor sobre una rejilla GLOBAL de
 * LADO_PARCHE_M) que decide el grupo dominante; un sorteo por individuo decide
 * dentro. Global y no por tesela: el parche no puede cortarse en la costura.
 */
function campoParches(mx, my, metrosPorUnidad) {
    const escala = metrosPorUnidad / LADO_PARCHE_M;
    const gx = mx * escala;
    const gy = my * escala;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    // Ruido de valor bilineal con suavizado cúbico: sin escalones en la
    // frontera de cada parche.
    const sv = (t) => t * t * (3 - 2 * t);
    const v = (a, b) => hash01(a, b, SAL.especie);
    const arriba = v(ix, iy) + (v(ix + 1, iy) - v(ix, iy)) * sv(fx);
    const abajo = v(ix, iy + 1) + (v(ix + 1, iy + 1) - v(ix, iy + 1)) * sv(fx);
    const campo = arriba + (abajo - arriba) * sv(fy);
    // Afilado: el ruido de valor se concentra cerca de ½; sin afilar casi
    // nunca hay un rodal dominante.
    return Math.min(1, Math.max(0, (campo - 0.5) * 2.4 + 0.5));
}

// El campo sesga las proporciones de forma EXPONENCIAL: donde vale alto
// dominan los grupos bajos, donde vale bajo los altos. Con sesgo lineal el
// agrupamiento medido por vecino más cercano quedaba en 57 % frente a 54 % al
// azar: no se leía como "casi siempre crecen juntos".
const CONTRASTE_PARCHE = 3.2;
const sesgoCrudo = (c, e) => ESPECIES[e].proporcion * Math.exp(CONTRASTE_PARCHE * (c - 0.5) * (1.5 - ESPECIES[e].grupo));

// El contraste exponencial, al normalizar punto a punto, infla a las especies
// minoritarias donde dominan (la ceiba salía al 24 % en vez del 10 %). Se
// corrige con un factor por especie calibrado UNA vez por comunidad, sobre el
// propio campo muestreado en miles de puntos, para que la esperanza global
// vuelva a las proporciones de ESPECIES.
function calibrar(pool) {
    const muestras = [];
    for (let k = 0; k < 4000; k++) {
        muestras.push(campoParches(hash01(k, 1, 91), hash01(k, 2, 92), 40_075_016.686 * 0.93));
    }
    const f = pool.map(() => 1);
    for (let it = 0; it < 50; it++) {
        const media = pool.map(() => 0);
        for (const c of muestras) {
            const w = pool.map((e, j) => sesgoCrudo(c, e) * f[j]);
            const tot = w.reduce((a, b) => a + b, 0);
            for (let j = 0; j < pool.length; j++) media[j] += w[j] / tot / muestras.length;
        }
        for (let j = 0; j < pool.length; j++) f[j] *= ESPECIES[pool[j]].proporcion / media[j];
    }
    return f;
}
const CORRECCION = { selva: calibrar(POOL_SELVA), manglar: calibrar(POOL_MANGLAR) };

// El flamboyán es ornamental: junto a pueblos, calles y cultivos es de los
// árboles más comunes; en el monte cerrado, raro.
const FACTOR_FLAMBOYAN_POBLADO = 8;

/**
 * Índice de especie ARBÓREA para un punto del mundo, según su clase de uso de
 * suelo (manglar y ciénaga arbolada → comunidad de manglar; el resto, selva).
 */
export function especieEn(mx, my, metrosPorUnidad, rIndividuo, clase = 0) {
    const manglar = clase === CLASE.MANGLAR || clase === CLASE.CIENAGA;
    const pool = manglar ? POOL_MANGLAR : POOL_SELVA;
    const corr = manglar ? CORRECCION.manglar : CORRECCION.selva;
    const c = campoParches(mx, my, metrosPorUnidad);
    const poblado = clase === CLASE.CULTIVO || clase === CLASE.CONSTRUIDO;
    const pesos = pool.map((e, j) => sesgoCrudo(c, e) * corr[j]
        * (poblado && e === INDICE_ESPECIE['flamboyán'] ? FACTOR_FLAMBOYAN_POBLADO : 1));
    const total = pesos.reduce((a, b) => a + b, 0);
    const r = rIndividuo * total;
    let acumulado = 0;
    for (let i = 0; i < pesos.length; i++) {
        acumulado += pesos[i];
        if (r < acumulado) return pool[i];
    }
    return pool[pool.length - 1];
}

// ── Alometría de copa ───────────────────────────────────────────────────
//
// Diámetro de copa frente a altura en selva seca tropical: la copa es ancha y
// aparasolada (maximiza superficie para captar luz en lluvias), del orden de
// 0.6-0.9 veces la altura. Con variación por individuo.
function radioPropio(alto, r) {
    return Math.max(1.2, alto * (0.30 + 0.15 * r));
}

// Copa máxima. De cerca, por encima de ~11 m de radio una copa se lee como un
// cerro verde (medido con la fusión anterior: 16 m "ya no parece un árbol").
// Pero ese tope no puede valer igual para una tesela que el presupuesto deja
// con pocos árboles — lejana o escorzada, vista pequeña —: cada árbol ahí
// representa decenas de individuos, y con 11 m no alcanza a cubrir el dosel.
// Medido en la cadena completa con dosel real: 32 árboles a 11 m tapaban el
// 15 % de una tesela de monte cerrado. Así que el tope crece con el radio
// REPRESENTADO, hasta RADIO_MAX_MASA; con muchos árboles por tesela (la tesela
// cercana) el representado es chico y manda RADIO_MAX.
const RADIO_MAX = 11;
export const RADIO_MAX_MASA = 24;

// ── Separación mínima entre troncos ─────────────────────────────────────
//
// Reportado: "árboles encima de árboles". Medido en la cadena completa: el
// 15-19 % de los árboles tenía otro a menos de medio radio de su centro. No
// era un fallo suelto, es la estadística del muestreo uniforme: para un
// proceso de Poisson con la copa que cubre el suelo, P(vecino < R/2) =
// 1 − e^(−1/4) ≈ 22 %. Dos soluciones de manual, juntas:
//
//   · Poisson disk EN ORDEN DE RANGO (Dunbar & Humphreys 2006 lo hacen en
//     orden de llegada; aquí el orden es el rango global). Un candidato entra
//     si no hay ya un elegido a menos de SEPARACION_MIN × su copa propia. La
//     decisión solo mira candidatos de rango MENOR, así que la selección con
//     un cupo sigue siendo el principio exacto de la de un cupo mayor: el
//     anidamiento entre cupos no se toca.
//   · La copa INFLADA (la que representa a varios individuos) se acota por
//     el vecino más cercano: `radio ≤ max(propio, 1.9·d_vecino)`. Con un
//     factor menor que 2 ningún tronco vecino cae en la MITAD INTERIOR de la
//     copa, que es lo que se lee como apilado; las copas sí se tocan y se
//     entrelazan por el borde, como en un dosel cerrado. Medido en
//     muestreo_selva.check.mjs: con 0.95 (copas sin tocarse) la cobertura con
//     32 árboles caía del 71 % al 49 %; con 1.9 queda en 63 %.
//
// Es la "timidez de copa" de los bosques reales, que es por lo que un dosel
// cerrado no se ve como copas metidas unas dentro de otras.
export const SEPARACION_MIN = 0.6;
const FRACCION_VECINO = 1.6;

/**
 * Muestrea un chunk.
 *
 * @param {object} p
 * @param {number} p.z, p.x, p.y   tesela
 * @param {number} p.cupo          máximo de árboles a devolver
 * @param {{alturas: Float32Array, ancho: number, alto: number}} p.sup
 *        alturas de dosel (m) de la tesela, fila 0 = norte
 * @param {{clases: Uint8Array, ancho: number, alto: number}} [p.clases]
 *        clase WorldCover por píxel (utils/usoSueloClases.js); sin ella, selva
 * @returns {Array<{lng, lat, radio, alto, densidad, fundidos, especie, forma}>}
 */
export function muestrearChunk({ z, x, y, cupo, cupoBaja = cupo, sup, clases = null }) {
    if (!sup || !(cupo > 0) || z > NIVEL_CELDA_GLOBAL) return [];
    const { alturas, ancho, alto } = sup;
    const [, latA] = esquinaTile(x, y, z);
    const [, latB] = esquinaTile(x + 1, y + 1, z);
    const latMedia = (latA + latB) / 2;
    const metrosTesela = (40_075_016.686 * Math.cos((latMedia * Math.PI) / 180)) / 2 ** z;
    const hMaxRegional = alturaMaximaRegional(latMedia);
    // Clase de uso de suelo en una posición de la tesela (0 = sin dato).
    const claseEn = (u, v) => {
        if (!clases) return 0;
        const cx = Math.min(clases.ancho - 1, (u * clases.ancho) | 0);
        const cy = Math.min(clases.alto - 1, (v * clases.alto) | 0);
        return clases.clases[cy * clases.ancho + cx];
    };
    // Altura mínima para ser ÁRBOL. El manglar de la costa norte es en buena
    // parte chaparro (1-3 m): con el umbral de la selva (ALTURA_MINIMA) casi
    // todo el manglar quedaba como vegetación baja y "no se ven mangles".
    const minimoArbol = (u, v) => (claseEn(u, v) === CLASE.MANGLAR ? ALTURA_MINIMA_MANGLAR : ALTURA_MINIMA);

    // ── Celdas GLOBALES de nivel fijo, no del nivel del chunk ──────────
    //
    // Las celdas eran las de la tesela z+8: cambiaban con el nivel del chunk.
    // Medido en la cadena completa con dosel real: al pasar de chunks z17 a
    // z15 (zoom 16.9 → 16.4) sobrevivía el 0 % de los árboles — el bosque
    // entero moría y renacía. Reportado: "llega un punto donde todo se rompe".
    //
    // Ahora las celdas son SIEMPRE las de la tesela z21 (~18 m), cualquiera
    // que sea el nivel del chunk. Cada celda lleva una secuencia de hasta
    // CANDIDATOS_POR_CELDA árboles con rangos crecientes, y un chunk se queda
    // con los de rango más bajo hasta llenar su cupo. Un chunk z15 y uno z17
    // sobre el mismo terreno ven las MISMAS celdas con los MISMOS árboles; el
    // de z15, con menos cupo por hectárea, corta a un rango más bajo y su
    // conjunto es un subconjunto del de z17. Cambiar de nivel añade o quita
    // árboles; no los cambia de sitio.
    const celdasLado = 2 ** (NIVEL_CELDA_GLOBAL - z);
    const gx0 = x * celdasLado;
    const gy0 = y * celdasLado;
    const nGlobal = 2 ** NIVEL_CELDA_GLOBAL;

    // Cobertura de dosel por bloques, directa de la superficie (no de las
    // celdas: a z21 hay una sola celda por chunk).
    const REJ = 16;
    const coberturaBloque = new Float32Array(REJ * REJ);
    let conDoselPx = 0;
    for (let sy = 0; sy < alto; sy++) {
        const by = ((sy * REJ) / alto) | 0;
        for (let sx = 0; sx < ancho; sx++) {
            if (alturas[sy * ancho + sx] >= minimoArbol((sx + 0.5) / ancho, (sy + 0.5) / alto)) {
                conDoselPx++;
                coberturaBloque[by * REJ + (((sx * REJ) / ancho) | 0)] += 1;
            }
        }
    }
    // Sin dosel no hay árboles, pero puede haber vegetación baja (un pastizal o
    // una ciénaga abierta completos): antes esto salía con [] y esas teselas
    // nunca tenían zacate ni sibal.
    if (conDoselPx === 0) {
        return clases && z >= NIVEL_MIN_BAJA && cupoBaja > 0
            ? muestrearBaja({
                cupo: cupoBaja, alturas, ancho, alto, celdasLado: 2 ** (NIVEL_CELDA_GLOBAL - z),
                gx0: x * 2 ** (NIVEL_CELDA_GLOBAL - z), gy0: y * 2 ** (NIVEL_CELDA_GLOBAL - z),
                nGlobal: 2 ** NIVEL_CELDA_GLOBAL, metrosTesela, claseEn, arboles: [], tesela: { z, x, y }, minimoArbol,
            })
            : [];
    }
    const pxPorBloque = (ancho / REJ) * (alto / REJ);
    for (let k = 0; k < coberturaBloque.length; k++) coberturaBloque[k] /= pxPorBloque;
    const coberturaTotal = conDoselPx / (ancho * alto);

    // ── Candidatos con rango por debajo de un umbral ───────────────────
    //
    // Los rangos de una celda son los estadísticos de orden de
    // CANDIDATOS_POR_CELDA uniformes, generados en orden creciente (fórmula
    // del máximo de uniformes, al revés): se pueden recorrer perezosamente y
    // parar en cuanto uno pasa del umbral. Con el umbral bajo de un chunk
    // lejano, la mayoría de celdas cuesta un solo hash.
    const totalCeldas = celdasLado * celdasLado;
    const M = CANDIDATOS_POR_CELDA;
    let umbral = Math.min(1, (1.6 * cupo) / (totalCeldas * M * Math.max(0.02, coberturaTotal)));
    // Altura y copa propia de un candidato: salen de su dosel y de sus hashes,
    // no del cupo, así que son las mismas en cualquier llamada.
    const rasgos = (c) => {
        // La especie va PRIMERO: decide el techo (un mangle no pasa de 9 m
        // aunque el píxel de dosel diga otra cosa).
        c.clase = claseEn(c.u, c.v);
        const fx = (c.gx + c.fu) / nGlobal;
        const fy = (c.gy + c.fv) / nGlobal;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180) / Math.PI;
        const manglar = c.clase === CLASE.MANGLAR || c.clase === CLASE.CIENAGA;
        const emergente = !manglar && c.h >= 0.7 * hMaxRegional
            && hash01(c.gx, c.gy, SAL.emergente * 64 + c.k) < P_EMERGENTE;
        c.especie = emergente ? INDICE_ESPECIE.ceiba : especieEn(fx, fy,
            40_075_016.686 * Math.cos((lat * Math.PI) / 180), hash01(c.gx, c.gy, (SAL.especie + 10) * 64 + c.k), c.clase);
        const techo = emergente ? H_EMERGENTE : Math.min(hMaxRegional, ESPECIES[c.especie].altoMax ?? Infinity);
        c.emergente = emergente;
        c.altoArbol = Math.min(techo, c.h * (0.78 + 0.44 * hash01(c.gx, c.gy, SAL.altura * 64 + c.k))
            * (emergente ? 1.6 : 1));
        c.propio = radioPropio(c.altoArbol, hash01(c.gx, c.gy, SAL.copa * 64 + c.k));
        c.xm = c.u * metrosTesela;
        c.ym = c.v * metrosTesela;
    };
    const CELDA_SEP = SEPARACION_MIN * RADIO_MAX * 1.6; // cubre la mayor separación posible
    let elegidos;
    for (;;) {
        const cand = [];
        for (let j = 0; j < celdasLado; j++) {
            const gy = gy0 + j;
            for (let i = 0; i < celdasLado; i++) {
                const gx = gx0 + i;
                let r = 0;
                for (let k = 0; k < M; k++) {
                    // k-ésimo menor de M uniformes, sin generar los demás.
                    const uk = hash01(gx, gy, SAL.rango * 64 + k);
                    r = 1 - (1 - r) * uk ** (1 / (M - k));
                    if (r >= umbral) break;
                    const fu = hash01(gx, gy, SAL.jx * 64 + k);
                    const fv = hash01(gx, gy, SAL.jy * 64 + k);
                    const u = (i + fu) / celdasLado;
                    const v = (j + fv) / celdasLado;
                    const sx = Math.min(ancho - 1, (u * ancho) | 0);
                    const sy = Math.min(alto - 1, (v * alto) | 0);
                    const h = alturas[sy * ancho + sx];
                    if (!(h >= minimoArbol(u, v))) continue;
                    cand.push({ gx, gy, k, fu, fv, u, v, h, rango: r });
                }
            }
        }
        // En orden de rango. Desempate por identidad global: determinista
        // entre llamadas, entre motores y entre niveles de chunk.
        cand.sort((a, b) => (a.rango - b.rango) || (a.gx - b.gx) || (a.gy - b.gy) || (a.k - b.k));
        elegidos = [];
        const rejilla = new Map();
        for (const c of cand) {
            rasgos(c);
            const cx = Math.floor(c.xm / CELDA_SEP);
            const cy = Math.floor(c.ym / CELDA_SEP);
            let libre = true;
            for (let dy = -1; dy <= 1 && libre; dy++) {
                for (let dx = -1; dx <= 1 && libre; dx++) {
                    for (const o of rejilla.get((cx + dx) * 65536 + (cy + dy)) ?? []) {
                        const sep = SEPARACION_MIN * Math.max(c.propio, o.propio);
                        if ((c.xm - o.xm) ** 2 + (c.ym - o.ym) ** 2 < sep * sep) { libre = false; break; }
                    }
                }
            }
            if (!libre) continue;
            elegidos.push(c);
            const clave = cx * 65536 + cy;
            const lista = rejilla.get(clave);
            if (lista) lista.push(c); else rejilla.set(clave, [c]);
            if (elegidos.length >= cupo) break;
        }
        if (elegidos.length >= cupo || umbral >= 1) break;
        umbral = Math.min(1, umbral * 2);
    }
    if (elegidos.length === 0) return [];
    const conDosel = coberturaTotal;

    // ── Paso 3: cuántos individuos representa cada árbol dibujado ──────
    //
    // Superficie con dosel en esta tesela, repartida entre los árboles que se
    // dibujan. A zoom de calle cada uno representa a unos pocos; a zoom de
    // ciudad, a decenas — y su copa crece para cubrir lo que les toca, hasta
    // RADIO_MAX. Es lo que hacía la fusión, sin cuadrados.
    const areaDoselM2 = conDosel * metrosTesela * metrosTesela;
    const areaPorArbol = areaDoselM2 / elegidos.length;
    const radioRepresentado = Math.sqrt(areaPorArbol / Math.PI);
    const individuosPorArbol = Math.max(1, (DENSIDAD_INDIVIDUOS_HA * areaPorArbol) / 10_000);

    // Cobertura local interpolada (bilineal sobre los bloques): la copa se
    // infla según el dosel que la RODEA, no según la media de la tesela. En
    // el borde de una mancha de monte la copa se queda en su tamaño propio.
    const coberturaEn = (u, v) => {
        const fx = Math.min(REJ - 1.0001, Math.max(0, u * REJ - 0.5));
        const fy = Math.min(REJ - 1.0001, Math.max(0, v * REJ - 0.5));
        const ix = fx | 0; const iy = fy | 0;
        const tx = fx - ix; const ty = fy - iy;
        const ix1 = Math.min(REJ - 1, ix + 1); const iy1 = Math.min(REJ - 1, iy + 1);
        const a = coberturaBloque[iy * REJ + ix]; const b = coberturaBloque[iy * REJ + ix1];
        const c = coberturaBloque[iy1 * REJ + ix]; const d = coberturaBloque[iy1 * REJ + ix1];
        return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
    };

    // Distancia al vecino elegido más cercano, con una rejilla del tamaño de
    // la separación típica: el vecino casi siempre cae en las 9 celdas.
    const ladoNN = Math.max(4, Math.sqrt(areaPorArbol));
    const rejillaNN = new Map();
    for (const c of elegidos) {
        const clave = Math.floor(c.xm / ladoNN) * 65536 + Math.floor(c.ym / ladoNN);
        const lista = rejillaNN.get(clave);
        if (lista) lista.push(c); else rejillaNN.set(clave, [c]);
    }
    const vecinoMasCercano = (c) => {
        const cx = Math.floor(c.xm / ladoNN);
        const cy = Math.floor(c.ym / ladoNN);
        let d2 = Infinity;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                for (const o of rejillaNN.get((cx + dx) * 65536 + (cy + dy)) ?? []) {
                    if (o === c) continue;
                    const e = (c.xm - o.xm) ** 2 + (c.ym - o.ym) ** 2;
                    if (e < d2) d2 = e;
                }
            }
        }
        return Math.sqrt(d2);
    };

    const salida = new Array(elegidos.length);
    for (let k = 0; k < elegidos.length; k++) {
        const c = elegidos[k];
        // Altura (la del dato, con variación por individuo y acotada por la
        // mecánica regional) y copa propia: ya calculadas en `rasgos`.
        const { altoArbol, propio } = c;
        const cobertura = coberturaEn(c.u, c.v);
        // Inflado hacia el radio representado, en proporción a lo cerrado que
        // está el dosel alrededor. Con monte abierto, copa propia. Y nunca
        // hasta el tronco del vecino (ver SEPARACION_MIN).
        const tope = Math.min(RADIO_MAX_MASA, Math.max(RADIO_MAX, radioRepresentado));
        const inflado = Math.min(tope,
            Math.max(propio, propio + (radioRepresentado - propio) * cobertura));
        const radio = Math.max(propio, Math.min(inflado, FRACCION_VECINO * vecinoMasCercano(c)));

        // Posición desde coordenadas GLOBALES de la celda, no desde la
        // esquina de la tesela: así un chunk z15 y uno z17 calculan
        // exactamente el mismo número para el mismo árbol, y la identidad
        // (lng/lat a 6 decimales) coincide entre niveles.
        const fx = (c.gx + c.fu) / nGlobal;
        const fy = (c.gy + c.fv) / nGlobal;
        const lng = fx * 360 - 180;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180) / Math.PI;
        salida[k] = {
            lng,
            lat,
            radio,
            alto: altoArbol,
            densidad: cobertura,
            // Individuos reales que representa esta copa. `> 1` le dice a la
            // capa que es una MASA (ver arbolesCapa3d.js) solo cuando de
            // verdad se infló la copa por encima de la propia.
            fundidos: radio > propio * 1.35 ? Math.round(individuosPorArbol) : 1,
            especie: c.especie,
            // Semilla de forma por individuo, estable y global.
            forma: hash01(c.gx, c.gy, SAL.forma * 64 + c.k),
            // Prioridad GLOBAL del muestreo (igual en cualquier chunk y nivel):
            // decide quién gana en la costura entre dos chunks
            // (utils/costurasArboles.js).
            rango: c.rango,
        };
    }
    if (clases && z >= NIVEL_MIN_BAJA && cupoBaja > 0) {
        const baja = muestrearBaja({
            cupo: cupoBaja, alturas, ancho, alto, celdasLado, gx0, gy0, nGlobal, metrosTesela, claseEn, arboles: elegidos,
            tesela: { z, x, y }, minimoArbol,
        });
        for (const b of baja) salida.push(b);
    }
    return salida;
}

// ── Vegetación BAJA: arbustos, zacate, henequén, sibal ───────────────────
//
// Pedido: "poner algo de arbustos y plantas coloquiales yucatecas, un poco de
// orbustos o sacate", y la vegetación de la ciénaga. Crece donde NO hay dosel
// (el suelo de laja entre el monte, la sabana, el cultivo, la ciénaga), con la
// especie que manda la clase de uso de suelo (BAJA_POR_CLASE) y el patrón
// espacial de cada una:
//
//   · ZACATE en macollos siguiendo un patrón de TURING (reacción-difusión de
//     Gray-Scott): en suelo pobre en agua se autoorganiza en manchas para
//     maximizar la captura de agua, no cubre parejo.
//   · SIBAL de ciénaga en matas con densidad GAUSSIANA alrededor de centros
//     (f = A·exp(−r²/2σ²)).
//   · HENEQUÉN en hileras dentro del cultivo (la plantación), suelto en
//     matorral y suelo desnudo.
//   · ARBUSTOS dispersos.
//
// Solo en chunks de nivel ≥ NIVEL_MIN_BAJA: una mata de un metro en un chunk
// más grueso mide menos de un píxel, y el suelo ya lo pinta la capa de uso de
// suelo. Misma selección por rango global que los árboles (otra secuencia de
// hashes), así que también anida entre cupos y entre niveles.
const SAL_BAJA = 4096;
// Metros por unidad de Mercator a la latitud de la península: los patrones son
// campos del mundo continuos entre teselas, no hace falta el coseno exacto.
const METROS_MERCATOR = 40_075_016.686 * Math.cos((20.8 * Math.PI) / 180);

let patronTuring = null;
/**
 * Patrón de manchas por reacción-difusión de Gray-Scott en un toro de 64×64
 * (Pearson 1993, régimen de manchas: F = 0.035, k = 0.065). Se calcula UNA vez
 * por hilo, perezoso: solo lo pagan los workers que muestrean vegetación baja.
 */
export function turing() {
    if (patronTuring) return patronTuring;
    const N = 64;
    let U = new Float32Array(N * N).fill(1);
    let V = new Float32Array(N * N);
    // Siembra como Pearson: cuadros de 4×4 con U=½, V=¼ y un 2 % de ruido.
    // Semillas de una sola celda se disipan antes de reaccionar (medido: el
    // campo acababa en V = 0 en todo el toro).
    for (let s = 0; s < 48; s++) {
        const cx = Math.floor(hash01(s, 1, 301) * N); const cy = Math.floor(hash01(s, 2, 301) * N);
        for (let dy = 0; dy < 4; dy++) {
            for (let dx = 0; dx < 4; dx++) {
                const k = ((cy + dy) % N) * N + ((cx + dx) % N);
                U[k] = 0.5 + 0.02 * (hash01(k, 3, 302) - 0.5);
                V[k] = 0.25 + 0.02 * (hash01(k, 4, 302) - 0.5);
            }
        }
    }
    const Du = 0.16; const Dv = 0.08; const F = 0.035; const K = 0.065;
    let U2 = new Float32Array(N * N);
    let V2 = new Float32Array(N * N);
    for (let it = 0; it < 2200; it++) {
        for (let y = 0; y < N; y++) {
            const yN = ((y + N - 1) % N) * N; const yS = ((y + 1) % N) * N; const yC = y * N;
            for (let x = 0; x < N; x++) {
                const xO = (x + N - 1) % N; const xE = (x + 1) % N;
                const i = yC + x;
                const u = U[i]; const v = V[i];
                const lapU = U[yC + xO] + U[yC + xE] + U[yN + x] + U[yS + x] - 4 * u;
                const lapV = V[yC + xO] + V[yC + xE] + V[yN + x] + V[yS + x] - 4 * v;
                const uvv = u * v * v;
                U2[i] = u + Du * lapU - uvv + F * (1 - u);
                V2[i] = v + Dv * lapV + uvv - (F + K) * v;
            }
        }
        [U, U2] = [U2, U];
        [V, V2] = [V2, V];
    }
    let min = Infinity; let max = -Infinity;
    for (const v of V) { if (v < min) min = v; if (v > max) max = v; }
    const salida = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) salida[k] = (V[k] - min) / Math.max(1e-6, max - min);
    patronTuring = { N, datos: salida };
    return patronTuring;
}

function muestraTuring(wx, wy) {
    const { N, datos } = turing();
    const leer = (px, py) => {
        const ix = Math.floor(px); const iy = Math.floor(py);
        const fx = px - ix; const fy = py - iy;
        const at = (a, b) => datos[(((b % N) + N) % N) * N + (((a % N) + N) % N)];
        const arriba = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
        const abajo = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
        return arriba + (abajo - arriba) * fy;
    };
    // Dos lecturas del mismo toro, giradas y a otra escala: rompe la repetición
    // cada 64 celdas sin perder el tamaño de mancha.
    const a = leer(wx / 1.6, wy / 1.6);
    const b = leer((wx * 0.64 - wy * 0.77) / 2.3 + 17.3, (wx * 0.77 + wy * 0.64) / 2.3 + 41.9);
    return 0.62 * a + 0.38 * b;
}

// Densidad de matas: suma de gaussianas con centro, σ y amplitud por celda de
// 14 m del mundo, f = A·exp(−r²/2σ²). Se toma el máximo de las 9 vecinas.
function densidadMatas(wx, wy) {
    const L = 14;
    const cx = Math.floor(wx / L); const cy = Math.floor(wy / L);
    let f = 0;
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            const gx = cx + dx; const gy = cy + dy;
            const ox = (gx + hash01(gx, gy, 311)) * L; const oy = (gy + hash01(gx, gy, 312)) * L;
            const sigma = 2.2 + 2.8 * hash01(gx, gy, 313);
            const A = 0.4 + 0.6 * hash01(gx, gy, 314);
            const r2 = (wx - ox) ** 2 + (wy - oy) ** 2;
            f = Math.max(f, A * Math.exp(-r2 / (2 * sigma * sigma)));
        }
    }
    return f;
}

// Hileras de henequén: parcela de 60 m con orientación propia, calles de 3.2 m
// y plantas cada 1.6 m. Devuelve la posición de la planta más cercana.
function plantaDeHilera(wx, wy) {
    const P = 60;
    const px = Math.floor(wx / P); const py = Math.floor(wy / P);
    const theta = hash01(px, py, 321) * Math.PI;
    const c = Math.cos(theta); const s = Math.sin(theta);
    const lx = c * wx + s * wy; const ly = -s * wx + c * wy;
    const i = Math.round(lx / 1.6); const j = Math.round(ly / 3.2);
    const sx = i * 1.6; const sy = j * 3.2;
    return { wx: c * sx - s * sy, wy: s * sx + c * sy, clave: `${px},${py},${i},${j}` };
}

// ── Rejilla PROPIA de la vegetación baja ───────────────────────────────
//
// Compartía las celdas de los árboles (z21, ~18 m) con sus 16 candidatos: por
// construcción no pasaba de ~490 plantas por hectárea por mucho cupo que se le
// diera — un macollo cada 20 m² —, y eso es lo que se veía a pie: "el zacate y
// los arbustos no se ven densos". Las celdas de z23 (~4.5 m) dan hasta ~7 900
// por hectárea; lo que de verdad se pinta lo fija el cupo por nivel
// (`cupoBajaDe`, arbolesDatos.js), más denso cuanto más cerca.
export const NIVEL_CELDA_BAJA = 23;
// Plantas bajas por hectárea según el nivel de la tesela: más en las finas
// (cercanas), ver `cupoBajaDe` en arbolesDatos.js.
const DENSIDAD_BAJA_HA = { 16: 1500, 17: 1500, 18: 2500, 19: 4000, 20: 6000, 21: 6000 };
export const densidadBajaHa = (z) => DENSIDAD_BAJA_HA[Math.min(21, Math.max(16, z))];
// Sotobosque: bajo el dosel solo arbustos, y ralos (la sombra no deja más).
const P_SOTOBOSQUE = 0.35;
// Separación de un arbusto al TRONCO de un árbol, en fracción de la copa
// propia del árbol: bajo la copa sí, encima del tronco no.
const SEP_TRONCO = 0.18;

// Candidatos por celda baja: el zacate va en manchas (Turing) y el arbusto se
// sortea, así que de cada candidato sobrevive ~1 de 4; con 16 una tesela z20
// no llegaba a su cupo (medido: 1 200/ha de 4 000). Las teselas gruesas no lo
// pagan: el bucle de cada celda corta en cuanto el rango pasa el umbral.
const CANDIDATOS_BAJA = 48;

function muestrearBaja({ cupo, alturas, ancho, alto, metrosTesela, claseEn, arboles, tesela, minimoArbol }) {
    const M = CANDIDATOS_BAJA;
    const celdasLado = 2 ** (NIVEL_CELDA_BAJA - tesela.z);
    const gx0 = tesela.x * celdasLado;
    const gy0 = tesela.y * celdasLado;
    const nGlobal = 2 ** NIVEL_CELDA_BAJA;
    const totalCeldas = celdasLado * celdasLado;
    let sinDosel = 0;
    for (let k = 0; k < alturas.length; k++) {
        if (!(alturas[k] >= minimoArbol(((k % ancho) + 0.5) / ancho, (((k / ancho) | 0) + 0.5) / alto))) sinDosel++;
    }
    // Lo que puede llevar planta: lo abierto entero y el sotobosque en parte.
    const fraccionSinDosel = sinDosel / alturas.length + P_SOTOBOSQUE * (1 - sinDosel / alturas.length);
    // El cupo es para lo ABIERTO: bajo dosel cerrado la tesela se queda con
    // P_SOTOBOSQUE de él. Sin esto el sotobosque llenaba el cupo entero y salía
    // tan tupido como un pastizal.
    cupo = Math.round(cupo * fraccionSinDosel);
    if (cupo === 0) return [];
    const fxMin = tesela.x / 2 ** tesela.z; const fxMax = (tesela.x + 1) / 2 ** tesela.z;
    const fyMin = tesela.y / 2 ** tesela.z; const fyMax = (tesela.y + 1) / 2 ** tesela.z;
    const CELDA = SEPARACION_MIN * RADIO_MAX * 1.6;
    let umbral = Math.min(1, (3 * cupo) / (totalCeldas * M * Math.max(0.02, fraccionSinDosel)));
    for (;;) {
        const cand = [];
        const vistos = new Set();
        for (let j = 0; j < celdasLado; j++) {
            const gy = gy0 + j;
            for (let i = 0; i < celdasLado; i++) {
                const gx = gx0 + i;
                let r = 0;
                for (let k = 0; k < M; k++) {
                    const uk = hash01(gx, gy, (SAL.rango * 64 + k) + SAL_BAJA);
                    r = 1 - (1 - r) * uk ** (1 / (M - k));
                    if (r >= umbral) break;
                    let fx = (gx + hash01(gx, gy, SAL.jx * 64 + k + SAL_BAJA)) / nGlobal;
                    let fy = (gy + hash01(gx, gy, SAL.jy * 64 + k + SAL_BAJA)) / nGlobal;
                    const dentro = (u, v) => {
                        const sx = Math.min(ancho - 1, (u * ancho) | 0);
                        const sy = Math.min(alto - 1, (v * alto) | 0);
                        return !(alturas[sy * ancho + sx] >= minimoArbol(u, v));
                    };
                    let u = (fx - fxMin) / (fxMax - fxMin);
                    let v = (fy - fyMin) / (fyMax - fyMin);
                    const abierto = dentro(u, v);
                    const clase = claseEn(u, v);
                    const tabla = BAJA_POR_CLASE[clase];
                    if (!tabla) continue;
                    const sorteo = hash01(gx, gy, (SAL.especie + 20) * 64 + k + SAL_BAJA);
                    let nombre = tabla[tabla.length - 1][0];
                    if (abierto) {
                        let acumulado = 0;
                        for (const [n, w] of tabla) { acumulado += w; if (sorteo < acumulado) { nombre = n; break; } }
                    } else {
                        // Bajo el dosel: el arbusto de la comunidad, o nada.
                        const arbusto = tabla.find(([n]) => ESPECIES[INDICE_ESPECIE[n]].forma === 'arbusto');
                        if (!arbusto || sorteo >= P_SOTOBOSQUE) continue;
                        nombre = arbusto[0];
                    }
                    const especie = INDICE_ESPECIE[nombre];
                    const { forma } = ESPECIES[especie];
                    const wx = fx * METROS_MERCATOR; const wy = fy * METROS_MERCATOR;
                    const dado = hash01(gx, gy, 331 * 64 + k + SAL_BAJA);
                    if (forma === 'zacate') {
                        const t = muestraTuring(wx, wy);
                        if (dado >= Math.min(1, Math.max(0, (t - 0.32) / 0.3))) continue;
                    } else if (forma === 'mata') {
                        if (dado >= 0.1 + 0.9 * densidadMatas(wx, wy)) continue;
                    } else if (forma === 'arbusto') {
                        if (dado >= 0.55) continue;
                    } else if (forma === 'agave' && clase === CLASE.CULTIVO) {
                        const planta = plantaDeHilera(wx, wy);
                        if (vistos.has(planta.clave)) continue;
                        vistos.add(planta.clave);
                        fx = planta.wx / METROS_MERCATOR; fy = planta.wy / METROS_MERCATOR;
                        if (fx < fxMin || fx >= fxMax || fy < fyMin || fy >= fyMax) continue;
                        u = (fx - fxMin) / (fxMax - fxMin);
                        v = (fy - fyMin) / (fyMax - fyMin);
                        if (!abierto || !dentro(u, v) || claseEn(u, v) !== CLASE.CULTIVO) continue;
                    }
                    const e = ESPECIES[especie];
                    const altoPlanta = e.alto[0] + (e.alto[1] - e.alto[0]) * hash01(gx, gy, SAL.altura * 64 + k + SAL_BAJA);
                    const propio = altoPlanta * (e.ancho[0] + (e.ancho[1] - e.ancho[0]) * hash01(gx, gy, SAL.copa * 64 + k + SAL_BAJA));
                    cand.push({
                        gx, gy, k, rango: r, fx, fy, especie, altoPlanta, propio,
                        xm: u * metrosTesela, ym: v * metrosTesela,
                    });
                }
            }
        }
        cand.sort((a, b) => (a.rango - b.rango) || (a.gx - b.gx) || (a.gy - b.gy) || (a.k - b.k));
        // Separación con los ÁRBOLES ya elegidos y entre sí (ver SEPARACION_MIN).
        const rejilla = new Map();
        const meter = (o) => {
            const clave = Math.floor(o.xm / CELDA) * 65536 + Math.floor(o.ym / CELDA);
            const lista = rejilla.get(clave);
            if (lista) lista.push(o); else rejilla.set(clave, [o]);
        };
        for (const a of arboles) meter({ xm: a.xm, ym: a.ym, propio: a.propio, arbol: true });
        const elegidas = [];
        for (const c of cand) {
            const cx = Math.floor(c.xm / CELDA); const cy = Math.floor(c.ym / CELDA);
            let libre = true;
            for (let dy = -1; dy <= 1 && libre; dy++) {
                for (let dx = -1; dx <= 1 && libre; dx++) {
                    for (const o of rejilla.get((cx + dx) * 65536 + (cy + dy)) ?? []) {
                        const sep = o.arbol
                            ? SEP_TRONCO * o.propio + 0.5 * c.propio
                            : SEPARACION_MIN * Math.max(c.propio, o.propio);
                        if ((c.xm - o.xm) ** 2 + (c.ym - o.ym) ** 2 < sep * sep) { libre = false; break; }
                    }
                }
            }
            if (!libre) continue;
            elegidas.push(c);
            meter(c);
            if (elegidas.length >= cupo) break;
        }
        if (elegidas.length >= cupo || umbral >= 1) {
            return elegidas.map((c) => ({
                lng: c.fx * 360 - 180,
                lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * c.fy))) * 180) / Math.PI,
                radio: c.propio,
                alto: c.altoPlanta,
                densidad: 0,
                fundidos: 1,
                especie: c.especie,
                forma: hash01(c.gx, c.gy, SAL.forma * 64 + c.k + SAL_BAJA),
            }));
        }
        umbral = Math.min(1, umbral * 2);
    }
}
