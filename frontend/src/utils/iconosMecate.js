/**
 * Una insignia por mecate: qué se siembra y con qué se riega.
 *
 * ── Por qué no es texto ─────────────────────────────────────────────────
 *
 * La primera versión pintaba `text-field` con "Maíz / Milpa\naspersión" en
 * cada celda. A la escala a la que se ve una parcela —mecates de 20 m en un
 * recuadro de 160 px— eso son cuatro líneas de letra diminuta amontonadas y
 * pisándose, ilegibles y feas. Reportado tal cual.
 *
 * Un icono dice lo mismo de un vistazo: la pastilla lleva el color del
 * cultivo (el MISMO que pinta su relleno, así que se reconoce sin leer) y
 * dentro va el signo del riego — la gota del goteo o el abanico de la
 * aspersión. El mecate sin usar lleva su equis roja.
 *
 * ── Cómo se hornea ──────────────────────────────────────────────────────
 *
 * Mismo camino ya probado en `utils/poiIconos.js`: se dibuja en un
 * `<canvas>` y se le pasan los píxeles ya listos a `map.addImage`. No se usa
 * `createImageBitmap` sobre el SVG porque ahí la decodificación falla en
 * algunos navegadores; `drawImage` sí rasteriza SVG sin problema, y aquí
 * además se dibuja todo a mano con la API 2D, que no depende de ninguna.
 *
 * El id lleva el color y el método dentro (`mecate-e0a32e-aspersion`) para
 * que dos cultivos distintos no compartan imagen y para que registrar sea
 * idempotente: si ya existe, no se rehace.
 */

// Raster grande y `pixelRatio: 2` al registrarlo: en pantalla se ve a unos
// 22-28 px, y hornear a ese tamaño deja el borde dentado en cuanto el mapa
// se inclina.
const LADO = 96;

/** El id de imagen que le toca a una combinación. Determinista a propósito:
 *  quien pinta la capa lo calcula igual sin preguntar. */
export function idIconoMecate(color, metodo) {
    const limpio = String(color || '#888888').replace('#', '').toLowerCase();
    return `mecate-${limpio}-${metodo || 'ninguno'}`;
}

function dibujarGota(ctx, cx, cy, r, color) {
    // Gota: un círculo con la punta hacia arriba. Es la forma con la que se
    // reconoce el goteo sin explicación.
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 1.5);
    ctx.bezierCurveTo(cx + r, cy - r * 0.2, cx + r, cy + r, cx, cy + r);
    ctx.bezierCurveTo(cx - r, cy + r, cx - r, cy - r * 0.2, cx, cy - r * 1.5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
}

function dibujarAbanico(ctx, cx, cy, r, color) {
    // Tres chorros abriéndose desde un punto: la aspersión.
    ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.34;
    ctx.lineCap = 'round';
    for (const angulo of [-Math.PI * 0.72, -Math.PI * 0.5, -Math.PI * 0.28]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + r * 0.9);
        ctx.lineTo(cx + Math.cos(angulo) * r * 1.5,
                   cy + r * 0.9 + Math.sin(angulo) * r * 1.6);
        ctx.stroke();
    }
}

function dibujarEquis(ctx, cx, cy, r, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.42;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
    ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
    ctx.stroke();
}

/**
 * Registra (si falta) la insignia de una combinación y devuelve su id.
 *
 * @param map     instancia de MapLibre
 * @param color   color del cultivo, o el de "sin usar"
 * @param metodo  'goteo' | 'aspersion' | null
 * @param sinUsar true para el mecate que se decidió no sembrar
 */
export function registrarIconoMecate(map, color, metodo, sinUsar = false) {
    const id = idIconoMecate(color, sinUsar ? 'sinusar' : metodo);
    if (!map || map.hasImage?.(id)) return id;

    const lienzo = document.createElement('canvas');
    lienzo.width = LADO;
    lienzo.height = LADO;
    const ctx = lienzo.getContext('2d');
    const c = LADO / 2;

    // Pastilla del color del cultivo, con aro blanco.
    //
    // El aro no es adorno: la insignia cae SOBRE el relleno de su propio
    // mecate, que es de ese mismo color. Sin aro, el icono se funde con el
    // fondo y no se ve nada.
    ctx.beginPath();
    ctx.arc(c, c, c - 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    const tinta = '#ffffff';
    if (sinUsar) dibujarEquis(ctx, c, c, LADO * 0.19, tinta);
    else if (metodo === 'aspersion') dibujarAbanico(ctx, c, c, LADO * 0.17, tinta);
    else dibujarGota(ctx, c, c, LADO * 0.17, tinta);

    const { data } = ctx.getImageData(0, 0, LADO, LADO);
    map.addImage(id, { width: LADO, height: LADO, data }, { pixelRatio: 2 });
    return id;
}

/** Quita las insignias horneadas. Al desmontar, para no dejar imágenes de
 *  una parcela colgadas en un mapa que ya enseña otra. */
export function quitarIconosMecate(map) {
    if (!map?.listImages) return;
    for (const id of map.listImages()) {
        if (id.startsWith('mecate-')) map.removeImage(id);
    }
}
