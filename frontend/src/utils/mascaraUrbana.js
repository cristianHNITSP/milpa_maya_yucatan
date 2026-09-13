// Máscara de suelo CONSTRUIDO (calles y edificios) por chunk, y con ella el
// peso `urbano` que decide el régimen de vegetación.
//
// ── Por qué existe ──────────────────────────────────────────────────────────
//
// El raster de dosel propio llega hasta zoom 13: entre 9 y 18 metros por
// pixel. Una carretera yucateca mide 6-10 m de ancho, o sea MENOS DE UN
// PIXEL, y una nave industrial no es mucho más. Ese dato no contiene calles
// ni manzanas — no es que el filtro estuviera mal calibrado, es que la
// información no está ahí. Por eso todas las rondas anteriores de "quitar la
// vegetación de las carreteras" fracasaron: se le pedía a un raster que
// recortara algo que no puede ver.
//
// El mapa, en cambio, YA descarga la geometría exacta: la fuente vectorial
// `ciudad3d-calles` (source-layer `calles`, con el `highway` de OSM) y la de
// edificios (`ciudad3d-edificios-overture`, source-layer `edificios` — que
// fusiona OSM + Microsoft ML Buildings + Google Open Buildings, ver
// MapView.jsx). Son vectores: bordes nítidos, ancho real de vía, sin red
// extra y sin depender de la foto satelital.
//
// ── Y por qué la MISMA máscara decide el régimen ────────────────────────────
//
// Además de recortar, esta máscara clasifica. Una celda con calles y
// edificios cerca es CIUDAD: ahí los árboles son individuales y se cuentan
// (arbolado de banqueta, patio, camellón). Una celda sin nada de eso es
// MONTE: ahí la selva yucateca es una masa homogénea de árboles delgados y
// muy juntos, sin ejemplares distinguibles. Son dos formas de dibujar
// distintas y hacía falta un dato para elegir — resulta que es el mismo que
// ya necesitábamos para el recorte, así que no hay ninguna capa nueva.
//
// El peso `urbano` sale de 0 a 1, nunca es un `if`: en el borde de un pueblo
// las dos siembras se cruzan y no se ve una costura.
import { esquinaTile } from './arbolesGeom';

// ── La resolución de la máscara es ADAPTATIVA, no fija ─────────────────────
//
// Estaba fija en 64 px por chunk, y ese fue un error con una consecuencia muy
// concreta: un chunk NO mide siempre lo mismo. Medido, con 64 px fijos:
//
//     z13  tesela 4.57 km  ->  71.4 m/px
//     z14  tesela 2.28 km  ->  35.7 m/px
//     z15  tesela 1.14 km  ->  17.8 m/px
//     z16  tesela 0.57 km  ->   8.9 m/px
//     z17  tesela 0.29 km  ->   4.5 m/px   <- el único donde cabe una calle
//
// Una carretera mide 6-10 m. O sea que la máscara SOLO recortaba de verdad a
// zoom 17, y en los demás la calle era una fracción de pixel — exactamente el
// "sigue habiendo vegetación sobre carreteras, pero sucede en alturas
// puntuales" que se reportó. No era intermitente: era sistemático por zoom.
//
// Ahora se apunta a un tamaño de pixel en METROS y el lado sale de ahí. El
// tope existe porque esto se rasteriza y se lee (`getImageData`) una vez por
// chunk y por remuestreo: 512² son 262 k píxeles, y con veinte chunks ya se
// nota.
export const OBJETIVO_MPP_MASCARA = 3;
export const LADO_MASCARA_MIN = 64;
export const LADO_MASCARA_MAX = 512;

function ladoParaChunk(anchoChunkM) {
    const ideal = Math.round(anchoChunkM / OBJETIVO_MPP_MASCARA);
    // Potencia de dos: el muestreo desde el worker es una división entera, y
    // con potencias de dos no arrastra sesgo de redondeo.
    const pot = 2 ** Math.round(Math.log2(Math.max(1, ideal)));
    return Math.min(LADO_MASCARA_MAX, Math.max(LADO_MASCARA_MIN, pot));
}

// Lado de la rejilla del peso `urbano`. Coincide a propósito con la rejilla
// REJ del worker (arbolesChunkWorker.js), para que las dos hablen de la misma
// celda sin tener que remuestrear nada.
export const REJ_URBANO = 8;

