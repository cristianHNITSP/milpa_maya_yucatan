// Nombres para el mapa a zoom de ESTADO: municipios, ciudades, villas y
// pueblos.
//
// Reportado con captura: de lejos "casi no se ven referencias, ni los
// nombres de municipios", en satélite, topográfico y ciudad 3D. Dos causas:
// el archivo propio de rótulos (31_rotulos.pmtiles) empieza en z10, así que
// más lejos no había ni un pueblo; y de los municipios se dibujaba el límite
// pero nunca el nombre.
//
// Los municipios salen del mismo catálogo que el buscador (`municipios()`,
// con su caché); los pueblos, del índice de lugares del backend
// (/api/gis/lugares/principales, ya ordenado por importancia). Las capas que
// los pintan viven en components/MapView.jsx (`CAPAS_ROTULOS_ESTADO`).
import { municipios } from './buscarLugar';
import { GIS_BASE } from './gisRasterDatos';

const VACIO = { type: 'FeatureCollection', features: [] };
const punto = (lng, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });

// Los estados vecinos, para orientarse de lejos (el ráster de rótulos del
// satélite ya no se pinta por debajo de z10: duplicaba los nombres).
export const ESTADOS = {
    type: 'FeatureCollection',
    features: [
        punto(-89.05, 20.75, { nombre: 'Yucatán' }),
        punto(-90.25, 18.85, { nombre: 'Campeche' }),
        punto(-88.25, 19.55, { nombre: 'Quintana Roo' }),
    ],
};

let cache = { municipios: VACIO, lugares: VACIO };
let promesa = null;

/** Lo último que se trajo (vacío hasta entonces): para construir el estilo. */
export const rotulosEstadoActuales = () => cache;

/** `{ municipios, lugares }` como GeoJSON. Sin caché del fallo: si la red
 *  falla, el siguiente intento lo vuelve a pedir. */
export function rotulosEstado() {
    if (!promesa) {
        const lugares = fetch(`${GIS_BASE}/lugares/principales`)
            .then((r) => (r.ok ? r.json() : []))
            .catch(() => []);
        promesa = Promise.all([municipios(), lugares]).then(([munis, pueblos]) => {
            if (!munis.length && !pueblos.length) promesa = null;
            cache = {
                municipios: { type: 'FeatureCollection', features: munis.map((m) => punto(m.lng, m.lat, { nombre: m.nombre })) },
                lugares: {
                    type: 'FeatureCollection',
                    features: pueblos.map((p, i) => punto(p.lng, p.lat, { nombre: p.nombre, clase: p.clase, orden: i })),
                },
            };
            return cache;
        });
    }
    return promesa;
}
