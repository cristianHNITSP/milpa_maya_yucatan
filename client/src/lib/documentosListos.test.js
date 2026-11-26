import { describe, expect, it } from 'vitest'
import { marcarDescargado, marcarListo, sinBajarAhora } from './documentosListos'

describe('documentos listos sin descargar', () => {
  it('un documento listo queda pendiente hasta que se descarga', () => {
    marcarListo(7)
    expect(sinBajarAhora().has(7)).toBe(true)
    marcarDescargado(7)
    expect(sinBajarAhora().has(7)).toBe(false)
  })
  it('descargar algo que no estaba pendiente no cambia el conjunto', () => {
    marcarListo(1)
    const antes = sinBajarAhora()
    marcarDescargado(99)
    expect(sinBajarAhora()).toBe(antes)
    marcarDescargado(1)
  })
})
