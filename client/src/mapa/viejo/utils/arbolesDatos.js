// Dónde plantar los árboles 3D (utils/arbolesCapa3d.js) y de qué tamaño.
//
// ── Por CHUNKS fijos, no por una caja alrededor de la cámara ─────────────
//
// El mundo se parte en teselas fijas (CHUNK_ZOOM) y cada una genera SUS
// árboles una sola vez, de forma determinista, y se guarda en caché. Lo que
// se dibuja es la unión de los chunks visibles.
//
// Es el esquema que usan los videojuegos, y resuelve de raíz tres fallas del
// muestreo anterior (una caja centrada en la cámara), todas reportadas con
// capturas:
//
//   · "A la izquierda hay árboles y a la derecha no": la caja se centraba en
//     un punto y dejaba fuera media pantalla. Ahora entran TODOS los chunks
//     visibles.
//   · "Hago zoom y cambia la distribución en la misma zona": el conjunto
//     muestreado dependía del encuadre. Un chunk, en cambio, siempre
//     contiene exactamente los mismos árboles.
//   · El rebote de unproject() sobre terreno inclinado (medido: saltos de
//     131 m con la cámara quieta) movía la caja y con ella los árboles. Los
//     chunks no dependen de eso: están anclados a la rejilla de teselas.
//
// ── Dos fuentes, cada una para lo que sabe ──────────────────────────────
//
//   · LA FOTO SATELITAL decide DÓNDE. El dato de altura de dosel tiene ~19 m
//     por pixel, así que no distingue un árbol de otro; la imagen de Esri a
//     zoom 17 da ~1.1 m/pixel. Y como el chunk ES una tesela de imagen, la
//     foto y el dosel quedan alineados pixel a pixel, sin re-proyectar nada.
//   · LA ALTURA DE DOSEL decide QUÉ TAN ALTO. Eso la foto no lo sabe.
//
// No es teledetección seria (sin banda infrarroja no hay NDVI de verdad),
// pero para separar copa de pasto/techo alcanza.
import { isMobile, isPlatform } from './platform';
import { tileDeLngLat, esquinaTile, ESTADOS } from './arbolesGeom';
import {
    construirCandidatosEnWorker, estadoDelPool,
    msUltimoWorker,
} from './arbolesWorkerPool';
import { claveCache, leerChunk, guardarChunk } from './arbolesCachePersistente';
import { perf, perfClave, perfEvento } from './perfLog';
import { crearPeso, ponerConPeso, quitarConPeso, fijarPeso } from './lruConPeso.js';
import { factorAclareo, conservadosCon, sorteoAclareo, alcanceDe, REFUERZO_DIBUJADO } from './aclareo.js';
import { nivelConHisteresis } from './arbolesNiveles.js';
import { fundirCosturas, bordesTesela } from './costurasArboles.js';
import { densidadBajaHa, ESPECIES } from './arbolesMuestreo';
import { ARBOLES_RALEO, FACTOR_SIEMBRA, arbolesPermitidos, obtenerPreferencias, quedaEnRaleo } from '../../../lib/preferencias';
import { gobierno } from '../../gobernador.js';
import { BRUMA } from '../../bruma.js';
import {
    CHUNKS_A_LA_VEZ, EN_VUELO_MAX, TOPE_CACHE_MEMORIA, TOPE_ARBOLES_MEMORIA, CAPACIDAD_GPU,
} from './capacidadDispositivo';

// Solo a partir de este zoom: más lejos, un árbol individual mide menos de un
// pixel y dibujar miles de instancias sería trabajo tirado. Debajo manda el
// tinte plano de color del dosel. Bajado de 14 a 13 — reportado con foto: a
// zoom 13 (se ve un pueblo entero y su entorno, ej. Ticul) ya hay margen de
// sobra para distinguir copas y el usuario esperaba verlas ahí, no tener que
// acercarse un escalón más.
export const ZOOM_MINIMO_ARBOLES = 13;

// Los niveles de chunk por zoom viven en utils/arbolesNiveles.js (tabla y
// porqué). Por mapa (WeakMap por instancia): dos mapas con árboles a la vez
// —el principal y el mini-mapa de PintorMecates— no comparten memoria de zoom.
const ultimoChunkZoomPorMapa = new WeakMap();

// Cuánto se adelanta la predicción, en milisegundos. Es lo que tarda un chunk
// en resolverse de punta a punta — medido en los logs, 200-1100 ms según si
// el dosel está en caché. Se acota a ese rango: por debajo la predicción no
// llega a servir, por encima apunta a donde el usuario ya habrá dejado de ir.
const ADELANTO_MIN_MS = 200;
const ADELANTO_MAX_MS = 1100;

// Rumbo de la velocidad en palabras, para el log. Geográfico: la Y de
// Mercator crece hacia el SUR.
function rumbo(vx, vy) {
    if (Math.hypot(vx, vy) < 1e-18) return '-';
    const puntos = ['E', 'SE', 'S', 'SO', 'O', 'NO', 'N', 'NE'];
    const ang = Math.atan2(vy, vx);
    return puntos[(Math.round((ang / (Math.PI / 4)) + 8) % 8)];
}

// Cuántas teselas se precargan como mucho por remuestreo. El límite de verdad
// lo pone la capacidad libre del pool (ver el final de puntosArbolesEnVista);
// esto solo evita encolar una ráfaga que el pool tardaría segundos en vaciar.
const PRECARGA_MAX = 8;

/**
 * Las teselas a precargar: alrededor de DONDE ESTARÁ la cámara, no de donde
 * está, y solo las que todavía no se conocen.
 *
 * ── Por qué la versión anterior no podía predecir nada ──────────────────
 *
 * Elegía entre `ordenConHisteresis`, que solo contiene las teselas que YA
 * pasaron el frustum. Lo que está delante, fuera de la pantalla —justo lo que
 * hay que tener listo al llegar—, no estaba en esa lista y no se podía
 * elegir nunca. Y además la velocidad se medía entre remuestreos, que solo
 * ocurren en `moveend`: en el log del usuario, `vel=quieta` y
 * `precarga=no toca` en prácticamente todas las líneas. Reportado: "no trata
 * de predecir hacia dónde voy a ir y tampoco prepara escenario".
 *
 * Ahora la velocidad se muestrea DURANTE el movimiento (`registrarMovimiento`,
 * colgado del evento `move`) y en coordenadas de mundo, y las candidatas son
 * la rejilla de 5×5 alrededor del punto previsto — estén o no en pantalla.
 * Con la cámara quieta el punto previsto es el centro actual, y esto es el
 * anillo alrededor de lo visible.
 *
 * Pura y sin estado, para poder probarla sin navegador.
 */
export function teselasAPrecargar({ mx, my, vx, vy, adelantoMs, z, cuantas, cubiertas }) {
    const n = 2 ** z;
    // Zona muerta: un desplazamiento previsto de menos de media tesela no
    // cambia a qué tesela hay que apuntar, pero sí reordena el anillo. Sin
    // esto, el temblor de la mano (unos metros) hacía saltar la precarga de
    // un lado a otro sin que ninguna llegara a servir.
    const quieta = Math.hypot(vx, vy) * adelantoMs < 0.5 / n;
    const px = mx + (quieta ? 0 : vx * adelantoMs);
    const py = my + (quieta ? 0 : vy * adelantoMs);
    const tx = Math.floor(px * n);
    const ty = Math.floor(py * n);
    const candidatas = [];
    for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
            const x = tx + dx;
            const y = ty + dy;
            if (y < 0 || y >= n) continue;
            if (cubiertas.has(`${x},${y}`)) continue;
            const cx = (x + 0.5) / n - px;
            const cy = (y + 0.5) / n - py;
            candidatas.push({ x, y, d: cx * cx + cy * cy });
        }
    }
    return candidatas
        .sort((a, b) => (a.d - b.d) || (a.x - b.x) || (a.y - b.y))
        .slice(0, cuantas);
}

// ── Modelo de CÁMARA: tamaño en pantalla sin proyectar nada ─────────────
//
// Todo en unidades de Mercator de MapLibre (el mundo mide 1×1). La cámara la
// da el propio MapLibre (`getCameraLngLat`, `getCameraAltitude`,
// `cameraToCenterDistance`), así que no se re-deriva nada a mano del pitch o
// del bearing: se usa exactamente la cámara con la que se está dibujando.

const CIRCUNFERENCIA_M = 40_075_016.686;

// Sorteo uniforme estable a partir de la posición, para puntos sin `forma`
// (de una caché anterior al muestreo nuevo).
function hashPosicion(lng, lat) {
    const v = Math.sin(lng * 12.9898 + lat * 78.233) * 43758.5453;
    return v - Math.floor(v);
}

/** lng/lat → Mercator de MapLibre [x, y] (y crece hacia el sur). */
function aMercator(lng, lat) {
    const x = (lng + 180) / 360;
    const s = Math.sin((lat * Math.PI) / 180);
    const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    return [x, y];
}

/**
 * La cámara de ESTE instante: posición (Mercator), focal en píxeles de
 * pantalla y dirección de la mirada sobre el suelo.
 *
 * `f` es `cameraToCenterDistance`: MapLibre lo define como la distancia, en
 * píxeles, a la que un píxel de mundo mide un píxel de pantalla. Eso ES la
 * focal, sin más cuentas.
 */
function camaraDeMapa(map) {
    const tr = map.transform;
    const ll = tr.getCameraLngLat();
    const [x, y] = aMercator(ll.lng, ll.lat);
    // Metros → unidades de Mercator a la latitud de la cámara.
    const uPorM = 1 / (CIRCUNFERENCIA_M * Math.cos((ll.lat * Math.PI) / 180));
    const rumbo = (map.getBearing() * Math.PI) / 180;
    return {
        x,
        y,
        // Sin terreno (desactivado en este mapa) el suelo está a altitud 0.
        z: Math.max(1e-12, tr.getCameraAltitude() * uPorM),
        // La focal YA está en píxeles de pantalla. `tamaño / distancia` es un
        // ángulo (las dos en unidades de Mercator), y por la focal da píxeles.
        // Aquí se dividía además por `worldSize`, y todo árbol medía 0 px: en
        // la prueba de la cadena completa con MapLibre real salía
        // `pxArbol=0.0..0.0` y el bosque entero en la banda plana. Las pruebas
        // de Node usaban la fórmula en metros y no pasaban por esta función.
        f: tr.cameraToCenterDistance,
        uPorM,
        // Hacia dónde mira sobre el suelo. Bearing 0 = norte = −y.
        adelanteX: Math.sin(rumbo),
        adelanteY: -Math.cos(rumbo),
    };
}

/**
 * Píxeles de pantalla que ocupa un árbol de `diametroM` metros en lng/lat.
 *
 * `f·D/d`: la proyección de una ESFERA, no de un trozo de suelo. Es la medida
 * correcta para elegir la malla de un objeto 3D — una copa se ve de su tamaño
 * aunque la mires rasante, mientras que su huella en el suelo se aplasta. Con
 * la huella (lo que medía la homografía), un árbol a media distancia con la
 * cámara inclinada salía de 3 px y se dibujaba con la copa de 40 caras aunque
 * en pantalla ocupara 30: "lo que está cerca se renderiza como si estuviera
 * lejos".
 */
// Búferes de `emitir`, compartidos entre emisiones (una a la vez: es
// síncrona). Crecen al doble cuando no alcanzan y no encogen.
const bufEmitir = { cand: [], px: new Float32Array(4096), pesos: new Float32Array(4096), sorteos: new Float32Array(4096), dist: new Float32Array(4096) };
function asegurar(nombre, n) {
    if (bufEmitir[nombre].length < n) bufEmitir[nombre] = new Float32Array(Math.max(n, bufEmitir[nombre].length * 2));
    return bufEmitir[nombre];
}

function tamanoArbolEnPantalla(cam, lng, lat, diametroM, t = null) {
    // La posición Mercator de un árbol no cambia: se guarda en el propio punto
    // la primera vez. `emitir` la pedía para 10-100 mil árboles en CADA emisión
    // (un seno y un logaritmo por árbol, cada 150 ms mientras llegan chunks).
    let mx; let my;
    if (t) {
        if (t._mx === undefined) [t._mx, t._my] = aMercator(lng, lat);
        mx = t._mx; my = t._my;
    } else {
        [mx, my] = aMercator(lng, lat);
    }
    // `sqrt` y no `Math.hypot`: con tres argumentos, en V8, hypot es varias
    // veces más lenta, y esto corre para cada árbol en cada emisión.
    const dx = mx - cam.x;
    const dy = my - cam.y;
    const d = Math.sqrt(dx * dx + dy * dy + cam.z * cam.z);
    return (cam.f * diametroM * cam.uPorM) / d;
}




// ── Velocidad de cámara, para precargar HACIA DONDE VAS ─────────────────
//
// Por mapa y no a nivel de módulo, por el mismo motivo que el zoom de chunk:
// el mapa principal y el mini-mapa de PintorMecates viven a la vez y se
// mueven por separado.
//
// `{ mx, my, t, vx, vy }` — centro del mapa en Mercator, instante, y
// velocidad suavizada en unidades de Mercator por milisegundo.
const movimientoPorMapa = new WeakMap();

// Suavizado exponencial de la velocidad. Sin él, la precarga persigue el
// micro-temblor del ratón. 0.35 deja que un paneo real se imponga en 3-4
// muestras y que un temblor aislado apenas mueva la aguja.
const SUAVIZADO_VELOCIDAD = 0.35;

// Ventana de medida. Por debajo, dos eventos `move` del mismo cuadro (el
// divisor se va a cero); por encima, el usuario estuvo quieto y lo de antes ya
// no predice nada.
const DT_VELOCIDAD_MIN_MS = 40;
const DT_VELOCIDAD_MAX_MS = 1500;

/**
 * Muestra la velocidad de la cámara. MapView la llama en cada `move`: es la
 * única forma de medir mientras te mueves, porque el remuestreo solo corre al
 * detenerte y para entonces la velocidad ya es cero. Cuesta un `getCenter` y
 * unas restas — nada que se note a 60 eventos por segundo.
 */
export function registrarMovimiento(map) {
    const ahora = performance.now();
    const c = map.getCenter();
    const [mx, my] = aMercator(c.lng, c.lat);
    const mov = movimientoPorMapa.get(map);
    if (!mov || ahora - mov.t > DT_VELOCIDAD_MAX_MS) {
        movimientoPorMapa.set(map, { mx, my, t: ahora, vx: 0, vy: 0 });
        return;
    }
    const dt = ahora - mov.t;
    if (dt < DT_VELOCIDAD_MIN_MS) return;
    const crudoX = (mx - mov.mx) / dt;
    const crudoY = (my - mov.my) / dt;
    movimientoPorMapa.set(map, {
        mx, my, t: ahora,
        vx: mov.vx + (crudoX - mov.vx) * SUAVIZADO_VELOCIDAD,
        vy: mov.vy + (crudoY - mov.vy) * SUAVIZADO_VELOCIDAD,
    });
}
// ── Modo a pie (utils/modoSuelo.js) ────────────────────────────────────
//
// Con la cámara al ras detrás de un personaje, el zoom del mapa solo dice lo
// largo que es el brazo de la cámara (z23 ≈ 10 m), no cuánto suelo se ve: el
// nivel de chunk que le tocaría (z21, teselas de 18 m) pediría cientos de
// teselas para rodear al personaje. Ahí el nivel es fijo, y alrededor del
// personaje se carga un ANILLO completo, se mire hacia donde se mire: como en
// un juego, girar la cámara encuentra los árboles ya cargados (el recorte de
// lo que no se ve lo hace la GPU, ver RECORTE_GLSL en arbolesCapa3d.js).
const sueloPorMapa = new WeakMap();
/** `cfg` = { anillos: [[nivel, radioM], …] } al entrar en modo a pie (el
 *  nivel fino en el radio chico: más detalle cuanto más cerca), `null` al
 *  salir. */
export function configurarSuelo(map, cfg) {
    if (cfg) sueloPorMapa.set(map, cfg); else sueloPorMapa.delete(map);
}
const chunkZoomPara = (map, zoomMapa) => {
    const suelo = sueloPorMapa.get(map);
    if (suelo) {
        const z = Math.max(...suelo.anillos.map(([n]) => n));
        ultimoChunkZoomPorMapa.set(map, z);
        return z;
    }
    const z = nivelConHisteresis(zoomMapa, ultimoChunkZoomPorMapa.get(map));
    ultimoChunkZoomPorMapa.set(map, z);
    return z;
};

// Margen fuera de la vista, en fracción del encuadre. Los árboles se generan
// un poco más allá del borde para que al panear entren ya dibujados en vez de
// aparecer de golpe en el filo de la pantalla. Subido de 0.18→0.35 y ahora a
// 0.6 — un pan típico (arrastre de una pantalla, o el "vuelo" del buscador)
// se queda casi siempre dentro de este margen, así que NO dispara un
// remuestreo con hueco vacío mientras llega el chunk nuevo: los árboles del
// destino ya estaban dibujados desde antes de llegar. Solo un pan largo (más
// de ~0.6 pantallas de una sola vez) sigue necesitando ir a buscar datos
// nuevos, y ESE caso sí pasa por el parpadeo de `actualizarArboles`.
const MARGEN_VISTA = 0.6;

/**
 * Techo de chunks que se RECALCULAN a la vez.
 *
 * Antes esto estimaba la demanda con aritmética de áreas
 * (`pantalla / tamaño de tesela`). Era una aproximación de un número que ya
 * teníamos exacto: cuántas teselas pasaron el frustum. Y se quedaba corta —
 * medido en el log del usuario, `visibles=13 techo=9`: cuatro teselas que SÍ
 * se veían, descartadas por una estimación. Cuando la tesela es casi tan
 * grande como la pantalla (zoom alto sobre un chunk-zoom topado), el error de
 * alineación pesa proporcionalmente mucho más y el "+1 por eje" no lo cubre.
 *
 * La demanda es `visibles`, sin más. Lo único que queda de techo real es la
 * CAPACIDAD del equipo: cada chunk es exactamente un trabajo de worker (una
 * imagen + una tesela de dosel que decodificar), así que el límite se ata al
 * pool (`estadoDelPool().ideal`, que ya mira núcleos y `deviceMemory`) a
 * razón de `CHUNKS_POR_WORKER` de cola por worker.
 *
 * Y cuando la capacidad SÍ recorta, las teselas visibles que se quedan fuera
 * no desaparecen: se siguen dibujando con lo último que se sabía de ellas
 * (ver `extras` en puntosArbolesEnVista). Lo que se recorta es el RECÁLCULO,
 * nunca el dibujo.
 */
