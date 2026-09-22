/**
 * Un deslizador de BARRAS, una por paso: el valor se ve y se elige por
 * fases (pedido: "los sliders son continuos en vez de mostrarse por
 * fases"), y al arrastrar las barras se levantan como la estela de un
 * barco. Adaptado de React Bits (WakeSlider). Tamaño de texto y opacidad de
 * la capa de datos.
 *
 * Aspecto (rehecho a pedido: "el slider todavía no da la talla"): barras
 * FINAS repartidas como una regla —no fichas estiradas—, la del valor
 * actual alta, una perilla que sigue al valor con el mismo resorte que la
 * estela; la cifra de al lado (fuera del alcance del dedo) se pinta de
 * marca mientras se arrastra.
 *
 * Frente al original: `bars` por omisión = número de pasos (`(max-min)/step
 * + 1`), tokens (barras de marca sobre la pista), extremos (`izquierda`,
 * `derecha`) y el valor a la derecha, `onIonInput({ detail: { value } })`
 * además de `onChange`, y sus toques NO suben al documento (dentro del menú
 * lateral, el gesto de deslizar el panel de Ionic se los llevaba y la UI se
 * movía entera). Con reducir movimiento o gama baja, sin estela.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { frame, useMotionValue, useMotionValueEvent, useSpring, useVelocity } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';

import './WakeSlider.css';

const SETTLE = 9.23;
const FULL_SPEED = 320;
const MIN_REACH = 1.5;
const FLAT = 0.002;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = s => s * s * (3 - 2 * s);
const toPct = (v, min, max) => (max > min ? ((v - min) / (max - min)) * 100 : 0);
const snap = (v, min, max, step) => {
  if (!(max > min)) return min;
  if (!(step > 0)) return clamp(v, min, max);
  const lastWhole = min + Math.floor(+((max - min) / step).toFixed(6)) * step;
  const grid = clamp(Math.round((v - min) / step) * step + min, min, lastWhole);
  return +(lastWhole < max && Math.abs(v - max) <= Math.abs(v - grid) ? max : grid).toFixed(6);
};

export default function WakeSlider({
  value: valueProp,
  defaultValue = 50,
  onChange,
  onIonInput,
  min = 0,
  max = 100,
  step = 1,
  bars: barsProp,
  height = 32,
  restHeight = 12,
  crestColor = 'var(--ion-color-primary-tint)',
  sensitivity = 1,
  reach = 6,
  skew = 0.6,
  glide = 0.3,
  smoothing = 100,
  showValue = true,
  formatValue,
  disabled = false,
  'aria-label': ariaLabel = 'Valor',
  izquierda = null,
  derecha = null,
  className = ''
}) {
  // Una barra por paso (las fases), con tope para rangos finos.
  const bars = barsProp ?? Math.min(40, Math.max(2, Math.round((max - min) / step) + 1));
  const [inner, setInner] = useState(defaultValue);
  const value = clamp(valueProp ?? inner, min, max);
  const pct = toPct(value, min, max);
  const [reduce] = useState(() => !animacionesActivas());
  const format = formatValue ?? String;
  const rest = Math.min(restHeight, height - 1) / height;

  const rootRef = useRef(null);
  const trackRef = useRef(null);
  const handleRef = useRef(null);
  const barEls = useRef([]);
  const crestEls = useRef([]);
  const pointerId = useRef(null);
  const lastAmp = useRef(0);
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });

  const target = useMotionValue(pct);
  const w0 = SETTLE / glide;
  const head = useSpring(target, { stiffness: w0 * w0, damping: 2 * w0, mass: 1 });
  const rawSpeed = useVelocity(head);
  const wv = 2000 / smoothing;
  const speed = useSpring(rawSpeed, { stiffness: wv * wv, damping: 2.5 * wv, mass: 1 });

  useEffect(() => {
    target.set(pct);
  }, [pct, target]);

  const paint = (force = false) => {
    const h = ((reduce ? target.get() : head.get()) / 100) * (bars - 1);
    const v = reduce ? 0 : speed.get();
    const amp = smoothstep(clamp((Math.abs(v) * sensitivity) / FULL_SPEED, 0, 1));
    const dir = Math.sign(v) || 1;
    const r = MIN_REACH + (reach - MIN_REACH) * amp;
    const behind = r * (1 + skew);
    const ahead = r * (1 - 0.5 * skew);
    const lit = Math.round(h);
    const flat = !force && amp < FLAT && lastAmp.current < FLAT;
    // La perilla va donde va la cabeza del resorte (0..1 del recorrido).
    rootRef.current?.style.setProperty('--ws-p', String(bars > 1 ? h / (bars - 1) : 0));
    for (let i = 0; i < bars; i++) {
      const el = barEls.current[i];
      if (!el) continue;
      const on = i <= lit ? 'true' : 'false';
      if (el.dataset.on !== on) el.dataset.on = on;
      if (flat) continue;
      const d = i - h;
      const R = d * dir < 0 ? behind : ahead;
      const lift = Math.abs(d) < R ? amp * Math.cos((Math.PI * d) / (2 * R)) ** 2 : 0;
      el.style.transform = `scaleY(${rest + lift * (1 - rest)})`;
      const crest = crestEls.current[i];
      if (crest) crest.style.opacity = String(lift);
    }
    lastAmp.current = amp;
  };
  const paintRef = useRef(paint);
  useLayoutEffect(() => {
    paintRef.current = paint;
  });
  const run = useCallback(() => paintRef.current(), []);
  const schedule = useCallback(() => frame.render(run, false, true), [run]);
  useMotionValueEvent(head, 'change', schedule);
  useMotionValueEvent(speed, 'change', schedule);
  useLayoutEffect(() => {
    paintRef.current(true);
  });

  const commit = next => {
    const clean = snap(next, min, max, step);
    if (clean === latest.current) return;
    latest.current = clean;
    if (valueProp === undefined) setInner(clean);
    onChange?.(clean);
    onIonInput?.({ detail: { value: clean } });
  };
  const commitFromX = x => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (!rect.width) return;
    let ratio = clamp((x - rect.left) / rect.width, 0, 1);
    if (getComputedStyle(track).direction === 'rtl') ratio = 1 - ratio;
    commit(min + ratio * (max - min));
  };
  const onPointerDown = e => {
    if (disabled || pointerId.current !== null) return;
    pointerId.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Sin captura: sigue mientras el puntero esté encima.
    }
    rootRef.current?.removeAttribute('data-instant');
    rootRef.current?.setAttribute('data-arrastre', '');
    handleRef.current?.focus({ preventScroll: true });
    commitFromX(e.clientX);
  };
  const onPointerMove = e => {
    if (e.pointerId === pointerId.current) commitFromX(e.clientX);
  };
  const endDrag = e => {
    if (e.pointerId !== pointerId.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ya soltada.
    }
    pointerId.current = null;
    rootRef.current?.removeAttribute('data-arrastre');
  };
  const onKeyDown = e => {
    if (disabled) return;
    const jumps = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + step * 10,
      PageDown: value - step * 10,
      Home: min,
      End: max
    };
    if (!(e.key in jumps)) return;
    e.preventDefault();
    const clean = snap(jumps[e.key], min, max, step);
    const p = toPct(clean, min, max);
    rootRef.current?.setAttribute('data-instant', 'true');
    head.jump(p);
    speed.jump(0);
    target.jump(p);
    commit(clean);
  };

  // Los toques del deslizador son suyos (ver la cabecera).
  useEffect(() => {
    const el = rootRef.current;
    const cortar = (e) => e.stopPropagation();
    el.addEventListener('touchstart', cortar, { passive: true });
    el.addEventListener('touchmove', cortar, { passive: true });
    el.addEventListener('mousedown', cortar);
    return () => {
      el.removeEventListener('touchstart', cortar);
      el.removeEventListener('touchmove', cortar);
      el.removeEventListener('mousedown', cortar);
    };
  }, []);

  // Sin barras sobrantes de un `bars` mayor anterior.
  useLayoutEffect(() => {
    barEls.current.length = bars;
    crestEls.current.length = bars;
  }, [bars]);

  const barNodes = useMemo(() => {
    return Array.from({ length: bars }, (_, i) => (
      <span
        key={i}
        ref={el => {
          barEls.current[i] = el;
        }}
        className="wake-slider__bar"
      >
        {crestColor ? (
          <span
            ref={el => {
              crestEls.current[i] = el;
            }}
            className="wake-slider__crest"
          />
        ) : null}
      </span>
    ));
  }, [bars, crestColor]);

  return (
    <div
      ref={rootRef}
      className={`wake-slider${className ? ` ${className}` : ''}`}
      aria-disabled={disabled || undefined}
      style={{
        '--ws-crest': crestColor,
        '--ws-height': `${height}px`,
        '--ws-rest': rest
      }}
    >
      {izquierda ? <span className="wake-slider__extremo" aria-hidden="true">{izquierda}</span> : null}
      <div
        ref={trackRef}
        className="wake-slider__track"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {barNodes}
        <span className="wake-slider__perilla" aria-hidden="true" />
        <button
          ref={handleRef}
          type="button"
          role="slider"
          className="wake-slider__handle"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={format(value)}
          aria-disabled={disabled || undefined}
          onKeyDown={onKeyDown}
        />
      </div>
      {derecha ? <span className="wake-slider__extremo" aria-hidden="true">{derecha}</span> : null}
      {/* Sin `mono`: la cifra de un control pequeño va en la letra de la app,
          no en la monoespaciada (esa es para las CIFRAS grandes, las de los
          indicadores). Aquí, al lado de su rótulo, se leía como sacada de
          otro programa (reportado con captura). Los dígitos siguen alineados
          con `tabular-nums` (WakeSlider.css). */}
      {showValue ? (
        <span className="wake-slider__value" aria-hidden="true">
          {format(value)}
        </span>
      ) : null}
    </div>
  );
}
