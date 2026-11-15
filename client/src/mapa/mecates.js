// Superficie de una parcela trazada en el mapa, expresada en MECATES.
//
// ── Por qué mecates y no hectáreas ──────────────────────────────────────────
//
// El mecate es la unidad con la que se mide y se habla de la tierra en la
// milpa yucateca: un cuadro de 20 × 20 m, o sea 400 m². Una parcela se piensa
// en mecates, no en hectáreas ni en metros cuadrados, así que la cifra que se
// enseña primero tiene que ser esa. El área en m² se conserva porque es lo que
// consume el dimensionamiento (app/calculos en el backend), pero es el dato
// secundario de cara al usuario.
//
// ── El área se calcula en METROS, no sobre lng/lat planos ───────────────────
//
// Tratar lng/lat como si fueran metros da un error grosero: a la latitud de
// Yucatán (~20.7°) un grado de longitud mide un 6.4% menos que uno de latitud,
// así que una parcela cuadrada saldría un 6.4% más grande de lo que es. Sobre
// una parcela de 20 mecates eso pasa del mecate de diferencia — se nota y se
// reclama.
//
// Se proyecta a metros con los coeficientes WGS84 y se aplica la fórmula del
// cordón (shoelace). Se probó antes el exceso esférico —la fórmula que usan
// PostGIS y Turf— y daba un sesgo SISTEMÁTICO de +0.45%: la esfera de radio
// medio estira el grado de latitud un 0.56% frente al elipsoide real. Sobre
// 400 mecates eso son casi 2 mecates de más, siempre en la misma dirección.
//
// Para una parcela de unos cientos de metros esta proyección local es más
// exacta que la esférica, porque el error de aplanar crece con el TAMAÑO del
// polígono (despreciable a esta escala) mientras que el de la esfera es
// constante y no se va nunca.

// Metros por grado en el elipsoide WGS84, en función de la latitud. Es el
// desarrollo en serie estándar; los términos que se omiten valen menos de un
// milímetro por grado.
// Exportadas (antes privadas): las necesita también MapPage.jsx para medir
// el ÁNGULO del gesto de "Rotar el trazo" en metros reales — duplicar esta
// fórmula ahí sería la misma clase de error que ya costó caro con el Kc
// ponderado (dos sitios calculando lo mismo, que un día divergen).
export const metrosPorGradoLat = (lat) => {
    const r = aRadianes(lat);
    return 111132.92 - 559.82 * Math.cos(2 * r) + 1.175 * Math.cos(4 * r) - 0.0023 * Math.cos(6 * r);
};

export const metrosPorGradoLng = (lat) => {
    const r = aRadianes(lat);
    return 111412.84 * Math.cos(r) - 93.5 * Math.cos(3 * r) + 0.118 * Math.cos(5 * r);
};

// Radio medio de la Tierra (WGS84). Solo lo usa `distanciaM`, donde el sesgo
// de la esfera es irrelevante: sirve para textos de longitud, no para superficie.
const RADIO_TIERRA_M = 6371008.8;

/**
 * Techo de una parcela, en mecates. 2500 mecates son 100 ha.
 *
 * Existe porque sin él se podían trazar "parcelas" de 228 000 ha que abarcaban
 * Mérida, Progreso y media docena de comisarías (reportado con captura, y sí:
 * el panel decía "5 703 578 mecates" tan contento). Eso no es una parcela y
 * además rompe todo lo que viene después: el dimensionamiento calcularía un
 * sistema de riego imposible, y la rejilla de mecates tendría cientos de miles
 * de cuadros.
 *
 * 100 ha es MUY generoso para una milpa —lo normal son una a cinco hectáreas—,
 * así que no estorba a nadie que esté marcando su terreno de verdad. Y como el
 * barrido de la rejilla (utils/rejillaMecates.js) admite hasta 40 km por eje,
 * cualquier parcela válida —por alargada que sea— SIEMPRE tiene rejilla. Antes
 * desaparecía sin decir nada y parecía otro fallo distinto.
 */
export const MAX_MECATES_PARCELA = 2500;

/** Un mecate: cuadro de 20 × 20 m. */
export const MECATE_M2 = 400;
export const MECATE_LADO_M = 20;

const aRadianes = (grados) => (grados * Math.PI) / 180;

