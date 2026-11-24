/**
 * El filtro «goo» de devl, UNA vez para toda la app (antes cada pieza líquida definía el suyo): desenfoque,
 * corte de alfa y la forma original ENCIMA (atop), así las piezas conservan su orilla nítida y solo lo que
 * las une es «agua». Se monta en main.jsx; quien lo use pone `style={{ filter: goo.suave }}`.
 *
 *   suave     el área filtrada sobra por todos lados: píldoras y pestañas que se deslizan
 *   fino      el de los pasos (step-flow): menos desenfoque y un corte más suave, para trazos delgados
 *   punto     puntos de 4 px (el activo del Dock): desenfoque mínimo; con más, un punto chico desaparece
 *
 * Sin GPU (html.sin-gpu) index.css apaga todo `filter: url(...)`.
 */
export const goo = { suave: 'url(#goo-suave)', fino: 'url(#goo-fino)', punto: 'url(#goo-punto)' }

const Cuerpo = ({ sigma = 5, corte = '20 -8', operador = 'atop' }) => (
  <>
    <feGaussianBlur in="SourceGraphic" result="desenfoque" stdDeviation={sigma} />
    <feColorMatrix in="desenfoque" result="goo" values={`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${corte}`} />
    <feComposite in="SourceGraphic" in2="goo" operator={operador} />
  </>
)

export function GooDefs() {
  return (
    <svg aria-hidden className="pointer-events-none absolute size-0">
      <filter colorInterpolationFilters="sRGB" height="200%" id="goo-suave" width="140%" x="-20%" y="-50%"><Cuerpo /></filter>
      <filter colorInterpolationFilters="sRGB" height="300%" id="goo-fino" width="120%" x="-10%" y="-100%"><Cuerpo corte="18 -7" sigma={3} /></filter>
      <filter colorInterpolationFilters="sRGB" height="300%" id="goo-punto" width="100%" x="0" y="-100%"><Cuerpo corte="30 -11" sigma={1.9} /></filter>
    </svg>
  )
}