// Ancho real de calzada por clase de vía OSM, en METROS (calzada más
// acotamiento). No son números de estilo — el estilo del mapa dibuja anchos
// en píxeles de pantalla, que cambian con el zoom; aquí hace falta el ancho
// FÍSICO, porque lo que se está decidiendo es si cabe un árbol o no.
const ANCHO_VIA_M = {
    motorway: 24, motorway_link: 14,
    trunk: 18, trunk_link: 12,
    primary: 14, primary_link: 10,
    secondary: 11, secondary_link: 9,
    tertiary: 9, tertiary_link: 8,
    residential: 7, unclassified: 7, living_street: 7,
    service: 5, track: 4,
    footway: 2.5, path: 2.5, cycleway: 2.5, pedestrian: 4,
};
const ANCHO_VIA_DEFECTO = 7;

// Metros que se añaden a cada lado de la geometría construida. Una copa SÍ
// vuela un poco sobre la banqueta en la vida real, así que el margen es
// pequeño a propósito: lo que se quiere evitar es el tronco plantado en el
// asfalto, no negar la sombra de la acera.
const MARGEN_M = 1.5;

const FUENTE_CALLES = 'ciudad3d-calles';
const CAPA_CALLES = 'calles';
const FUENTE_EDIFICIOS = 'ciudad3d-edificios-overture';
const CAPA_EDIFICIOS = 'edificios';

/** Recorre los anillos de una geometría GeoJSON (Line/Polygon y sus
 *  variantes Multi) llamando a `fn` con cada arreglo de coordenadas. */
function porAnillo(geometria, fn) {
    const { type, coordinates } = geometria ?? {};
    if (!coordinates) return;
    if (type === 'LineString') fn(coordinates);
    else if (type === 'MultiLineString' || type === 'Polygon') coordinates.forEach(fn);
    else if (type === 'MultiPolygon') coordinates.forEach((poli) => poli.forEach(fn));
}

/** Caja envolvente [oeste, sur, este, norte] de una geometría. Se precalcula
 *  una vez por rasgo para poder descartarlo de un chunk sin recorrer sus
 *  vértices otra vez — con miles de rasgos cargados y una veintena de chunks
 *  por remuestreo, eso es la diferencia entre milisegundos y decenas. */
function caja(geometria) {
    let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    porAnillo(geometria, (anillo) => {
        for (const [lng, lat] of anillo) {
            if (lng < o) o = lng;
            if (lng > e) e = lng;
            if (lat < s) s = lat;
            if (lat > n) n = lat;
        }
    });
    return [o, s, e, n];
}

/**
 * Consulta UNA vez las fuentes vectoriales de la vista y prepara los rasgos
 * para rasterizarlos después chunk a chunk.
 *
 * `querySourceFeatures` devuelve lo que hay cargado de la fuente entera, no
 * lo de un tile concreto, así que llamarlo por chunk sería repetir el mismo
 * trabajo una vez por chunk. Se llama una vez por remuestreo y el resultado
 * se reparte.
 *
 * Devuelve `hayVector: false` cuando las fuentes no están en el estilo o
 * todavía no han descargado nada — el llamador debe entonces caer al
 * respaldo (filtro de verdor sobre la foto satelital, en el worker), que es
 * la cascada acordada: vectores primero por exactos, foto donde no haya.
 */
// Rasgos ya consultados por mapa, y una versión que sube cada vez que llega
// una tesela de calles o edificios. Medido en el log del usuario: `máscara ×3
// p50=228ms máx=304ms` a zoom 14 — hilo principal bloqueado, un tirón seguro.
// `querySourceFeatures` recorre TODO lo cargado de la fuente (miles de vías en
// una ciudad a zoom 14) aunque desde el remuestreo anterior no haya llegado
// ni una tesela nueva. Con la versión, solo se vuelve a consultar cuando cambió
// algo de verdad.
const rasgosPorMapa = new WeakMap();
const MS_ENTRE_CONSULTAS = 1500;
function estadoRasgos(map) {
    let e = rasgosPorMapa.get(map);
    if (!e) {
        e = { version: 0, consultada: -1, salida: null };
        rasgosPorMapa.set(map, e);
        map.on?.('sourcedata', (ev) => {
            if (ev.sourceId === FUENTE_CALLES || ev.sourceId === FUENTE_EDIFICIOS) e.version++;
        });
    }
    return e;
}

