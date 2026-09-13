import { createContext, useContext, useState, useCallback, useMemo } from 'react';

/**
 * Con qué juego de supuestos se ven los números del proyecto — neutro
 * (prudente) u optimista (estudio de Valladolid) — en toda la app, no solo
 * en la pantalla donde se tocó.
 *
 * Mismo patrón exacto que `ThemeContext.jsx` (claro/oscuro): una
 * preferencia del USUARIO, en `localStorage`, no del proyecto ni de la
 * parcela — alternar la vista en una tarjeta de "Mis Parcelas" cambia lo
 * que se ve en el resumen de arriba y en la próxima parcela que se abra,
 * igual que cambiar el tema no es "solo para esta pantalla".
 */
const EscenarioContext = createContext(null);

const STORAGE_KEY = 'vista-escenario';
// 'neutro' y no `null`: es el único escenario que TODO proyecto guardado
// tiene garantizado (ver ProyectoDimensionamiento.escenario, siempre
// 'neutro' en sus columnas reales) — arrancar en uno que puede faltar
// dejaría la vista por defecto mostrando "no disponible" la primera vez.
const ESCENARIO_POR_DEFECTO = 'neutro';

const escenarioInicial = () => localStorage.getItem(STORAGE_KEY) || ESCENARIO_POR_DEFECTO;

export const EscenarioProvider = ({ children }) => {
    const [escenario, setEscenarioState] = useState(escenarioInicial);

    // Sin validar contra una lista cerrada de claves: a diferencia del tema
    // (un enum fijo, `MODOS`), los escenarios los define el backend
    // (`ESCENARIOS` en calculos/modelos_parametro.py) y pueden crecer sin
    // que este archivo se entere. Cualquier clave no reconocida en pantalla
    // ya cae a mostrar la clave cruda (`ETIQUETA_ESCENARIO[clave] ??
    // clave`, ver utils/escenarios.js), así que no hace falta bloquearla
    // aquí también.
    // `null` significa "vuelve al de por omisión", no "no hagas nada". Antes
    // era un no-op silencioso, y sus dos llamadores creían lo contrario:
    // `MecateDetalleModal` hace `setEscenario(null)` al calcular para dejar
    // de mirar un escenario que puede no existir en el cálculo nuevo, y eso
    // nunca ocurría. Como esto se guarda en `localStorage`, el escenario
    // elegido una vez quedaba pegado en toda la app y entre recargas: si el
    // proyecto no lo tenía guardado, la pantalla avisaba de que había que
    // "recalcular pidiéndolo" y no había forma de volver atrás.
    const setEscenario = useCallback((nuevo) => {
        if (!nuevo) {
            localStorage.removeItem(STORAGE_KEY);
            setEscenarioState(ESCENARIO_POR_DEFECTO);
            return;
        }
        localStorage.setItem(STORAGE_KEY, nuevo);
        setEscenarioState(nuevo);
    }, []);

    const value = useMemo(() => ({ escenario, setEscenario }), [escenario, setEscenario]);

    return <EscenarioContext.Provider value={value}>{children}</EscenarioContext.Provider>;
};

export const useEscenario = () => useContext(EscenarioContext);
