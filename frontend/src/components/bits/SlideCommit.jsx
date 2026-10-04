/**
 * Deslizar para confirmar. Adaptado de React Bits (SlideCommit). Para lo
 * que cambia algo REAL y en uso (actualizar un producto del catálogo con lo
 * de sus candidatos): un gesto deliberado en vez de un toque que se escapa,
 * y la espera y el resultado (hecho / falló) dichos en el propio control.
 *
 * `onConfirm` puede devolver una promesa: mientras dura, gira; si se
 * rechaza, sacude y dice `errorLabel`; si se cumple, `doneLabel`.
 *
 * Frente al original: tokens (pista hundida, pomo de marca, éxito/peligro de
 * la paleta), textos en español, iconos de Ionic, y el ANCHO del contenedor
 * (el original lo pedía en píxeles fijos). El desplazamiento del pomo es un
 * gesto (sigue al dedo): excepción de §1.4. Con reducir movimiento o gama
 * baja, sin rebotes.
 *
 * Con RATÓN es un botón (`ConfirmarConBoton`, abajo): deslizar es un gesto de
 * pantalla táctil y en escritorio nadie arrastra para confirmar (reportado).
 * El mismo contrato: gira mientras dura `onConfirm`, y dice `doneLabel` o
 * `errorLabel`.
 */
import { isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, arrowForward, checkmark } from 'ionicons/icons';
import { animacionesActivas } from '../../utils/movimiento';
import { punteroFino } from '../../utils/puntero';
import Boton from './Boton';

import './SlideCommit.css';

const PAD = 4;
const SQUASH_MAX = 0.08;
const SQUASH_DIV = 110;
const SWELL = 1.03;
const MIN_PENDING = 300;
const EASE_OUT = [0.23, 1, 0.32, 1];
const SHAKE = [0, -5, 5, -3, 3, -1, 0];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const velocityOf = hist => {
  if (hist.length < 2) return 0;
  const [t0, x0] = hist[0];
  const [t1, x1] = hist[hist.length - 1];
  return ((x1 - x0) / Math.max(1, t1 - t0)) * 1000;
};
const finePointer = punteroFino;

