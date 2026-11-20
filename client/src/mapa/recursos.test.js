// La holgura del equipo (recursos.js): cómo se lee una ventana medida y que mande la MEDIANA, no un tirón suelto.
//   npx vitest run src/mapa/recursos.test.js
import { beforeAll, describe, expect, it, vi } from 'vitest'

let r
beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  r = await import('./recursos.js')
})

describe('holguraDeVentana', () => {
  it('por la carga del cuadro, no por el intervalo de la pantalla', () => {
    // 60 Hz: el intervalo es 16.7 aunque el cuadro cueste 4 ms: sobra.
    expect(r.holguraDeVentana(16.7, 4, null, 16.7)).toBeGreaterThan(0.7)
    expect(r.holguraDeVentana(16.7, 12, null, 16.7)).toBeLessThan(0.3)
  })
  it('manda lo más pesado: procesador o gráfica', () => {
    expect(r.holguraDeVentana(16.7, 3, 15, 16.7)).toBeLessThan(0.15)
  })
  it('si el cuadro se pasa de largo, como mucho 0.25', () => {
    expect(r.holguraDeVentana(40, 2, null, 16.7)).toBeLessThanOrEqual(0.25)
  })
})

describe('holgura', () => {
  it('hasta tener medidas manda la partida; luego la mediana (un tirón no la tumba)', () => {
    expect(r.holgura()).toBe(r.PARTIDA)
    for (const cpu of [3, 3, 14, 3, 3]) r.registrarVentana(16.7, cpu, null, 16.7)
    expect(r.holgura()).toBeGreaterThan(0.7)
  })
  it('un lienzo perdido la deja en 0', () => {
    r.anotarPerdida()
    expect(r.holgura()).toBe(0)
  })
})
