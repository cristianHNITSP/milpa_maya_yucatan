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
import { superficieDosel, metrosPorPixel } from './doselSuperficie';

// Solo a partir de este zoom: más lejos, un árbol individual no se
// distingue y generar cientos de instancias sería trabajo tirado. Debajo de
// este umbral manda el tinte plano de color.
export const ZOOM_MINIMO_ARBOLES = 15;

// Tesela de trabajo. 17 no es arbitrario: es el zoom donde la imagen de Esri
// resuelve copas individuales (~1.1 m/pixel) y donde un chunk mide ~290 m,
// tamaño cómodo para cachear y para descartar por distancia.
const CHUNK_ZOOM = 17;
const MAX_CHUNKS = 20; // techo de chunks dibujados a la vez
const MAX_POR_CHUNK = 100; // techo por chunk; MAX_CHUNKS * este = total (ver arbolesCapa3d.js)

const ALTURA_MINIMA = 2.5; // m: por debajo es milpa/matorral, no un árbol que valga dibujar
const SEPARACION_METROS = 7; // separación de muestreo; la foto decide después cuáles sobreviven

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';

function tileDeLngLat(lng, lat, z) {
    const n = 2 ** z;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return [x, y];
}

function esquinaTile(x, y, z) {
    const n = 2 ** z;
    const lng = (x / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    return [lng, (latRad * 180) / Math.PI];
}

// Aleatorio determinístico: el MISMO pixel del MISMO chunk saca siempre el
// mismo número, así que un árbol conserva su sitio, su tamaño y su forma
// entre remuestreos.
function azar(a, b) {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
}

// ── Foto satelital ───────────────────────────────────────────────────────
const cacheImagen = new Map();

async function imagenTile(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    if (cacheImagen.has(clave)) return cacheImagen.get(clave);
    const promesa = (async () => {
        try {
            const res = await fetch(`${ESRI}/${z}/${y}/${x}`);
            if (!res.ok) return null;
            const bmp = await createImageBitmap(await res.blob());
            const c = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = c.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            return ctx.getImageData(0, 0, bmp.width, bmp.height);
        } catch {
            return null; // sin red o CORS caído: se coloca solo por altura de dosel
        }
    })();
    cacheImagen.set(clave, promesa);
    if (cacheImagen.size > 120) cacheImagen.delete(cacheImagen.keys().next().value);
    return promesa;
}

// Índice de verdor sobre RGB. No es NDVI (haría falta infrarrojo), pero
// separa bien lo verde de techos, calles y suelo desnudo.
const verdor = (r, g, b) => (2 * g - r - b) / (2 * g + r + b + 1);

// ── Chunks ───────────────────────────────────────────────────────────────
// clave "x,y" -> Promise<Array|null>. null = no se pudo terminar (faltaba
// elevación del terreno) y hay que reintentarlo; esos NO quedan cacheados.
const cacheChunk = new Map();

async function construirChunk(map, x, y) {
    const [sup, img] = await Promise.all([
        superficieDosel(CHUNK_ZOOM, x, y),
        imagenTile(CHUNK_ZOOM, x, y),
    ]);
    if (!sup) return []; // fuera de la cobertura del dosel: chunk vacío, y es definitivo

    const { alturas, ancho, alto } = sup;
    const mpp = metrosPorPixel(CHUNK_ZOOM, y, ancho);
    const paso = Math.max(1, Math.round(SEPARACION_METROS / mpp));
    const [lngA, latA] = esquinaTile(x, y, CHUNK_ZOOM);
    const [lngB, latB] = esquinaTile(x + 1, y + 1, CHUNK_ZOOM);

    // Umbral de brillo ADAPTATIVO, calculado sobre la foto de ESTE chunk: en
    // un potrero soleado el pasto es verde brillante y la copa verde oscuro,
    // pero en selva cerrada todo es oscuro. Comparando contra la media local
    // se queda con lo más oscuro, que es la copa, en ambos casos.
    let umbral = Infinity;
    if (img) {
        let suma = 0, n = 0;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4 * 7) { // 1 de cada 7 pixeles: sobra para una media
            const r = d[i], g = d[i + 1], b = d[i + 2];
            if (verdor(r, g, b) > 0.05) { suma += (r + g + b) / 3; n++; }
        }
        umbral = n ? (suma / n) * 0.92 : -1; // sin nada verde: ningún árbol
    }

    // Elevación del suelo en rejilla 4x4 sobre el chunk (~95 m entre nodos;
    // el suelo yucateco es suave y el error de interpolar es despreciable).
    // Si el terreno de esta zona aún no cargó se ABANDONA el chunk y se
    // reintenta: colocar con una altura inventada dejaba los árboles
    // enterrados y solo asomaban pedazos de copa (bug reportado).
    const RES = 4;
    const rej = new Float32Array(RES * RES);
    for (let j = 0; j < RES; j++) {
        const lat = latA + ((latB - latA) * j) / (RES - 1);
        for (let i = 0; i < RES; i++) {
            const lng = lngA + ((lngB - lngA) * i) / (RES - 1);
            const e = map.queryTerrainElevation({ lng, lat }, { exaggerated: true });
            if (e == null) return null;
            rej[j * RES + i] = e;
        }
    }
    const sueloEn = (u, v) => {
        const fx = u * (RES - 1), fy = v * (RES - 1);
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const x1 = Math.min(RES - 1, x0 + 1), y1 = Math.min(RES - 1, y0 + 1);
        const dx = fx - x0, dy = fy - y0;
        const a = rej[y0 * RES + x0], b = rej[y0 * RES + x1];
        const c = rej[y1 * RES + x0], d = rej[y1 * RES + x1];
        return a * (1 - dx) * (1 - dy) + b * dx * (1 - dy) + c * (1 - dx) * dy + d * dx * dy;
    };

    const candidatos = [];
    for (let py = 0; py < alto; py += paso) {
        for (let px = 0; px < ancho; px += paso) {
            // Altura de dosel con algo de dilatación: el dato y la foto no
            // están perfectamente registrados entre sí, y exigir el pixel
            // exacto descartaba árboles que la foto sí muestra.
            let h = 0;
            for (let dy = -1; dy <= 1; dy++) {
                const yy = py + dy;
                if (yy < 0 || yy >= alto) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = px + dx;
                    if (xx < 0 || xx >= ancho) continue;
                    const v = alturas[yy * ancho + xx];
                    if (v > h) h = v;
                }
            }
            if (h < ALTURA_MINIMA) continue;

            // Desplazamiento dentro de la celda: en rejilla perfecta se ve un
            // patrón de huerto, no un monte.
            const jx = (azar(x * 1e4 + px, y * 1e4 + py) - 0.5) * paso * 1.4;
            const jy = (azar(y * 1e4 + py, x * 1e4 + px + 99) - 0.5) * paso * 1.4;
            const qx = Math.min(ancho - 1, Math.max(0, Math.round(px + jx)));
            const qy = Math.min(alto - 1, Math.max(0, Math.round(py + jy)));

            // LA FOTO tiene la última palabra. Como el chunk ES la tesela de
            // imagen, el pixel es el mismo índice: no hay que re-proyectar.
            if (img) {
                const i = (qy * img.width + qx) * 4;
                const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
                if (!(verdor(r, g, b) > 0.05 && (r + g + b) / 3 < umbral)) continue;
            }

            const u = qx / ancho, v = qy / alto;
            // Altura del árbol = la copa medida, con variación por individuo.
            // Tope a 28 m: el dato trae ruido y algún pixel suelto se dispara.
            const alturaArbol = Math.min(28, h * (0.8 + azar(px + 7, py + 13) * 0.45));
            candidatos.push({
                lng: lngA + (lngB - lngA) * u,
                lat: latA + (latB - latA) * v,
                suelo: sueloEn(u, v),
                // Copas anchas de hoja ancha (selva yucateca), no coníferas:
                // el radio ronda el 42% de la altura, así el diámetro (~10 m)
                // casi toca al vecino.
                radio: Math.max(1.8, alturaArbol * (0.38 + azar(px + 3, py + 5) * 0.12)),
                alto: alturaArbol,
                px, py, // solo para el recorte determinístico de abajo
            });
        }
    }

    if (candidatos.length <= MAX_POR_CHUNK) return candidatos;
    // Recorte por POSICIÓN, no por índice: así el subconjunto elegido no
    // depende del orden del recorrido y el chunk sigue siendo idéntico.
    const fraccion = MAX_POR_CHUNK / candidatos.length;
    return candidatos.filter((t) => azar(t.px + 31, t.py + 17) < fraccion).slice(0, MAX_POR_CHUNK);
}

