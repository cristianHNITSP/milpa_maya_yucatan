import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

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

export const AccessibilityProvider = ({ children }) => {
    const guardado = cargar();
    const [escalaTexto, setEscalaTexto] = useState(guardado.escalaTexto);
    const [altoContraste, setAltoContraste] = useState(guardado.altoContraste);
    const [negrita, setNegrita] = useState(guardado.negrita);
    const [reducirMovimiento, setReducirMovimiento] = useState(guardado.reducirMovimiento);

    // Escala tipográfica: Ionic 8 usa rem, así que el tamaño raíz reescala la UI.
    useEffect(() => {
        document.documentElement.style.fontSize = `${BASE_FONT_PX * escalaTexto}px`;
    }, [escalaTexto]);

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
    }, []);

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
        [escalaTexto, altoContraste, negrita, reducirMovimiento, restablecer, enDefecto, reinicioPendiente],
    );

    return (
        <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>
    );
};

export const useAccessibility = () => useContext(AccessibilityContext);
