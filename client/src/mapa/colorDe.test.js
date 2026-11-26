import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Sin jsdom (no está instalado): un DOM de mentira con lo mínimo que toca colorDe.
// Un valor inválido se ignora, como en el navegador, y el color calculado cae al heredado.
const HEREDADO = 'rgb(9, 8, 7)'
let spans, anexados, lienzos

function falso() {
  spans = []; anexados = 0; lienzos = 0
  const ctx = { clearRect() {}, fillRect() { this.px = this.fillStyle.match(/\d+/g).map(Number) }, getImageData() { return { data: this.px } } }
  globalThis.document = {
    createElement(t) {
      if (t === 'canvas') { lienzos++; return { getContext: () => ctx } }
      let color = ''
      const el = { hidden: false, isConnected: false, style: { get color() { return color }, set color(v) { if (v === '' || !String(v).includes('invalido')) color = v } } }
      spans.push(el); return el
    },
    body: { append(el) { el.isConnected = true; anexados++ } },
  }
  globalThis.getComputedStyle = (el) => ({ color: el.style.color || HEREDADO })
}

describe('colorDe: una sola muestra oculta y persistente', () => {
  let colorDe
  beforeEach(async () => { vi.resetModules(); falso(); ({ colorDe } = await import('./colorDe')) })
  afterEach(() => { delete globalThis.document; delete globalThis.getComputedStyle })

  it('reutiliza el mismo span oculto y lo mete al body una sola vez', () => {
    colorDe('rgb(1, 2, 3)'); colorDe('rgb(4, 5, 6)'); colorDe('rgb(7, 8, 9)')
    expect(spans).toHaveLength(1)
    expect(anexados).toBe(1)
    expect(spans[0].hidden).toBe(true)
    expect(lienzos).toBe(1)
  })
  it('devuelve el color pedido en rgb()', () => {
    expect(colorDe('rgb(10, 20, 30)')).toBe('rgb(10, 20, 30)')
    expect(colorDe('rgb(40, 50, 60)')).toBe('rgb(40, 50, 60)')
  })
  it('un valor inválido da el color heredado, no el de la llamada anterior', () => {
    colorDe('rgb(1, 2, 3)')
    expect(colorDe('invalido')).toBe(HEREDADO)
  })
  it('si la muestra sale del documento, crea otra', () => {
    colorDe('rgb(1, 2, 3)')
    spans[0].isConnected = false
    colorDe('rgb(1, 2, 3)')
    expect(spans).toHaveLength(2)
    expect(anexados).toBe(2)
  })
})
