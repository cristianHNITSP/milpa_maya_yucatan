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
// `eslint` ni `npm run build`. Ya pasó una vez, documentado en MapView.jsx
// junto a `ESPACIADO_GOTEROS_CERCA`: envolver la expresión en otra cosa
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
export const TAMANO_ICONO_GOTEROS_LEJOS = [14, 1.1, 18, 1.7];

// Separación en PÍXELES REALES entre goteros (modo cerca) — se duplica por
// cada nivel de zoom porque el tamaño de un pixel se duplica igual, con un
// suelo de 34px: un gotero va cada 30cm y a z18 eso son 18px, que hacía que
// los íconos se pisaran entre sí y la tira se leyera como una mancha.
export const ESPACIADO_GOTEROS_CERCA = [18, 34, 19, 36, 20, 72, 21, 144, 22, 288];

// Tamaño del ícono por gotero (modo cerca). Ya no hace falta contenerlos —
// con el suelo de separación de arriba no se amontonan.
export const TAMANO_ICONO_GOTEROS_CERCA = [18, 1.0, 21, 1.7];

// ── Aspersores ("riego-emisores-lejos"/"riego-emisores") ────────────────

// Desde qué zoom cambia de "colisionan y se esconden los que se pisan"
// (lejos, un aspersor por zona) a "todos, grandes y sin ocultarse" (cerca,
// la posición final de cada pieza).
export const UMBRAL_ZOOM_ASPERSORES = 17;

export const TAMANO_ICONO_ASPERSORES_LEJOS = [13, 0.55, 17, 0.9];

// Grandes: un aspersor es UNA pieza que hay que poder señalar con el dedo,
// no un punto.
export const TAMANO_ICONO_ASPERSORES_CERCA = [17, 1.0, 20, 1.9];

// ── Equipo (bomba, controlador, paneles) ─────────────────────────────────

// CLARAMENTE más grande que un emisor — es lo MÁS grande del mapa a
// propósito: son las piezas que hay que comprar y colocar, y antes se
// perdían entre los emisores (iba de 1.0 a 2.0, casi el mismo tamaño que
// los aspersores de 1.0 a 1.9 — no se distinguían).
export const TAMANO_ICONO_EQUIPO = [14, 1.5, 18, 2.8];

// ── Ícono por celda de mecate (color + glifo de cultivo/método) ─────────

export const TAMANO_ICONO_MECATE = [15, 0.22, 19, 0.42];
