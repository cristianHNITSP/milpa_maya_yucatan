// Altura de dosel (vegetación) — Global Canopy Height Map, ETH Zurich 2020,
// 10m. NO es terreno: 0 = sin copa de árbol (milpa, potrero, urbano, agua),
// >0 = metros de altura de vegetación. Ver backend/scripts/dosel_canopy.py.
//
// Dos usos, un mismo archivo fuente (31_dosel.pmtiles):
//   1. Capa de color: protocolo `dosel-color://` que pinta la SUPERFICIE de
//      copa ya iluminada (ver abajo) — no un tinte plano.
//   2. Consulta puntual: alturaDoselEn(lng, lat) para el chip de lectura al
//      tocar el mapa — MapLibre no deja consultar un raster-dem que no sea
//      el `terrain` activo, así que se lee el pixel directo del PMTiles.
//
// La forma de la copa (relieve + facetas) vive en utils/doselSuperficie.js,
// compartida con utils/relieveVegetacion.js — ver ahí por qué tiene que ser
// exactamente la misma para los dos.
import maplibregl from 'maplibre-gl';
import { registrarSolicitud, registrarResuelto, registrarFallido } from './progresoCarga';
import { avisarCapaCaida } from './avisoCapaCaida';
import {
    doselPM, decodeAltura, SIN_DATO, metrosPorPixel, teselaDosel, usarDoselLocal,
} from './doselSuperficie';
import { onPmtilesLocal } from './relieveProtocol';
// La superficie procesada SÍ va por la vía compartida (arbolesWorkerPool.js,
// enrutado estable por tesela) — no directo a doselSuperficie.js, para
// compartir caché con relieveVegetacion.js y los árboles. `doselPM` de
// arriba es aparte: una consulta puntual pixel-a-pixel (alturaDoselEn, más
// abajo), no la superficie procesada completa, y no tiene el mismo problema
// de duplicado porque nadie más la pide.
import { superficieDoselCompartida } from './arbolesWorkerPool';

// El hilo principal también tiene su copia de doselSuperficie.js (la consulta
// puntual de abajo): se entera de los archivos descargados igual que los
// workers, para que el chip de altura funcione sin conexión.
onPmtilesLocal((clave, archivo) => {
    if (clave === 'estado/dosel' || clave.startsWith('dosel/')) usarDoselLocal(clave, archivo);
});

// Re-exportados por comodidad: este es el módulo "público" del dosel, quien
// lo consume no tiene por qué saber que la superficie vive en otro archivo.
export { doselPM, decodeAltura, SIN_DATO };

// ── Capa de color ────────────────────────────────────────────────────────
// Los cortes (2m, 8m, 20m) separan milpa/acahual bajo de selva mediana y
// selva alta — categorías reales de la vegetación yucateca, no una escala
// arbitraria. Dos paletas, preferencia del usuario (ver utils/doselEstilo.js):
// 'natural' en tonos oliva/tierra (como se ve selva baja caducifolia real en
// foto aérea) y 'clasico' en verdes saturados (se lee más rápido de un
// vistazo, a costa de tapar más la foto).
//
// El ALPHA ya no es fijo por categoría: se calcula aparte, según cuánto
// levanta el terreno ese pixel (ver opacidadPorAltura).
function colorNatural(m) {
    if (m < 2) return [196, 178, 118];
    if (m < 8) return [138, 146, 84];
    if (m < 20) return [92, 110, 62];
    return [58, 78, 46];
}
function colorClasico(m) {
    if (m < 2) return [255, 241, 118];
    if (m < 8) return [156, 204, 101];
    if (m < 20) return [67, 160, 71];
    return [27, 94, 32];
}
const PALETAS_DOSEL = { natural: colorNatural, clasico: colorClasico };

