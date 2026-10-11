// La foto de satélite: la MEJOR resolución que haya en cada sitio, y guardada
// en el dispositivo para verse sin conexión.
//
// ── Resolución ──────────────────────────────────────────────────────────
//
// Esri (World Imagery, sin llave) tiene nivel 19 en buena parte de Yucatán
// —Mérida, Sierra Papacal: se ven las copas una por una— y solo 18 en el
// campo abierto. Donde no tiene, en vez de un error sirve un mosaico de
// relleno con "Map data not yet available" quemado, y por eso la fuente
// estaba TOPADA en 18 para todo el estado: medio estado se veía estirado
// sin necesidad (reportado: "¿puedes aumentar la resolución?").
//
// Dónde hay foto lo dice el `tilemap` de Esri: un bloque de 32×32 teselas en
// una petición (se guarda). OJO, no basta con `blankTile=false`: su 404 llega
// SIN cabecera CORS y el navegador lo ve como un fallo de red, igual que
// estar sin señal (medido: la zona rural salía en blanco). Donde no hay, se
// recorta y amplía la tesela del nivel de arriba (la misma cuenta que haría MapLibre al pasarse del zoom
// máximo, pero tesela por tesela: cada sitio con lo más fino que exista).
// Clarity (la otra variante de Esri) se midió y no tiene más detalle aquí.
//
// ── Sin conexión ────────────────────────────────────────────────────────
//
// Iba directo a la red: sin señal, el mapa base no cargaba nada (reportado:
// "si no hay conexión esa parte no carga del todo"). Ahora cada tesela se
// guarda en IndexedDB y se sirve desde ahí la próxima vez, con o sin red.
// Sin red y sin esa tesela, se amplía la de algún nivel de arriba que sí
// esté guardada: algo borroso es mejor que un hueco. También se guarda que
// "aquí no hay nivel 19", para no volver a preguntarlo en cada visita.
import maplibregl from 'maplibre-gl';
import { createStore, entries, get, set, setMany, delMany } from 'idb-keyval';
import { ENTORNO } from './entorno';
import { perfEvento } from './perfLog';

export const ZOOM_MAX_SATELITE = 19;
// Hasta cuántos niveles se sube buscando una tesela que ampliar. Seis
// niveles es una tesela de 4 px estirada a 256: más allá no dice nada.
const SUBIDA_MAX = 6;
// ponytail: tope fijo por número de teselas (~20 KB cada una → ~120 MB);
// escalarlo con `capacidadDispositivo` si un teléfono se queda sin espacio.
const TOPE_TESELAS = 6000;
// "Aquí no hay nivel 19" caduca: Esri añade fotos con el tiempo.
const CADUCA_FALTA_MS = 30 * 24 * 3600 * 1000;

// Clave 'z/x/y' → Blob (la foto) o número (cuándo se supo que no hay); y
// 'mapa/z/x/y' → { t, datos } (qué teselas de ese bloque tienen foto).
const teselas = createStore('simdes-satelite', 'teselas');
// Último uso de cada clave, aparte: para podar sin leer las fotos.
const usos = createStore('simdes-satelite-usos', 'usos');

// ── Último uso, en lote ─────────────────────────────────────────────────
// Escribir en cada lectura sería una transacción por tesela al arrastrar el
// mapa. Se juntan y se escriben de una vez.
const pendientes = new Map();
let vaciado = null;
let escritas = 0;
function tocar(clave) {
    pendientes.set(clave, Date.now());
    vaciado ??= setTimeout(() => {
        vaciado = null;
        const lote = [...pendientes];
        pendientes.clear();
        setMany(lote, usos).catch(() => {});
    }, 2000);
}

async function podar() {
    const todos = await entries(usos);
    if (todos.length <= TOPE_TESELAS) return;
    todos.sort((a, b) => a[1] - b[1]);
    const fuera = todos.slice(0, todos.length - TOPE_TESELAS * 0.9).map(([k]) => k);
    await delMany(fuera, teselas);
    await delMany(fuera, usos);
}

