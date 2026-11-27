import { SkeletonSweep, SkeletonSweepBlock as B } from '@/components/devl/skeleton-sweep'
import { cn } from '@/lib/utils'

/**
 * Esqueletos con la FORMA del contenido (barrido de devl, skeleton-sweep): cada uno dibuja la silueta
 * de su pantalla con las mismas rejillas y consultas de contenedor, para que al llegar los datos nada
 * salte. Hojita queda para las esperas sin forma conocida (el arranque, los avisos que llegan).
 */
const ancho = (i, base = 40, rango = 40) => `${base + ((i * 37) % rango)}%`
const marco = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'
const hoja = 'min-w-0 rounded-2xl border bg-card'

/** Una línea de título y otra de nota, como el encabezado de un marco o una tarjeta. */
const Cabecera = ({ extra, className }) => (
  <div className={cn('flex items-start justify-between gap-3', className)}>
    <div className="grid flex-1 gap-1.5"><B className="h-4 w-40 max-w-full" /><B className="h-3 w-56 max-w-full" /></div>
    {extra}
  </div>
)

/* ── Mis parcelas ── */

/** La tarjeta de parcela: croquis a la izquierda; dónde, nombre, cifra y camino a la derecha. */
const TarjetaParcela = () => (
  <div className="flex min-h-[130px] items-stretch gap-3.5 rounded-[18px] border bg-card p-3 pe-11">
    <B className="h-auto w-[92px] shrink-0 self-stretch rounded-xl" />
    <div className="grid min-w-0 flex-1 content-between gap-2 py-0.5">
      <div className="grid gap-1.5"><B className="h-3 w-2/5" /><B className="h-4 w-3/4" /><B className="h-3 w-3/5" /></div>
      <B className="h-5 w-1/3" />
      <B className="h-1.5 w-full" />
    </div>
  </div>
)

/**
 * Mis parcelas: la MISMA cabecera, el mismo aviso, la misma rejilla (6 tarjetas, el paginador, «Dónde están» y
 * «Lo que sigue») con las medidas de la pantalla real, para que al llegar las parcelas no salte nada.
 * `n`: cuántas tarjetas (6 por página; menos si ya se sabe que hay menos). `conAviso`: la cuenta de invitado
 * lleva su aviso arriba. `movil`: el selector «Lista | Dónde están». `paginas`: pinta el paginador.
 */
export function EsqueletoParcelas({ n = 6, conAviso = false, movil = false, paginas = true }) {
  return (
    <SkeletonSweep className="relative min-h-full" aria-label="Trayendo tus parcelas">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 @3xl:px-6">
        <B className="h-14 w-[189px] rounded-lg" />
        <B className="order-last h-9 basis-full rounded-full @3xl:order-none @3xl:h-8 @3xl:max-w-80 @3xl:flex-1 @3xl:basis-auto" />
        <B className="h-9 w-[308px] max-w-full rounded-full" />
      </div>
      <div className="p-3 @xl:p-4 @3xl:p-6">
        {conAviso && <B className="mb-3 h-48 rounded-2xl @3xl:h-[68px]" />}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @5xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
          {movil && <B className="order-first h-9 w-[194px] rounded-full" />}
          <div className="grid content-start gap-3">
            <ul className="grid grid-cols-1 content-start gap-3 @xl:grid-cols-2">
              {Array.from({ length: n }, (_, i) => <li key={i}><TarjetaParcela /></li>)}
            </ul>
            {paginas && <B className="mx-auto h-8 w-64 rounded-full" />}
          </div>
          <div className="hidden @5xl:grid @5xl:h-0 @5xl:min-h-full"><B className="h-full rounded-[18px]" /></div>
          <B className="order-first col-span-full h-[83px] rounded-[18px] @5xl:order-none @5xl:h-[88px]" />
        </div>
      </div>
    </SkeletonSweep>
  )
}

