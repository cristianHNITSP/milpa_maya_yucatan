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
