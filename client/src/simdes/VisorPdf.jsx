import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AwardIcon, CheckIcon, BookOpenIcon, DownloadIcon, ExternalLinkIcon, FileTextIcon, ScanIcon, SplineIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { DripTabs } from '@/components/devl/drip-tabs'
import { LiquidProgress } from '@/components/devl/liquid-progress'
import { SkeletonSweep, SkeletonSweepBlock } from '@/components/devl/skeleton-sweep'
import { apiFetch } from '@/lib/apiCliente'
import { ENTORNO } from '@/lib/entorno'
import { Fallo } from './Fallo'
import { Hoja, PieDeHoja } from './Ficha'
import { soportaPdfjs } from './polyfillPdf.js'

/**
 * Los documentos de un candidato (ficha técnica, manual, curva, certificado…), DENTRO de la app (sin descargarlos).
 *
 * Por qué pdf.js y no un iframe: la app manda `X-Frame-Options: DENY` (no se relaja) y el iPhone solo enseña la
 * primera página de un PDF en iframe. Se pide con fetch (cookies de la sesión) para ver el avance, y se le pasa a
 * pdf.js como bytes. Se usa el build LEGACY (el moderno pide iOS 17+) y se importa solo al abrir el visor.
 * Fuente: https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions#faq-support
 *
 * Memoria (el iPhone mata lienzos por RAM): solo se dibujan las páginas cerca de la vista, con devicePixelRatio
 * topado a 2 y un tope de píxeles por lienzo; las lejanas sueltan su lienzo (ancho y alto a 0).
 */
const ESPERA_MAX_MS = 20_000 // silencio entre trozos; no la duración total (una ficha grande en red lenta sí termina)
const MAX_PIXELES = 8_000_000
const HUECO = 12
const ZOOM_MIN = 0.5, ZOOM_MAX = 4, PASO = 1.25
const kb = (n) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** Los bytes del documento (`ruta`: su dirección en la API), con el avance (0 a 1, o null si el servidor no dijo el tamaño). */
async function traerFicha(ruta, { alAvanzar, senal }) {
  const control = new AbortController()
  let sinRespuesta = false
  const parar = () => control.abort()
  senal.addEventListener('abort', parar)
  let reloj
  const armar = () => { clearTimeout(reloj); reloj = setTimeout(() => { sinRespuesta = true; control.abort() }, ESPERA_MAX_MS) }
  try {
    armar()
    const url = `${ENTORNO.API_BASE}${ruta}`
    const pedir = () => fetch(url, { credentials: 'include', signal: control.signal })
    let res = await pedir()
    // Sesión vencida: apiFetch sabe renovarla (y avisar si ya no hay sesión); se repite una sola vez.
    if (res.status === 401) { await apiFetch('/api/auth/me').catch(() => {}); res = await pedir() }
    if (!res.ok) {
      const d = await res.json().catch(() => null)
      const e = new Error(d?.error || `Error ${res.status}`)
      e.status = res.status; e.data = d
      throw e
    }
    const total = Number(res.headers.get('Content-Length')) || 0
    const lector = res.body?.getReader()
    if (!lector) { const b = new Uint8Array(await res.arrayBuffer()); alAvanzar(1, b.length, b.length); return b }
    const trozos = []
    let recibido = 0
    for (;;) {
      const { done, value } = await lector.read()
      if (done) break
      armar()
      trozos.push(value); recibido += value.length
      // Con gzip el tamaño dicho es el comprimido: si se pasa, ya no se puede saber el porcentaje.
      alAvanzar(total && recibido <= total ? recibido / total : null, recibido, total)
    }
    const bytes = new Uint8Array(recibido)
    let en = 0
    for (const t of trozos) { bytes.set(t, en); en += t.length }
    alAvanzar(1, recibido, total || recibido)
    return bytes
  } catch (e) {
    if (sinRespuesta) { const err = new Error('El servidor no respondió a tiempo. Revisa tu conexión e inténtalo de nuevo.'); err.sinRespuesta = true; throw err }
    throw e
  } finally { clearTimeout(reloj); senal.removeEventListener('abort', parar) }
}