/** Eliminadas de Mis parcelas: tarjetas chicas con croquis, dos líneas y dos botones. */
export function EsqueletoPapelera({ n = 3 }) {
  return (
    <SkeletonSweep className="grid gap-3 p-3 @xl:grid-cols-2 @xl:p-4 @3xl:p-6 @4xl:grid-cols-3" aria-label="Abriendo Eliminadas">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3">
          <B className="size-14 shrink-0 rounded-xl" />
          <div className="grid flex-1 gap-1.5"><B className="h-3.5 w-3/4" /><B className="h-3 w-1/2" /></div>
          <div className="flex w-full gap-1.5"><B className="h-8 flex-1 rounded-lg" /><B className="h-8 flex-1 rounded-lg" /></div>
        </div>
      ))}
    </SkeletonSweep>
  )
}

/** Eliminados de Mi resumen: renglones con nombre, fecha y dos botones. */
export function EsqueletoEliminados({ n = 3 }) {
  return (
    <SkeletonSweep className="divide-y" aria-label="Abriendo Eliminados">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
          <div className="grid min-w-0 flex-1 gap-1.5"><B className="h-3.5 w-2/5" /><B className="h-3 w-24" /></div>
          <div className="flex gap-1.5 max-sm:w-full"><B className="h-8 w-24 rounded-lg max-sm:flex-1" /><B className="h-8 w-36 rounded-lg max-sm:flex-1" /></div>
        </div>
      ))}
    </SkeletonSweep>
  )
}

/* ── Mi resumen ── */

const MarcoResumen = ({ children }) => <section className="@container min-w-0 rounded-2xl border bg-card p-4 @xl:p-5"><Cabecera className="mb-4" extra={<B className="h-8 w-24 rounded-lg" />} />{children}</section>

export function EsqueletoResumen() {
  return (
    <SkeletonSweep className="grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6" aria-label="Juntando tu resumen">
      <section className="overflow-hidden rounded-2xl border bg-card">
        <div className="relative grid min-h-[200px] gap-5 p-5 @3xl:min-h-[220px] @3xl:grid-cols-[minmax(0,1fr)_auto] @3xl:items-end @3xl:p-7">
          <div className="grid content-end gap-2.5"><B className="h-3.5 w-40" /><B className="h-9 w-56 max-w-full rounded-lg" /><B className="h-4 w-full max-w-lg" /></div>
          <div className="flex flex-wrap items-center gap-2"><B className="h-11 w-52 rounded-full" /><B className="h-10 w-36 rounded-lg" /></div>
        </div>
        <div className="border-t px-3 py-2.5 @3xl:px-5"><B className="h-8 w-72 max-w-full rounded-full" /></div>
      </section>
      <MarcoResumen>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-2">
          <div className="grid content-start gap-2">
            <B className="h-4 w-28" />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                <B className="size-2.5 rounded-full" />
                <div className="grid flex-1 gap-1.5"><B className="h-3.5 w-1/2" /><B className="h-3 w-3/4" /></div>
              </div>
            ))}
          </div>
          <B className="min-h-48 rounded-xl" />
        </div>
      </MarcoResumen>
      <MarcoResumen>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <B className="h-28 rounded-xl" />
          <B className="h-28 rounded-xl" />
        </div>
      </MarcoResumen>
    </SkeletonSweep>
  )
}

/* ── Perfil ── */

/** Las sesiones abiertas: icono redondo, dispositivo con su detalle y el botón. */
export function EsqueletoSesiones({ n = 3 }) {
  return (
    <SkeletonSweep className="-mx-1 grid gap-0.5" aria-label="Trayendo tus sesiones">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-1 py-2.5">
          <B className="size-9 shrink-0 rounded-full" />
          <div className="grid min-w-0 flex-1 gap-1.5"><B className="h-3.5" style={{ width: ancho(i, 35, 30) }} /><B className="h-3 w-2/5" /></div>
          <B className="h-8 w-16 rounded-lg" />
        </div>
      ))}
    </SkeletonSweep>
  )
}

/* ── Administración ── */

export function EsqueletoOperacion() {
  return (
    <SkeletonSweep className={cn(marco, '@4xl:grid-cols-12')} aria-label="Contando parcelas y propuestas">
      <B className="h-40 rounded-2xl @4xl:col-span-4" />
      <div className="@container grid h-full grid-cols-1 overflow-hidden rounded-2xl border bg-card @4xl:col-span-8">
        <div className="grid auto-rows-fr grid-cols-1 @[20rem]:grid-cols-2 @3xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="grid content-start gap-2 p-4 shadow-[inset_-1px_-1px_0_var(--border)] @3xl:p-5"><B className="h-3 w-20" /><B className="h-7 w-24" /><B className="h-3 w-3/4" /></div>
          ))}
        </div>
      </div>
      <B className="h-[430px] rounded-2xl @4xl:col-span-8" />
      <div className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:col-span-4 @4xl:grid-cols-1">
        <B className="h-[200px] rounded-2xl" /><B className="h-[200px] rounded-2xl" />
      </div>
    </SkeletonSweep>
  )
}

