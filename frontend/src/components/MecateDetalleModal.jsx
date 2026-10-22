import { useEffect, useRef, useState, useMemo} from 'react';
import Mascota from './Mascota';
import { avisoOk, avisoError, accionVerAvisos } from '../utils/avisos';
import { useEscenario } from '../context/EscenarioContext.jsx';
import { pedirRegistro } from '../utils/accesoInicial';
import { useAuth } from '../context/AuthContext';
import { ETIQUETA_ESCENARIO, EXPLICACION_ESCENARIO } from '../utils/escenarios';
import { IonModal, IonToolbar, IonIcon, IonContent, IonFooter, useIonAlert } from '@ionic/react';
import {
    close,
    chevronDown,
    refreshOutline,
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
    buildOutline,
    trendingUpOutline,
    calculatorOutline,
    arrowForward,
    saveOutline,
    checkmarkCircle,
    alertCircleOutline,
    trashOutline,
    createOutline,
    documentTextOutline,
    openOutline,
    callOutline,
    warningOutline,
    speedometerOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import RiegoMedidoPanel from './RiegoMedidoPanel';
import MemoriaCalculo from './MemoriaCalculo';
import AccesoriosPresetPanel from './AccesoriosPresetPanel';
import LimiteDeError from './LimiteDeError';
import QueEsEsto from './QueEsEsto';
import KpiCard, { RejillaKpi } from './KpiCard';
import Boton from './bits/Boton';
import Cabecera from './bits/Cabecera';
import LatticeLoader from './bits/LatticeLoader';
import SlingButton from './bits/SlingButton';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import FichaSitio from './FichaSitio';
import { useSitioParcela } from '../utils/sitioParcela';
import { SkeletonList, SkeletonRow } from './LoadingSkeletons';
import { colorDeCultivoId, colorZonaInactiva } from '../utils/cultivos';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { etiquetasDeMecates } from '../utils/etiquetasMecates';
import { useCultivos } from '../hooks/useCultivos';
import { obtenerCatalogos } from '../utils/catalogos';
import './MecateDetalleModal.css';
import {
    preferenciasMapa, onCambioPreferenciasMapa, guardarPreferenciaMapa,
    doselEfectivo,
} from '../utils/preferenciasMapa';
import { leerVista } from '../utils/vistaMapa';
import { marcarMapaAbierto, marcarMapaCerrado } from '../utils/mapaAbierto';
import { mantenerMapaOculto } from '../utils/capacidadDispositivo';
import MetodoPorCultivoPanel from './MetodoPorCultivoPanel';
import LeyendaRiego from './LeyendaRiego';
import DiagramaRiego from './DiagramaRiego';
import { apiFetch } from '../utils/apiCliente';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { DISTANCIAS_POZO, distanciaPresetDe } from '../pages/data/tuberiaPozo.data';
import {
    puedeDimensionar,
    datosFaltantes,
    guardarProyecto,
    limiteProyectos,
    resultadoAPropuesta,
    riegoDeZona,
    CATEGORIAS,
} from '../utils/dimensionamiento';
import { actualizarParcelaTrazada, borrarParcelaTrazada } from '../utils/parcelasGuardadas';
import { actualizarZona } from '../utils/zonas';
import OtraFormaDeRegar from './OtraFormaDeRegar';
import NoIncluye from './NoIncluye';
import AyudaPaso from './AyudaPaso';
import { animacionesActivas } from '../utils/movimiento';
import useCalculoParcela from '../hooks/useCalculoParcela';
import {
    claveDeDetalle, pedirDetalleZona, trazadoDelResumen, zonasConDatos,
} from '../utils/calculoZonas';
import HorarioRiego from './HorarioRiego';
import CompraPorZonas from './CompraPorZonas';
import ResumenCosto from './ResumenCosto';
import { solicitarReporte } from '../utils/reportes';
import { trazadoPrevioDe, trazadoVisible } from '../utils/trazadoVisible';
import { recargarPrimerosPasos } from '../utils/primerosPasos';
import IconoCultivo from './IconoCultivo';
import GlideSelect, { Opcion } from './bits/GlideSelect';
import { nombreMes, temporadasSiembra, textoFecha } from '../utils/temporadasSiembra';
import GuiaDetalle from './GuiaDetalle';
import { guiaDetallePendiente, pedirGuiaDetalle } from '../utils/tutorialGuiado';
import Pastilla from './bits/Pastilla';
import Filtrado from './Filtrado';
import JellyRadio from './bits/JellyRadio';
import { textoArea } from '../utils/mecates';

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
    laterales: 'costo_total_mxn',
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
    laterales: (x) => [
        x.diametro_nominal_pulg != null && `${x.diametro_nominal_pulg}"`,
        x.longitud_tramo_m != null && `rollos de ${x.longitud_tramo_m} m`,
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
    if (['conduccion', 'goteo', 'estructura', 'laterales'].includes(categoria)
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
/** Los equipos que cumplen y de dónde salieron sus precios, de UNA zona. */
function EquiposDeUnaZona({ p, tiendasDeReferencia }) {
    return (
        <>
                    {CATEGORIAS.some(([k]) => p?.cumplen?.[k]?.length) && (
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>Equipos que cumplen</Rotulo>
                            </SeccionTitulo>
                            <Renglon lines="full">
                                <Nota className="ion-text-wrap">
                                    Todos estos cubren lo que tu parcela
                                    necesita. No hay ninguno recomendado, y el
                                    orden no significa nada: van por marca, en
                                    orden alfabético. Cuál comprar lo decides tú,
                                    con tu técnico y con lo que consigas cerca.
                                </Nota>
                            </Renglon>
                            {CATEGORIAS
                                .filter(([clave]) => p.cumplen?.[clave]?.length)
                                .map(([clave, titulo], gi, grupos) => (
                                <Renglon key={clave} lines={gi === grupos.length - 1 ? 'none' : 'full'}>
                                    <Rotulo className="ion-text-wrap">
                                        <h3>{titulo} <Nota>({p.cumplen[clave].length})</Nota></h3>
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
                                                            <Nota className="opcion__ficha">{ficha}</Nota>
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
                                    </Rotulo>
                                </Renglon>
                            ))}
                        </Seccion>
                    )}
                    {tiendasDeReferencia.length > 0 && (
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>De dónde salieron los precios</Rotulo>
                            </SeccionTitulo>
                            <Renglon lines="full">
                                <Nota className="ion-text-wrap">
                                    Cada precio viene de una tienda. No hay
                                    acuerdo con ninguna ni se gana nada porque
                                    compres ahí. Los precios cambian:
                                    confírmalos antes de ir.
                                </Nota>
                            </Renglon>
                            {tiendasDeReferencia.map(({ titulo, producto, enlaces }, i) => (
                                <Renglon key={`${titulo}-${producto.id}`}
                                         lines={i === tiendasDeReferencia.length - 1 ? 'none' : 'full'}>
                                    <Rotulo className="ion-text-wrap">
                                        <h3>{producto.marca} {producto.modelo}</h3>
                                        <Nota>{titulo}</Nota>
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
                                                <Pastilla
                                                    className="chip-tienda"
                                                >
                                                    <IonIcon icon={e.url ? openOutline : callOutline} />
                                                    {e.tienda}
                                                        {e.precio_mxn != null && `, $${Number(e.precio_mxn).toLocaleString('es-MX')}`}
                                                        {/* La oferta, sólo si sigue viva. Una
                                                            vencida anunciada como oferta es una
                                                            promesa que la tienda ya no cumple. */}
                                                        {e.descuento_vigente && e.descuento_pct
                                                            ? `, oferta ${Math.round(e.descuento_pct)} %` : ''}
                                                </Pastilla>
                                                </a>
                                            ))}
                                        </div>
                                    </Rotulo>
                                </Renglon>
                            ))}
                        </Seccion>
                    )}
                                </>
    );
}

/**
 * Con varias zonas, la ventana de equipos va POR ZONA: cada bomba pide su
 * caudal y su altura, cada arreglo su potencia, así que "los equipos que
 * cumplen" no son los mismos. Antes enseñaba solo los de la zona abierta, sin
 * decirlo, y parecía la lista de la parcela entera.
 */
function EquiposPorZonas({ resumen, escenario, abierto }) {
    const [estado, setEstado] = useState({ clave: null, zonas: null });
    const clave = resumen ? claveDeDetalle(resumen, 'equipos', escenario) : null;
    useEffect(() => {
        if (!abierto || !clave || estado.clave === clave) return undefined;
        let vivo = true;
        const numeros = zonasConDatos(resumen).map((z) => z.numero);
        Promise.all(numeros.map((n) => pedirDetalleZona(resumen, n, escenario)
            .then((d) => ({ numero: n, detalle: d }))
            .catch(() => ({ numero: n, detalle: null }))))
            .then((zonas) => { if (vivo) setEstado({ clave, zonas }); });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `clave` resume resumen y escenario
    }, [abierto, clave]);

    const compra = resumen?.compra?.[escenario] ?? resumen?.compra?.neutro ?? null;
    if (estado.clave !== clave || !estado.zonas) {
        return <SkeletonList title="Equipos de cada zona" rows={4} />;
    }
    return (
        <>
            {estado.zonas.map(({ numero, detalle }) => {
                const linea = compra?.zonas?.find((z) => z.numero === numero);
                const prop = detalle?.resultado ? resultadoAPropuesta(detalle.resultado) : null;
                return (
                    <div key={numero} className="equipos-zona">
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>{`Zona ${numero}`}</Rotulo>
                            </SeccionTitulo>
                            <Renglon lines="none">
                                <Rotulo className="ion-text-wrap">
                                    <Nota>
                                        {linea && (linea.bomba_caudal_min_m3h == null || linea.bomba_carga_min_m == null || linea.potencia_fv_kwp == null)
                                            ? `El cálculo de la Zona ${numero} está incompleto. Vuelve a calcular para ver la bomba, los paneles y el controlador que pide.`
                                            : linea
                                            ? `Para la Zona ${numero} se requiere una bomba que dé al menos `
                                              + `${linea.bomba_caudal_min_m3h} m³/h a ${linea.bomba_carga_min_m} m, `
                                              + `paneles por ${linea.potencia_fv_kwp} kWp y su controlador`
                                              + (linea.costo_total_mxn != null
                                                  ? `. Estimado de la zona: $${Math.round(linea.costo_total_mxn).toLocaleString('es-MX')} MXN.`
                                                  : '.')
                                            : 'Esta zona no tiene cálculo.'}
                                    </Nota>
                                </Rotulo>
                            </Renglon>
                        </Seccion>
                        {prop ? (
                            <EquiposDeUnaZona p={prop} tiendasDeReferencia={referenciasDe(prop.cumplen)} />
                        ) : (
                            <Seccion>
                                <Renglon lines="none">
                                    <Nota>No se pudieron traer los equipos de esta zona.</Nota>
                                </Renglon>
                            </Seccion>
                        )}
                    </div>
                );
            })}
            {compra?.totales && (
                <Seccion>
                    <SeccionTitulo><Rotulo>En total</Rotulo></SeccionTitulo>
                    <Renglon lines="none">
                        <Rotulo className="ion-text-wrap">
                            {`${compra.totales.bombas} bombas y ${compra.totales.controladores} controladores`
                             + (compra.totales.potencia_fv_kwp != null ? `, ${compra.totales.potencia_fv_kwp} kWp de paneles` : '')}
                            <Nota>
                                {compra.totales.costo_total_mxn != null
                                    ? ` · unos $${Math.round(compra.totales.costo_total_mxn).toLocaleString('es-MX')} MXN`
                                    : ''}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                </Seccion>
            )}
        </>
    );
}

/**
 * Los metros de TRONCO de una red de conducción: del pozo al terreno, antes
 * de regar nada.
 *
 * Es el primer ramal, el único con `bloque: null` — el backend lo tiende
 * delante a propósito (trazado.py::_red_conduccion). El resto de la red son
 * los ramales que llegan a cada bloque sembrado, y `longitud_m` es la SUMA
 * de todo, que es lo que se compra.
 *
 * Aparte del componente porque lo usan los dos sitios que enseñan metros de
 * tubería —la fila de una sola zona y la de cada zona cuando hay varias— y
 * las dos tenían el mismo defecto: llamar "tubería al pozo" / "tubería a la
 * zona N" a un número que es el tendido completo.
 */
// "Kc 1.05, un 5 % más que el pasto": el número solo no dice nada.
const kcComparado = (kc) => {
    const d = Math.round((Number(kc) - 1) * 100);
    if (!Number.isFinite(d)) return '';
    if (d === 0) return ', lo mismo que el pasto';
    return d > 0 ? `, un ${d} % más agua que el pasto` : `, un ${-d} % menos agua que el pasto`;
};

// Lo que se eligió al trazar, con su nombre del catálogo y su medida. Mismo
// orden que `separacion_con_origen` (backend): medida a mano, preset, supuesto.
const cm = (m) => `${Math.round(Number(m) * 100)} cm`;
const textoGoteros = (parcela) => {
    if (Number(parcela?.separacion_goteros_m) > 0) return `un gotero cada ${cm(parcela.separacion_goteros_m)} (medido).`;
    if (parcela?.gotero_preset) {
        return `elegiste «${parcela.gotero_preset}»`
            + (Number(parcela.gotero_preset_m) > 0 ? `, un gotero cada ${cm(parcela.gotero_preset_m)}.` : '.');
    }
    return 'sin separación de goteros elegida: se supone uno cada 30 cm, la más común.';
};
const textoCintas = (parcela) => {
    if (Number(parcela?.separacion_cintas_m) > 0) return `Una cinta cada ${cm(parcela.separacion_cintas_m)} (medido).`;
    if (parcela?.separacion_preset) {
        return `Entre cintas: «${parcela.separacion_preset}»`
            + (Number(parcela.separacion_preset_m) > 0 ? `, cada ${cm(parcela.separacion_preset_m)}.` : '.');
    }
    // Sin elegir ni medir: la que sugiere cada cultivo de goteo (catálogo),
    // y si no trae, el respaldo de 75 cm. Dicho por cultivo, no "la que
    // sugiera": es la que el cálculo va a usar.
    const cultivos = obtenerCatalogos().cultivos ?? [];
    const sugeridas = (parcela?.reparto ?? [])
        .filter((c) => c.metodo_riego === 'goteo')
        .map((c) => {
            const m = cultivos.find((x) => x.id === c.cultivo_id)?.separacion_cintas_sugerida_m;
            return `${c.nombre} cada ${m ? cm(m) : '75 cm'}`;
        });
    return sugeridas.length
        ? `Entre cintas, la que pide cada cultivo: ${sugeridas.join(', ')}.`
        : 'Entre cintas: 75 cm, la de siempre.';
};

// La separación entre cintas de un cultivo, con la precedencia del backend
// (`separacion_con_origen`): la suya medida, la de la parcela, el preset, la
// que sugiere el cultivo, y 75 cm de respaldo.
const sepCintasDe = (parcela, c) => Number(c?.separacion_cintas_m)
    || Number(parcela?.separacion_cintas_m) || Number(parcela?.separacion_preset_m)
    || Number((obtenerCatalogos().cultivos ?? []).find((x) => x.id === c?.cultivo_id)?.separacion_cintas_sugerida_m)
    || 0.75;

