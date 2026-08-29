import { useCallback, useEffect, useMemo, useState } from 'react';
import { avisoOk, avisoError } from '../utils/avisos';
import Paginador from '../components/Paginador';
import { usePaginaLocal } from '../utils/paginarLocal';
import { usePantallaVisible } from '../utils/cargaPerezosa';
import {
    IonAvatar,
    IonCard,
    IonCardContent,
    IonGrid,
    IonRow,
    IonCol,
    IonIcon,
    IonLabel,
    IonNote,
    IonText,
    IonList,
    IonListHeader,
    IonItem,
    IonChip,
    IonProgressBar,
    IonSkeletonText,
    IonToolbar,
    IonSegment,
    IonSegmentButton,
    useIonRouter,
    IonButton,
    IonButtons,
    IonItemDivider,
    useIonAlert,
} from '@ionic/react';
import {
    leafOutline,
    flashOutline,
    cashOutline,
    documentTextOutline,
    sunnyOutline,
    chevronForwardOutline,
    waterOutline,
    rainyOutline,
    layersOutline,
    hardwareChipOutline,
    gridOutline,
    alertCircleOutline,
    checkmarkCircleOutline,
    trashOutline,
    downloadOutline,
    hourglassOutline,
    refreshOutline,
    eyeOutline,
    eyeOffOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import AvatarImg from '../components/ui/AvatarImg';
import { SkeletonKpis, SkeletonList } from '../components/LoadingSkeletons';
import { apiFetch } from '../utils/apiCliente';
import {
    obtenerParcelasTrazadas, parcelasTrazadasCargando, onCambioParcelasTrazadas,
    recargarParcelasTrazadas,
} from '../utils/parcelasGuardadas';
import {
    eliminarProyecto, obtenerProyectosEliminados, restaurarProyecto, eliminarProyectoPermanente,
} from '../utils/dimensionamiento';
import {
    solicitarReporte, listarReportes, descargarReporte,
    eliminarReporte, restaurarReporte, eliminarReportePermanente,
} from '../utils/reportes';
import { iniciarHub, suscribir } from '../utils/hubSocket';
import { ROLES } from './data/perfil.data';
import { estadoProyectoColor } from './data/mecates.data';
import AvisoUbicacion from '../components/AvisoUbicacion';

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

// Color por estado de UN PROYECTO calculado (calculos.proyecto_dimensionamiento
// .estado_proyecto: borrador/calculado/aprobado/instalado) — vocabulario
// DISTINTO al de `estadoProyectoColor` (que es el de la PARCELA:
// Borrador/Revisión/Dimensionado), así que no comparten mapa.
const estadoProyectoDbColor = {
    borrador: 'medium',
    calculado: 'primary',
    aprobado: 'success',
    instalado: 'success',
};
const estadoProyectoDbLabel = {
    borrador: 'Borrador',
    calculado: 'Calculado',
    aprobado: 'Aprobado',
    instalado: 'Instalado',
};

// "Hace 2 días" / "Ahora" — mismo formateador que ya usa ProfilePage.jsx
// para las sesiones activas.
const FORMATO_RELATIVO = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' });
function relativo(iso) {
    if (!iso) return '';
    const diffMs = new Date(iso).getTime() - Date.now();
    const dias = Math.round(diffMs / 86_400_000);
    if (dias === 0) return 'Hoy';
    if (Math.abs(dias) < 30) return FORMATO_RELATIVO.format(dias, 'day');
    const meses = Math.round(dias / 30);
    return FORMATO_RELATIVO.format(meses, 'month');
}

// Tamaños tipográficos en rem: el ajuste "Tamaño de texto" de Accesibilidad
// reescala el font-size de la raíz, y un px fijo se lo salta (§12 del sistema
// de diseño). Los paddings SÍ siguen en px a propósito: alinean la card con el
// margen de 16px de las listas inset y no deben moverse con la escala.
const kpiValue = { fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.1, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };
const kpiLabel = { fontSize: '0.75rem' };
// IonCol trae su propio padding responsivo (cambia por breakpoint vía
// --ion-grid-column-padding-*). Fijamos un valor en px inline, que gana por
// especificidad sobre esas variables y queda igual en cualquier dispositivo.
const kpiColStyle = { padding: 6, margin: 0, '--ion-grid-column-padding': '6px' };
// El borde de la card (grid padding 10px + col padding 6px = 16px) debe
// coincidir con el margen de 16px de las listas inset (ion-list[inset] en
// index.css), para que ambas cajas blancas queden alineadas al mismo borde.
// paddingTop/Bottom en 0: el vertical del grid también es responsivo por
// defecto (--ion-grid-padding-*) y no lo necesitamos aquí.
const kpiGridStyle = { paddingTop: 0, paddingBottom: 0, paddingLeft: 10, paddingRight: 10 };

const KpiCard = ({ icon, color, value, unit, label }) => (
    <IonCard className="ion-no-margin" style={{ height: '100%' }}>
        {/* ion-no-padding + padding fijo en px: el --padding-* por defecto de
            IonCardContent usa unidades relativas y escala con el breakpoint/
            tamaño de fuente, dando un padding inconsistente entre pantallas. */}
        <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
            <IonIcon icon={icon} color={color} style={{ fontSize: '1.375rem' }} aria-hidden="true" />
            <div style={{ marginTop: 6 }}>
                <IonText><span style={kpiValue}>{value}</span></IonText>{' '}
                {unit && <IonText color="medium">{unit}</IonText>}
            </div>
            <IonText color="medium"><p className="ion-no-margin" style={kpiLabel}>{label}</p></IonText>
        </IonCardContent>
    </IonCard>
);

// Métrica compacta del detalle de dimensionamiento. Sin dato, un "—" a secas
// no dice nada (reportado: "no me dice nada") — cada llamada explica POR QUÉ
// falta ese dato en concreto (`sinDato`), con un texto genérico solo como
// último recurso si a alguna no se le pasó uno específico.
const DatoProyecto = ({ icon, color, label, value, unit, sinDato = 'Sin dato disponible' }) => (
    <IonCol size="6">
        <IonItem lines="none" className="ion-no-padding">
            <IonIcon slot="start" icon={icon} color={color} />
            <IonLabel>
                <IonNote>{label}</IonNote>
                {value != null ? (
                    <h3 style={{ fontWeight: 600 }}>{value}{unit && <IonText color="medium"> {unit}</IonText>}</h3>
                ) : (
                    <p className="ion-text-wrap" style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {sinDato}
                    </p>
                )}
            </IonLabel>
        </IonItem>
    </IonCol>
);

const MiResumenPage = () => {
    const { esInvitado, perfil, puedeAdministrar } = useAuth();
    const [segmento, setSegmento] = useState('resumen');
    // ¿Se está VIENDO esta pantalla? No es lo mismo que estar montada: Ionic
    // mantiene vivas las páginas de las otras pestañas (utils/cargaPerezosa.js).
    const visible = usePantallaVisible();
    const [presentAlert] = useIonAlert();

    // Proyectos eliminados (soft delete) — vista propia dentro de
    // "Reportes", nunca mezclada con Auditoría (que aquí ni existe para un
    // usuario final).
    // Documentos PDF ya generados. Son cosa distinta de los proyectos: un
    // proyecto es el cálculo guardado; un documento es el archivo que el
    // agricultor se lleva, y de un mismo proyecto puede haber varios (se
    // regenera cuando cambian los precios del catálogo).
    const [documentos, setDocumentos] = useState([]);
    const [generando, setGenerando] = useState(null);
    // Documentos dados de baja. `null` = el panel está cerrado y no se ha
    // pedido nada; se carga solo al abrirlo.
    const [documentosElim, setDocumentosElim] = useState(null);
    const [verEliminadosProyectos, setVerEliminadosProyectos] = useState(false);
    const [proyectosElim, setProyectosElim] = useState([]);
    const [cargandoProyectosElim, setCargandoProyectosElim] = useState(false);

    // Parcelas reales — mismo pub-sub que Mis Parcelas (utils/parcelasGuardadas.js).
    const [parcelas, setParcelas] = useState(obtenerParcelasTrazadas);
    const [cargandoParcelas, setCargandoParcelas] = useState(parcelasTrazadasCargando);
    useEffect(() => onCambioParcelasTrazadas((lista, cargandoLista) => {
        setParcelas(lista);
        setCargandoParcelas(cargandoLista);
    }), []);

    // Proyectos calculados y guardados (GET /api/calculos/proyectos) — de
    // aquí salen potencia/inversión totales y el "Último proyecto calculado".
    const [proyectos, setProyectos] = useState([]);
    const [cargandoProyectos, setCargandoProyectos] = useState(true);

    // De diez en diez, igual que el resto. La descarga sigue completa: los
    // indicadores de arriba se calculan sobre TODOS los proyectos, no sobre
    // los que caben en una página.
    const paginaProyectos = usePaginaLocal(proyectos);
    const paginaDocumentos = usePaginaLocal(documentos);
    // "Eliminados" y "Alertas" también: son listas de lo mismo con otro
    // filtro, no merecen otra regla.
    const paginaProyectosElim = usePaginaLocal(proyectosElim);
    const paginaDocumentosElim = usePaginaLocal(documentosElim);
    const cargarProyectos = useCallback(() => apiFetch('/api/calculos/proyectos')
        .then(({ proyectos: p }) => setProyectos(p))
        .catch(() => setProyectos([]))
        .finally(() => setCargandoProyectos(false)), []);

    // Mismo motivo del `Promise.resolve().then(...)` que ya usa
    // `cargarClima` más abajo: setState diferido para no dispararse
    // síncrono desde el cuerpo del efecto que lo llama.
    const cargarProyectosElim = () =>
        Promise.resolve().then(() => setCargandoProyectosElim(true))
            .then(() => obtenerProyectosEliminados())
            .then(setProyectosElim)
            .catch(() => setProyectosElim([]))
            .finally(() => setCargandoProyectosElim(false));

    const eliminarProyectoAccion = (p) =>
        presentAlert({
            header: 'Eliminar proyecto',
            message: `"${p.nombre_proyecto}" pasará a "Eliminados". Se puede restaurar después.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarProyecto(p.id);
                            setProyectos((prev) => prev.filter((x) => x.id !== p.id));
                            avisoOk('Proyecto eliminado.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    const restaurarProyectoAccion = async (p) => {
        try {
            await restaurarProyecto(p.id);
            setProyectosElim((prev) => prev.filter((x) => x.id !== p.id));
            cargarProyectos();
            avisoOk('Proyecto restaurado.');
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
        }
    };

    const eliminarProyectoPermanenteAccion = (p) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: `Esto borra "${p.nombre_proyecto}" para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarProyectoPermanente(p.id);
                            setProyectosElim((prev) => prev.filter((x) => x.id !== p.id));
                            avisoOk('Eliminado permanentemente.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    // Clima del municipio — el del perfil si lo tiene; si no, el de su
    // primera parcela (varios usuarios de prueba tienen parcelas pero no
    // llenaron el municipio en Mi Perfil).
    // Para llevar al usuario a donde puede RESOLVER lo que le falta: un estado
    // vacío que solo describe el hueco lo deja a él buscando la pantalla.
    const router = useIonRouter();

    const municipioIdClima = perfil?.municipio_id ?? parcelas[0]?.municipio_id ?? null;
    const [clima, setClima] = useState(null);
    const [cargandoClima, setCargandoClima] = useState(true);
    // Sin `setCargandoClima(true)` al principio a propósito (mismo patrón que
    // ProfilePage.jsx::cargarResumen): ya arranca en `true` por el useState
    // de arriba para el primer montaje, y la rama "sin municipio" se resuelve
    // en un `.then()` en vez de en línea — un setState síncrono alcanzable
    // directo desde el cuerpo de un efecto dispara
    // react-hooks/set-state-in-effect.
    const cargarClima = useCallback((municipioId) => {
        if (!municipioId) {
            return Promise.resolve().then(() => {
                setClima(null);
                setCargandoClima(false);
            });
        }
        return apiFetch(`/api/calculos/clima-municipio?municipio_id=${municipioId}`)
            .then(setClima)
            .catch(() => setClima(null))
            .finally(() => setCargandoClima(false));
    }, []);

    // Nada se pide hasta que la pestaña está a la vista: Ionic mantiene
    // montadas las páginas de las otras y sin esto estas dos consultas
    // salían estando en el mapa (ver utils/cargaPerezosa.js).
    //
    // Parcelas y proyectos los usan CUATRO de los cinco segmentos —los KPI
    // de Resumen, la ficha de Proyecto, la lista de Reportes y las Alertas—,
    // así que se piden al entrar y no por segmento: trocearlo más sería
    // pedir lo mismo cuatro veces.
    useEffect(() => {
        if (esInvitado || !visible) return;
        recargarParcelasTrazadas();
        cargarProyectos();
    }, [esInvitado, visible, cargarProyectos]);
    // Aparte: depende de `municipioIdClima`, que solo se conoce una vez que
    // `perfil` o `parcelas` ya llegaron — un efecto propio evita pedirlo de
    // más (cargarClima no cambia de identidad, pero municipioIdClima sí).
    // El clima SÍ es de un solo segmento, y es la consulta más lenta de la
    // pantalla (sale a un servicio de fuera): se pide al abrir "Clima".
    useEffect(() => {
        if (esInvitado || !visible || segmento !== 'clima') return;
        cargarClima(municipioIdClima);
    }, [esInvitado, visible, segmento, municipioIdClima, cargarClima]);
    useEffect(() => {
        if (visible && segmento === 'reportes' && verEliminadosProyectos) cargarProyectosElim();
    }, [visible, segmento, verEliminadosProyectos]);

    const cargarDocumentos = useCallback(() => {
        listarReportes()
            .then((r) => setDocumentos(r.reportes || []))
            // Silencioso: la lista de documentos es un añadido de la
            // pantalla. Si falla, el resto de Mi Resumen sigue sirviendo, y
            // un aviso rojo aquí sugeriría que se rompió algo importante.
            .catch(() => setDocumentos([]));
    }, []);

    useEffect(() => {
        if (esInvitado || !visible) return undefined;
        // La LISTA de documentos solo se pide en su segmento. La suscripción
        // al hub no: un PDF tarda unos segundos en generarse y suele terminar
        // con el usuario mirando otra cosa — el aviso tiene que llegar igual.
        //
        // Diferida un microtask: llamar a la carga en el cuerpo del efecto
        // encadena un render extra (react-hooks/set-state-in-effect).
        if (segmento === 'reportes') Promise.resolve().then(cargarDocumentos);
        iniciarHub();
        // El PDF se genera en Celery y tarda unos segundos: cuando termina,
        // el hub avisa SOLO a quien lo pidió. Sin esto habría que refrescar
        // a mano para ver aparecer el documento, o peor, poner un sondeo.
        return suscribir('REPORTE_LISTO', () => {
            setGenerando(null);
            cargarDocumentos();
            avisoOk('Tu documento está listo.');
        });
    }, [esInvitado, visible, segmento, cargarDocumentos]);

    const generarDocumento = useCallback(async (proyecto) => {
        setGenerando(proyecto.id);
        try {
            await solicitarReporte(proyecto.id);
            avisoOk('Generando el documento. Te avisamos al terminar.');
        } catch (err) {
            setGenerando(null);
            avisoError(err, 'No se pudo pedir el documento.');
        }
    }, []);

    const descargarDocumento = useCallback(async (doc) => {
        try {
            await descargarReporte(doc.id, `${doc.titulo || 'propuesta'}.pdf`);
        } catch (err) {
            avisoError(err, 'No se pudo descargar el documento.');
        }
    }, []);

    const cargarDocumentosElim = useCallback(async () => {
        try {
            const r = await listarReportes(null, { eliminados: true });
            setDocumentosElim(r.reportes || []);
        } catch (err) {
            avisoError(err, 'No se pudieron cargar los documentos eliminados.');
        }
    }, []);

    const eliminarDocumento = useCallback((doc) => presentAlert({
        header: 'Eliminar documento',
        message: `"${doc.proyecto || doc.titulo}" pasará a "Eliminados". El archivo no se borra: se puede restaurar y seguir descargando.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Eliminar',
                role: 'destructive',
                handler: async () => {
                    try {
                        await eliminarReporte(doc.id);
                        cargarDocumentos();
                        if (documentosElim) await cargarDocumentosElim();
                        avisoOk('Documento eliminado. Se puede restaurar.');
                    } catch (err) {
                        avisoError(err, 'No se pudo eliminar el documento.');
                    }
                },
            },
        ],
    }), [presentAlert, cargarDocumentos, cargarDocumentosElim, documentosElim]);

    const restaurarDocumento = useCallback(async (doc) => {
        try {
            const r = await restaurarReporte(doc.id);
            cargarDocumentos();
            await cargarDocumentosElim();
            // El backend avisa cuando la fila se restauró pero el PDF ya no
            // está en el servidor (volumen recreado, por ejemplo). Decirlo
            // aquí evita que el usuario lo dé por bueno y luego se encuentre
            // un error al descargar.
            if (r?.aviso) avisoError(new Error(r.aviso), r.aviso);
            else avisoOk('Documento restaurado.');
        } catch (err) {
            avisoError(err, 'No se pudo restaurar el documento.');
        }
    }, [cargarDocumentos, cargarDocumentosElim]);

    const borrarDocumentoParaSiempre = useCallback((doc) => presentAlert({
        header: 'Borrar para siempre',
        message: `Se borrará el registro Y el archivo PDF del servidor. No se puede deshacer; habría que volver a generarlo.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Borrar para siempre',
                role: 'destructive',
                handler: async () => {
                    try {
                        await eliminarReportePermanente(doc.id);
                        await cargarDocumentosElim();
                        avisoOk('Documento borrado definitivamente.');
                    } catch (err) {
                        avisoError(err, 'No se pudo borrar el documento.');
                    }
                },
            },
        ],
    }), [presentAlert, cargarDocumentosElim]);

    // SIN `cargandoClima`. El clima se pide solo al abrir su segmento, así
    // que su bandera se queda en `true` mientras nadie lo abre — y metida
    // aquí dejaba TODA la pantalla en esqueletos para siempre. Cada segmento
    // espera lo suyo: el clima tiene su propia bandera, más abajo.
    const cargando = cargandoParcelas || cargandoProyectos;

    const handleRefresh = async (event) => {
        await Promise.all([recargarParcelasTrazadas(), cargarProyectos(), cargarClima(municipioIdClima)]);
        event?.detail?.complete?.();
    };

    // Indicadores derivados de las parcelas + proyectos reales del usuario.
    const totalParcelas = parcelas.length;
    const superficieHa = useMemo(() => parcelas.reduce((s, p) => s + (p.areaM2 || 0), 0) / 10000, [parcelas]);
    const potenciaTotal = useMemo(() => proyectos.reduce((s, p) => s + (p.potencia_fv_kwp || 0), 0), [proyectos]);
    const inversionTotal = useMemo(() => proyectos.reduce((s, p) => s + (p.costo_total_mxn || 0), 0), [proyectos]);

    // Conteo por estado de PARCELA (Borrador/Revisión/Dimensionado/Inactivo)
    // para la barra de progreso — mismo vocabulario que Mis Parcelas.
    const porEstado = useMemo(() => Object.keys(estadoProyectoColor)
        .map((estado) => ({ estado, cantidad: parcelas.filter((p) => p.estadoProyecto === estado).length }))
        .filter((e) => e.cantidad > 0), [parcelas]);

    // Último proyecto calculado (el backend ya los manda ordenados por
    // fecha, más reciente primero) + la parcela a la que pertenece, para
    // mostrar cultivo/municipio junto al detalle técnico.
    const ultimoProyecto = proyectos[0] ?? null;
    const parcelaDelUltimo = useMemo(() => {
        if (!ultimoProyecto) return null;
        return parcelas.find((p) => Number(p.id.split('-')[1]) === ultimoProyecto.parcela_id) ?? null;
    }, [ultimoProyecto, parcelas]);

    // Parcelas trazadas que todavía no se dimensionaron — vista operativa
    // para técnico/admin, mismo permiso que ya decide el resto de la app
    // (AuthContext.jsx::puedeAdministrar, AdminResumenPage.jsx).
    const parcelasSinDimensionar = useMemo(
        () => parcelas.filter((p) => p.estadoProyecto === 'Borrador'),
        [parcelas],
    );
    const paginaSinDimensionar = usePaginaLocal(parcelasSinDimensionar);

    const SEGMENTOS = [
        { value: 'resumen', label: 'Resumen', icon: leafOutline },
        { value: 'proyecto', label: 'Proyecto', icon: flashOutline },
        { value: 'clima', label: 'Clima', icon: sunnyOutline },
        { value: 'reportes', label: 'Reportes', icon: documentTextOutline },
        ...(puedeAdministrar ? [{ value: 'alertas', label: 'Alertas', icon: alertCircleOutline }] : []),
    ];

    // Mismo criterio que ProfilePage.jsx/PreferenciasMenu.jsx: el rol no es
    // información de interés para quien traza sus propias parcelas.
    const mostrarRol = perfil && perfil.rol !== 'agricultor';
    const rol = perfil ? (ROLES[perfil.rol] ?? { label: perfil.rol, tono: 'medium' }) : null;

    // Sin cuenta no hay resumen: todo lo de esta pantalla (parcelas, proyectos,
    // clima de TU municipio) cuelga de un usuario. Ver ui/RequiereCuenta.
    if (esInvitado) {
        return (
            <AppLayout title="Mi Resumen">
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás el resumen de tus parcelas, tus proyectos y el clima de tu municipio."
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Mi Resumen" onRefresh={handleRefresh} loading={cargando}>
            {/* Saludo con rol y municipio. Igual que el resto de la página, se
                gatea con `cargando`: sin esto el avatar/nombre aparecían de
                golpe mientras las secciones de abajo seguían en skeleton. */}
            {/* `col-completa` — en pantalla ancha CRUZA las dos columnas (ver
                theme/desktop-nav.css). El saludo no es uno de los grupos de
                datos que se reparten: es la cabecera de quién eres, igual que
                la barra de segmentos que va justo debajo y que ya cruza entera.
                Metido en una columna quedaba a media anchura con un hueco
                muerto a la derecha, y encima desalineado con la barra de
                debajo, que sí llegaba al borde. */}
            <IonList inset className="lq-enter col-completa">
                <IonItem lines="none">
                    <IonAvatar slot="start">
                        <AvatarImg alt="Avatar" src={perfil?.avatar_url ?? 'https://ionicframework.com/docs/img/demos/avatar.svg'} cargando={cargando} />
                    </IonAvatar>
                    <IonLabel>
                        {cargando ? (
                            <>
                                <h2><IonSkeletonText animated style={{ width: '40%' }} /></h2>
                                <IonNote><IonSkeletonText animated style={{ width: '55%' }} /></IonNote>
                            </>
                        ) : (
                            <>
                                <h2>Hola, {(perfil?.nombre || 'agricultor').split(' ')[0]}</h2>
                                <IonNote>{perfil?.municipio ?? 'Sin municipio registrado'}</IonNote>
                            </>
                        )}
                    </IonLabel>
                    {!cargando && mostrarRol && (
                        <IonChip slot="end" className={`chip-tint chip-tint--${rol.tono}`}>
                            {rol.label}
                        </IonChip>
                    )}
                </IonItem>
            </IonList>

            {/* Toolbar de segmentos: divide las vistas de Mi Resumen */}
            <IonToolbar>
                <IonSegment
                    value={segmento}
                    onIonChange={(e) => setSegmento(e.detail.value)}
                >
                    {SEGMENTOS.map((s) => (
                        <IonSegmentButton key={s.value} value={s.value}>
                            <IonIcon icon={s.icon} />
                            <IonLabel>{s.label}</IonLabel>
                        </IonSegmentButton>
                    ))}
                </IonSegment>
            </IonToolbar>

            {/* La barra de progreso de la pantalla NO vive aquí: va pegada a la
                barra de navegación (AppLayout loading={...} → AppHeader), que es
                donde la ponen iOS y Material. Colgada de este toolbar —que es de
                CONTENIDO, el de los segmentos— se leía como si estuviera
                cargando el segmento en vez de la pantalla. */}

            {/* Resumen: KPIs de dimensionamiento + proyectos por estado */}
            {segmento === 'resumen' && (
                cargando ? (
                    <>
                        <SkeletonKpis count={4} />
                        <SkeletonList title="Mis proyectos" rows={3} />
                    </>
                ) : (
                    <>
                        <IonGrid style={kpiGridStyle}>
                            <IonRow className="lq-stagger">
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={leafOutline} color="success" value={totalParcelas} label="Parcelas" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={leafOutline} color="primary" value={superficieHa.toFixed(1)} unit="ha" label="Superficie total" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={flashOutline} color="warning" value={potenciaTotal.toFixed(1)} unit="kWp" label="Potencia propuesta" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={cashOutline} color="success" value={`$${(inversionTotal / 1000).toFixed(0)}k`} unit="MXN" label="Inversión estimada" />
                                </IonCol>
                            </IonRow>
                        </IonGrid>

                        {totalParcelas === 0 ? (
                            <IonList inset>
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={leafOutline} color="medium" />
                                    <IonLabel className="ion-text-wrap">
                                        Todavía no tienes parcelas
                                        <IonNote> traza una desde Mis Parcelas para ver tu resumen aquí.</IonNote>
                                    </IonLabel>
                                </IonItem>
                            </IonList>
                        ) : (
                            <IonList inset>
                                <IonListHeader>
                                    <IonLabel>Mis proyectos</IonLabel>
                                </IonListHeader>
                                {porEstado.map((e, i) => (
                                    <IonItem key={e.estado} lines={i === porEstado.length - 1 ? 'none' : 'full'}>
                                        <IonIcon slot="start" icon={documentTextOutline} color={estadoProyectoColor[e.estado]} />
                                        <IonLabel>
                                            <h3>{e.estado}</h3>
                                            <IonProgressBar value={e.cantidad / totalParcelas} color={estadoProyectoColor[e.estado]} style={{ marginTop: 8 }} />
                                        </IonLabel>
                                        <IonNote slot="end">{e.cantidad}</IonNote>
                                    </IonItem>
                                ))}
                            </IonList>
                        )}
                    </>
                )
            )}

            {/* Proyecto: último proyecto calculado — detalle de dimensionamiento */}
            {segmento === 'proyecto' && (
                cargando ? (
                    <SkeletonList title="Último proyecto calculado" rows={4} />
                ) : ultimoProyecto ? (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Último proyecto calculado</IonLabel>
                            <IonNote slot="end" style={{ paddingInlineEnd: 16 }}>
                                <IonChip color={estadoProyectoDbColor[ultimoProyecto.estado_proyecto] ?? 'medium'} outline>
                                    <IonLabel>{estadoProyectoDbLabel[ultimoProyecto.estado_proyecto] ?? ultimoProyecto.estado_proyecto}</IonLabel>
                                </IonChip>
                            </IonNote>
                        </IonListHeader>
                        <IonItem lines="full">
                            <IonIcon slot="start" icon={leafOutline} color="success" />
                            <IonLabel>
                                <h3 style={{ fontWeight: 600 }}>{ultimoProyecto.nombre_proyecto}</h3>
                                <IonNote>
                                    {parcelaDelUltimo
                                        ? (parcelaDelUltimo.municipio
                                            ? `${parcelaDelUltimo.cultivo} en ${parcelaDelUltimo.municipio}`
                                            : parcelaDelUltimo.cultivo)
                                        : 'Parcela'}
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                        <IonGrid className="ion-padding-horizontal">
                            <IonRow>
                                <DatoProyecto
                                    icon={waterOutline} color="primary" label="Déficit hídrico"
                                    value={ultimoProyecto.deficit_m3_dia} unit="m³/día"
                                    sinDato="No se pudo calcular el déficit hídrico de este proyecto"
                                />
                                <DatoProyecto
                                    icon={layersOutline} color="medium" label="CDT"
                                    value={ultimoProyecto.cdt_m} unit="m"
                                    sinDato="No se pudo calcular la carga dinámica total"
                                />
                                <DatoProyecto
                                    icon={flashOutline} color="warning" label="Potencia FV"
                                    value={ultimoProyecto.potencia_fv_kwp} unit="kWp"
                                    sinDato="No se pudo calcular la potencia fotovoltaica"
                                />
                                <DatoProyecto
                                    icon={gridOutline} color="primary" label="Paneles"
                                    value={ultimoProyecto.num_paneles}
                                    sinDato="Ningún panel del catálogo calza con esta potencia"
                                />
                                <DatoProyecto
                                    icon={hardwareChipOutline} color="medium" label="Bomba"
                                    value={ultimoProyecto.bomba}
                                    sinDato="Ninguna bomba del catálogo calza con este proyecto"
                                />
                                <DatoProyecto
                                    icon={cashOutline} color="success" label="Costo estimado"
                                    value={ultimoProyecto.costo_total_mxn != null ? `$${ultimoProyecto.costo_total_mxn.toLocaleString('es-MX')}` : null}
                                    sinDato="Sin equipo seleccionado, no hay costo que estimar"
                                />
                            </IonRow>
                        </IonGrid>
                    </IonList>
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Último proyecto calculado</IonLabel>
                        </IonListHeader>
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={flashOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                Aún no calculas ningún proyecto
                                <IonNote> abre una parcela en Mis Parcelas y dimensiónala.</IonNote>
                            </IonLabel>
                            {/* El estado vacío LLEVA a donde se resuelve. Decir
                                qué falta sin decir dónde arreglarlo deja al
                                usuario buscando la pantalla por su cuenta. */}
                            <IonButton
                                slot="end"
                                fill="clear"
                                size="small"
                                onClick={() => router.push('/Parcelas', 'forward')}
                            >
                                Ir a Mis Parcelas
                                <IonIcon slot="end" icon={chevronForwardOutline} />
                            </IonButton>
                        </IonItem>
                    </IonList>
                )
            )}

            {/* Clima: resumen climático del municipio (promedios históricos) */}
            {segmento === 'clima' && (
                <>
                {/* El aviso de ubicación vive AQUÍ además de en Mis Parcelas:
                    esta pestaña enseña el clima de TU municipio, así que sin
                    ubicación ni municipio en el perfil no tiene de dónde
                    sacarlo. Es el sitio donde el permiso tiene un para qué
                    visible, que es la única forma de que alguien lo conceda a
                    conciencia. */}
                <AvisoUbicacion />
                {cargandoClima ? (
                    <SkeletonList title="Clima de tu municipio" rows={4} />
                ) : clima ? (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Clima de {clima.municipio ?? 'tu municipio'}</IonLabel>
                        </IonListHeader>
                        <IonGrid>
                            <IonRow>
                                <DatoProyecto
                                    icon={sunnyOutline} color="warning" label="HSP"
                                    value={clima.hsp} unit="h"
                                    sinDato="Sin datos de irradiación para tu municipio"
                                />
                                <DatoProyecto
                                    icon={waterOutline} color="primary" label="ET0"
                                    value={clima.et0_mm_dia} unit="mm/día"
                                    sinDato="Sin datos de evapotranspiración para tu municipio"
                                />
                                <DatoProyecto
                                    icon={rainyOutline} color="primary" label="Precipitación"
                                    value={clima.precipitacion_mm} unit="mm/mes"
                                    sinDato="Sin datos de precipitación para tu municipio"
                                />
                                <DatoProyecto
                                    icon={layersOutline} color="medium" label="Nivel freático"
                                    value={clima.nivel_freatico_m} unit="m"
                                    sinDato="Sin pozos con mediciones registradas cerca de tu municipio"
                                />
                            </IonRow>
                        </IonGrid>
                    </IonList>
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Clima</IonLabel>
                        </IonListHeader>
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={sunnyOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                Falta un municipio para saber tu clima
                                <IonNote> agrégalo en Mi Perfil o traza una parcela con municipio.</IonNote>
                            </IonLabel>
                            <IonButton
                                slot="end"
                                fill="clear"
                                size="small"
                                onClick={() => router.push('/perfil', 'forward')}
                            >
                                Elegir municipio
                                <IonIcon slot="end" icon={chevronForwardOutline} />
                            </IonButton>
                        </IonItem>
                    </IonList>
                )}
                </>
            )}

            {/* Reportes: los proyectos calculados, con trazabilidad de fecha/estado
                — y su propia vista de "Eliminados" (soft delete). */}
            {segmento === 'reportes' && verEliminadosProyectos && (
                cargandoProyectosElim ? (
                    <SkeletonList title="Proyectos eliminados" rows={2} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Proyectos eliminados</IonLabel>
                            <IonButton onClick={() => setVerEliminadosProyectos(false)}>
                                <IonIcon slot="start" icon={eyeOutline} />
                                Ver proyectos
                            </IonButton>
                        </IonListHeader>
                        {proyectosElim.length === 0 && (
                            <IonItem lines="none">
                                <IonNote>No hay proyectos eliminados.</IonNote>
                            </IonItem>
                        )}
                        {paginaProyectosElim.items.map((p, i) => (
                            <IonItem key={p.id} lines={i === paginaProyectosElim.items.length - 1 ? 'none' : 'full'}>
                                <IonLabel>
                                    <h3 style={{ fontWeight: 600 }}>{p.nombre_proyecto}</h3>
                                    <IonNote>{relativo(p.created_at)}</IonNote>
                                </IonLabel>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => restaurarProyectoAccion(p)}>
                                        <IonIcon slot="start" icon={refreshOutline} />
                                        Restaurar
                                    </IonButton>
                                    <IonButton color="danger" onClick={() => eliminarProyectoPermanenteAccion(p)}>
                                        <IonIcon slot="start" icon={trashOutline} />
                                        Eliminar
                                    </IonButton>
                                </IonButtons>
                            </IonItem>
                        ))}
                        <Paginador
                            meta={paginaProyectosElim.meta}
                            onPagina={paginaProyectosElim.irAPagina}
                            etiqueta="proyectos eliminados"
                        />
                    </IonList>
                )
            )}

            {segmento === 'reportes' && !verEliminadosProyectos && (
                cargando ? (
                    <SkeletonList title="Proyectos calculados" rows={3} />
                ) : proyectos.length === 0 ? (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Proyectos calculados</IonLabel>
                            <IonButton onClick={() => setVerEliminadosProyectos(true)}>
                                <IonIcon slot="start" icon={eyeOffOutline} />
                                Eliminados
                            </IonButton>
                        </IonListHeader>
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={documentTextOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">Aún no tienes proyectos calculados.</IonLabel>
                        </IonItem>
                    </IonList>
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Proyectos calculados</IonLabel>
                            <IonButton onClick={() => setVerEliminadosProyectos(true)}>
                                <IonIcon slot="start" icon={eyeOffOutline} />
                                Eliminados
                            </IonButton>
                        </IonListHeader>
                        {paginaProyectos.items.map((p, i) => (
                            <IonItem key={p.id} lines={i === proyectos.length - 1 ? 'none' : 'full'}>
                                <IonIcon slot="start" icon={documentTextOutline} color={estadoProyectoDbColor[p.estado_proyecto] ?? 'medium'} />
                                <IonLabel>
                                    <h3>{p.nombre_proyecto}</h3>
                                    <IonNote>{relativo(p.created_at)}</IonNote>
                                </IonLabel>
                                <IonChip slot="end" color={estadoProyectoDbColor[p.estado_proyecto] ?? 'medium'} outline>
                                    <IonLabel>{estadoProyectoDbLabel[p.estado_proyecto] ?? p.estado_proyecto}</IonLabel>
                                </IonChip>
                                <IonButton
                                    slot="end"
                                    fill="clear"
                                    onClick={() => generarDocumento(p)}
                                    disabled={generando === p.id}
                                    aria-label={`Generar documento de ${p.nombre_proyecto}`}
                                >
                                    {/* El botón se desactiva mientras dura la
                                        generación: sin eso, dos toques seguidos
                                        encolan dos tareas y salen dos PDF
                                        idénticos con distinta marca de tiempo. */}
                                    <IonIcon slot="icon-only" icon={generando === p.id ? hourglassOutline : downloadOutline} />
                                </IonButton>
                                <IonButton
                                    slot="end"
                                    fill="clear"
                                    color="danger"
                                    onClick={() => eliminarProyectoAccion(p)}
                                    aria-label={`Eliminar ${p.nombre_proyecto}`}
                                >
                                    <IonIcon slot="icon-only" icon={trashOutline} />
                                </IonButton>
                            </IonItem>
                        ))}
                        <Paginador
                            meta={paginaProyectos.meta}
                            onPagina={paginaProyectos.irAPagina}
                            etiqueta="proyectos"
                        />
                    </IonList>
                )
            )}

            {/* Documentos generados: los PDF que el agricultor se lleva. Van
                aparte de la lista de proyectos porque son cosas distintas —
                un proyecto es el cálculo; el documento es el archivo, y de un
                mismo proyecto puede haber varios (se regenera cuando cambian
                los precios del catálogo). */}
            {segmento === 'reportes' && !verEliminadosProyectos && (
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Documentos generados</IonLabel>
                        <IonButton onClick={() => (documentosElim
                            ? setDocumentosElim(null)
                            : cargarDocumentosElim())}>
                            <IonIcon slot="start" icon={documentosElim ? eyeOutline : eyeOffOutline} />
                            {documentosElim ? 'Ocultar' : 'Eliminados'}
                        </IonButton>
                    </IonListHeader>
                    {documentos.length === 0 ? (
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={documentTextOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                <h3>Todavía no has generado ninguno</h3>
                                <IonNote>
                                    Usa el botón de descarga en un proyecto calculado para
                                    crear su propuesta en PDF.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                    ) : paginaDocumentos.items.map((d, i) => (
                        <IonItem
                            key={d.id}
                            button
                            detail={false}
                            onClick={() => descargarDocumento(d)}
                            lines={i === documentos.length - 1 ? 'none' : 'full'}
                        >
                            <IonIcon slot="start" icon={documentTextOutline} color="primary" />
                            <IonLabel className="ion-text-wrap">
                                <h3>{d.proyecto || d.titulo}</h3>
                                <IonNote>
                                    {relativo(d.created_at)}, {Math.round((d.tamano_bytes || 0) / 1024)} KB
                                </IonNote>
                            </IonLabel>
                            <IonIcon slot="end" icon={downloadOutline} color="medium" />
                            {/* stopPropagation: la fila entera descarga al
                                pulsarla, así que sin esto eliminar dispararía
                                también la descarga del documento. */}
                            <IonButton
                                slot="end"
                                fill="clear"
                                color="danger"
                                onClick={(ev) => { ev.stopPropagation(); eliminarDocumento(d); }}
                                aria-label={`Eliminar documento de ${d.proyecto || d.titulo}`}
                            >
                                <IonIcon slot="icon-only" icon={trashOutline} />
                            </IonButton>
                        </IonItem>
                    ))}
                    <Paginador
                        meta={paginaDocumentos.meta}
                        onPagina={paginaDocumentos.irAPagina}
                        etiqueta="documentos"
                    />

                    {documentosElim && (
                        <>
                            {/* IonItemDivider y no un IonItem con una nota:
                                un item se lee como una fila más de la lista
                                —parecía contenido saliéndose de la tarjeta— y
                                esto es un corte de sección. Es el componente
                                que Ionic tiene justo para eso. */}
                            <IonItemDivider>
                                <IonLabel>Eliminados ({documentosElim.length})</IonLabel>
                            </IonItemDivider>
                            {documentosElim.length === 0 && (
                                <IonItem lines="none">
                                    <IonLabel color="medium">Ninguno. Nada que recuperar.</IonLabel>
                                </IonItem>
                            )}
                            {paginaDocumentosElim.items.map((d, i) => (
                                <IonItem key={`elim-${d.id}`}
                                         lines={i === paginaDocumentosElim.items.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={documentTextOutline} color="medium" />
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{d.proyecto || d.titulo}</h3>
                                        <IonNote>{relativo(d.created_at)}</IonNote>
                                    </IonLabel>
                                    <IonButtons slot="end">
                                        <IonButton onClick={() => restaurarDocumento(d)}>
                                            <IonIcon slot="start" icon={refreshOutline} />
                                            Restaurar
                                        </IonButton>
                                        <IonButton color="danger"
                                                   onClick={() => borrarDocumentoParaSiempre(d)}>
                                            <IonIcon slot="icon-only" icon={trashOutline} />
                                        </IonButton>
                                    </IonButtons>
                                </IonItem>
                            ))}
                            <Paginador
                                meta={paginaDocumentosElim.meta}
                                onPagina={paginaDocumentosElim.irAPagina}
                                etiqueta="documentos eliminados"
                            />
                        </>
                    )}
                </IonList>
            )}

            {/* Alertas: vista operativa (solo técnico/admin) — parcelas trazadas
                que todavía no se dimensionaron. */}
            {segmento === 'alertas' && puedeAdministrar && (
                cargando ? (
                    <SkeletonList title="Parcelas sin dimensionar" rows={2} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Parcelas sin dimensionar</IonLabel>
                        </IonListHeader>
                        {parcelasSinDimensionar.length === 0 ? (
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={checkmarkCircleOutline} color="success" />
                                <IonLabel>
                                    <h3>Sin pendientes</h3>
                                    <IonNote>Todas las parcelas ya tienen un proyecto calculado.</IonNote>
                                </IonLabel>
                            </IonItem>
                        ) : (
                            paginaSinDimensionar.items.map((p, i) => (
                                <IonItem key={p.id} lines={i === paginaSinDimensionar.items.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel>
                                        <h3>{p.nombre}</h3>
                                        <IonNote>Falta calcular el sistema de riego</IonNote>
                                    </IonLabel>
                                </IonItem>
                            ))
                        )}
                        <Paginador
                            meta={paginaSinDimensionar.meta}
                            onPagina={paginaSinDimensionar.irAPagina}
                            etiqueta="parcelas sin dimensionar"
                        />
                    </IonList>
                )
            )}
        </AppLayout>
    );
};

export default MiResumenPage;
