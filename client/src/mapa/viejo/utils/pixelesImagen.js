// Píxeles de una tesela-DATO (dosel, uso de suelo, relieve): imágenes que no
// se miran, se LEEN — la altura o la clase va codificada en RGB.
//
// Una sola forma de decodificarlas, por dos razones medidas:
//
//   · `willReadFrequently: true`. Sin él, Chromium acelera el OffscreenCanvas
//     en la GPU y cada `getImageData` es una lectura de vuelta desde la
//     tarjeta, síncrona. Perfilado en los workers de árboles alejando la
//     cámara en Mérida: 20.4 s de 31.9 s de CPU ocupada eran `getImageData`
//     (utils/doselSuperficie.js no lo pedía). En una GPU vieja esa lectura
//     además compite con el propio pintado del mapa.
//   · `premultiplyAlpha: 'none'` y `colorSpaceConversion: 'none'`: el color
//     ES el dato. Premultiplicar o convertir de espacio de color altera los
//     valores de cualquier píxel con alfa parcial o perfil de color.

import { decodificarPng } from './pngCrudo';

const OPCIONES_BITMAP = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

// ── Lectura ALTERADA por el navegador ───────────────────────────────────────
//
// Las protecciones contra huellas digitales (Safari 26 las trae activas en
// toda la navegación; Brave también) meten ruido en `getImageData`: ±1 en
// algún canal. En una foto no se nota; en una tesela-dato es basura — en el
// relieve (codificación mapbox) un ±1 en G son 25.6 m. Reportado desde un
// iPhone: moteado de "cuadritos" sombreados sobre el mar y fuera del estado,
// justo donde el relieve es Terrarium convertido aquí (utils/relieveHybrid.js).
// Nuestras teselas del estado salían limpias porque esas las lee MapLibre, que
// ya se defiende de esto.
//
// La misma defensa que MapLibre (`isOffscreenCanvasDistorted` +
// `readImageUsingVideoFrame`): se pinta un patrón conocido y, si no vuelve
// idéntico, los píxeles se leen con `VideoFrame.copyTo`, que no pasa por el
// lienzo. Una prueba por hilo (cada worker tiene su módulo).
let lecturaAlterada = null;
function lienzoAlterado() {
    if (lecturaAlterada !== null) return lecturaAlterada;
    lecturaAlterada = false;
    const lado = 5;
    const ctx = new OffscreenCanvas(lado, lado).getContext('2d', { willReadFrequently: true });
    if (!ctx) return lecturaAlterada;
    for (let i = 0; i < lado * lado; i++) {
        const b = i * 4;
        ctx.fillStyle = `rgb(${b},${b + 1},${b + 2})`;
        ctx.fillRect(i % lado, Math.floor(i / lado), 1, 1);
    }
    const { data } = ctx.getImageData(0, 0, lado, lado);
    for (let i = 0; i < data.length; i++) {
        if (i % 4 !== 3 && data[i] !== i) { lecturaAlterada = true; break; }
    }
    return lecturaAlterada;
}

/** RGBA exacto de un bitmap con `VideoFrame`, o null si no se puede. */
async function leerConVideoFrame(bitmap) {
    if (typeof VideoFrame === 'undefined') return null;
    let cuadro;
    try {
        cuadro = new VideoFrame(bitmap, { timestamp: 0 });
        const formato = cuadro.format ?? '';
        if (!formato.startsWith('RGB') && !formato.startsWith('BGR')) return null;
        const { width, height } = bitmap;
        const rgba = new Uint8ClampedArray(width * height * 4);
        await cuadro.copyTo(rgba, { rect: { x: 0, y: 0, width, height }, layout: [{ offset: 0, stride: width * 4 }] });
        if (formato.startsWith('BGR')) {
            for (let i = 0; i < rgba.length; i += 4) { const t = rgba[i]; rgba[i] = rgba[i + 2]; rgba[i + 2] = t; }
        }
        return new ImageData(rgba, width, height);
    } catch {
        return null;
    } finally {
        cuadro?.close();
    }
}

/** Decodifica bytes de imagen (PNG/WebP) a `ImageData`.
 *
 *  PRIMERO sin lienzo (utils/pngCrudo.js): la detección de abajo y el
 *  `VideoFrame` no bastaron en el iPhone — seguían los cuadritos del relieve
 *  y el moteado de la vegetación lejana (reportado con captura en Safari de
 *  iOS 26). Un PNG decodificado en JS no tiene lienzo que alterar. El lienzo
 *  queda de respaldo para lo que no sea un PNG de 8 bits sin entrelazar. */
export async function pixelesDeImagen(bytes) {
    const propio = await decodificarPng(bytes);
    if (propio) return propio;
    const bitmap = await createImageBitmap(new Blob([bytes]), OPCIONES_BITMAP);
    const { width, height } = bitmap;
    if (lienzoAlterado()) {
        const exacto = await leerConVideoFrame(bitmap);
        if (exacto) { bitmap.close(); return exacto; }
    }
    const lienzo = new OffscreenCanvas(width, height);
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, width, height);
}

/** RGBA de UN píxel en la fracción (fx, fy) ∈ [0,1) de la imagen. */
export async function pixelEn(bytes, fx, fy) {
    const img = await pixelesDeImagen(bytes);
    const px = Math.min(img.width - 1, Math.max(0, Math.floor(fx * img.width)));
    const py = Math.min(img.height - 1, Math.max(0, Math.floor(fy * img.height)));
    const i = (py * img.width + px) * 4;
    return img.data.subarray(i, i + 4);
}

/**
 * RGBA → ImageBitmap listo para MapLibre, sin codificar ningún PNG.
 *
 * `createImageBitmap(ImageData, { premultiplyAlpha: 'premultiply' })` y NO un
 * OffscreenCanvas con `transferToImageBitmap`. En WebKit (Safari, y todo
 * navegador de iPhone) el bitmap de un lienzo se sube a WebGL como si no
 * estuviera premultiplicado: un tinte semitransparente se sumaba casi entero
 * sobre el mapa y la vegetación salía fosforescente, "tipo remarcador"
 * (reportado desde un iPhone 13). Medido con la misma mezcla que MapLibre
 * (__pruebas__/navegador, fase de color): sobre gris 0.9 un verde a alfa 110
 * debe dar [165,200,148]; WebKit con `transferToImageBitmap` daba
 * [212,255,170], con este camino [166,200,148], igual que Chromium. Pedir la
 * premultiplicación explícita deja el resultado definido en todos.
 */
export function bitmapDePixeles(rgba, ancho, alto) {
    return createImageBitmap(new ImageData(rgba, ancho, alto), { premultiplyAlpha: 'premultiply' });
}