export function rasgosConstruidosDeLaVista(map) {
    const salida = { vias: [], edificios: [], hayVector: false, completo: false };
    if (!map) return salida;
    const estado = estadoRasgos(map);
    // Una consulta COMPLETA sirve hasta que llegue otra tesela; una incompleta
    // no se reusa (faltaban teselas, lo que se consulte ahora puede traer más).
    //
    // Y por si una tesela vuelve de la caché interna de MapLibre sin disparar
    // `sourcedata` (al volver a una zona ya visitada), la consulta también
    // caduca si la cámara se fue lejos: más de media pantalla o un nivel de
    // zoom desde que se hizo.
    const c = map.getCenter?.();
    const z = map.getZoom?.() ?? 0;
    const lejos = !estado.centro || !c
        || Math.abs(z - estado.zoom) >= 1
        || Math.hypot(c.lng - estado.centro.lng, c.lat - estado.centro.lat) > estado.radioGrados;
    if (estado.salida?.completo && estado.consultada === estado.version && !lejos) return estado.salida;
    // Y como mucho UNA consulta cada MS_ENTRE_CONSULTAS. Mientras una ciudad
    // descarga teselas, cada una sube la versión y la siguiente consulta
    // recorría otra vez todo lo cargado: en el log del usuario, `máscara máx
    // 799 ms` a zoom 16 — un tirón de casi un segundo. Dentro de la ventana se
    // devuelve la anterior marcada INCOMPLETA: el remuestreo que MapView lanza
    // al llegar más datos (`mascaraPendiente`) la rehace cuando toque.
    const ahora = performance.now();
    if (estado.salida && !lejos && ahora - (estado.tConsulta ?? -Infinity) < MS_ENTRE_CONSULTAS) {
        return { ...estado.salida, completo: false };
    }
    estado.tConsulta = ahora;

    const consultar = (fuente, sourceLayer) => {
        if (!map.getSource(fuente)) return [];
        try {
            return map.querySourceFeatures(fuente, { sourceLayer }) ?? [];
        } catch {
            // La fuente existe pero aún no tiene teselas utilizables.
            return [];
        }
    };

    for (const f of consultar(FUENTE_CALLES, CAPA_CALLES)) {
        // Túneles no: por encima de un túnel el suelo es suelo, y ahí sí
        // puede haber vegetación. Puentes tampoco recortan el suelo de
        // abajo, pero son pocos y el error es a favor de la seguridad.
        if (f.properties?.tunnel && f.properties.tunnel !== 'no') continue;
        salida.vias.push({
            geometria: f.geometry,
            caja: caja(f.geometry),
            anchoM: (ANCHO_VIA_M[f.properties?.highway] ?? ANCHO_VIA_DEFECTO) + MARGEN_M * 2,
        });
    }
    for (const f of consultar(FUENTE_EDIFICIOS, CAPA_EDIFICIOS)) {
        salida.edificios.push({ geometria: f.geometry, caja: caja(f.geometry) });
    }

    salida.hayVector = salida.vias.length > 0 || salida.edificios.length > 0;
    // ── "Ya llegó TODO" es distinto de "llegó algo" ──────────────────────
    //
    // `querySourceFeatures` devuelve lo que hay descargado EN ESE INSTANTE.
    // Un chunk calculado mientras las teselas vectoriales aún viajan sale con
    // la máscara vacía —visto en las trazas como
    // `mascara=si(rasgos=0,rechazo=0)` en plena ciudad— y, peor, se CACHEA
    // así: la vegetación sobre esa carretera se queda hasta que algo tire esa
    // entrada de caché. De ahí el "sigue metiendo dosel en las carreteras en
    // ciertas distancias", que no dependía de la distancia sino de si la
    // descarga había terminado.
    //
    // `isSourceLoaded` distingue los dos casos, y quien cachea mete esto en
    // la clave: mientras sea `false`, el resultado es provisional y se vuelve
    // a calcular cuando pase a `true`.
    salida.completo = [FUENTE_CALLES, FUENTE_EDIFICIOS]
        .every((id) => !map.getSource(id) || map.isSourceLoaded(id));
    estado.salida = salida;
    estado.consultada = estado.version;
    estado.centro = c ?? null;
    estado.zoom = z;
    const b = map.getBounds?.();
    estado.radioGrados = b ? Math.abs(b.getEast() - b.getWest()) / 2 : 0;
    return salida;
}

