import { useEffect, useRef, useState } from 'react';
import { avisoOk, avisoError } from '../utils/avisos';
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

    IonToggle,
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
    openOutline,
    callOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import RiegoMedidoPanel from './RiegoMedidoPanel';
import LimiteDeError from './LimiteDeError';
import QueEsEsto from './QueEsEsto';
import { colorDeCultivoId } from '../utils/cultivos';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { etiquetasDeMecates } from '../utils/etiquetasMecates';
import './MecateDetalleModal.css';
import { pausarFabrica, reanudarFabrica } from '../utils/miniaturasParcela';
import {
    preferenciasMapa, onCambioPreferenciasMapa, guardarPreferenciaMapa,
} from '../utils/preferenciasMapa';
import { leerVista } from '../utils/vistaMapa';
import MetodoPorCultivoPanel from './MetodoPorCultivoPanel';
import LeyendaRiego from './LeyendaRiego';
import DiagramaRiego from './DiagramaRiego';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, establecerLluviaActiva } from '../utils/lluviaEstilo';
import {
    puedeDimensionar,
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

function avisosDelReparto(parcela) {
    const usaParcela = (parcela?.metodo_riego ?? '').toLowerCase();
    return (parcela?.reparto ?? [])
        .map((c) => {
            const usa = c.metodo_riego ?? usaParcela;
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
const ETIQUETA_ESCENARIO = {
    neutro: 'Prudente',
    estudio: 'Optimista',
};

const EXPLICACION_ESCENARIO = {
    neutro: 'Supone poca lluvia aprovechable y paneles con polvo. Pide un '
        + 'sistema con margen: si falla algo, sigue alcanzando.',
    estudio: 'Los supuestos del estudio de Valladolid: más lluvia útil y '
        + 'paneles limpios. Sale más barato, y deja menos margen.',
};

const MecateDetalleModal = ({ parcela, isOpen, onDidDismiss, onEditar }) => {
    const [presentAlert] = useIonAlert();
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
    const [guardandoTodo, setGuardandoTodo] = useState(false);
    // Si algún panel tiene algo sin guardar. Se relee en cada render: los
    // paneles actualizan su referencia cuando cambia lo suyo, y el pie tiene
    // que aparecer en cuanto el usuario toca algo.
    const [hayCambiosPendientes, setHayCambiosPendientes] = useState(false);
    useEffect(() => {
        const revisar = () => setHayCambiosPendientes(
            Boolean(refSuelo.current?.hayQueGuardar || refRiego.current?.hayQueGuardar),
        );
        // Con un latido corto y no con un evento: los paneles no avisan
        // cuando cambian, y pedirles que lo hagan obligaría a subir su
        // estado entero hasta aquí para una casilla que solo dice sí o no.
        const t = setInterval(revisar, 400);
        revisar();
        return () => clearInterval(t);
    }, []);

    const guardarTodo = async () => {
        const pendientes = [refSuelo.current, refRiego.current]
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
    const [escenarioVisto, setEscenarioVisto] = useState(null);
    // Cómo tiene configurado su mapa: se sigue, no se inventa.
    const [prefsMapa, setPrefsMapa] = useState(preferenciasMapa);
    useEffect(() => onCambioPreferenciasMapa(setPrefsMapa), []);
    const vistaMapa = leerVista();
    // La `key` del mapa: cambiarla lo vuelve a montar desde cero tras una
    // pérdida de contexto WebGL. Ver `onReintentar` en MapView.jsx.
    const [generacionMapa, setGeneracionMapa] = useState(0);
    // El mapa tarda lo que tarda el terreno; hasta entonces se dice.
    const [mapaListo, setMapaListo] = useState(false);
    // Cada parcela vuelve a cargar: si no se reiniciara, abrir la segunda
    // enseñaría el mapa de la primera sin aviso mientras se recoloca.
    useEffect(() => { setMapaListo(false); }, [parcela?.id, isOpen]);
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

    // Mientras este detalle está abierto, su mapa es EL mapa: la fábrica de
    // miniaturas se detiene para que no haya dos instancias de MapLibre
    // —dos contextos WebGL— peleándose la GPU en la misma pantalla. La cola
    // no se pierde; sigue por donde iba al cerrar.
    useEffect(() => {
        if (!isOpen) return undefined;
        pausarFabrica();
        return () => reanudarFabrica();
    }, [isOpen]);

    if (!parcela) return null;
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
    // El resultado que se está MIRANDO. Con `escenarioVisto` puesto se
    // toma ese de `escenarios`; si no existe (un backend viejo, o un solo
    // escenario), se cae al que vino — nunca a nada.
    const crudoVisto = (escenarioVisto && resultadoCrudo?.escenarios?.[escenarioVisto])
        || resultadoCrudo;
    const p = crudoVisto ? resultadoAPropuesta(crudoVisto) : parcela.propuesta;
    const tiendasDeReferencia = referenciasDe(p?.cumplen);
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

    // Lo que el mapa necesita para dibujar la parcela. Mismos helpers que
    // la miniatura: si se calcularan aparte, el recuadro de la lista y el
    // mapa de aquí podrían enseñar cosas distintas de la misma parcela.
    const vertices = parcela.vertices ?? null;
    const celdasPintadas = vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId)
        : null;
    const rejillaMecates = vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0])
        : null;
    const etiquetas = vertices ? etiquetasDeMecates(parcela, vertices) : null;

    // Sin cupo SOLO si esta parcela no tiene ya el suyo: redimensionar
    // reemplaza el proyecto existente, no crea uno nuevo, así que el tope
    // no debe estorbar a quien solo quiere recalcular lo que ya tenía.
    const sinCupo = cupo != null && cupo.restantes <= 0 && !parcela.propuesta;

    const calcular = async () => {
        setError(null);
        setCalculando(true);
        try {
            const resultado = await dimensionarParcela(parcela);
            setResultadoCrudo(resultado);
            // Vuelta al escenario por omisión: el que se estaba mirando
            // pertenecía al cálculo anterior y puede ni existir en el nuevo.
            setEscenarioVisto(null);
            setGuardado(false);
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo calcular el dimensionamiento.');
        } finally {
            setCalculando(false);
        }
    };

    const guardar = async () => {
        if (!resultadoCrudo) return;
        setError(null);
        setGuardando(true);
        // `parcela.id` viene normalizado como "PRC-<id numérico>" (ver
        // utils/parcelasGuardadas.js) — el backend necesita el numérico.
        const idNumerico = Number(parcela.id.split('-')[1]);
        try {
            await guardarProyecto(idNumerico, resultadoCrudo, parcela.nombre);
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
            avisoOk('Parcela dimensionada. El documento se está generando.');
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo guardar la propuesta.');
        } finally {
            setGuardando(false);
        }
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
    // ¿Falta calcular? Sin propuesta, o con una que ya no vale porque el
    // trazo o los ajustes cambiaron después.
    const hayQueCalcular = !resultadoCrudo && (
        !parcela.propuesta || parcela.propuesta.obsoleta
        || parcela.estado_proyecto === 'obsoleto'
    );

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
        (parcela.reparto ?? [])
            .map((c) => c.metodo_riego_clave)
            .filter(Boolean),
    );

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
                        trazadoRiego={crudoVisto?.trazado ?? parcela.trazado ?? null}
                        // Qué piezas hay, para enseñarlas DEBAJO del mapa.
                        // El mapa ya no las escribe encima de sí mismo.
                        onResumenEquipo={setResumenEquipo}
                        onReady={() => setMapaListo(true)}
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
                    en el propio chip ("Panel solar x2"). */}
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
                        {/* "Posición supuesta" no lo entendía nadie, y con
                            razón: no dice QUÉ está supuesto ni por qué.
                            Lo que pasa es que nadie ha marcado dónde está
                            el pozo, así que el equipo se dibuja en la
                            esquina más a mano — que es donde suele ir,
                            pero es una suposición nuestra, no un dato del
                            terreno. */}
                        {resumenEquipo?.supuesto && (
                            <span className="chip-mapa chip-mapa--aviso">
                                No sabemos dónde está tu pozo: el equipo se
                                dibuja en la esquina más cercana al centro
                            </span>
                        )}
                    </div>
                )}

                {/* Parcela */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Parcela</IonLabel>
                    </IonListHeader>
                    {/* TODOS los cultivos, con su superficie y su riego.
                        Antes decía `parcela.cultivo`, que es solo el
                        DOMINANTE —el de más mecates, guardado para las
                        vistas que enseñan uno—: una parcela con maíz,
                        frijol y calabaza decía "Maíz / Milpa" y no había
                        forma de saber que había más. En el detalle, que es
                        donde se va a mirar, eso es esconder la mitad.

                        Sin reparto (parcela sin mecates pintados) se cae al
                        dominante, que es lo único que hay. */}
                    {(parcela.reparto?.length ?? 0) > 0 ? (
                        parcela.reparto.map((c, i) => (
                            <IonItem key={c.cultivo_id}>
                                <IonIcon
                                    slot="start"
                                    icon={leafOutline}
                                    style={{ color: colorDeCultivoId(c.cultivo_id) }}
                                />
                                <IonLabel className="ion-text-wrap">
                                    {i === 0 ? 'Cultivos' : '\u00A0'}
                                    <IonNote> {c.nombre}</IonNote>
                                </IonLabel>
                                <IonNote slot="end">
                                    {c.area_ha != null ? `${c.area_ha.toFixed(3)} ha` : ''}
                                    {/* Coma: "0.080 ha, aspersión" es una
                                        frase. §3.1. */}
                                    {c.metodo_riego ? `, ${c.metodo_riego}` : ''}
                                </IonNote>
                            </IonItem>
                        ))
                    ) : (
                        <IonItem>
                            <IonIcon slot="start" icon={leafOutline} color="success" />
                            <IonLabel>Cultivo</IonLabel>
                            <IonNote slot="end">{parcela.cultivo}</IonNote>
                        </IonItem>
                    )}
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
                        <IonNote slot="end">{parcela.cicloRiego}</IonNote>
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
                    onGuardado={() => { setResultadoCrudo(null); setGuardado(false); }}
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
                    onGuardado={() => { setResultadoCrudo(null); setGuardado(false); }}
                />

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
                    {p ? (
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Propuesta de dimensionamiento</IonLabel>
                            </IonListHeader>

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
                            <IonItem>
                                <IonIcon slot="start" icon={waterOutline} color="primary" />
                                <IonLabel>Déficit hídrico</IonLabel>
                                <QueEsEsto clave="demanda" />
                                <IonNote slot="end">{p.deficitM3Dia} m³/día</IonNote>
                            </IonItem>
                            <IonItem>
                                <IonIcon slot="start" icon={trendingUpOutline} color="medium" />
                                <IonLabel>Carga dinámica total (CDT)</IonLabel>
                                <QueEsEsto clave="cdt" />
                                <IonNote slot="end">{p.cdtM} m</IonNote>
                            </IonItem>
                            <IonItem>
                                <IonIcon slot="start" icon={sunnyOutline} color="warning" />
                                <IonLabel>HSP promedio</IonLabel>
                                <QueEsEsto clave="hsp" />
                                <IonNote slot="end">{(hspCalculado ?? parcela.hsp) != null ? `${hspCalculado ?? parcela.hsp} h/día` : 'Sin dato'}</IonNote>
                            </IonItem>
                            {/* Precipitación de temporada de lluvias — el mismo dato
                                que ya usa el backend para calcular el déficit
                                hídrico de arriba (interpolar_precipitacion, ver
                                app/gis/interpolacion.py), pero mostrado tal cual:
                                pedido explícito, "que el usuario vea qué tanto
                                llueve en su zona", no solo el resultado derivado. */}
                            <IonItem>
                                <IonIcon slot="start" icon={rainyOutline} color="primary" />
                                <IonLabel>Precipitación</IonLabel>
                                <IonNote slot="end">{(precipitacionCalculada ?? parcela.precipitacionMm) != null ? `${precipitacionCalculada ?? parcela.precipitacionMm} mm/mes` : 'Sin dato'}</IonNote>
                            </IonItem>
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
                            <IonItem>
                                <IonIcon slot="start" icon={flashOutline} color="warning" />
                                <IonLabel>Potencia fotovoltaica</IonLabel>
                                <QueEsEsto clave="kwp" />
                                <IonNote slot="end">{p.potenciaFvKwp} kWp</IonNote>
                            </IonItem>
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
                            <IonItem lines="none">
                                <IonButton
                                    slot="end"
                                    fill="solid"
                                    size="small"
                                    disabled={calculando || !puedeDimensionar(parcela)
                                        || sinCupo}
                                    onClick={calcular}
                                >
                                    <IonIcon slot="start" icon={calculatorOutline} />
                                    {calculando ? <IonSpinner name="dots" /> : 'Dimensionar'}
                                </IonButton>
                            </IonItem>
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

                    {error && (
                        <IonList inset>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                <IonNote color="danger" className="ion-text-wrap">{error}</IonNote>
                            </IonItem>
                        </IonList>
                    )}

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
                                                <IonChip
                                                    key={e.id}
                                                    outline
                                                    className="chip-tienda"
                                                    // Un chip que ES un enlace, no un botón con
                                                    // onClick: así se puede abrir en otra pestaña,
                                                    // copiar, y un lector de pantalla lo anuncia
                                                    // como enlace.
                                                    href={e.url || `tel:${e.telefono}`}
                                                    target={e.url ? '_blank' : undefined}
                                                    rel={e.url ? 'noreferrer noopener' : undefined}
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
                                            ))}
                                        </div>
                                    </IonLabel>
                                </IonItem>
                            ))}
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
                                        {c.n > 0 && (
                                            <IonNote>
                                                {' '}{c.unico
                                                    ? 'sólo uno cumple'
                                                    : `${c.n} equipos cumplen`}
                                            </IonNote>
                                        )}
                                    </IonLabel>
                                    <IonNote slot="end" className="mono">
                                        {c.mediana_mxn != null
                                            ? `$${c.mediana_mxn.toLocaleString('es-MX')}`
                                            : 'Sin dato'}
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
                        {/* Un solo botón, el del paso que toca. Con el
                            cálculo hecho y sin guardar, guardarlo: es la
                            acción que escribe en la base y encola el
                            documento, y estaba al final de una lista larga,
                            fuera de la pantalla, igual que estaban los de
                            guardar. */}
                        {hayCambiosPendientes ? (
                            <IonButton
                                expand="block"
                                disabled={guardandoTodo}
                                onClick={guardarTodo}
                            >
                                {guardandoTodo
                                    ? <IonSpinner name="dots" />
                                    : 'Guardar los cambios'}
                            </IonButton>
                        ) : hayQueCalcular ? (
                            <IonButton
                                expand="block"
                                disabled={calculando || !puedeDimensionar(parcela)}
                                onClick={calcular}
                            >
                                {calculando
                                    ? <IonSpinner name="dots" />
                                    : 'Calcular el sistema de riego'}
                            </IonButton>
                        ) : (
                            <IonButton
                                expand="block"
                                color={guardado ? 'success' : 'primary'}
                                disabled={guardando || guardado}
                                onClick={guardar}
                            >
                                <IonIcon
                                    slot="start"
                                    icon={guardado ? checkmarkCircle : saveOutline}
                                />
                                {guardando ? <IonSpinner name="dots" /> : (guardado
                                    ? 'Propuesta guardada'
                                    : 'Guardar y generar documento')}
                            </IonButton>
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
