import { Fragment, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ListaVacia from '../components/ListaVacia';
import { kpiColStyle, kpiGridStyle } from '../utils/rejillaKpis';
import './AdminResumenPage.css';
import { AMBITOS, leerAccion, TONO_CHIP } from './data/auditoria.data';
import { obtenerAuditoria } from '../utils/panelDatos';
import { avisoOk, avisoError } from '../utils/avisos';
import {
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
    IonChip,
    IonItem,
    IonBadge,
    IonButton,
    IonButtons,
    IonCheckbox,
    useIonActionSheet,
    IonToolbar,
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
    useIonAlert,
    useIonViewWillEnter,
} from '@ionic/react';
import {
    peopleOutline,
    leafOutline,
    documentTextOutline,
    flashOutline,
    cashOutline,
    sunnyOutline,
    waterOutline,
    hardwareChipOutline,
    gridOutline,
    buildOutline,
    timeOutline,
    ellipsisHorizontal,
    ellipsisVertical,
    personAddOutline,
    statsChartOutline,
    cubeOutline,
    gitMergeOutline,
    optionsOutline,
    addOutline,
    trashOutline,
    refreshOutline,
    eyeOutline,
    eyeOffOutline,
    storefrontOutline,
    checkmarkDoneOutline,
    searchOutline,
    closeOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import BarraSeleccionMasiva from '../components/BarraSeleccionMasiva';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import { SkeletonKpis, SkeletonList } from '../components/LoadingSkeletons';
import { apiFetch } from '../utils/apiCliente';
import { useEstadisticasPanel } from '../utils/panelDatos';
import { usePantallaVisible } from '../utils/cargaPerezosa';
import useSeleccionMasiva from '../hooks/useSeleccionMasiva';
import { avisarResultadoMasivo } from '../utils/accionMasiva';
import { BarrasCategoria, Dona, Tendencia, Dispersion, EsqueletoGrafica } from '../components/graficas/Graficas';
import { ROLES, ROLES_ASIGNABLES } from './data/perfil.data';
import EditarUsuarioPanel from '../components/EditarUsuarioPanel';
import NuevoUsuarioPanel from '../components/NuevoUsuarioPanel';
import { RECURSOS_CATALOGO, recursosDe, primerRecursoDe } from './data/catalogoCampos.data';
import { retrasoEntrada } from '../utils/entradaEscalonada';
import PanelDeSegmento from '../components/PanelDeSegmento';
import CatalogoItemPanel from '../components/CatalogoItemPanel';
import CandidatosPanel from '../components/CandidatosPanel';
import { consumirSeccionAdmin, onSeccionAdmin, onCandidatosCambiados } from '../utils/busquedasEnCurso';
import Paginador from '../components/Paginador';
import { usePaginaLocal } from '../utils/paginarLocal';
import EnlacesProducto from '../components/EnlacesProducto';
import FilaDesplegable from '../components/FilaDesplegable';
import EstadoBusquedaTiendas from '../components/EstadoBusquedaTiendas';
import LqBtn from '../components/ui/LqBtn';
import useBusquedaTiendas from '../hooks/useBusquedaTiendas';
import {
    listarCatalogo,
    listarCandidatos,
    crearItemCatalogo,
    actualizarItemCatalogo,
    eliminarItemCatalogo,
    eliminarVariosCatalogo,
    restaurarItemCatalogo,
    restaurarVariosCatalogo,
    eliminarItemCatalogoPermanente,
    eliminarVariosCatalogoPermanente,
    tieneCicloDeBaja,
    sePuedeDesactivar,
    sePuedeCrear,
    buscarMasTiendasProducto,
    buscarCandidatosDeCategoria,
} from '../utils/catalogoAdmin';

// Un icono POR RECURSO. Faltaban dos —`tuberias` y `parametros`—, y un
// `<IonIcon icon={undefined}>` no falla ni avisa: deja un hueco donde
// tendría que haber un icono, que es lo que se veía en las pestañas del
// catálogo.
const ICONO_RECURSO_CATALOGO = {
    bombas: hardwareChipOutline,
    paneles: gridOutline,
    controladores: buildOutline,
    // La conducción: es por donde va el agua, no un equipo que se enciende.
    tuberias: gitMergeOutline,
    // Los catálogos AGRONÓMICOS: no son equipo, son los parámetros del
    // cálculo (Kc, aprovechamiento, presión). De ahí la hoja y la gota.
    cultivos: leafOutline,
    'metodos-riego': waterOutline,
    // Las constantes del cálculo.
    parametros: optionsOutline,
};

/** El icono de un recurso, con uno de reserva.
 *
 *  Que un recurso nuevo salga sin icono es un despiste normal —se añade en un
 *  archivo y el icono está en otro—, y el resultado era un hueco mudo. Con
 *  reserva, lo peor que pasa es un icono genérico. */
const iconoRecurso = (clave) => ICONO_RECURSO_CATALOGO[clave] ?? cubeOutline;

const pesosMxn = (n) => `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;

// Los catálogos AGRONÓMICOS no tienen precio ni tiendas: lo que hay que ver
// de un cultivo es su Kc, y de un método de riego su aprovechamiento y su
// presión. Enseñarles "Sin precio ni tiendas registradas" era ruido, y
// además falso: no es que les falte el dato, es que no aplica.
const ResumenAgronomico = ({ recurso, item }) => {
    const partes = recurso === 'cultivos'
        ? [
            item.kc_medio != null ? `Kc ${item.kc_medio}` : 'sin Kc registrado',
            item.ciclo_dias ? `ciclo ${item.ciclo_dias} días` : null,
            item.profundidad_raiz_m ? `raíz ${item.profundidad_raiz_m} m` : null,
        ]
        : recurso === 'parametros'
        ? [
            `${item.valor}${item.unidad ? ` ${item.unidad}` : ''}`,
            item.fuente || 'sin fuente registrada',
        ]
        : [
            item.aprovechamiento != null
                ? `aprovecha ${Math.round(item.aprovechamiento * 100)}%`
                : 'sin aprovechamiento',
            item.presion_m != null ? `presión ${item.presion_m} m` : 'sin presión',
        ];
    return (
        <div className="chain" style={{ marginTop: 2 }}>
            {partes.filter(Boolean).map((t) => (
                <span key={t} className="chain__seg">{t}</span>
            ))}
        </div>
    );
};

// Precio de un producto del catálogo, pero COMPARADO: de cuántas tiendas
// sale, cuánto se ahorra con la más barata y si alguna trae descuento
// verificado. La lista enseñaba solo `precio_mxn` a secas, que no dice de
// dónde salió ese número ni si hay una opción mejor.
const ResumenPrecios = ({ item }) => {
    const precio = item.precio_referencia_mxn ?? item.precio_mxn;
    if (precio == null) {
        return <IonNote color="medium">Sin precio ni tiendas registradas</IonNote>;
    }
    const tiendas = item.tiendas_con_precio ?? 0;
    return (
        <div className="chain" style={{ marginTop: 2 }}>
            <span className="chain__seg">
                {tiendas > 1 && 'desde '}
                {/* Si ese precio es el de una OFERTA, se dice: va el de lista
                    tachado delante. Antes la lista enseñaba $6,026 a secas
                    cuando ese número era el rebajado de una promoción — se
                    leía como el precio normal del producto, y al terminar la
                    oferta el catálogo quedaba anunciando un precio que ya
                    nadie cobra. */}
                {item.precio_lista_mxn != null && (
                    <>
                        <s className="mono" style={{ color: 'var(--ion-color-medium)' }}>
                            {pesosMxn(item.precio_lista_mxn)}
                        </s>&nbsp;
                    </>
                )}
                <span className="mono" style={{ fontWeight: 700 }}>{pesosMxn(precio)}</span>
                {/* `&nbsp;` y no un espacio dentro de la cadena: JSX se come
                    el espacio inicial de un literal y quedaba "$6,026en
                    oferta". */}
                {item.precio_lista_mxn != null && <>&nbsp;en oferta</>}
            </span>
            {tiendas > 1 && (
                <span className="chain__seg">
                    <span className="mono">{tiendas}</span>&nbsp;tiendas
                </span>
            )}
            {item.ahorro_mxn != null && (
                <span className="chain__seg" style={{ color: 'var(--ion-color-success-shade)' }}>
                    ahorras&nbsp;<span className="mono">{pesosMxn(item.ahorro_mxn)}</span>
                </span>
            )}
            {/* El descuento SIEMPRE con su tienda: una oferta es de un
                comercio concreto, no del producto. Un "−31.5%" suelto
                colgado del renglón se leía como si el modelo entero
                estuviera rebajado en todos lados. */}
            {item.mejor_descuento_pct != null && (
                <span className="chain__seg">
                    <IonBadge color="danger">−{Math.round(item.mejor_descuento_pct)}%</IonBadge>
                    {item.mejor_descuento_tienda && (
                        <>&nbsp;en {item.mejor_descuento_tienda}</>
                    )}
                    {item.mejor_descuento_vence && (
                        <>, hasta el {item.mejor_descuento_vence}</>
                    )}
                </span>
            )}
        </div>
    );
};

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

// Estos valores ANTES vivían aquí, en el módulo, calculados una vez sobre
// `dashboard.data.js`. Ahora vienen del backend y cambian, así que tienen que
// vivir dentro del componente: una constante de módulo no se recalcula nunca
// y habría dejado la pantalla mostrando los primeros datos que llegaron.

// Con qué se pinta mientras la primera petición está en vuelo. Ceros y listas
// vacías, NO datos de ejemplo: un panel que enseña cifras inventadas mientras
// carga es indistinguible de uno que enseña cifras equivocadas.
// Fecha corta + hora, en horario local. `toLocaleString` y no un formateo a
// mano porque el backend manda ISO en UTC y el usuario está en Mérida: cortar
// la cadena mostraría la hora equivocada por seis.
// Monto con la unidad que le corresponde. Fijar "M" siempre daba "$0.02M"
// para veinticuatro mil pesos: exacto y a la vez ilegible, que en un KPI es
// lo mismo que no ponerlo.
const montoCorto = (mxn) => {
    const n = Number(mxn) || 0;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e3) return `$${Math.round(n / 1e3)}k`;
    return `$${n.toFixed(0)}`;
};

const formatoFechaHora = (iso) => {
    if (!iso) return 'Sin fecha';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? 'Sin fecha'
        : d.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// Mientras la lista de usuarios no se ha pedido —ahora es perezosa, ver
// utils/cargaPerezosa.js— las píldoras no tienen nada que contar.
const CONTEOS_VACIOS = { total: 0, activos: 0, inactivos: 0 };

const VACIO = {
    kpis: { parcelas: 0, proyectos: 0, reportes: 0, usuarios: 0, usuarios_activos: 0,
            potencia_fv_kwp: 0, inversion_mxn: 0, superficie_ha: 0,
            hsp_promedio: null, et0_region: null, catalogo: { bombas: 0, paneles: 0, controladores: 0 } },
    proyectos_por_estado: [], por_cultivo: [], por_municipio: [], por_rol: [],
    tendencias: { parcelas: [], proyectos: [] },
    dispersion_area_potencia: { puntos: [], regresion: null },
    auditoria: [],
};

// Mismo tono que ya usa Mi Perfil para cada rol (perfil.data.js::ROLES) — no
// se inventa una paleta aparte para esta lista.
const rolColor = Object.fromEntries(
    Object.entries(ROLES).map(([clave, { tono }]) => [clave, tono]),
);


// Tamaños tipográficos en rem: el ajuste "Tamaño de texto" de Accesibilidad
// reescala el font-size de la raíz, y un px fijo se lo salta (§12 del sistema
// de diseño). Los paddings SÍ siguen en px a propósito: alinean la card con el
// margen de 16px de las listas inset y no deben moverse con la escala.
const kpiValue = { fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.1, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };
const kpiLabel = { fontSize: '0.75rem' };

// `value` en null/undefined = no hay dato. Se dice con palabras y SIN unidad:
// "Sin dato mm/año" es medio dato y medio hueco, y se lee como si el valor
// fuera cero en esas unidades. La unidad solo tiene sentido con una cifra
// delante.
const KpiCard = ({ icon, color, value, unit, label }) => {
    const hayDato = value !== null && value !== undefined && value !== '';
    return (
    <IonCard className="ion-no-margin" style={{ height: '100%' }}>
        {/* ion-no-padding + padding fijo en px: el --padding-* por defecto de
            IonCardContent usa unidades relativas y escala con el breakpoint/
            tamaño de fuente, dando un padding inconsistente entre pantallas. */}
        <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
            <IonIcon icon={icon} color={color} style={{ fontSize: '1.25rem' }} aria-hidden="true" />
            <div style={{ marginTop: 6 }}>
                <IonText>
                    <span style={hayDato ? kpiValue : { ...kpiValue, fontSize: '1rem', color: 'var(--text-muted)' }}>
                        {hayDato ? value : 'Sin dato'}
                    </span>
                </IonText>{' '}
                {hayDato && unit && <IonText color="medium">{unit}</IonText>}
            </div>
            <IonText color="medium"><p className="ion-no-margin" style={kpiLabel}>{label}</p></IonText>
        </IonCardContent>
    </IonCard>
    );
};

const AdminResumenPage = () => {
    // La lista de usuarios es el estado autoritativo: los conteos se derivan de aquí.
    const [usuarios, setUsuarios] = useState([]);
    const [cargandoUsuarios, setCargandoUsuarios] = useState(true);
    const [errorAlta, setErrorAlta] = useState(null);
    // Usuario que se está editando (null = editor cerrado). Se guarda el objeto
    // entero, no solo el id: el formulario nace con sus valores actuales
    // dentro, que es lo que distingue editar de volver a capturar.
    // QUÉ filas tienen su panel desplegado. Un Set y no un id suelto, igual
    // que `enlacesAbiertos` de más abajo, y por el mismo motivo: comparar dos
    // registros exige verlos a la vez. Con un id, abrir uno cerraba el otro y
    // había que ir y volver recordando de memoria lo que decía el primero.
    const [editando, setEditando] = useState(() => new Set());
    // Un EditarUsuarioPanel por fila abierta — para poder pedirle a CADA
    // uno que se cierre por su cuenta (con su propio aviso de descartar),
    // no solo apagar la fila desde aquí a ciegas. Ver el `ref` en el JSX
    // más abajo y el useImperativeHandle de EditarUsuarioPanel.jsx.
    const panelesUsuarioRef = useRef(new Map());
    // Alternar, no abrir: volver a tocar la fila cierra su panel. Lo contrario
    // obligaba a bajar hasta el final del formulario para dar a "Cerrar", que
    // en una ficha larga son varias pantallas de scroll.
    //
    // Cerrar por AQUÍ (re-tocar una fila ya abierta) pasaba por encima del
    // panel — apagaba la fila directo, sin el aviso de "¿descartar
    // cambios?" que sí dan la X y "Cerrar" de adentro. Reportado tal cual.
    // Ahora, si la fila YA está abierta, se delega el cierre al panel
    // mismo (que decide si hace falta preguntar); solo abrir de cero sigue
    // siendo directo, porque abrir nunca pierde nada.
    const alternarUsuario = (id) => {
        if (editando.has(id)) {
            panelesUsuarioRef.current.get(id)?.cerrar();
            return;
        }
        setEditando((prev) => new Set(prev).add(id));
    };
    const cerrarUsuario = (id) => setEditando((prev) => {
        const siguiente = new Set(prev);
        siguiente.delete(id);
        return siguiente;
    });
    const [presentAcciones] = useIonActionSheet();
    const { esInvitado, puedeAdministrar, perfil, rol } = useAuth();
    // Un técnico ve esta misma pantalla (puedeAdministrar incluye admin y
    // tecnico), pero con menos permiso dentro de ella: no puede crear ni
    // tocar cuentas de admin. Esto es solo la capa de UI — el backend
    // (auth/routes.py::crear_usuario_admin/togglear_activo_admin) es quien
    // de verdad lo exige; esto nomás evita que el técnico vea un botón que
    // el servidor le va a rechazar de todos modos.
    const esAdminReal = rol === 'admin';
    const [mostrarAlta, setMostrarAlta] = useState(false);
    // Mismo motivo que altaPanelRef (Catálogo, más abajo): que "Dar de
    // alta" pueda cerrar pasando por el aviso de descartar cambios.
    const altaUsuarioPanelRef = useRef(null);
    const [segmento, setSegmento] = useState('operacion');
    // ── "Llévame a Candidatos" desde el panel de avisos ─────────────────
    //
    // La campana vive en la cabecera, sobre cualquier pantalla, así que su
    // botón "Ver en Candidatos" tiene que navegar a /admin Y abrir esa
    // pestaña — y la pestaña no está en la ruta, es un segmento de aquí.
    // Se consume al ENTRAR (no al montar): con IonTabs esta página queda
    // montada, así que un `useEffect([])` solo funcionaría la primera vez.
    // Mismo mecanismo de bandera de un solo uso que `pedirAbrirDetalle`.
    useIonViewWillEnter(() => {
        const pedida = consumirSeccionAdmin();
        if (pedida) setSegmento(pedida);
    });
    // ¿Se está VIENDO esta pantalla? Ionic mantiene montadas las páginas de
    // las otras pestañas, así que sin esto el panel pedía sus estadísticas y
    // la lista de usuarios estando en el mapa (ver utils/cargaPerezosa.js).
    const visible = usePantallaVisible();
    // Y si la petición llega estando YA aquí (el aviso "Ver en Candidatos"
    // pulsado desde Catálogo), no hay "entrar" que la consuma: se atiende
    // en el acto. Ver `pedirSeccionAdmin`.
    useEffect(() => onSeccionAdmin((valor) => {
        if (!visible || !valor) return;
        consumirSeccionAdmin();
        setSegmento(valor);
    }), [visible]);
    // Datos reales del backend (antes: useSimulatedLoad, que solo encendía
    // una barra durante 700 ms sobre cifras escritas a mano). El hook trae
    // los agregados, escucha PANEL_CAMBIO por el socket y revalida solo.
    // Las estadísticas van con la PANTALLA y no con un segmento: las
    // tarjetas de arriba se ven desde todos.
    const { datos: estadisticas, cargando, recargar } = useEstadisticasPanel(12, visible);
    const panel = estadisticas || VACIO;
    const { kpis, proyectos_por_estado: proyectosPorEstado, por_cultivo: porCultivo,
            por_municipio: porMunicipio, por_rol: porRol, tendencias } = panel;
    const catalogo = kpis.catalogo || VACIO.kpis.catalogo;
    const dispersion = panel.dispersion_area_potencia || VACIO.dispersion_area_potencia;

    // El tirón de refrescar fuerza la recarga y cierra el refresher cuando la
    // respuesta llega de verdad, no cuando vence un temporizador.
    const handleRefresh = useCallback(async (evento) => {
        try {
            await recargar();
        } finally {
            evento?.detail?.complete?.();
        }
    }, [recargar]);
    const [presentAlert] = useIonAlert();

    // Usuarios eliminados (soft delete): vista propia, aparte de la lista
    // normal — nunca mezclada con Auditoría (eso es el log de acciones,
    // no el estado de una cuenta). Misma consulta que la lista normal,
    // solo invierte el filtro (?eliminados=1).
    const [verEliminadosUsuarios, setVerEliminadosUsuarios] = useState(false);
    const [usuariosElim, setUsuariosElim] = useState([]);
    const [cargandoUsuariosElim, setCargandoUsuariosElim] = useState(false);
    // "Eliminados" pasa de diez en diez igual que la lista normal: es la
    // misma consulta con el filtro invertido. Aquí en el cliente y no con
    // ?pagina= porque esta lista se recorta en memoria al restaurar o purgar
    // (setUsuariosElim(prev => prev.filter(...))), sin volver a pedirla.
    const paginaUsuariosElim = usePaginaLocal(usuariosElim);

    // Catálogo (bombas/paneles/controladores) — CRUD completo desde la app
    // Ionic (ni admin ni técnico tocan esto en Flask-Admin, ver
    // admin_panel.py). Un solo bloque de estado parametrizado por
    // `catalogoRecurso`, igual que utils/catalogoAdmin.js.
    const [catalogoRecurso, setCatalogoRecurso] = useState('bombas');
    // Catálogo y Agronomía comparten TODA la maquinaria —listado, panel de
    // edición, papelera, restaurar, historial—: lo único que cambia es qué
    // recursos se ofrecen. Por eso son dos secciones y no dos componentes.
    const ambitoRecursos = segmento === 'agronomia' ? 'agronomia' : 'catalogo';
    // El recurso que se está viendo, DERIVADO y no guardado aparte: si el
    // elegido no pertenece a la sección activa, manda el primero de esa
    // sección. Entrar en Agronomía con "Bombas" seleccionado listaba bombas
    // bajo un título de agronomía, sin ninguna píldora activa.
    //
    // Derivado y no un efecto que corrija el estado: aquel dispara un render en
    // cascada —pinta una vez con el recurso equivocado y otra con el bueno— y
    // en el primero se alcanza a ver el listado que no toca.
    const recursoActivo = RECURSOS_CATALOGO[catalogoRecurso]?.ambito === ambitoRecursos
        ? catalogoRecurso
        : primerRecursoDe(ambitoRecursos);

    // Página de cada lista. Toda la app pagina de diez en diez
    // (backend/app/common/paginacion.py::POR_PAGINA).
    const [paginaCatalogo, setPaginaCatalogo] = useState(1);
    // Filtro por material — solo aplica a 'tuberias' (ver
    // RECURSOS_CATALOGO.tuberias.filtroMaterial). Se limpia al cambiar de
    // recurso: un filtro de "aspersor" quedándose puesto al entrar a
    // Bombas dejaría esa lista vacía sin ninguna explicación a la vista.
    const [filtroMaterial, setFiltroMaterial] = useState('');
    const cambiarFiltroMaterial = (valor) => {
        setFiltroMaterial(valor);
        setPaginaCatalogo(1);
    };
    const [metaCatalogo, setMetaCatalogo] = useState(null);
    const [paginaUsuarios, setPaginaUsuarios] = useState(1);
    const [metaUsuarios, setMetaUsuarios] = useState(null);
    const [conteosUsuarios, setConteosUsuarios] = useState(CONTEOS_VACIOS);
    // Registrados/invitados/todos — server-side, mismo filtro que ya
    // aplica el backend por defecto (`?tipo=registrados`, auth/routes.py).
    // Reportado: las sesiones de invitado (dimensionan sin cuenta, viven
    // hasta 30 días — ver DIAS_INVITADO) se contaban como "usuarios" en
    // este padrón y ahogaban a las cuentas de verdad — medido: 62 % de
    // las filas eran invitados. 'registrados' de arranque, igual que
    // ahora arranca el propio servidor si no se manda `tipo`.
    const [filtroTipoUsuarios, setFiltroTipoUsuarios] = useState('registrados');
    // Cultivo y método de riego son PARÁMETROS del cálculo, no equipo: no
    // tienen precio ni tiendas, y sí tienen un interruptor de "activo" que el
    // equipo no tiene. El ciclo de baja ahora lo tienen los cinco. Se
    // distingue por el mismo criterio que usa utils/catalogoAdmin.js, para no
    // mantener dos listas.
    const esAgronomico = sePuedeDesactivar(recursoActivo);
    // Parámetros es distinto incluso de cultivos/métodos: no tiene
    // papelera (nunca `tieneCicloDeBaja`), así que "Eliminar" aquí no es
    // reversible — es el único borrado directo de los cinco. Se distingue
    // aparte de `esAgronomico` para que el mensaje de confirmación no
    // prometa un "Eliminados" al que este recurso nunca manda nada.
    const esParametro = recursoActivo === 'parametros';
    const [catalogoItems, setCatalogoItems] = useState([]);
    const [cargandoCatalogo, setCargandoCatalogo] = useState(true);
    const [verEliminadosCatalogo, setVerEliminadosCatalogo] = useState(false);
    // Qué combinaciones (recurso + eliminados + página) ya se pidieron al
    // menos una vez en esta visita a la pantalla. Mismo criterio que
    // `useEstadisticasPanel` (utils/panelDatos.js) para las gráficas de
    // Operación: la primera vez que se ve una lista es carga de verdad y
    // enseña el esqueleto; las siguientes son revalidación silenciosa. Sin
    // esto, cambiar de "Bombas" a "Paneles", ir y volver de "Catálogo", o
    // marcar/desmarcar "Eliminados" repetía el esqueleto entero cada vez,
    // aunque fuera la MISMA lista que ya se había visto segundos antes
    // (reportado: "no entiendo por qué este componente tendría un
    // esqueleto, pasa en todas las vistas de administrador").
    const catalogoVistoRef = useRef(new Set());
    // El alta va aparte de las ediciones: no es una fila del listado, es un
    // panel al final. Mezclarlos en un solo estado ("abierto" + "cuál") era lo
    // que impedía tener varios abiertos.
    // Ámbito y página que se están mirando. El filtro va EN EL SERVIDOR (ver
    // backend/app/panel/routes.py): con 329 movimientos de los que 281 son
    // accesos, repartir en el cliente las últimas diez entradas dejaba fuera
    // para siempre las bajas de catálogo y de parcela, que sí existen.
    const [ambitoAuditoria, setAmbitoAuditoria] = useState('todo');
    const [paginaAuditoria, setPaginaAuditoria] = useState(1);
    // Página de auditoría pedida aparte. Arranca con la que ya trajo la vista
    // grande, así que la primera pintada no espera a una segunda petición.
    const [auditoriaPag, setAuditoriaPag] = useState(/** @type {object|null} */(null));

    // Lo que se pinta en Auditoría: la página que se pide al entrar a la
    // pestaña.
    //
    // Ya NO se cae a la vista grande. El panel traía la auditoría siempre, y
    // no es barata —varios `count(*)` por ámbito más la página de filas—:
    // se pagaba en cada carga aunque quien mira esté en Resumen y no llegue
    // a abrir la pestaña. Ahora el panel no la manda y esto la pide cuando
    // hace falta, que es lo que significa cargar en diferido.
    const audit = auditoriaPag || {};
    const filasAuditoria = audit.auditoria || [];
    const conteosAuditoria = audit.auditoria_conteos || {};
    const porPaginaAuditoria = audit.auditoria_por_pagina || 10;
    const totalAmbito = conteosAuditoria[ambitoAuditoria] ?? filasAuditoria.length;
    const paginasAuditoria = Math.max(1, Math.ceil(totalAmbito / porPaginaAuditoria));
    // "Está cargando" NO es un estado que haya que guardar: es la comparación
    // entre lo que se pidió y lo que ha llegado. Guardarlo obligaba a un
    // setState síncrono dentro del efecto, que es justo lo que dispara renders
    // en cascada; derivado no hace falta ningún estado más y no puede
    // desincronizarse de la petición.
    // Sin página todavía TAMBIÉN es cargando. Antes empezaba en `false`
    // porque siempre había datos del panel de los que tirar; ahora el primer
    // momento es "no ha llegado nada", y sin esto se vería una lista vacía
    // —"no hay movimientos"— en lugar del esqueleto.
    const cargandoAuditoria = !auditoriaPag
        || audit.auditoria_ambito !== ambitoAuditoria
        || audit.auditoria_pagina !== paginaAuditoria;

    // Pide la página cuando cambia el ámbito, la página o al entrar a la
    // pestaña. `vivo` corta la respuesta que llega tarde: cambiar de ámbito dos
    // veces seguidas dejaría la primera respuesta pisando a la segunda.
    useEffect(() => {
        if (!visible || segmento !== 'auditoria') return undefined;
        let vivo = true;
        obtenerAuditoria(ambitoAuditoria, paginaAuditoria)
            .then((d) => { if (vivo) setAuditoriaPag(d); })
            .catch((err) => { if (vivo) avisoError(err, 'No se pudo cargar la auditoría.'); });
        return () => { vivo = false; };
    }, [visible, segmento, ambitoAuditoria, paginaAuditoria]);
    const [altaCatalogoAbierta, setAltaCatalogoAbierta] = useState(false);
    // Para que el botón "Nuevo" pueda cerrar el panel PASANDO por su aviso
    // de descartar cambios (ver CatalogoItemPanel.jsx::useImperativeHandle)
    // — sin esto, el botón solo podía apagar `altaCatalogoAbierta` a ciegas,
    // sin enterarse de si había algo sin guardar adentro.
    const altaPanelRef = useRef(null);
    const [itemsCatalogoAbiertos, setItemsCatalogoAbiertos] = useState(() => new Set());
    // Un CatalogoItemPanel por fila abierta — mismo motivo que
    // panelesUsuarioRef más arriba: re-tocar la fila para cerrarla se
    // saltaba el aviso de descartar cambios que sí dan la X y "Cerrar" de
    // adentro del panel. Reportado tal cual.
    const panelesCatalogoRef = useRef(new Map());
    const alternarItemCatalogo = (id) => {
        if (itemsCatalogoAbiertos.has(id)) {
            panelesCatalogoRef.current.get(id)?.cerrar();
            return;
        }
        setItemsCatalogoAbiertos((prev) => new Set(prev).add(id));
    };
    const cerrarItemCatalogo = (id) => setItemsCatalogoAbiertos((prev) => {
        const siguiente = new Set(prev);
        siguiente.delete(id);
        return siguiente;
    });
    // Qué productos tienen desplegadas sus tiendas. Un Set y no un id solo:
    // comparar precios entre DOS productos exige poder ver los dos a la vez.
    const [enlacesAbiertos, setEnlacesAbiertos] = useState(() => new Set());
    const alternarEnlaces = (id) => setEnlacesAbiertos((prev) => {
        const siguiente = new Set(prev);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
    });

    // "Buscar más tiendas" a demanda sobre un producto YA en el catálogo
    // real — los hallazgos entran como candidatos nuevos para revisión
    // (pestaña Candidatos), no directo a sus enlaces. Reportado: "no
    // busca correctamente con [...] los existentes [para] buscar otras
    // alternativas de tienda". Búsqueda real (segundos), por eso el
    // estado de carga es por producto y no un spinner global.
    // El paso a paso, el recuento del final y el "estoy buscando" salen de
    // `useBusquedaTiendas`, compartido con la pestaña Candidatos: por
    // dentro es la MISMA búsqueda del servidor, y tenerla escrita dos
    // veces garantizaba que se separaran a la primera corrección.
    const busquedaTiendas = useBusquedaTiendas();
    // La clave la fija el servidor al publicar y es lo que empareja cada
    // aviso con su fila. Va con el RECURSO ('bombas', 'paneles'…), que es
    // lo que esta pantalla ya tiene, y no con el `tipo_producto` interno
    // ('panel_solar'): así no hay que repetir aquí el mapa `_RECURSOS` del
    // backend. Ver `buscar_mas_tiendas_producto` en catalogo/routes.py.
    const claveTiendas = (recurso, id) => `${recurso}:${id}`;
    const buscarMasTiendasDeProducto = async (recurso, item) => {
        const clave = claveTiendas(recurso, item.id);
        try {
            // La búsqueda corre en el worker: `buscar` devuelve el AVISO
            // FINAL (BUSQUEDA_TIENDAS_LISTA), no la respuesta HTTP —esa
            // solo dice "encolada". `null` si se agotó la espera, y
            // entonces el mini-estado ya lo explica en su sitio.
            const r = await busquedaTiendas.buscar(
                clave, () => buscarMasTiendasProducto(recurso, item.id),
                // Cómo se llama y a dónde lleva su resultado: lo sabe quien
                // pulsa el botón, no el servidor. Es lo que el panel de
                // avisos (la campana) necesita para poder enseñar la
                // búsqueda y llevar a su sección si el usuario se va de
                // aquí — ver utils/busquedasEnCurso.js.
                { titulo: `Tiendas de ${item.nombre ?? item.modelo ?? `#${item.id}`}`,
                  destino: 'candidatos' });
            // Sin toast aquí: el aviso final lo da utils/busquedasEnCurso.js
            // al llegar BUSQUEDA_TIENDAS_LISTA —también con esta pantalla
            // desmontada— y su botón lleva a la sección, no al panel. El
            // porqué de un cero se cuenta abajo, en el mini-estado de la
            // fila, donde cabe entero y no se desvanece a los tres segundos.
            void r;
        } catch (err) {
            avisoError(err, 'No se pudo buscar más tiendas.');
        }
    };

    // Usuarios y auditoría: admin Y técnico entran (puedeAdministrar cubre
    // ambos) — lo que cambia es el permiso DENTRO de la pestaña, no si se
    // ve o no. Un técnico puede dar de alta/gestionar técnicos y
    // agricultores, pero nunca tocar cuentas de admin (ver esAdminReal).
    // Catálogo: mismo nivel que ya exige el backend (investigador_required
    // = admin y técnico), así que entra junto a Usuarios/Auditoría.
    const SEGMENTOS = useMemo(() => [
        { value: 'operacion', label: 'Operación', icon: statsChartOutline },
        ...(puedeAdministrar
            ? [
                { value: 'usuarios', label: 'Usuarios', icon: peopleOutline },
                { value: 'catalogo', label: 'Catálogo', icon: cubeOutline },
                // Candidatos: lo que la búsqueda en la web abierta encontró
                // (descubrir_productos_candidatos, app/tasks.py), pendiente
                // de que admin o técnico lo revise — mismo nivel que el
                // resto del catálogo, así que entra aquí también.
                { value: 'candidatos', label: 'Candidatos', icon: searchOutline },
                // Agronomía SEPARADA del catálogo. Vivía dentro como dos
                // píldoras más, y no es lo mismo: el catálogo son productos que
                // se compran y esto son los parámetros del cálculo (Kc de cada
                // cultivo, aprovechamiento y presión de cada método de riego).
                // Mezclados, el Kc parecía un artículo al que le faltaba precio.
                { value: 'agronomia', label: 'Agronomía', icon: leafOutline },
                { value: 'auditoria', label: 'Auditoría', icon: timeOutline },
            ]
            : []),
    ], [puedeAdministrar]);

    // El orden sale de los propios SEGMENTOS para que no puedan discrepar de
    // lo que se ve en pantalla.
    const ordenSegmentos = useMemo(() => SEGMENTOS.map((x) => x.value), [SEGMENTOS]);

    // Candidatos pendientes, para el badge de la pestaña — así se sabe de
    // un vistazo cuántos hay sin abrir la pestaña. `null` mientras no se
    // sabe todavía (primer render, o sin permiso): el badge no se pinta
    // con un 0 que podría ser mentira.
    const [totalCandidatosPendientes, setTotalCandidatosPendientes] = useState(null);
    // Sin filtros — es el TOTAL pendiente, no lo que quede tras aplicar los
    // filtros de la propia pestaña (que cambian solo lo que se ve ahí
    // dentro). `recargarTotalCandidatos` queda expuesto para que
    // CandidatosPanel lo llame después de aprobar/descartar, y el badge
    // se actualice sin esperar a salir y volver a entrar a la pestaña.
    const recargarTotalCandidatos = useCallback(() => {
        if (!puedeAdministrar) { setTotalCandidatosPendientes(null); return; }
        listarCandidatos({ estado: 'pendiente', pagina: 1 })
            .then(({ meta }) => setTotalCandidatosPendientes(meta?.total ?? 0))
            .catch(() => {}); // silencioso: es un dato EXTRA (el badge), no bloquea la pantalla
    }, [puedeAdministrar]);
    useEffect(() => {
        // Se relee cada vez que se entra o se sale de la pestaña de
        // Candidatos: es cuando el número puede haber cambiado sin que
        // este efecto se haya enterado por otro lado. Diferido a un
        // microtask (mismo patrón que `cargarCatalogo`): `recargarTotalCandidatos`
        // puede hacer un `setState` SÍNCRONO cuando `!puedeAdministrar`, y
        // llamarlo directo en el cuerpo del efecto es lo que el lint
        // marca como riesgo de cascada.
        Promise.resolve().then(recargarTotalCandidatos);
    }, [recargarTotalCandidatos, segmento]);
    // Y en vivo: lo que el bot guarda mientras busca, o lo que otra
    // sesión aprueba. Ver `onCandidatosCambiados`.
    useEffect(() => onCandidatosCambiados(recargarTotalCandidatos), [recargarTotalCandidatos]);

    // No pone `cargandoUsuarios` en `true` aquí: el estado ya arranca en
    // `true` (useState de arriba) para la carga inicial. Recargas
    // posteriores (tras dar de alta) simplemente reemplazan la lista sin
    // volver a mostrar el esqueleto — evita el setState síncrono dentro del
    // efecto de montaje (react-hooks/set-state-in-effect).
    const cargarUsuarios = (pagina = paginaUsuarios, tipo = filtroTipoUsuarios) => {
        apiFetch(`/api/auth/admin/usuarios?pagina=${pagina}&tipo=${tipo}`)
            .then(({ usuarios: lista, meta, conteos }) => {
                setUsuarios(lista);
                setMetaUsuarios(meta ?? null);
                setConteosUsuarios(conteos ?? CONTEOS_VACIOS);
            })
            .catch(() => { setUsuarios([]); setMetaUsuarios(null); setConteosUsuarios(CONTEOS_VACIOS); })
            .finally(() => setCargandoUsuarios(false));
    };

    useEffect(() => {
        if (puedeAdministrar && visible && segmento === 'usuarios') {
            cargarUsuarios(paginaUsuarios, filtroTipoUsuarios);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [puedeAdministrar, visible, segmento, paginaUsuarios, filtroTipoUsuarios]);

    // Cambiar de tipo vuelve a la página 1: la página 3 de "invitados"
    // casi nunca corresponde a nada en "registrados" (son padrones de
    // tamaño distinto), y quedarse en ella pediría una página vacía o una
    // que ya no es "la 3" de lo que ahora se está mirando.
    const cambiarTipoUsuarios = (tipo) => {
        setFiltroTipoUsuarios(tipo);
        setPaginaUsuarios(1);
    };

    // Sin `setCargandoUsuariosElim(true)` en línea a propósito (mismo patrón
    // que MiResumenPage.jsx::cargarClima): un setState síncrono alcanzable
    // directo desde el cuerpo del efecto de abajo dispara
    // react-hooks/set-state-in-effect — se difiere un microtask con
    // `Promise.resolve().then(...)`.
    const cargarUsuariosElim = () =>
        Promise.resolve().then(() => setCargandoUsuariosElim(true))
            .then(() => apiFetch('/api/auth/admin/usuarios?eliminados=1'))
            .then(({ usuarios: lista }) => setUsuariosElim(lista))
            .catch(() => setUsuariosElim([]))
            .finally(() => setCargandoUsuariosElim(false));

    useEffect(() => {
        if (visible && segmento === 'usuarios' && verEliminadosUsuarios) cargarUsuariosElim();
    }, [visible, segmento, verEliminadosUsuarios]);

    // Baja (soft delete) de un usuario — distinto de `toggleActivo`: una
    // cuenta inactiva sigue en la lista normal (solo no puede iniciar
    // sesión), una eliminada desaparece de ahí y solo vive en "Eliminados".
    const eliminarUsuario = (u) =>
        presentAlert({
            header: 'Eliminar usuario',
            message: `${u.nombre} pasará a "Eliminados". Se puede restaurar después.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await apiFetch(`/api/auth/admin/usuarios/${u.id}`, { method: 'DELETE' });
                            setUsuarios((prev) => prev.filter((x) => x.id !== u.id));
                            avisoOk('Usuario eliminado.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    const restaurarUsuario = async (u) => {
        try {
            await apiFetch(`/api/auth/admin/usuarios/${u.id}/restaurar`, { method: 'POST' });
            setUsuariosElim((prev) => prev.filter((x) => x.id !== u.id));
            cargarUsuarios();
            avisoOk('Usuario restaurado.');
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
        }
    };

    const eliminarUsuarioPermanente = (u) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: `Esto borra a ${u.nombre} para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await apiFetch(`/api/auth/admin/usuarios/${u.id}/permanente`, { method: 'DELETE' });
                            setUsuariosElim((prev) => prev.filter((x) => x.id !== u.id));
                            avisoOk('Usuario eliminado permanentemente.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    // ── Selección masiva de usuarios ─────────────────────────────────────────
    // Misma idea en las dos listas: marcar varias filas con casilla, decir
    // cuántas van marcadas y confirmar antes de tocar nada. Se vacía sola al
    // cambiar de página o de vista (activos ⇄ eliminados).
    const selUsuarios = useSeleccionMasiva(`${verEliminadosUsuarios}-${filtroTipoUsuarios}-${paginaUsuarios}`);
    const selUsuariosElim = useSeleccionMasiva(`${verEliminadosUsuarios}-${paginaUsuariosElim.meta.pagina}`);

    const eliminarUsuariosMasivo = () =>
        presentAlert({
            header: `Eliminar ${selUsuarios.cantidad} usuario${selUsuarios.cantidad === 1 ? '' : 's'}`,
            message: 'Pasarán a "Eliminados". Se pueden restaurar después.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selUsuarios.seleccion];
                        const resultado = await apiFetch('/api/auth/admin/usuarios/eliminar-varios', {
                            method: 'POST',
                            body: JSON.stringify({ ids }),
                        });
                        setUsuarios((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
                        selUsuarios.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados');
                    },
                },
            ],
        });

    const restaurarUsuariosMasivo = async () => {
        const ids = [...selUsuariosElim.seleccion];
        const resultado = await apiFetch('/api/auth/admin/usuarios/restaurar-varios', {
            method: 'POST',
            body: JSON.stringify({ ids }),
        });
        setUsuariosElim((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
        cargarUsuarios();
        selUsuariosElim.limpiar();
        avisarResultadoMasivo(resultado, 'restaurados');
    };

    const eliminarUsuariosPermanenteMasivo = () =>
        presentAlert({
            header: `Eliminar ${selUsuariosElim.cantidad} usuario${selUsuariosElim.cantidad === 1 ? '' : 's'} permanentemente`,
            message: 'Esto los borra para siempre. No se puede deshacer.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selUsuariosElim.seleccion];
                        const resultado = await apiFetch('/api/auth/admin/usuarios/eliminar-varios/permanente', {
                            method: 'POST',
                            body: JSON.stringify({ ids }),
                        });
                        setUsuariosElim((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
                        selUsuariosElim.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados permanentemente');
                    },
                },
            ],
        });

    // Catálogo: mismo ciclo (listar/crear/editar/eliminar/restaurar/
    // permanente) para los 3 recursos, parametrizado por `recursoActivo`
    // — ver utils/catalogoAdmin.js.
    // Mismo motivo que cargarUsuariosElim arriba: setState diferido para no
    // dispararse síncrono desde el cuerpo del efecto.
    const cargarCatalogo = (pagina = paginaCatalogo) => {
        // La CLAVE es recurso+eliminados+página porque eso es justo lo que
        // decide qué lista sale: la misma combinación es la misma petición,
        // vista antes o no. Se marca ANTES de pedir (no en `.then`) para que
        // dos cambios rápidos de pestaña sobre la misma combinación —el
        // segundo mientras el primero sigue en vuelo— no vean ambos
        // `yaVista = false` y muestren el esqueleto dos veces.
        const clave = `${recursoActivo}|${verEliminadosCatalogo}|${filtroMaterial}|${pagina}`;
        const yaVista = catalogoVistoRef.current.has(clave);
        catalogoVistoRef.current.add(clave);
        return Promise.resolve().then(() => { if (!yaVista) setCargandoCatalogo(true); })
            .then(() => listarCatalogo(recursoActivo, {
                eliminados: verEliminadosCatalogo,
                pagina,
                // En administración se ven también los retirados: es desde
                // donde se vuelven a activar. Y en la papelera hace falta
                // igual, porque lo eliminado queda desactivado — sin
                // `todos=1` la papelera saldría siempre vacía.
                todos: sePuedeDesactivar(recursoActivo),
                material: filtroMaterial,
            }))
            .then(({ items, meta }) => { setCatalogoItems(items); setMetaCatalogo(meta); })
            .catch(() => {
                // Solo se vacía si esta combinación no se había visto: un
                // fallo de red al revalidar una lista que ya se veía bien no
                // debe borrarla, igual que en `useEstadisticasPanel`.
                if (!yaVista) { setCatalogoItems([]); setMetaCatalogo(null); }
            })
            .finally(() => setCargandoCatalogo(false));
    };

    // ── Botón "Buscar" por categoría ─────────────────────────────────────
    //
    // Descubre candidatos NUEVOS de UNA sola categoría, en vez de esperar
    // a la corrida mensual que barre las cinco. Va a Candidatos —el
    // servidor no los mete directo al catálogo real por el mismo motivo
    // de siempre—. Reportado tal cual: "en cada categoría anexa un botón
    // que diga solo buscar para esa categoría... esto sí lo anexa a
    // candidatos, avisa mediante el toast... si le presiono el aviso
    // manda a la sección de candidatos".
    //
    // MISMO `busquedaTiendas` (useBusquedaTiendas.js) que "Buscar más
    // tiendas", con clave propia ('categoria:<tipo>') — no un estado ni
    // un evento propios. El primer intento sí los tenía (un toast al
    // final y nada mientras tanto) y salió justo lo que ese hook ya
    // resuelve: "no sale barra de progreso... el botón desaparece". Reusar
    // le da a este botón la MISMA barra de EstadoBusquedaTiendas.jsx que
    // ya se ve bien, en vez de reinventarla peor.
    const claveCategoria = (tipoProducto) => `categoria:${tipoProducto}`;
    const buscarCategoria = async (tipoProducto) => {
        const clave = claveCategoria(tipoProducto);
        try {
            const etiquetaCat = Object.values(RECURSOS_CATALOGO)
                .find((rec) => rec.tipoProducto === tipoProducto)?.titulo ?? tipoProducto;
            const r = await busquedaTiendas.buscar(
                clave, () => buscarCandidatosDeCategoria(tipoProducto),
                { titulo: `Buscando ${etiquetaCat}`, destino: 'candidatos' });
            // ── El aviso final lo da el módulo, y lleva a la SECCIÓN ──
            //
            // Este toast llevaba primero a la pestaña Candidatos con
            // `setSegmento` (solo servía si seguías aquí) y luego al panel
            // de avisos (un toque de más: "el toast sigue mandando al panel
            // de avisos en vez de la ruta"). Y ni siquiera salía si te
            // habías ido: la promesa de `buscar` se suelta al desmontar.
            //
            // Ahora lo anuncia utils/busquedasEnCurso.js al llegar
            // BUSQUEDA_TIENDAS_LISTA, desde cualquier pantalla, con el botón
            // "Ver en Candidatos" que navega directo. El panel se queda como
            // historial con su propio botón. Con cero, el mini-estado de
            // abajo (EstadoBusquedaTiendas) cuenta el porqué entero.
            void r;
        } catch (err) {
            avisoError(err, 'No se pudo buscar en esta categoría.');
        }
    };

    useEffect(() => {
        if (visible && (segmento === 'catalogo' || segmento === 'agronomia')) cargarCatalogo(paginaCatalogo);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, segmento, recursoActivo, verEliminadosCatalogo, paginaCatalogo, filtroMaterial]);

    // `item` llega desde el panel que guarda, no de un estado "cuál se edita":
    // con varios abiertos a la vez ese estado ya no puede decir cuál es.
    const guardarItemCatalogo = async (datos, item) => {
        if (item) await actualizarItemCatalogo(recursoActivo, item.id, datos);
        else await crearItemCatalogo(recursoActivo, datos);
        cargarCatalogo();
        avisoOk(item ? 'Guardado.' : 'Creado.');
    };

    const eliminarCatalogoItem = (item) =>
        presentAlert({
            header: 'Eliminar del catálogo',
            message: esAgronomico
                ? `${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)} pasará a "Eliminados": `
                  + 'deja de ofrecerse al trazar una parcela y de valer para el '
                  + 'cálculo. Las parcelas que ya lo usan lo conservan. Se puede '
                  + 'restaurar.'
                : `${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)} pasará a "Eliminados" y dejará de sugerirse en el dimensionador.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarItemCatalogo(recursoActivo, item.id);
                            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
                            avisoOk('Eliminado.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    const restaurarCatalogoItem = async (item) => {
        try {
            await restaurarItemCatalogo(recursoActivo, item.id);
            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
            // Vuelve DESACTIVADO a propósito (parcelas/routes.py::_restaurar):
            // sacarlo de la papelera y volver a ofrecerlo son dos decisiones,
            // y decirlo aquí evita que alguien crea que ya está en el selector.
            avisoOk(esAgronomico ? 'Restaurado, desactivado.' : 'Restaurado.');
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
        }
    };

    const eliminarCatalogoItemPermanente = (item) =>
        presentAlert({
            header: 'Eliminar permanentemente',
            message: esAgronomico
                ? `Esto borra "${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}" para siempre. `
                  + 'No se puede deshacer, y solo funciona si ninguna parcela lo usa.'
                : `Esto borra "${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}" para siempre. No se puede deshacer.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await eliminarItemCatalogoPermanente(recursoActivo, item.id);
                            setCatalogoItems((prev) => prev.filter((x) => x.id !== item.id));
                            avisoOk('Eliminado permanentemente.');
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    // ── Selección masiva del catálogo ────────────────────────────────────────
    // Una sola selección por recurso+vista: cambiar de píldora (bombas ⇄
    // paneles…), de página o de vista (activos ⇄ eliminados) la vacía, para no
    // arrastrar marcado algo que ya no se ve en esta lista.
    const selCatalogo = useSeleccionMasiva(`${recursoActivo}-${verEliminadosCatalogo}-${filtroMaterial}-${paginaCatalogo}`);

    const eliminarCatalogoMasivo = () =>
        presentAlert({
            header: `Eliminar ${selCatalogo.cantidad} elemento${selCatalogo.cantidad === 1 ? '' : 's'}`,
            message: esAgronomico
                ? 'Pasarán a "Eliminados": dejan de ofrecerse al trazar una parcela. Las que ya lo usan lo conservan. Se puede restaurar.'
                : 'Pasarán a "Eliminados" y dejarán de sugerirse en el dimensionador.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selCatalogo.seleccion];
                        const resultado = await eliminarVariosCatalogo(recursoActivo, ids);
                        setCatalogoItems((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
                        selCatalogo.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados');
                    },
                },
            ],
        });

    const restaurarCatalogoMasivo = async () => {
        const ids = [...selCatalogo.seleccion];
        const resultado = await restaurarVariosCatalogo(recursoActivo, ids);
        setCatalogoItems((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
        selCatalogo.limpiar();
        avisarResultadoMasivo(resultado, 'restaurados');
    };

    const eliminarCatalogoPermanenteMasivo = () =>
        presentAlert({
            header: `Eliminar ${selCatalogo.cantidad} elemento${selCatalogo.cantidad === 1 ? '' : 's'} permanentemente`,
            message: esAgronomico
                ? 'Esto los borra para siempre. No se puede deshacer, y solo funciona con los que ninguna parcela use.'
                : 'Esto los borra para siempre. No se puede deshacer.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar para siempre',
                    role: 'destructive',
                    handler: async () => {
                        const ids = [...selCatalogo.seleccion];
                        const resultado = await eliminarVariosCatalogoPermanente(recursoActivo, ids);
                        setCatalogoItems((prev) => prev.filter((x) => !resultado.ok.includes(x.id)));
                        selCatalogo.limpiar();
                        avisarResultadoMasivo(resultado, 'eliminados permanentemente');
                    },
                },
            ],
        });

    // Del servidor, contados sobre TODA la consulta —con los mismos filtros
    // que la lista— y no sobre el arreglo que acaba de llegar: con la lista
    // paginada de diez en diez, `usuarios.filter(...).length` contestaba
    // "cuántos activos hay en esta página", que no es lo que dice la píldora.
    const { total: totalUsuarios, activos, inactivos } = conteosUsuarios;

    // Solo entran a la selección masiva las filas que también aceptan la
    // fila individual: nunca la propia cuenta, y para un técnico nunca una
    // de admin (ver el mismo criterio unas líneas más abajo, en el `.map`).
    const usuariosSeleccionables = usuarios
        .filter((u) => u.id !== perfil?.id && (esAdminReal || u.rol !== 'admin'))
        .map((u) => u.id);

    /**
     * Menú de acciones de una fila. Es el único punto de entrada de la fila:
     * antes había un lápiz para editar y un interruptor que daba de alta o baja
     * al primer toque, sin preguntar.
     *
     * Aquí las acciones se NOMBRAN, y la que apaga una cuenta es `destructive`
     * con su propia confirmación — dejar sin acceso a alguien no es algo que
     * deba pasar por rozar un interruptor al hacer scroll.
     */
    const abrirAcciones = (u) => {
        const daDeBaja = u.activo;
        presentAcciones({
            header: u.nombre || u.email,
            subHeader: u.nombre ? u.email : undefined,
            buttons: [
                { text: 'Editar', handler: () => { setErrorAlta(null); alternarUsuario(u.id); } },
                {
                    text: daDeBaja ? 'Dar de baja' : 'Reactivar',
                    role: daDeBaja ? 'destructive' : undefined,
                    handler: () => {
                        if (!daDeBaja) { toggleActivo(u.id); return; }
                        presentAlert({
                            header: '¿Dar de baja esta cuenta?',
                            message: `${u.nombre || u.email} dejará de poder entrar. `
                                + 'Puedes reactivarla después desde este mismo menú.',
                            buttons: [
                                { text: 'Cancelar', role: 'cancel' },
                                { text: 'Dar de baja', role: 'destructive', handler: () => toggleActivo(u.id) },
                            ],
                        });
                    },
                },
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    };

    // Alta o baja de un usuario (activar / desactivar). Revierte el estado
    // local si el servidor rechaza el cambio (p. ej. auto-desactivarse).
    const toggleActivo = (id) => {
        const usuario = usuarios.find((u) => u.id === id);
        if (!usuario) return;
        // Nadie se edita a sí mismo desde aquí, y un técnico no toca cuentas
        // de admin — el backend ya lo exige (400/403); esto solo evita la
        // llamada de antemano cuando ya sabemos que se va a rechazar.
        if (usuario.id === perfil?.id || (!esAdminReal && usuario.rol === 'admin')) return;
        const nuevoActivo = !usuario.activo;
        setUsuarios((prev) => prev.map((u) => (u.id === id ? { ...u, activo: nuevoActivo } : u)));
        apiFetch(`/api/auth/admin/usuarios/${id}/activo`, {
            method: 'PATCH',
            body: JSON.stringify({ activo: nuevoActivo }),
        }).catch(() => {
            setUsuarios((prev) => prev.map((u) => (u.id === id ? { ...u, activo: !nuevoActivo } : u)));
        });
    };

    // Alta de un usuario nuevo desde NuevoUsuarioPanel.jsx. El rol ya llega
    // validado (es un IonSelect sobre ROLES_ASIGNABLES, no texto libre como
    // en el IonAlert de antes) — se vuelve a normalizar de todas formas
    // como red de seguridad, con el mismo fallback a 'agricultor' de antes.
    // Devuelve la promesa (antes no la devolvía: NuevoUsuarioPanel.jsx
    // necesita poder `await`-arla para saber si limpiar el formulario o
    // dejar lo escrito — con el IonAlert anterior nadie esperaba nada,
    // el propio Alert se cerraba solo al tocar el botón sin importar el
    // resultado.
    const altaUsuario = ({ nombre, apellidoPaterno, apellidoMaterno, email, password, rol }) => {
        const nombreLimpio = (nombre || '').trim();
        if (!nombreLimpio) return Promise.resolve();
        const rolLimpio = ROLES_ASIGNABLES.includes((rol || '').trim().toLowerCase())
            ? rol.trim().toLowerCase()
            : 'agricultor';
        // Un técnico puede dar de alta técnicos/agricultores, pero nunca
        // otro admin — el backend lo exige igual (403), esto solo da el
        // mensaje al instante sin ir y volver al servidor.
        if (rolLimpio === 'admin' && !esAdminReal) {
            setErrorAlta('Solo un administrador puede dar de alta a otro administrador.');
            return Promise.reject(new Error('rol no permitido'));
        }
        setErrorAlta(null);
        return apiFetch('/api/auth/admin/usuarios', {
            method: 'POST',
            body: JSON.stringify({
                nombre: nombreLimpio,
                apellido_paterno: (apellidoPaterno || '').trim() || null,
                apellido_materno: (apellidoMaterno || '').trim() || null,
                email: (email || '').trim().toLowerCase(),
                password: password || '',
                rol: rolLimpio,
            }),
        })
            .then(() => {
                cargarUsuarios();
                setMostrarAlta(false);
                avisoOk('Usuario dado de alta.');
            })
            .catch((err) => {
                setErrorAlta(err.status === 409
                    ? 'Ese correo ya tiene una cuenta.'
                    : (err.data?.detalle && Object.values(err.data.detalle)[0]?.[0]) || 'No se pudo dar de alta.');
                throw err;
            });
    };

    // Edición de un usuario existente (PATCH /api/auth/admin/usuarios/<id>).
    //
    // Se manda SOLO lo que cambió, no el formulario entero. Dos motivos: el
    // endpoint es un PATCH y así se comporta como tal, y sobre todo el correo
    // —que es identidad de acceso— no se toca si no se tocó, así que reenviarlo
    // igual no dispara la comprobación de duplicado ni queda registrado en
    // auditoría como si hubiera cambiado.
    const guardarUsuario = (u, datos) => {
        const nombreLimpio = (datos.nombre || '').trim();
        if (!nombreLimpio) return;

        const rolLimpio = ROLES_ASIGNABLES.includes((datos.rol || '').trim().toLowerCase())
            ? datos.rol.trim().toLowerCase()
            : u.rol;
        // Mismo aviso inmediato que en el alta: el backend lo rechaza igual
        // (403), pero decirlo aquí ahorra el viaje.
        if (rolLimpio === 'admin' && !esAdminReal) {
            setErrorAlta('Solo un administrador puede asignar el rol de administrador.');
            return;
        }

        const cambios = {};
        const siCambia = (clave, valor) => {
            const antes = u[clave] ?? '';
            if ((valor ?? '') !== antes) cambios[clave] = valor;
        };
        siCambia('nombre', nombreLimpio);
        siCambia('apellido_paterno', (datos.apellidoPaterno || '').trim() || null);
        siCambia('apellido_materno', (datos.apellidoMaterno || '').trim() || null);
        siCambia('email', (datos.email || '').trim().toLowerCase());
        siCambia('rol', rolLimpio);

        if (Object.keys(cambios).length === 0) { cerrarUsuario(u.id); return; }

        setErrorAlta(null);
        apiFetch(`/api/auth/admin/usuarios/${u.id}`, {
            method: 'PATCH',
            body: JSON.stringify(cambios),
        })
            .then(() => { cerrarUsuario(u.id); cargarUsuarios(); })
            .catch((err) => {
                setErrorAlta(
                    err.status === 409 ? 'Ese correo ya tiene una cuenta.'
                        : err.status === 403 ? (err.data?.error ?? 'No tienes permiso para ese cambio.')
                            : err.status === 400 ? (err.data?.error ?? 'Datos inválidos.')
                                : 'No se pudo guardar.',
                );
            });
    };

    // Guardia por ROL, no solo por cuenta. La pestaña ya está oculta para quien
    // no puede entrar (MainTabs), pero la ruta sigue existiendo: sin esto, un
    // enlace directo a /admin cargaría el panel entero.
    //
    // Nota para cuando haya backend: esto solo decide qué se PINTA. El filtro
    // real por rol lo tiene que imponer la API en cada endpoint — el cliente es
    // manipulable y no puede ser la única barrera.
    if (!puedeAdministrar) {
        return (
            <AppLayout title="Administración">
                <RequiereCuenta
                    titulo="Solo para personal"
                    mensaje={esInvitado
                        ? 'Este panel es para el equipo técnico y de administración de SIMDES.'
                        : 'Tu cuenta no tiene acceso a este panel. Pide a un administrador que te dé permiso.'}
                    // Con cuenta ya iniciada, volver al login no arregla nada:
                    // el problema es el permiso, no la sesión.
                    accion={esInvitado}
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Administración" onRefresh={handleRefresh} loading={cargando}>
            {/* KPIs de plataforma */}
            {cargando ? (
                <SkeletonKpis count={puedeAdministrar ? 9 : 7} size="4" />
            ) : (
                <IonGrid style={kpiGridStyle}>
                    <IonRow className="lq-stagger">
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={leafOutline} color="success" value={kpis.parcelas} label="Parcelas" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="primary" value={kpis.proyectos} label="Proyectos" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={flashOutline} color="warning" value={kpis.potencia_fv_kwp?.toFixed(1)} unit="kWp" label="Potencia prop." />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={cashOutline} color="success" value={montoCorto(kpis.inversion_mxn)} label="Inversión" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="medium" value={kpis.reportes} label="Reportes" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={sunnyOutline} color="warning" value={kpis.hsp_promedio} unit="HSP" label="Media región" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={waterOutline} color="primary" value={kpis.et0_region} unit="mm/año" label="ET0 región" />
                        </IonCol>
                        {puedeAdministrar && (
                            <>
                                <IonCol size="4" style={kpiColStyle}>
                                    {/* De las estadísticas y NO de la lista:
                                        estas tarjetas se ven desde todos los
                                        segmentos y la lista solo se pide al
                                        abrir "Usuarios" — se quedaban en 0
                                        hasta que alguien entraba a esa
                                        pestaña. */}
                                    <KpiCard icon={peopleOutline} color="primary" value={kpis.usuarios} label="Usuarios" />
                                </IonCol>
                                <IonCol size="4" style={kpiColStyle}>
                                    <KpiCard icon={peopleOutline} color="success" value={kpis.usuarios_activos} label="Activos" />
                                </IonCol>
                            </>
                        )}
                    </IonRow>
                </IonGrid>
            )}

            {/* Toolbar de segmentos: divide operación / usuarios / auditoría según el rol */}
            <IonToolbar>
                <IonSegment
                    value={segmento}
                    // `startTransition`: cambiar de pestaña REMONTA el contenido entero
                    // (PanelDeSegmento usa `key={valor}` para que la animación de
                    // entrada/salida se dispare). Ese remonte es sincrónico y, en
                    // pestañas con lista propia (Candidatos, Catálogo, Agronomía),
                    // pesa lo suficiente como para competir por el hilo principal
                    // justo con la transición CSS del indicador de `ion-segment` —
                    // se veía como el propio indicador saltándose cuadros/frenando
                    // a medio camino ("no está bien animado"), peor cuanto más
                    // trabajo sincrónico dispara el contenido nuevo. Marcando el
                    // cambio de pestaña como transición de baja prioridad, React
                    // deja que el navegador termine de pintar la animación del
                    // indicador antes de comprometer el remonte pesado.
                    onIonChange={(e) => startTransition(() => setSegmento(e.detail.value))}
                >
                    {SEGMENTOS.map((s) => (
                        <IonSegmentButton key={s.value} value={s.value}>
                            {/* Cuántos candidatos hay pendientes de revisar,
                                sin tener que abrir la pestaña para
                                enterarse. Ver el efecto que lo calcula, más
                                arriba.

                                `.seg-icono`/`.seg-insignia` (index.css): la
                                MISMA insignia de pestaña que ya usa
                                MiResumenPage.jsx — ahí está documentado por
                                qué no puede ser un `IonBadge` colgado de la
                                esquina como la campana de avisos
                                (AppHeader.jsx): `ion-segment` recorta con
                                `contain: paint` en su propio `:host` y ese
                                recorte no se destapa desde fuera del todo. */}
                            <span className="seg-icono">
                                <IonIcon icon={s.icon} />
                                {/* Montada SIEMPRE que la pestaña sea "candidatos", nunca
                                    condicionada al número — así el `:has(.seg-insignia)`
                                    de index.css (que le quita el recorte a la pestaña)
                                    queda resuelto desde el primer pintado, y no cambia el
                                    contain/overflow de la toolbar justo cuando el conteo
                                    real llega del servidor. Lo que sí varía con el dato
                                    es solo el contenido/visibilidad, nunca la presencia. */}
                                {s.value === 'candidatos' && (
                                    <span
                                        className="seg-insignia"
                                        style={{ visibility: totalCandidatosPendientes > 0 ? 'visible' : 'hidden' }}
                                    >
                                        {totalCandidatosPendientes > 0 ? totalCandidatosPendientes : 0}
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

            {/* Solo el contenido de la pestaña se mueve al cambiar: los
                indicadores de arriba y la barra de pestañas se quedan.
                Ver components/PanelDeSegmento.jsx. */}
            <PanelDeSegmento valor={segmento} orden={ordenSegmentos}>
                {/* Operación: proyectos, cultivos, municipios, catálogo (técnico + admin) */}
                {segmento === 'operacion' && (
                    cargando ? (
                        <>
                            {/* Esqueletos CON LA FORMA de cada gráfica, no renglones
                                de lista: el hueco queda reservado con la silueta
                                correcta y la página no da un salto al llegar los
                                datos. El del catálogo sí es una lista, porque lo
                                que llega ahí es una lista. */}
                            <EsqueletoGrafica tipo="dona" titulo="Proyectos por estado" />
                            <EsqueletoGrafica tipo="barras" titulo="Parcelas por cultivo" filas={4} />
                            <EsqueletoGrafica tipo="barras" titulo="Parcelas por municipio" filas={4} />
                            <EsqueletoGrafica tipo="dispersion" titulo="Superficie contra potencia propuesta" />
                        </>
                    ) : (
                        <>
                            {/* Dona: los estados de un proyecto SÍ son una partición
                                (un proyecto está en uno y solo uno), que es la única
                                situación en que un pastel dice algo. */}
                            <IonList inset>
                                <Dona datos={proyectosPorEstado} titulo="Proyectos por estado" />
                            </IonList>

                            {/* Barras y no pastel: un municipio puede tener muchas
                                parcelas y lo que se compara es entre municipios, no
                                la parte que cada uno ocupa de un todo. */}
                            <IonList inset>
                                <BarrasCategoria
                                    datos={porCultivo}
                                    claveEtiqueta="cultivo"
                                    titulo="Parcelas por cultivo"
                                />
                            </IonList>

                            <IonList inset>
                                <BarrasCategoria
                                    datos={porMunicipio}
                                    claveEtiqueta="municipio"
                                    titulo="Parcelas por municipio"
                                />
                            </IonList>

                            <IonList inset>
                                <Tendencia
                                    titulo="Altas por mes (últimos 12)"
                                    series={[
                                        { nombre: 'Parcelas', datos: tendencias.parcelas },
                                        { nombre: 'Proyectos', datos: tendencias.proyectos },
                                    ]}
                                />
                            </IonList>

                            <IonList inset>
                                <Dispersion
                                    titulo="Superficie contra potencia propuesta"
                                    puntos={dispersion.puntos}
                                    regresion={dispersion.regresion}
                                    // Cuántos proyectos hay DETRÁS: por encima de unos
                                    // miles el servidor manda la nube agregada en celdas,
                                    // y contar los puntos recibidos diría "2 333
                                    // proyectos" habiendo medio millón.
                                    total={dispersion.total}
                                    agregado={dispersion.agregado}
                                    ejeX="Superficie (ha)"
                                    ejeY="kWp"
                                />
                            </IonList>
                        </>
                    )
                )}

                {segmento === 'usuarios' && puedeAdministrar && verEliminadosUsuarios && (
                    cargandoUsuariosElim ? (
                        // Las piezas que va a tener de verdad: casilla para
                        // seleccionar, chip de estado y los botones de restaurar
                        // y borrar. Sin ellas la pantalla daba un salto al cargar
                        // y aparecían controles de la nada.
                        <SkeletonList
                            title="Usuarios eliminados"
                            rows={2}
                            seleccionable
                            chip
                            acciones={2}
                        />
                    ) : (
                        <>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Usuarios eliminados</IonLabel>
                                {/* SIEMPRE en el árbol, deshabilitado si no hay nada
                                    que marcar — no condicionado a que existan filas.
                                    Antes el botón entraba y salía del header según
                                    `items.length`, y ese hijo de más o de menos
                                    reacomodaba el flex del header entero: la
                                    etiqueta ("Usuarios eliminados") se veía saltar
                                    de sitio justo cuando llegaban los datos.
                                    Reportado tal cual: "el layout o el contenido se
                                    mueve... solo con los que tienen [este] panel". */}
                                <IonButton
                                    disabled={paginaUsuariosElim.items.length === 0}
                                    onClick={() => selUsuariosElim.alternarTodos(paginaUsuariosElim.items.map((u) => u.id))}
                                >
                                    <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                    {paginaUsuariosElim.items.length > 0 && selUsuariosElim.cantidad === paginaUsuariosElim.items.length ? 'Ninguno' : 'Todos'}
                                </IonButton>
                                <IonButton onClick={() => setVerEliminadosUsuarios(false)}>
                                    <IonIcon slot="start" icon={eyeOutline} />
                                    Ver activos
                                </IonButton>
                            </IonListHeader>
                            {usuariosElim.length === 0 && (
                                <ListaVacia>No hay usuarios eliminados.</ListaVacia>
                            )}
                            {/* De uno en uno, como el resto de listas de la
                                aplicación. Ver utils/entradaEscalonada.js. */}
                            {paginaUsuariosElim.items.map((u, i) => (
                                <IonItem key={u.id} className="lq-enter" style={retrasoEntrada(i)} lines={i === paginaUsuariosElim.items.length - 1 ? 'none' : 'full'}>
                                    <IonCheckbox
                                        slot="start"
                                        checked={selUsuariosElim.estaMarcado(u.id)}
                                        onIonChange={() => selUsuariosElim.alternar(u.id)}
                                        aria-label={`Seleccionar a ${u.nombre}`}
                                    />
                                    <IonLabel>
                                        <h3 style={{ fontWeight: 600 }}>{u.nombre}</h3>
                                        <IonNote>{u.email}</IonNote>
                                    </IonLabel>
                                    <IonButtons slot="end">
                                        <IonButton onClick={() => restaurarUsuario(u)}>
                                            <IonIcon slot="start" icon={refreshOutline} />
                                            Restaurar
                                        </IonButton>
                                        <IonButton color="danger" onClick={() => eliminarUsuarioPermanente(u)}>
                                            <IonIcon slot="start" icon={trashOutline} />
                                            Eliminar
                                        </IonButton>
                                    </IonButtons>
                                </IonItem>
                            ))}
                            <Paginador
                                meta={paginaUsuariosElim.meta}
                                onPagina={paginaUsuariosElim.irAPagina}
                                etiqueta="usuarios eliminados"
                            />
                        </IonList>
                        {/* FUERA del IonList: `ion-list` clipa (`contain`/
                            `overflow: hidden` de fábrica de Ionic) y rompe el
                            `position: sticky` de dentro — ver el comentario
                            largo en MiParcelasPage.jsx. */}
                        <BarraSeleccionMasiva
                            cantidad={selUsuariosElim.cantidad}
                            onCancelar={selUsuariosElim.limpiar}
                            acciones={[{
                                clave: 'restaurar',
                                etiqueta: `Restaurar (${selUsuariosElim.cantidad})`,
                                icono: refreshOutline,
                                color: 'primary',
                                fill: 'outline',
                                onClick: restaurarUsuariosMasivo,
                            }, {
                                clave: 'permanente',
                                etiqueta: `Eliminar para siempre (${selUsuariosElim.cantidad})`,
                                icono: trashOutline,
                                color: 'danger',
                                onClick: eliminarUsuariosPermanenteMasivo,
                            }]}
                        />
                        </>
                    )
                )}

                {segmento === 'usuarios' && puedeAdministrar && !verEliminadosUsuarios && (
                    cargandoUsuarios ? (
                        <>
                            {/* La dona va primero, así que su hueco también. */}
                            <EsqueletoGrafica tipo="dona" titulo="Usuarios por rol" />
                            <SkeletonList title="Usuarios" rows={4} icono chip acciones={2} />
                        </>
                    ) : (
                        <>
                        {/* CUÁNTOS Y DE QUÉ CLASE, antes de la lista.
                            La pestaña abría directamente con la lista, y una
                            lista no dice de un vistazo cuánta gente hay ni de
                            qué tipo — hay que contarla, y con varias páginas ni
                            eso. El dato ya venía del servidor (`por_rol`) y no
                            se estaba pintando: sabíamos el reparto y no lo
                            enseñábamos. */}
                        {porRol.length > 0 && (
                            <IonList inset>
                                <Dona
                                    datos={porRol}
                                    claveEtiqueta="rol"
                                    titulo="Usuarios por rol"
                                    // Un rol no es un estado: se colorea por
                                    // posición con la paleta categórica.
                                    color="serie"
                                    unidad="persona"
                                    unidadPlural="personas"
                                />
                            </IonList>
                        )}
                        {/* Registrados/invitados/todos — píldoras y no un
                            IonSegment (mismo criterio que el selector de
                            recurso del catálogo, ver el comentario grande
                            junto a `filtro-pildoras` más abajo): esto FILTRA
                            la lista de abajo, no navega a otra pantalla, y
                            un segundo IonSegment apilado sobre el de arriba
                            competiría con él. */}
                        <div className="filtro-pildoras" role="tablist" aria-label="Tipo de cuenta">
                            {[
                                { valor: 'registrados', etiqueta: 'Registrados' },
                                { valor: 'invitados', etiqueta: 'Invitados' },
                                { valor: 'todos', etiqueta: 'Todos' },
                            ].map(({ valor, etiqueta }) => (
                                <button
                                    key={valor}
                                    type="button"
                                    role="tab"
                                    aria-selected={filtroTipoUsuarios === valor}
                                    className={`pildora${filtroTipoUsuarios === valor ? ' pildora--activa' : ''}`}
                                    onClick={() => cambiarTipoUsuarios(valor)}
                                >
                                    {etiqueta}
                                </button>
                            ))}
                        </div>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Usuarios</IonLabel>
                                {/* Siempre presente, deshabilitado sin nada que
                                    marcar — ver el comentario gemelo en "Usuarios
                                    eliminados": un botón que entra y sale del header
                                    reacomoda el flex y mueve la etiqueta. */}
                                <IonButton
                                    disabled={usuariosSeleccionables.length === 0}
                                    onClick={() => selUsuarios.alternarTodos(usuariosSeleccionables)}
                                >
                                    <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                    {usuariosSeleccionables.length > 0 && selUsuarios.cantidad === usuariosSeleccionables.length ? 'Ninguno' : 'Todos'}
                                </IonButton>
                                <IonButton onClick={() => setVerEliminadosUsuarios(true)}>
                                    <IonIcon slot="start" icon={eyeOffOutline} />
                                    Eliminados
                                </IonButton>
                                {/* Cambia de contexto al abrirse, mismo criterio que
                                    "Nuevo" en Catálogo: "Dar de alta" pasa a "Cerrar",
                                    y las dos formas de cerrar (este botón y "Cancelar"
                                    dentro del panel) pasan por el mismo aviso de
                                    descartar cambios. */}
                                <IonButton
                                    onClick={(e) => {
                                        if (mostrarAlta) { altaUsuarioPanelRef.current?.cerrar(); return; }
                                        setMostrarAlta(true);
                                        // Sobre el propio botón, no sobre el panel: es
                                        // un DOM ya pintado en el momento del clic (un
                                        // gesto real del usuario), así que no hay
                                        // temporización que adivinar — nada de efectos
                                        // ni refs al hijo, que fue justo donde fallaron
                                        // los intentos anteriores.
                                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }}
                                >
                                    <IonIcon slot="start" icon={mostrarAlta ? closeOutline : personAddOutline} />
                                    {mostrarAlta ? 'Cerrar' : 'Dar de alta'}
                                </IonButton>
                            </IonListHeader>
                            {/* Junto al botón que lo abre, no al final del listado
                                (reportado: "en usuario ahí sí es un modal culero,
                                usa el panel") — mismo acordeón que EditarUsuarioPanel,
                                ya no el IonAlert de antes. */}
                            <NuevoUsuarioPanel
                                ref={altaUsuarioPanelRef}
                                abierto={mostrarAlta}
                                rolesAsignables={ROLES_ASIGNABLES}
                                puedeAsignarAdmin={esAdminReal}
                                onGuardar={altaUsuario}
                                onCerrar={() => setMostrarAlta(false)}
                                error={errorAlta}
                            />
                            <IonItem lines="full">
                                {/* Sin separadores decorativos (§3): cada dato es su
                                    propio chip, con el número en mono. */}
                                <div className="chain">
                                    <span className="chain__seg">
                                        <span className="mono">{activos}</span>&nbsp;activos
                                    </span>
                                    <span className="chain__seg">
                                        <span className="mono">{inactivos}</span>&nbsp;inactivos
                                    </span>
                                    <span className="chain__seg">
                                        <span className="mono">{totalUsuarios}</span>&nbsp;en total
                                    </span>
                                </div>
                            </IonItem>
                            {usuarios.map((u, i) => {
                                const esUnoMismo = u.id === perfil?.id;
                                const fueraDeAlcance = !esAdminReal && u.rol === 'admin';
                                return (
                                    <Fragment key={u.id}>
                                    <IonItem
                                        className="lq-enter"
                                        style={retrasoEntrada(i)}
                                        lines={i === usuarios.length - 1 ? 'none' : 'full'}
                                        // Pulsar la fila abre la edición — salvo en
                                        // las dos que el servidor va a rechazar de
                                        // todos modos: tu propia cuenta (se cambia
                                        // en Mi Perfil) y, para un técnico, las de
                                        // admin. Sin `button` la fila ni siquiera
                                        // se ilumina, que es como se ve que ahí no
                                        // hay nada que tocar.
                                        button={!esUnoMismo && !fueraDeAlcance}
                                        detail={false}
                                        onClick={(e) => {
                                            if (esUnoMismo || fueraDeAlcance) return;
                                            setErrorAlta(null);
                                            // Se lleva a la FILA, no al panel que se
                                            // despliega debajo — la fila ya tiene su
                                            // tamaño final en este mismo clic, así que
                                            // no depende de que el panel termine de
                                            // animarse para medir bien.
                                            const abriendo = !editando.has(u.id);
                                            alternarUsuario(u.id);
                                            if (abriendo) e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                        }}
                                    >
                                        {!esUnoMismo && !fueraDeAlcance && (
                                            <IonCheckbox
                                                slot="start"
                                                checked={selUsuarios.estaMarcado(u.id)}
                                                onIonChange={(e) => {
                                                    e.stopPropagation();
                                                    selUsuarios.alternar(u.id);
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                                aria-label={`Seleccionar a ${u.nombre}`}
                                            />
                                        )}
                                        <IonLabel>
                                            <h3 style={{ fontWeight: 600 }}>
                                                {u.nombre}{esUnoMismo && <IonNote> (tú)</IonNote>}
                                            </h3>
                                            <IonNote>{u.email}</IonNote>
                                            <div style={{ marginTop: 4 }}>
                                                <IonBadge color={rolColor[u.rol] ?? 'medium'}>
                                                    {ROLES[u.rol]?.label ?? u.rol}
                                                </IonBadge>{' '}
                                                <IonBadge color={u.activo ? 'success' : 'medium'}>
                                                    {u.activo ? 'activo' : 'inactivo'}
                                                </IonBadge>
                                            </div>
                                        </IonLabel>
                                        {/* ── Un solo punto de entrada: los tres
                                            puntos ────────────────────────────────
                                            Antes la fila llevaba un lápiz Y un
                                            interruptor, los dos a la vista: dos
                                            controles distintos compitiendo en el
                                            mismo sitio, y el interruptor además
                                            ejecutaba un alta o baja de cuenta de un
                                            solo toque, sin preguntar.

                                            Con el menú, las acciones se NOMBRAN
                                            ("Editar", "Dar de baja") en vez de
                                            adivinarse por un glifo, caben las que
                                            vengan en el futuro sin ensanchar la
                                            fila, y la destructiva pide confirmación
                                            antes de correr. El glifo sigue la
                                            plataforma: horizontal en iOS, vertical
                                            en Material. */}
                                        {!esUnoMismo && !fueraDeAlcance && (
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                className="sin-medallon"
                                                aria-label={`Acciones de ${u.nombre || u.email}`}
                                                onClick={(ev) => { ev.stopPropagation(); abrirAcciones(u); }}
                                            >
                                                <IonIcon
                                                    slot="icon-only"
                                                    ios={ellipsisHorizontal}
                                                    md={ellipsisVertical}
                                                    color="medium"
                                                />
                                            </IonButton>
                                        )}
                                        {!esUnoMismo && !fueraDeAlcance && (
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                color="danger"
                                                onClick={(e) => { e.stopPropagation(); eliminarUsuario(u); }}
                                                aria-label={`Eliminar a ${u.nombre}`}
                                            >
                                                <IonIcon slot="icon-only" icon={trashOutline} />
                                            </IonButton>
                                        )}
                                    </IonItem>
                                    {/* El panel de edición vive DENTRO de la lista,
                                        justo bajo su fila: se despliega empujando lo
                                        de abajo en vez de tapar la pantalla. Ver
                                        components/EditarUsuarioPanel.jsx.

                                        `key` en el panel: al pasar de editar a una
                                        persona a otra, se REHACE y sus campos nacen
                                        con los valores de quien tocaste. */}
                                    <EditarUsuarioPanel
                                        key={`panel-${u.id}-${editando.has(u.id) ? 'abierto' : 'cerrado'}`}
                                        ref={(el) => {
                                            if (el) panelesUsuarioRef.current.set(u.id, el);
                                            else panelesUsuarioRef.current.delete(u.id);
                                        }}
                                        usuario={editando.has(u.id) ? u : null}
                                        rolesAsignables={ROLES_ASIGNABLES}
                                        puedeAsignarAdmin={esAdminReal}
                                        error={errorAlta}
                                        onCerrar={() => { cerrarUsuario(u.id); setErrorAlta(null); }}
                                        onGuardar={(datos) => guardarUsuario(u, datos)}
                                    />
                                </Fragment>
                                );
                            })}
                            <Paginador
                                meta={metaUsuarios}
                                onPagina={setPaginaUsuarios}
                                etiqueta="usuarios"
                            />
                        </IonList>
                        {/* FUERA del IonList: ver el comentario largo sobre
                            `position: sticky` en MiParcelasPage.jsx. */}
                        <BarraSeleccionMasiva
                            cantidad={selUsuarios.cantidad}
                            onCancelar={selUsuarios.limpiar}
                            acciones={[{
                                clave: 'eliminar',
                                etiqueta: `Eliminar (${selUsuarios.cantidad})`,
                                icono: trashOutline,
                                color: 'danger',
                                onClick: eliminarUsuariosMasivo,
                            }]}
                        />
                        </>
                    )
                )}

                {/* Catálogo: bombas / paneles / controladores, con su propia
                    vista de "Eliminados" (soft delete) — admin y técnico. */}
                {(segmento === 'catalogo' || segmento === 'agronomia') && puedeAdministrar && (
                    <>
                        {/* ── Elegir recurso: píldoras, no un segundo segmento ────
                            Había un `IonSegment` DENTRO del segmento principal. Dos
                            barras de pestañas apiladas, con la misma forma y el
                            mismo subrayado, compiten entre sí: no se ve cuál manda
                            sobre cuál, y la de abajo parece que va a cambiar de
                            pantalla igual que la de arriba.

                            Son cosas distintas y ahora se ven distintas: arriba
                            NAVEGAS entre secciones; aquí FILTRAS qué parte del
                            catálogo estás mirando. Filtrar es lo que hacen las
                            píldoras —el mismo gesto que los chips que ya usa la app
                            para contar activos e inactivos—, así que reusa un
                            vocabulario que ya existe en vez de traer otro.

                            Y llevan el CONTEO: el número es la mitad de la
                            información cuando administras un catálogo, y antes
                            había que entrar en cada pestaña para saberlo. */}
                        <div className="filtro-pildoras" role="tablist"
                             aria-label={segmento === 'agronomia' ? 'Parámetro agronómico' : 'Recurso del catálogo'}>
                            {recursosDe(ambitoRecursos).map(([clave, { titulo }]) => (
                                <button
                                    key={clave}
                                    type="button"
                                    role="tab"
                                    aria-selected={recursoActivo === clave}
                                    className={`pildora${recursoActivo === clave ? ' pildora--activa' : ''}`}
                                    onClick={() => {
                                        setCatalogoRecurso(clave);
                                        setPaginaCatalogo(1);
                                        setFiltroMaterial('');
                                        if (!tieneCicloDeBaja(clave)) setVerEliminadosCatalogo(false);
                                    }}
                                >
                                    <IonIcon icon={iconoRecurso(clave)} aria-hidden="true" />
                                    {titulo}
                                    {catalogo?.[clave] != null && (
                                        <span className="pildora__cuenta mono">{catalogo[clave]}</span>
                                    )}
                                </button>
                            ))}
                        </div>

                        {/* Filtro por material — SOLO en los recursos que lo
                            declaran (hoy, únicamente Accesorios: bombas,
                            paneles y controladores no mezclan clases de
                            producto bajo el mismo recurso). Mismo patrón que
                            "Tipo de producto" en la pestaña Candidatos, y
                            server-side + paginado, no recortado en memoria:
                            `cambiarFiltroMaterial` vuelve a la página 1
                            porque el filtro cambia QUÉ hay, no dónde ir. */}
                        {RECURSOS_CATALOGO[recursoActivo].filtroMaterial && (
                            <IonList inset>
                                <IonItem lines="none">
                                    <IonSelect
                                        label="Material"
                                        labelPlacement="start"
                                        interface="action-sheet"
                                        cancelText="Cancelar"
                                        value={filtroMaterial}
                                        placeholder="Todos"
                                        onIonChange={(e) => cambiarFiltroMaterial(e.detail.value)}
                                    >
                                        <IonSelectOption value="">Todos</IonSelectOption>
                                        {RECURSOS_CATALOGO[recursoActivo].filtroMaterial.map(({ valor, label }) => (
                                            <IonSelectOption key={valor} value={valor}>{label}</IonSelectOption>
                                        ))}
                                    </IonSelect>
                                </IonItem>
                            </IonList>
                        )}

                        {cargandoCatalogo ? (
                            <SkeletonList
                                title={RECURSOS_CATALOGO[recursoActivo].titulo}
                                rows={4}
                                seleccionable
                                icono
                                chip
                                acciones={1}
                            />
                        ) : (
                            <IonList inset className="admin-catalogo-lista">
                                <IonListHeader>
                                    <IonLabel className="admin-seccion-titulo">
                                        <IonIcon icon={iconoRecurso(recursoActivo)} aria-hidden="true" />
                                        {RECURSOS_CATALOGO[recursoActivo].titulo}
                                        {catalogo?.[catalogoRecurso] != null && (
                                            <span className="admin-seccion-cuenta mono">{catalogo[catalogoRecurso]}</span>
                                        )}
                                    </IonLabel>
                                    {/* Los cinco recursos tienen papelera. En los
                                        agronómicos hay además un paso previo:
                                        desactivarlos los saca del selector sin
                                        moverlos de sitio, y eso vive en el panel de
                                        cada uno. */}
                                    {/* SIEMPRE presente, deshabilitado sin filas que
                                        marcar — no condicionado a `catalogoItems.
                                        length`. Este es el header que MÁS cambia de
                                        recurso por sesión (Bombas/Paneles/
                                        Controladores/cada parámetro agronómico), y
                                        cada cambio pasa un instante por lista vacía
                                        antes de llenarse: con el botón entrando y
                                        saliendo del header en cada uno, el flex se
                                        reacomodaba y la etiqueta ("Cultivos y Kc",
                                        etc.) se veía saltar de sitio — justo lo
                                        reportado. Ver el mismo criterio en los
                                        headers de "Usuarios"/"Usuarios eliminados". */}
                                    <IonButton
                                        disabled={catalogoItems.length === 0}
                                        onClick={() => selCatalogo.alternarTodos(catalogoItems.map((it) => it.id))}
                                    >
                                        <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                        {catalogoItems.length > 0 && selCatalogo.cantidad === catalogoItems.length ? 'Ninguno' : 'Todos'}
                                    </IonButton>
                                    {tieneCicloDeBaja(recursoActivo) && (
                                        <IonButton onClick={() => { setVerEliminadosCatalogo((v) => !v); setPaginaCatalogo(1); }}>
                                            <IonIcon slot="start" icon={verEliminadosCatalogo ? eyeOutline : eyeOffOutline} />
                                            {verEliminadosCatalogo ? 'Ver activos' : 'Eliminados'}
                                        </IonButton>
                                    )}
                                    {!verEliminadosCatalogo && sePuedeCrear(catalogoRecurso) && (
                                        // Cambia de contexto al abrirse: "Nuevo" pasa
                                        // a "Cerrar", y cerrar por aquí pasa por el
                                        // MISMO aviso de descartar cambios que la X y
                                        // "Cancelar" de adentro del panel (ver
                                        // CatalogoItemPanel.jsx::useImperativeHandle)
                                        // — dos caminos para cerrar, un solo criterio.
                                        <IonButton
                                            onClick={(e) => {
                                                if (altaCatalogoAbierta) { altaPanelRef.current?.cerrar(); return; }
                                                setAltaCatalogoAbierta(true);
                                                // Sobre el botón mismo — ver el mismo
                                                // comentario en el de Usuarios más arriba.
                                                e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            }}
                                        >
                                            <IonIcon slot="start" icon={altaCatalogoAbierta ? closeOutline : addOutline} />
                                            {altaCatalogoAbierta ? 'Cerrar' : 'Nuevo'}
                                        </IonButton>
                                    )}
                                    {/* Solo en los 4 recursos de EQUIPO
                                        (bomba/panel/controlador/accesorio):
                                        agronomía y parámetros no tienen
                                        `tipoProducto`, no pasan por
                                        Candidatos. Oculto en la papelera —
                                        buscar candidatos nuevos mientras se
                                        mira lo eliminado no tiene sentido. */}
                                    {!verEliminadosCatalogo && RECURSOS_CATALOGO[recursoActivo].tipoProducto && (() => {
                                        const claveEsta = claveCategoria(RECURSOS_CATALOGO[recursoActivo].tipoProducto);
                                        const buscandoEsta = busquedaTiendas.buscando(claveEsta);
                                        // Cada clic hace UNA consulta y para; si el
                                        // servidor dijo que quedan más, el botón lo
                                        // dice ("Seguir buscando") en vez de parecer
                                        // que vuelve a empezar de cero.
                                        const quedan = busquedaTiendas.estadoDe(claveEsta)?.diagnostico?.quedan;
                                        return (
                                            <LqBtn
                                                icon={searchOutline}
                                                loading={buscandoEsta}
                                                // `keepLabel`: sin él, LqBtn oculta la etiqueta
                                                // entera durante la carga y deja solo el ícono
                                                // vuelto spinner (§6) — junto a "Todos" /
                                                // "Eliminados" / "Nuevo", ese ícono solo se
                                                // perdía en la fila y se leía como que el botón
                                                // había desaparecido. Reportado tal cual, con
                                                // captura: "lo óptimo sería que diga Buscando...
                                                // con animación y todo".
                                                keepLabel
                                                onClick={() => buscarCategoria(RECURSOS_CATALOGO[recursoActivo].tipoProducto)}
                                                aria-label={`Buscar candidatos nuevos de ${RECURSOS_CATALOGO[recursoActivo].titulo}`}
                                            >
                                                {buscandoEsta ? 'Buscando…' : (quedan > 0 ? 'Seguir buscando' : 'Buscar')}
                                            </LqBtn>
                                        );
                                    })()}
                                </IonListHeader>
                                {/* El paso a paso de "Buscar" (arriba), bajo
                                    la cabecera y no dentro de ella: mismo
                                    lugar que ocupa en EnlacesProducto.jsx
                                    para "Buscar más tiendas" — una nota
                                    colgada de lo que la disparó, no un
                                    elemento más de la cabecera. */}
                                {!verEliminadosCatalogo && RECURSOS_CATALOGO[recursoActivo].tipoProducto && (
                                    <EstadoBusquedaTiendas
                                        sustantivo="candidato"
                                        genero="m"
                                        {...(busquedaTiendas.estadoDe(
                                            claveCategoria(RECURSOS_CATALOGO[recursoActivo].tipoProducto)) || {})}
                                        onCerrar={() => busquedaTiendas.limpiar(
                                            claveCategoria(RECURSOS_CATALOGO[recursoActivo].tipoProducto))}
                                    />
                                )}
                                {/* Junto al botón que lo abre, no al final del
                                    listado — reportado: "las otras secciones
                                    [a diferencia de Usuarios] abren hasta bien
                                    abajo, no abajo del botón". Antes vivía al
                                    final (para "adelantar" dónde iba a aparecer
                                    el ítem nuevo), pero con una lista larga eso
                                    era abrir un formulario fuera de la pantalla. */}
                                {!verEliminadosCatalogo && sePuedeCrear(catalogoRecurso) && (
                                    <CatalogoItemPanel
                                        // Sin el sufijo abierto/cerrado que traía
                                        // antes: cambiar el key en cada apertura
                                        // REMONTABA el panel entero (nodo nuevo, sin
                                        // "antes" del que animar) — la transición
                                        // CSS de abrir/cerrar no se veía nunca.
                                        // CatalogoItemPanel.jsx ya resetea el
                                        // formulario a mano al cerrar/guardar, así
                                        // que no hace falta el remonte para partir
                                        // limpio la próxima vez.
                                        key={`alta-${recursoActivo}`}
                                        ref={altaPanelRef}
                                        abierto={altaCatalogoAbierta}
                                        titulo={RECURSOS_CATALOGO[recursoActivo].nuevoTitulo}
                                        // Solo el alta de Parámetros pide más campos que su
                                        // edición (clave/escenario/unidad, la identidad que
                                        // nace aquí) — ver catalogoCampos.data.js.
                                        campos={RECURSOS_CATALOGO[recursoActivo].camposAlta ?? RECURSOS_CATALOGO[recursoActivo].campos}
                                        item={null}
                                        onGuardar={(datos) => guardarItemCatalogo(datos, null)}
                                        onCerrar={() => setAltaCatalogoAbierta(false)}
                                    />
                                )}
                                {catalogoItems.length === 0 && (
                                    <ListaVacia
                                        icono={iconoRecurso(recursoActivo)}
                                        detalle={verEliminadosCatalogo || !sePuedeCrear(catalogoRecurso)
                                            ? null
                                            : 'Con "Nuevo", o dejando que "Buscar candidatos" los encuentre en la web.'}
                                    >
                                        {verEliminadosCatalogo
                                            ? 'Nada en la papelera.'
                                            : `Todavía no hay ${RECURSOS_CATALOGO[recursoActivo].titulo.toLowerCase()}.`}
                                    </ListaVacia>
                                )}
                                {catalogoItems.map((item, i) => (
                                    <Fragment key={item.id}>
                                    <IonItem
                                        className="lq-enter"
                                        style={retrasoEntrada(i)}
                                        lines={i === catalogoItems.length - 1 ? 'none' : 'full'}
                                        button={!verEliminadosCatalogo}
                                        detail={false}
                                        onClick={(e) => {
                                            if (verEliminadosCatalogo) return;
                                            // Se lleva a la FILA, no al panel que se
                                            // despliega debajo — mismo motivo que en
                                            // Usuarios: la fila ya tiene su tamaño
                                            // final en este clic.
                                            const abriendo = !itemsCatalogoAbiertos.has(item.id);
                                            alternarItemCatalogo(item.id);
                                            if (abriendo) e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                        }}
                                    >
                                        <IonCheckbox
                                            slot="start"
                                            checked={selCatalogo.estaMarcado(item.id)}
                                            onIonChange={(e) => { e.stopPropagation(); selCatalogo.alternar(item.id); }}
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={`Seleccionar ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                        />
                                        {/* Círculo tintado con el icono del recurso
                                            (bomba/panel/cultivo…) — el mismo primitivo
                                            `.ident-ic` que ya usan otras listas. Da
                                            "de qué es esta fila" de un vistazo sin
                                            leer. Verde para lo agronómico, malva para
                                            los parámetros, primario para el equipo. */}
                                        <span
                                            slot="start"
                                            aria-hidden="true"
                                            className={`ident-ic${esAgronomico ? ' ident-ic--success' : esParametro ? ' ident-ic--secondary' : ''}`}
                                        >
                                            <IonIcon icon={iconoRecurso(recursoActivo)} />
                                        </span>
                                        <IonLabel>
                                            <h3 style={{ fontWeight: 600 }}>
                                                {RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}
                                            </h3>
                                            {/* Precio COMPARADO, no un número suelto: de
                                                cuántas tiendas sale, cuánto se ahorra
                                                eligiendo la más barata y si alguna trae
                                                descuento. Sin esto la tabla enseñaba un
                                                precio sin decir de dónde salía. */}
                                            {esAgronomico || esParametro ? (
                                                <ResumenAgronomico recurso={recursoActivo} item={item} />
                                            ) : (
                                                <ResumenPrecios item={item} />
                                            )}
                                            {/* Estado de un vistazo, en chip tintado
                                                (§13), no en texto de color. Solo el
                                                equipo lo tiene; solo se pinta el más
                                                relevante, no una fila de chips. */}
                                            {!esAgronomico && !esParametro && !verEliminadosCatalogo && (() => {
                                                if (item.descontinuado) {
                                                    return <IonChip outline className="chip-tint chip-tint--warning"><IonLabel>Descontinuada</IonLabel></IonChip>;
                                                }
                                                if (item.riesgo_stock) {
                                                    return <IonChip outline className="chip-tint chip-tint--warning"><IonLabel>Puede agotarse</IonLabel></IonChip>;
                                                }
                                                if ((item.enlaces?.length ?? 0) === 0) {
                                                    return <IonChip outline className="chip-tint"><IonLabel>Sin tienda</IonLabel></IonChip>;
                                                }
                                                return null;
                                            })()}
                                            {/* Solo donde "activo" EXISTE de verdad
                                                (cultivo/método de riego, ver
                                                sePuedeDesactivar) — `esAgronomico` y
                                                no `!item.activo` a secas. Parámetros
                                                del cálculo no tiene esa columna en el
                                                backend (ver ParametroIngenieria en
                                                calculos/modelos_parametro.py):
                                                `item.activo` ahí siempre era
                                                `undefined`, así que TODO parámetro se
                                                veía "inactivo" sin que ninguno lo
                                                estuviera. Reportado tal cual: "no
                                                estoy seguro de si se usan todos los
                                                valores". */}
                                            {esAgronomico && !item.activo && !verEliminadosCatalogo && (
                                                <div style={{ marginTop: 4 }}>
                                                    <IonBadge color="medium">inactivo</IonBadge>
                                                </div>
                                            )}
                                        </IonLabel>
                                        {verEliminadosCatalogo ? (
                                            <IonButtons slot="end">
                                                <IonButton onClick={() => restaurarCatalogoItem(item)}>
                                                    <IonIcon slot="start" icon={refreshOutline} />
                                                    Restaurar
                                                </IonButton>
                                                <IonButton color="danger" onClick={() => eliminarCatalogoItemPermanente(item)}>
                                                    <IonIcon slot="start" icon={trashOutline} />
                                                    Eliminar
                                                </IonButton>
                                            </IonButtons>
                                        ) : esAgronomico || esParametro ? (
                                            // Sin "Tiendas" — no tienen enlaces de
                                            // compra. Cultivo/método además tienen
                                            // papelera: el paso previo, desactivarlo
                                            // para que nadie más lo elija, es el
                                            // interruptor `activo` del formulario, que
                                            // se toca abriendo el renglón. Parámetros
                                            // no tiene ni ese paso ni papelera —el botón
                                            // de aquí ya es el borrado final, ver
                                            // `eliminarCatalogoItem`.
                                            <IonButton
                                                slot="end"
                                                fill="clear"
                                                color="danger"
                                                onClick={(e) => { e.stopPropagation(); eliminarCatalogoItem(item); }}
                                                aria-label={`Eliminar ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                            >
                                                <IonIcon slot="icon-only" icon={trashOutline} />
                                            </IonButton>
                                        ) : (
                                            <>
                                                {/* Contador DISTINTO de "Tiendas (N)" —
                                                    ese es cuántas ya están aprobadas, este
                                                    es cuántas encontró "Buscar más
                                                    tiendas" y todavía nadie decidió.
                                                    Reportado tal cual: "aunque salieron
                                                    resultados no se actualizó el número
                                                    de tienda" — no tenía por qué: lo que
                                                    faltaba era ESTE chip, aparte, no que
                                                    el otro cambiara solo. Va ANTES del de
                                                    "Tiendas" (lo empuja) para que sea lo
                                                    primero que se note en la fila — es la
                                                    fila que necesita una decisión. Mismo
                                                    destino: al tocarlo se abre la misma
                                                    sección, que es donde ya vive "Por
                                                    revisar" (EnlacesProducto.jsx). */}
                                                {item.candidatos_pendientes > 0 && (
                                                    <IonChip
                                                        slot="end"
                                                        button
                                                        outline
                                                        className="chip-tint chip-tint--warning"
                                                        onClick={(e) => { e.stopPropagation(); alternarEnlaces(item.id); }}
                                                        aria-label={`${item.candidatos_pendientes} tienda${item.candidatos_pendientes === 1 ? '' : 's'} nueva${item.candidatos_pendientes === 1 ? '' : 's'} por aprobar, de ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                                    >
                                                        <IonIcon icon={eyeOutline} aria-hidden="true" />
                                                        <IonLabel>
                                                            {item.candidatos_pendientes} por aprobar
                                                        </IonLabel>
                                                    </IonChip>
                                                )}
                                                <IonButton
                                                    slot="end"
                                                    fill="clear"
                                                    onClick={(e) => { e.stopPropagation(); alternarEnlaces(item.id); }}
                                                    aria-label={`Tiendas de ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                                >
                                                    <IonIcon slot="start" icon={storefrontOutline} />
                                                    {/* Con palabra y no solo el número:
                                                        un "1" suelto junto a un icono no
                                                        dice que ahí se agregan tiendas, y
                                                        se reportó no encontrar dónde
                                                        hacerlo. */}
                                                    Tiendas ({item.enlaces?.length ?? 0})
                                                </IonButton>
                                                {/* Con `keepLabel`: sin él, LqBtn deja SOLO
                                                    el ícono vuelto spinner (§6), y en esta fila
                                                    —junto a "Tiendas (N)" y demás texto— ese
                                                    ícono suelto se leía como que el botón
                                                    había desaparecido, aunque el detalle ya
                                                    esté contado abajo en EstadoBusquedaTiendas.
                                                    Reportado con captura: "lo óptimo sería que
                                                    diga Buscando... con animación y todo". */}
                                                <LqBtn
                                                    slot="end"
                                                    fill="clear"
                                                    icon={searchOutline}
                                                    loading={busquedaTiendas.buscando(claveTiendas(recursoActivo, item.id))}
                                                    keepLabel
                                                    disabled={!item.modelo}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        buscarMasTiendasDeProducto(recursoActivo, item);
                                                    }}
                                                    aria-label={`Buscar más tiendas de ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                                    label={busquedaTiendas.buscando(claveTiendas(recursoActivo, item.id)) ? 'Buscando…' : 'Buscar más tiendas'}
                                                />
                                                <IonButton
                                                    slot="end"
                                                    fill="clear"
                                                    color="danger"
                                                    onClick={(e) => { e.stopPropagation(); eliminarCatalogoItem(item); }}
                                                    aria-label="Eliminar"
                                                >
                                                    <IonIcon slot="icon-only" icon={trashOutline} />
                                                </IonButton>
                                            </>
                                        )}
                                    </IonItem>

                                    {/* Por dónde va la búsqueda, y qué salió.
                                        Bajo SU fila y no en un toast: el paso
                                        a paso dura los segundos que dura la
                                        búsqueda, y el porqué de un cero es
                                        demasiado para un aviso que se
                                        desvanece. Ver EstadoBusquedaTiendas. */}
                                    <EstadoBusquedaTiendas
                                        {...(busquedaTiendas.estadoDe(
                                            claveTiendas(recursoActivo, item.id)) || {})}
                                        onCerrar={() => busquedaTiendas.limpiar(claveTiendas(recursoActivo, item.id))}
                                    />

                                    {/* Tiendas donde comprarlo — se despliegan bajo
                                        su fila, sin tapar la lista (mismo criterio
                                        que el panel de edición de abajo).
                                    
                                        NO va envuelto en <IonItem>: ion-item
                                        maqueta su contenido con flex dentro de su
                                        shadow DOM y con una altura mínima propia,
                                        así que RECORTABA este bloque —lista de
                                        tiendas, formulario y todo— y parecía que
                                        los enlaces no existían. El panel de
                                        edición de abajo tampoco va envuelto, por
                                        lo mismo. */}
                                    {!verEliminadosCatalogo && enlacesAbiertos.has(item.id) && (
                                        <FilaDesplegable titulo="Tiendas" onCerrar={() => alternarEnlaces(item.id)}>
                                            <EnlacesProducto
                                                recurso={recursoActivo}
                                                producto={item}
                                                onCambio={cargarCatalogo}
                                            />
                                        </FilaDesplegable>
                                    )}

                                    {/* Panel de EDICIÓN, bajo su propia fila. Ver
                                        components/CatalogoItemPanel.jsx: era un
                                        modal y tapaba el listado para editar una de
                                        sus filas. */}
                                    <CatalogoItemPanel
                                        // Mismo motivo que el panel de alta más
                                        // arriba: sin el sufijo abierto/cerrado, para
                                        // que la animación de abrir/cerrar sí se vea.
                                        key={`cat-${recursoActivo}-${item.id}`}
                                        ref={(el) => {
                                            if (el) panelesCatalogoRef.current.set(item.id, el);
                                            else panelesCatalogoRef.current.delete(item.id);
                                        }}
                                        abierto={itemsCatalogoAbiertos.has(item.id)}
                                        tituloEditar={`Editar ${RECURSOS_CATALOGO[recursoActivo].tituloItem(item)}`}
                                        campos={RECURSOS_CATALOGO[recursoActivo].campos}
                                        item={item}
                                        recurso={recursoActivo}
                                        onGuardar={(datos) => guardarItemCatalogo(datos, item)}
                                        onCerrar={() => cerrarItemCatalogo(item.id)}
                                        onRestaurado={cargarCatalogo}
                                    />
                                </Fragment>
                                ))}
                                <Paginador
                                    meta={metaCatalogo}
                                    onPagina={setPaginaCatalogo}
                                    etiqueta={RECURSOS_CATALOGO[recursoActivo].titulo.toLowerCase()}
                                />
                            </IonList>
                        )}
                        {/* FUERA del IonList: ver el comentario largo sobre
                            `position: sticky` en MiParcelasPage.jsx. */}
                        {!cargandoCatalogo && (
                            <BarraSeleccionMasiva
                                cantidad={selCatalogo.cantidad}
                                onCancelar={selCatalogo.limpiar}
                                acciones={verEliminadosCatalogo ? [{
                                    clave: 'restaurar',
                                    etiqueta: `Restaurar (${selCatalogo.cantidad})`,
                                    icono: refreshOutline,
                                    color: 'primary',
                                    fill: 'outline',
                                    onClick: restaurarCatalogoMasivo,
                                }, {
                                    clave: 'permanente',
                                    etiqueta: `Eliminar para siempre (${selCatalogo.cantidad})`,
                                    icono: trashOutline,
                                    color: 'danger',
                                    onClick: eliminarCatalogoPermanenteMasivo,
                                }] : [{
                                    clave: 'eliminar',
                                    etiqueta: `Eliminar (${selCatalogo.cantidad})`,
                                    icono: trashOutline,
                                    color: 'danger',
                                    onClick: eliminarCatalogoMasivo,
                                }]}
                            />
                        )}
                    </>
                )}

                {/* Candidatos — lo que la búsqueda en la web abierta encontró,
                    pendiente de revisión. Panel autocontenido (carga y estado
                    propios) y no parte del sistema genérico de recurso/campos
                    de arriba: su flujo (aprobar/descartar, con dos formas de
                    aprobar) no es un CRUD como el resto. */}
                {segmento === 'candidatos' && puedeAdministrar
                    && <CandidatosPanel onCambio={recargarTotalCandidatos} />}

                {/* Auditoría reciente (solo admin) */}
                {segmento === 'auditoria' && puedeAdministrar && (
                    cargando ? (
                        <SkeletonList title="Auditoría reciente" rows={6} icono chip />
                    ) : (
                        <>
                        {/* Píldoras de ÁMBITO. Mismo componente que ya divide los
                            recursos del catálogo, por el mismo motivo: 44 acciones
                            distintas en una sola corrida —desde entrar a la app
                            hasta borrar un usuario para siempre— no se pueden leer.
                            Cada píldora trae su cuenta, que además responde de un
                            vistazo "¿ha pasado algo por aquí?". */}
                        <div className="filtro-pildoras" role="tablist" aria-label="Ámbito de la auditoría">
                            {AMBITOS.map((am) => {
                                // La cuenta la da el SERVIDOR sobre la tabla entera,
                                // no lo que quepa en esta página. Contándola aquí,
                                // un ámbito con movimientos aparecía vacío solo
                                // porque los accesos son más recientes y copaban
                                // la ventana.
                                const cuenta = conteosAuditoria[am.clave] ?? 0;
                                // Un ámbito sin nada no se ofrece: una píldora que
                                // lleva a una lista vacía solo gasta sitio.
                                if (cuenta === 0 && am.clave !== 'todo') return null;
                                const activa = ambitoAuditoria === am.clave;
                                return (
                                    <button
                                        key={am.clave}
                                        type="button"
                                        role="tab"
                                        aria-selected={activa}
                                        className={`pildora${activa ? ' pildora--activa' : ''}`}
                                        // Cambiar de ámbito vuelve a la página 1:
                                        // seguir en la 3 al saltar a un ámbito que
                                        // tiene una sola página deja la lista vacía
                                        // sin explicar por qué.
                                        onClick={() => { setAmbitoAuditoria(am.clave); setPaginaAuditoria(1); }}
                                    >
                                        <IonIcon aria-hidden="true" icon={am.icono} />
                                        {am.label}
                                        <span className="pildora__cuenta mono">{cuenta}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Auditoría reciente</IonLabel>
                            </IonListHeader>
                            {(() => {
                                const visibles = filasAuditoria;
                                if (visibles.length === 0) {
                                    return (
                                        <IonItem lines="none">
                                            <IonLabel color="medium">
                                                {(conteosAuditoria.todo ?? 0) === 0
                                                    ? 'Sin movimientos registrados'
                                                    : 'Sin movimientos de este tipo'}
                                            </IonLabel>
                                        </IonItem>
                                    );
                                }
                                return visibles.map((a, i) => {
                                    const leido = leerAccion(a.accion);
                                    return (
                                    <IonItem
                                        key={`${a.created_at}-${i}`}
                                        className="lq-enter"
                                        style={retrasoEntrada(i)}
                                        lines={i === visibles.length - 1 ? 'none' : 'full'}
                                    >
                                        {/* El icono dice QUÉ clase de movimiento fue
                                            (creó, editó, borró) en vez de un reloj
                                            igual en las 44: el reloj ya lo dice la
                                            hora de la derecha. */}
                                        <IonIcon slot="start" icon={leido.icono} color="medium" />
                                        <IonLabel>
                                            <h3>{leido.texto}</h3>
                                            {/* Quien lo hizo, en texto; el objeto
                                                afectado, en chip. Antes iban los dos
                                                seguidos separados por un punto medio,
                                                que es justo lo que §3 manda resolver
                                                con formato en vez de con un carácter. */}
                                            <IonNote>{a.usuario}</IonNote>
                                        </IonLabel>
                                        {a.tabla_afectada && (
                                            <IonChip slot="end" className="chip-tint chip-tint--medium auditoria-tabla">
                                                {a.tabla_afectada}
                                            </IonChip>
                                        )}
                                        {/* Fecha Y hora: la auditoría del día tiene varias
                                            entradas y sin la hora no se puede ordenar lo
                                            que pasó, que es justo para lo que se mira. */}
                                        <IonNote slot="end">{formatoFechaHora(a.created_at)}</IonNote>
                                        {/* El tono solo se pinta cuando NO es rutina:
                                            si todo lleva color, el color deja de
                                            señalar. Un acceso fallido entre
                                            doscientos correctos es lo único que
                                            importa de esta pantalla. */}
                                        {leido.tono !== 'neutro' && (
                                            <IonChip slot="end" className={`chip-tint ${TONO_CHIP[leido.tono]} auditoria-tono`}>
                                                {leido.tono === 'grave' ? 'Irreversible'
                                                    : leido.tono === 'baja' ? 'Baja'
                                                        : leido.tono === 'alta' ? 'Alta' : 'Cambio'}
                                            </IonChip>
                                        )}
                                    </IonItem>
                                    );
                                });
                            })()}
                        </IonList>

                        {/* Paginador. Solo aparece si de verdad hay más de una
                            página: unos botones apagados bajo una lista de cuatro
                            entradas solo dicen "aquí no hay nada más" ocupando sitio.

                            Va DEBAJO de la lista, que es donde se llega leyendo, y
                            dice de cuántas páginas se trata: sin el total, "siguiente"
                            es un salto a ciegas y no hay forma de saber si queda
                            mucho por revisar. */}
                        {paginasAuditoria > 1 && (
                            <div className="auditoria-paginador">
                                <IonButton
                                    fill="clear"
                                    size="small"
                                    disabled={paginaAuditoria <= 1 || cargandoAuditoria}
                                    onClick={() => setPaginaAuditoria((n) => Math.max(1, n - 1))}
                                >
                                    Anterior
                                </IonButton>
                                <span className="auditoria-paginador__cuenta">
                                    Página <span className="mono">{paginaAuditoria}</span> de{' '}
                                    <span className="mono">{paginasAuditoria}</span>
                                    <IonNote> ({totalAmbito} movimientos)</IonNote>
                                </span>
                                <IonButton
                                    fill="clear"
                                    size="small"
                                    disabled={paginaAuditoria >= paginasAuditoria || cargandoAuditoria}
                                    onClick={() => setPaginaAuditoria((n) => Math.min(paginasAuditoria, n + 1))}
                                >
                                    Siguiente
                                </IonButton>
                            </div>
                        )}
                        </>
                    )
                )}
            </PanelDeSegmento>
        </AppLayout>
    );
};

export default AdminResumenPage;