const Persona = ({ i }) => (
  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-2.5 @2xl:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto]">
    <B className="size-9 rounded-full" />
    <div className="grid gap-1.5"><B className="h-3.5" style={{ width: ancho(i, 40, 30) }} /><B className="h-3 w-2/3" /></div>
    <div className="hidden gap-1.5 @2xl:grid"><B className="h-3.5 w-20" /><B className="h-3 w-24" /></div>
    <B className="hidden h-3 w-16 @2xl:block" />
    <B className="h-5 w-9 rounded-full" />
  </div>
)

export function EsqueletoUsuarios({ movil }) {
  return (
    <SkeletonSweep className={cn(marco, '@4xl:grid-cols-12')} aria-label="Cargando las cuentas">
      {movil && <B className="h-9 w-full rounded-full" />}
      <section className={cn(hoja, 'p-4 @xl:p-5 @4xl:col-span-4 @4xl:self-start', movil && 'hidden')}>
        <Cabecera className="mb-4" />
        <div className="grid gap-5">
          {[4, 5, 3, 5].map((n, g) => (
            <div key={g} className="grid gap-2.5"><B className="h-3.5 w-16" />{Array.from({ length: n }, (_, i) => <div key={i} className="flex items-center gap-2.5"><B className="size-4 rounded" /><B className="h-3.5" style={{ width: ancho(i + g, 35, 35) }} /></div>)}</div>
          ))}
        </div>
      </section>
      <div className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:col-span-8">
        {!movil && <>
          <section className={cn(hoja, 'p-4 @xl:p-5')}>
            <Cabecera className="mb-4" />
            <div className="flex items-center gap-4"><B className="size-[116px] shrink-0 rounded-full" /><div className="grid flex-1 gap-2.5">{[0, 1, 2, 3].map((i) => <B key={i} className="h-3.5" style={{ width: ancho(i, 50, 40) }} />)}</div></div>
          </section>
          <section className={cn(hoja, 'p-4 @xl:p-5')}>
            <Cabecera className="mb-4" />
            <div className="grid gap-2">{[100, 82, 64, 40, 22].map((w) => <B key={w} className="h-6 rounded-md" style={{ width: `${w}%` }} />)}</div>
          </section>
        </>}
        <section className={cn(hoja, 'p-4 @xl:col-span-2 @xl:p-5')}>
          <Cabecera className="mb-3" extra={<B className="h-8 w-44 rounded-full" />} />
          <div className="-mx-2 divide-y">{Array.from({ length: 6 }, (_, i) => <Persona key={i} i={i} />)}</div>
        </section>
      </div>
    </SkeletonSweep>
  )
}

