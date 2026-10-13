/**
 * El gesto de las tarjetas flotantes del mapa (la lectura de un punto, las
 * leyendas de vegetación y de capas), con FÍSICA y sin salir de su sitio:
 *
 *   · Jalar hacia su borde la APLASTA contra él; hacia el otro lado la
 *     ESTIRA. De lado también se estira hacia donde se jala, anclada al
 *     lado contrario (reportado: "no tiene animación a los laterales"). Es
 *     goma: cuanto más se jala, menos cede.
 *   · Al soltar rebota con la velocidad que llevaba el dedo.
 *   · Pasado el umbral (o con impulso), se minimiza RECOGIÉNDOSE hacia la
 *     esquina donde queda su botón, hasta su tamaño exacto: un recorte
 *     (`clip-path`), no una escala. Escalada, el texto se encogía con ella
 *     y al final saltaba al botón (reportado: "todo se hace más pequeño y de
 *     la nada la info desaparece y cambia al otro"); recortada, lo de dentro
 *     se queda a su tamaño y lo último que queda a la vista es su esquina
 *     —en la lectura, el renglón del lugar, que es lo que dice la pastilla—.
 *     Abrirla de nuevo la despliega desde ahí (`abrir`).
 *   · `salir`: encoge y se desvanece (la × de la lectura).
 *   · Solo se estira hacia donde hay mapa libre (`hayHueco`).
 *
 * Reportado del primer intento: "no se deforma con física", "en vez de
 * apachurrarse en su contexto se deslizan hacia abajo saliendo de su zona".
 * Por eso aquí no hay ningún desplazamiento: solo escalas desde `origen`.
 *
 * `borde`: el borde de la pantalla donde vive ('arriba' la lectura, 'abajo'
 * las leyendas). `origen`: la esquina donde queda su botón minimizado — o
 * una función `(el) => esquina` que se pregunta en el momento: una leyenda
 * vive abajo a la DERECHA en vertical y abajo a la IZQUIERDA tumbado, y con
 * una esquina fija se recogía hacia el lado equivocado (reportado: "la
 * animación no es dinámica a su contexto").
 * `tamMini(el)`: el tamaño de ese botón, `{ w, h }`.
 *
 * Con `onPan` y no `drag` de motion: `drag` mueve la caja. Los dos ejes son
 * nuestros (`touch-action: none`).
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { animacionesActivas } from '../utils/movimiento';

// Pasado esto hacia el borde (o con este impulso), se minimiza.
const UMBRAL_PX = 48;
const UMBRAL_VELOCIDAD = 500;
// Goma: tiende a `tope` sin llegar nunca.
const goma = (d, tope) => tope * (1 - 1 / (d / 110 + 1));
// El rebote al soltar: poco amortiguado, se nota la materia.
const REBOTE = { stiffness: 620, damping: 14 };
// Sin rebote (amortiguado crítico): llega justo al tamaño del botón y ahí se
// cambia por él.
const APACHURRA = { stiffness: 560, damping: 48, restDelta: 0.01, restSpeed: 0.05 };
// El recorte hacia el botón y de vuelta: casi crítico (un pelo de materia,
// sin pasarse del botón).
const RECOGE = { stiffness: 420, damping: 38, restDelta: 0.002, restSpeed: 0.02 };
const DESPLIEGA = { stiffness: 340, damping: 30, restDelta: 0.002, restSpeed: 0.02 };
// El recorte arranca por FUERA de la tarjeta (su sombra no se corta de golpe).
const SOMBRA = 18;

const mezcla = (a, b, t) => a + (b - a) * t;
// Su caja y la del botón (`m`, de `tamMini`), al empezar a recogerse o
// desplegarse.
function medirCaja(v, el) {
    const m = v.tamMini(el);
    v.caja = {
        W: el.offsetWidth,
        H: el.offsetHeight,
        w: Math.min(m.w, el.offsetWidth),
        h: Math.min(m.h, el.offsetHeight),
        r0: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
        r1: m.r ?? 12,
    };
}
// El `clip-path` con la tarjeta recogida `k` (0 entera, 1 del tamaño del
// botón) hacia su esquina (`ox`, `oy`: 0 izquierda/arriba, 1 derecha/abajo).
function recorteEn(c, k, ox, oy) {
    const cerca = -SOMBRA * (1 - k);
    const lejosX = mezcla(-SOMBRA, c.W - c.w, k);
    const lejosY = mezcla(-SOMBRA, c.H - c.h, k);
    const [izq, der] = ox ? [lejosX, cerca] : [cerca, lejosX];
    const [arr, aba] = oy ? [lejosY, cerca] : [cerca, lejosY];
    const r = mezcla(c.r0 + SOMBRA, c.r1, k);
    return `inset(${arr.toFixed(1)}px ${der.toFixed(1)}px ${aba.toFixed(1)}px ${izq.toFixed(1)}px round ${r.toFixed(1)}px)`;
}

// ¿Hay sitio para estirarse hacia `lado` ('izq', 'der', 'arriba', 'abajo')?
// Solo sobre el mapa libre: el borde de la pantalla u otra pieza (botones,
// controles, la otra leyenda) lo bloquean (pedido: "si tiene contenido en
// su lateral o está en un borde, no debería poder hacerse hacia esa
// dirección"). Se mira justo más allá de hasta donde llega el estirón.
function hayHueco(el, lado) {
    const r = el.getBoundingClientRect();
    const horizontal = lado === 'izq' || lado === 'der';
    const alcance = (horizontal ? r.width * 0.12 : r.height * 0.18) + 4;
    for (const f of [0.2, 0.5, 0.8]) {
        const x = horizontal ? (lado === 'der' ? r.right + alcance : r.left - alcance) : r.left + r.width * f;
        const y = horizontal ? r.top + r.height * f : (lado === 'abajo' ? r.bottom + alcance : r.top - alcance);
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
        const hay = document.elementFromPoint(x, y);
        if (!hay || !hay.closest('.maplibregl-map') || hay.closest('.maplibregl-ctrl')) return false;
    }
    return true;
}

// La animación CSS de entrada de la tarjeta (p. ej. `map-modo-entra`, con
// relleno `both`) deja su `transform` final PEGADO, y una animación CSS manda
// sobre el estilo en línea: la escala de motion no se veía. La primera vez,
// minimizar se quedaba quieta y al acabar el resorte saltaba a la pastilla
// (reportado: "la primera vez se teletransporta"). Se suelta al empezar
// cualquier gesto; acabada, su último cuadro es la identidad: no se nota.
const soltarEntradaCss = (el) => { el.style.animation = 'none'; };

/** La esquina de ABAJO del lado donde está `el` ahora (para `origen` de las
 *  leyendas: abajo a la derecha en vertical, abajo a la izquierda tumbado). */
