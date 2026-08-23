// Test punto-en-polígono por ray-casting (algoritmo even-odd).
// ring: array de [lng, lat]. Devuelve true si [lng,lat] está dentro del anillo.
//
// Se exporta porque lo necesita también utils/rejillaMecates.js para decidir qué
// celdas de mecate caen dentro de la parcela. Es la MISMA prueba que valida que
// un punto esté en Yucatán, y tenerla dos veces sería pedir que se separen.
export const pointInRing = (lng, lat, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        const intersect =
            yi > lat !== yj > lat &&
            lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
};

// Test contra una geometría GeoJSON Polygon o MultiPolygon.
// El primer anillo de cada polígono es el exterior; los demás son huecos.
const pointInPolygonGeom = (lng, lat, geometry) => {
    const polys =
        geometry.type === 'Polygon'
            ? [geometry.coordinates]
            : geometry.type === 'MultiPolygon'
            ? geometry.coordinates
            : [];
    for (const rings of polys) {
        if (!pointInRing(lng, lat, rings[0])) continue; // fuera del exterior
        const inHole = rings.slice(1).some((hole) => pointInRing(lng, lat, hole));
        if (!inHole) return true;
    }
    return false;
};

const KM_POR_GRADO_LAT = 111.32; // ~constante en cualquier latitud

// Distancia aproximada en km de un punto a un segmento [a, b] (equirectangular:
// válido para distancias cortas, corrige la longitud por cos(lat) para no
// exagerar el error este-oeste). Suficiente para un buffer de unos km; no
// hace falta una fórmula geodésica exacta para esto.
const distanciaAsegmentoKm = (lng, lat, [ax, ay], [bx, by]) => {
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const px = lng * cosLat;
    const py = lat;
    const sax = ax * cosLat;
    const say = ay;
    const sbx = bx * cosLat;
    const sby = by;
    const dx = sbx - sax;
    const dy = sby - say;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - sax) * dx + (py - say) * dy) / lenSq));
    const cx = sax + t * dx;
    const cy = say + t * dy;
    return Math.hypot(px - cx, py - cy) * KM_POR_GRADO_LAT;
};

const distanciaAContornoKm = (lng, lat, ring) => {
    let min = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        min = Math.min(min, distanciaAsegmentoKm(lng, lat, ring[j], ring[i]));
    }
    return min;
};

// yucatan-frontera.json es el límite oficial de INEGI (Marco Geoestadístico,
// Censo de Población y Vivienda 2020, capa "31ent"), ~7000 vértices — ya no
// hace falta compensar un polígono de baja resolución. Este margen solo
// cubre imprecisión real de GPS/toque en pantalla cerca del borde.
const TOLERANCIA_FRONTERA_KM = 0.5;

// Acepta un Feature, una FeatureCollection o una geometría suelta.
export const pointInFeature = (lng, lat, geojson, toleranciaKm = TOLERANCIA_FRONTERA_KM) => {
    const features =
        geojson.type === 'FeatureCollection' ? geojson.features.map((f) => f.geometry) : [geojson.type === 'Feature' ? geojson.geometry : geojson];

    if (features.some((geometry) => pointInPolygonGeom(lng, lat, geometry))) return true;
    if (toleranciaKm <= 0) return false;

    return features.some((geometry) => {
        const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        return polys.some(([exterior]) => distanciaAContornoKm(lng, lat, exterior) <= toleranciaKm);
    });
};
