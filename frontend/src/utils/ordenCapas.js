// Orden de las capas que la app pone ENCIMA del estilo base.
//
// MapLibre dibuja sin prueba de profundidad todo lo que va después de la
// primera capa 3D, así que lo que tapa a qué lo decide solo el ORDEN. Y
// `addLayer` sin `beforeId` pone cada capa al final: el orden salía del orden
// en que corrían los efectos. Medido en el detalle de una parcela: la capa de
// árboles (se añade en 'load') quedaba encima del equipo de riego, los
// emisores y los mecates, que se añaden antes — los árboles tapaban las bombas.
//
// De abajo arriba:
//   1. SUELO   — mecates, rejilla plana, riego en el suelo. Lo que está en el
//               terreno: un árbol o una planta delante debe taparlo.
//   2. VOLUMEN — árboles, cultivos y puentes 3D (escriben profundidad), y
//               después el riego 3D, que se prueba contra esa profundidad
//               (utils/riegoCapa3d.js: lo tapado se ve en rayos X).
//   3. TRAZO   — contorno y malla de la parcela (marca de interfaz).
//   4. ICONOS  — emisores, equipo, rótulos, vértices y POI: se leen siempre.
// Las capas del estilo base que no están aquí se quedan donde están.

const SUELO = new Set([
    'contornos-parcelas-relleno', 'contornos-parcelas-linea',
    'celdas-relleno', 'celdas-borde', 'celda-foco-relleno', 'celda-foco', 'rejilla-mecates',
    'dibujo-relleno', 'dibujo-linea-filo', 'dibujo-linea-plana',
    'riego-lineas-halo', 'riego-lineas', 'riego-zona-equipo', 'riego-zona-equipo-filo',
    'riego-cableado-halo', 'riego-cableado', 'riego-tuberia', 'riego-tuberia-ejemplo',
]);
const VOLUMEN = new Set(['arboles-3d', 'cultivos-3d', 'ciudad3d-puentes-3d', 'riego-3d']);
const TRAZO = new Set(['trazado-3d']);
const ICONOS = new Set([
    'riego-gotas-lejos', 'riego-gotas', 'riego-emisores-lejos', 'riego-emisores',
    'riego-emisores-alzado',
    'riego-tuberia-etiqueta', 'riego-tuberia-ramal', 'riego-equipo',
    'dibujo-vertices', 'dibujo-vertice-nuevo', 'dibujo-vertice-alta', 'dibujo-vertice-cierre',
    'ciudad3d-poi-iconos', 'ciudad3d-poi-rotulos', 'denue-poi-iconos', 'denue-poi-rotulos',
    // Las chinchetas de MIS parcelas: son marcas de interfaz para encontrar
    // una parcela en el mapa grande, así que van con los iconos —encima de
    // todo— o quedarían escondidas tras el monte, que es justo lo contrario
    // de para lo que existen.
    'mis-parcelas-icono', 'mis-parcelas-rotulo',
]);

export function rangoCapa(id) {
    if (SUELO.has(id)) return 1;
    // El riego 3D, el ÚLTIMO del volumen: necesita la profundidad de los demás.
    if (id === 'riego-3d') return 2.5;
    // ── El flujo de agua, ENCIMA de la tubería que sea ──────────────────
    //
    // Los guiones que caminan (`riego-tuberia-flujo`, ver MapView.jsx) van
    // sobre la MISMA geometría que la conducción, así que tienen que
    // dibujarse después de ella — y "ella" es una capa distinta según el
    // modo:
    //
    //   · sin relieve, la línea plana `riego-tuberia` (rango 1);
    //   · CON relieve, la cinta 3D de `riego-3d` (rango 2.5), y la plana
    //     se queda en opacidad 0 a propósito (ver MapView.jsx, "Con relieve
    //     las conducciones las dibuja riego-3d").
    //
    // Como el relieve está encendido en toda la app, ponerlo en el grupo
    // del SUELO lo dejaba DEBAJO de la cinta 3D: la animación existía y no
    // se veía. Con 2.6 cae justo encima de las dos, y sigue por debajo del
    // contorno de la parcela (3) y de los iconos (4), que son interfaz.
    if (id === 'riego-tuberia-flujo') return 2.6;
    if (VOLUMEN.has(id)) return 2;
    if (TRAZO.has(id)) return 3;
    // Los NOMBRES DE CALLE, encima de edificios y puentes 3D. Reportado: "los
    // puentes no dicen qué calle es, se lo comen porque se ponen arriba".
    // Estaban con el estilo base, debajo de todo volumen.
    if (id === 'ciudad3d-calles-rotulos') return 3.2;
    // Las insignias de cada mecate van DEBAJO del equipo y los emisores: con
    // el mismo rango, se añadían después y quedaban encima de los paneles y
    // la bomba, dibujadas sobre ellos aunque estuvieran detrás.
    if (id === 'etiquetas-celdas-icono') return 3.5;
    // Sombras y nubes vistas desde arriba (utils/cieloCapa.js): sobre el
    // suelo y los volúmenes, pero DEBAJO de los iconos — una nube no puede
    // esconder la parcela ni el negocio que se busca.
    if (id === 'cielo-nubes') return 3.8;
    // La selección de una parcela (utils/seleccionMapa.js): marcas de
    // interfaz sobre el suelo, encima de árboles, equipo y nubes, debajo
    // de los iconos.
    if (id.startsWith('seleccion-')) return 3.9;
    if (ICONOS.has(id)) return 4;
    return 0;
}

/**
 * Las capas con rango, en el orden en que deben quedar al final de la pila, o
 * null si ya están así. Pura: la prueba la llama con listas de ids.
 */
export function ordenDeseado(ids) {
    const conRango = ids.filter((id) => rangoCapa(id) > 0);
    if (!conRango.length) return null;
    const deseado = conRango
        .map((id, i) => [id, i])
        .sort((a, b) => rangoCapa(a[0]) - rangoCapa(b[0]) || a[1] - b[1])
        .map(([id]) => id);
    const cola = ids.slice(-deseado.length);
    return cola.every((id, i) => id === deseado[i]) ? null : deseado;
}

/** Aplica `ordenDeseado` al mapa. Solo mueve si hace falta. */
export function acomodarCapas(map) {
    const style = map?.style;
    if (!style?._loaded || !Array.isArray(style._order)) return;
    const deseado = ordenDeseado(style._order);
    if (!deseado) return;
    for (const id of deseado) if (map.getLayer(id)) map.moveLayer(id);
}