function guardar(clave, valor) {
    set(clave, valor, teselas).catch(() => {});
    tocar(clave);
    if (++escritas % 200 === 0) podar().catch(() => {});
}

class SinRed extends Error {}

// ── Dónde tiene foto Esri ───────────────────────────────────────────────
// Por debajo de 17 hay foto en todo el estado: no se pregunta.
const ZOOM_CON_MAPA = 17;
const BLOQUE = 32;
const mapas = new Map();
/** true/false si Esri tiene la tesela; `undefined` si no se pudo saber. */
async function hayFoto(z, x, y, soloDisco) {
    if (z < ZOOM_CON_MAPA) return true;
    const bx = x - (x % BLOQUE);
    const by = y - (y % BLOQUE);
    const clave = `mapa/${z}/${bx}/${by}`;
    let mapa = mapas.get(clave);
    if (!mapa) {
        mapa = (async () => {
            const guardado = await get(clave, teselas).catch(() => undefined);
            if (guardado?.datos && Date.now() - guardado.t < CADUCA_FALTA_MS) { tocar(clave); return guardado.datos; }
            if (soloDisco || navigator.onLine === false) return null;
            try {
                // SIN la señal de la tesela que la pidió primero: el mapa
                // es de todo el bloque y lo esperan otras. Con ella, el zoom
                // rápido (que cancela teselas a montones) cancelaba también
                // el mapa, y sin mapa una tesela que no existe parecía falta
                // de red: se quedaba en blanco (reportado, medido: 29 de 33).
                const r = await fetch(`${ENTORNO.TESELAS_SATELITE.replace(/\/tile$/, '')}/tilemap/${z}/${by}/${bx}/${BLOQUE}/${BLOQUE}`);
                const j = r.ok ? await r.json() : null;
                if (!Array.isArray(j?.data) || j.data.length !== BLOQUE * BLOQUE) return null;
                const datos = Uint8Array.from(j.data);
                guardar(clave, { t: Date.now(), datos });
                return datos;
            } catch { return null; }
        })();
        mapas.set(clave, mapa);
        // Lo que no se pudo saber se vuelve a preguntar la próxima vez.
        mapa.then((d) => { if (!d) mapas.delete(clave); });
    }
    const datos = await mapa;
    return datos ? Boolean(datos[(y - by) * BLOQUE + (x - bx)]) : undefined;
}

/** La foto de z/x/y: Blob, `null` si Esri no tiene ese nivel ahí, o lanza
 *  `SinRed` si hay que ir a la red y no se puede (o `soloDisco`). */
async function foto(z, x, y, signal, soloDisco) {
    const clave = `${z}/${x}/${y}`;
    const guardada = await get(clave, teselas).catch(() => undefined);
    if (guardada instanceof Blob) { tocar(clave); return guardada; }
    if (typeof guardada === 'number' && Date.now() - guardada < CADUCA_FALTA_MS) return null;
    if (soloDisco || navigator.onLine === false) throw new SinRed();
    if (await hayFoto(z, x, y, soloDisco) === false) return null;
    let r;
    try {
        r = await fetch(`${ENTORNO.TESELAS_SATELITE}/${z}/${y}/${x}?blankTile=false`, { signal });
    } catch (err) {
        if (err?.name === 'AbortError') throw err;
        throw new SinRed();
    }
    if (r.status === 404) { guardar(clave, Date.now()); return null; }
    if (!r.ok) throw new SinRed();
    const blob = await r.blob();
    guardar(clave, blob);
    return blob;
}

