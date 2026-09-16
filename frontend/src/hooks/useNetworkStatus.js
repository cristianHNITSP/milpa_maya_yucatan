import { useEffect, useState } from 'react';
import { Network } from '@capacitor/network';

// ── "Usar solo lo descargado" ───────────────────────────────────────────────
//
// NO es "modo sin conexión": el punto no es simular una desconexión, es
// forzar a la app a comportarse como si SOLO existiera lo que ya está
// guardado en el dispositivo (vegetación, Ciudad 3D, negocios, capas GIS), aunque haya
// red de sobra. Pedido explícito: probar qué tanto del mapa funciona con lo
// descargado, sin tener que cortar la conexión de verdad (modo avión,
// devtools) solo para comprobarlo.
//
// Técnicamente se implementa igual que forzar "sin conexión" — el resto de
// la app (MapPage, MapView) ya sabe leer de lo local cuando `conectado` da
// `false`, así que no hace falta un camino de código aparte, solo mentirle a
// esa señal. La diferencia es de INTENCIÓN, no de mecanismo: por eso el
// nombre no dice "offline".
//
// Persistido en localStorage (mismo patrón que `simdes_perf` en
// utils/perfLog.js) para que sobreviva una recarga — activarlo para probar y
// que se te olvide que quedó prendido sería peor que no tenerlo. `CustomEvent`
// propio porque el evento nativo `storage` NO se dispara en la MISMA pestaña
// que hizo el cambio (solo en las demás) — el interruptor (Preferencias) y
// quien lo consume (este hook) viven en componentes distintos de la misma
// pestaña.
const CLAVE_SOLO_DESCARGAS = 'simdes_solo_descargas';
const EVENTO_CAMBIO = 'simdes:solo-descargas-cambio';

export function usarSoloDescargas() {
    try {
        return localStorage.getItem(CLAVE_SOLO_DESCARGAS) === '1';
    } catch {
        return false; // almacenamiento bloqueado (privado/permisos): se asume apagado, no fuerza nada por sorpresa
    }
}

export function establecerUsarSoloDescargas(activo) {
    try {
        if (activo) localStorage.setItem(CLAVE_SOLO_DESCARGAS, '1');
        else localStorage.removeItem(CLAVE_SOLO_DESCARGAS);
    } catch {
        // Sin almacenamiento no persiste entre recargas, pero el interruptor
        // en memoria (vía el evento de abajo) sigue funcionando esta sesión.
    }
    window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO));
}

// @capacitor/network funciona igual en Web (usa navigator.onLine +
// window.addEventListener('online'/'offline') por debajo) que en iOS/Android
// (API nativa de conectividad) — un solo hook para las tres plataformas.
export function useNetworkStatus() {
    const [conectado, setConectado] = useState(true);
    const [soloDescargas, setSoloDescargas] = useState(usarSoloDescargas);

    useEffect(() => {
        let handle;
        Network.getStatus().then((s) => setConectado(s.connected));
        Network.addListener('networkStatusChange', (s) => setConectado(s.connected)).then((h) => {
            handle = h;
        });
        const alCambiar = () => setSoloDescargas(usarSoloDescargas());
        window.addEventListener(EVENTO_CAMBIO, alCambiar);
        return () => {
            handle?.remove();
            window.removeEventListener(EVENTO_CAMBIO, alCambiar);
        };
    }, []);

    // "Usar solo lo descargado" GANA sobre el estado real de red: es justo
    // el punto — que el resto de la app no necesite saber que es una prueba,
    // vea "sin conexión" tal cual vería la real y tome el camino que ya lee
    // de lo local.
    return soloDescargas ? false : conectado;
}
