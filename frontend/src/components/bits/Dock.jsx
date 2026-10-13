/**
 * La navegación principal: el Dock. Adaptado de React Bits (Dock, JS+CSS).
 * Igual en iOS y en Android — decidido con el usuario.
 *
 *   · Teléfono: flotante abajo, SOBRE el contenido, que ocupa la pantalla
 *     entera y se desplaza por debajo (el hueco para la última fila lo pone
 *     el propio contenido, ver desktop-nav.css, no una franja reservada).
 *   · Escritorio (`vertical`): barra lateral fija a todo lo alto, pegada al
 *     borde izquierdo, como el raíl de antes, con la lupa en vertical.
 *
 * ── La lupa, igual con ratón que con el dedo ────────────────────────────
 * El icono bajo el puntero crece y los vecinos le siguen. Con ratón, al
 * pasar por encima; con el dedo, MANTENIENDO PRESIONADO el Dock y
 * arrastrando (en táctil no hay "pasar por encima"; lo pidió así el
 * usuario), con la etiqueta del icono bajo el dedo, y al soltar se abre ese.
 * Un toque corto sigue siendo un toque. Así el teléfono tiene la misma
 * animación que el escritorio, no otra. Con
 * reducir movimiento o en gama baja, ni una ni otra (utils/movimiento.js).
 *
 * ── Frente al original ──────────────────────────────────────────────────
 *   · Los parámetros y la etiqueta del original (ver ItemDock).
 *   · <button> dentro de <nav>, `aria-current="page"` en el activo.
 *   · Estado activo (fondo tintado + punto), insignia de conteo, y un botón
 *     `destacado` (el «+» de nueva parcela) lleno de marca.
 *   · En horizontal los iconos crecen hacia ARRIBA, saliendo del panel,
 *     como el original; en vertical la barra tiene el ancho del aumento.
 *   · Tokens y gestos de la capa de identidad (theme/identidad.css).
 *   · Se esconde con el teclado abierto, como hacía el `ion-tab-bar`.
 *
 * El Dock solo PINTA y avisa del toque; navegar lo decide MainTabs.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useMotionValue, useMotionValueEvent, useSpring, useTransform } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { animacionesActivas } from '../../utils/movimiento';
import Counter from './Counter';
import './Dock.css';

// Los del original de React Bits: `spring`, `distance`, `baseItemSize`,
// `magnification`. Con otros (más rígido, menos alcance) la lupa se sentía
// "otra cosa" (reportado: "el dock no se siente como este").
const RESORTE = { mass: 0.1, stiffness: 150, damping: 12 };

function ItemDock({ item, puntero, dedo, lupa, vertical, tam, aumento, distancia }) {
    const ref = useRef(null);
    const [encima, setEncima] = useState(false);
    const [enfocado, setEnfocado] = useState(false);
    const [bajoDedo, setBajoDedo] = useState(false);
    // Distancia del puntero al centro del icono en reposo (como el original:
    // contra `baseItemSize / 2`, no contra el ancho que ya creció).
    const dist = useTransform(puntero, (p) => {
        const r = ref.current?.getBoundingClientRect();
        if (!r || !Number.isFinite(p)) return Infinity;
        return (vertical ? p - r.y : p - r.x) - tam / 2;
    });
    const objetivo = useTransform(dist, [-distancia, 0, distancia], [tam, aumento, tam]);
    const lado = useSpring(objetivo, RESORTE);

    // Con el dedo: ¿está sobre ESTE icono? Para enseñar su etiqueta.
    useMotionValueEvent(dist, 'change', (d) => {
        if (dedo.get()) setBajoDedo(Math.abs(d) < tam / 2 + 3);
    });
    useMotionValueEvent(dedo, 'change', (v) => { if (!v) setBajoDedo(false); });

    const clases = [
        'bits-dock__item',
        item.activo && 'bits-dock__item--activo',
        item.destacado && 'bits-dock__item--destacado',
    ].filter(Boolean).join(' ');

    // La etiqueta es la DockLabel del original: HIJA del icono, así que sube
    // con él cuando crece y su flecha queda siempre centrada (con un tooltip
    // anclado aparte, el icono crecía y la flecha se quedaba desalineada,
    // reportado con captura). Aparece al instante, con un fundido y 10 px de
    // subida. Centrada con `x: '-50%'` DE MOTION: un `translateX(-50%)` en el
    // CSS lo pisa el `transform` que escribe motion.
    const ver = encima || enfocado || bajoDedo;
    const eje = vertical
        ? { initial: { opacity: 0, x: 0, y: '-50%' }, animate: { opacity: 1, x: 10, y: '-50%' } }
        : { initial: { opacity: 0, y: 0, x: '-50%' }, animate: { opacity: 1, y: -10, x: '-50%' } };
    return (
        <motion.button
            ref={ref}
            type="button"
            className={clases}
            style={lupa ? { width: lado, height: lado } : { width: tam, height: tam }}
            onClick={item.onClick}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setEncima(true); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setEncima(false); }}
            onFocus={(e) => setEnfocado(e.currentTarget.matches(':focus-visible'))}
            onBlur={() => setEnfocado(false)}
            data-chispa
            aria-label={item.insignia ? `${item.etiqueta}, ${item.insignia} sin leer` : item.etiqueta}
            aria-current={item.activo ? 'page' : undefined}
        >
            <IonIcon icon={item.activo && item.iconoActivo ? item.iconoActivo : item.icono} aria-hidden="true" />
            {item.insignia > 0 && (
                <span className="bits-dock__insignia mono" aria-hidden="true">
                    {item.insignia > 99 ? '99+' : <Counter value={item.insignia} />}
                </span>
            )}
            {vertical ? (
                // En el raíl, la etiqueta sale en su PROPIA capa: el raíl
                // compacto (teléfono tumbado, `bits-dock--desborda`) se
                // desplaza con `overflow-y: auto`, que recorta también de
                // lado, y la etiqueta hija del icono quedaba cortada en su
                // borde (reportado con captura: solo asomaba la flecha).
                <EtiquetaFlotante ver={ver} ancla={ref} eje={eje} lupa={lupa}>{item.etiqueta}</EtiquetaFlotante>
            ) : (
                <AnimatePresence>
                    {ver && (
                        <motion.span
                            className="bits-dock__etiqueta"
                            aria-hidden="true"
                            initial={eje.initial}
                            animate={eje.animate}
                            exit={eje.initial}
                            transition={{ duration: lupa ? 0.2 : 0 }}
                        >
                            {item.etiqueta}
                        </motion.span>
                    )}
                </AnimatePresence>
            )}
        </motion.button>
    );
}

/**
 * La etiqueta del raíl, fuera de él: en `ion-app` (encima del contenido,
 * debajo de los modales de Ionic), fija junto al icono y siguiéndolo cuadro a
 * cuadro mientras se ve, porque el icono crece con la lupa y el panel de
 * Preferencias puede estar empujando la pantalla.
 */
