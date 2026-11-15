import { Highlight } from '@/components/devl/highlighter'

/**
 * Un texto con lo importante pasado con marcador (Highlighter de devl): lo que va entre `**`
 * se marca, una frase tras otra. `tono`: aviso (ámbar), peligro, bien o info.
 * «Falta tu pozo (**obligatorio**): toca el mapa donde está.»
 */
export function Marcado({ texto, tono = 'aviso', retraso = 0.25 }) {
  if (typeof texto !== 'string' || !texto.includes('**')) return texto
  let k = 0
  return texto.split(/\*\*(.+?)\*\*/).map((parte, i) => (i % 2
    ? <Highlight key={i} color={tono} delay={retraso + 0.35 * k++} className="font-medium">{parte}</Highlight>
    : parte))
}

/** El mismo texto sin las marcas (para leerlo en voz alta o en un `aria-label`). */
export const sinMarcas = (texto) => (typeof texto === 'string' ? texto.replaceAll('**', '') : texto)
