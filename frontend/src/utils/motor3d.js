// ── Fábricas de las capas 3D (árboles, trazado, lluvia) ─────────────────────
//
// El 3D de esta app lo pinta Three.js dentro de tres clases que implementan
// el *custom layer* de MapLibre. Se probó alternar con deck.gl (el motor de
// Uber) en su lugar — quedó descartado tras encontrar varios defectos propios
// de `@deck.gl/maplibre` en modo `interleaved` (resize que no se recupera,
// profundidad mal coordinada con las extrusiones de edificios) que no tenían
// arreglo posible desde fuera de la librería. Three.js ya estaba afinado y no
// sufre ninguno de los dos. Todo el código de deck.gl se retiró.
//
// Este archivo queda como el único sitio que crea y engancha las tres capas,
// para que MapView no tenga que conocer el detalle de cómo se añaden al mapa.

import { CapaArboles3D } from './arbolesCapa3d';
import { CapaTrazado3D } from './trazadoCapa3d';
import { CapaLluvia3D } from './lluviaCapa3d';
import { CapaInfra3D } from './infraCapa3d';

/**
 * Capa de árboles. API: `aplastarDentroDe`, `ajustarDetallePorInclinacion`,
 * `actualizarArboles`, `cuantosArboles`.
 */
export function crearCapaArboles(map) {
    const capa = new CapaArboles3D();
    map.addLayer(capa);
    return capa;
}

/** Capa del trazado (el cordón que sigue el relieve). API: `actualizar`. */
export function crearCapaTrazado(map) {
    const capa = new CapaTrazado3D();
    map.addLayer(capa);
    return capa;
}

export function quitarCapaTrazado(map, capa) {
    if (!capa) return;
    if (map?.getLayer(capa.id)) map.removeLayer(capa.id);
}

/**
 * Capa de lluvia. API: `establecerActivo`, `establecerPrecipitacion`.
 * (Hoy no se usa: ver `LLUVIA_HABILITADA` en utils/lluviaEstilo.js.)
 */
export function crearCapaLluvia(map) {
    const capa = new CapaLluvia3D();
    map.addLayer(capa);
    return capa;
}

/**
 * Infraestructura vertical 3D (antenas, torres de agua, silos, tanques) —
 * geometría procedural en vez de un `fill-extrusion` (ver infraCapa3d.js).
 * API: `setVisible`, `ajustarVolumen`. `colorCuerpo` es el token
 * --map-ciudad-infraestructura, que solo MapView sabe leer.
 */
export function crearCapaInfra(map, colorCuerpo) {
    const capa = new CapaInfra3D();
    capa._colorCuerpo = colorCuerpo;
    map.addLayer(capa);
    return capa;
}
