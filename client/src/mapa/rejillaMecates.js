// Rejilla de MECATES dentro de una parcela trazada: los cuadros de 20 × 20 m
// que la componen, recortados al contorno.
//
// Sirve para ver la superficie, no solo leerla. "18 mecates" es un número;
// dieciocho cuadros dibujados sobre el terreno es una cantidad de tierra que
// se reconoce, que es como se mide la milpa.
//
// ── Se recorta al polígono, no se dibuja la caja entera ─────────────────────
//
// Se generan líneas que cruzan el rectángulo que envuelve la parcela y de cada
// una se conservan SOLO los tramos interiores, por regla par-impar: se cortan
// contra todos los lados, se ordenan los cortes y se pintan los tramos
// alternos. Es el algoritmo de barrido de toda la vida, y funciona igual con
// polígonos cóncavos —una parcela con una entrante es de lo más normal— sin
// necesitar triangulación.
import { MECATE_LADO_M } from './mecates';
import { pointInRing } from './geo';

// Techo de LÍNEAS de barrido, no de celdas.
//
// Antes se contaba el PRODUCTO de la caja envolvente (ancho x alto en celdas) y
// eso suprimía la rejilla en parcelas perfectamente válidas: una franja
// diagonal de 283 mecates metida en una caja de 2 x 2 km da 10 000 celdas de
// caja y se quedaba sin rejilla sin ninguna razón — el usuario veía "no salen
// los recuadros" y parecía otro fallo distinto.
//
// El coste real del barrido no es el producto sino la SUMA: se recorre una
// línea por cada múltiplo de 20 m en cada eje. Esa misma franja son 200 líneas,
// trabajo trivial. Contando lo que de verdad cuesta, el techo puede ser mucho
// más holgado y dejar de castigar formas alargadas.
//
// 2000 líneas equivalen a una extensión de 40 km por eje: mucho más de lo que
// puede medir una parcela (el tope son 100 ha, ver MAX_MECATES_PARCELA), así
// que en la práctica solo actúa como red de seguridad.
export const MAX_LINEAS_REJILLA = 2000;

const aRadianes = (g) => (g * Math.PI) / 180;
const metrosPorGradoLat = (lat) => {
    const r = aRadianes(lat);
    return 111132.92 - 559.82 * Math.cos(2 * r) + 1.175 * Math.cos(4 * r) - 0.0023 * Math.cos(6 * r);
};
const metrosPorGradoLng = (lat) => {
    const r = aRadianes(lat);
    return 111412.84 * Math.cos(r) - 93.5 * Math.cos(3 * r) + 0.118 * Math.cos(5 * r);
};

// ── Grados ↔ metros LOCALES de la rejilla, con GIRO ─────────────────────────
//
// Toda la aritmética de barrido/columna/fila de este archivo (más abajo) está
// escrita en un plano cartesiano de toda la vida: eje X = este, eje Y = norte.
// Girar la rejilla no significa reescribir esa aritmética — significa que el
// plano en el que vive YA NO coincide con el este/norte real, sino que está
// `angulo` radianes girado respecto a él.
//
// `aLocal` deshace ese giro al entrar (mundo real → plano de la rejilla, sin
// rotar) y `aMundo` lo aplica al salir (plano de la rejilla → mundo real). Con
// eso, TODO lo que hay entre una llamada y otra —columnas, filas, la propia
// clave "col,fila"— sigue siendo exactamente el código de siempre, ajeno a
// que exista un ángulo: la clave sigue nombrando una celda del plano LOCAL,
// nunca una posición del mundo. `angulo = 0` dobla a la identidad — ninguna
// parcela existente nota el cambio.
function fabricarConversion(lngO, latO, mLng, mLat, angulo) {
    const cos = Math.cos(angulo), sin = Math.sin(angulo);
    const aLocal = ([lng, lat]) => {
        const x = (lng - lngO) * mLng;
        const y = (lat - latO) * mLat;
        // Rotación inversa (-angulo): del mundo real al plano sin girar.
        return [x * cos + y * sin, -x * sin + y * cos];
    };
    const aMundo = (x, y) => {
        // Rotación directa (+angulo): del plano sin girar al mundo real.
        const xr = x * cos - y * sin;
        const yr = x * sin + y * cos;
        return [lngO + xr / mLng, latO + yr / mLat];
    };
    return { aLocal, aMundo };
}

