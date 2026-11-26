import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckIcon, SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { LiquidSegments } from '@/components/devl/liquid-segments'
import { SearchScan } from '@/components/devl/search-scan'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { cn } from '@/lib/utils'
import { diccionario, formasAprendidas, recargarDiccionario, revisarForma } from '@/lib/diccionario'
import { RECURSOS_CATALOGO } from '@/lib/catalogoCampos'
import { Carga } from './Carga'
import { EsqueletoTabla } from './Esqueletos'
import { Fallo } from './Fallo'
import { Consejo } from './Hojita'

const TIPOS = { bomba: 'Bombas', panel_solar: 'Paneles solares', controlador: 'Controladores', tuberia: 'Accesorios', estructura: 'Estructura' }
const IDIOMAS = { es: 'Español', en: 'Inglés', pt: 'Portugués', it: 'Italiano', fr: 'Francés', de: 'Alemán', zh: 'Chino', tr: 'Turco', 'es-MX': 'Español de México', 'es-ES': 'Español de España' }
const ESTADO = { aprendida: 'sin revisar', aprobada: 'aprobada', rechazada: 'rechazada' }
const nada = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const chip = 'shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] leading-none'

/**
 * «Reglas del bot»: lo que el bot sabe leer (unidades, sinónimos por idioma, qué usa el cálculo) y la revisión
 * a mano de lo que aprendió de las correcciones. Datos de /api/catalogo/diccionario y /formas-aprendidas.
 */
