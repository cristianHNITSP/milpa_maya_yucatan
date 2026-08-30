import { useState, useEffect, useMemo, useCallback } from 'react';
import { avisoOk, AVISO_DESCARTABLE } from '../utils/avisos';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonNote,
    IonSearchbar,
    IonSpinner,
    IonProgressBar,
    IonText,
    useIonToast,
} from '@ionic/react';
import {
    close,
    cloudDownloadOutline,
    checkmarkCircle,
    trashOutline,
    checkboxOutline,
    squareOutline,
    layersOutline,
} from 'ionicons/icons';
import {
    obtenerManifiesto,
    listarDescargados,
    descargarMunicipio,
    eliminarMunicipio,
    obtenerMunicipiosActivos,
    alternarMunicipioActivo,
    MAX_MUNICIPIOS_ACTIVOS,
} from '../utils/relieveOffline';
import { descargarCapasOffline, estanDescargadasCapas, tamanoCapasOffline, eliminarCapasOffline } from '../utils/rasterOffline';

const formatoMB = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
const formatoKB = (bytes) => `${Math.max(1, Math.round(bytes / 1e3))} KB`;

/**
 * Selector de descargas offline del relieve (DEM). Cada municipio es un
 * .pmtiles chico (1-8MB, ver backend/scripts/generar_relieve_offline.py) que
 * se guarda en el dispositivo con Capacitor Filesystem — pensado para
 * trabajar sin conexión en campo. Se pueden marcar varios como "activos"
 * (checkbox, hasta MAX_MUNICIPIOS_ACTIVOS) — MapView los combina como fuente
 * de terreno cuando no hay red, para que una parcela en el borde entre dos
 * municipios no se quede con el relieve cortado a la mitad.
 */
