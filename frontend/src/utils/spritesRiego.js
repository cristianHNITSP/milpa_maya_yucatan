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

import {
    RIEGO_AGUA, RIEGO_HALO, RIEGO_TINTA, RIEGO_PANEL, RIEGO_METAL, RIEGO_TUBO,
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

const DIBUJOS = {
    'riego-cinta': { pintar: gota, duracionMs: 1400 },
    'riego-aspersor': { pintar: abanico, duracionMs: 2000 },
    // Las tres piezas de abajo se apoyan en SUELO. Estaban dibujadas a
    // media altura del lienzo y, con `icon-anchor: bottom`, quedaban
    // flotando sobre el terreno.
    // ── El equipo, con el MISMO dibujo que el diagrama del sistema ─────
    //
    // El agricultor ve el diagrama al explicarle cómo se compone su sistema
    // y el mapa al mirar su parcela, en la misma sesión. Que el panel sea un
    // rectángulo azul con sus celdas en uno y una mancha oscura en el otro
    // le obliga a aprenderse dos códigos para la misma cosa. Estos siguen la
    // silueta y la paleta de components/DiagramaSistema.css.
    'riego-bomba': {
        pintar: estatico((ctx) => {
            // Sumergible: cuerpo cilíndrico vertical con su cabezal y la
            // salida de agua arriba, como en el diagrama.
            ctx.fillStyle = RIEGO_TINTA;
            redondeado(ctx, EJE - 5, SUELO - 30, 10, 26, 3);
            // Cabezal.
            ctx.fillStyle = RIEGO_METAL;
            redondeado(ctx, EJE - 7, SUELO - 36, 14, 7, 2);
            // La columna de agua que sube.
            ctx.fillStyle = RIEGO_TUBO;
            ctx.fillRect(EJE - 2, SUELO - 44, 4, 9);
            // Peana, para que se apoye.
            ctx.fillStyle = RIEGO_METAL;
            ctx.fillRect(EJE - 8, SUELO - 4, 16, 3);
        }),
    },
    'riego-controlador': {
        pintar: estatico((ctx) => {
            // Caja sobre poste: un controlador no va en el suelo.
            ctx.fillStyle = RIEGO_METAL;
            ctx.fillRect(EJE - 1.5, SUELO - 18, 3, 17);
            ctx.fillStyle = RIEGO_TINTA;
            redondeado(ctx, EJE - 10, SUELO - 34, 20, 17, 2.5);
            // El visor.
            ctx.fillStyle = RIEGO_AGUA;
            ctx.fillRect(EJE - 6, SUELO - 30, 12, 6);
        }),
    },
    'riego-panel': {
        pintar: estatico((ctx) => {
            // SIN poste propio: antes cada módulo traía su propia patita
            // (una línea de SUELO-2 a SUELO-16), así que una fila de cuatro
            // se veía como cuatro piezas sueltas, cada una con su soporte,
            // en vez de un arreglo montado sobre UN riel. El soporte ahora
            // es el sprite aparte `riego-estructura-N` (ver más abajo, y
            // `properties.n` en trazado.py), dibujado bajo esta misma capa
            // — el módulo se apoya en su riel, no en su propio palo.
            // Reportado tal cual, con captura: "parece un soporte todo
            // raro y luego se le ponen paneles que a su vez ya tienen
            // soporte".
            ctx.save();
            ctx.translate(EJE, SUELO - 22);
            ctx.rotate(-0.28);            // los ~16° de inclinación del arreglo
            // El módulo: azul con marco claro.
            ctx.fillStyle = RIEGO_PANEL;
            ctx.fillRect(-17, -10, 34, 20);
            ctx.strokeStyle = RIEGO_METAL;
            ctx.lineWidth = 1.6;
            ctx.strokeRect(-17, -10, 34, 20);
            // Las celdas. Es lo que hace que se lea como un panel y no como
            // una plancha: dos rayas y una vertical, igual que el diagrama.
            ctx.strokeStyle = 'rgba(255,255,255,0.55)';
            ctx.lineWidth = 1;
            for (const x of [-8.5, 0, 8.5]) {
                ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x, 10); ctx.stroke();
            }
            ctx.beginPath(); ctx.moveTo(-17, 0); ctx.lineTo(17, 0); ctx.stroke();
            ctx.restore();
        }),
    },
    // ── riego-estructura-1 … -4 ──────────────────────────────────────────
    //
    // Un modelo POR CANTIDAD de paneles de la fila que sostiene
    // (`properties.n` de la pieza `estructura`, una por fila — ver
    // trazado.py), no un caballete genérico suelto: un riel más largo y
    // con más patas cuantos más módulos carga, para que se lea como el
    // soporte DE ESOS módulos y no como una pieza aparte sin relación con
    // el arreglo. Reportado tal cual: "un soporte con varios tipos de
    // modelos... para uno, para dos, para tres... dependiendo el
    // dimensionamiento".
    //
    // La altura del riel (`SUELO - RIEL_ALTO`) no es arbitraria: es donde
    // cae de verdad el borde inferior del módulo YA ROTADO de
    // `riego-panel` (translate en SUELO-22, giro de -0.28 rad — la esquina
    // más baja del rectángulo queda a unos 14px por debajo de ese origen,
    // o sea sobre SUELO-8). Con el riel a otra altura los módulos
    // quedarían flotando por encima o hundidos por debajo de su propio
    // soporte.
    ...(() => {
        const RIEL_ALTO = 8;
        // Medio ancho del riel por cantidad de paneles: crece con N pero
        // se queda dentro del lienzo de 48 (EJE ± 22, con margen).
        const ANCHO_POR_N = { 1: 12, 2: 18, 3: 21, 4: 22 };
        const variantes = {};
        for (const [nTexto, ancho] of Object.entries(ANCHO_POR_N)) {
            const n = Number(nTexto);
            variantes[`riego-estructura-${n}`] = {
                pintar: estatico((ctx) => {
                    const railY = SUELO - RIEL_ALTO;
                    // Las patas, repartidas bajo el riel — una si es un
                    // panel solo, una en cada punta más las del medio si
                    // son varios, nunca más separadas que el propio riel.
                    ctx.strokeStyle = RIEGO_METAL;
                    ctx.lineWidth = 2.6;
                    ctx.lineCap = 'round';
                    for (let i = 0; i < n; i += 1) {
                        const x = n === 1
                            ? EJE
                            : EJE - ancho + (i * (2 * ancho)) / (n - 1);
                        ctx.beginPath();
                        ctx.moveTo(x, SUELO - 1);
                        ctx.lineTo(x, railY);
                        ctx.stroke();
                    }
                    // El riel: una sola línea horizontal, donde se apoyan
                    // los módulos.
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(EJE - ancho, railY);
                    ctx.lineTo(EJE + ancho, railY);
                    ctx.stroke();
                }),
            };
        }
        return variantes;
    })(),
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
    panel: 'riego-panel',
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