export function ReglasBot({ className }) {
  const [dic, setDic] = useState(undefined) // undefined: cargando; null: falló
  const [error, setError] = useState(null)
  const [q, setQ] = useState('')
  const [seccion, setSeccion] = useState('diccionario')
  const traer = useCallback(() => recargarDiccionario().then((d) => { setError(d ? null : new Error('sin respuesta')); setDic(d) }), [])
  useEffect(() => { diccionario().then((d) => { setDic(d); if (!d) setError(new Error('sin respuesta')) }) }, [])
  return (
    <div className={cn('grid min-w-0 gap-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <LiquidSegments size="sm" aria-label="Qué ver" value={seccion} onValueChange={setSeccion}
          options={[{ value: 'diccionario', label: 'Lo que sabe leer' }, { value: 'aprendido', label: 'Aprendido por el bot' }]} />
        <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-lg border bg-background px-2.5 @2xl:max-w-80">
          <SearchIcon className="size-3.5 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en las reglas" aria-label="Buscar en las reglas del bot" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          {q && <button type="button" aria-label="Borrar la búsqueda" onClick={() => setQ('')}><XIcon className="size-3.5 text-muted-foreground" /></button>}
        </label>
      </div>
      {dic === undefined ? <EsqueletoTabla filas={6} casilla={false} />
        : dic === null ? <Fallo error={error} reintentar={traer} que="las reglas del bot" />
          : seccion === 'diccionario' ? <Diccionario dic={dic} q={q} /> : <Aprendido q={q} />}
    </div>
  )
}

/* ── Lo que sabe leer ── */

function Diccionario({ dic, q }) {
  const mags = dic.magnitudes ?? {}
  // Los campos que el cálculo lee o que el bot sabe leer; los demás (marca, modelo…) no son reglas.
  const filas = useMemo(() => (dic.campos ?? []).filter((c) => c.usa_el_calculo != null || Object.values(c.sinonimos ?? {}).some((l) => l.length)), [dic])
  const n = nada(q).trim()
  const vistas = filas.filter((f) => !n || nada([f.campo, f.para, f.unidad, ...Object.values(f.sinonimos ?? {}).flat(), ...(mags[f.magnitud]?.unidades ?? []).flatMap((u) => u.grafias)].join(' ')).includes(n))
  if (!vistas.length) return <div className="grid place-items-center px-4 py-8"><SearchScan hue="emerald" query={q} title={`El bot no tiene nada de «${q}»`} description="Prueba con el nombre del dato, una palabra de la ficha o una unidad." /></div>
  const porTipo = Object.entries(TIPOS).map(([t, nombre]) => [t, nombre, vistas.filter((f) => f.tipo_producto === t)]).filter(([, , l]) => l.length)
  return (
    <div className="grid gap-4">
      {porTipo.map(([t, nombre, lista]) => (
        <section key={t} className="grid gap-2">
          <h3 className="font-semibold text-sm">{nombre}</h3>
          <ul className="grid gap-2">{lista.map((f) => <li key={f.campo}><CampoRegla f={f} mag={mags[f.magnitud]} /></li>)}</ul>
        </section>
      ))}
    </div>
  )
}

// El nombre del campo como lo ve el técnico en su ficha («Profundidad máxima»), no la clave interna.
const ETIQUETA = Object.fromEntries(Object.values(RECURSOS_CATALOGO).filter((r) => r.tipoProducto)
  .flatMap((r) => r.campos.map((c) => [`${r.tipoProducto}.${c.clave}`, c.label.replace(/ \(.*\)$/, '')])))
const nombreDe = (f) => ETIQUETA[`${f.tipo_producto}.${f.campo}`] ?? { controlador_id: 'Controlador de la bomba' }[f.campo] ?? f.campo.replace(/_/g, ' ')

function CampoRegla({ f, mag }) {
  const idiomas = Object.entries(f.sinonimos ?? {}).filter(([, l]) => l.length) // los idiomas que lleguen, sin fijarlos
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 font-medium text-sm">{nombreDe(f)}</span>
        {f.unidad && <span className="text-muted-foreground text-xs">en {f.unidad}</span>}
        <span className="ms-auto" />
        {!f.usa_el_calculo ? <span className={cn(chip, 'bg-muted text-muted-foreground')}>no lo usa el cálculo</span>
          : <span className={cn(chip, f.indispensable ? 'bg-warning/12 text-warning-foreground' : 'bg-primary/10 text-primary')}>{f.indispensable ? 'indispensable para el cálculo' : 'lo usa el cálculo'}</span>}
        <span className="inline-block text-muted-foreground text-xs transition-transform group-open:rotate-180">⌄</span>
      </summary>
      <div className="grid gap-3 border-t px-3 py-3 text-sm">
        {f.para && <p className="text-muted-foreground">{f.para}{typeof f.indispensable === 'string' && <> Indispensable: {f.indispensable}.</>}</p>}
        {idiomas.length > 0 && (
          <dl className="grid gap-1.5">
            <dt className="font-medium text-xs">Cómo lo escriben las fichas</dt>
            {idiomas.map(([i, ts]) => (
              <dd key={i} className="flex flex-wrap items-baseline gap-1.5"><span className="w-20 shrink-0 text-muted-foreground text-xs">{IDIOMAS[i] ?? i}</span>
                {ts.map((t) => <span key={t} className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{t}</span>)}</dd>
            ))}
          </dl>
        )}
        {mag && (
          <div className="grid gap-1.5">
            <p className="font-medium text-xs">Unidades que acepta ({mag.nombre}; se guarda en {mag.canonica})</p>
            <ul className="flex flex-wrap gap-1.5">{mag.unidades.map((u) => <li key={u.grafias[0]} className="rounded-md border px-1.5 py-0.5 text-xs">{u.grafias.slice(0, 3).join(', ')}<span className="text-muted-foreground"> × {Number(u.factor.toPrecision(5))}</span></li>)}</ul>
          </div>
        )}
      </div>
    </details>
  )
}

/* ── Aprendido por el bot ── */

function Aprendido({ q }) {
  const [estado, setEstado] = useState('aprendida')
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const traer = useCallback(() => formasAprendidas({ estado }).then((d) => { setError(null); setDatos(d) }, (e) => setError(e)), [estado])
  useEffect(() => { setDatos(null); traer() }, [traer])
  const n = nada(q).trim()
  const lista = (datos?.formas ?? []).filter((f) => !n || nada([f.forma, f.campo, f.ejemplo, f.dominio].join(' ')).includes(n))
  const revisar = async (f, nuevo) => {
    const aprobar = nuevo === 'aprobada'
    const ok = await confirmar({
      titulo: aprobar ? `¿Aprobar «${f.forma}»?` : `¿Rechazar «${f.forma}»?`,
      descripcion: aprobar ? 'El bot la sigue usando y queda marcada como revisada por una persona.' : 'El bot deja de usarla en menos de un minuto.',
      confirmar: aprobar ? 'Aprobar' : 'Rechazar', riesgo: aprobar ? 'bajo' : 'medio',
      cambios: [{ etiqueta: f.campo, antes: ESTADO[f.estado], despues: ESTADO[nuevo] }],
    })
    if (!ok) return
    setOcupado(f.id)
    try { await revisarForma(f.id, nuevo); avisoOk(aprobar ? 'Aprobada.' : 'Rechazada.'); await recargarDiccionario(); await traer() } catch (err) { avisoError(err, 'No se pudo guardar la revisión.') } finally { setOcupado(null) }
  }
  return (
    <div className="grid gap-3">
      <LiquidSegments size="sm" aria-label="Estado" value={estado} onValueChange={setEstado}
        options={[{ value: 'aprendida', label: 'Por revisar' }, { value: 'aprobada', label: 'Aprobadas' }, { value: 'rechazada', label: 'Rechazadas' }]} />
      {error ? <Fallo error={error} reintentar={traer} que="lo que aprendió el bot" />
        : !datos ? <Carga texto="Trayendo lo aprendido" />
          : lista.length === 0 ? (n ? <div className="grid place-items-center px-4 py-8"><SearchScan hue="emerald" query={q} title={`Nada aprendido de «${q}»`} description="Prueba con otra palabra." /></div>
            : <Consejo animo="feliz" titulo={estado === 'aprendida' ? 'Nada por revisar' : 'Todavía no hay nada aquí'}>Cuando alguien corrija un dato de un candidato, el bot aprende cómo lo escribe esa tienda y aparece aquí.</Consejo>)
            : (
              <ul className="grid gap-2">
                {lista.map((f) => (
                  <li key={f.id} className="grid gap-1.5 rounded-xl border bg-card px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-0 break-words font-medium text-sm">«{f.forma}»</span>
                      <span className={cn(chip, 'bg-muted text-muted-foreground')}>{f.clase === 'unidad' ? 'unidad' : 'etiqueta'}</span>
                      <span className="text-muted-foreground text-xs">{TIPOS[f.tipo_producto] ?? f.tipo_producto}, {nombreDe(f)}</span>
                      {f.factor != null && <span className="text-muted-foreground text-xs">× {f.factor}</span>}
                    </div>
                    {f.ejemplo && <p className="break-words text-muted-foreground text-xs">Ejemplo: {f.ejemplo}</p>}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-muted-foreground text-xs">
                      <span>{f.veces} {f.veces === 1 ? 'vez' : 'veces'}</span>{f.dominio && <span>{f.dominio}</span>}
                      <span className={cn(chip, f.estado === 'aprobada' ? 'bg-success/12 text-success-foreground' : f.estado === 'rechazada' ? 'bg-destructive/10 text-destructive-foreground' : 'bg-primary/10 text-primary')}>{ESTADO[f.estado]}</span>
                      <span className="ms-auto inline-flex gap-1.5">
                        {f.estado !== 'aprobada' && <Button size="sm" variant="outline" loading={ocupado === f.id} onClick={() => revisar(f, 'aprobada')}><CheckIcon />Aprobar</Button>}
                        {f.estado !== 'rechazada' && <Button size="sm" variant="destructive-outline" loading={ocupado === f.id} onClick={() => revisar(f, 'rechazada')}><XIcon />Rechazar</Button>}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
    </div>
  )
}
