import { useState, useEffect, useCallback } from 'react';
import { presentarAviso, avisoOk, AVISO_DESCARTABLE } from '../utils/avisos';
import Cabecera from './bits/Cabecera';
import { IonModal, IonIcon, IonContent } from '@ionic/react';
import {
    close,
    cloudDownloadOutline,
    checkmarkCircle,
    trashOutline,
    layersOutline,
    leafOutline,
    businessOutline,
    storefrontOutline,
} from 'ionicons/icons';
import {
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
    espacioAlmacenamiento,
    listarDesactualizados,
    SinEspacioError,
} from '../utils/relieveOffline';
import { pesoCachePersistente } from '../utils/arbolesCachePersistente';
import { descargarCapasOffline, estanDescargadasCapas, tamanoCapasOffline, eliminarCapasOffline } from '../utils/rasterOffline';
import { URL_ESTATAL_POR_CAPA } from '../utils/relieveConfig';
import StatusMark from './bits/StatusMark';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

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
const formatoGB = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : formatoMB(bytes));

// El error de una descarga, dicho de forma que se pueda actuar: no es lo
// mismo "no hay red" que "no cabe".
const motivoFallo = (err) => (err instanceof SinEspacioError
    ? `No hay espacio suficiente (${err.message.toLowerCase()}). Borra otra descarga y vuelve a intentarlo.`
    : 'Revisa tu conexión.');

