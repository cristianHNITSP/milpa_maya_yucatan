import { useMemo, useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { IonIcon } from '@ionic/react';
import { Hueso } from './LoadingSkeletons';
import {
    removeCircleOutline, closeOutline, informationCircleOutline, checkmarkCircleOutline,
    cubeOutline, imageOutline, gridOutline,
    waterOutline, sunnyOutline, swapVerticalOutline, swapHorizontalOutline, appsOutline,
    arrowUndoOutline, arrowRedoOutline, compassOutline, syncOutline, shuffleOutline,
    lockClosedOutline, lockOpenOutline, expandOutline, contractOutline, helpCircleOutline,
    closeCircleOutline, colorFillOutline, brushOutline, ellipsisHorizontal, bulbOutline,
} from 'ionicons/icons';
import maplibregl from 'maplibre-gl';
import { BASE_LAYERS } from './mapBaseLayers';
import { ciudad3DEstaCaida, onCapaCaida } from '../utils/avisoCapaCaida';
import { avisoInfo } from '../utils/avisos';
import { useMantenerPresionado, tragarClicAlSoltar } from '../hooks/useMantenerPresionado';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useMenuAcciones } from '../hooks/useMenuAcciones';
import { HojaPaso } from './HojaPaso';
import PistaFlotante from './PistaFlotante';
import {
    celdasMecate, claveDeCelda, segmentosRejilla, microceldasBorde, hojasVisibles, subdividirCelda,
    PRESETS_PARTICION,
} from '../utils/rejillaMecates';
import {
    obtenerCultivos, onCambioCultivos, SIN_USAR, colorDeCultivo, contarSinUsar, gruposDeCultivo,
    cultivoPorNombre,
} from '../utils/cultivos';
import { obtenerCatalogos, onCambioCatalogos } from '../utils/catalogos';
import {
    areaPoligonoM2, MECATE_M2, distanciaM, textoMecates, centroDe, metrosPorGradoLat, metrosPorGradoLng, anguloDominante,
    rangoZoomAsistente, textoArea,
} from '../utils/mecates';
import { pointInRing } from '../utils/geo';
import { reajustarMapa } from '../utils/mapaVivo';
import './PintorMecates.css';
import IconoCultivo from './IconoCultivo';
import Pastilla from './bits/Pastilla';
import LatticeLoader from './bits/LatticeLoader';

// Icono por preset — un glifo que sugiere el EJE del corte (o el resultado,
// para cuadrantes/16), no la cantidad exacta de partes: la etiqueta del
// action sheet ya dice "en 4" o "a la mitad".
const ICONO_PRESET = {
    cuadrantes: gridOutline,
    mitadH: swapVerticalOutline,
    mitadV: swapHorizontalOutline,
    franjasH: swapVerticalOutline,
    franjasV: swapHorizontalOutline,
    dieciseisavos: appsOutline,
};

// Profundidad máxima de clave hasta la que "Expandir" sigue ofreciéndose a
// mano — el mismo límite ("fractal, pero hasta un límite") que usa el
// relleno automático del borde (PROFUNDIDAD_MAX_BORDE en rejillaMecates.js),
// aquí contado en ":" de la clave: "12,7" = 0, "12,7:2" = 1, "12,7:2:0" = 2
// (tope, ya no se ofrece expandir de nuevo).
const PROFUNDIDAD_MAX_EXPANDIR = 2;

// La paleta es SOLO cultivos + "sin usar" — "Mover" ya no vive aquí ni en
// ningún otro lado: dejó de ser un chip Y dejó de ser un botón (ver el
// gesto de presión sostenida más abajo). Antes competía en la misma fila que
// los colores de cultivo y se perdía entre ellos, sin ninguna razón visual
// para distinguirlo como una ACCIÓN de modo y no una opción de pintado más
// (reportado con captura: "el chip de mover... se pierden mucho, el mover
// creo que sacarlo de ahí").
//
// ANTES `CULTIVOS` era un array fijo, así que esto podía calcularse una
// sola vez a nivel de módulo. Ahora el catálogo llega del backend
// (utils/catalogos.js) — calcularlo aquí arriba lo habría congelado VACÍO
// (la petición todavía no resuelve en el primer render de la app), así que
// se arma DENTRO del componente, reaccionando a `onCambioCultivos`.
const opcionSinUsar = { valor: SIN_USAR, etiqueta: 'Sin usar', icono: removeCircleOutline };

/**
 * Reparto de cultivos mecate a mecate, pintando sobre el mapa.
 *
 * ── Espejo real del mapa principal, no una segunda instancia ────────────────
 *
 * Antes montaba su PROPIO <MapView> (terreno, dosel, árboles 3D, edificios,
 * todo desde cero) cada vez que se abría este paso — mientras el mapa
 * PRINCIPAL seguía vivo debajo del modal (es un overlay, no un cambio de
 * ruta). Dos motores de mapa a la vez: reportado explícito como "mega
 * lento". Ahora este componente ya NO crea ningún mapa — recibe la
 * instancia VIVA del mapa principal por props (`mapa`, ya lista de
 * antemano) y le pide prestado su lienzo con un React Portal (ver
 * MapView.jsx::portalDestino y pages/MapPage.jsx, que es quien orquesta el
 * préstamo): `onPintorMontado(nodo)` avisa "aquí quiero el lienzo",
 * `onPintorDesmontado()` avisa "ya terminé, devuélvelo". Cero
 * terreno/dosel/árboles/edificios recalculados — es literalmente la misma
 * sesión de MapLibre que ya estaba corriendo.
 *
 * `celdasPintadas`/`rejilla`/`celdaResaltada`/`edificiosTenues` (lo que
 * antes eran props DIRECTAS al `<MapView>` propio) ahora se reportan hacia
 * arriba con `onCapasCambian` — como solo hay UN `<MapView>` real (el de
 * MapPage.jsx), es MapPage quien decide si se los pasa a la capa (mientras
 * este pintor está activo) o no (mapa normal).
 */

/**
 * Agrupa puntos [lng, lat] en bloques donde cada uno está a `umbralM`
 * metros o menos de ALGÚN otro del mismo grupo (componentes conexas por
 * cercanía) — flood-fill simple, no un clustering con forma propia:
 * aquí solo hace falta saber qué mecates están "pegados" entre sí, no
 * la geometría fina del bloque.
 *
 * Usado por `centrosPorCultivo` para que un cultivo pintado en dos
 * parches separados de la parcela saque DOS anclas, una por parche, en
 * vez de una sola en el punto medio de las dos (que puede no caer sobre
 * ninguna). O(n²) en el número de puntos del cultivo — de sobra para una
 * parcela real, y solo corre en el `useMemo` que ya depende de `celdas`.
 */
function agruparPorCercania(puntos, umbralM) {
    const visitado = new Array(puntos.length).fill(false);
    const grupos = [];
    for (let i = 0; i < puntos.length; i++) {
        if (visitado[i]) continue;
        const grupo = [];
        const pila = [i];
        visitado[i] = true;
        while (pila.length) {
            const j = pila.pop();
            grupo.push(puntos[j]);
            for (let k = 0; k < puntos.length; k++) {
                if (visitado[k]) continue;
                if (distanciaM([puntos[j].lng, puntos[j].lat], [puntos[k].lng, puntos[k].lat]) <= umbralM) {
                    visitado[k] = true;
                    pila.push(k);
                }
            }
        }
        grupos.push(grupo);
    }
    return grupos;
}

// Paneo táctil de MapLibre, pero solo con DOS dedos o más: con uno se pinta.
// El paneo de dos dedos se hacía a mano con `panBy`, y cada `panBy` DETIENE
// los gestos de MapLibre en curso: medido, el giro de dos dedos no giraba
// nada ("en pantalla completa no me deja mover ángulos"). Así MapLibre hace
// el gesto entero —desplazar, acercar, girar e inclinar— y un dedo sigue
// siendo el pincel. `_touchPan` es interno de MapLibre 5 (DragPanHandler);
// sin él, se queda como antes.
function panearConDosDedos(mapa, si) {
    const tp = mapa?.dragPan?._touchPan;
    if (!tp) return;
    if (si) {
        tp._shouldBePrevented = (toques) => toques < 2;
        tp.enable();
    } else {
        delete tp._shouldBePrevented;
        tp.disable();
    }
}

