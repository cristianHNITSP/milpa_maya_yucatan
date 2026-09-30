/**
 * Cargando: una HOJA que se llena de agua con el color de la app, su rótulo y
 * el tiempo que lleva; al terminar, la hoja se queda llena de verde con una
 * palomita, o de rojo con una cruz. Sustituye a los `IonSpinner` de la app:
 * en un botón o en línea, SOLO el glifo (`soloGlifo`); en una pantalla que
 * espera, con rótulo.
 *
 * Era la rejilla de puntos de React Bits (LatticeLoader); pedido: "cambiar el
 * cuadrado cargando a una hoja llenando con el color de la app adaptado al
 * tema". Se queda el nombre, la interfaz y el tamaño (el de la rejilla que
 * ocupaba: `grid`, `cellSize` y `gap`), así que todos los sitios que la usan
 * cambian sin tocarlos. Con reducir movimiento o gama baja el agua no sube:
 * la hoja respira (LatticeLoader.css).
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';

import './LatticeLoader.css';

// La hoja (viewBox 24×24): punta arriba a la derecha, rabillo abajo a la
// izquierda, y su nervio central.
const HOJA = 'M5.2 18.8C4.4 11.2 9.6 4.6 19.6 4.2c.9 9.4-5.2 15.3-14.4 14.6z';
const NERVIO = 'M5.2 18.8 14.6 9.4';
const RABILLO = 'M5.2 18.8 3.2 20.8';
// La superficie del agua: dos crestas por hoja, el doble de ancho para
// poder correrla en bucle sin que se vea el corte.
const OLA = 'M0 2q3-2 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0V26H0z';
const PALOMITA = 'M8.4 12.6l2.4 2.4 5-5.4';
const CRUZ = 'M9.4 9.6l5.2 5.2m0-5.2-5.2 5.2';

const fmt = ds => (ds < 600 ? `${(ds / 10).toFixed(1)}s` : `${Math.floor(ds / 600)}m ${((ds % 600) / 10).toFixed(1)}s`);
const spoken = ds =>
  ds < 600
    ? `${(ds / 10).toFixed(1)} segundos`
    : `${Math.floor(ds / 600)} minutos ${((ds % 600) / 10).toFixed(1)} segundos`;

export default function LatticeLoader({
  label = 'Cargando',
  doneLabel = 'Listo en',
  errorLabel = 'Falló tras',
  soloGlifo = false,
  status = 'working',
  grid = 3,
  color = 'var(--ion-color-primary)',
  doneColor = 'var(--ion-color-success)',
  errorColor = 'var(--ion-color-danger)',
  cellSize = 6,
  gap = 2,
  fontSize = 14,
  idleOpacity = 0.15,
  showTimer: mostrarTiempo = true,
  elapsed,
  className = '',
  style
}) {
  const showTimer = mostrarTiempo && !soloGlifo;
  const n = grid === 4 ? 4 : 3;
  const recorte = `ll-hoja-${useId().replace(/:/g, '')}`;

  const timerRef = useRef(null);
  const dsRef = useRef(0);
  // La marca que se queda al volver a "trabajando" (para que no parpadee):
  // ajustada al pintar, sin refs.
  const [mark, setMark] = useState('done');
  if (status !== 'working' && status !== mark) setMark(status);
  const srRef = useRef(null);

  const paint = ds => {
    dsRef.current = ds;
    if (timerRef.current) timerRef.current.textContent = fmt(ds);
  };

  useLayoutEffect(() => {
    if (elapsed != null) {
      paint(Math.round(elapsed * 10));
      return undefined;
    }
    if (status !== 'working') return undefined;
    const startedAt = performance.now();
    paint(0);
    const id = setInterval(() => paint(Math.floor((performance.now() - startedAt) / 100)), 100);
    return () => clearInterval(id);
  }, [status, elapsed]);

  // El anuncio, escrito directo: depende del tiempo medido (una ref).
  useLayoutEffect(() => {
    const sr = srRef.current;
    if (!sr) return;
    sr.textContent = status === 'working'
      ? `${label || 'Cargando'}, en curso`
      : `${status === 'done' ? doneLabel : errorLabel}${showTimer ? ` ${spoken(dsRef.current)}` : ''}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, label]);

  return (
    <span
      role="status"
      className={`lattice-loader${className ? ` ${className}` : ''}`}
      data-status={status}
      style={{
        '--ll-n': n,
        '--ll-cell': `${cellSize}px`,
        '--ll-gap': `${gap}px`,
        '--ll-font': `${fontSize}px`,
        '--ll-color': color,
        '--ll-mark': status === 'error' ? errorColor : doneColor,
        '--ll-mark-tinta': status === 'error' ? 'var(--ion-color-danger-contrast)' : 'var(--ion-color-success-contrast)',
        '--ll-idle': idleOpacity,
        ...style
      }}
    >
      <svg className="lattice-loader__hoja" viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <clipPath id={recorte}>
            <path d={HOJA} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${recorte})`}>
          <rect className="lattice-loader__fondo" x="0" y="0" width="24" height="24" />
          <g className="lattice-loader__agua">
            <path className="lattice-loader__ola" d={OLA} />
          </g>
          <rect className="lattice-loader__lleno" x="0" y="0" width="24" height="24" />
        </g>
        <path className="lattice-loader__nervio" d={`${NERVIO}${RABILLO}`} />
        <path className="lattice-loader__borde" d={`${HOJA}${RABILLO}`} />
        <path
          className="lattice-loader__marca"
          d={mark === 'error' ? CRUZ : PALOMITA}
        />
      </svg>
      {!soloGlifo && <span className="lattice-loader__label" aria-hidden="true">
        <span className="lattice-loader__text" data-active={status === 'working' ? '' : undefined}>
          {label}
        </span>
        <span className="lattice-loader__text" data-active={status === 'done' ? '' : undefined}>
          {doneLabel}
        </span>
        <span className="lattice-loader__text" data-active={status === 'error' ? '' : undefined}>
          {errorLabel}
        </span>
      </span>}
      {showTimer ? (
        <span ref={timerRef} className="lattice-loader__timer" aria-hidden="true">
          0.0s
        </span>
      ) : null}
      <span ref={srRef} className="lattice-loader__sr" />
    </span>
  );
}
