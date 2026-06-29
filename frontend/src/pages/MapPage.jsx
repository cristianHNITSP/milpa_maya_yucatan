import React, { useRef, useState } from 'react';
import { useIonAlert, IonLoading } from '@ionic/react';
import maplibregl from 'maplibre-gl';
import AppLayout from '../components/AppLayout';
import MapView from '../components/MapView';
import CoordinateChips from '../components/CoordinateChips';
import { pointInFeature } from '../utils/geo';
import yucatanFrontera from './data/yucatan-frontera.json';

// MapLibre usa orden [lng, lat] (inverso a Leaflet)
const YUCATAN_CENTER = [-89.624, 20.967]; // Yucatán, México
// Límites del estado de Yucatán como [[W, S], [E, N]]
const YUCATAN_BOUNDS = [[-90.45, 19.5], [-87.45, 21.75]];

const MapPage = () => {
    const markerRef = useRef(null);
    const [readout, setReadout] = useState(null);
    // El terreno (DEM) está listo cuando el mapa quedó 'idle' tras cargar los
    // tiles visibles; hasta entonces mostramos un loading y bloqueamos clics.
    const [terrainReady, setTerrainReady] = useState(false);

    // El handler de click vive en MapView (deps []); ref para presentAlert actual.
    const [presentAlert] = useIonAlert();
    const presentAlertRef = useRef(presentAlert);
    presentAlertRef.current = presentAlert;

    const handleReady = (map) => {
        // 'idle' = no quedan tiles por cargar/renderizar en la vista actual
        // (incluido el DEM), así queryTerrainElevation ya devuelve datos.
        map.once('idle', () => setTerrainReady(true));
    };

    const handleClick = (e, map) => {
        if (!terrainReady) return; // aún cargando terreno
        const { lng, lat } = e.lngLat;

        // Topografía: elevación real del terreno en el punto (metros s.n.m.).
        // Devuelve null si los tiles DEM de esa zona aún no han cargado.
        const terrainElevation = map.queryTerrainElevation(e.lngLat);

        const fueraDelEstado = !pointInFeature(lng, lat, yucatanFrontera);
        // Agua: elevación <= 0 (no se puede sembrar un mecate en el mar).
        // Si no hay dato de elevación (tiles sin cargar) no bloqueamos por esto.
        const esAgua = terrainElevation != null && terrainElevation <= 0;

        if (fueraDelEstado || esAgua) {
            setReadout(null);
            if (markerRef.current) {
                markerRef.current.remove();
                markerRef.current = null;
            }
            presentAlertRef.current({
                header: fueraDelEstado ? 'Fuera de Yucatán' : 'Sobre el agua',
                message: fueraDelEstado
                    ? 'Ese punto está fuera del estado de Yucatán. Selecciona una ubicación dentro del estado.'
                    : 'Ese punto está sobre el agua. No se puede sembrar un mecate en el mar; elige tierra firme.',
                buttons: ['Entendido'],
            });
            return;
        }

        // Z: altura de la cámara sobre el nivel del mar (metros).
        let cameraAltitude = null;
        try {
            cameraAltitude = map.getFreeCameraOptions().position?.toAltitude() ?? null;
        } catch {
            cameraAltitude = null;
        }

        setReadout({ x: lng, y: lat, z: cameraAltitude, elev: terrainElevation });

        // Feedback visual: movemos (o creamos) un marcador en el punto tocado.
        if (markerRef.current) {
            markerRef.current.setLngLat(e.lngLat);
        } else {
            markerRef.current = new maplibregl.Marker({ color: '#d33' }).setLngLat(e.lngLat).addTo(map);
        }
    };

    return (
        <AppLayout title="Mapa" scrollY={false}>
            <MapView
                center={YUCATAN_CENTER}
                zoom={8}
                minZoom={8}
                pitch={60}
                bearing={-20}
                maxBounds={YUCATAN_BOUNDS}
                terrain
                navControl
                onReady={handleReady}
                onClick={handleClick}
                style={{ position: 'absolute', inset: 0 }}
            />
            <CoordinateChips readout={readout} />
            <IonLoading isOpen={!terrainReady} message="Cargando terreno…" />
        </AppLayout>
    );
};

export default MapPage;
