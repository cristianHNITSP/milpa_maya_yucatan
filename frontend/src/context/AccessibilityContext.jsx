import { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { zoomTextoNavegador, alCambiarZoomTexto } from '../utils/zoomTextoNavegador';

const AccessibilityContext = createContext(null);

const STORAGE_KEY = 'a11y';
const BASE_FONT_PX = 16;

// Valores por defecto en un solo sitio: los usa el estado inicial y el botón
// "Restablecer" de Preferencias.
export const A11Y_DEFAULTS = {
    escalaTexto: 1,
    altoContraste: false,
    negrita: false,
    reducirMovimiento: false,
};

// Límites de la escala tipográfica. 140% es lo máximo que aguanta el layout
// móvil sin que la barra de tabs se rompa.
export const ESCALA_MIN = 0.8;
export const ESCALA_MAX = 1.4;
export const ESCALA_PASO = 0.1;

const cargar = () => {
    let guardado = null;
    try {
        guardado = JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch { /* ajustes ilegibles: valen los de fábrica */ }
    // ── La preferencia del SISTEMA, si el usuario nunca eligió ───────────
    //
    // Respetar "reducir movimiento" del sistema operativo es lo esperado en
    // móvil; en cuanto hay algo guardado, manda la elección del usuario.
    //
    // Se resuelve AQUÍ y no en un efecto de montaje, que es donde estaba. Con
    // el efecto había dos valores distintos durante el primer arranque: el
    // estado pasaba a `true` cuando el efecto corría, pero
    // `reducirMovimientoAlArrancar` —que es quien pone la clase
    // `.ax-reduce-motion` en el <body>— ya se había leído de este mismo
    // `cargar()` ANTES, con `false`. Resultado: alguien con el ajuste puesto
    // en su teléfono veía el interruptor encendido y las animaciones propias
    // corriendo igual hasta recargar. Leyéndolo de una vez, los dos dicen lo
    // mismo desde el primer cuadro (y de paso se va el `setState` dentro de
    // un efecto que marcaba eslint).
    if (guardado === null || typeof guardado !== 'object') {
        let sistema = false;
        try {
            sistema = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        } catch { /* sin matchMedia: lo de fábrica */ }
        return { ...A11Y_DEFAULTS, reducirMovimiento: sistema };
    }
    return { ...A11Y_DEFAULTS, ...guardado };
};

// El valor de "reducir movimiento" con el que YA arrancó la app — leído una
// sola vez, al cargar este módulo, exactamente como lo lee main.jsx para
// `setupIonicReact({ animated })`. Ionic decide la animación de sus propios
// modales/alerts/action-sheets con ESE valor de arranque y no la cambia en
// caliente (confirmado probándolo: activar el ajuste no le llega hasta
// recargar). Las animaciones "liquid glass" propias (ver theme/
// liquid-glass.css) se aplican con el MISMO criterio y no con el valor en
// vivo — a propósito: alternar la clase `.ax-reduce-motion` en caliente
// reinicia de golpe cualquier animación que ya estuviera asentada en
// pantalla (el `animation-name` cambia), y eso es el parpadeo que se
// reportó. Iguales las dos, ninguna sorprende a la otra.
const reducirMovimientoAlArrancar = cargar().reducirMovimiento;

// ── Cambiar el tamaño de texto sin que la pantalla "se vaya" ──────────────
// Todo se mide en rem: al cambiar el tamaño raíz, lo que hay encima del
// control que se está tocando crece o encoge, y el control se desplaza dentro
// de su scroll — reportado: "se redimensiona todo y me mueve hacia abajo".
// Antes de aplicar el cambio se apunta dónde está en pantalla el ANCLA (lo
// que tiene el foco, o lo último que se tocó) y, aplicado, se corrige el
// scroll de su contenedor por la diferencia: el control se queda bajo el dedo.
let ultimoToque = null;
if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', (e) => { ultimoToque = e.target; }, true);
}
const elAncla = () => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return a;
    return ultimoToque?.isConnected ? ultimoToque : null;
};
// El contenedor que desplaza al ancla, cruzando shadow DOM (el scroll de
// `ion-content` vive en su raíz de sombra, detrás de un <slot>).
const scrollDe = (el) => {
    let n = el;
    while (n) {
        n = n.assignedSlot || n.parentElement || n.getRootNode?.().host || null;
        if (n instanceof Element) {
            const oy = getComputedStyle(n).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
        }
    }
    return document.scrollingElement;
};

