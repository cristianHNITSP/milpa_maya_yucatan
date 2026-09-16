// Íconos de los "puntos de interés" del mapa (MapView.jsx, capa
// 'ciudad3d-poi-*'): tiendas, salud, escuelas, comida... Reportado que "no
// son llamativos, son puntos rojos y ya" — todas las categorías se veían
// como el MISMO punto liso, sin nada que las distinga entre sí de un
// vistazo. Esto arma, por categoría, UNA imagen (círculo de color + glifo
// blanco horneados juntos) en vez de un punto plano.
//
// ── Por qué una imagen COMPUESTA y no círculo+ícono en capas separadas ─────
// La primera versión sí eran dos capas: un 'circle' de fondo y un 'symbol'
// con el glifo encima. Se ve casi igual, pero rompe la colisión: los
// 'circle' de MapLibre NUNCA participan en el sistema de colisión (se
// dibujan siempre, se amontonen o no — por diseño de la librería, pensado
// para puntos de datos, no para POIs de referencia), así que aunque el
// GLIFO se escondiera al chocar con otro, el CÍRCULO de abajo se seguía
// dibujando solo, sin su ícono — y con cientos de POIs por ciudad eso es
// exactamente el desorden reportado ("creo que chocan demasiado"). Horneando
// las dos cosas en una sola imagen, la insignia entera (círculo + glifo) es
// UNA sola unidad para el sistema de colisión: se muestra completa o no se
// muestra, nunca a medias.
//
// ── Por qué ionicons y no dibujar el SVG a mano ─────────────────────────────
// Ya es una dependencia del proyecto (se usa en media app) y sus glifos ya
// están pensados y probados. Lo único que hace falta es RECOLOREARLOS: fuera
// del árbol de React, sin la hoja de estilos de ionicons cargada, el SVG
// crudo no trae relleno propio — se inyecta directo sobre el `<svg>` raíz.
//
// ── Por qué la variante RELLENA y no "Outline" ──────────────────────────────
// La primera versión usaba los íconos "Outline" (trazo delgado) y al tamaño
// real que se ve en el mapa (badge chico, no un botón de menú) el trazo
// queda por debajo de un píxel de grosor — el navegador lo difumina en un
// borrón sin forma reconocible (verificado en vivo). Es el mismo motivo por
// el que los mapas profesionales (Google/Mapbox) usan glifos RELLENOS y no
// de línea para sus íconos de POI: una silueta sólida sigue siendo
// reconocible aunque se reduzca mucho; una línea de un pixel deja de serlo.
import {
    storefront,
    medkit,
    school,
    business,
    restaurant,
    bus,
    library,
    flag,
    water,
    cube,
    radio,
} from 'ionicons/icons';

// Agrupa las clases del esquema OpenMapTiles (las mismas que ya filtra
// CLASES_POI en MapView.jsx) en un puñado de categorías VISUALES. No es
// 1-a-1 con cada clase — de eso se encarga que "policía", "correo", "banco"
// e "iglesia" no ameritan cada una su propio glifo para un mapa de riego;
// se agrupan bajo "servicios" (un edificio genérico), mismo criterio con el
// que el comentario de CLASES_POI ya juntaba combustible con comida como
// "referencia en carretera".
const GRUPOS_POI = {
    tienda: ['shop', 'supermarket', 'marketplace', 'convenience', 'grocery', 'bakery'],
    salud: ['pharmacy', 'hospital', 'clinic', 'doctors'],
    educacion: ['school', 'kindergarten', 'college', 'university'],
    servicios: ['place_of_worship', 'town_hall', 'police', 'post', 'bank'],
    comida: ['fuel', 'restaurant', 'fast_food', 'cafe'],
    transporte: ['bus'],
};

// Los 6 grupos que tienen insignia. Se exporta para que MapView arme el
// `match` de DENUE con estos mismos ids y no pueda discrepar: una categoría
// listada allá pero sin insignia aquí se quedaría sin ícono en silencio.
export const GRUPOS_CON_ICONO = ['tienda', 'salud', 'educacion', 'servicios', 'comida', 'transporte'];

const ICONO_POR_GRUPO = {
    tienda: storefront,
    salud: medkit,
    educacion: school,
    servicios: business,
    comida: restaurant,
    transporte: bus,
};

// clase OpenMapTiles → id de imagen registrada en el mapa ('poi-tienda',
// 'poi-salud'...). Se arma una vez, no en cada render.
export const CLASE_A_ICONO_POI = Object.fromEntries(
    Object.entries(GRUPOS_POI).flatMap(([grupo, clases]) =>
        clases.map((clase) => [clase, `poi-${grupo}`])
    )
);