// Cuanto más alto el bulto, MÁS opaco el color propio. No es un capricho
// estético: la imagen satelital es CENITAL, así que sobre una cara vertical
// del relieve se estira y deja de ser información real — se convierte en un
// manchón gris borroso (exactamente por lo que los bultos se veían como
// "montañas grises" y no como árboles). Donde el relieve levanta mucho,
// conviene taparla con nuestro verde; donde no levanta nada (suelo llano),
// la foto es fiel y se deja ver casi entera.
function opacidadPorAltura(m, maxAlpha) {
    if (m <= 0.5) return 0;
    const t = Math.min(1, m / 14); // 14m ≈ selva mediana alta: de ahí en adelante, opacidad tope
    return Math.round((0.35 + 0.65 * t) * maxAlpha);
}
// Opacidad máxima del tinte, por paleta. La diferencia entre las dos NO es
// cosmética, es lo que cada una promete al usuario (ver ESTILOS_DOSEL en
// doselEstilo.js):
//
//   · 'natural'  "deja ver el grano de la foto satelital real, con un tinte
//                 sutil por altura" → tiene que ser TRANSPARENTE de verdad.
//                 Estaba en 230/255, o sea 90% opaco: el tinte sustituía la
//                 foto en vez de teñirla, y con la capa encendida el mapa
//                 perdía la textura y el sombreado de la imagen y se veía
//                 plano y sin vida (reportado con capturas: la misma vista se
//                 veía bien con la capa apagada). 120/255 deja pasar la mitad
//                 de la foto, que es lo que la hace "natural".
//   · 'clasico'  "colores planos y saturados por altura, más fáciles de leer
//                 de un vistazo" → aquí SÍ debe tapar: es un mapa temático,
//                 no una foto teñida. Se queda opaco.
const ALPHA_TOPE = { natural: 120, clasico: 245 };

// Radio (en píxeles) que se DILATA la máscara de opacidad respecto a la
// copa real. Sin esto, el borde del bulto —donde la altura baja a 0— queda
// casi transparente, y como la textura se drapea CENITALMENTE, ese píxel
// del borde es justo el que se estira por toda la cara vertical: la pared
// del árbol terminaba heredando el gris borroso de la foto satelital en
// vez de verde (exactamente el "parece montaña gris" reportado). Dilatando,
// el borde ya llega verde y lo que se embarra por la pared es verde.
//
// De paso, esta dilatación hace las veces del VUELO de la copa, que un
// campo de alturas no puede representar: la sombra del árbol se extiende un
// poco más allá de donde el relieve sube, como pasa de verdad.
const DILATACION_ALPHA = 2;

// Dirección de la luz, en el MISMO criterio que usa el hillshade del terreno
// (MapView.jsx: 'hillshade-illumination-anchor': 'map', o sea anclada al
// norte geográfico y no a la cámara). Si la copa se iluminara desde otro
// lado que el terreno, el ojo lo nota enseguida: las sombras del suelo y las
// de los árboles apuntarían distinto.
const LUZ = (() => {
    const v = [-0.55, -0.55, 0.63];
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
})();

// Para la leyenda (components/LeyendaVegetacion.jsx): una altura
// representativa de cada categoría (no el corte exacto, un valor QUE CAIGA
// dentro de él) más su etiqueta — así la leyenda pinta el mismo color que
// realmente usa el mapa, sin duplicar los cortes a mano en otro archivo.
export const CATEGORIAS_DOSEL = [
    { alturaEjemplo: 1, label: 'Acahual / milpa en descanso' },
    { alturaEjemplo: 5, label: 'Vegetación baja/mediana' },
    { alturaEjemplo: 14, label: 'Selva mediana' },
    { alturaEjemplo: 25, label: 'Selva alta' },
];

// Verde representativo de la foto satelital de Yucatán. La muestra de la
// leyenda se compone SOBRE este color, no sobre el fondo de la tarjeta.
const VERDE_FOTO = [78, 92, 58];

/**
 * Color de la muestra de la leyenda (components/LeyendaVegetacion.jsx), ya
 * compuesto y OPACO.
 *
 * Antes devolvía el `rgba()` crudo con el alfa del mapa, y la muestra se
 * pintaba sobre el blanco de la tarjeta. Mientras el tinte era casi opaco
 * (alfa 230) daba igual; al bajarlo a 120 para que se viera la foto, las
 * muestras se volvieron casi blancas e ilegibles — la leyenda dejó de
 * distinguir "selva alta" de "acahual".
 *
 * Componiendo sobre el verde de la foto se arreglan las dos cosas a la vez:
 * la muestra vuelve a ser legible Y muestra el color TAL COMO SE VE en el
 * mapa, que es lo que una leyenda debe decir. Un swatch a plena saturación
 * habría sido legible pero mentiroso.
 */
