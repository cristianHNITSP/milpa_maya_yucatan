import { useCallback, useEffect, useRef, useState } from 'react';
import { IonList, IonListHeader, IonLabel, useIonRouter } from '@ionic/react';
import { notificationsOffOutline } from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import AvisoDocumento from '../components/AvisoDocumento';
import AvisoBusqueda from '../components/AvisoBusqueda';
import { useAvisosBusquedas } from '../hooks/useAvisosBusquedas';
import ListaVacia from '../components/ListaVacia';
import Paginador from '../components/Paginador';
import { SkeletonList } from '../components/LoadingSkeletons';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { apiFetch } from '../utils/apiCliente';
import { avisoError } from '../utils/avisos';
import { suscribir, iniciarHub, RECONECTADO } from '../utils/hubSocket';
import { conTiempoMinimo } from '../utils/tiempoMinimo';
import { useAuth } from '../context/AuthContext';
import '../components/NotificacionesModal.css';

/**
 * Todas las notificaciones, paginadas.
 *
 * ── Por qué una pantalla y no más panel ─────────────────────────────────
 *
 * El panel de la campana es para lo RECIENTE: se abre de pasada, para ver si
 * hay algo nuevo. Con el historial entero dentro se convertía en una lista
 * interminable metida en una hoja, que es el peor sitio para buscar algo —
 * sin paginar, sin poder volver atrás y perdiendo el sitio en cuanto se
 * cierra.
 *
 * Aquí es una pantalla de verdad: tiene URL propia, el botón de atrás
 * funciona, y se pasa de diez en diez con el mismo paginador que el resto de
 * listas de la aplicación.
 *
 * La página la sirve el backend (`GET /api/reportes?pagina=`), no se recorta
 * una lista traída entera: con cien documentos, traerlos todos para enseñar
 * diez es trabajo y datos que nadie pidió.
 */
