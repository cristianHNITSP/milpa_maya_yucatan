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
    storefront, medkit, medical, school, business, restaurant, fastFood, cafe, flame, fish, beer,
    basket, cart, nutrition, bagHandle, hammer, pencil, phonePortrait, gift, leaf, paw, water, car,
    speedometer, cog, construct, cut, shirt, cash, barbell, bed, musicalNotes, bus, shield,
    library, flag, cube, radio,
} from 'ionicons/icons';

// Cruz latina: ionicons no trae un glifo de templo, y "asociaciones
// religiosas" son 3 000 negocios del DENUE (iglesias y capillas de cada
// pueblo), una de las referencias más usadas para orientarse en Yucatán.
const CRUZ = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'><path d='M222 40h68v92h92v64h-92v276h-68V196h-92v-64h92z'/></svg>";

// ── Giros y familias ─────────────────────────────────────────────────────
//
// Reportado: "los íconos se ven muy mal y no combinan con la app… anexa
// más por contexto". Antes: seis grupos, todos con el MISMO círculo
// terracota, así que una tortillería, una veterinaria y un taller eran el
// mismo punto. Ahora cada GIRO tiene su glifo y cada FAMILIA su color
// (tokens --map-poi-*, variables.css), como leen los mapas de verdad: el
// color dice "comida / salud / campo" de lejos, el glifo precisa de cerca.
//
// Los ids de giro son los MISMOS que backend/app/gis/denue.py::GIROS_DENUE
// (el giro viaja en las teselas de negocios) y los que usan las clases de
// OpenStreetMap de abajo.
export const FAMILIAS_POI = ['comida', 'tienda', 'salud', 'agro', 'auto', 'servicios', 'gobierno', 'educacion', 'transporte'];

const GIROS = {
    comida: ['comida', restaurant],
    antojitos: ['comida', fastFood],
    cafe: ['comida', cafe],
    tortilleria: ['comida', flame],
    mariscos: ['comida', fish],
    bar: ['comida', beer],
    abarrotes: ['tienda', basket],
    super: ['tienda', cart],
    frutas: ['tienda', nutrition],
    ropa: ['tienda', bagHandle],
    ferreteria: ['tienda', hammer],
    papeleria: ['tienda', pencil],
    electronica: ['tienda', phonePortrait],
    artesanias: ['tienda', gift],
    tienda: ['tienda', storefront],
    farmacia: ['salud', medkit],
    consultorio: ['salud', medical],
    agropecuario: ['agro', leaf],
    veterinaria: ['agro', paw],
    pesca: ['agro', fish],
    agua: ['agro', water],
    gasolinera: ['auto', speedometer],
    taller: ['auto', construct],
    lavado: ['auto', car],
    refacciones: ['auto', cog],
    belleza: ['servicios', cut],
    lavanderia: ['servicios', shirt],
    banco: ['servicios', cash],
    gimnasio: ['servicios', barbell],
    hotel: ['servicios', bed],
    fiestas: ['servicios', musicalNotes],
    servicios: ['servicios', business],
    iglesia: ['gobierno', CRUZ],
    gobierno: ['gobierno', business],
    policia: ['gobierno', shield],
    escuela: ['educacion', school],
    transporte: ['transporte', bus],
};
export const GIROS_POI = Object.keys(GIROS);
export const FAMILIA_DE_GIRO = Object.fromEntries(Object.entries(GIROS).map(([g, [f]]) => [g, f]));

// Grupo del DENUE (`categoria`, gis/denue.py::_grupo_icono) → giro de
// respaldo, para negocios sin giro y para teselas generadas antes de que
// existiera el campo.
export const GIRO_POR_CATEGORIA = {
    tienda: 'tienda', salud: 'consultorio', educacion: 'escuela',
    servicios: 'servicios', comida: 'comida', transporte: 'transporte',
};
export const GRUPOS_CON_ICONO = Object.keys(GIRO_POR_CATEGORIA);

