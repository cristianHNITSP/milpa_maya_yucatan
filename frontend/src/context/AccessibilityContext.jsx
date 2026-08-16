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
    try {
        return { ...A11Y_DEFAULTS, ...(JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}) };
    } catch {
        return { ...A11Y_DEFAULTS };
    }
};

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

    useEffect(() => {
        document.body.classList.toggle('ax-reduce-motion', reducirMovimiento);
    }, [reducirMovimiento]);

    // Si el sistema pide reducir movimiento y el usuario nunca tocó estos
    // ajustes, lo activamos: respetar la preferencia del SO es lo esperado en
    // móvil. Una vez que hay algo guardado, manda la elección del usuario.
    useEffect(() => {
        if (localStorage.getItem(STORAGE_KEY) !== null) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            setReducirMovimiento(true);
        }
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
        }),
        [escalaTexto, altoContraste, negrita, reducirMovimiento, restablecer, enDefecto],
    );

    return (
        <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>
    );
};

export const useAccessibility = () => useContext(AccessibilityContext);