/**
 * Rasteriza los rasgos construidos que caen dentro de un chunk.
 *
 * Devuelve `{ mascara, urbano }`:
 *   · `mascara` — `Uint8Array` de LADO_MASCARA², 255 donde el suelo está
 *     construido (calzada o huella de edificio) y 0 donde está libre. Es lo
 *     que impide sembrar un árbol sobre el asfalto.
 *   · `urbano` — `Float32Array` de REJ_URBANO², la fracción construida de
 *     cada celda, suavizada hacia sus vecinas. Es el peso que mezcla los dos
 *     regímenes (0 = monte cerrado, 1 = manzana urbana).
 *
 * Con `rasgos.hayVector === false` devuelve `null`: no es "no hay nada
 * construido aquí", es "no lo sé", y el llamador tiene que distinguirlo para
 * caer al respaldo en vez de dar por libre todo el chunk.
 */
/**
 * Rasteriza TODA la vista de una sola pasada — el reemplazo real de
 * "filtrar y dibujar por chunk", no un ajuste encima de ello.
 *
 * ── Por qué el filtro-por-chunk NO bastaba ────────────────────────────────
 *
 * La primera versión (`rasgosDelChunk` + dibujar dentro de cada chunk, ya
 * fuera en el hilo principal o en el worker) asumía que filtrar por chunk
 * reduciría mucho el trabajo. Es cierto cuando la ciudad es un punto en
 * medio de monte vacío — falso cuando la ciudad ocupa TODA la vista, que es
 * justo Mérida: reportado con `edificios=77947`, medido con datos de esa
 * forma real:
 *
 *     16 chunks, filtro-por-chunk:  89 332 dibujos  (¡más que los 81 859
 *                                    rasgos que existen! — cada edificio se
 *                                    redibujaba en varios chunks vecinos
 *                                    porque la densidad es uniforme)
 *     423 ms de trabajo total, repartido entre los 4 workers del pool —
 *     cada uno bloqueado 95-250 ms por chunk, compitiendo con el propio
 *     cómputo de árboles. Coincide exactamente con lo medido en vivo:
 *     fps cayendo a 16 con mínimos de 2.
 *
 * La cura no es "hacerlo más rápido por chunk", es dejar de repetirlo: se
 * dibuja la vista COMPLETA una sola vez y cada chunk solo RECORTA su
 * porción de una imagen ya hecha (`recortarMascaraDeVista`, una operación de
 * memoria, no de dibujo).
 *
 *     misma ciudad, UNA pasada con fillRect: 113 ms — una vez, no 16 veces.
 *
 * ── Por qué `fillRect` de la caja y no el polígono real del edificio ──────
 *
 * Medido: el polígono real (`porAnillo` + `fill()` por anillo) tarda 192 ms
 * para los mismos 81 859 rasgos; la caja envolvente con `fillRect` tarda
 * 113 ms — nada que un polígono real gane aquí compensa el costo: a la
 * resolución de esta máscara (varios metros por pixel) un edificio real y
 * su caja cubren, en la práctica, el mismo puñado de píxeles. El error a
 * favor es sembrar de menos en la esquina de un edificio no rectangular —
 * nunca sembrar ENCIMA de uno, que es la garantía que importa.
 */
// Resolución del dibujo único. No hace falta que sea mayor que el chunk
// individual más detallado (`LADO_MASCARA_MAX`) multiplicado por cuantos
// caben por lado en una vista típica — medido: subir de 1024 a 2048 CASI
// DUPLICA el costo de `fillRect` (cada rasgo ocupa 4× más píxeles) sin que
// el recorte gane nada, porque el recorte ya reescala con `drawImage`.
export const LADO_VISTA_RASTERIZADA = 1024;

