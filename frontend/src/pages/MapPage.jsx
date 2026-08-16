import { useState, useEffect, useRef } from 'react';
import { IonSpinner, IonFab, IonFabButton, IonIcon, useIonToast, useIonActionSheet } from '@ionic/react';
import { water, mapOutline, leafOutline, informationCircleOutline, checkmarkOutline, closeCircleOutline } from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import MapView from '../components/MapView';
import AvisoModal from '../components/ui/AvisoModal';
import { BASE_LAYERS } from '../components/mapBaseLayers';
import CreditosMapaModal from '../components/CreditosMapaModal';
import CoordinateChips from '../components/CoordinateChips';
import LeyendaVegetacion from '../components/LeyendaVegetacion';
import LeyendaRaster from '../components/LeyendaRaster';
import { pointInFeature } from '../utils/geo';
import yucatanFrontera from './data/yucatan-frontera.json';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { reactivarDescargasLocales, obtenerMunicipiosActivos } from '../utils/relieveOffline';
import { onProgresoCarga } from '../utils/progresoCarga';
import { alturaDoselEn } from '../utils/dosel';
import { lugarCercano } from '../utils/lugarCercano';
import { esModoIOS } from '../utils/platform';
import { DIMENSIONES_RASTER } from '../utils/gisRasterDatos';
import { obtenerRasterCapa, establecerActivo as establecerRasterActivo, establecerDimension as establecerRasterDimension } from '../utils/rasterCapaEstilo';
import './MapPage.css';

// Avisos de punto inválido: icono grande + texto corto sin jerga técnica
// (nada de "elevación ≤ 0 m") — pensado para alfabetización baja, el icono
// debe entenderse solo. Ver components/ui/AvisoModal.jsx.
const AVISOS = {
    agua: {
        icon: water,
        tone: 'danger',
        title: 'Es agua',
        subtitle: 'Ahí no se puede sembrar. Toca un punto de tierra firme.',
    },
    fueraDeYucatan: {
        icon: mapOutline,
        tone: 'warning',
        title: 'Fuera de Yucatán',
        subtitle: 'Toca un punto dentro del estado de Yucatán.',
    },
};

// MapLibre usa orden [lng, lat]. Centro y límites del estado de Yucatán.
const YUCATAN_CENTER = [-89.624, 20.967];
const YUCATAN_BOUNDS = [[-90.9, 19.2], [-87.0, 22.1]]; // [[W,S],[E,N]] con margen

