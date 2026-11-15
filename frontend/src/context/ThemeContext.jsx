import { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { MODOS, esPaleta, esDarkNative } from './themeOptions';

const ThemeContext = createContext(null);

const STORAGE_KEY = 'theme-mode';
const STORAGE_PALETA = 'theme-paleta';
const LEGACY_KEY = 'theme-dark'; // versión anterior: booleano claro/oscuro

const MQ_OSCURO = '(prefers-color-scheme: dark)';

// Modo inicial: lo guardado; si viene de la versión anterior (booleano), se
// migra a modo explícito; si nunca eligió nada, seguimos al sistema.
const modoInicial = () => {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (MODOS.includes(guardado)) return guardado;

    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy !== null) {
        const migrado = legacy === 'true' ? 'oscuro' : 'claro';
        localStorage.setItem(STORAGE_KEY, migrado);
        localStorage.removeItem(LEGACY_KEY);
        return migrado;
    }
    return 'sistema';
};

const paletaInicial = () => {
    const guardado = localStorage.getItem(STORAGE_PALETA);
    return esPaleta(guardado) ? guardado : 'default';
};

export const ThemeProvider = ({ children }) => {
    const [modo, setModoState] = useState(modoInicial);
    const [paleta, setPaletaState] = useState(paletaInicial);
    // Lo que el sistema operativo pide ahora mismo (solo importa en 'sistema').
    const [sistemaOscuro, setSistemaOscuro] = useState(
        () => window.matchMedia(MQ_OSCURO).matches,
    );

    // `dark` es el resultado efectivo: lo que realmente se está pintando. Una
    // paleta dark-native (deep) fuerza oscuro sin importar el modo elegido.
    const dark = esDarkNative(paleta)
        ? true
        : modo === 'sistema'
          ? sistemaOscuro
          : modo === 'oscuro';

    // Aplica en el <html> la clase de oscuro de Ionic y el atributo de paleta.
    // El atributo `data-theme` es el gancho de los bloques de tokens de la
    // paleta activa; deep además necesita `.ion-palette-dark` para que las
    // reglas de componente de Ionic vayan en oscuro (los tokens los pone deep).
    // useLayoutEffect y no useEffect: el cambio de tema líquido (simdes/tema.js)
    // lo aplica con flushSync y la clase tiene que estar puesta al terminar.
    useLayoutEffect(() => {
        document.documentElement.classList.toggle('ion-palette-dark', dark);
        document.documentElement.setAttribute('data-theme', paleta);
        document
            .querySelector('meta[name="color-scheme"]')
            ?.setAttribute('content', dark ? 'dark light' : 'light dark');
    }, [dark, paleta]);

    // Seguimos los cambios del sistema siempre (no solo en modo 'sistema'):
    // así, si el usuario vuelve a 'sistema', el valor ya está fresco.
    useEffect(() => {
        const mq = window.matchMedia(MQ_OSCURO);
        const onChange = (e) => setSistemaOscuro(e.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);

    const setModo = useCallback((nuevo) => {
        if (!MODOS.includes(nuevo)) return;
        localStorage.setItem(STORAGE_KEY, nuevo);
        setModoState(nuevo);
    }, []);

    const setPaleta = useCallback((nueva) => {
        if (!esPaleta(nueva)) return;
        localStorage.setItem(STORAGE_PALETA, nueva);
        setPaletaState(nueva);
    }, []);

    // Compatibilidad con el toggle binario anterior: alternar deja el modo
    // explícito (sale de 'sistema', que es lo que el usuario espera al tocarlo).
    const toggleDark = useCallback(() => {
        setModo(dark ? 'claro' : 'oscuro');
    }, [dark, setModo]);

    const value = useMemo(
        () => ({
            modo,
            setModo,
            dark,
            toggleDark,
            sigueAlSistema: modo === 'sistema',
            paleta,
            setPaleta,
            // ¿La paleta activa fija el modo? (deep = siempre oscuro; el
            // selector claro/oscuro no aplica y la UI lo puede deshabilitar.)
            paletaFijaModo: esDarkNative(paleta),
        }),
        [modo, setModo, dark, toggleDark, paleta, setPaleta],
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