export function rasterizarVistaCompleta(rasgos, bboxVista, ladoPx = LADO_VISTA_RASTERIZADA) {
    if (!rasgos?.hayVector) return null;
    const [lngMin, latMin, lngMax, latMax] = bboxVista;
    const anchoLng = lngMax - lngMin, altoLat = latMax - latMin;
    if (anchoLng <= 0 || altoLat <= 0) return null;

    const mPorGradoLat = 40_075_016.686 / 360;
    const mPorGradoLng = mPorGradoLat * Math.cos(((latMin + latMax) / 2) * (Math.PI / 180));
    const anchoM = anchoLng * mPorGradoLng;
    const mppVista = anchoM / ladoPx;

    const lienzo = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(ladoPx, ladoPx)
        : Object.assign(document.createElement('canvas'), { width: ladoPx, height: ladoPx });
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, ladoPx, ladoPx);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';

    // NORTE ARRIBA (py=0 en lat máxima), la misma convención que usaba el
    // chunk individual antes de esta refactorización — y la que usa
    // cualquier tesela de mapa. Se perdió al normalizar el bbox a
    // [lngMin,latMin,lngMax,latMax] (positivo siempre) y el primer intento
    // de arreglo fue un flip condicional en el RECORTE, que es un parche
    // sobre la inconsistencia real: la fuente y el recorte tienen que
    // compartir la MISMA convención, no compensarse una a la otra.
    const px = (lng) => ((lng - lngMin) / anchoLng) * ladoPx;
    const py = (lat) => ((latMax - lat) / altoLat) * ladoPx;

    // Solo lo que cae dentro de la caja (con holgura por el ancho de la vía):
    // `querySourceFeatures` trae la fuente entera y antes se dibujaba todo.
    const holguraLng = 30 / mPorGradoLng;
    const holguraLat = 30 / mPorGradoLat;
    const dentro = ([o, s2, e, n]) => e >= lngMin - holguraLng && o <= lngMax + holguraLng
        && n >= latMin - holguraLat && s2 <= latMax + holguraLat;
    for (const ed of rasgos.edificios) {
        if (!dentro(ed.caja)) continue;
        const [o, s2, e, n] = ed.caja;
        const x0 = px(o), y0 = py(s2), x1 = px(e), y1 = py(n);
        ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.max(1, Math.abs(x1 - x0)), Math.max(1, Math.abs(y1 - y0)));
    }
    // Un solo trazo por ANCHO de línea, no uno por vía: cada `stroke()` es una
    // pasada de rasterizado entera, y hay miles de vías y solo una docena de
    // anchos distintos.
    const porAncho = new Map();
    for (const via of rasgos.vias) {
        if (!dentro(via.caja)) continue;
        const ancho = Math.max(1, Math.round((via.anchoM / mppVista) * 2) / 2);
        const lista = porAncho.get(ancho);
        if (lista) lista.push(via); else porAncho.set(ancho, [via]);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [ancho, vias] of porAncho) {
        ctx.lineWidth = ancho;
        ctx.beginPath();
        for (const via of vias) {
            porAnillo(via.geometria, (anillo) => {
                if (anillo.length < 2) return;
                ctx.moveTo(px(anillo[0][0]), py(anillo[0][1]));
                for (let i = 1; i < anillo.length; i++) ctx.lineTo(px(anillo[i][0]), py(anillo[i][1]));
            });
        }
        ctx.stroke();
    }

    // Se lee el alfa UNA vez aquí (no en cada recorte): `getImageData` es
    // trabajo real, y con 16+ recortes por remuestreo hacerlo una sola vez
    // ahorra ese costo repetido.
    const datosVista = ctx.getImageData(0, 0, ladoPx, ladoPx).data;
    const alfa = new Uint8Array(ladoPx * ladoPx);
    for (let i = 0; i < alfa.length; i++) alfa[i] = datosVista[i * 4 + 3];
    return { alfa, ladoPx, bbox: bboxVista };
}

/**
 * Recorta+reescala, para el chunk `z/x/y`, la porción que le toca de una
 * vista ya rasterizada (`rasterizarVistaCompleta`). Es indexado de arreglo
 * puro — sin canvas, sin dibujo — así que corre en cualquier hilo sin costo
 * relevante (medido: ~3 ms para 16 chunks con `drawImage`; a pelo, sin
 * canvas de por medio, menos todavía).
 *
 * Devuelve la MISMA forma que antes producía `mascaraParaChunk`
 * (`{ mascara, urbano, lado, rasgosDibujados }`), para no tocar nada río
 * abajo (el worker sigue leyendo exactamente estos campos).
 */