const NotificacionesPage = () => {
    const { esInvitado } = useAuth();
    // Las búsquedas del bot, las mismas que enseña el panel de la campana.
    // No vienen del servidor (viven en utils/busquedasEnCurso.js, alimentadas
    // por el socket), así que no pasan por `cargar` ni por el paginador:
    // son un puñado y son de AHORA. Reportado: "esa notificación no sale
    // en la ruta de notificaciones, solo sale en el panel".
    const busquedas = useAvisosBusquedas();
    const router = useIonRouter();
    const [datos, setDatos] = useState(null);
    const [pagina, setPagina] = useState(1);
    const cargando = datos === null;
    // `cargando` solo es cierto ANTES de la primera carga (gatea el
    // skeleton) — una vez que `datos` deja de ser `null` se queda en falso
    // para siempre, así que no sirve para el botón "Actualizar" de
    // escritorio: al pulsarlo tras la carga inicial no pasaba nada visible
    // (ni gira el icono, ni se deshabilita), y si la lista no cambiaba
    // parecía que el botón no hacía nada. Este estado aparte sí se enciende
    // en CADA recarga, la inicial incluida.
    const [refrescando, setRefrescando] = useState(false);
    // Cuántas llamadas a `cargar` hay EN VUELO a la vez. Esta pantalla pide
    // datos desde varios sitios independientes (el montaje, los sockets
    // `REPORTE_LISTO`/`RECONECTADO` de abajo, y este botón) que pueden
    // solaparse en el tiempo — reportado tal cual: "empieza a animar pero
    // se corta". Sin el contador, la que terminara PRIMERO apagaba
    // `refrescando` aunque otra (la que el usuario sí pidió con el botón)
    // siguiera en curso. Con el contador, solo se apaga cuando la ÚLTIMA
    // en vuelo termina.
    const enVueloRef = useRef(0);

    // `conTiempoMinimo`: confirmado con logs que la petición y el estado de
    // carga funcionaban bien — el problema era que el único feedback visible
    // (el giro del ícono, `.lq-spin`) dura menos que una vuelta completa en
    // localhost, y con "reducir movimiento" activo ni siquiera gira. Ahora
    // además `refrescando` también cambia la LISTA a esqueleto (ver el JSX
    // de abajo), no solo el botón — "el contenido sigue sin actualizarse o
    // mostrar skeleton", reportado tal cual.
    //
    // `silencioso` es lo que evita que ESO reintroduzca el parpadeo que ya
    // se corrigió una vez en el panel de la campana ("de la nada... todo me
    // dice que es nuevo y luego se actualiza"): los sockets de más abajo
    // (`REPORTE_LISTO`/`RECONECTADO`) recargan en SEGUNDO PLANO, sin que el
    // usuario lo haya pedido, así que no deben voltear la lista entera a
    // esqueleto — solo el montaje inicial y el botón (los que sí pidió el
    // usuario, aunque el de montaje ya lo cubre `cargando` de por sí) tocan
    // `refrescando`.
    const cargar = useCallback(async (n, sigueVivo = () => true, silencioso = false) => {
        if (!silencioso) {
            enVueloRef.current += 1;
            if (sigueVivo()) setRefrescando(true);
        }
        try {
            const peticion = apiFetch(`/api/reportes?pagina=${n}`);
            const r = await (silencioso ? peticion : conTiempoMinimo(peticion));
            if (sigueVivo()) setDatos(r);
        } catch (e) {
            if (!sigueVivo()) return;
            avisoError(e, 'No se pudieron cargar las notificaciones.');
            setDatos({ reportes: [], meta: null });
        } finally {
            if (!silencioso) {
                enVueloRef.current = Math.max(0, enVueloRef.current - 1);
                if (sigueVivo() && enVueloRef.current === 0) setRefrescando(false);
            }
        }
    }, []);

    useEffect(() => {
        if (esInvitado) return undefined;
        let vivo = true;
        // `vivo` corta la respuesta que llega tarde: pasar dos páginas
        // seguidas dejaría la primera respuesta pisando a la segunda.
        // La regla no distingue esta llamada de un `setState` a secas: lo
        // que hay dentro de `cargar` ocurre DESPUÉS de un `await`, o sea en
        // otro ciclo, que es justo lo que la regla quiere evitar.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        cargar(pagina, () => vivo);
        return () => { vivo = false; };
    }, [pagina, cargar, esInvitado]);

    // ── Y que se entere de lo que pasa MIENTRAS está abierta ─────────────
    //
    // Esta pantalla solo pedía la página al montarse: un documento que se
    // ponía a generar aquí se quedaba clavado en "Generando el documento…
    // 0 %" para siempre, aunque el backend lo hubiera terminado dos segundos
    // después (comprobado en los logs del worker: la tarea acaba en ~2 s y
    // publica su progreso y su REPORTE_LISTO puntualmente). No era el
    // documento el que no avanzaba, era la pantalla la que no miraba.
    //
    // El panel de la campana ya escuchaba estos dos eventos (hooks/
    // useAvisosReportes.js); aquí faltaba, y es donde manda "Volver a
    // generar" — o sea justo donde hay algo en marcha que mirar.
    //
    // El progreso se aplica DEL EVENTO, sin volver a pedir la lista: son
    // ocho avisos por documento y el porcentaje ya viene dentro. El
    // REPORTE_LISTO sí recarga: ahí cambian el estado, el tamaño y la fecha,
    // y el documento pasa a ser descargable.
    useEffect(() => {
        if (esInvitado) return undefined;
        iniciarHub();
        const soltarProgreso = suscribir('REPORTE_PROGRESO', (ev) => {
            if (!ev?.reporte_id) return;
            setDatos((p) => (p ? {
                ...p,
                reportes: p.reportes.map((r) => (r.id === ev.reporte_id
                    ? { ...r, progreso: ev.progreso, paso: ev.paso, estado: 'generando' }
                    : r)),
            } : p));
        });
        // `silencioso: true` en las dos — recargan solas, sin que el
        // usuario lo pidiera, así que no deben voltear la lista a
        // esqueleto (ver el porqué junto a `silencioso` en `cargar`).
        const soltarListo = suscribir('REPORTE_LISTO', () => cargar(pagina, undefined, true));
        // Al reconectar, lo que se haya perdido durante el corte.
        const soltarRe = suscribir(RECONECTADO, () => cargar(pagina, undefined, true));
        return () => { soltarProgreso?.(); soltarListo?.(); soltarRe?.(); };
    }, [esInvitado, cargar, pagina]);

    if (esInvitado) {
        return (
            <AppLayout title="Notificaciones" pageHead={false}>
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás los documentos que se generen para tus parcelas."
                />
            </AppLayout>
        );
    }

    const lista = datos?.reportes ?? [];

    return (
        <AppLayout
            title="Notificaciones"
            loading={cargando || refrescando}
            onRefresh={async (ev) => {
                await cargar(pagina);
                ev?.detail?.complete?.();
            }}
        >
            {(busquedas.vivas.length > 0 || busquedas.terminadas.length > 0) && (
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Búsquedas del bot</IonLabel>
                    </IonListHeader>
                    <div className="avisos__lista lq-stagger">
                        {[...busquedas.vivas, ...busquedas.terminadas].map((b) => (
                            <AvisoBusqueda
                                key={b.clave}
                                b={b}
                                onIrA={(bus) => router.push(busquedas.irA(bus), 'forward')}
                                onQuitar={busquedas.descartar}
                            />
                        ))}
                    </div>
                </IonList>
            )}
            {(cargando || refrescando) ? (
                <SkeletonList title="Notificaciones" rows={6} icono chip />
            ) : (
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Documentos</IonLabel>
                    </IonListHeader>

                    {lista.length === 0 ? (
                        <ListaVacia
                            icono={notificationsOffOutline}
                            detalle="Cuando dimensiones una parcela, su documento aparecerá aquí."
                        >
                            Todavía no hay notificaciones.
                        </ListaVacia>
                    ) : (
                        <div className="avisos__lista lq-stagger">
                            {lista.map((a) => (
                                <AvisoDocumento
                                    key={a.id}
                                    a={a}
                                    onRegenerado={() => cargar(pagina)}
                                />
                            ))}
                        </div>
                    )}

                    <Paginador
                        meta={datos?.meta}
                        onPagina={setPagina}
                        etiqueta="notificaciones"
                    />
                </IonList>
            )}
        </AppLayout>
    );
};

export default NotificacionesPage;