/** El primer ancestro que se desplaza en vertical (la hoja): es la raíz del IntersectionObserver. */
const desplazable = (el) => { for (let n = el?.parentElement; n; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n; return null }

/** Una página: su hueco con el tamaño real (esqueleto) y, si está cerca de la vista, su lienzo. */
const Pagina = memo(function Pagina({ n, doc, base, ancho, observar, alFallar }) {
  const caja = useRef(null), lienzo = useRef(null), pintada = useRef(false)
  const [cerca, setCerca] = useState(n <= 2)
  const [vista, setVista] = useState(false)
  const alto = Math.round(ancho * base.h / base.w)

  useEffect(() => observar(caja.current, setCerca), [observar])
  // Al desmontar el lienzo se suelta ya: el iPhone no espera al recolector de basura.
  useEffect(() => () => { const c = lienzo.current; if (c) { c.width = 0; c.height = 0 } }, [])
  useEffect(() => {
    const cv = lienzo.current
    if (!cerca) { cv.width = 0; cv.height = 0; pintada.current = false; setVista(false); return undefined }
    let vivo = true, tarea = null
    // Al cambiar el zoom se espera un momento (el lienzo viejo, estirado, tapa mientras tanto).
    const t = setTimeout(async () => {
      const fuera = document.createElement('canvas')
      try {
        const page = await doc.getPage(n)
        if (!vivo) return
        const v1 = page.getViewport({ scale: 1 })
        let k = (ancho / v1.width) * Math.min(window.devicePixelRatio || 1, 2)
        const px = v1.width * v1.height * k * k
        if (px > MAX_PIXELES) k *= Math.sqrt(MAX_PIXELES / px)
        const viewport = page.getViewport({ scale: k })
        fuera.width = Math.ceil(viewport.width); fuera.height = Math.ceil(viewport.height)
        tarea = page.render({ canvas: fuera, viewport })
        await tarea.promise
        if (!vivo) return
        // Se pinta fuera y se copia de un golpe: el lienzo a la vista nunca queda en blanco entre dos zooms.
        cv.width = fuera.width; cv.height = fuera.height
        cv.getContext('2d').drawImage(fuera, 0, 0)
        pintada.current = true; setVista(true)
      } catch (e) { if (vivo && e?.name !== 'RenderingCancelledException') alFallar(e) }
      finally { fuera.width = 0; fuera.height = 0 }
    }, pintada.current ? 120 : 0)
    return () => { vivo = false; clearTimeout(t); tarea?.cancel() }
  }, [cerca, ancho, doc, n, alFallar])

  return (
    <div ref={caja} data-pagina={n} className="relative mx-auto overflow-hidden rounded-sm bg-white ring-1 ring-border" style={{ width: ancho, height: alto }}>
      {!vista && <SkeletonSweepBlock className="absolute inset-0 h-auto rounded-none" />}
      {/* Aparece con opacidad y un rebote corto (transform): sin blur ni backdrop-filter. */}
      <motion.canvas ref={lienzo} width={0} height={0} role="img" aria-label={`Página ${n}`} className="absolute inset-0 size-full" initial={false}
        animate={vista ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }} transition={{ type: 'spring', stiffness: 380, damping: 26 }} />
    </div>
  )
})

function Estado({ icono: Icono, titulo, children }) {
  return (
    <div className="grid justify-items-center gap-2 py-6 text-center" role="status">
      <Icono className="size-6 text-muted-foreground" aria-hidden />
      <p className="font-medium text-sm">{titulo}</p>
      {children}
    </div>
  )
}