// El techo de chunks a considerar y el piso mínimo salen de
// `utils/capacidadDispositivo.js` (CHUNKS_A_LA_VEZ).
const MIN_CHUNKS = 6;
function maxChunksPara(visibles) {
    return Math.max(MIN_CHUNKS, Math.min(visibles, CHUNKS_A_LA_VEZ));
}

/**
 * Cuántos árboles caben en pantalla, según equipo y tamaño de ventana.
 *
 * Dos factores, y los dos importan:
 *
 *   · EL EQUIPO. Un móvil de campo no mueve lo mismo que una torre. Manda
 *     la capacidad de dibujo (`CAPACIDAD_GPU`, utils/capacidadDispositivo.js).
 *   · LA VENTANA. Un monitor de escritorio abarca mucha más superficie que un
 *     teléfono al mismo zoom, así que necesita más árboles para verse igual
 *     de poblado. Se escala por área de lienzo contra una referencia de
 *     1280x720, con tope para que un monitor enorme no dispare el conteo.
 *
 * Devuelve el TOTAL; el reparto por chunk lo hace `puntosArbolesEnVista`.
 */
export function presupuestoArboles(map) {
    // Por la capacidad de DIBUJO (utils/capacidadDispositivo.js): cada árbol
    // es una instancia que pinta la GPU. Aquí había otra regla propia
    // (hilos ≥ 8, `deviceMemory`) que no miraba la GPU y que en un iPhone
    // dependía de hilos que WebKit topa.
    //
    // La tableta se comprueba ANTES que el móvil: para Ionic un iPad es
    // plataforma 'ios', así que `isMobile()` también da true en tableta y si
    // fuera primero se llevaría el presupuesto de teléfono.
    const cap = CAPACIDAD_GPU;
    const entre = (bajo, alto) => Math.round(bajo + (alto - bajo) * cap);
    let base;
    // SIMDES (client): un solo perfil para todos. Era 1800 y casi todo eran ya impostores (2
    // triángulos): a z16 daba ~19 árboles/ha y a z18 ~300, el salto de «ralo a tupido» reportado.
    // Con más impostores (la geometría depende del tamaño en pantalla, no de esto) la densidad
    // se parece más entre zooms casi sin costo de GPU.
    void entre
    if (isPlatform('tablet')) base = 4500;
    else if (isMobile()) base = 3200;
    else base = 6000;

    const lienzo = map.getCanvas();
    // En píxeles CSS, con el mismo respaldo que `puntosArbolesEnVista` — y
    // por el mismo motivo: medir en píxeles de dispositivo aquí cuadruplica
    // el área en un DPR 2 y dispara el presupuesto de un mapa diminuto.
    const dpr = window.devicePixelRatio || 1;
    const anchoCss = lienzo.clientWidth || Math.round(lienzo.width / dpr);
    const altoCss = lienzo.clientHeight || Math.round(lienzo.height / dpr);
    const areaRel = (anchoCss * altoCss) / (1280 * 720);
    // Raíz cuadrada, no lineal: al doble de área no hace falta el doble de
    // árboles para que se lea igual de denso, porque también se ve cada uno
    // más pequeño. Y con tope, o un monitor 4K pediría cuatro veces el
    // presupuesto de un portátil.
    const factor = Math.max(0.6, Math.min(1.2, Math.sqrt(areaRel)));

    return Math.round(base * factor);
}

// Techo absoluto de instancias que la capa reserva en GPU (arbolesCapa3d.js).
// El presupuesto de arriba nunca debe pasarse de aquí.
export const TOPE_ARBOLES = 10000;

/** Árboles por hoja del LOD: la densidad en pantalla, igual en todo equipo. */
export const CUPO_HOJA_DENSIDAD = 512;

// Lo que el panel de rendimiento (?rendimiento, mapa/panelRendimiento.js) cambia en vivo.
export const ajustesVivos = { topeArboles: null };
// Lo último que repartió el aclareo: candidatos (lo sembrado por los workers), lo que pidió y lo que dejó. Para medir.
export const conteoVista = { candidatos: 0, tope: 0, salida: 0 };
if (import.meta.env?.DEV) globalThis.__conteoArboles = conteoVista; // solo en desarrollo, para el arnés
// El techo sale del preset de Preferencias → Mapa (lib/preferencias.js: baja 2 500, normal 6 000, máxima 9 000,
// tupida 10 000, igual en todo equipo) y es lo que se DIBUJA como mucho. El gobernador (mapa/gobernador.js) lo
// baja según la carga: el escalón en vigor es una fracción de ESE techo. Con el cupo puesto a mano en el panel
// de rendimiento manda lo de a mano.
export function topeArbolesVista() {
    return arbolesPermitidos(obtenerPreferencias().mapaArboles, gobierno.arboles, ajustesVivos.topeArboles);
}

// El raleo del preset (ARBOLES_RALEO) quita su fracción de lo sembrado ANTES de pesar y aclarar: pesar un
// árbol que luego se tira costaba su tamaño en pantalla en cada emisión. La lista raleada se recuerda por
// lista (y se rehace si crece), para que su identidad no cambie entre emisiones: el hilo reparte por ella.
const raleoMemo = new WeakMap();
function raleada(r, f) {
    if (f >= 1 || !r?.length) return r;
    const m = raleoMemo.get(r);
    if (m && m.f === f && m.n === r.length) return m.out;
    const out = r.filter((t) => quedaEnRaleo(t, f));
    raleoMemo.set(r, { f, n: r.length, out });
    return out;
}

// Teselas que pasaron el frustum en el remuestreo anterior — las que dan la
// ventaja de permanencia que evita que el conjunto visible baile. Igual que
// `chunksElegidosAntes`, vive a nivel de módulo porque la comparación es ENTRE
// remuestreos.
let teselasVisiblesAntes = new Set();
// Hojas y nodos divididos del árbol cuádruple de la vista anterior: la
// histéresis del LOD (ver `evaluar` en puntosArbolesEnVista).
let hojasAntes = new Set();
let divididasAntes = new Set();

// Conjunto de chunks que entró en el corte del remuestreo anterior — el
// que manda la ventaja de incumbente que evita el baile en la frontera del
// techo (ver VENTAJA_INCUMBENTE en puntosArbolesEnVista). Vive a nivel de
// módulo porque la comparación es ENTRE remuestreos.
let chunksElegidosAntes = new Set();
// Factor de aclareo de la vista anterior: su histéresis (ver `emitir`).
let aclareoAntes = Infinity;

// ── El reparto en un worker (workers/repartoWorker.js) ─────────────────────
// SIMDES (client): proyección, aclareo y bandas fuera del hilo principal. Si el worker no se
// puede crear (o falla), `emitirEnHilo` hace el reparto aquí como antes. `?repartoLocal` en la URL
// lo obliga a quedarse aquí, para comparar.
let repartidor = null; // null: sin crear; false: no hay
const SIN_RECORTE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sinRecorte');
let siguienteReparto = 0;
const esperandoReparto = new Map();
// Fase 2: el worker GUARDA los arreglos planos de cada lista (tesela o costura); por remuestreo solo
// viajan los ids. Antes, cada remuestreo (~180 por recorrido) armaba y copiaba ~12 arreglos con TODOS
// los candidatos: lo más caro del hilo principal. `enHilo`: id → largo que el worker tiene (si la
// lista creció, se reenvía) y último uso (lo que no se usa en un rato se suelta en ambos lados).
const idDeLista = new WeakMap();
let siguienteLista = 0;
const enHilo = new Map();
let enHiloDe = null, vueltaHilo = 0;
const SOLTAR_TRAS = 40; // remuestreos sin usarse
function repartidorListo() {
    if (repartidor === false) return null;
    if (repartidor) return repartidor;
    try {
        if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('repartoLocal')) { repartidor = false; return null; }
        repartidor = new Worker(new URL('../workers/repartoWorker.js', import.meta.url), { type: 'module' });
        repartidor.onmessage = ({ data }) => { esperandoReparto.get(data.id)?.(data); esperandoReparto.delete(data.id); };
        repartidor.onerror = () => {
            repartidor = false;
            for (const r of esperandoReparto.values()) r(null);
            esperandoReparto.clear();
        };
    } catch {
        repartidor = false;
        return null;
    }
    return repartidor;
}

/** Suelta lo que guardan los árboles en el hilo principal y el worker de reparto (RAM al dejar la base con árboles). */
export function soltarDatosArboles() {
    cacheChunk.clear(); ultimoPorChunk.clear();
    teselasVisiblesAntes = new Set(); hojasAntes = new Set(); divididasAntes = new Set(); chunksElegidosAntes = new Set(); aclareoAntes = Infinity;
    emisionPrevia = null; ultimaSalida = []; agrupadoUltimaSalida = null; gruposUltimaSalida = null;
    enHilo.clear(); esperandoReparto.clear();
    if (repartidor) { repartidor.terminate(); repartidor = null; }
}

// Reparto de árboles por banda del último `emitir()`, solo para el log. Vive
// aquí porque la línea de `[perf][vista]` se escribe después de emitir.
let ultimoRepartoBandas = {
    D: 0, C: 0, M: 0, L: 0, P: 0, pxMin: Infinity, pxMax: 0,
};

// ── Chunks ───────────────────────────────────────────────────────────────
// clave "x,y" -> Promise<Array|null>. null = no se pudo terminar (faltaba
// elevación del terreno) y hay que reintentarlo; esos NO quedan cacheados.
const cacheChunk = new Map();

async function construirChunk(map, z, x, y, cupo, hayTerreno) {
    // Instrumentación de rendimiento, apagada salvo que se pida
    // (`localStorage.simdes_perf = '1'`). Ver utils/perfLog.js.
    const clave = `${z}/${x},${y}`;
    const t0 = performance.now();

    // Sonda de terreno PRIMERO, antes de mandar nada al worker. Es SÍNCRONA
    // (`queryTerrainElevation` resuelve contra el DEM ya en memoria, sin
    // red) así que no cuesta nada intentarla primero, y evita el desperdicio
    // real que se veía en los logs: con el orden viejo, un chunk que fallaba
    // la sonda de terreno YA había pagado el fetch+decode completo del dosel
    // para nada. Esta parte se QUEDA en el hilo principal — es la única de
    // las dos consultas de `map.queryTerrainElevation` de esta función (la
    // otra es la de `suelo`, más abajo) y ninguna se puede mover al worker:
    // dependen de la instancia de MapLibre, que no viaja a otro hilo.
    //
    // `hayTerreno` (viene de `map.getTerrain() != null`, una sola vez por
    // vista — ver puntosArbolesEnVista) distingue DOS casos que
    // `queryTerrainElevation` por sí sola no puede: "el terreno está
    // ACTIVO pero este tile en particular aún no cargó" (null real, hay que
    // reintentar) contra "el terreno está APAGADO, así que TODO da null
    // siempre" (no es que falte cargar nada — nunca va a llegar). Sin
    // terreno, el mapa se ve realmente PLANO (todo a elevación 0, los
    // edificios igual se extruden de su huella 2D sin depender de esto), así
    // que un árbol a altura 0 encaja con lo que se ve — se salta la sonda
    // entera y se sigue de largo.
    const [lngA, latA] = esquinaTile(x, y, z);
    const [lngB, latB] = esquinaTile(x + 1, y + 1, z);
    if (hayTerreno && map.queryTerrainElevation(
        { lng: (lngA + lngB) / 2, lat: (latA + latB) / 2 },
        { exaggerated: true },
    ) == null) return null;

    // Descarte por zoom obsoleto: barato, nada de red ni de worker todavía.
    // Reportado: "en una ráfaga de zoom tarda en cargar" — con el rebote de
    // 'moveend' (MapView.jsx) un pan+zoom rápido puede disparar un
    // remuestreo nuevo ANTES de que el anterior termine; su resultado ya se
    // descartaba al volver (por `generacion`), pero el trabajo entero corría
    // igual. La clave de caché de un chunk incluye `z` (chunkCacheado), así
    // que si el zoom efectivo de la cámara YA cambió de escalón, esta tesela
    // concreta no la va a pedir nadie más mientras la cámara siga ahí —
    // abortar aquí no le quita nada a ningún remuestreo vigente, porque ese
    // pediría la clave del `z` nuevo, no esta.
    // Lectura PURA del nivel: `chunkZoomPara` escribe la histéresis del mapa,
    // y un chunk en vuelo no debe mover el estado de la vista.
    const zActual1 = nivelConHisteresis(map.getZoom(), ultimoChunkZoomPorMapa.get(map));
    // Solo lo MÁS FINO que el nivel actual está obsoleto: con el LOD cuádruple
    // las teselas lejanas se piden a propósito en niveles más gruesos.
    if (z > zActual1) {
        perfEvento('chunk', null, { 'tirados por zoom': true });
        perf(`[perf][chunk] ${clave} descartado ANTES del worker (zoom obsoleto, pedido z=${z}, ahora z=${zActual1})`);
        return null;
    }

    // El dosel ya no se pide aquí: el worker lo lee CRUDO él mismo, con la
    // tesela ancestra en caché (utils/doselSuperficie.js::alturasDoselCrudas).
    // Pedir la superficie estilizada por la cola compartida del pool y
    // mandarla de vuelta costaba 4.5-8.5 s de espera por chunk (medido).
    const tDosel = performance.now();

    // El bucle de candidatos en sí (foto satelital + recorrido de píxeles +
    // densidad + recorte) SÍ va repartido por turno entre el pool — ver el
    // comentario en construirCandidatosEnWorker sobre por qué ese reparto es
    // distinto al de arriba. `elegidos` viene SIN `.suelo`: eso solo se
    // puede pedir aquí, con `map.queryTerrainElevation`.
    let elegidos;
    try {
        elegidos = await construirCandidatosEnWorker(z, x, y, cupo, cupoBajaDe(z, y));
    } catch (err) {
        // Un chunk que falla no debe tumbar el remuestreo entero — se
        // registra y se sigue con los demás. Pero NO como un chunk vacío
        // definitivo (así se quedaba "sin árboles" guardado en disco): como
        // PROVISIONAL, que no se persiste y se vuelve a pedir en el
        // siguiente remuestreo — y hay uno, porque `puntosArbolesEnVista`
        // deja `elevacionCompleta=false` cuando queda algo provisional.
        console.error(`[arboles] worker falló para ${clave}`, err);
        const vacio = [];
        vacio.provisional = true;
        return vacio;
    }
    const tWorker = performance.now();

    // Ya no hay descartes por zoom obsoleto DESPUÉS de bajar el dosel. En el
    // log del usuario tiraban `ms tirados 17757` en 5 s: red y decodificación
    // ya pagadas, y el bucle de candidatos cuesta ~2 ms. El resultado de un
    // nivel que la cámara acaba de dejar sigue sirviendo — es el respaldo con
    // el que se pinta el nivel nuevo mientras llega su dato (ver
    // `datosDeOtroNivel`) y el que se reusa al volver.

    // Elevación del suelo: UNA CONSULTA POR ÁRBOL, sobre `elegidos` (como
    // mucho `cupo`), no sobre los candidatos crudos (miles) — ese recorte ya
    // lo hizo el worker. `queryTerrainElevation` resuelve contra el DEM ya
    // en memoria, así que el coste por consulta es bajo, pero sumado por
    // miles de candidatos SÍ dejaba de serlo (medido: +1s por chunk) — de
    // ahí que el worker ya entregue el conjunto recortado.
    //
    // Antes se muestreaba una rejilla 4x4 sobre el chunk (~95 m entre nodos)
    // y se interpolaba, con el argumento de que "el suelo yucateco es suave
    // y el error es despreciable". No lo es: la elevación se pide EXAGERADA
    // (el error de interpolar se multiplica por ese factor) y la malla de
    // terreno que se PINTA tiene mucho más detalle que 95 m — el resultado
    // eran árboles clavados en el aire sobre las hondonadas y enterrados en
    // los montículos, bug reportado. Sin terreno activo (`!hayTerreno`),
    // directo a 0 — ni vale la pena llamar a `queryTerrainElevation`, que
    // sin terreno siempre da `null`.
    // ── Copas grandes: el punto central no basta ─────────────────────────
    //
    // Un solo muestreo describe el terreno EN ese punto, no bajo toda la
    // copa. Para un árbol normal (radio de un par de metros) el punto
    // central es representativo — el terreno yucateco es karst suave y no
    // cambia gran cosa en tan poco trecho. Pero una copa FUNDIDA (la masa de
    // selva, ver el worker) puede llegar a 13-14 m de radio, y ahí sí puede
    // haber un montículo real dentro de esa huella que el centro no ve: la
    // malla de terreno que MapLibre PINTA sube por encima de la copa en ese
    // punto, y como la capa usa `renderingMode: '3d'` (se prueba profundidad
    // contra el terreno, para que un árbol detrás de una loma quede oculto
    // como debe), esa parte de la copa desaparece detrás del montículo — "el
    // relieve se lo traga". Reportado con captura.
    //
    // La corrección es la que se pidió: usar el relieve de verdad, no un
    // margen inventado. Se muestrea el punto MÁS ALTO de cinco (centro y los
    // cuatro cardinales al borde del radio) y ese es el suelo del árbol. Con
    // el peor caso de la huella como referencia, ningún punto de la malla de
    // terreno bajo la copa puede quedar por encima de ella — lo único que
    // puede seguir hundido es el tronco, que ya está diseñado para eso
    // (HUNDIMIENTO_TRONCO_M) y de todas formas queda tapado por el follaje.
    //
    // Solo para copas por encima de RADIO_MUESTREO_MULTIPLE: los árboles de
    // uno en uno son la inmensa mayoría (la fusión reduce mucho el recuento,
    // ver el worker) y su huella es pequeña, así que un muestreo extra ahí
    // sería gastar consultas al DEM sin ganar nada — la de un solo punto ya
    // costaba lo bastante como para servir el conjunto recortado en vez de
    // los candidatos crudos (comentario de arriba, +1s/chunk medido).
    const RADIO_MUESTREO_MULTIPLE = 6;
    const elevar = (lng, lat) => map.queryTerrainElevation({ lng, lat }, { exaggerated: true }) ?? 0;
    for (const t of elegidos) {
        if (!hayTerreno) { t.suelo = 0; continue; }
        if (t.radio <= RADIO_MUESTREO_MULTIPLE) {
            t.suelo = elevar(t.lng, t.lat);
            continue;
        }
        // Metros a grados: 111 320 m por grado de latitud (misma constante
        // que ya usa el resto de este módulo de árboles, 40075016.686/360);
        // en longitud se corrige por el paralelo, que es lo que hace que un
        // grado de longitud "encoja" según nos alejamos del ecuador.
        const mPorGradoLat = 40_075_016.686 / 360;
        const mPorGradoLng = mPorGradoLat * Math.cos((t.lat * Math.PI) / 180);
        const dLatR = t.radio / mPorGradoLat;
        const dLngR = t.radio / mPorGradoLng;
        t.suelo = Math.max(
            elevar(t.lng, t.lat),
            elevar(t.lng + dLngR, t.lat),
            elevar(t.lng - dLngR, t.lat),
            elevar(t.lng, t.lat + dLatR),
            elevar(t.lng, t.lat - dLatR),
        );
    }
    const tSuelo = performance.now();

    // Traza (perfLog). `dosel` y `candidatos` separados a propósito: son dos
    // viajes distintos (enrutado ESTABLE por tesela / repartido por turno,
    // ver arbolesWorkerPool.js) — verlos juntos como antes escondía cuál de
    // los dos era el que se estaba poniendo lento.
    // Se separa el TRABAJO (lo que el worker tardó de verdad, que él mismo
    // reporta) de la ESPERA (lo que se pasó en cola). Medirlos juntos, como
    // se hacía, no distingue "el worker es lento" de "hay demasiada cola", y
    // esas dos cosas se arreglan de formas opuestas: una optimizando el
    // bucle, la otra pidiendo menos a la vez.
    const msTrabajo = elegidos.msWorker ?? 0;
    perfEvento('chunk', tSuelo - t0, {
        worker: true,
        'ms trabajo': Math.round(msTrabajo),
        'ms espera': Math.max(0, Math.round((tWorker - t0) - msTrabajo)),
    });
    perf(
        `[perf][chunk] ${clave} elegidos=${elegidos.length} cupo=${cupo}` +
        ` | dosel(compartido)=${(tDosel - t0).toFixed(1)}ms candidatos(worker)=${(tWorker - tDosel).toFixed(1)}ms` +
        ` sueloFinal=${(tSuelo - tWorker).toFixed(1)}ms total=${(tSuelo - t0).toFixed(1)}ms`,
    );

    return elegidos;
}