export function recortarMascaraDeVista(vista, z, x, y, ladoSalida) {
    if (!vista) return null;
    const [lngA, latA] = esquinaTile(x, y, z);
    const [lngB, latB] = esquinaTile(x + 1, y + 1, z);
    const [lngMin, latMin, lngMax, latMax] = vista.bbox;
    const anchoVistaLng = lngMax - lngMin, altoVistaLat = latMax - latMin;
    if (anchoVistaLng <= 0 || altoVistaLat <= 0) return null;

    const mPorGradoLat = 40_075_016.686 / 360;
    const mPorGradoLng = mPorGradoLat * Math.cos(((latA + latB) / 2) * (Math.PI / 180));
    const anchoChunkM = Math.abs(lngB - lngA) * mPorGradoLng;
    const LADO_MASCARA = ladoSalida ?? ladoParaChunk(anchoChunkM);

    // Guarda: si el chunk pedido cae FUERA del bbox de la vista rasterizada,
    // no hay nada que recortar — sin esto, `drawImage` con una región fuente
    // fuera de rango simplemente no dibuja nada en esa zona y el resultado
    // sería un lienzo en blanco interpretado como "nada construido", que da
    // la casualidad de ser el resultado correcto aquí — pero se deja
    // explícito en vez de depender de ese detalle de `drawImage`.
    const chunkLngMin = Math.min(lngA, lngB), chunkLngMax = Math.max(lngA, lngB);
    const chunkLatMin = Math.min(latA, latB), chunkLatMax = Math.max(latA, latB);
    if (chunkLngMax < lngMin || chunkLngMin > lngMax || chunkLatMax < latMin || chunkLatMin > latMax) {
        const vacia = new Uint8Array(LADO_MASCARA * LADO_MASCARA);
        const { urbano, rasgosDibujados } = urbanoDesdeMascara(vacia, LADO_MASCARA);
        return { mascara: vacia, urbano, lado: LADO_MASCARA, rasgosDibujados };
    }

    // ── MAX-POOLING, no `drawImage` — es lo que garantiza no perder un
    // edificio disperso ─────────────────────────────────────────────────
    //
    // Se probó `drawImage` (recorte+reescalado nativo, mucho más rápido en
    // teoría) y falló en un caso real: un edificio de un puñado de píxeles
    // en la vista, al reducir de escala, salía COMPLETAMENTE en cero tras
    // el recorte — ni con el suavizado apagado (`imageSmoothingEnabled =
    // false`) se pudo confiar en que el navegador preservara un pixel
    // disperso al reducir la resolución; distintos motores usan distintos
    // filtros de downsampling para reducciones grandes, sin garantía.
    //
    // Para una máscara BINARIA (construido o no) la operación correcta no
    // es "reescalar una imagen", es max-pooling: cada pixel de destino toma
    // el MÁXIMO de la región de la fuente que le corresponde. Si hay UN
    // solo pixel construido en esa región, el destino lo ve — sin importar
    // cuán grande sea la reducción de escala.
    const sxPx = ((chunkLngMin - lngMin) / anchoVistaLng) * vista.ladoPx;
    const syPx = ((latMax - chunkLatMax) / altoVistaLat) * vista.ladoPx;
    const swPx = ((chunkLngMax - chunkLngMin) / anchoVistaLng) * vista.ladoPx;
    const shPx = ((chunkLatMax - chunkLatMin) / altoVistaLat) * vista.ladoPx;

    // Camino rápido: cuando hay UPSCALING (la región fuente por pixel de
    // destino mide menos de un pixel — el caso normal aquí, porque la vista
    // se rasteriza gruesa y cada chunk pide más detalle del que le toca por
    // área), el pooling colapsa a un solo pixel fuente por destino, sin
    // bucle interno. Se detecta UNA vez fuera del bucle doble, no por
    // pixel: evita miles de comparaciones redundantes.
    const escalaY = shPx / LADO_MASCARA, escalaX = swPx / LADO_MASCARA;
    const soloUnPixel = escalaY <= 1 && escalaX <= 1;
    const ladoVista = vista.ladoPx, alfaVista = vista.alfa;
    const mascara = new Uint8Array(LADO_MASCARA * LADO_MASCARA);
    if (soloUnPixel) {
        for (let py2 = 0; py2 < LADO_MASCARA; py2++) {
            const vy = Math.min(ladoVista - 1, Math.max(0, (syPx + (py2 + 0.5) * escalaY) | 0));
            const filaBase = vy * ladoVista;
            const filaDestino = py2 * LADO_MASCARA;
            for (let px2 = 0; px2 < LADO_MASCARA; px2++) {
                const vx = Math.min(ladoVista - 1, Math.max(0, (sxPx + (px2 + 0.5) * escalaX) | 0));
                mascara[filaDestino + px2] = alfaVista[filaBase + vx];
            }
        }
    } else {
        // Downscaling real (poco frecuente aquí, pero posible en chunks de
        // área grande con LADO_MASCARA bajo): sí hace falta recorrer la
        // región fuente completa para no perder un rasgo disperso — es el
        // caso que reveló el bug original.
        for (let py2 = 0; py2 < LADO_MASCARA; py2++) {
            const y0 = Math.max(0, (syPx + py2 * escalaY) | 0);
            const y1 = Math.min(ladoVista, Math.max(y0 + 1, Math.ceil(syPx + (py2 + 1) * escalaY)));
            for (let px2 = 0; px2 < LADO_MASCARA; px2++) {
                const x0 = Math.max(0, (sxPx + px2 * escalaX) | 0);
                const x1 = Math.min(ladoVista, Math.max(x0 + 1, Math.ceil(sxPx + (px2 + 1) * escalaX)));
                let maximo = 0;
                for (let vy = y0; vy < y1; vy++) {
                    const filaBase = vy * ladoVista;
                    for (let vx = x0; vx < x1; vx++) {
                        const v = alfaVista[filaBase + vx];
                        if (v > maximo) maximo = v;
                    }
                }
                mascara[py2 * LADO_MASCARA + px2] = maximo;
            }
        }
    }

    const { urbano, rasgosDibujados } = urbanoDesdeMascara(mascara, LADO_MASCARA);
    return { mascara, urbano, lado: LADO_MASCARA, rasgosDibujados };
}

