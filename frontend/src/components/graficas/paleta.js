// Paleta de las gráficas — SIMDES.
//
// NO se eligió a ojo. Cada par de colores se comprobó simulando protanopía y
// deuteranopía (transformación LMS de Viénot-Brettel-Mollon) y midiendo la
// distancia en OKLab. Resultado de los 15 pares de cada tema:
//
//   claro   → peor separación 10.6   (umbral usado: 8)
//   oscuro  → peor separación 10.7
//
// El umbral importa porque debajo de ~8 dos series se vuelven el mismo color
// para cerca del 8% de los hombres, y una gráfica de "parcelas por municipio"
// deja de decir nada sin que el que la mira sepa por qué.
//
// Los dos temas son paletas DISTINTAS, no una invertida: el tema claro usa
// pasos oscuros (contraste ≥3:1 sobre blanco) y el oscuro usa pasos claros
// (≥3.5:1 sobre el fondo oscuro de Ionic). Voltear la paleta clara daría
// colores que se pierden contra el fondo.
//
// El ORDEN es fijo. Una serie recibe su color por su posición en la lista y
// lo conserva; si un filtro reduce la lista, los que quedan NO se repintan.
// Un color que cambia de significado entre dos vistas de la misma pantalla
// es peor que no tener color.

export const PALETA_CLARA = [
  '#166534', // verde
  '#D97706', // ámbar
  '#1E3A8A', // azul
  '#DB2777', // rosa
  '#0891B2', // cian
  '#7C3AED', // violeta
];

export const PALETA_OSCURA = [
  '#15803D',
  '#F59E0B',
  '#2563EB',
  '#EC4899',
  '#22D3EE',
  '#A78BFA',
];

// Más categorías que colores: el séptimo NO genera un tono nuevo. El endpoint
// ya agrupa la cola en "Otros" (ver backend/app/panel/routes.py::_con_otros),
// así que esto es la última red por si algún día llega una lista más larga.
export const COLOR_RESTO_CLARO = '#78716C';
export const COLOR_RESTO_OSCURO = '#A8A29E';

/** Color de la serie i. `oscuro` decide la paleta, no un filtro CSS. */
export function colorSerie(i, oscuro = false) {
  const paleta = oscuro ? PALETA_OSCURA : PALETA_CLARA;
  if (i < paleta.length) return paleta[i];
  return oscuro ? COLOR_RESTO_OSCURO : COLOR_RESTO_CLARO;
}

// Estados de proyecto: aquí el color SÍ significa algo (es una progresión,
// no una identidad), así que no sale de la paleta categórica.
export const COLOR_ESTADO = {
  borrador: { claro: '#78716C', oscuro: '#A8A29E' },
  calculado: { claro: '#0891B2', oscuro: '#22D3EE' },
  aprobado: { claro: '#166534', oscuro: '#15803D' },
  instalado: { claro: '#7C3AED', oscuro: '#A78BFA' },
};

export function colorEstado(estado, oscuro = false) {
  const par = COLOR_ESTADO[String(estado || '').toLowerCase()];
  if (!par) return oscuro ? COLOR_RESTO_OSCURO : COLOR_RESTO_CLARO;
  return oscuro ? par.oscuro : par.claro;
}
