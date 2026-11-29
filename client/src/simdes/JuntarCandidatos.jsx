import { useMemo, useState } from 'react'
import { CheckIcon, ExternalLinkIcon } from 'lucide-react'
import { Button } from '@/components/coss/button'
import { LiquidSwitch } from '@/components/devl/liquid-switch'
import { cn } from '@/lib/utils'
import { avisoError, avisoOk } from '@/lib/avisos'
import { confirmar } from '@/lib/confirmar'
import { RECURSO_DE_TIPO, aprobarCandidato, compararYAprobar, descartarCandidato } from '@/lib/catalogo'
import { RECURSOS_CATALOGO, estimadosVigentes } from '@/lib/catalogoCampos'
import { Hoja, FormularioPlegado, ProveedorEstimados, conEstimados, datosDe, valoresDe } from './Ficha'
import { FichaVisual, camposVisuales } from './FichaVisual'

const mostrar = (v) => (v === true ? 'Sí' : v === false ? 'No' : v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('es-MX', { maximumFractionDigits: 3 }) : String(v))
const valorDe = (c, k) => (k === 'precio_mxn' ? (c.precio_mxn > 0 ? c.precio_mxn : null) :k === 'marca' ? c.marca : k === 'modelo' ? c.modelo || c.titulo_pagina : c.specs_detectadas?.[k])

/**
 * El mismo equipo, encontrado en varias páginas: se ponen lado a lado, se elige en cada dato
 * el valor real (tocando la celda) y qué tiendas se suman, y sale UN producto.
 *  - Si todos sugieren el mismo producto del catálogo: se actualiza ese (comparar-y-aprobar).
 *  - Si no: el primero que se suma se da de alta con los datos elegidos, los demás que se
 *    suman agregan su tienda a ese producto, y los que no, se descartan.
 */
