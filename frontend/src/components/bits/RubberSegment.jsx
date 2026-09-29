/**
 * Pestañas y opciones con un indicador elástico. Adaptado de React Bits
 * (RubberSegment, JS+CSS). Sustituye a `IonSegment` en toda la app, igual
 * en iOS y Android — decidido con el usuario.
 *
 * El indicador no se DESPLAZA: es una copia de las etiquetas recortada con
 * `clip-path`, que se estira de una opción a otra y se asienta con resorte
 * (sin `translate`, §1.4). Se puede arrastrar y lanzar con el dedo.
 *
 * Cambios frente al original, y por qué:
 *
 *   · Colores por tokens (Segmento.css). El original traía grises fijos
 *     (`#27272a`, `#fafafa`) pasados en línea.
 *   · Quieto con reducir movimiento Y en gama baja: el original solo miraba
 *     `prefers-reduced-motion` del sistema, no el interruptor propio de la
 *     app (Accesibilidad) ni el equipo (utils/movimiento.js).
 *   · `pestanas`: cuando cambia paneles (Resumen/Proyectos/…) se anuncia
 *     como `tablist`/`tab` con `aria-selected`, que es lo que es. Sin él,
 *     `radiogroup`/`radio` como el original: elegir una opción de una fila.
 *   · `vertical`: icono ENCIMA del texto, como las pestañas de la app.
 *   · `ancho`: ocupa toda la fila, con las opciones repartidas.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import { barraArriba } from '../../utils/anclaScroll';
import { useMantenerYDeslizar } from '../../hooks/useMantenerYDeslizar';

import Counter from './Counter';
import './RubberSegment.css';

/**
 * El rótulo de una sección con su insignia de pendientes (bits/Counter), al
 * lado del texto: en una fila de secciones no hay sitio para ensancharla.
 */
export function EtiquetaSeccion({ texto, insignia = 0 }) {
  return (
    <span className="rubber-segment__etiqueta">
      {texto}
      {insignia > 0 && (
        <span className="rubber-segment__insignia mono" aria-hidden="true">
          <Counter value={insignia} />
        </span>
      )}
    </span>
  );
}