function chunkCacheado(map, x, y) {
    const clave = `${x},${y}`;
    if (cacheChunk.has(clave)) return cacheChunk.get(clave);
    const p = construirChunk(map, x, y).then((r) => {
        // Solo se conserva el resultado DEFINITIVO. Si faltó elevación
        // (null), se borra para que el siguiente intento lo reconstruya.
        if (r === null) cacheChunk.delete(clave);
        return r;
    });
    cacheChunk.set(clave, p);
    if (cacheChunk.size > 300) cacheChunk.delete(cacheChunk.keys().next().value);
    return p;
}

/**
 * Devuelve { puntos, elevacionCompleta } para el encuadre actual: la unión
 * de los chunks visibles (los más cercanos a la cámara, hasta MAX_CHUNKS).
 *
 * `elevacionCompleta` es false si algún chunk no pudo terminarse porque el
 * terreno de esa zona aún no había cargado; quien llama debe volver a
 * pedirlo cuando el mapa se asiente.
 */
export async function puntosArbolesEnVista(map) {
    if (map.getZoom() < ZOOM_MINIMO_ARBOLES) return { puntos: [], elevacionCompleta: true };

    // Extensión realmente visible. Con la cámara inclinada esto se estira
    // mucho hacia el horizonte, por eso después se recortan los chunks por
    // cercanía en vez de dibujarlos todos.
    const b = map.getBounds();
    const centro = map.getCenter(); // estado puro de cámara: no depende del terreno
    const [xMin, yMin] = tileDeLngLat(b.getWest(), b.getNorth(), CHUNK_ZOOM);
    const [xMax, yMax] = tileDeLngLat(b.getEast(), b.getSouth(), CHUNK_ZOOM);

    const lista = [];
    for (let x = Math.min(xMin, xMax); x <= Math.max(xMin, xMax); x++) {
        for (let y = Math.min(yMin, yMax); y <= Math.max(yMin, yMax); y++) {
            const [lngC, latC] = esquinaTile(x + 0.5, y + 0.5, CHUNK_ZOOM);
            const dx = (lngC - centro.lng) * Math.cos((latC * Math.PI) / 180);
            const dy = latC - centro.lat;
            lista.push({ x, y, d: dx * dx + dy * dy });
        }
        if (lista.length > 600) break; // guarda contra un bounds absurdo
    }
    lista.sort((p, q) => p.d - q.d);
    const elegidos = lista.slice(0, MAX_CHUNKS);

    const resultados = await Promise.all(elegidos.map(({ x, y }) => chunkCacheado(map, x, y)));
    const puntos = [];
    let elevacionCompleta = true;
    for (const r of resultados) {
        if (r === null) { elevacionCompleta = false; continue; }
        for (const t of r) puntos.push(t);
    }
    return { puntos, elevacionCompleta };
}