/**
 * Segmentos de la rejilla de mecates, en [lng, lat].
 *
 * @param {Array<[number, number]>} anillo  vértices del polígono (sin repetir
 *        el primero al final)
 * @param {[number, number]} [origen]  ancla de la rejilla — MISMO parámetro y
 *        mismo valor por defecto (el primer vértice) que `celdasMecate`. Antes
 *        cada función se inventaba su propia ancla (esta, el centroide;
 *        `celdasMecate`, el primer vértice) y como las dos rejillas no
 *        coincidían, la línea blanca que se veía en pantalla y la celda que de
 *        verdad se pintaba al tocar quedaban desalineadas — reportado con
 *        capturas ("no coincide con la rejilla"). Compartir ancla es lo que
 *        hace que sean la MISMA rejilla, no dos parecidas.
 * @param {number} [angulo]  giro de la rejilla en RADIANES respecto al norte,
 *        alrededor de `origen` — ver `aLocal`/`aMundo` más abajo. 0 por
 *        defecto: toda parcela existente sigue exactamente igual.
 * @returns {Array<[[number, number], [number, number]]>} lista de segmentos, o
 *          [] si la parcela es demasiado grande para que la rejilla signifique
 *          algo (ver MAX_LINEAS_REJILLA)
 */
export function segmentosRejilla(anillo, origen, angulo = 0) {
    if (!Array.isArray(anillo) || anillo.length < 3) return [];

    // Se trabaja en METROS planos respecto al ORIGEN (no al centroide del
    // polígono — ver el comentario del parámetro de arriba). A escala de
    // parcela el error de aplanar es despreciable (mismo razonamiento que en
    // mecates.js) y así la rejilla es de cuadros de verdad, no de grados —que
    // a esta latitud darían rectángulos un 6% más anchos que altos—.
    const [lngO, latO] = origen ?? anillo[0];
    const mLat = metrosPorGradoLat(latO);
    const mLng = metrosPorGradoLng(latO);

    const { aLocal, aMundo } = fabricarConversion(lngO, latO, mLng, mLat, angulo);
    const aMetros = aLocal;
    const aGrados = aMundo;

    const poli = anillo.map(aMetros);

    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const [x, y] of poli) {
        if (x < xMin) xMin = x; if (x > xMax) xMax = x;
        if (y < yMin) yMin = y; if (y > yMax) yMax = y;
    }

    const L = MECATE_LADO_M;
    const lineas = Math.ceil((xMax - xMin) / L) + Math.ceil((yMax - yMin) / L);
    if (!Number.isFinite(lineas) || lineas > MAX_LINEAS_REJILLA) return [];

    // Las líneas se anclan a un múltiplo exacto de 20 m desde el ORIGEN, no al
    // borde del rectángulo envolvente: así los cuadros no se desplazan al
    // añadir o quitar una esquina, y coinciden exactas con las de
    // `celdasMecate` sobre la misma ancla.
    const desde = (v) => Math.ceil(v / L) * L;

    const segmentos = [];

    // Líneas horizontales (constantes en y) y verticales (constantes en x).
    // El mismo barrido sirve para las dos intercambiando ejes, así que se hace
    // una vez con un indicador en vez de duplicar el código.
    for (const horizontal of [true, false]) {
        const inicio = horizontal ? desde(yMin) : desde(xMin);
        const fin = horizontal ? yMax : xMax;

        for (let c = inicio; c < fin; c += L) {
            const cortes = [];

            for (let i = 0; i < poli.length; i++) {
                const [ax, ay] = poli[i];
                const [bx, by] = poli[(i + 1) % poli.length];
                const a = horizontal ? ay : ax;
                const b = horizontal ? by : bx;

                // El lado cruza la línea de barrido. La comparación es
                // asimétrica (uno estricto, otro no) A PROPÓSITO: es lo que
                // hace que un vértice justo sobre la línea cuente una sola vez
                // y la regla par-impar no se descuadre.
                if ((a <= c && b > c) || (b <= c && a > c)) {
                    const t = (c - a) / (b - a);
                    cortes.push(horizontal ? ax + (bx - ax) * t : ay + (by - ay) * t);
                }
            }

            cortes.sort((p, q) => p - q);
            // Tramos alternos: dentro, fuera, dentro…
            for (let i = 0; i + 1 < cortes.length; i += 2) {
                const d = cortes[i], e = cortes[i + 1];
                // Tramos de menos de medio metro son ruido de esquina: se ven
                // como puntos sueltos pegados al contorno.
                if (e - d < 0.5) continue;
                segmentos.push(horizontal
                    ? [aGrados(d, c), aGrados(e, c)]
                    : [aGrados(c, d), aGrados(c, e)]);
            }
        }
    }

    return segmentos;
}

