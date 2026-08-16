import { useCallback, useEffect, useRef, useState } from 'react';

// Tiempo que el IonRefresher tarda en replegarse tras event.detail.complete().
// Si reemplazamos el skeleton por el contenido real en el MISMO tick en que el
// refresher se repliega, el reflow grande del swap pelea con la animación de
// repliegue del gesto: en Android/iOS eso se ve como un scroll roto/con saltos.
const SNAP_BACK_MS = 300;

// Simula la carga nativa de datos (aún no hay API conectada): `cargando` es
// true en el primer montaje y en cada pull-to-refresh. `handleRefresh` deja
// que el gesto del IonRefresher termine de replegarse antes de intercambiar
// skeleton por contenido real, para no competir con esa animación.
export const useSimulatedLoad = (latencyMs = 700) => {
    const [cargando, setCargando] = useState(true);

    // Todos los temporizadores vivos, para poder cancelarlos.
    //
    // Antes se lanzaban dos `setTimeout` anidados sueltos y NADIE los
    // cancelaba. Consecuencias reales: al desmontarse la página a mitad de un
    // refresco (cambio de sección, cerrar sesión) seguían disparando sobre un
    // componente muerto y llamaban a `complete()` de un refresher ya destruido;
    // y dos refrescos seguidos apilaban temporizadores, así que el del PRIMERO
    // podía llegar tarde y apagar el `cargando` del SEGUNDO —o al revés—
    // dejando la barra encendida sin nadie que la apagara.
    const timers = useRef([]);
    const vivo = useRef(true);

    const limpiar = () => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
    };

    // `programar` en vez de setTimeout pelado: registra el id para poder
    // cancelarlo y no ejecuta nada si el componente ya se desmontó.
    const programar = useCallback((fn, ms) => {
        const id = setTimeout(() => {
            timers.current = timers.current.filter((t) => t !== id);
            if (vivo.current) fn();
        }, ms);
        timers.current.push(id);
        return id;
    }, []);

    useEffect(() => {
        vivo.current = true;
        programar(() => setCargando(false), latencyMs);
        return () => {
            vivo.current = false;
            limpiar();
        };
    }, [latencyMs, programar]);

    const handleRefresh = useCallback((event) => {
        // Un refresco nuevo invalida al anterior: si no, el temporizador viejo
        // apaga la carga del nuevo (o la deja encendida para siempre).
        limpiar();
        setCargando(true);
        programar(() => {
            // `complete` puede no existir si el evento no viene del refresher
            // (p. ej. un refresco disparado a mano desde un botón).
            event?.detail?.complete?.();
            programar(() => setCargando(false), SNAP_BACK_MS);
        }, latencyMs);
    }, [latencyMs, programar]);

    return [cargando, handleRefresh];
};