// Cubetas fijas para el cupo — ver el comentario junto a su uso, en
// puntosArbolesEnVista. El número EXACTO que sale del reparto armónico
// cambia con cada remuestreo (depende del ranking por distancia, que se
// recalcula siempre), pero para la vista no importa la diferencia entre,
// digamos, 218 y 223 árboles — sí importa, y mucho, si ese cambio de número
// tira toda la caché de un chunk que geográficamente no se movió. Al
// REDONDEAR HACIA ARRIBA a la cubeta más chica que alcanza, pequeños
// vaivenes de ranking (que no cambian de cubeta) mantienen la MISMA clave de
// caché — cero fetch, cero bucle de candidatos, solo la caché sirviendo lo
// que ya tenía. Solo un cambio de cupo grande de verdad (el chunk se alejó
// o se acercó lo suficiente para saltar de cubeta) dispara una reconstrucción
// real, que es justo cuando sí hace falta.
//
// Los valores no son arbitrarios: calzan con el rango real que producía el
// reparto sin cubetas (piso 20, techo 400, ver el `Math.max`/`Math.min` de
// abajo) con más resolución cerca del piso —donde caen la mayoría de los
// chunks lejanos, según los logs— y más separación cerca del techo, donde
// unos pocos árboles de más o de menos no se notan.
// ── Menos cubetas: 11 → 6 ───────────────────────────────────────────────
//
// El cupo va en la CLAVE de caché de `chunkCacheado`, así que cada cubeta
// distinta es una entrada distinta del MISMO chunk físico. Con 11 cubetas ×
// 3 estados hay hasta 33 claves por chunk — 300 entradas de caché se llenan
// en nada y la expulsión se lleva chunks que sigues mirando.
//
// Peor aún para lo que el usuario reporta: mover la cámara un poco reordena
// el ranking una posición, y con cubetas juntas eso basta para saltar de
// cubeta → fallo de caché → recálculo COMPLETO del chunk (375-689 ms en sus
// logs) → un número distinto de árboles para el mismo pedazo de selva.
// Eso es "muevo tantito el zoom y se actualiza".
//
// Con 6 cubetas hace falta un cambio de ranking mucho mayor para cruzar de
// una a otra, así que la mayoría de los gestos pequeños ahora ACIERTAN en
// caché y no mueven un solo árbol. Lo que se pierde es granularidad de
// densidad entre cubetas vecinas — a esa distancia, unos árboles de más o de
// menos no se distinguen; un recálculo entero sí se ve.
//
// ── Y las cubetas son POTENCIAS DE 2, no una lista a mano ───────────────
//
// La lista era [20, 45, 90, 160, 270, 400], con el 400 como techo duro. Ese
// techo era el bug de densidad reportado: 400 árboles es una barbaridad para
// una tesela z21 (0.03 ha) y una miseria para una z13 (2086 ha), y era el
// MISMO número para las dos. Con el cupo derivado de la superficie real
// (ver `cupoDeChunk` más abajo) el rango legítimo va de 1 a varios miles, y
// una lista a mano no lo cubre.
//
// Potencia de 2 hacia ABAJO, nunca hacia arriba: el redondeo al entero más
// cercano podía pasarse del presupuesto de la vista (medido: 7200 árboles en
// pantalla con un presupuesto de 6000). Y de paso encaja con el `paso` del
// worker, que ya es una potencia de 2 de `pasoBase` justo para que las
// rejillas de dos cupos distintos estén ANIDADAS y un árbol que sobrevive un
// cambio de cupo caiga en la misma posición exacta (ver el bloque de
// `potencia` en workers/arbolesChunkWorker.js).
function cupoEnCubeta(cupo) {
    if (cupo < 1) return 0;
    return 2 ** Math.floor(Math.log2(cupo));
}

// Caché de la ÚLTIMA versión conocida de cada chunk FÍSICO — a propósito
// SIN el cupo en la clave (a diferencia de `cacheChunk` arriba, que sí lo
// necesita para no confundir dos peticiones distintas). Un chunk es un
// trabajo DETERMINISTA: mismo z/x/y con el mismo terreno da siempre el
// mismo resultado (ver la cabecera de este archivo) — si ya se calculó una
// vez, sigue siendo válido mientras no cambie nada real (posición, terreno).
// El cupo por sí solo NO invalida ese conocimiento, solo decide cuántos de
// esos árboles se muestran esta vez.
//
// Se usa en `puntosArbolesEnVista` como RELLENO mientras el chunk se
// recalcula con el cupo de ESTE remuestreo (por el cupo en cubetas de
// arriba, normalmente porque de verdad cambió de banda, no por ruido) —
// así un chunk ya visible nunca se queda "sin nada que mostrar" mientras
// espera su turno, se sigue viendo con los datos de la vez pasada hasta que
// llega el reemplazo. Pedido explícito, con una analogía que es exacta: si
// C+D=X y D todavía no se recalculó pero C no cambió, usar el C de siempre
// en vez de tratarlo como si no se supiera nada.
const ultimoPorChunk = new Map(); // "z/x,y#hayTerreno" -> Array<punto>

function claveFisicaChunk(z, x, y, hayTerreno) {
    return `${z}/${x},${y}#${hayTerreno ? 't' : 'p'}`;
}

// ── Cachés en memoria con PESO: árboles, no entradas ────────────────────
//
// `ultimoPorChunk` y `cacheChunk` se acotaban en ENTRADAS (600 chunks). Con el
// muestreo por superficie real un chunk lleva hasta miles de árboles, así que
// 600 entradas podían ser >100 MB retenidos — parte de "la memoria no se libera
// y todo va más lento conforme navego" (el resto eran las superficies de dosel
// de los workers, ver capacidadDispositivo.js). El tope ahora es de ÁRBOLES,
// sacado del presupuesto de RAM del aparato, y la mitad para cada caché (sus
// arrays suelen ser los mismos objetos, así que la cuenta es conservadora).
const pesoUltimo = crearPeso(Math.floor(TOPE_ARBOLES_MEMORIA / 2));
const pesoCache = crearPeso(Math.floor(TOPE_ARBOLES_MEMORIA / 2));

/** Estado de las cachés en memoria, para el pulso de perfLog. */
export const resumenMemoriaArboles = () => (
    `mem árboles ${pesoUltimo.total}+${pesoCache.total}/${TOPE_ARBOLES_MEMORIA}`
    + ` (${ultimoPorChunk.size}+${cacheChunk.size} chunks)`
);

/**
 * Los árboles de la tesela `z/x,y` sacados de OTRO nivel ya calculado, o null.
 *
 * Reportado: "zonas que entran dentro del view y no se renderiza la capa... si
 * no carga no quiere decir que no hagamos con los datos que tenemos". Y el log
 * lo enseña al cruzar de nivel: `zoomChunk=15 ... puntos=0` con 52 teselas,
 * justo después de una vista z14 con 10 800 árboles en esa misma zona. Cada
 * nivel buscaba solo su propia clave, así que un nivel nuevo arrancaba vacío.
 *
 * El muestreo sale de celdas GLOBALES (utils/arbolesMuestreo.js): un árbol
 * tiene la misma posición calcule quien lo calcule, así que el padre recortado
 * a esta tesela son árboles que de verdad están aquí — y al llegar el dato
 * propio conservan su identidad en la capa, sin morir y renacer. Se busca
 * hacia arriba (hasta tres niveles) y si no, los hijos del nivel siguiente.
 */
function datosPrestados(z, x, y, hayTerreno) {
    // Primero los HIJOS (nivel más fino): traen todos los árboles que el
    // nivel actual va a tener y más, así que al llegar el dato propio solo
    // se aclaran — no muere nada que luego renazca. Con el padre primero, al
    // alejar se pintaba el nivel grueso (más ralo) y los árboles que el padre
    // no tenía morían para renacer medio segundo después con el dato propio:
    // medido en la cadena completa, 1 123 árboles que mueren y renacen en
    // menos de 4 s durante un alejamiento continuo de 2 s.
    let resultado = null;
    let faltan = null;
    for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
            const hx = 2 * x + dx;
            const hy = 2 * y + dy;
            let hijo = ultimoPorChunk.get(claveFisicaChunk(z + 1, hx, hy, hayTerreno));
            // Y si falta el hijo, sus cuatro hijos (z+2): un gesto rápido salta
            // niveles (de z16 a z14 en un remuestreo durante el gesto, medido) y
            // entonces el nivel intermedio no se calculó nunca.
            if (!hijo) {
                for (let ny = 0; ny < 2; ny++) {
                    for (let nx = 0; nx < 2; nx++) {
                        const nieto = ultimoPorChunk.get(claveFisicaChunk(z + 2, 2 * hx + nx, 2 * hy + ny, hayTerreno));
                        if (nieto) hijo = hijo ? hijo.concat(nieto) : nieto;
                    }
                }
            }
            if (hijo) resultado = resultado ? resultado.concat(hijo) : hijo.slice();
            else (faltan ??= []).push([hx, hy]);
        }
    }
    if (resultado && !faltan) return resultado;
    // Lo que no cubren los hijos, del ancestro más cercano recortado.
    const zonas = faltan ?? [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]];
    for (let dz = 1; dz <= 3; dz++) {
        const padre = ultimoPorChunk.get(claveFisicaChunk(z - dz, x >> dz, y >> dz, hayTerreno));
        if (!padre) continue;
        const cajas = zonas.map(([hx, hy]) => {
            const [lngMin, latMax] = esquinaTile(hx, hy, z + 1);
            const [lngMax, latMin] = esquinaTile(hx + 1, hy + 1, z + 1);
            return [lngMin, latMin, lngMax, latMax];
        });
        const recorte = padre.filter((t) => cajas.some(([o, s2, e, n]) => t.lng >= o && t.lng < e && t.lat > s2 && t.lat <= n));
        return resultado ? resultado.concat(recorte) : recorte;
    }
    return resultado;
}

function datosDeOtroNivel(z, x, y, hayTerreno) {
    return conLoDibujado(datosPrestados(z, x, y, hayTerreno), z, x, y);
}

/**
 * Un relleno provisional más lo que YA estaba dibujado en esta tesela. El
 * relleno (hijos o padre en memoria, o el cálculo de esta tesela con OTRO
 * cupo) puede no traer un árbol que se veía: medido en el arnés al alejar un
 * nivel, 80-91 árboles morían en la pintura inicial y renacían 290 ms después
 * al llegar el dato propio. Con lo dibujado dentro del relleno, al llegar el
 * dato propio solo se aclara: nada muere para renacer.
 */
// SIMDES (client): con claves NUMÉRICAS (antes, un texto por árbol y por nivel en cada remuestreo:
// lo más caro del remuestreo después de `emitir`, medido en Brave y Firefox).
const clavePos = (t) => (t._kNum ??= Math.round((t.lng + 180) * 1e5) * 33_554_432 + Math.round((t.lat + 90) * 1e5));
// La unión de la vez anterior se REUSA si lo dibujado ya cabe en ella (casi siempre, al arrastrar):
// la misma lista, sin rehacerla, y con sus arreglos planos ya armados (ver planosDe).
const unionPorRelleno = new WeakMap();
function conLoDibujado(relleno, z, x, y) {
    const previos = porTeselaDeUltimaSalida(z).get(x * 2 ** z + y);
    if (!previos?.length) return relleno;
    if (!relleno?.length) return previos.slice();
    const memo = unionPorRelleno.get(relleno);
    if (memo && previos.every((t) => memo.claves.has(clavePos(t)))) return memo.union;
    const claves = new Set();
    for (const t of relleno) claves.add(clavePos(t));
    const union = relleno.slice();
    for (const t of previos) { const k = clavePos(t); if (!claves.has(k)) { claves.add(k); union.push(t); } }
    unionPorRelleno.set(relleno, { union, claves });
    return union;
}

// Lo último emitido, agrupado por tesela del nivel pedido. Se agrupa una vez
// por nivel y por emisión (perezoso): O(árboles), no O(árboles × chunks).
let emisionPrevia = null; // la última del worker (ver `anterior` en emitirEnHilo)
let ultimaSalida = []; // un arreglo (reparto local) o una emisión del worker (ver `emisionDe`)
const salidaActual = () => (Array.isArray(ultimaSalida) ? ultimaSalida : ultimaSalida.lista());
let agrupadoUltimaSalida = null;
// Lo que el worker ya dejó ordenado por tesela (ver `agrupar` en workers/repartoWorker.js), por nivel.
// Con esto ya no se reagrupa TODO en el hilo principal tras cada emisión (medido: ~0.5-0.8 s por
// recorrido): se busca la tesela pedida y se arma solo esa.
let gruposUltimaSalida = null;
function deGrupos(g, objeto) {
    const hechas = new Map();
    return {
        get(clave) {
            if (hechas.has(clave)) return hechas.get(clave);
            let lo = 0, hi = g.claves.length - 1, p = -1;
            while (lo <= hi) { const mid = (lo + hi) >> 1, v = g.claves[mid]; if (v === clave) { p = mid; break; } if (v < clave) lo = mid + 1; else hi = mid - 1; }
            let lista;
            if (p >= 0) { lista = []; for (let i = g.inicio[p]; i < g.inicio[p + 1]; i++) lista.push(objeto(g.orden[i])); }
            hechas.set(clave, lista);
            return lista;
        },
    };
}
function porTeselaDeUltimaSalida(z) {
    const g = gruposUltimaSalida?.salida === ultimaSalida ? gruposUltimaSalida.porNivel.get(z) : null;
    if (g) return g;
    // Un agrupado por nivel (se piden z y z+1 alternando, uno por hoja).
    if (agrupadoUltimaSalida?.fuente !== ultimaSalida) agrupadoUltimaSalida = { fuente: ultimaSalida, porNivel: new Map() };
    const hecho = agrupadoUltimaSalida.porNivel.get(z);
    if (hecho) return hecho;
    const mapa = new Map();
    const n = 2 ** z;
    for (const t of salidaActual()) {
        if (t._mx === undefined) [t._mx, t._my] = aMercator(t.lng, t.lat);
        const mx = t._mx; const my = t._my;
        const k = Math.floor(mx * n) * n + Math.floor(my * n);
        const lista = mapa.get(k);
        if (lista) lista.push(t); else mapa.set(k, [t]);
    }
    agrupadoUltimaSalida.porNivel.set(z, mapa);
    return mapa;
}

const claveMemoria = (z, x, y, cupo, hayTerreno, mascara) => (
    `${z}/${x},${y}@${cupo}b${cupoBajaDe(z, y)}#${hayTerreno ? 't' : 'p'}${mascara ? 'm' : 's'}`
);

// ── Cupo de vegetación BAJA por tesela ─────────────────────────────────────
//
// Aparte del de árboles: un macollo de zacate mide un metro, no diez. Con el
// mismo cupo que los árboles, en una tesela z21 (18 m de lado) cabían 1-2
// plantas: reportado, "en z20 los arbustos desaparecen". Sale de la SUPERFICIE
// de la tesela (1 500 plantas/ha) y del equipo (`cupoHojaVigente`, el cupo por
// hoja del LOD), así que es determinista por tesela y va en la clave de caché.
//
// Más densa en teselas más FINAS: una tesela fina es una tesela cercana (el
// LOD cuádruple las subdivide por tamaño en pantalla, y el modo a pie por
// distancia), y un macollo de un metro solo se distingue de cerca. Lejos, 1 500
// por hectárea ya tapan lo que se ve; a los pies, hacen falta ~4 000 para que
// el pastizal no se vea salpicado (reportado a pie: "el zacate y los
// arbustos no se ven densos"). Sigue siendo función de la tesela: va en la
// clave de caché igual que antes.
let cupoHojaVigente = 512;
function cupoBajaDe(z, y) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))) * 180) / Math.PI;
    const ha = ((CIRCUNFERENCIA_M * Math.cos((lat * Math.PI) / 180)) / 2 ** z) ** 2 / 10_000;
    const densidad = densidadBajaHa(z);
    return Math.max(0, cupoEnCubeta(Math.min(densidad * ha, cupoHojaVigente)));
}

