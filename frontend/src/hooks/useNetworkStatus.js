import { useEffect, useState } from 'react';
import { Network } from '@capacitor/network';

// @capacitor/network funciona igual en Web (usa navigator.onLine +
// window.addEventListener('online'/'offline') por debajo) que en iOS/Android
// (API nativa de conectividad) — un solo hook para las tres plataformas.
export function useNetworkStatus() {
    const [conectado, setConectado] = useState(true);

    useEffect(() => {
        let handle;
        Network.getStatus().then((s) => setConectado(s.connected));
        Network.addListener('networkStatusChange', (s) => setConectado(s.connected)).then((h) => {
            handle = h;
        });
        return () => {
            handle?.remove();
        };
    }, []);

    return conectado;
}
