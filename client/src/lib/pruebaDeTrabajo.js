import { apiFetch } from '@/lib/apiCliente'

/**
 * La prueba de trabajo del registro (backend: app/auth/antiabuso.py). Pide un reto y busca un número `nonce`
 * tal que SHA-256("id:nonce") empiece con `dificultad` bits en cero (≈65 mil intentos, menos de un segundo).
 * Le cuesta un instante a una persona y mucho a quien crea cuentas en masa. Devuelve `{ reto, nonce }`.
 */
const bitsEnCero = (bytes) => {
  let n = 0
  for (const b of bytes) { if (b === 0) { n += 8; continue } n += Math.clz32(b) - 24; break }
  return n
}

export async function resolverReto() {
  const { reto, id, dificultad } = await apiFetch('/api/auth/reto')
  const enc = new TextEncoder()
  for (let nonce = 0; ; nonce++) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${id}:${nonce}`)))
    if (bitsEnCero(h) >= dificultad) return { reto, nonce }
    if (nonce % 4000 === 3999) await new Promise((r) => setTimeout(r, 0)) // deja respirar a la pantalla
  }
}
