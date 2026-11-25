// Lo puro de la telemetría de rendimiento: percentiles, topes, lecturas aisladas y la cola con reintentos.
//   npx vitest run src/lib/telemetriaPura.test.js
import { describe, expect, it } from 'vitest'
import { armar, crearCola, crearCuadrosEnMovimiento, estadisticaCuadros, leer, LOTE_MAX, percentil, rutaSinIds, textoEstado, topar } from './telemetriaPura.js'

describe('percentiles y cuadros', () => {
  it('mediana y p95 por interpolación; sin datos, null', () => {
    expect(percentil([5, 1, 3], 50)).toBe(3)
    expect(percentil([10, 20, 30, 40], 50)).toBe(25)
    expect(percentil(Array.from({ length: 101 }, (_, i) => i), 95)).toBe(95)
    expect(percentil([], 50)).toBeNull()
    expect(percentil([NaN, 4], 50)).toBe(4)
  })
  it('los saltos de reposo no cuentan como cuadros lentos', () => {
    const e = estadisticaCuadros([16, 17, 16, 18, 1200, 33])
    expect(estadisticaCuadros([330, 340, 400]).fps).toBeGreaterThan(2) // un equipo a 3 cuadros por segundo no es reposo
    expect(e.n).toBe(6)
    expect(e.maxMs).toBe(33)
    expect(e.fps).toBeCloseTo(58.8, 1)
  })
  it('con menos de dos intervalos solo dice cuántos hubo (no inventa FPS)', () => {
    expect(estadisticaCuadros([])).toEqual({ n: 0 })
    expect(estadisticaCuadros([16])).toEqual({ n: 1 })
  })
  it('topar acota y rechaza lo que no es número', () => {
    expect(topar(500, 0, 100)).toBe(100)
    expect(topar(-3, 0, 100)).toBe(0)
    expect(topar('x', 0, 100)).toBeNull()
  })
})

describe('rutaSinIds', () => {
  it('quita ids, consulta y hash; topa el largo', () => {
    expect(rutaSinIds('/parcelas/123/detalle?token=abc#x')).toBe('/parcelas/:id/detalle')
    expect(rutaSinIds('/r/3f2a9c1e-0b7d-4c5e-9a1f-1234567890ab')).toBe('/r/:id')
    expect(rutaSinIds('/' + 'z'.repeat(200)).length).toBe(60)
    expect(rutaSinIds(null)).toBe('')
  })
})

describe('una lectura que falla no tumba la muestra', () => {
  it('leer: lo que lanza o no existe sale como desconocido con su motivo, y queda en salud', () => {
    const salud = {}
    expect(leer('bateria', () => { throw new Error('NotAllowedError') }, salud)).toEqual({ fuente: 'desconocido', motivo: 'error: NotAllowedError' })
    expect(leer('memoria', () => undefined, salud)).toEqual({ fuente: 'desconocido', motivo: 'sin dato' })
    expect(leer('gpu', () => ({ fuente: 'desconocido', motivo: 'sin timer query' }), salud)).toMatchObject({ motivo: 'sin timer query' })
    expect(leer('fps', () => NaN, salud).fuente).toBe('desconocido')
    expect(leer('z', () => 15.2, salud)).toBe(15.2)
    expect(salud.desconocidos).toMatchObject({ bateria: 'error: NotAllowedError', memoria: 'sin dato', gpu: 'sin timer query' })
    expect(salud.errores).toEqual(['bateria: NotAllowedError'])
  })
  it('armar: los campos sanos salen aunque otros fallen, en grupos anidados', () => {
    const salud = {}
    const m = armar({
      ruta: () => '/mapa',
      mapa: { z: () => 15, incl: () => { throw new Error('mapa destruido') }, base: () => 'ciudad' },
      carga: () => { throw new Error('sin gobernador') },
      memoria: { usadoMB: () => undefined },
    }, salud)
    expect(m.ruta).toBe('/mapa')
    expect(m.mapa.z).toBe(15)
    expect(m.mapa.base).toBe('ciudad')
    expect(m.mapa.incl.fuente).toBe('desconocido')
    expect(m.carga.motivo).toMatch(/sin gobernador/)
    expect(m.memoria.usadoMB.fuente).toBe('desconocido')
    expect(Object.keys(salud.desconocidos)).toEqual(expect.arrayContaining(['mapa.incl', 'carga', 'memoria.usadoMB']))
  })
})