const PintorMecates = ({
    vertices, celdas, onCambio, expandidas, onCambioExpandidas,
    // Deshacer/rehacer: `onAntesDeCambiar` es el ÚNICO punto de entrada al
    // historial (ver NuevaParcelaModal.jsx) — se llama UNA vez justo antes
    // de cualquier mutación de celdas/expandidas, nunca después.
    onAntesDeCambiar, puedeDeshacer = false, puedeRehacer = false, onDeshacer, onRehacer,
    mapa, onPintorMontado, onPintorDesmontado,
    baseLayerActual, onCambiarBaseLayer, onCapasCambian,
    // Modo VER: el mapa se queda con el reparto a la vista pero deja de
    // pintar. Lo usa el paso del riego, donde el reparto ya está hecho y
    // el mapa sirve para ver sobre qué se decide, no para cambiarlo.
    soloLectura = false,
    // {cultivo_id: metodo_riego_id} y el de la parcela: para el distintivo
    // flotante de cada cultivo. `null` = no enseñar ninguno.
    riegoPorCultivo = null,
    metodoParcelaId = null,
    // Giro de la rejilla en radianes (rejilla_meta.angulo, puesto al
    // "Rotar el trazo" en MapPage.jsx) — 0 por defecto, retrocompatible
    // con toda parcela existente. Ver `fabricarConversion` en
    // utils/rejillaMecates.js: la clave de cada celda sigue significando
    // lo mismo de siempre, es puramente geométrico.
    angulo = 0,
    // Sube un ángulo nuevo cuando se ajusta la rejilla AQUÍ (ver más abajo,
    // "Ajustar rejilla" de este paso) — quien llama (NuevaParcelaModal.jsx)
    // lo guarda en el mismo estado que ya alimenta `angulo` arriba, así que
    // no hace falta ida y vuelta al backend: viaja igual que el resto del
    // reparto, hasta que se completa el modal y se guarda todo junto.
    onCambiarAngulo,
    // Pantalla completa: la decide el modal (estándar en táctil, opcional en
    // escritorio). `onAlternarCompleta` null = no hay botón (táctil).
    completa = false,
    onAlternarCompleta = null,
    // Paso del riego (solo lectura): mantener presionado un cultivo elige su
    // método, o el mismo para todos.
    onRiegoCultivo = null,
    onRiegoTodos = null,
    // Lo que el paso añade al botón "Más opciones" (táctil).
    masOpciones = null,
    // Avisa si la rejilla se está ajustando: el asistente no deja continuar
    // a medias (lo pintado fuera de la rejilla nueva se limpia al terminar).
    onAjustandoRejilla = null,
    // Recomendación del asistente cuando el usuario lleva rato sin avanzar:
    // sustituye a la pista del paso.
    recomendacion = null,
    // Separación de los goteros (una sola para la parcela): `{ opciones,
    // valor, onCambio }`. Se pregunta en el mismo menú al elegir goteo.
    goteros = null,
}) => {
    // En táctil (teléfono y tableta) las acciones viven en MANTENER
    // PRESIONADO —el mecate, la tierra, un cultivo— y no en botones fijos
    // sobre el mapa. Pedido: "casi nada de menús… volverlo nativo".
    const { isTouch } = useBreakpoint();
    const menu = useMenuAcciones();
    // Armado/desarmado independiente del pincel: mientras está activo, un
    // arrastre gira SOLO el ángulo de la rejilla (ver el efecto de gesto
    // más abajo) — el pincel se desarma mientras dura, mismo criterio que
    // ya separa "pintar" de "mover la cámara" en este mismo componente.
    const [ajustandoRejilla, setAjustandoRejilla] = useState(false);
    // Al pasar al paso del riego (solo lectura) el ajuste de la rejilla se
    // termina: se quedaba puesto y el riego enseñaba la rejilla girando
    // (reportado: "le di a continuar pero se quedó con la opción para mover
    // la rejilla").
    useEffect(() => {
        if (soloLectura) Promise.resolve().then(() => setAjustandoRejilla(false));
    }, [soloLectura]);
    useEffect(() => {
        onAjustandoRejilla?.(ajustandoRejilla);
        return () => onAjustandoRejilla?.(false);
    }, [ajustandoRejilla, onAjustandoRejilla]);
    // Mientras se ajusta la rejilla no se pinta: arrastrar gira la rejilla.
    // Si se intenta elegir un cultivo, se señala la ✓ que lo termina
    // (`resaltarConfirmar`, ver su JSX) — sin aviso flotante: tapaba esa
    // misma ✓ y salía en cada arrastre (reportado).
    const [resaltarConfirmar, setResaltarConfirmar] = useState(false);
    // Arranca SIN cultivo elegido. Preseleccionar maíz hacía que el primer
    // roce sobre el mapa pintara algo que nadie había pedido, y además quitaba
    // el estado "solo mirar" —que es donde se inspeccionan medidas y se parten
    // mecates— nada más entrar. Que no haya pincel es el estado neutro correcto
    // para empezar; el rótulo de la paleta ya dice qué hacer.
    const [pincel, setPincel] = useState(null);
    // Guía del paso (avisos, recuentos, notas) en pantalla completa: flota
    // sobre el mapa al tocar su botón, en vez de ocupar sitio siempre.
    const [guiaAbierta, setGuiaAbierta] = useState(false);
    // Al entrar o salir de pantalla completa (y al montar ya en ella, que es
    // lo normal en táctil), la parcela se reencuadra al hueco que dejan la
    // cabecera, el pie y la paleta flotantes. Con el zoom del recuadro chico
    // se veía diminuta; sin contar la cabecera quedaba debajo de ella.
    const primeraVezCompletaRef = useRef(true);
    useEffect(() => {
        const primera = primeraVezCompletaRef.current;
        primeraVezCompletaRef.current = false;
        if (primera && !completa) return undefined;
        if (!mapa || !Array.isArray(vertices) || vertices.length < 3) return undefined;
        const t = setTimeout(() => {
            reajustarMapa(mapa);
            const css = getComputedStyle(mapa.getContainer());
            const arriba = parseFloat(css.getPropertyValue('--alto-cabecera')) || 0;
            const abajo = parseFloat(css.getPropertyValue('--alto-pie')) || 0;
            const lngs = vertices.map((v) => v[0]);
            const lats = vertices.map((v) => v[1]);
            mapa.fitBounds(
                [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                completa
                    ? { padding: { top: arriba + 56, bottom: abajo + 120, left: 24, right: 24 }, duration: 350 }
                    : { padding: 36, duration: 350 },
            );
        }, 160);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [completa]);
    // En modo VER no hay pincel posible, se elija lo que se elija.
    const pincelActivo = soloLectura ? null : pincel;
    // Catálogo de cultivos (utils/catalogos.js) — puede llegar DESPUÉS de
    // que este componente ya esté montado (la petición se dispara al
    // arrancar la app, en AuthContext.jsx, no aquí), así que la paleta
    // tiene que reaccionar a `onCambioCultivos` en vez de leer un array
    // fijo. `cargandoCultivos` maneja el skeleton de la fila de chips
    // mientras tanto.
    // El catálogo de métodos, para poner nombre e icono al distintivo
    // flotante. En ESTADO: estaba en un ref leído durante el render, y si el
    // catálogo llegaba después de montar, las insignias seguían sin método
    // hasta que otra cosa volviera a pintar el componente.
    const [metodosRiego, setMetodosRiego] = useState(() => obtenerCatalogos().metodosRiego);
    useEffect(() => onCambioCatalogos((cat) => setMetodosRiego(cat.metodosRiego)), []);
    const [cultivos, setCultivos] = useState(obtenerCultivos);
    const [cargandoCultivos, setCargandoCultivos] = useState(() => obtenerCultivos().length === 0);
    useEffect(() => onCambioCultivos((c, cargando) => {
        setCultivos(c);
        setCargandoCultivos(cargando);
    }), []);
    const opciones = useMemo(() => [
        ...cultivos.map((c) => ({ valor: c.nombre, etiqueta: c.nombre, color: c.color })),
        opcionSinUsar,
    ], [cultivos]);
    // Última celda que el pincel tocó — el botón "Expandir" (ver más abajo)
    // opera sobre ESTA, no sobre una selección aparte: no hacía falta
    // inventar un gesto nuevo de "seleccionar" cuando pintar ya dice cuál es
    // la celda en la que el usuario está trabajando ahora mismo.
    const [ultimaCelda, setUltimaCelda] = useState(null);
    // Tapa el mapa hasta que las teselas terminan de llegar — ver el efecto
    // de "configurar la cámara" más abajo (antes `alListo`). Con un techo de
    // tiempo: 'idle' puede tardar mucho o no llegar por los protocolos
    // propios (dosel, relieve híbrido); mejor destapar tarde que dejarlo
    // tapado para siempre (el mismo error que ya se corrigió en
    // AppHeader.jsx). En la práctica, al ser el MISMO mapa que el usuario
    // ya tenía a la vista, esto casi siempre se destapa de inmediato.
    const [cargando, setCargando] = useState(true);
    // A pantalla completa el mapa no se enseña hasta el PRIMER encuadre: al
    // editar llegaba con la cámara del mapa grande (la costa) y saltaba a la
    // parcela un momento después (medido: ~1.4 s en la costa). Aparece ya
    // encuadrado, con un fundido corto (PintorMecates.css). Si ya la estaba
    // mirando (al dar de alta, el mapa enseña el trazo recién hecho), se
    // enseña de una: ocultarlo ahí era un cuadro de fondo vacío de más.
    const [encuadrado, setEncuadrado] = useState(() => {
        if (!mapa?.style || !Array.isArray(vertices) || vertices.length < 3) return false;
        const b = mapa.getBounds();
        return vertices.every(([lng, lat]) => b.contains([lng, lat]));
    });
    const contenedorRef = useRef(null);
    // El pincel y el reparto se leen desde los manejadores de puntero, que se
    // registran una sola vez. Con el valor capturado del render se quedarían con
    // el cultivo que estaba elegido al montar.
    //
    // Se asignan en un efecto y no en el cuerpo del render: escribir un ref
    // durante el render rompe las garantías de React (y lo marca el linter).
    // Mismo patrón que TabPill.jsx.
    // El ACTIVO, no el elegido: los manejadores de puntero leen de aquí,
    // y en modo VER tienen que ver `null` aunque haya un chip marcado.
    const pincelRef = useRef(pincelActivo);
    // Para el menú de "mantener presionado" (se abre desde los manejadores
    // de puntero, que no se rehacen en cada render).
    const soloLecturaRef = useRef(soloLectura);
    const menuDeCeldaRef = useRef(null);
    const menuRiegoRef = useRef(null);
    const menuDelMapaRef = useRef(null);
    // Bloquea la cámara MIENTRAS se pinta — pedido explícito: "quiero pintar
    // seguido varios mecates y la cámara se mueve". El porqué del gesto que
    // esto apaga está en `alBajar`/`alMover` más abajo: con un pincel armado,
    // sostener el dedo quieto ~280 ms y LUEGO arrastrar significa "mover la
    // cámara sin soltar la herramienta" — a propósito, para poder reencuadrar
    // sin perder el cultivo elegido. En una pantalla real, ese umbral se
    // cruza sin querer con solo dudar un instante antes de arrastrar, y la
    // pincelada entera se convertía en un paneo. Con la cámara bloqueada, ese
    // escape queda apagado y CUALQUIER arrastre con pincel armado pinta,
    // siempre — para reencuadrar hay que desbloquear, o usar pellizco/giro de
    // dos dedos, que nunca dependieron de esto.
    const [camaraBloqueada, setCamaraBloqueada] = useState(false);
    const camaraBloqueadaRef = useRef(camaraBloqueada);
    useEffect(() => { camaraBloqueadaRef.current = camaraBloqueada; }, [camaraBloqueada]);
    const celdasRef = useRef(celdas);
    const onCambioRef = useRef(onCambio);
    const onAntesDeCambiarRef = useRef(onAntesDeCambiar);
    // Mecate FIJADO por un toque: se queda señalado aunque el puntero se vaya.
    // Sin esto, alejar el ratón borraba la selección y con ella el botón
    // "Partir", así que no había forma de llegar a pulsarlo.
    // En ESTADO y no solo en ref: los botones de acción sobre el mecate
    // ("Partir", "Quitar") tienen que aparecer solo cuando hay algo
    // FIJADO por un toque, no al pasar el ratón por encima — con hover
    // aparecían y desaparecían solos mientras movías el puntero, lo que se
    // leía como parpadeo. Un ref no re-renderiza, así que no sirve para eso.
    const [celdaFijada, setCeldaFijada] = useState(null);
    const fijadaRef = useRef(null);
    useEffect(() => { fijadaRef.current = celdaFijada; }, [celdaFijada]);
    // ¿Hay un gesto de puntero en curso? Mientras lo haya, el hover no manda:
    // el puntero está ocupado moviendo o girando el mapa.
    const gestoActivoRef = useRef(false);
    useEffect(() => { pincelRef.current = pincelActivo; }, [pincelActivo]);
    useEffect(() => { soloLecturaRef.current = soloLectura; }, [soloLectura]);
    useEffect(() => { celdasRef.current = celdas; }, [celdas]);
    useEffect(() => { onCambioRef.current = onCambio; }, [onCambio]);
    useEffect(() => { onAntesDeCambiarRef.current = onAntesDeCambiar; }, [onAntesDeCambiar]);

    // Gesto de pincel en curso: si TODAVÍA no pintó nada, la primera vez que
    // `pintarEn` va a mutar celdas dispara `onAntesDeCambiar()` — así un
    // arrastre completo es UN solo paso de deshacer, no uno por mecate
    // tocado. Se resetea a `false` al empezar cada gesto de puntero nuevo
    // (ver `alBajar`/`soltarGesto`).
    const trazoIniciadoRef = useRef(false);

    // El ancla de la rejilla es el primer vértice y NO cambia mientras dure el
    // alta: es lo que hace que la clave de cada celda sea siempre el mismo
    // trozo de tierra (ver utils/rejillaMecates.js).
    const origen = vertices[0];

    // ── Mecates completos + micromecates ────────────────────────────────────
    //
    // `celdasMecate` da los mecates de 20×20 de siempre. `microceldasBorde`
    // rellena, encima, los cuadros del borde que esa regla descarta (ver el
    // comentario de cabecera de utils/rejillaMecates.js) con cuadros más
    // chicos — eso es lo que antes quedaba como "área muerta" sin forma de
    // pintarse. `hojasVisibles` aplica, además, las expansiones MANUALES
    // ("Expandir" sobre un mecate ya elegido, más abajo): la celda expandida
    // desaparece de la lista y en su lugar aparecen sus 4 hijos.
    const celdasCompletas = useMemo(() => celdasMecate(vertices, origen, angulo), [vertices, origen, angulo]);
    const clavesCompletas = useMemo(() => new Set(celdasCompletas.map((c) => c.clave)), [celdasCompletas]);
    const microBorde = useMemo(
        () => microceldasBorde(vertices, origen, clavesCompletas, angulo),
        [vertices, origen, clavesCompletas, angulo],
    );
    const celdasBase = useMemo(() => [...celdasCompletas, ...microBorde], [celdasCompletas, microBorde]);
    const celdasParcela = useMemo(
        () => hojasVisibles(celdasBase, expandidas),
        [celdasBase, expandidas],
    );
    const clavesValidas = useMemo(() => new Set(celdasParcela.map((c) => c.clave)), [celdasParcela]);
    // Al TERMINAR de ajustar la rejilla, lo pintado que ya no cae en ningún
    // mecate de la rejilla nueva se quita (y se dice cuánto). Quedaba en el
    // reparto: se dibujaba fuera del contorno y seguía contando para el riego
    // (reportado: "al sacarlos el programa aún los toma en cuenta").
    const ajustabaRef = useRef(false);
    useEffect(() => {
        const ajustaba = ajustabaRef.current;
        ajustabaRef.current = ajustandoRejilla;
        if (!ajustaba || ajustandoRejilla) return;
        const sobran = Object.keys(celdas).filter((k) => !clavesValidas.has(k));
        if (!sobran.length) return;
        Promise.resolve().then(() => {
            onCambio((prev) => {
                const resto = { ...prev };
                sobran.forEach((k) => { delete resto[k]; });
                return resto;
            });
            // Se cuentan los SEMBRADOS: los "sin usar" también se limpian,
            // pero contarlos inflaba el aviso (salía "390 mecates").
            const sembrados = sobran.filter((k) => celdas[k] !== SIN_USAR).length;
            if (sembrados) {
                avisoInfo(sembrados === 1
                    ? '1 mecate sembrado quedó fuera de la rejilla nueva y se quitó.'
                    : `${sembrados} mecates sembrados quedaron fuera de la rejilla nueva y se quitaron.`);
            }
        });
        // Solo al cambiar el modo: lo demás se lee tal cual está en ese momento.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ajustandoRejilla]);
    const porClave = useMemo(
        () => new Map(celdasParcela.map((c) => [c.clave, c])),
        [celdasParcela],
    );
    // Solo las celdas CHICAS (micromecate de borde, o hijas de una expansión
    // manual — ambas tienen ':' en la clave): la búsqueda por punto-en-
    // polígono del pincel (más abajo) solo tiene que probar contra ESTAS, no
    // contra los 2500 mecates posibles de la parcela entera.
    const candidatosChicos = useMemo(
        () => celdasParcela.filter((c) => c.clave.includes(':')),
        [celdasParcela],
    );
    const candidatosChicosRef = useRef(candidatosChicos);
    useEffect(() => { candidatosChicosRef.current = candidatosChicos; }, [candidatosChicos]);

    const pintadas = useMemo(
        () => Object.entries(celdas)
            .filter(([clave]) => porClave.has(clave))
            .map(([clave, cultivo]) => ({
                clave,
                esquinas: porClave.get(clave).esquinas,
                color: colorDeCultivo(cultivo),
                // Surcos a escala (utils/cultivosSurcos.js): el cultivo (aquí,
                // por nombre) y la rejilla a la que se alinean.
                cultivoId: cultivo,
                angulo,
                origen,
            })),
        [celdas, porClave, angulo, origen],
    );

    // Líneas de los mecates. Sin relieve las dibuja MapView como capa plana
    // (con relieve las hace la capa 3D), así que hay que pasárselas.
    // MISMO `origen` que `celdasMecate` de arriba — antes cada una se
    // anclaba distinto (esta al centroide, celdasMecate al primer vértice) y
    // la rejilla blanca dibujada no coincidía con la celda que de verdad se
    // pintaba al tocar (reportado con capturas).
    //
    // `segmentosRejilla` solo traza las líneas de la rejilla de 20×20 — no
    // sabe nada de micromecates ni de expansiones manuales, así que sus
    // cuadros más chicos (los de `candidatosChicos`) no tendrían ni una
    // línea que los delimite. Se añaden sus 4 lados sueltos, uno por celda:
    // son pocas (nunca miles) y una línea repetida entre dos vecinas no se
    // nota — MapView las dibuja todas igual.
    const segmentosMicro = useMemo(() => candidatosChicos.flatMap((c) => (
        c.esquinas.map((v, i) => [v, c.esquinas[(i + 1) % c.esquinas.length]])
    )), [candidatosChicos]);
    const rejilla = useMemo(() => {
        const base = segmentosRejilla(vertices, origen, angulo);
        // `segmentosRejilla` solo conoce la rejilla de 20×20: barre múltiplos
        // del lado del mecate. Un cuadro PARTIDO no está en esa rejilla, así
        // que sus divisiones no se dibujaban — se partía en cuatro y en
        // pantalla no cambiaba nada (reportado: "partí en cuatro y no salen
        // las marcas de que quedó partido").
        //
        // Se añaden los lados de cada celda partida (las que llevan ':' en la
        // clave, ver rejillaMecates.js). Se pintan aunque no tengan cultivo:
        // la división es geometría de la parcela, no un dato del reparto.
        // DOS fuentes para los cuadros partidos, a propósito:
        //
        //   · `segmentosMicro` sale de `candidatosChicos` — los micromecates
        //     que la propia rejilla genera en el borde.
        //   · `partidos` sale de `celdasParcela`, que es la lista autoritativa
        //     de hojas pintables e incluye las que el usuario partió a mano
        //     con "Partir".
        //
        // No siempre coinciden, y faltando una se quedaban divisiones sin
        // dibujar: se partía un mecate y en pantalla no cambiaba nada
        // (reportado). Una línea repetida entre las dos listas no se nota
        // —MapView las dibuja todas igual—, así que unirlas es más seguro que
        // apostar por cuál cubre cada caso.
        const partidos = celdasParcela
            .filter((c) => c.clave.includes(':'))
            .flatMap((c) => c.esquinas.map((punto, i) => [punto, c.esquinas[(i + 1) % c.esquinas.length]]));
        return [...base, ...segmentosMicro, ...partidos];
    }, [vertices, origen, angulo, celdasParcela, segmentosMicro]);

    const grupos = useMemo(() => gruposDeCultivo(celdas), [celdas]);
    const sinUsar = contarSinUsar(celdas);
    const sinAsignar = celdasParcela.length - Object.keys(celdas).length;

    // Cuántos m² YA se repartieron — pedido explícito, junto al aviso de
    // "faltan N mecates por repartir": ese número dice cuántos CUADROS
    // quedan, no cuánta TIERRA es eso, y una parcela con micromecates de
    // borde no tiene todos los cuadros del mismo tamaño para hacer la
    // cuenta de cabeza. Se suma el área REAL de cada celda ya asignada —
    // con cultivo o marcada "Sin usar", cualquiera de las dos cuenta como
    // "repartida" tal como ya lo hace `sinAsignar` arriba (mismo criterio:
    // `Object.keys(celdas)`, no filtrado por si tiene cultivo). El área de
    // cada hoja sale de `porClave`, mismo origen que ya usa `areaCubierta`
    // más abajo para la rejilla entera.
    const areaRepartidaM2 = useMemo(
        () => Object.keys(celdas).reduce((acc, clave) => {
            const c = porClave.get(clave);
            return c ? acc + areaPoligonoM2(c.esquinas) : acc;
        }, 0),
        [celdas, porClave],
    );

    // Desmarca TODAS las celdas de un cultivo (o de "Sin usar") de un solo
    // toque, en vez de tener que volver al mapa y borrarlas una a una —
    // pedido explícito: "un 'Ya repartido' si lo presiono debería tener una
    // tachita, si lo presiono debería desmarcar sus selecciones". Vuelven a
    // quedar SIN ASIGNAR (no en "Sin usar"): tocar el chip es "deshacer esto",
    // no "decidir que aquí no se siembra".
    const borrarGrupo = (valor) => {
        if (soloLectura) return;
        onAntesDeCambiar?.();
        const resto = Object.fromEntries(
            Object.entries(celdas).filter(([, v]) => v !== valor),
        );
        onCambio(resto);
    };

    // ── Mantener presionado un cultivo de la paleta: sus acciones ───────
    // Llenar de golpe lo que falta, o quitarlo de todos sus mecates — lo que
    // con el dedo costaba decenas de toques en una parcela grande.
    const accionesCultivo = useMantenerPresionado((valor, ancla) => {
        if (soloLectura) return;
        const o = opciones.find((x) => x.valor === valor);
        if (!o) return;
        const libres = celdasParcela.filter((c) => celdas[c.clave] == null).map((c) => c.clave);
        const suyos = Object.values(celdas).filter((v) => v === valor).length;
        const n = (k) => `${k} mecate${k === 1 ? '' : 's'}`;
        menu.abrir(ancla, {
            titulo: o.etiqueta,
            subtitulo: suyos ? `En ${n(suyos)}` : 'Todavía en ningún mecate',
            acciones: [
                { texto: pincel === valor ? 'Soltar este cultivo' : `Pintar con ${o.etiqueta}`, icono: brushOutline, alElegir: () => setPincel(pincel === valor ? null : valor) },
                ...(libres.length ? [{
                    texto: `Llenar los ${n(libres.length)} sin repartir`,
                    icono: colorFillOutline,
                    alElegir: () => {
                        onAntesDeCambiar?.();
                        onCambio({ ...celdas, ...Object.fromEntries(libres.map((k) => [k, valor])) });
                        avisoInfo(`${n(libres.length)} con ${o.etiqueta}.`);
                    },
                }] : []),
                ...(suyos ? [{
                    texto: `Quitarlo de sus ${n(suyos)}`,
                    icono: closeCircleOutline,
                    peligro: true,
                    alElegir: () => borrarGrupo(valor),
                }] : []),
            ],
        });
    });

    // ── Partir un mecate en micromecates ────────────────────────────────────
    //
    // No hay un gesto aparte de "seleccionar": la última celda que el pincel
    // tocó (ultimaCelda, ver el efecto de pintado) ES la celda sobre la que
    // opera este botón — pintar YA dice en cuál está trabajando el usuario,
    // no hacía falta inventar otra interacción sobre el mapa.
    //
    // El cultivo que ya tuviera el mecate se HEREDA a los hijos ("conservar
    // lo ya pintado como fondo"): si no se hace esto, partir un mecate ya
    // sembrado lo dejaría con sus pedazos en blanco de golpe, un retroceso
    // visible del reparto que el usuario ya había hecho.
    const profundidadDeClave = (clave) => clave.split(':').length - 1;
    // Solo con un mecate FIJADO (tocado), no con el simple hover: al pasar el
    // ratón, el botón aparecía y desaparecía cuadro a cuadro y era imposible
    // llegar a pulsarlo sin querer.
    //
    // Qué presets caben depende de cuánto le queda al mecate hasta el piso de
    // 5×5 m (PROFUNDIDAD_MAX_EXPANDIR, mismo criterio que el relleno de borde
    // en rejillaMecates.js): "16 en cuadrícula" gasta 2 niveles de golpe, así
    // que solo se ofrece a profundidad 0.
    const presetsPara = (clave) => {
        if (clave == null || !clavesValidas.has(clave)) return [];
        const prof = profundidadDeClave(clave);
        return [
            ...PRESETS_PARTICION.filter((p) => prof + p.niveles <= PROFUNDIDAD_MAX_EXPANDIR),
            ...(prof + 2 <= PROFUNDIDAD_MAX_EXPANDIR
                ? [{ tipo: 'dieciseisavos', etiqueta: 'En 16 (cuadrícula)', niveles: 2 }]
                : []),
        ];
    };
    // En el paso del riego (`soloLectura`) no se parte nada: repartir y
    // partir mecates es del paso de los cultivos.
    const presetsDisponibles = soloLectura ? [] : presetsPara(celdaFijada);
    const puedeExpandirse = presetsDisponibles.length > 0;

    // ── Medidas del mecate señalado ─────────────────────────────────────────
    //
    // Solo con el pincel SOLTADO: ahí tocar no pinta, así que un toque puede
    // significar "dime qué es esto". Con un cultivo armado, cada toque es una
    // pincelada y una ficha saliendo sería ruido encima de lo que estás
    // haciendo.
    //
    // Se MIDE el rectángulo real de la celda (distanciaM entre esquinas
    // consecutivas), no se asume cuadrado por profundidad: desde que hay
    // presets de mitades/franjas los hijos ya no son todos cuadrados de
    // lado = 20 / 2^profundidad.
    const medidasSenaladas = (() => {
        // En modo VER no hay nada que inspeccionar ni partir: la ficha de
        // medidas y los controles que cuelgan de ella se quedan fuera.
        if (soloLectura) return null;
        if (pincelActivo !== null || ultimaCelda == null || !porClave.has(ultimaCelda)) return null;
        const { esquinas } = porClave.get(ultimaCelda);
        const ancho = distanciaM(esquinas[0], esquinas[1]);
        const alto = distanciaM(esquinas[0], esquinas[3]);
        const redondo = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
        return {
            ancho: redondo(ancho),
            alto: redondo(alto),
            area: redondo(ancho * alto),
            entero: profundidadDeClave(ultimaCelda) === 0,
        };
    })();

    // ── Distintivos de riego, uno por cultivo ───────────────────────────
    //
    // En el paso del riego el mapa deja de pintar y pasa a ENSEÑAR: sobre
    // el bloque de mecates de cada cultivo flota qué método le tocó. Es el
    // mismo recurso que la ficha de medidas —un rótulo 2D pegado a un punto
    // del mapa— y por la misma razón: leer "el maíz por aspersión" en una
    // lista no dice DÓNDE queda eso; verlo encima de sus mecates, sí.
    //
    // El ancla es el centro de los mecates de ESE cultivo, no el de la
    // parcela: con dos cultivos, un solo rótulo en el centro no diría a
    // cuál se refiere.
    //
    // ── Un ancla por BLOQUE conexo, no una por cultivo ───────────────────
    //
    // Promediar TODOS los mecates de un cultivo en un solo punto está bien
    // cuando forman un bloque — pero el mismo cultivo puede estar pintado
    // en dos parches separados de la parcela (dos rincones de frijol, por
    // ejemplo), y el promedio de los dos cae en el punto medio entre
    // ambos, que no está sobre ninguno de los dos. Reportado tal cual:
    // "si hay frijoles separados... muestra uno pero corrió tratando de
    // alcanzar la distancia". Ahora se agrupan por CERCANÍA real
    // (`agruparPorCercania`) antes de promediar, así que cada parche
    // conexo saca su propia ancla.
    //
    // Centro (en lng/lat) del bloque de mecates de cada cultivo. Ya no vive
    // detrás de `riegoPorCultivo`: antes SOLO se calculaba en el paso de
    // riego, porque era lo único que lo usaba; ahora también lo pide la
    // insignia de cultivo de abajo (`anclasCultivo`), que quiere el mismo
    // centro pero en el paso de PINTAR, no en el de riego — de ahí que se
    // separe del gate de `riegoPorCultivo`, que sigue decidiendo solo si
    // `anclasRiego` (el distintivo de riego) se enseña o no.
    const centrosPorCultivo = useMemo(() => {
        const porCultivo = new Map();
        for (const [clave, nombreCultivo] of Object.entries(celdas)) {
            if (nombreCultivo === SIN_USAR || !porClave.has(clave)) continue;
            const esquinas = porClave.get(clave).esquinas;
            const cx = esquinas.reduce((a, e) => a + e[0], 0) / esquinas.length;
            const cy = esquinas.reduce((a, e) => a + e[1], 0) / esquinas.length;
            // El lado real de ESTA celda, para el umbral de "vecino" de
            // abajo — con micromecates de borde no todas miden 20 m.
            const lado = distanciaM(esquinas[0], esquinas[1]);
            if (!porCultivo.has(nombreCultivo)) porCultivo.set(nombreCultivo, []);
            porCultivo.get(nombreCultivo).push({ lng: cx, lat: cy, lado });
        }

        const anclas = [];
        for (const [nombreCultivo, puntos] of porCultivo) {
            // 1.5 lados del mecate MÁS GRANDE del grupo: de sobra para que
            // dos mecates completos que solo se tocan por una esquina
            // sigan contando como el mismo bloque, y corto de sobra para
            // que un mecate SIN pintar entre medio sí separe dos parches.
            const umbralM = Math.max(...puntos.map((p) => p.lado)) * 1.5;
            agruparPorCercania(puntos, umbralM).forEach((grupo, i) => {
                const cx = grupo.reduce((a, p) => a + p.lng, 0) / grupo.length;
                const cy = grupo.reduce((a, p) => a + p.lat, 0) / grupo.length;
                anclas.push({
                    cultivo: nombreCultivo,
                    // Cuánto mide ESTE parche (la insignia lo dice: "Calabaza
                    // · 2 mecates"; pedido). Por área, no por cuadros: los
                    // micromecates de borde no miden un mecate entero.
                    areaM2: grupo.reduce((a, p) => a + p.lado * p.lado, 0),
                    lngLat: [cx, cy],
                    cultivoId: cultivoPorNombre(nombreCultivo)?.id ?? null,
                    // Clave estable por PARCHE, no solo por cultivo: dos
                    // bloques del mismo cultivo necesitan cada uno su
                    // propia insignia, sin pisarse el `key` de React.
                    clave: `${nombreCultivo}#${i}`,
                });
            });
        }
        return anclas;
    }, [celdas, porClave]);
    // `useMemo` y no un ternario suelto: el efecto de más abajo que
    // proyecta estas anclas a píxeles depende de la REFERENCIA — un
    // ternario nuevo en cada render (aunque el array de dentro sea
    // idéntico) dispararía ese efecto en cada repintado del componente,
    // no solo cuando el reparto de verdad cambia.
    const anclasRiego = useMemo(
        () => (riegoPorCultivo ? centrosPorCultivo : []),
        [riegoPorCultivo, centrosPorCultivo],
    );
    // Insignia de CULTIVO (icono + nombre), en el paso de pintar
    // (`!soloLectura`) — en el de riego el distintivo de arriba ya dice
    // cultivo Y método juntos (ver su JSX, más abajo), así que aquí no hace
    // falta una segunda insignia superpuesta diciendo lo mismo dos veces.
    const anclasCultivo = useMemo(
        () => (!soloLectura ? centrosPorCultivo : []),
        [soloLectura, centrosPorCultivo],
    );

    // Se reposicionan al mover el mapa, igual que la ficha de medidas: sin
    // esto se quedarían clavados en píxeles mientras el terreno se mueve
    // debajo.
    // Mismo respaldo que el control de base del mapa principal
    // (MapView.jsx::BaseLayerControl): si Ciudad 3D no tiene datos, este
    // botón deja de poder llevar ahí.
    const [ciudad3dCaida, setCiudad3dCaida] = useState(ciudad3DEstaCaida);
    useEffect(() => onCapaCaida(() => setCiudad3dCaida(ciudad3DEstaCaida())), []);

    const [posRiego, setPosRiego] = useState([]);
    useEffect(() => {
        // Sin anclas no se vacía el estado aquí (setState síncrono en el
        // efecto = render en cascada): el render ya ignora lo guardado.
        if (!mapa || !anclasRiego.length) return undefined;
        const situar = () => setPosRiego(anclasRiego.map((a) => {
            const pt = mapa.project(a.lngLat);
            return { ...a, x: pt.x, y: pt.y };
        }));
        situar();
        mapa.on('move', situar);
        return () => mapa.off('move', situar);
    }, [mapa, anclasRiego]);

    // Misma mecánica que `posRiego`, para la insignia de cultivo.
    const [posCultivo, setPosCultivo] = useState([]);
    useEffect(() => {
        if (!mapa || !anclasCultivo.length) return undefined;
        const situar = () => setPosCultivo(anclasCultivo.map((a) => {
            const pt = mapa.project(a.lngLat);
            return { ...a, x: pt.x, y: pt.y };
        }));
        situar();
        mapa.on('move', situar);
        return () => mapa.off('move', situar);
    }, [mapa, anclasCultivo]);
    // Las insignias de la orilla no se cortan contra el borde de la pantalla
    // (con la cuenta de mecates son más anchas): se corren hacia dentro lo
    // justo. Antes de pintar, tras cada recolocación.
    useLayoutEffect(() => {
        const caja = contenedorRef.current;
        if (!caja) return;
        const ancho = caja.clientWidth;
        for (const el of caja.querySelectorAll('.pintor__cultivo-chip, .pintor__riego-chip')) {
            const mitad = el.offsetWidth / 2;
            const x = parseFloat(el.style.left) || 0;
            const dentro = Math.min(Math.max(x, mitad + 8), ancho - mitad - 8);
            if (dentro !== x) el.style.left = `${dentro}px`;
        }
    });

    // Dónde cae en pantalla el mecate señalado. Es lo que permite que la ficha
    // de medidas flote SOBRE él —como el indicador de "objeto interactivo" de
    // un juego— en vez de vivir pegada abajo, donde no se sabe a qué cuadro se
    // refiere.
    //
    // Se recalcula al mover el mapa: si no, la ficha se quedaría clavada
    // mientras el terreno se desplaza debajo y señalaría al cuadro equivocado.
    const fichaRef = useRef(null);
    useEffect(() => {
        const ficha = fichaRef.current;
        if (!mapa || !ficha || ultimaCelda == null || !porClave.has(ultimaCelda)) return;
        const celda = porClave.get(ultimaCelda);
        // Se escribe DIRECTO al DOM, sin pasar por estado. El evento 'move' del
        // mapa dispara decenas de veces por segundo: con `useState` cada una
        // re-renderizaría el pintor entero —mapa, paleta y recuentos— para
        // mover una ficha dos píxeles.
        const situar = () => {
            const pt = mapa.project(celda.centro);
            const caja = mapa.getCanvas().getBoundingClientRect();

            // Se queda DENTRO del mapa, siempre. Anclada solo por arriba, un
            // mecate cerca del borde superior empujaba la ficha fuera del
            // contenedor y acababa dibujándose sobre la interfaz del modal
            // (reportado con captura: "el mapa está por encima de la UI").
            //
            // Si no cabe encima del cuadro, se pone DEBAJO: sigue señalando el
            // mismo sitio y nunca se escapa.
            const ALTO_FICHA = 34;
            const MARGEN = 8;
            const cabeArriba = pt.y - ALTO_FICHA - MARGEN > 0;

            if (cabeArriba) {
                ficha.style.top = '';
                ficha.style.bottom = `calc(100% - ${pt.y}px + 0.5rem)`;
            } else {
                ficha.style.bottom = '';
                ficha.style.top = `${pt.y + MARGEN * 2}px`;
            }

            // Y en horizontal se recorta al ancho del mapa, para que no se
            // salga por los lados con un mecate pegado al borde.
            const mitad = ficha.offsetWidth / 2 || 70;
            const x = Math.min(Math.max(pt.x, mitad + MARGEN), caja.width - mitad - MARGEN);
            ficha.style.left = `${x}px`;
        };
        situar();
        mapa.on('move', situar);
        return () => mapa.off('move', situar);
    }, [mapa, ultimaCelda, porClave]);

    // ── Reporta las capas hacia arriba ──────────────────────────────────────
    // Antes estos cuatro valores eran props DIRECTAS al <MapView> propio de
    // este componente. Ahora solo existe UN <MapView> real (el de
    // MapPage.jsx) — MapPage decide si se los pasa a esa capa (mientras este
    // pintor está activo) o no, así que aquí solo se REPORTAN cada vez que
    // cambian; MapPage.jsx guarda el último valor recibido.
    useEffect(() => {
        onCapasCambian?.({
            celdasPintadas: pintadas,
            rejilla,
            celdaResaltada: ultimaCelda != null && porClave.has(ultimaCelda)
                ? porClave.get(ultimaCelda).esquinas
                : null,
            // Con la vista 3D, los edificios se atenúan: aquí lo que importa
            // es el reparto pintado sobre el suelo, y un edificio opaco lo
            // tapaba sin dejar rastro de si ese mecate estaba pintado.
            edificiosTenues: baseLayerActual === BASE_LAYERS.CIUDAD3D,
        });
    }, [pintadas, rejilla, ultimaCelda, porClave, baseLayerActual, onCapasCambian]);

    // Qué celda cae bajo un punto de pantalla. A nivel de componente porque la
    // usan DOS caminos —pintar y el hover de escritorio— y tienen que resolver
    // exactamente igual. Cuando el hover hacía su propia cuenta rápida no
    // encontraba los mecates PARTIDOS (reportado: "no es capaz de detectar las
    // superficies más pequeñas"): la aritmética solo conoce la rejilla de
    // 20×20, y una celda expandida ya no está en ella.
    const celdaEnPunto = useCallback((clienteX, clienteY) => {
        if (!mapa) return null;
        const rect = mapa.getCanvas().getBoundingClientRect();
        const lngLat = mapa.unproject([clienteX - rect.left, clienteY - rect.top]);
        const punto = [lngLat.lng, lngLat.lat];
        const clave = claveDeCelda(punto, origen, angulo);
        if (clavesValidas.has(clave)) return clave;
        // Rejilla partida: se busca por punto-en-polígono SOLO entre los
        // micromecates, nunca entre los 2500 posibles — a 60 fps mientras se
        // arrastra esto tiene que seguir siendo barato.
        const chica = candidatosChicosRef.current.find((c) => pointInRing(punto[0], punto[1], c.esquinas));
        return chica ? chica.clave : null;
    }, [mapa, origen, angulo, clavesValidas]);

    // ── El cursor dice qué hará el siguiente gesto ──────────────────────────
    //
    // Se quedaba siempre en "agarrar", también dentro de un mecate y con
    // cultivo elegido, así que no distinguía pintar de mover. Las clases y sus
    // cursores viven en el CSS; aquí solo se alternan.
    //
    // Se escriben sobre el LIENZO y no con una prop de React porque ese
    // elemento lo crea MapLibre, no este componente.
    useEffect(() => {
        if (!mapa) return;
        const lienzo = mapa.getCanvas();
        lienzo.classList.toggle('pintor__lienzo--pintando', pincelActivo !== null);
        lienzo.classList.toggle('pintor__lienzo--agarrable', pincel === null);
    }, [mapa, pincel]);

    // ── Hover en escritorio ─────────────────────────────────────────────────
    //
    // Con ratón, pasar por encima ya es una intención: sin esto había que
    // TOCAR para saber qué mecate era, lo que en un ratón se siente como tener
    // que hacer clic para leer una etiqueta. Solo sin pincel armado — con un
    // cultivo elegido el puntero está para pintar, no para inspeccionar.
    //
    // Se registra solo si el aparato tiene puntero fino: en táctil `mousemove`
    // se emula tras el toque y encendería la ficha sin que nadie la pidiera.
    useEffect(() => {
        if (!mapa || pincel !== null) return;
        if (!window.matchMedia('(pointer: fine)').matches) return;

        const lienzo = mapa.getCanvas();
        const alMover = (ev) => {
            // Durante un gesto (arrastrar para mover, girar, inclinar) el hover
            // NO manda: el puntero está ocupado en otra cosa y señalar el
            // mecate que pasa por debajo mientras giras el mapa es ruido puro
            // (reportado: "aunque estoy presionando para mover el ángulo, el
            // mapa detecta el hover").
            if (gestoActivoRef.current) return;
            // Con un mecate FIJADO por un toque, el hover no lo pisa: fijar es
            // una decisión y pasar el ratón por encima no lo es.
            if (fijadaRef.current !== null) return;

            setUltimaCelda(celdaEnPunto(ev.clientX, ev.clientY));
        };
        // Al salir solo se apaga lo SEÑALADO por hover; si hay algo fijado por
        // un toque, se queda.
        const alSalir = () => { if (fijadaRef.current === null) setUltimaCelda(null); };

        lienzo.addEventListener('mousemove', alMover);
        lienzo.addEventListener('mouseleave', alSalir);
        return () => {
            lienzo.removeEventListener('mousemove', alMover);
            lienzo.removeEventListener('mouseleave', alSalir);
        };
    }, [mapa, pincel, celdaEnPunto]);

    const expandirCelda = (tipo, clave = celdaFijada) => {
        if (!clave || !onCambioExpandidas) return;
        const celda = porClave.get(clave);
        if (!celda) return;
        onAntesDeCambiar?.();

        const cultivoPadre = celdas[clave];
        const nuevasExpandidas = { ...expandidas };
        const nuevasCeldas = cultivoPadre != null ? { ...celdas } : null;

        // "16 en cuadrícula" es azúcar: partir en cuadrantes y volver a
        // partir cada uno de los 4 en cuadrantes, en una sola acción de
        // usuario — no es un preset propio de rejillaMecates.js (ver
        // PRESETS_PARTICION), solo aplicar "cuadrantes" dos veces seguidas.
        const tiposPorNivel = tipo === 'dieciseisavos' ? ['cuadrantes', 'cuadrantes'] : [tipo];
        let hojas = [celda];
        tiposPorNivel.forEach((tipoNivel) => {
            const siguientes = [];
            hojas.forEach((h) => {
                nuevasExpandidas[h.clave] = tipoNivel;
                if (nuevasCeldas) delete nuevasCeldas[h.clave];
                siguientes.push(...subdividirCelda(h, tipoNivel));
            });
            hojas = siguientes;
        });
        // El cultivo que ya tuviera el mecate se HEREDA a las hojas finales
        // ("conservar lo ya pintado como fondo"): si no se hace esto, partir
        // un mecate ya sembrado lo dejaría en blanco de golpe, un retroceso
        // visible del reparto que el usuario ya había hecho.
        if (nuevasCeldas) hojas.forEach((hoja) => { nuevasCeldas[hoja.clave] = cultivoPadre; });

        onCambioExpandidas(nuevasExpandidas);
        if (nuevasCeldas) onCambio(nuevasCeldas);

        // El foco pasa a la PRIMERA hoja resultante, no se apaga.
        //
        // Ponerlo a null dejaba dos problemas: se perdía la referencia visual
        // justo después de partir —no quedaba nada señalado, aunque acabaras de
        // trabajar ahí— y, peor, `fijadaRef` seguía apuntando a la clave del
        // PADRE, que ya no existe. Como el hover se calla mientras haya algo
        // fijado, dejaba de responder del todo y solo se recuperaba tocando
        // fuera del área (reportado: "si muevo el mouse no funciona el hover,
        // tengo que presionar fuera").
        //
        // Quedándose en una hoja, el foco sigue dentro del mecate que acabas
        // de partir —que es donde estabas trabajando— y la referencia es
        // válida.
        const foco = hojas[0]?.clave ?? null;
        fijadaRef.current = foco;
        setCeldaFijada(foco);
        setUltimaCelda(foco);
    };

    const menuPartir = (clave) => ({
        titulo: 'Partir este mecate',
        acciones: presetsPara(clave).map((p) => ({
            texto: p.etiqueta,
            icono: ICONO_PRESET[p.tipo],
            alElegir: () => expandirCelda(p.tipo, clave),
        })),
    });
    const abrirMenuPartir = (ev) => {
        if (!puedeExpandirse) return;
        menu.abrir(ev.currentTarget, menuPartir(celdaFijada));
    };

    // ── Mantener presionado un MECATE (táctil): todo lo que se le hace ──
    //
    // Antes eran un action sheet de cultivos y dos botones flotantes
    // ("Quitar", "Partir") que aparecían sobre el mapa al tocar un mecate.
    // Ahora es un solo menú junto al dedo: el cultivo (fichas), partirlo y
    // quitarle el cultivo.
    const redondoM = (v) => (Number.isInteger(v) ? v : Number(v.toFixed(1)));
    const menuDeCelda = (clave, x, y) => {
        const celda = porClave.get(clave);
        if (!celda) return;
        const actual = celdas[clave];
        const { esquinas } = celda;
        const medidas = `${redondoM(distanciaM(esquinas[0], esquinas[1]))} × ${redondoM(distanciaM(esquinas[0], esquinas[3]))} m`;
        const partir = menuPartir(clave);
        // Resaltado mientras el menú está abierto (dice de cuál se habla) y
        // suelto al cerrarlo: quedaba marcado sin motivo.
        const soltar = () => { fijadaRef.current = null; setCeldaFijada(null); setUltimaCelda(null); };
        menu.abrir({ x, y }, {
            titulo: 'Este mecate',
            subtitulo: `${medidas} · ${actual === SIN_USAR ? 'sin usar' : actual ?? 'sin cultivo'}`,
            fichas: opciones.map((o) => ({
                clave: o.valor,
                etiqueta: o.etiqueta,
                activa: o.valor === actual,
                icono: <span className="pintor__muestra" style={{ background: o.color }} aria-hidden="true" />,
                alElegir: () => {
                    if (celdas[clave] === o.valor) return;
                    onAntesDeCambiar?.();
                    onCambio((prev) => (prev[clave] === o.valor ? prev : { ...prev, [clave]: o.valor }));
                },
            })),
            acciones: [
                ...(partir.acciones.length ? [{ texto: 'Partir este mecate', icono: gridOutline, submenu: partir }] : []),
                ...(actual != null ? [{
                    texto: 'Quitarle el cultivo',
                    icono: closeCircleOutline,
                    peligro: true,
                    alElegir: () => {
                        onAntesDeCambiar?.();
                        onCambio((prev) => {
                            const resto = { ...prev };
                            delete resto[clave];
                            return resto;
                        });
                    },
                }] : []),
            ],
        }, soltar);
    };

    // Mantener presionada la TIERRA (fuera de los mecates, táctil): lo que en
    // escritorio son botones de la barra de arriba.
    const menuDelMapa = (x, y) => {
        menu.abrir({ x, y }, {
            titulo: 'El mapa',
            acciones: [
                baseLayerActual === BASE_LAYERS.CIUDAD3D
                    ? { texto: 'Ver la foto satelital', icono: imageOutline, alElegir: () => onCambiarBaseLayer?.(BASE_LAYERS.SATELITE) }
                    : { texto: 'Ver los edificios 3D', icono: cubeOutline, desactivada: ciudad3dCaida, alElegir: () => onCambiarBaseLayer?.(BASE_LAYERS.CIUDAD3D) },
                { texto: 'Ajustar el ángulo de la rejilla', icono: compassOutline, alElegir: () => { setPincel(null); setAjustandoRejilla(true); } },
            ],
        });
    };
    // Los manejadores de puntero (efecto de abajo) no se rehacen en cada
    // render: leen la versión al día por ref.
    // Paso del riego: mantener presionado un cultivo → su método (fichas) o
    // "regar todos igual" (pedido: un gesto para que todos compartan el
    // mismo método).
    const menuRiego = (clave, x, y) => {
        const nombre = celdas[clave];
        if (!onRiegoCultivo) return;
        if (!nombre || nombre === SIN_USAR) {
            // Sin cultivo no hay riego que elegir; se dice, en vez de que el
            // gesto no haga nada.
            menu.abrir({ x, y }, { titulo: 'Mecate sin sembrar', subtitulo: 'No se riega: aquí no hay cultivo.' });
            return;
        }
        const cultivo = cultivoPorNombre(nombre);
        if (!cultivo) return;
        const actual = riegoPorCultivo?.[cultivo.id] ?? metodoParcelaId;
        // Goteo pide un dato más: cada cuánto trae goteros la manguera. Se
        // pregunta AHÍ MISMO, en el mismo sitio, al elegir goteo (pedido:
        // "no tener que abrir el modal"), y vale para todos los cultivos.
        const hayGoteros = Boolean(goteros?.opciones?.length);
        // "Cada 20 cm": la medida dice más que el nombre ("Goteros juntos").
        const cm = (o) => `cada ${Math.round(o.separacion_m * 100)} cm`;
        const elegidoGotero = goteros?.opciones?.find((o) => o.id === goteros.valor);
        const nombreGotero = elegidoGotero ? cm(elegidoGotero) : null;
        const menuGoteros = () => ({
            titulo: 'Goteros de la manguera',
            subtitulo: 'Cada cuánto trae goteros. Vale para todos los cultivos con goteo.',
            fichas: [
                ...goteros.opciones.map((o) => ({
                    clave: String(o.id),
                    etiqueta: `${o.nombre} · ${cm(o)}`,
                    activa: goteros.valor === o.id,
                    alElegir: () => goteros.onCambio(o.id),
                })),
                { clave: 'nolose', etiqueta: 'Todavía no lo sé', activa: goteros.valor == null, alElegir: () => goteros.onCambio(null) },
            ],
        });
        const siGoteoPreguntar = (m) => {
            if (m.clave === 'goteo' && hayGoteros) menu.abrir({ x, y }, menuGoteros());
        };
        const conGoteo = metodosRiego.find((m) => m.id === actual)?.clave === 'goteo';
        menu.abrir({ x, y }, {
            titulo: `Riego de ${nombre}`,
            subtitulo: metodosRiego.find((m) => m.id === actual)?.nombre ?? 'Sin elegir',
            fichas: metodosRiego.map((m) => ({
                clave: String(m.id),
                etiqueta: m.nombre,
                activa: m.id === actual,
                icono: <IonIcon icon={m.clave === 'goteo' ? waterOutline : sunnyOutline} aria-hidden="true" />,
                alElegir: () => { onRiegoCultivo(cultivo.id, m.id); siGoteoPreguntar(m); },
            })),
            acciones: [
                ...(conGoteo && hayGoteros ? [{
                    texto: nombreGotero ? `Goteros: ${nombreGotero}` : 'Cada cuánto trae goteros',
                    icono: waterOutline,
                    submenu: menuGoteros(),
                }] : []),
                ...(onRiegoTodos ? [{
                texto: 'Regar todos los cultivos igual',
                icono: appsOutline,
                submenu: {
                    titulo: 'Todos los cultivos con…',
                    fichas: metodosRiego.map((m) => ({
                        clave: String(m.id),
                        etiqueta: m.nombre,
                        icono: <IonIcon icon={m.clave === 'goteo' ? waterOutline : sunnyOutline} aria-hidden="true" />,
                        alElegir: () => { onRiegoTodos(m.id); siGoteoPreguntar(m); },
                    })),
                },
            }] : []),
            ],
        });
    };
    // "Más opciones" (táctil): la guía y lo que en escritorio son botones
    // sueltos, en un solo menú (pedido: "el tutorial debe salir como botón
    // de más opciones").
    const abrirMasOpciones = (ev) => {
        menu.abrir(ev.currentTarget, {
            titulo: 'Más opciones',
            acciones: [
                ...(masOpciones ?? []),
                ...(soloLectura ? [] : [
                    baseLayerActual === BASE_LAYERS.CIUDAD3D
                        ? { texto: 'Ver la foto satelital', icono: imageOutline, alElegir: () => onCambiarBaseLayer?.(BASE_LAYERS.SATELITE) }
                        : { texto: 'Ver los edificios 3D', icono: cubeOutline, desactivada: ciudad3dCaida, alElegir: () => onCambiarBaseLayer?.(BASE_LAYERS.CIUDAD3D) },
                    { texto: 'Ajustar el ángulo de la rejilla', icono: compassOutline, alElegir: () => { setPincel(null); setAjustandoRejilla(true); } },
                ]),
                { texto: 'Cómo se usa este paso', icono: helpCircleOutline, alElegir: () => setGuiaAbierta(true) },
            ],
        });
    };
    useEffect(() => {
        menuDeCeldaRef.current = menuDeCelda;
        menuDelMapaRef.current = menuDelMapa;
        menuRiegoRef.current = menuRiego;
    });

    // Franja del borde que ni el mecate completo NI los micromecates llegan a
    // cubrir — antes esto era simplemente "área muerta" sin forma de
    // pintarse (ver microceldasBorde en utils/rejillaMecates.js); ahora ya
    // es la EXCEPCIÓN, no la regla: solo queda un resto donde ni un cuadro de
    // 5 m cabe. Se suma el área REAL de cada celda hoja (no `.length *
    // MECATE_M2`: las hojas ya no son todas del mismo tamaño con los
    // micromecates). Umbral de MECATE_M2/2: por debajo es solo el redondeo
    // normal del recorte, no algo que valga la pena señalarle al usuario.
    const areaTotal = useMemo(() => areaPoligonoM2(vertices), [vertices]);
    const areaCubierta = useMemo(
        () => celdasParcela.reduce((acc, c) => acc + areaPoligonoM2(c.esquinas), 0),
        [celdasParcela],
    );
    const areaSinMecate = Math.max(0, areaTotal - areaCubierta);
    const hayBordeSinUsar = areaSinMecate > MECATE_M2 / 2;
    // ── Cuándo el recorte deja de ser "el resto normal del borde" ───────────
    //
    // Un trazo con un ángulo/proporción muy irregular (una esquina casi
    // pegada a otra, un lado mucho más corto que el resto) hace que la
    // rejilla de 20×20 —pensada para un cuadro razonable— deje una porción
    // grande sin ningún mecate ni micromecate que la cubra. Ahí la nota de
    // arriba, en tono neutro ("es la excepción, no algo que corregir"), ya
    // no es honesta: reportado tal cual con una parcela así, donde el trazo
    // dejaba ~257 m² fuera y no se decía qué hacer al respecto.
    //
    // Umbral RELATIVO (un cuarto del propio trazo) y no uno absoluto fijo:
    // 257 m² son un desastre en una parcela de 600 m² y son ruido en una de
    // 6000. `hayBordeSinUsar` (arriba) ya filtra el redondeo normal; esto
    // filtra, dentro de lo que ya pasó ese primer filtro, lo que de verdad
    // amerita una ACCIÓN en vez de solo un aviso.
    const bordeSinUsarSevero = hayBordeSinUsar
        && areaTotal > 0 && areaSinMecate > areaTotal * 0.25;

    // ── Pincel y "mantener presionado para mover" ───────────────────────────
    //
    // Antes había un botón "Mover" que había que tocar para alternar entre
    // pintar y desplazar el mapa. Reportado como innecesario: "no es tan
    // necesario presionar un botón para poder mover... la acción de mover va
    // más allá de un simple click... debemos dejar presionado". Un toque o
    // arrastre CORTO pinta (como siempre); mantener el dedo quieto un
    // instante y LUEGO arrastrar mueve la cámara — el mismo gesto que
    // "mantener para arrastrar" de cualquier picker/lista con reordenamiento,
    // sin botón de por medio.
    //
    // El paneo se hace a MANO con `panBy` (no `mapa.dragPan` de MapLibre):
    // dragPan solo sabe reaccionar al pointerdown ORIGINAL, y aquí la
    // decisión de "esto es un paneo" se toma más tarde, a mitad del gesto —
    // encenderlo recién ahí no lo engancha. El gesto de dos dedos (girar/
    // inclinar) SÍ lo maneja MapLibre directo (dragRotate/touchZoomRotate,
    // encendidos en el efecto de "configurar la cámara" más abajo): un
    // segundo dedo nunca es ambiguo con pintar, así que no hace falta este
    // mismo truco para eso.
    //
    // En ESCRITORIO, "sostener quieto y luego arrastrar" es MENOS natural
    // que con el dedo: un mouse en la mano tiende a moverse de inmediato al
    // arrastrar, así que rara vez llega a sostenerse los UMBRAL_MS sin
    // moverse (reportado: "no diste buen soporte para computadoras...").
    // Se suma ESPACIO+arrastrar como atajo EXPLÍCITO — la misma convención
    // de "mano" de Figma/Photoshop — que salta directo a "mover" sin esperar
    // el temporizador, sin quitar el gesto de sostener (que sigue sirviendo
    // en trackpad/touch de una laptop).
    const espacioRef = useRef(false);
    useEffect(() => {
        const alBajarTecla = (ev) => { if (ev.code === 'Space') espacioRef.current = true; };
        const alSoltarTecla = (ev) => { if (ev.code === 'Space') espacioRef.current = false; };
        window.addEventListener('keydown', alBajarTecla);
        window.addEventListener('keyup', alSoltarTecla);
        return () => {
            window.removeEventListener('keydown', alBajarTecla);
            window.removeEventListener('keyup', alSoltarTecla);
        };
    }, []);

    useEffect(() => {
        // Mientras se ajusta la rejilla, este gesto entero (pintar/mover
        // cámara/rueda) se apaga — el otro efecto, más abajo, toma el
        // lienzo para girar el ángulo en su lugar. Son mutuamente
        // excluyentes por completo, no solo "sin pincel": aquí no hace
        // falta ni siquiera montar los manejadores.
        if (!mapa || ajustandoRejilla) return;
        const lienzo = mapa.getCanvas();
        // Milisegundos sostenido sin moverse para pasar a "mover", y píxeles
        // de margen antes de decidir que fue un arrastre franco (pintar) y
        // no un temblor del dedo quieto.
        const UMBRAL_MS = 280;
        const UMBRAL_PX = 6;
        let gesto = null; // { modo, pointerId, x0, y0, xUlt, yUlt, temporizador }

        // ── TÁCTIL: un dedo pinta, dos mueven, mantener abre acciones ───────
        //
        // Reportado en móvil: "el reparto de cultivo es un desastre". Con el
        // dedo había que MANTENER QUIETO 280 ms para mover el mapa (nadie lo
        // adivina) y cualquier intento de desplazarse pintaba; con dos dedos
        // solo se acercaba, no se movía (el paneo es manual, `dragPan` está
        // apagado). Ahora, como en las apps de dibujo y los editores de mapas
        // de hoy: UN dedo pinta al instante, DOS dedos desplazan (el punto
        // medio, a mano) mientras MapLibre acerca y gira, y MANTENER un
        // mecate abre sus acciones. El ratón sigue como estaba.
        const toques = new Map(); // pointerId → { x, y }
        let dosDedos = null;      // punto medio anterior mientras hay dos
        // El segundo dedo casi nunca llega a la vez que el primero: hasta
        // esto, un arrastre de un dedo aún no pinta (si no, cada gesto de
        // dos dedos dejaba un mecate pintado al empezar).
        const ESPERA_SEGUNDO_DEDO_MS = 90;
        const MANTENER_MENU_MS = 450;
        const medioDeToques = () => {
            let x = 0; let y = 0;
            for (const p of toques.values()) { x += p.x; y += p.y; }
            return { x: x / toques.size, y: y / toques.size };
        };
        // El clic que el navegador sintetiza al soltar caería sobre el menú
        // recién abierto (y lo cerraría): se traga (useMantenerPresionado).
        const abrirAccionesCelda = (clave, x, y) => {
            if (soloLecturaRef.current) {
                // Paso del riego: el menú es el del riego de ese cultivo.
                if (!menuRiegoRef.current) return;
                navigator.vibrate?.(8);
                tragarClicAlSoltar();
                menuRiegoRef.current(clave, x, y);
                return;
            }
            navigator.vibrate?.(8);
            tragarClicAlSoltar();
            fijadaRef.current = clave;
            setCeldaFijada(clave);
            setUltimaCelda(clave);
            menuDeCeldaRef.current?.(clave, x, y);
        };
        const abrirMenuDelMapa = (x, y) => {
            if (soloLecturaRef.current) return;
            navigator.vibrate?.(8);
            tragarClicAlSoltar();
            menuDelMapaRef.current?.(x, y);
        };

        // `fijar = false`: lo usa el ARRASTRE de pintado (ver `alMover`, los
        // dos sitios que llaman con esto en `false`) — mientras se pinta un
        // TRAZO por varios mecates seguidos, cada uno de esos mecates NO
        // debe fijarse ni soltar el que ya estuviera fijado: sin esto,
        // "Partir"/"Quitar" (que solo tienen sentido para UN mecate elegido
        // a propósito) aparecían y cambiaban de mecate en cada paso del
        // arrastre, y de paso el toggle de "tocar el ya fijado lo suelta"
        // podía cortar el trazo a medias si el arrastre pasaba dos veces
        // por el mismo mecate. Reportado tal cual: "'Quitar' y 'Partir
        // mecate' no debería[n] estar habilitados... esos elementos no
        // deberían salir si mantengo presionado mucho tiempo... es
        // básicamente la acción para pintar varios mecates de un cultivo".
        // El toque SUELTO de siempre (`alSubir`, sin arrastre) sigue
        // fijando normal — es la única vía real para llegar a "Partir"/
        // "Quitar".
        const pintarEn = (ev, { fijar = true } = {}) => {
            const clave = celdaEnPunto(ev.clientX, ev.clientY);
            if (clave === null) {
                if (fijar) {
                    // Toque en tierra sin mecate: suelta lo que hubiera
                    // fijado, que es la forma natural de "quitar la
                    // selección".
                    fijadaRef.current = null;
                    setCeldaFijada(null);
                }
                setUltimaCelda(null);
                return;
            }

            setUltimaCelda(clave);
            if (fijar) {
                // Un toque FIJA el mecate: se queda señalado aunque el
                // puntero se vaya. Sin esto, alejar el ratón borraba la
                // selección y con ella el botón "Partir", así que era
                // imposible llegar a pulsarlo.
                //
                // Y tocar el que YA está fijado lo SUELTA: es el mismo
                // gesto de ida y vuelta que los chips de cultivo, y sin él
                // la única forma de deseleccionar era tocar fuera de la
                // parcela, que no es evidente.
                if (fijadaRef.current === clave) {
                    fijadaRef.current = null;
                    setCeldaFijada(null);
                    setUltimaCelda(null);
                    return;
                }
                fijadaRef.current = clave;
                setCeldaFijada(clave);
            }

            // SIN PINCEL no se pinta: solo se señala qué mecate hay bajo el
            // dedo (`setUltimaCelda` de arriba, que es lo que alimenta la
            // ficha flotante con sus medidas). Es el estado en el que se puede
            // mirar el reparto sin miedo a estropearlo de un roce.
            if (pincelRef.current === null) return;

            const actual = celdasRef.current;
            if (actual[clave] === pincelRef.current) return; // ya está así: no re-renderizar

            // Primer mecate que este TRAZO de verdad pinta: se guarda el
            // estado de ANTES para deshacer, una sola vez por arrastre (no
            // por mecate) — ver `trazoIniciadoRef` y su reseteo en
            // `alBajar`/`soltarGesto`.
            if (!trazoIniciadoRef.current) {
                trazoIniciadoRef.current = true;
                onAntesDeCambiarRef.current?.();
            }

            // ── FORMA FUNCIONAL, no el objeto ya armado ─────────────────────
            //
            // Arrastrar rápido por varios mecates dispara `pintarEn` varias
            // veces antes de que React llegue a confirmar el render que
            // actualiza `celdasRef` (el efecto que lo hace corre DESPUÉS del
            // commit, no en el mismo turno) — dos `pointermove` seguidos en
            // la misma tanda ven el MISMO `celdasRef.current` desactualizado.
            // Mandando el objeto ya armado (`{...actual, [clave]: ...}`), la
            // segunda llamada pisaba el estado con una copia que no incluía
            // lo que la primera acababa de pintar: un mecate pintado y
            // perdido en el mismo arrastre sin ningún error, que es parte de
            // lo reportado como "retraso al pintar... como si algo fallara".
            //
            // Con la forma funcional cada actualización parte del `prev` que
            // React tenga en ESE momento —el de la anterior ya aplicada,
            // aunque las dos hayan salido en la misma tanda—, así que ningún
            // mecate se pierde por el orden en que lleguen los eventos.
            const pincelActual = pincelRef.current;
            onCambioRef.current((prev) => (
                prev[clave] === pincelActual ? prev : { ...prev, [clave]: pincelActual }
            ));
        };

        const soltarGesto = () => {
            if (!gesto) return;
            clearTimeout(gesto.temporizador);
            lienzo.classList.remove('pintor__lienzo--moviendo');
            lienzo.releasePointerCapture?.(gesto.pointerId);
            gesto = null;
            gestoActivoRef.current = false;
        };

        const alBajar = (ev) => {
            if (ev.pointerType === 'touch') {
                toques.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
                if (toques.size >= 2) {
                    // Segundo dedo: cámara. Nada se pintó todavía (ver
                    // ESPERA_SEGUNDO_DEDO_MS), así que no hay que deshacer.
                    soltarGesto();
                    dosDedos = medioDeToques();
                    lienzo.classList.add('pintor__lienzo--moviendo');
                    return;
                }
            }
            // Nuevo gesto de puntero: todavía no pintó nada, así que el
            // próximo `pintarEn` que sí mute algo tiene que abrir un paso de
            // deshacer nuevo (ver `trazoIniciadoRef`).
            trazoIniciadoRef.current = false;

            // ── RATÓN: el botón central ARRASTRA (mueve la cámara) ──────────
            //
            // Con ratón, sostener el botón quieto 280 ms antes de arrastrar es
            // antinatural: la mano tiende a salir disparada en cuanto pulsa.
            // Espacio+arrastrar (más abajo) resuelve eso, pero pide las dos
            // manos. El botón central es el atajo explícito de todo editor de
            // escritorio para "mover sin esperar".
            //
            // El DERECHO se deja libre a propósito: es el que usa MapLibre de
            // forma nativa para GIRAR/inclinar la cámara (mismo gesto que en
            // el mapa grande — `dragRotate` sigue encendido, ver el efecto de
            // "configurar la cámara" más abajo). Antes este manejador también
            // capturaba el botón derecho para arrastrar, y como
            // `preventDefault()` en `pointerdown` suprime el `mousedown` de
            // compatibilidad que el rotador nativo de MapLibre necesita, el
            // clic derecho dejaba de girar la cámara SOLO mientras se estaba
            // repartiendo (reportado: funciona en el mapa grande pero no acá).
            if (ev.pointerType === 'mouse' && ev.button === 1) {
                if (gesto) return;
                lienzo.setPointerCapture?.(ev.pointerId);
                gesto = { modo: 'mover', pointerId: ev.pointerId, x0: ev.clientX, y0: ev.clientY, xUlt: ev.clientX, yUlt: ev.clientY };
                gestoActivoRef.current = true;
                lienzo.classList.add('pintor__lienzo--moviendo');
                ev.preventDefault();
                return;
            }
            if (ev.pointerType === 'mouse' && ev.button !== 0) return; // el resto (incluido el derecho), se lo queda MapLibre

            // ── UN SEGUNDO DEDO CANCELA EL PINCEL ───────────────────────────
            //
            // Dos dedos en el mapa nunca quieren decir pintar: quieren decir
            // acercar, girar o inclinar, y de eso se encarga MapLibre. Si el
            // gesto del pincel siguiera vivo, nuestro `panBy` estaría peleando
            // con el pellizco de MapLibre por la misma cámara, y además el dedo
            // que ya estaba abajo seguiría pintando mecates mientras la otra
            // mano solo quería encuadrar.
            //
            // Se suelta sin pintar nada —ni siquiera lo que hubiera hecho un
            // toque limpio— porque en cuanto aparece el segundo dedo, el
            // primero deja de ser un toque y pasa a ser la mitad de un gesto
            // de cámara.
            if (gesto) {
                soltarGesto();
                return;
            }

            lienzo.setPointerCapture?.(ev.pointerId);
            gesto = { modo: 'indeciso', pointerId: ev.pointerId, x0: ev.clientX, y0: ev.clientY, xUlt: ev.clientX, yUlt: ev.clientY };
            // Desde aquí y hasta soltar, el hover se calla (ver su efecto).
            gestoActivoRef.current = true;

            // ── FUERA DE LA PARCELA, ARRASTRAR MUEVE Y YA ───────────────────
            //
            // Sostener-y-luego-arrastrar existe para resolver una ambigüedad:
            // con un cultivo armado, arrastrar SOBRE la parcela ya significa
            // pintar. Fuera de ella no hay ambigüedad ninguna —no hay mecate
            // que pintar— así que cobrar los 280 ms era cobrarlos por nada.
            //
            // Y con el dedo eso se notaba mucho más que con el ratón: se
            // reportó que "los toques y mantener presión están muy separados"
            // en táctil, y que mover desde lejos de la parcela no debería
            // bloquear. Aquí el paneo arranca en el primer píxel.
            //
            // Un toque LIMPIO fuera sigue soltando la selección: `alSubir`
            // mira si el puntero llegó a moverse, no en qué modo acabó.
            if (celdaEnPunto(ev.clientX, ev.clientY) === null) {
                gesto.modo = 'mover';
                lienzo.classList.add('pintor__lienzo--moviendo');
                // Con el dedo, sostener QUIETO en la tierra abre lo del mapa
                // (vista, rejilla): en táctil no hay barra de botones.
                if (ev.pointerType === 'touch') {
                    gesto.temporizador = setTimeout(() => {
                        if (!gesto || Math.hypot(gesto.xUlt - gesto.x0, gesto.yUlt - gesto.y0) > UMBRAL_PX) return;
                        const { x0, y0 } = gesto;
                        soltarGesto();
                        abrirMenuDelMapa(x0, y0);
                    }, MANTENER_MENU_MS);
                }
                return;
            }

            // ── SIN PINCEL: arrastrar mueve, y punto ────────────────────────
            //
            // El gesto de "sostener quieto y luego arrastrar" existe porque con
            // un cultivo armado el arrastre YA significa pintar, y hacía falta
            // una vía para desplazar sin soltar la herramienta. Sin cultivo
            // elegido esa ambigüedad no existe: no hay nada que pintar, así que
            // arrastrar solo puede querer decir mover.
            //
            // Obligar igualmente a sostener era el problema en escritorio: con
            // trackpad, un arrastre suave nunca llega a los 280 ms quieto, así
            // que el mapa no se movía y había que hacer una pulsación firme
            // —lo que se siente como tener que "clicar fuerte" o dos veces—.
            //
            // La decisión NO se toma aquí sino en el primer movimiento (ver
            // `alMover`): al bajar el puntero todavía no se sabe si esto va a
            // ser un arrastre o un toque limpio, y un toque limpio sin pincel
            // sigue sirviendo para SEÑALAR el mecate y ver sus medidas.
            if (espacioRef.current) {
                // Espacio ya estaba presionado: es "mover" de una, sin
                // esperar el temporizador. Se respeta aunque la cámara esté
                // bloqueada: es una tecla explícita, no la ambigüedad de un
                // dedo quieto, así que no es lo que el bloqueo apaga.
                gesto.modo = 'mover';
                lienzo.classList.add('pintor__lienzo--moviendo');
                return;
            }
            // Con la cámara BLOQUEADA, este temporizador no se arma —
            // NUNCA, haya o no pincel armado. `gesto` se queda 'indeciso'
            // hasta que de verdad se mueva, y ahí `alMover` decide (ver el
            // chequeo de candado que hay también en la rama "SIN PINCEL",
            // más abajo).
            //
            // Antes solo se comprobaba con un pincel armado
            // (`&& pincelRef.current !== null`): SIN pincel, este
            // temporizador se armaba igual con el candado puesto, y aunque
            // en la práctica `alMover` decidía antes de que el temporizador
            // llegara a disparar (ver esa rama), el lienzo SÍ llegaba a
            // marcarse con la clase de "moviendo" — una promesa visual de
            // que arrastrar iba a mover la cámara, con el candado puesto.
            // Reportado tal cual: "no sirve el candado en ningún caso,
            // mouse o touch" — el hueco de verdad estaba en `alMover` (ver
            // ahí), pero este chequeo quedaba corto para lo mismo.
            // Con el dedo, sostener ya no es "mover" (eso lo hacen dos
            // dedos): abre las acciones del mecate.
            if (ev.pointerType === 'touch') {
                gesto.tactil = true;
                gesto.t0 = performance.now();
                gesto.temporizador = setTimeout(() => {
                    if (gesto?.modo !== 'indeciso') return;
                    const { x0, y0 } = gesto;
                    const clave = celdaEnPunto(x0, y0);
                    soltarGesto();
                    if (clave !== null) abrirAccionesCelda(clave, x0, y0);
                }, MANTENER_MENU_MS);
                return;
            }
            if (camaraBloqueadaRef.current) return;
            gesto.temporizador = setTimeout(() => {
                if (gesto?.modo === 'indeciso') {
                    gesto.modo = 'mover';
                    lienzo.classList.add('pintor__lienzo--moviendo');
                }
            }, UMBRAL_MS);
        };

        const alMover = (ev) => {
            if (ev.pointerType === 'touch' && toques.has(ev.pointerId)) {
                toques.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
                // Dos dedos: la cámara es de MapLibre (`panearConDosDedos`);
                // aquí solo se evita pintar.
                if (dosDedos) return;
            }
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            if (gesto.modo === 'indeciso') {
                const dx = ev.clientX - gesto.x0;
                const dy = ev.clientY - gesto.y0;
                if (Math.hypot(dx, dy) <= UMBRAL_PX) return; // quieto: sigue indeciso
                // Un dedo con pincel: se espera un instante por si llega el
                // segundo (entonces es cámara y no se pinta nada).
                if (gesto.tactil && pincelRef.current !== null
                    && performance.now() - gesto.t0 < ESPERA_SEGUNDO_DEDO_MS) return;
                clearTimeout(gesto.temporizador);

                // Sin pincel, un arrastre solo puede ser MOVER: no hay nada que
                // pintar. Se decide aquí, en el primer movimiento, y no al
                // bajar el puntero, para que un toque limpio siga señalando el
                // mecate (ver `alSubir`).
                //
                // ── EXCEPTO con la cámara bloqueada ──────────────────────
                //
                // Esta rama nunca miraba `camaraBloqueadaRef`: sin pincel
                // armado, un arrastre se volvía "mover" siempre, candado
                // puesto o no. Era el hueco real detrás de "no sirve el
                // candado en ningún caso, mouse o touch" — el candado sí
                // apagaba `dragRotate`/`touchZoomRotate`/`touchPitch`/
                // `keyboard` (los gestos NATIVOS de MapLibre), pero el
                // paneo de ESTE pincel es manual (`dragPan` está apagado
                // siempre, se hace con `panBy` aquí abajo) y nunca se le
                // preguntó al candado. En cuanto no había un cultivo
                // elegido —que es el estado normal entre una pincelada y
                // otra, o simplemente al entrar— arrastrar volvía a mover
                // la cámara como si el candado no existiera.
                //
                // Bloqueada, el arrastre sin pincel se queda sin hacer
                // nada (ni mueve ni pinta, porque no hay qué pintar): se
                // queda 'indeciso' para siempre mientras dure ESTE gesto,
                // y el toque SUELTO al final (`alSubir`) sigue señalando
                // el mecate igual, eso no depende de esto. El chequeo va
                // DENTRO de esta rama y no antes: con pincel armado el
                // candado no debe tocar nada de esto, es pintar sin
                // condición (esa es la otra rama, más abajo).
                if (pincelRef.current === null) {
                    if (camaraBloqueadaRef.current) return;
                    gesto.modo = 'mover';
                    lienzo.classList.add('pintor__lienzo--moviendo');
                    gesto.xUlt = ev.clientX;
                    gesto.yUlt = ev.clientY;
                    return;
                }

                // Con pincel: se movió antes de sostenerse, arrastre franco,
                // es pintar. `fijar: false` — ver el porqué largo junto a
                // `pintarEn`: un TRAZO no fija mecates uno por uno.
                gesto.modo = 'pintar';
                // Lo recorrido durante la espera del segundo dedo no se
                // pierde: se pinta también el mecate donde se apoyó.
                if (gesto.tactil) pintarEn({ clientX: gesto.x0, clientY: gesto.y0 }, { fijar: false });
                pintarEn(ev, { fijar: false });
                return;
            }
            if (gesto.modo === 'pintar') { pintarEn(ev, { fijar: false }); return; }
            // 'mover': desplaza la cámara por el delta desde el último punto.
            const dx = ev.clientX - gesto.xUlt;
            const dy = ev.clientY - gesto.yUlt;
            gesto.xUlt = ev.clientX;
            gesto.yUlt = ev.clientY;
            mapa.panBy([-dx, -dy], { duration: 0 });
        };

        const alSubir = (ev) => {
            if (ev.pointerType === 'touch' && toques.delete(ev.pointerId) && dosDedos) {
                // El dedo que quede no empieza nada nuevo hasta levantarse.
                if (toques.size < 2) {
                    dosDedos = null;
                    lienzo.classList.remove('pintor__lienzo--moviendo');
                }
                return;
            }
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            clearTimeout(gesto.temporizador);
            // Un toque QUIETO pinta esa celda (o suelta la selección, si fue
            // fuera de la parcela), como siempre. Se mira el recorrido y no el
            // modo: desde que el paneo fuera de la parcela arranca ya en
            // 'mover', mirar el modo se habría comido todos esos toques.
            const quieto = Math.hypot(ev.clientX - gesto.x0, ev.clientY - gesto.y0) <= UMBRAL_PX;
            // Un clic de botón central quieto no pinta ni deselecciona: ese
            // botón aquí solo sirve para arrastrar, y usarlo también para
            // señalar sería darle dos significados al mismo gesto. (El
            // derecho ni siquiera llega hasta aquí: ya no abre gesto, ver
            // `alBajar`.)
            if (quieto && ev.button === 0) pintarEn(ev);
            soltarGesto();
        };

        // ── TRACKPAD: dos dedos deslizando DESPLAZAN, no acercan ────────────
        //
        // Es la convención de todo mapa y todo lienzo de escritorio (Mapas,
        // Figma): dos dedos deslizando mueven el plano, y para acercar se
        // pellizca. MapLibre, en cambio, trata CUALQUIER rueda como zoom, así
        // que en un portátil el gesto natural de desplazar acababa dando
        // saltos de escala.
        //
        // Distinguir trackpad de rueda de ratón no tiene API, así que se hace
        // por la forma del evento, que es lo mismo que hace MapLibre por
        // dentro: una rueda de ratón entrega saltos ENTEROS y solo en vertical;
        // un trackpad entrega valores fraccionarios y casi siempre con algo de
        // desplazamiento horizontal. Si la lectura falla, lo que pasa es que el
        // gesto acerca en vez de desplazar — recuperable de inmediato, no un
        // estado roto.
        //
        // El pellizco del trackpad llega como rueda con `ctrlKey` (así lo
        // traducen los navegadores): ese se le deja a MapLibre, que ya lo hace
        // bien. Y `stopPropagation` basta para quitárselo porque MapLibre
        // escucha en el contenedor, que es el padre del lienzo.
        const alRueda = (ev) => {
            if (ev.ctrlKey) return;                       // pellizco: zoom, de MapLibre
            if (ev.deltaMode !== 0) return;               // saltos por líneas: rueda de ratón
            if (ev.deltaX === 0 && Number.isInteger(ev.deltaY)) return; // rueda de ratón
            ev.preventDefault();
            ev.stopPropagation();
            mapa.panBy([ev.deltaX, ev.deltaY], { duration: 0 });
        };

        // El botón derecho gira la cámara (nativo de MapLibre, ver `alBajar`),
        // así que su menú sobra: aparecería justo al empezar a girar.
        const alMenuContextual = (ev) => ev.preventDefault();

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        lienzo.addEventListener('wheel', alRueda, { passive: false });
        lienzo.addEventListener('contextmenu', alMenuContextual);
        // También en `window`: si el gesto se corta fuera del lienzo (el dedo
        // sale, el navegador cancela el puntero) sin esto se quedaría pintando
        // para siempre. Es el mismo fallo que tuvo la pastilla de pestañas.
        window.addEventListener('pointerup', alSubir, true);
        window.addEventListener('pointercancel', alSubir, true);

        return () => {
            if (gesto) clearTimeout(gesto.temporizador);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            lienzo.removeEventListener('wheel', alRueda);
            lienzo.removeEventListener('contextmenu', alMenuContextual);
            window.removeEventListener('pointerup', alSubir, true);
            window.removeEventListener('pointercancel', alSubir, true);
        };
    }, [mapa, celdaEnPunto, ajustandoRejilla]);

    // ── Ajustar SOLO la rejilla, sin mover el contorno ───────────────────────
    //
    // Mismo mecanismo que "Ajustar rejilla" en pages/MapPage.jsx (mismo
    // cálculo de ángulo por `atan2`, mismo chip de grados) — la diferencia
    // es que ahí escribe `anguloRejillaTrazo`, aquí sube el cambio con
    // `onCambiarAngulo` a NuevaParcelaModal.jsx, que es quien de verdad
    // posee `angulo` en este paso.
    const anguloRef = useRef(angulo);
    useEffect(() => { anguloRef.current = angulo; }, [angulo]);
    useEffect(() => {
        if (!mapa || !ajustandoRejilla) return undefined;
        const lienzo = mapa.getCanvas();
        mapa.dragPan.disable();

        const anguloDe = ([lng, lat], [lngC, latC], mLng, mLat) =>
            Math.atan2((lat - latC) * mLat, (lng - lngC) * mLng);

        let chip = null;
        const quitarChip = () => {
            if (!chip) return;
            const actual = chip;
            chip = null;
            actual.pastilla.classList.remove('vertice-rotulo--entra');
            actual.pastilla.classList.add('rejilla-angulo--sale');
            setTimeout(() => actual.marcador.remove(), 220);
        };
        const crearChip = () => {
            quitarChip();
            const el = document.createElement('div');
            el.className = 'vertice-rotulo-ancla';
            const pastilla = document.createElement('div');
            pastilla.className = 'vertice-rotulo rejilla-angulo vertice-rotulo--entra';
            el.appendChild(pastilla);
            const numero = document.createElement('span');
            numero.className = 'vertice-rotulo__n';
            pastilla.appendChild(numero);
            const marcador = new maplibregl.Marker({
                element: el, anchor: 'bottom',
                // Mismo ajuste que en MapPage.jsx: más arriba para no
                // quedar pegado justo sobre el vértice.
                offset: [0, -52],
                opacityWhenCovered: '1', pitchAlignment: 'viewport',
            }).setLngLat(vertices[0]).addTo(mapa);
            chip = { marcador, pastilla, numero };
        };
        const actualizarChip = (anguloRad) => {
            if (!chip) return;
            // Normalizado a [0, 360) — ver el mismo ajuste en MapPage.jsx.
            const grados = Math.round((((anguloRad * 180) / Math.PI) % 360 + 360) % 360);
            chip.numero.textContent = `${grados}°`;
        };

        let gesto = null; // { pointerId, centro, mLng, mLat, anguloInicio, anguloBase }
        const alBajar = (ev) => {
            if (gesto) return;
            const rect = lienzo.getBoundingClientRect();
            const { lng, lat } = mapa.unproject([ev.clientX - rect.left, ev.clientY - rect.top]);
            if (!pointInRing(lng, lat, vertices)) return;
            // Aquí NO se avisa nada: arrastrar es justo girar la rejilla, lo
            // que se vino a hacer. El aviso salía en cada arrastre y, arriba,
            // tapaba la ✓ que lo termina (reportado). Se avisa solo si se
            // intenta PINTAR mientras tanto (paleta, más abajo); la pista
            // del paso ya dice cómo terminar.
            lienzo.setPointerCapture?.(ev.pointerId);
            gestoActivoRef.current = true;
            const centro = centroDe(vertices);
            const mLat = metrosPorGradoLat(centro[1]);
            const mLng = metrosPorGradoLng(centro[1]);
            gesto = {
                pointerId: ev.pointerId,
                centro, mLng, mLat,
                anguloInicio: anguloDe([lng, lat], centro, mLng, mLat),
                anguloBase: anguloRef.current,
            };
            crearChip();
            actualizarChip(gesto.anguloBase);
            ev.preventDefault();
        };
        const alMover = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            const rect = lienzo.getBoundingClientRect();
            const { lng, lat } = mapa.unproject([ev.clientX - rect.left, ev.clientY - rect.top]);
            const anguloActual = anguloDe([lng, lat], gesto.centro, gesto.mLng, gesto.mLat);
            const anguloNuevo = gesto.anguloBase + (anguloActual - gesto.anguloInicio);
            onCambiarAngulo?.(anguloNuevo);
            actualizarChip(anguloNuevo);
        };
        const alSoltar = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            lienzo.releasePointerCapture?.(ev.pointerId);
            gesto = null;
            gestoActivoRef.current = false;
            quitarChip();
        };

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        window.addEventListener('pointerup', alSoltar, true);
        window.addEventListener('pointercancel', alSoltar, true);

        return () => {
            // Vuelve al estado del PINTOR, no a `dragPan` entero: encenderlo
            // aquí hacía que, tras ajustar la rejilla, un dedo moviera el
            // mapa en vez de pintar.
            mapa.dragPan.disable();
            panearConDosDedos(mapa, !camaraBloqueadaRef.current);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            window.removeEventListener('pointerup', alSoltar, true);
            window.removeEventListener('pointercancel', alSoltar, true);
            gestoActivoRef.current = false;
            quitarChip();
        };
    }, [mapa, ajustandoRejilla, vertices, onCambiarAngulo]);

    // ── Remedir al cambiar de tamaño ────────────────────────────────────────
    //
    // El mapa se crea mientras el modal todavía está ANIMANDO su entrada, así
    // que mide el contenedor a un tamaño que no es el definitivo: el lienzo
    // quedaba cortado, con una franja en blanco a un lado (reportado con
    // captura). Un ResizeObserver sobre el contenedor lo arregla para todos los
    // casos —apertura del modal, giro del aparato, cambio de ventana— sin tener
    // que acertar el momento exacto.
    useEffect(() => {
        if (!mapa) return;
        const caja = contenedorRef.current;
        if (!caja) return;
        const ro = new ResizeObserver(() => reajustarMapa(mapa));
        ro.observe(caja);
        // Una pasada de entrada: si el observer llega tarde, el mapa ya nació
        // con la medida mala y nadie la corregiría.
        reajustarMapa(mapa);
        return () => ro.disconnect();
    }, [mapa]);

    // ── El mini-mapa NO arrastra la hoja ─────────────────────────────────────
    //
    // El alta de parcela es una hoja de Ionic que se baja arrastrando (ver
    // NuevaParcelaModal.jsx). Eso está bien en el resto del formulario, pero
    // aquí no: se reportó que al intentar mover el mapa o cambiar el ángulo de
    // cámara, el gesto lo tomaba la hoja y el modal se venía abajo. Dentro del
    // mapa, arrastrar significa MAPA, siempre — no hay ambigüedad que resolver.
    //
    // El gesto de hoja de Ionic (@ionic/core, utils/gesture/pointer-events.js)
    // se engancha al contenedor del modal escuchando `touchstart` y `mousedown`
    // —los de movimiento van al documento, no aquí—. Cortando la propagación de
    // esos dos en el contenedor del mapa, el gesto de la hoja no llega a
    // arrancar nunca desde dentro.
    //
    // En la fase de BURBUJA, no en la de captura: así MapLibre, que escucha en
    // elementos de más adentro, ya recibió el evento y sigue funcionando igual.
    // Y se cortan solo los de INICIO: los `mousemove`/`mouseup` del arrastre
    // MapLibre los registra en el documento, y cortarlos aquí rompería el
    // paneo.
    useEffect(() => {
        const caja = contenedorRef.current;
        if (!caja) return undefined;
        const frenar = (ev) => ev.stopPropagation();
        caja.addEventListener('mousedown', frenar);
        caja.addEventListener('touchstart', frenar);
        return () => {
            caja.removeEventListener('mousedown', frenar);
            caja.removeEventListener('touchstart', frenar);
        };
    }, []);

    // ── Configurar la cámara y los controles del mapa PRESTADO ──────────────
    // Antes vivía en `onReady` de un <MapView> propio; ahora se dispara en
    // cuanto `mapa` (prop, la instancia compartida) está disponible — MISMO
    // contenido, salvo dos cosas nuevas que antes no hacían falta (el mapa
    // entero se destruía al salir; ahora sobrevive y hay que devolverlo
    // limpio):
    //
    //   1. Se capturan los valores de ANTES (min/maxZoom) para restaurarlos
    //      al desmontar, en vez de sobreescribirlos para siempre.
    //   2. El zoom y el compás ya no se añaden aquí: se reusa el que trae el
    //      lienzo prestado, y quien lo muda de esquina es MapView. Ver el
    //      comentario largo dentro de `configurar`.
    useEffect(() => {
        if (!mapa) return undefined;
        let cancelado = false;
        // Una sola vez: el ResizeObserver de abajo reintenta hasta que la
        // caja tiene tamaño, pero no debe re-encuadrar cada vez que el
        // usuario gire el aparato a mitad del reparto.
        let configurado = false;
        const zoomMinAntes = mapa.getMinZoom();
        // Inclinar con dos dedos (`touchPitch`): se devuelve COMO ESTABA. En
        // el mapa grande viene encendido (es el valor por defecto de
        // MapLibre); apagarlo "porque venía apagado" lo dejaba muerto para
        // siempre tras dimensionar (reportado).
        const touchPitchAntes = mapa.touchPitch.isEnabled();
        const zoomMaxAntes = mapa.getMaxZoom();
        // Cenital mientras se reparte: al EDITAR llegaba la cámara del mapa
        // grande (55° de inclinación), los mecates salían escorzados y
        // pintarlos con el dedo era imposible. Se bloquea la inclinación y
        // se devuelve al salir (como el zoom).
        const pitchMaxAntes = mapa.getMaxPitch();

        const configurar = () => {
            if (cancelado) return;
            // Una sola vez DE VERDAD. `configurado` solo se consultaba desde
            // el ResizeObserver, no aquí: si el observador se adelantaba a
            // los dos cuadros de margen, la pasada del `requestAnimationFrame`
            // volvía a entrar y se encuadraba —y ahora también se añadiría el
            // control de zoom— por segunda vez.
            if (configurado) return;
            // ── Nada de encuadrar sobre una caja de tamaño cero ──────────
            //
            // Al EDITAR se llega desde Mis Parcelas con `router.push('/map')`
            // y el modal se abre de inmediato: el lienzo puede estar todavía
            // oculto por el router de Ionic, y entonces mide 0x0.
            //
            // `fitBounds` calcula el zoom a partir del tamaño del
            // contenedor, así que con 0x0 devuelve -Infinity. Eso solo sería
            // feo si acabara ahí, pero DOS LÍNEAS DESPUÉS ese zoom se usa
            // para fijar el rango:
            //
            //     setMinZoom(max(10, -Infinity - 0.75))  ->  10
            //     setMaxZoom(min(22, -Infinity + 5))     ->  -Infinity
            //
            // maxZoom por debajo de minZoom deja el mapa ENCERRADO: se veía
            // plano, sin relieve y sin responder al zoom, y solo se
            // recomponía al girar o hacer zoom a mano —porque eso fuerza un
            // resize de verdad—. Al cerrar, el `jumpTo` de vuelta de
            // MapPage.jsx también salía recortado por ese rango, y el mapa
            // principal quedaba en una posición que nadie había pedido.
            //
            // Así que se espera. El ResizeObserver de más abajo vuelve a
            // llamar aquí en cuanto la caja tenga tamaño real.
            const caja = mapa.getContainer();
            if (!caja || caja.clientWidth <= 0 || caja.clientHeight <= 0) return;

            // Y sin polígono no hay nada que encuadrar. Al editar, los
            // vértices pueden llegar un render después de que el pintor se
            // monte; encuadrar sobre una lista vacía da el mismo -Infinity
            // por otro camino.
            if (!Array.isArray(vertices) || vertices.length < 3) return;
            configurado = true;
            requestAnimationFrame(() => { if (!cancelado) setEncuadrado(true); });
            // El portal (MapView.jsx::portalDestino) puede tardar un par de
            // cuadros en terminar de mover el lienzo Y redimensionarlo al
            // tamaño final del recuadro — `fitBounds` calcula el zoom en
            // base al tamaño ACTUAL del contenedor, así que si se llamara
            // antes de tiempo saldría con el tamaño viejo (página completa)
            // en vez del recuadro chico del pintor. Se fuerza un resize
            // aquí mismo, por si acaso, antes de encuadrar.
            reajustarMapa(mapa);

            // Encuadre al polígono con margen: el alta se abre viendo la
            // parcela entera, no donde estuviera mirando el mapa principal.
            const lngs = vertices.map((v) => v[0]);
            const lats = vertices.map((v) => v[1]);
            // Cenital al entrar (al editar llegaba la cámara del mapa grande a
            // 55°), pero se PUEDE inclinar con dos dedos: pedido.
            mapa.jumpTo({ pitch: 0 });
            mapa.fitBounds(
                [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                { padding: 36, duration: 0, maxZoom: 20 },
            );

            // Rango de zoom DINÁMICO, centrado en el zoom que ESTE encuadre
            // acaba de calcular — no un rango fijo igual para cualquier
            // parcela. Con un rango fijo (14-20) una parcela grande se veía
            // bien, pero una chica (unas decenas de m², como una esquina de
            // milpa) dejaba alejar tanto que se perdía como un punto
            // minúsculo en medio de la selva — reportado con captura ("zoom
            // out exagerado... debe ser dinámico en base a lo
            // seleccionado"). Se lee DESPUÉS de `fitBounds`: con
            // `duration: 0` la cámara ya está en su posición final, sin
            // esperar animación, así que `getZoom()` da el zoom que esta
            // parcela en concreto necesita.
            //
            // El margen hacia AFUERA es más CHICO que hacia adentro (+5) a
            // propósito: alejar demasiado seguía perdiendo la parcela entre
            // las vecinas del pueblo. Se ajustó DOS veces con capturas de
            // referencia (primero -3, después -1.5, las dos seguían dejando
            // alejar de más) hasta -0.75 — acercar de más nunca pierde la
            // parcela de vista, solo la agranda, así que ahí hay más margen
            // sin castigar nada.
            //
            // `Number.isFinite` como último cinturón: si por cualquier otro
            // camino el zoom saliera no finito, se deja el rango como
            // estaba en vez de encerrar el mapa. Un rango de más es una
            // molestia; un rango invertido lo deja inservible.
            //
            // 2026-09-30: el mismo rango en repartir, riego y pozo
            // (`rangoZoomAsistente`, utils/mecates.js), pedido explícito tras
            // probarlo en móvil — con la cámara cenital la parcela ya no se
            // pierde entre las vecinas al alejar 2 niveles.
            const zoomIdeal = mapa.getZoom();
            if (Number.isFinite(zoomIdeal)) {
                const rango = rangoZoomAsistente(zoomIdeal, mapa.getCenter().lat);
                mapa.setMinZoom(rango.min);
                mapa.setMaxZoom(rango.max);
            }

            // `dragPan` de MapLibre se queda APAGADO siempre: el paneo lo
            // hace a mano el efecto de más arriba (`panBy`, tras mantener
            // presionado), porque dragPan solo reacciona al pointerdown
            // original y aquí la decisión de "esto es un paneo" se toma más
            // tarde, a mitad del gesto. `dragRotate`/`touchZoomRotate`
            // normalmente SÍ se dejan encendidos: un segundo dedo (girar/
            // inclinar) nunca es ambiguo con pintar, así que no compite con
            // el pincel y no necesita el mismo truco.
            //
            // PERO con la cámara BLOQUEADA (botón del candado), estos dos
            // también se apagan. Reportado tal cual: con el candado puesto
            // "sigue pudiendo desplazarme, se mueve la cámara y rotar,
            // tanto touch como mouse" — el candado solo tapaba la
            // ambigüedad de "dedo quieto" del pincel (ver
            // `camaraBloqueadaRef` más abajo), nunca el giro nativo de
            // MapLibre (clic derecho en ratón, dos dedos en táctil), que
            // sigue siendo "mover la cámara" para quien lo pidió. Se lee
            // aquí y no solo en el efecto del candado porque ESTE efecto
            // también corre solo (cuando cambia `vertices`) y sin este
            // chequeo los volvería a encender por su cuenta, pisando el
            // candado si ya estaba puesto.
            mapa.dragPan.disable();
            panearConDosDedos(mapa, !camaraBloqueadaRef.current);
            // Dos dedos arrastrando en vertical = INCLINAR la cámara.
            //
            // `touchZoomRotate` cubre pellizco y giro, pero NO el ángulo: ese
            // es un manejador aparte en MapLibre (`touchPitch`) y venía
            // apagado, así que en el teléfono solo se podía desplazar el mapa
            // (reportado: "si meto los dos dedos no puedo mover el ángulo de la
            // cámara, solo puedo desplazar").
            //
            // No compite con el pincel: pintar es de UN dedo y esto pide dos.
            // Y sin `touch-action: none` en el contenedor no llega NADA de esto:
            // MapLibre lo aplica por clases según los manejadores encendidos, y
            // apagar dragPan deja el contenedor cediéndole los dos dedos al
            // navegador. Se corrige en PintorMecates.css — ver el comentario
            // largo al final del archivo.
            //
            // `touchPitch` va CON el candado, no aparte: se quedaba fuera de
            // este `if` (encendido siempre, incondicional) y por eso "a veces
            // falla" el candado — con dos dedos, inclinar seguía moviendo la
            // cámara aunque `dragRotate`/`touchZoomRotate` ya estuvieran
            // apagados. Reportado con captura del botón en su estado
            // bloqueado.
            //
            // `keyboard` también: flechas desplazan y Shift+flechas giran/
            // inclinan, y ese manejador nunca se tocaba aquí — con el
            // lienzo enfocado (un clic cualquiera ya lo enfoca), el teclado
            // seguía moviendo la cámara con el candado puesto. Reportado:
            // "pasa también con..." — no es un gesto de dedo/ratón, es el
            // mismo hueco por otra vía.
            if (camaraBloqueadaRef.current) {
                mapa.dragRotate.disable();
                mapa.touchZoomRotate.disable();
                mapa.touchPitch.disable();
                mapa.keyboard.disable();
            } else {
                mapa.dragRotate.enable();
                mapa.touchZoomRotate.enable();
                mapa.touchPitch.enable();
                mapa.keyboard.enable();
            }

            // Zoom +/- y compás — antes solo se podía hacer zoom con
            // pellizco/rueda, sin ningún control visible (reportado: "en el
            // mapa anexa poner hacer zoom in zoom out y mover la cámara en
            // el ángulo"). Directo sobre la instancia, no vía la prop
            // `navControl` de MapView: esa prop trae TAMBIÉN el botón de
            // "Capas de datos" y el buscador, que aquí no pintan nada —
            // solo hace falta este control suelto.
            //
            // `visualizePitch: true`: con `false` el compás SOLO reinicia el
            // ángulo (un clic, vuelve al norte) y no había ninguna otra
            // manera de INCLINAR la cámara en un mapa tan chico como este,
            // donde el gesto de dos dedos es difícil de acertar (reportado:
            // "no puedo mover el ángulo... moverme en los grados
            // necesarios"). Con `true`, el botón del compás se puede
            // ARRASTRAR para inclinar y girar a mano. El arrastre del
            // compás es propio del control (sus propios manejadores sobre
            // el botón) y NO pasa por dragRotate/touchZoomRotate — no
            // compite con el pincel porque el botón vive fuera del lienzo.
            // ── El zoom y el compás no se añaden: se REUSAN ────────────
            //
            // El lienzo es prestado del mapa principal, y ese mapa ya trae su
            // NavigationControl. Añadir otro aquí dejaba dos hubs sobre el
            // mismo mapa; quitarlo sin más dejaba cero, porque el heredado
            // vive en la esquina inferior derecha y la regla de
            // PintorMecates.css que aparta los controles del mapa grande
            // ocultaba justo esa esquina.
            //
            // Ninguna de las dos: el que ya existe se MUEVE a la esquina
            // superior derecha mientras el lienzo está prestado, y vuelve a
            // la suya al devolverlo. Lo hace MapView, que es de quien es el
            // control — ver el efecto de `portalDestino` en MapView.jsx.

            // `once('idle')`: 'load' solo dice que el ESTILO está listo, no
            // que las teselas de la foto ya llegaron — se veía la parcela a
            // medio cargar, con huecos, justo cuando el usuario más
            // necesita ver el terreno completo para repartir bien
            // (reportado: "debe cargarse... de tal forma que sea todo
            // delimitado"). `idle` sí espera a que no quede nada pendiente.
            //
            // PERO: si el mapa YA estaba idle (caso típico aquí — es el
            // MISMO mapa que el usuario ya tenía a la vista un momento
            // antes, trazando esta misma parcela), el evento no vuelve a
            // disparar solo por registrar el listener — no hay "nada
            // pendiente" que dispare la transición a idle porque nunca dejó
            // de estarlo. Se comprueba el estado real primero (`loaded()`)
            // y, si ya lo está, se destapa de inmediato en vez de esperar
            // un evento que quizá no llegue nunca (antes solo salvaba esto
            // el techo de 8s, tarde para lo que en la práctica es
            // instantáneo).
            if (mapa.loaded()) {
                setCargando(false);
            } else {
                mapa.once('idle', () => setCargando(false));
                // Techo de 8s: con terreno + dosel + Ciudad 3D encendidos
                // hay bastante por bajar en una zona genuinamente nueva, así
                // que en red lenta 'idle' puede tardar — mejor destapar
                // tarde que dejarlo tapado para siempre. Sigue siendo un
                // TECHO, no lo normal.
                setTimeout(() => setCargando(false), 8000);
            }
        };
        // Doble cuadro de margen: uno para que el portal termine de mover
        // el lienzo, otro para que su propio resize (MapView.jsx) asiente
        // el tamaño final antes de encuadrar sobre él.
        //
        // Los cuadros son una OPTIMISTA, no la garantía: en el camino de
        // edición el lienzo puede tardar más en tener tamaño. Por eso
        // `configurar` se protege sola y este ResizeObserver la vuelve a
        // llamar cuando la caja cambia de verdad —que es la condición que
        // de verdad importa— hasta que consiga encuadrar una vez.
        let id2 = null;
        const id1 = requestAnimationFrame(() => { id2 = requestAnimationFrame(configurar); });
        // Techo: si el encuadre no llega (sin tamaño, sin vértices), el mapa
        // se enseña igual — nunca oculto para siempre.
        const tope = setTimeout(() => setEncuadrado(true), 1500);

        const caja = mapa.getContainer();
        const ro = caja ? new ResizeObserver(() => {
            if (!configurado) configurar();
        }) : null;
        if (caja && ro) ro.observe(caja);

        return () => {
            cancelado = true;
            ro?.disconnect();
            clearTimeout(tope);
            cancelAnimationFrame(id1);
            if (id2 != null) cancelAnimationFrame(id2);
            // Devolver el mapa TAL COMO estaba — sobrevive a este componente,
            // así que lo que se le cambió aquí hay que deshacerlo aquí.
            // Incondicional y no solo "si no estaba bloqueada": si se sale
            // del pintor con el candado puesto, el mapa grande no puede
            // quedarse sin poder girar/inclinar por un modo que ya cerró.
            panearConDosDedos(mapa, false);
            mapa.dragPan.enable();
            mapa.dragRotate.enable();
            mapa.touchZoomRotate.enable();
            mapa.keyboard.enable();
            if (touchPitchAntes) mapa.touchPitch.enable();
            else mapa.touchPitch.disable();
            mapa.setMinZoom(zoomMinAntes);
            mapa.setMaxZoom(zoomMaxAntes);
            mapa.setMaxPitch(pitchMaxAntes);
        };
    }, [mapa, vertices]);

    // ── El candado también apaga el giro/inclinación NATIVOS ────────────────
    //
    // El efecto de arriba ("configurar") ya deja `dragRotate`/
    // `touchZoomRotate` en el estado que le toca según el candado, pero
    // SOLO corre cuando cambia `mapa`/`vertices` — tocar el botón del
    // candado no cambia ninguno de los dos, así que sin esto el candado
    // solo surtía efecto la próxima vez que ese otro efecto se disparara
    // por otra razón. Aquí se reacciona al toggle en el momento.
    useEffect(() => {
        if (!mapa) return undefined;
        if (camaraBloqueada) {
            mapa.dragRotate.disable();
            mapa.touchZoomRotate.disable();
            mapa.touchPitch.disable();
            mapa.keyboard.disable();
        } else {
            mapa.dragRotate.enable();
            mapa.touchZoomRotate.enable();
            mapa.touchPitch.enable();
            mapa.keyboard.enable();
        }
        panearConDosDedos(mapa, !camaraBloqueada);
        // Sin cleanup propio: si este componente se desmonta con el
        // candado puesto, el cleanup del efecto de "configurar" (arriba)
        // ya los vuelve a encender incondicionalmente.
    }, [mapa, camaraBloqueada]);

    // ── Pedir prestado el lienzo del mapa principal ─────────────────────────
    // Un solo efecto, de montaje: avisa a MapPage.jsx "aquí quiero el
    // lienzo" (onPintorMontado, con el nodo DOM donde debe aparecer) y, al
    // desmontarse (cerrar el modal, volver de paso), "ya terminé"
    // (onPintorDesmontado) — MapPage.jsx es quien de verdad mueve el portal
    // y restaura cámara/capa base, ver el comentario grande de allá.
    //
    // A PROPÓSITO declarado DESPUÉS del efecto de "configurar la cámara": al
    // desmontar, React limpia los efectos de un mismo componente en el mismo
    // orden en que se declararon (no al revés) — así que si este fuera el
    // PRIMERO, su limpieza (que le pide a MapPage.jsx `jumpTo` de vuelta a la
    // cámara original) se ejecutaría ANTES de que el efecto de arriba
    // restaurara `setMinZoom`/`setMaxZoom` a sus valores de antes de entrar
    // al pintor. Con el rango de zoom TODAVÍA acotado al de este alta (por
    // ejemplo, `minZoom` subido para una parcela chica), MapLibre RECORTA el
    // `jumpTo` al mínimo permitido en ese instante — la cámara "vuelve" pero
    // a un zoom más cercano del que el usuario de verdad tenía, no al
    // original. Reportado tal cual: "se cambia el zoom... termino
    // regresando a una opción donde no lo dejé". Declarándolo AQUÍ, su
    // limpieza corre SEGUNDA — minZoom/maxZoom ya están restaurados cuando
    // `jumpTo` por fin se llama, así que no hay nada que los recorte.
    // (Hoy, además, MapPage devuelve la cámara un cuadro después y repone
    // él mismo el rango de zoom: el orden ya no es frágil.)
    //
    // `useLayoutEffect`: el lienzo llega ANTES de pintar. Con `useEffect`
    // se pintaba un cuadro del paso sin mapa (el "fondo del modal" que
    // parpadeaba antes de la pantalla completa).
    useLayoutEffect(() => {
        const nodo = contenedorRef.current;
        if (!nodo || !onPintorMontado) return undefined;
        onPintorMontado(nodo);
        return () => onPintorDesmontado?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const paleta = (
        <>
            {/* Paleta como CHIPS y no como IonSegment.
                El segmento obligaba a scroll horizontal —con ocho opciones no
                caben en el ancho de un teléfono— y encima recortaba la primera,
                que se veía a medias. Los chips fluyen a varias líneas y se
                adaptan solos a cualquier resolución, sin scroll oculto ni
                opciones cortadas. */}
            <div className="pintor__paleta" role="radiogroup" aria-label="Cultivo a repartir">
                {cargandoCultivos ? (
                    // El catálogo de cultivos viene del backend (antes era
                    // un array fijo) — mientras no llega, chips en blanco
                    // en vez de una paleta vacía que se ve rota.
                    Array.from({ length: 6 }, (_, i) => (
                        <Pastilla key={i} className="pintor__pincel pintor__pincel--cargando" disabled>
                            <span className="pintor__muestra pintor__muestra--cargando" aria-hidden="true" />
                            <Hueso ancho={56} alto={12} />
                        </Pastilla>
                    ))
                ) : opciones.map((o) => {
                    const activo = pincel === o.valor;
                    // "Sin usar" no es un cultivo — es la ausencia de uno — así
                    // que no se le puede dar una muestra de COLOR como a los
                    // demás sin que se lea como "un cultivo más" (reportado:
                    // "el chip para marcar sin uso... ¿puedes mejorar el cómo
                    // sale?"). Clase aparte (`pintor__pincel--sinusar`) para un
                    // trazo punteado en vez de relleno sólido — el lenguaje
                    // visual habitual de "vacío a propósito", no un color.
                    const esSinUsar = o.valor === SIN_USAR;
                    return (
                        <Pastilla
                            key={o.valor}
                            role="radio"
                            aria-checked={activo}
                            {...accionesCultivo.para(o.valor)}
                            className={`pintor__pincel${esSinUsar ? ' pintor__pincel--sinusar' : ''}${activo ? ' pintor__pincel--activo' : ''}${soloLectura ? ' pintor__pincel--bloqueado' : ''}`}
                            disabled={soloLectura}
                            aria-disabled={soloLectura}
                            // Tocar el que YA está elegido lo DESELECCIONA. Sin
                            // esto no había forma de soltar el pincel: siempre
                            // quedaba un cultivo armado y cualquier arrastre
                            // pintaba, aunque solo quisieras mirar el mapa.
                            // Sin pincel, el arrastre mueve el mapa (ver el
                            // efecto de `dragPan` más abajo).
                            onClick={() => {
                                // En el paso del riego el reparto ya está
                                // decidido: para cambiarlo hay que volver
                                // atrás, no tocarlo por debajo de una pantalla
                                // que enseña decisiones tomadas sobre él.
                                if (soloLectura) return;
                                // Con la rejilla en ajuste no se pinta: se
                                // señala la ✓ que lo termina (resaltada y con
                                // vibración), sin un aviso que la tape.
                                if (ajustandoRejilla) {
                                    navigator.vibrate?.([10, 40, 10]);
                                    setResaltarConfirmar(true);
                                    setTimeout(() => setResaltarConfirmar(false), 1800);
                                    return;
                                }
                                // Elegir cultivo suelta el mecate fijado: el
                                // fijado servía para inspeccionar y partir, y a
                                // partir de aquí el puntero vuelve a pintar.
                                fijadaRef.current = null;
                                setCeldaFijada(null);
                                setPincel(activo ? null : o.valor);
                            }}
                        >
                            {o.icono
                                ? <IonIcon icon={o.icono} aria-hidden="true" />
                                : (
                                    <>
                                        <span className="pintor__muestra" style={{ background: o.color }} aria-hidden="true" />
                                        <IconoCultivo nombre={o.valor} tam={16} />
                                    </>
                                )}
                            {o.etiqueta}
                            {/* Equis DENTRO del chip elegido: es lo que dice
                                que se puede soltar. Sin ella, que tocar el
                                activo lo desmarcara era un secreto — no había
                                nada en pantalla que lo insinuara. Solo la
                                lleva el activo, así que la fila en reposo no se
                                llena de aspas. */}
                            {activo && (
                                <IonIcon
                                    className="pintor__pincel-quitar"
                                    icon={closeOutline}
                                    aria-hidden="true"
                                />
                            )}
                        </Pastilla>
                    );
                })}
            </div>
        </>
    );

    // Lo de debajo del mapa (avisos, recuentos): la guía del paso.
    const guia = (
        <>

            {/* Explica el resto sin cuadro del borde — ya no es la norma,
                es la EXCEPCIÓN: los micromecates (utils/rejillaMecates.js)
                rellenan casi todo lo que antes quedaba fuera partiendo el
                borde en cuadros de 10 y hasta 5 m. Solo queda un resto donde
                ni eso cabe. Tono NEUTRO, no de advertencia: es comportamiento
                esperado del recorte, no algo que el usuario tenga que
                corregir — SALVO que el resto sea un cuarto o más del propio
                trazo (`bordeSinUsarSevero`, ver su declaración): ahí ya no
                es "el resto normal", es una rejilla que no le sienta bien a
                esta forma, y silencio sobre qué hacer no ayuda. Reportado
                tal cual: "si la geometría es muy rara [y] no dice algo como
                la geometría no es compatible, por favor genera una nueva
                malla".
                Solo en el paso interactivo (`!soloLectura`): el botón al
                que apunta ("Ajustar rejilla") vive en la barra de arriba,
                que también se oculta en modo VER — referenciar un botón
                que no está en pantalla sería peor que decir menos. */}
            {hayBordeSinUsar && (bordeSinUsarSevero && !soloLectura ? (
                <p className="pintor__nota pintor__nota--alerta">
                    El trazo deja ~{Math.round(areaSinMecate)} m² sin cubrir,
                    más de la cuarta parte de la parcela. Esta rejilla no le
                    sienta bien a esta forma: toca <strong>Ajustar rejilla</strong>{' '}
                    (la brújula, arriba) y luego el ajuste automático (↻) para
                    generar una malla que se acomode mejor al trazo.
                </p>
            ) : (
                <p className="pintor__nota">
                    El borde de tu trazo deja ~{Math.round(areaSinMecate)} m² que ni un
                    micromecate de 5 m alcanza a cubrir. Esa franja no se pinta ni se
                    sembrará.
                </p>
            ))}

            {/* Aviso ARRIBA de la paleta, no debajo del recuento: es lo primero
                que hay que leer antes de tocar los chips — "qué hacer" viene
                antes que "qué elegir" (reportado: la guía se perdía metida
                entre los chips, con poco contraste, un IonNote apagado).
                `Pastilla color="warning"` en vez de texto suelto: color e
                icono reales de estado, no un tono gris que hay que leer con
                atención para notar que importa. */}
            {/* SIEMPRE hay un aviso de estado, nunca silencio: antes, en
                cuanto se terminaba de repartir, este bloque desaparecía sin
                dejar nada en su lugar — y "no sale ningún aviso" se leía
                igual tanto si de verdad ya estaba todo repartido como si
                algo se había quedado a medias sin que se notara. Reportado
                tal cual: "ya no veo feedback si reparti correctamente
                todos los cultivos o si hay algunos sin repartir". Ahora el
                caso COMPLETO también dice algo, en verde, en vez de dejar
                que la ausencia del aviso haga de confirmación. */}
            {grupos.length === 0 && sinUsar === 0 ? (
                <Pastilla color="warning" className="pintor__aviso">
                    <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                    Elige un cultivo abajo y toca o arrastra sobre los cuadros para pintarlo
                </Pastilla>
            ) : sinAsignar > 0 ? (
                <Pastilla color="warning" className="pintor__aviso">
                    <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                    {`Faltan ${sinAsignar} mecates por repartir`}
                </Pastilla>
            ) : (
                <Pastilla color="success" className="pintor__aviso">
                    <IonIcon icon={checkmarkCircleOutline} aria-hidden="true" />
                    Ya repartiste todos los mecates de tu parcela
                </Pastilla>
            )}

            {/* Cuánta TIERRA es lo ya repartido, no solo cuántos CUADROS
                quedan — pedido explícito. Se queda fuera del chip de arriba
                a propósito: ese es el aviso de qué falta (cambia de color y
                de ícono según el estado), esto es un dato fijo que no avisa
                de nada, solo informa — mismo criterio que ya separa avisos
                de notas en el resto de la app. Oculto en el estado inicial
                (nada elegido todavía, `sinUsar === 0` incluido): 0 m² no
                dice nada que el propio chip de arriba no diga mejor. */}
            {(grupos.length > 0 || sinUsar > 0) && (
                // `.pintor__nota`, no una clase nueva: es EXACTAMENTE lo que
                // ya describe (nota neutra, no una advertencia — nada que
                // corregir aquí).
                <p className="pintor__nota">
                    {textoArea(areaRepartidaM2)} repartidos
                </p>
            )}

            {/* Rótulo PERSISTENTE, no solo el aviso de arriba (que desaparece
                en cuanto hay algo pintado): la fila de chips por sí sola no
                deja claro que ES el selector de pincel — se leía como una
                lista de filtros o de información, no como "toca aquí para
                elegir qué pintar" (reportado: "no parece que algo me diga
                mira aquí, presiona para pintar"). */}
            <p className="pintor__etiqueta">Toca un cultivo y pinta sobre el mapa</p>
            {isTouch && !soloLectura && (
                <p className="pintor__nota">
                    Un dedo pinta; dos dedos mueven, acercan y giran el mapa.
                    Mantén presionado un mecate para partirlo o cambiarle el
                    cultivo, la tierra para cambiar la vista, y un cultivo para
                    llenar o quitar de golpe.
                </p>
            )}

            {!completa && paleta}

            {/* Mismo motivo que el rótulo de la paleta: la fila de chips de
                abajo no decía por sí sola "esto es lo que ya pintaste"
                (reportado: "la parte de abajo no me dice mira estas áreas
                ya has pintado"). Solo aparece si hay algo que mostrar. */}
            {!(grupos.length === 0 && sinUsar === 0) && (
                <p className="pintor__etiqueta">Ya repartido</p>
            )}

            <div className="pintor__cuenta">
                {!(grupos.length === 0 && sinUsar === 0) && (
                    <>
                        {grupos.map((g) => (
                            <Pastilla
                                key={g.cultivo}
                                className="pintor__chip"
                                onClick={() => borrarGrupo(g.cultivo)}
                                aria-label={`Quitar ${g.cultivo} de ${g.mecates} mecates`}
                            >
                                <span className="pintor__muestra" style={{ background: colorDeCultivo(g.cultivo) }} aria-hidden="true" />
                                {g.cultivo} {g.mecates}
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </Pastilla>
                        ))}
                        {sinUsar > 0 && (
                            <Pastilla
                                className="pintor__chip"
                                onClick={() => borrarGrupo(SIN_USAR)}
                                aria-label={`Quitar "Sin usar" de ${sinUsar} mecates`}
                            >
                                <span className="pintor__muestra" style={{ background: colorDeCultivo(SIN_USAR) }} aria-hidden="true" />
                                Sin usar {sinUsar}
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </Pastilla>
                        )}
                    </>
                )}
            </div>
        </>
    );

    return (
        <div className={`pintor${completa ? ' pintor--completa' : ''}${completa && guiaAbierta ? ' pintor--guia' : ''}${soloLectura ? ' pintor--lectura' : ''}${isTouch ? ' pintor--tactil' : ''}${encuadrado ? ' pintor--encuadrado' : ''}`}>
            {menu.elemento}
            {/* El lienzo del mapa PRINCIPAL aparece aquí dentro, vía React
                Portal (ver MapView.jsx::portalDestino) — este `<div>` es el
                nodo que se pasa a `onPintorMontado`. Ya no hay ningún
                <MapView> propio que montar. */}
            <div className="pintor__mapa" ref={contenedorRef}>
                {/* A pantalla completa NO se tapa: el mapa es el mismo que ya
                    se veía y sus teselas llegan solas, como en cualquier mapa
                    del teléfono. La tapa era otro fondo más que parpadeaba
                    antes del mapa (reportado; medido: más de 1 s tapado). */}
                {cargando && !completa && (
                    <div className="pintor__cargando" aria-hidden="true">
                        <LatticeLoader label="Cargando" />
                    </div>
                )}

                {/* Fila de controles flotantes arriba a la izquierda: capa y
                    deshacer/rehacer. Un solo contenedor en vez de botones
                    sueltos cada uno con su propia posición absoluta — así se
                    acomodan en fila sin tener que calcular offsets a mano
                    por cada uno. */}
                {!soloLectura && (
                    <div className="pintor__controles-capa">
                        {/* Alternar entre la base vectorial (edificios reales,
                            la que usa el mapa principal) y la foto satelital
                            "legacy". Pasa por `onCambiarBaseLayer`: es el
                            ÚNICO estado de `baseLayer` que existe ahora (el de
                            MapPage.jsx), no uno propio de este componente —
                            así el mapa principal, al devolvérselo, queda con
                            la capa que tenía ANTES de entrar aquí (MapPage.jsx
                            la restaura al salir). */}
                        {!isTouch && <button
                            type="button"
                            className="pintor__control pintor__control--capa"
                            aria-pressed={baseLayerActual === BASE_LAYERS.SATELITE}
                            aria-label={baseLayerActual === BASE_LAYERS.CIUDAD3D ? 'Ver foto satelital' : 'Ver edificios 3D'}
                            // Ir A Ciudad 3D es lo único que se bloquea —salir
                            // de ahí (hacia satélite) siempre es seguro, no
                            // depende de estos datos.
                            disabled={baseLayerActual !== BASE_LAYERS.CIUDAD3D && ciudad3dCaida}
                            title={baseLayerActual !== BASE_LAYERS.CIUDAD3D && ciudad3dCaida
                                ? 'No disponible: el servidor no tiene estos datos ahora mismo'
                                : undefined}
                            onClick={() => {
                                if (baseLayerActual !== BASE_LAYERS.CIUDAD3D && ciudad3dCaida) return;
                                onCambiarBaseLayer?.(
                                    baseLayerActual === BASE_LAYERS.CIUDAD3D ? BASE_LAYERS.SATELITE : BASE_LAYERS.CIUDAD3D,
                                );
                            }}
                        >
                            <IonIcon icon={baseLayerActual === BASE_LAYERS.CIUDAD3D ? imageOutline : cubeOutline} aria-hidden="true" />
                        </button>}

                        {/* Bloquea la cámara mientras se pinta — pedido
                            explícito: "quiero pintar seguido varios mecates
                            y la cámara se mueve". Ver `camaraBloqueadaRef`
                            junto a su declaración para el porqué del gesto
                            que esto apaga. Sin este control no había forma
                            de decírselo a la app; solo se podía tropezar
                            con el umbral de "sostener quieto" sin saber que
                            existía. */}
                        {/* En táctil no hace falta: un dedo SIEMPRE pinta y
                            la cámara es de dos dedos. */}
                        {!isTouch && <button
                            type="button"
                            className="pintor__control pintor__control--capa"
                            aria-pressed={camaraBloqueada}
                            aria-label={camaraBloqueada
                                ? 'Cámara bloqueada mientras pintas. Toca para poder arrastrar el mapa'
                                : 'Bloquear la cámara mientras pintas'}
                            onClick={() => setCamaraBloqueada((b) => !b)}
                        >
                            <IonIcon icon={camaraBloqueada ? lockClosedOutline : lockOpenOutline} aria-hidden="true" />
                        </button>}

                        {/* Deshacer/rehacer: acotados al REPARTO (pintar,
                            partir, borrar) — no al resto del formulario. El
                            historial vive en NuevaParcelaModal.jsx; este
                            componente solo pide "guarda esto antes de mutar"
                            (`onAntesDeCambiar`, ver cada acción más arriba) y
                            dispara deshacer/rehacer. `disabled` y no oculto:
                            son controles de barra persistentes, no
                            contextuales como "Partir". */}
                        <button
                            type="button"
                            className="pintor__control pintor__control--capa"
                            aria-label="Deshacer el último cambio"
                            disabled={!puedeDeshacer}
                            onClick={onDeshacer}
                        >
                            <IonIcon icon={arrowUndoOutline} aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            className="pintor__control pintor__control--capa"
                            aria-label="Rehacer el cambio deshecho"
                            disabled={!puedeRehacer}
                            onClick={onRehacer}
                        >
                            <IonIcon icon={arrowRedoOutline} aria-hidden="true" />
                        </button>
                        {/* Ajustar SOLO el ángulo de la rejilla, sin mover el
                            contorno — mismo control que en el trazado
                            (pages/MapPage.jsx/TrazadoPanel.jsx), disponible
                            AQUÍ TAMBIÉN por si el ajuste de allá no bastó
                            para una parcela más irregular: acá ya se ven
                            los mecates reales que genera cada ángulo. */}
                        {/* En táctil se entra desde la tierra (mantener
                            presionado) y aquí solo queda su "Listo". */}
                        {(!isTouch || ajustandoRejilla) && <button
                            type="button"
                            className={'pintor__control pintor__control--capa'
                                + (resaltarConfirmar ? ' pintor__control--resalta' : '')}
                            aria-pressed={ajustandoRejilla}
                            aria-label={ajustandoRejilla ? 'Listo, terminar de ajustar la rejilla' : 'Ajustar rejilla'}
                            onClick={() => {
                                setPincel(null);
                                setAjustandoRejilla((a) => !a);
                            }}
                        >
                            <IonIcon icon={ajustandoRejilla ? checkmarkCircleOutline : compassOutline} aria-hidden="true" />
                        </button>}
                        {ajustandoRejilla && (
                            <button
                                type="button"
                                className="pintor__control pintor__control--capa"
                                aria-label="Ajuste automático de la rejilla"
                                onClick={() => onCambiarAngulo?.(anguloDominante(vertices))}
                            >
                                <IonIcon icon={syncOutline} aria-hidden="true" />
                            </button>
                        )}
                        {ajustandoRejilla && (
                            <button
                                type="button"
                                className="pintor__control pintor__control--capa"
                                aria-label="Ángulo aleatorio (experimental)"
                                title="Experimental: prueba un ángulo al azar"
                                onClick={() => onCambiarAngulo?.(Math.random() * (Math.PI / 2))}
                            >
                                <IonIcon icon={shuffleOutline} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}

                {/* Aparece con un mecate SEÑALADO, haya pincel o no: señalar y
                    partir son la misma intención ("quiero trabajar este
                    cuadro") y obligar a elegir antes un cultivo para poder
                    partirlo no venía a cuento.

                    Lleva ETIQUETA, no solo icono. Un glifo suelto no dice
                    "esto parte el mecate en cuatro" por muy buen glifo que
                    sea, y el `title` solo lo ve quien tiene ratón y espera
                    encima. Con la palabra al lado se entiende en el primer
                    vistazo, también en táctil. */}
                {/* Soltar el foco, explícito. Tocar otra vez el mismo mecate
                    también lo suelta, pero eso hay que descubrirlo; y con el
                    dedo, volver a acertar el mismo cuadro para deseleccionarlo
                    es más difícil que darle a un botón. Solo aparece cuando hay
                    algo que soltar. */}
                {/* Los dos botones de abajo se MONTAN SIEMPRE y entran o
                    salen por CSS, en vez de aparecer y desaparecer del árbol.
                    Es lo que permite animar también la SALIDA: lo que React
                    quita del árbol ya no está para animarlo, y se reportó que
                    "Quitar" entraba y salía de golpe, sin liquid glass.

                    `inert` mientras está fuera: no basta con no verse, no debe
                    poder pulsarse ni recibir el foco del tabulador. Booleano, no
                    `''`: en React 19 la cadena vacía es FALSO y el botón quedaba
                    activo aunque no se viera. */}
                {onAlternarCompleta && (
                    <button
                        type="button"
                        className="pintor__control pintor__control--completa"
                        aria-pressed={completa}
                        aria-label={completa ? 'Salir de pantalla completa' : 'Mapa a pantalla completa'}
                        onClick={onAlternarCompleta}
                    >
                        <IonIcon icon={completa ? contractOutline : expandOutline} aria-hidden="true" />
                    </button>
                )}
                {completa && (
                    <button
                        type="button"
                        className="pintor__control pintor__control--guia"
                        aria-haspopup={isTouch ? 'menu' : 'dialog'}
                        aria-label={isTouch ? 'Más opciones' : 'Guía de este paso'}
                        onClick={isTouch ? abrirMasOpciones : () => setGuiaAbierta(true)}
                    >
                        <IonIcon icon={isTouch ? ellipsisHorizontal : helpCircleOutline} aria-hidden="true" />
                    </button>
                )}

                {/* La pista del paso (táctil): sale un rato y se minimiza a un
                    icono que se puede volver a abrir. */}
                {completa && isTouch && (
                    <PistaFlotante
                        className={`pintor__pista${soloLectura ? ' pintor__pista--arriba' : ''}`}
                        icono={recomendacion ? bulbOutline : informationCircleOutline}
                        texto={recomendacion ?? (soloLectura
                            ? 'Mantén presionado un cultivo para elegir cómo se riega.'
                            : ajustandoRejilla
                                ? 'Arrastra con un dedo sobre la parcela para girar la rejilla; toca ✓ al terminar.'
                                : 'Elige un cultivo abajo y pinta con un dedo. Mantén presionado un mecate para más.')}
                    />
                )}

                {/* En táctil, lo de un mecate sale al mantenerlo presionado
                    (`menuDeCelda`): dos botones apareciendo sobre el mapa al
                    tocar eran justo "el recuadro que flota por ahí". */}
                {!isTouch && !soloLectura && <button
                    type="button"
                    className={`pintor__control pintor__control--soltar pintor__control--${celdaFijada != null ? 'dentro' : 'fuera'}`}
                    aria-label="Quitar la selección del mecate"
                    inert={celdaFijada == null}
                    onClick={() => { fijadaRef.current = null; setCeldaFijada(null); setUltimaCelda(null); }}
                >
                    <IonIcon icon={closeOutline} aria-hidden="true" />
                    <span className="pintor__control-texto">Quitar</span>
                </button>}

                {!isTouch && !soloLectura && <button
                    type="button"
                    className={`pintor__control pintor__control--expandir pintor__control--${puedeExpandirse ? 'dentro' : 'fuera'}`}
                    aria-label="Partir este mecate en mecates más chicos"
                    inert={!puedeExpandirse}
                    onClick={abrirMenuPartir}
                >
                    {/* `gridOutline` (cuadrícula 2×2) y no `expandOutline`
                        (cuatro flechas hacia fuera): aquel es el glifo
                        universal de "pantalla completa" y aquí prometía
                        agrandar algo, que es justo lo contrario de partir.
                        La cuadrícula ES el resultado más común. El botón
                        abre un menú (ver `abrirMenuPartir`) con los presets
                        que quepan en lo que le queda al mecate hasta el
                        piso de 5×5 m. */}
                    <IonIcon icon={gridOutline} aria-hidden="true" />
                    <span className="pintor__control-texto">Partir</span>
                </button>}

                {/* Qué método le tocó a cada cultivo, encima de sus mecates.
                    El emoji del cultivo va DELANTE del icono de riego —dos
                    datos en la misma insignia (qué se siembra + con qué se
                    riega), sin duplicar una segunda insignia encima de la
                    misma zona. Ver `anclasCultivo` para el porqué de no
                    montar las dos aquí. */}
                {(mapa && anclasRiego.length ? posRiego : []).map((a) => {
                    const metodoId = riegoPorCultivo?.[a.cultivoId] ?? metodoParcelaId;
                    const m = metodosRiego.find((x) => x.id === metodoId);
                    if (!m) return null;
                    return (
                        <div
                            key={a.clave}
                            className="pintor__riego-chip"
                            style={{ left: `${a.x}px`, top: `${a.y}px` }}
                            aria-hidden="true"
                        >
                            <IconoCultivo nombre={a.cultivo} tam={16} className="pintor__cultivo-emoji" />
                            <IonIcon icon={m.clave === 'goteo' ? waterOutline : sunnyOutline} />
                            <span>{m.nombre}</span>
                        </div>
                    );
                })}

                {/* Insignia de CULTIVO, flotando sobre su propio bloque de
                    mecates — pedido explícito: "un icono flotante de maíz
                    o calabaza según el cultivo". Solo en el paso de pintar:
                    en el de riego el emoji ya viaja dentro del distintivo
                    de arriba (mismo cultivo, mismo centro), y las dos
                    juntas en el mismo punto solo se estorbarían. */}
                {(mapa && anclasCultivo.length ? posCultivo : []).map((a) => (
                    <div
                        key={a.clave}
                        className="pintor__cultivo-chip"
                        style={{ left: `${a.x}px`, top: `${a.y}px` }}
                        aria-hidden="true"
                    >
                        <IconoCultivo nombre={a.cultivo} tam={16} className="pintor__cultivo-emoji" />
                        <span>{a.cultivo}</span>
                        <span className="pintor__cultivo-cuenta">{textoMecates(a.areaM2)}</span>
                    </div>
                ))}

                {/* Ficha con las medidas del mecate señalado. Flota abajo sobre
                    el mapa, donde no tapa la zona que se está mirando. */}
                {/* En táctil las medidas van en el menú del mecate
                    (mantenerlo presionado): suelta, la ficha quedaba
                    flotando cortada contra el borde. */}
                {medidasSenaladas && !isTouch && (
                    <div
                        className="pintor__medidas"
                        role="status"
                        ref={fichaRef}
                    >
                        <strong>{medidasSenaladas.ancho} × {medidasSenaladas.alto} m</strong>
                        <span className="pintor__medidas-area">{medidasSenaladas.area} m²</span>
                        {!medidasSenaladas.entero && (
                            <span className="pintor__medidas-nota">parte de un mecate</span>
                        )}
                    </div>
                )}
            </div>

            {/* Lo que va DEBAJO del mapa (avisos, paleta, recuentos). En
                pantalla completa es la GUÍA flotante (botón ? del mapa) y la
                paleta sigue fija abajo, visible aunque la guía esté cerrada
                (ver PintorMecates.css). */}
            {completa ? (
                // A pantalla completa la guía es una HOJA que sube desde
                // abajo, no un panel flotando sobre el mapa (pedido; los
                // flotantes se descolocaban en iPhone).
                <HojaPaso abierta={guiaAbierta} onCerrar={() => setGuiaAbierta(false)} titulo={soloLectura ? 'Cómo riegas' : 'Qué siembras'}>
                    <div className="pintor__guia-hoja">{guia}</div>
                </HojaPaso>
            ) : (
                <div className="pintor__debajo">{guia}</div>
            )}
            {/* A pantalla completa la paleta va FUERA de la guía: dentro de
                un contenedor fijo con desplazamiento (la guía cerrada mide 24
                px), Safari de iPhone recorta lo `fixed` que hay dentro y la
                paleta desaparecía (reportado en iPhone). */}
            {completa && paleta}
        </div>
    );
};

export default PintorMecates;