// Lo que mide un mecate en pantalla para pintarlo cómodo con el dedo.
const PX_MECATE_COMODO = 96;

/**
 * El rango de zoom de los pasos del asistente con mapa (repartir, riego y
 * pozo): el MISMO en los tres. Reportado en móvil: "al repartir, el zoom no
 * da abasto; lo óptimo es el de la tercera sección… o el de la cuarta más un
 * extra por la tesela". Hacia afuera, 2 niveles (el del pozo); hacia
 * adentro, 5 o hasta que un mecate mida ~96 px, lo que dé más — en una
 * parcela de 9 ha un mecate a zoom de encuadre son ~9 px.
 */
export function rangoZoomAsistente(zoomIdeal, lat, ladoM = MECATE_LADO_M) {
    const zCelda = Math.log2((40_075_016.686 * Math.cos(aRadianes(lat)) * PX_MECATE_COMODO) / (512 * ladoM));
    return {
        min: Math.max(9, zoomIdeal - 2),
        max: Math.min(22, Math.max(zoomIdeal + 5, zCelda + 0.5)),
    };
}

/**
 * Área de un polígono en metros cuadrados.
 *
 * @param {Array<[number, number]>} anillo  vértices [lng, lat]. No hace falta
 *        repetir el primero al final; se cierra solo. Con menos de 3 vértices
 *        devuelve 0, que es lo correcto: una línea no encierra superficie.
 * @returns {number} área en m², siempre positiva (da igual el sentido de giro)
 */
export function areaPoligonoM2(anillo) {
    if (!Array.isArray(anillo) || anillo.length < 3) return 0;

    // Origen en el centro del polígono y escala tomada en ESA latitud, no en
    // la del primer vértice: así el error de aplanar se reparte a los dos
    // lados en vez de acumularse hacia un extremo.
    const latRef = anillo.reduce((s, [, lat]) => s + lat, 0) / anillo.length;
    const mLat = metrosPorGradoLat(latRef);
    const mLng = metrosPorGradoLng(latRef);
    const puntos = anillo.map(([lng, lat]) => [lng * mLng, lat * mLat]);

    let total = 0;
    for (let i = 0; i < puntos.length; i++) {
        // El módulo cierra el anillo: el último vértice se une con el primero.
        const [x1, y1] = puntos[i];
        const [x2, y2] = puntos[(i + 1) % puntos.length];
        total += x1 * y2 - x2 * y1;
    }

    // Valor absoluto: un anillo en sentido horario da negativo y uno
    // antihorario positivo. Aquí solo interesa cuánta tierra hay.
    return Math.abs(total / 2);
}

/** Cuántos mecates son esos metros cuadrados (con decimales). */
export const mecatesDe = (areaM2) => areaM2 / MECATE_M2;

/**
 * Tamaños preestablecidos para colocar una parcela de un solo toque (ver
 * TrazadoPanel.jsx: "Elegir tamaño"), en vez de trazarla esquina por esquina.
 * `cols` = mecates de este a oeste, `filas` = de norte a sur — siempre el par
 * de factores más parejo para esa cantidad (6 = 3×2, no 1×6), para que el
 * rectángulo salga lo más cuadrado posible en vez de una franja larga.
 *
 * `cols`/`filas` no tienen que ser enteros: MapPage.jsx los multiplica por
 * `MECATE_LADO_M` (20 m) para sacar el ancho/alto real en metros
 * (`rectanguloDesdeCentro`), así que un medio mecate es tan válido como uno
 * entero — mismo concepto que ya usan los micromecates partidos a mano.
 */
