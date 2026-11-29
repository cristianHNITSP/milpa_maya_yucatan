import { describe, expect, it } from 'vitest'
import { CAMBIOS_TERMINOS, debeAceptarTerminos } from './terminos.js'

describe('debeAceptarTerminos', () => {
  it('pide aceptar a una cuenta con versión vieja', () => {
    expect(debeAceptarTerminos({ tipo: 'usuario', terminos: { debe_aceptar: true } })).toBe(true)
  })
  it('no pide nada si ya aceptó, si no hay dato o si no hay sesión', () => {
    expect(debeAceptarTerminos({ tipo: 'usuario', terminos: { debe_aceptar: false } })).toBe(false)
    expect(debeAceptarTerminos({ tipo: 'usuario' })).toBe(false)
    expect(debeAceptarTerminos(null)).toBe(false)
  })
  it('nunca al invitado', () => {
    expect(debeAceptarTerminos({ tipo: 'invitado', terminos: { debe_aceptar: true } })).toBe(false)
  })
  it('el texto de cambios menciona la sección nueva y no usa rayas ni puntos medios', () => {
    expect(CAMBIOS_TERMINOS.join(' ')).toContain('Equipos y datos de terceros')
    expect(CAMBIOS_TERMINOS.join(' ')).not.toMatch(/[—·]/)
  })
})
