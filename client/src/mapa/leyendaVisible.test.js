// La leyenda de «lo que se ve»: qué filas salen según la base, lo prendido, el zoom y lo dibujado; y que solo se recalcula al terminar de mover.
//   npx vitest run src/mapa/leyendaVisible.test.js
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { antirrebote, candidatas, datoPintado, filasVisibles, resumir, suscribirLeyenda } from './leyendaVisible'

const TODOS = ['parcelas', 'mecates', 'riego', 'equipo', 'vegetacion', 'suelo', 'agua', 'edificios', 'rotulos', 'negocios', 'limites', 'cielo']
// El mismo criterio de estilo.js (soloEn / noEn), sin importar MapLibre.
const REGLAS = { vegetacion: { soloEn: ['ciudad', 'relieve'] }, suelo: { soloEn: ['ciudad', 'relieve'] }, agua: { soloEn: ['relieve'] }, edificios: { soloEn: ['ciudad'] }, limites: { noEn: ['satelite'] } }
const enBase = (id, base) => { const r = REGLAS[id]; return !r || ((!r.soloEn || r.soloEn.includes(base)) && !r.noEn?.includes(base)) }
const ctx = (extra = {}) => ({ base: 'ciudad', grupos: TODOS, zoom: 16.5, tiene: { propuesta: true, borrador: true }, enBase, ...extra })
const todasLasCapas = (c) => new Set(candidatas(c))
const ids = (c) => filasVisibles(c, todasLasCapas(c)).map((f) => f.id)

describe('candidatas', () => {
  it('solo las capas de lo prendido, de esta base y de este zoom', () => {
    const c = candidatas(ctx({ zoom: 8 }))
    expect(c).toContain('parcelas-punto')
    expect(c).toContain('municipios-limite')
    expect(c).not.toContain('riego-tuberia') // el riego entra a z15
    expect(c).not.toContain('negocios-iconos') // negocios entra a z15.5
  })
  it('un grupo apagado no consulta sus capas', () => {
    expect(candidatas(ctx({ grupos: TODOS.filter((g) => g !== 'edificios') }))).not.toContain('edificios-3d')
  })
  it('lo que esta base no deja ver no se consulta (el agua de «Relieve» no va en Calles)', () => {
    expect(candidatas(ctx({ base: 'ciudad' }))).not.toContain('agua-relleno')
    expect(candidatas(ctx({ base: 'relieve' }))).toContain('agua-relleno')
  })
  it('sin repetidos', () => {
    const c = candidatas(ctx())
    expect(new Set(c).size).toBe(c.length)
  })
})

describe('filasVisibles: cuántas filas salen en tres zooms (estado, pueblo, parcela)', () => {
  it('estado (z8): parcelas, límites, calle, agua, humedal, vegetación y suelo', () => {
    expect(ids(ctx({ zoom: 8 }))).toEqual(['parcela-propuesta', 'parcela-borrador', 'base-calle', 'agua-ciudad', 'humedal', 'vegetacion', 'suelo', 'limites'])
  })
  it('pueblo (z13): suma el pozo', () => {
    const f = ids(ctx({ zoom: 13 }))
    expect(f).toContain('pozo')
    expect(f).not.toContain('edificio')
    expect(f.length).toBe(9)
  })
  it('parcela (z16.5): suma edificios, negocios y todo el riego', () => {
    const f = ids(ctx({ zoom: 16.5 }))
    for (const k of ['edificio', 'negocios', 'riego-tuberia', 'riego-cable', 'aspersor', 'cinta', 'equipo', 'cultivo']) expect(f).toContain(k)
    expect(f.length).toBe(17)
  })
  it('solo sale lo DIBUJADO: sin edificios en pantalla no hay fila de edificios', () => {
    const c = ctx()
    const dibujadas = new Set(candidatas(c).filter((x) => !x.startsWith('edificios')))
    expect(filasVisibles(c, dibujadas).map((f) => f.id)).not.toContain('edificio')
  })
  it('una parcela en borrador sin ninguna con propuesta: solo la fila de borrador', () => {
    const c = ctx({ tiene: { propuesta: false, borrador: true } })
    const f = ids(c)
    expect(f).toContain('parcela-borrador')
    expect(f).not.toContain('parcela-propuesta')
  })
  it('lo de un raster (vegetación, suelo) sale por zoom y base, sin consultar capas', () => {
    expect(ids(ctx({ base: 'satelite', zoom: 8 }))).not.toContain('vegetacion') // sobre la foto no
    expect(ids(ctx({ base: 'relieve', zoom: 8 }))).toContain('vegetacion')
  })
  it('modo básico: solo parcelas y la base, sin consultar nada', () => {
    const f = filasVisibles(ctx({ zoom: 8, basico: true }), new Set()).map((x) => x.id)
    expect(f).toEqual(['parcela-propuesta', 'parcela-borrador', 'base-calle'])
  })
})

