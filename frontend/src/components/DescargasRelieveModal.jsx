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
    globeOutline,
    leafOutline,
    businessOutline,
} from 'ionicons/icons';
import {
    obtenerManifiesto,
    listarDescargados,
    descargarMunicipio,
    eliminarMunicipio,
    obtenerMunicipiosActivos,
    alternarMunicipioActivo,
    MAX_MUNICIPIOS_ACTIVOS,
    estaEstadoDescargado,
    tamanoEstadoDescargado,
    descargarEstadoCompleto,
    eliminarEstadoDescargado,
    ciudad3DCompletaDescargada,
    tamanoCiudad3DDescargada,
    descargarCiudad3DCompleta,
    eliminarCiudad3DCompleta,
    CAPAS_CIUDAD3D,
    CAPAS_VEGETACION,
    descargarVegetacionCompleta,
    eliminarVegetacionCompleta,
    vegetacionCompletaDescargada,
    tamanoVegetacionDescargada,
    progresoPendienteEstado,
} from '../utils/relieveOffline';
import { descargarCapasOffline, estanDescargadasCapas, tamanoCapasOffline, eliminarCapasOffline } from '../utils/rasterOffline';
import { relieveEstadoUrl, URL_ESTATAL_POR_CAPA } from '../utils/relieveConfig';

// Tamaño remoto REAL (no un número fijo escrito a mano, que se desactualiza
// en cuanto alguien regenera el archivo — como pasó hace poco con el cambio
// a WEBP) — un HEAD no descarga nada, solo lee el `Content-Length` que el
// servidor ya manda (Flask/Nginx lo ponen solos al servir un archivo
// estático). Se muestra ANTES de que el usuario confirme la descarga: con
// edificios rondando 234MB, avisar el tamaño no es opcional.
async function tamanoRemoto(url) {
    try {
        const res = await fetch(url, { method: 'HEAD' });
        return Number(res.headers.get('Content-Length')) || 0;
    } catch {
        return 0;
    }
}

const formatoMB = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
const formatoKB = (bytes) => `${Math.max(1, Math.round(bytes / 1e3))} KB`;