// Clase de OpenMapTiles (capa 'ciudad3d-poi-*') → giro.
const GIRO_POR_CLASE_OSM = {
    shop: 'tienda', supermarket: 'super', marketplace: 'super', convenience: 'abarrotes', grocery: 'abarrotes',
    bakery: 'cafe', pharmacy: 'farmacia', hospital: 'consultorio', clinic: 'consultorio', doctors: 'consultorio',
    school: 'escuela', kindergarten: 'escuela', college: 'escuela', university: 'escuela',
    place_of_worship: 'iglesia', town_hall: 'gobierno', police: 'policia', post: 'servicios', bank: 'banco',
    fuel: 'gasolinera', restaurant: 'comida', fast_food: 'antojitos', cafe: 'cafe', bus: 'transporte',
};

// clase OpenMapTiles → id de imagen registrada en el mapa ('poi-farmacia'...).
export const CLASE_A_ICONO_POI = Object.fromEntries(
    Object.entries(GIRO_POR_CLASE_OSM).map(([clase, giro]) => [clase, `poi-${giro}`]),
);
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
// El glifo ocupa el 46% del lado de la insignia (≈60 % de su cuerpo de color) — deja aire alrededor
// dentro del círculo (un glifo a bordo-a-bordo se ve apretado) sin quedar
// tan chico que se pierda contra el color de fondo.
const PROPORCION_GLIFO = 0.46;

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

