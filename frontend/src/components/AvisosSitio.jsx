/**
 * Lo que el sitio dice del terreno o del pozo (backend gis/sitio.py): agua,
 * poca vegetación, poco espacio alrededor, construcciones cerca. Son
 * SUGERENCIAS: no cambian el cálculo ni impiden nada (lo que impide es el
 * aviso rojo de "sobre la ciudad").
 */
import { IonIcon } from '@ionic/react';
import {
    alertCircleOutline, businessOutline, informationCircleOutline, layersOutline, leafOutline,
    resizeOutline, trendingUpOutline, waterOutline,
} from 'ionicons/icons';
import Pastilla from './bits/Pastilla';
import './AvisosSitio.css';

const POR_PRIORIDAD = {
    alta: { color: 'warning', icono: alertCircleOutline, etiqueta: 'Importante' },
    media: { color: 'primary', icono: leafOutline, etiqueta: 'Conviene saberlo' },
    info: { color: 'secondary', icono: informationCircleOutline, etiqueta: 'Dato' },
};

// El icono dice DE QUÉ es el aviso; el color, qué tan urgente.
const ICONO_DE = {
    suelo: layersOutline, suelo_pesado: layersOutline, suelo_arenoso: layersOutline,
    suelo_alcalino: layersOutline, suelo_acido: layersOutline,
    pendiente: trendingUpOutline,
    agua: waterOutline, agua_cerca: waterOutline, agua_profundidad: waterOutline,
    edificio_cerca: businessOutline, poco_espacio: resizeOutline, poca_vegetacion: leafOutline,
};

export default function AvisosSitio({ avisos, className = '' }) {
    if (!avisos?.length) return null;
    return (
        <div className={`avisos-sitio ${className}`} role="status" aria-live="polite">
            {avisos.map((a) => {
                const p = POR_PRIORIDAD[a.prioridad] ?? POR_PRIORIDAD.info;
                return (
                    <div className="avisos-sitio__item" key={a.clave}>
                        <Pastilla color={p.color} className="avisos-sitio__titulo" title={p.etiqueta}>
                            <IonIcon icon={ICONO_DE[a.clave.replace(/^pozo:/, '')] ?? p.icono} aria-hidden="true" />
                            {a.titulo}
                        </Pastilla>
                        <p className="avisos-sitio__texto">{a.texto}</p>
                    </div>
                );
            })}
        </div>
    );
}
