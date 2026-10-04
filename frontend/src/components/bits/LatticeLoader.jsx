/**
 * Cargando: el LOGO de SIMDES llenándose. El mismo dibujo que la pestaña del
 * navegador (public/favicon.svg): la hoja de Ionicons `leaf-outline` sobre un
 * círculo verde milpa. Vacío, el círculo es un tinte tenue con la hoja en
 * verde; el verde sube con una ola y, por donde va pasando, aparece el logo
 * —hoja blanca sobre verde—. Al terminar, el círculo se llena del color de
 * la marca de resultado con una palomita (listo) o una cruz (falló).
 *
 * Pedido: "globalmente los loadings son el icono de la aplicación, pero el
 * icono es esa imagen SVG que está en la pestaña: pon ese icono llenándose".
 * Antes era una hoja suelta (y antes, la rejilla de puntos de React Bits,
 * LatticeLoader, de donde viene el nombre). Se queda la interfaz y el tamaño
 * (`grid`, `cellSize`, `gap`), así que los ~20 sitios que la usan cambian sin
 * tocarlos. Dentro de un botón el círculo va en `currentColor` y la hoja en
 * el fondo del botón (LatticeLoader.css). Con reducir movimiento o gama baja
 * el verde no sube: el logo respira a medio llenar.
 */
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { animacionesActivas } from '../../utils/movimiento';
import './LatticeLoader.css';

// En el viewBox 48×48 del favicon. La hoja es el path de Ionicons (512)
// llevado al círculo con la misma transformación que public/favicon.svg.
const HOJA_TRANSFORM = 'translate(9,9) scale(0.05859)';
const HOJA_A = 'M321.89 171.42C233 114 141 155.22 56 65.22c-19.8-21-8.3 235.5 98.1 332.7 77.79 71 197.9 63.08 238.4-5.92s18.28-163.17-70.61-220.58';
const HOJA_B = 'M173 253c86 81 175 129 292 147';
// La superficie del agua: ocho crestas de 12 en 96 de ancho, para correrla
// en bucle (una longitud de onda, 24) sin que se vea el corte.
const OLA = 'M0 4q6-4 12 0t12 0 12 0 12 0 12 0 12 0 12 0 12 0V60H0z';
const PALOMITA = 'M15.5 24.8l5.6 5.6 11.4-12.2';
const CRUZ = 'M18 18l12 12m0-12-12 12';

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
  color = 'var(--ion-color-milpa)',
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
  const animar = status === 'working' && animacionesActivas();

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
      <svg className="lattice-loader__hoja" viewBox="0 0 48 48" aria-hidden="true">
        <defs>
          {/* El nivel y la ola, con SMIL y no con CSS: WebKit (Safari de
              iOS) no repinta bien una animación CSS DENTRO de un clipPath.
              Sin animación (reducir movimiento, gama baja) o al terminar,
              el agua se queda a medio llenar. */}
          <clipPath id={recorte}>
            {/* Un clipPath solo admite formas (un <g> se ignora): las dos
                animaciones van en la ola, la subida y, SUMADO, el vaivén. */}
            <path d={OLA} transform="translate(0 22)">
              {animar && (
                <animateTransform attributeName="transform" type="translate" dur="1.8s" repeatCount="indefinite"
                  values="0 50;0 -6;0 -6;0 50" keyTimes="0;0.74;0.9;1" calcMode="spline"
                  keySplines="0.45 0 0.35 1;0 0 1 1;0 0 1 1" />
              )}
              {animar && (
                <animateTransform attributeName="transform" type="translate" additive="sum" dur="0.9s" repeatCount="indefinite" values="0 0;-24 0" />
              )}
            </path>
          </clipPath>
        </defs>
        {/* Vacío: el círculo tenue y la hoja en verde. */}
        <circle className="lattice-loader__fondo" cx="24" cy="24" r="23" />
        <g className="lattice-loader__hoja-vacia" transform={HOJA_TRANSFORM}>
          <path d={HOJA_A} /><path d={HOJA_B} />
        </g>
        {/* Lleno (hasta donde llega el agua): el logo. */}
        <g clipPath={`url(#${recorte})`} className="lattice-loader__logo">
          {/* Lleno, se desvanece y vuelve a empezar desde abajo. */}
          {animar && (
            <animate attributeName="opacity" dur="1.8s" repeatCount="indefinite"
              values="1;1;0;0" keyTimes="0;0.86;0.98;1" />
          )}
          <circle className="lattice-loader__lleno-agua" cx="24" cy="24" r="24" />
          <g className="lattice-loader__hoja-llena" transform={HOJA_TRANSFORM}>
            <path d={HOJA_A} /><path d={HOJA_B} />
          </g>
        </g>
        {/* Al terminar: lleno del color del resultado, con su marca. */}
        <circle className="lattice-loader__lleno" cx="24" cy="24" r="24" />
        <path className="lattice-loader__marca" d={mark === 'error' ? CRUZ : PALOMITA} />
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
