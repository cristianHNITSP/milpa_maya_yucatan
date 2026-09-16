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

const OPCIONES_BITMAP = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

/** Decodifica bytes de imagen (PNG/WebP) a `ImageData`. */
export async function pixelesDeImagen(bytes) {
    const bitmap = await createImageBitmap(new Blob([bytes]), OPCIONES_BITMAP);
    const { width, height } = bitmap;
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