const DescargasRelieveModal = ({ isOpen, onDidDismiss }) => {
    const [presentToast] = useIonToast();
    const [manifiesto, setManifiesto] = useState(null);
    const [error, setError] = useState(false);
    const [descargados, setDescargados] = useState({});
    const [enProgreso, setEnProgreso] = useState({});
    const [activos, setActivos] = useState(obtenerMunicipiosActivos());
    const [busqueda, setBusqueda] = useState('');

    // Capas de datos GIS (irradiación/precipitación/ET0/evaporación/nivel
    // freático/aptitud) — paquete único, estatal, aparte del relieve por
    // municipio (ver utils/rasterOffline.js).
    const [capasDescargadas, setCapasDescargadas] = useState(false);
    const [capasTamano, setCapasTamano] = useState(0);
    const [capasProgreso, setCapasProgreso] = useState(null); // null = no está descargando

    const refrescarCapas = useCallback(async () => {
        setCapasDescargadas(await estanDescargadasCapas());
        setCapasTamano(await tamanoCapasOffline());
    }, []);

    const refrescarDescargados = useCallback(async () => {
        const lista = await listarDescargados();
        setDescargados(Object.fromEntries(lista.map((d) => [d.clave, d])));
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        (async () => {
            await refrescarDescargados();
            await refrescarCapas();
            if (manifiesto) return;
            try {
                setManifiesto(await obtenerManifiesto());
            } catch {
                setError(true);
            }
        })();
    }, [isOpen, manifiesto, refrescarDescargados, refrescarCapas]);

    const filtrados = useMemo(() => {
        if (!manifiesto) return [];
        const q = busqueda.trim().toLowerCase();
        return q ? manifiesto.filter((m) => m.nombre.toLowerCase().includes(q)) : manifiesto;
    }, [manifiesto, busqueda]);

    const handleDescargar = async (m) => {
        setEnProgreso((p) => ({ ...p, [m.clave]: 0 }));
        try {
            await descargarMunicipio(m, (frac) => setEnProgreso((p) => ({ ...p, [m.clave]: frac })));
            await refrescarDescargados();
            // Primera descarga de la sesión: se vuelve activo automático, así
            // el modo offline funciona sin un segundo paso manual.
            if (activos.length === 0 && alternarMunicipioActivo(m.clave)) {
                setActivos(obtenerMunicipiosActivos());
            }
            avisoOk(`${m.nombre} disponible sin conexión.`);
        } catch {
            presentToast({ message: `No se pudo descargar ${m.nombre}. Revisa tu conexión.`, duration: 2500, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
        } finally {
            setEnProgreso((p) => {
                const resto = { ...p };
                delete resto[m.clave];
                return resto;
            });
        }
    };

    const handleEliminar = async (m) => {
        await eliminarMunicipio(m.clave);
        await refrescarDescargados();
        setActivos(obtenerMunicipiosActivos());
    };

    const handleActivar = (m) => {
        const quedoActivo = alternarMunicipioActivo(m.clave);
        setActivos(obtenerMunicipiosActivos());
        if (!quedoActivo && !activos.includes(m.clave)) {
            // alternarMunicipioActivo() devuelve false tanto al desmarcar
            // como al chocar con el tope — solo el tope necesita avisarse.
            presentToast({
                message: `Ya tienes ${MAX_MUNICIPIOS_ACTIVOS} municipios activos. Desmarca uno antes de agregar otro.`,
                duration: 2500,
                position: 'top',
                color: 'warning',
                ...AVISO_DESCARTABLE,
            });
        }
    };

    const handleDescargarCapas = async () => {
        setCapasProgreso(0);
        try {
            await descargarCapasOffline(setCapasProgreso);
            await refrescarCapas();
            avisoOk('Capas de datos disponibles sin conexión.');
        } catch {
            presentToast({ message: 'No se pudieron descargar las capas de datos. Revisa tu conexión.', duration: 2500, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
        } finally {
            setCapasProgreso(null);
        }
    };

    const handleEliminarCapas = async () => {
        await eliminarCapasOffline();
        await refrescarCapas();
    };

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Relieve sin conexión</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
                <IonToolbar>
                    <IonSearchbar
                        placeholder="Buscar municipio"
                        value={busqueda}
                        onIonInput={(e) => setBusqueda(e.detail.value)}
                        debounce={150}
                    />
                </IonToolbar>
            </IonHeader>

            <IonContent>
                {/* Capas de datos GIS: paquete ÚNICO y estatal (una sola
                    grilla sobre todo Yucatán, no una por municipio — ver
                    utils/gisRasterDatos.js), así que va aparte de la lista
                    de municipios de abajo, no dentro de ella. */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Capas de datos</IonLabel>
                    </IonListHeader>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                        <IonLabel className="ion-text-wrap">
                            Irradiación, precipitación, ET0, evaporación, nivel freático y aptitud
                            {capasProgreso !== null ? (
                                <IonProgressBar value={capasProgreso} className="ion-margin-top" />
                            ) : (
                                <IonNote className="ion-text-wrap" style={{ display: 'block' }}>
                                    {capasDescargadas
                                        ? `Disponibles sin conexión (${formatoKB(capasTamano)})`
                                        : 'Del mes actual, para todo el estado. Para verlas en el mapa sin internet.'}
                                </IonNote>
                            )}
                        </IonLabel>
                        {capasProgreso === null && (
                            <IonButton
                                slot="end"
                                fill="clear"
                                color={capasDescargadas ? 'danger' : 'primary'}
                                onClick={capasDescargadas ? handleEliminarCapas : handleDescargarCapas}
                            >
                                <IonIcon slot="icon-only" icon={capasDescargadas ? trashOutline : cloudDownloadOutline} />
                            </IonButton>
                        )}
                        {capasDescargadas && capasProgreso === null && (
                            <IonIcon icon={checkmarkCircle} color="success" style={{ marginInlineEnd: 4 }} />
                        )}
                    </IonItem>
                </IonList>

                <IonList inset>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                        <IonLabel className="ion-text-wrap">
                            <p>
                                Descarga el relieve de un municipio para verlo en el mapa sin internet. Puedes
                                marcar hasta {MAX_MUNICIPIOS_ACTIVOS} a la vez
                                (<IonIcon icon={checkboxOutline} style={{ verticalAlign: '-2px' }} />). Es útil
                                si tu parcela cae en el borde entre dos municipios: el relieve se ve continuo
                                entre los que marques, en vez de cortarse en la línea municipal.
                            </p>
                        </IonLabel>
                    </IonItem>
                </IonList>

                {error && (
                    <div className="ion-padding ion-text-center">
                        <IonText color="danger">
                            <p>No se pudo cargar el catálogo de municipios. Revisa tu conexión e intenta de nuevo.</p>
                        </IonText>
                    </div>
                )}

                {!manifiesto && !error && (
                    <div className="ion-padding ion-text-center">
                        <IonSpinner name="crescent" />
                    </div>
                )}

                {manifiesto && (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>{filtrados.length} municipios</IonLabel>
                        </IonListHeader>
                        {filtrados.map((m) => {
                            const yaDescargado = !!descargados[m.clave];
                            const progreso = enProgreso[m.clave];
                            const descargando = progreso !== undefined;
                            return (
                                <IonItem key={m.clave} lines="full">
                                    {yaDescargado && (
                                        <IonIcon
                                            slot="start"
                                            icon={activos.includes(m.clave) ? checkboxOutline : squareOutline}
                                            color={activos.includes(m.clave) ? 'primary' : 'medium'}
                                            style={{ cursor: 'pointer' }}
                                            onClick={() => handleActivar(m)}
                                            aria-label={
                                                activos.includes(m.clave)
                                                    ? `Quitar ${m.nombre} de sin conexión`
                                                    : `Usar ${m.nombre} sin conexión`
                                            }
                                        />
                                    )}
                                    <IonLabel>
                                        {m.nombre}
                                        {descargando ? (
                                            <IonProgressBar value={progreso} className="ion-margin-top" />
                                        ) : (
                                            <IonNote className="ion-text-wrap" style={{ display: 'block' }}>
                                                {/* Sin "·" de adorno (§3): el
                                                    tamaño entre paréntesis es
                                                    puntuación normal, no un
                                                    separador decorativo. */}
                                                {yaDescargado
                                                    ? `Descargado (${formatoMB(descargados[m.clave].sizeBytes)})`
                                                    : formatoMB(m.size_bytes)}
                                            </IonNote>
                                        )}
                                    </IonLabel>
                                    {!descargando && (
                                        <IonButton
                                            slot="end"
                                            fill="clear"
                                            color={yaDescargado ? 'danger' : 'primary'}
                                            onClick={() => (yaDescargado ? handleEliminar(m) : handleDescargar(m))}
                                        >
                                            <IonIcon
                                                slot="icon-only"
                                                icon={yaDescargado ? trashOutline : cloudDownloadOutline}
                                            />
                                        </IonButton>
                                    )}
                                    {yaDescargado && !descargando && (
                                        <IonIcon icon={checkmarkCircle} color="success" style={{ marginInlineEnd: 4 }} />
                                    )}
                                </IonItem>
                            );
                        })}
                    </IonList>
                )}
            </IonContent>
        </IonModal>
    );
};

export default DescargasRelieveModal;