// Todas las clases que sí tienen ícono — mismo conjunto que ya usa
// CLASES_POI en MapView.jsx, derivado de aquí para que no puedan discrepar
// (una clase filtrada ahí pero sin grupo aquí se quedaría sin ícono).
export const CLASES_CON_ICONO_POI = Object.keys(CLASE_A_ICONO_POI);

// ── Zonas arqueológicas, ruinas y monumentos ────────────────────────────────
//
// Capa aparte (`ciudad3d-historicos`, MapView.jsx), no otro grupo dentro de
// GRUPOS_POI de arriba: es una fuente vectorial DISTINTA (osm_calles.py,
// consulta `historic=*`, no `shop=*`/`amenity=*`) y una referencia de otra
// naturaleza — un agricultor no busca una zona arqueológica igual que busca
// la tienda más cercana. Mismo mecanismo de insignia (círculo + glifo
// horneados), solo dos categorías: no hace falta más para lo que hoy trae
// el dato (ver la nota en osm_calles.py sobre por qué se acotó a 5 valores
// de `historic`).
const GRUPOS_HISTORICOS = {
    ruinas: ['archaeological_site', 'ruins', 'castle', 'city_gate'],
    monumento: ['monument'],
};
export const GRUPOS_CON_ICONO_HISTORICO = ['ruinas', 'monumento'];
const ICONO_POR_GRUPO_HISTORICO = { ruinas: library, monumento: flag };
export const CLASE_A_ICONO_HISTORICO = Object.fromEntries(
    Object.entries(GRUPOS_HISTORICOS).flatMap(([grupo, clases]) =>
        clases.map((clase) => [clase, `historico-${grupo}`])
    )
);
export const CLASES_CON_ICONO_HISTORICO = Object.keys(CLASE_A_ICONO_HISTORICO);

// ── Infraestructura vertical ─────────────────────────────────────────────
//
// Torres de agua, silos, tanques de almacenamiento y torres de comunicación
// (Overture Maps — ver backend/scripts/infraestructura_overture.py). Otra
// fuente vectorial más ('ciudad3d-infraestructura'), mismo mecanismo de
// insignia. Silo y tanque de almacenamiento comparten grupo: los dos son
// "algo que guarda" en la silueta de un cilindro vertical, y separarlos en
// dos íconos no ayudaría a nadie a distinguirlos de un vistazo sobre el mapa.
const GRUPOS_INFRAESTRUCTURA = {
    agua: ['water_tower'],
    almacenamiento: ['silo', 'storage_tank'],
    antena: ['communication_tower'],
};
export const GRUPOS_CON_ICONO_INFRAESTRUCTURA = ['agua', 'almacenamiento', 'antena'];
const ICONO_POR_GRUPO_INFRAESTRUCTURA = { agua: water, almacenamiento: cube, antena: radio };
export const CLASE_A_ICONO_INFRAESTRUCTURA = Object.fromEntries(
    Object.entries(GRUPOS_INFRAESTRUCTURA).flatMap(([grupo, clases]) =>
        clases.map((clase) => [clase, `infraestructura-${grupo}`])
    )
);
export const CLASES_CON_ICONO_INFRAESTRUCTURA = Object.keys(CLASE_A_ICONO_INFRAESTRUCTURA);

function svgConEstilo(svgIonicon, atributosExtra) {
    const svg = decodeURIComponent(svgIonicon.replace(/^data:image\/svg\+xml;utf8,/, ''));
    // `width`/`height` explícitos, no solo `viewBox` — sin ellos
    // `createImageBitmap` (el camino de `map.loadImage`, que se probó y
    // descartó — ver registrarIconosPoi) falla con "source image could not
    // be decoded": a diferencia de un <img> en la página, no tiene un
    // tamaño "natural" de respaldo del que tirar.
    return svg.replace('<svg ', `<svg width="512" height="512" ${atributosExtra} `);
}

// Lado de la imagen rasterizada, en píxeles reales — no es el tamaño final
// en pantalla (eso lo decide 'icon-size' en MapView.jsx, como fracción de
// este lado). 128 para que quede nítido incluso ampliado en zoom/retina sin
// pesar de más.
const LADO_ICONO_PX = 128;
// El glifo ocupa el 58% del lado de la insignia — deja aire alrededor
// dentro del círculo (un glifo a bordo-a-bordo se ve apretado) sin quedar
// tan chico que se pierda contra el color de fondo.
const PROPORCION_GLIFO = 0.58;

