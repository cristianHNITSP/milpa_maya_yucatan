/**
 * Filas que entran y salen de una lista: al borrar una, se desvanece y su
 * hueco se cierra en vez de desaparecer de golpe (y lo de abajo saltar).
 * La animación de listas de React Bits (AnimatedList), con `motion`, sin
 * desplazamiento: altura y opacidad (§1.4).
 *
 *     <FilasAnimadas clave={pagina}>
 *         {items.map((x) => <FilaAnimada key={x.id} …>…</FilaAnimada>)}
 *     </FilasAnimadas>
 *
 * `clave` (la página, el filtro): al cambiar, la lista se sustituye entera
 * sin animar fila por fila — pasar de página no es borrar diez filas.
 * Con reducir movimiento o en gama baja, sin animación
 * (utils/movimiento.js).
 */
import { Fragment } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import { Renglon } from './Seccion';

const CERRADA = { opacity: 0, height: 0 };
const ABIERTA = { opacity: 1, height: 'auto' };

// Un renglón del kit (bits/Seccion, con sus `slot="start"`/`"end"`) dentro
// de una envoltura que anima alto y opacidad. Antes era un IonItem: con
// varias acciones al final apretaba el texto a una letra de ancho en el
// teléfono (reportado con captura en Catálogo y Candidatos).
export function FilaAnimada({ style, className = '', ...props }) {
    if (!animacionesActivas()) {
        return <div className={`fila-animada ${className}`.trim()} style={style}><Renglon {...props} /></div>;
    }
    return (
        <motion.div
            className={`fila-animada ${className}`.trim()}
            style={{ ...style, overflow: 'hidden' }}
            initial={CERRADA}
            animate={ABIERTA}
            exit={CERRADA}
            transition={{ duration: 0.22, ease: 'easeOut' }}
        >
            <Renglon {...props} />
        </motion.div>
    );
}

export function FilasAnimadas({ clave, children }) {
    return (
        <Fragment key={clave}>
            <AnimatePresence initial={false}>{children}</AnimatePresence>
        </Fragment>
    );
}
