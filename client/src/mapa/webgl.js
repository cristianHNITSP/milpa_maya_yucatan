// ¿Este navegador da WebGL? Se pregunta UNA vez, al cargar. Sin él (aceleración gráfica apagada o
// equipo viejo) el mapa normal (MapLibre) no arranca: se usa el mapa básico en 2D (MapaBasico.jsx).
// El contexto de la prueba se suelta enseguida: los navegadores topan cuántos WebGL vivos hay.
export const HAY_WEBGL = (() => {
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  } catch { return false }
})()