const troncoDeRed = (red) => {
    const primero = (red?.ramales ?? [])[0];
    return primero && primero.bloque == null
        ? Math.round((Number(primero.longitud_m) || 0) * 10) / 10
        : null;
};

const MecateDetalleModal = ({ parcela, isOpen, onDidDismiss, onEditar, autoCalcular = false, enfoque = null }) => {
    // ── Abierto ENFOCADO (desde la tarjeta: una cifra o el chip de un
    // cultivo). `soloCultivo`: la lista de cultivos muestra solo ese, con
    // «Ver todos» para quitar el filtro. Estado derivado de la prop.
    const [soloCultivo, setSoloCultivo] = useState(null);
    // Lo que dicen los mapas del terreno y del pozo (aproximado; no cambia el cálculo).
    const sitio = useSitioParcela(parcela, isOpen);
    const [enfoqueVisto, setEnfoqueVisto] = useState(null);
    if (enfoque && enfoque !== enfoqueVisto) {
        setEnfoqueVisto(enfoque);
        setSoloCultivo(enfoque.cultivoId ?? null);
    }
    if (!isOpen && soloCultivo != null) setSoloCultivo(null);
    // Ir a la sección y resaltarla un momento (espera a que el detalle esté
    // pintado: la primera vez se monta al abrirse).
    useEffect(() => {
        if (!isOpen || !enfoque?.seccion) return undefined;
        let intentos = 0;
        let reloj = 0;
        const buscar = () => {
            const modal = [...document.querySelectorAll('ion-modal.modal-parcela.show-modal')].pop();
            const h = [...(modal?.querySelectorAll('header.seccion__titulo') ?? [])]
                .find((x) => x.textContent.trim().startsWith(enfoque.seccion) && x.getBoundingClientRect().width > 0);
            const sec = h?.closest('section') ?? h?.parentElement;
            if (!sec) { if (++intentos < 20) reloj = setTimeout(buscar, 150); return; }
            sec.scrollIntoView({ block: 'start', behavior: animacionesActivas() ? 'smooth' : 'auto' });
            sec.classList.add('detalle__enfocado');
            reloj = setTimeout(() => sec.classList.remove('detalle__enfocado'), 2200);
        };
        reloj = setTimeout(buscar, 450);
        return () => clearTimeout(reloj);
    }, [isOpen, enfoque]);
    // ── La guía de esta pantalla (components/GuiaDetalle.jsx) ──────────
    // En qué paso va (null = sin guía). Al ABRIR se retoma la pendiente de
    // esta parcela (la pidió el asistente o se dejó a medias); al cerrar se
    // suelta, pero el paso queda guardado para la próxima.
    const idGuia = Number(String(parcela?.id ?? '').split('-')[1]) || null;
    const [guiaDetalle, setGuiaDetalle] = useState(null);
    const [abiertoAntes, setAbiertoAntes] = useState(false);
    if (isOpen !== abiertoAntes) {
        setAbiertoAntes(isOpen);
        setGuiaDetalle(isOpen && idGuia ? guiaDetallePendiente(idGuia) : null);
    }
    const [presentAlert] = useIonAlert();
    // Una SEGUNDA instancia para la segunda pregunta del documento (después
    // de elegir el escenario): con la misma, mientras la primera se cierra,
    // Ionic no la enseñaba y "Seguir" no hacía nada (reportado; mismo caso
    // que `presentHojaZonas` en MecateCard.jsx).
    const [presentAlertDos] = useIonAlert();
    // Quien entró sin cuenta puede descargar su propuesta, no guardarla.
    // Ver `guardar` más abajo y `rechazo_de_invitado` en el backend.
    const { esInvitado, perfil, actualizarPerfil, cargandoSesion } = useAuth();
    // Las piezas del equipo, que el mapa entrega en vez de escribirlas
    // encima del terreno. Ver `onResumenEquipo` en MapView.
    const [resumenEquipo, setResumenEquipo] = useState(null);

    // ── "Incluir el detalle del cálculo" ────────────────────────────────
    //
    // Vivía como un `useState(false)` suelto en MiResumenPage.jsx, sin
    // guardarse en ningún lado y en el lugar equivocado (esa pantalla es
    // para REGENERAR el documento de un proyecto ya guardado, no para
    // elegir esto al calcular/guardar por primera vez, que es donde de
    // verdad se decide qué tipo de PDF se pide). Reportado tal cual: "esto
    // no va ahí en proyectos... va en el modal de calcular".
    //
    // Además ahora es una preferencia DEL USUARIO, persistida en la base
    // (`Usuario.incluir_detalle_calculo`, ver auth/models.py) — no del
    // dispositivo: se pidió explícito que sirva para futuros proyectos,
    // no solo esta sesión. `perfil` llega del servidor (useAuth), así que
    // el valor por defecto del checkbox se siembra en cuanto el perfil
    // esté listo — antes de eso no hay nada que mostrar de verdad (ver el
    // esqueleto donde se pinta, más abajo).
    const [detalleTecnico, setDetalleTecnico] = useState(false);
    // "Cuándo regar" se monta al abrirlo por primera vez (ver su <details>).
    const [horarioVisto, setHorarioVisto] = useState(false);
    const detalleTecnicoSembradoRef = useRef(false);
    useEffect(() => {
        if (cargandoSesion || detalleTecnicoSembradoRef.current) return;
        detalleTecnicoSembradoRef.current = true;
        setDetalleTecnico(Boolean(perfil?.incluir_detalle_calculo));
    }, [cargandoSesion, perfil?.incluir_detalle_calculo]);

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
    const [guardandoTuberia, setGuardandoTuberia] = useState(false);
    // Cuándo siembra (ver PreguntaTemporada.jsx): el catálogo, y si se está
    // guardando un cambio.
    const [temporadas, setTemporadas] = useState([]);
    useEffect(() => {
        if (!isOpen) return undefined;
        let vivo = true;
        temporadasSiembra().then((t) => { if (vivo) setTemporadas(t); }).catch(() => {});
        return () => { vivo = false; };
    }, [isOpen]);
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

    // ── El cálculo, por zonas (1..N) ────────────────────────────────────
    //
    // Una sola fuente: `useCalculoParcela`. Trae lo GUARDADO o el
    // PRECÁLCULO sin guardar (manda el más nuevo), por zonas y con los dos
    // escenarios, y el detalle de cada zona (resultado, memoria de cálculo,
    // horario de riego) solo cuando se abre su pestaña.
    //
    // Antes convivían tres fuentes que se pisaban —la simulación de la
    // parcela entera (`resultadoCrudo`), las zonas recalculadas al vuelo en
    // cada apertura (`datosZonas`) y la propuesta guardada—, y de ahí
    // salían la pestaña "Total" de una bomba que no existe, las pestañas de
    // zona sin marcar, el HSP "Sin dato disponible" y el cálculo sin guardar
    // que se perdía al cerrar. Reportados los cuatro.
    //
    // El escenario que se mira es la preferencia GLOBAL
    // (context/EscenarioContext.jsx), la misma que leen las tarjetas.
    const { escenario: escenarioVisto, setEscenario: setEscenarioVisto } = useEscenario();
    const calculo = useCalculoParcela({ parcela, isOpen, escenario: escenarioVisto || 'neutro' });
    const calculando = calculo.calculando;
    // Un cálculo hecho y todavía sin guardar es lo que se está mirando.
    const hayPrecalculo = calculo.origen === 'precalculo';
    const zonaVista = calculo.zonaVista;
    const tieneVariasZonas = Math.max(calculo.zonas.length, parcela?.zonas?.length ?? 0) > 1;
    // ¿Falta calcular? Sin cálculo en pantalla y sin propuesta, o con una
    // que ya no vale porque el trazo o los ajustes cambiaron después.
    const hayQueCalcular = !hayPrecalculo && (
        !parcela?.propuesta || parcela.propuesta.obsoleta
        || parcela?.estado_proyecto === 'obsoleto'
    );
    // ¿Hay una propuesta GUARDADA de la que sacar un documento? El PDF se
    // arma de lo guardado, no del precálculo.
    const hayPropuestaGuardada = Boolean(parcela?.propuesta?.proyectoId);
    const hayPropuestaGuardadaYVigente = hayPropuestaGuardada
        && !hayQueCalcular && !hayPrecalculo;
    // La propuesta de la ZONA abierta, del detalle perezoso. Sin "Total":
    // con varias zonas lo común a todas es la lista de compra.
    const detalleZona = calculo.detalle?.estado === 'listo' ? calculo.detalle.datos : null;
    const p = useMemo(() => (detalleZona?.resultado
        ? { ...resultadoAPropuesta(detalleZona.resultado),
            memoria: detalleZona.memoria ?? null,
            horario: detalleZona.horario ?? null }
        : null), [detalleZona]);
    const hayEquiposQueCumplen = CATEGORIAS.some(([k]) => p?.cumplen?.[k]?.length);
    // Cómo tiene configurado su mapa: se sigue, no se inventa.
    const [prefsMapa, setPrefsMapa] = useState(preferenciasMapa);
    useEffect(() => onCambioPreferenciasMapa(setPrefsMapa), []);
    const vistaMapa = leerVista();
    // La `key` del mapa: cambiarla lo vuelve a montar desde cero tras una
    // pérdida de contexto WebGL. Ver `onReintentar` en MapView.jsx.
    const [generacionMapa, setGeneracionMapa] = useState(0);
    // ── En equipos justos de memoria, el mapa NO se queda vivo al cerrar ──
    // Lo normal es dejarlo montado en pausa (`keepContentsMounted`) para que
    // reabrir sea instantáneo. Sin RAM de sobra (`mantenerMapaOculto`) eran
    // dos mapas vivos al volver al mapa grande, y en el iPhone eso costaba el
    // lienzo: se suelta tras la animación de cierre y se rehace al abrir.
    const [mapaSuelto, setMapaSuelto] = useState(false);
    useEffect(() => {
        if (isOpen || mantenerMapaOculto()) return undefined;
        const t = setTimeout(() => setMapaSuelto(true), 600);
        return () => clearTimeout(t);
    }, [isOpen]);
    if (isOpen && mapaSuelto) setMapaSuelto(false);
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
    const [guardando, setGuardando] = useState(false);
    const [guardado, setGuardado] = useState(false);
    const [error, setError] = useState(null);
    // Lo que le falta al SISTEMA para calcular (503 con `faltantes`): cada
    // uno con su arreglo —activar, restaurar de la papelera o agregar—.
    // Antes solo se enseñaba la frase general y la lista se tiraba.
    const [faltantesSistema, setFaltantesSistema] = useState([]);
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

    // La hoja con todos los equipos que cumplen y sus tiendas.
    const [verReferencias, setVerReferencias] = useState(false);

    // ── Al cerrar, se olvida TODO lo de esta sesión de la pantalla ──────
    //
    // `keepContentsMounted` (más abajo) y el `{(detalleAbierto || yaSeAbrio)
    // && <MecateDetalleModal/>}` de MecateCard dejan este modal montado
    // para siempre tras la primera apertura. Sin este efecto, el estado
    // local se arrastraba de una apertura a la siguiente — y de una PARCELA
    // a la siguiente: el botón se quedaba en "Propuesta guardada" y
    // deshabilitado. El CÁLCULO no se olvida: vive en el servidor como
    // precálculo y `useCalculoParcela` lo vuelve a traer al abrir.
    useEffect(() => {
        if (isOpen) return;
        Promise.resolve().then(() => {
            setGuardado(false);
            setError(null);
            setFaltantesSistema([]);
            setVerReferencias(false);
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
    // La lista ENTERA (zona 1 incluida) y no un `.filter()` aquí mismo:
    // igual que `puntoPozo`/`redPrevia`, arriba, un derivado nuevo en cada
    // render invalidaría el memo por gusto — el filtro (quitar la 1, ya
    // cubierta aparte) se hace DENTRO del useMemo, donde recalcular no
    // cuesta nada.
    const zonasDeParcela = parcela?.zonas ?? null;
    const trazadoPrevio = useMemo(
        () => trazadoPrevioDe(puntoPozo, redPrevia, zonasDeParcela),
        [puntoPozo, redPrevia, zonasDeParcela]);

    // ── El dibujo del cálculo ───────────────────────────────────────────
    //
    // El de TODAS las zonas a la vez (cada pieza con su "(zona N)"), del
    // precálculo o de lo guardado: el mapa enseña las N bombas aunque la
    // pestaña abierta sea una. Ver `trazadoDelResumen`.
    const trazadoCalculado = useMemo(
        () => trazadoDelResumen(calculo.resumen, escenarioVisto || 'neutro'),
        [calculo.resumen, escenarioVisto]);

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

    // El motivo, en palabras, de que "Calcular" esté apagado (se pinta en el
    // pie, bajo el botón). Mismo orden que la condición del `disabled`.
    const motivoSinCalcular = (() => {
        if (!puedeDimensionar(parcela)) return 'Falta superficie o ubicación para poder calcular.';
        if (sinCupo) {
            return `Llegaste a las ${cupo.limite} parcelas calculadas del piloto. `
                + 'Elimina el cálculo de otra para hacer sitio; el trazo no se toca.';
        }
        if (hayCambiosPendientes) return 'Guarda los ajustes primero: el cálculo usa lo que está guardado.';
        if (faltantes.length > 0) return `${faltantes[0].que}${faltantes.length > 1 ? ` (y ${faltantes.length - 1} más, en «Antes de calcular»)` : ''}.`;
        return null;
    })();

    // ── Ir a lo que falta ────────────────────────────────────────────────
    // Cada pendiente de "Antes de calcular" dice DÓNDE se arregla; con esto
    // además lleva ahí y lo resalta un momento. Lo que se arregla en el
    // asistente (cultivo, método) abre "Editar la parcela".
    const ANCLA_DE = { punto_equipo: 'ajuste-distancia-pozo', accesorios: 'ajuste-accesorios', textura_suelo: 'ajuste-suelo' };
    const irA = (id) => {
        const ancla = document.getElementById(id);
        if (!ancla) return false;
        const destino = ancla.childElementCount || ancla.offsetHeight ? ancla : (ancla.nextElementSibling ?? ancla);
        destino.scrollIntoView({ behavior: animacionesActivas() ? 'smooth' : 'auto', block: 'center' });
        destino.classList.add('ajuste-resaltado');
        setTimeout(() => destino.classList.remove('ajuste-resaltado'), 1800);
        return true;
    };
    const irAFaltante = (f) => { if (!(ANCLA_DE[f.clave] && irA(ANCLA_DE[f.clave]))) onEditar?.(); };

    // La tarjeta de ayuda (la misma del asistente): qué falta antes de
    // calcular, que ya se puede calcular, o qué sigue después. Pedido: "al ir
    // a más información, previo a calcular, no da retro".
    // Metros de tubería ya trazados (todas las zonas), sin calcular nada.
    const metrosDelTrazo = (Number(redPrevia?.longitud_m) || 0) + (zonasDeParcela ?? [])
        .filter((z) => z.numero !== 1)
        .reduce((suma, z) => suma + (Number(z.red_conduccion?.longitud_m) || 0), 0);
    const ayudaDetalle = (() => {
        // Hasta saber si hay cálculo, nada: al abrir salía "Guarda los
        // ajustes primero" y luego "Todo listo para calcular" de una parcela
        // ya calculada, y al final lo cierto (reportado desde el mapa grande).
        if (!calculo.listo) return { modo: null, clave: 'cargando', texto: null };
        if (hayQueCalcular && motivoSinCalcular) {
            return {
                modo: 'trabado', titulo: 'Antes de calcular', clave: `falta-${motivoSinCalcular}`,
                // Directo (el pie ya repite el motivo largo junto al botón).
                texto: faltantes.length > 0
                    ? `${faltantes[0].que}${faltantes.length > 1 ? `, y ${faltantes.length - 1} dato${faltantes.length > 2 ? 's' : ''} más` : ''}.`
                    : motivoSinCalcular,
                enlace: faltantes.length > 0 ? { texto: 'Ver qué falta y dónde se arregla', onClick: () => irA('antes-de-calcular') } : null,
            };
        }
        if (hayQueCalcular) {
            return {
                modo: 'listo', titulo: 'Todo listo para calcular', clave: 'listo-calcular',
                // Lo que YA se sabe sin calcular: los metros del trazo. La
                // potencia de la bomba y los paneles sale del cálculo (balance
                // de agua, carga y sol del municipio): adelantarla sería
                // inventarla.
                texto: `${metrosDelTrazo > 0 ? `Con tu trazo van unos ${Math.round(metrosDelTrazo).toLocaleString('es-MX')} m de tubería del pozo a los mecates. ` : ''}`
                    + 'Toca «Calcular» abajo y te decimos qué bomba y cuántos paneles (su potencia) necesitas.',
            };
        }
        return { modo: null, clave: 'calculado', texto: null };
    })();
    // Solo antes de calcular. Después, la bombilla flotaba encima de la
    // propuesta y tapaba cifras y rótulos (reportado con capturas), y el pie
    // ya dice qué sigue (guardar, documento).
    const consejoDetalle = hayQueCalcular && calculo.listo
        ? 'Completa lo que pide «Antes de calcular» y toca «Calcular» abajo.'
        : null;

    const calcular = async () => {
        // Puerta de verdad y no solo un botón apagado: al cálculo se llega
        // desde tres sitios (el botón del pie, "Recalcular" y el atajo
        // `autoCalcular` del menú de la tarjeta), y las tres tienen que
        // respetar lo mismo. Ver `datosFaltantes` para el porqué de cada uno.
        if (faltantes.length > 0) return;
        setError(null);
        setFaltantesSistema([]);
        try {
            await calculo.calcular();
            setGuardado(false);
            // Y DECIRLO, con lo que cambió: el cálculo ya no se pierde al
            // cerrar, pero sigue sin ser una propuesta guardada.
            // Sin cuenta no hay propuesta que guardar: lo que tiene es su
            // documento (y guardar la parcela pide cuenta, ver arriba).
            avisoOk(esInvitado
                ? 'Cálculo listo. Genera tu documento abajo; para guardar tu parcela, crea una cuenta.'
                : 'Cálculo listo. Se conserva aunque cierres; guárdalo como propuesta para quedártelo.');
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo calcular el dimensionamiento.');
            setFaltantesSistema(Array.isArray(err.data?.faltantes) ? err.data.faltantes : []);
        }
    };

    /**
     * Tras GUARDAR una entrada (suelo, riego, accesorios, distancia, pozo):
     * se relee lo que hay, NO se calcula.
     *
     * Antes esto corría el motor en cuanto se guardaba, y se leía como
     * "le di a guardar y me calculó solo" — reportado tal cual, y visible
     * en los logs de producción: `PATCH /parcelas/11` y un segundo después
     * `POST /parcelas/11/calculo` sin que nadie pulsara Calcular. Guardar y
     * calcular son dos botones del pie y cada uno hace lo suyo.
     *
     * No hace falta invalidar nada a mano: el backend firma el precálculo
     * y la propuesta con el CONTENIDO de las entradas
     * (`por_zona.firma_de_instalacion`), así que al releer el precálculo
     * viejo ya no vale, la propuesta sale obsoleta y el pie ofrece
     * "Calcular" por su cuenta.
     */
    const alGuardarEntrada = () => {
        setGuardado(false);
        calculo.recargar();
    };

    // "Usar esta" / "Volver a la de siempre" de la tarjeta Otra forma de
    // regar: se guarda en la ZONA (la 1 es la parcela) y se recalcula,
    // porque la elección cambia la bomba, los paneles y el costo. El botón
    // dice "y recalcular": no es el guardar-que-calcula-solo que se quitó.
    const [eligiendoForma, setEligiendoForma] = useState(false);
    // Lo mismo para "Usar aspersores pesados" / "Volver".
    const elegirPesados = async (pesada) => {
        setEligiendoForma(true);
        try {
            const idNumerico = Number(parcela.id.split('-')[1]);
            if (zonaVista > 1) await actualizarZona(idNumerico, zonaVista, { aspersionPesada: pesada });
            else await actualizarParcelaTrazada(idNumerico, { aspersion_pesada: pesada });
            await calcular();
        } catch (err) {
            avisoError(err, 'No se pudo cambiar la forma de regar.');
        } finally {
            setEligiendoForma(false);
        }
    };
    const elegirFormaDeRegar = async (alta) => {
        setEligiendoForma(true);
        try {
            const idNumerico = Number(parcela.id.split('-')[1]);
            if (zonaVista > 1) await actualizarZona(idNumerico, zonaVista, { aspersionAlta: alta });
            else await actualizarParcelaTrazada(idNumerico, { aspersion_alta: alta });
            await calcular();
        } catch (err) {
            avisoError(err, 'No se pudo cambiar la forma de regar.');
        } finally {
            setEligiendoForma(false);
        }
    };


    // El atajo "Calcular"/"Recalcular" de MecateCard.jsx (prop
    // `autoCalcular`): dispara el cálculo apenas abre, sin que el usuario
    // tenga que tocar el botón otra vez adentro.
    //
    // OJO: sin `hayQueCalcular` en la guarda de abajo a propósito. Con una
    // propuesta VIGENTE (nada que "haga falta" calcular) el pie entero del
    // modal se esconde — no hay "Guardar" ni "Calcular", ni el "Recalcular"
    // de acción secundaria ahí abajo, los tres cuelgan de `hayQueCalcular`/
    // `resultadoCrudo` — así que sin esta excepción, pedir "Recalcular"
    // desde el menú de la tarjeta abría el modal y se quedaba mirando la
    // MISMA propuesta de siempre, sin un solo botón que apretar: "no pasa
    // nada". "Recalcular" es un pedido EXPLÍCITO de rehacer el número, no
    // el chequeo automático de "¿hace falta?" que sí debe frenar cualquier
    // otro camino hacia `calcular()` — por eso las demás condiciones (datos
    // completos, cupo, sin cambios sueltos) se quedan intactas.
    const autoCalcularHechoRef = useRef(false);
    useEffect(() => {
        if (!isOpen) { autoCalcularHechoRef.current = false; return; }
        if (!parcela || !autoCalcular || autoCalcularHechoRef.current) return;
        if (calculando || !puedeDimensionar(parcela) || sinCupo
            || hayCambiosPendientes) return;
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

    // Ya NO se elige qué escenarios documentar: el cálculo guarda los dos
    // y el documento trae los dos (ver `guardar_proyecto` y
    // `construir_pdf(escenarios=…)`). Aquí queda la lista vacía a
    // propósito, que es lo que el backend lee como "guarda, no generes
    // nada": el documento se pide con su propio botón.
    // ── Pedir el documento, como acción propia ──────────────────────────
    //
    // Guardar dejó de encolarlo (`generar_reportes` vacío): son dos cosas
    // distintas y el usuario decide cuándo quiere el papel. El endpoint ya
    // existía y ya trae la guarda de "si hay uno vigente, te doy ese en vez
    // de hacer otro igual" (reportes/routes.py::solicitar).
    const [pidiendoPdf, setPidiendoPdf] = useState(false);
    const pedirDocumentos = async ({ tecnico, porZona, escenario = 'ambos' }) => {
        const proyectoId = parcela?.propuesta?.proyectoId;
        if (!proyectoId) return;
        setPidiendoPdf(true);
        try {
            const tipo = tecnico ? 'tecnico' : 'propuesta';
            const r = await solicitarReporte(proyectoId, { tipo, escenario });
            // "Además, uno por zona": uno por cada zona con cálculo. Antes
            // la casilla vivía en el pie y solo llegaba a GUARDAR, que ya no
            // genera nada: marcarla no hacía nada.
            const zonas = porZona ? calculo.zonas.filter((z) => Object.keys(z.escenarios ?? {}).length) : [];
            await Promise.all(zonas.map((z) => solicitarReporte(proyectoId, { tipo, escenario, zona: z.numero })));
            // Con el botón que lleva al panel de avisos: es DONDE está el
            // documento —listo para descargar, o con su barra mientras se
            // genera— y desde aquí, con el modal de la parcela encima, no se
            // llegaba sin cerrarlo a mano. `accionVerAvisos` cierra los
            // modales abiertos y abre el panel (ver utils/avisos.js).
            avisoOk(r?.reutilizado && !zonas.length
                ? 'Ya tenías este documento: lo encuentras en tus documentos.'
                : (zonas.length
                    ? `Se están generando ${zonas.length + 1} documentos. Se avisa al terminar.`
                    : 'Tu documento se está generando. Se avisa al terminar.'),
            accionVerAvisos());
        } catch (err) {
            setError(err.data?.error || err.message || 'No se pudo pedir el documento.');
        } finally {
            setPidiendoPdf(false);
        }
    };

    // ── Qué documento, se pregunta al pedirlo ───────────────────────────
    //
    // Las dos casillas vivían fijas en el pie: lo hacían alto (media
    // pantalla en un teléfono) para dos opciones que se usan al pedir el
    // PDF, no antes. Ahora se preguntan en ese momento, con la preferencia
    // guardada del usuario marcada, y con la opción de recordarla.
    // ── Con qué supuestos, PRIMERO ───────────────────────────────────────
    // Pedido: "dar la opción de generar cuál escenario quiero y la opción de
    // generar ambos en uno solo". Un alert de Ionic no mezcla radios con
    // casillas, así que van en dos pasos: primero esto, luego las opciones.
    const preguntarEscenario = (titulo, seguir) => {
        presentAlert({
            header: titulo,
            message: 'Con qué supuestos sale el documento.',
            inputs: [
                { type: 'radio', label: 'Los dos en un documento', value: 'ambos', checked: true },
                { type: 'radio', label: 'Solo prudente (con margen)', value: 'neutro' },
                { type: 'radio', label: 'Solo optimista (más barato)', value: 'estudio' },
            ],
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                { text: 'Seguir', role: 'confirm' },
            ],
            // La segunda pregunta se abre cuando ESTA terminó de irse: abierta
            // desde el botón, con esta todavía cerrándose, Ionic no la
            // enseñaba y "Seguir" no hacía nada (reportado; mismo caso que
            // las dos hojas de MecateCard.jsx).
            onDidDismiss: (e) => {
                if (e.detail.role === 'confirm') seguir(e.detail.data?.values || 'ambos');
            },
        });
    };
    const textoEscenario = (escenario) => (escenario === 'neutro'
        ? 'Con los supuestos prudentes.'
        : escenario === 'estudio' ? 'Con los supuestos optimistas.'
            : 'Trae los dos juegos de supuestos, prudente y optimista');
    const generarPdfCon = (escenario) => {
        const inputs = [
            { type: 'checkbox', label: 'Incluir el detalle del cálculo (fórmulas y valores)',
              value: 'tecnico', checked: detalleTecnico },
            ...(tieneVariasZonas
                ? [{ type: 'checkbox', label: 'Además, un documento por cada zona', value: 'zona' }]
                : []),
            ...(!esInvitado
                ? [{ type: 'checkbox', label: 'Recordar lo del detalle para mis próximos proyectos', value: 'recordar' }]
                : []),
        ];
        presentAlertDos({
            header: 'Generar el documento',
            message: textoEscenario(escenario).replace(/\.$/, '')
                + (tieneVariasZonas ? ', y todas las zonas.' : '.'),
            inputs,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Generar',
                    handler: (valores = []) => {
                        const tecnico = valores.includes('tecnico');
                        setDetalleTecnico(tecnico);
                        if (valores.includes('recordar')) {
                            apiFetch('/api/auth/me', {
                                method: 'PATCH',
                                body: JSON.stringify({ incluir_detalle_calculo: tecnico }),
                            }).then(({ user }) => actualizarPerfil(user))
                                .catch((err) => avisoError(err, 'No se pudo guardar la preferencia.'));
                        }
                        pedirDocumentos({ tecnico, porZona: valores.includes('zona'), escenario });
                    },
                },
            ],
        });
    };
    const generarPdf = () => {
        if (!parcela?.propuesta?.proyectoId || pidiendoPdf) return;
        preguntarEscenario('Generar el documento', (escenario) => generarPdfCon(escenario));
    };

    // Lo que el mapa necesita para dibujar la parcela. Mismos helpers que
    // la miniatura: si se calcularan aparte, el recuadro de la lista y el
    // mapa de aquí podrían enseñar cosas distintas de la misma parcela.
    //
    // MEMORIZADO, y antes del `return` de abajo (reglas de hooks). Se
    // recalculaba en cada render: cualquier cambio de estado del modal
    // entregaba al mapa una malla y unos mecates NUEVOS aunque fueran los
    // mismos, y el mapa rehacía la malla 3D y volvía a mandar los mecates a
    // su worker — la malla y los vértices iban con retraso respecto al resto.
    const cultivosCatalogo = useCultivos();
    const vertices = parcela?.vertices ?? null;
    const anguloRejilla = parcela?.rejilla_meta?.angulo ?? 0;
    const celdasParcela = parcela?.celdas;
    const expandidasParcela = parcela?.rejilla_meta?.expandidas;
    // Mecates a los que se QUITÓ la tubería a mano (`red_conduccion.sin_tuberia`
    // de cada zona, o de la parcela si tiene una sola): en rojo y sin plantas
    // encima, igual que en el paso de marcar el pozo (CuadriculaPozo.jsx) —
    // la advertencia de que ninguna bomba los riega.
    const zonasParcela = parcela?.zonas;
    const redParcela = parcela?.red_conduccion;
    const sinTuberiaVista = useMemo(() => {
        const zonas = zonasParcela?.length ? zonasParcela : [{ numero: 1, red_conduccion: redParcela }];
        return new Set(zonas
            .filter((z) => zonaVista === 'total' || !tieneVariasZonas || z.numero === zonaVista)
            .flatMap((z) => z.red_conduccion?.sin_tuberia ?? []));
    }, [zonasParcela, redParcela, zonaVista, tieneVariasZonas]);
    const rojoSinTuberia = useMemo(() => getComputedStyle(document.documentElement)
        .getPropertyValue('--ion-color-danger').trim(), []);
    const celdasPintadas = useMemo(() => (vertices
        ? mecatesPintados(vertices, celdasParcela, expandidasParcela, colorDeCultivoId, anguloRejilla)
            // Mirando una zona concreta (no "Total"): los mecates de las
            // DEMÁS zonas se leen relajados — es lo que hace que el mapa
            // muestre "este es el área de esta bomba" en vez de pintar la
            // parcela entera igual, sin importar qué pestaña esté abierta.
            .map((c) => {
                if (sinTuberiaVista.has(c.clave) && rojoSinTuberia) return { ...c, color: rojoSinTuberia, cultivoId: null };
                if (zonaVista === 'total' || !tieneVariasZonas) return c;
                const zonaDeLaCelda = celdasParcela?.[c.clave]?.zona_numero ?? 1;
                return zonaDeLaCelda === zonaVista
                    ? c : { ...c, color: colorZonaInactiva(c.color) };
            })
        : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el catálogo cambia los colores
    ), [vertices, celdasParcela, expandidasParcela, anguloRejilla, zonaVista, tieneVariasZonas, cultivosCatalogo, sinTuberiaVista, rojoSinTuberia]);
    const rejillaMecates = useMemo(() => (vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0], anguloRejilla)
        : null), [vertices, anguloRejilla]);
    const etiquetas = useMemo(() => (vertices ? etiquetasDeMecates(parcela, vertices) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el catálogo cambia los nombres
        [parcela, vertices, cultivosCatalogo]);

    if (!parcela) return null;
    // La fila de la zona abierta en el resumen: sus avisos (sin pozo,
    // mecates sin tubería, vacía) no dependen del detalle.
    const filaZona = calculo.zona;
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
    // ── "Tubería al pozo" decía una cosa y enseñaba otra ────────────────
    //
    // `tuberiaM` sale de `red_conduccion.longitud_m`, y eso es la suma de
    // TODOS los tramos: el tronco que trae el agua del pozo al terreno MÁS
    // el ramal que llega a cada bloque sembrado (ver
    // trazado.py::_red_conduccion, `largo_total`). O sea la tubería que hay
    // que comprar, no la distancia al pozo.
    //
    // Reportado tal cual: "más que tubería al pozo sería tubería o
    // infraestructura total de tubería — la tubería al pozo sería la
    // distancia del mecate inicial al pozo […] por lo que veo muestra el
    // total". Correcto, y el nombre era el problema.
    //
    // El preset a mano (`longitud_tuberia_m`, "cerca/lejos · 50 m") SÍ es
    // una distancia al pozo, así que el rótulo depende de cuál de los dos
    // está mandando el número, en vez de llamarlos igual.
    //
    // El tronco es el primer ramal, el único con `bloque: null` — se
    // reparte delante a propósito (mismo archivo). Enseñarlo al lado del
    // total es lo que explica la cifra: "81 m en total, de los cuales 13
    // del pozo al terreno".
    const troncoM = troncoDeRed(redDibujada);
    // Lo que el select enseña ELEGIDO: el preset guardado, o "Medida de tu
    // trazo" ('') si hay pozo marcado y nadie la corrigió. Sin ninguna de
    // las dos, `undefined` para que salga el placeholder y no una opción
    // vacía. `Number` primero: la columna es NUMERIC y puede llegar como
    // "60.00", que no casa con la opción "60" y dejaba el select sin nada
    // elegido.
    const valorTuberiaGuardado = parcela.longitud_tuberia_m != null
        ? String(Number(parcela.longitud_tuberia_m))
        : (parcela.punto_equipo != null || redDibujada ? '' : undefined);
    // La medida del DIBUJO, sin la corrección a mano encima.
    const tuberiaMedidaM = redDibujada?.longitud_m ?? null;
    const tuberiaEsTotal = redDibujada != null && parcela.longitud_tuberia_m == null;
    const rotuloTuberia = tuberiaEsTotal ? 'Tubería de conducción' : 'Distancia al pozo';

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
        : referenciasCongeladas(parcela?.propuesta?.preciosReferencia);
    // Los ids de lo que la propuesta USA, para poder marcarlos en la lista
    // de compatibles. Sin esto, un equipo caro de la lista parecía el
    // precio del sistema.
    // Los escenarios que tiene la zona abierta, y cuál se mira.
    const escenariosDisponibles = Object.keys(filaZona?.escenarios ?? {});
    const escenarioActual = calculo.escenarioZona;

    // De dónde salió el Kc de CADA cultivo en el último cálculo real —
    // 'curva' (FAO-56, con las 4 etapas) o 'kc_medio' (el plano, cuando
    // falta alguna etapa o la parcela no tiene fecha de siembra). Ya lo
    // calculaba el motor (engine.py/brain.py::resumen_cultivos) y ya
    // viajaba en la respuesta — nadie lo leía en el frontend. Reportado:
    // "al dimensionar debe regresar al frontend esos valores [...] nada
    // silencioso". Se usa el crudo si hay uno recién calculado en esta
    // sesión; si no, el de la última propuesta guardada.
    const origenKcPorCultivo = Object.fromEntries(
        (detalleZona?.resultado?.agronomia?.reparto ?? [])
            .map((r) => [r.cultivo_id, r.origen_kc]),
    );


    const guardar = async (opciones = {}) => {
        if (!hayPrecalculo) return;
        const tecnico = typeof opciones?.tecnico === 'boolean' ? opciones.tecnico : detalleTecnico;
        setError(null);
        setFaltantesSistema([]);
        setGuardando(true);
        // `parcela.id` viene normalizado como "PRC-<id numérico>" (ver
        // utils/parcelasGuardadas.js) — el backend necesita el numérico.
        const idNumerico = Number(parcela.id.split('-')[1]);
        try {
            await guardarProyecto(
                // El backend guarda SU precálculo por zonas (o lo rehace si
                // las entradas cambiaron): no se manda ningún resultado.
                idNumerico, null, parcela.nombre,
                // Lista VACÍA = "guarda, no generes nada": el documento se
                // pide con su propio botón. Salvo sin cuenta, donde guardar
                // es justo lo que NO se puede hacer y el documento es lo
                // único que hay — su botón dice "Generar mi documento", y
                // no tiene el de PDF del pie (es solo para quien tiene
                // propuesta guardada).
                esInvitado ? ['neutro'] : [],
                // Sin cuenta se pide el DOCUMENTO, no el guardado: es lo
                // único que puede tener quien entró como invitado, y
                // pedirle lo otro le devolvería un 409 que no puede
                // resolver desde este botón.
                { soloDocumento: esInvitado, detalleTecnico: tecnico,
                  escenarioDocumento: opciones?.escenario ?? 'ambos' },
            );
            // Marca la parcela como calculada — mismo campo que ya lee
            // normalizar() en parcelasGuardadas.js ('activo' →
            // 'Calculado'/'Recalculado', según si ya tenía un guardado
            // anterior).
            await actualizarParcelaTrazada(idNumerico, { estado_parcela: 'activo' });
            // El paso "Dimensiona tu primera parcela" (utils/primerosPasos.js)
            // depende de los proyectos guardados — sin esto, la campana
            // seguía marcando el paso pendiente hasta el próximo login.
            recargarPrimerosPasos();
            setGuardado(true);
            // Lo guardado pasa a ser lo que se mira: el backend ya descartó
            // el precálculo, y el refetch silencioso de la lista trae la
            // propuesta nueva. Se vuelve a preguntar en cuanto llega.
            calculo.recargar();
            // El documento arranca SOLO al guardar (el backend lo encola),
            // así que no hay un segundo botón que nadie tocaba. Se dice
            // aquí para que la espera tenga explicación: guardar es
            // instantáneo y el PDF tarda unos segundos.
            if (esInvitado) {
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
                // Un solo mensaje (antes, además, un aviso aparte del
                // documento): qué pasa ahora y qué hace falta para guardar.
                presentAlert({
                    header: 'Tu documento se está generando',
                    message: 'Podrás descargarlo en unos segundos. Para '
                        + 'guardar tu parcela necesitas una cuenta: sin ella, '
                        + 'la parcela y su cálculo se borran cuando caduca tu '
                        + 'sesión. Si la creas ahora, se queda todo tal como '
                        + 'está, sin volver a trazar ni a calcular.',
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
    // Sin cuenta, "Generar mi documento" ES pedir el documento: también ahí
    // se pregunta si lleva el detalle del cálculo (fórmulas y valores). Se
    // saltaba la pregunta y salía con la preferencia guardada (reportado).
    const generarComoInvitadoCon = (escenario) => {
        presentAlertDos({
            header: 'Generar mi documento',
            message: textoEscenario(escenario),
            inputs: [{ type: 'checkbox', label: 'Incluir el detalle del cálculo (fórmulas y valores)',
                       value: 'tecnico', checked: detalleTecnico }],
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Generar',
                    handler: (valores = []) => {
                        const tecnico = valores.includes('tecnico');
                        setDetalleTecnico(tecnico);
                        guardar({ tecnico, escenario });
                    },
                },
            ],
        });
    };
    const generarComoInvitado = () => {
        if (!hayPrecalculo || guardando) return;
        preguntarEscenario('Generar mi documento', (escenario) => generarComoInvitadoCon(escenario));
    };

    // Guarda la distancia de tubería medida a mano — o, si se vacía el
    // campo, vuelve a estimarla de la geometría real (o al respaldo fijo
    // si tampoco hay pozo marcado). Mismo endpoint que ya usa
    // RiegoMedidoPanel.jsx, un solo campo a la vez.
    const guardarTuberia = async (valor) => {
        setGuardandoTuberia(true);
        try {
            const idNumerico = Number(parcela.id.split('-')[1]);
            await actualizarParcelaTrazada(idNumerico, {
                longitud_tuberia_m: valor === '' ? null : Number(valor),
            });
            avisoOk(valor === ''
                ? 'Se vuelve a medir de tu trazo. Calcula para ver la propuesta con esto.'
                : 'Distancia guardada. Calcula para ver la propuesta con esto.');
            alGuardarEntrada();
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
            alGuardarEntrada();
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
        (parcela.propuesta && !parcela.propuesta.obsoleta) || hayPrecalculo,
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
        const r = detalleZona?.resultado?.trazado?.emisores?.resumen;
        if (!r) return null;
        const que = r.metodo === 'goteo' ? 'líneas de cinta' : 'aspersores';
        // Coma y no punto medio: es una frase corta, y §3.1 deja el punto
        // medio para datos sueltos del mismo rango puestos en fila.
        // "turnos", la MISMA palabra que el globo del mapa y el horario:
        // "sectores" aquí y "turnos" allá parecían dos cosas distintas.
        return `${r.piezas} ${que}, en ${r.sectores} `
            + `turno${r.sectores === 1 ? '' : 's'}`;
    })();

    // El pie (ver IonFooter más abajo): Recalcular y la nota del documento,
    // calculados una vez para las dos ramas en que aparecen.
    const puedeRecalcular = (hayPrecalculo || hayPropuestaGuardadaYVigente) && !hayCambiosPendientes;
    // Botón de verdad (tintado, con su borde), no un texto suelto: como
    // "claro" pasaba por una nota y no se encontraba (reportado: "el botón de
    // recalcular está bastante oculto").
    // Solo en el pie (sin cuenta, con el documento ya hecho): a lo ancho, como
    // la acción principal que es en ese momento (reportado: "cuando ya no
    // están los elementos que lo hacen chico, que ocupe todo el espacio").
    const recalcularSolo = esInvitado && !hayQueCalcular
        && !(!hayCambiosPendientes && (hayPrecalculo || guardado));
    const botonRecalcular = (
        <Boton variante="secundario" tam={recalcularSolo ? 'md' : 'sm'} bloque={recalcularSolo}
               icono={calculatorOutline} disabled={calculando}
               cargando={calculando} onClick={calcular} className="modal-parcela__recalcular">
            Volver a calcular
        </Boton>
    );
    const notaDocumento = hayPropuestaGuardadaYVigente
        ? 'Trae los dos juegos de supuestos, prudente y optimista, en el mismo PDF.'
        : (hayPropuestaGuardada
            ? 'Saldría con las cifras de antes, que ya no describen esta parcela. Vuelve a calcular y guarda para generarlo.'
            : 'Guarda la propuesta y aquí podrás generar su PDF.');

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
            <Cabecera
                variante="hoja"
                titulo={(
                    <>
                        {parcela.nombre}
                        <span className="modal-parcela__numero">#{numeroCorto}</span>
                    </>
                )}
                fin={(
                    <>
                        {/* La guía de esta pantalla: empezarla (o repetirla). */}
                        {idGuia && guiaDetalle == null && (
                            <Boton
                                variante="claro"
                                className="boton--icono boton--guia"
                                onClick={() => { pedirGuiaDetalle(idGuia, 0); setGuiaDetalle(0); }}
                                aria-label="Guíame en esta pantalla"
                                title="Guíame en esta pantalla"
                            >
                                {/* La carita de Hojita: una mano no decía qué era (reportado). */}
                                <Mascota animo="saludo" tam={24} />
                            </Boton>
                        )}
                        {onEditar && (
                            <Boton variante="claro" icono={createOutline} onClick={onEditar} aria-label="Editar la parcela" />
                        )}
                        <Boton
                            variante="claro"
                            className="boton--tinta-peligro"
                            icono={trashOutline}
                            onClick={eliminarParcela}
                            aria-label="Eliminar parcela"
                        />
                        <Boton variante="claro" icono={close} onClick={onDidDismiss} aria-label="Cerrar" />
                    </>
                )}
            />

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
                    {!mapaSuelto && <MapView
                        // Mismo remonte que en MapPage: si el navegador se
                        // lleva el contexto WebGL, el botón del aviso vuelve a
                        // montar el mapa entero, con sus efectos, en vez de
                        // dejar un recuadro gris dentro del detalle. Ver
                        // `onReintentar` en MapView.jsx.
                        key={generacionMapa}
                        onReintentar={() => setGeneracionMapa((n) => n + 1)}
                        center={parcela.coords}
                        zoom={17}
                        // `terrain` a secas (true), no una preferencia: solo
                        // decide si el estilo lleva la fuente del DEM (para
                        // el hillshade) — el relieve 3D real está
                        // desactivado en todas partes. Ver
                        // utils/preferenciasMapa.js.
                        terrain
                        // La configuración del usuario sí manda para la
                        // VEGETACIÓN: si tiene el mapa principal sin árboles,
                        // aquí se ve igual. `doselEfectivo` ya trae aplicada
                        // la regla del satélite.
                        mostrarDosel={doselEfectivo(prefsMapa)}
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
                        // Cuál de los cuatro trazados que puede haber a la
                        // vez se dibuja. La decisión vive en
                        // `utils/trazadoVisible.js`, con sus dos reglas y su
                        // comprobación: se equivocó dos veces aquí dentro, y
                        // las dos se vieron igual — el mapa enseñando un
                        // sistema que no era el de lo que había en pantalla.
                        trazadoRiego={trazadoVisible({
                            variasZonas: tieneVariasZonas,
                            faltaCalcular: hayQueCalcular,
                            crudo: trazadoCalculado,
                            porZonas: trazadoCalculado,
                            guardado: parcela.trazado,
                            previo: trazadoPrevio,
                        })}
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
                    />}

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
                            <LatticeLoader soloGlifo label="Cargando el terreno" />
                            <Nota>Cargando el terreno…</Nota>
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
                        {/* "Mover el pozo y la bomba" ya no vive aquí como
                            chip suelto: es una acción del menú de tres
                            puntos (MecateCard.jsx), junto a Editar y Volver
                            a trazar — pedido explícito. Cuando el pozo es
                            SUPUESTO (no se sabe dónde está de verdad) sí se
                            avisa, porque eso no es "mover algo que ya
                            funciona" sino datos que faltan. */}
                        {resumenEquipo?.supuesto && !moviendoEquipo && onEditar && (
                            <button
                                type="button"
                                className="chip-mapa chip-mapa--aviso"
                                // Al paso 4, «Marca tu pozo», y no a la
                                // edición genérica: el botón recibía el
                                // EVENTO del clic como paso, `editar` lo
                                // descartaba y abría el asistente en el
                                // reparto — lejos de lo que se pedía.
                                onClick={() => onEditar(4)}
                            >
                                {/* Qué es lo que se ve: sin pozo marcado, el
                                    equipo y la tubería son un ejemplo. Con
                                    distancia elegida, el ejemplo ya mide eso
                                    (trazado.py::_pozo_supuesto_a_la_distancia_elegida). */}
                                {parcela.longitud_tuberia_m != null
                                    ? `Pozo sin marcar: el dibujo es un ejemplo a ${Number(parcela.longitud_tuberia_m)} m. Toca para marcarlo`
                                    : 'Pozo sin marcar: el dibujo es un ejemplo. Toca para marcarlo'}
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
                {/* Lo que dicen los mapas del terreno y del pozo, antes de calcular. */}
                {soloCultivo == null && <FichaSitio avisos={sitio.avisos} avisosPozo={sitio.avisos_pozo} />}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Cultivos</Rotulo>
                    </SeccionTitulo>
                    {/* El Kc, DICHO: salía "Kc 1.05" sin más, y nadie sabía
                        qué era ni para qué se usaba (reportado). El texto
                        largo vive en data/explicaciones.js (`kc`), el mismo
                        del glosario del tutorial. */}
                    {(parcela.reparto ?? []).some((c) => kcDeCultivo(c.cultivo_id) != null) && (
                        <Renglon lines="none">
                            <Rotulo className="ion-text-wrap">
                                <Nota>
                                    <strong>Kc</strong> es cuánta agua gasta cada cultivo comparado con un
                                    pasto bien regado. Se multiplica por la ET₀ (lo que el clima evapora
                                    al día): Kc × ET₀ es el agua a reponer, y de ahí sale el tamaño de
                                    la bomba y de los paneles. <QueEsEsto clave="kc" />
                                </Nota>
                            </Rotulo>
                        </Renglon>
                    )}
                    {soloCultivo != null && (parcela.reparto ?? []).some((c) => c.cultivo_id === soloCultivo) && (
                        <Renglon lines="none" className="detalle__filtro-cultivo">
                            <Rotulo>
                                <Nota>Mostrando solo {(parcela.reparto ?? []).find((c) => c.cultivo_id === soloCultivo)?.nombre}</Nota>
                            </Rotulo>
                            <Boton slot="end" variante="claro" tam="sm" onClick={() => setSoloCultivo(null)}>Ver todos</Boton>
                        </Renglon>
                    )}
                    {(parcela.reparto?.length ?? 0) > 0 ? (
                        parcela.reparto.filter((c) => soloCultivo == null || c.cultivo_id === soloCultivo
                            || !(parcela.reparto ?? []).some((x) => x.cultivo_id === soloCultivo)).map((c) => {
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
                                <Renglon key={c.cultivo_id}>
                                    <span slot="start" style={{ display: 'inline-flex', marginInlineEnd: 16 }}>
                                        <IconoCultivo nombre={c.nombre} tam={24} />
                                    </span>
                                    <Rotulo>
                                        {c.nombre}
                                        <Nota className="ion-text-wrap" style={{ display: 'block' }}>
                                            {kc != null && `Kc ${kc}${kcComparado(kc)}`}
                                            {mecates && (kc != null ? ', ' : '')}
                                            {mecates && `${mecates.cantidad} mecate${mecates.cantidad === 1 ? '' : 's'}`}
                                            {mecates && m2Promedio != null && ` (~${m2Promedio} m² c/u)`}
                                            {c.metodo_riego === 'goteo' && m2Promedio != null
                                                && `; unos ${Math.round(m2Promedio / sepCintasDe(parcela, c))} m de cinta por mecate`}
                                        </Nota>
                                        {usaKcPlano && (
                                            <Nota className="ion-text-wrap" color="warning" style={{ display: 'block' }}>
                                                Kc plano todo el año, faltan etapas o fecha de siembra
                                                para usar la curva real de este cultivo.
                                            </Nota>
                                        )}
                                    </Rotulo>
                                    <Nota slot="end">
                                        {c.area_ha != null ? textoArea(c.area_ha * 10000) : ''}
                                    </Nota>
                                </Renglon>
                            );
                        })
                    ) : (
                        <Renglon className="detalle__fila-simple">
                            <IonIcon slot="start" icon={leafOutline} color="success" />
                            <Rotulo>Cultivo</Rotulo>
                            <Nota slot="end">{parcela.cultivo}</Nota>
                        </Renglon>
                    )}
                </Seccion>

                {/* Parcela */}
                <Seccion className="detalle__lista-simple">
                    <SeccionTitulo>
                        <Rotulo>Parcela</Rotulo>
                    </SeccionTitulo>
                    <Renglon>
                        <IonIcon slot="start" icon={locationOutline} color="primary" />
                        <Rotulo>Municipio</Rotulo>
                        <Nota slot="end">{parcela.municipio}</Nota>
                    </Renglon>
                    <Renglon>
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        <Rotulo>Superficie</Rotulo>
                        <Nota slot="end">{textoArea(parcela.areaM2)}</Nota>
                    </Renglon>
                    <Renglon>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <Rotulo>Riego</Rotulo>
                        {/* Antes decía un único método (`parcela.cicloRiego`,
                            el de la parcela entera) aunque un cultivo tenga
                            su propio método distinto (`riegoPorCultivo`,
                            ver NuevaParcelaModal.jsx) — con reparto mixto
                            esa fila mentía. `metodosEnUso` ya suma los
                            métodos REALES de cada cultivo del reparto;
                            solo se cae al de la parcela cuando todavía no
                            hay reparto que mirar (mecates sin pintar).
                            Reportado tal cual. */}
                        <Nota slot="end" className="ion-text-wrap">
                            {metodosEnUso.size > 0
                                ? [...metodosEnUso].map((clave) => nombreDeMetodo(null, clave) ?? clave).join(', ')
                                : parcela.cicloRiego}
                        </Nota>
                    </Renglon>
                    {/* Con varias zonas, mirando "Total": una fila de
                        tubería sola (la de zona 1, editable más abajo) no
                        cuenta la historia completa — reportado: "no
                        despliega para cada zona la distancia al pozo".
                        Una fila de solo lectura por zona, de la MISMA
                        `parcela.zonas` que ya alimenta el mapa (arriba,
                        `trazadoPrevio`): funciona incluso sin haber
                        calculado nada todavía. Al mirar una zona concreta
                        se vuelve a la fila editable de siempre —esa sí es
                        la de la zona activa, gracias a `p`. */}
                    {tieneVariasZonas && (zonasDeParcela ?? []).map((z) => (
                        <Renglon key={z.numero} lines="none">
                            <IonIcon slot="start" icon={resizeOutline} color="primary" />
                            <Rotulo className="ion-text-wrap">
                                {/* "Tubería DE la zona", no "a la zona": el
                                    número es `red_conduccion.longitud_m`, o
                                    sea TODO el tendido de esa zona —el tronco
                                    del pozo al terreno más el ramal a cada
                                    bloque sembrado—, no la distancia hasta
                                    ella. Es el mismo defecto que se corrigió
                                    en la fila de una sola zona («Tubería al
                                    pozo» → «Tubería de conducción»), y estaba
                                    igual aquí. */}
                                {`Tubería de la zona ${z.numero}`}
                                {z.red_conduccion?.longitud_m != null && (
                                    <Nota className="prefs-hint">
                                        {'Todo el tendido de esta zona'}
                                        {troncoDeRed(z.red_conduccion) != null
                                            ? `: ${troncoDeRed(z.red_conduccion)} m del pozo al terreno`
                                            : ''}
                                        {z.red_conduccion.bloques
                                            ? `${troncoDeRed(z.red_conduccion) != null ? ' y el resto' : ': '}`
                                              + ` repartiendo a ${z.red_conduccion.bloques} `
                                              + `${z.red_conduccion.bloques === 1 ? 'bloque' : 'bloques'}`
                                            : ''}
                                    </Nota>
                                )}
                            </Rotulo>
                            <Nota slot="end">
                                {z.red_conduccion?.longitud_m != null
                                    ? `${Math.round(z.red_conduccion.longitud_m * 10) / 10} m`
                                    : z.punto_equipo != null ? 'Sin trazo' : 'Sin pozo marcado'}
                            </Nota>
                        </Renglon>
                    ))}
                    {/* La medida MANUAL de la tubería es de PARCELA, y con
                        varios pozos el backend no la hereda por zona a
                        propósito (`contexto_de_zona`: con dos bombas "50 m
                        al pozo" es ambiguo, no dice a cuál). Así que con
                        varias zonas este control no se ofrece en ningún
                        caso: mirando la Zona 2 daba a entender que ajustaba
                        la tubería de esa zona, y se ignora por completo —
                        cada zona mide la suya desde su propio pozo, y eso
                        ya sale arriba, zona por zona. */}
                    {!tieneVariasZonas && (
                    <Renglon id="ajuste-distancia-pozo" lines="none">
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        {/* PRESETS, no un campo de metros — ver
                            `pages/data/tuberiaPozo.data.js` para el porqué.
                            Con el pozo marcado en el mapa, la primera
                            opción es la medida REAL del trazo y el resto
                            quedan como corrección; sin él, son lo único
                            que hay y por eso se ofrecen en palabras
                            ("cerca", "lejos") y no en cifras que nadie
                            midió. */}
                        <Rotulo className="ion-text-wrap">
                            {rotuloTuberia}
                            {/* De DÓNDE salió el número. Una medida del
                                trazo y un preset elegido a ojo no valen lo
                                mismo, y quien va a comprar la manguera tiene
                                que poder distinguirlo (mismo criterio que
                                `origen_profundidad`). Con la red dibujada se
                                dice además QUÉ mide el total — ver `troncoM`
                                arriba. */}
                            <Nota className="prefs-hint">
                                {parcela.longitud_tuberia_m != null
                                    ? (distanciaPresetDe(parcela.longitud_tuberia_m)?.pista
                                        ?? 'Corregida a mano')
                                    : redDibujada
                                        ? 'Todo el tendido que dibujaste'
                                            + (troncoM != null
                                                ? `: ${troncoM} m del pozo al terreno`
                                                : '')
                                            + (redDibujada.bloques
                                                ? `${troncoM != null ? ' y el resto' : ': '}`
                                                  + ` repartiendo a ${redDibujada.bloques} `
                                                  + `${redDibujada.bloques === 1 ? 'bloque' : 'bloques'}`
                                                : '')
                                            + (redDibujada.codos
                                                ? `, con ${redDibujada.codos} `
                                                  + `${redDibujada.codos === 1 ? 'vuelta' : 'vueltas'}`
                                                : '')
                                        : parcela.punto_equipo != null
                                            ? 'Medida de tu trazo'
                                            : 'Sin el pozo marcado en el mapa, elige qué '
                                              + 'tan lejos está: la bomba se calcula con esto.'}
                            </Nota>
                        </Rotulo>
                        {/* ── Un select a la vista, no un lápiz que lo abre ──
                            Antes se leía "Sin dato" y había que tocar el
                            lápiz, luego el select (en hoja modal) y luego una
                            palomita para que se guardara. Reportado tal
                            cual: "no es intuitivo". Ahora el select ES la
                            fila: desplegable junto al campo (`popover`, no
                            una hoja que tapa la pantalla), con lo guardado
                            ya elegido, y elegir GUARDA.

                            Con el tendido DIBUJADO y sin corrección a mano
                            no hay nada que elegir: la medida sale del
                            dibujo, y ofrecer presets al lado invitaría a
                            cambiar un dato medido por uno a ojo. */}
                        {(!redDibujada || parcela.longitud_tuberia_m != null) ? (
                            <GlideSelect
                                slot="end"
                                aria-label={rotuloTuberia}
                                placeholder="Elige qué tan lejos"
                                disabled={guardandoTuberia}
                                value={valorTuberiaGuardado}
                                onIonChange={(e) => {
                                    const v = e.detail.value;
                                    if (v === valorTuberiaGuardado) return;
                                    guardarTuberia(v);
                                }}
                            >
                                {(parcela.punto_equipo != null || redDibujada) && (
                                    <Opcion value="">
                                        {tuberiaMedidaM != null
                                            ? `Medida de tu trazo · ${Math.round(tuberiaMedidaM * 10) / 10} m`
                                            : 'Medida de tu trazo'}
                                    </Opcion>
                                )}
                                {/* Un valor puesto por API o de antes de los
                                    presets también tiene que verse elegido,
                                    no desaparecer del select. */}
                                {valorTuberiaGuardado && !distanciaPresetDe(valorTuberiaGuardado) && (
                                    <Opcion value={valorTuberiaGuardado}>
                                        {`Corregida a mano · ${valorTuberiaGuardado} m`}
                                    </Opcion>
                                )}
                                {!redDibujada && DISTANCIAS_POZO.map((d) => (
                                    <Opcion key={d.valor} value={String(d.valor)}>
                                        {`${d.etiqueta} · ${d.valor} m`}
                                    </Opcion>
                                ))}
                            </GlideSelect>
                        ) : (
                            <Nota slot="end">
                                {tuberiaM != null ? `${Math.round(tuberiaM * 10) / 10} m` : 'Sin dato'}
                            </Nota>
                        )}
                        {guardandoTuberia && <LatticeLoader soloGlifo slot="end" cellSize={4} label="Guardando la tubería" />}
                    </Renglon>
                    )}
                    {temporadas.length > 0 && (
                        <Renglon>
                            <Rotulo>Cuándo siembras</Rotulo>
                            {/* Ya se eligió en el paso 5 del asistente: aquí se DICE,
                                no se vuelve a preguntar (reportado: "redundante").
                                Para cambiarla, a ese paso. */}
                            <Nota slot="end">
                                {parcela.temporada_siembra_id == null
                                    ? 'No sé / todo el año'
                                    : temporadas.find((t) => String(t.id) === String(parcela.temporada_siembra_id))?.nombre ?? 'Sin dato'}
                            </Nota>
                            {onEditar && (
                                <Boton slot="end" variante="claro" tam="sm" onClick={() => onEditar(5)}>Cambiar</Boton>
                            )}
                        </Renglon>
                    )}
                    <Renglon lines="none">
                        <Rotulo>Estado del proyecto</Rotulo>
                        {/* El contraste sale del propio color (no blanco fijo):
                            en modo oscuro varios tonos de la paleta son claros. */}
                        <Pastilla
                            slot="end"
                            style={{
                                '--background': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]})`,
                                '--color': `var(--ion-color-${estadoProyectoColor[parcela.estadoProyecto]}-contrast)`,
                            }}
                        >
                            {parcela.estadoProyecto}
                        </Pastilla>
                    </Renglon>
                </Seccion>

                {/* Las dos medidas que más mueven el presupuesto. Va aquí,
                    ANTES de la propuesta, porque medirlas la cambia — y si
                    estuviera debajo se leería como un detalle del resultado
                    en vez de como una entrada suya. */}
                <div id="ajuste-suelo" />
                <RiegoMedidoPanel
                    ref={refSuelo}
                    conPie
                    modalAbierto={isOpen}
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
                    onGuardado={alGuardarEntrada}
                />

                {/* Con qué se riega cada cultivo. Va junto a las medidas y
                    antes de la propuesta por lo mismo: es una ENTRADA del
                    cálculo, no un detalle del resultado. Los avisos salen
                    del dimensionado cuando lo hay; antes de dimensionar,
                    del propio reparto que manda el backend. */}
                <MetodoPorCultivoPanel
                    ref={refRiego}
                    conPie
                    modalAbierto={isOpen}
                    parcela={parcela}
                    asentado={ajustesAsentados}
                    avisos={detalleZona?.resultado?.agronomia?.avisos_metodo
                        ?? avisosDelReparto(parcela)}
                    onGuardado={alGuardarEntrada}
                    // Aquí no se cambia: se mira, y el botón manda al paso 3
                    // del trazado (`onEditar(3)` cierra este modal y abre el
                    // asistente en «Cómo riegas» — ver MecateCard.jsx). Pedido
                    // dos veces sobre esta lista.
                    soloLectura
                    onCambiar={onEditar ? () => onEditar(3) : null}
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
                <div id="ajuste-accesorios" />
                {!parcela.red_conduccion && (
                    <AccesoriosPresetPanel
                        ref={refAccesorios}
                        conPie
                        parcela={parcela}
                        onGuardado={alGuardarEntrada}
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
                    {/* ── La propuesta, ZONA POR ZONA ──────────────────────
                        Cada zona es un sistema: su bomba, sus paneles, su
                        tubería. Con varias, una barra de pestañas fija arriba
                        (la del sistema de diseño, §5.3: `IonToolbar` con
                        `IonSegment`, y valores en TEXTO — con el número y los
                        botones en texto ninguna pestaña quedaba marcada) y,
                        al final, lo que se compra para todas. Ya no hay
                        "Total": era el cálculo de una bomba que no existe.

                        Lo que antes eran pestañas anidadas (Resumen / Cómo se
                        calculó) son ahora secciones plegables: se puede tener
                        abierto el paso a paso y el horario a la vez, y cambiar
                        de zona no deja la pantalla en blanco. */}
                    {calculo.cargando && !calculo.resumen ? (
                        // Las mismas losetas de la propuesta, con su esqueleto
                        // en la cifra: al llegar no salta nada de sitio.
                        <RejillaKpi etiqueta="Calculando la propuesta">
                            {[waterOutline, trendingUpOutline, sunnyOutline, rainyOutline, flashOutline, speedometerOutline].map((ic, i) => (
                                <KpiCard key={i} icon={ic} color="medium" label="Calculando…" cargando />
                            ))}
                        </RejillaKpi>
                    ) : calculo.resumen ? (
                        <>
                        {/* Sin `IonToolbar`: su contenedor interno recorta lo
                            que sobresale (la pastilla que se hincha) y no
                            trae el relleno del modal, así que las pastillas
                            quedaban pegadas al borde y descolgadas de las
                            secciones (reportado con captura). Aquí van en la
                            misma línea que todo lo demás, a 16 px.
                            `barge={0}`: sin el empuje lateral de la gelatina,
                            que movía la primera pastilla fuera de esa línea. */}
                        <div className="modal-parcela__barra">
                            {tieneVariasZonas && (
                                <JellyRadio
                                    etiqueta="Zona que se ve"
                                    barge={0}
                                    value={String(zonaVista)}
                                    onChange={(v) => calculo.setZonaVista(Number(v))}
                                    items={calculo.zonas.map((z) => ({ value: String(z.numero), label: `Zona ${z.numero}` }))}
                                />
                            )}
                            {/* Las MISMAS pastillas que eligen la zona
                                (bits/JellyRadio), no dos casillas: es la misma
                                clase de elección —una de dos, y se ve cuál— y
                                así los dos controles de esta barra se manejan
                                igual. Lo que cambia debajo entra por su lado
                                (`Filtrado`), como en el resto de la app. */}
                            {escenariosDisponibles.length > 1 && (
                                <JellyRadio
                                    className="modal-parcela__escenarios"
                                    etiqueta="Escenario que se ve"
                                    barge={0}
                                    value={escenarioActual}
                                    onChange={(v) => setEscenarioVisto(v)}
                                    items={escenariosDisponibles.map((clave) => ({
                                        value: clave,
                                        label: ETIQUETA_ESCENARIO[clave] ?? clave,
                                    }))}
                                />
                            )}
                        </div>
                        <Filtrado
                            clave={`${escenarioActual}|${zonaVista}`}
                            orden={escenariosDisponibles.flatMap((e) => (calculo.zonas.length ? calculo.zonas.map((z) => `${e}|${z.numero}`) : [`${e}|${zonaVista}`]))}
                        >
                        <Seccion className={calculando ? 'propuesta--actualizando' : undefined}>
                            <SeccionTitulo>
                                <Rotulo>
                                    {tieneVariasZonas ? `Zona ${zonaVista}` : 'Propuesta de dimensionamiento'}
                                </Rotulo>
                            </SeccionTitulo>

                            {/* De dónde sale lo que se ve. El precálculo se
                                conserva al cerrar, pero NO es una propuesta:
                                decirlo evita creer que ya quedó guardado. */}
                            <Renglon lines="full">
                                <IonIcon slot="start" icon={hayPrecalculo ? calculatorOutline : checkmarkCircle}
                                         color={hayPrecalculo ? 'warning' : 'success'} />
                                <Rotulo className="ion-text-wrap">
                                    {/* Sin cuenta no hay "guardar": pedírselo es pedirle algo
                                        que no puede hacer (reportado). Se le dice lo que SÍ
                                        tiene —su documento— y cómo conservarlo. */}
                                    {esInvitado
                                        ? (hayPrecalculo ? 'Tu cálculo está listo' : 'Tu documento está hecho')
                                        : (hayPrecalculo ? 'Cálculo sin guardar' : 'Propuesta guardada')}
                                    <Nota>
                                        {` ${new Date(calculo.resumen.calculado_en).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}`}
                                        {esInvitado
                                            ? '. Crea una cuenta para guardar tu parcela: sin ella se borra cuando caduca tu sesión'
                                            : (hayPrecalculo && ', se conserva aunque cierres. Guárdalo para quedártelo')}
                                    </Nota>
                                </Rotulo>
                                {esInvitado && (
                                    <Boton slot="end" variante="claro" tam="sm" onClick={() => pedirRegistro()}>
                                        Crear mi cuenta
                                    </Boton>
                                )}
                                {!esInvitado && hayPrecalculo && hayPropuestaGuardada && (
                                    <Boton slot="end" variante="claro" tam="sm" onClick={calculo.descartar}>
                                        Ver lo guardado
                                    </Boton>
                                )}
                            </Renglon>

                            {calculando && (
                                <Renglon lines="full">
                                    <LatticeLoader soloGlifo slot="start" cellSize={4} />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            Calculando con lo último que guardaste. Las cifras de
                                            abajo son del cálculo anterior.
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}

                            {escenariosDisponibles.length > 1 && (
                                <Renglon lines="full">
                                    <Nota className="ion-text-wrap">
                                        {EXPLICACION_ESCENARIO[escenarioActual]
                                            ?? 'Otro juego de supuestos.'}
                                    </Nota>
                                </Renglon>
                            )}

                            {(filaZona?.vacia || filaZona?.incompleta) && (
                                <Renglon lines="full">
                                    <IonIcon icon={alertCircleOutline} slot="start" color="medium" />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            {filaZona.vacia
                                                ? `La Zona ${zonaVista} todavía no tiene mecates sembrados que regar.`
                                                : (filaZona.falta === 'metodo_riego'
                                                    ? `A la Zona ${zonaVista} le falta decir con qué se riega cada cultivo.`
                                                    : `A la Zona ${zonaVista} le falta decir qué siembras.`)}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}

                            {/* Mecates sembrados a los que el agricultor
                                quitó la tubería a mano en el paso 4. Solo los
                                que SIGUEN siendo de esta zona: el backend poda
                                los que se fueron a otra (antes avisaba de
                                mecates que ya regaba la otra bomba). */}
                            {filaZona?.mecates_sin_tuberia > 0 && (
                                <Renglon lines="full">
                                    <IonIcon icon={warningOutline} slot="start" color="warning" />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            {filaZona.mecates_sin_tuberia === 1
                                                ? `1 mecate de la Zona ${zonaVista} se quedó sin tubería: esta bomba no lo riega y no cuenta en lo de abajo.`
                                                : `${filaZona.mecates_sin_tuberia} mecates de la Zona ${zonaVista} se quedaron sin tubería: esta bomba no los riega y no cuentan en lo de abajo.`}
                                            {' Se devuelven en «Quitar tubería», al marcar el pozo.'}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}

                            {filaZona?.sin_pozo && (
                                <Renglon lines="full">
                                    <IonIcon icon={warningOutline} slot="start" color="warning" />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            {`${tieneVariasZonas ? `A la Zona ${zonaVista}` : 'A tu parcela'} le falta marcar su pozo. `
                                             + 'Lo de abajo sale con una tubería de referencia, '
                                             + 'no con la de tu terreno.'}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}

                            {calculo.detalle?.estado === 'cargando' && (
                                <SkeletonRow ancho="80%" />
                            )}
                            {calculo.detalle?.estado === 'error' && (
                                <Renglon lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota color="danger">{calculo.detalle.error}</Nota>
                                    </Rotulo>
                                    <Boton slot="end" variante="claro" tam="sm" icono={refreshOutline} onClick={calculo.reintentarDetalle}>
                                        Reintentar
                                    </Boton>
                                </Renglon>
                            )}

                            {p && (
                            <>
                            <RejillaKpi>
                                    <KpiCard
                                        icon={waterOutline} color="primary"
                                        label={<>Déficit hídrico <QueEsEsto clave="demanda" /></>}
                                        valor={p.deficitM3Dia} unit="m³/día"
                                    />
                                    <KpiCard
                                        icon={trendingUpOutline} color="medium"
                                        label={<>Carga dinámica total (CDT) <QueEsEsto clave="cdt" /></>}
                                        valor={p.cdtM} unit="m"
                                    />
                                    <KpiCard
                                        icon={sunnyOutline} color="warning"
                                        label={<>HSP promedio <QueEsEsto clave="hsp" /></>}
                                        valor={p.hsp} unit="h/día"
                                    />
                                    <KpiCard
                                        icon={rainyOutline} color="primary"
                                        label="Precipitación"
                                        valor={p.precipitacionMm} unit="mm/mes"
                                    />
                                    <KpiCard
                                        icon={flashOutline} color="warning"
                                        label={<>Potencia fotovoltaica <QueEsEsto clave="kwp" /></>}
                                        valor={p.potenciaFvKwp} unit="kWp"
                                    />
                                    <KpiCard
                                        icon={speedometerOutline} color="primary"
                                        label="Caudal de la bomba"
                                        valor={p.caudalM3h} unit="m³/h"
                                    />
                                </RejillaKpi>
                            {/* De qué se compone la presión de riego dentro del
                                CDT — emisor, filtrado, distribución. Los tres YA
                                están sumados en el CDT de arriba, esto solo
                                explica el número, no cambia nada. */}
                            {p.presionRiegoM != null && (
                                <Renglon lines="none">
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            Presión de riego: <strong>{p.presionRiegoM} m</strong>
                                            {p.desglosePresion && (
                                                <> (emisor {p.desglosePresion.emisor_m} m
                                                    {p.desglosePresion.origen_emisor === 'catalogo' && p.desglosePresion.emisores?.length
                                                        ? ` según la ficha de ${p.desglosePresion.emisores.join(', ')}`
                                                        : p.desglosePresion.origen_emisor === 'metodo' ? ' (valor típico del método)' : ''}
                                                    , filtrado{' '}
                                                    {p.desglosePresion.filtrado_m} m, distribución{' '}
                                                    {p.desglosePresion.distribucion_m} m)</>
                                            )}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            {/* A qué caudal trabaja la bomba y cuántas horas. Con
                                aspersión el caudal lo pone el aspersor: no
                                riega con menos, así que la bomba termina antes
                                que el sol. Decirlo explica por qué una parcela
                                chica pide una bomba "de más". */}
                            {p.caudalM3h != null && p.horasBombeo != null && (
                                <Renglon lines="none">
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            {p.origenCaudal === 'aspersor'
                                                ? `La bomba trabaja a ${p.caudalM3h} m³/h (${p.caudalLpm} L/min) porque un aspersor no riega con menos, y completa el agua del día en ${p.horasBombeo} h.`
                                                : `La bomba reparte el agua del día a ${p.caudalM3h} m³/h (${p.caudalLpm} L/min) en ${p.horasBombeo} h de sol.`}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            {/* Cuánta tubería de conducción (pozo→parcela) entra
                                en el CDT de arriba, y de dónde salió: de tu
                                trazo real (con el pozo marcado en el mapa), lo
                                que capturaste a mano, o el valor fijo de
                                siempre porque no hay ninguno de los dos. */}
                            {p.longitudConduccionM != null && (
                                <Renglon lines="none">
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            Tubería (del pozo a la orilla): <strong>{p.longitudConduccionM} m</strong>
                                            {p.origenLongitudConduccion === 'marcado' && ', de tu trazo (pozo marcado en el mapa)'}
                                            {p.origenLongitudConduccion === 'medido' && ', medida a mano'}
                                            {p.origenLongitudConduccion === 'respaldo' && ', valor por defecto (marca el pozo en el mapa para uno real)'}
                                            {p.mangueraRedM > 0 && (
                                                <>. Llega a la orilla de cada bloque; dentro de los mecates
                                                    sigue <strong>{Math.round(p.mangueraRedM)} m de manguera</strong> <QueEsEsto clave="manguera" /></>
                                            )}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            {/* Cómo se riega DENTRO de la zona: cuántos
                                aspersores y a qué distancia, o cuánta cinta y
                                cada cuánto va un gotero. Antes solo se decía
                                dentro de la ventana de equipos. */}
                            {riegoDeZona(detalleZona?.resultado).map(({ metodo, texto }) => (
                                <Renglon key={`riego-${metodo}`} lines="none">
                                    <IonIcon slot="start" icon={metodo === 'goteo' ? waterOutline : sunnyOutline}
                                             color="primary" />
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            {`${tieneVariasZonas ? `Riego de la Zona ${zonaVista}` : 'Riego'}: `}
                                            {texto.split('**').map((trozo, i) => (i % 2
                                                ? <strong key={i}>{trozo}</strong> : trozo))}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            ))}
                            {/* La misma zona a más presión, cuando el cálculo
                                la ofrece (umbrales en calculos.parametro). Sin
                                `onEditar` (parcela que no se puede editar desde
                                aquí) solo se enseña, sin botón. */}
                            <OtraFormaDeRegar
                                alternativa={detalleZona?.resultado?.alternativa_aspersion}
                                zona={tieneVariasZonas ? zonaVista : null}
                                eligiendo={eligiendoForma || calculando}
                                onElegir={onEditar ? elegirFormaDeRegar : undefined}
                            />
                            {/* "¿Quieres regar más fuerte?": aspersores pesados
                                (cañones), solo si caben en el terreno y alguna
                                bomba los mueve (lo decide el backend). */}
                            <OtraFormaDeRegar
                                variante="pesados"
                                alternativa={detalleZona?.resultado?.aspersores_pesados}
                                zona={tieneVariasZonas ? zonaVista : null}
                                eligiendo={eligiendoForma || calculando}
                                onElegir={onEditar ? elegirPesados : undefined}
                            />
                            {/* Cuánto se puede creer el número de agua.
                                Va junto al resto de los orígenes y no
                                pegado al KPI: es una lectura sobre el
                                dato, no otro dato. Y NO corrige nada —un
                                cálculo que se ajusta a sí mismo con su
                                propia incertidumbre deja de ser
                                auditable. */}
                            {/* Con qué temporada se calculó. Sin ella, todo el
                                año (el peor caso); con ella, la peor fecha de
                                su ventana (`brain`). */}
                            <Renglon lines="none">
                                <Rotulo className="ion-text-wrap">
                                    <Nota>
                                        {!p.temporadaSiembra
                                            ? <>Calculado para <strong>todo el año</strong>: supone la planta ya crecida en el mes más seco, lo más seguro. Si solo siembras en una temporada, elígela en «Cuándo siembras» y el sistema puede salir más chico.</>
                                            : p.temporadaSiembra.aplica
                                                ? <>Calculado para tu temporada <strong>«{p.temporadaSiembra.nombre}»</strong>: se probaron {p.temporadaSiembra.fechas_probadas} fechas de siembra y se usó la que más agua pide, sembrar el <strong>{textoFecha(p.temporadaSiembra.peor_fecha)}</strong>{p.mesCritico ? <>; su mes más exigente es {nombreMes(p.mesCritico)}</> : null}. Si siembras fuera de esa temporada, el sistema puede quedarse corto.</>
                                                : <>Elegiste «{p.temporadaSiembra.nombre}», pero tus cultivos no tienen registradas sus etapas de crecimiento, así que se calculó como <strong>todo el año</strong>.</>}
                                    </Nota>
                                </Rotulo>
                            </Renglon>
                            {p.bandaDemanda && (
                                <Renglon lines="none">
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            El agua queda entre <strong>{p.bandaDemanda.min}</strong> y{' '}
                                            <strong>{p.bandaDemanda.max}</strong> m³/día (±{p.bandaDemanda.banda_pct} %),
                                            según lo que sepamos de tu parcela. Medir estrecha ese margen
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            {/* Qué parte del suelo moja el goteo. Va aquí, junto
                                a la tubería, porque las dos son lo mismo: un
                                número que entra en el cálculo y cuyo peso
                                depende de si se midió o se supuso. Y este pesa
                                más que ninguno — multiplica el agua.

                                Solo con goteo: en aspersión se moja todo y la
                                fracción no dice nada. */}
                            {p.fraccionMojada != null && (
                                <Renglon lines="none">
                                    <Rotulo className="ion-text-wrap">
                                        <Nota>
                                            Suelo que moja el riego: <strong>{Math.round(p.fraccionMojada * 100)} %</strong>
                                            {p.origenFraccionMojada === 'medida' && ', medido en tu parcela'}
                                            {p.origenFraccionMojada === 'estimada'
                                                && ', estimado de tu tipo de tierra (medirlo da un número mejor)'}
                                            {p.temporadaSiembra?.aplica
                                                ? '. Ahorra agua mientras la planta es chica; ya crecida, bebe igual aunque el pasillo entre mangueras esté seco'
                                                // Sin temporada no hay planta chica: el
                                                // cálculo la supone crecida todo el año
                                                // (FAO-56 solo corrige la etapa inicial).
                                                : '. Sin saber cuándo siembras no cambia el agua: se calcula con la planta ya crecida, que bebe igual aunque el pasillo esté seco'}
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            </>
                            )}
                            {p && (
                            <>
                            {/* Lo que NO cerró, antes que las cifras. Una parcela
                                que pide más módulos que el tope devolvía el número
                                de paneles en blanco, y en blanco se lee como una
                                falla del programa en vez de como el límite de
                                diseño que es. */}
                            {p.avisos?.map((aviso) => (
                                <Renglon key={aviso.codigo} lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                    <Rotulo className="ion-text-wrap">
                                        <p>{aviso.mensaje}</p>
                                        {/* `sin_bomba` trae las que MÁS cerca
                                            estuvieron y la regla que las tumbó
                                            (selector.py::diagnostico_sin_bomba):
                                            sin esto, "ninguna bomba" se leía como
                                            una falla y no como lo que es — el
                                            catálogo no tiene una bomba de ese
                                            tamaño. */}
                                        {aviso.candidatas?.length > 0 && (
                                            <Nota>
                                                Las que más cerca estuvieron:{' '}
                                                {aviso.candidatas.map((c) => `${c.marca ?? ''} ${c.modelo} (${c.motivo})`).join('; ')}.
                                            </Nota>
                                        )}
                                    </Rotulo>
                                </Renglon>
                            ))}
                            <Renglon lines="none">
                                <IonIcon slot="start" icon={gridOutline} color="primary" />
                                {/* Aquí decía "N paneles". Ese número depende de
                                    cuál se compre: con módulos de 550 W hacen
                                    falta menos que con los de 250 W. Lo firme es
                                    la altura y el agua que la bomba tiene que
                                    mover; cuántas piezas son va en la columna de
                                    cada panel, más abajo. */}
                                <Rotulo className="ion-text-wrap">
                                    Lo que la bomba tiene que dar
                                    <Nota>
                                        {' '}Con estos números puedes comprobar si
                                        una bomba sirve, aunque no esté en la lista
                                    </Nota>
                                </Rotulo>
                                <Nota slot="end" className="ion-text-end">
                                    {p.requisitos?.carga_min_m != null
                                        ? `${p.requisitos.carga_min_m} m de altura`
                                        : 'Sin dato'}
                                    <br />
                                    {p.requisitos?.caudal_min_m3h != null
                                        ? `${p.requisitos.caudal_min_m3h} m³/h de agua`
                                        : ''}
                                </Nota>
                            </Renglon>
                            </>
                            )}
                        </Seccion>
                        </Filtrado>

                        {p && (
                            <Seccion>
                                {/* Un <details> nativo en vez de IonAccordion:
                                    teclado, lector de pantalla y "buscar en la
                                    página" gratis, y se dibuja con el kit. */}
                                <details className="plegable">
                                    <summary className="renglon plegable__cabecera">
                                        <span className="renglon__inicio">
                                            <IonIcon icon={documentTextOutline} color="primary" />
                                        </span>
                                        <span className="renglon__cuerpo">
                                            <Rotulo>{tieneVariasZonas ? `Cómo se calculó la Zona ${zonaVista}` : 'Cómo se calculó'}</Rotulo>
                                        </span>
                                        <IonIcon className="plegable__flecha" icon={chevronDown} aria-hidden="true" />
                                    </summary>
                                    {/* La memoria de ESTA zona y ESTE escenario:
                                        viene con el detalle, así que cuadra con
                                        su bomba y no con una suma. */}
                                    <MemoriaCalculo memoria={p.memoria} disponible={Boolean(p.memoria)} />
                                </details>
                            </Seccion>
                        )}

                        {/* CUÁNDO REGAR, de TODA la parcela: el sol se
                            comparte y cada zona trae su tarjeta con su bomba,
                            sus turnos y su lluvia. Plegado al abrir (pedido:
                            "los horarios, que salgan colapsados"), con su
                            propio título y no dentro de la zona, donde nadie
                            lo veía. Se monta al abrirlo por primera vez: sin
                            eso pedía su horario y dibujaba sus gráficas para
                            nadie. */}
                        <Seccion>
                            <details className="plegable"
                                     onToggle={(e) => { if (e.currentTarget.open) setHorarioVisto(true); }}>
                                <summary className="renglon plegable__cabecera">
                                    <span className="renglon__inicio">
                                        <IonIcon icon={sunnyOutline} color="primary" />
                                    </span>
                                    <span className="renglon__cuerpo">
                                        <Rotulo>Cuándo regar</Rotulo>
                                    </span>
                                    <IonIcon className="plegable__flecha" icon={chevronDown} aria-hidden="true" />
                                </summary>
                                {horarioVisto && (
                                    <HorarioRiego resumen={calculo.resumen} escenario={escenarioVisto || 'neutro'}
                                                  mesCritico={p?.mesCritico ?? null} zonaVista={zonaVista} />
                                )}
                            </details>
                        </Seccion>
                        {tieneVariasZonas && (
                            <CompraPorZonas
                                compra={calculo.resumen.compra?.[escenarioVisto || 'neutro']
                                    ?? calculo.resumen.compra?.neutro}
                                escenarioEtiqueta={ETIQUETA_ESCENARIO[escenarioVisto || 'neutro']}
                            />
                        )}
                        </>
                    ) : (
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>Propuesta de dimensionamiento</Rotulo>
                            </SeccionTitulo>
                            <Renglon lines="full">
                                <IonIcon slot="start" icon={sunnyOutline} color="medium" />
                                <Rotulo className="ion-text-wrap">
                                    Falta dimensionar
                                    <Nota> Ya tienes el terreno; falta calcular el sistema de riego.</Nota>
                                </Rotulo>
                            </Renglon>
                            {/* El botón vive en el pie, junto a "Guardar" —
                                dos columnas, ver el pie más abajo. Aquí ya
                                no hace falta un segundo disparador para la
                                misma acción. */}
                            {sinCupo && (
                                <Renglon lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <Rotulo className="ion-text-wrap">
                                        <p>
                                            Llegaste a las {cupo.limite} parcelas
                                            dimensionadas del piloto.
                                        </p>
                                        <Nota>
                                            Elimina el dimensionamiento de otra para
                                            hacer sitio. El trazo de tus parcelas no
                                            se toca.
                                        </Nota>
                                    </Rotulo>
                                </Renglon>
                            )}
                            {!puedeDimensionar(parcela) && (
                                <Renglon lines="none">
                                    <IonIcon slot="start" icon={alertCircleOutline} color="medium" />
                                    <Nota className="ion-text-wrap">
                                        Falta superficie o ubicación para poder calcular.
                                    </Nota>
                                </Renglon>
                            )}
                        </Seccion>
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
                        <Seccion>
                            <Renglon lines="none">
                                <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                <Rotulo className="ion-text-wrap">
                                    <h3>Conviene volver a calcular</h3>
                                    <Nota>
                                        Estas cifras se guardaron con una versión anterior
                                        del cálculo. Recalcular trae, por cada zona, cuántos
                                        goteros o aspersores lleva y a qué distancia, el aviso
                                        si el pozo queda lejos del cultivo, y un horario de
                                        riego con la hora de cada turno y qué hacer si llovió.
                                    </Nota>
                                </Rotulo>
                            </Renglon>
                        </Seccion>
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
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>Con qué se va a calcular</Rotulo>
                            </SeccionTitulo>
                            {cargandoClimaParcela && !climaParcela ? (
                                <Renglon lines="none">
                                    <LatticeLoader soloGlifo slot="start" cellSize={4} />
                                    <Nota>Consultando el clima de tu parcela…</Nota>
                                </Renglon>
                            ) : (
                                <>
                                    <RejillaKpi>
                                            <KpiCard
                                                icon={sunnyOutline} color="warning" label="HSP"
                                                valor={climaParcela?.hsp} unit="h/día"
                                                sinDato="Sin datos de irradiación aquí"
                                            />
                                            <KpiCard
                                                icon={waterOutline} color="primary" label="ET0"
                                                valor={climaParcela?.et0_mm_dia} unit="mm/día"
                                                sinDato="Sin datos de evapotranspiración aquí"
                                            />
                                            <KpiCard
                                                icon={rainyOutline} color="primary" label="Precipitación"
                                                valor={climaParcela?.precipitacion_mm} unit="mm/mes"
                                                sinDato="Sin datos de lluvia aquí"
                                            />
                                            <KpiCard
                                                icon={layersOutline} color="medium" label="Nivel freático"
                                                valor={climaParcela?.nivel_freatico_m} unit="m"
                                                sinDato="Sin pozos con medición cerca"
                                            />
                                        </RejillaKpi>
                                    {/* Lo que contestó al trazar, a la vista: "no dice
                                        mira, seleccionaste esto" (reportado). */}
                                    {metodosEnUso.has('goteo') && (
                                        <Renglon lines="none">
                                            <IonIcon slot="start" icon={waterOutline} color="primary" />
                                            <Rotulo className="ion-text-wrap">
                                                <Nota>
                                                    Goteo: {textoGoteros(parcela)} <QueEsEsto clave="separacion_goteros" />
                                                    {' '}{textoCintas(parcela)} <QueEsEsto clave="separacion_cintas" />
                                                </Nota>
                                            </Rotulo>
                                        </Renglon>
                                    )}
                                    <Renglon lines="none">
                                        <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                                        <Rotulo className="ion-text-wrap">
                                            <Nota>
                                                Estimado para las coordenadas de tu parcela,
                                                interpolando las estaciones y los pozos de CONAGUA
                                                más cercanos. No es una medición en tu terreno.
                                            </Nota>
                                        </Rotulo>
                                    </Renglon>
                                </>
                            )}
                        </Seccion>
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
                        <Seccion id="antes-de-calcular">
                            <SeccionTitulo>
                                <Rotulo>Antes de calcular</Rotulo>
                            </SeccionTitulo>
                            {faltantes.map((f, i) => (
                                <Renglon
                                    key={f.clave}
                                    lines={i === faltantes.length - 1 && !onEditar ? 'none' : 'full'}
                                >
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <Rotulo className="ion-text-wrap">
                                        <h3>{f.que}</h3>
                                        <p>{f.donde}</p>
                                        <Nota>{f.porque}</Nota>
                                        {ANCLA_DE[f.clave] && (
                                            // Un ENLACE (subrayado, con flecha): como botón claro
                                            // se leía como texto suelto (reportado).
                                            <button type="button" className="enlace-ir" onClick={() => irAFaltante(f)}>
                                                Ir ahí
                                                <IonIcon icon={arrowForward} aria-hidden="true" />
                                            </button>
                                        )}
                                    </Rotulo>
                                </Renglon>
                            ))}
                            {onEditar && (
                                <Renglon lines="none">
                                    <Boton variante="secundario" bloque icono={createOutline} onClick={onEditar}>
                                        Editar la parcela
                                    </Boton>
                                </Renglon>
                            )}
                        </Seccion>
                    )}

                    {error && (
                        <Seccion>
                            <Renglon lines={faltantesSistema.length ? 'full' : 'none'}>
                                <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                                <Nota color="danger" className="ion-text-wrap">{error}</Nota>
                            </Renglon>
                            {faltantesSistema.map((f, i) => (
                                <Renglon key={f.clave} lines={i === faltantesSistema.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" aria-hidden="true" />
                                    <Rotulo className="ion-text-wrap">
                                        <h3>{f.que}</h3>
                                        {f.quien && <Nota>{f.quien}</Nota>}
                                    </Rotulo>
                                </Renglon>
                            ))}
                        </Seccion>
                    )}

                    {/* Los equipos que cumplen y sus tiendas, en su propia
                        hoja. El contenido es el mismo de siempre; lo que
                        cambia es que ahora se puede volver a él después de
                        calcular en vez de perderse al cerrar la propuesta. */}
                    <IonModal isOpen={verReferencias}
                              className="modal-referencias"
                              onDidDismiss={() => setVerReferencias(false)}>
                        <Cabecera
                            variante="hoja"
                            titulo="Equipos que cumplen"
                            fin={<Boton variante="claro" onClick={() => setVerReferencias(false)}>Listo</Boton>}
                        />
                        <IonContent>
                        {tieneVariasZonas ? (
                            <EquiposPorZonas
                                resumen={calculo.resumen}
                                escenario={escenarioVisto || 'neutro'}
                                abierto={verReferencias}
                            />
                        ) : (
                            <EquiposDeUnaZona p={p} tiendasDeReferencia={tiendasDeReferencia} />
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
                        <Seccion>
                            <SeccionTitulo>
                                <Rotulo>Cuánto hace falta de cada cosa</Rotulo>
                            </SeccionTitulo>
                            {/* Los tres "tubos" por separado, de un vistazo:
                                se compran aparte y se confundían (reportado:
                                "quiero los totales por separado"). */}
                            {(() => {
                                const m = (clave) => p.materiales.find((x) => x.clave === clave)?.metros;
                                const n = (v) => Math.round(v).toLocaleString('es-MX');
                                const partes = [
                                    m('conduccion') && <><strong>{n(m('conduccion'))} m de tubería</strong> (del pozo a la orilla)</>,
                                    m('laterales') && <><strong>{n(m('laterales'))} m de manguera</strong> (entre los mecates)</>,
                                    m('goteo') && <><strong>{n(m('goteo'))} m de cinta</strong> (con los goteros)</>,
                                ].filter(Boolean);
                                if (partes.length < 2) return null;
                                return (
                                    <Renglon lines="full">
                                        <Rotulo className="ion-text-wrap">
                                            <Nota>
                                                En total:{' '}
                                                {partes.map((x, i) => (
                                                    <span key={i}>{i ? (i === partes.length - 1 ? ' y ' : ', ') : ''}{x}</span>
                                                ))}. Cada uno se compra aparte.
                                            </Nota>
                                        </Rotulo>
                                    </Renglon>
                                );
                            })()}
                            {p.materiales.map((m, i) => (
                                <Renglon key={m.clave}
                                         lines={i === p.materiales.length - 1 ? 'none' : 'full'}>
                                    <Rotulo className="ion-text-wrap">
                                        <h3>{m.que}</h3>
                                        {/* El PORQUÉ junto a la cifra. Un número
                                            solo no se puede comprobar contra el
                                            terreno; con su regla al lado, sí. */}
                                        <Nota>{m.porque}</Nota>
                                    </Rotulo>
                                    <Nota slot="end" className="mono">{m.cuanto}</Nota>
                                </Renglon>
                            ))}
                        </Seccion>
                    )}

                    {/* Los equipos que se enseñan salen de OTRO escenario:
                        el proyecto se guardó antes de que se conservara el
                        propio. Son equipos verdaderos, con otros supuestos,
                        y decirlo es la diferencia entre una lectura honesta
                        y una que se hace pasar por la que se pidió. */}
                    {p?.detalleEsDeOtroEscenario && (
                        <Renglon lines="full">
                            <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                            <Rotulo className="ion-text-wrap">
                                <Nota>
                                    Los equipos y materiales de abajo se
                                    calcularon con los supuestos
                                    {' '}<strong>
                                        {ETIQUETA_ESCENARIO[p.escenarioDelDetalle]
                                            ?? p.escenarioDelDetalle}
                                    </strong>, no con los de esta propuesta.
                                    Vuelve a dimensionar para tenerlos con los suyos.
                                </Nota>
                            </Rotulo>
                        </Renglon>
                    )}
                    {/* ── Lo que cumple, TODO, sin señalar ninguno ────────
                        Antes esta lista marcaba uno con palomita verde y decía
                        "la propuesta usa el más barato que cumple". Desde una
                        plataforma pública eso es señalar la mercancía de un
                        particular. Ahora van todos iguales, en orden
                        alfabético, y el costo sale de la mediana de todos. Ver
                        backend/app/calculos/selector.py. */}
                    {/* La lista de equipos que cumplen VIVÍA AQUÍ, en medio
                        de la pantalla: 83 líneas de productos con precios,
                        que además repetían al pie de cada categoría la misma
                        mediana que ya salía en "Resumen del costo". Se movió
                        al modal que abre el botón de abajo, junto a las
                        tiendas de cada equipo — que es donde su título
                        siempre dijo que estaba. */}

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
                    {/* La puerta al detalle de equipos. Dependía de que
                        hubiera TIENDAS (`tiendasDeReferencia`), así que una
                        propuesta con equipos y sin precios de tienda se
                        quedaba sin ninguna forma de abrirlo. Basta con que
                        haya equipos que cumplan. */}
                    {/* `calculo.zonas.length > 0`: sin cálculo en pantalla
                        esta fila decía "de cada una de las 0 zonas" —visto
                        en el detalle de una parcela cuya propuesta acababa
                        de dejar de valer— y ofrecía abrir un modal de
                        equipos que ya no tiene de dónde sacarlos. Los
                        equipos son del CÁLCULO, así que la puerta solo
                        existe cuando hay uno. */}
                    {(hayEquiposQueCumplen || tiendasDeReferencia.length > 0)
                        && calculo.zonas.length > 0 && (
                        <Seccion>
                            <Renglon button detail lines="none"
                                     onClick={() => setVerReferencias(true)}>
                                <IonIcon slot="start" icon={documentTextOutline} color="primary" />
                                <Rotulo className="ion-text-wrap">
                                    {tieneVariasZonas ? 'Ver los equipos que cumplen, zona por zona' : 'Ver los equipos que cumplen'}
                                    <Nota>
                                        {tieneVariasZonas
                                            ? ` Lo que pide la bomba y los paneles de cada una de las ${calculo.zonas.length} zonas, con la tienda y el precio de donde salió cada cifra`
                                            : ` ${tiendasDeReferencia.length} equipos, con la tienda y el precio de donde salió cada cifra`}
                                    </Nota>
                                </Rotulo>
                            </Renglon>
                        </Seccion>
                    )}

                    {/* Inversión + mantenimiento estimado por clima. Sin propuesta
                        ni dato de mantenimiento no hay nada que poner aquí — una
                        IonList vacía no debe montarse. */}
                    {/* ── El desglose rápido, solo MIENTRAS se trabaja ───
                        Esta lista y el modal de equipos enseñaban el mismo
                        costo por categoría — la mediana salía dos veces. La
                        decisión: se queda mientras hay un cálculo en
                        pantalla sin guardar (ahí sirve para decidir de un
                        vistazo) y se RETIRA en cuanto la propuesta está
                        guardada, dejando el botón que abre el modal. Pedido
                        tal cual: "esa sección se quita y se deja el botón
                        que abre el modal, y mejorar el modal para
                        seccionarlo mejor". */}
                    {/* Lo que el presupuesto no cotiza, junto a las cifras
                        y a la vista: guardada o no, toda propuesta lo lleva. */}
                    {p && <NoIncluye />}
                    {((p && !hayPropuestaGuardadaYVigente) || parcela.mantenimientoDias != null) && (
                    <Seccion>
                        {p && !hayPropuestaGuardadaYVigente && (
                            <ResumenCosto
                                p={p}
                                resumen={calculo.resumen}
                                zonaVista={tieneVariasZonas ? zonaVista : null}
                                escenario={escenarioVisto || 'neutro'}
                            />
                        )}
                        {/* `mantenimientoDias` no lo calcula el backend todavía (no
                            hay endpoint para eso) — se oculta en vez de enseñar
                            "cada undefined días" para una parcela real. */}
                        {parcela.mantenimientoDias != null && (
                            <Renglon lines="none">
                                <IonIcon slot="start" icon={buildOutline} color="medium" />
                                <Rotulo className="ion-text-wrap">
                                    Limpieza de paneles sugerida
                                    <Nota> (estimada por clima)</Nota>
                                </Rotulo>
                                <Nota slot="end">cada {parcela.mantenimientoDias} días</Nota>
                            </Renglon>
                        )}
                    </Seccion>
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
            {/* `hayPropuestaGuardada` en la condición: el pie entero
                desaparecía cuando no había nada pendiente — que es
                justamente el estado en el que uno quiere su PDF. Pedido
                explícito: "ese botón debe quedarse ahí, si abro el modal
                debe salir la opción de claramente generar PDF sin tener que
                estar moviéndome a otras secciones". */}
            {/* `calculo.listo`: hasta saber si hay cálculo, sin pie. Salía
                "Guardar los ajustes / Calcular" y un segundo después "Guardar
                la propuesta" (medido abriendo desde el mapa grande). */}
            {calculo.listo && (hayCambiosPendientes || hayQueCalcular
              || (hayPrecalculo && !guardado) || hayPropuestaGuardada) && (
                <IonFooter className="modal-parcela__pie">
                    {isOpen && (
                        <AyudaPaso {...ayudaDetalle} consejo={consejoDetalle} />
                    )}
                    <IonToolbar>
                        {/* Guardar y Calcular, las DOS columnas, siempre las
                            dos a la vista — no un botón que se sustituye por
                            otro. Se pidió así explícito: se ve el paso que
                            falta y el que ya no hace falta, en vez de tener
                            que adivinar por qué el botón de antes desapareció.

                            Una rejilla de verdad (`.modal-parcela__acciones`,
                            MecateDetalleModal.css): en fila completa en
                            pantallas angostas —donde dos columnas quedarían
                            apretadas—, en dos columnas desde 768px. Antes dos
                            botones "100%" sin contenedor se apilaban solos
                            (reportado con captura).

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
                            <div className="modal-parcela__acciones">
                                <Boton
                                    bloque
                                    variante="secundario"
                                    icono={saveOutline}
                                    cargando={guardandoTodo}
                                    disabled={!hayCambiosPendientes}
                                    onClick={guardarTodo}
                                >
                                    
                                    {guardandoTodo ? 'Guardando…' : 'Guardar los ajustes'}
                                </Boton>
                                <Boton
                                    bloque
                                    destacado
                                    icono={calculatorOutline}
                                    cargando={calculando}
                                    disabled={!puedeDimensionar(parcela)
                                        || sinCupo || hayCambiosPendientes || !hayQueCalcular
                                        || faltantes.length > 0}
                                    onClick={calcular}
                                >
                                    {calculando ? 'Calculando…' : 'Calcular'}
                                </Boton>
                                {/* POR QUÉ no se puede calcular, junto al botón
                                    apagado. El aviso de cupo vivía arriba del
                                    todo en el cuerpo y el botón se apagaba sin
                                    decir nada (reportado: "no dice qué hace
                                    falta, solo está disabled"). Uno solo, el
                                    primero que bloquea, en el orden en que hay
                                    que resolverlos. */}
                                {!calculando && motivoSinCalcular && (
                                    <p className="modal-parcela__motivo" role="status">
                                        <IonIcon icon={alertCircleOutline} aria-hidden="true" />
                                        <span>{motivoSinCalcular}</span>
                                    </p>
                                )}
                            </div>
                        )}
                        {!hayCambiosPendientes && (hayPrecalculo || guardado) && (
                            <>
                                {/* Guardar SOLO cuando hay un cálculo sin guardar (o
                                    se acaba de guardar, para decirlo). Con la
                                    propuesta guardada y vigente no queda nada que
                                    guardar, y el botón activo que no hacía nada
                                    confundía. Las opciones del documento se
                                    preguntan al pedirlo (ver `generarPdf`). */}
                                <Boton
                                    bloque
                                    destacado={!guardado}
                                    className={guardado ? 'boton--hecho' : ''}
                                    icono={guardado ? checkmarkCircle : saveOutline}
                                    cargando={guardando}
                                    disabled={guardado}
                                    onClick={esInvitado ? generarComoInvitado : guardar}
                                >
                                    {guardando ? (esInvitado ? 'Generando…' : 'Guardando…')
                                        : (guardado
                                            ? (esInvitado ? 'Documento listo' : 'Propuesta guardada')
                                            : (esInvitado
                                                ? 'Generar mi documento'
                                                : 'Guardar la propuesta'))}
                                </Boton>
                            </>
                        )}

                        {/* Rehacer el cálculo, como acción secundaria: la simulación no
                            escribe nada, así que siempre se puede repetir. Va al
                            final de la fila del documento (abajo), no en una fila
                            propia: en el teléfono el pie se comía un tercio de la
                            pantalla (reportado con captura). */}
                        {esInvitado && puedeRecalcular && botonRecalcular}

                        {/* ── El documento, SIEMPRE aquí ──────────────────
                            Fuera de las dos ramas de arriba a propósito: es
                            la acción que uno viene a hacer con una propuesta
                            ya hecha, y antes no existía como botón — iba
                            pegada a "Guardar" y la regeneración suelta vivía
                            en otra pantalla. Pedido explícito: "si abro el
                            modal debe salir la opción de claramente generar
                            PDF sin tener que estar moviéndome a otras
                            secciones".

                            Desactivado sin propuesta guardada, DICIENDO por
                            qué: el documento se arma de lo guardado, no de
                            la simulación que hay en pantalla. */}
                    </IonToolbar>
                    {/* FUERA del IonToolbar: su contenedor interno (shadow,
                        `.toolbar-container`) recorta lo que sobresale, y la
                        honda se estira y lanza fuera de su caja — al
                        arrastrarla, la goma y el aro quedaban cortados contra
                        el borde del pie (reportado varias veces). */}
                        {!esInvitado && (
                            <div className="modal-parcela__documento">
                                {/* VIGENTE, no solo "guardada". Estaba a
                                    `hayPropuestaGuardada`, o sea "existe una
                                    fila de proyecto": con la propuesta
                                    obsoleta las cifras ya no se enseñan en
                                    pantalla (ver `useCalculoParcela`) pero
                                    seguía pudiéndose emitir un PDF con
                                    ellas — y un PDF sale de la app, se
                                    imprime y se lleva al banco. Esconder el
                                    número y dejar imprimirlo es peor que no
                                    esconderlo. */}
                                {/* SlingButton (bits/): se toca y sale, o se
                                    tira hacia atrás y se suelta — "mandar a
                                    hacer" algo que tarda en el servidor. */}
                                <SlingButton
                                    size={40}
                                    onSend={generarPdf}
                                    disabled={!hayPropuestaGuardadaYVigente || pidiendoPdf}
                                    ariaLabel="Generar el documento"
                                >
                                    {pidiendoPdf
                                        ? <LatticeLoader soloGlifo cellSize={4} color="var(--ion-color-primary-contrast)" label="Pidiendo el documento" />
                                        : <IonIcon icon={documentTextOutline} style={{ fontSize: 20 }} />}
                                </SlingButton>
                                <div className="modal-parcela__documento-texto" title={notaDocumento}>
                                    <strong>{pidiendoPdf ? 'Pidiendo el documento…' : 'Generar el documento'}</strong>
                                    <Nota>{notaDocumento}</Nota>
                                </div>
                                {puedeRecalcular && botonRecalcular}
                            </div>
                        )}

                </IonFooter>
            )}
            {/* La guía de esta pantalla, encima de todo (driver.js). */}
            {isOpen && guiaDetalle != null && idGuia && (
                <GuiaDetalle parcelaId={idGuia} pasoInicial={guiaDetalle} onTerminar={() => setGuiaDetalle(null)} />
            )}
        </IonModal>
    );
};

export default MecateDetalleModal;
