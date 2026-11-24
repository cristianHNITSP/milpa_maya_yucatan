import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/apiCliente'
import { TIERRAS } from '@/lib/estadoParcela'

// El catálogo manda (qué tipos hay, en qué orden, cuáles están activos); las palabras del campo de
// TIERRAS se conservan para los ids que ya conocemos. Si la red falla o no hay catálogo, quedan las fijas.
const PALABRAS = new Map(TIERRAS.map(([, nombre, clave]) => [clave, nombre]))
let cache = null

/** Los tipos de tierra `[id, nombre, clave, como_se_reconoce]` de `/api/parcelas/texturas-suelo`, de la más suelta a la más pesada. */
export function useTierras() {
  const [tierras, setTierras] = useState(() => cache ?? TIERRAS)
  useEffect(() => {
    if (cache) return undefined
    let vivo = true
    apiFetch('/api/parcelas/texturas-suelo').then((r) => {
      if (!r?.texturas?.length) return
      cache = r.texturas.map((t) => [t.id, PALABRAS.get(t.clave) ?? t.nombre, t.clave, t.como_se_reconoce])
      if (vivo) setTierras(cache)
    }).catch(() => {})
    return () => { vivo = false }
  }, [])
  return tierras
}