// ── Celdas de mecate, para asignarles cultivo ───────────────────────────────
//
// `segmentosRejilla` de arriba dibuja la rejilla; esto devuelve los CUADROS con
// identidad propia, que es lo que hace falta para pintar cada mecate de un
// cultivo distinto.
//
// ── Por qué el ancla es un punto fijo guardado, y no el centro ──────────────
//
// La clave de cada celda ("col,fila") tiene que sobrevivir a que la parcela se
// vuelva a abrir, o el reparto de cultivos apuntaría a otros cuadros. Anclar la
// rejilla al centro del polígono —como hace el barrido— no vale para eso: si se
// añade o mueve una esquina, el centro se desplaza y TODAS las claves cambian.
//
// Anclar a un origen "absoluto" (metros desde el meridiano) tampoco: la escala
// depende de la latitud de referencia, y a 9 millones de metros del meridiano
// una variación mínima de esa escala desplaza la rejilla varias celdas.
//
// Así que el ancla es un punto FIJO que se guarda con la parcela (por defecto su
// primer vértice). Mientras ese punto no cambie, la celda "12,7" es siempre el
// mismo trozo de tierra, se edite lo que se edite.

/**
 * Cuadros de mecate cuyo CENTRO cae dentro del polígono.
 *
 * La regla del centro es deliberada: simple, estable y no depende de cuánto
 * solape un cuadro con el borde. Su consecuencia hay que contarla en la UI —
 * la suma de celdas no cuadra al metro con la superficie geodésica, que sigue
 * siendo la cifra buena (ver areaPoligonoM2 en utils/mecates.js). Los cuadros
 * a medias del borde quedan fuera del reparto.
 *
 * @param {Array<[number, number]>} anillo  vértices [lng, lat]
 * @param {[number, number]} [origen]  ancla de la rejilla; por defecto el primer
 *        vértice. Guárdalo junto a la parcela y vuelve a pasarlo al reabrirla.
 * @param {number} [angulo]  giro de la rejilla en radianes — ver
 *        `fabricarConversion` más arriba. 0 por defecto.
 * @returns {Array<{clave: string, centro: [number, number], esquinas: Array<[number, number]>}>}
 */
export function celdasMecate(anillo, origen, angulo = 0) {
    if (!Array.isArray(anillo) || anillo.length < 3) return [];
    const [lngO, latO] = origen ?? anillo[0];

    // Escala tomada en la latitud del ORIGEN, no en la del centro: así solo
    // depende del ancla, que es fija.
    const mLat = metrosPorGradoLat(latO);
    const mLng = metrosPorGradoLng(latO);
    const { aLocal: aMetros, aMundo: aGrados } = fabricarConversion(lngO, latO, mLng, mLat, angulo);

    const L = MECATE_LADO_M;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const v of anillo) {
        const [x, y] = aMetros(v);
        if (x < xMin) xMin = x; if (x > xMax) xMax = x;
        if (y < yMin) yMin = y; if (y > yMax) yMax = y;
    }

    // Misma guarda que el barrido, y por el mismo motivo: acotar el trabajo sin
    // castigar a las parcelas alargadas.
    const lineas = Math.ceil((xMax - xMin) / L) + Math.ceil((yMax - yMin) / L);
    if (!Number.isFinite(lineas) || lineas > MAX_LINEAS_REJILLA) return [];

    const colMin = Math.floor(xMin / L), colMax = Math.floor(xMax / L);
    const filaMin = Math.floor(yMin / L), filaMax = Math.floor(yMax / L);

    const celdas = [];
    for (let col = colMin; col <= colMax; col++) {
        for (let fila = filaMin; fila <= filaMax; fila++) {
            const cx = (col + 0.5) * L;
            const cy = (fila + 0.5) * L;
            const centro = aGrados(cx, cy);
            if (!pointInRing(centro[0], centro[1], anillo)) continue;

            celdas.push({
                clave: `${col},${fila}`,
                centro,
                esquinas: [
                    aGrados(col * L, fila * L),
                    aGrados((col + 1) * L, fila * L),
                    aGrados((col + 1) * L, (fila + 1) * L),
                    aGrados(col * L, (fila + 1) * L),
                ],
            });
        }
    }
    return celdas;
}