const MapPage = () => {
    const [presentToast] = useIonToast();
    const [presentActionSheet] = useIonActionSheet();
    const [readout, setReadout] = useState(null);
    const [baseLayer, setBaseLayer] = useState(BASE_LAYERS.SATELITE);
    // El terreno (DEM) está listo cuando el mapa quedó 'idle' tras cargar los
    // tiles visibles; hasta entonces mostramos un loading y bloqueamos clics.
    const [terrainReady, setTerrainReady] = useState(false);
    // Marcador del punto elegido, gestionado por MapView (se borra con null).
    const [marker, setMarker] = useState(null);
    // Qué aviso mostrar (clave de AVISOS) o null si no hay ninguno abierto.
    const [aviso, setAviso] = useState(null);
    // Capa de color de altura de dosel (utils/dosel.js) — prendida por
    // defecto (ver components/dosel.js); el usuario la puede apagar con el
    // botón de la hoja si prefiere ver el satélite sin el tinte.
    const [mostrarDosel, setMostrarDosel] = useState(true);
    // Créditos del mapa: cerrado al montar, y sin persistencia — solo se abre
    // si el usuario toca el botón.
    const [creditos, setCreditos] = useState(false);

    // Progreso de carga del relieve (utils/relieveHybrid.js): no hay un
    // total de MB conocido de antemano (los tiles que hacen falta cambian
    // según hacia dónde mira la cámara), así que el "%" es tiles pedidos vs.
    // resueltos — mismo criterio que usan otros mapas con terreno dinámico.
    // Nota: en modo offline (offlineClaves) esto no aplica — ese camino no
    // pasa por el protocolo híbrido, así que no hay progreso que mostrar.
    const [progresoRelieve, setProgresoRelieve] = useState({ solicitados: 0, resueltos: 0, bytes: 0 });
    useEffect(() => onProgresoCarga(setProgresoRelieve), []);
    const porcentajeRelieve = progresoRelieve.solicitados
        ? Math.round((progresoRelieve.resueltos / progresoRelieve.solicitados) * 100)
        : 0;
    const mbRelieve = (progresoRelieve.bytes / 1e6).toFixed(1);

    // Relieve sin conexión: mientras hay red, siempre el maestro estatal
    // (streaming, cubre todo Yucatán). Sin red, el municipio que el usuario
    // marcó como activo en Preferencias → Datos sin conexión (si descargó
    // alguno) — ver components/DescargasRelieveModal.jsx.
    const conectado = useNetworkStatus();
    const [municipioLocalListo, setMunicipioLocalListo] = useState(false);
    useEffect(() => {
        reactivarDescargasLocales().finally(() => setMunicipioLocalListo(true));
    }, []);
    const offlineClaves = !conectado && municipioLocalListo ? obtenerMunicipiosActivos() : [];

    const toqueIdRef = useRef(0);
    const lugarAbortRef = useRef(null);

    const handleReady = (map) => {
        // 'idle' = ya cargaron los tiles visibles (incluido el DEM), así
        // queryTerrainElevation devuelve datos.
        map.once('idle', () => setTerrainReady(true));
    };

    const handleClick = (e, map) => {
        if (!terrainReady) return; // aún cargando terreno
        const { lng, lat } = e.lngLat;

        // Elevación real sobre el nivel del mar (nuestro DEM/Terrarium ya
        // vienen referenciados al mar; { exaggerated: false } → metros
        // reales, sin la exageración visual). Devuelve null si los tiles
        // DEM no han cargado.
        const elevation = map.queryTerrainElevation(e.lngLat, { exaggerated: false });

        // Dos validaciones DISTINTAS, cada una con su aviso (icono + texto
        // simple, ver AVISOS arriba — nada de jerga técnica para el usuario).
        // El ORDEN importa: primero el polígono (frontera oficial de INEGI,
        // trazada con precisión), después la elevación. Al revés, cualquier
        // punto fuera del estado con elevación <= 0 (mar real, o el borde del
        // recorte del DEM, que fuera de la cobertura real del CEM queda en 0m
        // por diseño — ver backend/scripts/inegi_cem.py) se leía como "es
        // agua" en vez de "fuera de Yucatán", aunque el punto ni siquiera
        // esté en territorio del estado.
        // 1) Fuera del estado: el polígono traza la frontera/costa con precisión.
        if (!pointInFeature(lng, lat, yucatanFrontera)) {
            setReadout(null);
            setMarker(null);
            setAviso('fueraDeYucatan');
            return;
        }

        // 2) Agua / nivel del mar: elevación <= 0 DENTRO del estado (laguna,
        // cenote, manglar) — ya sabemos que el punto cae en Yucatán.
        if (elevation != null && elevation <= 0) {
            setReadout(null);
            setMarker(null);
            setAviso('agua');
            return;
        }

        setReadout({ x: lng, y: lat, elev: elevation, dosel: undefined, lugar: undefined });
        setMarker([lng, lat]);

        // Altura de dosel: consulta aparte (lee el pixel del PMTiles, ver
        // utils/dosel.js), no bloquea el resto del readout. `toqueIdRef`
        // evita que un toque viejo (más lento) pise el readout de uno nuevo.
        const idToque = ++toqueIdRef.current;
        alturaDoselEn(lng, lat).then((dosel) => {
            if (toqueIdRef.current !== idToque) return;
            setReadout((r) => (r ? { ...r, dosel } : r));
        });

        // Nombre del poblado más cercano (utils/lugarCercano.js, Nominatim).
        // Aparte de la elevación/dosel: cancela la petición anterior si el
        // usuario toca varias veces rápido — Nominatim es un servicio
        // público compartido, no vale la pena dejarle peticiones viejas en
        // vuelo que ya nadie va a leer.
        lugarAbortRef.current?.abort();
        const controlador = new AbortController();
        lugarAbortRef.current = controlador;
        lugarCercano(lng, lat, controlador.signal)
            .then((lugar) => {
                if (toqueIdRef.current !== idToque) return;
                setReadout((r) => (r ? { ...r, lugar } : r));
            })
            .catch(() => {}); // abortado o sin red: el chip se queda en "Buscando…" hasta el siguiente toque, no es grave
    };

    // "Copiar" del chip de acción (CoordinateChips.jsx): coordenadas listas
    // para pegar en WhatsApp, Google Maps o donde haga falta compartir el
    // punto — el formato "lat, lng" es el que reconoce Google Maps si lo
    // pegas directo en su buscador.
    const handleCopiar = async () => {
        if (!readout) return;
        const texto = `${readout.y.toFixed(6)}, ${readout.x.toFixed(6)}`;
        try {
            await navigator.clipboard.writeText(texto);
            presentToast({ message: 'Coordenadas copiadas', duration: 1800, position: 'bottom', color: 'success' });
        } catch {
            // Clipboard API puede fallar por permisos (sobre todo en iOS
            // fuera de un gesto directo del usuario, o en http sin TLS) —
            // se avisa en vez de fallar en silencio, el usuario puede
            // copiarlas a mano de los chips.
            presentToast({ message: 'No se pudo copiar. Anota las coordenadas de los chips.', duration: 2600, position: 'bottom', color: 'warning' });
        }
    };

    // "Compartir" — solo se pasa a CoordinateChips si el navegador tiene
    // Web Share (típicamente móvil); en desktop ese chip ni aparece (ver
    // CoordinateChips.jsx). El link de Google Maps hace que quien lo reciba
    // pueda abrirlo directo, no solo leer un par de números.
    const handleCompartir = async () => {
        if (!readout) return;
        try {
            await navigator.share({
                title: 'Ubicación en SIMDES',
                text: `${readout.y.toFixed(6)}, ${readout.x.toFixed(6)}`,
                url: `https://www.google.com/maps?q=${readout.y.toFixed(6)},${readout.x.toFixed(6)}`,
            });
        } catch {
            // AbortError si el usuario cierra la hoja de compartir sin
            // elegir nada — no es un error real, no hace falta avisar.
        }
    };

    // Menú de capas de datos. Es un ACTION SHEET nativo, no un panel propio:
    // §1.5 pide componentes de Ionic siempre que existan, y §14.5 ya viste los
    // action sheets con los colores del sistema en iOS. Además resuelve solo el
    // problema que tenía el panel hecho a mano — se salía de la pantalla cuando
    // no había hueco encima del botón, sin poder reposicionarse.
    //
    // La capa activa se marca con un icono de palomita (icono real, no un
    // carácter decorativo — §3), y hay una salida explícita para apagarla en
    // vez de "vuelve a tocar la que ya está activa", que no se adivina.
    const abrirCapasDatos = () => {
        const estado = obtenerRasterCapa();
        presentActionSheet({
            header: 'Capas de datos',
            buttons: [
                ...DIMENSIONES_RASTER.map((d) => {
                    const activa = estado.activo && estado.dimension === d.id;
                    return {
                        text: d.label,
                        icon: activa ? checkmarkOutline : undefined,
                        handler: () => {
                            establecerRasterDimension(d.id);
                            establecerRasterActivo(true);
                        },
                    };
                }),
                ...(estado.activo
                    ? [{
                        text: 'Quitar la capa',
                        icon: closeCircleOutline,
                        role: 'destructive',
                        handler: () => establecerRasterActivo(false),
                    }]
                    : []),
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    };

    return (
        <AppLayout title="Mapa" scrollY={false} pageHead={false}>
            <MapView
                center={YUCATAN_CENTER}
                zoom={8}
                minZoom={7}
                pitch={55}
                bearing={-18}
                maxBounds={YUCATAN_BOUNDS}
                terrain
                offlineClaves={offlineClaves}
                mostrarDosel={mostrarDosel}
                bloqueado={!terrainReady}
                navControl
                baseLayer={baseLayer}
                onBaseLayerChange={setBaseLayer}
                onAbrirCapas={abrirCapasDatos}
                marker={marker}
                onReady={handleReady}
                onClick={handleClick}
                style={{ position: 'absolute', inset: 0 }}
            />

            <CoordinateChips
                readout={readout}
                onCopiar={handleCopiar}
                onCompartir={navigator.share ? handleCompartir : undefined}
            />

            {/* Los controles del mapa se reparten por FUNCIÓN, no por hueco
                libre: a la derecha lo que cambia lo que se ve (zoom, brújula,
                terreno, capa base — los ancla MapView — y el dosel), a la
                izquierda lo que solo informa (créditos). Las dos columnas
                comparten aspecto: la receta única está en MapView.css. */}

            {/* Izquierda — créditos de las tecnologías del mapa, obligatorios
                por licencia (OSM/OpenTopoMap/Esri). Sustituyen al
                control de atribución de MapLibre, ver MapView.jsx. Arranca
                SIEMPRE cerrado: el estado es nuestro, así que ya no puede
                reaparecer desplegado al recargar. */}
            <IonFab vertical="bottom" horizontal="start" slot="fixed" className="map-fab-stack">
                <IonFabButton
                    onClick={() => setCreditos(true)}
                    aria-label="Créditos de las tecnologías del mapa"
                    title="Créditos"
                >
                    <IonIcon icon={informationCircleOutline} />
                </IonFabButton>
            </IonFab>

            {/* Derecha — capa de dosel, debajo de la columna de MapLibre. El
                activo va por clase y no con la prop `color`: aquí el botón es
                una celda plana de un grupo, no un FAB circular (MapView.css). */}
            <IonFab vertical="bottom" horizontal="end" slot="fixed" className="map-fab-stack">
                <IonFabButton
                    className={mostrarDosel ? 'map-ctrl--activo' : undefined}
                    onClick={() => setMostrarDosel((v) => !v)}
                    aria-label={mostrarDosel ? 'Ocultar vegetación' : 'Mostrar vegetación'}
                    title={mostrarDosel ? 'Ocultar vegetación' : 'Mostrar vegetación'}
                >
                    <IonIcon icon={leafOutline} />
                </IonFabButton>
            </IonFab>
            {mostrarDosel && <LeyendaVegetacion />}
            {/* Autocontrolada: se suscribe directo a rasterCapaEstilo.js y
                decide sola si mostrarse, así que va siempre montada aquí. */}
            <LeyendaRaster />
            {!terrainReady && (
                <div className="map-loading-overlay">
                    <div className="map-loading-card">
                        {/* El indicador de actividad de iOS es el de rayitas
                            radiales (UIActivityIndicatorView); el arco suave de
                            `crescent` es vocabulario de Material. El nombre es
                            una prop, no CSS, así que la piel se consulta aquí.
                            Se mira el MODO, no el aparato — ver esModoIOS(). */}
                        <IonSpinner name={esModoIOS() ? 'lines' : 'crescent'} />
                        <span className="map-loading-card__texto">Cargando terreno…</span>
                        {/* Dos datos separados por ESPACIADO, no por un "·"
                            (§3: nada de caracteres decorativos). */}
                        <span className="map-loading-card__progreso">
                            <span>{porcentajeRelieve}%</span>
                            <span>{mbRelieve} MB</span>
                        </span>
                        {/* La tarjeta NO tapa el mapa (fondo transparente,
                            ver MapPage.css) — el satélite ya se ve detrás
                            mientras carga el relieve 3D. Sin esta línea, esa
                            imagen de fondo se leía como algo decorativo o
                            roto ("¿por qué veo el mapa si dice que está
                            cargando?") en vez de una vista real ya
                            disponible, solo que todavía no tocable. */}
                        <span className="map-loading-card__subtexto">
                            Ya puedes ver el mapa; espera un momento para tocarlo
                        </span>
                    </div>
                </div>
            )}
            <CreditosMapaModal
                isOpen={creditos}
                onDidDismiss={() => setCreditos(false)}
                baseLayer={baseLayer}
            />

            {aviso && <AvisoModal isOpen onDidDismiss={() => setAviso(null)} {...AVISOS[aviso]} />}
        </AppLayout>
    );
};

export default MapPage;
