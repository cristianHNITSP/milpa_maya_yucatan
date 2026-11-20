// El gobernador (gobernador.js) con un mapa FALSO y un reloj virtual: cada cuadro cuesta lo que la prueba
// diga. Así se comprueba que baja la calidad cuando el equipo no da y que la DEVUELVE cuando se desahoga,
// sin GPU ni dispositivos (pedido: «¿cómo checamos que suba de nuevo?»).   npx vitest run src/mapa/gobernador.test.js
import { beforeAll, describe, expect, it, vi } from 'vitest'

let reloj = 0
let gob
beforeAll(async () => {
  // Lo mínimo del navegador que leen gama.js, sinGpu.js y preferencias.js al cargarse (sin `document`:
  // sinGpu da false, como en un aparato con GPU; el perfil queda en el de computadora).
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  vi.stubGlobal('devicePixelRatio', 1)
  vi.spyOn(performance, 'now').mockImplementation(() => reloj)
  gob = await import('./gobernador.js')
})

function mapaFalso() {
  const m = { dpr: 1, costo: 1, _moving: true, painter: null, on() {}, triggerRepaint() {},
    getPixelRatio() { return this.dpr }, setPixelRatio(d) { this.dpr = d },
    _render() { reloj += m.costo } } // lo que tarda el cuadro en el hilo principal
  gob.gobernarResolucion(m, () => 60)
  return m
}
/** `n` cuadros moviéndose, uno cada `cada` ms, de los que `costo` ms son del procesador. */
function cuadros(m, n, cada, costo) {
  m.costo = costo
  for (let i = 0; i < n; i++) { reloj += cada - costo; m._render(0) }
}

describe('gobernador', () => {
  it('procesador saturado: dibuja menos árboles y no toca la resolución', () => {
    const m = mapaFalso()
    cuadros(m, 300, 100, 60) // 10 cuadros por segundo, casi todo en el procesador
    expect(gob.gobierno.arboles).toBe(0.35)
    expect(gob.enMovimiento.escala).toBe(1)
    expect(m.dpr).toBe(1)
  })

  it('el procesador se desahoga: vuelve a dibujar todos los árboles', () => {
    const m = mapaFalso()
    gob.gobierno.arboles = 0.35
    cuadros(m, 4000, 1000 / 60, 1)
    expect(gob.gobierno.arboles).toBe(1)
  })

  it('gráfica saturada: baja la escala de lo pesado hasta su piso y luego los árboles', () => {
    const m = mapaFalso()
    gob.gobierno.arboles = 1
    cuadros(m, 400, 60, 2) // lento, pero el procesador casi no trabaja
    expect(gob.enMovimiento.escala).toBe(0.75) // el piso en la computadora con GPU (gama.js)
    expect(gob.gobierno.arboles).toBeLessThan(1)
  })

  it('la gráfica se desahoga: la escala y los árboles vuelven solos', () => {
    const m = mapaFalso()
    cuadros(m, 8000, 1000 / 60, 1)
    expect(gob.gobierno.arboles).toBe(1)
    expect(gob.enMovimiento.escala).toBe(1)
    expect(gob.gobierno.decision).toMatch(/Va bien|calidad ya está al máximo|subió/)
  })

  it('gráfica saturada: lo PRIMERO que cede es el detalle de los modelos (polígonos)', () => {
    gob.restablecerRendimiento()
    const m = mapaFalso()
    cuadros(m, 30, 60, 2) // una ventana mala, por la gráfica
    expect(gob.gobierno.detalle).toBe(0.8)
    expect(gob.enMovimiento.escala).toBe(1) // la resolución todavía no se tocó
  })

  it('procesador saturado con los árboles al mínimo: cede el ritmo de las animaciones y luego el detalle', () => {
    gob.restablecerRendimiento()
    const m = mapaFalso()
    gob.gobierno.arboles = 0.35
    cuadros(m, 400, 100, 60)
    expect(gob.gobierno.ritmo).toBe(0.5)
    expect(gob.gobierno.detalle).toBeLessThan(1)
  })

  it('el equipo se desahoga: vuelven el ritmo y el detalle', () => {
    const m = mapaFalso()
    cuadros(m, 12000, 1000 / 60, 1)
    expect(gob.gobierno.ritmo).toBe(1)
    expect(gob.gobierno.detalle).toBe(1)
  })
})