function EtiquetaFlotante({ ver, ancla, eje, lupa, children }) {
    const ref = useRef(null);
    useEffect(() => {
        if (!ver) return undefined;
        let raf = 0;
        const seguir = () => {
            const a = ancla.current?.getBoundingClientRect();
            const el = ref.current;
            if (a && el) {
                el.style.left = `${a.right}px`;
                el.style.top = `${a.top + a.height / 2}px`;
            }
            raf = requestAnimationFrame(seguir);
        };
        seguir();
        return () => cancelAnimationFrame(raf);
    }, [ver, ancla]);
    const capa = typeof document !== 'undefined' ? (document.querySelector('ion-app') ?? document.body) : null;
    if (!capa) return null;
    return createPortal(
        <AnimatePresence>
            {ver && (
                <motion.span
                    ref={ref}
                    className="bits-dock__etiqueta bits-dock__etiqueta--flotante"
                    aria-hidden="true"
                    initial={eje.initial}
                    animate={eje.animate}
                    exit={eje.initial}
                    transition={{ duration: lupa ? 0.2 : 0 }}
                >
                    {children}
                </motion.span>
            )}
        </AnimatePresence>,
        capa,
    );
}

/**
 * `items`: `{ clave, etiqueta, icono, iconoActivo, activo, onClick,
 * insignia, separadorAntes, alFinal, destacado }`. `alFinal` (solo en
 * vertical) manda ese item y los siguientes al pie de la barra.
 */