/** ¿Este chunk ya está en memoria? Síncrono y sin efectos: sirve para decidir
 *  QUÉ pedir sin pedirlo. Un acierto es gratis (la promesa ya está resuelta o
 *  en camino); un fallo es red + worker, y eso es lo que hay que racionar. */
const hayEnMemoria = (z, x, y, cupo, hayTerreno, mascara) => (
    cacheChunk.has(claveMemoria(z, x, y, cupo, hayTerreno, mascara))
);

function chunkCacheado(map, z, x, y, cupo, hayTerreno, vistaMascara) {
    // El RECORTE de la máscara para este chunk cuesta ~3 ms y solo hace falta
    // si de verdad hay que construir. Antes se hacía para los 48 chunks de la
    // vista en cada remuestreo —144 ms de HILO PRINCIPAL— aunque 40 de ellos
    // salieran de caché y ni lo miraran. Sumado al rasterizado de la vista
    // (~113 ms, más abajo) eso son ~257 ms de hilo principal por remuestreo, y
    // con remuestreos cada ~100 ms no queda hilo para que MapLibre pinte sus
    // propias teselas: reportado como "todo carga lentísimo, hasta los
    // edificios" — que son teselas vectoriales de MapLibre, no de este motor.
    //
    // De la máscara, la clave de caché solo necesita su PRESENCIA, que es una
    // propiedad de la vista entera (ver donde se normaliza `vistaMascara`).
    // Así que el recorte baja hasta `construirChunk`, que solo corre en fallo.
    const mascara = vistaMascara;
    // El zoom Y el cupo van en la clave: el mismo x,y a otro nivel es otra
    // extensión de terreno, y el mismo chunk con otro cupo tiene otro número
    // de árboles. Sin esto, al alejarse se servirían desde caché los árboles
    // del nivel anterior, en el sitio equivocado.
    //
    // `hayTerreno` TAMBIÉN va en la clave: un chunk construido con el
    // terreno apagado (árboles a altura plana 0) no es el mismo resultado
    // que el mismo chunk con terreno real — si alguien prende/apaga el
    // terreno sin moverse de sitio, cada uno necesita su propia entrada
    // (si no, al reactivar el terreno seguirían viéndose a altura 0 hasta
    // que el caché expulsara esa entrada por casualidad).
    // El ESTADO va en la clave: el mismo chunk visto de cerca y de lejos son
    // dos muestreos distintos (paso y fusión, ver ESTADOS en arbolesGeom.js),
    // así que no pueden compartir entrada de caché.
    // La PRESENCIA de máscara entra en la clave (`m`/`s`), no su contenido.
    // Un chunk calculado antes de que cargaran las teselas vectoriales de
    // calles y edificios tiene árboles sobre la carretera; sin esto, esa
    // versión se quedaría cacheada para siempre y el filtro no se vería
    // nunca en las zonas ya visitadas. Las teselas cargan una vez y se
    // quedan, así que esto cuesta como mucho UN recálculo por chunk.
    // Sin `estado`: la banda ya no toca el muestreo (ver SEPARACION_MUESTREO_M
    // en arbolesGeom.js), así que los tres estados comparten entrada. Eso
    // divide por tres las claves por chunk físico y, sobre todo, hace que
    // cambiar de banda NO dispare un recálculo.
    const clave = claveMemoria(z, x, y, cupo, hayTerreno, mascara);
    // ── LRU de verdad, no FIFO ──────────────────────────────────────────
    //
    // `Map` conserva el orden de INSERCIÓN, y la expulsión de más abajo toma
    // `keys().next().value` = la entrada más vieja por inserción. Sin
    // reinsertar en el acierto, eso es FIFO: el chunk que estás mirando
    // ahora mismo se expulsa si se insertó hace 300 claves, por muy usado
    // que esté. Con el cupo y el estado en la clave hay hasta 33 claves por
    // chunk físico, así que 300 entradas se llenan enseguida navegando —
    // y entonces volver a una zona ya vista cuesta un recálculo completo.
    // Es la causa medible de "conforme más navego más lento se pone".
    //
    // Borrar y volver a poner mueve la entrada al final: ahora la que se
    // expulsa es la MENOS USADA, no la más antigua.
    if (cacheChunk.has(clave)) {
        const vivo = cacheChunk.get(clave);
        cacheChunk.delete(clave);
        cacheChunk.set(clave, vivo);
        perfEvento('chunk', null, { memoria: true });
        return vivo;
    }
    // ── memoria → IndexedDB → worker ────────────────────────────────────
    //
    // El paso de disco va en medio: si la zona ya se calculó en una sesión
    // anterior, se pinta sin tocar red ni worker (200-1100 ms por chunk
    // ahorrados, medido). En fallo de disco se cae al worker como siempre;
    // la caché nunca bloquea ni puede tumbar el remuestreo.
    const clavePersistente = claveCache(z, x, y, hayTerreno, !!mascara, cupo, cupoBajaDe(z, y));
    // Los límites geográficos de ESTA tesela, para que la caché pueda
    // comprobar que lo que saca del disco de verdad cae aquí dentro y no es
    // el resto de otra tesela o de una versión anterior — ver `validar` en
    // arbolesCachePersistente.js.
    const [lngMin, latMax] = esquinaTile(x, y, z);
    const [lngMax, latMin] = esquinaTile(x + 1, y + 1, z);
    const p = leerChunk(clavePersistente, {
        lngMin, latMin, lngMax, latMax,
    }).then((guardadoEnDisco) => {
        if (guardadoEnDisco) {
            perfEvento('chunk', 0, { disco: true });
            perf(`[perf][chunk] ${z}/${x},${y} servido de IndexedDB (${guardadoEnDisco.length} árboles, sin worker)`);
            return guardadoEnDisco;
        }
        return construirChunk(map, z, x, y, cupo, hayTerreno).then((calculado) => {
            // Solo se guarda el resultado DEFINITIVO. `null` = faltó
            // elevación y hay que reintentar: guardarlo dejaría un chunk a
            // medias en disco para siempre.
            // Ni uno PROVISIONAL: el worker no pudo leer la máscara de calles y
            // edificios (sin red ni archivo) y lo dio sin descontar.
            if (calculado && !calculado.provisional) guardarChunk(clavePersistente, calculado);
            return calculado;
        });
    }).then((r) => {
        // Solo se conserva el resultado DEFINITIVO. Si faltó elevación
        // (null), se borra para que el siguiente intento lo reconstruya.
        if (r === null) { quitarConPeso(cacheChunk, pesoCache, clave); return r; }
        // Provisional: se pinta, pero el siguiente remuestreo lo vuelve a pedir.
        if (r.provisional) quitarConPeso(cacheChunk, pesoCache, clave);
        // Actualiza el "último conocido" de este chunk FÍSICO (sin cupo en
        // la clave) — ver el comentario grande junto a `ultimoPorChunk`.
        // Cualquier cupo sirve: sea cual sea el que tocó calcular esta vez,
        // es información real y vigente sobre este pedazo de mapa.
        const claveFisica = claveFisicaChunk(z, x, y, hayTerreno);
        ponerConPeso(ultimoPorChunk, pesoUltimo, claveFisica, r, r.length, TOPE_CACHE_MEMORIA);
        // El peso de la entrada de `cacheChunk` se conoce ahora, al resolver.
        if (cacheChunk.get(clave) === p) fijarPeso(cacheChunk, pesoCache, clave, r.length, TOPE_CACHE_MEMORIA);
        return r;
    });
    ponerConPeso(cacheChunk, pesoCache, clave, p, 0, TOPE_CACHE_MEMORIA);
    return p;
}

/**
 * Devuelve { puntos, elevacionCompleta } para el encuadre actual: la unión
 * de los chunks visibles (los más cercanos a la cámara, hasta el techo
 * que fija `maxChunksPara()`).
 *
 * `elevacionCompleta` es false si algún chunk no pudo terminarse porque el
 * terreno de esa zona aún no había cargado; quien llama debe volver a
 * pedirlo cuando el mapa se asiente.
 *
 * `alProgresar(puntosHastaAhora, resueltos, total)` — opcional. Si se pasa,
 * se llama varias veces MIENTRAS los chunks van llegando (no solo al
 * final) — ver el comentario grande junto a `INTERVALO_PROGRESO_MS` más
 * abajo para el porqué y el riesgo que evita.
 */
// La identidad de un árbol para la capa y el sembrador (la misma que `clavePunto` en arbolesCapa3d.js).
const clavePunto = (p) => (p._claveNum ??= Math.round((p.lng + 92) * 1e6) * 8_388_608 + Math.round((p.lat - 18) * 1e6));

// La orilla de la mancha: copia ENCOGIDA del árbol en el escalón `e` (0..1), reusada mientras el
// escalón y el árbol no cambien (un objeto nuevo por siembra hacía que la capa los reescribiera).
const ORILLA = Symbol('orilla');
export function copiaDeOrilla(p, e) {
    const ya = p[ORILLA];
    if (ya?.e === e && ya.radioBase === p.radio && ya.altoBase === p.alto && ya.copia.banda === p.banda && ya.copia.suelo === p.suelo) return ya.copia;
    const copia = { ...p, radio: (p.radio ?? 1) * (0.45 + 0.55 * e), alto: p.alto != null ? p.alto * (0.55 + 0.45 * e) : p.alto };
    p[ORILLA] = { e, radioBase: p.radio, altoBase: p.alto, copia };
    return copia;
}

// Lo que devuelve el worker, PEREZOSO: los objetos se buscan solo cuando se piden. Con la diferencia
// (`desde`, `toca`, `salen`) el sembrador toca solo lo que cambió; antes, cada emisión (~180 por
// recorrido) recorría las ~9 000 salidas aquí, en la orilla y en el sembrador (medido: ~1.6 s de
// ~2.3 s del hilo principal). `lista()` arma la salida completa, como antes, para quien la quiera.
function emisionDe(r, llenas, total) {
    const inicios = new Float64Array(llenas.length + 1);
    for (let li = 0; li < llenas.length; li++) inicios[li + 1] = inicios[li] + llenas[li].length;
    // Los ganadores de una costura (fundidos en el worker): índice global → su fila en fIdx.
    let ganadores = null;
    const BANDAS = [ESTADOS.detalle.clave, ESTADOS.cerca.clave, ESTADOS.medio.clave, ESTADOS.lejos.clave, ESTADOS.plano.clave];
    const objeto = (j) => {
        const i = r.idx[j];
        let lo = 0, hi = llenas.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (inicios[mid] <= i) lo = mid; else hi = mid - 1; }
        const orig = llenas[lo][i - inicios[lo]];
        if (!ganadores) { ganadores = new Int32Array(total).fill(-1); for (let g = 0; g < (r.fIdx?.length ?? 0); g++) ganadores[r.fIdx[g]] = g; }
        const g = ganadores[i];
        let t = orig;
        // El ganador de una costura es una COPIA con su copa agrandada; se reusa mientras no cambie.
        if (g >= 0) {
            const f = orig._fusion;
            t = f && f.radio === r.fRadio[g] && f.fundidos === r.fN[g] && f.suelo === orig.suelo && f.alto === orig.alto
                ? f : (orig._fusion = { ...orig, _fusion: undefined, radio: r.fRadio[g], fundidos: r.fN[g] });
        }
        t.banda = BANDAS[r.banda[j]];
        return t;
    };
    /** Lo que se siembra de la salida j (con su encogido de orilla), o null si la orilla la raleó. */
    const sembrable = (j) => {
        const c = r.orilla[j];
        if (!c) return null;
        const p = objeto(j);
        return c === 17 ? p : copiaDeOrilla(p, (c - 1) / 16);
    };
    let completa = null;
    return {
        id: r.id, desde: r.desde, toca: r.toca, salen: r.salen, length: r.m, objeto, sembrable,
        lista: () => (completa ??= Array.from({ length: r.m }, (_, j) => objeto(j))),
        sembrables: () => { const out = []; for (let j = 0; j < r.m; j++) { const p = sembrable(j); if (p) out.push(p); } return out; },
    };
}

// Arreglos planos de una lista de árboles para el worker del reparto (ver emitirEnHilo), guardados
// con la lista: las listas de teselas y costuras no cambian una vez armadas.
const planosPorLista = new WeakMap();
// Copa típica de selva baja yucateca (5-12 m). A nivel de módulo: la usan planosDe y puntosArbolesEnVista
// (antes vivía dentro de la segunda y planosDe tronaba con un árbol sin radio).
const DIAMETRO_COPA_M = 10;

function planosDe(r) {
    let q = planosPorLista.get(r);
    if (q && q.n === r.length) return q;
    const n = r.length;
    q = { n, mx: new Float64Array(n), my: new Float64Array(n), diam: new Float32Array(n), sorteo: new Float32Array(n), clave: new Float64Array(n), cid: new Float64Array(n),
        lng: new Float64Array(n), lat: new Float64Array(n), radio: new Float32Array(n), rango: new Float32Array(n), baja: new Uint8Array(n), fundidos: new Uint16Array(n) };
    for (let k = 0; k < n; k++) {
        const t = r[k];
        if (t._mx === undefined) [t._mx, t._my] = aMercator(t.lng, t.lat);
        q.mx[k] = t._mx; q.my[k] = t._my;
        q.diam[k] = t.radio > 0 ? t.radio * 2 : DIAMETRO_COPA_M;
        q.sorteo[k] = (t._sorteo ??= sorteoAclareo(Number.isFinite(t.forma) ? t.forma : hashPosicion(t.lng, t.lat)));
        q.clave[k] = (t._kNum ??= Math.round((t.lng + 180) * 1e5) * 33_554_432 + Math.round((t.lat + 90) * 1e5));
        q.cid[k] = clavePunto(t); // la de la capa y el sembrador: con ella el worker manda la diferencia
        q.lng[k] = t.lng; q.lat[k] = t.lat; q.radio[k] = t.radio ?? 0; q.rango[k] = t.rango ?? 2;
        q.baja[k] = ESPECIES[t.especie]?.comunidad === 'baja' ? 1 : 0; q.fundidos[k] = t.fundidos ?? 1;
    }
    planosPorLista.set(r, q);
    return q;
}

