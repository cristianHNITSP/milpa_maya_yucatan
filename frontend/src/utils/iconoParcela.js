import { leaf, documentTextOutline, timeOutline, removeCircle } from 'ionicons/icons';

/**
 * La chincheta de una parcela propia en el mapa grande.
 *
 * Mismo camino que `utils/iconosMecate.js` y `utils/poiIconos.js` —SVG de
 * ionicons rasterizado a un lienzo y registrado con `map.addImage`— y por el
 * mismo motivo: el glifo tiene que ser el MISMO que usa el resto de la
 * interfaz, y ese camino ya trae resueltas sus dos trampas (un SVG sin
 * `width`/`height` no se rasteriza de forma fiable; `drawImage` sí).
 *
 * Forma de GOTA, no un círculo: en un mapa una gota con punta abajo dice "el
 * sitio es ESTE punto"; un círculo dice "por aquí". Con parcelas de 80 m
 * vistas desde un municipio entero, la diferencia importa — y al inclinar la
 * cámara la punta sigue marcando el suelo.
 *
 * El COLOR lleva el estado (calculada / revisión / borrador / inactiva). Los
 * tonos no se eligen aquí: los pasa quien pinta, leídos de los tokens del
 * tema (§2, cero hex sueltos).
 */
const GLIFO = {
    calculada: leaf,                    // ya tiene su propuesta
    revision: timeOutline,              // en revisión
    borrador: documentTextOutline,      // trazada, sin calcular
    inactiva: removeCircle,
};

// Lado del raster: el detalle con el que se hornea, no el tamaño en pantalla
// (eso lo decide `icon-size`). 96 con `pixelRatio: 2` aguanta los ~26 px que
// mide en pantalla incluso con la cámara inclinada — igual que las insignias
// de mecate.
const LADO = 96;

export const idIconoParcela = (grupo) => `parcela-${grupo}`;

function svgListo(icono, relleno) {
    const svg = decodeURIComponent(icono.replace(/^data:image\/svg\+xml;utf8,/, ''));
    return svg.replace('<svg ', `<svg width="512" height="512" fill="${relleno}" `);
}

/** La gota: círculo arriba y punta abajo, con aro claro para despegarla del
 *  suelo (sea foto satelital, monte o el relleno de otro mecate). */
function gota(ctx, color) {
    const c = LADO / 2;
    const r = LADO * 0.33;
    const cy = LADO * 0.38;
    ctx.beginPath();
    ctx.arc(c, cy, r, Math.PI * 0.85, Math.PI * 0.15);
    ctx.lineTo(c, LADO - 5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    return { c, cy, r };
}

/**
 * Registra (si falta) la chincheta de un grupo y devuelve su id.
 *
 * ASÍNCRONO por dentro —el SVG tiene que cargar— pero el id se devuelve ya:
 * quien pinta la capa lo necesita en el mismo tick. `onIconoListo` existe
 * para volver a pintar si llega tarde; en la práctica el data URI resuelve
 * en el mismo cuadro.
 */
export function registrarIconoParcela(map, grupo, color, onIconoListo) {
    const id = idIconoParcela(grupo);
    if (!map?.style || map.hasImage?.(id)) return id;

    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = LADO;
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    const { c, cy, r } = gota(ctx, color);

    const entregar = () => {
        // Asíncrono (espera al glifo): el mapa pudo desmontarse o cambiar de
        // estilo mientras tanto, y `hasImage` sobre un mapa sin estilo lanza
        // ("Cannot read properties of undefined (reading 'getImage')", visto
        // al salir del mapa con los iconos todavía cargando).
        if (!map.style) return;
        const { data } = ctx.getImageData(0, 0, LADO, LADO);
        if (map.hasImage?.(id)) return;
        map.addImage(id, { width: LADO, height: LADO, data }, { pixelRatio: 2 });
        onIconoListo?.(id);
    };

    const img = new Image();
    img.onload = () => {
        const lado = r * 1.15;
        ctx.drawImage(img, c - lado / 2, cy - lado / 2, lado, lado);
        entregar();
    };
    // Sin glifo (o si el SVG falla) la gota sola ya dice dónde está: se
    // entrega igual en vez de dejar la capa pidiendo una imagen que no
    // existe — que es lo que llena la consola de `Image ... could not be
    // loaded` y deja el mapa sin marcas.
    img.onerror = entregar;
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svgListo(GLIFO[grupo] ?? leaf, '#ffffff'))}`;
    return id;
}

/** Al cambiar de estilo MapLibre tira sus imágenes: hay que volver a
 *  registrarlas. Esto las quita para que el siguiente registro no choque. */
export function quitarIconosParcela(map) {
    if (!map?.style) return;
    for (const grupo of Object.keys(GLIFO)) {
        const id = idIconoParcela(grupo);
        if (map.hasImage?.(id)) map.removeImage(id);
    }
}
