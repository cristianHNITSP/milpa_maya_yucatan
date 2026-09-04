import { useEffect, useRef, useState, useMemo} from 'react';
import { avisoOk, avisoError } from '../utils/avisos';
import { useEscenario } from '../context/EscenarioContext.jsx';
import { pedirRegistro } from '../utils/accesoInicial';
import { useAuth } from '../context/AuthContext';
import { ETIQUETA_ESCENARIO, EXPLICACION_ESCENARIO } from '../utils/escenarios';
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
    IonSegment,
    IonSegmentButton,
    IonChip,
    IonSelect,
    IonSelectOption,
    IonGrid,
    IonRow,
    IonCol,
    IonToggle,
    IonCheckbox,
    IonSpinner,
    IonFooter,
    useIonAlert,
} from '@ionic/react';
import {
    close,
    leafOutline,
    locationOutline,
    resizeOutline,
    waterOutline,
    sunnyOutline,
    rainyOutline,
    layersOutline,
    informationCircleOutline,
    flashOutline,
    gridOutline,
    cashOutline,
    buildOutline,
    trendingUpOutline,
    calculatorOutline,
    saveOutline,
    checkmarkCircle,
    alertCircleOutline,
    trashOutline,
    createOutline,
    documentTextOutline,
    openOutline,
    callOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import RiegoMedidoPanel from './RiegoMedidoPanel';
import AccesoriosPresetPanel from './AccesoriosPresetPanel';
import LimiteDeError from './LimiteDeError';
import QueEsEsto from './QueEsEsto';
import DatoProyecto from './DatoProyecto';
import { SkeletonDatosProyecto } from './LoadingSkeletons';
import { kpiGridStyle } from '../utils/rejillaKpis';
import { colorDeCultivoId } from '../utils/cultivos';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { etiquetasDeMecates } from '../utils/etiquetasMecates';
import { obtenerCatalogos } from '../utils/catalogos';
import './MecateDetalleModal.css';
import { pausarFabrica, reanudarFabrica } from '../utils/miniaturasParcela';
import {
    preferenciasMapa, onCambioPreferenciasMapa, guardarPreferenciaMapa,
} from '../utils/preferenciasMapa';
import { leerVista } from '../utils/vistaMapa';
import { marcarMapaAbierto, marcarMapaCerrado } from '../utils/mapaAbierto';
import MetodoPorCultivoPanel from './MetodoPorCultivoPanel';
import LeyendaRiego from './LeyendaRiego';
import DiagramaRiego from './DiagramaRiego';
import { apiFetch } from '../utils/apiCliente';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { DISTANCIAS_POZO, distanciaPresetDe } from '../pages/data/tuberiaPozo.data';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, establecerLluviaActiva } from '../utils/lluviaEstilo';
import {
    puedeDimensionar,
    datosFaltantes,
    dimensionarParcela,
    guardarProyecto,
    limiteProyectos,
    resultadoAPropuesta,
    resumenClimaticoDe,
    CATEGORIAS,
} from '../utils/dimensionamiento';
import { actualizarParcelaTrazada, borrarParcelaTrazada } from '../utils/parcelasGuardadas';
import { recargarPrimerosPasos } from '../utils/primerosPasos';

/** Los avisos de método ANTES de dimensionar.
 *
 *  El backend los calcula en `reparto.avisos_de_metodo` y los devuelve con
 *  el dimensionado, pero el panel se usa antes de dimensionar. Esto es la
 *  misma comparación sobre los datos que el propio backend ya mandó en
 *  `parcela.reparto` — no una regla nueva, y por eso no puede divergir:
 *  `metodo_sugerido` y `motivo_metodo` vienen del catálogo, no de aquí.
 */
/** Qué precio se enseña de cada opción.
 *
 * No es siempre el del producto suelto, y la diferencia importa: de un panel
 * lo que se paga es el ARREGLO completo (hacen falta dos de 550 W o tres de
 * 400 W, y con su montaje), y de una tubería o una cinta, cubrir la parcela
 * entera. Enseñar el unitario al lado de un total calculado con el otro es
 * como se llega a una pantalla que se contradice a sí misma.
 *
 * Es el MISMO criterio que usa el backend para la estadística; ver
 * `_PRECIO_DE_CATEGORIA` en app/calculos/selector.py. Si los dos se
 * separaran, el desglose dejaría de sumar el total.
 */
const PRECIO_POR_CATEGORIA = {
    paneles: 'costo_arreglo_mxn',
    conduccion: 'costo_total_mxn',
    aspersores: 'costo_total_mxn',
    goteo: 'costo_total_mxn',
    estructura: 'costo_total_mxn',
};

function precioDeOpcion(categoria, producto) {
    const clave = PRECIO_POR_CATEGORIA[categoria];
    if (clave) return producto[clave] ?? null;
    return producto.precio_referencia_mxn ?? producto.precio_mxn ?? null;
}

/** Qué entrega cada producto, en una línea.
 *
 * Sin esto, la lista era una columna de nombres y otra de precios, y un
 * renglón de $45,630 al lado de otro de $2,682 no se podía juzgar: no había
 * forma de saber qué da el caro que no dé el barato. Reportado tal cual —
 * "salen piezas sumamente caras, pero no dicen qué entregan".
 *
 * Se enseña lo que DECIDE en cada categoría, no la ficha entera:
 *
 *   · una bomba se escoge por cuánta agua mueve y a qué altura;
 *   · un panel por sus watts, que además fijan cuántos hacen falta;
 *   · un controlador por los voltajes, que tienen que casar con el arreglo
 *     por un lado y con la bomba por el otro;
 *   · una tubería por su diámetro;
 *   · un aspersor por su alcance, que es lo que fija el marco;
 *   · un riel por lo que mide cada tramo.
 *
 * Un campo vacío se omite en vez de salir como "Sin dato": aquí lo que
 * informa es lo que hay, y una fila llena de huecos se lee como catálogo
 * roto. Si no queda ninguno, no se pinta la línea.
 */
const FICHA_POR_CATEGORIA = {
    bombas: (x) => [
        x.caudal_max_m3h != null && `${x.caudal_max_m3h} m³/h`,
        x.carga_max_m != null && `hasta ${x.carga_max_m} m de altura`,
        x.profundidad_max_m != null && `pozo de ${x.profundidad_max_m} m`,
        x.tipo_bomba,
    ],
    paneles: (x) => [
        x.potencia_w != null && `${x.potencia_w} W`,
        x.eficiencia_pct != null && `${x.eficiencia_pct} % de rendimiento`,
        x.tipo_celda,
    ],
    controladores: (x) => [
        x.tipo && x.tipo.toUpperCase(),
        x.voltaje_entrada_v && `entrada ${x.voltaje_entrada_v}`,
        x.voltaje_salida_v && `salida ${x.voltaje_salida_v}`,
    ],
    conduccion: (x) => [
        x.diametro_nominal_pulg != null && `${x.diametro_nominal_pulg}"`,
        x.longitud_tramo_m != null && `tramos de ${x.longitud_tramo_m} m`,
        x.clase_presion,
    ],
    aspersores: (x) => [
        x.alcance_m != null && `alcance ${x.alcance_m} m`,
        x.caudal_lph != null && `${x.caudal_lph} litros por hora`,
        x.marco_m != null && `marco de ${x.marco_m} m`,
    ],
    goteo: (x) => [
        x.longitud_tramo_m != null && `rollos de ${x.longitud_tramo_m} m`,
        x.caudal_lph != null && `${x.caudal_lph} litros por hora`,
    ],
    estructura: (x) => [
        x.longitud_tramo_m != null && `tramos de ${x.longitud_tramo_m} m`,
        x.material === 'estructura' ? null : x.material,
    ],
};

function fichaDe(categoria, producto) {
    const partes = (FICHA_POR_CATEGORIA[categoria]?.(producto) ?? [])
        .filter(Boolean);
    return partes.length ? partes.join(', ') : null;
}

/** Cuántas unidades de ESTE producto, dicho en su unidad de compra.
 *
 * "3 piezas" vale para un panel o un aspersor; para una tubería lo que
 * importa son los METROS, y para un rollo de cinta también. El backend manda
 * las dos cosas (`piezas` y `metros_comprados`) porque la cuenta se hace en
 * tramos enteros pero se compra por metro.
 */
function cantidadDe(categoria, producto) {
    if (['conduccion', 'goteo', 'estructura'].includes(categoria)
        && producto.metros_comprados) {
        return `${producto.metros_comprados} m`;
    }
    if (producto.piezas > 1) return `${producto.piezas} piezas`;
    return null;
}

/** El estimado de una categoría: la mediana que entra en el total.
 *
 * Se busca por CLAVE y no por etiqueta. Casar los textos no funcionaría: el
 * backend nombra la categoría "Bomba" y el encabezado de aquí dice "Bombas",
 * "Controlador" contra "Controladores", "Cinta o manguera de goteo" contra
 * "Cinta de goteo". Con la clave el emparejamiento no depende de que dos
 * archivos escriban lo mismo. Ver `estimar_costo` en selector.py.
 */
function estimadoDe(propuesta, clave) {
    const cat = (propuesta?.costo?.categorias ?? [])
        .find((c) => c.clave === clave);
    return cat?.mediana_mxn ?? null;
}

/** Las tiendas de TODO lo que cumple, aplanadas para pintarlas.
 *
 * Se recorren las siete categorías y no sólo las tres de siempre: la
 * referencia de una cinta de goteo vale tanto como la de una bomba, y el
 * costo las suma a las dos.
 *
 * Los productos sin ninguna tienda registrada NO aparecen. Una fila que dice
 * "todavía no hay tiendas" repetida veinte veces no informa de nada y empuja
 * fuera de la pantalla las que sí sirven.
 */
function referenciasDe(cumplen) {
    const salida = [];
    for (const [clave, titulo] of CATEGORIAS) {
        for (const producto of cumplen?.[clave] ?? []) {
            const enlaces = (producto.enlaces ?? []).filter(
                (e) => (e.activo ?? true) && (e.url || e.telefono));
            if (enlaces.length) salida.push({ titulo, producto, enlaces });
        }
    }
    return salida;
}

/** Las tiendas GUARDADAS con el proyecto, en la forma que pinta la lista.
 *
 * Es la misma información que `referenciasDe` saca del cálculo en vivo,
 * pero de la foto que se congeló el día que se guardó (`precios_referencia`
 * en el backend). Sirve para lo único que de verdad importa aquí: poder ir
 * a comprobar de dónde salió una cifra meses después, sin depender de que
 * el PDF siga existiendo ni de que el catálogo no haya cambiado.
 */
function referenciasCongeladas(congelado) {
    const nombre = Object.fromEntries(CATEGORIAS);
    return (congelado ?? [])
        .filter((f) => (f.enlaces ?? []).length)
        .map((f) => ({
            titulo: nombre[f.categoria] ?? f.categoria,
            producto: { id: f.producto_id, marca: f.marca, modelo: f.modelo },
            // `id` para la key de React: la foto no lo trae por enlace, y
            // la tienda es única por producto en la práctica.
            enlaces: f.enlaces.map((e, i) => ({ ...e, id: `${f.producto_id}-${i}` })),
        }));
}

function avisosDelReparto(parcela) {
    // Sin respaldo al método de la parcela: no existe, el método es del
    // mecate. Un cultivo sin el suyo no genera aviso porque no hay con qué
    // compararlo, y de ese caso ya avisa `datosQueFaltan`.
    return (parcela?.reparto ?? [])
        .map((c) => {
            const usa = c.metodo_riego;
            if (!c.metodo_sugerido || !usa) return null;
            if (c.metodo_sugerido === usa) return null;
            return {
                codigo: 'metodo_no_sugerido',
                cultivo_id: c.cultivo_id,
                cultivo: c.nombre,
                usa,
                sugerido: c.metodo_sugerido,
                area_ha: c.area_ha,
                motivo: c.motivo_metodo,
            };
        })
        .filter(Boolean);
}

// Cómo se llama cada juego de supuestos para quien no lo calculó.
// 'neutro' y 'estudio' son los nombres internos y no dicen nada; lo que
// importa es qué margen deja cada uno.
// Compartido: ver utils/escenarios.js. Hace falta en más de una pantalla
// desde que la vista de escenario es una preferencia global.

