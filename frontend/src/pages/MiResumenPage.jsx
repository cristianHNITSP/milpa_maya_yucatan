import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { kpiColStyle, kpiGridStyle } from '../utils/rejillaKpis';
import DatoProyecto from '../components/DatoProyecto';
import { avisoOk, avisoError, accionVerAvisos } from '../utils/avisos';
import { preguntarPorElPar, fraseDeResultado } from '../utils/confirmarBorradoPar';
import Paginador from '../components/Paginador';
import { usePaginaLocal, POR_PAGINA } from '../utils/paginarLocal';
import { usePantallaVisible } from '../utils/cargaPerezosa';
import useSeleccionMasiva from '../hooks/useSeleccionMasiva';
import { avisarResultadoMasivo } from '../utils/accionMasiva';
import { recargarAvisosReportes } from '../hooks/useAvisosReportes';

// Cuánto se espera a que el documento termine antes de soltar el botón.
//
// Lo normal es que el hub avise mucho antes (un PDF tarda segundos). Esto es
// el respaldo para cuando el hub no está —sesión caducada, sin red, servicio
// caído—: sin él, el botón se quedaba deshabilitado para siempre.
const ESPERA_MAXIMA_DOCUMENTO_MS = 90_000;
import PanelDeSegmento from '../components/PanelDeSegmento';
import ListaVacia from '../components/ListaVacia';
import BarraSeleccionMasiva from '../components/BarraSeleccionMasiva';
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
    IonCheckbox,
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
    checkmarkDoneOutline,
    informationCircleOutline,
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
import { vistaDeProyectoRaw } from '../utils/escenarios';
import { useEscenario } from '../context/EscenarioContext.jsx';
import {
    obtenerParcelasTrazadas, parcelasTrazadasCargando, onCambioParcelasTrazadas,
    recargarParcelasTrazadas, pedirAbrirDetalle, consumirSenalarProyecto,
    consumirAbrirProyectos, restaurarParcelaTrazada,
} from '../utils/parcelasGuardadas';
import {
    eliminarProyecto, obtenerProyectosEliminados, restaurarProyecto, eliminarProyectoPermanente,
    eliminarProyectosVarios, eliminarProyectosPermanenteVarios, restaurarProyectosVarios,
} from '../utils/dimensionamiento';
import {
    solicitarReporte, listarReportes, descargarReporte,
    eliminarReporte, restaurarReporte, eliminarReportePermanente,
    eliminarReportesVarios, eliminarReportesPermanenteVarios, restaurarReportesVarios,
} from '../utils/reportes';
import { iniciarHub, suscribir } from '../utils/hubSocket';
import { ROLES } from './data/perfil.data';
import { estadoProyectoColor } from './data/mecates.data';
import './MiResumenPage.css';

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

// Color por estado de UN PROYECTO calculado (calculos.proyecto_dimensionamiento
// .estado_proyecto: borrador/calculado/aprobado/instalado) — vocabulario
// DISTINTO al de `estadoProyectoColor` (que es el de la PARCELA:
// Borrador/Revisión/Calculado/Recalculado), así que no comparten mapa.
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

/** ¿El sistema pidió menos movimiento? Se consulta en cada uso y no una sola
 *  vez: la preferencia se puede cambiar con la aplicación abierta. */