// Ciudad 3D es 7 archivos por dentro (ver CAPAS_CIUDAD3D en
// utils/relieveOffline.js) pero un solo botón aquí — estas dos funciones son
// el único sitio que sabe la diferencia entre "una capa" y "el paquete".
const NOMBRE_ESTADO = {
    relieve: 'El relieve del estado completo',
    dosel: 'La vegetación (dosel y uso de suelo) del estado completo',
    ciudad3d: 'Ciudad 3D del estado completo',
};
// Vegetación también es paquete: dosel + uso de suelo (ver CAPAS_VEGETACION).
function descargarPorCapaEstado(capa, onProgreso) {
    if (capa === 'ciudad3d') return descargarCiudad3DCompleta(onProgreso);
    if (capa === 'dosel') return descargarVegetacionCompleta(onProgreso);
    return descargarEstadoCompleto(capa, onProgreso);
}
function eliminarPorCapaEstado(capa) {
    if (capa === 'ciudad3d') return eliminarCiudad3DCompleta();
    if (capa === 'dosel') return eliminarVegetacionCompleta();
    return eliminarEstadoDescargado(capa);
}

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

    // ── Descargas de "todo el estado", por capa ─────────────────────────────
    // Alternativa a elegir municipio por municipio (la lista de abajo, que
    // sigue existiendo para relieve): el .pmtiles estatal completo, tal cual
    // ya lo sirve el mapa en streaming. Mismo patrón para las tres, así que
    // va en UN estado con la capa como llave en vez de tres juegos de
    // variables sueltas — Ciudad 3D entra igual, aunque por dentro sea 7
    // archivos (ver descargarCiudad3DCompleta en utils/relieveOffline.js).
    // `pendiente`: {bytesRecibidos, total} de una descarga que se cortó a
    // medias (se cerró la app, se perdió la red) — null si no hay ninguna.
    // La misma función de descarga de siempre RETOMA sola desde ahí (ver
    // utils/relieveOffline.js::guardarPorBloques); esto es solo para que la
    // UI lo muestre ANTES de que el usuario vuelva a tocar el botón.
    const [estado, setEstado] = useState({
        relieve: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
        dosel: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
        ciudad3d: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
    });
    const actualizarEstado = (capa, cambios) => setEstado((e) => ({ ...e, [capa]: { ...e[capa], ...cambios } }));

    const refrescarEstadoCompleto = useCallback(async () => {
        const [relieveDesc, relieveLocal, relieveRemoto, relievePendiente] = await Promise.all([
            estaEstadoDescargado('relieve'), tamanoEstadoDescargado('relieve'), tamanoRemoto(relieveEstadoUrl()),
            progresoPendienteEstado('relieve'),
        ]);
        actualizarEstado('relieve', {
            descargado: relieveDesc, local: relieveLocal, remoto: relieveRemoto, pendiente: relievePendiente,
        });

        const [doselDesc, doselLocal, remotosVeg, pendientesVeg] = await Promise.all([
            vegetacionCompletaDescargada(), tamanoVegetacionDescargada(),
            Promise.all(CAPAS_VEGETACION.map((c) => tamanoRemoto(URL_ESTATAL_POR_CAPA[c]()))),
            Promise.all(CAPAS_VEGETACION.map(progresoPendienteEstado)),
        ]);
        actualizarEstado('dosel', {
            descargado: doselDesc, local: doselLocal,
            remoto: remotosVeg.reduce((a, b) => a + b, 0),
            pendiente: pendientesVeg.find(Boolean) ?? null,
        });

        const [ciudadDesc, ciudadLocal, tamanosRemotosCiudad, pendientesCiudad] = await Promise.all([
            ciudad3DCompletaDescargada(),
            tamanoCiudad3DDescargada(),
            Promise.all(CAPAS_CIUDAD3D.map((c) => tamanoRemoto(URL_ESTATAL_POR_CAPA[c]()))),
            Promise.all(CAPAS_CIUDAD3D.map(progresoPendienteEstado)),
        ]);
        // Se descargan en secuencia (ver descargarCiudad3DCompleta) — si se
        // interrumpió, LA que estaba en curso en ese momento es la única con
        // progreso pendiente; basta con encontrar esa una.
        const ciudadPendiente = pendientesCiudad.find(Boolean) ?? null;
        actualizarEstado('ciudad3d', {
            descargado: ciudadDesc, local: ciudadLocal,
            remoto: tamanosRemotosCiudad.reduce((a, b) => a + b, 0),
            pendiente: ciudadPendiente,
        });
    }, []);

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
            await refrescarEstadoCompleto();
            if (manifiesto) return;
            try {
                setManifiesto(await obtenerManifiesto());
            } catch {
                setError(true);
            }
        })();
    }, [isOpen, manifiesto, refrescarDescargados, refrescarCapas, refrescarEstadoCompleto]);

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

    const handleDescargarEstado = async (capa) => {
        actualizarEstado(capa, { progreso: 0 });
        try {
            await descargarPorCapaEstado(capa, (frac) => actualizarEstado(capa, { progreso: frac }));
            await refrescarEstadoCompleto();
            avisoOk(`${NOMBRE_ESTADO[capa]} disponible sin conexión.`);
        } catch {
            presentToast({
                message: `No se pudo descargar "${NOMBRE_ESTADO[capa]}". Revisa tu conexión.`,
                duration: 2500, position: 'top', color: 'danger', ...AVISO_DESCARTABLE,
            });
        } finally {
            actualizarEstado(capa, { progreso: null });
        }
    };

    const handleEliminarEstado = async (capa) => {
        await eliminarPorCapaEstado(capa);
        await refrescarEstadoCompleto();
    };

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Descargas sin conexión</IonTitle>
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
                {/* ── El estado COMPLETO, capa por capa ───────────────────
                    Alternativa a elegir municipio por municipio (relieve,
                    más abajo, es la única que hoy tiene ese selector) — el
                    archivo estatal entero, tal cual el mapa ya lo streamea.
                    Pedido explícito: "no veo opción para descargar dosel,
                    ciudad 3D... y tampoco el relieve de toda la península".
                    Dosel y Ciudad 3D SOLO tienen esta opción por ahora (sin
                    selector por municipio todavía) — se avisa el tamaño real
                    (HEAD, no un número fijo) antes de que el usuario
                    confirme, porque edificios ronda 234MB. */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>El estado completo</IonLabel>
                    </IonListHeader>
                    {[
                        { capa: 'relieve', icono: globeOutline, titulo: 'Relieve — toda la península' },
                        { capa: 'dosel', icono: leafOutline, titulo: 'Vegetación (dosel y uso de suelo) — todo el estado' },
                        { capa: 'ciudad3d', icono: businessOutline, titulo: 'Ciudad 3D — edificios, calles y agua' },
                    ].map(({ capa, icono, titulo }, i, arr) => {
                        const info = estado[capa];
                        const descargando = info.progreso !== null;
                        // Pausada: hay progreso guardado de un intento anterior que se
                        // cortó (se cerró la app, se fue la red) — el botón sigue
                        // siendo "descargar" (la función ya sabe retomar sola desde
                        // ahí, ver guardarPorBloques), solo cambia el texto/ícono para
                        // que no se lea como "nunca se intentó".
                        const pausada = !descargando && !info.descargado && !!info.pendiente;
                        const fraccionPausada = pausada && info.pendiente.total
                            ? info.pendiente.bytesRecibidos / info.pendiente.total : 0;
                        return (
                            <IonItem key={capa} lines={i === arr.length - 1 ? 'none' : undefined}>
                                <IonIcon slot="start" icon={icono} color={pausada ? 'warning' : 'medium'} aria-hidden="true" />
                                <IonLabel className="ion-text-wrap">
                                    {titulo}
                                    {descargando ? (
                                        <IonProgressBar value={info.progreso} className="ion-margin-top" />
                                    ) : (
                                        <IonNote className="ion-text-wrap" style={{ display: 'block' }}>
                                            {info.descargado
                                                ? `Disponible sin conexión (${formatoMB(info.local)})`
                                                : pausada
                                                    ? `Pausada — ${Math.round(fraccionPausada * 100)}% (${formatoMB(info.pendiente.bytesRecibidos)} de ${formatoMB(info.pendiente.total)}). Toca para reanudar.`
                                                    : info.remoto
                                                        ? `${formatoMB(info.remoto)} — se descarga una vez, se actualiza cuando tú lo pidas`
                                                        : 'Calculando tamaño...'}
                                        </IonNote>
                                    )}
                                </IonLabel>
                                {!descargando && (
                                    <IonButton
                                        slot="end"
                                        fill="clear"
                                        color={info.descargado ? 'danger' : pausada ? 'warning' : 'primary'}
                                        onClick={() => (info.descargado ? handleEliminarEstado(capa) : handleDescargarEstado(capa))}
                                    >
                                        <IonIcon slot="icon-only" icon={info.descargado ? trashOutline : cloudDownloadOutline} />
                                    </IonButton>
                                )}
                                {/* Pausada: además de "reanudar" (el botón de arriba),
                                    dejar CANCELAR — borra el archivo parcial y el
                                    progreso guardado, no solo "seguir esperando".
                                    Sin esto no había forma de deshacerse de una
                                    descarga a medias salvo terminarla. */}
                                {pausada && !descargando && (
                                    <IonButton slot="end" fill="clear" color="danger" onClick={() => handleEliminarEstado(capa)}>
                                        <IonIcon slot="icon-only" icon={trashOutline} />
                                    </IonButton>
                                )}
                                {info.descargado && !descargando && (
                                    <IonIcon icon={checkmarkCircle} color="success" style={{ marginInlineEnd: 4 }} />
                                )}
                            </IonItem>
                        );
                    })}
                </IonList>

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
                    <IonListHeader>
                        <IonLabel>Relieve por municipio</IonLabel>
                    </IonListHeader>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                        <IonLabel className="ion-text-wrap">
                            <p>
                                Alternativa a "toda la península" de arriba: descarga solo tu municipio (o
                                hasta {MAX_MUNICIPIOS_ACTIVOS} a la vez
                                (<IonIcon icon={checkboxOutline} style={{ verticalAlign: '-2px' }} />)) si no
                                necesitas el estado entero. Es útil si tu parcela cae en el borde entre dos
                                municipios: el relieve se ve continuo entre los que marques, en vez de
                                cortarse en la línea municipal.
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