/**
 * Qué celda le toca a un punto, sin recorrer la lista.
 *
 * Es la inversa de `celdasMecate` y comparte su ancla y su escala, así que las
 * claves coinciden por construcción. Existe porque pintar arrastrando el dedo
 * dispara un evento por movimiento: buscar la celda probando punto-en-polígono
 * contra las 2500 posibles sería inviable a 60 fps, y esto es aritmética suelta.
 *
 * OJO: devuelve la celda de la rejilla infinita, sin comprobar si pertenece a la
 * parcela. Quien pinta debe contrastarla con las claves de `celdasMecate`.
 *
 * @param {number} [angulo]  MISMO ángulo con el que se armó la rejilla que se
 *        está tocando (ver `fabricarConversion`) — si no coincide, el toque
 *        resuelve contra una rejilla girada distinta de la que se ve pintada.
 */
export function claveDeCelda([lng, lat], origen, angulo = 0) {
    const [lngO, latO] = origen;
    const { aLocal } = fabricarConversion(lngO, latO, metrosPorGradoLng(latO), metrosPorGradoLat(latO), angulo);
    const [x, y] = aLocal([lng, lat]);
    return `${Math.floor(x / MECATE_LADO_M)},${Math.floor(y / MECATE_LADO_M)}`;
}

// ── Micromecates: relleno del borde y subdivisión manual ────────────────────
//
// `celdasMecate` de arriba solo cuenta un cuadro de 20×20 si su CENTRO cae
// dentro del contorno — sencillo y estable (ver el comentario de esa
// función), pero un borde irregular siempre deja una franja real de tierra
// sin cuadro que la represente ("área muerta": tierra de la parcela que
// nunca se puede pintar). Y aparte de eso, a veces conviene partir un mecate
// entero en dos cultivos aunque no esté en el borde.
//
// La solución para las dos cosas es la MISMA operación —partir un cuadro en
// sus 4 cuadrantes— aplicada en dos momentos distintos:
//   · Automático, solo en el borde: `microceldasBorde` intenta cuadrantes
//     cada vez más chicos SOLO donde `celdasMecate` no puso nada, hasta que
//     el centro del cuadrante cae dentro o se llega al tope de profundidad.
//   · Manual, en cualquier mecate: `subdividirCelda`, que el usuario dispara
//     tocando "Expandir" sobre un cuadro ya elegido (ver PintorMecates.jsx).
//
// El límite ("fractal, pero hasta un límite") es PROFUNDIDAD_MAX_BORDE para
// el relleno automático, y el propio PintorMecates.jsx decide hasta qué
// profundidad de clave sigue ofreciendo "Expandir" a mano — las dos usan la
// misma función de cuadrantes, así que el límite es solo "cuántas veces se
// llama", no una regla aparte.
//
// Al llegar al tope todavía puede quedar un cuadrante MIXTO (ni todo dentro
// ni todo fuera) — antes eso era "área muerta" y se descartaba entero. Ahora
// se ACEPTA el CUADRADO tal cual, aunque se desborde un poco del contorno:
// un mini-mecate más chico en vez de nada. A propósito NO se recorta a la
// forma exacta del contorno (triángulo, lo que toque) — un mecate sigue
// siendo un cuadrado que alguien puede replantear con cinta en el terreno,
// no una figura irregular con la que no se puede trabajar.
const PROFUNDIDAD_MAX_BORDE = 3; // 20 m → 10 m → 5 m → 2.5 m, y ahí se acepta tal cual

