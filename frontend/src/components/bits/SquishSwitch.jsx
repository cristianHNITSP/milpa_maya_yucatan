/**
 * Interruptor que se estira al moverse y se puede arrastrar. Adaptado de
 * React Bits (SquishSwitch, JS+CSS). Sustituye a `IonToggle` en toda la
 * app, igual en iOS y Android — decidido con el usuario.
 *
 * ── Misma forma que IonToggle ────────────────────────────────────────────
 *
 * `checked`, `onIonChange(e)` con `e.detail.checked`, `disabled` y la
 * etiqueta como hijo (un IonLabel con su IonNote, como están hoy). La fila
 * pone la etiqueta a la izquierda y el interruptor a la derecha, que es lo
 * que hacía IonToggle dentro de un IonItem; tocar la etiqueta también lo
 * cambia.
 *
 * ── Qué cambia frente al original ────────────────────────────────────────
 *
 *   · Colores por tokens: pista apagada neutra, encendida en el primario.
 *   · Tamaño del de los sistemas (52×30), no el de la demo (76×38).
 *   · Quieto con reducir movimiento y en gama baja.
 *
 * El pulgar SÍ se desplaza (`x`): es un gesto —se arrastra con el dedo—,
 * dentro de la excepción a "cero translate" acordada para navegación y
 * gestos (§1.4).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import './SquishSwitch.css';

const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
const FLUJO = { stiffness: 320, damping: 40, mass: 0.6 };
const ESTIRON_MAX = 0.4;
const VEL_ESTIRON = 600;

export default function SquishSwitch({ checked = false, onIonChange, disabled = false, children, className = '', 'aria-label': ariaLabel, ancho = 52, alto = 30 }) {
    const reduce = useReducedMotion() || !animacionesActivas();
    const margen = Math.max(3, Math.round(alto * 0.11));
    const pulgar = alto - margen * 2;
    const min = margen;
    const max = ancho - margen - pulgar;
    const medio = (min + max) / 2;
    const [arrastrando, setArrastrando] = useState(false);
    const pista = useRef(null);
    const agarre = useRef(null);
    // Lo último que se avisó, para no repetir el aviso a mitad de un
    // arrastre; se pone al día cuando cambia `checked` desde fuera.
    const actual = useRef(checked);
    useEffect(() => { actual.current = checked; }, [checked]);
    // Hasta cuándo se ignora el clic que sigue a un ARRASTRE (ver `subir`).
    const sinClicHasta = useRef(0);
    const id = useId();

    const x = useMotionValue(checked ? max : min);
    const flujo = useSpring(useVelocity(x), FLUJO);
    const ganancia = reduce ? 0 : 0.36;
    const estiron = (v) => 1 + Math.min(ESTIRON_MAX, Math.abs(v) / VEL_ESTIRON) * ganancia;
    const scaleX = useTransform(flujo, (v) => estiron(v));
    const scaleY = useTransform(flujo, (v) => 1 / estiron(v));

    const avisar = (siguiente) => {
        if (siguiente === actual.current) return;
        actual.current = siguiente;
        onIonChange?.({ detail: { checked: siguiente, value: siguiente }, stopPropagation() {}, preventDefault() {} });
    };

    useEffect(() => {
        if (arrastrando) return undefined;
        const destino = checked ? max : min;
        if (reduce) { x.jump(destino); return undefined; }
        const c = animate(x, destino, { type: 'spring', stiffness: 170, damping: 21.5, mass: 0.9, restDelta: 0.001 });
        return () => c.stop();
    }, [checked, arrastrando, min, max, reduce, x]);

    const localX = (clientX) => {
        const el = pista.current;
        if (!el) return 0;
        return clientX - el.getBoundingClientRect().left;
    };
    const bajar = (e) => {
        if (disabled || agarre.current || e.button !== 0) return;
        agarre.current = { id: e.pointerId, agarre: null, movido: false, x0: e.clientX, alPulsar: actual.current, holgura: e.pointerType === 'touch' ? 8 : 4 };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura, el arrastre sigue */ }
        setArrastrando(true);
    };
    const mover = (e) => {
        const g = agarre.current;
        if (!g || g.id !== e.pointerId) return;
        const lx = localX(e.clientX);
        if (g.agarre === null) { g.agarre = lx - x.get(); return; }
        if (!g.movido && Math.abs(e.clientX - g.x0) > g.holgura) g.movido = true;
        if (!g.movido) return;
        const nx = limitar(lx - g.agarre, min, max);
        x.set(nx);
        avisar(nx > medio);
    };
    const subir = (e, cancelado) => {
        const g = agarre.current;
        if (!g || g.id !== e.pointerId) return;
        agarre.current = null;
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ya suelto */ }
        // Un TOQUE (sin arrastre) no cambia nada aquí: lo resuelve el clic,
        // que llega en todos los navegadores. Tras un ARRASTRE el valor ya
        // quedó puesto, y el clic que a veces le sigue se ignora durante un
        // rato fijo. Antes el toque cambiaba aquí y el clic se "tragaba" con
        // una bandera que apagaba un `setTimeout(0)`: en Safari de iOS el clic
        // del toque llega DESPUÉS de ese temporizador, el interruptor
        // cambiaba dos veces y parecía que no respondía (reportado: "no deja
        // presionarlo, está completamente bugueado").
        if (cancelado) avisar(g.alPulsar);
        else if (g.movido) sinClicHasta.current = performance.now() + 400;
        setArrastrando(false);
    };
    const clic = () => {
        if (performance.now() < sinClicHasta.current) return;
        if (!disabled) avisar(!actual.current);
    };

    return (
        <span className={`squish-switch-fila ${className}`.trim()} data-desactivado={disabled ? '' : undefined}>
            {children && <label htmlFor={id} className="squish-switch-fila__etiqueta">{children}</label>}
            <button
                id={id}
                type="button"
                role="switch"
                aria-checked={checked}
                aria-disabled={disabled || undefined}
                aria-label={ariaLabel}
                className="squish-switch"
                data-on={checked ? '' : undefined}
                data-held={arrastrando ? '' : undefined}
                style={{ '--ss-w': `${ancho}px`, '--ss-h': `${alto}px`, '--ss-inset': `${margen}px`, '--ss-thumb': `${pulgar}px`, '--ss-r': `${alto / 2}px` }}
                onPointerDown={bajar}
                onPointerMove={mover}
                onPointerUp={(e) => subir(e, false)}
                onPointerCancel={(e) => subir(e, true)}
                onClick={clic}
            >
                <span ref={pista} className="squish-switch__track">
                    <motion.span className="squish-switch__thumb" aria-hidden="true" style={{ x, scaleX, scaleY }} />
                </span>
            </button>
        </span>
    );
}
