/**
 * "Capas de datos": una hoja que se QUEDA abierta sobre el mapa (HojaPaso, sin
 * velo) en vez del menú de botones de Ionic, que se cerraba con cada toque.
 *
 *   · Varias capas a la vez (interruptores). Con una se pinta sobre el mapa;
 *     con dos o más no se pinta ninguna y el mapa sirve para plantar
 *     banderitas que enseñan el valor de todas en su punto
 *     (utils/rasterCapaEstilo.js).
 *   · La opacidad con el deslizador de ola (bits/WakeSlider), el mismo de
 *     Ajustes: se arrastra sin que la hoja se cierre (pedido: "el bajo y
 *     subida de opacidad a este tipo de slider").
 */
import { useEffect, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { closeCircleOutline, optionsOutline } from 'ionicons/icons';
import { HojaPaso } from './HojaPaso';
import SquishSwitch from './bits/SquishSwitch';
import WakeSlider from './bits/WakeSlider';
import Boton from './bits/Boton';
import { Renglon, Rotulo, Nota } from './bits/Seccion';
import { DIMENSIONES_RASTER } from '../utils/gisRasterDatos';
import {
    alternarDimension, establecerActivo, establecerOpacidad, obtenerRasterCapa, onCambioRasterCapa,
} from '../utils/rasterCapaEstilo';

export default function CapasDatosHoja({ abierta, onCerrar }) {
    const [capa, setCapa] = useState(obtenerRasterCapa);
    useEffect(() => onCambioRasterCapa(setCapa), []);
    const elegidas = capa.activo ? capa.dimensiones : [];

    return (
        <HojaPaso abierta={abierta} onCerrar={onCerrar} titulo="Capas de datos">
            {DIMENSIONES_RASTER.map((d) => (
                <Renglon key={d.id} lines="none">
                    <SquishSwitch checked={elegidas.includes(d.id)} onIonChange={() => alternarDimension(d.id)}>
                        <Rotulo>
                            {d.label}
                            <Nota>{` ${d.unidad}`}</Nota>
                        </Rotulo>
                    </SquishSwitch>
                </Renglon>
            ))}
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <Nota>
                        {elegidas.length > 1
                            ? 'Con varias capas no se pinta ninguna: toca el mapa para dejar una banderita con el valor de todas en ese punto.'
                            : 'Con una capa se pinta sobre el mapa. Elige varias para ver todas juntas en una banderita.'}
                    </Nota>
                </Rotulo>
            </Renglon>
            {/* La opacidad solo tiene sentido con una capa pintada. */}
            {capa.pinta && (
                <Renglon lines="none">
                    <IonIcon slot="start" icon={optionsOutline} color="medium" aria-hidden="true" />
                    <WakeSlider
                        aria-label="Opacidad de la capa de datos"
                        min={10}
                        max={80}
                        step={5}
                        value={Math.round(capa.opacidad * 100)}
                        onIonInput={(e) => establecerOpacidad(e.detail.value / 100)}
                        izquierda={<span style={{ fontSize: '0.75rem' }}>Opacidad</span>}
                        formatValue={(v) => `${v}%`}
                    />
                </Renglon>
            )}
            {capa.activo && (
                <Boton variante="claro" tam="sm" icono={closeCircleOutline} onClick={() => establecerActivo(false)}>
                    {elegidas.length > 1 ? 'Quitar las capas' : 'Quitar la capa'}
                </Boton>
            )}
        </HojaPaso>
    );
}
