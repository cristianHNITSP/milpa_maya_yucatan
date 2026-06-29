import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const ThemeContext = createContext(null);

const STORAGE_KEY = 'theme-dark';

// Preferencia inicial: lo guardado por el usuario; si nunca eligió, el sistema.
const getInitialDark = () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === 'true';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

export const ThemeProvider = ({ children }) => {
    const [dark, setDark] = useState(getInitialDark);

    // Aplica/quita la paleta oscura de Ionic en el <html>.
    useEffect(() => {
        document.documentElement.classList.toggle('ion-palette-dark', dark);
    }, [dark]);

    // Si el usuario no ha elegido manualmente, seguimos los cambios del sistema.
    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = (e) => {
            if (localStorage.getItem(STORAGE_KEY) === null) setDark(e.matches);
        };
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);

    const toggleDark = useCallback(() => {
        setDark((prev) => {
            const next = !prev;
            localStorage.setItem(STORAGE_KEY, String(next));
            return next;
        });
    }, []);

    return (
        <ThemeContext.Provider value={{ dark, toggleDark }}>
            {children}
        </ThemeContext.Provider>
    );
};

export const useTheme = () => useContext(ThemeContext);