const centroDeEsquinas = (esquinas) => {
    let sx = 0, sy = 0;
    for (const [x, y] of esquinas) { sx += x; sy += y; }
    return [sx / esquinas.length, sy / esquinas.length];
};

/**
 * Los 4 cuadrantes de una celda, dado el array `esquinas` de CUALQUIER celda
 * (mecate completo o micromecate — no le importa el tamaño). Orden fijo:
 * 0 = abajo-izq, 1 = abajo-der, 2 = arriba-der, 3 = arriba-izq — el mismo
 * orden en que `celdasMecate` arma las esquinas de un mecate.
 *
 * Funciona interpolando directo EN GRADOS, sin volver a pasar por metros: la
 * proyección local de esta función es afín (una escala fija por eje, ver el
 * comentario de cabecera del archivo), y una transformación afín conserva los
 * puntos medios — el punto medio en grados ES el punto medio real en metros.
 */
export function cuadrantes(esquinas) {
    const [p0, p1, p2, p3] = esquinas;
    const medio = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const abajo = medio(p0, p1), derecha = medio(p1, p2), arriba = medio(p2, p3), izquierda = medio(p3, p0);
    const centro = medio(abajo, arriba);
    return [
        [p0, abajo, centro, izquierda],
        [abajo, p1, derecha, centro],
        [centro, derecha, p2, arriba],
        [izquierda, centro, arriba, p3],
    ];
}

/**
 * `n` franjas de una celda, dado el array `esquinas` en el mismo orden que
 * `cuadrantes` (0 = abajo-izq, 1 = abajo-der, 2 = arriba-der, 3 = arriba-izq).
 *
 * `eje === 'h'`: cortes HORIZONTALES — franjas apiladas de abajo a arriba
 * (interpola los lados izquierdo p0-p3 y derecho p1-p2).
 * `eje === 'v'`: cortes VERTICALES — franjas una al lado de la otra, de
 * izquierda a derecha (interpola los lados de abajo p0-p1 y de arriba p3-p2).
 *
 * Misma base que `cuadrantes`: interpolar en GRADOS es válido porque la
 * proyección local es afín (ver el comentario de cabecera del archivo).
 */
export function franjas(esquinas, n, eje) {
    const [p0, p1, p2, p3] = esquinas;
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const bordeA = eje === 'h'
        ? Array.from({ length: n + 1 }, (_, i) => lerp(p0, p3, i / n))
        : Array.from({ length: n + 1 }, (_, i) => lerp(p0, p1, i / n));
    const bordeB = eje === 'h'
        ? Array.from({ length: n + 1 }, (_, i) => lerp(p1, p2, i / n))
        : Array.from({ length: n + 1 }, (_, i) => lerp(p3, p2, i / n));
    return Array.from({ length: n }, (_, i) => (eje === 'h'
        ? [bordeA[i], bordeB[i], bordeB[i + 1], bordeA[i + 1]]
        : [bordeA[i], bordeA[i + 1], bordeB[i + 1], bordeB[i]]));
}

// Cada preset registra sus sufijos de clave (fijos, en orden) y cómo se
// calcula. Se indexa por "tipo" porque una celda-padre solo se expande con
// UNO —el que quede guardado en `expandidas`—, así que no hay ambigüedad
// aunque dos tipos reusen el mismo sufijo (p. ej. "h0" en mitadH y en
// franjasH): quien decide cuál aplicar es siempre `expandidas[clave]`.
const PARTICIONES = {
    cuadrantes: (esquinas) => cuadrantes(esquinas).map((esq, i) => ({ sufijo: String(i), esquinas: esq })),
    mitadH: (esquinas) => franjas(esquinas, 2, 'h').map((esq, i) => ({ sufijo: `h${i}`, esquinas: esq })),
    mitadV: (esquinas) => franjas(esquinas, 2, 'v').map((esq, i) => ({ sufijo: `v${i}`, esquinas: esq })),
    franjasH: (esquinas) => franjas(esquinas, 4, 'h').map((esq, i) => ({ sufijo: `h${i}`, esquinas: esq })),
    franjasV: (esquinas) => franjas(esquinas, 4, 'v').map((esq, i) => ({ sufijo: `v${i}`, esquinas: esq })),
};