const almacenFalso = () => { const d = {}; return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v }, d } }

describe('la cola de envío', () => {
  it('un envío bueno vacía la cola y registra la hora', async () => {
    let t = 1000
    const q = crearCola({ enviar: async () => 204, ahora: () => t, almacen: almacenFalso() })
    q.agregar({ t: 1 }); q.agregar({ t: 2 })
    expect(await q.vaciar()).toBe(true)
    expect(q.estado()).toMatchObject({ enCola: 0, fallidos: 0, ultimoCodigo: 204, ultimoOk: 1000 })
  })

  it('si falla (sin red, 429, 503) las guarda y reintenta con espera creciente', async () => {
    let t = 0, codigo = 0, llamadas = 0
    const q = crearCola({ enviar: async () => { llamadas++; return codigo }, ahora: () => t, almacen: almacenFalso() })
    q.agregar({ t: 1 })
    expect(await q.vaciar()).toBe(false)
    expect(q.estado()).toMatchObject({ enCola: 1, fallidos: 1, ultimoCodigo: 0, proximoIntento: 5000 })
    t = 1000; expect(await q.vaciar()).toBe(false); expect(llamadas).toBe(1) // todavía espera
    t = 5000; codigo = 429; expect(await q.vaciar()).toBe(false)
    expect(q.estado()).toMatchObject({ fallidos: 2, ultimoCodigo: 429, proximoIntento: 5000 + 10000 })
    t = 15000; codigo = 503; await q.vaciar()
    expect(q.estado().proximoIntento).toBe(15000 + 20000)
    t = 35000; codigo = 204
    expect(await q.vaciar()).toBe(true)
    expect(q.estado()).toMatchObject({ enCola: 0, fallidos: 0, proximoIntento: 0 })
  })

  it('el tope tira las más viejas y cuenta cuántas se perdieron', async () => {
    const q = crearCola({ enviar: async () => 0, tope: 3, almacen: almacenFalso() })
    for (let i = 1; i <= 5; i++) q.agregar({ t: i })
    expect(q.estado()).toMatchObject({ enCola: 3, perdidas: 2 })
    let visto
    const q2 = crearCola({ enviar: async (l) => { visto = l.map((m) => m.t); return 204 }, tope: 3, almacen: almacenFalso() })
    for (let i = 1; i <= 5; i++) q2.agregar({ t: i })
    await q2.vaciar()
    expect(visto).toEqual([3, 4, 5])
  })

  it('sobrevive a recargar la pestaña (sessionStorage) y respeta el tope al leerla', () => {
    const almacen = almacenFalso()
    const a = crearCola({ enviar: async () => 0, almacen })
    for (let i = 1; i <= 4; i++) a.agregar({ t: i })
    const b = crearCola({ enviar: async () => 0, tope: 2, almacen })
    expect(b.estado().enCola).toBe(2)
  })

  it('un 400 o 413 descarta ese lote (reintentarlo no lo arregla) y lo cuenta como perdido', async () => {
    const q = crearCola({ enviar: async () => 413, almacen: almacenFalso() })
    q.agregar({ t: 1 }); q.agregar({ t: 2 })
    await q.vaciar(true)
    expect(q.estado()).toMatchObject({ enCola: 0, perdidas: 2, ultimoCodigo: 413 })
  })

  it('manda en lotes de a lo más LOTE_MAX', async () => {
    const tam = []
    const q = crearCola({ enviar: async (l) => { tam.push(l.length); return 204 }, tope: 100, almacen: almacenFalso() })
    for (let i = 0; i < LOTE_MAX + 5; i++) q.agregar({ t: i })
    await q.vaciar(); await q.vaciar()
    expect(tam).toEqual([LOTE_MAX, 5])
  })

  it('al salir: lo que el navegador acepta se va; lo que no, se queda guardado', () => {
    const q = crearCola({ enviar: async () => 204, almacen: almacenFalso() })
    q.agregar({ t: 1 })
    q.salir(() => true)
    expect(q.estado().enCola).toBe(0)
    q.agregar({ t: 2 })
    q.salir(() => false)
    expect(q.estado()).toMatchObject({ enCola: 1, fallidos: 1 })
    q.salir(() => { throw new Error('beacon roto') })
    expect(q.estado().enCola).toBe(1)
  })

  it('un enviar que lanza cuenta como sin red, no escapa', async () => {
    const q = crearCola({ enviar: async () => { throw new Error('boom') }, almacen: almacenFalso() })
    q.agregar({ t: 1 })
    await expect(q.vaciar()).resolves.toBe(false)
    expect(q.estado().ultimoCodigo).toBe(0)
  })
})

