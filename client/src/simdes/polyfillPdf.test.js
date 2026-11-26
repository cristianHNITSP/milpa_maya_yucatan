import { describe, expect, it } from 'vitest'
import { soportaPdfjs } from './polyfillPdf'

const IPHONE16 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1'
const IPHONE17 = IPHONE16.replace('16_7', '17_4').replace('16.6', '17.4')
const IPAD_MAC16 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15'
const g = { Worker() {}, ReadableStream() {}, structuredClone() {} }

describe('soportaPdfjs', () => {
  it('iOS 16 no, iOS 17 sí', () => { expect(soportaPdfjs(IPHONE16, 5, g)).toBe(false); expect(soportaPdfjs(IPHONE17, 5, g)).toBe(true) })
  it('iPad que se anuncia como Mac: por la versión de Safari', () => { expect(soportaPdfjs(IPAD_MAC16, 5, g)).toBe(false); expect(soportaPdfjs(IPAD_MAC16, 0, g)).toBe(true) })
  it('sin un rasgo, no', () => { expect(soportaPdfjs('Mozilla/5.0 (X11; Linux)', 0, { ...g, structuredClone: undefined })).toBe(false) })
})