/**
 * Presets de partición que ofrece el pintor (ver PintorMecates.jsx), en el
 * orden en que se muestran. `niveles` es cuántos "de golpe" en profundidad de
 * clave consume el preset — todos gastan 1, salvo el compuesto "16 en
 * cuadrícula" que el propio pintor arma aplicando `cuadrantes` dos veces (no
 * es un tipo de `PARTICIONES`, así que no vive aquí).
 */
export const PRESETS_PARTICION = [
    { tipo: 'cuadrantes', etiqueta: 'En 4 (cuadro)', niveles: 1 },
    { tipo: 'mitadH', etiqueta: 'A la mitad ↕', niveles: 1 },
    { tipo: 'mitadV', etiqueta: 'A la mitad ↔', niveles: 1 },
    { tipo: 'franjasH', etiqueta: 'En 4 franjas ↕', niveles: 1 },
    { tipo: 'franjasV', etiqueta: 'En 4 franjas ↔', niveles: 1 },
];

/**
 * Parte UNA celda (mecate completo o micromecate) en los hijos que le tocan
 * según `tipo` (ver `PARTICIONES`), con clave `${clave}:${sufijo}`. Es la
 * operación que dispara "Partir" — a mano, sobre una celda que el usuario ya
 * eligió (ver PintorMecates.jsx).
 */
export function subdividirCelda(celda, tipo = 'cuadrantes') {
    const partir = PARTICIONES[tipo] ?? PARTICIONES.cuadrantes;
    return partir(celda.esquinas).map(({ sufijo, esquinas }) => ({
        clave: `${celda.clave}:${sufijo}`,
        centro: centroDeEsquinas(esquinas),
        esquinas,
    }));
}

/**
 * Normaliza `rejilla_meta.expandidas` a `{clave: tipo}`. Acepta el formato
 * legado (array de claves, todas partidas en cuadrantes porque era la única
 * opción que existía) y el formato nuevo (ya `{clave: tipo}`), para que las
 * parcelas guardadas antes de que hubiera más de un preset se sigan viendo
 * exactamente igual.
 */
export function normalizarExpandidas(valor) {
    if (!valor) return {};
    if (Array.isArray(valor)) return Object.fromEntries(valor.map((clave) => [clave, 'cuadrantes']));
    return valor;
}

/**
 * Micromecates que rellenan el borde: los cuadros de 20×20 que `celdasMecate`
 * descartó (centro fuera del contorno) pero cuyo cuadro sí toca tierra real
 * de la parcela. Se intenta partir en cuadrantes de 10 m y, si hace falta, de
 * 5 m — nunca más profundo que eso (PROFUNDIDAD_MAX_BORDE).
 *
 * @param {Array<[number, number]>} anillo
 * @param {[number, number]} origen  MISMO ancla que `celdasMecate`
 * @param {Set<string>} clavesCompletas  claves que YA cubre `celdasMecate` —
 *        se saltan, no hace falta rellenarlas.
 * @param {number} [angulo]  MISMO ángulo que `celdasMecate`/`segmentosRejilla`
 *        para esta parcela (ver `fabricarConversion`).
 * @returns {Array<{clave, centro, esquinas}>}
 */
