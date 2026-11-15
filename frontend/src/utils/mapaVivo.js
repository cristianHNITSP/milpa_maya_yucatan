// ¿Sigue el mapa en condiciones de que le toquen algo? — MISMA comprobación
// en todos los sitios que llaman a la API de MapLibre desde fuera de un
// evento propio del mapa, para que no haya dos criterios de "vivo" que se
// puedan desincronizar.
//
// ── Por qué hace falta ───────────────────────────────────────────────────
//
// El contexto WebGL se puede perder en cualquier momento —GPU exhausta,
// pestaña en segundo plano mucho tiempo, el navegador decide recuperar
// memoria— y MapLibre lo anuncia (`webglcontextlost`) pero NO deja el mapa
// en un estado seguro de tocar: el objeto `map` sigue existiendo (sigue
// siendo verdadero en un `if (map)`), pero `map.style` queda `undefined`.
// Cualquier llamada que dependa del estilo —`getLayer`, `getSource`,
// `project`, `jumpTo`, `queryTerrainElevation`, incluso el `addTo` de un
// `Marker`, que internamente proyecta— revienta con un TypeError que no
// dice "el mapa se fue", dice "no se puede leer 'lng' de undefined" o
// similar, y ese throw sube hasta React y tumba el componente entero.
//
// Se probó (y se reportó, con la traza completa) exactamente esto en
// CuadriculaPozo.jsx: tres sitios que tocaban `mapa.*` sin esta guarda,
// cayó el LimiteDeError, y React tuvo que reconstruir el árbol entero del
// asistente de alta.
//
// `map.getContainer()` sin `map.style` sigue devolviendo el lienzo (por
// eso `if (map)` a secas no basta): hace falta mirar `map.style`
// específicamente.
export const mapaVivo = (map) => Boolean(map && map.style);

// `resize()` vuelve a asignar el tamaño del lienzo aunque sea el MISMO, y eso
// borra lo dibujado hasta el siguiente cuadro: al pasar el lienzo prestado de
// un paso del asistente a otro (mismo tamaño) se veía en blanco ~200 ms
// (medido cuadro a cuadro). Solo cuando la caja cambió de verdad.
//
// Y nunca contra una caja de 0×0: en el cambio de dueño del lienzo (de un
// paso a otro) hay un instante en que sigue dentro del nodo del paso que se
// fue, ya fuera del documento. MapLibre lo tomaba por 400×300 (su respaldo)
// y luego volvía al tamaño real: dos borrados seguidos (medido).
export const reajustarMapa = (map) => {
    if (!mapaVivo(map)) return;
    const caja = map.getContainer();
    if (!caja.isConnected || !caja.clientWidth || !caja.clientHeight) return;
    if (caja.clientWidth !== map.transform.width || caja.clientHeight !== map.transform.height) {
        map.resize();
        // Redibujar EN EL ACTO: `resize()` reasigna el tamaño del lienzo y eso lo
        // borra; hasta el siguiente cuadro programado quedaba en blanco. Con la
        // caja cambiando de tamaño a cada cuadro (la barra lateral al plegarse,
        // el panel de Preferencias al abrirse) el mapa parpadeaba. MapLibre hace
        // lo mismo en su propio observador (`resize(); redraw()`).
        map.redraw();
    }
};
