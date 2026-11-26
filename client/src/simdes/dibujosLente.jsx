/* Las cuatro ilustraciones de las familias de la lente del mapa (LenteMapa.jsx), de 44 px.
   Método de docs/metodologia-ilustraciones-pdf.md: cada una contesta UNA pregunta, enseña el mecanismo (no el
   nombre) y gasta el énfasis en un solo lugar; lo demás va sobrio. Perspectiva oblicua «de gabinete» (§4.1: el
   frente sin deformar, la profundidad sube a la derecha), luz por caras (§4.2: arriba claro, frente medio, lado
   en sombra) con tintes OPACOS, línea fina de tinta, sin texto dentro del dibujo (el nombre va en la pastilla).
   Solo tokens del tema (`var(--…)`, `white` y `black` como mezcla): en las tres paletas y en blanco y negro se
   distinguen por la luz de sus caras. Van sobre una ficha clara en los dos temas (como las chinchetas). */

const INK = 'color-mix(in srgb, black 70%, white)'
const FICHA = 'color-mix(in srgb, white 90%, var(--tierra))'
// Las tres caras de un prisma con una luz fija: arriba, frente, costado.
const arriba = (c) => `color-mix(in srgb, ${c} 62%, white)`
const frente = (c) => `color-mix(in srgb, ${c} 88%, white)`
const lado = (c) => `color-mix(in srgb, ${c} 62%, black)`
// Los dibujos van sobre una ficha clara en los dos temas: lo neutro sale de black/white, no de --foreground (que se invierte en oscuro).
const MANZANA = 'color-mix(in srgb, black 55%, white)'
const linea = { stroke: INK, strokeWidth: 0.7, strokeLinejoin: 'round' }

function Lienzo({ children, titulo }) {
  return (
    <svg viewBox="0 0 44 44" className="absolute inset-0 size-full" role="img" aria-label={titulo}>
      <rect width="44" height="44" fill={FICHA} />
      {children}
    </svg>
  )
}

/* ¿Dónde está lo mío y qué lleva?
   Un lote sobre su tierra: su contorno con las cuatro esquinas que tocaste (el ÚNICO énfasis, en el color
   principal) y dentro las líneas del goteo en azul agua. */
