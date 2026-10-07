/**
 * Un entero cuyas cifras RUEDAN como un cuentakilómetros al cambiar.
 * Adaptado de React Bits (Counter). Para los números que cambian delante de
 * ti: la insignia de avisos, "N seleccionados" de las barras de selección.
 *
 * Frente al original: las cifras que tenga el valor, sin `places` a mano
 * (con `decimales`, también las de después del punto, y el signo si es
 * negativo: el valor de una capa del mapa, "135.5"), tamaño heredado del
 * texto (`1em`), sin degradados, y el valor entero para el lector de
 * pantalla. El rodar de las cifras es el
 * componente (van dentro de su caja, recortadas). Con reducir movimiento o
 * gama baja, el número cambia sin rodar.
 */
import { useEffect, useState } from 'react';
import { motion, useSpring, useTransform } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import './bits.css';
import './Counter.css';

// Separación entre cifras vecinas, MAYOR que la caja visible (1em): a 1em
// justos, la parte de arriba de la cifra de abajo asomaba dentro de la caja
// como unas rayitas bajo el número (visto en la insignia "129").
const PASO_EM = 1.3;

function Cifra({ mv, n }) {
    // Cada cifra 0-9 se coloca en su sitio respecto a la que toca ahora.
    const y = useTransform(mv, (v) => {
        const toca = ((v % 10) + 10) % 10;
        let d = (10 + n - toca) % 10;
        if (d > 5) d -= 10;
        return `${d * PASO_EM}em`;
    });
    return <motion.span className="contador__num" style={{ y }}>{n}</motion.span>;
}

function Posicion({ valor, lugar, animar }) {
    const objetivo = Math.floor(valor / lugar);
    const mv = useSpring(objetivo, animar ? { stiffness: 220, damping: 26 } : { duration: 0 });
    useEffect(() => {
        if (animar) mv.set(objetivo);
        else mv.jump(objetivo);
    }, [mv, objetivo, animar]);
    return (
        <span className="contador__cifra" aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => <Cifra key={i} mv={mv} n={i} />)}
        </span>
    );
}

export default function Counter({ value, decimales = 0, className = '' }) {
    const [animar] = useState(animacionesActivas);
    const n = Number(value) || 0;
    // Se rueda el número ENTERO de décimas (135.5 → 1355) y el punto se pone
    // entre sus cifras: así cada cifra es una rueda, también las decimales.
    const escala = 10 ** decimales;
    const v = Math.round(Math.abs(n) * escala);
    const cifras = String(v).padStart(decimales + 1, '0');
    const lugares = cifras.split('').map((_, i, a) => 10 ** (a.length - i - 1));
    return (
        <span className={`contador ${className}`.trim()}>
            {n < 0 && v > 0 && <span aria-hidden="true">−</span>}
            {lugares.map((l) => (
                <span key={l} className="contador__grupo">
                    {decimales > 0 && l === escala / 10 && <span className="contador__punto" aria-hidden="true">.</span>}
                    <Posicion valor={v} lugar={l} animar={animar} />
                </span>
            ))}
            <span className="bits-lector">{decimales > 0 ? n.toFixed(decimales) : v}</span>
        </span>
    );
}
