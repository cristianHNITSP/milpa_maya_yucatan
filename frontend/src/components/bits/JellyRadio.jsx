/**
 * Elegir una de varias, con efecto gelatina. Adaptado de React Bits
 * (JellyRadio). Dos formas:
 *
 *   · `JellyRadio` — las PASTILLAS del original, para navegar/filtrar (tipo
 *     de cuenta, recurso del catálogo, paleta): la elegida se hincha y
 *     aparta a sus vecinas con un resorte que se propaga en cadena.
 *   · `GrupoRadio` + `OpcionRadio` — la misma marca gelatina en FILAS con
 *     nombre y descripción (tipo de suelo, separación de goteros,
 *     accesorios) o celdas de una tabla. Sustituye a `IonRadioGroup` con su
 *     misma API (`value`, `onIonChange(e.detail.value)`), y la fila ENTERA
 *     es pulsable (reportado: "debe presionar exactamente la casilla").
 *
 * Frente al original: tokens en vez de hex; conteo opcional en la pastilla;
 * `translate` en las pastillas es navegación (excepción de §1.4); con
 * reducir movimiento o gama baja, salta sin resorte.
 */
import { createContext, forwardRef, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, motionValue, useTransform } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { animacionesActivas } from '../../utils/movimiento';
import { barraArriba } from '../../utils/anclaScroll';
import { cajaQueDesliza, useMantenerYDeslizar } from '../../hooks/useMantenerYDeslizar';
import './JellyRadio.css';

const resorte = (k, m, rebote) => ({ type: 'spring', stiffness: k, damping: 2 * Math.sqrt(k * m) * (1 - rebote), mass: m });

const Chip = forwardRef(function Chip({ mv, children, ...rest }, ref) {
    const transform = useTransform(() => `translateX(${mv.x.get()}px) scale(${mv.sx.get()}, ${mv.sy.get()})`);
    return <motion.button ref={ref} style={{ transform }} {...rest}>{children}</motion.button>;
});

/**
 * `items`: `{ value, label, icon, cuenta, disabled }`. `onChange(value)`.
 */
