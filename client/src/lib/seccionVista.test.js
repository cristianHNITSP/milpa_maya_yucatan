// El envío de secciones: antirrebote de 1 s, sin repetir la misma seguida.
//   npx vitest run src/lib/seccionVista.test.js
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./apiCliente', () => ({ apiFetch: vi.fn(() => Promise.resolve()) }))
vi.mock('./sesion', () => ({ useAuth: vi.fn() }))
import { crearEnvio } from './seccionVista.js'

describe('crearEnvio', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('espera 1 s quieta la sección antes de mandarla', () => {
    const enviar = vi.fn()
    const e = crearEnvio(enviar)
    e.pedir('mapa')
    vi.advanceTimersByTime(999)
    expect(enviar).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(enviar).toHaveBeenCalledExactlyOnceWith('mapa')
  })
  it('las pestañas que se cruzan de paso no se mandan', () => {
    const enviar = vi.fn()
    const e = crearEnvio(enviar)
    e.pedir('admin-usuarios'); vi.advanceTimersByTime(300)
    e.pedir('admin-catalogo'); vi.advanceTimersByTime(300)
    e.pedir('admin-auditoria'); vi.advanceTimersByTime(1000)
    expect(enviar.mock.calls).toEqual([['admin-auditoria']])
  })
  it('no repite la misma seguida, pero sí tras otra distinta', () => {
    const enviar = vi.fn()
    const e = crearEnvio(enviar)
    e.pedir('mapa'); vi.advanceTimersByTime(1000)
    e.pedir('mapa'); vi.advanceTimersByTime(1000)
    e.pedir('perfil'); vi.advanceTimersByTime(1000)
    e.pedir('mapa'); vi.advanceTimersByTime(1000)
    expect(enviar.mock.calls.map((c) => c[0])).toEqual(['mapa', 'perfil', 'mapa'])
  })
  it('cancelar y olvidar', () => {
    const enviar = vi.fn()
    const e = crearEnvio(enviar)
    e.pedir('mapa'); e.cancelar(); vi.advanceTimersByTime(2000)
    expect(enviar).not.toHaveBeenCalled()
    e.pedir('mapa'); vi.advanceTimersByTime(1000)
    e.olvidar()
    e.pedir('mapa'); vi.advanceTimersByTime(1000)
    expect(enviar).toHaveBeenCalledTimes(2)
  })
})