// `autoCalcular`: MecateCard.jsx lo enciende cuando el atajo "Calcular" del
// menú de tres puntos abre este modal — evita el rodeo de entrar solo a
// mirar y tener que tocar otra vez "Calcular" aquí dentro. Mismas
// condiciones que ya tiene ESE botón (ver más abajo, el pie): no dispara si
// hay algo sin guardar, si no se puede dimensionar o si no queda cupo — el
// atajo no se salta ninguna de esas reglas, solo ahorra el toque.
const MecateDetalleModal = ({ parcela, isOpen, onDidDismiss, onEditar, autoCalcular = false }) => {
    const [presentAlert] = useIonAlert();
    // Quien entró sin cuenta puede descargar su propuesta, no guardarla.
    // Ver `guardar` más abajo y `rechazo_de_invitado` en el backend.
    const { esInvitado } = useAuth();
    // Las piezas del equipo, que el mapa entrega en vez de escribirlas
    // encima del terreno. Ver `onResumenEquipo` en MapView.
    const [resumenEquipo, setResumenEquipo] = useState(null);

    // ── Guardar TODO desde un pie fijo ─────────────────────────────────────
    //
    // Cada panel tenía su propio botón, al final de su lista y fuera de la
    // pantalla: había que bajar hasta él, y con dos paneles eran dos viajes y
    // dos botones que parecían competir. Se reportó como "le doy a guardar y
    // no se guarda" — el de arriba se quedaba sin pulsar.
    //
    // Ahora los paneles entregan su guardado por referencia y aquí hay UN
    // botón, anclado abajo y siempre visible, que los ejecuta en orden.
    const refSuelo = useRef(null);
    const refRiego = useRef(null);
    const refAccesorios = useRef(null);
    // Distancia de tubería medida a mano — campo aparte y no otro panel
    // más: es UN solo número, sin más ajustes alrededor (a diferencia de
    // separación/ancho mojado, que sí traen su propio estimado/medido con
    // varias piezas). Vacío = "editar", con valor = "guardar este".
    const [editandoTuberia, setEditandoTuberia] = useState(false);
    const [valorTuberia, setValorTuberia] = useState('');
    const [guardandoTuberia, setGuardandoTuberia] = useState(false);
    // Arrastrar el equipo en el mapa para decir dónde está el pozo de
    // verdad — ver MapView.jsx (`moviendoEquipo`/`onMoverEquipo`) y el
    // redondeo a 45° en trazado.py::_direccion_hacia_fuera. Reportado tal
    // cual: "se ve muy diagonal y artificial [...] podría generarse un
    // área que puedo mover por todo el mapa [...] tipo mapa conceptual
    // cuadrado".
    const [moviendoEquipo, setMoviendoEquipo] = useState(false);
    // A dónde quedó el marcador tras soltarlo, todavía SIN mandar al
    // servidor. Antes cada `dragend` guardaba y recalculaba de inmediato —
    // reportado como poco intuitivo: "que no dispare un cálculo [...] que
    // sea hasta que se guarde". Ahora arrastrar solo mueve el marcador en
    // el mapa (MapView.jsx lo hace por su cuenta, sin esperar a nadie); el
    // botón "Guardar posición" de abajo es el único que manda el PATCH.
    const [posicionPendiente, setPosicionPendiente] = useState(null);
    const [guardandoPosicion, setGuardandoPosicion] = useState(false);
    const [guardandoTodo, setGuardandoTodo] = useState(false);
    // Si algún panel tiene algo sin guardar. Se relee en cada render: los
    // paneles actualizan su referencia cuando cambia lo suyo, y el pie tiene
    // que aparecer en cuanto el usuario toca algo.
    const [hayCambiosPendientes, setHayCambiosPendientes] = useState(false);
    useEffect(() => {
        const revisar = () => setHayCambiosPendientes(
            Boolean(refSuelo.current?.hayQueGuardar || refRiego.current?.hayQueGuardar
                || refAccesorios.current?.hayQueGuardar),
        );
        // Con un latido corto y no con un evento: los paneles no avisan
        // cuando cambian, y pedirles que lo hagan obligaría a subir su
        // estado entero hasta aquí para una casilla que solo dice sí o no.
        const t = setInterval(revisar, 400);
        revisar();
        return () => clearInterval(t);
    }, []);

    const guardarTodo = async () => {
        const pendientes = [refSuelo.current, refRiego.current, refAccesorios.current]
            .filter((p) => p?.hayQueGuardar);
        if (pendientes.length === 0) return;
        setGuardandoTodo(true);
        try {
            // En serie y no en paralelo: los dos escriben sobre la misma
            // parcela, y a la vez la segunda respuesta pisaría a la primera.
            for (const panel of pendientes) {
                await panel.guardar();
            }
        } finally {
            setGuardandoTodo(false);
        }
    };
    // Preferencia GLOBAL (utils/lluviaEstilo.js) — este interruptor prende o
    // apaga la lluvia en TODOS los mini-mapas 3D de la app a la vez (el de
    // aquí abajo y el de cada tarjeta en Mis Parcelas, MecateCard.jsx), no
    // solo en esta parcela. Se pidió justo "en el dimensionamiento" como el
    // lugar natural para decidirlo.
    const [lluvia, setLluvia] = useState(obtenerLluviaActiva);
    const alternarLluvia = (activo) => {
        setLluvia(activo);
        establecerLluviaActiva(activo);
    };

    // Dimensionar (calcular) y guardar (persistir) son DOS pasos distintos:
    // `resultadoCrudo` es lo que devuelve /dimensionar (una simulación, no
    // cambia nada en la BD hasta que se le da a "Guardar propuesta"). Vive
    // en estado LOCAL a propósito — reabrir el modal vuelve a mostrar "Falta
    // dimensionar" aunque la parcela ya tenga un proyecto guardado de antes
    // (el backend no trae el detalle del último proyecto en la lista de
    // parcelas); recalcular es gratis y siempre da el dato más fresco.
    const [resultadoCrudo, setResultadoCrudo] = useState(null);
    // Cuál de los dos juegos de supuestos se está mirando. `null` = el que
    // vino por omisión.
    //
    // El backend devuelve los DOS completos en `escenarios` y el frontend
    // se quedaba con uno, así que no había forma de ver el otro sin volver
    // a calcular. Alternar aquí no pide nada al servidor.
    //
    // Y ya no es estado LOCAL de este modal: es la preferencia global de
    // vista (context/EscenarioContext.jsx, mismo patrón que el tema
    // claro/oscuro) — cambiarla aquí cambia también lo que muestran las
    // tarjetas de "Mis Parcelas" y el resumen, y abrir cualquier otra
    // parcela respeta lo último elegido.
    const { escenario: escenarioVisto, setEscenario: setEscenarioVisto } = useEscenario();
    // Cómo tiene configurado su mapa: se sigue, no se inventa.
    const [prefsMapa, setPrefsMapa] = useState(preferenciasMapa);
    useEffect(() => onCambioPreferenciasMapa(setPrefsMapa), []);
    const vistaMapa = leerVista();
    // La `key` del mapa: cambiarla lo vuelve a montar desde cero tras una
    // pérdida de contexto WebGL. Ver `onReintentar` en MapView.jsx.
    const [generacionMapa, setGeneracionMapa] = useState(0);
    // El mapa tarda lo que tarda el terreno; hasta entonces se dice.
    //
    // Se guarda PARA QUÉ apertura está listo, no un booleano suelto. Cada
    // parcela vuelve a cargar: con un booleano había que reiniciarlo en un
    // efecto (`setMapaListo(false)` al cambiar de parcela), y eso es un
    // setState síncrono dentro de un efecto — renders en cascada, y el
    // linter lo marca con razón (`react-hooks/set-state-in-effect`).
    // Comparando, el reinicio es automático: al cambiar la parcela la clave
    // deja de coincidir sola. Mismo recurso que `pasoAsentado` en
    // NuevaParcelaModal.jsx y que `cargarClima` en MiResumenPage.jsx.
    const claveApertura = `${parcela?.id ?? ''}|${isOpen}`;
    const [mapaListoDe, setMapaListoDe] = useState(null);
    const mapaListo = mapaListoDe === claveApertura;
    const [calculando, setCalculando] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [guardado, setGuardado] = useState(false);
    const [error, setError] = useState(null);
    // Cuántas parcelas dimensionadas caben. El límite lo HACE CUMPLIR el
    // backend (dos veces: al dimensionar y al guardar); esto es para poder
    // decirlo a tiempo, porque enterarse al pulsar el botón es enterarse
    // tarde. `null` mientras no se sabe: en ese hueco no se estorba.
    const [cupo, setCupo] = useState(null);
    useEffect(() => {
        if (!isOpen) return;
        limiteProyectos().then(setCupo).catch(() => setCupo(null));
    }, [isOpen]);

    // Sin guardar y sin cerrar el modo "mover" al cambiar de parcela, un
    // arrastre pendiente de UNA quedaría flotando y "Guardar posición"
    // mandaría esas coordenadas para la parcela SIGUIENTE que se abra —
    // ninguna relación entre las dos. Se limpia al cerrar.
    useEffect(() => {
        if (isOpen) return;
        // Diferido un microtask: encender/apagar estado dentro del cuerpo
        // del efecto encadena un render extra (react-hooks/set-state-in-effect).
        // Mismo recurso que ya usan las demás pantallas.
        Promise.resolve().then(() => {
            setMoviendoEquipo(false);
            setPosicionPendiente(null);
        });
    }, [isOpen]);

    // El mapa de este modal es INTERACTIVO (gira/acerca, ver el <MapView>
    // más abajo) — el gesto de borde de PreferenciasMenu.jsx compite con
    // esos arrastres igual que con los del mapa grande. Ver
    // utils/mapaAbierto.js.
    useEffect(() => {
        if (!isOpen) return undefined;
        marcarMapaAbierto('mecate-detalle');
        return () => marcarMapaCerrado('mecate-detalle');
    }, [isOpen]);

    // ── Con qué datos se va a calcular, ANTES de calcular ─────────────────
    //
    // El clima y la profundidad del pozo son la mitad del resultado (de ahí
    // salen los litros y la altura que la bomba tiene que vencer), y hasta
    // ahora no se veían por ningún lado hasta DESPUÉS de dimensionar —
    // reportado tal cual: "no sale ET0, no sale precipitación, no sale la
    // profundidad del pozo en el momento previo a calcular".
    //
    // Se piden por COORDENADAS del centroide, no por municipio: es lo mismo
    // que va a usar el motor para esta parcela (`brain.py` interpola por
    // lat/lng cuando las hay), así que lo que se enseña aquí es de verdad
    // lo que entra al cálculo, no una cifra parecida del municipio entero.
    const [climaParcela, setClimaParcela] = useState(null);
    const [cargandoClimaParcela, setCargandoClimaParcela] = useState(false);
    const centroideParcela = parcela?.coords ?? parcela?.centroide ?? null;
    useEffect(() => {
        if (!isOpen || !Array.isArray(centroideParcela)) return undefined;
        let vivo = true;
        // Encender la bandera de carga ANTES de salir a la red es justo lo
        // que hace falta para que el hueco enseñe el spinner en el primer
        // pintado en vez de aparecer vacío y llenarse de golpe. Mismo caso
        // (y mismo permiso explícito) que `cargar` en NotificacionesPage.jsx.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCargandoClimaParcela(true);
        const [lng, lat] = centroideParcela;
        apiFetch(`/api/calculos/clima-municipio?lat=${lat}&lng=${lng}`)
            .then((r) => { if (vivo) setClimaParcela(r); })
            .catch(() => { if (vivo) setClimaParcela(null); })
            .finally(() => { if (vivo) setCargandoClimaParcela(false); });
        return () => { vivo = false; };
    }, [isOpen, centroideParcela]);

    // Mientras este detalle está abierto, su mapa es EL mapa: la fábrica de
    // miniaturas se detiene para que no haya dos instancias de MapLibre
    // —dos contextos WebGL— peleándose la GPU en la misma pantalla. La cola
    // no se pierde; sigue por donde iba al cerrar.
    useEffect(() => {
        if (!isOpen) return undefined;
        pausarFabrica();
        return () => reanudarFabrica();
    }, [isOpen]);

    // `sinCupo`/`calcular`/`hayQueCalcular` viven AQUÍ —antes del
    // `if (!parcela) return null;` de abajo— y no en su sitio natural más
    // abajo junto al resto de derivados de la propuesta, porque el atajo
    // "Calcular" de MecateCard.jsx (el efecto justo después) los necesita,
    // y un hook no puede vivir después de una salida condicional. Los tres
    // son igual de válidos aquí: solo leen `cupo`/`resultadoCrudo` (estado,
    // ya declarado arriba) y `parcela?.propuesta`/`parcela?.estado_proyecto`
    // con paso opcional, por si este render todavía no tiene parcela.
    //
    // Sin cupo SOLO si esta parcela no tiene ya el suyo: redimensionar
    // reemplaza el proyecto existente, no crea uno nuevo, así que el tope
    // no debe estorbar a quien solo quiere recalcular lo que ya tenía.
    const sinCupo = cupo != null && cupo.restantes <= 0 && !parcela?.propuesta;

    // Al paso «Marca tu pozo» del asistente. Reutiliza `onEditar` —el mismo
    // camino que ya abre la parcela en el mapa y guarda por la vía de
    // siempre— en vez de inventar una ruta propia desde aquí. Si el modal se
    // montó sin `onEditar` no se ofrece nada: mejor no enseñar un botón que
    // no lleva a ningún sitio.
    const irAlPasoDelPozo = onEditar ?? null;

    // ── Lo que YA se sabe, antes de calcular ────────────────────────────
    //
    // El `trazado` que pinta el mapa sale de la propuesta, así que en una
    // parcela en borrador llegaba `null` y el mapa no dibujaba NADA: ni el
    // pozo que se acababa de marcar ni el recorrido que se dibujó en el
    // paso 4. Reportado: "puse las coordenadas de la bomba, eso se guarda,
    // pero en la vista previa no sale marcado en rojo".
    //
    // Y es información que existe SIN calcular nada: vive en la parcela
    // (`punto_equipo`, `red_conduccion`). Se arma con ella un trazado
    // provisional para que se vea lo mismo que en el asistente. Cuando hay
    // propuesta manda la suya, que además trae el equipo y los emisores.
    // Los dos datos FUERA del memo y en variables propias: el compilador de
    // React no consigue preservar la memoización si dentro se navega
    // `parcela?.x` (no puede probar que `parcela` no cambie), y una
    // memoización que no se preserva es peor que ninguna — este objeto viaja
    // como prop al mapa y una identidad nueva en cada render lo repinta.
    const puntoPozo = parcela?.punto_equipo ?? null;
    const redPrevia = parcela?.red_conduccion ?? null;
    const trazadoPrevio = useMemo(() => {
        const rasgos = [];
        if (puntoPozo) {
            rasgos.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: puntoPozo },
                properties: { tipo: 'bomba', etiqueta: 'Tu pozo y tu bomba' },
            });
        }
        if (redPrevia?.tramos?.length) {
            rasgos.push({
                type: 'Feature',
                geometry: { type: 'MultiLineString', coordinates: redPrevia.tramos },
                properties: { tipo: 'tuberia', longitud_m: redPrevia.longitud_m },
            });
            (redPrevia.ramales ?? []).forEach((r, i) => {
                const tramo = redPrevia.tramos[i];
                if (!tramo || r?.longitud_m == null) return;
                rasgos.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: tramo[Math.floor(tramo.length / 2)] },
                    properties: {
                        tipo: 'tuberia_ramal',
                        etiqueta: r.bloque == null ? 'Desde el pozo' : `Al bloque ${r.bloque}`,
                        longitud_m: r.longitud_m,
                    },
                });
            });
        }
        if (!rasgos.length) return null;
        return { equipo: { type: 'FeatureCollection', features: rasgos } };
    }, [puntoPozo, redPrevia]);

    // Qué le falta a la parcela para que el número signifique algo (cultivo,
    // método de riego). Vive aquí arriba por lo mismo que `sinCupo`: el
    // efecto de `autoCalcular`, que está justo debajo, lo necesita, y los
    // hooks no pueden ir después del `if (!parcela) return null`.
    // Lo que hay ELEGIDO en los paneles pero todavía sin guardar. La lista
    // de "Antes de calcular" mira la parcela GUARDADA, así que sin esto
    // seguía pidiendo el tipo de suelo con el suelo ya marcado en pantalla,
    // y el usuario no puede saber si es que no se registró o si le falta un
    // paso. Reportado: "ya puse el tipo de suelo y ese aviso sigue diciendo
    // que hace falta; persiste hasta que doy a guardar".
    const [sinGuardar, setSinGuardar] = useState({});
    // La hoja con todos los equipos que cumplen y sus tiendas.
    const [verReferencias, setVerReferencias] = useState(false);
    const faltantes = datosFaltantes(parcela).map((f) => (
        f.clave === 'textura_suelo' && sinGuardar.textura
            ? {
                ...f,
                // Se dice QUÉ eligió, no solo que falta. Si se equivocó de
                // opción, poder leer cuál puso es lo que le deja corregir
                // sin abrir la lista otra vez para acordarse.
                que: `Elegiste «${sinGuardar.textura}», falta guardarlo`,
                donde: 'Con el botón Guardar, aquí abajo',
                porque: 'Hasta que se guarde, el cálculo sigue usando lo que '
                    + 'había antes. No es que no se haya registrado: es que '
                    + 'todavía no se ha mandado.',
            }
            : f
    ));

    const calcular = async () => {
        // Puerta de verdad y no solo un botón apagado: al cálculo se llega
        // desde tres sitios (el botón del pie, "Recalcular" y el atajo
        // `autoCalcular` del menú de la tarjeta), y las tres tienen que
        // respetar lo mismo. Ver `datosFaltantes` para el porqué de cada uno.
        if (faltantes.length > 0) return;
        setError(null);
        setCalculando(true);
        try {
            const resultado = await dimensionarParcela(parcela);
            setResultadoCrudo(resultado);
            // Vuelta al escenario por omisión: el que se estaba mirando
            // pertenecía al cálculo anterior y puede ni existir en el nuevo.
            setEscenarioVisto(null);
            setGuardado(false);
            // Y DECIRLO. Calcular cambiaba las cifras en silencio: si las
            // nuevas se parecían a las viejas —que es lo normal al
            // recalcular sin tocar nada— no había forma de saber si había
            // pasado algo. Reportado: "le di recalcular y no estoy seguro
            // de si se recalculó". Se nombra el paso que falta, porque
            // calcular NO guarda: hasta que se guarde, esto es una
            // simulación en pantalla.
            avisoOk('Cálculo actualizado. Guárdalo para conservarlo.');
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo calcular el dimensionamiento.');
        } finally {
            setCalculando(false);
        }
    };

    /**
     * Volver a calcular tras cambiar una ENTRADA, sin vaciar la pantalla.
     *
     * Antes, cada panel que guardaba algo (riego por cultivo, accesorios,
     * el equipo) hacía `setResultadoCrudo(null)`: el resultado anterior ya
     * no valía —eso es cierto— pero borrarlo dejaba la pantalla como si
     * nunca se hubiera calculado. Se iban de golpe la propuesta, los
     * enlaces a las tiendas de donde salió cada precio y la comparación
     * entre el escenario neutro y el optimista, y había que volver a
     * empezar. Reportado tal cual: "el panel no persiste, una vez
     * calculado todo eso se pierde, y tampoco sale el cálculo óptimo y
     * neutro".
     *
     * Ahora el resultado viejo SE QUEDA en pantalla mientras se pide el
     * nuevo, marcado como recalculándose. Lo que se ve sigue siendo
     * verdad hasta que llega algo mejor, en vez de un hueco.
     */
    const recalcular = async () => {
        setGuardado(false);
        if (faltantes.length > 0) {
            // Ya no se puede calcular (falta un dato): ahí sí se retira,
            // porque mantener en pantalla un resultado que ya nadie puede
            // reproducir sería peor que el hueco.
            setResultadoCrudo(null);
            return;
        }
        setCalculando(true);
        try {
            const resultado = await dimensionarParcela(parcela);
            setResultadoCrudo(resultado);
            setEscenarioVisto(null);
        } catch (err) {
            // Se conserva lo que había: es de la versión anterior de las
            // entradas, pero es más que nada, y el aviso dice que está
            // desfasado.
            avisoError(err, 'Se guardó, pero no se pudo actualizar el cálculo.');
        } finally {
            setCalculando(false);
        }
    };

    // ¿Falta calcular? Sin propuesta, o con una que ya no vale porque el
    // trazo o los ajustes cambiaron después.
    const hayQueCalcular = !resultadoCrudo && (
        !parcela?.propuesta || parcela.propuesta.obsoleta
        || parcela?.estado_proyecto === 'obsoleto'
    );

    // El atajo "Calcular" de MecateCard.jsx (prop `autoCalcular`): dispara
    // el cálculo apenas abre, sin que el usuario tenga que tocar el botón
    // otra vez adentro. Mismas condiciones que bloquean el botón "Calcular"
    // del pie (más abajo en el JSX) — el atajo no se salta ninguna regla,
    // solo ahorra el toque.
    const autoCalcularHechoRef = useRef(false);
    useEffect(() => {
        if (!isOpen) { autoCalcularHechoRef.current = false; return; }
        if (!parcela || !autoCalcular || autoCalcularHechoRef.current) return;
        if (calculando || !puedeDimensionar(parcela) || sinCupo
            || hayCambiosPendientes || !hayQueCalcular) return;
        // Con datos faltantes el atajo se queda en abrir el modal, que es
        // justo donde se dice qué falta y dónde se arregla (más abajo, en la
        // lista "Antes de calcular"). Calcular igual daría un número que no
        // es de esta parcela, y sin avisar de nada.
        if (faltantes.length > 0) return;
        autoCalcularHechoRef.current = true;
        // Diferido un microtask, no llamado en línea: `calcular()` hace
        // `setState` y hacerlo síncrono desde el cuerpo del efecto encadena
        // un render extra (`react-hooks/set-state-in-effect`). Mismo
        // recurso que `cargarUsuariosElim` en AdminResumenPage.jsx.
        //
        // Aquí no se puede DERIVAR como en `mapaListo` de más arriba: esto
        // no es un estado que dependa de las props, es una ACCIÓN (arrancar
        // el cálculo) que pasa una sola vez al abrir con el atajo. El
        // `ref` de arriba es lo que garantiza ese "una sola vez".
        Promise.resolve().then(calcular);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, autoCalcular]);

    // Qué documentos pedir al guardar — checkboxes junto al botón, una por
    // cada clave que el servidor de verdad calculó (`resultadoCrudo.
    // escenarios`), no dos casillas fijas escritas a mano: el día que el
    // backend calcule una clave nueva, este control la ofrece sola. Arranca
    // solo con 'neutro' marcado (el default de siempre); el usuario suma
    // las demás a propósito, no vienen pre-marcadas — pedir un documento
    // más es una decisión suya, no algo que se le imponga por default.
    const [escenariosAGuardar, setEscenariosAGuardar] = useState(['neutro']);
    const alternarEscenarioAGuardar = (clave, marcado) => {
        setEscenariosAGuardar((prev) => (marcado
            ? [...new Set([...prev, clave])]
            : prev.filter((c) => c !== clave)));
    };

    if (!parcela) return null;
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
    // El resultado que se está MIRANDO. Con `escenarioVisto` puesto se
    // toma ese de `escenarios`; si no existe (un backend viejo, o un solo
    // escenario), se cae al que vino — nunca a nada.
    const crudoVisto = (escenarioVisto && resultadoCrudo?.escenarios?.[escenarioVisto])
        || resultadoCrudo;
    const p = crudoVisto ? resultadoAPropuesta(crudoVisto) : parcela.propuesta;
    // ── Cuánta tubería, y de dónde sale el número ───────────────────────
    //
    // Por orden de qué sabe más:
    //
    //   1. La propuesta calculada: es la longitud REDONDEADA a tramo
    //      comercial, o sea lo que se compra.
    //   2. La red que se dibujó en "Marca tu pozo" y quedó guardada con la
    //      parcela (`red_conduccion`). Existe SIN proyecto, y ese era el
    //      hueco: una parcela en borrador con el pozo marcado y la red
    //      trazada decía "Tubería al pozo: Sin dato", como si el paso 4 no
    //      hubiera servido de nada. Reportado con captura.
    //   3. La distancia corregida a mano.
    const tuberiaM = p?.longitudConduccionM
        ?? (parcela.red_conduccion?.longitud_m ?? null)
        ?? (parcela.longitud_tuberia_m ?? null);
    // Cuántos ramales y codos tiene esa red, para poder decir que el número
    // no es una recta al pozo sino un recorrido que llega a cada bloque.
    const redDibujada = parcela.red_conduccion ?? null;

    // De dónde salió cada precio.
    //
    // Del cálculo en vivo si lo hay; si no, de la FOTO congelada con el
    // proyecto (`precios_referencia`, ver calculos/models.py). Antes solo
    // existía lo primero: al cerrar la propuesta o al volver días después,
    // los enlaces desaparecían y ya no había forma de comprobar una cifra
    // más que en el PDF — que puede estar impreso, perdido o borrado.
    // Reportado tal cual.
    const tiendasDeReferencia = referenciasDe(p?.cumplen).length
        ? referenciasDe(p?.cumplen)
        : referenciasCongeladas(parcela?.propuesta?.precios_referencia);
    const { hsp: hspCalculado, precipitacionMm: precipitacionCalculada } = crudoVisto
        ? resumenClimaticoDe(crudoVisto)
        : { hsp: null, precipitacionMm: null };
    const hectareas = (parcela.areaM2 / 10000).toFixed(2);
    // Los ids de lo que la propuesta USA, para poder marcarlos en la lista
    // de compatibles. Sin esto, un equipo caro de la lista parecía el
    // precio del sistema.
    // Los escenarios que el servidor calculó, y cuál se mira.
    const escenariosDisponibles = Object.keys(resultadoCrudo?.escenarios ?? {});
    const escenarioActual = escenarioVisto
        ?? crudoVisto?.supuestos?.escenario
        ?? escenariosDisponibles[0];

    // De dónde salió el Kc de CADA cultivo en el último cálculo real —
    // 'curva' (FAO-56, con las 4 etapas) o 'kc_medio' (el plano, cuando
    // falta alguna etapa o la parcela no tiene fecha de siembra). Ya lo
    // calculaba el motor (engine.py/brain.py::resumen_cultivos) y ya
    // viajaba en la respuesta — nadie lo leía en el frontend. Reportado:
    // "al dimensionar debe regresar al frontend esos valores [...] nada
    // silencioso". Se usa el crudo si hay uno recién calculado en esta
    // sesión; si no, el de la última propuesta guardada.
    const origenKcPorCultivo = Object.fromEntries(
        (crudoVisto?.agronomia?.reparto ?? parcela.propuesta?.agronomia?.reparto ?? [])
            .map((r) => [r.cultivo_id, r.origen_kc]),
    );

    // Lo que el mapa necesita para dibujar la parcela. Mismos helpers que
    // la miniatura: si se calcularan aparte, el recuadro de la lista y el
    // mapa de aquí podrían enseñar cosas distintas de la misma parcela.
    const vertices = parcela.vertices ?? null;
    const anguloRejilla = parcela.rejilla_meta?.angulo ?? 0;
    const celdasPintadas = vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId, anguloRejilla)
        : null;
    const rejillaMecates = vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0], anguloRejilla)
        : null;
    const etiquetas = vertices ? etiquetasDeMecates(parcela, vertices) : null;

    const guardar = async () => {
        if (!resultadoCrudo) return;
        setError(null);
        setGuardando(true);
        // `parcela.id` viene normalizado como "PRC-<id numérico>" (ver
        // utils/parcelasGuardadas.js) — el backend necesita el numérico.
        const idNumerico = Number(parcela.id.split('-')[1]);
        try {
            await guardarProyecto(
                idNumerico, resultadoCrudo, parcela.nombre, escenariosAGuardar,
                // Sin cuenta se pide el DOCUMENTO, no el guardado: es lo
                // único que puede tener quien entró como invitado, y
                // pedirle lo otro le devolvería un 409 que no puede
                // resolver desde este botón.
                { soloDocumento: esInvitado },
            );
            // Marca la parcela como dimensionada — mismo campo que ya lee
            // ESTADO_LABEL en parcelasGuardadas.js ('activo' → 'Dimensionado').
            await actualizarParcelaTrazada(idNumerico, { estado_parcela: 'activo' });
            // El paso "Dimensiona tu primera parcela" (utils/primerosPasos.js)
            // depende de los proyectos guardados — sin esto, la campana
            // seguía marcando el paso pendiente hasta el próximo login.
            recargarPrimerosPasos();
            setGuardado(true);
            // El documento arranca SOLO al guardar (el backend lo encola),
            // así que no hay un segundo botón que nadie tocaba. Se dice
            // aquí para que la espera tenga explicación: guardar es
            // instantáneo y el PDF tarda unos segundos.
            if (esInvitado) {
                avisoOk('Tu documento se está generando. Podrás descargarlo '
                    + 'en unos segundos.');
                // ── El momento de ofrecer la cuenta ─────────────────────
                //
                // Aquí y no antes: acaba de terminar el trabajo, así que
                // "no lo pierdas" significa algo concreto. Ofrecerlo al
                // entrar es pedirle una cuenta para algo que todavía no
                // sabe si le sirve.
                //
                // Con las dos salidas de verdad, no una sola: quien quiere
                // seguir mirando puede, y el aviso de la campana sigue ahí
                // para cuando decida (`PASOS_INVITADO`).
                presentAlert({
                    header: 'Guarda lo que acabas de hacer',
                    message: 'Sin cuenta, tu parcela y este cálculo se '
                        + 'pierden cuando caduque la sesión. Si creas una '
                        + 'cuenta ahora, se queda todo tal como está: no '
                        + 'hay que volver a trazar ni a calcular.',
                    buttons: [
                        { text: 'Ahora no', role: 'cancel' },
                        { text: 'Crear mi cuenta', handler: () => pedirRegistro() },
                    ],
                });
            } else {
                avisoOk('Parcela dimensionada. El documento se está generando.');
            }
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo guardar la propuesta.');
        } finally {
            setGuardando(false);
        }
    };

    // Guarda la distancia de tubería medida a mano — o, si se vacía el
    // campo, vuelve a estimarla de la geometría real (o al respaldo fijo
    // si tampoco hay pozo marcado). Mismo endpoint que ya usa
    // RiegoMedidoPanel.jsx, un solo campo a la vez.
    const guardarTuberia = async () => {
        setGuardandoTuberia(true);
        try {
            const idNumerico = Number(parcela.id.split('-')[1]);
            await actualizarParcelaTrazada(idNumerico, {
                longitud_tuberia_m: valorTuberia === '' ? null : Number(valorTuberia),
            });
            avisoOk(valorTuberia === '' ? 'Se vuelve a estimar de tu trazo.' : 'Distancia guardada.');
            setEditandoTuberia(false);
            // Se rehace el cálculo con la distancia nueva SIN vaciar la
            // pantalla: cambió una entrada, no desapareció la propuesta.
            await recalcular();
        } catch (err) {
            avisoError(err, 'No se pudo guardar la distancia.');
        } finally {
            setGuardandoTuberia(false);
        }
    };

    // Manda de verdad el punto — mismo PATCH que ya acepta `punto_equipo`
    // (app/gis/routes.py). Recalcula: el trazado que se ve (bomba, paneles,
    // controlador) sale de ese punto, y con uno nuevo el dibujo anterior ya
    // no corresponde. Solo lo llama el botón "Guardar posición" — arrastrar
    // por sí solo ya NO dispara esto (ver `posicionPendiente`).
    const guardarPuntoEquipo = async () => {
        if (!posicionPendiente) return;
        setGuardandoPosicion(true);
        try {
            const idNumerico = Number(parcela.id.split('-')[1]);
            await actualizarParcelaTrazada(idNumerico, { punto_equipo: posicionPendiente });
            avisoOk('Equipo reubicado.');
            setMoviendoEquipo(false);
            setPosicionPendiente(null);
            // Igual que arriba: el trazado y los metros de tubería salen de
            // este punto, así que hay que rehacer el cálculo — pero lo que
            // se ve se queda hasta que llegue el nuevo.
            await recalcular();
        } catch (err) {
            avisoError(err, 'No se pudo guardar la nueva posición.');
        } finally {
            setGuardandoPosicion(false);
        }
    };

    // Salir del modo "mover" sin mandar nada — el marcador arrastrado en el
    // mapa se descarta solo (MapView.jsx lo desmonta al apagar
    // `moviendoEquipo`), así que basta con limpiar lo pendiente.
    const cancelarMoverEquipo = () => {
        setMoviendoEquipo(false);
        setPosicionPendiente(null);
    };

    // Soft delete (recuperable) — mismo endpoint DELETE de siempre, ahora
    // reversible del lado del backend. La parcela desaparece de "Mis
    // Parcelas" y solo queda visible en su vista de "Eliminadas"
    // (MiParcelasPage.jsx), no en Auditoría.
    const eliminarParcela = () =>
        presentAlert({
            header: 'Eliminar parcela',
            message: `"${parcela.nombre}" pasará a "Eliminadas". Se puede restaurar después.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Eliminar',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            const idNumerico = Number(parcela.id.split('-')[1]);
                            await borrarParcelaTrazada(idNumerico);
                            avisoOk('Parcela eliminada.');
                            onDidDismiss();
                        } catch (err) {
                            avisoError(err, 'No se pudo eliminar.');
                        }
                    },
                },
            ],
        });

    // El identificador corto de la parcela, el que se usa al hablar con
    // soporte. Vive en el ENCABEZADO y no encima del mapa: ahí tapaba el
    // terreno y competía con los controles.
    const numeroCorto = String(parcela.id).split('-')[1] ?? parcela.id;

    // ¿Hay una propuesta VIGENTE hecha con estos datos? Entonces los datos que
    // entraron en ella están asentados. Con la propuesta obsoleta —o sin
    // propuesta— no hay nada que proteger: lo que toca es cambiarlos.
    //
    // `resultadoCrudo` cuenta también: un cálculo recién hecho en esta misma
    // pantalla es tan vigente como uno guardado.
    const ajustesAsentados = Boolean(
        (parcela.propuesta && !parcela.propuesta.obsoleta) || resultadoCrudo,
    );

    // Cuántas piezas de riego y cuántos turnos. El dibujo se lee de un
    // vistazo pero no dice cuántos turnos son, y eso cambia la faena
    // diaria.
    // Con qué se riega en esta parcela, para saber qué explicar en la
    // leyenda. Sale del reparto —lo que el usuario eligió— y no del trazado,
    // que puede no estar todavía.
    const metodosEnUso = new Set(
        // El campo del backend es `metodo_riego` (ver
        // `_reparto_serializable` en parcelas/models.py), no
        // `metodo_riego_clave`, que es el nombre del atributo interno de
        // ANTES de serializar. Con el nombre que no existe en el JSON esto
        // leía `undefined` en cada fila y el set quedaba siempre vacío, así
        // que la leyenda nunca resaltaba goteo/aspersión.
        //
        // SIN respaldo al método de la parcela: ya no existe. El método es
        // del mecate, por su cultivo (ver `_metodo_de` en desde_parcela.py).
        // Un cultivo sin método no se cuenta y ya, que además es un caso
        // que hoy ni siquiera se puede calcular hasta asignárselo.
        (parcela.reparto ?? []).map((c) => c.metodo_riego).filter(Boolean),
    );

    // El nombre para PERSONAS del método de riego de un cultivo — `clave`
    // ('goteo'/'aspersion') es para lógica (iconos, sets), no para
    // enseñarla tal cual en una pantalla.
    const nombreDeMetodo = (idMetodo, claveRespaldo) => {
        const metodos = obtenerCatalogos().metodosRiego ?? [];
        return metodos.find((m) => m.id === idMetodo)?.nombre
            ?? metodos.find((m) => m.clave === claveRespaldo)?.nombre
            ?? null;
    };

    // Cuántos mecates lleva cada cultivo, y de qué tamaño promedio —
    // sale de `parcela.celdas` (un mecate real puede medir menos de
    // 400 m² si toca el borde de la parcela, ver
    // utils/rejillaMecates.js::microceldasBorde, así que "20×20 m" para
    // todos sería falso en el borde). Reportado tal cual: "en Cultivos
    // únicamente va el tipo, cuánto Kc dicho cultivo, cuántos mecates y
    // dimensión de esos mecates y el ha" — el método de riego NO va aquí.
    const mecatesPorCultivo = (() => {
        const porCultivo = {};
        for (const celda of Object.values(parcela.celdas ?? {})) {
            if (celda.cultivo_id == null) continue;
            if (!porCultivo[celda.cultivo_id]) {
                porCultivo[celda.cultivo_id] = { cantidad: 0, areaTotal_m2: 0 };
            }
            porCultivo[celda.cultivo_id].cantidad += 1;
            porCultivo[celda.cultivo_id].areaTotal_m2 += celda.area_m2 ?? 0;
        }
        return porCultivo;
    })();

    // El Kc (coeficiente de cultivo) sale del mismo catálogo que ya usa
    // el pintor — no es una elección de la parcela, es del cultivo en sí.
    const kcDeCultivo = (cultivoId) =>
        (obtenerCatalogos().cultivos ?? []).find((c) => c.id === cultivoId)?.kc ?? null;

    const resumenEmisores = (() => {
        const r = resultadoCrudo?.trazado?.emisores?.resumen;
        if (!r) return null;
        const que = r.metodo === 'goteo' ? 'líneas de cinta' : 'aspersores';
        // Coma y no punto medio: es una frase corta, y §3.1 deja el punto
        // medio para datos sueltos del mismo rango puestos en fila.
        return `${r.piezas} ${que}, en ${r.sectores} `
            + `sector${r.sectores === 1 ? '' : 'es'}`;
    })();

    return (
        // A PANTALLA COMPLETA. Con el alto por omisión de Ion el mapa cabía
        // en 280 px y la ficha quedaba en un canuto con scroll: esta vista
        // es la de mirar la parcela entera, no un aviso.
        <IonModal
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            className="modal-parcela"
            // ── El mapa se queda vivo entre aperturas ──────────────────
            //
            // Sin esto, Ionic desmonta el contenido al cerrar y el mapa se
            // crea DESDE CERO cada vez que se abre el detalle: el estilo, el
            // terreno, el dosel y todas las teselas otra vez. Son varios
            // segundos por apertura para volver a ver exactamente lo mismo,
            // y se notaba — "la instancia muere a cada rato y eso retrasa".
            //
            // Manteniéndolo montado, la segunda apertura es instantánea. Y
            // para que no cueste nada mientras tanto, el mapa entra en PAUSA
            // al cerrarse (ver `enPausa` más abajo): sigue ahí, con su
            // terreno cargado, sin animar ni remuestrear. Es lo que se pidió
            // — "que quede en segundo plano consumiendo lo mínimo para
            // abrirse rápido".
            keepContentsMounted
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>
                        {parcela.nombre}
                        <span className="modal-parcela__numero">#{numeroCorto}</span>
                    </IonTitle>
                    <IonButtons slot="end">
                        {onEditar && (
                            <IonButton onClick={onEditar} aria-label="Editar la parcela">
                                <IonIcon slot="icon-only" icon={createOutline} />
                            </IonButton>
                        )}
                        <IonButton color="danger" onClick={eliminarParcela} aria-label="Eliminar parcela">
                            <IonIcon slot="icon-only" icon={trashOutline} />
                        </IonButton>
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent>
                {/* Ubicación (mapa estático) */}
                {/* ── El mapa de la parcela, de verdad ────────────────
                    Antes era un `zoom` fijo con un alfiler en el centroide:
                    enseñaba DÓNDE cae la parcela y nada más — ni su forma,
                    ni sus mecates, ni el riego. Justo lo que hay que mirar
                    aquí.

                    Ahora es el mismo mapa que al trazar (relieve,
                    vegetación, foto), encuadrado al polígono, con los
                    mecates de su color, las insignias de cultivo y riego, y
                    los sprites del equipo cuando está dimensionado.

                    INTERACTIVO pero acotado: se puede girar y acercar para
                    mirar el trazado de cerca, y `encuadreZoomMax` impide
                    alejarse hasta perder la parcela entre las vecinas —el
                    mismo criterio que ya usa PintorMecates. */}
                <div className="modal-parcela__mapa">
                    <MapView
                        // Mismo remonte que en MapPage: si el navegador se
                        // lleva el contexto WebGL, el botón del aviso vuelve a
                        // montar el mapa entero, con sus efectos, en vez de
                        // dejar un recuadro gris dentro del detalle. Ver
                        // `onReintentar` en MapView.jsx.
                        key={generacionMapa}
                        onReintentar={() => setGeneracionMapa((n) => n + 1)}
                        center={parcela.coords}
                        zoom={17}
                        // La configuración del usuario, no la nuestra: si
                        // tiene el mapa principal en foto plana sin relieve
                        // ni árboles, aquí se ve igual. Ver
                        // utils/preferenciasMapa.js.
                        terrain={prefsMapa.relieve}
                        mostrarDosel={prefsMapa.relieve}
                        baseLayer={prefsMapa.baseLayer}
                        pitch={vistaMapa?.pitch ?? 50}
                        bearing={vistaMapa?.bearing ?? -20}
                        interactive
                        // Los mismos controles que el minimapa del pintor:
                        // sin ellos, en un ratón sin rueda o con el dedo
                        // torpe no hay forma de acercarse ni de enderezar la
                        // cámara si se gira sin querer.
                        // Solo lo que hace falta en un recuadro que ya
                        // enseña UNA parcela encuadrada: ángulo, zoom y
                        // capa base. El buscador de lugares y las capas de
                        // datos son del mapa grande.
                        controles="basicos"
                        // La capa base decía estar en ese juego pero no
                        // llegaba: el control solo se monta si hay a quién
                        // avisar del cambio, y aquí no se le pasaba nadie.
                        // Se guarda en la preferencia global, la misma que
                        // se estaba LEYENDO tres líneas más arriba — mirar
                        // una parcela en foto y salir al mapa grande en
                        // relieve sería la aplicación contradiciéndose.
                        onBaseLayerChange={(v) => guardarPreferenciaMapa({ baseLayer: v })}
                        encuadrarA={vertices}
                        // Aire alrededor de la parcela para ver dónde cae.
                        // Se sigue pudiendo acercar a mano hasta el detalle
                        // del trazado: lo que cambia es dónde ABRE.
                        // Aire suficiente para ver dónde cae la parcela,
                        // sin que se pierda. El tope va alto a propósito:
                        // manda el margen, que es relativo al terreno, y no
                        // un número de zoom que sirve para una parcela y no
                        // para otra.
                        encuadreMargen={0.3}
                        encuadrePadding={24}
                        encuadreZoomMax={20}
                        // Atado a la parcela: se puede mirar de cerca y
                        // asomarse al borde, no pasear por el estado. Esta
                        // vista existe para mirar ESTA parcela.
                        acotarAlEncuadre
                        dibujo={vertices}
                        dibujoCerrado
                        dibujoSoloArea
                        rejilla={rejillaMecates}
                        celdasPintadas={celdasPintadas}
                        etiquetasCeldas={etiquetas}
                        precipitacionMm={parcela.precipitacionMm}
                        // El del cálculo recién hecho si lo hay; si no, el
                        // que se guardó con el proyecto. Sin esto, reabrir
                        // una parcela ya dimensionada enseñaba el mapa
                        // pelado hasta volver a calcular.
                        trazadoRiego={crudoVisto?.trazado ?? parcela.trazado ?? trazadoPrevio}
                        // Qué piezas hay, para enseñarlas DEBAJO del mapa.
                        // El mapa ya no las escribe encima de sí mismo.
                        onResumenEquipo={setResumenEquipo}
                        moviendoEquipo={moviendoEquipo}
                        // Solo guarda la posición LOCALMENTE al soltar — el
                        // envío de verdad lo dispara el botón "Guardar
                        // posición" (ver los chips más abajo), no el
                        // arrastre en sí.
                        onMoverEquipo={setPosicionPendiente}
                        onReady={() => setMapaListoDe(claveApertura)}
                        // Con el detalle cerrado el mapa sigue montado pero
                        // no trabaja. Ver `keepContentsMounted` arriba.
                        enPausa={!isOpen}
                        style={{ position: 'absolute', inset: 0 }}
                    />

                    {/* Mientras el mapa carga.
                        Sin esto se veía un rectángulo gris durante los
                        segundos que tarda el terreno, sin nada que dijera si
                        estaba trabajando o si había fallado — y con la
                        parcela apareciendo de golpe al final. Mismo
                        tratamiento que el mini-mapa del pintor. */}
                    {!mapaListo && (
                        <div
                            style={{
                                position: 'absolute', inset: 0,
                                display: 'flex', alignItems: 'center',
                                justifyContent: 'center', gap: 10,
                                background: 'var(--ion-color-light, #f1f1ef)',
                            }}
                        >
                            <IonSpinner name="crescent" />
                            <IonNote>Cargando el terreno…</IonNote>
                        </div>
                    )}
                </div>

                {/* ── Lo que hay en el mapa, DEBAJO del mapa ─────────────
                    Esto vivía encima del terreno: una tarjeta anclada al
                    equipo y un recuadro negro en la esquina. Las dos cosas
                    tapaban justamente lo que se quiere mirar, y se pidió
                    dos veces sacarlas.

                    Aquí la información es la misma y no estorba a nadie.
                    Cada chip es una pieza; el número de piezas iguales va
                    en el propio chip ("Panel solar x2"). Va PRIMERO, pegado
                    al mapa — pedido explícito: "muévelo más arriba", antes
                    quedaba después de la leyenda y el diagrama de riego. */}
                {(resumenEquipo || resumenEmisores) && (
                    <div className="modal-parcela__chips">
                        {resumenEmisores && (
                            <span className="chip-mapa chip-mapa--dato">
                                {resumenEmisores}
                            </span>
                        )}
                        {resumenEquipo?.piezas.map((p) => (
                            <span key={p.tipo} className="chip-mapa" title={p.etiqueta ?? undefined}>
                                {p.n > 1 ? `${p.nombre} x${p.n}` : p.nombre}
                            </span>
                        ))}
                        {/* Lleva al PASO DEL POZO del asistente, no a
                            arrastrar el marcador aquí.

                            Arrastrarlo en este mapa no servía de mucho:
                            mover el equipo es volver a decidir de dónde sale
                            el agua, y eso es justo lo que hace el paso
                            «Marca tu pozo» —con su regla graduada, la
                            brújula de orientación, la red dibujándose en
                            vivo y los metros por ramal—. Reportado: "eso no
                            me sirve; si quiero mover algo es recalcular, o
                            que me mande a la cuarta etapa".

                            Misma ruta que «Editar la parcela» (el asistente
                            abre en el reparto y el pozo está a un paso), así
                            que la coordenada se guarda por el camino de
                            siempre y no por uno propio de esta pantalla. */}
                        {resumenEquipo && !moviendoEquipo && irAlPasoDelPozo && (
                            <button
                                type="button"
                                className="chip-mapa chip-mapa--aviso"
                                onClick={irAlPasoDelPozo}
                            >
                                {/* "Posición supuesta" no lo entendía nadie,
                                    y con razón: no decía QUÉ estaba
                                    supuesto ni qué se podía hacer al
                                    respecto. Ahora el propio chip es el
                                    botón para corregirlo — arrastrando,
                                    no describiendo el problema y dejando
                                    la solución en otro lado. Reportado tal
                                    cual: "se ve muy diagonal y artificial". */}
                                {resumenEquipo.supuesto
                                    ? 'No sabemos dónde está tu pozo. Toca para marcarlo'
                                    : 'Mover el pozo y la bomba'}
                            </button>
                        )}
                        {/* Arrastrar por sí solo YA NO manda nada — solo
                            mueve el marcador en el mapa (`posicionPendiente`).
                            Reportado tal cual: "que no dispare un cálculo o
                            algo, que sea hasta que se guarde". "Guardar
                            posición" se deshabilita hasta que de verdad se
                            soltó el marcador al menos una vez. */}
                        {moviendoEquipo && (
                            <>
                                <span className="chip-mapa chip-mapa--dato">
                                    Arrastra el marcador rojo del mapa hasta tu pozo
                                </span>
                                <button
                                    type="button"
                                    className="chip-mapa chip-mapa--aviso"
                                    disabled={!posicionPendiente || guardandoPosicion}
                                    onClick={guardarPuntoEquipo}
                                >
                                    {guardandoPosicion ? 'Guardando…' : 'Guardar posición'}
                                </button>
                                <button
                                    type="button"
                                    className="chip-mapa"
                                    disabled={guardandoPosicion}
                                    onClick={cancelarMoverEquipo}
                                >
                                    Cancelar
                                </button>
                            </>
                        )}
                    </div>
                )}

                {/* Qué es cada cosa del dibujo. Va aquí, con los chips, y no
                    sobre el terreno: los rótulos encima tapan justo la
                    esquina del equipo. */}
                <LeyendaRiego
                    hayGoteo={metodosEnUso.has('goteo')}
                    hayAspersion={metodosEnUso.has('aspersion')}
                    hayEquipo={Boolean(resumenEquipo)}
                />

                {/* La leyenda de arriba dice QUÉ es cada trazo del mapa; esto
                    dice qué HACE cada método sobre la tierra, que es otra cosa
                    y es la que decide el tamaño de la bomba. Se marca el que
                    lleva esta parcela, y con reparto mixto no se marca ninguno:
                    los dos están en uso. */}
                {metodosEnUso.size > 0 && (
                    <DiagramaRiego
                        metodo={metodosEnUso.size === 1
                            ? [...metodosEnUso][0] : null}
                    />
                )}

                {/* Cultivos, en su PROPIA lista con su propio encabezado —
                    no un renglón disfrazado de encabezado dentro de la
                    lista de "Parcela". Antes el "Cultivos" solo lo llevaba
                    la primera fila (`i === 0 ? 'Cultivos' : NBSP`, un
                    espacio-no-separable) y las demás quedaban con la
                    etiqueta en blanco y el nombre del cultivo metido en la
                    nota chica en vez de ser la etiqueta principal — se
                    leía como un renglón roto, no como una sección.
                    Reportado tal cual, con el HTML de la lista: "no
                    muestra correctamente los apartados divididos como
                    cultivos".

                    TODOS los cultivos, con su superficie y su riego. Antes
                    decía `parcela.cultivo`, que es solo el DOMINANTE —el
                    de más mecates, guardado para las vistas que enseñan
                    uno—: una parcela con maíz, frijol y calabaza decía
                    "Maíz / Milpa" y no había forma de saber que había más.
                    En el detalle, que es donde se va a mirar, eso es
                    esconder la mitad.

                    Sin reparto (parcela sin mecates pintados) se cae al
                    dominante, que es lo único que hay. */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Cultivos</IonLabel>
                    </IonListHeader>
                    {(parcela.reparto?.length ?? 0) > 0 ? (
                        parcela.reparto.map((c) => {
                            // El método de riego NO va aquí — esto es
                            // sobre el CULTIVO (qué es, cuánto rinde, en
                            // cuántos mecates y cuánto mide cada uno), no
                            // sobre cómo se riega, que ya tiene su propia
                            // fila en "Parcela". Reportado tal cual.
                            const kc = kcDeCultivo(c.cultivo_id);
                            const mecates = mecatesPorCultivo[c.cultivo_id];
                            const m2Promedio = mecates?.cantidad
                                ? Math.round(mecates.areaTotal_m2 / mecates.cantidad)
                                : null;
                            // 'kc_medio' = el último cálculo usó el Kc plano
                            // para ESTE cultivo, no la curva por etapas —
                            // falta alguna etapa, o la parcela no tiene
                            // fecha de siembra. undefined = no hay cálculo
                            // reciente que mirar todavía.
                            const usaKcPlano = origenKcPorCultivo[c.cultivo_id] === 'kc_medio';
                            return (
                                <IonItem key={c.cultivo_id}>
                                    <IonIcon
                                        slot="start"
                                        icon={leafOutline}
                                        style={{ color: colorDeCultivoId(c.cultivo_id) }}
                                    />
                                    <IonLabel>
                                        {c.nombre}
                                        <IonNote className="ion-text-wrap" style={{ display: 'block' }}>
                                            {kc != null && `Kc ${kc}`}
                                            {mecates && (kc != null ? ', ' : '')}
                                            {mecates && `${mecates.cantidad} mecate${mecates.cantidad === 1 ? '' : 's'}`}
                                            {mecates && m2Promedio != null && ` (~${m2Promedio} m² c/u)`}
                                        </IonNote>
                                        {usaKcPlano && (
                                            <IonNote className="ion-text-wrap" color="warning" style={{ display: 'block' }}>
                                                Kc plano todo el año, faltan etapas o fecha de siembra
                                                para usar la curva real de este cultivo.
                                            </IonNote>
                                        )}
                                    </IonLabel>
                                    <IonNote slot="end">
                                        {c.area_ha != null ? `${c.area_ha.toFixed(3)} ha` : ''}
                                    </IonNote>
                                </IonItem>
                            );
                        })
                    ) : (
                        <IonItem className="detalle__fila-simple">
                            <IonIcon slot="start" icon={leafOutline} color="success" />
                            <IonLabel>Cultivo</IonLabel>
                            <IonNote slot="end">{parcela.cultivo}</IonNote>
                        </IonItem>
                    )}
                </IonList>

                {/* Parcela */}
                <IonList inset className="detalle__lista-simple">
                    <IonListHeader>
                        <IonLabel>Parcela</IonLabel>
                    </IonListHeader>
                    <IonItem>
                        <IonIcon slot="start" icon={locationOutline} color="primary" />
                        <IonLabel>Municipio</IonLabel>
                        <IonNote slot="end">{parcela.municipio}</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        <IonLabel>Superficie</IonLabel>
                        <IonNote slot="end">{hectareas} ha</IonNote>
                    </IonItem>
                    <IonItem>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <IonLabel>Riego</IonLabel>
                        {/* Antes decía un único método (`parcela.cicloRiego`,
                            el de la parcela entera) aunque un cultivo tenga
                            su propio método distinto (`riegoPorCultivo`,
                            ver NuevaParcelaModal.jsx) — con reparto mixto
                            esa fila mentía. `metodosEnUso` ya suma los
                            métodos REALES de cada cultivo del reparto;
                            solo se cae al de la parcela cuando todavía no
                            hay reparto que mirar (mecates sin pintar).
                            Reportado tal cual. */}
                        <IonNote slot="end" className="ion-text-wrap">
                            {metodosEnUso.size > 0
                                ? [...metodosEnUso].map((clave) => nombreDeMetodo(null, clave) ?? clave).join(', ')
                                : parcela.cicloRiego}
                        </IonNote>
                    </IonItem>
                    <IonItem lines="none">
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        {/* PRESETS, no un campo de metros — ver
                            `pages/data/tuberiaPozo.data.js` para el porqué.
                            Con el pozo marcado en el mapa, la primera
                            opción es la medida REAL del trazo y el resto
                            quedan como corrección; sin él, son lo único
                            que hay y por eso se ofrecen en palabras
                            ("cerca", "lejos") y no en cifras que nadie
                            midió. */}
                        {editandoTuberia ? (
                            <>
                                <IonSelect
                                    label="Tubería al pozo"
                                    labelPlacement="stacked"
                                    interface="action-sheet"
                                    cancelText="Cancelar"
                                    placeholder="Elige qué tan lejos está"
                                    value={valorTuberia}
                                    onIonChange={(e) => setValorTuberia(e.detail.value)}
                                >
                                    {parcela.punto_equipo != null && (
                                        <IonSelectOption value="">
                                            {tuberiaM != null
                                                ? `Medida de tu trazo (${Math.round(tuberiaM * 10) / 10} m)`
                                                : 'Medida de tu trazo'}
                                        </IonSelectOption>
                                    )}
                                    {/* Los presets ("cerca", "a media parcela",
                                        "lejos") SOLO si no hay recorrido
                                        dibujado. Con el pozo marcado en el
                                        paso 4 la red está medida vuelta por
                                        vuelta, y ofrecer al lado un "más o
                                        menos 50 m" invita a sustituir un dato
                                        medido por uno a ojo — que es
                                        exactamente lo que no queremos que
                                        pase. Sin dibujo siguen siendo la
                                        respuesta buena, y por eso no se
                                        quitan del todo. */}
                                    {!redDibujada && DISTANCIAS_POZO.map((d) => (
                                        <IonSelectOption key={d.valor} value={String(d.valor)}>
                                            {`${d.etiqueta} · ${d.valor} m`}
                                        </IonSelectOption>
                                    ))}
                                </IonSelect>
                                <IonButton slot="end" fill="clear" size="small"
                                    disabled={guardandoTuberia} onClick={guardarTuberia}>
                                    {guardandoTuberia ? <IonSpinner name="dots" /> : <IonIcon icon={checkmarkCircle} slot="icon-only" />}
                                </IonButton>
                                <IonButton slot="end" fill="clear" size="small"
                                    disabled={guardandoTuberia} onClick={() => setEditandoTuberia(false)}>
                                    Cancelar
                                </IonButton>
                            </>
                        ) : (
                            <>
                                <IonLabel className="ion-text-wrap">
                                    Tubería al pozo
                                    {/* De DÓNDE salió el número. Una medida
                                        del trazo y un preset elegido a ojo
                                        no valen lo mismo, y quien va a
                                        comprar la manguera tiene que poder
                                        distinguirlo (mismo criterio que
                                        `origen_profundidad`). */}
                                    <IonNote className="prefs-hint">
                                        {parcela.longitud_tuberia_m != null
                                            ? (distanciaPresetDe(parcela.longitud_tuberia_m)?.etiqueta
                                                ?? 'Corregida a mano')
                                            : redDibujada
                                                // Lo que de verdad se trazó, con
                                                // sus números: el recorrido llega
                                                // a cada bloque sembrado, no es
                                                // una recta al pozo, y decirlo
                                                // es lo que explica el largo.
                                                ? `Del recorrido que dibujaste`
                                                    + (redDibujada.bloques
                                                        ? `, a ${redDibujada.bloques} `
                                                          + `${redDibujada.bloques === 1 ? 'bloque' : 'bloques'}`
                                                        : '')
                                                    + (redDibujada.codos
                                                        ? ` y ${redDibujada.codos} `
                                                          + `${redDibujada.codos === 1 ? 'vuelta' : 'vueltas'}`
                                                        : '')
                                                : parcela.punto_equipo != null
                                                    ? 'Medida de tu trazo'
                                                    : 'Aún sin elegir'}
                                    </IonNote>
                                </IonLabel>
                                <IonNote slot="end">
                                    {tuberiaM != null ? `${Math.round(tuberiaM * 10) / 10} m` : 'Sin dato'}
                                </IonNote>
                                <IonButton slot="end" fill="clear" size="small" aria-label="Editar distancia de tubería"
                                    onClick={() => {
                                        setValorTuberia(parcela.longitud_tuberia_m != null ? String(parcela.longitud_tuberia_m) : '');
                                        setEditandoTuberia(true);
                                    }}>
                                    <IonIcon icon={createOutline} slot="icon-only" />
                                </IonButton>
                            </>
                        )}
                    </IonItem>
                    <IonItem lines="none">
                        <IonLabel>Estado del proyecto</IonLabel>
                        {/* El contraste sale del propio color (no blanco fijo):
                            en modo oscuro varios tonos de la paleta son claros. */}
                        <IonChip
                            slot="end"
                            style={{
                                '--background': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]})`,
                                '--color': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]}-contrast)`,
                            }}
                        >
                            <IonLabel>{parcela.estadoProyecto}</IonLabel>
                        </IonChip>
                    </IonItem>
                </IonList>

                {/* Las dos medidas que más mueven el presupuesto. Va aquí,
                    ANTES de la propuesta, porque medirlas la cambia — y si
                    estuviera debajo se leería como un detalle del resultado
                    en vez de como una entrada suya. */}
                <RiegoMedidoPanel
                    ref={refSuelo}
                    conPie
                    parcela={parcela}
                    onSeleccionSinGuardar={setSinGuardar}
                    // ASENTADO cuando ya hay una propuesta vigente: este dato
                    // entró en ese cálculo, y dejarlo suelto permitía cambiarlo
                    // por descuido y quedarse con una propuesta que ya no
                    // correspondía a lo que enseña la pantalla. Se abre a
                    // propósito, con su confirmación.
                    //
                    // Una propuesta OBSOLETA no bloquea: ya no vale, y lo que
                    // toca justamente es tocar los datos y volver a calcular.
                    asentado={ajustesAsentados}
                    // Medir cambia el cálculo, así que la propuesta que
                    // había en pantalla deja de valer: se descarta en vez
                    // de dejarla ahí contradiciendo a las medidas nuevas.
                    onGuardado={recalcular}
                />

                {/* Con qué se riega cada cultivo. Va junto a las medidas y
                    antes de la propuesta por lo mismo: es una ENTRADA del
                    cálculo, no un detalle del resultado. Los avisos salen
                    del dimensionado cuando lo hay; antes de dimensionar,
                    del propio reparto que manda el backend. */}
                <MetodoPorCultivoPanel
                    ref={refRiego}
                    conPie
                    parcela={parcela}
                    asentado={ajustesAsentados}
                    avisos={resultadoCrudo?.agronomia?.avisos_metodo
                        ?? avisosDelReparto(parcela)}
                    onGuardado={recalcular}
                />

                {/* Mismo criterio: es una ENTRADA de la conducción, no un
                    detalle del resultado. Un tendido con más vueltas o más
                    válvulas pierde más carga y eso puede cambiar la bomba
                    que se propone.

                    SOLO si no hay tendido dibujado. Con el pozo marcado, el
                    recorrido está medido vuelta por vuelta y las piezas se
                    cuentan de él (`accesorios_de_red` en trazado.py):
                    preguntar entonces "¿va derecho o da vueltas?" es pedirle
                    al agricultor que adivine un dato que ya tenemos, y peor,
                    dejarle contradecir el dibujo. Cuando se salta el paso
                    del pozo —que es opcional— el preset sigue siendo la
                    respuesta buena, y por eso no se quita. */}
                {!parcela.red_conduccion && (
                    <AccesoriosPresetPanel
                        ref={refAccesorios}
                        conPie
                        parcela={parcela}
                        onGuardado={recalcular}
                    />
                )}

                {/* La propuesta, dentro de su propio límite.
                    Es la parte que hace el trabajo pesado y la que puede
                    traer cifras raras (un arreglo que no cierra deja el
                    costo en null, una parcela sin bomba deja el objeto
                    vacío). Un fallo AQUÍ tiene que comerse este panel y
                    dejar el resto del detalle en pie — el mapa, las
                    medidas, el riego por cultivo—, no la pantalla entera.
                    Ver components/LimiteDeError.jsx. */}
                <LimiteDeError donde="propuesta de dimensionamiento">
                    {/* Propuesta de dimensionamiento.

                        Una parcela recién TRAZADA en el mapa todavía no tiene
                        propuesta: existe el terreno pero nadie ha corrido el
                        dimensionamiento. Antes esta sección leía `p.deficitM3Dia`
                        a pelo y abrir una parcela así reventaba el modal entero.
                        Ahora se dice lo que pasa —que falta dimensionar— en vez de
                        enseñar ceros, que se leerían como un resultado real. */}
                    {calculando && !p ? (
                        // PRIMER cálculo: no hay nada anterior que enseñar,
                        // así que el esqueleto. Nada de porcentaje:
                        // /dimensionar es una simulación al vuelo, sin etapas
                        // reales que reportar, y un progreso fabricado por
                        // tiempo mentiría.
                        <SkeletonDatosProyecto />
                    ) : p ? (
                        <IonList inset className={calculando ? 'propuesta--actualizando' : undefined}>
                            <IonListHeader>
                                <IonLabel>Propuesta de dimensionamiento</IonLabel>
                            </IonListHeader>

                            {/* RECÁLCULO sobre una propuesta que ya existe.
                                Se queda a la vista, atenuada y con este aviso
                                encima, en vez de sustituirla por un esqueleto:
                                vaciar la pantalla al guardar cualquier ajuste
                                dejaba la sensación de que el trabajo se había
                                perdido, y con él se iban los enlaces a las
                                tiendas y la comparación de escenarios.

                                El aviso es la condición para poder hacerlo:
                                enseñar cifras de la versión anterior SIN
                                decirlo sí sería engañoso, que es de lo que
                                avisaba el esqueleto. Dicho, no lo es. */}
                            {calculando && (
                                <IonItem lines="full">
                                    <IonSpinner name="dots" slot="start" />
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Actualizando con lo que acabas de guardar.
                                            Las cifras de abajo son del cálculo anterior.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}

                            {/* Con qué supuestos. Los dos vienen ya
                                calculados del servidor, así que alternar no
                                pide nada — y no es un detalle menor: la
                                diferencia entre ser prudente y ser optimista
                                con la lluvia útil y la suciedad de los
                                paneles vale un panel de cinco. Verla es lo
                                que permite decidir cuánto margen se quiere. */}
                            {escenariosDisponibles.length > 1 && (
                                <>
                                    <IonItem lines="none">
                                        <IonSegment
                                            value={escenarioActual}
                                            onIonChange={(e) => setEscenarioVisto(e.detail.value)}
                                        >
                                            {escenariosDisponibles.map((clave) => (
                                                <IonSegmentButton key={clave} value={clave}>
                                                    <IonLabel>{ETIQUETA_ESCENARIO[clave] ?? clave}</IonLabel>
                                                </IonSegmentButton>
                                            ))}
                                        </IonSegment>
                                    </IonItem>
                                    <IonItem lines="full">
                                        <IonNote className="ion-text-wrap">
                                            {EXPLICACION_ESCENARIO[escenarioActual]
                                                ?? 'Otro juego de supuestos.'}
                                        </IonNote>
                                    </IonItem>
                                </>
                            )}
                            {/* Los DATOS simples (icono + etiqueta + valor) en
                                una rejilla — 2 columnas en móvil, 3 desde
                                tablet, con el mismo `DatoProyecto` que ya usa
                                Mi Resumen para estos MISMOS campos del
                                último proyecto. Lo que no es un dato suelto
                                (el desglose de presión, la tubería, la
                                lluvia, los avisos, "lo que la bomba tiene
                                que dar") sigue como renglón de lista, debajo
                                de la rejilla — pedido explícito: columnas
                                con espacio para mostrarlas, filas en móvil. */}
                            <IonGrid style={kpiGridStyle}>
                                <IonRow className="lq-stagger">
                                    <DatoProyecto
                                        sizeMd="4"
                                        icon={waterOutline} color="primary"
                                        label={<>Déficit hídrico <QueEsEsto clave="demanda" /></>}
                                        value={p.deficitM3Dia} unit="m³/día"
                                    />
                                    <DatoProyecto
                                        sizeMd="4"
                                        icon={trendingUpOutline} color="medium"
                                        label={<>Carga dinámica total (CDT) <QueEsEsto clave="cdt" /></>}
                                        value={p.cdtM} unit="m"
                                    />
                                    <DatoProyecto
                                        sizeMd="4"
                                        icon={sunnyOutline} color="warning"
                                        label={<>HSP promedio <QueEsEsto clave="hsp" /></>}
                                        value={hspCalculado ?? p.hsp} unit="h/día"
                                    />
                                    <DatoProyecto
                                        sizeMd="4"
                                        icon={rainyOutline} color="primary"
                                        label="Precipitación"
                                        value={precipitacionCalculada ?? p.precipitacionMm} unit="mm/mes"
                                    />
                                    <DatoProyecto
                                        sizeMd="4"
                                        icon={flashOutline} color="warning"
                                        label={<>Potencia fotovoltaica <QueEsEsto clave="kwp" /></>}
                                        value={p.potenciaFvKwp} unit="kWp"
                                    />
                                </IonRow>
                            </IonGrid>
                            {/* De qué se compone la presión de riego dentro del
                                CDT — emisor, filtrado, distribución. Los tres YA
                                están sumados en el CDT de arriba, esto solo
                                explica el número, no cambia nada. */}
                            {p.presionRiegoM != null && (
                                <IonItem lines="none">
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Presión de riego: <strong>{p.presionRiegoM} m</strong>
                                            {p.desglosePresion && (
                                                <> (emisor {p.desglosePresion.emisor_m} m, filtrado{' '}
                                                    {p.desglosePresion.filtrado_m} m, distribución{' '}
                                                    {p.desglosePresion.distribucion_m} m)</>
                                            )}
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {/* Cuánta tubería de conducción (pozo→parcela) entra
                                en el CDT de arriba, y de dónde salió: de tu
                                trazo real (con el pozo marcado en el mapa), lo
                                que capturaste a mano, o el valor fijo de
                                siempre porque no hay ninguno de los dos. */}
                            {p.longitudConduccionM != null && (
                                <IonItem lines="none">
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Tubería de conducción: <strong>{p.longitudConduccionM} m</strong>
                                            {p.origenLongitudConduccion === 'marcado' && ', de tu trazo (pozo marcado en el mapa)'}
                                            {p.origenLongitudConduccion === 'medido' && ', medida a mano'}
                                            {p.origenLongitudConduccion === 'respaldo' && ', valor por defecto (marca el pozo en el mapa para uno real)'}
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {/* Descartada — LLUVIA_HABILITADA en utils/lluviaEstilo.js.
                                Era un adorno (no dato), y tras varias rondas de
                                rediseño no convenció; el interruptor desaparece
                                del todo en vez de quedar apagado pero visible. */}
                            {LLUVIA_HABILITADA && (
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={rainyOutline} color="medium" />
                                    <IonLabel className="ion-text-wrap">
                                        Lluvia animada
                                        <IonNote> según la precipitación de cada parcela</IonNote>
                                    </IonLabel>
                                    <IonToggle
                                        slot="end"
                                        checked={lluvia}
                                        onIonChange={(e) => alternarLluvia(e.detail.checked)}
                                        aria-label="Mostrar lluvia animada en los mini-mapas"
                                    />
                                </IonItem>
                            )}
                            {/* Lo que NO cerró, antes que las cifras. Una parcela
                                que pide más módulos que el tope devolvía el número
                                de paneles en blanco, y en blanco se lee como una
                                falla del programa en vez de como el límite de
                                diseño que es. */}
                            {p.avisos?.map((aviso) => (
                                <IonItem key={aviso.codigo} lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                    <IonLabel className="ion-text-wrap">
                                        <p>{aviso.mensaje}</p>
                                    </IonLabel>
                                </IonItem>
                            ))}
                            <IonItem lines={resultadoCrudo ? 'full' : 'none'}>
                                <IonIcon slot="start" icon={gridOutline} color="primary" />
                                {/* Aquí decía "N paneles". Ese número depende de
                                    cuál se compre: con módulos de 550 W hacen
                                    falta menos que con los de 250 W. Lo firme es
                                    la altura y el agua que la bomba tiene que
                                    mover; cuántas piezas son va en la columna de
                                    cada panel, más abajo. */}
                                <IonLabel className="ion-text-wrap">
                                    Lo que la bomba tiene que dar
                                    <IonNote>
                                        {' '}Con estos números puedes comprobar si
                                        una bomba sirve, aunque no esté en la lista
                                    </IonNote>
                                </IonLabel>
                                <IonNote slot="end" className="ion-text-end">
                                    {p.requisitos?.carga_min_m != null
                                        ? `${p.requisitos.carga_min_m} m de altura`
                                        : 'Sin dato'}
                                    <br />
                                    {p.requisitos?.caudal_min_m3h != null
                                        ? `${p.requisitos.caudal_min_m3h} m³/h de agua`
                                        : ''}
                                </IonNote>
                            </IonItem>
                        </IonList>
                    ) : (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Propuesta de dimensionamiento</IonLabel>
                            </IonListHeader>
                            <IonItem lines="full">
                                <IonIcon slot="start" icon={sunnyOutline} color="medium" />
                                <IonLabel className="ion-text-wrap">
                                    Falta dimensionar
                                    <IonNote> Ya tienes el terreno; falta calcular el sistema de riego.</IonNote>
                                </IonLabel>
                            </IonItem>
                            {/* El botón vive en el pie, junto a "Guardar" —
                                dos columnas, ver el pie más abajo. Aquí ya
                                no hace falta un segundo disparador para la
                                misma acción. */}
                            {sinCupo && (
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel className="ion-text-wrap">
                                        <p>
                                            Llegaste a las {cupo.limite} parcelas
                                            dimensionadas del piloto.
                                        </p>
                                        <IonNote>
                                            Elimina el dimensionamiento de otra para
                                            hacer sitio. El trazo de tus parcelas no
                                            se toca.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {!puedeDimensionar(parcela) && (
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="medium" />
                                    <IonNote className="ion-text-wrap">
                                        Falta superficie o ubicación para poder calcular.
                                    </IonNote>
                                </IonItem>
                            )}
                        </IonList>
                    )}

                    {/* ── El motor cambió desde este cálculo ────────────────
                        `desactualizado` lo deriva el backend comparando la
                        `version_capacidades` con la que se guardó el proyecto
                        contra la actual (ver `modelos_parametro.py`), en el
                        momento de LEER — nada que migrar ni tarea que marque
                        nada. Aquí se dice QUÉ cambió, no solo que hay que
                        recalcular: el usuario tiene que poder decidir si le
                        importa, y para eso necesita saber qué se movió.

                        No se muestra junto al aviso de trazo obsoleto: los
                        dos se arreglan con el mismo botón. */}
                    {parcela.propuesta?.desactualizado && !parcela.propuesta?.obsoleta && (
                        <IonList inset>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                <IonLabel className="ion-text-wrap">
                                    <h3>Conviene volver a calcular</h3>
                                    <IonNote>
                                        Estas cifras se guardaron con una versión anterior
                                        del cálculo. Desde entonces la tubería se mide por
                                        el camino real —en escuadra, no en diagonal, así
                                        que sale más larga y pide algo más de bomba— y el
                                        equipo ya no se planta fuera de tu parcela cuando
                                        hay un mecate libre al lado.
                                    </IonNote>
                                </IonLabel>
                            </IonItem>
                        </IonList>
                    )}

                    {/* ── Con qué se va a calcular ─────────────────────────
                        El clima y la profundidad del pozo son la mitad del
                        resultado, y solo se veían DESPUÉS de dimensionar.
                        Aquí se enseñan antes, con su procedencia: son
                        estimaciones interpoladas de las estaciones y pozos
                        más cercanos —no medidas en la parcela—, y quien va a
                        comprar una bomba con esto tiene que poder
                        distinguirlo (§3: el dato y su origen viajan juntos). */}
                    {(climaParcela || cargandoClimaParcela) && (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Con qué se va a calcular</IonLabel>
                            </IonListHeader>
                            {cargandoClimaParcela && !climaParcela ? (
                                <IonItem lines="none">
                                    <IonSpinner name="dots" slot="start" />
                                    <IonNote>Consultando el clima de tu parcela…</IonNote>
                                </IonItem>
                            ) : (
                                <>
                                    <IonGrid style={kpiGridStyle}>
                                        <IonRow>
                                            <DatoProyecto
                                                sizeMd="3"
                                                icon={sunnyOutline} color="warning" label="HSP"
                                                value={climaParcela?.hsp} unit="h/día"
                                                sinDato="Sin datos de irradiación aquí"
                                            />
                                            <DatoProyecto
                                                sizeMd="3"
                                                icon={waterOutline} color="primary" label="ET0"
                                                value={climaParcela?.et0_mm_dia} unit="mm/día"
                                                sinDato="Sin datos de evapotranspiración aquí"
                                            />
                                            <DatoProyecto
                                                sizeMd="3"
                                                icon={rainyOutline} color="primary" label="Precipitación"
                                                value={climaParcela?.precipitacion_mm} unit="mm/mes"
                                                sinDato="Sin datos de lluvia aquí"
                                            />
                                            <DatoProyecto
                                                sizeMd="3"
                                                icon={layersOutline} color="medium" label="Nivel freático"
                                                value={climaParcela?.nivel_freatico_m} unit="m"
                                                sinDato="Sin pozos con medición cerca"
                                            />
                                        </IonRow>
                                    </IonGrid>
                                    <IonItem lines="none">
                                        <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                                        <IonLabel className="ion-text-wrap">
                                            <IonNote>
                                                Estimado para las coordenadas de tu parcela,
                                                interpolando las estaciones y los pozos de CONAGUA
                                                más cercanos. No es una medición en tu terreno.
                                            </IonNote>
                                        </IonLabel>
                                    </IonItem>
                                </>
                            )}
                        </IonList>
                    )}

                    {/* ── Antes de calcular: qué falta y DÓNDE ─────────────
                        El caso normal es un borrador recién trazado: nace sin
                        cultivo y sin método de riego. Antes, tocar "Calcular"
                        —aquí o en el atajo del menú de la tarjeta— corría el
                        motor igual, con el Kc en blanco y el método cayendo a
                        goteo por respaldo, y devolvía una propuesta de otra
                        parcela sin decir una palabra.

                        Se dice el DÓNDE y no solo el qué: los dos datos se
                        arreglan en el asistente de "Editar la parcela", y el
                        botón de abajo lleva ahí directo — el mismo "Editar"
                        del lápiz de la cabecera. */}
                    {faltantes.length > 0 && (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Antes de calcular</IonLabel>
                            </IonListHeader>
                            {faltantes.map((f, i) => (
                                <IonItem
                                    key={f.clave}
                                    lines={i === faltantes.length - 1 && !onEditar ? 'none' : 'full'}
                                >
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{f.que}</h3>
                                        <p>{f.donde}</p>
                                        <IonNote>{f.porque}</IonNote>
                                    </IonLabel>
                                </IonItem>
                            ))}
                            {onEditar && (
                                <IonItem lines="none">
                                    <IonButton
                                        expand="block"
                                        fill="outline"
                                        style={{ width: '100%' }}
                                        onClick={onEditar}
                                    >
                                        <IonIcon slot="start" icon={createOutline} />
                                        Editar la parcela
                                    </IonButton>
                                </IonItem>
                            )}
                        </IonList>
                    )}

                    {error && (
                        <IonList inset>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                <IonNote color="danger" className="ion-text-wrap">{error}</IonNote>
                            </IonItem>
                        </IonList>
                    )}

                    {/* Los equipos que cumplen y sus tiendas, en su propia
                        hoja. El contenido es el mismo de siempre; lo que
                        cambia es que ahora se puede volver a él después de
                        calcular en vez de perderse al cerrar la propuesta. */}
                    <IonModal isOpen={verReferencias}
                              onDidDismiss={() => setVerReferencias(false)}>
                        <IonHeader>
                            <IonToolbar>
                                <IonTitle>Equipos que cumplen</IonTitle>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => setVerReferencias(false)}>
                                        Listo
                                    </IonButton>
                                </IonButtons>
                            </IonToolbar>
                        </IonHeader>
                        <IonContent>
                    {tiendasDeReferencia.length > 0 && (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>De dónde salieron los precios</IonLabel>
                            </IonListHeader>
                            <IonItem lines="full">
                                <IonNote className="ion-text-wrap">
                                    Cada precio viene de una tienda. No hay
                                    acuerdo con ninguna ni se gana nada porque
                                    compres ahí. Los precios cambian:
                                    confírmalos antes de ir.
                                </IonNote>
                            </IonItem>
                            {tiendasDeReferencia.map(({ titulo, producto, enlaces }, i) => (
                                <IonItem key={`${titulo}-${producto.id}`}
                                         lines={i === tiendasDeReferencia.length - 1 ? 'none' : 'full'}>
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{producto.marca} {producto.modelo}</h3>
                                        <IonNote>{titulo}</IonNote>
                                        <div className="chips-tienda">
                                            {enlaces.map((e) => (
                                                // El ANCLA por fuera, y el chip dentro.
                                                //
                                                // `ion-chip` NO acepta `href`: no es un ancla, y
                                                // el atributo se quedaba puesto en el elemento
                                                // sin hacer absolutamente nada. El comentario que
                                                // había aquí afirmaba lo contrario ("un chip que
                                                // ES un enlace") y por eso nadie lo revisó: los
                                                // enlaces a las tiendas llevaban sin funcionar
                                                // desde que se escribieron, y son la única forma
                                                // de ir a comprobar de dónde salió cada precio.
                                                //
                                                // Con un `<a>` de verdad vuelve todo lo que se
                                                // prometía: abrir en otra pestaña, copiar la
                                                // dirección, y que un lector de pantalla lo
                                                // anuncie como enlace.
                                                <a
                                                    key={e.id}
                                                    className="enlace-tienda"
                                                    href={e.url || `tel:${e.telefono}`}
                                                    target={e.url ? '_blank' : undefined}
                                                    rel={e.url ? 'noreferrer noopener' : undefined}
                                                >
                                                <IonChip
                                                    outline
                                                    className="chip-tienda"
                                                >
                                                    <IonIcon icon={e.url ? openOutline : callOutline} />
                                                    <IonLabel>
                                                        {e.tienda}
                                                        {e.precio_mxn != null && `, $${Number(e.precio_mxn).toLocaleString('es-MX')}`}
                                                        {/* La oferta, sólo si sigue viva. Una
                                                            vencida anunciada como oferta es una
                                                            promesa que la tienda ya no cumple. */}
                                                        {e.descuento_vigente && e.descuento_pct
                                                            ? `, oferta ${Math.round(e.descuento_pct)} %` : ''}
                                                    </IonLabel>
                                                </IonChip>
                                                </a>
                                            ))}
                                        </div>
                                    </IonLabel>
                                </IonItem>
                            ))}
                        </IonList>
                    )}
                        </IonContent>
                    </IonModal>

                    {/* ── CUÁNTO de cada cosa ─────────────────────────────
                        Va ANTES de la lista de productos, y es lo que faltaba:
                        la lista dice qué productos sirven, no cuánta zanja hay
                        que abrir ni cuántos aspersores plantar. Reportado tal
                        cual — "no dice cuántos aspersores, ni cuántos metros de
                        tubería o de manguera".

                        Estos números salen del CÁLCULO y no del catálogo: no
                        dependen de qué producto se compre, así que se pueden
                        llevar a cualquier proveedor. */}
                    {p?.materiales?.length > 0 && (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Cuánto hace falta de cada cosa</IonLabel>
                            </IonListHeader>
                            {p.materiales.map((m, i) => (
                                <IonItem key={m.clave}
                                         lines={i === p.materiales.length - 1 ? 'none' : 'full'}>
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{m.que}</h3>
                                        {/* El PORQUÉ junto a la cifra. Un número
                                            solo no se puede comprobar contra el
                                            terreno; con su regla al lado, sí. */}
                                        <IonNote>{m.porque}</IonNote>
                                    </IonLabel>
                                    <IonNote slot="end" className="mono">{m.cuanto}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>
                    )}

                    {/* ── Lo que cumple, TODO, sin señalar ninguno ────────
                        Antes esta lista marcaba uno con palomita verde y decía
                        "la propuesta usa el más barato que cumple". Desde una
                        plataforma pública eso es señalar la mercancía de un
                        particular. Ahora van todos iguales, en orden
                        alfabético, y el costo sale de la mediana de todos. Ver
                        backend/app/calculos/selector.py. */}
                    {CATEGORIAS.some(([k]) => p?.cumplen?.[k]?.length) && (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Equipos que cumplen</IonLabel>
                            </IonListHeader>
                            <IonItem lines="full">
                                <IonNote className="ion-text-wrap">
                                    Todos estos cubren lo que tu parcela
                                    necesita. No hay ninguno recomendado, y el
                                    orden no significa nada: van por marca, en
                                    orden alfabético. Cuál comprar lo decides tú,
                                    con tu técnico y con lo que consigas cerca.
                                </IonNote>
                            </IonItem>
                            {CATEGORIAS
                                .filter(([clave]) => p.cumplen?.[clave]?.length)
                                .map(([clave, titulo], gi, grupos) => (
                                <IonItem key={clave} lines={gi === grupos.length - 1 ? 'none' : 'full'}>
                                    <IonLabel className="ion-text-wrap">
                                        <h3>{titulo} <IonNote>({p.cumplen[clave].length})</IonNote></h3>
                                        <div className="opciones">
                                            {p.cumplen[clave].map((x) => {
                                                const ficha = fichaDe(clave, x);
                                                const cuantos = cantidadDe(clave, x);
                                                return (
                                                <div key={`${x.id}-${x.modelo}`} className="opcion">
                                                    <span className="opcion__nombre">
                                                        {x.marca} {x.modelo}
                                                        {/* QUÉ ENTREGA. Sin esto,
                                                            un renglón de $45,630 al
                                                            lado de otro de $2,682 no
                                                            se podía juzgar: no había
                                                            forma de saber qué da el
                                                            caro que no dé el barato. */}
                                                        {ficha && (
                                                            <IonNote className="opcion__ficha">{ficha}</IonNote>
                                                        )}
                                                    </span>
                                                    <span className="opcion__cifras">
                                                        {/* CUÁNTO de este. Depende
                                                            del producto: dos paneles
                                                            de 550 W o tres de 400
                                                            dan la misma potencia, y
                                                            una tubería se mide en
                                                            metros, no en tramos. */}
                                                        {cuantos && (
                                                            <span className="opcion__cuantos">{cuantos}</span>
                                                        )}
                                                        {precioDeOpcion(clave, x) != null ? (
                                                            <span className="opcion__precio mono">
                                                                ${Number(precioDeOpcion(clave, x)).toLocaleString('es-MX')}
                                                            </span>
                                                        ) : (
                                                            // Un hueco en la columna de precios se lee
                                                            // como un fallo. Se dice que no lo hay.
                                                            <span className="opcion__precio opcion__precio--vacio">
                                                                Sin precio
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>
                                                );
                                            })}
                                        </div>
                                        {/* El ESTIMADO de esta categoría, al pie.
                                            La columna de precios son opciones
                                            sueltas; este es el número que entra en
                                            el total, y sin él había que creerse la
                                            suma sin poder seguirla renglón a
                                            renglón. */}
                                        {estimadoDe(p, clave) != null && (
                                            <p className="opciones__pie">
                                                Estimado de esta parte
                                                <strong className="mono">
                                                    ${estimadoDe(p, clave).toLocaleString('es-MX')}
                                                </strong>
                                            </p>
                                        )}
                                    </IonLabel>
                                </IonItem>
                            ))}
                        </IonList>
                    )}

                    {/* ── De dónde salió cada precio ───────────────────────
                        Se llamaba "Dónde comprarlo". No es una guía de compra:
                        una dependencia pública no manda a nadie a una tienda.
                        Es la FUENTE del dato, que es lo que permite comprobar
                        el cálculo en vez de creérselo. */}
                    {/* ── Las referencias, tras un botón ────────────────
                        Son todos los equipos que cumplen con sus tiendas: en
                        una parcela real pasan de veinte, y desplegados aquí
                        empujaban fuera de la pantalla el resto del detalle.
                        Detrás de un botón se llega igual y no estorban.

                        Y se llega, que era el problema: después de calcular
                        no había forma de volver a ver los equipos que el
                        sistema acababa de recomendar ni de dónde salía cada
                        precio. Reportado tal cual. */}
                    {tiendasDeReferencia.length > 0 && (
                        <IonList inset>
                            <IonItem button detail lines="none"
                                     onClick={() => setVerReferencias(true)}>
                                <IonIcon slot="start" icon={documentTextOutline} color="primary" />
                                <IonLabel className="ion-text-wrap">
                                    Ver los equipos que cumplen
                                    <IonNote>
                                        {' '}{tiendasDeReferencia.length} equipos, con la
                                        tienda y el precio de donde salió cada cifra
                                    </IonNote>
                                </IonLabel>
                            </IonItem>
                        </IonList>
                    )}

                    {/* Inversión + mantenimiento estimado por clima. Sin propuesta
                        ni dato de mantenimiento no hay nada que poner aquí — una
                        IonList vacía no debe montarse. */}
                    {(p || parcela.mantenimientoDias != null) && (
                    <IonList inset>
                        {p && (
                            <>
                            <IonListHeader>
                                <IonLabel>Resumen del costo</IonLabel>
                            </IonListHeader>

                            {/* ── El desglose, para poder SEGUIR la suma ──────
                                Antes aquí sólo estaba el total. Una cifra sola
                                al final de la pantalla hay que creérsela: no
                                había forma de ver de dónde salía ni de
                                contrastarla con las listas de arriba. Ahora
                                cada parte trae su estimado, y sumados dan el
                                total que va debajo.

                                Las que no tienen nada que cumpla salen con su
                                hueco dicho, no escondidas: son justo las que
                                explican que el total se quede corto. */}
                            {(p.costo?.categorias ?? [])
                                .filter((c) => c.n > 0 || c.etiqueta)
                                .map((c) => (
                                <IonItem key={c.clave ?? c.etiqueta} lines="none"
                                         className="modal-parcela__renglon-costo">
                                    <IonLabel className="ion-text-wrap">
                                        {c.etiqueta}
                                        {c.n > 0 ? (
                                            <IonNote>
                                                {' '}{c.unico
                                                    ? 'sólo uno cumple'
                                                    : `${c.n} equipos cumplen`}
                                            </IonNote>
                                        ) : c.no_aplica ? (
                                            <IonNote> No riegas así en esta parcela</IonNote>
                                        ) : null}
                                    </IonLabel>
                                    <IonNote slot="end" className="mono">
                                        {/* "No aplica" y no "Sin dato": una
                                            parcela de puro goteo no lleva
                                            aspersores, y decir "sin dato" ahí
                                            hace pensar que falta algo por
                                            averiguar. No falta: ese gasto no
                                            existe (ver `no_aplica` en
                                            selector.py). */}
                                        {c.mediana_mxn != null
                                            ? `$${c.mediana_mxn.toLocaleString('es-MX')}`
                                            : (c.no_aplica ? 'No aplica' : 'Sin dato')}
                                    </IonNote>
                                </IonItem>
                            ))}

                            <IonItem lines={p.costo ? 'full' : undefined}>
                                <IonIcon slot="start" icon={cashOutline} color="success" />
                                {/* "Puede costar", no "cuesta". No hay un
                                    precio: hay tantos como equipos sirvan, y
                                    esta cifra es el punto medio de todos. */}
                                <IonLabel className="ion-text-wrap">
                                    Lo que puede costar
                                    <IonNote>
                                        {' '}El precio de en medio. La mitad de los
                                        equipos que cumplen cuesta menos y la otra
                                        mitad cuesta más
                                    </IonNote>
                                </IonLabel>
                                <IonNote slot="end" color="success" style={{ fontWeight: 700 }}>
                                    ${p.costoMxn.toLocaleString('es-MX')} MXN
                                </IonNote>
                            </IonItem>
                            {/* ── Buscando bien, y a precio normal ──────────
                                La cifra de arriba sale del precio de la tienda
                                MÁS BARATA de cada equipo: es un piso, no lo
                                que suele costar. Enseñada sola se lee como lo
                                segundo, y así el estimado prometía menos de lo
                                que un agricultor va a pagar si no se recorre
                                todas las tiendas.

                                Solo cuando difieren: si ningún equipo tiene
                                más de una tienda con precio, los dos números
                                son el mismo y repetirlo confundiría. */}
                            {p.costoTipicoMxn != null
                                && Math.round(p.costoTipicoMxn) !== Math.round(p.costoMxn) && (
                                <IonItem lines="full">
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Esa cifra supone que compras en la
                                            tienda más barata de cada equipo. A
                                            precio normal serían{' '}
                                            <strong>
                                                ${Math.round(p.costoTipicoMxn).toLocaleString('es-MX')} MXN
                                            </strong>.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {p.costo?.rango_bajo_mxn != null && (
                                <IonItem lines="full">
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Contando que en unas partes compres más
                                            barato y en otras más caro, lo razonable
                                            es esperar entre{' '}
                                            <strong>${p.costo.rango_bajo_mxn.toLocaleString('es-MX')}</strong>
                                            {' '}y{' '}
                                            <strong>${p.costo.rango_alto_mxn.toLocaleString('es-MX')}</strong>.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {/* Un total al que le falta una parte no es el costo
                                del sistema. Callarlo sería enseñar una cifra que
                                se queda corta sin decir en cuánto. */}
                            {p.costo?.categorias_sin_datos?.length > 0 && (
                                <IonItem lines="full">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            En el catálogo no hay nada que cumpla
                                            para{' '}
                                            {p.costo.categorias_sin_datos
                                                .map((x) => String(x).toLowerCase()).join(', ')}.
                                            Ese gasto existe y no está sumado, así que
                                            el total se queda corto.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            {/* Lo pone el worker cuando los precios se mueven más
                                de un 15 % desde el cálculo. Ver
                                tasks.py::revisar_costos_de_proyectos. */}
                            {p.costo?.desviacion && (
                                <IonItem lines="full">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel className="ion-text-wrap">
                                        <IonNote>
                                            Los precios se movieron un{' '}
                                            {p.costo.desviacion.pct} % desde que se
                                            calculó esto. Vuelve a calcular para tener
                                            la cifra de hoy.
                                        </IonNote>
                                    </IonLabel>
                                </IonItem>
                            )}
                            </>
                        )}
                        {/* `mantenimientoDias` no lo calcula el backend todavía (no
                            hay endpoint para eso) — se oculta en vez de enseñar
                            "cada undefined días" para una parcela real. */}
                        {parcela.mantenimientoDias != null && (
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={buildOutline} color="medium" />
                                <IonLabel className="ion-text-wrap">
                                    Limpieza de paneles sugerida
                                    <IonNote> (estimada por clima)</IonNote>
                                </IonLabel>
                                <IonNote slot="end">cada {parcela.mantenimientoDias} días</IonNote>
                            </IonItem>
                        )}
                    </IonList>
                    )}
                </LimiteDeError>

            </IonContent>

            {/* ── El pie: un solo botón para guardar los ajustes ──────────
                Anclado abajo y siempre a la vista. Los botones de cada panel
                quedaban al final de su lista, fuera de pantalla, y con dos
                paneles eran dos viajes y dos botones que parecían competir.

                Solo aparece cuando hay algo que guardar: un pie fijo con un
                botón desactivado ocupa sitio sin ofrecer nada. */}
            {/* ── Un pie con el paso que toca ─────────────────────────────
                Con algo sin guardar, guardar. Sin nada que guardar pero con
                el cálculo pendiente o pasado de fecha, calcular. Y si todo
                está al día, no hay pie: un botón que no lleva a ninguna
                parte ocupa sitio sin ofrecer nada.

                DIMENSIONAR y CALCULAR son cosas distintas y aquí se
                separan: dimensionar es volver a delimitar el terreno en el
                mapa; calcular es lo que hace este botón — balance hídrico,
                carga dinámica, bomba y paneles con la climatología del
                municipio. Se usaban como sinónimos y confundía. */}
            {(hayCambiosPendientes || hayQueCalcular
              || (resultadoCrudo && !guardado)) && (
                <IonFooter className="modal-parcela__pie">
                    <IonToolbar>
                        {/* Guardar y Calcular, las DOS columnas, siempre las
                            dos a la vista — no un botón que se sustituye por
                            otro. Se pidió así explícito: se ve el paso que
                            falta y el que ya no hace falta, en vez de tener
                            que adivinar por qué el botón de antes desapareció.

                            Columnas de VERDAD: `IonGrid`/`IonRow`/`IonCol`
                            con breakpoint (`size="12" sizeMd="6"`), no
                            `flex:1` a mano — un `IonButton` con
                            `expand="block"` es `display:block; width:100%`
                            por su cuenta, y sin un contenedor flex real
                            alrededor esos dos "100%" se apilan uno debajo
                            del otro (reportado con captura: exactamente
                            eso). El breakpoint es la parte que se pidió
                            explícita: en fila completa en pantallas
                            angostas —donde dos columnas quedarían
                            apretadas—, en columnas desde `md` en adelante.

                            Se EXCLUYEN por estado, no por elección: con algo
                            sin guardar, "Guardar" es el único que sirve —
                            calcular ahí correría el motor sobre los datos
                            VIEJOS que todavía tiene el backend, no sobre lo
                            que se ve en pantalla, y el resultado mentiría sin
                            avisar. En cuanto se guarda, dejar de tener algo
                            que guardar es justo la razón por la que "Guardar"
                            se apaga: no hay bypass posible desde aquí, y el
                            backend (guardar_proyecto, POST
                            /calculos/proyectos/guardar) además recalcula por
                            su cuenta en vez de confiar en lo que mande el
                            cliente — ver el comentario ahí. */}
                        {(hayCambiosPendientes || hayQueCalcular) && (
                            <IonGrid className="ion-no-padding" style={{ width: '100%' }}>
                                <IonRow>
                                    <IonCol size="12" sizeMd="6">
                                        <IonButton
                                            expand="block"
                                            disabled={guardandoTodo || !hayCambiosPendientes}
                                            onClick={guardarTodo}
                                        >
                                            <IonIcon slot="start" icon={saveOutline} />
                                            {guardandoTodo ? <IonSpinner name="dots" /> : 'Guardar'}
                                        </IonButton>
                                    </IonCol>
                                    <IonCol size="12" sizeMd="6">
                                        <IonButton
                                            expand="block"
                                            disabled={calculando || !puedeDimensionar(parcela)
                                                || sinCupo || hayCambiosPendientes || !hayQueCalcular
                                                || faltantes.length > 0}
                                            onClick={calcular}
                                        >
                                            <IonIcon slot="start" icon={calculatorOutline} />
                                            {calculando ? <IonSpinner name="dots" /> : 'Calcular'}
                                        </IonButton>
                                    </IonCol>
                                </IonRow>
                            </IonGrid>
                        )}
                        {!hayCambiosPendientes && !hayQueCalcular && (
                            <>
                                {/* Qué documentos pedir. 'neutro' siempre se
                                    calcula y persiste igual (es el que
                                    cuentan las estadísticas del panel), pero
                                    su PDF solo se genera si está marcado —
                                    apagarlo aquí no deja de guardar la
                                    propuesta, solo no pide su documento. */}
                                {escenariosDisponibles.length > 1 && !guardado && (
                                    <IonItem lines="none">
                                        <IonLabel className="ion-text-wrap">
                                            <IonNote>Documentos a generar</IonNote>
                                        </IonLabel>
                                        {escenariosDisponibles.map((clave) => (
                                            <IonCheckbox
                                                key={clave}
                                                slot="end"
                                                style={{ marginInlineStart: 12 }}
                                                labelPlacement="end"
                                                checked={escenariosAGuardar.includes(clave)}
                                                onIonChange={(e) => alternarEscenarioAGuardar(
                                                    clave, e.detail.checked)}
                                            >
                                                {ETIQUETA_ESCENARIO[clave] ?? clave}
                                            </IonCheckbox>
                                        ))}
                                    </IonItem>
                                )}
                                <IonButton
                                    expand="block"
                                    color={guardado ? 'success' : 'primary'}
                                    disabled={guardando || guardado || escenariosAGuardar.length === 0}
                                    onClick={guardar}
                                >
                                    <IonIcon
                                        slot="start"
                                        icon={guardado ? checkmarkCircle : saveOutline}
                                    />
                                    {/* Sin cuenta el botón no promete guardar,
                                        porque no guarda: genera el documento y
                                        ya. Prometerlo y contestar después que
                                        hace falta una cuenta es hacerle perder
                                        el tiempo a alguien con el trabajo ya
                                        hecho. */}
                                    {guardando ? <IonSpinner name="dots" /> : (guardado
                                        ? (esInvitado ? 'Documento listo' : 'Propuesta guardada')
                                        : (esInvitado
                                            ? 'Generar mi documento'
                                            : 'Guardar y generar documento'))}
                                </IonButton>
                            </>
                        )}

                        {/* Rehacer el cálculo, como acción secundaria: la
                            simulación no escribe nada, así que siempre se
                            puede repetir. En `clear` y a un lado porque no
                            es lo que se viene a hacer — se viene a guardar
                            lo que ya salió. */}
                        {resultadoCrudo && !hayCambiosPendientes && (
                            <IonButton
                                slot="end"
                                fill="clear"
                                size="small"
                                disabled={calculando}
                                onClick={calcular}
                            >
                                <IonIcon slot="start" icon={calculatorOutline} />
                                Recalcular
                            </IonButton>
                        )}
                    </IonToolbar>
                </IonFooter>
            )}
        </IonModal>
    );
};

export default MecateDetalleModal;