function construirIcono(map, id, glifo, colorFondo, colorBorde, colorSombra) {
    if (!map?.style || !map.hasImage || map.hasImage(id)) return;
    map.addImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data: MARCADOR });
    const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svgConEstilo(glifo, 'fill="#ffffff"'))}`;
    const imagen = new Image();
    imagen.onload = () => {
        // ── El mapa pudo IRSE mientras la imagen cargaba ────────────────
        //
        // Entre pedir el SVG y tenerlo pasan milisegundos, y en ese hueco el
        // mapa puede haberse desmontado o haber perdido su contexto WebGL.
        // Entonces `map.style` es `undefined` y `hasImage` revienta con
        // "can't access property getImage" (salía seis veces seguidas en el
        // registro, detrás de cinco "WebGL context was lost").
        if (!map?.style || !map.hasImage) return;
        const lienzo = document.createElement('canvas');
        lienzo.width = LADO_ICONO_PX;
        lienzo.height = LADO_ICONO_PX;
        const ctx = lienzo.getContext('2d', { willReadFrequently: true }); // se lee con getImageData
        const c = LADO_ICONO_PX / 2;
        const rAro = c - 10;
        const rCuerpo = rAro - 7;

        // ── La insignia ──────────────────────────────────────────────────
        //
        // Antes: disco plano terracota con un aro, igual para todo. Se leía
        // como "punto rojo", no como pieza de la app. Ahora, como las
        // tarjetas y chips del resto de la interfaz: una pieza con cuerpo.
        //   · sombra corta y difusa debajo: la despega del mapa sin halo;
        //   · aro claro (el color de las calles): se lee sobre selva oscura
        //     y sobre techo claro por igual;
        //   · cuerpo del color de la FAMILIA con un brillo muy leve arriba:
        //     volumen sin degradado chillón;
        //   · glifo blanco al 52 %, con aire alrededor.
        ctx.save();
        ctx.filter = 'blur(3px)'; // sin soporte (Safari viejo) queda sombra dura: aceptable
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = colorSombra;
        ctx.beginPath();
        ctx.arc(c, c + 4, rAro, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(c, c, rAro, 0, Math.PI * 2);
        ctx.fillStyle = colorBorde;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(c, c, rCuerpo, 0, Math.PI * 2);
        ctx.fillStyle = colorFondo;
        ctx.fill();
        const brillo = ctx.createLinearGradient(0, c - rCuerpo, 0, c + rCuerpo);
        brillo.addColorStop(0, 'rgba(255,255,255,0.22)');
        brillo.addColorStop(0.55, 'rgba(255,255,255,0)');
        brillo.addColorStop(1, 'rgba(0,0,0,0.12)');
        ctx.fillStyle = brillo;
        ctx.fill();

        const ladoGlifo = LADO_ICONO_PX * PROPORCION_GLIFO;
        const offset = (LADO_ICONO_PX - ladoGlifo) / 2;
        ctx.drawImage(imagen, offset, offset, ladoGlifo, ladoGlifo);

        const { data } = ctx.getImageData(0, 0, LADO_ICONO_PX, LADO_ICONO_PX);
        // Y otra vez aquí: el contexto WebGL se puede perder mientras se
        // dibuja; `addImage` sobre un mapa sin estilo lanza igual.
        if (!map?.style) return;
        // El estilo pudo rehacerse (y perder el marcador) mientras se dibujaba.
        if (map.hasImage(id)) map.updateImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data });
        else map.addImage(id, { width: LADO_ICONO_PX, height: LADO_ICONO_PX, data });
    };
    // Sin red, o el data URI de algún ícono resultó inválido: esa insignia
    // se queda vacía — no es motivo para que fallen las demás.
    imagen.onerror = () => {};
    imagen.src = uri;
}

/**
 * Registro ANTICIPADO de las insignias de negocios (una por giro), para que
 * estén listas antes del primer POI. Idempotente (`hasImage`), seguro llamar
 * de nuevo en 'load' y en 'webglcontextrestored'.
 *
 * `paleta` = { familias: { comida: color, … }, borde, sombra } — tokens del
 * tema que solo MapView sabe leer (--map-poi-*, --map-ciudad-calle,
 * --map-shade).
 *
 * NO basta por sí solo — ver `manejarIconoPoiFaltante`.
 */
export function registrarIconosPoi(map, paleta) {
    GIROS_POI.forEach((giro) => construirIconoPoi(map, giro, paleta));
}

function construirIconoPoi(map, giro, paleta) {
    const [familia, glifo] = GIROS[giro];
    construirIcono(map, `poi-${giro}`, glifo, paleta.familias[familia], paleta.borde, paleta.sombra);
}

/**
 * Respaldo contra una condición de carrera real, encontrada en vivo
 * (rótulos siempre, insignias solo A VECES). `registrarIconosPoi` dibuja
 * cada insignia de forma ASÍNCRONA; si el worker de MapLibre maqueta una
 * tesela antes, ese POI queda sin ícono para siempre. 'styleimagemissing'
 * es el evento pensado para esto: MapLibre SÍ reintenta el símbolo cuando la
 * imagen llega por aquí. Suscrita una vez en MapView.jsx.
 */
export function manejarIconoPoiFaltante(map, id, paleta) {
    const giro = id.startsWith('poi-') ? id.slice(4) : null;
    if (giro && GIROS[giro]) construirIconoPoi(map, giro, paleta);
}

/** Mismas dos funciones, para las 2 insignias de históricos — ver la nota
 *  junto a `GRUPOS_HISTORICOS`. */
export function registrarIconosHistoricos(map, colorFondo, colorBorde, colorSombra = colorFondo) {
    Object.keys(ICONO_POR_GRUPO_HISTORICO).forEach((grupo) => construirIcono(
        map, `historico-${grupo}`, ICONO_POR_GRUPO_HISTORICO[grupo], colorFondo, colorBorde, colorSombra));
}

export function manejarIconoHistoricoFaltante(map, id, colorFondo, colorBorde, colorSombra = colorFondo) {
    const grupo = id.startsWith('historico-') ? id.slice(10) : null;
    if (grupo && ICONO_POR_GRUPO_HISTORICO[grupo]) {
        construirIcono(map, id, ICONO_POR_GRUPO_HISTORICO[grupo], colorFondo, colorBorde, colorSombra);
    }
}

/** Mismas dos funciones, para las 3 insignias de infraestructura — ver la
 *  nota junto a `GRUPOS_INFRAESTRUCTURA`. */
export function registrarIconosInfraestructura(map, colorFondo, colorBorde, colorSombra = colorFondo) {
    Object.keys(ICONO_POR_GRUPO_INFRAESTRUCTURA).forEach((grupo) => construirIcono(
        map, `infraestructura-${grupo}`, ICONO_POR_GRUPO_INFRAESTRUCTURA[grupo], colorFondo, colorBorde, colorSombra));
}

export function manejarIconoInfraestructuraFaltante(map, id, colorFondo, colorBorde, colorSombra = colorFondo) {
    const grupo = id.startsWith('infraestructura-') ? id.slice(16) : null;
    if (grupo && ICONO_POR_GRUPO_INFRAESTRUCTURA[grupo]) {
        construirIcono(map, id, ICONO_POR_GRUPO_INFRAESTRUCTURA[grupo], colorFondo, colorBorde, colorSombra);
    }
}
