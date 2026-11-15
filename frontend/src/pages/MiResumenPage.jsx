import { useRouter } from '../utils/enrutador';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import KpiCard, { RejillaKpi } from '../components/KpiCard';
import { avisoOk, avisoError, accionVerAvisos } from '../utils/avisos';
import { preguntarPorElPar, fraseDeResultado } from '../utils/confirmarBorradoPar';
import Paginador from '../components/Paginador';
import { punteroFino } from '../utils/puntero';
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
import Filtrado from '../components/Filtrado';
import ListaVacia from '../components/ListaVacia';
import BarraSeleccionMasiva from '../components/BarraSeleccionMasiva';
import { IonIcon, IonToolbar, useIonAlert } from '@ionic/react';
import SpringCheck from '../components/bits/SpringCheck';
import RubberSegment, { EtiquetaSeccion } from '../components/bits/RubberSegment';
import HoldButton from '../components/bits/HoldButton';
import {
    leafOutline, flashOutline, cashOutline, documentTextOutline, sunnyOutline, chevronForwardOutline, waterOutline, rainyOutline, layersOutline, hardwareChipOutline, gridOutline, alertCircleOutline, checkmarkDoneOutline, informationCircleOutline, trashOutline, downloadOutline, refreshOutline, eyeOutline, eyeOffOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../simdes/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import AvatarImg from '../components/ui/AvatarImg';
import { SkeletonKpis, SkeletonFilas, SkeletonReparto, Hueso } from '../components/LoadingSkeletons';
import Cargado from '../components/bits/Cargado';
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
import SplitText from '../components/bits/SplitText';
import FuseButton from '../components/bits/FuseButton';
import StatusMark from '../components/bits/StatusMark';
import Lista, { Fila, CabeceraLista } from '../components/bits/Lista';
import JellyRadio from '../components/bits/JellyRadio';
import Boton from '../components/bits/Boton';
import Pastilla from '../components/bits/Pastilla';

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
// El mismo estado como StatusMark (bits/): borrador = pendiente (aro
// punteado); calculado, aprobado e instalado = hecho (palomita).
const estadoProyectoDbMarca = {
    borrador: 'pending',
    calculado: 'done',
    aprobado: 'done',
    instalado: 'done',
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

/** ¿El sistema pidió menos movimiento? Se consulta en cada uso y no una sola
 *  vez: la preferencia se puede cambiar con la aplicación abierta. */
const prefiereMenosMovimiento = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const MiResumenPage = () => {
    const { esInvitado, perfil, puedeAdministrar } = useAuth();
    const [segmento, setSegmento] = useState('resumen');
    // La misma vía para tocar la pestaña y para deslizar el contenido.
    const cambiarSegmento = (v) => startTransition(() => setSegmento(v));
    // Con ratón, los botones del final de cada fila; en táctil, el gesto de
    // deslizar hace lo mismo y los botones sobraban (ver bits/Lista.jsx).
    const [conRaton] = useState(punteroFino);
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
    // La lista de documentos se pide al entrar a Reportes, aparte de
    // parcelas y proyectos: sin su propia bandera, la pestaña enseñaba
    // "Todavía no hay documentos" mientras la petición seguía en vuelo
    // (reportado: "solo lanza un tal cual no hay datos").
    const [documentosListos, setDocumentosListos] = useState(false);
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
    // El filtro de Reportes: los documentos de UN proyecto, o todos.
    const [proyectoFiltro, setProyectoFiltro] = useState(null);
    const clavePorDoc = (d) => (d.proyecto_id != null ? `p${d.proyecto_id}` : `n${d.proyecto || d.titulo}`);
    const documentosVistos = useMemo(
        () => (proyectoFiltro ? documentos.filter((d) => clavePorDoc(d) === proyectoFiltro) : documentos),
        [documentos, proyectoFiltro],
    );
    const paginaDocumentos = usePaginaLocal(documentosVistos);
    // "Eliminados" y "Alertas" también: son listas de lo mismo con otro
    // filtro, no merecen otra regla.
    const paginaProyectosElim = usePaginaLocal(proyectosElim);
    const paginaDocumentosElim = usePaginaLocal(documentosElim);
    // Los documentos agrupados por proyecto, para el filtro de Reportes: el
    // proyecto con el documento más nuevo primero. Un documento cuyo proyecto
    // ya no existe va a su propio grupo por nombre.
    const gruposDocumentos = useMemo(() => {
        const grupos = new Map();
        for (const d of documentos ?? []) {
            const clave = clavePorDoc(d);
            if (!grupos.has(clave)) grupos.set(clave, { clave, nombre: d.proyecto || d.titulo, docs: [] });
            grupos.get(clave).docs.push(d);
        }
        const porFecha = (a, b) => new Date(b.created_at) - new Date(a.created_at);
        return [...grupos.values()]
            .map((g) => ({ ...g, docs: g.docs.sort(porFecha) }))
            .sort((a, b) => porFecha(a.docs[0], b.docs[0]));
    }, [documentos]);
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
            // Con DESHACER (el gesto de deslizar no tenía forma de volver atrás):
            // restaura lo mismo que se mandó, con o sin su parcela.
            avisoOk(fraseDeResultado({
                verbo: 'a la papelera', cuantas: 1,
                singular: `«${p.nombre_proyecto}»`, plural: 'proyectos',
                pares: r?.parcelas ?? 0,
                parSingular: 'su parcela', parPlural: 'sus parcelas',
            }), {
                texto: 'Deshacer',
                onClick: async () => {
                    try {
                        await restaurarProyecto(p.id, { conParcela: conPar });
                        setProyectosElim((prev) => prev?.filter((x) => x.id !== p.id) ?? prev);
                        cargarProyectos();
                        avisoOk(`«${p.nombre_proyecto}» recuperado.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo deshacer.');
                    }
                },
            });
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
    const router = useRouter();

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
    // El clima vive en Resumen (antes tenía su propia sección; pedido: "mete
    // clima en resumen"). Es la consulta más lenta de la pantalla (sale a un
    // servicio de fuera), así que la sección enseña su esqueleto y las
    // cifras de las parcelas no la esperan.
    useEffect(() => {
        if (esInvitado || !visible || segmento !== 'resumen') return;
        cargarClima(municipioIdClima);
    }, [esInvitado, visible, segmento, municipioIdClima, cargarClima]);
    useEffect(() => {
        if (visible && segmento === 'proyectos' && verEliminadosProyectos) cargarProyectosElim();
    }, [visible, segmento, verEliminadosProyectos]);

    const cargarDocumentos = useCallback(() => {
        listarReportes()
            .then((r) => { setDocumentos(r.reportes || []); setDocumentosListos(true); })
            // Silencioso: la lista de documentos es un añadido de la
            // pantalla. Si falla, el resto de Mi Resumen sigue sirviendo, y
            // un aviso rojo aquí sugeriría que se rompió algo importante.
            .catch(() => { setDocumentos([]); setDocumentosListos(true); });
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

    // Restaurar, sin alerta: el documento vuelve a la lista principal y a
    // contarse como "ya generado" para su proyecto, y el aviso lo dice; se
    // deshace volviendo a eliminarlo. Lo llaman el botón y el gesto de la
    // fila (SwipeRow).
    const restaurarDocumento = useCallback(async (doc) => {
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
    }, [cargarDocumentos, cargarDocumentosElim]);

    // A la papelera sin alerta: el botón es de MECHA (bits/FuseButton): se puede
    // deshacer mientras arde, y esto corre cuando se consume.
    const eliminarDocumento = useCallback(async (doc) => {
        try {
            await eliminarReporte(doc.id);
            cargarDocumentos();
            if (documentosElim) await cargarDocumentosElim();
            // Con DESHACER: también por el gesto, que no tiene la mecha del botón.
            avisoOk('Documento eliminado.', { texto: 'Deshacer', onClick: () => restaurarDocumento(doc) });
        } catch (err) {
            avisoError(err, 'No se pudo eliminar el documento.');
        }
    }, [cargarDocumentos, cargarDocumentosElim, documentosElim, restaurarDocumento]);


    // Sin alerta: el botón es de MANTENER PULSADO (bits/HoldButton), que ya
    // es la confirmación. Se llama cuando el relleno llega al final.
    const borrarDocumentoParaSiempre = useCallback(async (doc) => {
        try {
            await eliminarReportePermanente(doc.id);
            await cargarDocumentosElim();
            avisoOk('Documento borrado definitivamente.');
        } catch (err) {
            avisoError(err, 'No se pudo borrar el documento.');
        }
    }, [cargarDocumentosElim]);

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

    // Mantener pulsado = confirmado (ver `borrarDocumentoParaSiempre`).
    const eliminarDocumentosPermanenteMasivo = async () => {
        const ids = [...selDocumentosElim.seleccion];
        try {
            const resultado = await eliminarReportesPermanenteVarios(ids);
            await cargarDocumentosElim();
            selDocumentosElim.limpiar();
            avisarResultadoMasivo(resultado, 'eliminados permanentemente');
        } catch (err) {
            avisoError(err, 'No se pudo borrar.');
        }
    };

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
    // para el reparto de "Mis proyectos" — mismo vocabulario que Mis Parcelas.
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
        // "Alertas" ya no es pestaña: sus pendientes van dentro de Resumen,
        // que es donde se mira qué hay que hacer (pedido por el usuario). La
        // insignia pasa a Resumen.
        { value: 'reportes', label: 'Reportes', icon: documentTextOutline },
    ];
    if (puedeAdministrar && totalAlertas) SEGMENTOS[0].insignia = totalAlertas;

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
                        etiqueta: `Mantén para borrar (${selDocumentosElim.cantidad})`,
                        icono: trashOutline,
                        mantener: true,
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
            <AppLayout pageHead={false} title="Mi Resumen">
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
            {/* El saludo, a ras del borde como la hoja de datos de abajo:
                foto, "Hola, …" que entra palabra por palabra (SplitText),
                su municipio y el rol. */}
            <section className="mr-saludo lq-enter col-completa" aria-label="Tu cuenta">
                <span className="mr-saludo__foto">
                    <AvatarImg alt="" src={perfil?.avatar_url} cargando={cargando} perfil={perfil} invitado={esInvitado} />
                </span>
                <div className="mr-saludo__texto">
                    {cargando ? (
                        <span className="esqueleto__textos">
                            <Hueso ancho="40%" alto={20} />
                            <Hueso ancho="55%" alto={14} />
                        </span>
                    ) : (
                        <>
                            <h2 className="mr-saludo__hola"><SplitText text={`Hola, ${(perfil?.nombre || 'agricultor').split(' ')[0]}`} /></h2>
                            <span className="mr-saludo__lugar">{perfil?.municipio ?? 'Sin municipio registrado'}</span>
                        </>
                    )}
                </div>
                {!cargando && mostrarRol && (
                    <Pastilla className={`chip-tint chip-tint--${rol.tono}`}>{rol.label}</Pastilla>
                )}
            </section>

            {/* Toolbar de segmentos: divide las vistas de Mi Resumen */}
            <IonToolbar className="toolbar-pestanas">
                {/* RubberSegment (bits/, de React Bits): el indicador se
                    estira de una sección a otra y se puede arrastrar. Igual en
                    iOS y Android (pedido: "mejor usa Rubber Segment").

                    `startTransition`: cambiar de pestaña REMONTA el contenido
                    entero (PanelDeSegmento, `key={valor}`), y ese remonte
                    compite por el hilo principal con la animación del
                    indicador. Ver el porqué largo en AdminResumenPage.jsx. */}
                <RubberSegment
                    pestanas
                    ancho
                    aria-label="Secciones de Mi Resumen"
                    value={segmento}
                    onChange={cambiarSegmento}
                    items={SEGMENTOS.map((s) => ({
                        value: s.value,
                        label: <EtiquetaSeccion texto={s.label} insignia={s.insignia ?? 0} />,
                        ariaLabel: (s.insignia ?? 0) > 0 ? `${s.label}, ${s.insignia} pendientes` : undefined,
                        icon: <IonIcon icon={s.icon} aria-hidden="true" />,
                    }))}
                />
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
            <PanelDeSegmento valor={segmento} orden={ordenSegmentos} onCambiar={cambiarSegmento}>
                {segmento === 'resumen' && (
                    cargando ? (
                        // La MISMA silueta que llega: la hoja de cifras, y
                        // debajo Pendientes y Mis proyectos (la barra de
                        // reparto) lado a lado en `.mr-bloques`, con su
                        // margen. Antes era una sección genérica de
                        // renglones pegada a la hoja (reportado: "el
                        // skeleton de mis proyectos no tiene margen y ya no
                        // representa el Mi Resumen actual").
                        <>
                            <SkeletonKpis count={4} />
                            <div className="mr-bloques">
                                {puedeAdministrar && <SkeletonFilas titulo={110} filas={3} />}
                                <SkeletonReparto />
                            </div>
                        </>
                    ) : (
                        <>
                            {/* Spotlight Cards con Glass Icons en una hoja a ras del borde
                                (KpiCard.jsx); las cifras cuentan hasta su valor. */}
                            <RejillaKpi etiqueta="Resumen de tus parcelas">
                                <KpiCard icon={leafOutline} color="success" valor={totalParcelas} label="Parcelas" />
                                <KpiCard icon={leafOutline} color="primary" valor={superficieHa} decimales={1} unit="ha" label="Superficie total" />
                                <KpiCard icon={flashOutline} color="warning" valor={potenciaTotal} decimales={1} unit="kWp" label="Potencia propuesta" />
                                <KpiCard icon={cashOutline} color="success" valor={inversionTotal / 1000} decimales={0} prefijo="$" sufijo="k" unit="MXN" label="Inversión estimada" />
                            </RejillaKpi>

                            {/* ── Pendientes (antes la pestaña "Alertas") ──────
                                Lo que existe y todavía no sirve: parcelas sin
                                dimensionar y proyectos en borrador. Aquí, en el
                                Resumen, que es donde se mira qué hay que hacer.
                                Cada fila lleva a donde se resuelve. */}
                            {/* Pendientes y Mis proyectos, lado a lado en cuanto
                                caben (rejilla intrínseca, MiResumenPage.css). */}
                            <div className="mr-bloques">
                            {puedeAdministrar && totalAlertas > 0 && (
                                <section className="mr-pendientes" aria-labelledby="mr-pendientes-titulo">
                                    <CabeceraLista id="mr-pendientes-titulo" titulo="Pendientes" cuenta={totalAlertas} />
                                    <Lista etiqueta="Pendientes">
                                        {parcelasSinDimensionar.map((p) => (
                                            <Fila
                                                key={`p${p.id}`}
                                                icono={alertCircleOutline}
                                                color="warning"
                                                titulo={p.nombre}
                                                detalle="Falta calcular el sistema de riego"
                                                etiqueta={`Abrir ${p.nombre}`}
                                                onClick={() => abrirProyecto(p)}
                                                fin={<IonIcon icon={chevronForwardOutline} className="mr-fila-flecha" aria-hidden="true" />}
                                            />
                                        ))}
                                        {proyectosBorrador.map((p) => (
                                            <Fila
                                                key={`b${p.id}`}
                                                icono={documentTextOutline}
                                                color="warning"
                                                titulo={p.nombre_proyecto}
                                                detalle="Empezado y sin calcular. Se termina desde la parcela."
                                                etiqueta={`Abrir ${p.nombre_proyecto}`}
                                                onClick={() => abrirProyectoPorId(p)}
                                                fin={<StatusMark status="pending" size={18} />}
                                            />
                                        ))}
                                    </Lista>
                                </section>
                            )}

                            {totalParcelas === 0 ? (
                                <ListaVacia
                                    icono={leafOutline}
                                    detalle="Traza una con el «+» del Dock para ver tu resumen aquí."
                                >
                                    Todavía no tienes parcelas.
                                </ListaVacia>
                            ) : (
                                <section aria-label="Mis proyectos">
                                    <CabeceraLista titulo="Mis proyectos" cuenta={totalParcelas} />
                                    {/* Partes de un total: UNA barra apilada (cada
                                        estado, su tramo) y la leyenda con la cifra.
                                        Antes eran medidores de agua (SloshGauge), uno
                                        por estado: con uno o dos proyectos se veían
                                        como tanques sueltos sin nada que comparar
                                        (reportado: "se ve simplemente mal"). */}
                                    <div className="mr-reparto">
                                        <div
                                            className="mr-reparto__barra"
                                            role="img"
                                            aria-label={porEstado.map((e) => `${e.estado}: ${e.cantidad}`).join(', ')}
                                        >
                                            {porEstado.map((e) => (
                                                <span
                                                    key={e.estado}
                                                    className="mr-reparto__tramo"
                                                    title={`${e.estado}: ${e.cantidad} de ${totalParcelas}`}
                                                    style={{
                                                        flexGrow: e.cantidad,
                                                        background: `var(--ion-color-${estadoProyectoColor[e.estado] ?? 'medium'})`,
                                                    }}
                                                />
                                            ))}
                                        </div>
                                        <ul className="mr-reparto__leyenda">
                                            {porEstado.map((e) => (
                                                <li key={e.estado} className="mr-reparto__dato">
                                                    <span
                                                        className="mr-reparto__muestra"
                                                        style={{ background: `var(--ion-color-${estadoProyectoColor[e.estado] ?? 'medium'})` }}
                                                        aria-hidden="true"
                                                    />
                                                    <span className="mr-reparto__estado">{e.estado}</span>
                                                    <span className="mr-reparto__cifra mono">{e.cantidad}</span>
                                                    <span className="mr-reparto__parte mono">
                                                        {Math.round((e.cantidad / totalParcelas) * 100)} %
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </section>
                            )}
                            </div>

                            {/* El clima de tu zona, en el mismo Resumen. */}
                            <section className="mr-clima" aria-label="Clima">
                        {cargandoClima ? (
                            // La hoja de cifras del clima, como la que llega.
                            <>
                                <div className="lista-cabecera"><Hueso ancho={150} alto={13} /></div>
                                <SkeletonKpis count={4} />
                            </>
                        ) : clima ? (
                            <>
                                <CabeceraLista titulo={`Clima${clima.municipio ? ` de ${clima.municipio}` : ''}`} />
                                {/* De DÓNDE son estos datos: quien no tiene municipio
                                    en su perfil leía el de su parcela como si fuera el
                                    suyo. */}
                                <p className="mr-nota">
                                    <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                                    <span>
                                        {parcelaDelClima
                                            ? `Promedios históricos de donde está tu parcela ${parcelaDelClima.nombre ?? ''}`.trim()
                                              + '. Pon tu municipio en Mi perfil para ver el de tu zona.'
                                            : 'Promedios históricos del municipio de tu perfil. Cada propuesta usa el clima de su propia parcela.'}
                                    </span>
                                </p>
                                <RejillaKpi etiqueta="Datos climatológicos">
                                    <KpiCard icon={sunnyOutline} color="warning" label="Horas solares pico" valor={clima.hsp} decimales={1} unit="h"
                                        sinDato="Sin datos de irradiación para esta zona" />
                                    <KpiCard icon={waterOutline} color="primary" label="Evapotranspiración" valor={clima.et0_mm_dia} decimales={1} unit="mm/día"
                                        sinDato="Sin datos de evapotranspiración para esta zona" />
                                    <KpiCard icon={rainyOutline} color="primary" label="Precipitación" valor={clima.precipitacion_mm} decimales={0} unit="mm/mes"
                                        sinDato="Sin datos de precipitación para tu municipio" />
                                    <KpiCard icon={layersOutline} color="medium" label="Nivel freático" valor={clima.nivel_freatico_m} decimales={1} unit="m"
                                        sinDato="Sin pozos con mediciones registradas cerca de tu municipio" />
                                </RejillaKpi>
                                {/* Una profundidad medida y una interpolada valen
                                    distinto (`origen_profundidad`): no se presenta un
                                    respaldo como dato medido. */}
                                {clima.nivel_freatico_m != null && clima.origen_nivel_freatico === 'interpolado' && (
                                    <p className="mr-nota">
                                        <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                                        <span>
                                            Este municipio no tiene pozos de CONAGUA con mediciones propias: el nivel
                                            freático es un estimado interpolado de los pozos más cercanos.
                                        </span>
                                    </p>
                                )}
                            </>
                        ) : (
                            <>
                                <CabeceraLista titulo="Clima" />
                                <ListaVacia
                                    icono={sunnyOutline}
                                    detalle="Agrégalo en Mi perfil o traza una parcela con municipio."
                                    accion={{ texto: 'Elegir municipio', icono: chevronForwardOutline, onClick: () => router.push('/perfil', 'forward') }}
                                >
                                    Falta un municipio para saber tu clima.
                                </ListaVacia>
                            </>
                        )}
                            </section>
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
                            {/* Mientras carga, la silueta de lo que llega (la
                                fila del proyecto y sus cifras en tarjetas), no
                                un hueco en blanco. */}
                            {cargando ? (
                                <>
                                    <SkeletonFilas titulo={190} filas={1} />
                                    <SkeletonKpis count={6} tarjetas />
                                </>
                            ) : ultimoProyecto ? (
                                <>
                                    <CabeceraLista titulo="Último proyecto calculado">
                                        <StatusMark
                                            status={estadoProyectoDbMarca[ultimoProyecto.estado_proyecto] ?? 'pending'}
                                            label={estadoProyectoDbLabel[ultimoProyecto.estado_proyecto] ?? ultimoProyecto.estado_proyecto}
                                            size={18}
                                            fontSize={13}
                                        />
                                    </CabeceraLista>
                                    {/* AL proyecto, no solo hablar de él: la fila lleva
                                        a su dimensionamiento completo, en Mis Parcelas. */}
                                    <Lista etiqueta="Último proyecto">
                                        <Fila
                                            icono={leafOutline}
                                            color="success"
                                            titulo={ultimoProyecto.nombre_proyecto}
                                            detalle={parcelaDelUltimo
                                                ? (parcelaDelUltimo.municipio
                                                    ? `${parcelaDelUltimo.cultivo} en ${parcelaDelUltimo.municipio}`
                                                    : parcelaDelUltimo.cultivo)
                                                : 'Parcela'}
                                            etiqueta={`Ver el dimensionamiento de ${ultimoProyecto.nombre_proyecto}`}
                                            onClick={parcelaDelUltimo ? () => abrirProyecto(parcelaDelUltimo) : undefined}
                                            fin={parcelaDelUltimo && <IonIcon icon={chevronForwardOutline} className="mr-fila-flecha" aria-hidden="true" />}
                                        />
                                    </Lista>
                                    {/* Sus cifras, como tarjetas sueltas con su
                                        margen (la hoja a ras del borde es para la
                                        cabecera de la página, no para el medio del
                                        contenido — pedido). "Cumplen" y no "elegido": el sistema
                                        ya no elige equipo (backend/app/calculos/selector.py). */}
                                    <RejillaKpi etiqueta="Cifras del último proyecto" tarjetas>
                                        <KpiCard icon={waterOutline} color="primary" label="Déficit hídrico" valor={vistaUltimo?.deficit_m3_dia} decimales={1} unit="m³/día"
                                            sinDato="No se pudo calcular el déficit hídrico de este proyecto" />
                                        <KpiCard icon={layersOutline} color="medium" label="CDT" valor={vistaUltimo?.cdt_m} decimales={1} unit="m"
                                            sinDato="No se pudo calcular la carga dinámica total" />
                                        <KpiCard icon={flashOutline} color="warning" label="Potencia FV" valor={vistaUltimo?.potencia_fv_kwp} decimales={2} unit="kWp"
                                            sinDato="No se pudo calcular la potencia fotovoltaica" />
                                        <KpiCard icon={gridOutline} color="primary" label="Paneles que cumplen" valor={ultimoProyecto.cumplen_n?.paneles}
                                            sinDato="Ningún panel del catálogo calza con esta potencia" />
                                        <KpiCard icon={hardwareChipOutline} color="medium" label="Bombas que cumplen" valor={ultimoProyecto.cumplen_n?.bombas}
                                            sinDato="Ninguna bomba del catálogo calza con este proyecto" />
                                        <KpiCard icon={cashOutline} color="success" label="Costo estimado" valor={vistaUltimo?.costo_total_mxn} prefijo="$" decimales={0} unit="aprox."
                                            sinDato="No hay equipo en el catálogo que cumpla, así que no hay costo que estimar" />
                                    </RejillaKpi>
                                </>
                            ) : (
                                <>
                                    <CabeceraLista titulo="Último proyecto calculado" />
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
                                </>
                            )}
                        </div>

                        <div>
                            {/* La lista ENTERA de proyectos (vivía en Reportes con
                                los documentos: un proyecto es el CÁLCULO; un
                                documento, el ARCHIVO, y de un proyecto hay varios). */}
                            <Cargado cargando={cargando} esqueleto={<SkeletonFilas titulo={170} filas={4} accion />}>
<>
                                    <CabeceraLista titulo="Proyectos calculados" cuenta={proyectos.length || null}>
                                        {paginaProyectos.items.length > 0 && (
                                            <Boton variante="claro" tam="sm" icono={checkmarkDoneOutline}
                                                onClick={() => selProyectos.alternarTodos(paginaProyectos.items.map((p) => p.id))}>
                                                {selProyectos.cantidad === paginaProyectos.items.length ? 'Ninguno' : 'Todos'}
                                            </Boton>
                                        )}
                                        <Boton variante="claro" tam="sm" icono={eyeOffOutline} onClick={() => setVerEliminadosProyectos(true)}>
                                            Eliminados
                                        </Boton>
                                    </CabeceraLista>
                                    {/* La fila entera lleva al dimensionamiento. Sin
                                        gestos de deslizar: eliminar un proyecto pregunta
                                        qué hacer con su parcela (el par), y un gesto que
                                        pliega la fila antes de preguntar mentiría. */}
                                    <Lista
                                        key={`proy-${paginaProyectos.meta.pagina}`}
                                        etiqueta="Proyectos calculados"
                                        vacia={<ListaVacia icono={documentTextOutline}>Aún no tienes proyectos calculados.</ListaVacia>}
                                    >
                                        {paginaProyectos.items.map((p) => (
                                            <div
                                                key={p.id}
                                                className={String(p.id) === String(proyectoSenalado) ? 'mr-senalado' : undefined}
                                                ref={(el) => {
                                                    if (el && String(p.id) === String(proyectoSenalado)) {
                                                        el.scrollIntoView({ block: 'center', behavior: prefiereMenosMovimiento() ? 'auto' : 'smooth' });
                                                    }
                                                }}
                                            >
                                                <Fila
                                                    icono={documentTextOutline}
                                                    color={estadoProyectoDbColor[p.estado_proyecto] ?? 'medium'}
                                                    titulo={p.nombre_proyecto}
                                                    detalle={relativo(p.created_at)}
                                                    etiqueta={`Ver el dimensionamiento de ${p.nombre_proyecto}`}
                                                    onClick={() => abrirProyectoPorId(p)}
                                                    // En pantalla táctil, deslizar: como en
                                                    // Documentos (coherencia pedida). Con ratón,
                                                    // los botones del final.
                                                    acciones={[
                                                        { id: 'papelera', label: 'A la papelera', icon: trashOutline, color: 'danger', onSelect: () => eliminarProyectoAccion(p) },
                                                        { id: 'documento', label: 'Documento', icon: downloadOutline, color: 'primary', onSelect: () => generarDocumento(p) },
                                                    ]}
                                                    inicio={(
                                                        <SpringCheck
                                                            checked={selProyectos.estaMarcado(p.id)}
                                                            onIonChange={() => selProyectos.alternar(p.id)}
                                                            aria-label={`Seleccionar ${p.nombre_proyecto}`}
                                                        />
                                                    )}
                                                    fin={(
                                                        <>
                                                            <StatusMark
                                                                status={estadoProyectoDbMarca[p.estado_proyecto] ?? 'pending'}
                                                                label={estadoProyectoDbLabel[p.estado_proyecto] ?? p.estado_proyecto}
                                                                size={16}
                                                                fontSize={12}
                                                            />
                                                            {/* Proyecto huérfano: su parcela está en la
                                                                papelera. Lo dice y da la salida
                                                                (`arreglarHuerfano`). */}
                                                            {p.parcela_en_papelera && (
                                                                <Pastilla
                                                                    color="warning"
                                                                    onClick={() => arreglarHuerfano(p)}
                                                                    title={`La parcela de ${p.nombre_proyecto} está en la papelera`}
                                                                    aria-label={`Sin terreno: la parcela de ${p.nombre_proyecto} está en la papelera`}
                                                                >
                                                                    <IonIcon icon={alertCircleOutline} />
                                                                    Sin terreno
                                                                </Pastilla>
                                                            )}
                                                            {/* Desactivado mientras se genera: dos toques
                                                                seguidos encolaban dos PDF iguales. */}
                                                            <Boton
                                                                variante="claro"
                                                                tam="sm"
                                                                icono={downloadOutline}
                                                                cargando={generando === p.id}
                                                                onClick={() => generarDocumento(p)}
                                                                aria-label={generando === p.id
                                                                    ? `Generando el documento de ${p.nombre_proyecto}`
                                                                    : `Generar documento de ${p.nombre_proyecto}`}
                                                            />
                                                            {/* Solo con ratón: en táctil, "A la papelera" va al deslizar. */}
                                                            {conRaton && (
                                                                <Boton
                                                                    variante="claro"
                                                                    tam="sm"
                                                                    className="boton--tinta-peligro"
                                                                    icono={trashOutline}
                                                                    onClick={() => eliminarProyectoAccion(p)}
                                                                    aria-label={`Eliminar ${p.nombre_proyecto}`}
                                                                />
                                                            )}
                                                        </>
                                                    )}
                                                />
                                            </div>
                                        ))}
                                    </Lista>
                                    <Paginador
                                        meta={paginaProyectos.meta}
                                        onPagina={paginaProyectos.irAPagina}
                                        etiqueta="proyectos"
                                    />
                                </>
</Cargado>
                        </div>
                    </div>
                )}

                {segmento === 'proyectos' && verEliminadosProyectos && (
                    cargandoProyectosElim ? (
                        <SkeletonFilas titulo={170} filas={2} />
                    ) : (
                        <>
                            <CabeceraLista titulo="Proyectos eliminados" cuenta={proyectosElim.length}>
                                {paginaProyectosElim.items.length > 0 && (
                                    <Boton variante="claro" tam="sm" icono={checkmarkDoneOutline}
                                        onClick={() => selProyectosElim.alternarTodos(paginaProyectosElim.items.map((p) => p.id))}>
                                        {selProyectosElim.cantidad === paginaProyectosElim.items.length ? 'Ninguno' : 'Todos'}
                                    </Boton>
                                )}
                                <Boton variante="claro" tam="sm" icono={eyeOutline} onClick={() => setVerEliminadosProyectos(false)}>
                                    Ver proyectos
                                </Boton>
                            </CabeceraLista>
                            {/* Restaurar y borrar para siempre preguntan por su
                                parcela (el par): botones, no gestos. */}
                            <Lista
                                key={`proy-elim-${paginaProyectosElim.meta.pagina}`}
                                etiqueta="Proyectos eliminados"
                                vacia={<ListaVacia icono={trashOutline}>No hay proyectos eliminados.</ListaVacia>}
                            >
                                {paginaProyectosElim.items.map((p) => (
                                    <Fila
                                        key={p.id}
                                        icono={documentTextOutline}
                                        color="medium"
                                        titulo={p.nombre_proyecto}
                                        detalle={relativo(p.created_at)}
                                        // Deslizar RESTAURA; borrar para siempre
                                        // nunca va en un gesto (botón del final).
                                        acciones={[
                                            { id: 'restaurar', label: 'Restaurar', icon: refreshOutline, color: 'success', onSelect: () => restaurarProyectoAccion(p) },
                                        ]}
                                        inicio={(
                                            <SpringCheck
                                                checked={selProyectosElim.estaMarcado(p.id)}
                                                onIonChange={() => selProyectosElim.alternar(p.id)}
                                                aria-label={`Seleccionar ${p.nombre_proyecto}`}
                                            />
                                        )}
                                        fin={(
                                            <>
                                                <Boton variante="secundario" tam="sm" icono={refreshOutline} onClick={() => restaurarProyectoAccion(p)}>
                                                    Restaurar
                                                </Boton>
                                                <Boton variante="peligro" tam="sm" icono={trashOutline} onClick={() => eliminarProyectoPermanenteAccion(p)}>
                                                    Eliminar
                                                </Boton>
                                            </>
                                        )}
                                    />
                                ))}
                            </Lista>
                            <Paginador
                                meta={paginaProyectosElim.meta}
                                onPagina={paginaProyectosElim.irAPagina}
                                etiqueta="proyectos eliminados"
                            />
                        </>
                    )
                )}

                {/* Reportes: los proyectos calculados, con trazabilidad de fecha/estado
                    — y su propia vista de "Eliminados" (soft delete). */}
                {segmento === 'reportes' && (
                    cargando || !documentosListos ? (
                        <SkeletonFilas titulo={190} filas={4} accion />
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
                            {/* Por proyecto: pastillas (bits/JellyRadio) que se
                                deslizan de lado si no caben, cada una con su
                                cuenta. Antes eran carpetas (FolderFloat); no
                                convencieron — una carpeta por proyecto ocupaba
                                media pantalla antes de llegar a los documentos. */}
                            {gruposDocumentos.length > 1 && (
                                <div className="filtro-pildoras">
                                <JellyRadio
                                    etiqueta="Documentos de qué proyecto"
                                    value={proyectoFiltro ?? ''}
                                    onChange={(v) => setProyectoFiltro(v || null)}
                                    items={[
                                        { value: '', label: 'Todos', cuenta: documentos.length },
                                        ...gruposDocumentos.map((g) => ({ value: g.clave, label: g.nombre, cuenta: g.docs.length })),
                                    ]}
                                />
                                </div>
                            )}
                            <Filtrado clave={proyectoFiltro ?? ''} orden={['', ...gruposDocumentos.map((g) => g.clave)]}>
                            <CabeceraLista titulo="Documentos generados" cuenta={documentosVistos.length || null}>
                                <Boton
                                    variante={documentosElim ? 'secundario' : 'claro'}
                                    tam="sm"
                                    icono={trashOutline}
                                    onClick={() => (documentosElim ? setDocumentosElim(null) : cargarDocumentosElim())}
                                    aria-pressed={Boolean(documentosElim)}
                                >
                                    Papelera
                                </Boton>
                                {!documentosElim && paginaDocumentos.items.length > 0 && (
                                    <Boton
                                        variante="claro"
                                        tam="sm"
                                        icono={checkmarkDoneOutline}
                                        onClick={() => selDocumentos.alternarTodos(paginaDocumentos.items.map((d) => d.id))}
                                    >
                                        {selDocumentos.cantidad === paginaDocumentos.items.length ? 'Ninguno' : 'Todos'}
                                    </Boton>
                                )}
                            </CabeceraLista>
                            {/* Cada documento es una fila (bits/Lista): tocarla lo
                                DESCARGA; deslizarla descubre "A la papelera" (y,
                                deslizada del todo, la hace) y "Descargar". La
                                mecha (FuseButton) sigue a la vista para quien no
                                sepa del gesto. Si su proyecto se borró, el
                                documento sigue y se descarga igual, pero ya no se
                                puede rehacer: se dice junto a la fecha (migración
                                `c9d4a1e70b53`). */}
                            <Lista
                                key={`docs-${paginaDocumentos.meta.pagina}-${proyectoFiltro ?? ''}`}
                                etiqueta="Documentos generados"
                                vacia={(
                                    <ListaVacia icono={documentTextOutline} detalle="Usa el botón de descarga en un proyecto calculado para crear su propuesta en PDF.">
                                        Todavía no has generado ninguno.
                                    </ListaVacia>
                                )}
                            >
                                {paginaDocumentos.items.map((d) => (
                                    <Fila
                                        key={d.id}
                                        icono={documentTextOutline}
                                        titulo={`${d.proyecto || d.titulo}${d.zona_numero != null ? `, zona ${d.zona_numero}` : ''}`}
                                        detalle={`${relativo(d.created_at)}, ${Math.round((d.tamano_bytes || 0) / 1024)} KB${d.proyecto_id == null ? '. Su proyecto ya no existe' : ''}`}
                                        etiqueta={`Descargar ${d.proyecto || d.titulo}`}
                                        onClick={() => descargarDocumento(d)}
                                        inicio={(
                                            <SpringCheck
                                                checked={selDocumentos.estaMarcado(d.id)}
                                                onIonChange={() => selDocumentos.alternar(d.id)}
                                                aria-label={`Seleccionar documento de ${d.proyecto || d.titulo}`}
                                            />
                                        )}
                                        // Solo con ratón: en táctil, "A la papelera" va al deslizar.
                                        fin={conRaton ? <FuseButton soloIcono size="sm" aria-label={`Eliminar documento de ${d.proyecto || d.titulo}`} onCommit={() => eliminarDocumento(d)} /> : null}
                                        acciones={[
                                            { id: 'papelera', label: 'A la papelera', icon: trashOutline, color: 'danger', onSelect: () => eliminarDocumento(d) },
                                            { id: 'descargar', label: 'Descargar', icon: downloadOutline, color: 'primary', onSelect: () => descargarDocumento(d) },
                                        ]}
                                    />
                                ))}
                            </Lista>
                            <Paginador
                                meta={paginaDocumentos.meta}
                                onPagina={paginaDocumentos.irAPagina}
                                etiqueta="documentos"
                            />
                            {documentosElim && (
                                <>
                                    <CabeceraLista titulo="Papelera" cuenta={documentosElim.length}>
                                        {paginaDocumentosElim.items.length > 0 && (
                                            <Boton
                                                variante="claro"
                                                tam="sm"
                                                icono={checkmarkDoneOutline}
                                                onClick={() => selDocumentosElim.alternarTodos(paginaDocumentosElim.items.map((d) => d.id))}
                                            >
                                                {selDocumentosElim.cantidad === paginaDocumentosElim.items.length ? 'Ninguno' : 'Todos'}
                                            </Boton>
                                        )}
                                        <Boton variante="claro" tam="sm" icono={eyeOffOutline} onClick={() => setDocumentosElim(null)}>Ocultar</Boton>
                                    </CabeceraLista>
                                    {/* Deslizar la fila la RESTAURA; borrarla para siempre
                                        es mantener pulsado (HoldButton), nunca un gesto
                                        que se escape. */}
                                    <Lista
                                        key={`elim-${paginaDocumentosElim.meta.pagina}`}
                                        etiqueta="Documentos eliminados"
                                        vacia={<ListaVacia icono={trashOutline}>Nada en la papelera.</ListaVacia>}
                                    >
                                        {paginaDocumentosElim.items.map((d) => (
                                            <Fila
                                                key={`elim-${d.id}`}
                                                icono={documentTextOutline}
                                                color="medium"
                                                titulo={`${d.proyecto || d.titulo}${d.zona_numero != null ? `, zona ${d.zona_numero}` : ''}`}
                                                detalle={relativo(d.created_at)}
                                                inicio={(
                                                    <SpringCheck
                                                        checked={selDocumentosElim.estaMarcado(d.id)}
                                                        onIonChange={() => selDocumentosElim.alternar(d.id)}
                                                        aria-label={`Seleccionar documento de ${d.proyecto || d.titulo}`}
                                                    />
                                                )}
                                                fin={(
                                                    <>
                                                        <Boton variante="secundario" tam="sm" icono={refreshOutline} onClick={() => restaurarDocumento(d)}>
                                                            Restaurar
                                                        </Boton>
                                                        <HoldButton
                                                            soloIcono
                                                            size="sm"
                                                            icon={<IonIcon icon={trashOutline} aria-hidden="true" />}
                                                            aria-label={`Mantén pulsado para borrar para siempre ${d.proyecto || d.titulo}`}
                                                            onHold={() => borrarDocumentoParaSiempre(d)}
                                                        />
                                                    </>
                                                )}
                                                acciones={[
                                                    { id: 'restaurar', label: 'Restaurar', icon: refreshOutline, color: 'success', onSelect: () => restaurarDocumento(d) },
                                                ]}
                                            />
                                        ))}
                                    </Lista>
                                    <Paginador
                                        meta={paginaDocumentosElim.meta}
                                        onPagina={paginaDocumentosElim.irAPagina}
                                        etiqueta="documentos eliminados"
                                    />
                                </>
                            )}
                            </Filtrado>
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

            </PanelDeSegmento>
        </AppLayout>
    );
};

export default MiResumenPage;
