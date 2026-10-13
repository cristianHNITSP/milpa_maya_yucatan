import { useState, useEffect, useRef, useCallback } from 'react';
import { motion } from 'motion/react';
import { altoControlMapa, esquinaAbajoCercana, useGestoTarjeta } from '../hooks/useGestoTarjeta';
import { abrirTarjetaHud } from '../utils/tarjetasHud';
import { IonIcon } from '@ionic/react';
import { removeOutline } from 'ionicons/icons';
import { obtenerEstiloDosel, onCambioEstiloDosel } from '../utils/doselEstilo';
import { CATEGORIAS_DOSEL, colorDoselCss } from '../utils/dosel';
import { CLASES_USO_SUELO } from '../utils/usoSuelo';
import { LEYENDA_VEGETACION, estaPlegada, alternarPlegada, onCambioPlegadas } from '../utils/leyendasPlegadas';
import './LeyendaVegetacion.css';

// Aparece SOLO mientras la capa de vegetación está activa (MapPage la monta
// condicionalmente) — nadie tiene que buscarla ni tocar nada extra para
// verla, y desaparece sola al apagar la capa en vez de quedar como un
// elemento más que aprender. Los colores salen de la MISMA función que
// pinta el mapa (utils/dosel.js) — si cambia la paleta (preferencia del
// usuario, ver PreferenciasMenu), la leyenda cambia sola con ella.
//
// ── Plegable ────────────────────────────────────────────────────────────────
//
// Sobre el mapa, una tarjeta fija acaba estorbando en cuanto te sabes los
// colores. Se pliega a un botón del tamaño de un control de mapa y se recuerda
// entre sesiones (utils/leyendasPlegadas.js), para no tener que plegarla cada
// vez que se vuelve al mapa.

// Las clases de uso de suelo que SE PINTAN (las de `color: null` las pinta
// otra capa o no se pintan nunca, ver utils/usoSuelo.js). Se derivan del mismo
// objeto que tiñe el mapa, no de una lista paralela: así una clase que cambie
// de color —o que deje de pintarse— no puede quedarse mintiendo en la
// leyenda. Cuatro filas, que caben como una sección más aquí en vez de pedir
// una leyenda nueva.
const CLASES_PINTADAS = Object.values(CLASES_USO_SUELO)
    .filter((c) => c.color)
    .map((c) => ({ nombre: c.nombre, css: `rgb(${c.color.join(',')})` }));

const LeyendaVegetacion = () => {
    const [estilo, setEstilo] = useState(obtenerEstiloDosel);
    useEffect(() => onCambioEstiloDosel(setEstilo), []);

    const [plegada, setPlegada] = useState(() => estaPlegada(LEYENDA_VEGETACION));
    useEffect(() => onCambioPlegadas(() => setPlegada(estaPlegada(LEYENDA_VEGETACION))), []);

    const alternar = () => alternarPlegada(LEYENDA_VEGETACION);
    // Jalarla hacia abajo (su borde) la pliega; hacia arriba se estira. Se
    // apachurra hacia su esquina de abajo a la derecha, donde queda su botón.
    const { montar: montarTarjeta, ...gesto } = useGestoTarjeta({
        borde: 'abajo',
        // La esquina donde está AHORA (cambia al tumbar el teléfono).
        origen: esquinaAbajoCercana,
        tamMini: () => ({ w: altoControlMapa(), h: altoControlMapa() }),
        onMinimizar: alternar,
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

    const abrir = (e) => { gesto.abrir(e?.currentTarget); alternar(); };

    if (plegada) {
        return (
            <motion.button
                // Al plegarse o desplegarse la otra leyenda, esta se recoloca
                // VIAJANDO con un resorte (LayoutGroup en MapPage); antes se
                // teletransportaba (reportado).
                layout="position"
                transition={{ layout: { type: 'spring', stiffness: 520, damping: 26 } }}
                type="button"
                className="leyenda-veg leyenda-veg--plegada"
                onClick={abrir}
                aria-label="Mostrar referencia de vegetación"
                title="Referencia de vegetación"
            >
                {/* Plegada muestra SUS COLORES, no un icono.
                    Con un icono de hoja se confundía con el botón de
                    vegetación de la columna de controles —mismo glifo, mismo
                    tamaño, a un palmo— y parecía que había dos veces el mismo
                    control. Cuatro muestras apiladas dicen "esto es la clave de
                    color" sin ambigüedad, y son literalmente lo que hay dentro:
                    al desplegarla, esos mismos colores aparecen con su
                    etiqueta. */}
                <span className="leyenda-veg__pila" aria-hidden="true">
                    {CATEGORIAS_DOSEL.map((c) => (
                        <span
                            key={c.label}
                            className="leyenda-veg__pila-color"
                            style={{ background: colorDoselCss(estilo, c.alturaEjemplo) }}
                        />
                    ))}
                </span>
            </motion.button>
        );
    }

    return (
        <motion.div ref={refTarjeta} data-tarjeta-hud layout="position" transition={{ layout: { type: 'spring', stiffness: 520, damping: 26 } }} className="leyenda-veg" role="note" aria-label="Referencia de color de vegetación"
                    style={gesto.style} onPanStart={gesto.onPanStart} onPan={gesto.onPan} onPanEnd={gesto.onPanEnd}>
            {/* El botón va superpuesto en la esquina y NO en una cabecera
                propia: añadir un título solo para colgar de él el botón haría
                la tarjeta más alta y más ruidosa, justo lo contrario de lo que
                se busca al poder plegarla. */}
            <button
                type="button"
                className="leyenda-plegar"
                onClick={gesto.minimizar}
                aria-label="Ocultar referencia de vegetación"
                title="Ocultar"
            >
                <IonIcon icon={removeOutline} aria-hidden="true" />
            </button>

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

            {/* Uso de suelo, en la misma tarjeta y no en una nueva: responde
                a la misma pregunta del usuario ("qué es esa mancha") y se
                enciende con el mismo interruptor que la vegetación. Separado
                por una regla para que no parezca que son más bandas de altura
                — estas no son alturas, son clases. */}
            <div className="leyenda-veg__separador" role="presentation" />
            {CLASES_PINTADAS.map((c) => (
                <div key={c.nombre} className="leyenda-veg__fila">
                    <span
                        className="leyenda-veg__muestra"
                        style={{ background: c.css }}
                        aria-hidden="true"
                    />
                    <span className="leyenda-veg__texto">{c.nombre}</span>
                </div>
            ))}
        </motion.div>
    );
};

export default LeyendaVegetacion;
