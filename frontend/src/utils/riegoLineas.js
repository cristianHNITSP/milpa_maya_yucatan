// Qué conducción del trazado de riego se dibuja con qué estilo en 3D.
// Puro (sin Three ni MapLibre): lo usa utils/riegoCapa3d.js y lo prueba
// __pruebas__/riego_capa.check.mjs.

// Estilos por tipo, mismos anchos que las capas `line` (px CSS a z19) y altura
// sobre el suelo en metros.
//
// ── "Mismos anchos" es una obligación, no una coincidencia ───────────────
//
// Con relieve —que es el caso en toda la app— las conducciones las dibuja
// ESTA tabla (utils/riegoCapa3d.js) y las capas `line` planas se quedan en
// opacidad 0 a propósito (ver MapView.jsx). Así que engrosar solo la capa
// plana no se ve en ninguna parte: se pidió "hacer más visibles las
// tuberías", se subió allí de 2.0 a 7.5 px, y sobre el mapa no cambió NADA
// hasta tocar también este 5.0.
//
// Si mueves un ancho aquí, mueve el de su capa `line` en MapView.jsx (y al
// revés): son el mismo dibujo en dos modos, y si discrepan el mapa cambia
// de grosor al apagar el relieve.
export const ESTILOS_RIEGO = {
    cinta: { color: '#3D9BD6', ancho: 2.6, halo: 5.4, altura: 0.08, guion: [0, 0] },
    // La tubería es PVC: clara con filo oscuro (`filo` en vez del halo
    // blanco), como en el diagrama del sistema y en `RIEGO_PVC` (paleta.js).
    tuberia: { color: '#DCDED9', filo: '#5F635E', ancho: 7.5, halo: 11.0, altura: 0.14, guion: [0, 0] },
    tuberiaSupuesta: { color: '#DCDED9', filo: '#5F635E', ancho: 6.8, halo: 11.0, altura: 0.14, guion: [2, 4] },
    // La red entre mecates del mismo bloque: manguera, más delgada que la
    // tubería (calculos/trazado.py::partir_red). Capa `riego-manguera`.
    manguera: { color: '#5AA9DD', ancho: 4.2, halo: 7.4, altura: 0.12, guion: [0, 0] },
    cable: { color: '#4A4A4A', ancho: 4.0, halo: 7.0, altura: 0.11, guion: [1.5, 2.5] },
};
export const HALO_RIEGO = '#FFFFFF';

/**
 * Tramos por estilo a partir de los GeoJSON del trazado: `emisores` (cintas
 * LineString) y `equipo` (tubería y cables). Puro: lo prueba
 * __pruebas__/riego_capa.check.mjs.
 * @returns {Record<string, Array<Array<[number, number]>>>} líneas lng/lat por estilo
 */
export function lineasDeRiego(emisores, equipo) {
    const salida = { cinta: [], tuberia: [], tuberiaSupuesta: [], manguera: [], cable: [] };
    const lineas = (f) => {
        const g = f?.geometry;
        if (g?.type === 'LineString') return [g.coordinates];
        if (g?.type === 'MultiLineString') return g.coordinates;
        return [];
    };
    for (const f of emisores?.features ?? []) for (const l of lineas(f)) if (l.length >= 2) salida.cinta.push(l);
    for (const f of equipo?.features ?? []) {
        const tipo = f?.properties?.tipo;
        const clave = tipo === 'tuberia'
            ? (f.properties.origen_punto === 'supuesto' ? 'tuberiaSupuesta' : 'tuberia')
            : tipo === 'manguera_red' ? 'manguera'
                : (tipo === 'cable_cc' || tipo === 'cable_bomba') ? 'cable' : null;
        if (!clave) continue;
        for (const l of lineas(f)) if (l.length >= 2) salida[clave].push(l);
    }
    return salida;
}