export function JuntarCandidatos({ abierta, candidatos, catalogo, onCerrar, alTerminar }) {
  const tipo = candidatos[0]?.tipo_producto
  const recurso = RECURSO_DE_TIPO[tipo]
  const campos = RECURSOS_CATALOGO[recurso]?.campos ?? []
  const relacionado = candidatos.length && candidatos.every((c) => c.producto_relacionado_id && c.producto_relacionado_id === candidatos[0].producto_relacionado_id)
    ? catalogo.find((x) => x.id === candidatos[0].producto_relacionado_id) : null
  // Los datos en que alguna página dice algo: siempre marca, modelo y precio; más lo que trajeron.
  const filas = useMemo(() => campos.filter((c) => ['marca', 'modelo', 'precio_mxn'].includes(c.clave) || candidatos.some((x) => x.specs_detectadas?.[c.clave] != null)), [campos, candidatos])
  const inicial = () => {
    const base = relacionado ? { ...relacionado } : { activo: true }
    for (const f of filas) { const v = candidatos.map((x) => valorDe(x, f.clave)).find((x) => x != null && x !== ''); if (!relacionado && v != null) base[f.clave] = v }
    return valoresDe(campos, base)
  }
  const [eleccion, setEleccion] = useState({}) // campo -> id de candidato (o 'ficha')
  const [sumar, setSumar] = useState(() => Object.fromEntries(candidatos.map((c) => [c.id, true])))
  const [valores, setValores] = useState(inicial)
  const [errores, setErrores] = useState({})
  const [ocupado, setOcupado] = useState(false)
  if (!recurso) return null

  const elegir = (k, id) => {
    setEleccion((s) => ({ ...s, [k]: id }))
    const v = id === 'ficha' ? relacionado?.[k] : valorDe(candidatos.find((c) => c.id === id), k)
    setValores((s) => ({ ...s, [k]: v == null ? '' : String(v) }))
  }

  const terminar = async () => {
    const aSumar = candidatos.filter((c) => sumar[c.id]), aDescartar = candidatos.filter((c) => !sumar[c.id])
    if (!relacionado && !aSumar.length) { avisoError('Para dar de alta el producto, al menos una página tiene que sumarse como tienda.'); return }
    const nombre = `${valores.marca ?? ''} ${valores.modelo ?? ''}`.trim()
    const extra = [...aSumar.map((c) => ({ etiqueta: 'Tienda', despues: c.tienda })), ...aDescartar.map((c) => ({ etiqueta: 'Descartado', antes: c.tienda }))]
    let r = { errores: {}, valores, estimados: estimadosVigentes(valores) }
    if (!relacionado) {
      setOcupado(true)
      r = await conEstimados({ tipo, campos, valores, boton: 'Agregar con estimados', extra: [{ etiqueta: 'Nuevo', despues: nombre }, ...extra] }).finally(() => setOcupado(false))
      if (r.cancelado) return
    }
    setErrores(r.errores)
    const nErr = Object.keys(r.errores).length
    if (nErr) { avisoError(r.aviso ?? `Falta ${nErr === 1 ? 'un dato' : `${nErr} datos`} del producto.`); return }
    const datos = datosDe(campos, r.valores, relacionado ?? null)
    const ok = r.confirmado ? true : await confirmar({
      titulo: relacionado ? `¿Actualizar ${RECURSOS_CATALOGO[recurso].tituloItem(relacionado)} con ${candidatos.length} páginas?` : `¿Dar de alta «${nombre}» con ${candidatos.length} páginas?`,
      descripcion: `${aSumar.length} ${aSumar.length === 1 ? 'tienda se suma' : 'tiendas se suman'}${aDescartar.length ? ` y ${aDescartar.length} ${aDescartar.length === 1 ? 'se descarta' : 'se descartan'}` : ''}. ${relacionado ? 'La ficha cambia con los datos que elegiste.' : 'Queda en el catálogo y el cálculo ya puede proponerlo.'}`,
      confirmar: relacionado ? 'Actualizar' : 'Dar de alta', riesgo: relacionado ? 'medio' : 'bajo',
      cambios: [
        ...(relacionado ? Object.entries(datos).slice(0, 6).map(([k, v]) => ({ etiqueta: campos.find((c) => c.clave === k)?.label.replace(/ \(.*\)$/, '') ?? k, antes: mostrar(relacionado[k]), despues: mostrar(v) })) : [{ etiqueta: 'Nuevo', despues: nombre }]),
        ...aSumar.map((c) => ({ etiqueta: 'Tienda', despues: c.tienda })),
        ...aDescartar.map((c) => ({ etiqueta: 'Descartado', antes: c.tienda })),
      ],
    })
    if (!ok) return
    setOcupado(true)
    try {
      if (relacionado) {
        await compararYAprobar(tipo, relacionado.id, { campos: datos, aprobar: aSumar.map((c) => c.id), descartar: aDescartar.map((c) => c.id) })
      } else {
        const [primero, ...resto] = aSumar
        const alta = await aprobarCandidato(primero.id, { modo: 'nuevo', datos, estimados: r.estimados })
        const productoId = alta?.producto?.id
        if (!productoId) throw new Error('El producto se dio de alta, pero el servidor no dijo cuál es: las otras páginas siguen en Candidatos.')
        const malos = []
        for (const c of resto) { try { await aprobarCandidato(c.id, { modo: 'actualizar_ficha', productoId, campos: {} }) } catch (err) { malos.push(err) } }
        for (const c of aDescartar) { try { await descartarCandidato(c.id) } catch (err) { malos.push(err) } }
        if (malos.length) avisoError(malos[0], `El producto quedó dado de alta, pero ${malos.length} ${malos.length === 1 ? 'página no se pudo' : 'páginas no se pudieron'} terminar; siguen en Candidatos.`)
      }
      avisoOk(relacionado ? 'Producto actualizado con sus páginas.' : `«${nombre}» quedó en el catálogo con ${aSumar.length} ${aSumar.length === 1 ? 'tienda' : 'tiendas'}.`)
      alTerminar?.()
    } catch (err) {
      setErrores(Object.fromEntries(Object.entries(err?.data?.detalle ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])))
      avisoError(err, 'No se pudo juntar.')
    } finally { setOcupado(false) }
  }

  const columnas = [...(relacionado ? [{ id: 'ficha', titulo: 'En el catálogo' }] : []), ...candidatos.map((c) => ({ id: c.id, titulo: c.tienda, c }))]
  return (
    <Hoja abierta={abierta} onCerrar={onCerrar}
      titulo={relacionado ? `Juntar en ${RECURSOS_CATALOGO[recurso].tituloItem(relacionado)}` : `Un solo producto con ${candidatos.length} páginas`}
      nota="En cada dato, toca el valor que es el real. Abajo queda el producto que va a salir; complétalo si le falta algo."
      pie={<><Button variant="ghost" onClick={onCerrar}>Seguir revisando</Button><Button loading={ocupado} onClick={terminar}><CheckIcon />{relacionado ? 'Actualizar el producto' : 'Dar de alta el producto'}</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <section className="overflow-x-auto rounded-xl border">
          <table className="w-full table-fixed border-separate border-spacing-0 text-sm" style={{ minWidth: `${7 + columnas.length * 11}rem` }}>
            <colgroup><col className="w-28" />{columnas.map((col) => <col key={col.id} />)}</colgroup>
            <thead>
              <tr className="text-left align-top text-muted-foreground text-xs">
                <th className="sticky left-0 z-10 bg-card p-2 font-normal">Dato</th>
                {columnas.map((col) => (
                  <th key={col.id} className="border-s p-2 font-normal">
                    {col.c ? (
                      <div className="grid gap-1.5">
                        <a href={col.c.url} target="_blank" rel="noreferrer noopener" className="flex min-w-0 items-center gap-1 font-medium text-foreground hover:text-primary"><span className="truncate">{col.titulo}</span><ExternalLinkIcon className="size-3 shrink-0" /></a>
                        <LiquidSwitch size="sm" checked={Boolean(sumar[col.c.id])} onCheckedChange={(v) => setSumar((s) => ({ ...s, [col.c.id]: v }))} label={sumar[col.c.id] ? 'Sumar su tienda' : 'Descartar'} />
                      </div>
                    ) : <b className="font-medium text-foreground">{col.titulo}</b>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const elegido = eleccion[f.clave]
                return (
                  <tr key={f.clave}>
                    <th className="sticky left-0 z-10 border-t bg-card p-2 text-left font-normal text-muted-foreground text-xs">{f.label.replace(/ \(.*\)$/, '')}</th>
                    {columnas.map((col) => {
                      const v = col.id === 'ficha' ? relacionado?.[f.clave] : valorDe(col.c, f.clave)
                      const on = elegido === col.id
                      return (
                        <td key={col.id} className="border-s border-t p-1">
                          <button type="button" disabled={v == null || v === ''} onClick={() => elegir(f.clave, col.id)} aria-pressed={on} title={mostrar(v)}
                            className={cn('flex w-full min-w-0 items-center gap-1 rounded-md px-2 py-1 text-left tabular-nums transition-colors disabled:text-muted-foreground/60', on ? 'bg-primary/10 font-medium text-primary ring-1 ring-primary/30' : 'enabled:hover:bg-accent')}>
                            {on && <CheckIcon className="size-3 shrink-0" />}<span className="truncate">{f.clave === 'precio_mxn' && v != null ? `$${Number(v).toLocaleString('es-MX')}` : mostrar(v)}</span>
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
        <div className="grid gap-1">
          <h3 className="font-medium text-sm">El producto que sale</h3>
          <p className="text-muted-foreground text-xs">Con lo que elegiste arriba. Puedes cambiar cualquier dato aquí mismo.</p>
        </div>
        <ProveedorEstimados recurso={recurso} campos={campos} valores={valores} setValores={setValores}>
          <FichaVisual recurso={recurso} campos={campos} valores={valores} setValores={setValores} errores={errores} />
          <FormularioPlegado campos={campos} ademas={['activo']} fuera={camposVisuales(recurso, campos, valores)} valores={valores} onCambio={setValores} errores={errores} />
        </ProveedorEstimados>
      </div>
    </Hoja>
  )
}