// El cuadro de la tesela (x, y) dentro de su antecesor `d` niveles arriba,
// ampliado a 256 y devuelto como BYTES JPEG, igual que una tesela de Esri.
//
// ── Por qué bytes y no un ImageBitmap ───────────────────────────────────
// MapLibre sube cada tesela a una textura REUSADA de un fondo común a todas
// las fuentes ráster (`painter.getTileTexture`). Un ImageBitmap recortado y
// escalado vive en la GPU, y si su respaldo deja de valer antes de subirse,
// la subida falla sin aviso y la textura se queda con lo que tenía: una
// tesela topográfica o de otro sitio y otra escala dentro del satélite
// (reportado: "se arma con piezas que no existen", con capturas). Con bytes,
// MapLibre decodifica como con cualquier tesela y eso no puede pasar.
//
// Con UN píxel de margen de la madre alrededor: dibujando el cuadro a secas,
// su borde se suaviza sin saber qué hay al lado y entre vecinas quedaba una
// raya (medido en el arnés).
async function ampliar(blob, d, x, y) {
    const lado = 256 >> d;
    const k = 256 / lado;
    const sx = (x & ((1 << d) - 1)) * lado;
    const sy = (y & ((1 << d) - 1)) * lado;
    const izq = sx > 0 ? 1 : 0;
    const arr = sy > 0 ? 1 : 0;
    const ancho = lado + izq + (sx + lado < 256 ? 1 : 0);
    const alto = lado + arr + (sy + lado < 256 ? 1 : 0);
    const madre = await createImageBitmap(blob);
    try {
        const lienzo = new OffscreenCanvas(256, 256);
        const g = lienzo.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(madre, sx - izq, sy - arr, ancho, alto, -izq * k, -arr * k, ancho * k, alto * k);
        const salida = await lienzo.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
        return await salida.arrayBuffer();
    } finally {
        madre.close();
    }
}

let registrado = false;
export function registrarProtocoloSatelite() {
    if (registrado) return;
    registrado = true;
    maplibregl.addProtocol('satelite-esri', async (params, abortController) => {
        const m = params.url.match(/satelite-esri:\/\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de satélite inválida: ${params.url}`);
        const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const signal = abortController?.signal;
        const t0 = performance.now();
        const traza = {};
        const offline = navigator.onLine === false;
        // Fallos de red seguidos. UNO no basta para decir "sin red": el 404
        // de Esri llega sin CORS y se ve igual que un corte, así que se sigue
        // con el nivel de arriba POR LA RED. Dos seguidos, sí.
        let fallos = 0;
        try {
            for (let d = 0; d <= SUBIDA_MAX && z - d >= 0; d++) {
                const soloDisco = offline || fallos >= 2;
                // Con red, del disco no se amplía de MUY arriba: una tesela de
                // otra escala estirada se ve como "piezas que no existen"
                // (reportado) y MapLibre se la quedaría. Mejor fallar: deja
                // ver la de arriba que ya tiene y la vuelve a pedir.
                if (soloDisco && !offline && d > 2) break;
                let blob;
                try {
                    blob = await foto(z - d, x >> d, y >> d, signal, soloDisco);
                } catch (err) {
                    if (err?.name === 'AbortError') throw err;
                    fallos += 1;
                    traza['satélite sin red'] = true;
                    continue;
                }
                if (!blob) continue;
                traza[d === 0 ? 'satélite' : 'satélite ampliada'] = true;
                return { data: d === 0 ? await blob.arrayBuffer() : await ampliar(blob, d, x, y) };
            }
            // Nunca una tesela vacía: MapLibre la guardaría como buena y el
            // hueco se quedaba hasta recargar. Con un error enseña la de
            // arriba que ya tenga y la vuelve a pedir más tarde.
            traza['satélite sin tesela'] = true;
            throw new Error(`Satélite ${z}/${x}/${y}: sin foto alcanzable`);
        } catch (err) {
            if (err?.name === 'AbortError') traza['satélite canceladas'] = true;
            throw err;
        } finally {
            perfEvento('teselas', performance.now() - t0, traza);
        }
    });
}

export const fuenteSatelite = () => ({
    type: 'raster',
    tiles: ['satelite-esri://{z}/{x}/{y}'],
    tileSize: 256,
    maxzoom: ZOOM_MAX_SATELITE,
    attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics, GIS User Community',
});
