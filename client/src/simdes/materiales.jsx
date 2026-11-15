import { useId } from 'react'

/**
 * Los materiales de los dibujos de SIMDES, los mismos de Hojita y de la milpa de la entrada:
 * cada cosa con su degradado de tres tonos (claro del lado de la luz, su color, hondo en la
 * sombra), un brillo blanco translúcido y su sombra suave en el suelo. Sin colores planos.
 *
 *   const m = useMateriales()
 *   <svg><m.Defs />…<rect fill={m.url('metal')} /></svg>
 */
const MEZCLA = {
  hoja: ['var(--color-lime-300)', 'var(--color-green-500)', 'var(--color-green-700)'],
  cuerpo: ['color-mix(in oklab, var(--primary) 55%, white)', 'var(--primary)', 'color-mix(in oklab, var(--primary) 62%, black)'],
  motor: ['color-mix(in oklab, var(--primary) 60%, black)', 'color-mix(in oklab, var(--primary) 45%, black)', 'color-mix(in oklab, var(--primary) 30%, black)'],
  metal: ['color-mix(in oklab, var(--foreground) 18%, var(--background))', 'color-mix(in oklab, var(--foreground) 42%, var(--background))', 'color-mix(in oklab, var(--foreground) 62%, var(--background))'],
  panel: ['color-mix(in oklab, var(--agua) 45%, white)', 'var(--agua)', 'color-mix(in oklab, var(--agua) 60%, black)'],
  oro: ['var(--color-amber-200)', 'var(--oro)', 'var(--color-amber-700)'],
  caja: ['var(--card)', 'color-mix(in oklab, var(--foreground) 6%, var(--card))', 'color-mix(in oklab, var(--foreground) 16%, var(--card))'],
}

export function useMateriales() {
  const uid = useId().replace(/:/g, '')
  const id = (k) => `${k}-${uid}`
  const url = (k) => `url(#${id(k)})`
  function Defs() {
    return (
      <defs>
        {Object.entries(MEZCLA).map(([k, [a, b, c]]) => (
          <linearGradient key={k} id={id(k)} x1="0.15" x2="0.85" y1="0" y2="1">
            <stop offset="0" stopColor={a} /><stop offset="0.55" stopColor={b} /><stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
        {/* El metal de los tubos: redondo, brilla al centro */}
        <linearGradient id={id('tubo')} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={MEZCLA.metal[2]} /><stop offset="0.45" stopColor={MEZCLA.metal[0]} /><stop offset="1" stopColor={MEZCLA.metal[2]} />
        </linearGradient>
        <linearGradient id={id('tuboH')} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={MEZCLA.metal[2]} /><stop offset="0.45" stopColor={MEZCLA.metal[0]} /><stop offset="1" stopColor={MEZCLA.metal[2]} />
        </linearGradient>
        <linearGradient id={id('cielo')} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="color-mix(in srgb, var(--agua) 26%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--agua) 6%, var(--background))" />
        </linearGradient>
        <linearGradient id={id('suelo')} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="color-mix(in srgb, var(--tierra) 26%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--tierra) 52%, var(--background))" />
        </linearGradient>
        <linearGradient id={id('agua')} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="color-mix(in srgb, var(--agua) 28%, var(--background))" /><stop offset="1" stopColor="color-mix(in srgb, var(--agua) 62%, var(--background))" />
        </linearGradient>
        <radialGradient id={id('sol')} cx="0.38" cy="0.32" r="0.75">
          <stop offset="0" stopColor="var(--color-amber-100)" /><stop offset="0.45" stopColor="var(--oro)" /><stop offset="1" stopColor="var(--color-amber-600)" />
        </radialGradient>
        <radialGradient id={id('halo')}>
          <stop offset="0" stopColor="var(--oro)" stopOpacity="0.3" /><stop offset="1" stopColor="var(--oro)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('sombra')}>
          <stop offset="0" stopColor="var(--foreground)" stopOpacity="0.22" /><stop offset="1" stopColor="var(--foreground)" stopOpacity="0" />
        </radialGradient>
      </defs>
    )
  }
  return { Defs, url, id }
}

/** El brillo de devl sobre una forma redonda: una franja blanca del lado de la luz. */
export function Brillo({ x, y, w, h, r = 4 }) {
  return <rect x={x + w * 0.16} y={y + h * 0.08} width={Math.max(1.5, w * 0.16)} height={h * 0.62} rx={Math.min(r, w * 0.08)} fill="white" fillOpacity="0.28" />
}

/** La sombra suave bajo un objeto. */
export function Sombra({ m, cx, cy, rx, ry = 3 }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={m.url('sombra')} />
}