describe('textoEstado', () => {
  const base = { enCola: 0, perdidas: 0, fallidos: 0, ultimoCodigo: null, ultimoOk: null, proximoIntento: 0 }
  it('dice en llano cómo va', () => {
    expect(textoEstado({ ...base, ultimoOk: 90_000 }, 100_000)).toBe('Enviando: la última hace 10 s')
    expect(textoEstado({ ...base, enCola: 4, fallidos: 2, ultimoCodigo: 0, proximoIntento: 108_000 }, 100_000)).toBe('Sin conexión: 4 en espera, reintento en 8 s')
    expect(textoEstado({ ...base, enCola: 4, fallidos: 1, ultimoCodigo: 429, proximoIntento: 130_000 }, 100_000)).toBe('Error 429: 4 en espera, reintento en 30 s')
    expect(textoEstado(base, 0, false)).toBe('Apagado: no se envía nada.')
  })
})

describe('cuadros solo mientras el mapa se mueve', () => {
  // rAF falso: `avanzar(t)` dispara el cuadro pendiente a la hora t.
  const reloj = () => {
    let pendiente = null, siguiente = 1
    return {
      pedir: (f) => { pendiente = f; return siguiente++ },
      soltar: () => { pendiente = null },
      avanzar(t) { const f = pendiente; pendiente = null; f?.(t) },
      hayPendiente: () => pendiente !== null,
    }
  }
  it('en reposo no pide ningún cuadro', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento(r)
    expect(r.hayPendiente()).toBe(false)
    expect(c.n()).toBe(0)
  })
  it('cuenta cuadros e intervalos entre empezar y parar, y al parar no deja nada pendiente', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento(r)
    c.empezar(); expect(r.hayPendiente()).toBe(true)
    r.avanzar(100); r.avanzar(116); r.avanzar(133)
    expect(c.n()).toBe(3)
    expect(c.intervalos().map(Math.round)).toEqual([16, 17])
    c.parar(); expect(r.hayPendiente()).toBe(false)
    r.avanzar(150); expect(c.n()).toBe(3)
  })
  it('empezar dos veces no duplica la cuenta (movestart y zoomstart juntos)', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento(r)
    c.empezar(); c.empezar(); r.avanzar(10); r.avanzar(26)
    expect(c.n()).toBe(2)
  })
  it('el hueco entre un movimiento y el siguiente no cuenta como cuadro lento', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento(r)
    c.empezar(); r.avanzar(1); r.avanzar(17); c.parar()
    c.empezar(); r.avanzar(60000); r.avanzar(60016)
    expect(c.intervalos().map(Math.round)).toEqual([16, 16])
  })
  it('reiniciar vacía la cuenta pero sigue midiendo si el mapa sigue en movimiento', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento(r)
    c.empezar(); r.avanzar(1); r.avanzar(17); c.reiniciar()
    expect(c.n()).toBe(0); expect(r.hayPendiente()).toBe(true)
    r.avanzar(33); expect(c.n()).toBe(1)
  })
  it('guarda a lo más `tope` intervalos', () => {
    const r = reloj(); const c = crearCuadrosEnMovimiento({ ...r, tope: 5 })
    c.empezar(); for (let i = 1; i <= 20; i++) r.avanzar(i * 16)
    expect(c.intervalos().length).toBe(5); expect(c.n()).toBe(20)
  })
})