/** Las filas de una tabla de catálogo (casilla, producto con su detalle, estado, tiendas, precio). */
function FilasTabla({ filas = 6, casilla = true }) {
  return (
    <div className="p-3">
      <div className="overflow-hidden rounded-xl border">
        {Array.from({ length: filas }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b px-3 py-3 last:border-b-0">
            {casilla && <B className="size-4 shrink-0 rounded" />}
            <div className="grid min-w-0 flex-[2] gap-1.5"><B className="h-3.5" style={{ width: ancho(i, 40, 35) }} /><B className="h-3 w-3/5" /></div>
            <B className="h-5 w-20 max-md:hidden" />
            <B className="h-4 w-8 max-sm:hidden" />
            <B className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  )
}
export const EsqueletoTabla = (props) => <SkeletonSweep aria-label="Abriendo la lista"><FilasTabla {...props} /></SkeletonSweep>

/** Un marco de la administración (encabezado con título y nota) con su contenido de silueta. */
export function EsqueletoMarco({ children, barra = false, className }) {
  return (
    <SkeletonSweep className={cn('@container min-w-0 overflow-hidden rounded-2xl border bg-card', className)} aria-label="Abriendo la sección">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3"><div className="grid gap-1.5"><B className="h-4 w-44" /><B className="h-3 w-64 max-w-full" /></div><B className="h-8 w-36 rounded-lg" /></div>
      {barra && <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2"><B className="h-8 w-64 max-w-full rounded-full" /><B className="h-8 w-40 min-w-40 flex-1 rounded-lg @2xl:max-w-72" /><B className="ms-auto h-8 w-28 rounded-lg" /></div>}
      {children}
    </SkeletonSweep>
  )
}

const marcoAdmin = 'grid gap-3 p-3 @xl:gap-4 @xl:p-4 @3xl:p-6'

/** Catálogo: el marco con sus tipos de equipo, el filtro y la tabla. */
export function EsqueletoCatalogo() {
  return (
    <div className={marcoAdmin}>
      <EsqueletoMarco barra><div className="border-b px-3 py-2"><B className="h-8 w-80 max-w-full rounded-full" /></div><FilasTabla filas={8} /></EsqueletoMarco>
    </div>
  )
}

/** Cultivos y Kc, métodos de riego, parámetros: marco con su gráfica o su tabla. */
export function EsqueletoAgronomia({ tipo = 'tabla' }) {
  if (tipo === 'cultivos') {
    return (
      <>
        <EsqueletoMarco><div className="grid gap-4 p-4 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"><div className="grid gap-3"><B className="h-64 rounded-xl" /><div className="grid grid-cols-3 gap-3"><B className="h-16 rounded-xl" /><B className="h-16 rounded-xl" /><B className="h-16 rounded-xl" /></div></div><B className="h-64 rounded-xl" /></div></EsqueletoMarco>
        <EsqueletoMarco barra><FilasTabla filas={6} /></EsqueletoMarco>
      </>
    )
  }
  if (tipo === 'parametros') {
    return (
      <SkeletonSweep className="grid gap-3" aria-label="Abriendo los parámetros">
        <div className="grid gap-3 @3xl:grid-cols-2"><B className="h-24 rounded-2xl" /><B className="h-24 rounded-2xl" /></div>
        <div className="grid gap-3 @4xl:grid-cols-12 @4xl:items-start">
          <section className={cn(hoja, 'grid gap-3 p-4 @4xl:col-span-6')}>
            {Array.from({ length: 9 }, (_, i) => <div key={i} className="flex items-center gap-3"><B className="h-3.5 flex-1" style={{ maxWidth: ancho(i, 35, 40) }} /><B className="ms-auto h-3.5 w-16" /><B className="h-3.5 w-16" /></div>)}
          </section>
          <B className="hidden h-[26rem] rounded-2xl @4xl:col-span-6 @4xl:block" />
        </div>
      </SkeletonSweep>
    )
  }
  return <EsqueletoMarco barra><FilasTabla filas={6} /></EsqueletoMarco>
}

/** Candidatos: buscar en tiendas, la cifra con sus filtros, y la lista junto a la ficha del elegido. */
export function EsqueletoCandidatos() {
  const fila = (i) => (
    <div key={i} className="flex items-start gap-3 px-4 py-3.5">
      <B className="mt-0.5 size-4 shrink-0 rounded" />
      <div className="grid flex-1 gap-2"><B className="h-4" style={{ width: ancho(i, 50, 35) }} /><B className="h-3 w-20" /><div className="flex gap-1.5"><B className="h-5 w-24 rounded-md" /><B className="h-5 w-16 rounded-md" /></div></div>
      <B className="h-3.5 w-16" />
    </div>
  )
  return (
    <SkeletonSweep className={marco} aria-label="Abriendo los candidatos">
      <section className={cn(hoja, 'grid gap-4 p-4 @xl:p-5')}>
        <Cabecera />
        <div className="flex flex-wrap items-center gap-3"><B className="h-12 w-full max-w-[44rem] rounded-2xl" /><B className="h-12 w-full rounded-full @3xl:w-72" /></div>
      </section>
      <section className={cn(hoja, 'flex flex-wrap items-center justify-between gap-4 p-4 @xl:p-5')}>
        <div className="grid gap-2"><B className="h-10 w-24 rounded-lg" /><B className="h-4 w-44" /><B className="h-3 w-32" /></div>
        <div className="grid justify-items-end gap-3"><B className="h-12 w-[min(100%,44rem)] rounded-2xl" /><div className="flex gap-6"><B className="h-6 w-44 rounded-full" /><B className="h-6 w-48 rounded-full" /></div></div>
      </section>
      <div className="grid gap-3 @4xl:grid-cols-[minmax(0,0.75fr)_minmax(0,1fr)] @xl:gap-4">
        <section className={cn(hoja, 'divide-y overflow-hidden')}>
          <div className="flex items-center justify-between px-4 py-3.5"><B className="h-4 w-28" /><B className="h-3 w-20" /></div>
          {Array.from({ length: 4 }, (_, i) => fila(i))}
        </section>
        <section className={cn(hoja, 'hidden gap-3 p-5 @4xl:grid @4xl:content-start')}>
          <B className="h-3 w-48" /><B className="h-6 w-3/4" /><B className="h-9 w-40 rounded-lg" /><B className="h-3 w-2/3" />
          <div className="flex gap-2"><B className="h-7 w-36 rounded-full" /><B className="h-7 w-44 rounded-full" /><B className="h-7 w-32 rounded-full" /></div>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-2"><B className="h-12 rounded-xl" /><B className="h-12 rounded-xl" /></div>
        </section>
      </div>
    </SkeletonSweep>
  )
}

/** Auditoría: a la izquierda los ámbitos y «Ir a»; a la derecha la bitácora (igual que los esqueletos de la propia sección). */
export function EsqueletoAuditoria() {
  return (
    <SkeletonSweep className={cn(marco, '@4xl:grid-cols-[minmax(300px,1fr)_minmax(0,1.75fr)] @4xl:items-start')} aria-label="Abriendo la auditoría">
      <div className="grid gap-3">
        <section className={cn(hoja, 'divide-y overflow-hidden')}>
          <div className="flex h-11 items-center px-3"><B className="h-4 w-24" /></div>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-3"><B className="size-2 rounded-full" /><div className="grid flex-1 gap-1.5"><B className="h-3.5 w-24" /><B className="h-3 w-36" /></div><B className="h-5 w-20" /><B className="h-4 w-6" /></div>
          ))}
        </section>
        <section className={cn(hoja, 'grid gap-3 p-4')}><B className="h-4 w-12" /><div className="flex flex-wrap gap-2"><B className="h-9 w-44 rounded-full" /><B className="h-9 w-32 rounded-full" /><B className="h-9 w-28 rounded-full" /><B className="h-9 w-48 rounded-full" /></div></section>
      </div>
      <section className={cn(hoja, 'hidden min-h-80 flex-col gap-3 p-4 @4xl:flex')}>
        <B className="h-3.5 w-40 self-center" />
        <div className="flex gap-2">{[0, 1, 2].map((k) => <B key={k} className="h-8 w-24 rounded-full" />)}<B className="h-8 flex-1 rounded-lg" /></div>
        {Array.from({ length: 16 }, (_, i) => <B key={i} className="h-3" style={{ width: `${52 + ((i * 37) % 44)}%` }} />)}
      </section>
    </SkeletonSweep>
  )
}

/** Mientras baja el código de una pestaña de administración: la silueta de esa pestaña. */
export function EsqueletoAdmin({ tab, movil }) {
  if (tab === 'operacion') return <EsqueletoOperacion />
  if (tab === 'usuarios') return <EsqueletoUsuarios movil={movil} />
  if (tab === 'catalogo') return <EsqueletoCatalogo />
  if (tab === 'candidatos') return <EsqueletoCandidatos />
  if (tab === 'auditoria') return <EsqueletoAuditoria />
  if (tab === 'agronomia') return <div className={marcoAdmin}><SkeletonSweep aria-label="Abriendo la agronomía"><B className="h-8 w-96 max-w-full rounded-full" /></SkeletonSweep><EsqueletoAgronomia tipo="parametros" /></div>
  return <SkeletonSweep className={marcoAdmin} aria-label="Abriendo la sección"><B className="h-[min(60vh,32rem)] rounded-2xl" /></SkeletonSweep>
}
