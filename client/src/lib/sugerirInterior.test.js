import { describe, expect, it } from 'vitest'
import { claseNormalizada, sugerirInterior } from './catalogoCampos'

// Lo que devuelve GET /api/catalogo/diccionario en `tablas_tubo` (dos filas bastan).
const dic = {
  tablas_tubo: [
    { id: 'pvc_ingles', titulo: 'PVC hidráulico, serie inglesa', material: 'pvc', fabricante: 'Amanco Wavin', fuente: 'https://x/pvc.pdf', aproximado: false,
      filas: [{ clase: 'RD 26', nominal_mm: 50, nominal_pulg: 2, interior_mm: 55.2 }] },
    { id: 'pead', titulo: 'Polietileno de alta densidad (PEAD)', material: 'pead', fabricante: 'Amanco Wavin', fuente: 'https://x/pead.pdf', aproximado: true,
      filas: [{ clase: 'RD 11', nominal_mm: 50, nominal_pulg: 2, interior_mm: 49.3 }] },
  ],
}

describe('la clase de presión escrita de varias maneras', () => {
  it.each([['RD-26', 'RD 26'], ['sdr 11', 'RD 11'], ['Sch 40', 'Cédula 40'], ['Cédula 40', 'Cédula 40'], ['C-7', 'Clase 7'], ['Irr', 'Irr'], ['SDR 32,5', 'RD 32.5']])('%s → %s', (a, b) => {
    expect(claseNormalizada(a)).toBe(b)
  })
  it('una cifra sola o nada no es clase', () => {
    expect(claseNormalizada('26')).toBeNull()
    expect(claseNormalizada('')).toBeNull()
  })
})

describe('la sugerencia del diámetro interior', () => {
  it('PVC de 2 pulgadas RD-26 sugiere 55.2 mm con su origen', () => {
    const s = sugerirInterior(dic, { material: 'pvc', diametro_nominal_pulg: '2', clase_presion: 'RD-26' })
    expect(s.interior_mm).toBe(55.2)
    expect(s.texto).toBe('según la tabla de Amanco Wavin, PVC hidráulico, serie inglesa RD 26: 55.2 mm')
  })
  it('en PEAD dice que es aproximado', () => {
    const s = sugerirInterior(dic, { material: 'pead', diametro_nominal_pulg: 2, clase_presion: 'SDR 11' })
    expect(s.interior_mm).toBe(49.3)
    expect(s.aproximado).toBe(true)
    expect(s.texto).toContain('aproximado')
  })
  it('sin clase, sin nominal, otro material, fuera de tabla o sin diccionario: nada', () => {
    expect(sugerirInterior(dic, { material: 'pvc', diametro_nominal_pulg: 2 })).toBeNull()
    expect(sugerirInterior(dic, { material: 'pvc', clase_presion: 'RD 26' })).toBeNull()
    expect(sugerirInterior(dic, { material: 'manguera', diametro_nominal_pulg: 2, clase_presion: 'RD 26' })).toBeNull()
    expect(sugerirInterior(dic, { material: 'pvc', diametro_nominal_pulg: 3, clase_presion: 'RD 26' })).toBeNull()
    expect(sugerirInterior(null, { material: 'pvc', diametro_nominal_pulg: 2, clase_presion: 'RD 26' })).toBeNull()
  })
})