export const AccessibilityProvider = ({ children }) => {
    const guardado = cargar();
    const [escalaTexto, setEscalaTextoCrudo] = useState(() => {
        const v = Number(guardado.escalaTexto);
        return Number.isFinite(v) ? Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, v)) : A11Y_DEFAULTS.escalaTexto;
    });
    const anclaRef = useRef(null);
    // Lo que pidió el NAVEGADOR (Safari aA): se suma a la escala de la app
    // con el mismo tope (utils/zoomTextoNavegador.js).
    const [zoomNavegador, setZoomNavegador] = useState(zoomTextoNavegador);
    useEffect(() => alCambiarZoomTexto(setZoomNavegador), []);
    const setEscalaTexto = useCallback((v) => {
        // Siempre dentro de los límites y en su paso, venga de donde venga
        // (un control que se pase, un valor guardado viejo): llegó a
        // aplicarse un 165.7 % (reportado con captura).
        const pasos = Math.round((Number(v) - ESCALA_MIN) / ESCALA_PASO);
        const limpio = Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, ESCALA_MIN + pasos * ESCALA_PASO));
        const valor = Number.isFinite(limpio) ? Number(limpio.toFixed(2)) : A11Y_DEFAULTS.escalaTexto;
        const el = elAncla();
        anclaRef.current = el ? { el, top: el.getBoundingClientRect().top } : null;
        setEscalaTextoCrudo(valor);
    }, []);
    const [altoContraste, setAltoContraste] = useState(guardado.altoContraste);
    const [negrita, setNegrita] = useState(guardado.negrita);
    const [reducirMovimiento, setReducirMovimiento] = useState(guardado.reducirMovimiento);

    // Escala tipográfica: Ionic 8 usa rem, así que el tamaño raíz reescala la UI.
    // De layout (antes de pintar): la corrección del scroll entra en el mismo
    // cuadro que el cambio de tamaño, sin un salto visible entre los dos.
    useLayoutEffect(() => {
        document.documentElement.style.fontSize = `${BASE_FONT_PX * Math.min(ESCALA_MAX, escalaTexto * zoomNavegador)}px`;
        const ancla = anclaRef.current;
        anclaRef.current = null;
        if (!ancla?.el.isConnected) return undefined;
        const corregir = () => {
            if (!ancla.el.isConnected) return;
            const delta = ancla.el.getBoundingClientRect().top - ancla.top;
            if (Math.abs(delta) > 0.5) scrollDe(ancla.el).scrollTop += delta;
        };
        corregir();
        // Y otra vez en los dos cuadros siguientes: Ionic recalcula DESPUÉS
        // el alto de cabeceras y barras (también en rem), y eso volvía a
        // empujar el contenido (medido: 22 px de más en el primer paso).
        let r2 = 0;
        const r1 = requestAnimationFrame(() => { corregir(); r2 = requestAnimationFrame(corregir); });
        return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
    }, [escalaTexto, zoomNavegador]);

    // Alto contraste: paletas nativas de Ionic (clase en el <html>).
    useEffect(() => {
        document.documentElement.classList.toggle('ion-palette-high-contrast', altoContraste);
    }, [altoContraste]);

    useEffect(() => {
        document.body.classList.toggle('ax-bold', negrita);
    }, [negrita]);

    // Con el valor de ARRANQUE, no con `reducirMovimiento` en vivo — ver el
    // porqué junto a `reducirMovimientoAlArrancar`. Efecto de una sola vez
    // (deps vacías a propósito).
    useEffect(() => {
        document.body.classList.toggle('ax-reduce-motion', reducirMovimientoAlArrancar);
    }, []);

    // Persistencia
    useEffect(() => {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ escalaTexto, altoContraste, negrita, reducirMovimiento }),
        );
    }, [escalaTexto, altoContraste, negrita, reducirMovimiento]);

    const restablecer = useCallback(() => {
        setEscalaTexto(A11Y_DEFAULTS.escalaTexto);
        setAltoContraste(A11Y_DEFAULTS.altoContraste);
        setNegrita(A11Y_DEFAULTS.negrita);
        setReducirMovimiento(A11Y_DEFAULTS.reducirMovimiento);
    }, [setEscalaTexto]);

    const actual = { escalaTexto, altoContraste, negrita, reducirMovimiento };
    const enDefecto = Object.keys(A11Y_DEFAULTS).every((k) => actual[k] === A11Y_DEFAULTS[k]);

    // Verdad mientras el ajuste elegido difiera del que se aplicó al
    // arrancar — ver `reducirMovimientoAlArrancar`. Se lo dice a Preferencias
    // para que muestre el aviso de "hace falta recargar" (mismo trato que
    // Ionic le da a su propio `animated`, no uno mejor).
    const reinicioPendiente = reducirMovimiento !== reducirMovimientoAlArrancar;

    const value = useMemo(
        () => ({
            escalaTexto,
            setEscalaTexto,
            altoContraste,
            setAltoContraste,
            negrita,
            setNegrita,
            reducirMovimiento,
            setReducirMovimiento,
            restablecer,
            enDefecto,
            reinicioPendiente,
        }),
        [escalaTexto, setEscalaTexto, altoContraste, negrita, reducirMovimiento, restablecer, enDefecto, reinicioPendiente],
    );

    return (
        <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>
    );
};

export const useAccessibility = () => useContext(AccessibilityContext);