// Ciudad 3D es 7 archivos por dentro (ver CAPAS_CIUDAD3D en
// utils/relieveOffline.js) pero un solo botón aquí — estas dos funciones son
// el único sitio que sabe la diferencia entre "una capa" y "el paquete".
const NOMBRE_ESTADO = {
    dosel: 'La vegetación (dosel y uso de suelo) del estado completo',
    ciudad3d: 'Ciudad 3D del estado completo',
    negocios: 'Los negocios (DENUE) del estado completo',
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
 * Descargas sin conexión: los .pmtiles estatales (vegetación, Ciudad 3D,
 * negocios) y el paquete de capas de datos, guardados en el dispositivo para
 * trabajar en campo sin red. El relieve ya no se descarga: solo alimenta el
 * sombreado del mapa, que va en streaming.
 */
const DescargasRelieveModal = ({ isOpen, onDidDismiss }) => {
    const presentToast = presentarAviso; // Sileo, ver utils/avisos.js
    // Capas de datos GIS (irradiación/precipitación/ET0/evaporación/nivel
    // freático/aptitud) — paquete único, estatal (ver utils/rasterOffline.js).
    const [capasDescargadas, setCapasDescargadas] = useState(false);
    const [capasTamano, setCapasTamano] = useState(0);
    const [capasProgreso, setCapasProgreso] = useState(null); // null = no está descargando

    // ── Descargas de "todo el estado", por capa ─────────────────────────────
    // El .pmtiles estatal completo, tal cual ya lo sirve el mapa en streaming.
    // Mismo patrón para todas, así que va en UN estado con la capa como llave
    // — Ciudad 3D entra igual, aunque por dentro sea 7 archivos (ver
    // descargarCiudad3DCompleta en utils/relieveOffline.js).
    // `pendiente`: {bytesRecibidos, total} de una descarga que se cortó a
    // medias (se cerró la app, se perdió la red) — null si no hay ninguna.
    // La misma función de descarga de siempre RETOMA sola desde ahí (ver
    // utils/relieveOffline.js::guardarPorBloques); esto es solo para que la
    // UI lo muestre ANTES de que el usuario vuelva a tocar el botón.
    const [estado, setEstado] = useState({
        dosel: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
        ciudad3d: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
        negocios: { descargado: false, local: 0, remoto: 0, progreso: null, pendiente: null },
    });
    const actualizarEstado = (capa, cambios) => setEstado((e) => ({ ...e, [capa]: { ...e[capa], ...cambios } }));

    // Espacio del sitio (cuota del navegador) y cuánto de lo usado es
    // precarga del mapa, que se libera sola si una descarga no cabe.
    const [espacio, setEspacio] = useState(null);
    const [viejos, setViejos] = useState(new Set());
    const refrescarEspacio = useCallback(async () => {
        const [e, precargado, desact] = await Promise.all([espacioAlmacenamiento(), pesoCachePersistente(), listarDesactualizados()]);
        setEspacio(e ? { ...e, precargado } : null);
        setViejos(new Set(desact.map((d) => d.id)));
    }, []);

    const refrescarEstadoCompleto = useCallback(async () => {
        const [negDesc, negLocal, negRemoto, negPendiente] = await Promise.all([
            estaEstadoDescargado('negocios'), tamanoEstadoDescargado('negocios'),
            tamanoRemoto(URL_ESTATAL_POR_CAPA.negocios()), progresoPendienteEstado('negocios'),
        ]);
        actualizarEstado('negocios', {
            descargado: negDesc, local: negLocal, remoto: negRemoto, pendiente: negPendiente,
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

    useEffect(() => {
        if (!isOpen) return;
        (async () => {
            await refrescarCapas();
            await refrescarEstadoCompleto();
            await refrescarEspacio();
        })();
    }, [isOpen, refrescarCapas, refrescarEstadoCompleto, refrescarEspacio]);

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
        } catch (err) {
            presentToast({
                message: `No se pudo descargar "${NOMBRE_ESTADO[capa]}". ${motivoFallo(err)}`,
                duration: 3200, position: 'top', color: 'danger', ...AVISO_DESCARTABLE,
            });
        } finally {
            actualizarEstado(capa, { progreso: null });
            refrescarEspacio();
        }
    };

    const handleEliminarEstado = async (capa) => {
        await eliminarPorCapaEstado(capa);
        await refrescarEstadoCompleto();
        refrescarEspacio();
    };

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <Cabecera
                variante="hoja"
                titulo="Descargas sin conexión"
                fin={<Boton variante="claro" icono={close} onClick={onDidDismiss} aria-label="Cerrar" />}
            />

            <IonContent>
                {espacio && (
                    <Seccion>
                        <Renglon lines="none">
                            <Rotulo className="ion-text-wrap">
                                Espacio para descargas: <span className="mono">{formatoGB(espacio.disponible)}</span>
                                <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                    {`Usado ${formatoGB(espacio.usado)} de ${formatoGB(espacio.cuota)}.`}
                                    {espacio.precargado > 0
                                        && ` El mapa guarda ${formatoMB(espacio.precargado)} de zonas que ya visitaste; se liberan solos si una descarga no cabe o si pasan tres semanas sin usarse.`}
                                </Nota>
                            </Rotulo>
                        </Renglon>
                    </Seccion>
                )}
                {/* ── El estado COMPLETO, capa por capa ───────────────────
                    El archivo estatal entero, tal cual el mapa ya lo
                    streamea. Se avisa el tamaño real (HEAD, no un número
                    fijo) antes de que el usuario confirme, porque edificios
                    ronda 150 MB. */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Mapas de todo el estado</Rotulo>
                    </SeccionTitulo>
                    {[
                        // Nombre corto y qué trae, en dos líneas: el nombre dice
                        // qué es y el detalle, qué incluye (§3.1: nada de "título —
                        // alcance").
                        { capa: 'dosel', icono: leafOutline, titulo: 'Vegetación', detalle: 'Dosel y uso de suelo' },
                        { capa: 'ciudad3d', icono: businessOutline, titulo: 'Ciudad 3D', detalle: 'Edificios, calles y agua' },
                        { capa: 'negocios', icono: storefrontOutline, titulo: 'Negocios', detalle: 'Directorio de negocios (DENUE, INEGI)' },
                    ].map(({ capa, icono, titulo, detalle }, i, arr) => {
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
                            <Renglon key={capa} lines={i === arr.length - 1 ? 'none' : undefined}>
                                <IonIcon slot="start" icon={icono} color={pausada ? 'warning' : 'medium'} aria-hidden="true" />
                                <Rotulo className="ion-text-wrap">
                                    {titulo}
                                    <Nota className="ion-text-wrap" style={{ display: 'block' }}>{detalle}</Nota>
                                    {descargando ? (
                                        <StatusMark
                                            className="descarga-progreso"
                                            status="running"
                                            progress={info.progreso}
                                            label={`Descargando, ${Math.round((info.progreso ?? 0) * 100)} %`}
                                            fontSize={13}
                                        />
                                    ) : (
                                        <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                            {info.descargado
                                                ? viejos.has(`estado:${capa}`)
                                                    ? `Hay una versión nueva (${formatoMB(info.local)} guardado). Bórralo y vuelve a descargarlo, o actualízalo desde Avisos.`
                                                    : `Disponible sin conexión (${formatoMB(info.local)})`
                                                : pausada
                                                    ? `Pausada en ${Math.round(fraccionPausada * 100)} % (${formatoMB(info.pendiente.bytesRecibidos)} de ${formatoMB(info.pendiente.total)}). Toca para reanudar.`
                                                    : info.remoto
                                                        ? `${formatoMB(info.remoto)}. Se descarga una vez y se actualiza cuando tú lo pidas.`
                                                        : 'Calculando tamaño...'}
                                        </Nota>
                                    )}
                                </Rotulo>
                                {!descargando && (
                                    <Boton variante="claro" tam="sm" icono={info.descargado ? trashOutline : cloudDownloadOutline} slot="end" className={info.descargado ? 'boton--tinta-peligro' : pausada ? 'boton--tinta-aviso' : ''} aria-label={info.descargado ? 'Borrar la descarga' : pausada ? 'Reanudar la descarga' : 'Descargar'} onClick={() => (info.descargado ? handleEliminarEstado(capa) : handleDescargarEstado(capa))} />
                                )}
                                {/* Pausada: además de "reanudar" (el botón de arriba),
                                    dejar CANCELAR — borra el archivo parcial y el
                                    progreso guardado, no solo "seguir esperando".
                                    Sin esto no había forma de deshacerse de una
                                    descarga a medias salvo terminarla. */}
                                {pausada && !descargando && (
                                    <Boton variante="claro" tam="sm" icono={trashOutline} slot="end" onClick={() => handleEliminarEstado(capa)} className="boton--tinta-peligro" />
                                )}
                                {info.descargado && !descargando && (
                                    <IonIcon icon={checkmarkCircle} color="success" style={{ marginInlineEnd: 4 }} />
                                )}
                            </Renglon>
                        );
                    })}
                </Seccion>

                {/* Capas de datos GIS: paquete ÚNICO y estatal (una sola
                    grilla sobre todo Yucatán — ver utils/gisRasterDatos.js). */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Capas de datos</Rotulo>
                    </SeccionTitulo>
                    <Renglon lines="none">
                        <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                        <Rotulo className="ion-text-wrap">
                            Irradiación, precipitación, ET0, evaporación, nivel freático y aptitud
                            {capasProgreso !== null ? (
                                <StatusMark
                                    className="descarga-progreso"
                                    status="running"
                                    progress={capasProgreso}
                                    label={`Descargando, ${Math.round(capasProgreso * 100)} %`}
                                    fontSize={13}
                                />
                            ) : (
                                <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                    {capasDescargadas
                                        ? `Disponibles sin conexión (${formatoKB(capasTamano)})`
                                        : 'Del mes actual, para todo el estado. Para verlas en el mapa sin internet.'}
                                </Nota>
                            )}
                        </Rotulo>
                        {capasProgreso === null && (
                            <Boton variante="claro" tam="sm" icono={capasDescargadas ? trashOutline : cloudDownloadOutline} slot="end" className={capasDescargadas ? 'boton--tinta-peligro' : ''} aria-label={capasDescargadas ? 'Borrar las capas descargadas' : 'Descargar las capas'} onClick={capasDescargadas ? handleEliminarCapas : handleDescargarCapas} />
                        )}
                        {capasDescargadas && capasProgreso === null && (
                            <IonIcon icon={checkmarkCircle} color="success" style={{ marginInlineEnd: 4 }} />
                        )}
                    </Renglon>
                </Seccion>
            </IonContent>
        </IonModal>
    );
};

export default DescargasRelieveModal;
