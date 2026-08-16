import { useEffect, useState } from 'react';
import { obtenerRasterCapa, onCambioRasterCapa } from '../utils/rasterCapaEstilo';
import { obtenerCapaRaster, dimensionPorId } from '../utils/gisRasterDatos';
import { gradienteCss } from '../utils/rasterColorRampas';
import './LeyendaRaster.css';

// Se muestra SOLO mientras la capa de datos está activa — igual criterio que
// LeyendaVegetacion, solo que aquí la preferencia (rasterCapaEstilo.js) vive
// fuera de React y este componente se suscribe directo (mismo patrón que
// MapView.jsx usa para doselEstilo.js), en vez de que MapPage la monte
// condicionalmente: nadie tiene que aprenderse un elemento nuevo permanente.
//
// El gradiente y los min/max salen de la MISMA promesa cacheada que usa
// MapView para pintar el mapa (utils/gisRasterDatos.js): si no coincidieran,
// la leyenda mentiría sobre lo que se está viendo.
const LeyendaRaster = () => {
    const [activo, setActivo] = useState(() => obtenerRasterCapa().activo);
    const [estado, setEstado] = useState(null);

    // onCambioRasterCapa (pub-sub simple, ver rasterCapaEstilo.js) no admite
    // cancelar una suscripción a mitad de callback como sí lo hace un
    // useEffect — por eso el descarte de una respuesta ya obsoleta se hace a
    // mano comparando contra la dimensión más reciente, no con un flag de
    // limpieza que aquí nunca se ejecutaría.
    useEffect(() => onCambioRasterCapa(({ activo: a, dimension }) => {
        setActivo(a);
        if (!a) return;
        obtenerCapaRaster(dimension).then((r) => {
            if (r?.dimension.id === dimension) setEstado(r);
        });
    }), []);

    if (!activo || !estado) return null;
    const { min, max, dimension } = estado;
    const dim = dimensionPorId(dimension.id);
    const fmt = (v) => (Number.isInteger(v) ? v : v.toFixed(1));

    return (
        <div className="leyenda-raster" role="note" aria-label={`Referencia de color: ${dim.label}`}>
            <span className="leyenda-raster__titulo">{dim.label}</span>
            <div className="leyenda-raster__barra" style={{ background: gradienteCss(dim.id) }} aria-hidden="true" />
            <div className="leyenda-raster__extremos">
                <span>{fmt(min)}</span>
                <span className="leyenda-raster__unidad">{dim.unidad}</span>
                <span>{fmt(max)}</span>
            </div>
        </div>
    );
};

export default LeyendaRaster;