function Contenido({ doc: documento, nombre }) {
  const { ruta, tipo, guardado: guardada, url_origen: urlTienda } = documento
  const [fase, setFase] = useState(guardada ? 'bajando' : 'pendiente')
  const [avance, setAvance] = useState({ f: 0, recibido: 0, total: 0 })
  const [error, setError] = useState(null)
  const [intento, setIntento] = useState(0)
  const [pdf, setPdf] = useState(null)
  const [directo, setDirecto] = useState(false) // true: este navegador no puede con pdf.js y el documento se descarga
  const [medidas, setMedidas] = useState([])
  const [ancho, setAncho] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [actual, setActual] = useState(1)
  const caja = useRef(null), blob = useRef(null), urlBlob = useRef(null), io = useRef(null), oyentes = useRef(new Map()), ratio = useRef(null)

  // Descargar y abrir: todo vive en este efecto, y su limpieza lo suelta (documento, worker y lienzos).
  useEffect(() => {
    if (!guardada) { setFase('pendiente'); return undefined }
    const control = new AbortController()
    let tarea = null, trabajador = null, pdfTrabajador = null
    const usar = soportaPdfjs()
    setFase('bajando'); setError(null); setPdf(null); setDirecto(!usar); setAvance({ f: 0, recibido: 0, total: 0 })
    const soltar = () => { try { tarea?.destroy(); pdfTrabajador?.destroy(); trabajador?.terminate() } catch { /* ya estaba suelto */ } tarea = pdfTrabajador = trabajador = null }
    ;(async () => {
      try {
        // El código de pdf.js baja a la vez que la ficha (y solo si el navegador puede con él). Si su import falla, no es de red: descarga directa.
        const [bytes, pdfjs] = await Promise.all([
          traerFicha(ruta, { senal: control.signal, alAvanzar: (f, recibido, total) => setAvance({ f, recibido, total }) }),
          usar ? import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => null) : null,
        ])
        if (control.signal.aborted) return
        blob.current = new Blob([bytes], { type: 'application/pdf' }) // pdf.js se lleva el buffer: la copia es para descargar
        let d = null, ms = null
        if (pdfjs) {
          setFase('abriendo')
          try {
            trabajador = new Worker(new URL('./visorPdfWorker.js', import.meta.url), { type: 'module' })
            // Un worker que no carga no rechaza nada por sí solo: su evento de error cuenta como fallo de pdf.js.
            const sinWorker = new Promise((_, no) => trabajador.addEventListener('error', () => no(new Error('worker')), { once: true }))
            pdfTrabajador = new pdfjs.PDFWorker({ port: trabajador })
            tarea = pdfjs.getDocument({ data: bytes, worker: pdfTrabajador })
            d = await Promise.race([tarea.promise, sinWorker])
            // Las medidas de TODAS las páginas antes de dibujar: los esqueletos salen del tamaño real y nada brinca.
            // ponytail: se piden todas de golpe; para fichas de cientos de páginas habría que medirlas por tandas.
            ms = await Promise.race([Promise.all(Array.from({ length: d.numPages }, async (_, i) => { const v = (await d.getPage(i + 1)).getViewport({ scale: 1 }); return { w: v.width, h: v.height } })), sinWorker])
          } catch { d = null; soltar() }
        }
        if (control.signal.aborted) { soltar(); return }
        if (!d) { setDirecto(true); setFase('listo-directo'); return }
        setMedidas(ms); setPdf(d); setActual(1); setFase('listo')
      } catch (e) {
        if (control.signal.aborted) return
        e.data ??= { error: 'No se pudo abrir el archivo como PDF.' }
        setError(e); setFase('error')
      }
    })()
    return () => {
      control.abort()
      io.current?.disconnect(); io.current = null; oyentes.current.clear()
      blob.current = null
      if (urlBlob.current) { URL.revokeObjectURL(urlBlob.current); urlBlob.current = null }
      soltar()
    }
  }, [ruta, guardada, intento])

  // El ancho disponible: las páginas son de este ancho por el zoom.
  useLayoutEffect(() => {
    const el = caja.current
    if (!el) return undefined
    const medir = () => setAncho(Math.floor(el.clientWidth))
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [fase])

  // Un solo observador para todas las páginas, con la hoja como raíz y un margen de 150 % de su alto.
  const observar = useCallback((el, avisar) => {
    if (!io.current) {
      io.current = new IntersectionObserver((es) => es.forEach((e) => oyentes.current.get(e.target)?.(e.isIntersecting)), { root: desplazable(caja.current), rootMargin: '150% 0px' })
    }
    oyentes.current.set(el, avisar); io.current.observe(el)
    return () => { oyentes.current.delete(el); io.current?.unobserve(el) }
  }, [])

  // «Página 2 de 5»: se calcula con los tamaños ya conocidos, en un cuadro por scroll, sin leer el DOM de cada página.
  const geometria = useRef({ medidas, ancho: 0 })
  geometria.current = { medidas, ancho: Math.round(ancho * zoom) }
  useEffect(() => {
    const raiz = desplazable(caja.current)
    if (fase !== 'listo' || !raiz) return undefined
    let cuadro = 0
    const medir = () => {
      cuadro = 0
      const { medidas: ms, ancho: a } = geometria.current
      const y = raiz.getBoundingClientRect().top + raiz.clientHeight * 0.4 - caja.current.getBoundingClientRect().top
      let acum = 0, i = 0
      for (; i < ms.length - 1; i++) { const alto = a * ms[i].h / ms[i].w; if (y < acum + alto + HUECO / 2) break; acum += alto + HUECO }
      setActual(i + 1)
    }
    const alScroll = () => { if (!cuadro) cuadro = requestAnimationFrame(medir) }
    raiz.addEventListener('scroll', alScroll, { passive: true })
    medir()
    return () => { raiz.removeEventListener('scroll', alScroll); cancelAnimationFrame(cuadro) }
  }, [fase, zoom, ancho])

  // Al cambiar el zoom, la hoja se queda en el mismo punto del documento (la misma fracción de su alto).
  useLayoutEffect(() => {
    const raiz = desplazable(caja.current)
    if (ratio.current != null && raiz) raiz.scrollTop = ratio.current * Math.max(0, raiz.scrollHeight - raiz.clientHeight)
    ratio.current = null
  }, [zoom])
  const cambiarZoom = (z) => {
    const raiz = desplazable(caja.current)
    if (raiz) ratio.current = raiz.scrollTop / Math.max(1, raiz.scrollHeight - raiz.clientHeight)
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)))
  }

  // «<titulo>.pdf». <a download> con la URL del blob; si iOS lo ignora, «Abrir el PDF» lo abre en pestaña nueva (con el toque del usuario no lo frena el bloqueador).
  const archivo = `${(documento.titulo || NOMBRE[tipo] || 'documento').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`
  const urlDelBlob = () => (urlBlob.current ??= URL.createObjectURL(blob.current))
  const descargar = () => {
    if (!blob.current) return
    const a = Object.assign(document.createElement('a'), { href: urlDelBlob(), download: archivo })
    document.body.appendChild(a); a.click(); a.remove()
  }
  const abrirAparte = () => { if (blob.current) window.open(urlDelBlob(), '_blank', 'noopener') }
  // Al terminar de bajar en modo directo, se entrega solo (sin toque; si el navegador lo frena, los botones de abajo lo repiten).
  useEffect(() => { if (fase === 'listo-directo') descargar() }, [fase]) // eslint-disable-line react-hooks/exhaustive-deps
  const alFallarPagina = useCallback((e) => { e.data ??= { error: 'Una página no se pudo dibujar.' }; setError(e); setFase('error') }, [])

  if (fase === 'pendiente') {
    return (
      <Estado icono={FileTextIcon} titulo="Guardando el documento en el servidor">
        <p className="max-w-xs text-muted-foreground text-xs">El asistente lo está bajando de la tienda. Cuando termine, aparece aquí sola.</p>
        <LiquidProgress value={null} size="sm" className="w-48" aria-label="Guardando el documento en el servidor" />
        {urlTienda && <a href={urlTienda} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary text-sm hover:underline">Verlo en la tienda<ExternalLinkIcon className="size-3.5" /></a>}
      </Estado>
    )
  }
  if (fase === 'listo-directo') {
    return (
      <Estado icono={CheckIcon} titulo="Listo">
        <p className="max-w-xs text-muted-foreground text-xs">{archivo} ya se descargó. Si no lo ves, ábrelo o vuelve a descargarlo.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={abrirAparte}><ExternalLinkIcon />Abrir de nuevo</Button>
          <Button size="sm" variant="outline" onClick={descargar}><DownloadIcon />Descargar otra vez</Button>
        </div>
      </Estado>
    )
  }
  if (fase === 'error') return <Fallo error={error} reintentar={() => setIntento((i) => i + 1)} que="el documento" />
  if (fase !== 'listo') {
    // Descargando y abriendo: el avance, y debajo una página de esqueleto (A4) para que no salte al llegar las reales.
    const f = avance.f
    return (
      <div ref={caja} className="grid gap-3">
        <Estado icono={FileTextIcon} titulo={directo ? 'Este teléfono no puede mostrar el PDF aquí; te lo descargo' : fase === 'bajando' ? 'Trayendo el documento' : 'Abriendo el documento'}>
          <LiquidProgress value={fase === 'bajando' && f != null ? Math.round(f * 100) : null} size="sm" className="w-56" aria-label={fase === 'bajando' ? 'Descarga del documento' : 'Abriendo el documento'} />
          <p className="text-muted-foreground text-xs tabular-nums">{fase === 'bajando' ? (avance.recibido ? `${kb(avance.recibido)}${avance.total ? ` de ${kb(avance.total)}` : ''}` : 'Pidiéndola al servidor') : 'Un momento'}</p>
        </Estado>
        {!directo && (
          <SkeletonSweep role="group" aria-label="Página por dibujar" aria-busy="true">
            <div className="relative mx-auto aspect-[1/1.414] w-full overflow-hidden rounded-sm bg-white ring-1 ring-border"><SkeletonSweepBlock className="absolute inset-0 h-auto rounded-none" /></div>
          </SkeletonSweep>
        )}
      </div>
    )
  }
  const a = Math.round(ancho * zoom)
  return (
    <>
      <div ref={caja} className="overflow-x-auto [scrollbar-width:thin]">
        <SkeletonSweep role="group" aria-label={`${documento.titulo ?? 'Documento'} de ${nombre}, ${medidas.length} ${medidas.length === 1 ? 'página' : 'páginas'}`} aria-busy="false" className="grid" style={{ gap: HUECO }}>
          {a > 0 && medidas.map((m, i) => <Pagina key={i} n={i + 1} doc={pdf} base={m} ancho={a} observar={observar} alFallar={alFallarPagina} />)}
        </SkeletonSweep>
      </div>
      <PieDeHoja>
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="me-auto text-sm tabular-nums" aria-live="polite">Página {actual} de {medidas.length}</span>
          <Button size="icon-sm" variant="outline" aria-label="Alejar" disabled={zoom <= ZOOM_MIN} onClick={() => cambiarZoom(zoom / PASO)}><ZoomOutIcon /></Button>
          <Button size="sm" variant="outline" aria-label="Ajustar al ancho" className="min-w-16 tabular-nums" onClick={() => cambiarZoom(1)}><ScanIcon />{Math.round(zoom * 100)} %</Button>
          <Button size="icon-sm" variant="outline" aria-label="Acercar" disabled={zoom >= ZOOM_MAX} onClick={() => cambiarZoom(zoom * PASO)}><ZoomInIcon /></Button>
          <Button size="sm" variant="ghost" onClick={descargar}><DownloadIcon />Descargar</Button>
        </div>
      </PieDeHoja>
    </>
  )
}

