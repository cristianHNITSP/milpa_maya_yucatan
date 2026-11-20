// ¿Este navegador da WebGL? Se pregunta UNA vez, al cargar. Sin él (aceleración gráfica apagada o
// equipo viejo) el mapa normal (MapLibre) no arranca: se usa el mapa básico en 2D (MapaBasico.jsx).
// La prueba es la única de lib/equipo.js (antes esta hacía la suya y la soltaba con loseContext, que también
// cuenta para el tope de contextos de la página).
import { EQUIPO } from '@/lib/equipo'

export const HAY_WEBGL = EQUIPO.hayWebgl
