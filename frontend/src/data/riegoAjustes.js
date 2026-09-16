// Todo lo que decide CUÁNDO y de QUÉ TAMAÑO se ven los íconos de riego en el
// mapa (goteros, aspersores, equipo) y el ícono por celda de mecate — antes
// repartido como literales sueltos dentro de las capas de MapView.jsx.
// Mismo espíritu que data/arbolesAjustes.js: un solo sitio para tocar estos
// números a mano.
//
// ── CUIDADO al tocar esto ────────────────────────────────────────────────
//
// Estos arreglos se usan como las PARADAS de una expresión `interpolate` de
// MapLibre — `['interpolate', ['linear'], ['zoom'], ...ESTE_ARREGLO]` — y
// esa expresión la valida el MOTOR DE MAPLIBRE EN TIEMPO DE EJECUCIÓN, no
// `eslint` ni `npm run build`. Ya pasó una vez, con el desaparecido
// `ESPACIADO_GOTEROS_CERCA`: envolver la expresión en otra cosa
// (`['max', ['interpolate', …], 34]`) hizo que MapLibre la RECHAZARA
// ("zoom expression may only be used as input to a top-level step or
// interpolate expression"), `addLayer` lanzó, y la capa entera dejó de
// existir — sin ningún aviso en el build. Mientras cada arreglo de aquí siga
// siendo una lista plana `[zoom1, valor1, zoom2, valor2, …]` (números
// PARES, zoom siempre creciente) y se use con `...`, es seguro. NO envolver
// la expresión resultante en otra función.

// ── Goteros ("riego-gotas-lejos"/"riego-gotas") ──────────────────────────

// Desde qué zoom cambia de "una gota por cinta" (lejos) a "un gotero por
// gotero, a su distancia real" (cerca). Las dos capas se reparten esta
// misma frontera con maxzoom/minzoom — ver su uso en MapView.jsx.
export const UMBRAL_ZOOM_GOTEROS = 18;

// Tamaño del ícono ÚNICO por cinta (modo lejos, antes del umbral de arriba).
// GRANDE a propósito: es la única marca que dice "esta tira se riega por
// goteo". A 0.7 quedaba como una mota.
export const TAMANO_ICONO_GOTEROS_LEJOS = [14, 0.35, 18, 0.6];

// La separación en PÍXELES entre goteros (`ESPACIADO_GOTEROS_CERCA`) se
// retiró: era la causa de "los goteros se ven en diagonal". Al medir el
// punteado en píxeles y contarlo desde el primer vértice de CADA cinta,
// cada una tenía su propia fase, y con el borde de la parcela oblicuo a los
// mecates el gotero k de cada cinta quedaba escalonado — la vista los unía
// en una raya diagonal, y al cambiar el zoom la fase se movía ("después de
// un tiempo se arreglan solos"). Ahora los goteros son geometría de puntos
// sobre una rejilla en METROS común a la parcela: utils/goterosAlineados.js
// tiene el paso, el techo de puntos y el porqué.

// Tamaño del ícono por gotero (modo cerca). Ya no hace falta contenerlos —
// con el suelo de separación de arriba no se amontonan.
export const TAMANO_ICONO_GOTEROS_CERCA = [18, 0.45, 21, 1.1];

// ── Aspersores ("riego-emisores-lejos"/"riego-emisores") ────────────────

// Desde qué zoom cambia de "colisionan y se esconden los que se pisan"
// (lejos, un aspersor por zona) a "todos, grandes y sin ocultarse" (cerca,
// la posición final de cada pieza).
export const UMBRAL_ZOOM_ASPERSORES = 17;

// Más chicos que antes (iban 0.55 → 0.9 y 1.0 → 1.9), y NO porque el
// aspersor importe menos: el dibujo cambió de tamaño útil.
//
// El de perfil ocupaba una franja estrecha en medio del lienzo (tubo,
// cabeza y un chorro), así que a escala 1.9 seguía leyéndose como una pieza.
// El de arriba llena el lienzo entero —el círculo que moja va hasta el
// borde, ver `abanico` en utils/spritesRiego.js— y a la misma escala pasó a
// ser un disco de ~77 px que se comía la parcela: en la verificación en
// navegador, 16 aspersores tapaban el reparto de mecates y las cintas.
//
// Con estos valores el disco mide lo que medía la figura de perfil, así que
// se sigue pudiendo señalar con el dedo sin tapar lo de debajo.
export const TAMANO_ICONO_ASPERSORES_LEJOS = [13, 0.3, 17, 0.5];

// Mismo techo que el equipo, y por lo mismo: de z21 en adelante el disco mide
// los ~4 m que moja un aspersor de verdad (z21, escala 1.2 → 58 px → 4.0 m;
// z22, 2.4 → 115 px → 4.0 m). Antes se quedaba clavado en 50 px a cualquier
// zoom, así que al acercarse ENCOGÍA respecto al terreno y el círculo dejaba
// de decir dónde cae el agua.
export const TAMANO_ICONO_ASPERSORES_CERCA = [17, 0.55, 20, 1.05, 21, 1.2, 22, 2.4];

// ── Equipo (bomba, controlador, paneles) ─────────────────────────────────