const ICONO = { ficha: FileTextIcon, manual: BookOpenIcon, curva: SplineIcon, certificado: AwardIcon }
const NOMBRE = { ficha: 'Ficha técnica', manual: 'Manual', curva: 'Curva', certificado: 'Certificado' }

/**
 * `documentos`: [{ id, tipo, titulo, guardado, url_origen, ruta }]. `abierta`: se muestra en la hoja lateral de la app
 * (a pantalla completa en el teléfono) y abre en el primero. Con varios, una tira arriba para elegir; al cambiar, el
 * anterior se destruye (su efecto se limpia al desmontarse). Cerrada, no hay nada montado.
 * `guardado` false con `url_origen`: el servidor aún no lo guarda; el visor lo dice y avisa solo cuando ya esté.
 */
export function VisorPdf({ abierta, onCerrar, documentos, nombre }) {
  const [elegido, setElegido] = useState(null)
  const activo = documentos.find((d) => String(d.id) === elegido) ?? documentos[0]
  const cerrar = useCallback(() => { setElegido(null); onCerrar() }, [onCerrar])
  // Escape cierra SOLO el visor: la hoja de la ficha que hay debajo (teléfono) también escucha Escape y se cerraría con él.
  useEffect(() => {
    if (!abierta) return undefined
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('[data-confirmar]')) { e.stopImmediatePropagation(); cerrar() } }
    document.addEventListener('keydown', k, true)
    return () => document.removeEventListener('keydown', k, true)
  }, [abierta, cerrar])
  const titulo = (d) => d.titulo || NOMBRE[d.tipo] || 'Documento'
  return (
    <Hoja abierta={abierta} onCerrar={cerrar} titulo={documentos.length > 1 ? 'Documentos' : activo ? titulo(activo) : 'Documentos'} nota={nombre}>
      {documentos.length > 1 && (
        <div className="sticky top-0 z-10 -mx-5 -mt-4 mb-3 bg-card px-5 pt-3 pb-2">
          <DripTabs orientation="horizontal" aria-label="Documentos del producto" value={String(activo.id)} onValueChange={setElegido}
            className="w-full rounded-xl shadow-none [&>[role=tablist]]:border-b-0 pointer-coarse:[&_[role=tab]]:h-10"
            items={documentos.map((d) => { const I = ICONO[d.tipo] ?? FileTextIcon; return { value: String(d.id), label: titulo(d), icon: <I className="size-4" /> } })} />
        </div>
      )}
      {activo && <Contenido key={activo.id} doc={activo} nombre={nombre} />}
    </Hoja>
  )
}