const Spinner = ({ size }) => (
  <svg className="slide-commit__spinner" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeOpacity="0.25" />
    <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

/** "Desliza para volver a generar" → "Volver a generar". */
const textoDeBoton = (label) => {
  const t = String(label ?? '').replace(/^desliza para\s+/i, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function ConfirmarConBoton({ label, textoBoton, doneLabel, errorLabel, onConfirm, onDone, onError, holdMs, disabled, icon, iconoBoton, className, tam = 'md', variante = 'principal' }) {
  const [fase, setFase] = useState('idle');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const volver = (ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setFase('idle'), ms); };
  const pulsar = async () => {
    if (fase !== 'idle') return;
    setFase('pending');
    try {
      await onConfirm?.();
      setFase('done');
      onDone?.();
      if (holdMs > 0) volver(holdMs);
    } catch (e) {
      setFase('error');
      onError?.(e);
      volver(Math.max(holdMs, 1500));
    }
  };
  // El TEXTO no cambia con la fase: "No se pudo volver a pedir" era más
  // largo que "Volver a generar", el botón crecía y saltaba de línea
  // (reportado). La fase va en el icono (palomita / aviso) y en el color; lo
  // que pasó lo dice el aviso, y para el lector de pantalla, la región viva.
  // Un icono vivo (bits/IconosVivos) se queda en todas las fases: él mismo
  // dibuja la palomita o la cruz según `data-fase`. Uno de Ionic se cambia.
  const icono = isValidElement(iconoBoton) ? iconoBoton
    : fase === 'done' ? checkmark : fase === 'error' ? alertCircleOutline : (iconoBoton ?? icon ?? arrowForward);
  return (
    <>
      <Boton
        className={`slide-commit-boton${className ? ` ${className}` : ''}`}
        tam={tam}
        variante={fase === 'error' ? 'peligro' : variante}
        icono={icono}
        cargando={fase === 'pending'}
        disabled={disabled}
        aria-disabled={fase !== 'idle' || undefined}
        data-fase={fase}
        onClick={pulsar}
      >
        {textoBoton ?? textoDeBoton(label)}
      </Boton>
      <span className="slide-commit__sr" aria-live="polite">
        {fase === 'done' ? doneLabel : fase === 'error' ? errorLabel : ''}
      </span>
    </>
  );
}

export default function SlideCommit(props) {
  // Una vez al montar: el tipo de puntero no cambia a media pantalla.
  const [conRaton] = useState(punteroFino);
  if (conRaton) {
    const { holdMs = 1500, doneLabel = 'Hecho', errorLabel = 'No se pudo', label = 'Desliza para confirmar', ...resto } = props;
    return <ConfirmarConBoton {...resto} label={label} holdMs={holdMs} doneLabel={doneLabel} errorLabel={errorLabel} />;
  }
  return <DeslizarParaConfirmar {...props} />;
}

function DeslizarParaConfirmar({
  label = 'Desliza para confirmar',
  doneLabel = 'Hecho',
  errorLabel = 'No se pudo',
  onConfirm,
  onDone,
  onError,
  height = 52,
  radius = 26,
  speed = 50,
  returnBounce = 0.38,
  landingDip = 0.026,
  holdMs = 1500,
  disabled = false,
  icon,
  className = ''
}) {
  const reduce = !animacionesActivas();
  // El ancho lo da el contenedor (el original lo pedía fijo en píxeles).
  const cajaRef = useRef(null);
  const [width, setWidth] = useState(280);
  useLayoutEffect(() => {
    const el = cajaRef.current;
    if (!el) return undefined;
    const medir = () => setWidth(Math.max(160, Math.round(el.getBoundingClientRect().width)));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [phase, setPhase] = useState('idle');
  const [held, setHeld] = useState(false);
  const [hot, setHot] = useState(false);

  const trackRef = useRef(null);
  const capsuleRef = useRef(null);
  const grip = useRef(null);
  const timer = useRef(0);
  const homeTimer = useRef(0);
  const run = useRef(0);
  const unwatch = useRef(null);
  const live = useRef({ move: () => {}, up: () => {} });
  const lastPercent = useRef(0);

  const GRIP = height - PAD * 2;
  const INNER = width - PAD * 2;
  const TRAVEL = Math.max(1, INNER - GRIP);
  const r = clamp(radius, 0, height / 2);
  const gripR = Math.max(0, r - PAD);
  const k = 260 + (clamp(speed, 0, 100) / 100) * 640;
  const mass = 0.9;
  const critical = 2 * Math.sqrt(k * mass);
  const commitSpring = { type: 'spring', stiffness: k, damping: critical, mass };
  const homeSpring = { ...commitSpring, damping: critical * (1 - clamp(returnBounce, 0, 0.5)) };

  const x = useMotionValue(0);
  const anchor = useMotionValue(0);
  const shown = useMotionValue(1);
  const spin = useMotionValue(0);
  const pulse = useMotionValue(1);
  const shake = useMotionValue(0);
  const seen = useTransform(x, v => clamp(v, 0, TRAVEL));
  const edge = useTransform([seen, anchor], ([v, a]) => v + GRIP + clamp(a - v, 0, TRAVEL));
  const clip = useTransform(edge, R => `inset(0 ${INNER - R}px 0 0 round ${gripR}px)`);
  const content = useTransform([seen, edge], ([v, R]) => `translateX(${(v + R) / 2 - INNER / 2}px)`);
  const swell = hot && !held && phase === 'idle' && !reduce ? SWELL : 1;
  const shape = useTransform(x, v => {
    const q = 1 - Math.min(SQUASH_MAX, Math.max(0, -v) / SQUASH_DIV);
    return `scale(${q * swell}, ${swell / q})`;
  });
  const origin = useTransform(seen, v => `${v}px 50%`);
  const say = useTransform(seen, [0, TRAVEL * 0.55], [1, 0]);
  const arrow = useTransform([seen, shown], ([v, on]) => on * clamp(1 - (v - TRAVEL * 0.55) / (TRAVEL * 0.4), 0, 1));
  const trackTransform = useTransform([shake, pulse], ([s, p]) => `translateX(${s}px) scale(${p})`);

  const labelText = typeof label === 'string' ? label : 'Desliza para confirmar';
  useMotionValueEvent(seen, 'change', v => {
    const percent = Math.round((v / TRAVEL) * 100);
    if (percent === lastPercent.current || !capsuleRef.current) return;
    lastPercent.current = percent;
    capsuleRef.current.setAttribute('aria-valuenow', String(percent));
    capsuleRef.current.setAttribute('aria-valuetext', `${labelText}, ${percent}%`);
  });

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(homeTimer.current);
      unwatch.current?.();
      run.current += 1;
    },
    []
  );

  const local = clientX => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return (clientX - rect.left) / (rect.width / width || 1);
  };

  const goHome = velocity => {
    if (reduce) animate(x, 0, { duration: 0.2, ease: EASE_OUT });
    else animate(x, 0, { ...homeSpring, velocity: Math.min(0, velocity) });
  };

  const settle = () => {
    setPhase('idle');
    animate(shown, 1, { duration: 0.2, delay: 0.12 });
    if (reduce) anchor.set(0);
    else animate(anchor, 0, { type: 'spring', duration: 0.3, bounce: 0 });
  };

  const resolve = viaKey => {
    setPhase('done');
    anchor.set(x.get());
    animate(spin, 0, { duration: 0.12 });
    if (reduce) x.set(0);
    else {
      animate(x, 0, commitSpring);
      if (!viaKey && landingDip > 0) {
        animate(pulse, [1, 1 - landingDip, 1], { duration: 0.46, times: [0, 0.62, 1], ease: EASE_OUT, delay: 0.1 });
      }
    }
    onDone?.();
    if (holdMs > 0) timer.current = setTimeout(settle, holdMs);
  };

  const reject = reason => {
    setPhase('error');
    onError?.(reason);
    animate(spin, 0, { duration: 0.12 });
    animate(shown, 1, { duration: 0.2, delay: 0.12 });
    if (reduce) goHome(0);
    else {
      animate(shake, SHAKE, { duration: 0.45, ease: EASE_OUT });
      homeTimer.current = setTimeout(() => {
        if (!grip.current) goHome(0);
      }, 300);
    }
    timer.current = setTimeout(() => setPhase('idle'), Math.max(holdMs, 1500));
  };

  const commit = viaKey => {
    clearTimeout(timer.current);
    const id = ++run.current;
    x.set(TRAVEL);
    let out;
    try {
      out = onConfirm?.();
    } catch (reason) {
      reject(reason);
      return;
    }
    const pending = out && typeof out.then === 'function' ? out : null;
    if (!pending) {
      animate(shown, 0, { duration: 0.12 });
      resolve(viaKey);
      return;
    }
    setPhase('pending');
    animate(shown, 0, { duration: 0.2 });
    animate(spin, 1, { duration: 0.2 });
    const t0 = performance.now();
    const later = fn => {
      setTimeout(
        () => {
          if (id === run.current) fn();
        },
        Math.max(0, MIN_PENDING - (performance.now() - t0))
      );
    };
    pending.then(
      () => later(() => resolve(viaKey)),
      reason => later(() => reject(reason))
    );
  };

  const down = e => {
    if (disabled || grip.current || phase === 'pending' || phase === 'done' || e.button !== 0) return;
    x.stop();
    // El agarre se mide AL TOCAR. Se medía en el primer `pointermove`, y en
    // un arrastre rápido ese primer evento ya llega 20-40 px más allá: se
    // perdían, el pomo no alcanzaba el final aunque el dedo llegara al borde
    // de la pantalla, y volvía atrás. Solo confirmaba empezando justo en el
    // borde izquierdo del pomo (reportado: "tengo que presionar en un punto
    // específico").
    grip.current = { id: e.pointerId, grab: local(e.clientX) - x.get(), moved: false, hist: [] };
    setHeld(true);
    try {
      trackRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Sin captura: el seguimiento va por `window` de todas formas.
    }
    unwatch.current?.();
    const onMove = ev => ev.isTrusted && live.current.move(ev);
    const onUp = ev => ev.isTrusted && live.current.up(ev);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    unwatch.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      unwatch.current = null;
    };
  };

  const move = e => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    const next = clamp(local(e.clientX) - g.grab, 0, TRAVEL);
    if (Math.abs(next - x.get()) > 0.5) g.moved = true;
    g.hist.push([e.timeStamp, next]);
    if (g.hist.length > 4) g.hist.shift();
    x.set(next);
  };

  const up = e => {
    const g = grip.current;
    if (!g || g.id !== e.pointerId) return;
    grip.current = null;
    unwatch.current?.();
    try {
      trackRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ya soltada.
    }
    setHeld(false);
    // Casi al final, o lanzado con decisión pasada la mitad: es un sí. Exigir
    // el último píxel hacía que un dedo que llega al borde de la pantalla
    // —donde termina la pista— no confirmara.
    const v = velocityOf(g.hist);
    if (x.get() >= TRAVEL * 0.9 || (x.get() >= TRAVEL * 0.6 && v > 700)) commit(false);
    else if (g.moved) goHome(v);
  };
  useEffect(() => {
    live.current = { move, up };
  });

  const onKeyDown = e => {
    if (disabled || phase === 'pending' || phase === 'done') return;
    const step = TRAVEL / 10;
    if (e.key === 'End') {
      e.preventDefault();
      commit(true);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(TRAVEL, x.get() + step);
      x.set(next);
      if (next >= TRAVEL) commit(true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      x.set(Math.max(0, x.get() - step));
    } else if (e.key === 'Home' || e.key === 'Escape') {
      e.preventDefault();
      if (grip.current) up({ pointerId: grip.current.id });
      else x.set(0);
    }
  };

  const fontSize = clamp(Math.round(height * 0.25), 13, 17);
  const iconSize = Math.round(GRIP * 0.42);
  const done = phase === 'done';

  return (
    <div ref={cajaRef} className="slide-commit-caja">
    <div
      className={`slide-commit${className ? ` ${className}` : ''}`}
      data-phase={phase}
      data-held={held ? '' : undefined}
      data-disabled={disabled ? '' : undefined}
      style={{
        width,
        height,
        '--sc-radius': `${r}px`,
        '--sc-grip-r': `${gripR}px`,
        '--sc-pad': `${PAD}px`,
        '--sc-font': `${fontSize}px`
      }}
    >
      <motion.div
        ref={trackRef}
        className="slide-commit__track"
        style={{ transform: trackTransform }}
        onPointerDown={down}
      >
        <motion.span className="slide-commit__label" style={{ opacity: say }} aria-hidden="true">
          <span className="slide-commit__text slide-commit__text--plain">{label}</span>
          <span className="slide-commit__text slide-commit__text--error">{errorLabel}</span>
        </motion.span>
        <motion.div
          ref={capsuleRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={labelText}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={0}
          aria-busy={phase === 'pending' || undefined}
          aria-disabled={disabled || undefined}
          className="slide-commit__capsule"
          style={{ clipPath: clip, transform: shape, transformOrigin: origin }}
          onPointerEnter={e => {
            if (e.pointerType === 'mouse' && finePointer()) setHot(true);
          }}
          onPointerLeave={() => setHot(false)}
          onKeyDown={onKeyDown}
        >
          <motion.div className="slide-commit__content" style={{ transform: content }}>
            <motion.span className="slide-commit__arrow" style={{ opacity: arrow }} aria-hidden="true">
              {icon ?? <IonIcon icon={arrowForward} style={{ fontSize: iconSize }} />}
            </motion.span>
            <motion.span className="slide-commit__spin" style={{ opacity: spin }} aria-hidden="true">
              <Spinner size={iconSize} />
            </motion.span>
            <motion.span
              className="slide-commit__done"
              aria-hidden="true"
              initial={false}
              animate={{ opacity: done ? 1 : 0, scale: done || reduce ? 1 : 0.95 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
            >
              <IonIcon icon={checkmark} style={{ fontSize: Math.round(GRIP * 0.42) }} />
              {doneLabel}
            </motion.span>
          </motion.div>
        </motion.div>
        <span className="slide-commit__sr" aria-live="polite">
          {phase === 'pending' ? 'Trabajando…' : phase === 'done' ? doneLabel : phase === 'error' ? errorLabel : ''}
        </span>
      </motion.div>
    </div>
    </div>
  );
}