const EASE_OUT = [0.23, 1, 0.32, 1];
const SPRING_UI = { type: 'spring', duration: 0.3, bounce: 0 };
const SPRING_MOMENTUM = { type: 'spring', duration: 0.4, bounce: 0.2 };
const SPRING_RELAX = { type: 'spring', duration: 0.16, bounce: 0 };
const DILATE = 0.19;
const HANDOFF = 0.15;
const FLICK = 110;
const MAX_VELOCITY = 2000;
const DEADZONE = 4;
const SLOP = 10;
const RUBBER = 0.55;
const SIZES = {
  sm: { height: 28, font: 12, pad: 10, min: 36 },
  md: { height: 36, font: 13, pad: 14, min: 44 },
  lg: { height: 44, font: 14, pad: 18, min: 48 }
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const rubber = (over, dim) => (over * dim * RUBBER) / (dim + RUBBER * Math.abs(over));
const project = (v, glide) => {
  const d = 1 - 0.1 * Math.pow(0.05, glide / 100);
  return ((v / 1000) * d) / (1 - d);
};
const velocityOf = (hist, now) => {
  const recent = hist.filter(([t]) => now - t <= 100);
  if (recent.length < 2) return 0;
  const [t0, x0] = recent[0];
  const [t1, x1] = recent[recent.length - 1];
  return t1 - t0 >= 8 ? ((x1 - x0) / (t1 - t0)) * 1000 : 0;
};
const nearestSlot = (slots, x) => {
  let best = 0;
  for (let i = 1; i < slots.length; i++) {
    if (Math.abs((slots[i].l + slots[i].r) / 2 - x) < Math.abs((slots[best].l + slots[best].r) / 2 - x)) best = i;
  }
  return best;
};

export default function RubberSegment({
  items,
  value,
  defaultValue,
  onChange,
  size = 'md',
  radius = 10,
  inset = 3,
  equalSlots = true,
  stretch = 100,
  squash = 3,
  speed = 1,
  glide = 75,
  draggable = true,
  disabled = false,
  className = '',
  pestanas = false,
  vertical = false,
  ancho = false,
  'aria-label': ariaLabel = 'Opciones'
}) {
  const list = items.map(item => (typeof item === 'string' ? { value: item, label: item } : item));
  const [inner, setInner] = useState(defaultValue ?? list[0]?.value);
  const current = value !== undefined ? value : inner;
  // `hallado` < 0 = SIN SELECCIÓN (p. ej. un cultivo sin método elegido en
  // "Cómo riegas"). El original caía siempre en la primera opción: la marcaba
  // como elegida sin estarlo y, al tocarla, no avisaba el cambio.
  const hallado = list.findIndex(item => item.value === current);
  const sinSeleccion = hallado < 0;
  const index = Math.max(0, hallado);
  const reduceSistema = useReducedMotion();
  const reduce = reduceSistema || !animacionesActivas();

  const trackRef = useRef(null);
  const deslizaRef = useRef(null);
  const itemRefs = useRef([]);
  const slots = useRef([]);
  const box = useRef(null);
  const committed = useRef(index);
  const handoff = useRef(0);
  const drag = useRef(null);
  const gen = useRef(0);
  // Qué puntero hizo el último `pointerdown`: el dedo va por su propio gesto
  // (useMantenerYDeslizar, abajo) y el ratón por los manejadores de puntero.
  const puntero = useRef('mouse');

  const edgeL = useMotionValue(0);
  const edgeR = useMotionValue(0);
  const innerW = useMotionValue(0);
  const thumbRadius = Math.max(0, radius - inset);
  const clipPath = useTransform(
    () => `inset(0 ${Math.max(0, innerW.get() - edgeR.get())}px 0 ${Math.max(0, edgeL.get())}px round ${thumbRadius}px)`
  );

  const t = seconds => seconds / speed;

  const jumpTo = i => {
    const s = slots.current[i];
    if (!s) return;
    clearTimeout(handoff.current);
    gen.current += 1;
    edgeL.jump(s.l);
    edgeR.jump(s.r);
  };

  const measure = () => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    box.current = rect;
    slots.current = list.map((_, i) => {
      const el = itemRefs.current[i];
      if (!el) return { l: 0, r: 0 };
      const r = el.getBoundingClientRect();
      return { l: r.left - rect.left - inset, r: r.right - rect.left - inset };
    });
    innerW.set(rect.width - inset * 2);
    jumpTo(committed.current);
  };

  const listKey = list.map(item => item.value).join('|');
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (trackRef.current) observer.observe(trackRef.current);
    if (typeof document !== 'undefined' && document.fonts) document.fonts.ready.then(measure);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, size, inset, equalSlots, vertical]);

  useEffect(() => {
    if (!drag.current && committed.current !== index) {
      committed.current = index;
      jumpTo(index);
    }
  });

  // A todo lo ancho con más pestañas de las que caben (Administración en
  // el teléfono: seis), la fila se desliza de lado; la elegida se centra
  // sola, también cuando se cambia deslizando el panel.
  useEffect(() => {
    const caja = trackRef.current?.parentElement;
    const el = itemRefs.current[hallado];
    if (!ancho || !caja?.classList.contains('rubber-segment-desliza') || !el) return;
    if (caja.scrollWidth <= caja.clientWidth) return;
    caja.scrollTo({
      left: el.offsetLeft - (caja.clientWidth - el.offsetWidth) / 2,
      behavior: animacionesActivas() ? 'smooth' : 'auto',
    });
  }, [hallado, index, ancho]);

  useEffect(
    () => () => {
      clearTimeout(handoff.current);
      edgeL.stop();
      edgeR.stop();
    },
    [edgeL, edgeR]
  );

  const commit = i => {
    committed.current = i;
    if (i === hallado) return;
    // Si la barra ya quedó por encima del borde, la página sube a dejarla
    // arriba antes de cambiar el contenido (utils/anclaScroll.js).
    barraArriba(trackRef.current);
    if (value === undefined) setInner(list[i].value);
    onChange?.(list[i].value, i);
  };

  const land = (to, v, flick, withSquash) => {
    const b = slots.current[to];
    if (!b) return;
    const g = ++gen.current;
    const dir = Math.sign((b.l + b.r) / 2 - (edgeL.get() + edgeR.get()) / 2) || 1;
    const [lead, leadTo, trail, trailTo] = dir > 0 ? [edgeR, b.r, edgeL, b.l] : [edgeL, b.l, edgeR, b.r];
    const velocityFor = mv => clamp(v === null ? mv.getVelocity() : v, -MAX_VELOCITY, MAX_VELOCITY);
    animate(lead, leadTo, {
      ...(flick ? SPRING_MOMENTUM : SPRING_UI),
      duration: t(flick ? 0.4 : 0.3),
      velocity: velocityFor(lead)
    });
    const trailVelocity = velocityFor(trail);
    if (!withSquash || squash <= 0) {
      animate(trail, trailTo, { ...SPRING_UI, duration: t(0.3), velocity: trailVelocity });
      return;
    }
    animate(trail, trailTo + dir * squash, { ...SPRING_UI, duration: t(0.3), velocity: trailVelocity }).then(() => {
      if (gen.current === g) animate(trail, trailTo, { ...SPRING_RELAX, duration: t(0.16) });
    });
  };

  const travel = (from, to) => {
    const a = slots.current[from];
    const b = slots.current[to];
    if (!a || !b) return;
    clearTimeout(handoff.current);
    gen.current += 1;
    if (reduce) {
      edgeL.jump(b.l);
      edgeR.jump(b.r);
      return;
    }
    const u = stretch / 100;
    const tween = { duration: t(DILATE), ease: EASE_OUT };
    animate(edgeL, b.l + (Math.min(a.l, b.l) - b.l) * u, tween);
    animate(edgeR, b.r + (Math.max(a.r, b.r) - b.r) * u, tween);
    handoff.current = setTimeout(() => land(to, null, false, true), t(HANDOFF) * 1000);
  };

  const localX = e => e.clientX - (box.current ? box.current.left : 0) - inset;

  // ¿La tira vive dentro de una caja que se desliza y hay de sobra para
  // desplazar? (`.rubber-segment-desliza`, ver RubberSegment.css).
  const seDesliza = () => {
    const caja = trackRef.current?.closest('.rubber-segment-desliza');
    return Boolean(caja && caja.scrollWidth > caja.clientWidth + 1);
  };

  const handlePointerDown = (e, i) => {
    puntero.current = e.pointerType;
    // ── El DEDO no pasa por aquí ──────────────────────────────────────────
    // Va por `useMantenerYDeslizar` (abajo), el gesto del Dock: toque corto
    // elige, mantener y deslizar lleva el indicador. Con eventos de puntero
    // y el dedo, iOS cancelaba el puntero en cuanto sospechaba un
    // desplazamiento, y capturarlo le quitaba la tira al scroll — "a veces se
    // activa el scroll horizontal o vertical o simplemente no pasa nada".
    if (e.pointerType !== 'mouse') return;
    if (disabled || drag.current || e.button !== 0) return;
    box.current = trackRef.current.getBoundingClientRect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Algunos navegadores no dejan capturar un puntero que ya se soltó:
      // el arrastre sigue funcionando sin captura.
    }
    const x = localX(e);
    const onThumb = draggable && x >= edgeL.get() && x <= edgeR.get();
    drag.current = { id: e.pointerId, x0: x, slot: i, onThumb, live: false, offset: 0, w: 0, hist: [[e.timeStamp, x]] };
    if (onThumb) {
      clearTimeout(handoff.current);
      gen.current += 1;
      edgeL.stop();
      edgeR.stop();
    } else if (!reduce) {
      e.currentTarget.dataset.pressed = '';
    }
  };

  // El indicador bajo el dedo (o el ratón), con resistencia elástica en los
  // extremos. Lo comparten el arrastre del ratón y el del dedo.
  const seguir = (d, x) => {
    const width = innerW.get();
    const l = x - d.offset;
    const maxL = width - d.w;
    if (reduce) {
      const c = clamp(l, 0, maxL);
      edgeL.set(c);
      edgeR.set(c + d.w);
    } else if (l < 0) {
      edgeL.set(0);
      edgeR.set(d.w - rubber(-l, d.w));
    } else if (l > maxL) {
      edgeR.set(width);
      edgeL.set(maxL + rubber(l - maxL, d.w));
    } else {
      edgeL.set(l);
      edgeR.set(l + d.w);
    }
  };

  const handlePointerMove = e => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id || !d.onThumb) return;
    const x = localX(e);
    d.hist.push([e.timeStamp, x]);
    if (d.hist.length > 8) d.hist.shift();
    if (!d.live) {
      if (Math.abs(x - d.x0) < DEADZONE) return;
      d.live = true;
      d.offset = x - edgeL.get();
      d.w = edgeR.get() - edgeL.get();
      if (trackRef.current) trackRef.current.dataset.held = '';
    }
    seguir(d, x);
  };

  // Soltar un indicador que se arrastraba: a la ranura más cercana, con el
  // impulso del lanzamiento si lo hubo.
  const asentar = v => {
    const flick = Math.abs(v) > FLICK;
    let to = nearestSlot(slots.current, (edgeL.get() + edgeR.get()) / 2 + project(v, glide));
    if (flick && to === committed.current) to = clamp(to + Math.sign(v), 0, list.length - 1);
    commit(to);
    if (reduce) jumpTo(to);
    else land(to, v, flick, flick);
  };

  const release = () => {
    const d = drag.current;
    drag.current = null;
    if (trackRef.current) delete trackRef.current.dataset.held;
    const el = itemRefs.current[d.slot];
    if (el) delete el.dataset.pressed;
    return d;
  };

  const handlePointerUp = e => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    release();
    const x = localX(e);
    if (!d.live) {
      if (Math.abs(x - d.x0) <= SLOP && d.slot !== committed.current) {
        const from = committed.current;
        commit(d.slot);
        travel(from, d.slot);
      }
      return;
    }
    asentar(velocityOf(d.hist, e.timeStamp));
  };

  const handlePointerCancel = e => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    release();
    if (!d.live) return;
    if (reduce) jumpTo(committed.current);
    else land(committed.current, null, false, false);
  };

  // ── El dedo: el gesto del Dock ────────────────────────────────────────
  // Toque corto: elige (por `onClick`, abajo). Quieto un instante: el
  // indicador se "levanta" hacia donde está el dedo y lo sigue; al soltar se
  // asienta en la ranura más cercana. Con la tira que se desliza, arrastrar
  // sin esperar la desplaza (nativo); si no se desliza, arrastrar de lado
  // arma al acto, como el Dock. En el filo de una tira que no cabe, la tira
  // corre sola para alcanzar las pestañas escondidas.
  const tocar = i => {
    if (disabled || i === committed.current) return;
    const from = committed.current;
    commit(i);
    travel(from, i);
  };
  const xLocal = clientX => {
    box.current = trackRef.current.getBoundingClientRect();
    return clientX - box.current.left - inset;
  };
  useMantenerYDeslizar(trackRef, {
    activo: () => !disabled && draggable,
    indiceEn: x => (slots.current.length ? nearestSlot(slots.current, xLocal(x)) : null),
    armarDeLado: (dx, dy) => !seDesliza() && Math.abs(dx) > Math.abs(dy) * 1.2,
    caja: () => (seDesliza() ? { el: trackRef.current.closest('.rubber-segment-desliza'), eje: 'x' } : null),
    alArmar: (i, clientX, _y, ahora) => {
      const x = xLocal(clientX);
      const w = edgeR.get() - edgeL.get() || (slots.current[i] ? slots.current[i].r - slots.current[i].l : 0);
      drag.current = { id: 'dedo', x0: x, slot: i ?? committed.current, onThumb: true, live: true, offset: w / 2, w, hist: [[ahora, x]] };
      trackRef.current.dataset.held = '';
      clearTimeout(handoff.current);
      gen.current += 1;
      edgeL.stop();
      edgeR.stop();
      // El indicador VA hacia el dedo (no aparece de golpe), y desde el
      // primer movimiento lo sigue directo.
      if (reduce) seguir(drag.current, x);
      else {
        const l = clamp(x - w / 2, 0, Math.max(0, innerW.get() - w));
        animate(edgeL, l, { ...SPRING_UI, duration: t(0.2) });
        animate(edgeR, l + w, { ...SPRING_UI, duration: t(0.2) });
      }
    },
    alPasar: (i, clientX, _y, ahora) => {
      const d = drag.current;
      if (!d || d.id !== 'dedo') return;
      const x = xLocal(clientX);
      d.hist.push([ahora, x]);
      if (d.hist.length > 8) d.hist.shift();
      edgeL.stop();
      edgeR.stop();
      seguir(d, x);
    },
    alSoltar: (_i, _x, _y, ahora) => {
      const d = drag.current;
      if (!d || d.id !== 'dedo') return;
      release();
      asentar(velocityOf(d.hist, ahora));
    },
    alCancelar: () => {
      const d = drag.current;
      if (!d || d.id !== 'dedo') return;
      release();
      if (reduce) jumpTo(committed.current);
      else land(committed.current, null, false, false);
    }
  });

  const handleKeyDown = e => {
    if (disabled) return;
    const last = list.length - 1;
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(last, index + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next === null) return;
    e.preventDefault();
    if (next === index) return;
    commit(next);
    jumpTo(next);
    itemRefs.current[next]?.focus();
  };

  const preset = SIZES[size] || SIZES.md;
  // Con el icono encima del texto hace falta más alto.
  const alto = vertical ? preset.height + 22 : preset.height;

  const pista = (
    <div
      ref={trackRef}
      role={pestanas ? 'tablist' : 'radiogroup'}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      data-equal={equalSlots ? '' : undefined}
      data-draggable={draggable && !disabled ? '' : undefined}
      data-vertical={vertical ? '' : undefined}
      data-ancho={ancho ? '' : undefined}
      className={`rubber-segment${className ? ` ${className}` : ''}`}
      style={{
        '--rs-radius': `${radius}px`,
        '--rs-inset': `${inset}px`,
        '--rs-thumb-radius': `${thumbRadius}px`,
        '--rs-h': `${alto}px`,
        '--rs-font': `${preset.font}px`,
        '--rs-pad': `${preset.pad}px`,
        '--rs-min': `${preset.min}px`
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
    >
      {list.map((item, i) => (
        <button
          key={item.value}
          ref={el => {
            itemRefs.current[i] = el;
          }}
          type="button"
          role={pestanas ? 'tab' : 'radio'}
          aria-checked={pestanas ? undefined : i === hallado}
          aria-selected={pestanas ? i === hallado : undefined}
          data-activo={i === hallado ? '' : undefined}
          aria-label={item.ariaLabel}
          title={item.titulo}
          tabIndex={i === index ? 0 : -1}
          disabled={disabled}
          className="rubber-segment__item"
          onPointerDown={e => handlePointerDown(e, i)}
          // Toque del dedo y Enter/Espacio del teclado (detail 0). El clic del
          // ratón ya lo resolvió `handlePointerUp`. `puntero` y no el
          // `pointerType` del clic: iOS manda el clic de un toque como "mouse".
          onClick={e => {
            if (e.detail !== 0 && puntero.current === 'mouse') return;
            tocar(i);
          }}
          onKeyDown={handleKeyDown}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
      <motion.div className="rubber-segment__thumb" aria-hidden="true" style={{ clipPath, opacity: sinSeleccion ? 0 : 1 }}>
        {list.map(item => (
          <span key={item.value} className="rubber-segment__item rubber-segment__copy" data-activo="">
            {item.icon}
            {item.label}
          </span>
        ))}
      </motion.div>
    </div>
  );
  // La caja que desliza la desplaza el propio navegador (nativo, con su
  // inercia); el mantener-y-deslizar corre la caja al llegar a su filo.
  return ancho ? <div className="rubber-segment-desliza" ref={deslizaRef}>{pista}</div> : pista;
}
