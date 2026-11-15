// Paleta de las gráficas — SIMDES.
//
// NO se eligió a ojo: se generó y se comprobó con el validador de paletas
// (seis comprobaciones — banda de luminosidad, suelo de croma, separación bajo
// daltonismo, suelo de visión normal, contraste contra la superficie). Las dos
// pasan las seis SIN advertencias:
//
//   clara   → peor par adyacente ΔE 9.3 (deuteranopía) · contraste ≥3:1
//   oscura  → peor par adyacente ΔE 10.0 (deuteranopía) · contraste ≥3:1
//
// ── Por qué cambió respecto de la primera versión ───────────────────────────
// La anterior era CORRECTA para daltonismo pero FALLABA dos comprobaciones y,
// sobre todo, contradecía el principio 1 del sistema de diseño ("mate, no
// brillante… nunca colores saturados directos"). Sus tonos —cian #0891B2,
// ámbar #D97706— eran de golpe sobre una interfaz de verdes grises apagados, y
// se reportó tal cual: "las gráficas contrastan demasiado".
//
// Medido, además de la impresión: el azul #1E3A8A se salía de la banda de
// luminosidad por abajo y el ámbar #D97706 se quedaba en 2.98:1 de contraste.
// En la paleta oscura fallaban tres tonos de banda y dos de contraste.
//
// Estas bajan el croma y suben el cuerpo: siguen siendo colores, no grises
// —el suelo de croma existe justo para eso— pero se apoyan en la luminosidad
// para separarse en vez de en la saturación. Que es lo que pide una interfaz
// mate: el dato puede ser lo más fuerte de la pantalla sin ser lo más chillón.
//
// ── Lo que NO cambió ────────────────────────────────────────────────────────
// Los dos temas son paletas DISTINTAS, no una invertida: el tema claro usa
// pasos oscuros y el oscuro usa pasos claros, cada uno validado contra SU
// superficie. Voltear la clara daría colores que se pierden contra el fondo.
//
// El ORDEN es fijo. Una serie recibe su color por su posición y lo conserva; si
// un filtro reduce la lista, los que quedan NO se repintan. Un color que cambia
// de significado entre dos vistas de la misma pantalla es peor que no tener
// color. El orden además está elegido: las comprobaciones de daltonismo miran
// PARES ADYACENTES, así que separar los tonos que se confunden vale tanto como
// elegirlos bien.

export const PALETA_CLARA = [
  '#2F7D4F', // verde
  '#4272C0', // azul
  '#B0761A', // ocre
  '#0094A4', // turquesa
  '#9155C6', // violeta
  '#C4526B', // granate
];

export const PALETA_OSCURA = [
  '#448C56',
  '#6295D4',
  '#B9883C',
  '#13A5B2',
  '#955DBC',
  '#DD667D',
];

// Más categorías que colores: el séptimo NO genera un tono nuevo. El endpoint
// ya agrupa la cola en "Otros" (ver backend/app/panel/routes.py::_con_otros),
// así que esto es la última red por si algún día llega una lista más larga.
export const COLOR_RESTO_CLARO = '#78716C';
export const COLOR_RESTO_OSCURO = '#A8A29E';

export function colorSerie(i, oscuro = false) {
  const paleta = oscuro ? PALETA_OSCURA : PALETA_CLARA;
  if (i < paleta.length) return paleta[i];
  return oscuro ? COLOR_RESTO_OSCURO : COLOR_RESTO_CLARO;
}

// Estados de proyecto: aquí el color SÍ significa algo (es una progresión,
// no una identidad), así que no sale de la paleta categórica.
export const COLOR_ESTADO = {
  borrador: { claro: '#78716C', oscuro: '#A8A29E' },
  calculado: { claro: '#0094A4', oscuro: '#13A5B2' },
  aprobado: { claro: '#2F7D4F', oscuro: '#448C56' },
  instalado: { claro: '#9155C6', oscuro: '#955DBC' },
};

export function colorEstado(estado, oscuro = false) {
  const par = COLOR_ESTADO[String(estado || '').toLowerCase()];
  if (!par) return oscuro ? COLOR_RESTO_OSCURO : COLOR_RESTO_CLARO;
  return oscuro ? par.oscuro : par.claro;
}

// ── El riego sobre el mapa ──────────────────────────────────────────────────
// Los sectores de riego son una serie categórica más ("estos se riegan
// juntos"), así que salen de la MISMA paleta validada y no de una lista de
// hexadecimales escrita a mano en MapView, que es lo que había. Se exporta
// con su propio nombre porque el consumidor es un mapa y no una gráfica: al
// leerlo así queda claro que cambiar la paleta cambia también el mapa.
//
// El fondo aquí no es una superficie de interfaz sino una FOTO aérea, donde
// ningún color aguanta solo. El contraste lo pone el halo claro que llevan
// las líneas y los sprites (`spritesRiego.js`), no la saturación del tono.
export const COLORES_SECTOR = PALETA_CLARA;

// Halo y tinta de los sprites del riego. Tokens y no literales sueltos: son
// los mismos dos valores en el canvas de los sprites y en el borde de las
// líneas, y tenían que moverse juntos.
export const RIEGO_HALO = '#FFFFFF';
export const RIEGO_AGUA = '#3D9BD6';   // el mismo azul del diagrama
export const RIEGO_TINTA = '#4A4A4A';  // el gris metal del diagrama

// Los sprites del equipo se pintan con la MISMA paleta que el diagrama del
// sistema (components/DiagramaSistema.css y el del reporte): el agricultor
// ve las dos cosas en la misma sesión —el diagrama al explicarle cómo se
// compone y el mapa al mirar su parcela— y que el panel sea azul acero en
// uno y negro en el otro le obliga a aprenderse dos códigos para lo mismo.
export const RIEGO_PANEL = '#3D6B8F';   // el azul del módulo
export const RIEGO_METAL = '#7A7E77';   // postes, rieles y estructura
export const RIEGO_TUBO = '#5AA9DD';    // la MANGUERA (dentro de los mecates)
// La TUBERÍA de PVC (del pozo a la orilla de los mecates): clara y con filo
// oscuro, como `.dg-tubo-pvc` del diagrama del sistema. Iba en el mismo azul
// que la manguera y las cintas, y se leían como lo mismo (reportado).
export const RIEGO_PVC = '#DCDED9';
export const RIEGO_PVC_FILO = '#5F635E';
// Lo que el agua MOJA (el disco del aspersor, el gotero): otro tono que la
// tubería, un aguamarina claro. Con todo en el mismo azul, el riego se
// perdía entre la cinta y la conducción — reportado: "todo es azul,
// entonces el azul de riego se pierde".
export const RIEGO_MOJADO = '#8FE0EA';
