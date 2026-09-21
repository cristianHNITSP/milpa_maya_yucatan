/**
 * Los pasos de un asistente: círculos unidos por un hilo que se llena.
 * Adaptado de React Bits (Stepper, JS+CSS) — SOLO su fila de indicadores.
 *
 * El original es un asistente entero (guarda el paso, pinta el contenido
 * deslizándolo y trae sus propios botones Atrás/Continuar). Aquí el
 * asistente ya existe (NuevaParcelaModal): valida cada paso antes de
 * dejar pasar, monta el mini-mapa solo al llegar y tiene su propia
 * transición direccional. Así que el paso lo manda quien lo usa, y esto
 * solo lo PINTA y deja volver a un paso ya hecho.
 *
 *   · Hecho: lleno de marca con la palomita que se traza. Actual: anillo de
 *     marca con punto. Pendiente: número sobre fondo hundido.
 *   · Solo se puede ir hacia atrás tocando un círculo: adelante hay que
 *     pasar por la validación del paso ("Continuar").
 *   · Colores por tokens; con reducir movimiento, sin trazos ni llenados
 *     animados (utils/movimiento.js).
 */
import { Fragment } from 'react';
import { motion } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import './Stepper.css';

export default function Stepper({ pasos, actual, onIrA, etiqueta = 'Pasos' }) {
    const animar = animacionesActivas();
    const dur = (s) => (animar ? { duration: s } : { duration: 0 });

    return (
        <ol className="bits-pasos" aria-label={etiqueta}>
            {pasos.map((p, i) => {
                const n = i + 1;
                const estado = n === actual ? 'actual' : n < actual ? 'hecho' : 'pendiente';
                const puedeIr = estado === 'hecho' && onIrA;
                return (
                    <Fragment key={n}>
                        <li className="bits-pasos__paso">
                            <button
                                type="button"
                                className={`bits-pasos__circulo bits-pasos__circulo--${estado}`}
                                disabled={!puedeIr}
                                onClick={puedeIr ? () => onIrA(n) : undefined}
                                aria-current={estado === 'actual' ? 'step' : undefined}
                                aria-label={`Paso ${n} de ${pasos.length}: ${p.titulo}${estado === 'hecho' ? ', hecho. Volver a él' : estado === 'pendiente' ? ', pendiente' : ''}`}
                            >
                                {estado === 'hecho' ? (
                                    <svg viewBox="0 0 24 24" className="bits-pasos__palomita" aria-hidden="true">
                                        <motion.path
                                            d="M5 13l4 4L19 7"
                                            initial={{ pathLength: animar ? 0 : 1 }}
                                            animate={{ pathLength: 1 }}
                                            transition={{ ...dur(0.3), delay: animar ? 0.1 : 0 }}
                                        />
                                    </svg>
                                ) : estado === 'actual' ? (
                                    <span className="bits-pasos__punto" aria-hidden="true" />
                                ) : (
                                    <span className="mono" aria-hidden="true">{n}</span>
                                )}
                            </button>
                        </li>
                        {n < pasos.length && (
                            <li className="bits-pasos__hilo" aria-hidden="true">
                                <motion.span
                                    className="bits-pasos__hilo-lleno"
                                    initial={false}
                                    animate={{ scaleX: actual > n ? 1 : 0 }}
                                    transition={dur(0.4)}
                                />
                            </li>
                        )}
                    </Fragment>
                );
            })}
        </ol>
    );
}
