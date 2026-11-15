// Sprites del sistema de riego para el mapa — SIMDES.
//
// El trazado del backend dice DÓNDE va cada cinta, cada aspersor y cada
// pieza del equipo (backend/app/calculos/trazado.py). Esto los dibuja.
//
// ── Por qué imágenes y no capas de círculos ─────────────────────────────────
// Mismo motivo que en poiIconos.js: los `circle` de MapLibre no participan en
// el sistema de colisión, así que con decenas de emisores en pantalla se
// amontonan sin que nada los oculte. Una imagen registrada con `addImage` sí
// colisiona, y además puede ANIMARSE, que es lo que se pide aquí.
//
// ── Billboard sin trabajo extra ─────────────────────────────────────────────
// Las capas `symbol` se orientan a la PANTALLA por omisión
// (`icon-rotation-alignment: viewport`), así que un sprite colocado ahí encara
// la cámara aunque el mapa se incline o gire. No hay que hacer nada especial:
// lo que habría que hacer es lo contrario, si se quisieran pegados al suelo.
//
// ── La animación ────────────────────────────────────────────────────────────
// MapLibre admite imágenes con `render()` (StyleImageInterface): se llama en
// cada cuadro del mapa que use la imagen y, devolviendo `true`, se resube a la
// textura de iconos. NO pide otro cuadro (MapLibre 5, `dispatchRenderCallbacks`):
// quien marca el ritmo es el latido de MapView.jsx, que avanza el cuadro
// (`avanzarSprites`) y repinta. Así que:
//
//   · se redibuja solo cuando el latido avanza, no en cada cuadro del mapa, y
//   · con `prefers-reduced-motion` el sprite se queda quieto en su primer
//     fotograma. La sectorización se sigue leyendo por color, que es la
//     información; el movimiento solo la subraya.

import {
    RIEGO_AGUA, RIEGO_HALO, RIEGO_TINTA, RIEGO_PANEL, RIEGO_METAL,
} from '../components/graficas/paleta';

// Lienzo de cada sprite, en píxeles.
//
// Eran 48, y con `icon-size` subido para que las piezas se distingan (hasta
// 1.8 en el equipo) un raster de 48 se escala por encima de su tamaño y se
// ve dentado. 96 con `pixelRatio: 2` aguanta ese aumento sin pesar de más:
// son seis dibujos, no una textura de terreno.
const TAM = 96;
// El lienzo para el que se escribieron los dibujos. No se toca: es la
// referencia contra la que se escala.
const LADO_BASE = 48;
// Cadencia a la que animan los sprites: suficiente para leerse, barato de
// pintar. EXPORTADA porque no la usa este módulo — la usa el latido de
// repintado de MapView.jsx, que hasta ahora escribía el 12 a mano y solo
// citaba esta constante en un comentario. Con el número en dos sitios, mover
// uno dejaba el otro mintiendo (y de paso esta quedaba sin uso, que es lo que
// eslint señalaba).
export const CUADROS_POR_SEGUNDO = 12;

/** ¿El sistema pidió menos movimiento? Se consulta en cada registro y no una
 *  sola vez: la preferencia se puede cambiar con la app abierta. */
const menosMovimiento = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function lienzo() {
    const c = document.createElement('canvas');
    c.width = c.height = TAM;
    // En CPU: `render` lee el lienzo con getImageData EN CADA CUADRO; en un
    // lienzo acelerado eso es una lectura de vuelta desde la GPU por cuadro.
    return [c, c.getContext('2d', { willReadFrequently: true })];
}

// ── El cuadro lo AVANZA el latido, no el reloj ─────────────────────────
//
// MapLibre llama a `render()` de cada imagen EN CADA cuadro del mapa en que
// se use, visible o no (con relieve estas capas van a opacidad 0 y siguen
// "usándose"). Y cada llamada redibujaba el sprite entero —cuatro pasadas
// con sombra y un `getImageData`— y devolvía `true`, que resube la textura
// de iconos. Con el mapa a 80-95 cuadros por segundo (log del usuario) eso
// eran cientos de redibujos por segundo de lo mismo.
//
// Ahora el cuadro de la animación es un CONTADOR que solo avanza el latido de
// MapView.jsx (`avanzarSprites`, a `CUADROS_POR_SEGUNDO`, y nada en reposo ni
// con relieve). Entre dos avances `render()` devuelve `false` sin dibujar.
let cuadroSprites = 0;
export const avanzarSprites = () => { cuadroSprites += 1; };

