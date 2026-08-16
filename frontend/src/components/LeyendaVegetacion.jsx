import { useState, useEffect } from 'react';
import { obtenerEstiloDosel, onCambioEstiloDosel } from '../utils/doselEstilo';
import { CATEGORIAS_DOSEL, colorDoselCss } from '../utils/dosel';
import './LeyendaVegetacion.css';

// Aparece SOLO mientras la capa de vegetación está activa (MapPage la monta
// condicionalmente) — nadie tiene que buscarla ni tocar nada extra para
// verla, y desaparece sola al apagar la capa en vez de quedar como un
// elemento más que aprender. Los colores salen de la MISMA función que
// pinta el mapa (utils/dosel.js) — si cambia la paleta (preferencia del
// usuario, ver PreferenciasMenu), la leyenda cambia sola con ella.
const LeyendaVegetacion = () => {
    const [estilo, setEstilo] = useState(obtenerEstiloDosel);
    useEffect(() => onCambioEstiloDosel(setEstilo), []);

    return (
        <div className="leyenda-veg" role="note" aria-label="Referencia de color de vegetación">
            {CATEGORIAS_DOSEL.map((c) => (
                <div key={c.label} className="leyenda-veg__fila">
                    <span
                        className="leyenda-veg__muestra"
                        style={{ background: colorDoselCss(estilo, c.alturaEjemplo) }}
                        aria-hidden="true"
                    />
                    <span className="leyenda-veg__texto">{c.label}</span>
                </div>
            ))}
        </div>
    );
};

export default LeyendaVegetacion;
