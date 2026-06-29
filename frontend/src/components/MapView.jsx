import { useRef, useEffect } from 'react';
import { useIonViewDidEnter } from '@ionic/react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

// Exageración vertical: Yucatán es casi plano (planicie kárstica), así que
// amplificamos el relieve para que el terreno 3D sea perceptible.
export const TERRAIN_EXAGGERATION = 2;

// Estilo keyless: OSM raster como base + (opcional) DEM Terrarium para el 3D.
const buildStyle = (withTerrain) => ({
    version: 8,
    sources: {
        osm: {
            type: 'raster',
            tiles: [
                'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
                'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap contributors',
        },
        ...(withTerrain && {
            terrain: {
                type: 'raster-dem',
                tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
                encoding: 'terrarium',
                tileSize: 256,
                maxzoom: 15,
                attribution: 'Terrain: AWS Terrain Tiles',
            },
        }),
    },
    layers: [
        { id: 'osm', type: 'raster', source: 'osm' },
        ...(withTerrain
            ? [{ id: 'hillshade', type: 'hillshade', source: 'terrain', paint: { 'hillshade-exaggeration': 0.5 } }]
            : []),
    ],
    ...(withTerrain && { terrain: { source: 'terrain', exaggeration: TERRAIN_EXAGGERATION } }),
});

/**
 * Mapa MapLibre reutilizable.
 *
 * - MapPage lo usa interactivo, con terreno 3D y controles.
 * - Las cards de mecates lo usan como preview estático con un marcador.
 *
 * onReady(map) y onClick(e, map) entregan la instancia del mapa para que
 * el consumidor haga consultas (elevación, etc.) o gestione marcadores.
 */
const MapView = ({
    center,
    zoom = 8,
    minZoom,
    pitch = 0,
    bearing = 0,
    interactive = true,
    maxBounds,
    terrain = false,
    navControl = false,
    marker = null,
    onReady,
    onClick,
    style,
}) => {
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const markerRef = useRef(null);

    // Refs para que el handler registrado una sola vez use siempre la última versión.
    const onClickRef = useRef(onClick);
    onClickRef.current = onClick;
    const onReadyRef = useRef(onReady);
    onReadyRef.current = onReady;

    useEffect(() => {
        if (!containerRef.current) return;

        const map = new maplibregl.Map({
            container: containerRef.current,
            style: buildStyle(terrain),
            center,
            zoom,
            minZoom,
            pitch,
            bearing,
            maxBounds,
            interactive,
            attributionControl: interactive, // sin atribución en previews
        });
        mapRef.current = map;

        if (navControl) {
            map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
            if (terrain) {
                map.addControl(
                    new maplibregl.TerrainControl({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION }),
                    'bottom-right',
                );
            }
        }

        map.on('load', () => {
            if (terrain) map.setTerrain({ source: 'terrain', exaggeration: TERRAIN_EXAGGERATION });
            onReadyRef.current?.(map);
        });

        map.on('click', (e) => onClickRef.current?.(e, map));

        return () => {
            map.remove();
            mapRef.current = null;
            markerRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Marcador estático (previews). Se crea/actualiza cuando cambia `marker`.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !marker) return;
        if (markerRef.current) {
            markerRef.current.setLngLat(marker);
        } else {
            markerRef.current = new maplibregl.Marker({ color: '#d33' }).setLngLat(marker).addTo(map);
        }
    }, [marker]);

    // Ionic monta la página fuera de pantalla durante la transición; recalculamos
    // el tamaño cuando ya está visible y con su tamaño final.
    useIonViewDidEnter(() => {
        mapRef.current?.resize();
    });

    return <div ref={containerRef} style={style} />;
};

export default MapView;
