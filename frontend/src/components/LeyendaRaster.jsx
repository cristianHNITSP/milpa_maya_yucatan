import { useEffect, useState, useRef, useCallback } from 'react';
import { IonIcon } from '@ionic/react';
import { removeOutline } from 'ionicons/icons';
import { obtenerRasterCapa, onCambioRasterCapa } from '../utils/rasterCapaEstilo';
import { obtenerCapaRaster, dimensionPorId } from '../utils/gisRasterDatos';
import { gradienteCss, rampaIndustrial, claveDeRampa } from '../utils/rasterColorRampas';
import { estiloVisual, onCambioEstiloVisual } from '../utils/estiloVisual';
import { LEYENDA_RASTER, estaPlegada, alternarPlegada, onCambioPlegadas } from '../utils/leyendasPlegadas';
import { motion } from 'motion/react';
import { altoControlMapa, esquinaAbajoCercana, useGestoTarjeta } from '../hooks/useGestoTarjeta';
import { abrirTarjetaHud } from '../utils/tarjetasHud';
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
    // Solo cuando se PINTA (una capa elegida): con varias no hay colores en
    // el mapa que explicar (utils/rasterCapaEstilo.js).
    const [activo, setActivo] = useState(() => obtenerRasterCapa().pinta);
    const [estado, setEstado] = useState(null);
    // Con el mapa «Industrial» la leyenda enseña la misma rampa que el mapa
    // (rasterColorRampas.js); cambia con el tema y con claro/oscuro.
    const [rampaInd, setRampaInd] = useState(null);
    useEffect(() => {
        const leer = () => setRampaInd(estiloVisual() === 'endfield' ? claveDeRampa(rampaIndustrial()) : null);
        // Las variables CSS de la paleta se actualizan al cambiar la clase de <html>.
        const vigia = new MutationObserver(() => setTimeout(leer, 0));
        vigia.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        const baja = onCambioEstiloVisual(() => setTimeout(leer, 0));
        leer();
        return () => { vigia.disconnect(); baja?.(); };
    }, []);

    // onCambioRasterCapa (pub-sub simple, ver rasterCapaEstilo.js) no admite
    // cancelar una suscripción a mitad de callback como sí lo hace un
    // useEffect — por eso el descarte de una respuesta ya obsoleta se hace a
    // mano comparando contra la dimensión más reciente, no con un flag de
    // limpieza que aquí nunca se ejecutaría.
    useEffect(() => onCambioRasterCapa(({ pinta: a, dimension }) => {
        setActivo(a);
        if (!a) return;
        obtenerCapaRaster(dimension).then((r) => {
            if (r?.dimension.id === dimension) setEstado(r);
        });
    }), []);

    const [plegada, setPlegada] = useState(() => estaPlegada(LEYENDA_RASTER));
    useEffect(() => onCambioPlegadas(() => setPlegada(estaPlegada(LEYENDA_RASTER))), []);
    // Jalarla hacia abajo (su borde) la pliega; hacia arriba se estira. Se
    // apachurra hacia la esquina donde queda su botón: abajo a la izquierda,
    // o a la derecha en pantalla angosta (apilada con la de vegetación,
    // MapPage.css).
    const { montar: montarTarjeta, ...gesto } = useGestoTarjeta({
        borde: 'abajo',
        // La esquina donde está AHORA (cambia al tumbar el teléfono).
        origen: esquinaAbajoCercana,
        tamMini: () => ({ w: altoControlMapa(), h: altoControlMapa() }),
        onMinimizar: () => alternarPlegada(LEYENDA_RASTER),
    });
    // Desplegada cuenta como recién abierta: si pisa a otra tarjeta del mapa,
    // la más antigua cede; y si después la pisa otra más reciente (la del
    // punto, consejos, el panel de tres rayas), se minimiza ella
    // (utils/tarjetasHud.js; pedido: "si se enciman, se cierra la más
    // antigua").
    const tarjetaRef = useRef(null);
    const refTarjeta = useCallback((el) => { tarjetaRef.current = el; montarTarjeta(el); }, [montarTarjeta]);
    const minimizarRef = useRef(gesto.minimizar);
    useEffect(() => { minimizarRef.current = gesto.minimizar; });
    useEffect(() => {
        const el = tarjetaRef.current;
        if (plegada || !el) return undefined;
        abrirTarjetaHud(el);
        const ceder = () => minimizarRef.current();
        el.addEventListener('ceder', ceder);
        return () => el.removeEventListener('ceder', ceder);
    }, [plegada]);


    if (!activo || !estado) return null;
    const { min, max, dimension } = estado;
    const dim = dimensionPorId(dimension.id);
    const fmt = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
    const abrir = (e) => { gesto.abrir(e?.currentTarget); alternarPlegada(LEYENDA_RASTER); };

    // Plegada: un botón del tamaño de un control de mapa. Se recuerda entre
    // sesiones (utils/leyendasPlegadas.js) — plegarla es "ya me la sé", y
    // tener que repetirlo en cada visita haría inútil el botón.
    if (plegada) {
        return (
            <motion.button
                // Al plegarse o desplegarse la otra leyenda, esta se recoloca
                // VIAJANDO con un resorte (LayoutGroup en MapPage); antes se
                // teletransportaba (reportado).
                layout="position"
                transition={{ layout: { type: 'spring', stiffness: 520, damping: 26 } }}
                type="button"
                className="leyenda-raster leyenda-raster--plegada"
                onClick={abrir}
                aria-label={`Mostrar referencia de color: ${dim.label}`}
                title={dim.label}
            >
                {/* El propio gradiente de la variable, no un icono de capas:
                    ese glifo ya es el del botón "Capas de datos" de la columna
                    de controles y se leía como el mismo control repetido. El
                    gradiente dice qué escala se está viendo. */}
                <span
                    className="leyenda-raster__gradiente"
                    style={{ background: gradienteCss(dim.id, rampaInd) }}
                    aria-hidden="true"
                />
            </motion.button>
        );
    }

    return (
        <motion.div ref={refTarjeta} data-tarjeta-hud layout="position" transition={{ layout: { type: 'spring', stiffness: 520, damping: 26 } }} className="leyenda-raster" role="note" aria-label={`Referencia de color: ${dim.label}`}
                    style={gesto.style} onPanStart={gesto.onPanStart} onPan={gesto.onPan} onPanEnd={gesto.onPanEnd}>
            <button
                type="button"
                className="leyenda-plegar"
                onClick={gesto.minimizar}
                aria-label={`Ocultar referencia de color: ${dim.label}`}
                title="Ocultar"
            >
                <IonIcon icon={removeOutline} aria-hidden="true" />
            </button>
            {/* Hueco a la derecha del título para que el botón de plegar no se
                le monte encima cuando la etiqueta es larga ("Irradiación
                solar"). */}
            <span className="leyenda-raster__titulo">{dim.label}</span>
            <div className="leyenda-raster__barra" style={{ background: gradienteCss(dim.id, rampaInd) }} aria-hidden="true" />
            <div className="leyenda-raster__extremos">
                <span>{fmt(min)}</span>
                <span className="leyenda-raster__unidad">{dim.unidad}</span>
                <span>{fmt(max)}</span>
            </div>
        </motion.div>
    );
};

export default LeyendaRaster;
