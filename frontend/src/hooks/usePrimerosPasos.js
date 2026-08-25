import { useEffect, useState } from 'react';
import { onCambioPrimerosPasos } from '../utils/primerosPasos';

/**
 * Pasos de onboarding pendientes (utils/primerosPasos.js) — pub-sub, así que
 * dos consumidores a la vez (la campana del header y la del raíl de
 * escritorio, por ejemplo) comparten el mismo cálculo en vez de pedirlo cada
 * uno por su cuenta.
 */
export function usePrimerosPasos() {
    const [pasos, setPasos] = useState([]);
    const [cargando, setCargando] = useState(true);
    useEffect(() => onCambioPrimerosPasos((p, c) => {
        setPasos(p);
        setCargando(c);
    }), []);
    return { pasos, cargando };
}
