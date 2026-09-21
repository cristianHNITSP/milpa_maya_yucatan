/**
 * Una luz suave que sigue al cursor (o aparece donde se toca) sobre una
 * tarjeta. Adaptado de React Bits (SpotlightCard, JS+CSS).
 *
 * ── Capa DENTRO de la tarjeta, no envoltura ─────────────────────────────
 *
 * El original es un <div> propio que envuelve al contenido, con su fondo,
 * borde y relleno. Aquí la tarjeta sigue siendo la de Ionic (`IonCard`) o
 * el `<article>` del aviso, y la luz es un <span> absoluto que se añade al
 * final de su contenido. Así no cambia ni la estructura ni los márgenes de
 * la tarjeta —ni se vuelve a montar lo que tenga dentro, como el minimapa
 * de una parcela—, y la tarjeta se ve igual en iOS y Android.
 *
 *   · Con ratón: sigue al cursor, como el original.
 *   · En pantalla táctil (no hay "pasar por encima"): se enciende donde se
 *     toca y se apaga al soltar.
 *   · Con reducir movimiento o en gama baja: nada.
 *
 * `as` es el componente de la tarjeta (IonCard por omisión); el resto de
 * props pasa tal cual.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { IonCard } from '@ionic/react';
import { animacionesActivas } from '../../utils/movimiento';
import './bits.css';

const SpotlightCard = forwardRef(({ as: Comp = IonCard, className = '', children, onPointerMove, onPointerDown, onPointerLeave, onPointerUp, ...props }, ref) => {
    const caja = useRef(null);
    useImperativeHandle(ref, () => caja.current);

    const mover = (e) => {
        const el = caja.current;
        if (el && animacionesActivas()) {
            const r = el.getBoundingClientRect();
            el.style.setProperty('--foco-x', `${e.clientX - r.left}px`);
            el.style.setProperty('--foco-y', `${e.clientY - r.top}px`);
            if (e.pointerType !== 'mouse' && e.type === 'pointerdown') el.classList.add('bits-foco--toque');
        }
    };
    const soltar = () => caja.current?.classList.remove('bits-foco--toque');

    return (
        <Comp
            ref={caja}
            className={`bits-foco ${className}`.trim()}
            onPointerMove={(e) => { mover(e); onPointerMove?.(e); }}
            onPointerDown={(e) => { mover(e); onPointerDown?.(e); }}
            onPointerUp={(e) => { soltar(); onPointerUp?.(e); }}
            onPointerLeave={(e) => { soltar(); onPointerLeave?.(e); }}
            {...props}
        >
            {children}
            <span className="bits-foco__luz" aria-hidden="true" />
        </Comp>
    );
});

SpotlightCard.displayName = 'SpotlightCard';
export default SpotlightCard;