export function microceldasBorde(anillo, origen, clavesCompletas, angulo = 0) {
    if (!Array.isArray(anillo) || anillo.length < 3) return [];
    const [lngO, latO] = origen ?? anillo[0];
    const mLat = metrosPorGradoLat(latO);
    const mLng = metrosPorGradoLng(latO);
    const { aLocal: aMetros, aMundo: aGrados } = fabricarConversion(lngO, latO, mLng, mLat, angulo);

    const L = MECATE_LADO_M;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const v of anillo) {
        const [x, y] = aMetros(v);
        if (x < xMin) xMin = x; if (x > xMax) xMax = x;
        if (y < yMin) yMin = y; if (y > yMax) yMax = y;
    }
    // Misma guarda que celdasMecate/segmentosRejilla, y el mismo rango de
    // col/fila: cualquier cuadro que toque el contorno cae por fuerza dentro
    // de la caja envolvente de la propia parcela, así que no hace falta
    // margen extra.
    const lineas = Math.ceil((xMax - xMin) / L) + Math.ceil((yMax - yMin) / L);
    if (!Number.isFinite(lineas) || lineas > MAX_LINEAS_REJILLA) return [];

    const colMin = Math.floor(xMin / L), colMax = Math.floor(xMax / L);
    const filaMin = Math.floor(yMin / L), filaMax = Math.floor(yMax / L);

    const microceldas = [];
    for (let col = colMin; col <= colMax; col++) {
        for (let fila = filaMin; fila <= filaMax; fila++) {
            const clave = `${col},${fila}`;
            if (clavesCompletas.has(clave)) continue; // ya es un mecate completo

            const esquinas = [
                aGrados(col * L, fila * L),
                aGrados((col + 1) * L, fila * L),
                aGrados((col + 1) * L, (fila + 1) * L),
                aGrados(col * L, (fila + 1) * L),
            ];
            // Si NINGUNA esquina cae dentro del contorno, este cuadro no
            // toca tierra de la parcela — no hay nada que rescatar aquí.
            if (!tocaTierra(esquinas, anillo)) continue;

            subdividirParaBorde(clave, esquinas, anillo, 0, microceldas);
        }
    }
    return microceldas;
}

// ¿El cuadro toca tierra de la parcela DE VERDAD? Cada esquina se prueba un
// poco hacia el centro del propio cuadro: un cuadro que solo COMPARTE la
// línea del contorno (rejilla alineada a los lados, el "ajuste automático")
// tenía las esquinas justo encima de esa línea, `pointInRing` las daba por
// dentro según el redondeo, y salía una escalera de micromecates por fuera
// de cada lado (reportado; prueba: rejilla_borde_alineada.check.mjs).
const ACERCAR_AL_CENTRO = 0.1;
function tocaTierra(esquinas, anillo) {
    const [cx, cy] = centroDeEsquinas(esquinas);
    return esquinas.some(([lng, lat]) => pointInRing(
        lng + (cx - lng) * ACERCAR_AL_CENTRO,
        lat + (cy - lat) * ACERCAR_AL_CENTRO,
        anillo,
    ));
}

function subdividirParaBorde(claveBase, esquinas, anillo, profundidad, salida) {
    cuadrantes(esquinas).forEach((esq, i) => {
        const centro = centroDeEsquinas(esq);
        const clave = `${claveBase}:${i}`;
        const centroDentro = pointInRing(centro[0], centro[1], anillo);

        // Centro dentro (caso normal), o ya se llegó al tope de profundidad:
        // se acepta el CUADRADO tal cual, sin recortarlo a la forma exacta
        // del contorno — puede desbordarse un poco, pero sigue siendo un
        // mecate cuadrado, medible con cinta, no una figura irregular.
        if (centroDentro || profundidad + 1 >= PROFUNDIDAD_MAX_BORDE) {
            // Con el centro afuera Y ya en el tope, solo vale la pena si el
            // cuadrado todavía toca tierra real — si no, es área muerta de
            // a de veras y no hay nada que rescatar.
            if (centroDentro || tocaTierra(esq, anillo)) {
                salida.push({ clave, centro, esquinas: esq });
            }
            return;
        }

        // Ni el centro cae dentro. Si ninguna esquina toca tierra tampoco,
        // esto sí es área muerta de a de veras — nada que rescatar, ni
        // vale la pena bajar más fino aquí.
        if (!tocaTierra(esq, anillo)) return;

        subdividirParaBorde(clave, esq, anillo, profundidad + 1, salida);
    });
}

