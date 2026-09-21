/**
 * Del esqueleto al contenido (y al revés) con FUNDIDO, y el alto de la caja
 * acompañando el cambio.
 *
 *     <Cargado cargando={cargando} esqueleto={<SkeletonList … />}>
 *         <Seccion>…</Seccion>
 *     </Cargado>
 *
 * Antes el esqueleto se SUSTITUÍA de golpe por el contenido: con filas
 * reales del triple de alto que las del esqueleto (Candidatos), la
 * pantalla daba un salto y lo de abajo se iba de sitio. Reportado tal cual:
 * "no hay transición coherente entre el skeleton y el contenido final".
 *
 * Cómo: lo que se va se queda un instante encima (fuera del flujo,
 * fundiéndose) mientras lo nuevo aparece debajo, y el alto de la caja va
 * del de antes al de ahora con `el.animate` (sin `translate`, §1.4). El
 * alto se mide con el propio elemento —no se calcula—, como
 * `elevarSobrePanel`. Con reducir movimiento o gama baja
 * (utils/movimiento.js), cambio en seco.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animacionesActivas } from '../../utils/movimiento';
import './Cargado.css';

const DUR_MS = 260;

export default function Cargado({ cargando, esqueleto, children, className = '' }) {
    const ref = useRef(null);
    // El alto que tenía la caja ANTES del cambio, siempre al día.
    const altoRef = useRef(0);
    const [saliente, setSaliente] = useState(null);
    const [visto, setVisto] = useState(cargando);
    // Estado derivado en el render (patrón "adjusting state when a prop
    // changes"): en la MISMA pasada en que cambia `cargando`, lo que se
    // veía pasa a ser lo saliente — sin un cuadro con las dos cosas a la
    // vez sin animar.
    if (visto !== cargando) {
        setVisto(cargando);
        setSaliente(animacionesActivas() ? { nodo: cargando ? children : esqueleto, id: (saliente?.id ?? 0) + 1 } : null);
    }

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(() => { if (!el.dataset.animando) altoRef.current = el.offsetHeight; });
        ro.observe(el);
        altoRef.current = el.offsetHeight;
        return () => ro.disconnect();
    }, []);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !saliente) return undefined;
        const antes = altoRef.current;
        const despues = el.offsetHeight;
        if (antes > 0 && Math.abs(despues - antes) > 1) {
            el.dataset.animando = '';
            const anim = el.animate(
                [{ height: `${antes}px` }, { height: `${despues}px` }],
                { duration: DUR_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
            );
            anim.onfinish = anim.oncancel = () => { delete el.dataset.animando; altoRef.current = el.offsetHeight; };
        }
        const t = setTimeout(() => setSaliente(null), DUR_MS);
        return () => clearTimeout(t);
    }, [saliente]);

    return (
        <div ref={ref} className={`cargado${className ? ` ${className}` : ''}`}>
            <div key={cargando ? 'esq' : 'cont'} className={saliente ? 'cargado__entrante' : undefined}>
                {cargando ? esqueleto : children}
            </div>
            {saliente && (
                <div key={saliente.id} className="cargado__saliente" aria-hidden="true">
                    {saliente.nodo}
                </div>
            )}
        </div>
    );
}
