// Test punto-en-polígono por ray-casting (algoritmo even-odd).
// ring: array de [lng, lat]. Devuelve true si [lng,lat] está dentro del anillo.
const pointInRing = (lng, lat, ring) => {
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

// Acepta un Feature, una FeatureCollection o una geometría suelta.
export const pointInFeature = (lng, lat, geojson) => {
    if (geojson.type === 'FeatureCollection') {
        return geojson.features.some((f) => pointInPolygonGeom(lng, lat, f.geometry));
    }
    const geometry = geojson.type === 'Feature' ? geojson.geometry : geojson;
    return pointInPolygonGeom(lng, lat, geometry);
};
