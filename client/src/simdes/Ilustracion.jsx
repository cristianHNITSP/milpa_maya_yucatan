import { useEffect, useState } from 'react'
import { Maximize2Icon, RotateCcwIcon } from 'lucide-react'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { conPaleta, traerIlustracion } from '@/lib/ilustraciones'
import { usePreferencias } from '@/lib/preferencias'
import { cn } from '@/lib/utils'
import { Hoja } from '@/simdes/Ficha'

// Las escenas traen su propio papel (un recuadro claro con sus orillas redondas); las gráficas no,
// así que van sobre una hoja blanca: el dibujo es para papel y en oscuro su tinta no se leería.
const ESCENAS = new Set(['sistema', 'riego', 'plano', 'croquis'])
const nombreDe = (ruta) => ruta.split('?')[0].split('/').pop()

/**
 * Una ilustración del PDF de propuesta, en la pantalla (ver lib/ilustraciones.js). Mientras llega, un
 * esqueleto con su misma forma (`proporcion` = ancho entre alto); si falla, lo dice y deja reintentar.
 * Tocarla la abre en grande: en el teléfono a doble tamaño y se recorre de lado, que es como se leen
 * sus rótulos (están medidos para una hoja carta). `ampliable={false}` donde una hoja no puede abrirse
 * encima (el globo de una guía, que tapa todo lo demás).
 */
export function Ilustracion({ ruta, alt, titulo, nota, proporcion = 3, ampliable = true, className }) {
  const [prefs] = usePreferencias()
  const url = conPaleta(ruta, prefs.paleta)
  const [estado, setEstado] = useState({ url: null, src: null, error: null })
  const [vuelta, setVuelta] = useState(0)
  const [grande, setGrande] = useState(false)
  useEffect(() => {
    let vivo = true
    traerIlustracion(url).then((src) => vivo && setEstado({ url, src, error: null }), (error) => vivo && setEstado({ url, src: null, error }))
    return () => { vivo = false }
  }, [url, vuelta])
  // Lo de otra URL (otra zona, otra paleta) no se enseña: el esqueleto hasta que llegue la nueva.
  const { src, error } = estado.url === url ? estado : { src: null, error: null }
  const papel = !ESCENAS.has(nombreDe(ruta))
  const marco = cn('block w-full overflow-hidden rounded-xl dark:brightness-[0.92]', papel && 'bg-white p-2 ring-1 ring-foreground/10 @xl:p-3')

  return (
    <figure className={cn('@container min-w-0', className)}>
      {src ? (<>
        {/* Ancha (computadora, tableta), sus rótulos ya se leen: va tal cual. Angosta, se toca para verla en grande. */}
        <span className={cn(marco, ampliable && 'hidden @min-[40rem]:block')}><img src={src} alt={alt} draggable={false} className="block h-auto w-full" /></span>
        {ampliable && <button type="button" onClick={() => setGrande(true)} aria-label={`${alt}. Verla en grande`}
          className="group grid w-full gap-1.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 @min-[40rem]:hidden">
          <span className={cn(marco, 'transition-transform group-active:scale-[0.99]')}><img src={src} alt="" draggable={false} className="block h-auto w-full select-none" /></span>
          {/* Abajo y no encima: sobre el dibujo tapaba rótulos (el agua de junio, en «El agua del día»). */}
          <span aria-hidden className="ms-auto inline-flex items-center gap-1.5 text-muted-foreground text-xs group-hover:text-foreground [&_svg]:size-3.5">
            <Maximize2Icon />Verla en grande
          </span>
        </button>}
      </>) : error ? (
        <div role="status" className="grid place-items-center gap-2 rounded-xl border border-dashed p-4 text-center text-muted-foreground text-sm" style={{ aspectRatio: proporcion }}>
          <p>{error.status === 404 ? 'Este cálculo no trae los datos para este dibujo.' : 'No se pudo traer el dibujo.'}</p>
          {error.status !== 404 && (
            <button type="button" onClick={() => setVuelta((n) => n + 1)} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-foreground hover:bg-accent [&_svg]:size-3.5">
              <RotateCcwIcon />Intentar de nuevo
            </button>
          )}
        </div>
      ) : (
        <SkeletonSweep aria-label={`Dibujando: ${alt}`}>
          <SkeletonSweepBlock className="h-auto w-full rounded-xl" style={{ aspectRatio: proporcion }} />
        </SkeletonSweep>
      )}
      {src && ampliable && (
        <Hoja ajustada abierta={grande} onCerrar={() => setGrande(false)} titulo={titulo ?? alt} nota={nota ?? <span className="sm:hidden">Deslízalo de lado para recorrerlo.</span>}>
          <div className="-mx-5 overflow-x-auto overscroll-x-contain px-5 pb-2">
            {/* Las anchas (3:1 y más) a 56rem; las casi cuadradas (croquis, plano) no necesitan tanto y se verían enormes. */}
            <div className={cn(marco, 'sm:w-full', proporcion >= 2.5 ? 'w-[max(100%,56rem)]' : 'w-[max(100%,34rem)]')}><img src={src} alt={alt} draggable={false} className="block h-auto w-full" /></div>
          </div>
        </Hoja>
      )}
    </figure>
  )
}