/** Imagen animada para MapLibre. `pintar(ctx, t)` recibe t en [0,1). */
function spriteAnimado(mapa, id, pintar, { duracionMs = 1200 } = {}) {
    const [c, ctx] = lienzo();
    let dibujado = null; // cuadro del contador que tiene pintado ahora
    return {
        width: TAM,
        height: TAM,
        data: new Uint8Array(TAM * TAM * 4),
        render() {
            const quieto = menosMovimiento();
            const cuadro = quieto ? 0 : cuadroSprites;
            if (cuadro === dibujado) return false;
            dibujado = cuadro;
            const t = ((cuadro * 1000 / CUADROS_POR_SEGUNDO) % duracionMs) / duracionMs;
            ctx.clearRect(0, 0, TAM, TAM);
            // Los dibujos de abajo están escritos en coordenadas de un
            // lienzo de 48, que es el tamaño que tenían cuando se hicieron.
            // Al agrandar el raster se escala el CONTEXTO en vez de
            // reescribir seis dibujos a mano: el resultado es idéntico, y
            // una conversión hecha en seis sitios es una conversión que
            // alguien va a olvidar en el séptimo.
            ctx.save();
            ctx.scale(TAM / LADO_BASE, TAM / LADO_BASE);
            // HALO antes del dibujo. El fondo de este mapa es una foto
            // aérea: verde, ocre y sombra, todo a la vez y distinto en cada
            // parcela. Ningún tono aguanta ahí por sí solo —de ahí el
            // "las mangueras y aspersores no se ven"—, así que el contraste
            // lo pone un contorno claro y no un color más saturado, que es
            // además lo que pide el sistema de diseño (mate, nunca
            // saturado directo).
            //
            // Tres pasadas: la sombra de canvas es suave y una sola deja un
            // halo que se pierde al reducir el icono. La cuarta pasada va
            // sin sombra para que el dibujo quede nítido encima de su halo.
            ctx.shadowColor = RIEGO_HALO;
            ctx.shadowBlur = 4;
            for (let i = 0; i < 3; i += 1) pintar(ctx, t);
            ctx.shadowBlur = 0;
            pintar(ctx, t);
            ctx.restore();
            this.data = ctx.getImageData(0, 0, TAM, TAM).data;
            return true;
        },
        _canvas: c,
    };
}

// ── Los dibujos ─────────────────────────────────────────────────────────────
//
// TODAS las coordenadas de aquí abajo van en el lienzo de LADO_BASE (48), no
// en el de TAM. `render()` escala el contexto antes de llamarlas, así que un
// `TAM / 2` aquí valdría el doble de lo que debe y el dibujo se saldría por
// abajo y por la derecha — que es exactamente lo que pasó al agrandar el
// raster: las gotas se convirtieron en barras azules cortadas y los emisores
// en cuadraditos sueltos por el suelo.
//
// Silueta sólida y no línea de un píxel: al tamaño real de un sprite sobre el
// mapa un trazo delgado se difumina en un borrón sin forma (la misma lección
// de poiIconos.js). Se dibujan en gris azulado neutro y el COLOR de sector lo
// pone la capa con `icon-color`, para no hornear una paleta en el pixel.

// Los colores NO viven aquí: son los de la paleta validada del proyecto, la
// misma que pinta los sectores en el mapa (`components/graficas/paleta.js`).
const TINTA = RIEGO_TINTA;
const AGUA = RIEGO_AGUA;

// El SUELO del sprite. Las capas llevan `icon-anchor: bottom`, así que
// este borde del lienzo es la línea donde la pieza toca la tierra. Todo lo
// que se dibuje debe apoyarse aquí y crecer hacia arriba.
//
// No era así: el goteo tenía el emisor arriba y la gota cayendo hacia el
// suelo desde el aire. De ahí "los traga el suelo": la figura estaba a la
// altura equivocada.
//
// Esto vale ya SOLO para `riego-cinta` (la gota animada de la vista de
// lejos). El aspersor pasó a verse desde arriba y usa `CEN`, no `SUELO`
// — ver `abanico` más abajo para por qué.
const SUELO = LADO_BASE;
const EJE = LADO_BASE / 2;

/** Rectángulo con esquinas redondeadas. `roundRect` no está en todos los
 *  navegadores que hay que cubrir, así que se dibuja a mano. */
const redondeado = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
};