describe('resumir', () => {
  const filas = (n) => Array.from({ length: n }, (_, i) => ({ id: `f${i}` }))
  it('máximo 4 filas y «+N más»', () => {
    expect(resumir(filas(9), 4)).toMatchObject({ primeras: filas(4), resto: filas(9).slice(4), mas: 5 })
  })
  it('con 4 o menos no hay «más»', () => {
    expect(resumir(filas(4), 4).mas).toBe(0)
    expect(resumir(filas(0), 4)).toMatchObject({ primeras: [], mas: 0 })
  })
})

describe('datoPintado', () => {
  const D = [{ id: 'precipitacion', label: 'Lluvia', corto: 'Lluvia', unidad: 'mm/mes', mes: true, d: 0, stops: ['#a', '#b'] }, { id: 'ph', label: 'pH', unidad: 'pH', mes: false, d: 1, stops: ['#c', '#d'] }]
  it('sin datos elegidos no hay dato', () => {
    expect(datoPintado([], null, 3, D)).toBeNull()
  })
  it('el primero se pinta; mensual lleva su mes y los demás se cuentan', () => {
    const r = datoPintado(['precipitacion', 'ph'], { estado: 'listo', min: 10, max: 250 }, 11, D)
    expect(r).toMatchObject({ id: 'precipitacion', mensual: true, mes: 11, min: 10, max: 250, otros: 1, estado: 'listo' })
  })
  it('un dato que no es mensual no lleva mes', () => {
    expect(datoPintado(['ph'], { estado: 'listo', min: 6, max: 8 }, 11, D)).toMatchObject({ mensual: false, mes: null })
  })
  it('sin respuesta del mapa (modo básico o aún no llega) no se queda «pintando»: estado nulo, sin rango', () => {
    expect(datoPintado(['ph'], null, 11, D)).toMatchObject({ estado: null, min: null, max: null })
  })
})

describe('antirrebote', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  it('muchas llamadas seguidas = una sola, al final', () => {
    const f = vi.fn(), a = antirrebote(f, 200)
    for (let i = 0; i < 30; i++) { a(); vi.advanceTimersByTime(50) }
    expect(f).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('cancelar la anula', () => {
    const f = vi.fn(), a = antirrebote(f, 100)
    a(); a.cancelar(); vi.advanceTimersByTime(500)
    expect(f).not.toHaveBeenCalled()
  })
})

describe('suscribirLeyenda: no se recalcula en `move`, solo al terminar', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const falso = () => {
    const o = {}
    return { on: (e, f) => { (o[e] ??= new Set()).add(f) }, off: (e, f) => o[e]?.delete(f), emit: (e) => o[e]?.forEach((f) => f()), oyentes: (e) => o[e]?.size ?? 0 }
  }
  it('cien `move` seguidos: cero cálculos; al `moveend`, uno', () => {
    const mapa = falso(), calcular = vi.fn()
    suscribirLeyenda(mapa, calcular, 250)
    for (let i = 0; i < 100; i++) { mapa.emit('move'); vi.advanceTimersByTime(16) }
    expect(calcular).toHaveBeenCalledTimes(0)
    expect(mapa.oyentes('move')).toBe(0) // ni siquiera lo escucha
    mapa.emit('moveend'); vi.advanceTimersByTime(300)
    expect(calcular).toHaveBeenCalledTimes(1)
  })
  it('`idle` justo después de `moveend` no duplica el cálculo', () => {
    const mapa = falso(), calcular = vi.fn()
    suscribirLeyenda(mapa, calcular, 250)
    mapa.emit('moveend'); vi.advanceTimersByTime(20); mapa.emit('idle'); vi.advanceTimersByTime(400)
    expect(calcular).toHaveBeenCalledTimes(1)
  })
  it('al soltar deja de escuchar', () => {
    const mapa = falso(), calcular = vi.fn()
    const soltar = suscribirLeyenda(mapa, calcular, 250)
    soltar()
    expect(mapa.oyentes('moveend') + mapa.oyentes('idle')).toBe(0)
    mapa.emit('moveend'); vi.advanceTimersByTime(500)
    expect(calcular).not.toHaveBeenCalled()
  })
})
