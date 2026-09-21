/**
 * Casilla de verificación con rebote. Adaptado de React Bits (SpringCheck,
 * JS+CSS). Sustituye a `IonCheckbox` en toda la app, igual en iOS y
 * Android — decidido con el usuario.
 *
 * ── Misma forma que IonCheckbox ──────────────────────────────────────────
 *
 * `checked`, `onIonChange(e)` con `e.detail.checked`, `slot`, `aria-label`,
 * `disabled`, `labelPlacement` y el texto como hijo. Así cada sustitución
 * es cambiar el nombre y nada más.
 *
 * ── Qué cambia frente al original, y por qué ─────────────────────────────
 *
 *   · Sin tachado ni atenuado del texto. El original es una casilla de
 *     LISTA DE TAREAS: al marcarla tacha la etiqueta ("hecho"). Aquí marcar
 *     es ELEGIR (una parcela, un candidato) o aceptar algo (mantener la
 *     sesión): tachar diría lo contrario de lo que pasa.
 *   · La palomita trazada aquí, en SVG. El original la sacaba de
 *     `@hugeicons/core-free-icons`, un paquete de miles de iconos, para un
 *     solo trazo.
 *   · Colores por tokens: relleno en el primario de la marca.
 *   · Quieta con reducir movimiento y en gama baja (el original solo miraba
 *     `prefers-reduced-motion` del sistema).
 *
 * Diferencia con IonCheckbox, a propósito: dentro de un IonItem, Ionic
 * marcaba la casilla al tocar CUALQUIER parte de la fila. Aquí solo la
 * casilla: en las filas de la app el resto de la fila ya hace otra cosa
 * (abrir el proyecto, desplegar el candidato) y los dos gestos chocaban.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import './SpringCheck.css';

const DURACION = 0.2;
const HINCHADO = 0.35;
const REBOTE = 0.2;
const zeta = (b) => (b <= 0 ? 1 : -Math.log(b) / Math.sqrt(Math.PI ** 2 + Math.log(b) ** 2));
const lecturas = (t) => ({
    relleno: `scale(${Math.max(t, 0)})`,
    caja: `scale(${1 + HINCHADO * Math.max(0, t - 1)})`,
    palomita: 1 - Math.min(1, Math.max(0, t)),
});

export default function SpringCheck({
    checked = false,
    onIonChange,
    onClick,
    disabled = false,
    slot,
    className = '',
    labelPlacement = 'end',
    children,
    'aria-label': ariaLabel,
    tam = 24,
}) {
    const reduceSistema = useReducedMotion();
    const t = useMotionValue(checked ? 1 : 0);
    const porPuntero = useRef(false);
    const instantaneo = useRef(false);
    const fila = useRef(null);
    const caja = useRef(null);
    const relleno = useRef(null);
    const palomita = useRef(null);

    const escribir = (v) => {
        const r = lecturas(v);
        if (relleno.current) relleno.current.style.transform = r.relleno;
        if (caja.current) caja.current.style.transform = r.caja;
        if (palomita.current) palomita.current.style.strokeDashoffset = r.palomita;
    };
    useMotionValueEvent(t, 'change', escribir);
    useLayoutEffect(() => { escribir(t.get()); });

    useEffect(() => {
        const destino = checked ? 1 : 0;
        if (reduceSistema || !animacionesActivas() || instantaneo.current) {
            instantaneo.current = false;
            t.jump(destino);
            return undefined;
        }
        if (t.get() === destino && t.getVelocity() === 0) return undefined;
        const c = animate(t, destino, { type: 'spring', visualDuration: DURACION, bounce: 1 - zeta(REBOTE) });
        return () => c.stop();
    }, [checked, reduceSistema, t]);

    const alTocar = (e) => {
        onClick?.(e);
        if (disabled) return;
        // Con teclado (sin puntero) se marca en el acto, como el original.
        instantaneo.current = !porPuntero.current;
        porPuntero.current = false;
        const siguiente = !checked;
        onIonChange?.({
            detail: { checked: siguiente, value: siguiente },
            target: fila.current,
            stopPropagation: () => e.stopPropagation(),
            preventDefault: () => e.preventDefault(),
        });
    };

    const r = lecturas(t.get());
    const casilla = (
        <span className="spring-check__press">
            <span ref={caja} className="spring-check__box" style={{ transform: r.caja }}>
                <span className="spring-check__ring" aria-hidden="true" />
                <span ref={relleno} className="spring-check__fill" style={{ transform: r.relleno }} />
                <svg className="spring-check__tick" viewBox="0 0 24 24" aria-hidden="true">
                    <path ref={palomita} d="M5 13.5 9.5 18 19 6.5" pathLength={1} strokeDasharray={1} style={{ strokeDashoffset: r.palomita }} />
                </svg>
            </span>
        </span>
    );

    return (
        <button
            ref={fila}
            type="button"
            role="checkbox"
            slot={slot}
            aria-checked={checked}
            aria-label={ariaLabel}
            disabled={disabled}
            className={`spring-check${children ? ' spring-check--con-texto' : ''} ${className}`.trim()}
            style={{ '--sc-box': `${tam}px` }}
            onPointerDown={(e) => {
                if (e.button !== 0 || disabled) return;
                porPuntero.current = true;
                if (fila.current) fila.current.dataset.pressed = '';
            }}
            onPointerUp={() => { if (fila.current) delete fila.current.dataset.pressed; }}
            onPointerLeave={() => { porPuntero.current = false; if (fila.current) delete fila.current.dataset.pressed; }}
            onClick={alTocar}
        >
            {labelPlacement === 'start' && children && <span className="spring-check__label">{children}</span>}
            {casilla}
            {labelPlacement !== 'start' && children && <span className="spring-check__label">{children}</span>}
        </button>
    );
}
