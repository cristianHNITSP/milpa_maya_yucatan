import { useEffect, useState } from 'react';
import { preferenciasMapa, onCambioPreferenciasMapa } from '../utils/preferenciasMapa';
import { obtenerEstiloDosel, onCambioEstiloDosel } from '../utils/doselEstilo';

/**
 * Cómo está configurado el mapa ahora mismo, como una cadena que cambia
 * cuando cambia la configuración.
 *
 * Sirve para que una vista que depende de esa configuración se entere. El
 * caso concreto: la miniatura de una parcela se cachea por firma, y la firma
 * ya incluye la configuración (utils/miniaturasParcela.js) — pero la tarjeta
 * solo recalcula esa firma si vuelve a renderizar, y cambiar la capa base del
 * mapa principal no la hacía renderizar. Resultado: la vista previa seguía
 * enseñando la configuración anterior mientras el detalle, que dibuja en vivo,
 * ya obedecía. Se reportó justo así.
 *
 * Las dos preferencias viven en módulos distintos —la capa base y el relieve
 * en `preferenciasMapa`, el estilo del dosel en `doselEstilo`— y se escuchan
 * las dos: quien mira esto quiere saber si cambió ALGO de cómo se ve el mapa.
 */
export default function useFirmaVista() {
    const leer = () => {
        const p = preferenciasMapa();
        return [p.baseLayer, p.relieve ? 'r' : '-', obtenerEstiloDosel()].join(';');
    };
    const [firma, setFirma] = useState(leer);

    useEffect(() => {
        const refrescar = () => setFirma(leer());
        const sueltaPrefs = onCambioPreferenciasMapa(refrescar);
        const sueltaDosel = onCambioEstiloDosel(refrescar);
        return () => { sueltaPrefs?.(); sueltaDosel?.(); };
    }, []);

    return firma;
}
