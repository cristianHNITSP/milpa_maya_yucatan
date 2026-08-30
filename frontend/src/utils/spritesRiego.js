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
// MapLibre admite imágenes con `render()` (StyleImageInterface): se llama por
// cuadro y, devolviendo `true`, el mapa se repinta. Con eso el goteo gotea y
// el aspersor barre — pero OJO, cada `true` fuerza un repintado del mapa
// entero, así que:
//
//   · la animación se apaga cuando la capa no se ve (`detener`), y
//   · con `prefers-reduced-motion` el sprite se queda quieto en su primer
//     fotograma. La sectorización se sigue leyendo por color, que es la
//     información; el movimiento solo la subraya.

import { RIEGO_AGUA, RIEGO_HALO, RIEGO_TINTA } from '../components/graficas/paleta';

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
const CUADROS_POR_SEGUNDO = 12;    // suficiente para leerse, barato de pintar

/** ¿El sistema pidió menos movimiento? Se consulta en cada registro y no una
 *  sola vez: la preferencia se puede cambiar con la app abierta. */
const menosMovimiento = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function lienzo() {
    const c = document.createElement('canvas');
    c.width = c.height = TAM;
    return [c, c.getContext('2d')];
}

/** Imagen animada para MapLibre. `pintar(ctx, t)` recibe t en [0,1). */
function spriteAnimado(mapa, id, pintar, { duracionMs = 1200 } = {}) {
    const [c, ctx] = lienzo();
    let inicio = null;
    return {
        width: TAM,
        height: TAM,
        data: new Uint8Array(TAM * TAM * 4),
        onAdd() { inicio = performance.now(); },
        render() {
            const quieto = menosMovimiento();
            const t = quieto
                ? 0
                : ((performance.now() - (inicio ?? 0)) % duracionMs) / duracionMs;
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
            // Devolver `false` cuando no hay movimiento evita que el mapa se
            // repinte sesenta veces por segundo para dibujar lo mismo.
            return !quieto;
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
// No era así: el aspersor se dibujaba centrado en el lienzo, o sea flotando
// media altura por encima del terreno, y el goteo tenía el emisor arriba y
// la gota cayendo hacia el suelo desde el aire. De ahí "salen cosas del
// suelo" y "los traga el suelo": las dos figuras estaban a la altura
// equivocada.
const SUELO = LADO_BASE;
const EJE = LADO_BASE / 2;

function gota(ctx, t) {
    // La manguera de goteo va TENDIDA en la tierra, así que el gotero está
    // a ras de suelo y la gota cae un palmo, no medio lienzo. La línea de
    // la capa `riego-lineas` es la manguera; esto solo marca dónde gotea.
    const yGotero = SUELO - 12;

    // El gotero: un cuerpecito sobre la manguera. Redondo y no un
    // rectángulo — el rectángulo, repetido por toda la parcela, se leía
    // como cuadraditos sueltos tirados por el suelo.
    ctx.fillStyle = TINTA;
    ctx.beginPath();
    ctx.arc(EJE, yGotero, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // La gota: cae del gotero al suelo y se desvanece al llegar.
    const y = yGotero + 2 + t * 6;
    ctx.globalAlpha = 1 - t * 0.8;
    ctx.fillStyle = AGUA;
    ctx.beginPath();
    ctx.ellipse(EJE, y, 2.6, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // La mancha mojada, que es de lo que trata el goteo: el agua no cae en
    // un punto, moja una banda.
    ctx.globalAlpha = 0.35 * t;
    ctx.beginPath();
    ctx.ellipse(EJE, SUELO - 3, 7 * t + 3, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
}

function abanico(ctx, t) {
    // Un aspersor está LEVANTADO sobre su tubo: eso es lo que lo distingue
    // del goteo de un vistazo, y es lo que se pidió ver.
    const yCabeza = SUELO - 26;

    // El tubo, desde la tierra.
    ctx.strokeStyle = TINTA;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(EJE, SUELO - 1);
    ctx.lineTo(EJE, yCabeza);
    ctx.stroke();

    // La base, para que se apoye y no parezca clavado en el aire.
    ctx.beginPath();
    ctx.ellipse(EJE, SUELO - 1.5, 5, 2, 0, 0, Math.PI * 2);
    ctx.fillStyle = TINTA;
    ctx.fill();

    // La cabeza.
    ctx.beginPath();
    ctx.arc(EJE, yCabeza, 4, 0, Math.PI * 2);
    ctx.fill();

    // El chorro, barriendo de lado a lado como uno de impacto de verdad.
    // Sale HACIA ARRIBA y cae, que es como riega: un rayo recto horizontal
    // no se leía como agua.
    const barrido = Math.sin(t * Math.PI * 2);
    ctx.strokeStyle = AGUA;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(EJE, yCabeza - 2);
    ctx.quadraticCurveTo(
        EJE + barrido * 9, yCabeza - 12,
        EJE + barrido * 17, SUELO - 6);
    ctx.stroke();
}

/** Los del equipo no se mueven: no hay nada que animar en un panel. */
function estatico(dibujo) {
    return (ctx) => dibujo(ctx);
}

const rect = (ctx, x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
};

const DIBUJOS = {
    'riego-cinta': { pintar: gota, duracionMs: 1400 },
    'riego-aspersor': { pintar: abanico, duracionMs: 2000 },
    // Las tres piezas de abajo se apoyan en SUELO. Estaban dibujadas a
    // media altura del lienzo y, con `icon-anchor: bottom`, quedaban
    // flotando sobre el terreno.
    'riego-bomba': {
        pintar: estatico((ctx) => {
            // Cuerpo, peana y boca de salida.
            rect(ctx, EJE - 7, SUELO - 34, 14, 26, TINTA);
            rect(ctx, EJE - 11, SUELO - 9, 22, 7, TINTA);
            rect(ctx, EJE - 3, SUELO - 40, 6, 6, AGUA);
        }),
    },
    'riego-controlador': {
        pintar: estatico((ctx) => {
            // Caja sobre su poste: un controlador no va en el suelo.
            rect(ctx, EJE - 1.5, SUELO - 16, 3, 15, TINTA);
            rect(ctx, EJE - 11, SUELO - 34, 22, 19, TINTA);
            rect(ctx, EJE - 7, SUELO - 30, 14, 6, AGUA);
        }),
    },
    'riego-panel': {
        pintar: estatico((ctx) => {
            ctx.save();
            // Sobre su estructura, inclinado, apoyado en el suelo.
            ctx.translate(EJE, SUELO - 20);
            ctx.rotate(-0.26);            // los 15° de inclinación del arreglo
            rect(ctx, -18, -11, 36, 22, TINTA);
            ctx.strokeStyle = AGUA;
            ctx.lineWidth = 1.5;
            for (let i = -12; i <= 12; i += 12) {
                ctx.beginPath();
                ctx.moveTo(i, -11);
                ctx.lineTo(i, 11);
                ctx.stroke();
            }
            ctx.restore();
        }),
    },
    'riego-estructura': {
        pintar: estatico((ctx) => {
            ctx.strokeStyle = TINTA;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(EJE - 14, SUELO - 2); ctx.lineTo(EJE - 4, SUELO - 24);
            ctx.moveTo(EJE + 14, SUELO - 2); ctx.lineTo(EJE + 4, SUELO - 24);
            ctx.moveTo(EJE - 8, SUELO - 14); ctx.lineTo(EJE + 8, SUELO - 14);
            ctx.stroke();
        }),
    },
};

/** El id de sprite que le toca a cada `properties.tipo` del trazado. */
export const SPRITE_POR_TIPO = {
    cinta: 'riego-cinta',
    aspersor: 'riego-aspersor',
    bomba: 'riego-bomba',
    controlador: 'riego-controlador',
    panel: 'riego-panel',
    estructura: 'riego-estructura',
};

const mapaVivo = (mapa) => Boolean(mapa && mapa.style);

/**
 * Registra los sprites en el mapa. Idempotente: se puede llamar en cada
 * cambio de estilo sin duplicar nada (`hasImage` lo evita), que es lo que
 * hace falta porque un cambio de capa base tira todas las imágenes.
 */
export function registrarSpritesRiego(mapa) {
    if (!mapaVivo(mapa)) return;
    Object.entries(DIBUJOS).forEach(([id, { pintar, duracionMs }]) => {
        if (mapa.hasImage?.(id)) return;
        mapa.addImage(id, spriteAnimado(mapa, id, pintar, { duracionMs }),
                      { pixelRatio: 2 });
    });
}

/** Quita los sprites. Se llama al desmontar para no dejar `render()`
 *  corriendo contra un mapa que ya no se mira. */
export function quitarSpritesRiego(mapa) {
    if (!mapaVivo(mapa)) return;
    Object.keys(DIBUJOS).forEach((id) => {
        if (mapa.hasImage?.(id)) mapa.removeImage(id);
    });
}