function gota(ctx, t) {
    // ── Un gotero, no una bola ─────────────────────────────────────────
    //
    // Era un círculo macizo de tinta con su gota debajo, y repetido a lo
    // largo de la cinta y ampliado al acercarse daba columnas de bolas
    // oscuras: no se leía como riego, se leía como suciedad alineada.
    //
    // Un gotero de verdad es una pieza pequeña EN la manguera. Lo que tiene
    // que verse es el AGUA —la gota y la mancha que moja—, que es de lo que
    // trata el goteo; el emisor es un detalle, y se dibuja como tal.
    const yGotero = SUELO - 11;

    // La mancha mojada, primero: va debajo de todo.
    ctx.globalAlpha = 0.30 + 0.18 * t;
    ctx.fillStyle = RIEGO_AGUA;
    ctx.beginPath();
    ctx.ellipse(EJE, SUELO - 3, 4.5 + 3.5 * t, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // El emisor: una pastilla pequeña, del gris del resto del equipo, no
    // una mancha negra.
    ctx.fillStyle = RIEGO_METAL;
    redondeado(ctx, EJE - 2.5, yGotero - 2, 5, 4, 1.5);

    // La gota, que es lo que se tiene que ver.
    const y = yGotero + 3 + t * 5;
    ctx.globalAlpha = 1 - t * 0.55;
    ctx.fillStyle = RIEGO_AGUA;
    ctx.beginPath();
    // Forma de lágrima: punta arriba, panza abajo.
    ctx.moveTo(EJE, y - 3.4);
    ctx.quadraticCurveTo(EJE + 2.4, y - 0.6, EJE + 2.4, y + 0.4);
    ctx.quadraticCurveTo(EJE + 2.4, y + 3.0, EJE, y + 3.0);
    ctx.quadraticCurveTo(EJE - 2.4, y + 3.0, EJE - 2.4, y + 0.4);
    ctx.quadraticCurveTo(EJE - 2.4, y - 0.6, EJE, y - 3.4);
    ctx.fill();
    ctx.globalAlpha = 1;
}

// ── El aspersor, VISTO DESDE ARRIBA ─────────────────────────────────────
//
// Era un dibujo de PERFIL (tubo, cabeza y un chorro barriendo), con la capa
// puesta en `icon-pitch-alignment: viewport` e `icon-anchor: bottom` para
// que se viera de pie. Es exactamente la configuración que ya se había
// corregido en los goteros por producir el mismo defecto: cientos de
// figuras encarando la cámara, las de las filas que se alejan se apilan en
// columnas y se leen como tubos cruzando la parcela en diagonal.
//
// Reportado tal cual: "los aspersores no recibieron su rework o remake
// visual". No lo habían recibido: seguían con el dibujo y la alineación
// viejos.
//
// Desde arriba, un aspersor es lo que de verdad interesa de él en un plano:
// DÓNDE cae su agua. Así que se dibuja el círculo que moja, los chorros
// girando y la cabeza en el centro — la misma lectura que ya tiene el
// gotero, a otra escala, y las dos pegadas al suelo (`pitch-alignment:
// map`, `anchor: center`), que es lo que quita las columnas.
const CEN = LADO_BASE / 2;   // el centro del lienzo: aquí va la cabeza

function abanico(ctx, t) {
    const giro = t * Math.PI * 2;

    // Lo que moja, de fuera hacia dentro. Dos anillos en vez de un degradado
    // radial: `createRadialGradient` en un sprite de 48 px se ve como una
    // mancha sucia, y estos dos escalones leen como "aquí llega el agua, y
    // aquí llega más".
    // Alfas BAJAS a propósito. Un reparto de aspersión se traslapa por
    // diseño (es lo que evita las franjas secas), así que en pantalla hay
    // discos encima de discos: con los valores altos del primer intento
    // toda la zona quedaba como una mancha azul opaca y no se podía contar
    // cuántos aspersores hay ni ver el reparto de mecates de debajo. Así el
    // traslape se LEE como traslape.
    ctx.fillStyle = AGUA;
    ctx.globalAlpha = 0.10;
    ctx.beginPath(); ctx.arc(CEN, CEN, 20, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.16;
    ctx.beginPath(); ctx.arc(CEN, CEN, 13, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;

    // El filo del alcance, a rayas: marca hasta dónde llega SIN parecer una
    // superficie sólida (que es lo que dicen los rellenos de los mecates).
    ctx.strokeStyle = AGUA;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath(); ctx.arc(CEN, CEN, 20, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Los cuatro chorros, girando. Curvados en el sentido del giro: un radio
    // recto se lee como una mira de puntería, no como agua saliendo.
    ctx.strokeStyle = AGUA;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i += 1) {
        const a = giro + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(CEN + Math.cos(a) * 4.5, CEN + Math.sin(a) * 4.5);
        ctx.quadraticCurveTo(
            CEN + Math.cos(a + 0.28) * 13, CEN + Math.sin(a + 0.28) * 13,
            CEN + Math.cos(a + 0.62) * 19, CEN + Math.sin(a + 0.62) * 19);
        ctx.stroke();
        // La gota del extremo: lo que de verdad cae al suelo.
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = AGUA;
        ctx.beginPath();
        ctx.arc(CEN + Math.cos(a + 0.62) * 19, CEN + Math.sin(a + 0.62) * 19,
                1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    // La cabeza: la pieza que se compra y se atornilla. Del gris del resto
    // del equipo, para que se lea como hierro y no como más agua.
    ctx.fillStyle = RIEGO_METAL;
    ctx.beginPath(); ctx.arc(CEN, CEN, 4.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TINTA;
    ctx.beginPath(); ctx.arc(CEN, CEN, 2.6, 0, Math.PI * 2); ctx.fill();
    // El brillo del agua saliendo por la boquilla.
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(CEN, CEN, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
}

// ── El equipo y el gotero, en VECTOR ────────────────────────────────────────
//
// Las piezas que no se mueven se dibujan una sola vez con trazos vectoriales
// (`Path2D`, la misma sintaxis que el `d` de un SVG) a resolución alta, y se
// registran como imagen quieta. Antes pasaban por `spriteAnimado`, que para
// un dibujo estático pedía repintar el mapa en CADA cuadro, y a 48 px
// escalados hasta ×2.8 se veían dentadas y como manchas grises.
//
// Unidades de diseño = píxeles CSS con `icon-size` 1. El borde de ABAJO del
// lienzo es el suelo (`icon-anchor: bottom`).
const RES_VECTOR = 6;

// ── Y el aspersor DE ALZADO, solo de cerca ──────────────────────────────
//
// El de arriba (`abanico`) se ve en planta y es lo correcto de lejos: un
// aspersor en un plano es DÓNDE cae su agua, y pegado al suelo
// (`pitch-alignment: map`) no se apila en columnas al inclinar la cámara —
// que fue el defecto que hizo cambiarlo en su momento.
//
// Pero de cerca se pidió lo contrario: "el aspersor actual parece más vista
// aérea que un aspersor sprite 3D". Y las dos cosas tienen razón, porque no
// hablan del mismo zoom: mirando la parcela entera lo que importa es el
// reparto del agua; con la cámara encima de una pieza, lo que importa es la
// PIEZA.
//
// Así que no se sustituye: se SUMA. El disco sigue en el suelo y, a partir
// de z19, encima de él aparece la cabeza de pie (`icon-anchor: bottom`,
// `pitch-alignment: viewport`), como una figura plantada en su punto. Las
// columnas no vuelven porque a ese zoom caben unas pocas en pantalla, no los
// cientos que las producían.
// `chorro: false` para el modelo 3D: ahí el agua la dibujan los chorros
// animados de la escena (equipoModelos3d.js::chorros), y un chorro pintado
// y quieto en la textura se leería como un tercero que no se mueve.
function alzadoAspersor(ctx, t) {
    const barrido = Math.sin(t * Math.PI * 2);
    const base = SUELO - 2;      // donde la pieza toca la tierra
    const alto = LADO_BASE * 0.46;

    // La sombra en el suelo: sin ella la pieza flota.
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    ctx.ellipse(EJE, base, 7, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // El vástago, con su brida abajo — lo que se atornilla a la tubería.
    ctx.fillStyle = RIEGO_METAL;
    ctx.fillRect(EJE - 1.6, base - alto, 3.2, alto);
    ctx.fillRect(EJE - 4.5, base - 3, 9, 3);
    // Un filo claro a un lado: es lo que da el volumen de tubo y no de raya.
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = RIEGO_HALO;
    ctx.fillRect(EJE - 1.6, base - alto, 1.1, alto);
    ctx.globalAlpha = 1;

    // La cabeza giratoria.
    ctx.fillStyle = RIEGO_METAL;
    ctx.beginPath();
    ctx.arc(EJE, base - alto, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    ctx.arc(EJE, base - alto, 1.7, 0, Math.PI * 2);
    ctx.fill();

    // El chorro, barriendo de un lado a otro. Una parábola: el agua sale
    // hacia arriba y cae — una recta se leería como un puntero láser.
    const dir = barrido >= 0 ? 1 : -1;
    const alcance = 9 + Math.abs(barrido) * 7;
    ctx.strokeStyle = AGUA;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(EJE + dir * 3, base - alto - 1);
    ctx.quadraticCurveTo(
        EJE + dir * (alcance * 0.6), base - alto - 7,
        EJE + dir * alcance, base - alto * 0.35);
    ctx.stroke();
    // Las gotas que ya van cayendo.
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = AGUA;
    for (const k of [0.55, 0.85]) {
        ctx.beginPath();
        ctx.arc(EJE + dir * alcance * k, base - alto * (0.55 - k * 0.3), 1.2, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
}

// ── La cabeza del aspersor para el modelo 3D ───────────────────────────
//
// No es el de la capa plana: aquél es un vástago de 3 px con una bolita,
// pensado para leerse de lejos sobre la foto, y plantado en 3D encima del
// maíz no se distinguía de una mata ("mejora los aspersores, exagéralos
// tantito"). Éste es un aspersor de impacto de verdad —vástago, cabezal,
// boquilla y brazo—, más grueso y con un filo claro alrededor para
// despegarse del cultivo. El agua no va aquí: la ponen los chorros
// animados (utils/equipoModelos3d.js::chorros), que salen de su cabezal.
//
// Dónde queda el cabezal, en fracción del alto del lienzo contada desde el
// suelo: los chorros arrancan a esa altura del modelo.
const Y_CABEZAL = 20;
export const FRACCION_CABEZAL_ASPERSOR = (LADO_BASE - Y_CABEZAL) / LADO_BASE;

function cabezaAspersor3d(ctx) {
    const base = SUELO - 2;
    // Primero el FILO claro de todo el contorno, luego la pieza encima.
    const figura = (grosorExtra) => {
        ctx.lineCap = 'round';
        // Vástago.
        ctx.lineWidth = 5 + grosorExtra;
        ctx.beginPath(); ctx.moveTo(EJE, base); ctx.lineTo(EJE, Y_CABEZAL); ctx.stroke();
        // Boquilla, hacia fuera y arriba.
        ctx.lineWidth = 3.2 + grosorExtra;
        ctx.beginPath(); ctx.moveTo(EJE + 5, Y_CABEZAL - 1); ctx.lineTo(EJE + 14, Y_CABEZAL - 6); ctx.stroke();
        // Brazo de impacto.
        ctx.lineWidth = 1.8 + grosorExtra;
        ctx.beginPath(); ctx.moveTo(EJE - 3, Y_CABEZAL - 3); ctx.lineTo(EJE + 11, Y_CABEZAL - 11); ctx.stroke();
    };
    ctx.strokeStyle = RIEGO_HALO;
    ctx.globalAlpha = 0.9;
    figura(3);
    ctx.fillStyle = RIEGO_HALO;
    redondeado(ctx, EJE - 9, Y_CABEZAL - 6, 18, 12, 4);
    ctx.globalAlpha = 1;

    // Sombra en el suelo.
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    ctx.ellipse(EJE, base, 9, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = RIEGO_METAL;
    figura(0);
    // Brida donde se atornilla a la tubería.
    ctx.fillStyle = RIEGO_METAL;
    ctx.fillRect(EJE - 5.5, base - 3.5, 11, 3.5);
    // El cabezal: del azul del agua, para que se lea "esto riega" y no
    // "otra mata".
    ctx.fillStyle = AGUA;
    ctx.strokeStyle = TINTA;
    ctx.lineWidth = 1.2;
    redondeado(ctx, EJE - 7.5, Y_CABEZAL - 4.5, 15, 9, 3);
    ctx.stroke();
    // Remate giratorio.
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    ctx.arc(EJE, Y_CABEZAL - 5, 2.2, 0, Math.PI * 2);
    ctx.fill();
}

function lienzoVectorial(ancho, alto, dibujar) {
    const c = document.createElement('canvas');
    c.width = Math.round(ancho * RES_VECTOR);
    c.height = Math.round(alto * RES_VECTOR);
    const ctx = c.getContext('2d');
    ctx.scale(RES_VECTOR, RES_VECTOR);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    dibujar(ctx);
    return c;
}

function spriteVectorial(ancho, alto, dibujar) {
    const c = lienzoVectorial(ancho, alto, dibujar);
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    return { width: c.width, height: c.height, data: new Uint8Array(data.buffer) };
}

const trazo = (ctx, d, { relleno, linea, grosor = 1, alfa = 1 } = {}) => {
    const p = new Path2D(d);
    ctx.globalAlpha = alfa;
    if (relleno) { ctx.fillStyle = relleno; ctx.fill(p); }
    if (linea) { ctx.strokeStyle = linea; ctx.lineWidth = grosor; ctx.stroke(p); }
    ctx.globalAlpha = 1;
};
const degradado = (ctx, x0, y0, x1, y1, paradas) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    paradas.forEach(([o, c]) => g.addColorStop(o, c));
    return g;
};
const sombraSuelo = (ctx, cx, cy, rx, ry) => {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#0B1216';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
};
// Contorno blanco de todo el dibujo: sobre foto aérea ningún tono se sostiene
// solo (ver el HALO de `spriteAnimado`). Se dibuja la silueta ampliada.
const conHalo = (dibujar) => (ctx) => {
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,0.95)';
    ctx.shadowBlur = 2.2;
    dibujar(ctx);
    ctx.restore();
    dibujar(ctx);
};

/** Cabezal de pozo: brocal de concreto, tubo de descarga, manómetro y la
 *  salida del agua. Lo que se ve de una bomba sumergible es su pozo. */
const dibujoBomba = conHalo((ctx) => {
    sombraSuelo(ctx, 24, 45.5, 17, 2.8);
    // Brocal.
    trazo(ctx, 'M9 34 L9 43 A15 4 0 0 0 39 43 L39 34 Z', {
        relleno: degradado(ctx, 9, 0, 39, 0, [[0, '#8C948E'], [0.45, '#C9CEC8'], [1, '#7F8781']]),
    });
    trazo(ctx, 'M9 34 A15 4 0 0 1 39 34 A15 4 0 0 1 9 34 Z', { relleno: '#D9DDD7', linea: '#8C948E', grosor: 0.8 });
    trazo(ctx, 'M15 34 A9 2.2 0 0 1 33 34 A9 2.2 0 0 1 15 34 Z', { relleno: '#24313A' });
    // Tubo de descarga que sube del pozo y gira hacia la salida.
    const metal = degradado(ctx, 21, 0, 27, 0, [[0, '#6C777B'], [0.5, '#B7C0C2'], [1, '#5F696D']]);
    trazo(ctx, 'M21.5 35 L21.5 13 Q21.5 8 26.5 8 L38 8 L38 14 L28.5 14 Q27 14 27 15.5 L27 35 Z', { relleno: metal });
    // Brida y válvula.
    trazo(ctx, 'M19 29 h10 v3.2 h-10 Z', { relleno: '#4E585C' });
    trazo(ctx, 'M24.2 21 m-3.6 0 a3.6 3.6 0 1 0 7.2 0 a3.6 3.6 0 1 0 -7.2 0', { relleno: RIEGO_METAL, linea: '#3E474B', grosor: 0.8 });
    trazo(ctx, 'M24.2 17.8 V24.2 M21 21 H27.4', { linea: '#2D3437', grosor: 0.9 });
    // Salida con agua.
    trazo(ctx, 'M37 6.8 h4.2 v8.4 h-4.2 Z', { relleno: '#4E585C' });
    trazo(ctx, 'M41.5 9 Q45.5 11 44.2 17 Q43.6 20 42 20.5', { linea: RIEGO_AGUA, grosor: 2.2 });
    trazo(ctx, 'M42.6 23 q1.6 2.2 0 3.6 q-1.6 -1.4 0 -3.6 Z', { relleno: RIEGO_AGUA });
    // Manómetro.
    trazo(ctx, 'M21.5 12 h-4', { linea: '#4E585C', grosor: 1.4 });
    trazo(ctx, 'M13 12 m-4.6 0 a4.6 4.6 0 1 0 9.2 0 a4.6 4.6 0 1 0 -9.2 0', { relleno: '#FFFFFF', linea: '#4E585C', grosor: 1.1 });
    trazo(ctx, 'M13 12 L15.6 9.8', { linea: '#A33C1F', grosor: 0.9 });
});

/** Controlador solar: gabinete sobre poste, con visor y luces de estado. */
const dibujoControlador = conHalo((ctx) => {
    sombraSuelo(ctx, 24, 45.5, 10, 2.2);
    trazo(ctx, 'M22.3 24 h3.4 v21 h-3.4 Z', {
        relleno: degradado(ctx, 22, 0, 26, 0, [[0, '#6C777B'], [0.5, '#B7C0C2'], [1, '#5F696D']]),
    });
    trazo(ctx, 'M18 44.2 h12 v1.8 h-12 Z', { relleno: '#4E585C' });
    // Gabinete con su tejadillo.
    trazo(ctx, 'M9.5 7 Q9.5 5 11.5 5 H36.5 Q38.5 5 38.5 7 V25 Q38.5 27 36.5 27 H11.5 Q9.5 27 9.5 25 Z', {
        relleno: degradado(ctx, 0, 5, 0, 27, [[0, '#46565E'], [1, '#27323A']]),
        linea: '#1B2328', grosor: 0.8,
    });
    trazo(ctx, 'M7.5 5.6 Q7.5 3 10 3 H38 Q40.5 3 40.5 5.6 V6.4 H7.5 Z', { relleno: '#5E6F77' });
    // Visor.
    trazo(ctx, 'M13 9.2 h22 v8.4 h-22 Z', { relleno: '#8FD0EA', linea: '#1B2328', grosor: 0.7 });
    trazo(ctx, 'M15.2 11.6 h9 M15.2 14.6 h13.5', { linea: '#1F4A5E', grosor: 1.1 });
    // Luces: carga, bombeo, falla.
    [['#6FBF73', 16.5], ['#E3B04B', 24], ['#56636A', 31.5]].forEach(([c, x]) => {
        trazo(ctx, `M${x} 22 m-1.8 0 a1.8 1.8 0 1 0 3.6 0 a1.8 1.8 0 1 0 -3.6 0`, { relleno: c });
    });
});

/** Una FILA de `n` módulos sobre su estructura, vista de tres cuartos.
 *  Un sprite por fila y no uno por panel: doce íconos de panel encimados
 *  eran la "maraña achocada" de la captura. */
const MODULO_ANCHO = 13;
const anchoArreglo = (n) => n * MODULO_ANCHO + 10;
const dibujoArreglo = (n) => conHalo((ctx) => {
    const ancho = anchoArreglo(n);
    const x0 = 4;
    const fin = x0 + n * MODULO_ANCHO;
    sombraSuelo(ctx, ancho / 2 + 2, 36, ancho / 2 - 1, 2.6);
    const acero = degradado(ctx, 0, 0, 0, 38, [[0, '#A9B2B4'], [1, '#6C767A']]);
    // Patas traseras (altas) y delanteras (bajas).
    for (let i = 0; i <= n; i += Math.max(1, n)) {
        const x = x0 + i * MODULO_ANCHO;
        trazo(ctx, `M${x + 4.5} 9 L${x + 4.5} 37`, { linea: '#5F696D', grosor: 1.6 });
    }
    // Módulos: paralelogramo inclinado, celdas y reflejo.
    for (let i = 0; i < n; i += 1) {
        const a = x0 + i * MODULO_ANCHO + 0.5;
        const b = a + MODULO_ANCHO - 1;
        const cuerpo = `M${a + 4} 6 L${b + 4} 6 L${b} 27 L${a} 27 Z`;
        trazo(ctx, cuerpo, {
            relleno: degradado(ctx, 0, 6, 0, 27, [[0, '#5B93BD'], [0.55, RIEGO_PANEL], [1, '#264A66']]),
            linea: '#D7DEE1', grosor: 1,
        });
        // Rejilla de celdas: 2 columnas × 4 filas.
        const celdas = [];
        const mid = (a + b) / 2;
        celdas.push(`M${mid + 4} 6 L${mid} 27`);
        for (let k = 1; k < 4; k += 1) {
            const y = 6 + (21 * k) / 4;
            const dx = 4 * (1 - k / 4);
            celdas.push(`M${a + dx} ${y} L${b + dx} ${y}`);
        }
        trazo(ctx, celdas.join(' '), { linea: 'rgba(255,255,255,0.38)', grosor: 0.6 });
        trazo(ctx, `M${a + 4.6} 6.6 L${a + 8.5} 6.6 L${a + 3.2} 20 Z`, { relleno: '#FFFFFF', alfa: 0.18 });
    }
    // Riel delantero y sus patas.
    trazo(ctx, `M${x0 - 0.5} 27 H${fin + 0.5} V29.6 H${x0 - 0.5} Z`, { relleno: acero });
    for (let i = 0; i <= n; i += Math.max(1, n)) {
        const x = x0 + i * MODULO_ANCHO;
        trazo(ctx, `M${x} 29.6 L${x} 37`, { linea: '#4E585C', grosor: 1.8 });
    }
    if (n > 1) {
        for (let i = 1; i < n; i += 1) {
            const x = x0 + i * MODULO_ANCHO;
            trazo(ctx, `M${x} 29.6 L${x} 37`, { linea: '#4E585C', grosor: 1.2 });
        }
    }
});

/**
 * La CARA de una fila de `n` módulos, vista de frente y sin perspectiva:
 * es la textura que se pega a la placa inclinada del modelo 3D
 * (utils/equipoModelos3d.js). Mismo azul, mismas celdas y mismo reflejo
 * que `dibujoArreglo`, para que la placa se vea como el sprite y no como
 * otra cosa; la perspectiva la pone la escena, no el dibujo.
 *
 * Proporción REAL del módulo: 1.134 de ancho por 2.278 de alto (la ficha
 * del catálogo), o sea 1 : 2. Cada módulo va a 34 × 68 px con su brida.
 */
const MODULO_CARA_W = 34;
const MODULO_CARA_H = 68;
const anchoCara = (n) => n * MODULO_CARA_W + (n - 1) * 1;
const dibujoCaraModulos = (n) => (ctx) => {
    for (let i = 0; i < n; i += 1) {
        const a = i * (MODULO_CARA_W + 1);
        const b = a + MODULO_CARA_W;
        trazo(ctx, `M${a} 0 H${b} V${MODULO_CARA_H} H${a} Z`, {
            relleno: degradado(ctx, 0, 0, 0, MODULO_CARA_H, [[0, '#5B93BD'], [0.55, RIEGO_PANEL], [1, '#264A66']]),
            linea: '#D7DEE1', grosor: 1.2,
        });
        // Rejilla de celdas: 2 columnas × 6 filas, como un módulo real de
        // 12 celdas por columna leído a esta escala.
        const celdas = [`M${(a + b) / 2} 0 V${MODULO_CARA_H}`];
        for (let k = 1; k < 6; k += 1) celdas.push(`M${a} ${(MODULO_CARA_H * k) / 6} H${b}`);
        trazo(ctx, celdas.join(' '), { linea: 'rgba(255,255,255,0.38)', grosor: 0.7 });
        trazo(ctx, `M${a + 2} 2 L${a + 12} 2 L${a + 2} 26 Z`, { relleno: '#FFFFFF', alfa: 0.18 });
    }
};

/** Gotero visto desde ARRIBA: la mancha que moja y el emisor en el centro.
 *  Se pega al suelo (`icon-pitch-alignment: map`); parado de frente a la
 *  cámara, cientos de ellos a lo largo de cada cinta se apilaban en columnas
 *  que se leían como tubos cruzando la parcela en diagonal. */
// ── El gotero, más legible ──────────────────────────────────────────────
//
// Eran tres círculos concéntricos de 16 px: a tamaño real se leía como un
// punto azul con un ojo blanco, y con decenas en fila la cinta parecía una
// tira de remaches. Reportado: "las goteras precisamente no se entienden
// del todo, mejora su diseño".
//
// Lo que tiene que decir la figura es "de aquí sale agua y moja ESTE
// pedazo". Así que: la mancha mojada con su filo (que es lo grande), el
// bulbo de humedad más oscuro justo debajo del emisor, y el emisor como
// una pieza de hierro pequeña con el brillo del agua. Lienzo de 20 en vez
// de 16 para que quepan los tres planos sin que se toquen.
const dibujoGotero = (ctx) => {
    const c = 10;
    // La mancha mojada.
    ctx.fillStyle = RIEGO_AGUA;
    ctx.globalAlpha = 0.20;
    ctx.beginPath(); ctx.arc(c, c, 9, 0, Math.PI * 2); ctx.fill();
    // Su filo, que es lo que la separa del suelo de la foto aérea.
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = RIEGO_AGUA;
    ctx.beginPath(); ctx.arc(c, c, 9, 0, Math.PI * 2); ctx.stroke();
    // El bulbo: donde el agua de verdad empapa.
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(c, c, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // El emisor, del gris del equipo — igual que la cabeza del aspersor,
    // para que las dos piezas se lean como piezas y no como más agua.
    ctx.fillStyle = RIEGO_METAL;
    ctx.beginPath(); ctx.arc(c, c, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1F4A5E';
    ctx.beginPath(); ctx.arc(c, c, 1.6, 0, Math.PI * 2); ctx.fill();
    // El brillo del agua saliendo.
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(c - 0.5, c - 0.6, 0.85, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
};

// El tamaño y el dibujo de cada sprite vectorial, en un solo sitio: de aquí
// salen tanto la imagen que se registra en MapLibre (`VECTORIALES`) como el
// lienzo que se pega a una textura en 3D (`lienzoDeSprite`). Separarlos era
// garantizar que el plano y el terreno acabaran enseñando cosas distintas.
const FORMAS = {
    'riego-bomba': [48, 48, () => dibujoBomba],
    'riego-controlador': [48, 48, () => dibujoControlador],
    'riego-gotero': [20, 20, () => dibujoGotero],
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [
        `riego-estructura-${n}`, [anchoArreglo(n), 40, () => dibujoArreglo(n)],
    ])),
    // Solo para la textura del modelo 3D: no se registra en MapLibre (ver
    // `VECTORIALES`, que filtra por prefijo).
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [
        `riego-cara-modulos-${n}`, [anchoCara(n), MODULO_CARA_H, () => dibujoCaraModulos(n)],
    ])),
    // La cabeza del aspersor para el modelo 3D (ver `cabezaAspersor3d`).
    // El animado sigue siendo el de la capa plana.
    'riego-aspersor-alzado-quieto': [LADO_BASE, LADO_BASE, () => cabezaAspersor3d],
};

const VECTORIALES = Object.fromEntries(Object.entries(FORMAS)
    .filter(([id]) => !id.startsWith('riego-cara-') && !id.endsWith('-quieto'))
    .map(([id, [w, h, dib]]) => [id, () => spriteVectorial(w, h, dib())]));

const LIENZOS = Object.fromEntries(Object.entries(FORMAS).map(
    ([id, [w, h, dib]]) => [id, () => lienzoVectorial(w, h, dib())]));

const DIBUJOS = {
    'riego-cinta': { pintar: gota, duracionMs: 1400 },
    'riego-aspersor': { pintar: abanico, duracionMs: 2000 },
    // De pie, para la vista de cerca (ver `alzadoAspersor`).
    'riego-aspersor-alzado': { pintar: alzadoAspersor, duracionMs: 2600 },
    // El equipo (bomba, controlador, filas de paneles) y el gotero visto
    // desde arriba ya no están aquí: son vectoriales y quietos, ver
    // `VECTORIALES` más arriba.
};

/** El id de sprite que le toca a cada `properties.tipo` del trazado.
 *
 *  `estructura` NO sale de aquí: son cuatro sprites (`riego-estructura-1`
 *  a `-4`, arriba), uno por cuántos paneles carga esa fila
 *  (`properties.n`, puesto en trazado.py), y esa cuenta la resuelve
 *  directamente la expresión de la capa (ver MapView.jsx, capa
 *  `riego-equipo`), no esta tabla plana de un solo valor por tipo. */
export const SPRITE_POR_TIPO = {
    cinta: 'riego-cinta',
    aspersor: 'riego-aspersor',
    bomba: 'riego-bomba',
    controlador: 'riego-controlador',
};

/**
 * El MISMO dibujo, pero en un lienzo, para poder pegarlo en una textura.
 *
 * Lo usa utils/equipoModelos3d.js: con relieve, las piezas del equipo se
 * dibujan dentro de la escena 3D —para que midan sus metros de verdad y no
 * dependan del maquetado de teselas— pero con ESTE dibujo, no con un modelo
 * aparte. Pedido explícito: "vuelve al modelo 2d sprite con perspectiva para
 * la infraestructura, no me gustaron tus modelos 3d, solamente haz a escala
 * bien los paneles y que se acoplen".
 *
 * Así que el dibujo es uno solo y vive aquí: el plano y el del terreno no
 * pueden divergir, que es lo que pasa en cuanto hay dos.
 *
 * `null` si ese id no es de los vectoriales (los animados no valen: una
 * textura por cuadro sería repintar el mapa entero sesenta veces por
 * segundo).
 */
export function lienzoDeSprite(id) {
    const hacer = LIENZOS[id];
    return hacer ? hacer() : null;
}

const mapaVivo = (mapa) => Boolean(mapa && mapa.style);

/**
 * Registra los sprites en el mapa. Idempotente: se puede llamar en cada
 * cambio de estilo sin duplicar nada (`hasImage` lo evita), que es lo que
 * hace falta porque un cambio de capa base tira todas las imágenes.
 */
export function registrarSpritesRiego(mapa) {
    if (!mapaVivo(mapa)) return;
    Object.entries(VECTORIALES).forEach(([id, crear]) => {
        if (mapa.hasImage?.(id)) return;
        mapa.addImage(id, crear(), { pixelRatio: RES_VECTOR });
    });
    Object.entries(DIBUJOS).forEach(([id, { pintar, duracionMs }]) => {
        if (VECTORIALES[id] || mapa.hasImage?.(id)) return;
        mapa.addImage(id, spriteAnimado(mapa, id, pintar, { duracionMs }),
                      { pixelRatio: 2 });
    });
}

/** Quita los sprites. Se llama al desmontar para no dejar `render()`
 *  corriendo contra un mapa que ya no se mira. */
export function quitarSpritesRiego(mapa) {
    if (!mapaVivo(mapa)) return;
    [...Object.keys(DIBUJOS), ...Object.keys(VECTORIALES)].forEach((id) => {
        if (mapa.hasImage?.(id)) mapa.removeImage(id);
    });
}