/**
 * Aplica las particiones manuales sobre la lista base de celdas (mecates
 * completos + micromecates de borde) y devuelve las celdas HOJA — las que de
 * verdad se pintan. Una celda partida (su clave es una llave de `expandidas`)
 * desaparece de la lista y en su lugar aparecen los hijos del preset con el
 * que se partió (`expandidas[clave]`, ver `PARTICIONES`); si un hijo TAMBIÉN
 * está partido, se repite con él (por eso "expandidas" puede tener
 * profundidad — quien decide hasta dónde se ofrece seguir es la UI, no esta
 * función).
 *
 * @param {Array<{clave, centro, esquinas}>} celdasBase
 * @param {Object<string,string>|Array<string>} expandidas  `{clave: tipo}`, o
 *        el formato legado (array de claves, ver `normalizarExpandidas`)
 */
export function hojasVisibles(celdasBase, expandidas) {
    const mapa = normalizarExpandidas(expandidas);
    if (Object.keys(mapa).length === 0) return celdasBase;
    const resultado = [];
    const visitar = (celda) => {
        const tipo = mapa[celda.clave];
        if (tipo) {
            subdividirCelda(celda, tipo).forEach(visitar);
        } else {
            resultado.push(celda);
        }
    };
    celdasBase.forEach(visitar);
    return resultado;
}


/**
 * Los mecates de una parcela ya guardada, listos para pintar.
 *
 * Reconstruye la rejilla igual que lo hace el pintor —mecates de 20×20,
 * micromecates de borde y las expansiones manuales— y les cuelga el color
 * del cultivo que cada uno tenga asignado.
 *
 * Vive aquí y no en el pintor porque la vista previa de Mis Parcelas
 * necesita exactamente lo mismo: si cada pantalla se lo armara por su
 * cuenta, un cambio en la regla de la rejilla dejaría a una de las dos
 * dibujando celdas que no coinciden con las que se guardaron. El ancla es
 * `vertices[0]`, la misma que usa el backend.
 *
 * @param vertices  anillo de la parcela, [[lng,lat], …]
 * @param celdas    {clave: cultivoId} — lo que devuelve la API
 * @param expandidas claves partidas a mano (rejilla_meta.expandidas)
 * @param colorDe   (cultivoId) => color; quien llama decide la paleta
 * @param angulo    giro de la rejilla en radianes (rejilla_meta.angulo,
 *        puesto al "Rotar el trazo" — ver MapPage.jsx). 0 por defecto.
 */
export function mecatesPintados(vertices, celdas, expandidas, colorDe, angulo = 0) {
    if (!Array.isArray(vertices) || vertices.length < 3) return [];
    const origen = vertices[0];
    const completas = celdasMecate(vertices, origen, angulo);
    const clavesCompletas = new Set(completas.map((c) => c.clave));
    const base = [...completas, ...microceldasBorde(vertices, origen, clavesCompletas, angulo)];
    const hojas = hojasVisibles(base, expandidas);
    const porClave = new Map(hojas.map((c) => [c.clave, c]));

    return Object.entries(celdas ?? {})
        .filter(([clave]) => porClave.has(clave))
        .map(([clave, valor]) => {
            // La API devuelve {cultivo_id, area_m2}; el pintor, el id pelado.
            // Se admiten las dos formas para que este helper sirva a ambos.
            //
            // Con `valor?.cultivo_id ?? valor`, un mecate guardado SIN
            // cultivo ({cultivo_id: null}) devolvía el OBJETO entero: la capa
            // 3D lo tomaba por un cultivo sin nombre y le sembraba surcos con
            // el perfil por defecto. Así se veían "cultivados" los mecates
            // sin usar, con su insignia de "no se siembra" encima.
            const cultivoId = valor !== null && typeof valor === 'object'
                ? (valor.cultivo_id ?? null) : (valor ?? null);
            return {
                clave,
                esquinas: porClave.get(clave).esquinas,
                color: colorDe(cultivoId),
                // Para sembrar los surcos a escala (utils/cultivosSurcos.js):
                // qué cultivo, y la rejilla (giro y ancla) a la que se alinean.
                cultivoId,
                // Sin usar: sin relleno ni surcos, solo la división blanca.
                sinUsar: cultivoId == null,
                angulo,
                origen,
            };
        });
}