export default function Dock({ items, vertical = false, sinLupa = false, etiqueta = 'Navegación principal', tam: tamBase = 50, aumento: aumentoBase = 70, distancia = 200 }) {
    // En vertical, el tamaño lo da el ALTO disponible: con el teléfono
    // tumbado (375 px de alto) ocho iconos de 50 px no cabían y el último se
    // cortaba (reportado con captura). Se encoge hasta 32 px —cómodo para el
    // dedo— y la lupa en proporción; si ni así, la barra se desliza (CSS).
    // El alto REAL de la barra (ResizeObserver sobre ella), no el de la
    // ventana: el modo adaptable de Firefox cambia el viewport sin `resize`
    // y los iconos se quedaban a tamaño completo con el último cortado
    // (reportado con captura).
    const [alto, setAlto] = useState(() => (typeof window === 'undefined' ? 900 : window.innerHeight));
    const navRef = useRef(null);
    useEffect(() => {
        if (!vertical || !navRef.current) return undefined;
        const ro = new ResizeObserver(([e]) => setAlto(e.contentRect.height));
        ro.observe(navRef.current);
        return () => ro.disconnect();
    }, [vertical]);
    // Con muy poco alto (teléfono tumbado con las barras del navegador), los
    // iconos más juntos.
    const HUECO = vertical && alto < 400 ? 6 : 10;
    const PADDING_V = 24;
    // Cuánto CRECE la columna con la lupa en el peor caso: el icono bajo el
    // puntero pasa de `tam` a `aumento` y los vecinos a menos de `distancia`
    // le siguen en proporción. Ese crecimiento hay que RESERVARLO al repartir
    // el alto: si los iconos llenan la barra justos, al pasar el ratón (o
    // mantener el dedo) el último se salía por abajo del riel (reportado con
    // captura). En horizontal no hace falta: el panel flota y ensancha.
    const n = Math.max(1, items.length);
    // Sin lupa (teléfono tumbado, o sin animaciones) no crece nada: reservar
    // su crecimiento dejaba los iconos al mínimo y aun así no cabían.
    const conLupa = animacionesActivas() && !sinLupa;
    const crecida = (t) => {
        if (!conLupa) return 0;
        const extra = Math.round(t * (aumentoBase / tamBase)) - t;
        const paso = t + HUECO;
        let suma = 0;
        for (let k = -Math.floor((n - 1) / 2); k <= Math.ceil((n - 1) / 2); k++) {
            suma += Math.max(0, 1 - (Math.abs(k) * paso) / distancia);
        }
        return extra * suma;
    };
    const fijo = PADDING_V + HUECO * (n - 1) + 16;
    let cabe = tamBase;
    if (vertical) {
        // El crecimiento depende del tamaño y el tamaño del crecimiento: dos
        // vueltas bastan para que converja.
        cabe = Math.floor((alto - fijo) / n);
        for (let i = 0; i < 2; i++) cabe = Math.floor((alto - fijo - crecida(cabe)) / n);
    }
    // Con poco alto (teléfono tumbado, < 512 px) el tope baja a 40: a 47-50
    // los iconos llenaban la barra de arriba abajo sin aire y se veía
    // apretada (reportado con captura); a 40 quedan cómodos y con hueco.
    const tope = alto < 512 ? 40 : tamBase;
    const tam = Math.max(32, Math.min(tope, cabe));
    const aumento = Math.round(tam * (aumentoBase / tamBase));
    const puntero = useMotionValue(Infinity);
    // ¿Hay un dedo apoyado en el Dock? Solo entonces la lupa sigue al toque.
    const dedo = useMotionValue(false);
    const [teclado, setTeclado] = useState(false);
    // Se decide al montar: cambiar las preferencias de movimiento con el Dock
    // montado lo recoge el siguiente montaje (cambio de armazón, recarga).
    // `sinLupa`: el teléfono tumbado (MainTabs). Ahí el raíl va justo de
    // alto, la lupa lo desbordaba y sus etiquetas se salían del armazón
    // (reportado con captura); con el navegador de iOS comiéndose media
    // pantalla, no hay sitio para que nada crezca. Sin lupa tampoco hay
    // "mantener pulsado": un toque es un toque.
    const [animando] = useState(animacionesActivas);
    const lupa = animando && !sinLupa;

    useEffect(() => {
        // Solo si de verdad se está escribiendo: Ionic avisa "teclado" en la
        // web cuando la ventana PIERDE alto de golpe (las barras del
        // navegador, girar), y el Dock se quedaba escondido sin teclado
        // ninguno (medido).
        const abierto = () => {
            if (document.activeElement?.closest?.('input, textarea, select, [contenteditable="true"], ion-input, ion-textarea, ion-searchbar')) setTeclado(true);
        };
        const cerrado = () => setTeclado(false);
        window.addEventListener('ionKeyboardDidShow', abierto);
        window.addEventListener('ionKeyboardDidHide', cerrado);
        return () => {
            window.removeEventListener('ionKeyboardDidShow', abierto);
            window.removeEventListener('ionKeyboardDidHide', cerrado);
        };
    }, []);

    const coord = (e) => (vertical ? e.clientY : e.clientX);
    // ── El "hover" del teléfono: mantener presionado y arrastrar ─────────
    // Un toque corto es un toque: abre el icono y ya. Si el dedo se QUEDA
    // (toque largo) o empieza a arrastrar, se enciende la lupa y sigue al
    // dedo como el ratón en escritorio; al soltar se abre el icono de debajo.
    const toque = useRef(null);
    // El clic nativo cae en el icono donde EMPEZÓ el toque (el navegador le
    // captura el dedo); tras arrastrar, el que cuenta es donde se SUELTA.
    const suprimir = useRef(false);
    const encender = (x, y) => {
        if (dedo.get()) return;
        dedo.set(true);
        puntero.set(vertical ? y : x);
        navigator.vibrate?.(8);
    };
    const alMover = (e) => {
        if (e.pointerType === 'mouse') { puntero.set(coord(e)); return; }
        const t = toque.current;
        if (!t) return;
        t.x = e.clientX; t.y = e.clientY;
        if (!dedo.get() && Math.hypot(e.clientX - t.x0, e.clientY - t.y0) > 8) {
            clearTimeout(t.reloj);
            encender(e.clientX, e.clientY);
        }
        if (dedo.get()) puntero.set(coord(e));
    };
    const alBajar = (e) => {
        if (e.pointerType === 'mouse') return;
        const t = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
        t.reloj = setTimeout(() => encender(t.x, t.y), 220);
        toque.current = t;
    };
    const alSoltar = (e) => {
        if (e.pointerType !== 'mouse') {
            const t = toque.current;
            toque.current = null;
            if (t) clearTimeout(t.reloj);
            const arrastrando = dedo.get();
            dedo.set(false);
            if (arrastrando) {
                // Se suprime el clic nativo (iría al icono de partida) y se
                // abre el que quedó bajo el dedo — o ninguno si se soltó fuera.
                suprimir.current = true;
                const destino = e.type === 'pointerup'
                    ? document.elementFromPoint(e.clientX, e.clientY)?.closest('.bits-dock__item')
                    : null;
                setTimeout(() => {
                    suprimir.current = false;
                    destino?.click();
                }, 0);
            }
        }
        puntero.set(Infinity);
    };
    const alClicCaptura = (e) => {
        if (!suprimir.current) return;
        e.stopPropagation();
        e.preventDefault();
    };
    useEffect(() => () => clearTimeout(toque.current?.reloj), []);

    // Los toques del Dock son del Dock. Ionic escucha `touchstart`/
    // `touchmove` en el documento para sus gestos (el de deslizar y abrir el
    // menú lateral de Preferencias, el de volver atrás): arrastrar por el
    // Dock abría el menú y dejaba la app desplazada (visto en navegador). Se
    // corta aquí, nativo, antes de que suba al documento.
    const panelRef = useRef(null);
    useEffect(() => {
        const el = panelRef.current;
        const cortar = (e) => e.stopPropagation();
        el.addEventListener('touchstart', cortar, { passive: true });
        el.addEventListener('touchmove', cortar, { passive: true });
        return () => {
            el.removeEventListener('touchstart', cortar);
            el.removeEventListener('touchmove', cortar);
        };
    }, []);

    const iFinal = items.findIndex((i) => i.alFinal);
    const pintar = (item) => (
        <div key={item.clave} className="bits-dock__hueco">
            {item.separadorAntes && <span className="bits-dock__separador" aria-hidden="true" />}
            <ItemDock
                item={item} puntero={puntero} dedo={dedo} lupa={lupa} vertical={vertical}
                tam={tam} aumento={aumento} distancia={distancia}
            />
        </div>
    );

    return (
        <nav
            ref={navRef}
            className={`bits-dock ${vertical ? 'bits-dock--vertical' : 'bits-dock--horizontal'}${vertical && cabe < 32 ? ' bits-dock--desborda' : ''}${teclado ? ' bits-dock--oculto' : ''}`}
            aria-label={etiqueta}
            style={{
                '--dock-tam': `${tam}px`, '--dock-aumento': `${aumento}px`,
                // El ANCHO del raíl, del tope (no del tamaño calculado): al
                // girar, el navegador pasa por altos de paso, los iconos se
                // recalculan y el raíl cambiaba de ancho un segundo después,
                // empujando el mapa otra vez (medido).
                ...(vertical ? { '--dock-ancho': `${Math.round(tope * (aumentoBase / tamBase)) + 20}px` } : {}),
            }}
        >
            <div
                ref={panelRef}
                className="bits-dock__panel"
                onPointerMove={lupa ? alMover : undefined}
                onPointerDown={lupa ? alBajar : undefined}
                onPointerUp={lupa ? alSoltar : undefined}
                onPointerCancel={lupa ? alSoltar : undefined}
                onPointerLeave={lupa ? alSoltar : undefined}
                onClickCapture={alClicCaptura}
            >
                {vertical && iFinal > 0 ? (
                    <>
                        <div className="bits-dock__grupo">{items.slice(0, iFinal).map(pintar)}</div>
                        <div className="bits-dock__grupo bits-dock__grupo--pie">{items.slice(iFinal).map(pintar)}</div>
                    </>
                ) : items.map(pintar)}
            </div>
        </nav>
    );
}