export function DibujoParcela() {
  return (
    <Lienzo titulo="Una parcela marcada con sus cuatro esquinas y el goteo">
      <polygon points="28,32 40,22 40,13 28,23" fill={lado('var(--tierra)')} {...linea} />
      <polygon points="4,23 28,23 28,32 4,32" fill={frente('var(--tierra)')} {...linea} />
      <polygon points="4,23 28,23 40,13 16,13" fill={arriba('var(--success)')} {...linea} />
      <polygon points="9,21 24,21 32,15 17,15" fill="color-mix(in srgb, var(--primary) 26%, transparent)" stroke="var(--primary)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M11.6 19H26.6M14.3 17H29.3" stroke="var(--agua)" strokeWidth="1" strokeLinecap="round" />
      {[[9, 21], [24, 21], [32, 15], [17, 15]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" fill="white" stroke="var(--primary)" strokeWidth="1.2" />)}
    </Lienzo>
  )
}

/* ¿Cómo es el monte, la tierra y el agua?
   Un bloque cortado de frente (§4.3): arriba el monte y un cenote, abajo la tierra, la laja y el nivel del
   agua. El énfasis es el agua (el cenote y su nivel en el corte); el monte queda en verde sobrio. */
export function DibujoTerreno() {
  const agua = 'color-mix(in srgb, var(--agua) 55%, white)'
  return (
    <Lienzo titulo="Un bloque de terreno cortado: monte, tierra, laja y el nivel del agua">
      <polygon points="28,34 40,24 40,12 28,22" fill={lado('var(--tierra)')} {...linea} />
      <polygon points="4,22 28,22 28,27 4,27" fill={frente('var(--tierra)')} {...linea} />
      <polygon points="4,27 28,27 28,34 4,34" fill="color-mix(in srgb, black 28%, white)" {...linea} />
      <polygon points="28,30 40,20 40,24 28,34" fill={agua} />
      <polygon points="4,30 28,30 28,34 4,34" fill={agua} />
      <path d="M4 30H28L40 20" fill="none" stroke="var(--agua)" strokeWidth="1.4" strokeLinejoin="round" />
      <polygon points="4,22 28,22 40,12 16,12" fill={arriba('var(--success)')} {...linea} />
      <ellipse cx="29" cy="16.6" rx="5.4" ry="2.2" fill="var(--agua)" {...linea} />
      <path d="M12 19.2V14.5" stroke={lado('var(--tierra)')} strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="12" cy="11.4" r="5.2" fill={lado('var(--success)')} {...linea} />
      <circle cx="10.4" cy="9.8" r="2.4" fill={arriba('var(--success)')} />
      <circle cx="20" cy="15.8" r="3" fill={lado('var(--success)')} {...linea} />
      <circle cx="19" cy="14.8" r="1.3" fill={arriba('var(--success)')} />
    </Lienzo>
  )
}

/* ¿Dónde hay gente y comercio cerca?
   Dos construcciones sobre su manzana, con volumen; el negocio lleva la marca de lugar en dorado (el ÚNICO
   énfasis) y la casa queda en tierra, sobria. */
export function DibujoPueblos() {
  return (
    <Lienzo titulo="Una casa y un negocio con su marca de lugar">
      <polygon points="28,38 40,29 40,23 28,32" fill={lado(MANZANA)} {...linea} />
      <polygon points="4,32 28,32 28,38 4,38" fill={frente(MANZANA)} {...linea} />
      <polygon points="4,32 28,32 40,23 16,23" fill={arriba(MANZANA)} {...linea} />
      {/* la casa */}
      <polygon points="18,29 22,26 22,17 18,20" fill={lado('var(--tierra)')} {...linea} />
      <polygon points="8,20 18,20 18,29 8,29" fill={frente('var(--tierra)')} {...linea} />
      <polygon points="8,20 18,20 22,17 12,17" fill={arriba('var(--tierra)')} {...linea} />
      <rect x="11" y="24" width="3.4" height="5" fill={lado('var(--tierra)')} />
      {/* el negocio */}
      <polygon points="30,29 34,26 34,12 30,15" fill={lado('var(--primary)')} {...linea} />
      <polygon points="21,15 30,15 30,29 21,29" fill={frente('var(--primary)')} {...linea} />
      <polygon points="21,15 30,15 34,12 25,12" fill={arriba('var(--primary)')} {...linea} />
      <rect x="22.8" y="19" width="2.4" height="2.4" fill="white" />
      <rect x="26" y="19" width="2.4" height="2.4" fill="white" />
      <path d="M25.5 11.4C22.6 8.2 21 6.4 21 5.1a4.5 4.5 0 0 1 9 0c0 1.3-1.6 3.1-4.5 6.3z" fill="var(--oro)" stroke={INK} strokeWidth="0.8" strokeLinejoin="round" />
      <circle cx="25.5" cy="5.2" r="1.6" fill="white" />
    </Lienzo>
  )
}

/* ¿Cuánta agua llega del cielo y cómo es el suelo que la recibe?
   La nube y su lluvia caen sobre un bloque de suelo con su estrato: el énfasis es la lluvia (agua) y el
   charco que se forma; la nube y la tierra quedan sobrias. */
export function DibujoClima() {
  const nube = 'color-mix(in srgb, black 16%, white)'
  const gotas = [[16.5, 17.6, 15.2, 22.6], [22.5, 18.2, 21.2, 23.2], [28.5, 17.6, 27.2, 22.6]]
  return (
    <Lienzo titulo="Una nube que llueve sobre un bloque de suelo">
      <polygon points="28,40 38,32 38,22 28,30" fill={lado('var(--tierra)')} {...linea} />
      <polygon points="6,30 28,30 28,40 6,40" fill={frente('var(--tierra)')} {...linea} />
      <path d="M6 35H28L38 27" fill="none" stroke={lado('var(--tierra)')} strokeWidth="0.8" />
      <polygon points="6,30 28,30 38,22 16,22" fill={arriba('var(--tierra)')} {...linea} />
      <ellipse cx="24" cy="26" rx="4.6" ry="1.5" fill="var(--agua)" {...linea} />
      {gotas.map(([x1, y1, x2, y2]) => <path key={x1} d={`M${x1} ${y1}L${x2} ${y2}`} stroke="var(--agua)" strokeWidth="1.8" strokeLinecap="round" />)}
      <g fill={nube} stroke={INK} strokeWidth="1.5" strokeLinejoin="round">
        <circle cx="14" cy="10.6" r="4.4" /><circle cx="21.4" cy="8.4" r="5.4" /><circle cx="28.4" cy="11.2" r="4" /><rect x="11" y="10.6" width="21.6" height="5.2" rx="2.6" />
      </g>
      <g fill={nube}>
        <circle cx="14" cy="10.6" r="4.4" /><circle cx="21.4" cy="8.4" r="5.4" /><circle cx="28.4" cy="11.2" r="4" /><rect x="11.8" y="10.6" width="19.8" height="4.4" rx="2.2" />
      </g>
    </Lienzo>
  )
}

export const DIBUJOS = { parcela: DibujoParcela, terreno: DibujoTerreno, pueblos: DibujoPueblos, clima: DibujoClima }