export default function JellyRadio({
    items, value, onChange, etiqueta = 'Opciones', disabled = false,
    swell = 0.12, barge = 5, shrink = 0.04, jelly = 1, bounce = 0.25, stagger = 22, stiffness = 580,
    className = '',
}) {
    const deProp = Math.max(0, items.findIndex((it) => it.value === value));
    // La pastilla elegida se marca AL TOCARLA, sin esperar a que el padre
    // vuelva a pintar: quien la escucha cambia una lista pesada dentro de
    // `startTransition`, y con `value` como única verdad el relleno de la
    // pastilla llegaba con la lista, cientos de ms después. Estado propio,
    // que se realinea si `value` cambia por fuera (patrón "adjusting state
    // when a prop changes").
    const [at, setAt] = useState(deProp);
    const [propVista, setPropVista] = useState(deProp);
    if (propVista !== deProp) { setPropVista(deProp); setAt(deProp); }
    const grupoRef = useRef(null);
    const chipRefs = useRef([]);
    const anchos = useRef([]);
    const aplicado = useRef(at);
    const clave = items.map((it) => it.value).join('|');
    // Un juego de valores de movimiento por pastilla; nuevos si cambian las
    // opciones (y los viejos se destruyen, abajo).
    const mvs = useMemo(
        () => clave.split('|').map(() => ({ x: motionValue(0), sx: motionValue(1), sy: motionValue(1) })),
        [clave],
    );
    useEffect(() => () => mvs.forEach((mv) => { mv.x.destroy(); mv.sx.destroy(); mv.sy.destroy(); }), [mvs]);
    const mvDe = (i) => mvs[i];

    const aplicar = (sel, inmediato) => {
        const quieto = inmediato || !animacionesActivas();
        // Lo que la elegida se ensancha, más el empujón de cortesía. Se
        // reparte SOLO hacia la derecha: la pastilla crece desde su borde
        // izquierdo (JellyRadio.css) y las de después se apartan; las de
        // antes se quedan donde están. Antes se repartía a los dos lados y
        // la fila entera se descolgaba de su línea al elegir cualquiera que
        // no fuera la primera.
        const empuje = (anchos.current[sel] ?? 0) * swell + barge;
        for (let i = 0; i < items.length; i++) {
            const mv = mvDe(i);
            const lejos = Math.abs(i - sel);
            const x = i > sel ? empuje : 0;
            const s = i === sel ? 1 + swell : 1 - shrink;
            if (quieto) { mv.x.jump(x); mv.sx.jump(s); mv.sy.jump(s); continue; }
            const k = stiffness * (1 - 0.12 * Math.min(lejos, 3));
            const enVuelo = mv.x.isAnimating() || mv.sx.isAnimating();
            const retraso = enVuelo ? 0 : (lejos * stagger) / 1000;
            animate(mv.x, x, { ...resorte(k, 0.9, bounce), delay: retraso });
            animate(mv.sx, s, { ...resorte(k * (1 + 0.24 * jelly), 0.9 - 0.1 * jelly, Math.min(0.85, bounce + 0.3 * jelly)), delay: retraso });
            animate(mv.sy, s, { ...resorte(k * (1 - 0.14 * jelly), 0.9 + 0.05 * jelly, bounce), delay: retraso + 0.05 * jelly });
        }
    };

    // Medir y colocar sin animar: al montar, al cambiar las opciones o el
    // ancho (la cuenta de una pastilla puede cambiar).
    useLayoutEffect(() => {
        const asentar = () => {
            const g = grupoRef.current;
            if (!g) return;
            anchos.current = chipRefs.current.map((el) => el?.offsetWidth ?? 0);
            const alto = chipRefs.current[0]?.offsetHeight ?? 0;
            const maxAncho = Math.max(0, ...anchos.current);
            // El aire va a la DERECHA (es hacia donde crece la fila); a la
            // izquierda basta con el mínimo para que el filo no se recorte.
            g.style.setProperty('--jr-pad-x', `${Math.ceil(maxAncho * swell * 1.3 + barge) + 2}px`);
            g.style.setProperty('--jr-pad-y', `${Math.ceil((alto * swell) / 2) + 2}px`);
            aplicar(aplicado.current, true);
        };
        asentar();
        const ro = new ResizeObserver(asentar);
        if (grupoRef.current) ro.observe(grupoRef.current);
        document.fonts?.ready.then(asentar);
        return () => ro.disconnect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clave]);

    // Cambio desde fuera (otro control, una recarga): sin gelatina.
    useEffect(() => {
        if (aplicado.current === at) return;
        aplicado.current = at;
        aplicar(at, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [at]);

    const elegir = (i, inmediato) => {
        if (disabled || i === at || !items[i] || items[i].disabled) return;
        aplicado.current = i;
        setAt(i);
        aplicar(i, inmediato);
        // Igual que las pestañas (bits/RubberSegment): si estas pastillas ya
        // quedaron por encima del borde, la página sube —suave— a dejarlas
        // arriba antes de que cambie lo de abajo (utils/anclaScroll.js).
        barraArriba(grupoRef.current);
        onChange?.(items[i].value, i);
    };
    const paso = (i, dir) => {
        const n = items.length;
        let j = i;
        for (let t = 0; t < n; t++) { j = (j + dir + n) % n; if (!items[j].disabled) return j; }
        return i;
    };
    // ── El dedo: mantener y deslizar (el gesto del Dock) ─────────────────
    // Quieto un instante, la gelatina sigue al dedo de pastilla en pastilla
    // como VISTA PREVIA; se elige al soltar. Elegir en cada paso haría que un
    // filtro cargara datos por cada pastilla que el dedo cruza. Si la fila no
    // cabe, arrastrar sin esperar la desplaza (nativo) y en el filo corre sola.
    const vista = useRef(null);
    const previa = (i) => {
        if (i === null || i === vista.current) return;
        vista.current = i;
        aplicar(i);
    };
    useMantenerYDeslizar(grupoRef, {
        activo: () => !disabled,
        indiceEn: (x, y) => {
            const c = document.elementFromPoint(x, y)?.closest('.jelly-radio__chip');
            const i = c ? chipRefs.current.indexOf(c) : -1;
            return i >= 0 && !items[i]?.disabled ? i : null;
        },
        armarDeLado: (dx, dy) => !cajaQueDesliza(grupoRef.current, 'x') && Math.abs(dx) > Math.abs(dy) * 1.2,
        caja: () => {
            const el = cajaQueDesliza(grupoRef.current, 'x');
            return el ? { el, eje: 'x' } : null;
        },
        alArmar: previa,
        alPasar: previa,
        alSoltar: (i) => {
            vista.current = null;
            if (i !== null && i !== at) elegir(i);
            else aplicar(at);
        },
        alCancelar: () => {
            vista.current = null;
            aplicar(at);
        },
    });

    const alTeclado = (e, i) => {
        let sig = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') sig = paso(i, 1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') sig = paso(i, -1);
        else if (e.key === 'Home') sig = paso(-1, 1);
        else if (e.key === 'End') sig = paso(items.length, -1);
        if (sig === null) return;
        e.preventDefault();
        elegir(sig, true);
        chipRefs.current[sig]?.focus();
    };

    return (
        <div ref={grupoRef} role="radiogroup" aria-label={etiqueta}
            data-desactivado={disabled ? '' : undefined}
            className={`jelly-radio ${className}`.trim()}>
            {items.map((it, i) => (
                <Chip
                    key={String(it.value)}
                    mv={mvDe(i)}
                    ref={(el) => { chipRefs.current[i] = el; }}
                    type="button"
                    role="radio"
                    aria-checked={i === at}
                    tabIndex={i === at ? 0 : -1}
                    disabled={disabled || !!it.disabled}
                    className="jelly-radio__chip"
                    data-on={i === at ? 'true' : 'false'}
                    onClick={(e) => elegir(i, e.detail === 0)}
                    onKeyDown={(e) => alTeclado(e, i)}
                >
                    <span className="jelly-radio__piel">
                        {it.icon ? <IonIcon icon={it.icon} aria-hidden="true" /> : null}
                        <span>{it.label}</span>
                        {it.cuenta != null ? <span className="jelly-radio__cuenta mono">{it.cuenta}</span> : null}
                    </span>
                </Chip>
            ))}
        </div>
    );
}

// ── Filas ───────────────────────────────────────────────────────────────

const Grupo = createContext(null);

/** Como `IonRadioGroup`: `value`, `onIonChange({ detail: { value } })`. */
export function GrupoRadio({ value, onIonChange, children, className = '', 'aria-label': ariaLabel, ...resto }) {
    const cambiar = (v) => { if (v !== value) onIonChange?.({ detail: { value: v } }); };
    return (
        <Grupo.Provider value={{ value, cambiar }}>
            <div role="radiogroup" aria-label={ariaLabel} className={className} {...resto}>{children}</div>
        </Grupo.Provider>
    );
}

/** La marca gelatina: un punto que "cae" dentro del aro con rebote. */
function Marca({ on }) {
    const [anim] = useState(animacionesActivas);
    return (
        <span className="jelly-marca" data-on={on ? '' : undefined} aria-hidden="true">
            <motion.span
                className="jelly-marca__punto"
                initial={false}
                animate={on ? { scaleX: 1, scaleY: 1, opacity: 1 } : { scaleX: 0.2, scaleY: 0.2, opacity: 0 }}
                transition={anim ? { scaleX: resorte(520, 0.7, 0.55), scaleY: { ...resorte(420, 0.8, 0.4), delay: 0.04 }, opacity: { duration: 0.12 } } : { duration: 0 }}
            />
        </span>
    );
}

/**
 * Una opción. Con `children`, la fila entera (marca + contenido) es el
 * botón; sin ellos, solo la marca (celdas de tabla), con `aria-label`.
 */
export function OpcionRadio({ value, children, disabled = false, 'aria-label': ariaLabel, className = '' }) {
    const g = useContext(Grupo);
    const on = g?.value === value;
    return (
        <button
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={ariaLabel}
            disabled={disabled}
            className={`jelly-fila${children ? '' : ' jelly-fila--sola'} ${className}`.trim()}
            data-on={on ? '' : undefined}
            onClick={() => g?.cambiar(value)}
        >
            <Marca on={on} />
            {children ? <span className="jelly-fila__contenido">{children}</span> : null}
        </button>
    );
}
