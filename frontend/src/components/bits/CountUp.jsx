/**
 * Una cifra que cuenta hasta su valor. Adaptado de React Bits (CountUp,
 * JS+CSS).
 *
 * Cambios frente al original, y por qué:
 *   · Formato es-MX, no en-US: es la configuración regional de la app.
 *   · `prefijo`/`sufijo`: los KPI llevan unidades pegadas ("$153k").
 *   · Sin parpadeo al actualizar. El original reescribía el texto al número
 *     de partida CADA vez que cambiaba `to`: al refrescar los datos el KPI
 *     saltaba a 0 y volvía a contar. Aquí se anima del valor viejo al
 *     nuevo.
 *   · Duración FIJA y final exacto, no un resorte. El resorte que había
 *     (muy amortiguado) tardaba ~3 s en su último tramo: una captura a
 *     medio contar enseñaba "0.2 ha" donde había 0.3 y "$47k" donde había
 *     $62k, y parecía un dato erróneo (reportado con dos capturas).
 *   · Con reducir movimiento o en gama baja, salta directo al valor.
 *   · Accesible: la cifra en movimiento va oculta a los lectores de
 *     pantalla y el valor final se ofrece entero aparte.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { animate, useInView, useMotionValue } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import './bits.css';

export default function CountUp({ to, from = 0, decimales = 0, prefijo = '', sufijo = '', duracion = 1.2, className }) {
    const ref = useRef(null);
    const destino = Number.isFinite(Number(to)) ? Number(to) : 0;
    const valor = useMotionValue(from);
    const visto = useInView(ref, { once: true });
    const formato = useMemo(() => new Intl.NumberFormat('es-MX', {
        minimumFractionDigits: decimales, maximumFractionDigits: decimales,
    }), [decimales]);
    const texto = useCallback((v) => `${prefijo}${formato.format(v)}${sufijo}`, [prefijo, sufijo, formato]);
    const pintar = useCallback((v) => { if (ref.current) ref.current.textContent = texto(v); }, [texto]);

    useEffect(() => valor.on('change', pintar), [valor, pintar]);
    useEffect(() => {
        if (!animacionesActivas()) {
            valor.jump(destino);
            pintar(destino);
            return undefined;
        }
        if (!visto) return undefined;
        // Del valor que haya (el viejo, al refrescar) al nuevo, frenando al
        // final. Termina EXACTO en `destino` a los `duracion` segundos.
        const a = animate(valor, destino, { duration: duracion, ease: [0.16, 1, 0.3, 1] });
        return () => a.stop();
    }, [destino, visto, valor, pintar, duracion]);

    return (
        <>
            <span className={className} ref={ref} aria-hidden="true">{texto(from)}</span>
            <span className="bits-lector">{texto(destino)}</span>
        </>
    );
}
