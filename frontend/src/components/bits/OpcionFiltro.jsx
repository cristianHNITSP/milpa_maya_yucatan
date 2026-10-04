/**
 * Un filtro que se enciende y se apaga, como TARJETA y no como interruptor
 * suelto. Pedido: "no me gusta el toggle… al presionar dar más retro, más
 * que una simple palomita".
 *
 *   · Al presionar, la tarjeta se hunde con resorte (squish).
 *   · Al ENCENDER: chispas en el color de "hecho" donde se tocó (ClickSpark
 *     de React Bits, `lanzarChispa`), una vibración corta donde el teléfono
 *     lo permite, el icono pasa a un círculo relleno con una insignia ✓ que
 *     entra con rebote, y la tarjeta entera toma el tinte de "hecho".
 *   · Apagada es sobria: el contraste entre los dos estados se ve de lejos.
 *   · Es un botón con `aria-pressed`: el lector de pantalla dice "activado".
 *   · Con reducir movimiento o gama baja, el estado cambia sin animación.
 */
import { AnimatePresence, motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { checkmark } from 'ionicons/icons';
import { animacionesActivas } from '../../utils/movimiento';
import { lanzarChispa } from './chispa';
import './OpcionFiltro.css';

const RESORTE = { type: 'spring', stiffness: 520, damping: 22 };

export default function OpcionFiltro({ activo, onCambiar, icono, titulo, nota, extra = null }) {
    const animar = animacionesActivas();
    const alPulsar = (e) => {
        const siguiente = !activo;
        if (siguiente && animar) {
            // Chispas donde tocó el dedo (o en el centro del icono, con teclado).
            const r = e.currentTarget.querySelector('.opcion-filtro__icono')?.getBoundingClientRect();
            const x = e.clientX || (r ? r.left + r.width / 2 : 0);
            const y = e.clientY || (r ? r.top + r.height / 2 : 0);
            lanzarChispa(x, y, e.currentTarget, '--ion-color-success');
            navigator.vibrate?.(12);
        }
        onCambiar(siguiente);
    };

    return (
        <motion.button
            type="button"
            className={`opcion-filtro${activo ? ' opcion-filtro--activa' : ''}`}
            aria-pressed={activo}
            onClick={alPulsar}
            whileTap={animar ? { scale: 0.965 } : undefined}
            transition={RESORTE}
        >
            <span className="opcion-filtro__icono">
                <IonIcon icon={icono} aria-hidden="true" />
                <AnimatePresence initial={false}>
                    {activo && (
                        <motion.span
                            key="insignia"
                            className="opcion-filtro__insignia"
                            initial={animar ? { scale: 0, rotate: -45 } : false}
                            animate={{ scale: 1, rotate: 0 }}
                            exit={animar ? { scale: 0, opacity: 0 } : undefined}
                            transition={RESORTE}
                            aria-hidden="true"
                        >
                            <IonIcon icon={checkmark} />
                        </motion.span>
                    )}
                </AnimatePresence>
            </span>
            <span className="opcion-filtro__textos">
                <span className="opcion-filtro__titulo">{titulo}{extra}</span>
                {nota && <span className="opcion-filtro__nota">{nota}</span>}
            </span>
            <span className="opcion-filtro__estado" aria-hidden="true">
                {activo ? 'Filtrando' : 'Apagado'}
            </span>
        </motion.button>
    );
}