export async function puntosArbolesEnVista(map, alProgresar) {
    // Traza (perfLog).
    const t0 = performance.now();
    const zoomMapa = map.getZoom();
    if (zoomMapa < ZOOM_MINIMO_ARBOLES) return { puntos: [], elevacionCompleta: true };

    const z = chunkZoomPara(map, zoomMapa);

    // Extensión visible, ENSANCHADA por MARGEN_VISTA. Con la cámara inclinada
    // esto ya se estira mucho hacia el horizonte; el margen añade además un
    // borde a los lados para que al panear los árboles entren ya hechos.
    const b = map.getBounds();
    const dLng = (b.getEast() - b.getWest()) * MARGEN_VISTA;
    const dLat = (b.getNorth() - b.getSouth()) * MARGEN_VISTA;
    const centro = map.getCenter(); // estado puro de cámara: no depende del terreno


    // ── FRUSTUM REAL, no la caja envolvente ─────────────────────────────
    //
    // El rango de teselas de arriba sigue saliendo del AABB de `getBounds()`
    // — pero eso es solo para ENUMERAR candidatos, que es barato. Con la
    // cámara inclinada ese AABB es enorme (se estira hasta el horizonte) y
    // mete un montón de teselas laterales que NUNCA se ven: el trapecio que
    // de verdad se ve es mucho más angosto que su caja.
    //
    // El filtro de verdad es proyectar cada tesela a PANTALLA. `map.project`
    // ya aplica pitch y bearing, así que el trapecio sale gratis y exacto,
    // sin escribir ninguna geometría propia. Y de paso da las dos cosas que
    // hacían falta:
    //
    //   · `px`  — el ancho en píxeles de la tesela en pantalla. Esta es la
    //     magnitud ABSOLUTA con la que se decide la banda (ver
    //     `estadoParaChunk`). Antes la banda salía de `i / elegidos.length`,
    //     un ranking RELATIVO: con 6 teselas visibles el puesto 5 era
    //     "lejos" aunque estuviera a 200 m, y al entrar más teselas el mismo
    //     chunk pasaba a "cerca". Eso reconstruía el chunk entero (el estado
    //     va en la clave de caché) — el bug de "los árboles de lejos se
    //     re-muestran solos".
    //   · `d`   — distancia al centro de PANTALLA, no al centro geográfico.
    //     Es lo pedido: lo que está en medio de la pantalla manda; los
    //     bordes se recortan primero.
    const lienzo = map.getCanvas();
    // ── El lienzo, SIEMPRE en píxeles CSS ───────────────────────────────
    //
    // Un canvas tiene DOS tamaños y no son el mismo número:
    //
    //     <canvas width="2526" height="692"          ← píxeles de DISPOSITIVO
    //             style="width:1263px; height:346px"> ← píxeles CSS (DPR 2)
    //
    // `map.project()` devuelve píxeles CSS, así que todo lo de aquí abajo
    // —el frustum, el tamaño de tesela, los umbrales de banda— tiene que ir
    // en CSS. El respaldo era `lienzo.clientWidth || lienzo.width`, y ahí
    // estaba el fallo: cuando el mapa se mide ANTES de que el layout resuelva
    // (justo lo que pasa al abrir el modal de detalles) `clientWidth` es 0 y
    // caía a `lienzo.width`, que son píxeles de DISPOSITIVO. Con DPR 2 eso es
    // el doble de ancho del real, y entonces el frustum, los cupos y las
    // bandas se calculan sobre una pantalla que no existe. Reportado: "si
    // entro en ver detalles los árboles se mueren y quedan mega pelones los
    // chunks de forma muy rara".
    //
    // El respaldo correcto convierte a CSS en vez de cambiar de unidad.
    const dpr = window.devicePixelRatio || 1;
    const anchoPx = lienzo.clientWidth || Math.round(lienzo.width / dpr);
    const altoPx = lienzo.clientHeight || Math.round(lienzo.height / dpr);
    const cxPx = anchoPx / 2;
    const cyPx = altoPx / 2;

    // ── ¿Hacia dónde va la cámara? ──────────────────────────────────────
    //
    // La mide `registrarMovimiento` durante el gesto. Si la última muestra es
    // de hace más de DT_VELOCIDAD_MAX_MS, el usuario lleva rato quieto y no
    // hay dirección que seguir.
    const tAhora = performance.now();
    const mov = movimientoPorMapa.get(map);
    const movVigente = mov && tAhora - mov.t <= DT_VELOCIDAD_MAX_MS;
    const velX = movVigente ? mov.vx : 0;
    const velY = movVigente ? mov.vy : 0;
    // La cámara de este remuestreo, una vez: la usan el frustum (tamaño y
    // posición de cada tesela) y `emitir` (la banda de cada árbol).
    const cam = camaraDeMapa(map);
    const holguraX = anchoPx * MARGEN_VISTA;
    const holguraY = altoPx * MARGEN_VISTA;

    // ── LOD POR ÁRBOL CUÁDRUPLE (quadtree), no un solo nivel para toda la vista ──
    //
    // Reportado con captura: "se mezclan árboles de z20 en z18, baja y alta
    // resolución generando inconsistencias", y "a distancia lejana se pone mega
    // lento". Las dos cosas tenían la misma causa. Toda la vista usaba el nivel
    // del zoom, así que con la cámara inclinada el horizonte se llenaba de
    // teselas diminutas: `visibles=269 techo=64` a zoom 18. Solo 64 se
    // recalculaban; las otras ~126 se pintaban para siempre con lo que hubiera
    // de otros niveles (`repintados=126`), con otra densidad y otro tamaño de
    // copa. Y a zoom 14, 146 teselas visibles con remuestreos de 1.2-1.5 s.
    //
    // Es el mismo problema que resuelve el LOD de terreno (Ulrich, "Rendering
    // Massive Terrains using Chunked Level of Detail", 2002): se parte de
    // teselas gruesas y se subdivide solo mientras la tesela ocupa en pantalla
    // más que una tesela nominal del nivel fino. Cerca quedan teselas del nivel
    // del zoom; lejos, teselas gruesas del mismo tamaño EN PANTALLA. El número
    // de chunks queda acotado por el área de pantalla, no por lo lejos que
    // llegue el horizonte, y cada tesela visible se calcula en su propio nivel:
    // nada se queda pintado con datos prestados.
    //
    // Histéresis: una tesela que ya era hoja necesita pasar un 35 % el umbral
    // para dividirse, y una que estaba dividida necesita bajar un 35 % para
    // volver a juntarse. Sin esto un pelo de cámara cambiaría el nivel de las
    // teselas en la frontera, y con él sus árboles.
    // z11 como hoja más gruesa: el dosel existe desde z6, y un chunk z11 cuesta
    // ~41 ms de worker (z10, 142 ms: demasiado). Sin bajar de z13 el horizonte
    // a zoom 14 seguía necesitando 49 teselas.
    const NIVEL_MIN_CHUNK = 11;
    const PROFUNDIDAD_LOD = 5;
    const zBase = Math.max(NIVEL_MIN_CHUNK, z - PROFUNDIDAD_LOD);
    const HISTERESIS_LOD = 1.35;
    const pxNominalFino = 512 * 2 ** (zoomMapa - z);
    const hayTerrenoAhora = map.getTerrain() != null;
    const anillos = sueloPorMapa.get(map)?.anillos ?? [];
    const anilloM = anillos.reduce((m, [, r]) => Math.max(m, r), 0);
    const anilloMerc = anilloM * cam.uPorM;
    // Distancia en planta (Mercator) de la cámara al punto más cercano de la
    // tesela: 0 si la cámara está encima.
    const distPlanta = (zt, x, y) => {
        const lado = 1 / 2 ** zt;
        const x0 = x * lado; const y0 = y * lado;
        return Math.hypot(Math.min(Math.max(cam.x, x0), x0 + lado) - cam.x,
            Math.min(Math.max(cam.y, y0), y0 + lado) - cam.y);
    };
    // ¿Algún anillo pide bajar esta tesela a un nivel más fino que el suyo?
    const anilloPideDividir = (zt, x, y) => {
        if (!anillos.length) return false;
        const d = distPlanta(zt, x, y);
        return anillos.some(([n, r]) => n > zt && d < r * cam.uPorM);
    };

    // El plano de la cámara, con la matriz de ESTE cuadro: `w` de recorte de un punto del suelo
    // (Mercator). Delante si pasa del plano cercano de MapLibre (distancia al centro / 50); detrás,
    // `map.project` lo devuelve REFLEJADO (divide entre una w negativa), no como no finito.
    const matrizVista = map.transform.modelViewProjectionMatrix;
    const anchoMundo = map.transform.worldSize;
    const wMin = (map.transform.cameraToCenterDistance ?? altoPx) / 50;
    const wDe = (mx, my) => (matrizVista[3] * mx + matrizVista[7] * my) * anchoMundo + matrizVista[15];
    const aLngLat = (mx, my) => [mx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI];

    // Una tesela contra la cámara: null si no se ve, o su tamaño y posición.
    const evaluar = (zt, x, y) => {
        const ladoTeselaMerc = 1 / 2 ** zt;
        const x0 = x * ladoTeselaMerc; const y0 = y * ladoTeselaMerc;
        const mxC = x0 + ladoTeselaMerc / 2; const myC = y0 + ladoTeselaMerc / 2;
        const dxC = mxC - cam.x;
        const dyC = myC - cam.y;
        // Dentro del anillo del modo a pie: entra siempre, como la de debajo
        // de la cámara, y cuenta como vista (se calcula primero).
        const enAnillo = anilloMerc > 0 && distPlanta(zt, x, y) < anilloMerc;
        // La tesela bajo la cámara entra siempre, se proyecte como se proyecte.
        const pegada = enAnillo || (Math.abs(dxC) < ladoTeselaMerc && Math.abs(dyC) < ladoTeselaMerc);
        // Las esquinas que quedan DELANTE del plano de la cámara, más el punto donde cada arista lo
        // cruza: la parte de la tesela que de verdad puede verse. Antes era un margen fijo (centro a
        // más de ¾ de tesela detrás del rumbo = fuera), y con la cámara cenital eso tiraba teselas
        // que SÍ se ven: la franja de abajo de la pantalla sin un árbol (medido en el arnés: teselas
        // a 0.89 lados «detrás», enteras en pantalla).
        const cs = [[x0, y0], [x0 + ladoTeselaMerc, y0], [x0 + ladoTeselaMerc, y0 + ladoTeselaMerc], [x0, y0 + ladoTeselaMerc]];
        const wc = cs.map(([mx, my]) => wDe(mx, my));
        const esquinas = [];
        for (let k = 0; k < 4; k++) {
            const [ax, ay] = cs[k]; const [bx, by] = cs[(k + 1) & 3];
            const wa = wc[k]; const wb = wc[(k + 1) & 3];
            if (wa > wMin) esquinas.push(map.project(aLngLat(ax, ay)));
            if ((wa > wMin) !== (wb > wMin)) {
                const t = (wMin - wa) / (wb - wa);
                esquinas.push(map.project(aLngLat(ax + (bx - ax) * t, ay + (by - ay) * t)));
            }
        }
        // Entera detrás de la cámara: fuera.
        if (esquinas.length < 3 && !pegada) return null;
        const pC = wDe(mxC, myC) > wMin ? map.project(aLngLat(mxC, myC)) : { x: NaN, y: NaN };
        let minX = Infinity; let maxX = -Infinity;
        let minY = Infinity; let maxY = -Infinity;
        for (const q of esquinas) {
            if (q.x < minX) minX = q.x;
            if (q.x > maxX) maxX = q.x;
            if (q.y < minY) minY = q.y;
            if (q.y > maxY) maxY = q.y;
        }
        // Margen de precarga, más ancho para lo que ya está calculado o ya
        // estaba visible: soltar un chunk por un píxel lo mata y lo hace renacer.
        const clave = `${zt}/${x},${y}`;
        const yaCalculado = ultimoPorChunk.has(claveFisicaChunk(zt, x, y, hayTerrenoAhora));
        const dxN0 = Math.min(Math.max(cam.x, x0), x0 + ladoTeselaMerc) - cam.x;
        const dyN0 = Math.min(Math.max(cam.y, y0), y0 + ladoTeselaMerc) - cam.y;
        // Más allá de donde la bruma ya es opaca (mapa/bruma.js: `fin`, en metros, de este cuadro) no se ve nada:
        // ni se siembra ni se dibuja esa tesela. Margen amplio, y mayor para lo ya calculado, para que la orilla
        // no entre y salga con el zoom (sin bruma, `fin` es enorme y no recorta nada).
        if (!pegada && Math.hypot(dxN0, dyN0, cam.z) / cam.uPorM > BRUMA.uCorte.value * (yaCalculado ? 1.7 : 1.3)) return null;
        const factorMargen = yaCalculado ? 2.5 : (teselasVisiblesAntes.has(clave) ? 1.35 : 1);
        const hx = holguraX * factorMargen;
        const hy = holguraY * factorMargen;
        if (!pegada && (maxX < -hx || minX > anchoPx + hx)) return null;
        if (!pegada && (maxY < -hy || minY > altoPx + hy)) return null;
        // Tamaño en pantalla, analítico: f·L/d · √(h/d) (lado equivalente de un
        // trozo de suelo escorzado). No se pliega ni salta con la cámara.
        //
        // Con la distancia al PUNTO MÁS CERCANO de la tesela, no a su centro
        // (Ulrich 2002 usa la caja envolvente). Con el centro, una tesela z12
        // de 8 km que contiene a la cámara tiene el centro a kilómetros, medía
        // poco en pantalla y no se subdividía: a zoom 18 la vista entera salía
        // de 2 teselas z12 (medido en el arnés), árboles de "baja resolución"
        // a los pies de la cámara.
        const pxMaxGeometrico = 512 * 2 ** (zoomMapa - zt) * 2;
        const dxN = Math.min(Math.max(cam.x, x0), x0 + ladoTeselaMerc) - cam.x;
        const dyN = Math.min(Math.max(cam.y, y0), y0 + ladoTeselaMerc) - cam.y;
        const dN = Math.hypot(dxN, dyN, cam.z);
        const px = Math.min(pxMaxGeometrico, ((cam.f * ladoTeselaMerc) / dN) * Math.sqrt(cam.z / dN));
        const centroOk = Number.isFinite(pC.x) && Number.isFinite(pC.y);
        const ex = centroOk ? pC.x - cxPx : 0;
        const ey = centroOk ? pC.y - cyPx : altoPx / 2;
        const enPantalla = pegada || !(maxX < 0 || minX > anchoPx || maxY < 0 || minY > altoPx);
        // Fracción de la caja proyectada dentro del lienzo: pondera la demanda
        // al repartir el presupuesto (ver `divisorPantalla`).
        const areaCaja = Math.max(1, (maxX - minX) * (maxY - minY));
        const fraccionVisible = pegada && esquinas.length < 3 ? 1 : Math.min(1,
            (Math.max(0, Math.min(maxX, anchoPx) - Math.max(minX, 0))
                * Math.max(0, Math.min(maxY, altoPx) - Math.max(minY, 0))) / areaCaja);
        return { z: zt, x, y, d: ex * ex + ey * ey, px, ex, ey, enPantalla, fraccionVisible };
    };

    const lista = [];
    const divididas = new Set();
    let masCercanaGeo = null; // respaldo si la proyección no deja pasar nada
    // En modo a pie el anillo rodea a la cámara también por DETRÁS, fuera de
    // los límites de lo que se ve: se suma a la caja que se enumera.
    let oeste = b.getWest() - dLng; let este = b.getEast() + dLng;
    let norte = b.getNorth() + dLat; let sur = b.getSouth() - dLat;
    if (anilloMerc > 0) {
        const camLL = map.transform.getCameraLngLat();
        const gLng = anilloM / (111_320 * Math.cos((camLL.lat * Math.PI) / 180));
        const gLat = anilloM / 110_574;
        oeste = Math.min(oeste, camLL.lng - gLng); este = Math.max(este, camLL.lng + gLng);
        norte = Math.max(norte, camLL.lat + gLat); sur = Math.min(sur, camLL.lat - gLat);
    }
    const [xMin, yMin] = tileDeLngLat(oeste, norte, zBase);
    const [xMax, yMax] = tileDeLngLat(este, sur, zBase);
    const pila = [];
    for (let x = Math.min(xMin, xMax); x <= Math.max(xMin, xMax); x++) {
        for (let y = Math.min(yMin, yMax); y <= Math.max(yMin, yMax); y++) pila.push([zBase, x, y]);
    }
    let evaluadas = 0;
    while (pila.length && lista.length < 600 && evaluadas < 4000) {
        const [zt, x, y] = pila.pop();
        evaluadas++;
        const t = evaluar(zt, x, y);
        if (!t) {
            if (zt === zBase) {
                const [lngC, latC] = esquinaTile(x + 0.5, y + 0.5, zt);
                const dx = (lngC - centro.lng) * Math.cos((latC * Math.PI) / 180);
                const dy = latC - centro.lat;
                const dGeo = dx * dx + dy * dy;
                if (!masCercanaGeo || dGeo < masCercanaGeo.dGeo) {
                    masCercanaGeo = { z: zt, x, y, d: 0, px: 512, dGeo, enPantalla: true, fraccionVisible: 1 };
                }
            }
            continue;
        }
        const clave = `${zt}/${x},${y}`;
        // Umbral: dividir mientras sus hijas midan al menos media tesela
        // nominal del nivel fino. Igual dentro que fuera de pantalla: el tamaño
        // sale de la DISTANCIA a la cámara, no de la dirección, así que girar no
        // cambia el árbol (con un umbral distinto fuera de pantalla, cada tesela
        // que entraba al girar se subdividía y sus árboles renacían).
        let umbral = pxNominalFino;
        if (hojasAntes.has(clave)) umbral *= HISTERESIS_LOD;
        else if (divididasAntes.has(clave)) umbral /= HISTERESIS_LOD;
        // El anillo del modo a pie se baja entero al nivel fino: alrededor del
        // personaje la densidad es pareja, no la de una tesela gruesa que
        // mide poco en pantalla por verse de canto.
        if (zt < z && (t.px > umbral || anilloPideDividir(zt, x, y))) {
            divididas.add(clave);
            for (let dy = 0; dy < 2; dy++) {
                for (let dx = 0; dx < 2; dx++) pila.push([zt + 1, 2 * x + dx, 2 * y + dy]);
            }
            continue;
        }
        lista.push(t);
    }
    if (lista.length === 0 && masCercanaGeo) lista.push(masCercanaGeo);
    teselasVisiblesAntes = new Set(lista.map((t) => `${t.z}/${t.x},${t.y}`));
    hojasAntes = new Set(teselasVisiblesAntes);
    divididasAntes = divididas;
    // Desempate DETERMINISTA por (x, y). Sin él, dos teselas simétricas
    // respecto al centro de pantalla dan `d` idéntico en float y el orden entre
    // ellas lo decide el sort — que no está obligado a ser estable entre
    // llamadas ni entre motores. Un intercambio de dos puestos mueve el
    // ranking de TODOS los chunks siguientes, y ese ranking decide la banda
    // (abajo), que va en la identidad de cada árbol (arbolesCapa3d.js
    // ::clavePunto). Es decir: un empate resuelto distinto = un chunk entero
    // muriendo y renaciendo. Con el desempate, el mismo conjunto de teselas
    // da SIEMPRE el mismo orden.
    lista.sort((p, q) => (p.d - q.d) || (p.x - q.x) || (p.y - q.y));
    // El techo se calcula con el tamaño en pantalla REAL de las teselas de
    // esta vista (la mediana, no la primera: la primera es la de debajo de la
    // cámara y bajo pitch fuerte es mucho más grande que el resto).
    const techo = maxChunksPara(lista.length);

    // ── HISTÉRESIS EN EL CORTE — la causa que quedaba viva ───────────────
    //
    // El log lo dejó ver en cuanto el techo se volvió dinámico:
    // `visibles=92 techo=32`. Es decir, de 92 teselas que pasan el frustum
    // solo caben 32, y el corte se hace por ranking. Una tesela en el puesto
    // 31/32/33 entra y sale del conjunto con el temblor más pequeño de
    // cámara — y al salir NO se dibuja, así que TODOS sus árboles mueren; al
    // volver, TODOS nacen. Con cupos de 45-90 por chunk, dos o tres teselas
    // bailando en la frontera dan justo los `creciendo=1736 muriendo=778`
    // del log con la cámara casi quieta. Eso es la "capa moribunda".
    //
    // La cura es la misma idea que ya funcionó para la banda: el que ya
    // estaba dentro tiene ventaja. Se le aplica un DESCUENTO a su distancia,
    // así que para desplazarlo un recién llegado tiene que estar de verdad
    // más cerca, no empatado. Un chunk no entra y sale por un pixel.
    //
    // 0.7 = el de dentro tiene que quedarse un 30% más lejos que el de fuera
    // antes de cederle el sitio. Bastante para absorber el temblor y la
    // inercia, poco para que un paneo real no renueve el conjunto.
    const VENTAJA_INCUMBENTE = 0.7;
    const ordenConHisteresis = lista
        .map((t) => ({ ...t, dEfectiva: t.d * (chunksElegidosAntes.has(`${t.z}/${t.x},${t.y}`) ? VENTAJA_INCUMBENTE : 1) }))
        // Lo que TOCA la pantalla va antes que lo que solo está en el margen,
        // siempre. Ordenar solo por distancia al centro dejaba que una tesela
        // del margen lateral (cerca del centro en píxeles) le ganara el techo
        // a una tesela del horizonte que sí se ve: en el log, `visibles=213
        // techo=64` con trozos de pantalla sin calcular.
        .sort((a, b) => (Number(b.enPantalla) - Number(a.enPantalla))
            || (a.dEfectiva - b.dEfectiva) || (a.x - b.x) || (a.y - b.y));

    // ── Y sale de la SUPERFICIE REAL, no de los píxeles de la tesela ────
    //
    // Era `px² · 300/512²`, con tope duro en 400. Dos cosas mal:
    //
    //   · `px` es el ancho de la TESELA en pantalla, y el cupo se calibraba
    //     contra 512 px. Eso mezcla unidades: cuántos árboles caben no
    //     depende de cuántos píxeles ocupa la tesela, sino de cuántas
    //     HECTÁREAS cubre y de cuánto tapa una copa.
    //   · El tope de 400 era el mismo para una tesela z13 (2086 ha → 0.2
    //     árboles por hectárea) y una z17 (8.1 ha → 49). De ahí lo reportado
    //     con estas palabras: "de z15 está todo mega pelón, casi 1 árbol por
    //     chunk". Medido en __pruebas__/densidad_hectarea.check.mjs: la copa
    //     tapaba el 0 % de la pantalla en zoom 13-14 y el 2 % en 15-16,
    //     frente al 39 % de zoom 17. La densidad no era baja: era INCOHERENTE
    //     entre zooms, que es exactamente lo que se nota.
    //
    // La magnitud correcta es árboles por hectárea real. Con eso la
    // COBERTURA de copa en pantalla sale constante por construcción, porque
    // al acercarse cada árbol crece igual que se encoge el área que abarcas.
    //
    // `ARBOLES_POR_HECTAREA = 64` está calibrado para dar en z17 el mismo
    // cupo que hoy (8.1 ha · 64 = 521 → cubeta 512), que es el zoom donde el
    // usuario confirmó en pantalla que la densidad se ve bien. Los demás
    // zooms se alinean con ese, en vez de cada uno por su cuenta.
    //
    // Subido a 180 con el LOD cuádruple. En z17 ya no manda (manda CUPO_HOJA),
    // y en z19-z21 64/ha dejaba 1-4 árboles por tesela: a zoom 20 la vista
    // salía con 30-315 árboles (log del usuario). 180/ha es del orden de copas
    // de 4-5 m tocándose, el máximo que se DISTINGUE como árbol a esa distancia.
    const ARBOLES_POR_HECTAREA = 180;
    // Por NIVEL de la tesela: con el LOD cuádruple conviven teselas de varios.
    const cosLat = Math.cos((centro.lat * Math.PI) / 180);
    const hectareasDe = (zt) => ((40_075_016.686 * cosLat) / 2 ** zt) ** 2 / 10_000;

    // ── El presupuesto de la vista, por fin usado: como TECHO ────────────
    //
    // `presupuestoArboles()` estaba EXPORTADA Y SIN LLAMAR desde ninguna
    // parte — el presupuesto no limitaba nada. Ahora es lo que el plan decía
    // que debía ser: un techo de seguridad, no el criterio de reparto.
    //
    // Se reparte por la cuota de PANTALLA que ocupa la tesela (`px²` contra
    // el área del lienzo), NO dividiendo entre las teselas visibles. Esa
    // distinción es el bug de los "chunks muertos" que ya costó una sesión:
    // cualquier Σ sobre el conjunto visible hace que el cupo de un chunk
    // cambie cuando entra o sale CUALQUIER otro, y el cupo va en la clave de
    // caché. Área de lienzo es una constante de la vista; Σpx no lo era.
    //
    // El techo solo muerde en zoom bajo, donde la cobertura real sería
    // inalcanzable de todos modos (en z13 una copa de 10 m mide 1.1 px: no
    // hay número de instancias que tape nada, eso lo pinta el ráster de
    // dosel). En z17 y arriba manda la densidad real.
    // ── Cupo FIJO por hoja del LOD, no por píxeles ni por divisores ──────
    //
    // Antes el cupo salía de `presupuesto · px² / área`, dividido por dos
    // divisores de densidad (pantalla y margen). Cada una de esas cosas cambia
    // con la cámara, y el cupo decide QUÉ árboles trae el chunk: un giro o un
    // cambio de nivel de LOD cambiaba cupos, y con ellos los árboles, que
    // morían para renacer (medido en el arnés: 6 592 renacidos al girar 45°).
    //
    // Con el LOD cuádruple eso sobra: por construcción todas las hojas miden en
    // pantalla lo mismo (entre media y una tesela nominal), así que el mismo
    // número de árboles por hoja ya da la misma densidad EN PANTALLA en toda la
    // vista. El cupo pasa a depender solo del nivel de la tesela (tope por
    // hectárea) y del equipo, no de la cámara: la clave de caché de un chunk no
    // se mueve al girar, panear o acercarse. El total lo sigue acotando el
    // aclareo al emitir (`TOPE_ARBOLES`).
    const presupuesto = presupuestoArboles(map);
    // presupuesto/4: con 15-35 hojas en vista, las de pantalla llenan el tope y
    // el aclareo quita lo diminuto del margen. Con /16 la vista quedaba en ~3 000
    // árboles a zoom 17 (medido), menos de la mitad que antes del LOD.
    // presupuesto/8 (antes /4): la vista generaba 76-81 mil árboles por
    // remuestreo para dibujar 10 800 (medido en la cadena completa). Con /8 la
    // densidad en pantalla se mantiene y los workers producen la mitad.
    //
    // Y el cupo por hoja ya NO sale del presupuesto. El presupuesto escala con
    // el área del lienzo y con el tipo de equipo, pero las hojas del LOD miden
    // lo mismo en píxeles CSS en cualquier pantalla: una pantalla chica ya
    // trae MENOS hojas. Dividir además el cupo de cada hoja castigaba dos
    // veces — en un teléfono (1 400 × 0.6 → cupo 64) cada hoja salía 8 veces
    // más pelona que en escritorio (512), y un escritorio de 4 hilos a la
    // mitad. Reportado: "bug de densidad en dispositivos táctiles". La
    // densidad es la misma en todo equipo; lo que el equipo limita es el TOTAL
    // de instancias, y eso lo hace el aclareo con `topeVista` (abajo), que se
    // lleva primero lo diminuto del horizonte.
    const CUPO_HOJA = CUPO_HOJA_DENSIDAD;
    cupoHojaVigente = CUPO_HOJA;
    const topeVista = topeArbolesVista(presupuesto);
    // SIMDES (client): con el cupo fijo de 512, una tesela gruesa (z16, ~33 ha) quedaba en ~16
    // árboles/ha y una de z18 (~2 ha) en ~250: «de ralo a tupido en poco» (reportado). Las
    // gruesas suben hasta la densidad de z17 (64/ha, la que se dio por buena), con tope de 2048
    // por tesela; casi todos son impostores (2 triángulos). Las finas, igual que antes.
    // «Selva tupida» (Preferencias → Mapa): siembra multiplicada por FACTOR_SIEMBRA. El cupo es parte
    // de la clave de la caché, así que se muestrea de nuevo con la densidad nueva.
    const fS = FACTOR_SIEMBRA[obtenerPreferencias().mapaArboles] ?? 1;
    const fR = ARBOLES_RALEO[obtenerPreferencias().mapaArboles] ?? 1;
    const cupoDeChunk = (t, lejania = 0) => {
        const ha = hectareasDe(t.z ?? z);
        return Math.max(1, cupoEnCubeta(Math.min(ARBOLES_POR_HECTAREA * fS * ha, Math.max(CUPO_HOJA * fS, Math.min(2048 * fS, 64 * fS * ha))) / 2 ** lejania));
    };
    // Todas las hojas del LOD se calculan, primero las de pantalla. El techo de
    // chunks cortaba el conjunto y las hojas que quedaban fuera se pintaban
    // para siempre con datos prestados de otro nivel — la mezcla de
    // resoluciones reportada. Ya no hace falta: el trabajo NUEVO lo raciona
    // `MAX_NUEVOS_POR_VISTA` (hueco libre del pool) y lo que está en memoria es
    // gratis; y el LOD acota las hojas por área de pantalla. `techo` queda como
    // piso para equipos con muy poca capacidad (ver `maxChunksPara`).
    const techoFinal = Math.max(techo, Math.min(ordenConHisteresis.length, 128));
    const elegidos = ordenConHisteresis.slice(0, techoFinal);
    chunksElegidosAntes = new Set(elegidos.map((t) => `${t.z}/${t.x},${t.y}`));

    // ── Lo que se VE pero no se recalcula ───────────────────────────────
    //
    // Pedido, con estas palabras: "por muy pequeño que sea, que un chunk se
    // salga un poco de la vista es suficiente para que el sistema deje de
    // dibujarlo por completo". Tenía razón, y pasaba por dos sitios: el techo
    // estimado (arreglado en `maxChunksPara`) y este corte.
    //
    // Cuando la CAPACIDAD del equipo recorta de verdad (`visibles > techo`),
    // las teselas que se quedan fuera siguen estando en pantalla. Tirarlas
    // deja un agujero. Pero recalcularlas es justo lo que no cabe.
    //
    // Así que se separan las dos cosas, que es la idea de "tener el dato sin
    // volver a pedirlo": estas teselas se DIBUJAN con lo último que se supo
    // de ellas (`ultimoPorChunk`, que ya existe para el relleno progresivo) y
    // NO se mandan al worker ni a la caché. Cuesta cero red, cero worker y
    // cero cómputo: son puntos que ya estaban en memoria.
    //
    // Solo entran las que YA tienen dato — una tesela nunca vista se queda
    // fuera hasta que le toque turno, que es lo correcto: no hay nada que
    // dibujar de ella todavía.
    // Una sola vez por vista, no por chunk — ver el porqué en chunkCacheado
    // y construirChunk (buscar "hayTerreno"): sin esto, los árboles
    // desaparecían del todo al apagar el terreno 3D en vez de asentarse a
    // altura plana, que es lo que de verdad se ve en un mapa sin terreno.
    const hayTerreno = map.getTerrain() != null;
    // Acotado: `ordenConHisteresis` puede traer cientos de teselas con la
    // cámara muy inclinada (en el log del usuario, `visibles=524`), y
    // repintarlas todas sería mover decenas de miles de instancias a la GPU
    // por un puñado de píxeles en el horizonte. Con el mismo tope que lo
    // recalculado, lo dibujado no pasa del doble del techo — y como el orden
    // es por centralidad en pantalla, lo que se queda fuera es siempre lo más
    // periférico.
    //
    // ── Y sin tope de 2× el techo ───────────────────────────────────────
    //
    // Se cortaba en `techo · 2` teselas. Al alejar sobre el mismo nivel las
    // visibles pasan de ese número (en la traza, `visibles=165 techo=32`), y
    // todo lo que quedaba del puesto 65 en adelante dejaba de dibujarse aunque
    // tuviera dato: morían 4 673 árboles en pantalla y al cambiar de nivel
    // renacían 1 856. El número de instancias ya lo acota el aclareo al emitir
    // (`TOPE_ARBOLES`, estable y pesado por tamaño en pantalla), que se lleva
    // primero lo diminuto del horizonte: no hace falta otro corte que además
    // hace agujeros con forma de tesela.
    const extras = ordenConHisteresis.slice(techoFinal)
        .filter((t) => ultimoPorChunk.has(claveFisicaChunk(t.z, t.x, t.y, hayTerreno))
            || datosDeOtroNivel(t.z, t.x, t.y, hayTerreno) !== null);
    // Todo lo que se DIBUJA: lo que se recalcula más lo que solo se repinta.
    const dibujados = [...elegidos, ...extras];

    // ── El cupo sale del PROPIO chunk, no del conjunto ──────────────────
    //
    // Era `presupuestoTotal · px_i / Σpx`. Ese `Σpx` es la suma sobre TODAS
    // las teselas visibles, así que el cupo de un chunk cambiaba cuando
    // cambiaba CUALQUIER otro. Y el cupo va en la clave de caché.
    //
    // Consecuencia, medida en el log del usuario: `visibles` oscila 59 → 64 →
    // 67 → 60 → 63 con la cámara casi quieta; cada oscilación mueve Σpx,
    // mueve todos los cupos, y entonces TODOS los chunks fallan la caché.
    // Con el trabajo racionado eso deja:
    //
    //     recalculados=32  pedidos=2  nuevos=2
    //
    // De 32 chunks se piden 2, y CERO se encuentran en memoria. El resto se
    // queda muerto. Es lo reportado: "muchos chunks no cargan, zonas muertas
    // a diestra y siniestra, muevo la cámara tantito y se redibuja todo".
    //
    // Es el mismo error que ya costó el bug de las bandas: una propiedad que
    // debería ser del chunk calculada contra el conjunto. La cura es la
    // misma: que salga solo de lo suyo.
    //
    // `px²` porque el cupo es una CANTIDAD sobre una superficie: una tesela
    // que ocupa el doble de lado en pantalla cubre cuatro veces el área y
    // admite cuatro veces los árboles a la misma densidad aparente. La
    // constante se calibra para que una tesela a tamaño nominal (512 px,
    // cuando el zoom del mapa coincide con el de chunk) pida ~300 árboles.
    //
    // El presupuesto de la vista deja de repartir y pasa a ser lo que
    // siempre debió ser: un TECHO de seguridad. El número de árboles real lo
    // pone el dosel — el worker casi nunca llega al cupo (en los logs,
    // ~100 de un cupo de 400 en selva normal).
    // SIMDES (client), memoria: las teselas LEJANAS (niveles más gruesos que el más fino de la vista)
    // guardan menos candidatos: la mitad un nivel arriba, la cuarta parte dos o más. Se dibujan
    // ~10 000 de ~92 000 candidatos y casi todo lo dibujado sale de las cercanas (el aclareo pesa lo
    // que se ve grande); el factor del aclareo se reajusta solo al tope, así que lo lejano se sigue
    // viendo igual de poblado con menos memoria (cada candidato son ~350 B en el hilo principal).
    const zFinoVista = Math.max(...elegidos.map((t) => t.z ?? z));
    const cupos = elegidos.map((t) => cupoDeChunk(t, Math.min(2, zFinoVista - (t.z ?? z))));
    // SIMDES (client): lo VISIBLE nunca se expulsa a sí mismo. El tope de las cachés (la mitad de
    // TOPE_ARBOLES_MEMORIA cada una, ~28 700 árboles en el arnés) era MENOR que lo que pide una sola
    // vista inclinada (42 teselas × ~2 200 = ~92 000): las teselas visibles se echaban entre ellas,
    // se volvían a calcular y cada vuelta cambiaba árboles de lugar con la cámara QUIETA (reportado
    // como parpadeo «solo en algunos»; medido: 20 de 42 teselas recalculándose para siempre, cada
    // ~4 s). Las dos cachés comparten los mismos arreglos, así que subir el tope no duplica memoria.
    const necesario = Math.ceil(cupos.reduce((a, b) => a + b, 0) * 1.15);
    pesoCache.tope = Math.max(Math.floor(TOPE_ARBOLES_MEMORIA / 2), necesario);
    pesoUltimo.tope = Math.max(Math.floor(TOPE_ARBOLES_MEMORIA / 2), necesario);

    let elevacionCompleta = true;
    // ── El estado de cada tesela: por TAMAÑO EN PANTALLA, con histéresis ─
    //
    // Antes esto era `frac = i / elegidos.length` — un ranking RELATIVO. Y
    // ahí vivía el bug que el usuario reportó tres veces ("hay una zona, en
    // los bordes, que se re-muestra sola aunque su data ya está bien"):
    //
    //   Con 6 teselas visibles, la del puesto 5 daba frac=0.83 → LEJOS
    //   (sprite) aunque estuviera a 200 m. Al entrar 4 teselas más, la MISMA
    //   tesela física bajaba a frac≈0.5 → CERCA. No se movió; cambió el
    //   denominador. Y como el estado va en la clave de caché, eso no es un
    //   cambio de dibujo: es un chunk DISTINTO, con otras posiciones. En el
    //   log del usuario se ve literal, misma tesela, dos lecturas seguidas:
    //   `17/32847,57662 ... (390 árboles)` y `... (159 árboles)`.
    //
    // Ninguna histéresis arregla eso, porque el margen se aplica sobre una
    // métrica que cambia de escala. La cura es medir algo ABSOLUTO: cuántos
    // píxeles ocupa la tesela en pantalla (`px`, calculado arriba con
    // `map.project`). Eso no depende de cuántas teselas haya en la lista, y
    // baja solo con la distancia y el pitch, que es justo cuando de verdad
    // conviene bajar de detalle.
    //
    // Los umbrales son fracciones del tamaño nominal de una tesela (512 px
    // cuando el zoom del mapa coincide con el zoom de chunk): a la mitad de
    // eso ya no se distingue un tronco, y por debajo de ~1/6 un sprite
    // billboard es indistinguible de la geometría real.
    //
    // ── Y la banda se decide por el tamaño del ÁRBOL, no de la tesela ───
    //
    // Este era el fallo de fondo del LOD, y explica lo reportado: "tus sprites
    // no son sprites, son modelos 3D con polígonos" y "no veo sprites". Los
    // umbrales se comparaban contra `px`, que es el ancho de la TESELA en
    // pantalla, y una tesela casi siempre ocupa cientos de píxeles. Resultado,
    // en el log del usuario: `bandas=28C/0M/0L`, `35C/4M/0L` — la banda LEJOS
    // no se usaba NUNCA y todo se dibujaba con geometría 3D completa, de ahí
    // las copas facetadas a lo lejos.
    //
    // Lo que decide si un árbol necesita geometría o le basta un sprite es
    // cuántos píxeles ocupa EL ÁRBOL. Y eso sale de una regla de tres con el
    // dato que ya tenemos: si la tesela mide `metrosPorTesela` metros y ocupa
    // `px` píxeles, una copa de `DIAMETRO_COPA_M` metros ocupa
    // `px · DIAMETRO_COPA_M / metrosPorTesela`.
    //
    // Los umbrales son píxeles ABSOLUTOS, y esta vez sí corresponde: un árbol
    // de 40 px se ve igual de grande en un móvil que en un monitor. La escala
    // por tamaño de pantalla que había antes era un parche sobre la métrica
    // equivocada; con la métrica correcta sobra.
    //
    //   > 40 px → CERCA: se distingue el tronco y el relieve de la copa.
    //   > 14 px → MEDIA: se ve la silueta, no el detalle. Copa de 80 caras.
    //   resto   → LEJOS: por debajo de ~14 px un billboard con la misma
    //             silueta es indistinguible de la geometría, a una fracción
    //             del coste.

    // ── Y los umbrales se ajustan al DISPOSITIVO, no son constantes ─────
    //
    // Un árbol de 40 px CSS en una pantalla de DPR 3 son 120 píxeles de
    // dispositivo: hay detalle de sobra para justificar la copa completa
    // mucho antes. Y al revés, en una ventana pequeña conviene pasar a la
    // copa simple antes, porque cabe menos escena y cada árbol pesa más en el
    // presupuesto. Reportado: "no es dinámico al z ni al viewport, los
    // porcentajes de medio y lejos deberías bajarlos y hacerlos dinámicos".
    //
    //   · `dpr`: con más densidad de píxeles, el mismo tamaño CSS trae más
    //     detalle real, así que el umbral en CSS puede BAJAR.
    //   · `lienzo`: se compara el área contra la referencia de 1280x720. Una
    //     ventana grande puede permitirse copas completas más lejos; una
    //     chica pasa antes a la simple.
    //
    // Los dos factores van acotados para que ningún equipo se salga del rango
    // en el que la banda significa algo.
    const factorDpr = Math.max(0.6, Math.min(1, 1 / Math.sqrt(dpr)));
    const factorLienzo = Math.max(0.75, Math.min(1.35,
        Math.sqrt((anchoPx * altoPx) / (1280 * 720))));
    // ÷ detalle del gobernador (gobernador.js): con el equipo ahogado por la gráfica, cada banda de menos detalle
    // empieza con árboles más grandes en pantalla (menos polígonos).
    const ajuste = (factorDpr * factorLienzo) / gobierno.detalle;
    // Y una CUARTA por arriba: reportado con captura, "al hacer mucho zoom se
    // le ven las facetas". A 110 px de árbol cada faceta de la copa de 80
    // caras mide unos 15 px y su arista se lee como un error de modelado, no
    // como relieve. Por encima de ese tamaño se pasa a la copa de 320 caras
    // (`geometriaCopa(semilla, 2)`, la subdivisión que la función ya traía sin
    // usar). Según la tabla de densidad_hectarea.check.mjs, eso empieza a
    // pasar alrededor del zoom de mapa 19.5 — donde caben dos docenas de
    // árboles en pantalla, así que las caras de más no cuestan nada.
    // AGRESIVOS (2026-10-21, pedido: "dibujamos mucho y la diferencia ni se
    // nota; con la densidad no se percibe si está cargado o no"). Eran
    // 110/40/14/5 px: cada banda de menos detalle empieza ahora con árboles
    // más grandes en pantalla. Si se nota el salto, subir de a poco.
    const PX_BANDA_DETALLE = 180 * ajuste;
    const PX_BANDA_CERCA = 65 * ajuste;
    const PX_BANDA_MEDIO = 26 * ajuste;
    // Por debajo de ~5 px el árbol es una mancha: de la copa de 40 caras solo
    // se ve el tono. Pasa al plano de 8 caras, que cuesta cinco veces menos y
    // se ve igual — es la mayoría de los árboles del horizonte.
    const PX_BANDA_LEJOS = 10 * ajuste;
    // El ALCANCE del bosque para la bruma (mapa/bruma.js): hasta dónde llega lo que deja el aclareo (alcanceDe). Más allá
    // hay suelo pelón, y la bruma tiene que haberlo cubierto ya: así no se ve dónde se acaban los árboles.
    const fijarAlcance = (a) => { BRUMA.alcance = a; };
    // Sin histéresis ni memoria por chunk: la banda se decide por ÁRBOL al
    // emitir (ver `bandaDeArbol`), y el tamaño de un árbol en pantalla cambia
    // de forma continua con la cámara — cruza un umbral una vez por
    // movimiento, que es lo correcto. La banda ya no va en la identidad del
    // árbol ni en la clave de caché, así que cruzarla solo mueve la instancia
    // de una malla a otra: no mata ni hace nacer nada.

    // ── Y la banda de DIBUJO se decide por ÁRBOL, no por chunk ──────────
    //
    // Esto es lo que el plan pedía desde el principio ("la decisión se toma
    // donde se conoce la cámara; el dato deja de llevar medio/lejano
    // precocinados") y nunca se hizo. Con la banda por chunk no hay umbral
    // que pueda estar bien, y el log lo demuestra:
    //
    //     zoomChunk=17  px=1087..2648   (pantalla de 1773x941)
    //
    // Una tesela de 2648 px es MÁS GRANDE que la pantalla. Dentro de ese
    // mismo chunk hay árboles a los pies de la cámara y árboles en el
    // horizonte, y a todos se les asignaba el mismo número de caras. De ahí
    // lo reportado: "veo demasiados modelos de baja calidad aun estando todo
    // en foco" y "lo que es medio/lejos/cerca no está bien validado".
    //


    // Umbrales en píxeles de ÁRBOL, los mismos de arriba. Sin histéresis por
    // árbol a propósito: el tamaño de un árbol cambia de forma continua y
    // monótona con la cámara, así que cruza el umbral UNA vez por movimiento
    // — eso es el comportamiento correcto, no un parpadeo. La histéresis
    // sigue haciendo falta en el chunk, donde decide el MUESTREO (y por tanto
    // las posiciones), que sí es caro de rehacer.
    const bandaDeArbol = (pxArbol) => (
        pxArbol >= PX_BANDA_DETALLE ? ESTADOS.detalle.clave
            : pxArbol >= PX_BANDA_CERCA ? ESTADOS.cerca.clave
                : pxArbol >= PX_BANDA_MEDIO ? ESTADOS.medio.clave
                    : pxArbol >= PX_BANDA_LEJOS ? ESTADOS.lejos.clave
                        : ESTADOS.plano.clave
    );

    // PROGRESIVO CON RELLENO — no "espera vacía" y tampoco "aparece de
    // golpe": cada chunk arranca mostrando lo ÚLTIMO que se sabía de él
    // (`ultimoPorChunk`, ver más arriba) mientras se recalcula con el cupo
    // de este remuestreo, y se REEMPLAZA EN SU SITIO en cuanto llega la
    // versión fresca — nunca "desaparece y vuelve". Es la corrección al
    // diseño anterior (que sí arrancaba vacío y solo rellenaba según
    // llegaban los chunks): un chunk es un cálculo DETERMINISTA — si ya se
    // conocía, no había ningún motivo real para tratarlo como
    // desconocido mientras se esperaba el recálculo, solo por cambiar de
    // cupo. Pedido explícito, con una analogía exacta: si C+D=X y D
    // todavía no se recalculó pero C no cambió, se usa el C de siempre, no
    // un vacío ni un X incompleto.
    //
    // `puntosPorChunk[i]` guarda la contribución ACTUAL de cada chunk (el
    // relleno viejo, hasta que se reemplaza por el fresco) — así "emitir"
    // siempre puede reconstruir la vista completa con lo mejor que se sabe
    // en ese instante, sin arrastrar entradas duplicadas de una misma
    // posición.
    // Mismo LRU que `cacheChunk`: leer el relleno de un chunk lo promueve,
    // para que la expulsión se lleve el que nadie mira y no el que se
    // insertó primero. Este es el mapa que evita que un chunk se quede en
    // blanco mientras se recalcula, así que perderlo por antigüedad es
    // exactamente lo que hace parpadear una zona ya visitada.
    const puntosPorChunk = dibujados.map(({ z: zt, x, y }, i) => {
        const claveFisica = claveFisicaChunk(zt, x, y, hayTerreno);
        const guardado = ultimoPorChunk.get(claveFisica);
        // Sin dato de ESTE nivel se pinta con el de otro (padre recortado o
        // hijos), en vez de dejar el hueco hasta que llegue el worker. Ver
        // `datosDeOtroNivel`.
        if (guardado === undefined) return datosDeOtroNivel(zt, x, y, hayTerreno);
        ultimoPorChunk.delete(claveFisica);
        ultimoPorChunk.set(claveFisica, guardado);
        // Lo guardado puede ser de OTRO cupo (la clave física no lo lleva):
        // el recorrido pasó por zoom 14 y dejó estas z15 con un cupo menor; al
        // alejar desde 16.4 se pintaban con menos árboles de los que se veían.
        // Mientras llega el de este cupo, también con lo ya dibujado.
        if (i < cupos.length && !hayEnMemoria(zt, x, y, cupos[i], hayTerreno, null)) {
            return conLoDibujado(guardado, zt, x, y);
        }
        return guardado;
    });

    // Calles, edificios y puentes ya vienen descontados del worker (ver
    // utils/mascaraTeselas.js): aquí no hay máscara que consultar ni dibujar.

    // La banda de dibujo se aplica aquí, no al guardar en `ultimoPorChunk` —
    // depende de dónde está la cámara AHORA, no de cuándo se calculó el
    // chunk. Y se decide por ÁRBOL (ver `escalaLocal` arriba), no por chunk.
    const emitir = () => {
        const tEmitir0 = performance.now();
        const cuentaBanda = { D: 0, C: 0, M: 0, L: 0, P: 0 };
        let pxMin = Infinity;
        let pxMax = 0;
        const ladoMayorLienzo = Math.max(anchoPx, altoPx);
        // La cámara de AHORA, no la del principio del remuestreo (`cam`): moviéndose, la emisión llega
        // cuando terminan de cargar los chunks, segundos después, y las bandas salían para donde estaba
        // la cámara entonces mientras el recorte (`vp`) ya era el de ahora. Lo que se había acercado se
        // quedaba en su banda lejana (impostor, borroso) hasta la siguiente emisión (reportado: «al
        // arrastrar los árboles quedan borrosos y se arreglan solos unos segundos después»).
        const camAhora = camaraDeMapa(map);

        // ── Pasada 0: los encimados en la costura entre chunks, fundidos ───
        // Ver utils/costurasArboles.js: cada chunk se muestrea sin ver al
        // vecino y en el borde aceptaban árboles uno encima de otro.
        // SIMDES (client): arrastrando NO se funden las costuras (~24 ms en Firefox por emisión): es
        // un detalle de los árboles encimados en el borde de dos teselas; al soltar se funden.
        const raleadas = fR >= 1 ? puntosPorChunk : puntosPorChunk.map((r) => raleada(r, fR));
        const listas = map.isMoving() ? raleadas : fundirCosturas(raleadas, dibujados);

        // ── Pasada 1: candidatos, con su tamaño en pantalla y su banda ─────
        //
        // Con búferes REUTILIZADOS entre emisiones (ver `bufEmitir`): se emite
        // cada 150 ms mientras llegan chunks y en cada gesto de cámara, con
        // ~8-20 mil árboles, y cada emisión creaba y tiraba sus arreglos —
        // recolección de basura justo al mover el mapa.
        let total = 0;
        for (const r of listas) if (r) total += r.length;
        const cand = bufEmitir.cand;
        cand.length = 0;
        const px = asegurar('px', total);
        for (let i = 0; i < listas.length; i++) {
            const r = listas[i];
            if (!r) continue;
            for (const t of r) {
                // Diámetro REAL de este árbol si lo trae (radio del worker, en
                // metros), no el típico: una copa de 16 m y un arbusto de 4 m a
                // la misma distancia no piden la misma malla.
                const diametroM = t.radio > 0 ? t.radio * 2 : DIAMETRO_COPA_M;
                px[cand.length] = Math.min(ladoMayorLienzo, tamanoArbolEnPantalla(camAhora, t.lng, t.lat, diametroM, t));
                cand.push(t);
            }
        }

        // ── Pasada 2: aclareo ESTABLE si no cabe en el tope ────────────────
        //
        // Ver utils/aclareo.js: un corte por orden de chunks hacía que girar
        // 1° borrara el 57 % de los árboles (medido). El peso favorece a lo
        // que se ve grande: por encima del umbral de la banda media pesa 1 y
        // se conserva mientras quepa; lo diminuto del horizonte es lo que se
        // aclara, y se aclara PAREJO, sin agujeros con forma de chunk.
        let c = Infinity;
        let pesos = null;
        let sorteos = null;
        if (cand.length > topeVista) {
            // Vistas del tamaño exacto sobre búferes reutilizados: quien las
            // recibe (utils/aclareo.js) recorre su `length`.
            pesos = asegurar('pesos', cand.length).subarray(0, cand.length);
            sorteos = asegurar('sorteos', cand.length).subarray(0, cand.length);
            // Ver REFUERZO_DIBUJADO en utils/aclareo.js. Por POSICIÓN y no por
            // objeto: el dato fresco del worker trae objetos nuevos del mismo árbol.
            // SIMDES (client): clave NUMÉRICA (posición a ~1 m) en vez de texto: medido en
            // Firefox, armar 10 000 claves de texto y su Set era la mitad del aclareo (~27 ms).
            const clave = (t) => (t._kNum ??= Math.round((t.lng + 180) * 1e5) * 33_554_432 + Math.round((t.lat + 90) * 1e5));
            const dibujadoAntes = new Set(salidaActual().map(clave));
            for (let k = 0; k < cand.length; k++) {
                const t = cand[k];
                pesos[k] = Math.max(0.02, Math.min(1, px[k] / PX_BANDA_MEDIO))
                    * (dibujadoAntes.has(clave(t)) ? REFUERZO_DIBUJADO : 1);
                sorteos[k] = sorteoAclareo(Number.isFinite(t.forma) ? t.forma : hashPosicion(t.lng, t.lat));
            }
            // Histéresis: el factor de la vista anterior sigue valiendo si con
            // él salen entre el 93 % y el 100 % del tope. Recalcularlo en cada
            // emisión (cada 150 ms mientras llegan chunks) movía el umbral un
            // poco cada vez, y los árboles cerca del umbral entraban y salían:
            // la "capa moribunda" con la cámara casi quieta. La ventana era del
            // 80 %, cuando el conteo era un esperado con ruido; ahora es exacto
            // (ver factorAclareo) y lo ya dibujado tiene su propio refuerzo.
            const conAntes = Number.isFinite(aclareoAntes) ? conservadosCon(aclareoAntes, pesos, sorteos) : 0;
            c = conAntes >= topeVista * 0.93 && conAntes <= topeVista
                ? aclareoAntes
                : factorAclareo(pesos, topeVista, sorteos);
            perf(`[perf][tope] ${cand.length} candidatos aclarados a ${topeVista} (c=${c.toFixed(3)})`);
        }
        aclareoAntes = c;
        const salida = [];
        const dist = asegurar('dist', Math.min(cand.length, topeVista));
        for (let k = 0; k < cand.length; k++) {
            const t = cand[k];
            if (c !== Infinity) {
                if (sorteos[k] >= Math.min(1, c * pesos[k])) continue;
                // Exacto, pero el tope es lo que la GPU tiene reservado.
                if (salida.length >= topeVista) break;
            }
            const banda = bandaDeArbol(px[k]);
            if (px[k] < pxMin) pxMin = px[k];
            if (px[k] > pxMax) pxMax = px[k];
            cuentaBanda[banda]++;
            // La banda se ESCRIBE en el propio objeto, no en una copia. Era
            // `{ ...t, medio: true }` por árbol en cada emisión, y durante la
            // carga se emite cada 150 ms: decenas de miles de objetos
            // efímeros por segundo para el recolector, y además cada copia
            // nueva perdía lo que la capa ya había derivado de ese árbol (ver
            // `derivado` en arbolesCapa3d.js). La banda se recalcula entera en
            // cada emisión, así que escribirla en sitio es seguro.
            t.banda = banda;
            dist[salida.length] = Math.sqrt((t._mx - camAhora.x) ** 2 + (t._my - camAhora.y) ** 2 + camAhora.z * camAhora.z) / camAhora.uPorM;
            salida.push(t);
        }
        fijarAlcance(alcanceDe(dist, salida.length));
        ultimoRepartoBandas = { ...cuentaBanda, pxMin, pxMax };
        ultimaSalida = salida;
        Object.assign(conteoVista, { candidatos: cand.length, tope: topeVista, salida: salida.length });
        perfEvento('emitir', performance.now() - tEmitir0, { árboles: salida.length });
        return salida;
    };

    // El MISMO reparto, en el worker: aquí solo se arman arreglos planos (lo que el árbol ya trae
    // guardado: Mercator, sorteo y clave) y luego se recogen los índices que quedaron. Devuelve una
    // promesa con la misma salida que `emitir()`.
    const BANDAS = [ESTADOS.detalle.clave, ESTADOS.cerca.clave, ESTADOS.medio.clave, ESTADOS.lejos.clave, ESTADOS.plano.clave];
    const emitirEnHilo = () => {
        const w = repartidorListo();
        if (!w) return Promise.resolve(emitir());
        const tE = performance.now();
        // Fase 2: las costuras se funden EN EL WORKER (fundirCosturasPlano). Aquí van las listas tal
        // cual, que no cambian de un remuestreo a otro: sus arreglos planos ya están hechos.
        const fundir = !map.isMoving();
        let total = 0;
        const llenas = [], teselasLlenas = [];
        puntosPorChunk.forEach((r0, i) => { const r = raleada(r0, fR); if (r?.length) { total += r.length; llenas.push(r); teselasLlenas.push(dibujados[i]); } });
        // Solo viaja lo que el worker no tiene (lista nueva o que creció); del resto, el id. Los bordes
        // van por posición (una misma lista puede rellenar teselas distintas) y son 4 números.
        if (enHiloDe !== w) { enHilo.clear(); enHiloDe = w; }
        const vuelta = ++vueltaHilo;
        const ids = new Uint32Array(llenas.length), bordes = new Float64Array(4 * llenas.length), nuevas = [];
        for (let li = 0; li < llenas.length; li++) {
            const r = llenas[li];
            let lid = idDeLista.get(r);
            if (lid === undefined) { lid = ++siguienteLista; idDeLista.set(r, lid); }
            ids[li] = lid;
            const e = enHilo.get(lid);
            if (e?.n === r.length) e.uso = vuelta;
            else {
                const q = planosDe(r);
                nuevas.push({ lid, n: q.n, mx: q.mx, my: q.my, diam: q.diam, sorteo: q.sorteo, clave: q.clave, cid: q.cid, lng: q.lng, lat: q.lat, radio: q.radio, rango: q.rango, baja: q.baja, fundidos: q.fundidos });
                enHilo.set(lid, { n: r.length, uso: vuelta });
            }
            const t = teselasLlenas[li], b = bordesTesela(t.z, t.x, t.y);
            bordes[li * 4] = b.oeste; bordes[li * 4 + 1] = b.este; bordes[li * 4 + 2] = b.norte; bordes[li * 4 + 3] = b.sur;
        }
        const soltar = [];
        for (const [lid, e] of enHilo) if (vuelta - e.uso > SOLTAR_TRAS) { soltar.push(lid); enHilo.delete(lid); }
        const id = ++siguienteReparto;
        return new Promise((ok) => {
            esperandoReparto.set(id, (r) => {
                if (!r) { ok(emitir()); return; } // el worker cayó: aquí, como antes
                const salida = emisionDe(r, llenas, total);
                // Encadenada a la anterior: si esa no llegó a sembrarse (arrastrando, cada remuestreo
                // descarta al anterior), el sembrador aplica las dos diferencias. A lo más 8 eslabones.
                salida.anterior = emisionPrevia?.id === r.desde ? emisionPrevia : null;
                emisionPrevia = salida;
                for (let k = salida, i = 0; k; k = k.anterior, i++) if (i === 7) { k.anterior = null; break; }
                const nb = new Uint32Array(5), cuenta = {};
                for (let j = 0; j < r.m; j++) nb[r.banda[j]]++;
                BANDAS.forEach((b, i) => { cuenta[b] = nb[i]; });
                aclareoAntes = r.c;
                fijarAlcance(r.alcance);
                ultimoRepartoBandas = { ...cuenta, pxMin: r.pxMin, pxMax: r.pxMax };
                ultimaSalida = salida;
                gruposUltimaSalida = r.grupos?.length ? { salida, porNivel: new Map(r.grupos.map((g) => [g.z, deGrupos(g, salida.objeto)])) } : null;
                Object.assign(conteoVista, { candidatos: total, tope: topeVista, salida: r.m });
                perfEvento('emitir', performance.now() - tE, { árboles: r.m, hilo: true });
                ok(salida);
            });
            // Las nuevas van COPIADAS (no transferidas): el hilo principal guarda sus planos por si el
            // worker se reemplaza y hay que reenviarlas.
            w.postMessage({
                id, n: total, ids, bordes, nuevas, soltar, fundir,
                centro: (({ lng, lat }) => ({ lng, lat }))(map.getCenter()), // para la orilla (ver orillaDe en el worker), al emitir
                niveles: [...new Set(teselasLlenas.map((t) => t.z))], // los que se consultarán (conLoDibujado)
                cam: (({ x, y, z, f, uPorM }) => ({ x, y, z, f, uPorM }))(camaraDeMapa(map)), // la de AHORA (ver `camAhora` en emitir)
                lado: Math.max(anchoPx, altoPx), tope: topeVista,
                umbrales: [PX_BANDA_DETALLE, PX_BANDA_CERCA, PX_BANDA_MEDIO, PX_BANDA_LEJOS],
                // Para el recorte por árbol (ver workers/repartoWorker.js); `?sinRecorte` lo apaga.
                vp: SIN_RECORTE ? null : Float64Array.from(map.transform.modelViewProjectionMatrix), ws: map.transform.worldSize,
            }, [ids.buffer, bordes.buffer]);
        });
    };

    // `INTERVALO_PROGRESO_MS` acota cuántas veces se llama a `alProgresar`
    // por remuestreo — sin esto, en el peor caso (32 chunks resolviendo
    // escalonados) se dispararían 32 reconstrucciones completas de la capa
    // (arbolesCapa3d.js::actualizarArboles recorre TODOS los puntos en cada
    // llamada, no solo los nuevos). Con un piso de tiempo entre llamadas se
    // agrupan las llegadas cercanas en una sola actualización, y la ÚLTIMA
    // SIEMPRE se avisa (sea cual sea el intervalo) para no dejar puntos sin
    // mostrar si el remuestreo termina dentro de la ventana de espera.
    const INTERVALO_PROGRESO_MS = 150;

    // Pintura INICIAL con lo que ya se sabía, antes de que llegue nada
    // nuevo de este remuestreo — continuidad inmediata con la vista
    // anterior en vez de arrancar en blanco.
    if (alProgresar && puntosPorChunk.some(Boolean)) alProgresar(emitirEnHilo, 0, elegidos.length); // perezoso (ver abajo)

    let ultimoProgreso = performance.now();
    let resueltos = 0;


    // ── RACIONAR EL TRABAJO NUEVO, no el número de chunks ───────────────
    //
    // Este es el cambio de fondo, y sale de tres cifras del log del usuario
    // leídas juntas:
    //
    //     visibles=524 techo=32
    //     chunk ×55  p50=2.9s máx=5.0s  (ms dosel 92878)
    //     chunk ×39  (tirados por zoom 15, ms tirados 25000)
    //
    // 93 segundos de dosel en una ventana de 5 s, y 25 s tirados. El techo
    // limitaba CUÁNTOS chunks se consideran, pero no cuántos TRABAJOS NUEVOS
    // se lanzan: con la vista llena de teselas sin calcular, cada remuestreo
    // encolaba el techo entero de peticiones. Y los remuestreos llegan cada
    // 100-500 ms. La cola no drenaba nunca: de ahí los remuestreos de 9 s, los
    // micro-tirones, y que el 94% de lo que se ve no llegara a calcularse
    // jamás ("todo queda pelón").
    //
    // La distinción que faltaba: un chunk YA EN MEMORIA es gratis —la promesa
    // está resuelta o en camino— y puede pedirse siempre. Uno que no está
    // cuesta red + worker, y ESO es lo que hay que racionar. Así que por
    // remuestreo se lanzan como mucho `MAX_NUEVOS_POR_VISTA` peticiones
    // nuevas, las más centradas en pantalla; el resto se dibuja con lo que ya
    // se sabía (`ultimoPorChunk`) y espera su turno en el siguiente
    // remuestreo. La vista se llena progresivamente en vez de atragantarse.
    //
    // El cupo NO es un número fijo: es CONTRAPRESIÓN. Un tope fijo no sirve
    // porque los remuestreos no llegan a ritmo fijo — con 8 nuevos cada 300 ms
    // y 4 workers a ~250 ms por chunk frío se drenan 4.8 y entran 8, así que
    // la cola crece igual, solo más despacio (lo midió la prueba
    // __pruebas__/racion_trabajo.check.mjs antes de que este número existiera).
    //
    // Lo que se raciona es el HUECO LIBRE del pool: como mucho dos trabajos en
    // vuelo por worker, y lo que ya esté volando descuenta. Si el pool va
    // saturado, este remuestreo no lanza NADA y se dibuja con lo que hay —
    // que es lo correcto, porque lo que está en vuelo es más reciente y más
    // central que lo que se lanzaría ahora.
    const poolAhora = estadoDelPool();
    //
    // Y con PISO. Sin él, con el pool ocupado el cupo daba 0 y una vista NUEVA
    // no pedía absolutamente nada: en el log del usuario, literal,
    // `puntos=0 pedidos=0 nuevos=0` con la pantalla entera vacía. Reportado
    // como "deja muchas zonas muertas". Contrapresión sí, parálisis no: dos
    // por remuestreo a 300 ms son ~7/s contra los ~16/s que drena un pool de
    // 4, así que no puede acumularse y cualquier vista avanza siempre.
    const PISO_NUEVOS = 2;
    const MAX_NUEVOS_POR_VISTA = Math.max(PISO_NUEVOS, EN_VUELO_MAX - poolAhora.enVuelo);
    let nuevosLanzados = 0;

    // ── RELLENO GRUESO: nada de cuadros vacíos ──────────────────────────
    //
    // SIMDES (client), pedido: «espera chunks completos y causa cuadros vacíos; que se vaya
    // llenando poco a poco». Medido al saltar a una zona nueva (teléfono): cada tesela tarda
    // 0.5-2.5 s, casi todo en ESPERAR turno (el cálculo es ~22 ms; leer el dosel la 1a vez, 0.4 s).
    // Mientras, la tesela sin nada propio ni prestado se veía vacía. Ahora, ANTES que las finas, se
    // pide su ABUELO (dos niveles más grueso: cubre 16 teselas y cuesta lo de una, tope 64/ha). En
    // cuanto llega, las teselas finas que siguen vacías se pintan con él recortado (`datosPrestados`
    // ya mira hasta 3 niveles arriba) y luego se van haciendo densas al llegar su dato propio.
    const vacias = new Map();
    elegidos.forEach(({ z: zt, x, y }, i) => {
        if (puntosPorChunk[i]?.length || zt - 2 < 8) return;
        if (hayEnMemoria(zt, x, y, cupos[i], hayTerreno, null)) return;
        const za = zt - 2, xa = x >> 2, ya = y >> 2;
        // Ya CALCULADO (aunque haya salido vacío: zona sin monte) o en vuelo: no se pide otra vez.
        // Antes se miraba si tenía árboles, y un abuelo vacío se volvía a pedir en cada vuelta: se
        // comía los turnos, las teselas finas nunca se pedían y la vuelta no terminaba (medido:
        // 21 de 42 teselas sin pedir para siempre, árboles cambiando cada ~4 s con la cámara quieta).
        if (ultimoPorChunk.has(claveFisicaChunk(za, xa, ya, hayTerreno))
            || hayEnMemoria(za, xa, ya, cupoDeChunk({ z: za }), hayTerreno, null)) return;
        const k = `${za}/${xa},${ya}`;
        if (!vacias.has(k)) vacias.set(k, { z: za, x: xa, y: ya, hijas: [] });
        vacias.get(k).hijas.push(i);
    });
    const gruesos = [...vacias.values()].sort((a, b) => b.hijas.length - a.hijas.length).slice(0, MAX_NUEVOS_POR_VISTA);
    nuevosLanzados += gruesos.length;
    const listosGruesos = Promise.all(gruesos.map((g) => chunkCacheado(map, g.z, g.x, g.y, cupoDeChunk(g), hayTerreno, null)
        .then((r) => {
            if (!r?.length) return;
            let cambio = false;
            for (const i of g.hijas) {
                if (puntosPorChunk[i]?.length) continue;
                const t = elegidos[i];
                puntosPorChunk[i] = datosDeOtroNivel(t.z, t.x, t.y, hayTerreno);
                cambio ||= !!puntosPorChunk[i]?.length;
            }
            if (cambio && alProgresar) alProgresar(emitirEnHilo, resueltos, elegidos.length);
        })
        .catch(() => {})));
    const aPedir = elegidos.map(({ z: zt, x, y }, i) => {
        // La máscara va dentro del chunk (worker), no en la clave.
        if (hayEnMemoria(zt, x, y, cupos[i], hayTerreno, null)) return true;
        if (nuevosLanzados >= MAX_NUEVOS_POR_VISTA) return false;
        nuevosLanzados += 1;
        return true;
    });
    const pedidos = aPedir.filter(Boolean).length;

    await Promise.all(elegidos.map(({ z: zt, x, y }, i) => (!aPedir[i]
        ? Promise.resolve(undefined)
        : chunkCacheado(map, zt, x, y, cupos[i], hayTerreno, null)
    ).then((r) => {
        // `undefined`: este chunk no se pidió en esta pasada (ver
        // MAX_NUEVOS_POR_VISTA). No es un fallo: se queda con su relleno y le
        // toca en el siguiente remuestreo.
        if (r === undefined) { resueltos++; return; }
        resueltos++;
        // `r === null`: faltó terreno, se reintenta después (ver más abajo)
        // — se deja el relleno viejo tal cual, si había, en vez de borrarlo
        // por un fallo temporal.
        if (r === null) { elevacionCompleta = false; return; }
        // Provisional (el dosel no llegó, o el worker falló): se pinta lo
        // que haya, pero la vista NO se da por completa — así el reintento
        // temporizado de MapView vuelve a pedir el chunk sin que nadie mueva
        // la cámara. Es el "que se rellene solo" pedido.
        if (r.provisional) elevacionCompleta = false;
        puntosPorChunk[i] = r;
        if (!alProgresar) return;
        const ahora = performance.now();
        const esElUltimo = resueltos === elegidos.length;
        if (esElUltimo || ahora - ultimoProgreso >= INTERVALO_PROGRESO_MS) {
            ultimoProgreso = ahora;
            // SIMDES (client): PEREZOSO. Se pasa la función, no el resultado: quien escucha solo
            // siembra cada ~0.5 s y antes se calculaba el reparto entero en cada tesela que llegaba
            // para tirarlo (medido en Brave: lo más caro mientras se mueve el mapa).
            alProgresar(emitirEnHilo, resueltos, elegidos.length);
        }
    })));
    await listosGruesos;


    // ── PRECARGA: calcular lo que viene, sin dibujarlo ──────────────────
    //
    // Va al final, cuando todo lo visible ya está resuelto, y con la
    // capacidad que el pool tenga LIBRE en ese instante — no con una
    // condición de "todo a cero", que en la práctica no se cumplía nunca
    // (`precarga=no toca` en todo el log del usuario).
    //
    // Y ya no baja solo el dosel: calcula el chunk ENTERO (`chunkCacheado`),
    // que queda en memoria, en `ultimoPorChunk` y en IndexedDB. Cuando la
    // cámara llega, esa tesela se pinta al instante desde lo ya calculado —
    // que es lo pedido como "prepara escenario". No se dibuja ahora porque no
    // está en `dibujados`: tener el dato y dibujarlo son dos cosas.
    //
    // El historial manda cautela aquí: una precarga anterior se disparaba en
    // cada remuestreo y se comía la red. Por eso: solo teselas que no se
    // conocen todavía, nunca más de lo que el pool tenga libre, y tope de
    // PRECARGA_MAX.
    const adelantoMs = Math.max(ADELANTO_MIN_MS,
        Math.min(ADELANTO_MAX_MS, msUltimoWorker() || ADELANTO_MIN_MS));
    const cubiertas = new Set(elegidos.filter((t) => t.z === z).map((t) => `${t.x},${t.y}`));
    const [mxCentro, myCentro] = aMercator(centro.lng, centro.lat);
    const huecos = Math.max(0, EN_VUELO_MAX - estadoDelPool().enVuelo);
    const candidatasPrecarga = huecos === 0 ? [] : teselasAPrecargar({
        mx: mxCentro,
        my: myCentro,
        vx: velX,
        vy: velY,
        adelantoMs,
        z,
        cuantas: PRECARGA_MAX,
        // Lo que ya se conoce tampoco se precarga: está en memoria y se
        // pintará solo en cuanto entre en la vista.
        cubiertas: new Set([...cubiertas, ...[...ultimoPorChunk.keys()]
            .filter((k) => k.startsWith(`${z}/`))
            .map((k) => k.slice(k.indexOf('/') + 1, k.indexOf('#')))]),
    });
    // Cupo NOMINAL de la tesela a este zoom: la tesela no está en pantalla,
    // así que no hay `px` medido. A zoom de calle manda el término por
    // hectárea y sale el mismo cupo que cuando entre; si difiere, el
    // `ultimoPorChunk` que deja esto la pinta igual mientras se recalcula.
    // Precarga: fuera de pantalla, con la densidad de pantalla (es lo que
    // tendrá al entrar) y el tamaño nominal del nivel.
    const pxNominal = 512 * 2 ** (zoomMapa - z);
    const cupoPrecarga = cupoDeChunk({ z, px: pxNominal, enPantalla: true });
    let precargadas = 0;
    for (const { x, y } of candidatasPrecarga) {
        if (precargadas >= huecos) break;
        chunkCacheado(map, z, x, y, cupoPrecarga, hayTerreno, null).catch(() => {});
        precargadas++;
    }

    const puntos = await emitirEnHilo();

    // Traza (perfLog): tiempo TOTAL de un remuestreo — incluye los chunks que ya
    // estaban en caché (casi gratis) y los nuevos (todo lo de arriba). Si
    // esto es alto con la caché ya caliente, el cuello de botella está en
    // `actualizarArboles`/`render` (arbolesCapa3d.js), no aquí.
    perfClave(
        `[perf][vista] zoomChunk=${z} lod=${Object.entries(elegidos.reduce((a, t) => { a[t.z] = (a[t.z] ?? 0) + 1; return a; }, {})).map(([k, n]) => `z${k}:${n}`).join('/')} recalculados=${elegidos.length} dibujados=${dibujados.length} puntos=${puntos.length}` +
        // `px` y el reparto de bandas: si una zona se vuelve a muestrear sola,
        // esto dice si fue porque su tamaño en pantalla cruzó un umbral (banda
        // distinta) o por otra cosa. Sin esto, el log solo mostraba el efecto.
        ` px=${elegidos.length ? `${Math.round(elegidos[0].px)}..${Math.round(elegidos[elegidos.length - 1].px)}` : '-'}` +
        // `visibles/techo`: si `chunks` se queda clavado en `techo` y hay
        // zonas pelonas, el techo está por debajo de la demanda. Si
        // `visibles` es mucho mayor que `techo`, sobra vista para el equipo.
        ` visibles=${lista.length} techo=${techoFinal}${` cupoHoja=${CUPO_HOJA}`} repintados=${extras.length} pedidos=${pedidos} nuevos=${nuevosLanzados} precarga=${precargadas}${huecos === 0 ? '(pool lleno)' : ''}` +
        // Velocidad de cámara en píxeles de pantalla por segundo y hacia
        // dónde apunta la precarga. Si el anillo se sigue gastando en
        // terreno que se deja atrás, se ve aquí.
        // Velocidad en metros por segundo sobre el terreno.
        ` vel=${Math.hypot(velX, velY) / cam.uPorM * 1000 < 1 ? 'quieta' : `${Math.round((Math.hypot(velX, velY) / cam.uPorM) * 1000)}m/s ${rumbo(velX, velY)}`}` +
        // Bandas: cuántos CHUNKS en cada una, y el tamaño de ÁRBOL en píxeles
        // que las separa en esta vista (los umbrales se mueven con el DPR y el
        // lienzo). Sin esto no se puede saber si una banda no aparece porque
        // no toca o porque el umbral está mal puesto.
        // Cuenta de ÁRBOLES por banda, no de chunks. Contaba chunks, y con la
        // banda decidida por árbol eso ya no dice nada: un chunk aporta
        // árboles a varias bandas a la vez, que es justo el arreglo.
        ` bandas=${['D', 'C', 'M', 'L', 'P'].map((k) => `${ultimoRepartoBandas[k]}${k}`).join('/')}`
        +
        ` umbrales=${PX_BANDA_DETALLE.toFixed(0)}/${PX_BANDA_CERCA.toFixed(0)}/${PX_BANDA_MEDIO.toFixed(0)}/${PX_BANDA_LEJOS.toFixed(0)}px` +
        // Rango REAL de tamaño de árbol en pantalla, medido árbol por árbol
        // con la escala local. Antes salía de la media del chunk más central
        // y del más periférico, que es la medida que resultó estar invertida.
        ` pxArbol=${Number.isFinite(ultimoRepartoBandas.pxMin)
            ? `${ultimoRepartoBandas.pxMin.toFixed(1)}..${ultimoRepartoBandas.pxMax.toFixed(1)}` : '-'}` +
        ` elevacionCompleta=${elevacionCompleta} total=${(performance.now() - t0).toFixed(1)}ms`,
    );
    // SIMDES (client): cuántas teselas de la vista se quedaron SIN pedir (el racionamiento de
    // arriba solo lanza unas pocas por remuestreo). Quien llama vuelve a remuestrear hasta que sea 0:
    // si no, con la cámara quieta nunca había «siguiente remuestreo» y esas teselas quedaban vacías
    // para siempre (el bosque se veía cortado en cuadros, reportado con captura).
    return { puntos, elevacionCompleta, faltan: elegidos.length - pedidos };
}
