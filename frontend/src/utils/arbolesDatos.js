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
import { construirCandidatosEnWorker, superficieDoselCompartida } from './arbolesWorkerPool';
import { perf } from './perfLog';

// Solo a partir de este zoom: más lejos, un árbol individual mide menos de un
// pixel y dibujar miles de instancias sería trabajo tirado. Debajo manda el
// tinte plano de color del dosel. Bajado de 14 a 13 — reportado con foto: a
// zoom 13 (se ve un pueblo entero y su entorno, ej. Ticul) ya hay margen de
// sobra para distinguir copas y el usuario esperaba verlas ahí, no tener que
// acercarse un escalón más.
export const ZOOM_MINIMO_ARBOLES = 13;

// ── Tesela de trabajo ADAPTATIVA ────────────────────────────────────────────
//
// El zoom de chunk era fijo en 17 y ese era el motivo de que al alejarse los
// árboles salieran apiñados en el centro de la pantalla, con el resto de la
// vista pelada. La cuenta, para una ventana de 1350x670 a la latitud de
// Yucatán:
//
//     zoom 16 → la vista cabe en  18 teselas z17   (con 20 alcanzaba)
//     zoom 15 → la vista necesita 66 teselas z17   (se dibujaban 20)
//     zoom 14 → la vista necesita 242 teselas z17  (se dibujaban 20)
//
// Subir el techo de chunks no era opción: cada chunk decodifica una imagen y
// un tile de dosel. La salida es agrandar el chunk al alejarse, de modo que
// el número de chunks visibles se mantenga en torno a 20 a cualquier zoom.
//
// El coste es real y conviene tenerlo presente: la distribución de árboles de
// una zona CAMBIA al cruzar un escalón de zoom, porque los árboles se derivan
// de la rejilla de teselas. Es justo la pega que el diseño por chunks fijos
// evitaba. Se acepta a conciencia — el salto ocurre en un cambio de zoom, ya
// en movimiento, mientras que la vista pelada se veía todo el rato.
//
// El nivel es el MISMO que el de cámara (redondeado), no uno por encima. Se
// probaron los dos y está medido: con un nivel por encima el peor caso pide
// 45 chunks en una ventana de 1350x670 y 84 en 1920x1080 — se seguía
// recortando y quedaba la vista pelada. Al mismo nivel, el peor caso baja a
// 15 y 28. El techo en 17 es el zoom donde la imagen de Esri resuelve copas
// individuales (~1.1 m/pixel); pasar de ahí no aporta detalle, solo
// peticiones.
// Histéresis: sin esto, cruzar cualquier X.5 de zoom (con la rueda, con dos
// dedos, con lo que sea) cambia el escalón y por tanto la rejilla entera de
// chunks — reportado como "muevo tantito zoom y cambia... a cada rato
// cambian drásticamente, no hay consistencia". Subido de 0.6 a 1.1 —
// reportado que seguía siendo muy sensible cerca del suelo: cada cambio de
// escalón dispara la disolución de arbolesCapa3d.js (nueva resolución de
// muestreo entera), y con 0.6 esa disolución saltaba con apenas medio nivel
// de zoom de por medio. Con 1.1 hace falta más de un nivel completo de
// diferencia. Por mapa (WeakMap por instancia): dos mapas con árboles a la
// vez —el principal y el mini-mapa de PintorMecates— no deben compartir
// memoria de zoom, cada uno tiene la suya.
const HISTERESIS_CHUNK_ZOOM = 1.1;
const ultimoChunkZoomPorMapa = new WeakMap();
const chunkZoomPara = (map, zoomMapa) => {
    const ideal = Math.max(13, Math.min(17, Math.round(zoomMapa)));
    const ultimo = ultimoChunkZoomPorMapa.get(map);
    if (ultimo == null || Math.abs(zoomMapa - ultimo) > HISTERESIS_CHUNK_ZOOM) {
        ultimoChunkZoomPorMapa.set(map, ideal);
        return ideal;
    }
    return ultimo;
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
 * Techo de chunks dibujados a la vez. Cada chunk cuesta lo mismo se dibuje al
 * zoom que se dibuje (una imagen de Esri y un tile de dosel que decodificar),
 * así que este número es la palanca de coste principal.
 *
 * Los valores salen de simular el peor caso con `chunkZoomPara`: un móvil pide
 * como mucho 9, una tableta 16, y un escritorio de 1920x1080 llega a 28. Se
 * deja algo de holgura para que la cámara inclinada no recorte.
 */
function maxChunksPara() {
    if (isPlatform('tablet')) return 20;
    if (isMobile()) return 12;
    return 32;
}

/**
 * Cuántos árboles caben en pantalla, según equipo y tamaño de ventana.
 *
 * Dos factores, y los dos importan:
 *
 *   · EL EQUIPO. Un móvil de campo no mueve lo mismo que una torre. Se mira
 *     `deviceMemory` y `hardwareConcurrency` donde existan (Safari no expone
 *     `deviceMemory`), y en su ausencia se asume gama media.
 *   · LA VENTANA. Un monitor de escritorio abarca mucha más superficie que un
 *     teléfono al mismo zoom, así que necesita más árboles para verse igual
 *     de poblado. Se escala por área de lienzo contra una referencia de
 *     1280x720, con tope para que un monitor enorme no dispare el conteo.
 *
 * Devuelve el TOTAL; el reparto por chunk lo hace `puntosArbolesEnVista`.
 */
export function presupuestoArboles(map) {
    const nucleos = navigator.hardwareConcurrency ?? 4;
    const memoria = navigator.deviceMemory ?? 4;

    // La tableta se comprueba ANTES que el móvil: para Ionic un iPad es
    // plataforma 'ios', así que `isMobile()` también da true en tableta y si
    // fuera primero se llevaría el presupuesto de teléfono.
    let base;
    if (isPlatform('tablet')) base = 3000;
    else if (isMobile()) base = nucleos >= 8 && memoria >= 6 ? 2200 : 1400;
    else base = nucleos >= 8 && memoria >= 8 ? 6000 : 4000;

    const lienzo = map.getCanvas();
    const areaRel = (lienzo.clientWidth * lienzo.clientHeight) / (1280 * 720);
    // Raíz cuadrada, no lineal: al doble de área no hace falta el doble de
    // árboles para que se lea igual de denso, porque también se ve cada uno
    // más pequeño. Y con tope, o un monitor 4K pediría cuatro veces el
    // presupuesto de un portátil.
    const factor = Math.max(0.6, Math.min(1.8, Math.sqrt(areaRel)));

    return Math.round(base * factor);
}

// Techo absoluto de instancias que la capa reserva en GPU (arbolesCapa3d.js).
// El presupuesto de arriba nunca debe pasarse de aquí.
export const TOPE_ARBOLES = 6000 * 1.8;

// Fracción de los chunks elegidos (por RANGO de distancia, el más lejano
// primero) que se dibujan como sprite 2D en vez de geometría 3D real — ver
// el comentario junto a `primerIndiceLejano` en puntosArbolesEnVista. 0.25 =
// el último cuarto, que en la práctica es justo el horizonte bajo cámara
// inclinada o el conjunto entero cuando se aleja mucho el zoom (ahí casi
// todos los chunks visibles terminan en ese último cuarto).
const FRACCION_LEJANO = 0.25;

// Igual criterio, un escalón ANTES del sprite: la franja de chunks que ya
// no está en primer plano pero tampoco es el horizonte — geometría 3D real,
// pero de baja resolución (arbolesCapa3d.js usa geometriaCopa(semilla, 0):
// 80 caras en vez de las 320 de un árbol cercano — ver utils/arbolesCopa.js).
// Pedido explícito: "¿podemos bajar los polígonos de los árboles?" — la
// silueta de la copa sostiene con menos caras porque sale de los LÓBULOS,
// no de la rugosidad (ver el comentario de geometriaCopa), así que la
// franja intermedia no se nota más pobre, solo más barata.
//
// 0.25 también: deja "cerca" (detalle completo) al 50% más próximo de los
// chunks visibles, "medio" (bajo detalle) al siguiente 25%, y "lejano"
// (sprite) al último 25% — igual reparto que ya existía entre cerca/lejano,
// solo que ahora dividido en tres en vez de dos.
const FRACCION_MEDIO = 0.25;

// ── Chunks ───────────────────────────────────────────────────────────────
// clave "x,y" -> Promise<Array|null>. null = no se pudo terminar (faltaba
// elevación del terreno) y hay que reintentarlo; esos NO quedan cacheados.
const cacheChunk = new Map();

async function construirChunk(map, z, x, y, cupo, hayTerreno, estado) {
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
    const zActual1 = chunkZoomPara(map, map.getZoom());
    if (zActual1 !== z) {
        perf(`[perf][chunk] ${clave} descartado ANTES del worker (zoom obsoleto, pedido z=${z}, ahora z=${zActual1})`);
        return null;
    }

    // El dosel se pide ANTES de repartir el cómputo de candidatos, y por la
    // vía COMPARTIDA (utils/arbolesWorkerPool.js::superficieDoselCompartida,
    // enrutado ESTABLE por tesela): la misma tesela pedida aquí y por
    // utils/relieveVegetacion.js/dosel.js (hilo principal, terreno+color)
    // cae SIEMPRE en el mismo worker del pool, así su caché local sirve a
    // los tres — confirmado en vivo con logs reales que sin esto la misma
    // tesela se procesaba dos veces, una por hilo, con la segunda pasada
    // 3-5x más lenta por la contención de red contra el mismo backend.
    let sup;
    try {
        sup = await superficieDoselCompartida(z, x, y);
    } catch (err) {
        console.error(`[arboles] fetch de dosel falló para ${clave}`, err);
        return [];
    }
    const tDosel = performance.now();
    if (!sup) return []; // fuera de la cobertura del dosel: chunk vacío, y es definitivo

    // Segundo descarte por zoom obsoleto: ya se pagó la red (compartida,
    // reutilizable por quien la necesite después), pero si mientras tanto la
    // cámara YA cambió de escalón, no vale la pena ni repartir el bucle de
    // candidatos — ese sí es trabajo exclusivo de este chunk, nadie más lo
    // aprovecha si se tira.
    const zActual2 = chunkZoomPara(map, map.getZoom());
    if (zActual2 !== z) {
        perf(`[perf][chunk] ${clave} descartado DESPUÉS del dosel (zoom obsoleto, pedido z=${z}, ahora z=${zActual2}, dosel tirado=${(tDosel - t0).toFixed(1)}ms)`);
        return null;
    }

    // El bucle de candidatos en sí (foto satelital + recorrido de píxeles +
    // densidad + recorte) SÍ va repartido por turno entre el pool — ver el
    // comentario en construirCandidatosEnWorker sobre por qué ese reparto es
    // distinto al de arriba. `elegidos` viene SIN `.suelo`: eso solo se
    // puede pedir aquí, con `map.queryTerrainElevation`.
    let elegidos;
    try {
        elegidos = await construirCandidatosEnWorker(z, x, y, cupo, sup, estado);
    } catch (err) {
        // Un chunk que falla no debe tumbar el remuestreo entero — se
        // registra y se sigue con los demás, igual que un chunk vacío por
        // falta de cobertura de dosel.
        console.error(`[arboles] worker falló para ${clave}`, err);
        return [];
    }
    const tWorker = performance.now();

    // Tercer descarte por zoom obsoleto, mismo motivo que el de arriba pero
    // después del bucle de candidatos.
    const zActual3 = chunkZoomPara(map, map.getZoom());
    if (zActual3 !== z) {
        perf(`[perf][chunk] ${clave} descartado DESPUÉS del worker (zoom obsoleto, pedido z=${z}, ahora z=${zActual3}, candidatos tirados=${(tWorker - tDosel).toFixed(1)}ms)`);
        return null;
    }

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
const CUPO_CUBETAS = [20, 30, 45, 65, 90, 120, 160, 210, 270, 340, 400];
function cupoEnCubeta(cupo) {
    for (const c of CUPO_CUBETAS) if (cupo <= c) return c;
    return CUPO_CUBETAS[CUPO_CUBETAS.length - 1];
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

// El último ESTADO (cerca/medio/lejos) decidido para cada chunk FÍSICO — ver
// `estadoParaChunk` en puntosArbolesEnVista, y por qué hace falta memoria
// aquí y no solo un cálculo en el momento: mismo motivo y mismo patrón que
// `HISTERESIS_CHUNK_ZOOM` más abajo en este archivo.
const ultimoEstadoPorChunk = new Map(); // "z/x,y#hayTerreno" -> 'C'|'M'|'L' 
function claveFisicaChunk(z, x, y, hayTerreno) {
    return `${z}/${x},${y}#${hayTerreno ? 't' : 'p'}`;
}

function chunkCacheado(map, z, x, y, cupo, hayTerreno, estado) {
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
    const clave = `${z}/${x},${y}@${cupo}#${hayTerreno ? 't' : 'p'}${estado}`;
    if (cacheChunk.has(clave)) return cacheChunk.get(clave);
    const p = construirChunk(map, z, x, y, cupo, hayTerreno, estado).then((r) => {
        // Solo se conserva el resultado DEFINITIVO. Si faltó elevación
        // (null), se borra para que el siguiente intento lo reconstruya.
        if (r === null) { cacheChunk.delete(clave); return r; }
        // Actualiza el "último conocido" de este chunk FÍSICO (sin cupo en
        // la clave) — ver el comentario grande junto a `ultimoPorChunk`.
        // Cualquier cupo sirve: sea cual sea el que tocó calcular esta vez,
        // es información real y vigente sobre este pedazo de mapa.
        const claveFisica = claveFisicaChunk(z, x, y, hayTerreno);
        ultimoPorChunk.set(claveFisica, r);
        if (ultimoPorChunk.size > 300) ultimoPorChunk.delete(ultimoPorChunk.keys().next().value);
        if (ultimoEstadoPorChunk.size > 300) ultimoEstadoPorChunk.delete(ultimoEstadoPorChunk.keys().next().value);
        return r;
    });
    cacheChunk.set(clave, p);
    if (cacheChunk.size > 300) cacheChunk.delete(cacheChunk.keys().next().value);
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

    const [xMin, yMin] = tileDeLngLat(b.getWest() - dLng, b.getNorth() + dLat, z);
    const [xMax, yMax] = tileDeLngLat(b.getEast() + dLng, b.getSouth() - dLat, z);

    const lista = [];
    for (let x = Math.min(xMin, xMax); x <= Math.max(xMin, xMax); x++) {
        for (let y = Math.min(yMin, yMax); y <= Math.max(yMin, yMax); y++) {
            const [lngC, latC] = esquinaTile(x + 0.5, y + 0.5, z);
            const dx = (lngC - centro.lng) * Math.cos((latC * Math.PI) / 180);
            const dy = latC - centro.lat;
            lista.push({ x, y, d: dx * dx + dy * dy });
        }
        if (lista.length > 600) break; // guarda contra un bounds absurdo
    }
    lista.sort((p, q) => p.d - q.d);
    const elegidos = lista.slice(0, maxChunksPara());

    // ── Precarga del dosel para el siguiente anillo ──────────────────────
    // `lista` ya trae, GRATIS, las teselas del margen (`MARGEN_VISTA`) que
    // no entraron en `elegidos` por tope de presupuesto (`maxChunksPara`) —
    // hoy se tiraban sin más. Un paneo corto las vuelve a pedir dentro de
    // ese mismo margen, así que vale la pena adelantar SOLO su dato de
    // dosel (`superficieDoselCompartida` — descarga+decodifica+ruido, sin
    // el cómputo de candidatos/árboles, que si de verdad hiciera falta
    // llegaría con `chunkCacheado` de todos modos) mientras el usuario
    // sigue mirando la vista actual. Sin awaitear nada: si no se usa nunca,
    // solo costó ancho de banda de fondo; si se usa, la tesela ya está
    // caliente en `cacheSuperficie` (doselSuperficie.js) cuando de verdad
    // haga falta.
    //
    // Tope chico (8) y no todo el remanente: sigue siendo ancho de banda
    // de verdad, y de sobra para cubrir el borde inmediato sin competir con
    // los fetches de `elegidos`, que sí bloquean lo que se ve ahora mismo.
    const PRECARGA_ANILLO = 8;
    for (const { x, y } of lista.slice(maxChunksPara(), maxChunksPara() + PRECARGA_ANILLO)) {
        superficieDoselCompartida(z, x, y).catch(() => {});
    }

    // Reparto del presupuesto PONDERADO por cercanía, NO uniforme entre
    // todas las teselas elegidas. `elegidos` ya viene ordenado del más
    // cercano al más lejano (por el `.sort()` de arriba).
    //
    // Antes el cupo era el mismo para TODAS: `presupuesto / elegidos.length`.
    // Con la cámara inclinada, la vista abarca desde el suelo bajo el
    // usuario hasta el horizonte, y basta con que la cámara se asiente un
    // poco (inercia, un pixel de diferencia en el bounds) para que entren o
    // salgan varias teselas del horizonte — lejanas, chicas en pantalla,
    // irrelevantes para lo que el ojo está mirando. Pero como el cupo era
    // uniforme, esas teselas de más BAJABAN el cupo de TODAS, incluida la
    // que está justo bajo la cámara: reportado con capturas, la misma
    // esquina de selva en primer plano pasaba de 386 a 90 árboles entre dos
    // fotos casi idénticas, solo porque el horizonte aportó más teselas ese
    // cuadro.
    //
    // Con peso armónico (1/rango — la 1ª tesela pesa el doble que la 2ª, el
    // triple que la 3ª, etc.) la tesela más cercana se queda prácticamente
    // fija cerca del techo de 400 pase lo que pase en el horizonte; el
    // recorte lo absorben las lejanas, que de por sí ocupan menos pixeles en
    // pantalla y donde un cupo bajo se nota mucho menos.
    const presupuestoTotal = presupuestoArboles(map);
    const pesos = elegidos.map((_, i) => 1 / (i + 1));
    const sumaPesos = pesos.reduce((a, b) => a + b, 0);
    // A CUBETAS, no el número exacto — ver `cupoEnCubeta` para el porqué:
    // sin esto, un pan chico reordena el ranking por distancia y le cambia
    // el cupo EXACTO a casi todos los chunks visibles, aunque geográficamente
    // sigan siendo los mismos — y como `chunkCacheado` incluye el cupo en su
    // clave, eso los trata como "nuevos" y los reconstruye enteros (fetch de
    // foto, bucle de candidatos, todo) en vez de servirlos de caché.
    // Reportado: "siento que en vez de ir cargando poco a poco, de repente
    // trata de cargar todo un bloque de golpe" — es justo este mecanismo:
    // no es que se pidan MÁS chunks, es que chunks YA CARGADOS se tratan
    // como si no lo estuvieran.
    const cupos = pesos.map((p) => cupoEnCubeta(Math.max(20, Math.min(400, Math.round((presupuestoTotal * p) / sumaPesos)))));

    // Una sola vez por vista, no por chunk — ver el porqué en chunkCacheado
    // y construirChunk (buscar "hayTerreno"): sin esto, los árboles
    // desaparecían del todo al apagar el terreno 3D en vez de asentarse a
    // altura plana, que es lo que de verdad se ve en un mapa sin terreno.
    const hayTerreno = map.getTerrain() != null;
    let elevacionCompleta = true;
    // `lejano`: los chunks del último tramo por RANGO de distancia (no valor
    // absoluto — el mismo criterio que ya usa el peso armónico de arriba, así
    // se adapta solo al zoom y al pitch de la cámara sin ningún umbral fijo
    // nuevo). `elegidos` ya viene ordenado del más cercano al más lejano, así
    // que es directo marcar el último tramo. Pedido explícito: solo importa
    // cuando de verdad son chunks del horizonte/borde de pantalla, que es
    // justo lo que este ranking ya identifica (arbolesCapa3d.js los dibuja
    // como sprite 2D siempre de cara a la cámara en vez de geometría 3D real
    // — mismo "impostor" de LOD que usan los videojuegos).
    const primerIndiceLejano = Math.ceil(elegidos.length * (1 - FRACCION_LEJANO));
    // `medio`: la franja justo ANTES de lejano — mismo ranking por rango de
    // distancia, ver el comentario junto a FRACCION_MEDIO. arbolesCapa3d.js
    // los dibuja como geometría 3D real pero de baja resolución (80 caras),
    // no como sprite.
    const primerIndiceMedio = Math.ceil(elegidos.length * (1 - FRACCION_LEJANO - FRACCION_MEDIO));

    // ── El estado de cada tesela, decidido UNA vez, y CON HISTÉRESIS ─────
    //
    // Este ranking por distancia ya existía y ya decidía cómo DIBUJAR cada
    // chunk (copa completa / baja resolución / sprite). Lo que no decidía era
    // cómo MUESTREARLO ni cuánto fundirlo: eso iba por rampas continuas de
    // zoom, cada una con su pendiente, y por eso el bosque cambiaba de
    // aspecto con cualquier gesto de cámara.
    //
    // Ahora la misma decisión manda sobre las tres cosas — pero el estado va
    // en la clave de `chunkCacheado` (dos muestreos distintos no pueden
    // compartir entrada), así que cambiar de estado ya no es gratis como
    // antes: dispara un chunk NUEVO de verdad (fetch de la foto + el bucle de
    // candidatos del worker), no solo cambia una bandera de dibujo.
    //
    // Y el RANKING que decide el estado se reordena con cualquier gesto de
    // cámara, angulo incluido: `elegidos` sale de reordenar TODAS las teselas
    // visibles por distancia al centro, así que rotar o inclinar la cámara
    // cambia qué teselas entran o salen por el margen y reordena las que ya
    // estaban, aunque la que nos importa no se haya movido un metro.
    // Reportado tal cual: "muevo el ángulo y se intenta redibujar, no tiene
    // mucho sentido" — y con razón, porque antes de esto SÍ era gratis.
    //
    // La cura es la MISMA que ya se usó para el escalón de zoom
    // (`HISTERESIS_CHUNK_ZOOM`, un poco más arriba en este archivo, con el
    // mismo síntoma reportado entonces: "cada rato cambian drásticamente, no
    // hay consistencia"): memoria por chunk FÍSICO de su último estado
    // decidido, y un margen que hay que cruzar de sobra antes de cambiarlo.
    // Un chunk que estaba `cerca` se queda `cerca` aunque su rango baje un
    // poco; solo cambia si de verdad se corrió con margen hacia el otro lado.
    const MARGEN_HISTERESIS_ESTADO = 0.08; // ~8% del total de chunks visibles
    const fracMedio = 1 - FRACCION_LEJANO - FRACCION_MEDIO; // 0.50
    const fracLejano = 1 - FRACCION_LEJANO; // 0.75
    const estadoParaChunk = (clave, i, total) => {
        const frac = total > 0 ? i / total : 0;
        const anterior = ultimoEstadoPorChunk.get(clave);
        let nuevo;
        if (anterior === ESTADOS.lejos.clave) {
            nuevo = frac < fracLejano - MARGEN_HISTERESIS_ESTADO
                ? (frac < fracMedio - MARGEN_HISTERESIS_ESTADO ? ESTADOS.cerca.clave : ESTADOS.medio.clave)
                : ESTADOS.lejos.clave;
        } else if (anterior === ESTADOS.medio.clave) {
            nuevo = frac > fracLejano + MARGEN_HISTERESIS_ESTADO ? ESTADOS.lejos.clave
                : frac < fracMedio - MARGEN_HISTERESIS_ESTADO ? ESTADOS.cerca.clave
                    : ESTADOS.medio.clave;
        } else if (anterior === ESTADOS.cerca.clave) {
            nuevo = frac > fracMedio + MARGEN_HISTERESIS_ESTADO
                ? (frac > fracLejano + MARGEN_HISTERESIS_ESTADO ? ESTADOS.lejos.clave : ESTADOS.medio.clave)
                : ESTADOS.cerca.clave;
        } else {
            // Primera vez que se ve este chunk: sin memoria previa, se toma
            // el estado en crudo, sin margen — no hay "de dónde venía".
            nuevo = frac >= fracLejano ? ESTADOS.lejos.clave
                : frac >= fracMedio ? ESTADOS.medio.clave
                    : ESTADOS.cerca.clave;
        }
        ultimoEstadoPorChunk.set(clave, nuevo);
        return nuevo;
    };

    // Nota para quien vuelva a este bloque: la bandera `medio`/`lejano` que
    // pone `emitir()` más abajo (para elegir malla de baja resolución o
    // sprite) usa el MISMO ranking pero SIN histéresis — a propósito. Esa
    // bandera es barata de cambiar (no dispara red ni worker, solo cambia a
    // qué `InstancedMesh` va la instancia), así que no necesita la memoria
    // de `estadoParaChunk`. Puede haber, por un instante, un chunk que se
    // MUESTREÓ como `cerca` (histéresis) pero se DIBUJA con la malla de
    // `medio` (rank actual) — un desajuste menor y visual únicamente, no una
    // reconstrucción de datos, y se corrige solo en el siguiente remuestreo.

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
    const puntosPorChunk = elegidos.map(({ x, y }) => ultimoPorChunk.get(claveFisicaChunk(z, x, y, hayTerreno)) ?? null);

    // La clasificación cerca/medio/lejano se aplica aquí, no al guardar en
    // `ultimoPorChunk` — depende del RANKING de ESTE remuestreo (índice i),
    // no de cuándo se calculó el chunk.
    const emitir = () => {
        const salida = [];
        for (let i = 0; i < puntosPorChunk.length; i++) {
            const r = puntosPorChunk[i];
            if (!r) continue;
            if (i < primerIndiceMedio) {
                for (const t of r) salida.push(t);
            } else if (i < primerIndiceLejano) {
                for (const t of r) salida.push({ ...t, medio: true });
            } else {
                for (const t of r) salida.push({ ...t, lejano: true });
            }
        }
        return salida;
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
    if (alProgresar && puntosPorChunk.some(Boolean)) alProgresar(emitir(), 0, elegidos.length);

    let ultimoProgreso = performance.now();
    let resueltos = 0;
    await Promise.all(elegidos.map(({ x, y }, i) => chunkCacheado(
        map, z, x, y, cupos[i], hayTerreno,
        estadoParaChunk(claveFisicaChunk(z, x, y, hayTerreno), i, elegidos.length),
    ).then((r) => {
        resueltos++;
        // `r === null`: faltó terreno, se reintenta después (ver más abajo)
        // — se deja el relleno viejo tal cual, si había, en vez de borrarlo
        // por un fallo temporal.
        if (r === null) { elevacionCompleta = false; return; }
        puntosPorChunk[i] = r;
        if (!alProgresar) return;
        const ahora = performance.now();
        const esElUltimo = resueltos === elegidos.length;
        if (esElUltimo || ahora - ultimoProgreso >= INTERVALO_PROGRESO_MS) {
            ultimoProgreso = ahora;
            alProgresar(emitir(), resueltos, elegidos.length);
        }
    })));

    const puntos = emitir();

    // Traza (perfLog): tiempo TOTAL de un remuestreo — incluye los chunks que ya
    // estaban en caché (casi gratis) y los nuevos (todo lo de arriba). Si
    // esto es alto con la caché ya caliente, el cuello de botella está en
    // `actualizarArboles`/`render` (arbolesCapa3d.js), no aquí.
    perf(
        `[perf][vista] zoomChunk=${z} chunks=${elegidos.length} puntos=${puntos.length}` +
        ` elevacionCompleta=${elevacionCompleta} total=${(performance.now() - t0).toFixed(1)}ms`,
    );
    return { puntos, elevacionCompleta };
}