// CLARAMENTE más grande que un emisor — es lo MÁS grande del mapa a
// propósito: son las piezas que hay que comprar y colocar, y antes se
// perdían entre los emisores (iba de 1.0 a 2.0, casi el mismo tamaño que
// los aspersores de 1.0 a 1.9 — no se distinguían).
// Un gotero ya no es un dibujo de 48 px parado: es una mancha vista desde
// arriba de 16 px, pegada al suelo. Mismos rangos, otra escala.

// Exponencial en la capa (ver MapView.jsx): de z18 a z22 se duplica por
// nivel, que es lo que crece el terreno, así la fila de paneles no ocupa
// tres mecates. Por debajo de z18 se queda legible.
// ── Y con TECHO: a partir de z21, el tamaño que la pieza mide de verdad ──
//
// Reportado con captura: "si hago mucho zoom in los tamaños se desproporcionan
// mucho, la bomba se ve inmensa". Iba `[14, 0.4, 18, 0.8, 22, 12.8]`, o sea
// duplicando por nivel desde z18 hasta z22. Duplicar por nivel es exactamente
// "quedarse del mismo tamaño EN METROS", así que lo que hacía no era crecer:
// era mantener un tamaño fijo en el terreno. El problema es CUÁL.
//
// La cuenta (lienzo del sprite 96 px con `pixelRatio: 2` = 48 px CSS; a 21° de
// latitud, metros por píxel = 146 130 / 2^z):
//
//     z18, escala 0.8  →  38 px  →  21.4 m de ancho
//     z22, escala 12.8 → 614 px  →  21.4 m de ancho   ← la bomba inmensa
//
// Una bomba con su brocal mide unos 3 m, no 21. Lo que hacía falta no era
// quitar el crecimiento —sin él, al acercarte la pieza se encoge respecto al
// terreno— sino anclarlo al tamaño REAL:
//
//     z21, escala 0.9  →  43 px  →  3.0 m      z22, escala 1.8 → 86 px → 3.0 m
//
// Por debajo de z21 manda la legibilidad (3 m serían 5 px a z18, invisibles) y
// el tamaño se queda en los 38 px de pantalla de siempre; de z21 en adelante
// manda el terreno. El cruce cae solo en z20.8, que es donde las dos curvas se
// encuentran — no hay que elegirlo a mano.
export const TAMANO_ICONO_EQUIPO = [14, 0.4, 18, 0.8, 21, 0.9, 22, 1.8];

// ── Ícono por celda de mecate (color + glifo de cultivo/método) ─────────

export const TAMANO_ICONO_MECATE = [15, 0.22, 19, 0.42];

// ── Claro de árboles alrededor del equipo ────────────────────────────────
//
// Los árboles se aplastan bajo el contorno de la parcela (APLASTADO_GLSL,
// utils/arbolesImpostores.js), pero el equipo se planta en el hueco de al
// lado del pozo, normalmente FUERA de ese contorno — y ahí el monte se
// quedaba de pie encima de los paneles. Reportado con captura: "el área
// donde están los paneles no deforma en shader los árboles como lo hace la
// geometría del cultivo, básicamente el bosque se lo traga".
//
// El disco de despeje se calcula del recinto que ya manda el backend
// (`zona_equipo`, ver MapView.jsx), con estos dos números:

// Margen alrededor del recinto. Un árbol cuyo TRONCO cae justo fuera del
// filo sigue tapando los paneles con la copa, así que el claro se pasa un
// poco del recinto — el aplastado del shader ya degrada suave en el borde,
// así que no se ve un corte.
export const MARGEN_CLARO_EQUIPO_M = 4;

// Suelo del radio, para cuando no hay recinto dibujado (equipo supuesto) y
// el claro se apoya solo en el punto de la bomba. Un arreglo de cuatro
// paneles con su pasillo ocupa del orden de 8 m de lado.
export const RADIO_CLARO_EQUIPO_MIN_M = 7;

// ── El agua caminando por la tubería ─────────────────────────────────────
//
// OJO: esto NO es una lista de paradas de `interpolate` como el resto del
// archivo. Es una SECUENCIA de valores de `line-dasharray`, y se usa uno
// completo por cuadro (`setPaintProperty`), no con `...`.
//
// Cada entrada es `[hueco, guión, hueco]` en múltiplos del ancho de línea.
// El primer hueco crece cuadro a cuadro y al llegar al largo del patrón
// vuelve a cero: el guión parece avanzar sin fin. Es la técnica de siempre
// para animar un recorrido en MapLibre, y aquí se prefiere a un patrón de
// imagen animada porque `line-dasharray` es pintado normal —cambiarlo
// cuesta una llamada— mientras que una imagen habría que resubirla al atlas
// de sprites en cada cuadro.
//
// El SENTIDO no se elige aquí: sale del orden de los vértices, y el backend
// tiende la red siempre del pozo hacia el terreno
// (calculos/trazado.py::_red_conduccion). Así que los guiones corren hacia
// donde de verdad empuja la bomba.
//
// Siete pasos a 12 cuadros por segundo (`CUADROS_POR_SEGUNDO`, ver
// utils/spritesRiego.js) son unos 0.6 s por vuelta: se lee como corriente,
// no como parpadeo.
export const PASOS_FLUJO = [
    [0, 4, 3],
    [0.5, 4, 2.5],
    [1, 4, 2],
    [1.5, 4, 1.5],
    [2, 4, 1],
    [2.5, 4, 0.5],
    [3, 4, 0],
];
