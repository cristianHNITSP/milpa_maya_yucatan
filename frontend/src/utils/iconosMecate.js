import { water, rainy, closeCircle, leaf } from 'ionicons/icons';

/**
 * Una insignia por mecate: qué se siembra y con qué se riega.
 *
 * ── Por qué no es texto ─────────────────────────────────────────────────
 *
 * La primera versión pintaba `text-field` con "Maíz / Milpa\naspersión" en
 * cada celda. A la escala a la que se ve una parcela —mecates de 20 m en un
 * recuadro de 160 px— eso son cuatro líneas de letra diminuta amontonadas y
 * pisándose. Un icono dice lo mismo de un vistazo.
 *
 * ── Por qué SVG y no dibujo a mano ──────────────────────────────────────
 *
 * La segunda versión dibujaba la gota y el abanico con la API 2D del
 * canvas: `bezierCurveTo`, `moveTo`, tres líneas para el chorro. Funcionaba
 * y estaba mal por dos motivos:
 *
 *   · El proyecto YA rasteriza SVG en `utils/poiIconos.js`, con el camino
 *     probado y sus dos trampas documentadas (`createImageBitmap` falla con
 *     SVG sin `width`/`height`; `drawImage` sí los rasteriza). Tener dos
 *     formas de hacer lo mismo obliga a arreglar cada fallo dos veces.
 *   · Un glifo dibujado a mano no es el mismo glifo que usa el resto de la
 *     interfaz. La gota del chip de riego venía de ionicons y la del mapa
 *     era otra: parecidas, no iguales, y esa clase de diferencia se nota
 *     sin poder decir por qué.
 *
 * Ahora salen del MISMO juego de iconos que la interfaz, por el MISMO
 * camino que los POI.
 *
 * ── Cómo se compone ─────────────────────────────────────────────────────
 *
 * Pastilla del color del cultivo —el mismo que pinta su relleno, así que se
 * reconoce sin leer— con aro blanco y el glifo del riego encima. El aro no
 * es adorno: la insignia cae SOBRE el relleno de su propio mecate, que es de
 * ese color, y sin aro se funde con el fondo.
 */

// El glifo de cada situación, del mismo juego que usa la interfaz.
const GLIFO = {
    goteo: water,          // la gota
    aspersion: rainy,      // el chorro abriéndose
    sinusar: closeCircle,  // "aquí no se siembra"
    ninguno: leaf,         // hay cultivo pero no se sabe con qué se riega
};

// Lado del raster. No es el tamaño en pantalla —eso lo decide `icon-size` en
// MapView— sino el detalle con el que se hornea: 96 con `pixelRatio: 2` deja
// nítido un icono que en pantalla ronda los 22-28 px, incluso al inclinar.
const LADO = 96;
const PROPORCION_GLIFO = 0.5;

/** El id de imagen de una combinación. Determinista: quien pinta la capa lo
 *  calcula igual sin preguntar. */
export function idIconoMecate(color, situacion) {
    const limpio = String(color || '#888888').replace('#', '').toLowerCase();
    return `mecate-${limpio}-${situacion || 'ninguno'}`;
}

/** Mismo tratamiento que en poiIconos.js, y por el mismo motivo: sin
 *  `width`/`height` explícitos el SVG no se puede rasterizar de forma
 *  fiable, porque a diferencia de un <img> de la página no tiene tamaño
 *  natural del que tirar. */
function svgListo(icono, relleno) {
    const svg = decodeURIComponent(
        icono.replace(/^data:image\/svg\+xml;utf8,/, ''));
    return svg.replace('<svg ', `<svg width="512" height="512" fill="${relleno}" `);
}

/**
 * Registra (si falta) la insignia de una combinación y devuelve su id.
 *
 * El registro es ASÍNCRONO —la imagen del SVG tiene que cargar— pero el id
 * se devuelve ya: quien pinta la capa lo necesita en el mismo tick. Por eso
 * la capa se añade después de llamar a esto para todas sus celdas, y quien
 * llame debe volver a pintar si el icono aparece tarde. En la práctica el
 * data URI resuelve en el mismo cuadro, pero `onIconoListo` existe para no
 * depender de eso.
 */
export function registrarIconoMecate(map, color, situacion, onIconoListo) {
    const id = idIconoMecate(color, situacion);
    if (!map || map.hasImage?.(id)) return id;

    const glifo = GLIFO[situacion] ?? GLIFO.ninguno;
    const imagen = new Image();

    imagen.onload = () => {
        // Pudo registrarse mientras cargaba: dos celdas del mismo cultivo
        // piden el mismo icono casi a la vez.
        if (map.hasImage?.(id)) return;

        const lienzo = document.createElement('canvas');
        lienzo.width = LADO;
        lienzo.height = LADO;
        const ctx = lienzo.getContext('2d');
        const c = LADO / 2;

        ctx.beginPath();
        ctx.arc(c, c, c - 7, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        const lado = LADO * PROPORCION_GLIFO;
        const margen = (LADO - lado) / 2;
        ctx.drawImage(imagen, margen, margen, lado, lado);

        const { data } = ctx.getImageData(0, 0, LADO, LADO);
        map.addImage(id, { width: LADO, height: LADO, data }, { pixelRatio: 2 });
        onIconoListo?.(id);
    };
    // Un icono que no carga deja esa celda sin insignia. No es motivo para
    // que fallen las demás ni para tumbar el mapa.
    imagen.onerror = () => {};
    imagen.src = `data:image/svg+xml;utf8,${encodeURIComponent(
        svgListo(glifo, '#ffffff'))}`;

    return id;
}

/** Quita las insignias horneadas. Al desmontar, para no dejar imágenes de
 *  una parcela colgadas en un mapa que ya enseña otra. */
export function quitarIconosMecate(map) {
    if (!map?.listImages) return;
    // `listImages()` LANZA "Style is not done loading" si el estilo aún no
    // ha terminado de montarse, y esto se llama desde la limpieza de un
    // efecto — que corre justo cuando el mapa se está rehaciendo (cambio de
    // capa base, contexto WebGL perdido y recuperado, desmontaje). El throw
    // subía hasta React y tumbaba el MapView entero: la pantalla de "algo
    // falló" que salía al conceder la ubicación venía de aquí.
    //
    // Si el estilo no está montado no hay imágenes que quitar, así que no
    // hay nada que hacer y menos que romper.
    if (map.isStyleLoaded && !map.isStyleLoaded()) return;
    try {
        for (const id of map.listImages()) {
            if (id.startsWith('mecate-')) map.removeImage(id);
        }
    } catch {
        // El estilo se fue entre la comprobación y la llamada. Las imágenes
        // se van con él.
    }
}