// Construye y registra UNA insignia (círculo de `colorFondo`/borde
// `colorBorde` + glifo blanco de `grupo`) bajo el id `poi-<grupo>`.
// Compartida por `registrarIconosPoi` (registro anticipado, el camino
// rápido de siempre) y `manejarIconoPoiFaltante` (el respaldo que corrige
// la condición de carrera — ver el comentario grande más abajo).
//
// NO usa `map.loadImage()` (el camino "normal" de MapLibre para cargar una
// imagen por URL) — internamente decodifica vía `createImageBitmap`, que en
// Chromium NO soporta SVG como fuente (falla con "InvalidStateError: The
// source image could not be decoded", confirmado en vivo incluso con un SVG
// mínimo de una sola figura, nada que ver con la complejidad del ícono).
// En cambio, se dibuja el SVG en un `<canvas>` de verdad (`drawImage` SÍ
// rasteriza SVG sin problema — es un camino de decodificación distinto al
// de `createImageBitmap`) y se le pasan los píxeles ya listos a
// `map.addImage`, que los acepta directo sin volver a decodificar nada.
// ── Marcador SÍNCRONO mientras se dibuja ────────────────────────────────
//
// MapLibre espera que el manejador de 'styleimagemissing' añada la imagen EN
// ESE MISMO instante; si no, avisa `Image "poi-…" could not be loaded` y
// coloca el símbolo sin icono. Dibujar la insignia (SVG → lienzo) es
// asíncrono, así que el aviso salía siempre (visto en consola al abrir Mis
// Parcelas, con la fábrica de miniaturas). Se añade ya un cuadro transparente
// del MISMO tamaño y, al terminar, se sustituyen sus píxeles con `updateImage`
// (exige mismas dimensiones): el símbolo ya colocado pasa a verse con icono.
const MARCADOR = new Uint8Array(LADO_ICONO_PX * LADO_ICONO_PX * 4);

function construirIcono(map, grupo, colorFondo, colorBorde, prefijo = 'poi', iconoPorGrupo = ICONO_POR_GRUPO) {
    const id = `${prefijo}-${grupo}`;
    if (!map?.style || !map.hasImage || map.hasImage(id)) return;
    map.addImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data: MARCADOR });
    const uri = `data:image/svg+xml;utf8,${encodeURIComponent(
        svgConEstilo(iconoPorGrupo[grupo], 'fill="#ffffff"')
    )}`;
    const imagen = new Image();
    imagen.onload = () => {
        // ── El mapa pudo IRSE mientras la imagen cargaba ────────────────
        //
        // Entre pedir el SVG y tenerlo pasan milisegundos, y en ese hueco el
        // mapa puede haberse desmontado o haber perdido su contexto WebGL —
        // que es lo que ocurre al cambiar de pantalla o al quedarse sin
        // contextos—. Entonces `map.style` es `undefined` y `hasImage`
        // revienta con "can't access property getImage": el error salía seis
        // veces seguidas en el registro, justo detrás de cinco "WebGL
        // context was lost".
        //
        // Es el mismo caso que ya estaba resuelto en `iconosMecate.js`;
        // aquí faltaba.
        if (!map?.style || !map.hasImage) return;
        const lienzo = document.createElement('canvas');
        lienzo.width = LADO_ICONO_PX;
        lienzo.height = LADO_ICONO_PX;
        const ctx = lienzo.getContext('2d', { willReadFrequently: true }); // se lee con getImageData
        const centro = LADO_ICONO_PX / 2;

        // Círculo de fondo — mismo aspecto que tenía la capa 'circle' que
        // esto reemplaza (colorFondo relleno, colorBorde de borde).
        //
        // Aro a 8px (antes 3px): reportado "los íconos son muy pequeños" —
        // en el tamaño REAL en pantalla (14-30px, ver icon-size en
        // MapView.jsx) un aro de 3px sobre un raster de 128px queda en
        // menos de un pixel una vez escalado, prácticamente invisible — la
        // insignia se leía como un círculo plano sin borde definido. 8px
        // sigue siendo un aro fino a la escala del raster (128px) pero deja
        // 1-2px reales visibles ya en pantalla.
        ctx.beginPath();
        ctx.arc(centro, centro, centro - 4, 0, Math.PI * 2);
        ctx.fillStyle = colorFondo;
        ctx.fill();
        ctx.lineWidth = 8;
        ctx.strokeStyle = colorBorde;
        ctx.stroke();

        // Glifo blanco, centrado, más chico que el círculo (PROPORCION_GLIFO).
        const ladoGlifo = LADO_ICONO_PX * PROPORCION_GLIFO;
        const offset = (LADO_ICONO_PX - ladoGlifo) / 2;
        ctx.drawImage(imagen, offset, offset, ladoGlifo, ladoGlifo);

        const { data } = ctx.getImageData(0, 0, LADO_ICONO_PX, LADO_ICONO_PX);
        // Y otra vez aquí: entre la comprobación de arriba y esta línea se
        // dibuja el icono entero en un lienzo, y el contexto WebGL se puede
        // perder en ese rato. `addImage` sobre un mapa sin estilo lanza
        // igual que `hasImage`.
        if (!map?.style) return;
        // El estilo pudo rehacerse (y perder el marcador) mientras se dibujaba.
        if (map.hasImage(id)) map.updateImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data });
        else map.addImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data });
    };
    // Sin red, o el data URI de algún ícono resultó inválido: esa categoría
    // se queda sin insignia — no es motivo para que fallen las demás.
    imagen.onerror = () => {};
    imagen.src = uri;
}

