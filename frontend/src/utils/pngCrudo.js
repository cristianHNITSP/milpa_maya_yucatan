// PNG → RGBA sin pasar por un lienzo.
//
// Las teselas-DATO (relieve Terrarium, dosel, uso de suelo) llevan el dato en
// el color, y leerlo de un lienzo (`getImageData`) en Safari de iOS 26 y en
// Brave devuelve RUIDO a propósito (protección contra huellas digitales). La
// defensa anterior —detectar el ruido y leer con `VideoFrame`— no alcanzaba
// en el iPhone: seguían saliendo los "cuadritos" del relieve y un moteado en
// la vegetación lejana (reportado). Decodificando aquí no hay lienzo que
// alterar: inflado nativo (`DecompressionStream`) y los filtros de fila en JS.
//
// Cubre lo que usan nuestras teselas: 8 bits, sin entrelazar, en gris, gris
// con alfa, RGB, RGBA o paleta (con o sin tRNS). Cualquier otra cosa → null,
// y quien llama decodifica como antes.

const FIRMA = [137, 80, 78, 71, 13, 10, 26, 10];
const CANALES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const leer32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

async function inflar(trozos) {
    const flujo = new Blob(trozos).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
}

function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
}

/** `ImageData` (o `{ data, width, height }`) del PNG, o null si no aplica. */
export async function decodificarPng(bytes) {
    if (typeof DecompressionStream === 'undefined') return null;
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length < 33 || FIRMA.some((v, i) => b[i] !== v)) return null;

    let ancho = 0; let alto = 0; let tipo = 0; let paleta = null; let transp = null;
    const idat = [];
    for (let i = 8; i + 8 <= b.length;) {
        const largo = leer32(b, i);
        const nombre = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
        const datos = b.subarray(i + 8, i + 8 + largo);
        if (nombre === 'IHDR') {
            ancho = leer32(datos, 0); alto = leer32(datos, 4);
            const bits = datos[8]; tipo = datos[9]; const entrelazado = datos[12];
            if (bits !== 8 || entrelazado !== 0 || !CANALES[tipo]) return null;
        } else if (nombre === 'PLTE') paleta = datos;
        else if (nombre === 'tRNS') transp = datos;
        else if (nombre === 'IDAT') idat.push(datos);
        else if (nombre === 'IEND') break;
        i += 12 + largo;
    }
    if (!ancho || !alto || !idat.length || (tipo === 3 && !paleta)) return null;

    let crudo;
    try { crudo = await inflar(idat); } catch { return null; }
    const bpp = CANALES[tipo];
    const fila = ancho * bpp;
    if (crudo.length < alto * (fila + 1)) return null;

    // Deshacer el filtro de cada fila, en su sitio sobre un búfer limpio.
    const px = new Uint8Array(alto * fila);
    for (let y = 0; y < alto; y++) {
        const f = crudo[y * (fila + 1)];
        const src = y * (fila + 1) + 1;
        const dst = y * fila;
        const arriba = dst - fila;
        for (let x = 0; x < fila; x++) {
            const v = crudo[src + x];
            const a = x >= bpp ? px[dst + x - bpp] : 0;
            const u = y > 0 ? px[arriba + x] : 0;
            const c = x >= bpp && y > 0 ? px[arriba + x - bpp] : 0;
            let r;
            switch (f) {
                case 0: r = v; break;
                case 1: r = v + a; break;
                case 2: r = v + u; break;
                case 3: r = v + ((a + u) >> 1); break;
                case 4: r = v + paeth(a, u, c); break;
                default: return null;
            }
            px[dst + x] = r & 255;
        }
    }

    const rgba = new Uint8ClampedArray(ancho * alto * 4);
    const n = ancho * alto;
    if (tipo === 6) rgba.set(px);
    else if (tipo === 2) {
        for (let i = 0, j = 0, k = 0; i < n; i++, j += 3, k += 4) {
            rgba[k] = px[j]; rgba[k + 1] = px[j + 1]; rgba[k + 2] = px[j + 2]; rgba[k + 3] = 255;
        }
    } else if (tipo === 0 || tipo === 4) {
        for (let i = 0, k = 0; i < n; i++, k += 4) {
            const g = px[i * bpp];
            rgba[k] = g; rgba[k + 1] = g; rgba[k + 2] = g; rgba[k + 3] = tipo === 4 ? px[i * 2 + 1] : 255;
        }
    } else {
        for (let i = 0, k = 0; i < n; i++, k += 4) {
            const p = px[i];
            rgba[k] = paleta[p * 3]; rgba[k + 1] = paleta[p * 3 + 1]; rgba[k + 2] = paleta[p * 3 + 2];
            rgba[k + 3] = transp && p < transp.length ? transp[p] : 255;
        }
    }
    return typeof ImageData !== 'undefined'
        ? new ImageData(rgba, ancho, alto)
        : { data: rgba, width: ancho, height: alto };
}