export function colorDoselCss(estilo, alturaEjemplo) {
    const [r, g, b] = (PALETAS_DOSEL[estilo] ?? colorNatural)(alturaEjemplo);
    const a = opacidadPorAltura(alturaEjemplo, ALPHA_TOPE[estilo] ?? ALPHA_TOPE.natural) / 255;
    const mezcla = (c, fondo) => Math.round(c * a + fondo * (1 - a));
    return `rgb(${mezcla(r, VERDE_FOTO[0])}, ${mezcla(g, VERDE_FOTO[1])}, ${mezcla(b, VERDE_FOTO[2])})`;
}

async function pngTransparente() {
    // NO devolver { data: null }: para una fuente 'raster' (no vectorial)
    // MapLibre espera bytes de imagen reales o un error lanzado — con null,
    // ese tile se quedaba "pendiente" para siempre en el tracking interno de
    // la fuente, así que isSourceLoaded('dosel') nunca pasaba a true y el
    // mapa jamás llegaba a 'load'/'idle' (el loading se quedaba pegado en
    // 100% sin explicación aparente). Un PNG transparente es equivalente
    // visualmente a "sin dato" pero sí es una respuesta que MapLibre cierra.
    const vacio = new OffscreenCanvas(256, 256);
    vacio.getContext('2d'); // convertToBlob exige un contexto ya pedido, aunque no se dibuje nada
    return (await vacio.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

let registradoColor = false;
export function registrarProtocoloDoselColor() {
    if (registradoColor) return;
    registradoColor = true;
    maplibregl.addProtocol('dosel-color', async (params) => {
        // El estilo va EN LA URL (no se lee de una preferencia global aparte
        // dentro del protocolo) para que cambiarlo cuente como una fuente
        // distinta a ojos de MapLibre — así vuelve a pedir tiles en vez de
        // quedarse con los ya cacheados de la paleta anterior. Ver
        // utils/doselEstilo.js y el efecto de swap en MapView.jsx.
        const m = params.url.match(/dosel-color:\/\/(natural|clasico)\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de dosel-color inválida: ${params.url}`);
        const estilo = m[1];
        const colorPorAltura = PALETAS_DOSEL[estilo];
        const alphaTope = ALPHA_TOPE[estilo];
        const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];

        registrarSolicitud();
        let bytes = 0;
        try {
            // MISMA superficie que usa el terreno 3D — es lo que permite
            // iluminar exactamente las caras que de verdad existen en la
            // geometría. Por la vía compartida (ver el import de arriba):
            // si el terreno o los árboles ya pidieron esta tesela, se sirve
            // de esa misma caché en vez de bajarla otra vez.
            //
            // Un dosel roto (404) cae en la MISMA rama que "no hay dato de
            // dosel aquí" — transparente, sin tinte — en vez de tumbar la
            // tesela entera con un rechazo sin atrapar. El aviso/contador de
            // fallo se dispara aquí mismo (no en el catch general de abajo,
            // que ahora nunca lo vería) para no perder esa señal.
            const sup = await superficieDoselCompartida(z, x, y).catch(() => {
                registrarFallido();
                avisarCapaCaida('31_dosel.pmtiles');
                return null;
            });
            if (!sup) {
                const data = await pngTransparente();
                bytes = data.byteLength;
                return { data };
            }

            const { alturas, ancho, alto } = sup;
            const mpp = metrosPorPixel(z, y, ancho);
            // Altura DILATADA (máximo del vecindario) solo para decidir
            // opacidad y tono — ver DILATACION_ALPHA. El relieve y la sombra
            // siguen usando la altura real, sin dilatar: dilatar la geometría
            // engordaría los bultos, aquí solo queremos que el color llegue
            // hasta el borde.
            const dilatada = new Float32Array(alturas.length);
            for (let py = 0; py < alto; py++) {
                for (let px = 0; px < ancho; px++) {
                    let mx = 0;
                    for (let dy = -DILATACION_ALPHA; dy <= DILATACION_ALPHA; dy++) {
                        const yy = py + dy;
                        if (yy < 0 || yy >= alto) continue;
                        for (let dx = -DILATACION_ALPHA; dx <= DILATACION_ALPHA; dx++) {
                            const xx = px + dx;
                            if (xx < 0 || xx >= ancho) continue;
                            const v = alturas[yy * ancho + xx];
                            if (v > mx) mx = v;
                        }
                    }
                    dilatada[py * ancho + px] = mx;
                }
            }

            const out = new OffscreenCanvas(ancho, alto);
            const ctx = out.getContext('2d');
            const img = ctx.createImageData(ancho, alto);
            const d = img.data;

            for (let py = 0; py < alto; py++) {
                for (let px = 0; px < ancho; px++) {
                    const p = py * ancho + px;
                    const i = p * 4;
                    const h = dilatada[p];
                    const a = opacidadPorAltura(h, alphaTope);
                    if (a === 0) { d[i + 3] = 0; continue; }

                    // Pendiente local de la COPA (no del terreno): diferencia
                    // de altura con los vecinos, en metros reales. De aquí
                    // sale la normal de cada faceta, y de la normal la
                    // sombra — esto es lo que convierte un bulto plano de
                    // color en algo que se lee como volumen.
                    const xI = px > 0 ? p - 1 : p;
                    const xD = px < ancho - 1 ? p + 1 : p;
                    const yA = py > 0 ? p - ancho : p;
                    const yB = py < alto - 1 ? p + ancho : p;
                    const dzdx = (alturas[xD] - alturas[xI]) / (2 * mpp);
                    const dzdy = (alturas[yB] - alturas[yA]) / (2 * mpp);

                    // Normal de la superficie = (-dz/dx, -dz/dy, 1) normalizada.
                    const nlen = Math.hypot(dzdx, dzdy, 1);
                    const lambert = (-dzdx * LUZ[0] - dzdy * LUZ[1] + LUZ[2]) / nlen;
                    // Direccional fuerte para que una cara se distinga de la
                    // vecina (con ambiente alta todo salía del mismo tono y
                    // volvía a parecer superficie lisa), pero con un piso
                    // GENEROSO (0.5): las caras verticales de los bultos son
                    // casi todo lo que se ve en una vista oblicua, y con un
                    // piso bajo se iban a un verde casi negro que de lejos
                    // vuelve a leerse como roca gris. 0.5 vs ~1.07 en la cara
                    // superior deja el doble de brillo entre cara y cara:
                    // volumen claro, sin perder el color de la vegetación.
                    const factor = Math.max(0.5, Math.min(1.45, 0.5 + 0.9 * lambert));

                    const [r, g, b] = colorPorAltura(h);
                    d[i] = Math.min(255, r * factor);
                    d[i + 1] = Math.min(255, g * factor);
                    d[i + 2] = Math.min(255, b * factor);
                    d[i + 3] = a;
                }
            }

            ctx.putImageData(img, 0, 0);
            const data = await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer();
            bytes = data.byteLength;
            return { data };
        } catch (err) {
            registrarFallido();
            avisarCapaCaida('31_dosel.pmtiles');
            throw err;
        } finally {
            registrarResuelto(bytes);
        }
    });
}

export const doselColorTiles = (estilo) => [`dosel-color://${estilo}/{z}/{x}/{y}`];

// ── Consulta puntual ─────────────────────────────────────────────────────
// Mismo zoom que el maxzoom real del archivo (ver dosel_canopy.py, --zoom
// 6..13): más detalle no existe, pedirlo solo desperdicia ancho de banda.
// Lee el dato CRUDO a propósito (no la superficie con relieve/facetas): el
// chip debe informar la altura real medida, no la versión estilizada.
const ZOOM_CONSULTA = 13;

function lngLatATile(lng, lat, z) {
    const n = 2 ** z;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return [x, y];
}

export async function alturaDoselEn(lng, lat) {
    const [x, y] = lngLatATile(lng, lat, ZOOM_CONSULTA);
    const tile = await teselaDosel(ZOOM_CONSULTA, x, y);
    if (!tile || typeof tile === 'symbol') return null;

    const bitmap = await createImageBitmap(new Blob([tile.data]));
    const lienzo = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = lienzo.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);

    const n = 2 ** ZOOM_CONSULTA;
    const fx = ((lng + 180) / 360) * n - x;
    const latRad = (lat * Math.PI) / 180;
    const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n - y;
    const px = Math.min(bitmap.width - 1, Math.floor(fx * bitmap.width));
    const py = Math.min(bitmap.height - 1, Math.floor(fy * bitmap.height));

    const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
    const altura = decodeAltura(r, g, b);
    // SIN_DATO (255) no es una altura real, es el relleno del dataset (mar,
    // o zonas que el modelo de origen no clasificó). null → CoordinateChips
    // muestra "Sin dato", no "255.0 m dosel".
    return altura >= SIN_DATO ? null : altura;
}