/**
 * Registro ANTICIPADO de las 6 insignias — el camino rápido de siempre,
 * pensado para que ya estén listas antes de que haga falta pintar el primer
 * POI. Idempotente (`hasImage`), seguro llamar de nuevo en 'load' y en
 * 'webglcontextrestored'.
 *
 * NO basta por sí solo — ver `manejarIconoPoiFaltante` más abajo para la
 * condición de carrera real que este registro anticipado NO cubre.
 */
export function registrarIconosPoi(map, colorFondo, colorBorde) {
    Object.keys(ICONO_POR_GRUPO).forEach((grupo) => construirIcono(map, grupo, colorFondo, colorBorde));
}

/**
 * Respaldo contra una condición de carrera real, encontrada en vivo
 * (reportado: rótulos de texto aparecían siempre, pero la insignia de al
 * lado solo A VECES — inconsistente, sin patrón claro).
 *
 * `registrarIconosPoi` arriba dibuja cada insignia de forma ASÍNCRONA
 * (cargar el SVG, dibujarlo en un canvas) — mientras tanto, MapLibre ya
 * empezó a procesar en un worker los tiles visibles. Si el worker procesa
 * un tile ANTES de que `map.addImage` para su ícono haya corrido, MapLibre
 * NO reintenta solo más tarde — simplemente pinta ese POI sin ícono, para
 * siempre, hasta que ese tile en particular se vuelva a pedir de cero (zoom
 * fuera de su rango de caché, o el propio 'webglcontextrestored').
 *
 * El propio MapLibre expone el evento pensado exactamente para esto:
 * 'styleimagemissing' se dispara cuando un símbolo necesita una imagen que
 * todavía no existe, y SÍ reintenta el layout de ese símbolo en cuanto la
 * imagen aparece por esta vía — a diferencia de un `addImage` "a ciegas"
 * (el de arriba), que puede llegar tarde para tiles ya procesados.
 * Suscrita una sola vez en MapView.jsx (`map.on('styleimagemissing', ...)`).
 */
export function manejarIconoPoiFaltante(map, id, colorFondo, colorBorde) {
    const grupo = id.startsWith('poi-') ? id.slice(4) : null;
    if (grupo && ICONO_POR_GRUPO[grupo]) construirIcono(map, grupo, colorFondo, colorBorde);
}

/** Mismas dos funciones que arriba, para las 2 insignias de históricos —
 *  ver la nota junto a `GRUPOS_HISTORICOS`. */
export function registrarIconosHistoricos(map, colorFondo, colorBorde) {
    Object.keys(ICONO_POR_GRUPO_HISTORICO).forEach(
        (grupo) => construirIcono(map, grupo, colorFondo, colorBorde, 'historico', ICONO_POR_GRUPO_HISTORICO)
    );
}

export function manejarIconoHistoricoFaltante(map, id, colorFondo, colorBorde) {
    const grupo = id.startsWith('historico-') ? id.slice(10) : null;
    if (grupo && ICONO_POR_GRUPO_HISTORICO[grupo]) {
        construirIcono(map, grupo, colorFondo, colorBorde, 'historico', ICONO_POR_GRUPO_HISTORICO);
    }
}

/** Mismas dos funciones, para las 3 insignias de infraestructura — ver la
 *  nota junto a `GRUPOS_INFRAESTRUCTURA`. */
export function registrarIconosInfraestructura(map, colorFondo, colorBorde) {
    Object.keys(ICONO_POR_GRUPO_INFRAESTRUCTURA).forEach(
        (grupo) => construirIcono(map, grupo, colorFondo, colorBorde, 'infraestructura', ICONO_POR_GRUPO_INFRAESTRUCTURA)
    );
}

export function manejarIconoInfraestructuraFaltante(map, id, colorFondo, colorBorde) {
    const grupo = id.startsWith('infraestructura-') ? id.slice(16) : null;
    if (grupo && ICONO_POR_GRUPO_INFRAESTRUCTURA[grupo]) {
        construirIcono(map, grupo, colorFondo, colorBorde, 'infraestructura', ICONO_POR_GRUPO_INFRAESTRUCTURA);
    }
}