// Por GRUPOS, que es como se navegan (pastillas en TrazadoPanel.jsx): eran
// nueve en una lista y faltaban las grandes (pedido: "más presets, varias
// áreas"). 25 mecates = 1 ha (un mecate son 20 × 20 m).
export const GRUPOS_TAMANO_PARCELA = [
    { clave: 'chica', nombre: 'Chica' },
    { clave: 'mediana', nombre: 'Mediana' },
    { clave: 'grande', nombre: 'Grande' },
    { clave: 'hectareas', nombre: 'Hectáreas' },
];
export const PRESETS_TAMANO_PARCELA = [
    { grupo: 'chica', mecates: 1, cols: 1, filas: 1 },
    { grupo: 'chica', mecates: 2, cols: 2, filas: 1 },
    { grupo: 'chica', mecates: 3, cols: 3, filas: 1 },
    { grupo: 'chica', mecates: 4, cols: 2, filas: 2 },
    { grupo: 'chica', mecates: 6, cols: 3, filas: 2 },
    { grupo: 'mediana', mecates: 8, cols: 4, filas: 2 },
    { grupo: 'mediana', mecates: 9, cols: 3, filas: 3 },
    { grupo: 'mediana', mecates: 10, cols: 5, filas: 2 },
    { grupo: 'mediana', mecates: 12, cols: 4, filas: 3 },
    { grupo: 'mediana', mecates: 12.5, cols: 2.5, filas: 5 },
    { grupo: 'mediana', mecates: 16, cols: 4, filas: 4 },
    { grupo: 'grande', mecates: 20, cols: 5, filas: 4 },
    { grupo: 'grande', mecates: 24, cols: 6, filas: 4 },
    { grupo: 'grande', mecates: 30, cols: 6, filas: 5 },
    { grupo: 'grande', mecates: 36, cols: 6, filas: 6 },
    { grupo: 'grande', mecates: 40, cols: 8, filas: 5 },
    { grupo: 'grande', mecates: 48, cols: 8, filas: 6 },
    { grupo: 'hectareas', mecates: 25, cols: 5, filas: 5 },
    { grupo: 'hectareas', mecates: 37.5, cols: 7.5, filas: 5 },
    { grupo: 'hectareas', mecates: 50, cols: 10, filas: 5 },
    { grupo: 'hectareas', mecates: 75, cols: 10, filas: 7.5 },
    { grupo: 'hectareas', mecates: 100, cols: 10, filas: 10 },
    { grupo: 'hectareas', mecates: 125, cols: 12.5, filas: 10 },
];

/**
 * Las 4 esquinas de un rectángulo de `anchoM` × `altoM` metros, CENTRADO en
 * `centro`. Mismo orden que `cuadrantes`/`celdasMecate` en
 * utils/rejillaMecates.js (abajo-izq, abajo-der, arriba-der, arriba-izq).
 *
 * Reutiliza los mismos coeficientes WGS84 que `areaPoligonoM2` de arriba, en
 * vez de tratar metros y grados como si fueran lo mismo — a esta latitud un
 * grado de longitud pesa un 6.4% menos que uno de latitud, así que un
 * rectángulo "de 60×40 m" mal proyectado saldría torcido.
 *
 * @param {[number, number]} centro  [lng, lat] del punto tocado
 * @returns {Array<[number, number]>} 4 vértices [lng, lat]
 */
export function rectanguloDesdeCentro([lng, lat], anchoM, altoM) {
    const mLat = metrosPorGradoLat(lat);
    const mLng = metrosPorGradoLng(lat);
    const dLng = (anchoM / 2) / mLng;
    const dLat = (altoM / 2) / mLat;
    return [
        [lng - dLng, lat - dLat],
        [lng + dLng, lat - dLat],
        [lng + dLng, lat + dLat],
        [lng - dLng, lat + dLat],
    ];
}

/**
 * La superficie dicha como la diría alguien en la milpa.
 *
 * Reglas, en orden:
 *   · Menos de medio mecate → solo metros cuadrados. Decir "0.3 mecates" no es
 *     como se habla; a esa escala se dice cuántos metros son.
 *   · Menos de 10 mecates → un decimal. La diferencia entre 3 y 3.5 mecates
 *     importa cuando la parcela es chica.
 *   · De 10 en adelante → número redondo. "23.4 mecates" es una precisión que
 *     el trazado a dedo no tiene, y aparenta exactitud que no existe.
 *
 * Y el singular se respeta: "1 mecate", no "1 mecates".
 */
export function textoMecates(areaM2) {
    const n = mecatesDe(areaM2);
    if (n < 0.5) return `${Math.round(areaM2)} m²`;

    const valor = n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
    // Separador de miles. Una parcela normal no llega a cuatro cifras, pero el
    // usuario puede trazar un polígono enorme (nada se lo impide, y alejado
    // basta con cuatro toques): "3418579 mecates" es ilegible de un vistazo,
    // "3,418,579 mecates" al menos se lee como el disparate que es y se
    // entiende que hay que rehacer el trazo.
    const texto = valor.toLocaleString('es-MX', { maximumFractionDigits: 1 });
    // Se compara el valor YA redondeado, no el crudo: con 0.97 mecates el
    // texto debe decir "1 mecate", no "1 mecates".
    return `${texto} ${valor === 1 ? 'mecate' : 'mecates'}`;
}