/** Fracción construida por celda (`REJ_URBANO`), a partir de la máscara ya
 *  binaria — misma cuenta que usaba `mascaraParaChunk`, factorizada porque
 *  ahora la necesitan la vista completa (para decidir régimen) y el recorte
 *  por chunk (para dibujar) por igual. Ver la cabecera del archivo sobre por
 *  qué el peso `urbano` decide TAMBIÉN el régimen selva/ciudad. */
function urbanoDesdeMascara(mascara, ladoPx) {
    const celda = ladoPx / REJ_URBANO;
    const crudo = new Float32Array(REJ_URBANO * REJ_URBANO);
    let rasgosDibujados = 0;
    for (let p = 0; p < mascara.length; p++) {
        if (mascara[p] > 0) rasgosDibujados++;
        const cx = Math.min(REJ_URBANO - 1, ((p % ladoPx) / celda) | 0);
        const cy = Math.min(REJ_URBANO - 1, (((p / ladoPx) | 0) / celda) | 0);
        crudo[cy * REJ_URBANO + cx] += mascara[p] / 255;
    }
    const porCelda = celda * celda;
    // Una manzana urbana típica no está construida al 100 %: entre calles,
    // patios y banquetas, una fracción construida de ~0.35 ya es ciudad de
    // pleno derecho.
    const SATURA = 0.35;
    for (let i = 0; i < crudo.length; i++) crudo[i] = Math.min(1, crudo[i] / porCelda / SATURA);
    // Suavizado 3x3: sin él, dos celdas vecinas pueden caer una en cada
    // régimen y el cambio se ve como una línea recta en el suelo.
    const urbano = new Float32Array(REJ_URBANO * REJ_URBANO);
    for (let cy = 0; cy < REJ_URBANO; cy++) {
        for (let cx = 0; cx < REJ_URBANO; cx++) {
            let suma = 0, n = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const vx = cx + dx, vy = cy + dy;
                    if (vx < 0 || vx >= REJ_URBANO || vy < 0 || vy >= REJ_URBANO) continue;
                    suma += crudo[vy * REJ_URBANO + vx]; n++;
                }
            }
            urbano[cy * REJ_URBANO + cx] = suma / n;
        }
    }
    return { urbano, rasgosDibujados };
}