export const esquinaAbajoCercana = (el) => {
    const r = el?.getBoundingClientRect();
    return r && r.width && r.left + r.width / 2 < window.innerWidth / 2 ? 'bottom left' : 'bottom right';
};

/** El alto de un control del mapa: el tamaño de los botones minimizados. */
export const altoControlMapa = () => document.querySelector('.maplibregl-ctrl-group button')?.offsetHeight || 36;

export function useGestoTarjeta({ borde = 'arriba', origen = 'top left', tamMini, onMinimizar }) {
    const sx = useMotionValue(1);
    const sy = useMotionValue(1);
    const op = useMotionValue(1);
    // El punto fijo de la deformación: la esquina de `origen`, salvo de lado,
    // que se ancla al lado contrario al que se jala.
    const esquinaDe = (o) => [o.includes('right') ? 1 : 0, o.includes('bottom') ? 1 : 0];
    const [ox0, oy0] = esquinaDe(typeof origen === 'function' ? 'top left' : origen);
    const ox = useMotionValue(ox0);
    const oy = useMotionValue(oy0);
    // La esquina VIGENTE (se vuelve a preguntar al empezar cada gesto, al
    // minimizar y al abrir).
    const esquina = useRef([ox0, oy0]);
    // Cuánto está recogida hacia su botón (ver `recorteEn`).
    const recogida = useMotionValue(0);
    // Lo vivo del gesto: la tarjeta montada, si se está abriendo desde su
    // botón y lo último que pasó el componente. (Quien use el hook pasa
    // `montar` a `ref` por separado: dentro del objeto devuelto, el
    // compilador de React lo tomaba todo por un ref.)
    const vivo = useRef({ el: null, abriendo: false, tamMini, onMinimizar, origen });
    useLayoutEffect(() => { vivo.current.tamMini = tamMini; vivo.current.onMinimizar = onMinimizar; vivo.current.origen = origen; });
    const fijarEsquina = (el) => {
        const o = vivo.current.origen;
        esquina.current = esquinaDe(typeof o === 'function' ? o(el) : o);
        ox.jump(esquina.current[0]);
        oy.jump(esquina.current[1]);
    };
    // El recorte se escribe directo en el DOM (con la caja medida al empezar:
    // nada de leer la página por cuadro).
    useLayoutEffect(() => recogida.on('change', (k) => {
        const { el, caja } = vivo.current;
        if (!el || !caja) return;
        el.style.clipPath = k <= 0 ? '' : recorteEn(caja, k, esquina.current[0], esquina.current[1]);
        // Para el CSS de la tarjeta: lo de dentro se desvanece y aparece lo
        // que dirá su botón (ver `.hud-lectura__fantasma`).
        if (k <= 0) el.style.removeProperty('--recogida');
        else el.style.setProperty('--recogida', k.toFixed(3));
    }), [recogida]);

    const signo = borde === 'arriba' ? -1 : 1;

    const resorte = (v, a, extra = REBOTE) => animate(v, a, animacionesActivas() ? { type: 'spring', ...extra } : { duration: 0 });

    // Al montarse la tarjeta: recién abierta desde su botón, crece desde él;
    // si no, en su tamaño (los valores pueden venir de la última minimizada).
    const montar = useCallback((el) => {
        vivo.current.el = el;
        if (!el) return;
        const desdeMini = vivo.current.abriendo && animacionesActivas();
        vivo.current.abriendo = false;
        // Si ya está creciendo, nada: StrictMode (desarrollo) vuelve a
        // enganchar el ref al montar, y ese segundo aviso la dejaba en su
        // tamaño de golpe, sin la animación de abrir (medido).
        if (!desdeMini) {
            if (!sx.isAnimating() && !recogida.isAnimating()) { sx.jump(1); sy.jump(1); op.jump(1); fijarEsquina(el); recogida.jump(0); }
            return;
        }
        sx.jump(1); sy.jump(1); op.jump(1);
        // La esquina, del BOTÓN desde el que se abre (medida al tocarlo): la
        // tarjeta recién montada aún no está en su sitio y, medida ella, la
        // primera vez se desplegaba hacia el lado contrario (reportado).
        if (vivo.current.esquinaAbrir) {
            esquina.current = vivo.current.esquinaAbrir;
            ox.jump(esquina.current[0]);
            oy.jump(esquina.current[1]);
        } else fijarEsquina(el);
        vivo.current.esquinaAbrir = null;
        // Opaca desde el primer cuadro y recortada al tamaño exacto del
        // botón: el relevo botón → tarjeta no pasa por "nada" (con un fundido
        // desde 0 se veía desaparecer y aparecer; medido cuadro a cuadro).
        // Escrito ya, antes del primer pintado, y sin la animación de entrada
        // del CSS (que pisaría todo con la suya).
        soltarEntradaCss(el);
        medirCaja(vivo.current, el);
        recogida.jump(1);
        el.style.clipPath = recorteEn(vivo.current.caja, 1, esquina.current[0], esquina.current[1]);
        el.style.setProperty('--recogida', '1');
        resorte(recogida, 0, DESPLIEGA);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sx, sy, op, recogida]);

    // Hacia dónde puede estirarse, medido al empezar el gesto.
    const onPanStart = () => {
        const el = vivo.current.el;
        if (!el) return;
        soltarEntradaCss(el);
        fijarEsquina(el);
        vivo.current.hueco = {
            izq: hayHueco(el, 'izq'),
            der: hayHueco(el, 'der'),
            // Estirarse es ALEJARSE de su borde; aplastarse contra él siempre
            // se puede (encoge).
            lejos: hayHueco(el, borde === 'arriba' ? 'abajo' : 'arriba'),
        };
    };

    const onPan = (_, info) => {
        const hueco = vivo.current.hueco ?? { izq: true, der: true, lejos: true };
        // Vertical. > 0: hacia su borde (aplasta); < 0: estira, si hay sitio.
        const d = info.offset.y * signo;
        const v = d > 0 ? goma(d, 0.32) : (hueco.lejos ? -goma(-d, 0.18) : 0);
        // Lateral: se estira hacia donde se jala (si hay sitio) y adelgaza.
        const dx = info.offset.x;
        const libre = dx > 0 ? hueco.der : hueco.izq;
        const h = libre ? goma(Math.abs(dx), 0.12) : 0;
        if (dx && libre) ox.set(dx > 0 ? 0 : 1);
        sy.set((1 - v) * (1 - h * 0.3));
        sx.set((v > 0 ? 1 + v * 0.3 : 1 + v * 0.35) * (1 + h));
    };

    const minimizar = (velocidad = 0) => {
        const el = vivo.current.el;
        if (!el || !animacionesActivas()) { vivo.current.onMinimizar?.(); return; }
        soltarEntradaCss(el);
        medirCaja(vivo.current, el);
        // De vuelta a su esquina (la de AHORA) y a su forma (lo que el dedo
        // deformó): el recogerse lo hace el recorte.
        const [ex, ey] = esquinaDe((() => { const o = vivo.current.origen; return typeof o === 'function' ? o(el) : o; })());
        esquina.current = [ex, ey];
        oy.jump(ey);
        animate(ox, ex, { duration: 0.12 });
        resorte(sx, 1, APACHURRA);
        resorte(sy, 1, APACHURRA);
        // Se recoge hasta el tamaño EXACTO de su botón, opaca, y entonces se
        // cambia por él (que entra sin animación propia): sin fundidos de por
        // medio, que dejaban un instante sin nada (medido; reportado como "el
        // botón parpadea, desaparece, aparece"). Con el impulso del dedo.
        resorte(recogida, 1, { ...RECOGE, velocity: Math.max(0, -velocidad) })
            .then(() => vivo.current.onMinimizar?.());
    };

    const onPanEnd = (_, info) => {
        const v = info.velocity.y * signo;
        // La velocidad del dedo pasa a la escala (px/s → alto/s): suelta con
        // impulso y el rebote lo lleva.
        const velocidad = -v / (vivo.current.el?.offsetHeight || 1);
        if (info.offset.y * signo > UMBRAL_PX || v > UMBRAL_VELOCIDAD) { minimizar(velocidad); return; }
        // Lo lateral también rebota con el impulso del dedo.
        const w = vivo.current.el?.offsetWidth || 1;
        const velX = (info.offset.x >= 0 ? info.velocity.x : -info.velocity.x) / w;
        resorte(sx, 1, { ...REBOTE, velocity: velX });
        resorte(sy, 1, { ...REBOTE, velocity: velocidad });
    };

    const salir = (alTerminar) => {
        if (!vivo.current.el || !animacionesActivas()) { alTerminar(); return; }
        soltarEntradaCss(vivo.current.el);
        resorte(sx, 0.9, APACHURRA);
        resorte(sy, 0.9, APACHURRA);
        animate(op, 0, { duration: 0.16 }).then(alTerminar);
    };

    return {
        montar,
        onPanStart,
        onPan,
        onPanEnd,
        minimizar: () => minimizar(),
        salir,
        // Llamar ANTES de volver a mostrar la tarjeta desde su botón.
        // `desde`: el botón que la abre (su esquina manda al desplegarse).
        abrir: (desde) => {
            vivo.current.abriendo = true;
            const o = vivo.current.origen;
            vivo.current.esquinaAbrir = desde ? esquinaDe(typeof o === 'function' ? o(desde) : o) : null;
        },
        // Sin seleccionar texto al jalarla (se pintaba de azul a medio gesto;
        // copiar va por su botón).
        style: { scaleX: sx, scaleY: sy, opacity: op, originX: ox, originY: oy, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' },
    };
}