/**
 * Área en la unidad de superficie formal, para acompañar a los mecates.
 * Por debajo de una hectárea se dan metros cuadrados: "0.4 ha" se lee peor
 * que "4 000 m²" para quien mide en mecates.
 */
// Las DOS unidades (pedido: "en muchas secciones solo mencionas metros
// cuadrados y no hectáreas; estaría cool que estén ambas"): primero la que se
// lee mejor a ese tamaño y entre paréntesis la otra.
export function textoArea(areaM2) {
    const m2 = `${Math.round(areaM2).toLocaleString('es-MX')} m²`;
    const ha = areaM2 / 10000;
    const enHa = `${ha.toLocaleString('es-MX', { maximumFractionDigits: ha < 0.1 ? 3 : 2 })} ha`;
    return areaM2 < 10000 ? `${m2} (${enHa})` : `${enHa} (${m2})`;
}

/**
 * Perímetro del anillo en metros. Se usa para el trazo en curso, cuando aún no
 * hay superficie que enseñar (dos vértices son una línea).
 */
export function perimetroM(anillo) {
    if (!Array.isArray(anillo) || anillo.length < 2) return 0;
    let total = 0;
    for (let i = 0; i < anillo.length - 1; i++) {
        total += distanciaM(anillo[i], anillo[i + 1]);
    }
    return total;
}