const prefiereMenosMovimiento = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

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
    // Si el documento lleva el anexo con las fórmulas y sus valores
    // sustituidos. Apagado por omisión: el agricultor que va a comprar una
    // bomba no necesita ver Darcy-Weisbach, y el documento de siempre no
    // cambia. Lo enciende quien tiene que REVISAR el cálculo — quien lo
    // audita, quien lo defiende ante el CICY, quien busca por qué un
    // número no cuadra.
    //
    // Antes había un checkbox suelto aquí mismo (`useState` local, sin
    // guardarse en ningún lado). Reportado tal cual: "esto no va ahí en
    // proyectos... va en el modal de calcular" — el checkbox se movió a
    // MecateDetalleModal.jsx (donde de verdad se elige al calcular/guardar
    // por primera vez) y quedó como preferencia PERSISTENTE del usuario
    // (`perfil.incluir_detalle_calculo`, ver auth/models.py). Esta
    // pantalla solo REGENERA el documento de un proyecto ya guardado, así
    // que aquí simplemente se respeta esa misma preferencia — sin control
    // propio, para no tener dos sitios que puedan decir cosas distintas.
    const detalleTecnico = Boolean(perfil?.incluir_detalle_calculo);
    // El techo de espera del documento. Ver `generarDocumento`.
    const relojGenerandoRef = useRef(null);
    useEffect(() => () => clearTimeout(relojGenerandoRef.current), []);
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
    // ── Llegar señalando un proyecto ────────────────────────────────────
    //
    // Lo pide Mis Parcelas cuando una parcela no se puede borrar del todo
    // porque su proyecto todavía existe. El aviso lleva un botón, y llegar
    // aquí sin más dejaría al usuario buscando ese proyecto entre veinte
    // renglones repartidos en varias páginas.
    //
    // Se recoge cuando la pantalla se hace VISIBLE, no al montarse. Esto es
    // una pestaña, y Ionic mantiene montadas las páginas de las pestañas
    // (ver utils/cargaPerezosa.js): un `useState(consumir...)` o un
    // `useRef(consumir())` sólo correrían la PRIMERA vez que se entra, y a
    // partir de ahí la petición se quedaría sin recoger para siempre. Se
    // llega aquí desde un aviso, que es justo el caso de "ya he estado antes
    // en esta pestaña".
    //
    // Y en una ref, no en estado: nada de lo que se pinta depende de su
    // valor, se lee una vez y se gasta. Con estado habría que apagarla con
    // un `setState` dentro del efecto —el `set-state-in-effect` que el
    // linter señala— y un render de más para no cambiar nada en pantalla.
    const proyectoPedidoRef = useRef(null);
    // Igual que `proyectoPedidoRef`, pero para "abre Proyectos" SIN uno en
    // particular que señalar (ver `pedirAbrirProyectos` en
    // utils/parcelasGuardadas.js) — el caso de un aviso de acción masiva
    // bloqueada por VARIOS proyectos distintos.
    const abrirProyectosPedidoRef = useRef(false);
    // Cuál está marcado AHORA. Se apaga solo: es una indicación, no un estado.
    const [proyectoSenalado, setProyectoSenalado] = useState(null);
    const relojSenalRef = useRef(null);
    useEffect(() => () => clearTimeout(relojSenalRef.current), []);

    // `setCargandoProyectos(true)` al empezar, no solo `false` al terminar:
    // sin esto, una llamada DESPUÉS de la carga inicial (el botón
    // "Actualizar" del encabezado, `handleRefresh` más abajo) nunca volvía a
    // encender `cargando` — el spinner del botón no giraba y la pantalla no
    // mostraba ningún cambio, aunque la petición sí se hiciera. Mismo motivo
    // de fondo que el botón de NotificacionesPage.jsx.
    const cargarProyectos = useCallback(() => {
        setCargandoProyectos(true);
        return apiFetch('/api/calculos/proyectos')
            .then(({ proyectos: p }) => setProyectos(p))
            .catch(() => setProyectos([]))
            .finally(() => setCargandoProyectos(false));
    }, []);

    // ── Y AHORA sí: primero está todo, luego se navega ──────────────────
    //
    // El orden importa y es la razón de que esto sea un efecto y no algo que
    // se haga al pulsar el botón del aviso. Si al llegar se cambiara de
    // pestaña y se buscara el renglón de inmediato, no habría renglón: los
    // proyectos se están pidiendo todavía. Se vería la pestaña correcta,
    // vacía, y la marca se perdería cuando la lista llegara y volviera a
    // pintarlo todo.
    //
    // Así que se espera a que `cargandoProyectos` pase a falso, y sólo
    // entonces: se abre la pestaña, se salta a la PÁGINA donde cae el
    // proyecto (puede ser la tercera de una lista paginada de diez en diez),
    // y se marca.
    //
    // Si al terminar la carga ese proyecto no está —lo borró otra sesión, o
    // el usuario llegó por otro camino— la petición se descarta en vez de
    // dejar la pantalla esperando algo que no va a venir.
    useEffect(() => {
        if (visible) {
            proyectoPedidoRef.current = consumirSenalarProyecto()
                ?? proyectoPedidoRef.current;
            abrirProyectosPedidoRef.current = consumirAbrirProyectos()
                || abrirProyectosPedidoRef.current;
        }
    }, [visible]);

    // Sin proyecto que señalar: no hace falta esperar a que la lista
    // termine de cargar para saber si "está" o no, así que este va APARTE
    // del efecto de abajo y no espera a `cargandoProyectos`.
    useEffect(() => {
        if (!visible || !abrirProyectosPedidoRef.current) return;
        abrirProyectosPedidoRef.current = false;
        setSegmento('proyectos');
    }, [visible]);

    useEffect(() => {
        const pedido = proyectoPedidoRef.current;
        if (!visible || pedido == null || cargandoProyectos) return;
        proyectoPedidoRef.current = null;

        const indice = proyectos.findIndex((x) => String(x.id) === String(pedido));
        if (indice < 0) return;

        setSegmento('proyectos');
        // Dentro de la pestaña hay dos vistas alternas: la lista normal y la
        // de eliminados. Si el usuario dejó abierta la de eliminados, la
        // normal no se pinta y el renglón que se quiere señalar no existe en
        // el DOM. Se cierra.
        setVerEliminadosProyectos(false);
        paginaProyectos.irAPagina(Math.floor(indice / POR_PAGINA) + 1);
        setProyectoSenalado(pedido);
        // Se apaga sola. Una marca permanente se leería como un estado del
        // proyecto ("este está mal") en vez de como lo que es: "mira aquí".
        relojSenalRef.current = setTimeout(() => setProyectoSenalado(null), 6000);
        // `paginaProyectos` se recrea en cada render (es un `useMemo` sobre
        // la lista), así que no puede ir en las dependencias sin volver a
        // disparar esto sin parar. Lo que de verdad manda es que la carga
        // haya terminado.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, cargandoProyectos, proyectos]);

    // Mismo motivo del `Promise.resolve().then(...)` que ya usa
    // `cargarClima` más abajo: setState diferido para no dispararse
    // síncrono desde el cuerpo del efecto que lo llama.
    const cargarProyectosElim = () =>
        Promise.resolve().then(() => setCargandoProyectosElim(true))
            .then(() => obtenerProyectosEliminados())
            .then(setProyectosElim)
            .catch(() => setProyectosElim([]))
            .finally(() => setCargandoProyectosElim(false));

    // ── Y su parcela, en la misma pregunta ──────────────────────────────
    //
    // Espejo de lo que hace Mis Parcelas: el usuario llega por las dos
    // puertas y en los dos casos lo normal es que se vaya el par. Pedido:
    // "opciones variadas de si elimino un proyecto también eliminar su
    // parcela […] que se hagan recíprocas así mismo tanto en proyectos
    // como parcelas".
    const eliminarProyectoAccion = async (p) => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: 'Eliminar proyecto',
            message: `«${p.nombre_proyecto}» pasará a «Eliminados». Se puede restaurar después.`,
            nota: 'Su parcela se queda en tus parcelas, salvo que la mandes también.',
            hayPar: p.parcela_id != null,
            solo: p.parcela_id != null ? 'Solo el proyecto' : 'Eliminar',
            conPar: 'El proyecto y su parcela',
        });
        if (!ok) return;
        try {
            const r = await eliminarProyecto(p.id, { conParcela: conPar });
            setProyectos((prev) => prev.filter((x) => x.id !== p.id));
            avisoOk(fraseDeResultado({
                verbo: 'a la papelera', cuantas: 1,
                singular: `«${p.nombre_proyecto}»`, plural: 'proyectos',
                pares: r?.parcelas ?? 0,
                parSingular: 'su parcela', parPlural: 'sus parcelas',
            }));
        } catch (err) {
            avisoError(err, 'No se pudo eliminar.');
        }
    };

    // También pide confirmación: "Restaurar" no es tan inocuo como parece
    // aquí —el proyecto vuelve a contar en los indicadores de arriba y en el
    // límite de proyectos guardados— y un toque de más en una fila de
    // papelera no debería moverlo de sitio sin preguntar.
    // Y con su parcela: un proyecto vivo cuya parcela sigue en la papelera
    // es un HUÉRFANO — sale en esta lista sin terreno que mirar. Era el
    // estado real de 3 proyectos del piloto, y esta es la salida sin tener
    // que adivinar en qué pantalla está la otra mitad.
    const restaurarProyectoAccion = async (p) => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: 'Restaurar proyecto',
            message: `«${p.nombre_proyecto}» volverá a la lista de proyectos calculados.`,
            nota: 'Si su parcela también está en la papelera, sin ella el proyecto '
                + 'queda sin terreno que mirar.',
            hayPar: p.parcela_id != null,
            solo: p.parcela_id != null ? 'Solo el proyecto' : 'Restaurar',
            conPar: 'El proyecto y su parcela',
            destructivo: false,
        });
        if (!ok) return;
        try {
            const r = await restaurarProyecto(p.id, { conParcela: conPar });
            setProyectosElim((prev) => prev.filter((x) => x.id !== p.id));
            cargarProyectos();
            avisoOk(fraseDeResultado({
                verbo: 'recuperado', verboPar: 'recuperados', cuantas: 1,
                singular: `«${p.nombre_proyecto}»`, plural: 'proyectos',
                pares: r?.parcelas ?? 0,
                parSingular: 'su parcela', parPlural: 'sus parcelas',
            }));
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
        }
    };

    // ── Proyecto sin terreno: la salida, en el propio renglón ───────────
    //
    // Un proyecto VIVO cuya parcela está en la papelera. Se llega ahí de
    // forma legítima: borrar solo la parcela es una de las opciones que la
    // pantalla ofrece, y el servidor no arrastra el proyecto salvo que se
    // lo pidas (`con_proyecto`). Hasta ahora ese proyecto se quedaba en
    // esta lista igual que los demás: se abre, no hay terreno que mirar, y
    // la otra mitad está en OTRA pantalla, en su vista de eliminados.
    // Eran 3 así en el piloto —comprobado en la base—, y ninguno lo decía.
    //
    // El marcador lo delata y da las dos salidas sin cambiar de menú, que
    // es justo lo que se pidió ("es bastante molesto estar cambiando y
    // cambiando entre menús"): recuperar el terreno, o mandar el proyecto
    // con él. El campo viene del servidor (`parcela_en_papelera` en
    // `ProyectoDimensionamiento.to_dict`), no se adivina aquí cruzando
    // listas que se paginan por separado.
    const arreglarHuerfano = (p) => {
        presentAlert({
            header: 'Sin terreno',
            message: `La parcela de «${p.nombre_proyecto}» está en la papelera. `
                + 'Recupérala para volver a ver el dimensionamiento sobre el '
                + 'mapa, o manda el proyecto con ella.',
            buttons: [
                { text: 'Ahora no', role: 'cancel' },
                {
                    text: 'Mandarlo con ella',
                    handler: () => {
                        eliminarProyecto(p.id).then(() => {
                            setProyectos((prev) => prev.filter((x) => x.id !== p.id));
                            avisoOk(`«${p.nombre_proyecto}» a la papelera, junto a su parcela.`);
                        }).catch((err) => avisoError(err, 'No se pudo eliminar.'));
                    },
                },
                {
                    text: 'Recuperar el terreno',
                    handler: () => {
                        restaurarParcelaTrazada(p.parcela_id).then(() => {
                            // Las dos listas: la de parcelas (el store que
                            // alimenta Mis Parcelas y el mapa) y esta, para
                            // que el marcador se caiga sin recargar.
                            recargarParcelasTrazadas(true);
                            cargarProyectos();
                            avisoOk(`Recuperada la parcela de «${p.nombre_proyecto}».`);
                        }).catch((err) => avisoError(err, 'No se pudo recuperar la parcela.'));
                    },
                },
            ],
        });
    };

    const eliminarProyectoPermanenteAccion = async (p) => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: 'Eliminar permanentemente',
            message: `Esto borra «${p.nombre_proyecto}» para siempre. No se puede deshacer.`,
            nota: 'Su parcela solo se puede borrar del todo si YA está en la papelera.',
            hayPar: p.parcela_id != null,
            solo: p.parcela_id != null ? 'Solo el proyecto' : 'Eliminar para siempre',
            conPar: 'El proyecto y su parcela',
        });
        if (!ok) return;
        try {
            const r = await eliminarProyectoPermanente(p.id, { conParcela: conPar });
            setProyectosElim((prev) => prev.filter((x) => x.id !== p.id));
            avisoOk(fraseDeResultado({
                verbo: 'borrado del todo', verboPar: 'borrados del todo', cuantas: 1,
                singular: `«${p.nombre_proyecto}»`, plural: 'proyectos',
                pares: r?.parcelas ?? 0,
                parSingular: 'su parcela', parPlural: 'sus parcelas',
            }));
        } catch (err) {
            // Sin botón de "ver lo que bloquea": el servidor contesta 400
            // si la parcela sigue activa y 409 si le queda OTRO proyecto,
            // y en los dos casos el mensaje ya nombra la fila — que además
            // está en ESTA misma lista. Un botón que navega a donde ya
            // estás es ruido (`pedirSenalarProyecto` solo se consume al
            // entrar a la pantalla, ver el efecto de `visible`).
            avisoError(err, 'No se pudo eliminar.');
        }
    };

    // ── Selección masiva de proyectos ────────────────────────────────────────
    // Se vacía sola al cambiar de página o de vista (calculados ⇄ eliminados).
    const selProyectos = useSeleccionMasiva(paginaProyectos.meta.pagina);
    const selProyectosElim = useSeleccionMasiva(paginaProyectosElim.meta.pagina);

    // Los tres masivos preguntan por el par igual que sus versiones de UNO:
    // era una petición explícita ("tanto si selecciono uno como si
    // selecciono varios"), y con dos comportamientos distintos según
    // cuántos marques no hay forma de aprenderse la pantalla.
    const eliminarProyectosMasivo = async () => {
        const n = selProyectos.cantidad;
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Eliminar ${n} proyecto${n === 1 ? '' : 's'}`,
            message: 'Pasarán a «Eliminados». Se pueden restaurar después.',
            nota: 'Sus parcelas se quedan, salvo que las mandes también.',
            hayPar: true,
            solo: 'Solo los proyectos',
            conPar: 'Los proyectos y sus parcelas',
        });
        if (!ok) return;
        const ids = [...selProyectos.seleccion];
        const resultado = await eliminarProyectosVarios(ids, { conParcela: conPar });
        setProyectos((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
        selProyectos.limpiar();
        if (conPar) recargarParcelasTrazadas();
        avisarResultadoMasivo(
            resultado,
            resultado?.parcelas
                ? `eliminados, con ${resultado.parcelas} parcela${resultado.parcelas === 1 ? '' : 's'}`
                : 'eliminados',
        );
    };

    const restaurarProyectosMasivo = async () => {
        const n = selProyectosElim.cantidad;
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Restaurar ${n} proyecto${n === 1 ? '' : 's'}`,
            message: 'Vuelven a la lista de proyectos calculados.',
            nota: 'Sin su parcela, un proyecto queda sin terreno que mirar.',
            hayPar: true,
            solo: 'Solo los proyectos',
            conPar: 'Los proyectos y sus parcelas',
            destructivo: false,
        });
        if (!ok) return;
        const ids = [...selProyectosElim.seleccion];
        const resultado = await restaurarProyectosVarios(ids, { conParcela: conPar });
        setProyectosElim((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
        cargarProyectos();
        selProyectosElim.limpiar();
        if (conPar) recargarParcelasTrazadas();
        avisarResultadoMasivo(
            resultado,
            resultado?.parcelas
                ? `restaurados, con ${resultado.parcelas} parcela${resultado.parcelas === 1 ? '' : 's'}`
                : 'restaurados',
        );
    };

    const eliminarProyectosPermanenteMasivo = async () => {
        const n = selProyectosElim.cantidad;
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Eliminar ${n} proyecto${n === 1 ? '' : 's'} permanentemente`,
            message: 'Esto los borra para siempre. No se puede deshacer.',
            nota: 'Solo se llevan las parcelas que YA estén en la papelera.',
            hayPar: true,
            solo: 'Solo los proyectos',
            conPar: 'Los proyectos y sus parcelas',
        });
        if (!ok) return;
        const ids = [...selProyectosElim.seleccion];
        const resultado = await eliminarProyectosPermanenteVarios(ids, { conParcela: conPar });
        setProyectosElim((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
        selProyectosElim.limpiar();
        if (conPar) recargarParcelasTrazadas();
        avisarResultadoMasivo(
            resultado,
            resultado?.parcelas
                ? `borrados del todo, con ${resultado.parcelas} parcela${resultado.parcelas === 1 ? '' : 's'}`
                : 'eliminados permanentemente',
        );
    };

    // Clima del municipio — el del perfil si lo tiene; si no, el de su
    // primera parcela (varios usuarios de prueba tienen parcelas pero no
    // llenaron el municipio en Mi Perfil).
    // Para llevar al usuario a donde puede RESOLVER lo que le falta: un estado
    // vacío que solo describe el hueco lo deja a él buscando la pantalla.
    const router = useIonRouter();

    // De dónde salen los datos climatológicos, y HAY QUE DECIRLO.
    //
    // Se caía al municipio de la primera parcela cuando el perfil no tenía
    // uno, y luego se rotulaba "Clima de Progreso" a secas. Alguien sin
    // municipio en su perfil leía que está en Progreso, que es donde tiene
    // una parcela, no donde vive. El dato es el correcto —para dimensionar
    // esa parcela es justo el que hace falta— pero presentarlo como "tu
    // zona" es afirmar algo que nadie ha dicho.
    const climaDelPerfil = perfil?.municipio_id ?? null;
    const parcelaDelClima = climaDelPerfil ? null : parcelas[0] ?? null;
    // Abre la parcela de un proyecto en su detalle, que es donde vive la
    // propuesta completa. La petición se deja en un módulo y la consume la
    // tarjeta que corresponde al montarse (utils/parcelasGuardadas.js).
    const abrirProyecto = (parcela) => {
        if (!parcela?.id) return;
        pedirAbrirDetalle(parcela.id);
        router.push('/Parcelas', 'forward');
    };

    // Desde la LISTA de proyectos: el proyecto trae su `parcela_id`, que es
    // lo que necesita la pantalla de destino. Si no lo trae, se busca la
    // parcela por el proyecto, y si tampoco, se avisa en vez de navegar a
    // una pantalla donde no va a pasar nada.
    const abrirProyectoPorId = (proyecto) => {
        // Su terreno está en la papelera: navegar a Mis Parcelas no
        // abriría nada —la parcela no está en esa lista— y el usuario se
        // quedaba mirando una pantalla que no reaccionó. Se pregunta aquí,
        // que es donde se puede arreglar. Vale para el nombre del renglón y
        // para el botón de al lado, los dos entran por aquí.
        if (proyecto?.parcela_en_papelera) {
            arreglarHuerfano(proyecto);
            return;
        }
        const idParcela = proyecto?.parcela_id
            ?? parcelas.find((x) => x.propuesta?.proyectoId === proyecto?.id)?.id;
        if (!idParcela) {
            avisoError('Este proyecto no tiene parcela asociada.');
            return;
        }
        pedirAbrirDetalle(String(idParcela).split('-').pop());
        router.push('/Parcelas', 'forward');
    };

    const municipioIdClima = climaDelPerfil ?? parcelaDelClima?.municipio_id ?? null;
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
        // Diferido un microtask: `cargarProyectos` ahora enciende
        // `cargandoProyectos` de forma síncrona (hace falta para que el
        // botón "Actualizar" del encabezado sí muestre el spinner en un
        // refresco MANUAL, ver el comentario junto a su definición) y
        // llamarlo directo desde el cuerpo del efecto encadenaría un
        // render extra (react-hooks/set-state-in-effect). Mismo recurso
        // que ya usa `cargarClima` un poco más arriba en este archivo.
        Promise.resolve().then(() => cargarProyectos());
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
        if (visible && segmento === 'proyectos' && verEliminadosProyectos) cargarProyectosElim();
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
        // El AVISO de "tu documento está listo" ya no se da aquí: lo da el
        // armazón (components/MainTabs.jsx), que está montado siempre. Aquí
        // salía solo con esta pestaña a la vista, y un PDF tarda unos
        // segundos — lo normal es terminar mirando otra cosa. Lo que sí es
        // de esta pantalla es soltar el botón y refrescar su lista.
        return suscribir('REPORTE_LISTO', () => {
            clearTimeout(relojGenerandoRef.current);
            setGenerando(null);
            cargarDocumentos();
        });
    }, [esInvitado, visible, segmento, cargarDocumentos]);

    // Descargar sabiendo solo el id: es lo que devuelve el backend cuando el
    // documento ya existía, sin la fila entera de la lista.
    const descargarDocumentoPorId = useCallback(async (id, nombre) => {
        try {
            await descargarReporte(id, `${nombre || 'propuesta'}.pdf`);
        } catch (err) {
            avisoError(err, 'No se pudo descargar el documento.');
        }
    }, []);

    /**
     * Pide el documento de un proyecto.
     *
     * `forzar` es la diferencia entre "quiero mi documento" y "quiero uno
     * NUEVO": sin él, el backend devuelve el que ya hay sin encolar nada
     * (ver `solicitar` en backend/app/reportes/routes.py).
     *
     * Devuelve `{ yaEstaba }` para que quien llame decida qué contar; el
     * aviso de "ya está listo" no se da aquí porque su texto y su acción
     * dependen de si el usuario pidió generar o REgenerar.
     */
    const pedirDocumento = useCallback(async (proyecto, forzar) => {
        setGenerando(proyecto.id);
        try {
            const r = await solicitarReporte(proyecto.id, {
                forzar,
                tipo: detalleTecnico ? 'tecnico' : 'propuesta',
            });

            // ── Puede que no se haya encolado NADA ──────────────────────
            //
            // Si el proyecto ya tiene documento, el backend devuelve ESE en
            // vez de generar otro (200 `reutilizado`, ver utils/reportes.js).
            // Antes eso no se miraba: se anunciaba "Generando…" igual, se
            // dejaba el botón deshabilitado y se esperaba un REPORTE_LISTO
            // que no iba a llegar nunca porque no había tarea ninguna. El
            // botón se quedaba muerto un minuto y medio sin decir por qué —
            // reportado como "se queda colgado, falla en silencio".
            //
            // Con `forzar` esto no ocurre: siempre hay tarea.
            if (r?.reutilizado && r?.estado === 'listo') {
                setGenerando(null);
                recargarAvisosReportes();
                cargarDocumentos();
                return { yaEstaba: true };
            }

            avisoOk(r?.reutilizado
                // Ya se estaba generando (otra pestaña, otro dispositivo, o
                // un doble toque): se sigue esperando el mismo, no hay dos.
                ? 'Ese documento ya se está generando. Te avisamos al terminar.'
                : 'Generando el documento. Te avisamos al terminar.',
            accionVerAvisos());
            // ── El aviso, YA ────────────────────────────────────────────
            //
            // El documento aparece en la campana en cuanto se encola, en
            // estado "generando" y con su barra. Sin esto no había ni
            // rastro hasta que terminara: se pedía el documento y no pasaba
            // nada visible en ninguna parte.
            recargarAvisosReportes();
            cargarDocumentos();

            // ── Y un techo, por si el aviso de fin no llega ─────────────
            //
            // Lo normal es que lo limpie el hub al recibir REPORTE_LISTO.
            // Pero el hub puede no estar —sesión caducada, sin red, el
            // servicio caído— y entonces este botón se quedaba
            // DESHABILITADO para siempre: "sigue sin servir al presionarlo".
            // Un botón que espera un evento que quizá no llegue tiene que
            // saber rendirse.
            //
            // Al vencer se recarga: si el documento acabó, aparece; y si no,
            // el botón vuelve a estar disponible para reintentar.
            if (relojGenerandoRef.current) clearTimeout(relojGenerandoRef.current);
            relojGenerandoRef.current = setTimeout(() => {
                setGenerando(null);
                recargarAvisosReportes();
                cargarDocumentos();
            }, ESPERA_MAXIMA_DOCUMENTO_MS);
            return { yaEstaba: false };
        } catch (err) {
            setGenerando(null);
            avisoError(err, 'No se pudo pedir el documento.');
            return { error: true };
        }
    }, [cargarDocumentos, detalleTecnico]);

    // Rehacerlo pase lo que pase. Ver el porqué en `generarDocumento`.
    const regenerarDocumento = useCallback(
        (proyecto) => pedirDocumento(proyecto, true),
        [pedirDocumento],
    );

    const generarDocumento = useCallback(async (proyecto) => {
        const res = await pedirDocumento(proyecto, false);
        if (!res?.yaEstaba) return;

        // ── Ya estaba hecho: se dice, con la salida para rehacerlo ──────
        //
        // RE-DIMENSIONAR no necesita este botón: `guardar_proyecto`
        // (backend/app/calculos/routes.py) manda los documentos viejos a la
        // papelera y encola el nuevo él solo, así que tras un recálculo el
        // PDF se rehace sin que nadie pulse nada.
        //
        // Lo que NO invalida nada es un cambio de PRECIOS del catálogo: el
        // proyecto sigue igual, el documento sigue "listo", y el PDF se
        // queda con las cifras viejas. Comprobado — ningún módulo de
        // catálogo toca `Reporte`. Para ese caso hace falta poder forzarlo,
        // y el sitio donde se busca es este botón.
        //
        // Se OFRECE en vez de hacerlo a secas: rehacerlo cuesta unos
        // segundos de worker y un PDF más en disco para, casi siempre,
        // obtener el mismo archivo. Quien sabe que los precios cambiaron lo
        // pide; quien solo quería su documento lo baja con el botón de
        // descarga que ya tiene al lado en esa misma fila.
        avisoOk('Ese documento ya está listo.', {
            texto: 'Volver a generar',
            onClick: () => regenerarDocumento(proyecto),
        });
    }, [pedirDocumento, regenerarDocumento]);

    const descargarDocumento = useCallback(
        (doc) => descargarDocumentoPorId(doc.id, doc.titulo),
        [descargarDocumentoPorId],
    );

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

    // Igual que con los proyectos: se pregunta antes. Restaurar no es un
    // simple deshacer aquí — el documento vuelve a la lista principal y a
    // contarse como "ya generado" para ese proyecto.
    const restaurarDocumento = useCallback((doc) => presentAlert({
        header: 'Restaurar documento',
        message: `"${doc.proyecto || doc.titulo}" volverá a la lista de documentos generados.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Restaurar',
                handler: async () => {
                    try {
                        const r = await restaurarReporte(doc.id);
                        cargarDocumentos();
                        await cargarDocumentosElim();
                        // El backend avisa cuando la fila se restauró pero el
                        // PDF ya no está en el servidor (volumen recreado, por
                        // ejemplo). Decirlo aquí evita que el usuario lo dé por
                        // bueno y luego se encuentre un error al descargar.
                        if (r?.aviso) avisoError(new Error(r.aviso), r.aviso);
                        else avisoOk('Documento restaurado.');
                    } catch (err) {
                        avisoError(err, 'No se pudo restaurar el documento.');
                    }
                },
            },
        ],
    }), [presentAlert, cargarDocumentos, cargarDocumentosElim]);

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

    // ── Selección masiva de documentos ───────────────────────────────────────
    const selDocumentos = useSeleccionMasiva(paginaDocumentos.meta.pagina);
    const selDocumentosElim = useSeleccionMasiva(paginaDocumentosElim.meta.pagina);

    const eliminarDocumentosMasivo = () =>
        presentAlert({
            header: `Eliminar ${selDocumentos.cantidad} documento${selDocumentos.cantidad === 1 ? '' : 's'}`,
            message: 'Pasarán a "Eliminados". El archivo no se borra: se puede restaurar y seguir descargando.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selDocumentos.seleccion];
                        const resultado = await eliminarReportesVarios(ids);
                        cargarDocumentos();
                        if (documentosElim) await cargarDocumentosElim();
                        selDocumentos.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados');
                    },
                },
            ],
        });

    const restaurarDocumentosMasivo = async () => {
        const ids = [...selDocumentosElim.seleccion];
        const resultado = await restaurarReportesVarios(ids);
        cargarDocumentos();
        await cargarDocumentosElim();
        selDocumentosElim.limpiar();
        avisarResultadoMasivo(resultado, 'restaurados');
    };

    const eliminarDocumentosPermanenteMasivo = () =>
        presentAlert({
            header: `Borrar ${selDocumentosElim.cantidad} documento${selDocumentosElim.cantidad === 1 ? '' : 's'} para siempre`,
            message: 'Se borra el registro Y el archivo PDF del servidor. No se puede deshacer.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Borrar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selDocumentosElim.seleccion];
                        const resultado = await eliminarReportesPermanenteVarios(ids);
                        await cargarDocumentosElim();
                        selDocumentosElim.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados permanentemente');
                    },
                },
            ],
        });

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
    // Con la vista de escenario activa (preferencia global) — cada proyecto
    // se lee con SU propia vista antes de sumar, nunca mezclando el número
    // neutro de uno con el optimista de otro dentro de la misma suma. Uno
    // sin esa vista guardada no aporta nada a la suma (no se cae a su
    // neutro en silencio, que sería mentir sobre qué se está sumando).
    const { escenario: vistaEscenario } = useEscenario() ?? {};
    const potenciaTotal = useMemo(() => proyectos.reduce(
        (s, p) => s + (vistaDeProyectoRaw(p, vistaEscenario)?.potencia_fv_kwp || 0), 0,
    ), [proyectos, vistaEscenario]);
    const inversionTotal = useMemo(() => proyectos.reduce(
        (s, p) => s + (vistaDeProyectoRaw(p, vistaEscenario)?.costo_total_mxn || 0), 0,
    ), [proyectos, vistaEscenario]);

    // Conteo por estado de PARCELA (Borrador/Revisión/Calculado/Recalculado)
    // para la barra de progreso — mismo vocabulario que Mis Parcelas.
    const porEstado = useMemo(() => Object.keys(estadoProyectoColor)
        .map((estado) => ({ estado, cantidad: parcelas.filter((p) => p.estadoProyecto === estado).length }))
        .filter((e) => e.cantidad > 0), [parcelas]);

    // Último proyecto calculado (el backend ya los manda ordenados por
    // fecha, más reciente primero) + la parcela a la que pertenece, para
    // mostrar cultivo/municipio junto al detalle técnico.
    const ultimoProyecto = proyectos[0] ?? null;
    // Mismo criterio que las sumas de arriba: los números que cambian con
    // la vista se leen de ahí, no directo de `ultimoProyecto`.
    const vistaUltimo = useMemo(
        () => vistaDeProyectoRaw(ultimoProyecto, vistaEscenario),
        [ultimoProyecto, vistaEscenario],
    );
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

    // ── Qué hay pendiente de verdad ─────────────────────────────────────
    //
    // "Alertas" enseñaba solo las parcelas sin dimensionar. Un proyecto en
    // BORRADOR es igual de pendiente —está empezado y no cuenta para nada
    // hasta que se calcula— y no aparecía por ninguna parte: había que
    // buscarlo en la lista de proyectos y darse cuenta por el color de su
    // etiqueta.
    const proyectosBorrador = proyectos.filter(
        (p) => p.estado_proyecto === 'borrador',
    );

    // Lo que se cuenta en la insignia de la pestaña. Sin número, "Alertas"
    // no dice si hay algo que mirar: había que entrar para descubrir que no
    // había nada.
    const totalAlertas = parcelasSinDimensionar.length + proyectosBorrador.length;

    const SEGMENTOS = [
        { value: 'resumen', label: 'Resumen', icon: leafOutline },
        // PLURAL, y no es cosmético: esta pestaña enseñaba UN proyecto (el
        // último) y ahora lleva la lista entera. El singular prometía menos
        // de lo que hay, y era además lo que hacía que "ir al proyecto" desde
        // un aviso llevara a una pantalla donde ese proyecto no aparecía.
        { value: 'proyectos', label: 'Proyectos', icon: flashOutline },
        { value: 'clima', label: 'Clima', icon: sunnyOutline },
        { value: 'reportes', label: 'Reportes', icon: documentTextOutline },
        ...(puedeAdministrar
            ? [{
                value: 'alertas',
                label: 'Alertas',
                icon: alertCircleOutline,
                insignia: totalAlertas,
            }]
            : []),
    ];

    // El orden sale de los propios SEGMENTOS para que no puedan discrepar de
    // lo que se ve en pantalla.
    const ordenSegmentos = SEGMENTOS.map((x) => x.value);

    // Mismo criterio que ProfilePage.jsx/PreferenciasMenu.jsx: el rol no es
    // información de interés para quien traza sus propias parcelas.
    const mostrarRol = perfil && perfil.rol !== 'agricultor';
    const rol = perfil ? (ROLES[perfil.rol] ?? { label: perfil.rol, tono: 'medium' }) : null;

    // ── Barra(s) de selección masiva, flotantes de verdad ────────────────
    //
    // Van por el prop `fab` de AppLayout —hijo DIRECTO de `ion-content`,
    // fuera de `.pagina-columnas`— porque `slot="fixed"` es lo único que
    // Ionic reconoce ahí (mismo motivo que el FAB de MiParcelasPage.jsx).
    // Antes vivían dentro del contenido con `position: sticky`, que solo se
    // pega al hacer scroll: con una lista corta (1 proyecto, 1 documento) se
    // quedaba pegada al final de la lista con un hueco vacío hasta el borde
    // real de la pantalla debajo — reportado con captura. `slot="fixed"` la
    // ancla al fondo de `ion-content` sin depender de cuánto mida el
    // contenido.
    //
    // Una barra por PESTAÑA, no una para las dos. Los proyectos y los
    // documentos vivían juntos en "Reportes" y compartían barra; ahora los
    // proyectos tienen su propia pestaña, así que cada lista lleva la suya y
    // ninguna aparece sobre una lista que no se está viendo.
    const barraProyectos = segmento === 'proyectos' && (
        verEliminadosProyectos ? (
            !cargandoProyectosElim && (
                <BarraSeleccionMasiva
                    cantidad={selProyectosElim.cantidad}
                    onCancelar={selProyectosElim.limpiar}
                    acciones={[{
                        clave: 'restaurar',
                        etiqueta: `Restaurar (${selProyectosElim.cantidad})`,
                        icono: refreshOutline,
                        color: 'primary',
                        fill: 'outline',
                        onClick: restaurarProyectosMasivo,
                    }, {
                        clave: 'permanente',
                        etiqueta: `Eliminar para siempre (${selProyectosElim.cantidad})`,
                        icono: trashOutline,
                        color: 'danger',
                        onClick: eliminarProyectosPermanenteMasivo,
                    }]}
                />
            )
        ) : (
            !cargando && (
                <BarraSeleccionMasiva
                    cantidad={selProyectos.cantidad}
                    onCancelar={selProyectos.limpiar}
                    acciones={[{
                        clave: 'eliminar',
                        etiqueta: `Eliminar (${selProyectos.cantidad})`,
                        icono: trashOutline,
                        color: 'danger',
                        onClick: eliminarProyectosMasivo,
                    }]}
                />
            )
        )
    );

    const barraDocumentos = segmento === 'reportes' && !cargando && (
        <>
            {!documentosElim && (
                <BarraSeleccionMasiva
                    cantidad={selDocumentos.cantidad}
                    onCancelar={selDocumentos.limpiar}
                    acciones={[{
                        clave: 'eliminar',
                        etiqueta: `Eliminar (${selDocumentos.cantidad})`,
                        icono: trashOutline,
                        color: 'danger',
                        onClick: eliminarDocumentosMasivo,
                    }]}
                />
            )}
            {documentosElim && (
                <BarraSeleccionMasiva
                    cantidad={selDocumentosElim.cantidad}
                    onCancelar={selDocumentosElim.limpiar}
                    acciones={[{
                        clave: 'restaurar',
                        etiqueta: `Restaurar (${selDocumentosElim.cantidad})`,
                        icono: refreshOutline,
                        color: 'primary',
                        fill: 'outline',
                        onClick: restaurarDocumentosMasivo,
                    }, {
                        clave: 'permanente',
                        etiqueta: `Borrar para siempre (${selDocumentosElim.cantidad})`,
                        icono: trashOutline,
                        color: 'danger',
                        onClick: eliminarDocumentosPermanenteMasivo,
                    }]}
                />
            )}
        </>
    );

    const barraFlotante = barraProyectos || barraDocumentos;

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
        <AppLayout
            title="Mi Resumen"
            onRefresh={handleRefresh}
            loading={cargando}
            fab={barraFlotante && (
                <div className="mr-selecciones-flotantes" slot="fixed">
                    {barraFlotante}
                </div>
            )}
        >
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
                    // Ver el porqué largo en AdminResumenPage.jsx (mismo patrón,
                    // mismo `PanelDeSegmento` con `key={valor}`): el remonte del
                    // contenido de la pestaña compite por el hilo principal con la
                    // transición CSS del indicador de `ion-segment` justo cuando el
                    // contenido nuevo hace trabajo sincrónico pesado.
                    onIonChange={(e) => startTransition(() => setSegmento(e.detail.value))}
                >
                    {SEGMENTOS.map((s) => (
                        <IonSegmentButton key={s.value} value={s.value}>
                            {/* La insignia va sobre el icono, no al lado del
                                texto: en una barra de cinco pestañas no hay
                                sitio para ensanchar una, y arriba a la
                                derecha es donde se busca un contador. */}
                            <span className="seg-icono">
                                <IonIcon icon={s.icon} />
                                {/* Montada SIEMPRE que la pestaña lleve insignia, nunca
                                    condicionada al número — así el `:has(.seg-insignia)`
                                    de index.css (que le quita el recorte a la toolbar)
                                    queda resuelto desde el primer pintado, y no cambia el
                                    contain/overflow justo cuando `totalAlertas` pasa de 0
                                    a un valor real. Lo que sí varía con el dato es solo
                                    el contenido/visibilidad, nunca la presencia. */}
                                {s.insignia !== undefined && (
                                    <span
                                        className="seg-insignia"
                                        style={{ visibility: s.insignia > 0 ? 'visible' : 'hidden' }}
                                    >
                                        {s.insignia > 0 ? s.insignia : 0}
                                    </span>
                                )}
                            </span>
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
            {/* Solo el contenido de la pestaña se mueve al cambiar, igual
                que en Administración: los indicadores de arriba y la barra
                de pestañas se quedan. Estaba en una pantalla y no en la
                otra, y dos pantallas con pestañas que se comportan distinto
                se notan. Ver components/PanelDeSegmento.jsx. */}
            <PanelDeSegmento valor={segmento} orden={ordenSegmentos}>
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
                                    <ListaVacia
                                        icono={leafOutline}
                                        detalle="Traza una desde Mis Parcelas para ver tu resumen aquí."
                                    >
                                        Todavía no tienes parcelas.
                                    </ListaVacia>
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
                {/* ── Las dos mitades de la pestaña, emparejadas ─────────
                    El titular a la izquierda y la lista a la derecha, con
                    una rejilla EXPLÍCITA y no dejándolas caer en las
                    columnas de escritorio (`columns: 2` en desktop-nav.css).
                    Ese reparto es por ALTURA: cuál queda arriba de cuál
                    depende de cuánto mida cada una, no de que sean pareja, y
                    con una lista larga el titular se descolgaba. Ya pasó una
                    vez con proyectos y documentos, y se arregló igual.

                    `align-items: start` para que las dos arranquen en la
                    misma línea. Y al ser un `div` a secas —ni IonList ni
                    IonCard— hereda `column-span: all` de la regla genérica,
                    así que ocupa el ancho entero y reparte por dentro. */}
                {segmento === 'proyectos' && !verEliminadosProyectos && (
                    <div className="mr-proyectos-columnas">
                        <div>
                            {cargando ? null : ultimoProyecto ? (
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
                                        {/* AL proyecto, no solo hablar de él.
                                            Esta pestaña enseñaba el dimensionamiento
                                            —déficit, CDT, potencia, paneles— y no
                                            llevaba a ninguna parte: para ver la
                                            propuesta entera había que ir a Mis
                                            Parcelas, encontrar la parcela entre las
                                            demás y abrirla a mano. */}
                                        {parcelaDelUltimo && (
                                            <IonButton
                                                slot="end"
                                                size="small"
                                                fill="clear"
                                                onClick={() => abrirProyecto(parcelaDelUltimo)}
                                            >
                                                Ver el dimensionamiento
                                                <IonIcon slot="end" icon={chevronForwardOutline} />
                                            </IonButton>
                                        )}
                                    </IonItem>
                                    <IonGrid className="ion-padding-horizontal">
                                        <IonRow>
                                            <DatoProyecto
                                                icon={waterOutline} color="primary" label="Déficit hídrico"
                                                value={vistaUltimo?.deficit_m3_dia} unit="m³/día"
                                                sinDato="No se pudo calcular el déficit hídrico de este proyecto"
                                            />
                                            <DatoProyecto
                                                icon={layersOutline} color="medium" label="CDT"
                                                value={vistaUltimo?.cdt_m} unit="m"
                                                sinDato="No se pudo calcular la carga dinámica total"
                                            />
                                            <DatoProyecto
                                                icon={flashOutline} color="warning" label="Potencia FV"
                                                value={vistaUltimo?.potencia_fv_kwp} unit="kWp"
                                                sinDato="No se pudo calcular la potencia fotovoltaica"
                                            />
                                            {/* Cuántos equipos del catálogo cumplen, no
                                                cuál se eligió: el sistema ya no elige
                                                ninguno. Ver
                                                backend/app/calculos/selector.py. */}
                                            <DatoProyecto
                                                icon={gridOutline} color="primary" label="Paneles que cumplen"
                                                value={ultimoProyecto.cumplen_n?.paneles}
                                                sinDato="Ningún panel del catálogo calza con esta potencia"
                                            />
                                            <DatoProyecto
                                                icon={hardwareChipOutline} color="medium" label="Bombas que cumplen"
                                                value={ultimoProyecto.cumplen_n?.bombas}
                                                sinDato="Ninguna bomba del catálogo calza con este proyecto"
                                            />
                                            <DatoProyecto
                                                icon={cashOutline} color="success" label="Costo estimado"
                                                value={vistaUltimo?.costo_total_mxn != null ? `$${vistaUltimo.costo_total_mxn.toLocaleString('es-MX')} aprox.` : null}
                                                sinDato="No hay equipo en el catálogo que cumpla, así que no hay costo que estimar"
                                            />
                                        </IonRow>
                                    </IonGrid>
                                </IonList>
                            ) : (
                                <IonList inset>
                                    <IonListHeader>
                                        <IonLabel>Último proyecto calculado</IonLabel>
                                    </IonListHeader>
                                    <ListaVacia
                                        icono={flashOutline}
                                        detalle="Abre una parcela en Mis Parcelas y dimensiónala."
                                        accion={{
                                            texto: 'Ir a Mis Parcelas',
                                            icono: chevronForwardOutline,
                                            onClick: () => router.push('/Parcelas', 'forward'),
                                        }}
                                    >
                                        Aún no calculas ningún proyecto.
                                    </ListaVacia>
                                </IonList>
                            )}
                        </div>

                        <div>
                        {/* ── La LISTA de proyectos calculados ────────────────────
                            Vivía en "Reportes", junto a los documentos. Son cosas
                            distintas: un proyecto es el CÁLCULO guardado y un
                            documento es el ARCHIVO que el agricultor se lleva, y de
                            un mismo proyecto puede haber varios. Tenerlos juntos
                            obligaba a partir la pantalla en dos columnas estrechas y,
                            peor, dejaba esta pestaña enseñando UN solo proyecto: ir
                            "al proyecto" desde un aviso llevaba a una pantalla donde
                            ese proyecto no aparecía salvo que fuera el último. */}
                            {cargando ? (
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
                                <>
                                <IonList inset>
                                    <IonListHeader>
                                        <IonLabel>Proyectos calculados</IonLabel>
                                        {paginaProyectos.items.length > 0 && (
                                            <IonButton onClick={() => selProyectos.alternarTodos(paginaProyectos.items.map((p) => p.id))}>
                                                <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                                {selProyectos.cantidad === paginaProyectos.items.length ? 'Ninguno' : 'Todos'}
                                            </IonButton>
                                        )}
                                        <IonButton onClick={() => setVerEliminadosProyectos(true)}>
                                            <IonIcon slot="start" icon={eyeOffOutline} />
                                            Eliminados
                                        </IonButton>
                                    </IonListHeader>
                                    {paginaProyectos.items.map((p, i) => (
                                        <IonItem
                                            key={p.id}
                                            className={`lq-enter${
                                                String(p.id) === String(proyectoSenalado)
                                                    ? ' mr-senalado' : ''}`}
                                            lines={i === proyectos.length - 1 ? 'none' : 'full'}
                                            // Traerlo a la vista, y sólo al
                                            // señalado. El `ref` se ejecuta
                                            // cuando el renglón ya está en el
                                            // DOM, que es la única forma de
                                            // saber que existe: hacerlo desde
                                            // el efecto que decide la página
                                            // sería buscar un nodo que React
                                            // todavía no ha pintado.
                                            ref={(el) => {
                                                if (el && String(p.id) === String(proyectoSenalado)) {
                                                    el.scrollIntoView({
                                                        block: 'center',
                                                        behavior: prefiereMenosMovimiento()
                                                            ? 'auto' : 'smooth',
                                                    });
                                                }
                                            }}
                                        >
                                            <IonCheckbox
                                                slot="start"
                                                checked={selProyectos.estaMarcado(p.id)}
                                                onIonChange={() => selProyectos.alternar(p.id)}
                                                aria-label={`Seleccionar ${p.nombre_proyecto}`}
                                            />
                                            <IonIcon slot="start" icon={documentTextOutline} color={estadoProyectoDbColor[p.estado_proyecto] ?? 'medium'} />
                                            {/* El nombre LLEVA al proyecto. Es lo
                                                que se toca por instinto, y hasta
                                                ahora no hacía nada: para ver el
                                                dimensionamiento había que ir a Mis
                                                Parcelas y buscar la parcela a mano.
                                                El botón de al lado hace lo mismo
                                                para quien no adivine que el
                                                renglón es pulsable. */}
                                            <IonLabel
                                                className="mr-proyecto-abrir"
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => abrirProyectoPorId(p)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        abrirProyectoPorId(p);
                                                    }
                                                }}
                                            >
                                                <h3>{p.nombre_proyecto}</h3>
                                                <IonNote>{relativo(p.created_at)}</IonNote>
                                            </IonLabel>
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                className="mr-accion-icono mr-accion-icono--neutral"
                                                onClick={() => abrirProyectoPorId(p)}
                                                aria-label={`Ver el dimensionamiento de ${p.nombre_proyecto}`}
                                            >
                                                <IonIcon slot="icon-only" icon={chevronForwardOutline} />
                                            </IonButton>
                                            <IonChip slot="end" color={estadoProyectoDbColor[p.estado_proyecto] ?? 'medium'} outline>
                                                <IonLabel>{estadoProyectoDbLabel[p.estado_proyecto] ?? p.estado_proyecto}</IonLabel>
                                            </IonChip>
                                            {/* Su parcela está en la papelera: el
                                                renglón lo dice y da la salida.
                                                Ver `arreglarHuerfano`. */}
                                            {p.parcela_en_papelera && (
                                                <IonChip
                                                    slot="end"
                                                    color="warning"
                                                    onClick={() => arreglarHuerfano(p)}
                                                    title={`La parcela de ${p.nombre_proyecto} está en la papelera`}
                                                    aria-label={`Sin terreno: la parcela de ${p.nombre_proyecto} está en la papelera`}
                                                >
                                                    <IonIcon icon={alertCircleOutline} />
                                                    <IonLabel>Sin terreno</IonLabel>
                                                </IonChip>
                                            )}
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                className="mr-accion-icono mr-accion-icono--neutral"
                                                onClick={() => generarDocumento(p)}
                                                disabled={generando === p.id}
                                                aria-label={generando === p.id
                                                    ? `Generando el documento de ${p.nombre_proyecto}`
                                                    : `Generar documento de ${p.nombre_proyecto}`}
                                            >
                                                {/* El botón se desactiva mientras dura la
                                                    generación: sin eso, dos toques seguidos
                                                    encolan dos tareas y salen dos PDF
                                                    idénticos con distinta marca de tiempo.
                                                    El reloj de arena GIRA (.mr-generando):
                                                    un glifo distinto y quieto se leía como
                                                    un icono roto, no como "está trabajando". */}
                                                <IonIcon
                                                    slot="icon-only"
                                                    icon={generando === p.id ? hourglassOutline : downloadOutline}
                                                    className={generando === p.id ? 'mr-generando' : undefined}
                                                />
                                            </IonButton>
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                color="danger"
                                                className="mr-accion-icono mr-accion-icono--danger"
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
                                </>
                            )}
                        </div>
                    </div>
                )}

                {segmento === 'proyectos' && verEliminadosProyectos && (
                    cargandoProyectosElim ? (
                        <SkeletonList title="Proyectos eliminados" rows={2} />
                    ) : (
                        <>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Proyectos eliminados</IonLabel>
                                {paginaProyectosElim.items.length > 0 && (
                                    <IonButton onClick={() => selProyectosElim.alternarTodos(paginaProyectosElim.items.map((p) => p.id))}>
                                        <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                        {selProyectosElim.cantidad === paginaProyectosElim.items.length ? 'Ninguno' : 'Todos'}
                                    </IonButton>
                                )}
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
                                <IonItem key={p.id} className="lq-enter" lines={i === paginaProyectosElim.items.length - 1 ? 'none' : 'full'}>
                                    <IonCheckbox
                                        slot="start"
                                        checked={selProyectosElim.estaMarcado(p.id)}
                                        onIonChange={() => selProyectosElim.alternar(p.id)}
                                        aria-label={`Seleccionar ${p.nombre_proyecto}`}
                                    />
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
                        {/* La barra ya NO va aquí — ver `barraFlotante` y el
                            prop `fab` de AppLayout. Con la lista de
                            eliminados corta (1 elemento) el `position:
                            sticky` de antes se quedaba pegada al final de la
                            lista en vez de al fondo real de la pantalla,
                            igual que la de Proyectos/Documentos de abajo. */}
                        </>
                    )
                )}

                {/* Clima: resumen climático del municipio (promedios históricos) */}
                {segmento === 'clima' && (
                    <>
                    {cargandoClima ? (
                        <SkeletonList title="Datos climatológicos" rows={4} />
                    ) : clima ? (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>
                                    Datos climatológicos
                                    {clima.municipio ? ` de ${clima.municipio}` : ''}
                                </IonLabel>
                            </IonListHeader>
                            {/* De DÓNDE son estos datos. Sin esta línea, quien no
                                tiene municipio en su perfil leía el nombre del
                                municipio de su parcela como si fuera el suyo. */}
                            <IonItem lines="full">
                                <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                                <IonLabel className="ion-text-wrap">
                                    <IonNote>
                                        {parcelaDelClima
                                            ? `Promedios históricos de donde está tu parcela `
                                              + `${parcelaDelClima.nombre ?? ''}`.trim()
                                              + '. Pon tu municipio en Mi perfil para ver el de tu zona.'
                                            : 'Promedios históricos del municipio de tu perfil. '
                                              + 'Cada propuesta usa el clima de su propia parcela.'}
                                    </IonNote>
                                </IonLabel>
                            </IonItem>
                            <IonGrid>
                                <IonRow>
                                    <DatoProyecto
                                        icon={sunnyOutline} color="warning" label="HSP"
                                        value={clima.hsp} unit="h"
                                        sinDato="Sin datos de irradiación para esta zona"
                                    />
                                    <DatoProyecto
                                        icon={waterOutline} color="primary" label="ET0"
                                        value={clima.et0_mm_dia} unit="mm/día"
                                        sinDato="Sin datos de evapotranspiración para esta zona"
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
                            {/* Una profundidad medida y una interpolada de pozos
                                vecinos valen distinto — mismo criterio que ya usa
                                el resto de la app (`origen_profundidad`,
                                ProyectoDimensionamiento) para no presentar un
                                respaldo como si fuera un dato medido en el sitio. */}
                            {clima.nivel_freatico_m != null && clima.origen_nivel_freatico === 'interpolado' && (
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Este municipio no tiene pozos de CONAGUA con
                                            mediciones propias — el nivel freático es un
                                            estimado interpolado de los pozos más cercanos.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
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
                {segmento === 'reportes' && (
                    cargando ? (
                        <SkeletonList title="Documentos generados" rows={3} />
                    ) : (
                        <>
                        {/* Los PDF que el agricultor se lleva, y sólo eso.
                            Aquí había una rejilla de dos columnas con los
                            proyectos a la izquierda; se mudaron a su propia
                            pestaña porque son cosas distintas: un proyecto es
                            el CÁLCULO y un documento es el ARCHIVO, y de un
                            mismo proyecto puede haber varios (se regenera
                            cuando cambian los precios del catálogo). Juntos
                            obligaban a partir la pantalla y dejaban a los dos
                            estrechos. */}
                            <div>
                            <IonList inset>
                                <IonListHeader>
                                    <IonLabel>Documentos generados</IonLabel>
                                    {!documentosElim && paginaDocumentos.items.length > 0 && (
                                        <IonButton onClick={() => selDocumentos.alternarTodos(paginaDocumentos.items.map((d) => d.id))}>
                                            <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                            {selDocumentos.cantidad === paginaDocumentos.items.length ? 'Ninguno' : 'Todos'}
                                        </IonButton>
                                    )}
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
                                        className="lq-enter"
                                        button
                                        detail={false}
                                        onClick={() => descargarDocumento(d)}
                                        lines={i === documentos.length - 1 ? 'none' : 'full'}
                                    >
                                        <IonCheckbox
                                            slot="start"
                                            checked={selDocumentos.estaMarcado(d.id)}
                                            onIonChange={(e) => { e.stopPropagation(); selDocumentos.alternar(d.id); }}
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={`Seleccionar documento de ${d.proyecto || d.titulo}`}
                                        />
                                        <IonIcon slot="start" icon={documentTextOutline} color="primary" />
                                        <IonLabel className="ion-text-wrap">
                                            <h3>{d.proyecto || d.titulo}{d.zona_numero != null && ` · Zona ${d.zona_numero}`}</h3>
                                            <IonNote>
                                                {relativo(d.created_at)}, {Math.round((d.tamano_bytes || 0) / 1024)} KB
                                                {/* Su proyecto se borró. El
                                                    documento sigue estando y se
                                                    descarga igual —es el mismo
                                                    archivo—, pero ya no se puede
                                                    rehacer. Se dice aquí, junto a
                                                    la fecha, porque es una
                                                    propiedad del documento y no un
                                                    fallo. Ver la migración
                                                    `c9d4a1e70b53`. */}
                                                {d.proyecto_id == null
                                                    && '. Su proyecto ya no existe'}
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
                                            className="mr-accion-icono mr-accion-icono--danger"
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
                                            {paginaDocumentosElim.items.length > 0 && (
                                                <IonButton
                                                    slot="end"
                                                    fill="clear"
                                                    onClick={() => selDocumentosElim.alternarTodos(paginaDocumentosElim.items.map((d) => d.id))}
                                                >
                                                    <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                                    {selDocumentosElim.cantidad === paginaDocumentosElim.items.length ? 'Ninguno' : 'Todos'}
                                                </IonButton>
                                            )}
                                        </IonItemDivider>
                                        {documentosElim.length === 0 && (
                                            <IonItem lines="none">
                                                <IonLabel color="medium">Ninguno. Nada que recuperar.</IonLabel>
                                            </IonItem>
                                        )}
                                        {paginaDocumentosElim.items.map((d, i) => (
                                            <IonItem key={`elim-${d.id}`}
                                                     className="lq-enter"
                                                     lines={i === paginaDocumentosElim.items.length - 1 ? 'none' : 'full'}>
                                                <IonCheckbox
                                                    slot="start"
                                                    checked={selDocumentosElim.estaMarcado(d.id)}
                                                    onIonChange={() => selDocumentosElim.alternar(d.id)}
                                                    aria-label={`Seleccionar documento de ${d.proyecto || d.titulo}`}
                                                />
                                                <IonIcon slot="start" icon={documentTextOutline} color="medium" />
                                                <IonLabel className="ion-text-wrap">
                                                    <h3>{d.proyecto || d.titulo}{d.zona_numero != null && ` · Zona ${d.zona_numero}`}</h3>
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
                            </div>
                        {/* La barra ya NO va aquí: con poco contenido (1
                            proyecto, 1 documento) el `position: sticky` no
                            tiene alto que desbordar y se queda pegada al
                            final de la lista, con un hueco vacío hasta el
                            borde real de la pantalla debajo — reportado con
                            captura, dos veces (min-height:100% en
                            `.pagina-columnas` tampoco lo arregló: el % no
                            resuelve de forma fiable contra un hijo
                            proyectado dentro del shadow DOM de ion-content).
                            Ahora vive en `barraFlotante` (ver más abajo en
                            este archivo) y se pasa por el prop `fab` de
                            AppLayout: Ionic la posiciona con `slot="fixed"`
                            pegada al fondo REAL de `ion-content` sin
                            depender de cuánto mida el contenido — el mismo
                            mecanismo que ya usa el FAB de MiParcelasPage.jsx. */}
                        </>
                    )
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

                {/* ── Y los proyectos EMPEZADOS y sin calcular ────────────
                    Un borrador está tan pendiente como una parcela sin
                    dimensionar: existe, ocupa sitio y no sirve para nada
                    hasta que se calcula. No salía en ninguna parte — había
                    que buscarlo en la lista de proyectos y fijarse en el
                    color de su etiqueta. */}
                {segmento === 'alertas' && puedeAdministrar && !cargando
                    && proyectosBorrador.length > 0 && (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Proyectos en borrador</IonLabel>
                        </IonListHeader>
                        {proyectosBorrador.map((p, i) => (
                            <IonItem
                                key={p.id}
                                lines={i === proyectosBorrador.length - 1 ? 'none' : 'full'}
                            >
                                <IonIcon slot="start" icon={documentTextOutline} color="warning" />
                                <IonLabel className="ion-text-wrap">
                                    <h3>{p.nombre_proyecto}</h3>
                                    <IonNote>
                                        Empezado y sin calcular. Se termina desde
                                        la parcela.
                                    </IonNote>
                                </IonLabel>
                                {/* Al sitio donde se resuelve, que es la
                                    parcela: aquí solo se avisa. */}
                                <IonButton
                                    slot="end"
                                    size="small"
                                    fill="clear"
                                    onClick={() => abrirProyectoPorId(p)}
                                    aria-label={`Abrir ${p.nombre_proyecto}`}
                                >
                                    <IonIcon slot="icon-only" icon={chevronForwardOutline} />
                                </IonButton>
                            </IonItem>
                        ))}
                    </IonList>
                )}
            </PanelDeSegmento>
        </AppLayout>
    );
};

export default MiResumenPage;
