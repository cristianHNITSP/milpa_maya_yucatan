/**
 * Una "llamada" en curso como chip: qué se hace (`name`), sobre qué
 * (`argument`), cuánto lleva, y cómo acabó (palomita / reintentar). Un
 * relleno tenue avanza mientras corre. Adaptado de React Bits (CallChip).
 * Para las búsquedas de tiendas del bot (EstadoBusquedaTiendas): son eso,
 * llamadas largas que terminan bien o mal.
 *
 * Frente al original: tokens (hecho = éxito, fallo = peligro), iconos de
 * Ionic y textos en español (tiempos con punto decimal, como es-MX); el
 * sacudón del fallo y el relleno se apagan con reducir movimiento o gama
 * baja.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { checkmark, createOutline, documentOutline, refresh, searchOutline, terminalOutline } from 'ionicons/icons';
import { animacionesActivas } from '../../utils/movimiento';

import './CallChip.css';

const HOLD_AT = 0.9;
const SHAKE = [0, -1, 1, -0.66, 0.66, -0.33, 0];
const ICONS = { terminal: terminalOutline, file: documentOutline, search: searchOutline, edit: createOutline };
const WORDS = { running: 'en curso', done: 'hecho', error: 'falló', idle: 'en cola' };

const fmt = ms => (ms < 10000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const reduceMotion = () => !animacionesActivas();
const glyphOf = s => (s === 'done' ? 'check' : s === 'error' ? 'retry' : 'tool');

export default function CallChip({
  icon = 'search',
  name = 'Búsqueda',
  argument = '',
  status = 'running',
  expectedMs = 20000,
  size = 34,
  radius = 10,
  color = 'var(--text-strong)',
  surfaceColor = 'var(--surface-sunken)',
  progressColor = 'var(--ion-color-primary)',
  progressOpacity = 0.14,
  doneColor = 'var(--ion-color-success)',
  errorColor = 'var(--ion-color-danger)',
  washOpacity = 0.14,
  shake = 6,
  showTimer = true,
  onRetry,
  className = '',
  style
}) {
  const rootRef = useRef(null);
  const fillRef = useRef(null);
  const timerRef = useRef(null);
  const mountedRef = useRef(false);
  const fraction = useRef(0);
  const clock = useRef({ ms: 0 });
  const shakeAnim = useRef(null);
  const statusRef = useRef(status);
  useLayoutEffect(() => {
    statusRef.current = status;
  });
  const [pressed, setPressed] = useState(false);
  const [announce, setAnnounce] = useState('');
  // Qué glifo entra y cuál sale (ajustado al pintar, sin refs).
  const [roll, setRoll] = useState({ cur: glyphOf(status), prev: null });
  if (glyphOf(status) !== roll.cur) setRoll({ cur: glyphOf(status), prev: roll.cur });

  const setFraction = (f, instant) => {
    const fill = fillRef.current;
    if (!fill) return;
    fraction.current = f;
    if (instant) fill.style.transition = 'none';
    fill.style.transform = `scaleX(${f})`;
    if (instant) {
      void fill.getBoundingClientRect();
      fill.style.transition = '';
    }
  };
  const apply = (s, animate) => {
    if (s === 'running') {
      shakeAnim.current?.cancel();
      setFraction(0, true);
      if (animate) setFraction(HOLD_AT, false);
    } else if (s === 'done') {
      setFraction(1, !animate);
    } else if (s === 'error') {
      const fill = fillRef.current;
      const live = fill ? new DOMMatrix(getComputedStyle(fill).transform).a : fraction.current;
      setFraction(Math.min(1, Math.max(0, live)), true);
      if (animate && shake > 0 && !reduceMotion() && rootRef.current) {
        shakeAnim.current = rootRef.current.animate(
          SHAKE.map(k => ({ transform: `translateX(${k * shake}px)`, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' })),
          { duration: 450, composite: 'add' }
        );
      }
    } else setFraction(0, true);
  };

  useEffect(() => {
    mountedRef.current = true;
    // Montado: desde aquí el relleno puede animarse (el CSS lo lee).
    if (rootRef.current) rootRef.current.dataset.mounted = '';
    apply(statusRef.current, statusRef.current === 'running');
    return () => {
      mountedRef.current = false;
      shakeAnim.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    if (mountedRef.current) apply(status, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    const write = ms => {
      clock.current.ms = ms;
      if (timerRef.current) timerRef.current.textContent = fmt(ms);
    };
    if (status !== 'running') {
      if ((status === 'idle' || !clock.current.ms) && timerRef.current) timerRef.current.textContent = fmt(0);
      return undefined;
    }
    const startedAt = performance.now();
    write(0);
    if (reduceMotion()) {
      const id = setInterval(() => write(performance.now() - startedAt), 100);
      return () => {
        clearInterval(id);
        write(performance.now() - startedAt);
      };
    }
    let raf = 0;
    const tick = () => {
      write(performance.now() - startedAt);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      write(performance.now() - startedAt);
    };
  }, [status]);
  useEffect(() => {
    const ms = showTimer && clock.current.ms ? Math.round(clock.current.ms) : 0;
    const when = status === 'done' && ms ? ` en ${fmt(ms)}` : status === 'error' && ms ? ` tras ${fmt(ms)}` : '';
    setAnnounce(`${name} ${argument}, ${WORDS[status] ?? status}${when}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const font = Math.max(11, Math.round(size * 0.38));
  const glyphState = g => (g === roll.cur ? 'in' : g === roll.prev ? 'out' : undefined);
  const toolIcon = typeof icon === 'string' ? (ICONS[icon] ?? ICONS.terminal) : null;
  const iconSize = font + 2;

  return (
    <span
      ref={rootRef}
      role="status"
      aria-busy={status === 'running' || undefined}
      data-status={status}
      data-pressed={pressed ? '' : undefined}
      className={`call-chip${className ? ` ${className}` : ''}`}
      style={{
        '--cc-size': `${size}px`,
        '--cc-font': `${font}px`,
        '--cc-pad': `${Math.round(size * 0.35)}px`,
        '--cc-gap': `${Math.round(font * 0.55)}px`,
        '--cc-radius': `${radius}px`,
        '--cc-color': color,
        '--cc-surface': surfaceColor,
        '--cc-progress': progressColor,
        '--cc-progress-pct': `${progressOpacity * 100}%`,
        '--cc-done': doneColor,
        '--cc-error': errorColor,
        '--cc-wash-pct': `${washOpacity * 100}%`,
        '--cc-expected': `${expectedMs}ms`,
        ...style
      }}
    >
      <span ref={fillRef} className="call-chip__fill" aria-hidden="true" />
      <span className="call-chip__slot" aria-hidden="true">
        <span className="call-chip__glyph" data-state={glyphState('tool')}>
          {toolIcon ? <IonIcon icon={toolIcon} style={{ fontSize: iconSize }} /> : icon}
        </span>
        <span className="call-chip__glyph" data-state={glyphState('check')}>
          <IonIcon icon={checkmark} style={{ fontSize: iconSize }} />
        </span>
        <span className="call-chip__glyph" data-state={glyphState('retry')}>
          <IonIcon icon={refresh} style={{ fontSize: iconSize }} />
        </span>
      </span>
      <span className="call-chip__name" aria-hidden="true">
        {name}
      </span>
      <span className="call-chip__arg" aria-hidden="true">
        {argument}
      </span>
      {showTimer ? (
        <span ref={timerRef} className="call-chip__timer" aria-hidden="true">
          0 ms
        </span>
      ) : null}
      {status === 'error' && onRetry ? (
        <button
          type="button"
          className="call-chip__retry"
          aria-label={`Reintentar ${name} ${argument}`}
          onClick={() => onRetry()}
          onPointerDown={() => setPressed(true)}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
        />
      ) : null}
      <span className="call-chip__sr">{announce}</span>
    </span>
  );
}