/** Distancia entre dos puntos [lng, lat] en metros (haversine). */
export function distanciaM([lng1, lat1], [lng2, lat2]) {
    const dLat = aRadianes(lat2 - lat1);
    const dLng = aRadianes(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(aRadianes(lat1)) * Math.cos(aRadianes(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * RADIO_TIERRA_M * Math.asin(Math.sqrt(a));
}

/**
 * ¿Los dos segmentos del anillo se cruzan? Un polígono que se cruza a sí mismo
 * ("moño") no tiene un área que signifique nada: la fórmula del exceso
 * esférico resta el lóbulo invertido y devuelve una superficie menor que la
 * dibujada. Como el usuario traza tocando la pantalla, cruzarse es fácil, así
 * que hay que detectarlo y avisar en vez de dar un número falso.
 *
 * Se resuelve en el plano lng/lat: para segmentos de unos cientos de metros la
 * curvatura no cambia si dos rectas se cruzan o no.
 */
export function seCruza(anillo) {
    const n = anillo.length;
    if (n < 4) return false; // un triángulo no puede cruzarse

    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            // Los segmentos que comparten un vértice se tocan por definición;
            // no es un cruce.
            if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
            if (segmentosCruzan(anillo[i], anillo[(i + 1) % n], anillo[j], anillo[(j + 1) % n])) {
                return true;
            }
        }
    }
    return false;
}

const orientacion = ([ax, ay], [bx, by], [cx, cy]) => Math.sign((by - ay) * (cx - bx) - (bx - ax) * (cy - by));

function segmentosCruzan(p1, p2, p3, p4) {
    const d1 = orientacion(p3, p4, p1);
    const d2 = orientacion(p3, p4, p2);
    const d3 = orientacion(p1, p2, p3);
    const d4 = orientacion(p1, p2, p4);
    return d1 !== d2 && d3 !== d4;
}

/** Centro del polígono (media de vértices), para colocar la etiqueta y el mini-mapa. */
export function centroDe(anillo) {
    if (!anillo.length) return null;
    let sx = 0, sy = 0;
    for (const [lng, lat] of anillo) { sx += lng; sy += lat; }
    return [sx / anillo.length, sy / anillo.length];
}

/**
 * Gira el anillo `anguloRad` (sentido antihorario) alrededor de `centro`.
 *
 * En METROS locales, no en grados: rotar directo sobre lng/lat distorsiona
 * (un grado de longitud no mide lo mismo que uno de latitud a esta
 * latitud — mismo motivo que ya documenta la cabecera de este archivo
 * sobre `areaPoligonoM2`), así que un cuadrado saldría con las esquinas
 * desiguales. Usado por "Rotar el trazo" en MapPage.jsx.
 */
export function rotarVertices(anillo, [lngC, latC], anguloRad) {
    const mLat = metrosPorGradoLat(latC);
    const mLng = metrosPorGradoLng(latC);
    const cos = Math.cos(anguloRad);
    const sin = Math.sin(anguloRad);
    return anillo.map(([lng, lat]) => {
        const x = (lng - lngC) * mLng;
        const y = (lat - latC) * mLat;
        const xr = x * cos - y * sin;
        const yr = x * sin + y * cos;
        return [lngC + xr / mLng, latC + yr / mLat];
    });
}

/**
 * Ángulo (radianes) al que conviene poner la rejilla para que sus cuadros
 * queden lo más paralelos posible a los LADOS del trazo — "ajuste
 * automático" de la rejilla (ver "Ajustar rejilla" en MapPage.jsx/
 * PintorMecates.jsx). Cada lado aporta su bearing en METROS locales
 * (mismo motivo que `rotarVertices`: grados de longitud y latitud no miden
 * lo mismo a esta latitud), pesado por su longitud — los lados largos
 * pesan más que un tramo corto de un borde irregular.
 *
 * El ángulo se DOBLA (×4) antes de promediar y se deshace (÷4) al final:
 * una rejilla cuadrada es igual de válida a θ que a θ+90° (es la MISMA
 * rejilla, solo cambian los nombres de columna/fila), así que un lado
 * horizontal y uno vertical —que para alinear la rejilla dicen lo
 * mismo— no deben cancelarse entre sí en un promedio normal de ángulos.
 * Multiplicar por 4 convierte esa periodicidad de 90° en una de 360°
 * antes de promediar vectores (mismo truco que promediar orientaciones de
 * líneas sin sentido, que tienen periodicidad de 180° y se resuelven
 * doblando ×2) — así el promedio no se cancela por simetría.
 *
 * @param {Array<[number, number]>} anillo  vértices [lng, lat]
 * @returns {number} radianes; 0 si el anillo no tiene lados que aporten
 *          (menos de 3 vértices, o todos de longitud ~0)
 */
export function anguloDominante(anillo) {
    if (!Array.isArray(anillo) || anillo.length < 3) return 0;
    const [, latC] = centroDe(anillo);
    const mLat = metrosPorGradoLat(latC);
    const mLng = metrosPorGradoLng(latC);

    let sx = 0, sy = 0;
    for (let i = 0; i < anillo.length; i++) {
        const [lngA, latA] = anillo[i];
        const [lngB, latB] = anillo[(i + 1) % anillo.length];
        const dx = (lngB - lngA) * mLng;
        const dy = (latB - latA) * mLat;
        const longitud = Math.hypot(dx, dy);
        if (longitud < 1e-6) continue; // lado degenerado: no aporta dirección
        const bearing = Math.atan2(dy, dx);
        sx += longitud * Math.cos(4 * bearing);
        sy += longitud * Math.sin(4 * bearing);
    }
    if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) return 0;
    return Math.atan2(sy, sx) / 4;
}

/**
 * Cuánta tierra, como se dice en la milpa (pedido): por cuartos de mecate —«1 mecate», «mecate y
 * cuarto», «mecate y medio», «2 mecates y tres cuartos»—; de 10 para arriba, enteros. Debajo de un
 * cuarto de mecate (100 m²) ya no se habla de mecates: en metros cuadrados, de 5 en 5.
 */
export function mecatesHumano(areaM2) {
    if (!(areaM2 > 0)) return '0 mecates';
    if (areaM2 < 100) return `${Math.max(5, Math.round(areaM2 / 5) * 5)} m²`;
    const n = areaM2 / 400;
    if (n >= 10) return `${Math.round(n).toLocaleString('es-MX')} mecates`;
    const q = Math.round(n * 4) / 4, entero = Math.floor(q), resto = q - entero;
    const pedazo = { 0.25: 'cuarto', 0.5: 'medio', 0.75: 'tres cuartos' }[resto];
    if (entero === 0) return { 0.25: 'un cuarto de mecate', 0.5: 'medio mecate', 0.75: 'tres cuartos de mecate' }[resto];
    const base = entero === 1 ? 'mecate' : `${entero} mecates`;
    return pedazo ? `${entero === 1 ? base : base} y ${pedazo}` : (entero === 1 ? '1 mecate' : base);
}
