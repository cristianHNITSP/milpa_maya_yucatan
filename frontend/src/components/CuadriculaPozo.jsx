import { yHorizonte, delanteDeCamara, recortarAlHorizonte } from '../utils/horizonte';
import {
    useEffect, useMemo, useRef, useState,
} from 'react';
import maplibregl from 'maplibre-gl';
import {
    IonButton, IonIcon, IonNote, IonChip, IonLabel, useIonAlert,
    IonGrid, IonRow, IonCol, IonSegment, IonSegmentButton,
} from '@ionic/react';
import {
    locateOutline, checkmarkCircleOutline, warningOutline, closeCircleOutline,
    navigateOutline, appsOutline, waterOutline, sunnyOutline, gitCommitOutline,
    refreshOutline,
} from 'ionicons/icons';
import { pointInFeature, pointInRing } from '../utils/geo';
import { bordeMasCercano } from '../utils/planTuberia';
import { PASO_NODO_M, puntosDelLado } from '../utils/redConduccion';
import { crearCanalTrazado } from '../utils/trazadoEnSegundoPlano';
import { crearAvisoDeEspera } from '../utils/avisosTrabajo';
import { mapaVivo } from '../utils/mapaVivo';
import { clasificarPunto, impideMarcar } from '../utils/aguaEnMapa';
import yucatanFrontera from '../pages/data/yucatan-frontera.json';
import { distanciaM, metrosPorGradoLat, metrosPorGradoLng } from '../utils/mecates';
import {
    celdasMecate, microceldasBorde, hojasVisibles, segmentosRejilla,
} from '../utils/rejillaMecates';
import {
    colorDeCultivo, cultivoPorNombre, gruposDeCultivo, SIN_USAR,
    colorZonaInactiva,
} from '../utils/cultivos';
import { obtenerCatalogos } from '../utils/catalogos';
import {
    puntoColisionaConCultivo, mecatesLibresAlrededor, panelesQueCaben,
    MECATE_LADO_M,
} from '../utils/zonaLibreEquipo';
import './CuadriculaPozo.css';
import IconoCultivo from './IconoCultivo';

// Mismo criterio que MapView.jsx (§10, §2): nada de hex sueltos aquí. Se lee
// el token ya calculado y se relee cada vez que hace falta un color —barato,
// y así el mapa acompaña claro/oscuro sin que este componente tenga que
// escuchar el cambio de tema por su cuenta.
const token = (nombre, fallback = '') =>
    getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || fallback;

// Más allá de este radio no tiene sentido plantar el equipo: la tubería que
// hay que tender crece con la distancia, y con ella la pérdida de carga y el
// costo. No es un límite duro —el agricultor puede confirmar igual—, solo el
// punto donde conviene avisar que puede hacer falta más potencia.
const RADIO_AVISO_LEJOS_M = 60;

// A qué distancia de un mecate se considera "lejos" para decidir si vale la
// pena seguir contando cuántos caben, o ya de plano sobra sitio.
const PANEL_ANCHO_RESPALDO_M = 1.0; // panel residencial típico, si no llega uno real

// ── La vista previa del equipo, en metros ────────────────────────────────
//
// Los MISMOS números que planta el motor al dimensionar
// (`trazado.py::sprites_equipo`, `SEPARACION_ARREGLO_M`), para que lo que se
// ve aquí antes de calcular no contradiga lo que sale después. El tamaño del
// arreglo sí es genérico a propósito: cuántos módulos son depende de la
// potencia, que en el alta todavía no se ha calculado — esto dice DÓNDE
// caen, no cuántos.
const DISTANCIA_ARREGLO_M = 20;
const ARREGLO_ANCHO_M = 6;
const ARREGLO_FONDO_M = 4;
// El controlador va adelantado y a un costado — las mismas dos medidas que
// `sprites_equipo` (SEPARACION_CONTROLADOR_M / LADO_CONTROLADOR_M). Aquí no
// se dibuja como pieza, pero SÍ cuenta para el recinto: es lo que hace que
// el área reservada no sea un pasillo recto sino un rectángulo con costado.
const CONTROLADOR_ADELANTE_M = 8;
const CONTROLADOR_LADO_M = 6;
// Holgura del recinto alrededor de las piezas, igual que `MARGEN_M` allá:
// es el sitio para poder rodear el equipo al montarlo, no adorno.
const MARGEN_RECINTO_M = 3;

// Dónde cae cada pieza en la base local del equipo (cuánto adelante del
// pozo, cuánto a un costado). De AQUÍ sale tanto el recinto que se dibuja
// como la medida que se dice en palabras, para que no puedan discrepar:
// mover una pieza reencuadra las dos cosas a la vez.
const PLAZAS_EQUIPO = [
    [0, 0],                                                            // bomba, en el pozo
    [CONTROLADOR_ADELANTE_M, CONTROLADOR_LADO_M],                      // controlador
    [DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2], // arreglo
    [DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2],
];
const RECINTO_A_MIN = Math.min(...PLAZAS_EQUIPO.map(([a]) => a)) - MARGEN_RECINTO_M;
const RECINTO_A_MAX = Math.max(...PLAZAS_EQUIPO.map(([a]) => a)) + MARGEN_RECINTO_M;
const RECINTO_B_MIN = Math.min(...PLAZAS_EQUIPO.map(([, b]) => b)) - MARGEN_RECINTO_M;
const RECINTO_B_MAX = Math.max(...PLAZAS_EQUIPO.map(([, b]) => b)) + MARGEN_RECINTO_M;
const RECINTO_FONDO_M = Math.round(RECINTO_A_MAX - RECINTO_A_MIN);
const RECINTO_ANCHO_M = Math.round(RECINTO_B_MAX - RECINTO_B_MIN);

/**
 * Cuánta tubería pide llegar del pozo al trazo, yendo EN ESCUADRA.
 *
 * No es la línea recta: una zanja se abre recta y se gira en la esquina, así
 * que el largo es la suma de los dos tramos del codo — exactamente lo que
 * calcula el backend para la `tuberia` que dibuja (`trazado.py`, `quiebro` +
 * `longitud_m`). Aquí se adelanta para poder enseñarlo ANTES de calcular.
 *
 * `null` si el pozo cae dentro del trazo: ahí la tubería no tiene que
 * recorrer nada para llegar a la siembra.
 */
/**
 * Hacia dónde sale el equipo desde el pozo, como vector unitario en METROS.
 *
 * Con un rumbo elegido a mano se usa ese, con la misma convención de brújula
 * que el backend (0 = Norte, horario; ver `sprites_equipo`). En automático se
 * apunta perpendicular al lado MÁS CERCANO del trazo y hacia fuera, que es la
 * salida más corta del terreno —lo mismo que hace `_direccion_hacia_fuera`
 * allá—, para que la vista previa y el cálculo real no se contradigan.
 */
const direccionEquipo = (vertices, punto, orientacionGrados) => {
    if (orientacionGrados != null) {
        const rumbo = (orientacionGrados * Math.PI) / 180;
        return [Math.sin(rumbo), Math.cos(rumbo)];
    }
    const cerca = bordeMasCercano(vertices, punto);
    if (!cerca) return [0, 1]; // sin trazo utilizable: al norte, y que se note
    const norma = Math.hypot(cerca.px, cerca.py);
    // El punto más cercano del borde ES la dirección de salida desde el pozo.
    // Con el pozo justo encima del borde no hay dirección que sacar: al norte.
    return norma < 0.01 ? [0, 1] : [cerca.px / norma, cerca.py / norma];
};

// Los ocho rumbos, en grados desde el norte y sentido horario — misma
// convención que `orientacion_equipo_grados` en el backend
// (`trazado.py::sprites_equipo`). Un solo glifo (`navigateOutline`, la
// aguja de una brújula) girado con CSS representa los ocho: es
// literalmente "|" a 0°/180°, "_" a 90°/270°, y las dos diagonales en
// medio — no hace falta un ícono por rumbo.
const ORIENTACIONES = [
    { grados: 0, etiqueta: 'Norte' },
    { grados: 45, etiqueta: 'Noreste' },
    { grados: 90, etiqueta: 'Este' },
    { grados: 135, etiqueta: 'Sureste' },
    { grados: 180, etiqueta: 'Sur' },
    { grados: 225, etiqueta: 'Suroeste' },
    { grados: 270, etiqueta: 'Oeste' },
    { grados: 315, etiqueta: 'Noroeste' },
];

// `navigateOutline` (ionicons) NO apunta al norte en su rotación de
// fábrica: apunta al NORESTE (45°) — es la misma flecha que usan
// "navigate"/"send" en todo ionicons, dibujada en diagonal a propósito.
// Reportado con captura: "la dirección de Norte sale donde debería ir
// Noreste". Se resta ese sesgo antes de aplicar el rumbo real, así que
// `grados: 0` (Norte) de verdad rota la flecha hasta apuntar arriba.
const SESGO_ICONO_NAVEGAR = 45;

// Posición de cada rumbo en la cuadrícula de 3×3 — "Automático" ocupa el
// centro. Antes los nueve botones eran una fila que envolvía, centrada,
// sin ninguna relación visual con lo que de verdad significan (reportado:
// "se ve demasiado demo"). Un rumbo YA es una posición en el plano; una
// brújula de verdad —N arriba, E a la derecha— se lee de un vistazo sin
// tener que leer la palabra "Noreste", que es justo lo que una fila de
// píldoras no puede dar por sí sola.
const POSICION_BRUJULA = {
    0: { columna: 2, fila: 1 },
    45: { columna: 3, fila: 1 },
    90: { columna: 3, fila: 2 },
    135: { columna: 3, fila: 3 },
    180: { columna: 2, fila: 3 },
    225: { columna: 1, fila: 3 },
    270: { columna: 1, fila: 2 },
    315: { columna: 1, fila: 1 },
};

/**
 * Marcar el pozo, dentro del asistente de alta — paso nuevo, pedido
 * explícito: "una cuadrícula con malla que se ajuste a cm, m y km según el
 * zoom, y al presionar un punto de la cuadrícula ahí estará el pozo".
 *
 * ── Mismo mecanismo que PintorMecates, no un mapa aparte ────────────────
 *
 * Pide prestado el lienzo del mapa PRINCIPAL con el mismo apretón de manos
 * (`onPintorMontado`/`onPintorDesmontado`, ver MapView.jsx::portalDestino) —
 * cero terreno/dosel recalculado, es la misma sesión de MapLibre. Un componente
 * nuevo y no una adaptación del marcador arrastrable que ya existe para mover
 * el equipo (`MapView.jsx`, `moviendoEquipo`): ese vive pegado al borde del
 * trazo y solo aparece después de guardar la parcela; aquí hace falta
 * colocación libre, dentro del asistente, ANTES de guardar.
 *
 * ── DOS mallas, dos propósitos ────────────────────────────────────────
 *
 * Pedido explícito, y reportado cuando faltaba: "quiero una malla que ocupe
 * todo el espacio del mapa que diga coordenadas exactas según el zoom, cm,
 * m, km [...] no cuadrícula dentro de la geometría de la parcela sino del
 * mapa". Son dos cosas y las dos hacen falta, no una sola:
 *
 *   1. **La malla de mecates** (20×20 m, §10.1: "en la milpa la tierra se
 *      piensa y se habla en mecates"), SOLO sobre el trazo, con la MISMA
 *      geometría real que ya usa el reparto de cultivos (`celdasMecate`) —
 *      coloreada por cultivo (mismo `colorDeCultivo` que PintorMecates.jsx;
 *      reportado tal cual: "no dice en dónde está cada cultivo, todo se ve
 *      azul"), para saber qué mecate ya está sembrado.
 *   2. **La cuadrícula de coordenadas**, sobre el mapa ENTERO —dentro y
 *      fuera del trazo por igual—, en pasos "redondos" (1/2/5 × 10ⁿ) que se
 *      recalculan en cada `moveend`/`zoomend` para que sigan viéndose
 *      separadas ~100 px sea cual sea el zoom: centímetros muy acercado,
 *      metros al zoom normal de una parcela, kilómetros si se aleja mucho.
 *      Esta es la que permite ubicarse y marcar FUERA del trazo, no solo
 *      dentro.
 *
 * Debajo de las dos, la misma escala viva de siempre (estilo regla de mapa)
 * dice el tamaño real de un tramo de referencia en la franja de controles.
 *
 * ── Validación, en el mismo orden que ya usa el trazado ──────────────────
 *
 * 1. Dentro de Yucatán y no sobre agua/manglar/ciénaga — MISMA validación
 *    que ya usa el lector de coordenadas y el trazado (`pointInFeature`,
 *    `clasificarPunto`/`impideMarcar`), no una copia.
 * 2. No sobre un mecate con cultivo — salvo que el agricultor confirme que
 *    su pozo está ahí de verdad: es un hecho del terreno, no una decisión de
 *    diseño, y no se le puede negar.
 * 3. Si queda lejos del trazo, se avisa (no bloquea) que puede hacer falta
 *    más potencia — la distancia real ya la calcula el backend en cuanto se
 *    guarda (`desde_parcela.py::_longitud_conduccion_real`) y ya entra a la
 *    selección de bomba; esto es solo el anticipo en pantalla.
 *
 * ── Lo que esta pantalla NO valida (limitación conocida) ─────────────────
 *
 * El aviso de "cuántos paneles caben" necesita saber CUÁNTOS paneles hace
 * falta, y ese número sale de haber calculado (`/dimensionar`), que en el
 * alta todavía no pasó. Si `numPaneles`/`anchoPanelM` no llegan por props
 * (caso del alta), este aviso simplemente no aparece — el guardado queda
 * completo igual, la afinación de espacio queda para cuando ya haya una
 * propuesta con la que comparar.
 */
const CuadriculaPozo = ({
    vertices, celdas, angulo = 0, expandidas = null,
    // Cómo riega cada cultivo — {cultivoId: metodoRiegoId}, con `metodoRiegoId`
    // como respaldo para el que comparten todos si no hay excepción puesta
    // (ver "Cómo riegas cada cultivo", paso 3 de este mismo asistente).
    // Reportado igual que la rejilla: "el método de riego no se hereda a la
    // siguiente etapa" — se sabía QUÉ se sembró en cada mecate, pero no CON
    // QUÉ se riega, así que aquí no había forma de recordarlo al marcar el
    // pozo.
    riegoPorCultivo = null, metodoRiegoId = null,
    mapa, onPintorMontado, onPintorDesmontado, onCapasCambian,
    puntoEquipo, onCambiarPuntoEquipo,
    // Rumbo del bloque (bomba→controlador→arreglo): `null` es automático
    // (la salida más corta del trazo, `_direccion_hacia_fuera` en el
    // backend). Pedido explícito: "presets de la orientación [...] '|' o
    // '_' o diagonal '/' [...] posiciones norte, sur, este, oeste" — sin
    // esto, el eje del bloque sale perpendicular al lado más cercano del
    // polígono, que casi nunca es norte-sur, y en un mapa con el norte
    // arriba un ángulo recto girado se sigue viendo diagonal aunque sea
    // ortogonal por dentro (los cables SÍ giran en escuadra, ver
    // `quiebro` en trazado.py — es la orientación del eje la que estaba
    // suelta, no la geometría).
    orientacionEquipo = null, onCambiarOrientacion,
    // Se avisa cada vez que cambia el TENDIDO calculado, para que quien
    // monta este paso lo mande al guardar. No es un adorno del mapa: de
    // esos metros sale la pérdida de carga, y el backend guarda ESTA
    // geometría (validándola, `_validar_red_conduccion` en gis/routes.py)
    // en vez de recalcular otra suya que podría no coincidir con lo que el
    // agricultor vio dibujado.
    onRedConduccion,
    // Vienen de una propuesta YA calculada (edición posterior). En el alta
    // no existen todavía — ver limitación conocida arriba.
    numPaneles = null, anchoPanelM = null,
    // Los pozos de las DEMÁS zonas (parcela con más de un pozo) — pines
    // simples y quietos, sin recinto ni tubería propia dibujada aquí (esa
    // es la zona ACTIVA nada más, con todo el detalle de siempre). Cambiar
    // de zona activa —en quien monta este componente— es lo que trae su
    // recinto/tubería a este mismo dibujo. `[{numero, puntoEquipo}]`.
    otrasZonas = [],
    // Qué número de zona es ESTA (la que se está editando aquí). Junto con
    // `otrasZonas` es lo que hace falta para repartir los mecates en vivo
    // mientras se arrastra el pozo — ver `zonaDeCelda`, más abajo.
    numeroZonaActiva = 1,
    // El AJUSTE MANUAL del reparto: `{claveCelda: numeroZona}` con los
    // mecates que el agricultor movió a mano, y el aviso para cambiarlos.
    // El reparto automático por cercanía es un buen punto de partida, no un
    // dogma: quien conoce su terreno sabe que ese mecate lo riega la otra
    // bomba aunque el mapa diga otra cosa. Lo movido a mano no lo vuelve a
    // mover ningún recálculo (`zona_fijada` en la base).
    zonasManuales = {},
    onAsignarZona = null,
    // ── "Eliminar una conexión" ──────────────────────────────────────
    //
    // `claveCelda[]` de los mecates a los que esta zona NO le tiende
    // tubería, porque el agricultor quitó esa conexión a mano. Hace falta
    // porque con dos bombas muy juntas el reparto automático es ambiguo
    // por definición —ninguna distancia decide— y sin una salida manual
    // no hay forma de arreglarlo. Su agua no entra en el dimensionado de
    // esta bomba (ver `reparto_por_cultivo(excluir=...)` en el backend).
    sinTuberia = [],
    onQuitarTuberia = null,
}) => {
    const [presentAlert] = useIonAlert();
    const contenedorRef = useRef(null);
    const canvasMallaRef = useRef(null);
    const marcadorRef = useRef(null);
    const marcadoresOtrasZonasRef = useRef(new Map());
    const [escala, setEscala] = useState(null);
    const [aviso, setAviso] = useState(null);
    // Qué hace un toque en el mapa: colocar el pozo (lo de siempre) o mover
    // un mecate de zona. Dos cosas distintas sobre la misma superficie, así
    // que hay que poder decir cuál — el selector solo aparece cuando de
    // verdad hay más de una zona con pozo (ver `puedeAjustarZonas`).
    const [modoToque, setModoToque] = useState('pozo');

    const origen = vertices?.[0] ?? null;

    // ── Encuadrar al trazo, con margen para poder marcar fuera de él ────
    //
    // Depende de los VÉRTICES y no solo del mapa, y vuelve a encuadrar
    // cuando el lienzo cambia de tamaño. Con "Mover el pozo y la bomba" se
    // entra DIRECTO a este paso: el mapa ya estaba vivo (con la cámara donde
    // se dejó el mapa grande) y el modal todavía se estaba abriendo, así que
    // el único encuadre corría con el lienzo en 0 px o sin trazo, y no se
    // repetía nunca — el paso enseñaba la costa en vez de la parcela.
    // Reproducido en navegador.
    const claveVertices = Array.isArray(vertices) ? JSON.stringify(vertices) : '';
    useEffect(() => {
        if (!mapaVivo(mapa) || !Array.isArray(vertices) || vertices.length < 3) return undefined;
        const lngs = vertices.map((v) => v[0]);
        const lats = vertices.map((v) => v[1]);
        const encuadrar = () => {
            if (!mapaVivo(mapa)) return;
            const lienzo = mapa.getCanvas();
            if (!lienzo?.clientWidth || !lienzo?.clientHeight) return;
            // Más margen que PintorMecates (36 px): aquí el equipo puede ir
            // FUERA del trazo, así que hace falta ver terreno alrededor, no
            // solo la parcela misma.
            mapa.fitBounds(
                [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                { padding: 96, duration: 0, maxZoom: 20 },
            );
            const zoomIdeal = mapa.getZoom();
            if (Number.isFinite(zoomIdeal)) {
                mapa.setMinZoom(Math.max(9, zoomIdeal - 2));
                mapa.setMaxZoom(Math.min(22, zoomIdeal + 5));
            }
        };
        mapa.resize();
        encuadrar();
        // Mientras el usuario no toque el mapa, lo manda el trazo: el lienzo
        // cambia de tamaño mientras el modal termina de abrirse, y la
        // pantalla del mapa grande restaura SU cámara guardada justo después
        // (medido: el encuadre corría bien y un `jumpTo` posterior devolvía
        // la vista a la costa). Cualquier movimiento que no venga de una mano
        // y deje la parcela fuera de la vista se corrige; en cuanto el
        // usuario mueve la cámara, se deja de intervenir.
        let tocoElUsuario = false;
        const parcelaVisible = () => {
            const b = mapa.getBounds();
            return lngs.every((x, i) => b.contains([x, lats[i]]));
        };
        const alRedimensionar = () => { if (!tocoElUsuario) encuadrar(); };
        const alTerminarMovimiento = (e) => {
            if (tocoElUsuario || e?.originalEvent) return;
            if (!parcelaVisible()) encuadrar();
        };
        const alEmpezarMovimiento = (e) => { if (e?.originalEvent) tocoElUsuario = true; };
        mapa.on('resize', alRedimensionar);
        mapa.on('moveend', alTerminarMovimiento);
        mapa.on('movestart', alEmpezarMovimiento);
        return () => {
            if (mapaVivo(mapa)) {
                mapa.off('resize', alRedimensionar);
                mapa.off('moveend', alTerminarMovimiento);
                mapa.off('movestart', alEmpezarMovimiento);
            }
            // El mapa pudo perder el contexto WebGL —o desmontarse del
            // todo— entre que este efecto arrancó y que se limpia: la
            // comprobación se repite AQUÍ y no solo arriba, porque un
            // cleanup corre en un momento distinto y con su propio
            // `mapa` (el de esta clausura, capturado al montar).
            if (!mapaVivo(mapa)) return;
            mapa.setMinZoom(0);
            mapa.setMaxZoom(24);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapa, claveVertices]);

    // ── Qué cultivo hay en cada mecate, y la rejilla de mecates encima ────
    //
    // Reportado tres veces sobre el mismo síntoma con capturas distintas:
    // primero "todo se ve azul" (sin color de cultivo), después "la
    // cuadrícula no se hereda" comparando esta pantalla con PintorMecates, y
    // finalmente "está muy incompleto" (el color de fondo salía, pero a
    // medias — algunos mecates sin pintar que en el reparto sí lo estaban).
    //
    // Dos causas, una detrás de otra:
    //
    //   1. Esta pantalla dibujaba su PROPIA copia de las capas (versión
    //      anterior de este efecto, `mapa.addLayer({type:'fill'|'line'})`) en
    //      vez de pedir prestado el motor que YA existe para esto.
    //      PintorMecates.jsx nunca dibuja su rejilla por su cuenta: la
    //      calcula y la REPORTA hacia arriba con `onCapasCambian`, y es
    //      MapView.jsx quien la pinta con protección de terreno de verdad
    //      (capa 3D con relieve activo, `rejilla-mecates`) en vez de una capa
    //      `line`/`fill` plana que un GL layer normal planchara sobre la
    //      textura del suelo (mismo fenómeno de `trazadoCapa3d.js`).
    //   2. Al arreglar (1), esta pantalla seguía calculando las celdas con
    //      `celdasMecate` a secas — SOLO los mecates completos de 20×20. Eso
    //      deja fuera los micromecates del borde (`microceldasBorde`, un
    //      cuadro que no cabe entero pero sí toca la parcela) y cualquier
    //      mecate partido a mano (`expandidas`, "Partir" en PintorMecates) —
    //      exactamente los que se veían "a medias".
    //   3. Reportado UNA VEZ MÁS después de (2): con "llenado automático"
    //      (el relleno de borde de `microceldasBorde`, que subdivide en
    //      cuadrantes cada vez más chicos cualquier cuadro que no entra
    //      entero — ver su comentario de cabecera en rejillaMecates.js) el
    //      color de fondo ya salía completo, pero la REJILLA (las líneas)
    //      seguía siendo solo la de 20×20 (`segmentosRejilla` a secas, el
    //      mismo criterio ya aceptado en MecateDetalleModal.jsx para una
    //      vista de solo lectura). Con un trazo irregular casi TODO mecate
    //      toca el borde, así que casi TODA la rejilla fina que sí se ve en
    //      PintorMecates (paso 2/3, que sí calcula con `microceldasBorde` +
    //      `hojasVisibles`, ver ese componente) faltaba aquí — es la causa
    //      real de "solo pasa en esta etapa 4". La única forma de que las
    //      dos pantallas se vean iguales es calcular la rejilla IGUAL,
    //      no con la versión reducida.
    const celdasParcela = useMemo(() => {
        if (!origen) return [];
        const completas = celdasMecate(vertices, origen, angulo);
        const clavesCompletas = new Set(completas.map((c) => c.clave));
        const microBorde = microceldasBorde(vertices, origen, clavesCompletas, angulo);
        return hojasVisibles([...completas, ...microBorde], expandidas);
    }, [vertices, origen, angulo, expandidas]);
    const porClaveParcela = useMemo(
        () => new Map(celdasParcela.map((c) => [c.clave, c])),
        [celdasParcela],
    );
    // ── Reparto de mecates por zona, EN VIVO ─────────────────────────────
    //
    // Con más de un pozo, cada mecate es de la zona que lo alcanza primero
    // por la retícula (gemelo de `trazado.py::asignar_zonas`, ver
    // `utils/asignarZonas.js`) — recalculado en cada arrastre, para que se
    // vea la reasignación mientras se mueve el pozo y no solo después de
    // guardar. `cambios[clave]` trae el número de la zona GANADORA solo
    // cuando NO es `numeroZonaActiva`; las claves ausentes son de esta
    // zona (ver el contrato de `asignarZonas`).
    // ── Zonas y tubería, EN SEGUNDO PLANO ────────────────────────────────
    //
    // A qué zona va cada mecate (gemelo de `trazado.py::asignar_zonas`) y la
    // RED de tubería (gemelo de `trazado.py::ruta_de_conduccion`) se calculan
    // en un worker (utils/planTuberia.js, workers/trazadoWorker.js). Eran dos
    // `useMemo` en el hilo principal, recalculados en cada arrastre del pozo:
    // con parcelas grandes y el pozo lejos, la pantalla se congelaba
    // (reportado: "se queda atorado al repartir tuberías y al quitarlas";
    // medido, 30 s con 400 mecates antes de optimizar el algoritmo). Mientras
    // llega el resultado nuevo se sigue viendo el anterior. Solo si una
    // espera pasa de 1.2 s (un teléfono lento con una parcela enorme) se
    // avisa "Trazando tuberías…", y el aviso muere con el paso.
    const canalTrazadoRef = useRef(null);
    const avisoEsperaRef = useRef(null);
    const [plan, setPlan] = useState({ zonaDeCelda: null, conduccion: null });
    const datosPlan = useMemo(() => ({
        celdasParcela: celdasParcela.map((c) => ({ clave: c.clave, esquinas: c.esquinas })),
        sembradas: Object.entries(celdas ?? {})
            .filter(([, cultivo]) => cultivo && cultivo !== SIN_USAR)
            .map(([clave]) => clave),
        sinTuberia: [...new Set(sinTuberia)],
        zonasManuales,
        numeroZonaActiva,
        otrasZonas: otrasZonas.map((z) => ({ numero: z.numero, puntoEquipo: z.puntoEquipo })),
        puntoEquipo,
        vertices,
    }), [celdasParcela, celdas, sinTuberia, zonasManuales, numeroZonaActiva, otrasZonas, puntoEquipo, vertices]);
    useEffect(() => {
        canalTrazadoRef.current = crearCanalTrazado();
        avisoEsperaRef.current = crearAvisoDeEspera({ cargando: 'Trazando tuberías…' });
        return () => {
            canalTrazadoRef.current?.cerrar();
            avisoEsperaRef.current?.cerrar();
        };
    }, []);
    useEffect(() => {
        const canal = canalTrazadoRef.current;
        if (!canal) return;
        avisoEsperaRef.current?.empezar();
        canal.pedir(datosPlan).then((r) => {
            avisoEsperaRef.current?.terminar();
            setPlan(r);
        }, (err) => {
            // Reemplazada por otra más nueva: la nueva sigue con el aviso.
            if (err?.descartado) return;
            avisoEsperaRef.current?.terminar();
            console.error('[trazado] falló el cálculo de la red', err);
        });
    }, [datosPlan]);
    const zonaDeCelda = plan.zonaDeCelda;
    const esDeOtraZona = (clave) => Boolean(zonaDeCelda && clave in zonaDeCelda);

    const sinTuberiaSet = useMemo(() => new Set(sinTuberia), [sinTuberia]);
    // Del tema, no un hex: sigue a claro, oscuro y alto contraste.
    const rojoSinTuberia = useMemo(() => getComputedStyle(document.documentElement)
        .getPropertyValue('--ion-color-danger').trim(), []);
    const pintadas = useMemo(
        () => Object.entries(celdas ?? {})
            .filter(([clave]) => porClaveParcela.has(clave))
            .map(([clave, cultivo]) => {
                const color = colorDeCultivo(cultivo);
                return {
                    clave,
                    esquinas: porClaveParcela.get(clave).esquinas,
                    // Relajado si ya no es de esta zona — mismo criterio y
                    // mismo helper que "Ver más información" (MecateDetalleModal).
                    // Y también si se le quitó la tubería: está sembrado
                    // pero esta bomba no lo riega, así que se lee igual que
                    // uno de otra zona — apagado, no ausente. Que la
                    // tubería no llegue ya se ve solo (la red se retraza),
                    // pero un mecate suelto sin línea se confunde con uno
                    // al que el trazo aún no ha llegado.
                    // Sin tubería (quitada a mano): ROJO, pedido explícito —
                    // "los cuadros deberían salir rojos" — y sin plantas
                    // encima, que en 3D taparían el color. Es la advertencia
                    // de que esta bomba no los va a regar.
                    color: sinTuberiaSet.has(clave) && rojoSinTuberia ? rojoSinTuberia
                        : esDeOtraZona(clave) ? colorZonaInactiva(color) : color,
                    // Surcos a escala (utils/cultivosSurcos.js).
                    cultivoId: sinTuberiaSet.has(clave) ? null : cultivo,
                    angulo,
                    origen,
                };
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [celdas, porClaveParcela, zonaDeCelda, sinTuberiaSet, angulo, origen],
    );
    const rejilla = useMemo(() => {
        if (!origen) return [];
        const base = segmentosRejilla(vertices, origen, angulo);
        // Los lados de cada celda de borde/partición, una por una — MISMO
        // criterio que PintorMecates.jsx ("una línea repetida entre dos
        // vecinas no se nota, MapView las dibuja todas igual").
        const finos = celdasParcela
            .filter((c) => c.clave.includes(':'))
            .flatMap((c) => c.esquinas.map((v, i) => [v, c.esquinas[(i + 1) % c.esquinas.length]]));
        return [...base, ...finos];
    }, [vertices, origen, angulo, celdasParcela]);

    // ── Resumen de riego por cultivo — no flotante sobre el mapa (esa
    //     posición viva, proyectada en cada 'move', es maquinaria propia de
    //     PintorMecates.jsx que aquí no hace falta reconstruir): una lista
    //     compacta en el panel de abajo alcanza para "recordar" con qué se
    //     riega cada cultivo mientras se decide dónde va el pozo.
    // Cuánta tubería pide el pozo donde está ahora. Geometría pura: no
    // depende de la cámara, así que se calcula una vez por punto/rumbo y no
    // en cada cuadro del canvas.
    // La RED completa: todos los bloques sembrados, enganchados al ramal más
    // cercano y con las rectas tensadas. Es geometría pura —no depende de la
    // cámara— así que se calcula una vez por pozo/reparto, no por cuadro.
    // Ver `utils/redConduccion.js` y su gemelo `trazado.py::ruta_de_conduccion`.
    const conduccion = plan.conduccion;
    const tuberiaM = conduccion?.longitudM ?? null;
    // Tubería del pozo al PRIMER mecate sembrado: el tronco (ramal sin
    // bloque) más el primer ramal, que es el del bloque más cercano. Misma
    // lectura que `tuberia_hasta_cultivo_m` en el backend, que es la que
    // pone el aviso en la propuesta y en el documento.
    const hastaCultivoM = useMemo(() => {
        const ramales = conduccion?.ramales ?? [];
        if (!ramales.length) return null;
        let i = 0;
        let total = 0;
        if (ramales[0].bloque == null) { total += ramales[0].longitud_m ?? 0; i = 1; }
        if (i < ramales.length) total += ramales[i].longitud_m ?? 0;
        return Math.round(total);
    }, [conduccion]);
    const pozoLejos = Boolean(puntoEquipo && hastaCultivoM != null
        && hastaCultivoM > RADIO_AVISO_LEJOS_M);

    // Hacia arriba en cuanto cambia, con la forma que espera el backend
    // (`red_conduccion`: tramos en [lng, lat], metros y codos). En efecto y
    // no dentro del `useMemo`: avisar al padre es un efecto secundario, y
    // hacerlo durante el render dispara un aviso de React por actualizar
    // otro componente mientras este se pinta.
    // Por REF y no leyendo la prop directo, con `[conduccion]` como única
    // dependencia. El motivo es un bucle infinito de render medido en
    // vivo ("Maximum update depth exceeded", con el modal congelado y sin
    // poder cerrarlo ni cancelarlo): mientras `NuevaParcelaModal` pasaba
    // aquí el `setRedConduccion` de React, la identidad del callback era
    // estable y `[conduccion, onRedConduccion]` disparaba solo cuando la
    // tubería cambiaba de verdad. Con varias zonas pasa `cambiarRedActiva`
    // —una función nueva en CADA render, porque tiene que decidir a qué
    // zona escribir—, así que el efecto corría siempre, avisaba con un
    // objeto nuevo, el padre hacía `setState`, y vuelta a empezar.
    //
    // Arreglarlo AQUÍ y no en el padre es lo que importa: cualquier otro
    // que monte este componente con un callback en línea caería en el
    // mismo bucle, y el aviso al padre no tiene por qué re-dispararse
    // porque el padre se haya vuelto a pintar — solo cuando la tubería
    // cambia. Mismo recurso que `evaluarYFijarRef`, más abajo, con la
    // misma razón (`react-hooks/refs` prohíbe tocar el ref en el render).
    const onRedConduccionRef = useRef(onRedConduccion);
    useEffect(() => {
        onRedConduccionRef.current = onRedConduccion;
    });

    useEffect(() => {
        if (!onRedConduccionRef.current) return;
        onRedConduccionRef.current(conduccion ? {
            tramos: conduccion.tramos,
            // Cuánto mide cada ramal y a qué bloque alimenta, y qué número
            // lleva cada mecate. Se guardan para que el mapa, el documento
            // y una revisión en campo hablen de los mismos bloques; el
            // backend recalcula las longitudes de la geometría antes de
            // aceptarlas.
            ramales: conduccion.ramales,
            bloque_de_celda: conduccion.bloqueDeCelda,
            longitud_m: conduccion.longitudM,
            codos: conduccion.codos,
            bloques: conduccion.bloques,
            // Dentro de la red y no aparte: es una propiedad de ESTE
            // tendido —el mismo mecate puede quedar fuera del alcance de
            // un pozo y dentro del de otro— y así sobrevive al PATCH de
            // celdas, que las borra y las recrea.
            sin_tuberia: [...sinTuberiaSet],
        } : null);
    }, [conduccion, sinTuberiaSet]);

    const resumenRiego = useMemo(() => {
        const metodos = obtenerCatalogos().metodosRiego;
        return gruposDeCultivo(celdas).map(({ cultivo }) => {
            const cultivoId = cultivoPorNombre(cultivo)?.id;
            const metodoId = (cultivoId != null ? riegoPorCultivo?.[cultivoId] : null) ?? metodoRiegoId;
            const metodo = metodos.find((m) => m.id === metodoId);
            return { cultivo, metodo };
        }).filter((r) => r.metodo);
    }, [celdas, riegoPorCultivo, metodoRiegoId]);
    useEffect(() => {
        onCapasCambian?.({ celdasPintadas: pintadas, rejilla });
        // Sin dueño saliente que limpiar explícito: el mismo apretón de
        // manos de `onPintorMontado`/`onPintorDesmontado` (ver más abajo) ya
        // resetea `capasPintor` a null en MapPage.jsx en cuanto este
        // componente se desmonta.
    }, [pintadas, rejilla, onCapasCambian]);

    // ── Escala viva: cm / m / km según el zoom ───────────────────────────
    //
    // Mide en la PANTALLA, no en el mundo: toma dos puntos separados 80 px
    // en el centro del mapa y los convierte a metros reales
    // (`distanciaM`), que es como ya funciona cualquier barra de escala de
    // mapa. La unidad se elige sola por el tamaño del resultado. Es el
    // texto que confirma en palabras lo mismo que la malla de abajo ya
    // muestra dibujado.
    useEffect(() => {
        if (!mapaVivo(mapa)) return undefined;
        const calcular = () => {
            // El mapa dispara 'move' antes de que React llegue a
            // desmontar este efecto: sin la guarda, perder el contexto
            // WebGL a media sesión hacía que el siguiente 'move' llamara
            // a `unproject` sobre un mapa sin estilo.
            if (!mapaVivo(mapa)) return;
            const centro = mapa.getContainer().getBoundingClientRect();
            const cx = centro.width / 2, cy = centro.height / 2;
            const a = mapa.unproject([cx - 40, cy]);
            const b = mapa.unproject([cx + 40, cy]);
            const metros = distanciaM([a.lng, a.lat], [b.lng, b.lat]);
            if (!Number.isFinite(metros) || metros <= 0) { setEscala(null); return; }
            if (metros < 1) setEscala(`${Math.round(metros * 100)} cm`);
            else if (metros < 1000) setEscala(`${metros < 10 ? metros.toFixed(1) : Math.round(metros)} m`);
            else setEscala(`${(metros / 1000).toFixed(1)} km`);
        };
        calcular();
        mapa.on('move', calcular);
        return () => mapa.off('move', calcular);
    }, [mapa]);

    // ── La REGLA de los bordes y la vista previa del equipo ───────────────
    //
    // ── Por qué una regla y no una rejilla ──────────────────────────────
    //
    // Aquí hubo una malla que cruzaba el mapa entero, y se rehízo tres
    // veces sin quedar bien: se veía "muy opaca", no se entendía a qué
    // distancia correspondía cada cuadro, y en la última versión llegó a
    // dibujar más de cien líneas por eje en cada movimiento de cámara —
    // reportado tal cual: "va re mal en optimización, se están creando
    // mallas infinitas".
    //
    // El problema de fondo no era el ajuste: era la idea. Con la cámara
    // inclinada (Ciudad 3D), una rejilla de paso constante EN EL MUNDO se
    // amontona en pantalla conforme se acerca al horizonte, y ninguna
    // opacidad la salva de eso. Un plano topográfico no resuelve la
    // escala con una rejilla encima del dibujo: la resuelve con el MARGEN
    // GRADUADO — marcas en los bordes que dicen cuánto mide un tramo.
    //
    // Eso es lo que se dibuja ahora: marcas cortas en el borde superior e
    // izquierdo, separadas por un paso "redondo" (1/2/5 × 10^n) medido en
    // el centro de la cámara, con su cifra. No tapa la imagen, se lee de
    // un vistazo, y cuesta una veintena de segmentos por cuadro en vez de
    // miles de puntos reproyectados.
    //
    // ── Y por qué sigue siendo un `<canvas>` de pantalla ────────────────
    //
    // Por lo mismo que ya documentó `trazadoCapa3d.js`: una capa `line` de
    // MapLibre se PLANCHA sobre la textura del terreno y el relieve y los
    // árboles 3D se la comen. Esto es DOM por encima del WebGL, así que
    // nada del mapa puede taparlo. La rejilla de mecates, que sí es
    // geometría real del terreno, va por el otro camino (`onCapasCambian`
    // → MapView, capa 3D de verdad).
    useEffect(() => {
        if (!mapaVivo(mapa)) return undefined;
        const canvas = canvasMallaRef.current;
        if (!canvas) return undefined;
        const ctx = canvas.getContext('2d');

        const redibujar = () => {
            if (!mapaVivo(mapa)) return;
            const cont = mapa.getContainer();
            const dpr = window.devicePixelRatio || 1;
            const anchoCss = cont.clientWidth || 1;
            const altoCss = cont.clientHeight || 1;
            if (canvas.width !== anchoCss * dpr || canvas.height !== altoCss * dpr) {
                canvas.width = anchoCss * dpr;
                canvas.height = altoCss * dpr;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, anchoCss, altoCss);

            // Escala de referencia: metros por píxel EN EL CENTRO de la
            // cámara, medidos igual que el chip de "Escala viva" de arriba
            // (dos puntos fijos en píxeles de pantalla). Es la única
            // lectura honesta con la cámara inclinada: cerca del horizonte
            // un píxel vale muchísimos más metros, y promediar los dos
            // extremos no describe ninguno de los dos.
            const cxPx = anchoCss / 2;
            const cyPx = altoCss / 2;
            const pA = mapa.unproject([cxPx - 100, cyPx]);
            const pB = mapa.unproject([cxPx + 100, cyPx]);
            const metrosPorPx = distanciaM([pA.lng, pA.lat], [pB.lng, pB.lat]) / 200;
            if (!Number.isFinite(metrosPorPx) || metrosPorPx <= 0) return;

            // ── Marcas del borde ────────────────────────────────────────
            // Un paso "redondo" que caiga cerca de los 80 px: suficiente
            // para leer la cifra sin que las marcas se toquen.
            const pasos = [0.5, 1, 2, 5, 10, MECATE_LADO_M, 25, 50, 100, 250,
                500, 1000, 2000, 5000];
            const objetivoM = metrosPorPx * 80;
            const pasoM = pasos.reduce(
                (mejor, p) => (Math.abs(p - objetivoM) < Math.abs(mejor - objetivoM) ? p : mejor),
                pasos[0]);
            const pasoPx = pasoM / metrosPorPx;

            const textoDe = (m) => (m < 1000
                ? `${m < 10 ? m : Math.round(m)} m`
                : `${(m / 1000).toFixed(m % 1000 ? 1 : 0)} km`);

            const tinta = token('--text-strong', '#121a1c');
            const suave = token('--text-muted', '#6e7372');
            const papel = token('--surface-overlay', 'rgba(253,254,249,0.85)');

            // Franja de fondo para que las marcas se lean sobre foto
            // satelital clara u oscura por igual — el mismo recurso que
            // usa cualquier plano: el margen tiene su propio papel.
            const GRUESO = 22;

            // ── Dónde TERMINA la regla de arriba ────────────────────────
            //
            // Los controles nativos de MapLibre (zoom, brújula, inclinar) y
            // los de capas viven anclados a las esquinas de ARRIBA, dentro
            // del propio contenedor del mapa. La regla cruzaba por debajo y
            // sus cifras quedaban tapadas justo ahí — reportado con
            // captura: "la regla choca con el hub de zoom".
            //
            // Se les pregunta a ellos dónde están, en vez de reservar un
            // ancho a ojo: los controles cambian (aparece el de capas, se
            // esconde el de terreno) y un número fijo se quedaría corto o
            // dejaría un hueco. Se mide contra el contenedor del mapa, que
            // es el mismo origen que usa este lienzo.
            // Solo se recorta por la DERECHA: las cifras de la regla son
            // acumulativas desde el origen, así que empezarla más adentro
            // haría que "50 m" no midiera 50 m desde ninguna parte.
            const HOLGURA_CTRL = 8;
            const cajaMapa = cont.getBoundingClientRect();
            let finRegla = anchoCss;
            // Se miran los CONTROLES (`.maplibregl-ctrl`, las cajas que de
            // verdad ocupan sitio) y no sus contenedores de posición
            // (`.maplibregl-ctrl-top-right`), que miden cero: son solo
            // anclas. Y se pregunta por SOLAPE con la banda de la regla, no
            // por en qué esquina están declarados — el mismo mapa pone los
            // controles arriba en este paso y abajo en la pantalla del
            // mapa, así que fiarse de la clase de la esquina fallaría en
            // uno de los dos sitios.
            for (const ctrl of cont.querySelectorAll('.maplibregl-ctrl')) {
                const r = ctrl.getBoundingClientRect();
                const arriba = r.top - cajaMapa.top;
                const solapa = r.width > 0 && arriba < GRUESO && arriba + r.height > 0;
                if (solapa) {
                    finRegla = Math.min(finRegla, r.left - cajaMapa.left - HOLGURA_CTRL);
                }
            }
            // Si los controles se comieran casi todo el ancho (una ventana
            // muy angosta), mejor la regla entera que un muñón de dos
            // marcas: ahí el estorbo es menor que la pérdida.
            if (finRegla < pasoPx * 2) finRegla = anchoCss;

            ctx.fillStyle = papel;
            ctx.fillRect(0, 0, finRegla, GRUESO);
            ctx.fillRect(0, 0, GRUESO, altoCss);
            // Filo interior de la regla: cierra la franja contra el mapa y
            // le da el borde que tiene un margen graduado de verdad.
            ctx.strokeStyle = suave;
            ctx.globalAlpha = 0.5;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, GRUESO + 0.5);
            ctx.lineTo(finRegla, GRUESO + 0.5);
            ctx.moveTo(GRUESO + 0.5, 0);
            ctx.lineTo(GRUESO + 0.5, altoCss);
            ctx.stroke();
            ctx.globalAlpha = 1;

            ctx.font = '600 10px system-ui, sans-serif';
            ctx.textBaseline = 'top';

            // El CERO, en la esquina donde nacen las dos reglas. Sin él, la
            // primera cifra ("40 m") se leía como si midiera desde el borde
            // de la pantalla y no desde un origen — reportado: "la regla no
            // marca los 0.0 m".
            ctx.fillStyle = tinta;
            ctx.textAlign = 'center';
            ctx.fillText('0', GRUESO / 2, 6);
            ctx.textAlign = 'left';

            // Cada paso se parte en CUATRO marcas menudas. Es lo que hace
            // legible una regla: las cifras dan la referencia gruesa y las
            // subdivisiones dejan estimar a ojo lo que hay en medio, sin
            // añadir una sola cifra más de ruido.
            const SUBDIVISIONES = 4;
            const MAX_MARCAS = 40; // tope de cordura; en uso normal no se alcanza

            const marcasEje = (largo, dibujar) => {
                for (let i = 1; i <= MAX_MARCAS; i++) {
                    const d = GRUESO + pasoPx * i;
                    if (d > largo) break;
                    dibujar(d, i, true);
                    for (let s = 1; s < SUBDIVISIONES; s++) {
                        const dm = GRUESO + pasoPx * (i - 1) + (pasoPx * s) / SUBDIVISIONES;
                        if (dm < largo) dibujar(dm, i, false);
                    }
                }
            };

            // Borde superior.
            marcasEje(finRegla, (x, i, mayor) => {
                ctx.strokeStyle = mayor ? tinta : suave;
                ctx.globalAlpha = mayor ? 1 : 0.6;
                ctx.beginPath();
                ctx.moveTo(x, GRUESO);
                ctx.lineTo(x, GRUESO - (mayor ? 9 : 4));
                ctx.stroke();
                ctx.globalAlpha = 1;
                if (mayor) {
                    ctx.fillStyle = tinta;
                    ctx.fillText(textoDe(pasoM * i), x + 3, 5);
                }
            });
            // Borde izquierdo.
            marcasEje(altoCss, (y, i, mayor) => {
                ctx.strokeStyle = mayor ? tinta : suave;
                ctx.globalAlpha = mayor ? 1 : 0.6;
                ctx.beginPath();
                ctx.moveTo(GRUESO, y);
                ctx.lineTo(GRUESO - (mayor ? 9 : 4), y);
                ctx.stroke();
                ctx.globalAlpha = 1;
                if (mayor) {
                    ctx.save();
                    ctx.translate(7, y + 3);
                    ctx.rotate(-Math.PI / 2);
                    ctx.textAlign = 'right';
                    ctx.fillStyle = tinta;
                    ctx.fillText(textoDe(pasoM * i), 0, 0);
                    ctx.restore();
                    ctx.textAlign = 'left';
                }
            });

            // ── Vista previa de la instalación ──────────────────────────
            //
            // Pedido explícito: "al presionar debería salir un rectángulo
            // del área donde está la infraestructura como previo [...] debe
            // decirme cuál es el inicio y cuál el final, siendo el inicio
            // donde está la bomba y el final los paneles".
            //
            // Es una vista GENÉRICA, no un cálculo: el sitio exacto sale
            // del motor al dimensionar (`trazado.py::sprites_equipo`), y
            // aquí solo se enseña la disposición estándar —bomba en el
            // pozo, paneles a los 20 m en la dirección elegida— para que se
            // entienda qué significa el rumbo ANTES de calcular nada.
            //
            // En TERRACOTA (`--map-equipo`) y no en el azul del diagrama:
            // sobre foto satelital el azul se apaga contra el verde y el
            // pardo. Es el mismo criterio de §10 que ya rige el marcador.
            const yHorRejilla = yHorizonte(mapa);
            const finitoRejilla = (p) => delanteDeCamara(p, yHorRejilla);

            // ── Todo lo de abajo, DENTRO del marco de la regla ──────────
            //
            // El recinto, la red y sus rótulos se pintaban encima de la
            // franja graduada y tapaban sus cifras — reportado con captura:
            // "el área roja de infraestructura no está por debajo de la
            // regla, se come a la regla, y lo mismo las tuberías". Se
            // recorta el lienzo al interior del marco: lo que cruza el
            // borde se corta limpio contra la regla, que queda siempre
            // encima y legible.
            ctx.save();
            ctx.beginPath();
            ctx.rect(GRUESO + 1, GRUESO + 1, anchoCss - GRUESO - 1, altoCss - GRUESO - 1);
            ctx.clip();

            // ── Cuadritos a escala por donde puede ir la tubería ────────
            //
            // Pedido con captura: "al hacer determinado zoom que salgan
            // cuadritos a escala para indicar mejor dónde se va a trazar la
            // tubería; como los cuadros son grandes no se agarra bien". La
            // red se engancha a la orilla de cada mecate cada PASO_NODO_M
            // (utils/redConduccion.js) — esto dibuja justo esas marcas, así
            // que lo que se ve es por donde de verdad puede pasar. Solo con
            // zoom suficiente (≥ 12 px por paso): más lejos serían rayas
            // amontonadas, que es lo que ya se descartó (ver "Por qué una
            // regla y no una rejilla" arriba). Y solo mecates a la vista.
            if (PASO_NODO_M / metrosPorPx >= 12 && celdasParcela.length) {
                ctx.strokeStyle = tinta;
                ctx.globalAlpha = 0.18;
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (const celda of celdasParcela) {
                    const e = celda.esquinas;
                    if (!e || e.length !== 4) continue;
                    const q = e.map((c) => mapa.project(c));
                    if (!q.every(finitoRejilla)) continue;
                    const fuera = q.every((p) => p.x < 0) || q.every((p) => p.x > anchoCss)
                        || q.every((p) => p.y < 0) || q.every((p) => p.y > altoCss);
                    if (fuera) continue;
                    // Líneas entre lados opuestos, por los mismos puntos que
                    // usa la red.
                    for (const [a0, a1, b0, b1] of [[0, 1, 3, 2], [1, 2, 0, 3]]) {
                        const pa = puntosDelLado(e[a0], e[a1], distanciaM(e[a0], e[a1]));
                        const pb = puntosDelLado(e[b0], e[b1], distanciaM(e[b0], e[b1]));
                        if (pa.length !== pb.length) continue;
                        for (let k = 1; k < pa.length - 1; k++) {
                            const x = mapa.project(pa[k]);
                            const y = mapa.project(pb[k]);
                            ctx.moveTo(x.x, x.y);
                            ctx.lineTo(y.x, y.y);
                        }
                    }
                }
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            if (puntoEquipo && Array.isArray(vertices) && vertices.length >= 3) {
                const [ux, uy] = direccionEquipo(vertices, puntoEquipo, orientacionEquipo);
                const [lngP, latP] = puntoEquipo;
                const mLat = metrosPorGradoLat(latP);
                const mLng = metrosPorGradoLng(latP);
                const vx = -uy;
                const vy = ux;
                const enMundo = (adelante, lado) => [
                    lngP + (ux * adelante + vx * lado) / mLng,
                    latP + (uy * adelante + vy * lado) / mLat,
                ];
                const punto = (adelante, lado) => mapa.project(enMundo(adelante, lado));

                const bomba = punto(0, 0);
                const centro = punto(DISTANCIA_ARREGLO_M, 0);
                const esquinas = [
                    punto(DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2),
                    punto(DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2),
                    punto(DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2),
                    punto(DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2),
                ];
                // Delante de la cámara, no solo finito: con la vista
                // inclinada, un punto por detrás se proyecta finito y del
                // lado contrario (ver utils/horizonte.js) y el equipo se
                // dibujaba disparado hacia arriba, fuera del lienzo.
                const yHor = yHorizonte(mapa);
                const finito = (p) => delanteDeCamara(p, yHor);

                if (finito(bomba) && esquinas.every(finito)) {
                    const equipo = token('--map-equipo', '#a33c1f');
                    const halo = token('--map-equipo-halo', '#ffffff');

                    // Halo debajo de todo el trazo: sobre foto satelital un
                    // trazo sin filo claro se pierde en la sombra del dosel.
                    // Mismo recurso que ya usan las líneas de riego del
                    // trazado dimensionado (`riego-cableado-halo`).
                    const conHalo = (dibuja) => {
                        ctx.strokeStyle = halo;
                        ctx.lineWidth = 6;
                        ctx.globalAlpha = 0.85;
                        dibuja();
                        ctx.globalAlpha = 1;
                        ctx.strokeStyle = equipo;
                        ctx.lineWidth = 2.5;
                        dibuja();
                    };

                    // ── El RECINTO del equipo, a escala ─────────────────
                    //
                    // El área que hay que dejar libre para la instalación:
                    // la envolvente de las piezas (bomba en el pozo,
                    // controlador adelantado y a un lado, arreglo al fondo)
                    // más su holgura de montaje. Es el MISMO rectángulo que
                    // el trazado ya dimensionado dibuja como `zona_equipo`
                    // (`trazado.py`), con su mismo margen y su mismo
                    // punteado — pedido explícito: "no sale el remarco del
                    // área estándar que usamos para eso [...] me gustaría el
                    // área total a escala".
                    //
                    // Va PRIMERO para quedar debajo de la tubería y del
                    // arreglo: es el suelo reservado, no una pieza.
                    // La envolvente ya está resuelta arriba (`RECINTO_*`),
                    // a partir de la misma lista de piezas que usa el texto
                    // del panel: dibujo y cifra no pueden separarse.
                    const recinto = [
                        punto(RECINTO_A_MIN, RECINTO_B_MIN), punto(RECINTO_A_MAX, RECINTO_B_MIN),
                        punto(RECINTO_A_MAX, RECINTO_B_MAX), punto(RECINTO_A_MIN, RECINTO_B_MAX),
                    ];
                    if (recinto.every(finito)) {
                        ctx.beginPath();
                        ctx.moveTo(recinto[0].x, recinto[0].y);
                        for (const e of recinto.slice(1)) ctx.lineTo(e.x, e.y);
                        ctx.closePath();
                        // Relleno tenue y filo punteado: marca superficie
                        // RESERVADA, que es lo contrario de lo que dicen los
                        // rellenos sólidos de los mecates sembrados.
                        ctx.fillStyle = equipo;
                        ctx.globalAlpha = 0.12;
                        ctx.fill();
                        ctx.globalAlpha = 1;
                        ctx.setLineDash([6, 4]);
                        ctx.strokeStyle = halo;
                        ctx.lineWidth = 3.5;
                        ctx.stroke();
                        ctx.strokeStyle = equipo;
                        ctx.lineWidth = 1.8;
                        ctx.stroke();
                        ctx.setLineDash([]);
                    }

                    // ── La RED de tubería, ramal por ramal ──────────
                    //
                    // Ya no es una recta al mecate más cercano: es la red
                    // completa que calcula `redDeConduccion` —todos los
                    // bloques sembrados, cada uno colgado del ramal ya
                    // tendido más cerca, con las rectas tensadas—. Se
                    // dibuja tal cual: lo que se ve es lo que se guarda y
                    // lo que dimensiona la bomba.
                    const rotulosRed = [];
                    if (conduccion) {
                        conduccion.tramos.forEach((tramo, i) => {
                            const proyectado = tramo.map((c) => mapa.project(c));
                            // Lo que queda por detrás de la cámara no se
                            // dibuja, y el segmento que cruza el horizonte
                            // se corta en él. Antes se saltaba el tramo
                            // entero si UN vértice no era finito — y si era
                            // finito pero reflejado, se dibujaba disparado
                            // hacia arriba (reportado con captura).
                            const visibles = recortarAlHorizonte(proyectado, yHor);
                            if (!visibles.length) return;
                            // Para las flechas y el rótulo se usa el trozo
                            // más largo que quedó a la vista.
                            const enPantalla = visibles.reduce((a, b) => (b.length > a.length ? b : a));
                            for (const trozo of visibles) {
                                conHalo(() => {
                                    ctx.beginPath();
                                    ctx.moveTo(trozo[0].x, trozo[0].y);
                                    for (const q of trozo.slice(1)) ctx.lineTo(q.x, q.y);
                                    ctx.stroke();
                                });
                            }

                            // ── Por dónde va el agua ──────────────────
                            //
                            // Reportado mirando el mapa: "hay veces que no
                            // se entiende dónde entra y dónde sale, el
                            // flujo del agua sería bueno indicarlo". Una
                            // línea sin sentido obliga a deducirlo por la
                            // posición de la bomba, y con varios ramales
                            // que se cruzan eso ya no se puede. Las puntas
                            // van EN el trazo, no al lado, para que se lean
                            // como parte de la tubería y no como otra capa.
                            //
                            // Los vértices ya vienen en el sentido de la
                            // corriente: la búsqueda de camino sale de lo
                            // ya tendido y llega al bloque, nunca al revés.
                            // Separadas y GRANDES. A 46 px con punta de 5 px
                            // salían tantas y tan chicas que la línea se
                            // leía como una raya de puntos, no como una
                            // tubería con sentido — reportado: "se puntea,
                            // es un poco raro". Menos flechas y más
                            // legibles dicen lo mismo sin ensuciar el trazo.
                            const PASO_FLECHA_PX = 110;
                            const PUNTA = 9;
                            let sobra = PASO_FLECHA_PX / 2;
                            for (let s = 0; s < enPantalla.length - 1; s++) {
                                const a = enPantalla[s];
                                const b = enPantalla[s + 1];
                                const largo = Math.hypot(b.x - a.x, b.y - a.y);
                                // Un segmento más corto que la propia punta
                                // no lleva flecha: sería un borrón sobre el
                                // codo, no una indicación de por dónde va el
                                // agua. Con la red llegando a cada mecate hay
                                // muchos tramos cortos y esto importa.
                                if (largo < PUNTA * 3) continue;
                                const ux = (b.x - a.x) / largo;
                                const uy = (b.y - a.y) / largo;
                                for (let d = sobra; d < largo; d += PASO_FLECHA_PX) {
                                    const px = a.x + ux * d;
                                    const py = a.y + uy * d;
                                    conHalo(() => {
                                        ctx.beginPath();
                                        const ala = PUNTA * 0.6;
                                        ctx.moveTo(px - ux * PUNTA - uy * ala, py - uy * PUNTA + ux * ala);
                                        ctx.lineTo(px, py);
                                        ctx.lineTo(px - ux * PUNTA + uy * ala, py - uy * PUNTA - ux * ala);
                                        ctx.stroke();
                                    });
                                }
                                sobra = ((sobra - largo) % PASO_FLECHA_PX + PASO_FLECHA_PX)
                                    % PASO_FLECHA_PX;
                            }

                            // Cuánto mide ESTE ramal. Antes solo se decía el
                            // total debajo del mapa, que es la suma de todo
                            // y no dice cuánta tubería pide cada destino
                            // (reportado: "no dice cuántas medidas hay
                            // dentro del área, solo el total abajo"). En el
                            // punto medio del ramal, que es donde hay sitio.
                            const ramal = conduccion.ramales?.[i];
                            if (ramal) {
                                const medio = enPantalla[Math.floor(enPantalla.length / 2)];
                                rotulosRed.push({
                                    texto: ramal.bloque
                                        ? `${ramal.longitud_m} m al bloque ${ramal.bloque}`
                                        : `${ramal.longitud_m} m desde el pozo`,
                                    x: medio.x,
                                    y: medio.y - 14,
                                });
                            }
                        });
                    }

                    // El tramo pozo → paneles, punteado: no es zanja, es la
                    // relación entre las dos piezas. También en escuadra,
                    // por lo mismo que la tubería.
                    ctx.setLineDash([5, 4]);
                    conHalo(() => {
                        ctx.beginPath();
                        ctx.moveTo(bomba.x, bomba.y);
                        ctx.lineTo(centro.x, centro.y);
                        ctx.stroke();
                    });
                    ctx.setLineDash([]);

                    // El recinto de los paneles.
                    ctx.beginPath();
                    ctx.moveTo(esquinas[0].x, esquinas[0].y);
                    for (const e of esquinas.slice(1)) ctx.lineTo(e.x, e.y);
                    ctx.closePath();
                    ctx.fillStyle = equipo;
                    ctx.globalAlpha = 0.35;
                    ctx.fill();
                    ctx.globalAlpha = 1;
                    ctx.strokeStyle = halo;
                    ctx.lineWidth = 4;
                    ctx.stroke();
                    ctx.strokeStyle = equipo;
                    ctx.lineWidth = 2.5;
                    ctx.stroke();

                    // Inicio y fin, dichos con todas las letras.
                    const etiqueta = (texto, x, y) => {
                        ctx.font = '600 11px system-ui, sans-serif';
                        const w = ctx.measureText(texto).width;
                        ctx.fillStyle = papel;
                        ctx.fillRect(x - w / 2 - 5, y - 8, w + 10, 17);
                        ctx.fillStyle = equipo;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(texto, x, y);
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'top';
                    };
                    // "Tu pozo" y no "Aquí la bomba" ni "La bomba, en tu
                    // pozo". Lo que se marca es EL POZO, y eso es cierto
                    // siempre; dónde queda la bomba depende de cuál se
                    // proponga, y eso todavía no se sabe en este paso:
                    //
                    //   · Sumergible (23 de las 26 del catálogo) va DENTRO
                    //     del pozo.
                    //   · De superficie (3, con succión de 7 a 9 m) va al
                    //     lado, en la superficie, y succiona.
                    //
                    // Poner "la bomba" aquí afirmaba lo primero para todos
                    // los casos. La diferencia son un par de metros y no
                    // mueve el cálculo, pero un rótulo no debe afirmar algo
                    // que puede ser falso.
                    etiqueta('Aquí tu pozo y tu bomba', bomba.x, bomba.y - 22);
                    etiqueta('Aquí los paneles', centro.x, centro.y);
                    // Al final, para que ningún trazo posterior los tape.
                    for (const r of rotulosRed) etiqueta(r.texto, r.x, r.y);

                    // ── Qué bloque es cada uno ────────────────────────────
                    //
                    // Los mecates pegados entre sí son UN bloque de riego, y
                    // llevan número por el orden en que les llega el agua
                    // (ver `redConduccion.js`). Sin el rótulo, "18 m al
                    // bloque 2" en un ramal no dice a qué parte del terreno
                    // se refiere. El número es el mismo que se guarda con la
                    // parcela, así que el mapa, el documento y una revisión
                    // en campo hablan de lo mismo.
                    const porBloque = new Map();
                    for (const celda of celdasParcela) {
                        const n = conduccion?.bloqueDeCelda?.[celda.clave];
                        if (!n) continue;
                        if (!porBloque.has(n)) porBloque.set(n, []);
                        porBloque.get(n).push(celda);
                    }
                    for (const [numero, suyas] of porBloque) {
                        // En el centro del bloque entero, no de una celda:
                        // un bloque de seis mecates con el número en una
                        // esquina se lee como si fuera solo de ese mecate.
                        let sx = 0;
                        let sy = 0;
                        let n = 0;
                        for (const celda of suyas) {
                            for (const esquina of celda.esquinas) {
                                const q = mapa.project(esquina);
                                if (!finito(q)) continue;
                                sx += q.x; sy += q.y; n += 1;
                            }
                        }
                        if (n) etiqueta(`Bloque ${numero}`, sx / n, sy / n);
                    }
                }
            }
            ctx.restore();
        };

        redibujar();
        mapa.on('move', redibujar);
        window.addEventListener('resize', redibujar);
        return () => {
            mapa.off('move', redibujar);
            window.removeEventListener('resize', redibujar);
        };
    }, [mapa, puntoEquipo, orientacionEquipo, vertices, conduccion, celdasParcela]);

    // ── Colocar / mover el punto ──────────────────────────────────────────
    const evaluarYFijar = (lng, lat, { confirmado = false } = {}) => {
        // Un toque/arrastre puede llegar justo después de que se perdió el
        // contexto WebGL (el evento ya estaba en cola) — sin esto,
        // `queryTerrainElevation`/`project` unas líneas más abajo revientan
        // sobre un mapa sin estilo.
        if (!mapaVivo(mapa)) return;
        if (!pointInFeature(lng, lat, yucatanFrontera)) {
            setAviso({ tono: 'danger', texto: 'Fuera de Yucatán. Toca un punto dentro del estado.' });
            return;
        }
        const elevacion = mapa.queryTerrainElevation({ lng, lat }, { exaggerated: false });
        const puntoPantalla = mapa.project([lng, lat]);
        const { tipo } = clasificarPunto(mapa, { lng, lat }, elevacion, puntoPantalla);
        if (impideMarcar(tipo)) {
            const texto = tipo === 'manglar'
                ? 'Ahí es manglar, zona protegida. Toca un punto de tierra firme.'
                : tipo === 'cienaga'
                    ? 'Ahí se inunda, es humedal. Toca un punto de tierra firme.'
                    : 'Ahí es agua. Toca un punto de tierra firme.';
            setAviso({ tono: 'danger', texto });
            return;
        }

        const contexto = { vertices, celdas, origen, angulo };
        if (!confirmado && puntoColisionaConCultivo([lng, lat], contexto)) {
            presentAlert({
                header: 'Ahí ya sembraste',
                message: 'Ese punto cae sobre un mecate con cultivo asignado. '
                    + 'Si tu pozo está de verdad ahí, se puede marcar igual. '
                    + 'Es un hecho del terreno, no algo que decidamos aquí.',
                buttons: [
                    { text: 'Elegir otro punto', role: 'cancel' },
                    {
                        text: 'Mi pozo sí está ahí',
                        handler: () => evaluarYFijar(lng, lat, { confirmado: true }),
                    },
                ],
            });
            return;
        }

        // Lejos del trazo: no bloquea, solo avisa. La distancia real la
        // recalcula el backend al guardar (`_longitud_conduccion_real`) y
        // ya entra en la selección de bomba.
        //
        // Al BORDE, no al vértice más cercano. Medir contra las esquinas
        // daba un número que la propia regla del mapa desmiente: con lados
        // de 188 m, un pozo pegado a la orilla queda a 50 m del terreno y a
        // 95 m de la esquina, y el aviso cantaba los 95 (reportado con
        // captura: "dice que está lejos a 95 m pero al pasar la regla veo
        // que son 55"). `bordeMasCercano` proyecta perpendicularmente sobre
        // cada lado, que es por donde de verdad entra la tubería — y es la
        // misma función que ya usa el dibujo, así que ahora el aviso y la
        // línea roja hablan del mismo metro.
        // Lejos DEL CULTIVO: ya no se decide aquí. Se deriva de la red
        // trazada (`pozoLejos`, abajo) para que se vea también al arrastrar
        // el marcador y al volver a abrir el paso, y mide la tubería hasta
        // el primer mecate sembrado, no la distancia a la orilla.
        let avisoDistancia = null;

        // Espacio: solo si hay una propuesta calculada de la que sacar
        // cuántos paneles hacen falta (ver limitación conocida, arriba).
        if (numPaneles && (anchoPanelM || PANEL_ANCHO_RESPALDO_M)) {
            const libres = mecatesLibresAlrededor([lng, lat], contexto);
            const caben = panelesQueCaben(libres, anchoPanelM || PANEL_ANCHO_RESPALDO_M);
            if (caben < numPaneles) {
                avisoDistancia = {
                    tono: 'warning',
                    texto: caben > 0
                        ? `Ese hueco alcanza para unos ${caben} de los ${numPaneles} `
                          + 'paneles que hacen falta. Prueba un punto con más espacio.'
                        : 'Ahí no cabe ni un panel. Prueba un punto con más espacio '
                          + 'libre alrededor.',
                };
            }
        }

        // El éxito ya NO se guarda como texto fijo: se DERIVA de
        // `puntoEquipo` al pintar (ver el chip más abajo). Guardado aquí
        // como texto, sobrevivía a un cambio de zona activa —CuadriculaPozo
        // no se desmonta al cambiar de pestaña, solo cambian sus props— y
        // seguía diciendo "Pozo marcado" sobre una Zona 2 que en realidad
        // no tenía ninguno. Aquí solo se limpia un aviso de warning/danger
        // que ya no aplica.
        setAviso(avisoDistancia ?? null);
        onCambiarPuntoEquipo([lng, lat]);
    };

    // ¿Se puede ajustar el reparto a mano aquí? Solo con DOS zonas con pozo
    // de verdad: con una sola no hay a dónde mover nada, y ofrecer el
    // selector sería ofrecer una acción que no hace nada.
    const zonasConPozoN = [
        puntoEquipo, ...otrasZonas.map((z) => z.puntoEquipo),
    ].filter(Boolean).length;
    const puedeAjustarZonas = Boolean(onAsignarZona) && zonasConPozoN >= 2;
    // Quitar tubería NO pide dos pozos: también vale con uno ("este mecate
    // lo riego a mano, no le tiendo tubo"). Pide un pozo marcado, porque
    // sin él no hay red de la que quitar nada.
    const puedeQuitarTuberia = Boolean(onQuitarTuberia) && Boolean(puntoEquipo);

    // Qué mecate se tocó. Recorre las celdas y devuelve la que contiene el
    // punto — `pointInRing` es la misma prueba que ya usa `conduccion` para
    // decidir si el pozo cayó dentro del trazo.
    const asignarPorToque = (lng, lat) => {
        const celda = celdasParcela.find(
            (c) => pointInRing(lng, lat, c.esquinas));
        if (!celda) {
            setAviso({ tono: 'warning',
                texto: 'Ahí no hay ningún mecate. Toca uno de los cuadros del trazo.' });
            return;
        }
        onAsignarZona(celda.clave, numeroZonaActiva);
        setAviso(null);
    };

    // Toca un mecate y la tubería deja de llegarle (o vuelve a llegarle).
    // Se hace por MECATE y no tocando la línea: la línea es un ramal que
    // alimenta a varios, y quitar de golpe más de lo que se tocó sorprende.
    // Tocando mecates el ramal desaparece solo cuando ya no alimenta a
    // nadie, y se ve en el momento porque la red se retraza en vivo.
    const alternarTuberia = (lng, lat) => {
        const celda = celdasParcela.find(
            (c) => pointInRing(lng, lat, c.esquinas));
        if (!celda) {
            setAviso({ tono: 'warning',
                texto: 'Ahí no hay ningún mecate. Toca uno de los cuadros del trazo.' });
            return;
        }
        const cultivo = celdas?.[celda.clave];
        if (!cultivo || cultivo === SIN_USAR) {
            setAviso({ tono: 'warning',
                texto: 'Ese mecate no está sembrado, así que no le llega tubería.' });
            return;
        }
        onQuitarTuberia(celda.clave);
        setAviso(null);
    };

    // El mapa vive fuera de React (maplibre): `mapa.on('click', ...)` se
    // registra UNA vez y no vuelve a correr solo porque cambien otras
    // props. Sin este ref, el oyente se quedaba con el `evaluarYFijar` (y
    // por tanto el `onCambiarPuntoEquipo`) de la ZONA que estaba activa
    // cuando el mapa se montó — cambiar a la Zona 2 y tocar el mapa movía
    // en silencio el pozo de la Zona 1, que es justo donde nunca se
    // notaba porque esa zona sí tenía ya un punto que "confirmaba" el
    // toque. Reportado tal cual: "no sale la opción para poner la bomba
    // de la zona dos". El ref siempre apunta a la versión más reciente.
    const evaluarYFijarRef = useRef(evaluarYFijar);
    // Refs no se leen ni escriben durante el render (react-hooks/refs): se
    // actualiza en un efecto SIN dependencias, que corre después de CADA
    // render — es lo que mantiene el ref siempre al día sin volver a
    // enganchar el oyente del mapa.
    //
    // El mismo recurso para el toque de AJUSTE: qué hace un click depende
    // de `modoToque`, que cambia sin que el oyente se vuelva a enganchar.
    const alTocarRef = useRef(null);
    useEffect(() => {
        evaluarYFijarRef.current = evaluarYFijar;
        alTocarRef.current = (lng, lat) => {
            if (modoToque === 'zonas' && puedeAjustarZonas) asignarPorToque(lng, lat);
            else if (modoToque === 'tuberia' && puedeQuitarTuberia) alternarTuberia(lng, lat);
            else evaluarYFijar(lng, lat);
        };
    });

    useEffect(() => {
        if (!mapaVivo(mapa) || !origen) return undefined;
        const alTocar = (e) => alTocarRef.current?.(e.lngLat.lng, e.lngLat.lat);
        mapa.on('click', alTocar);
        return () => mapa.off('click', alTocar);
    }, [mapa, origen]);

    // Al quedarse con una sola zona con pozo (se borró la otra) el modo de
    // ajuste dejaría de tener sentido y el mapa se quedaría sordo al toque
    // que coloca el pozo. Diferido, igual que el resto de los setState en
    // efectos de este archivo (`react-hooks/set-state-in-effect`).
    useEffect(() => {
        const sigueValiendo = modoToque === 'pozo'
            || (modoToque === 'zonas' && puedeAjustarZonas)
            || (modoToque === 'tuberia' && puedeQuitarTuberia);
        if (!sigueValiendo) Promise.resolve().then(() => setModoToque('pozo'));
    }, [modoToque, puedeAjustarZonas, puedeQuitarTuberia]);

    // Mismo motivo que arriba, para el aviso en sí: un "fuera de Yucatán"
    // o "ahí es agua" de la zona anterior no tiene por qué seguir siendo
    // cierto (ni falso) de la zona que se acaba de activar — se limpia al
    // cambiar, así cada zona empieza su propia lectura. Diferido (no en
    // línea): setState síncrono en el cuerpo del efecto encadena un
    // render extra — mismo recurso que ya usa NuevaParcelaModal.jsx.
    useEffect(() => {
        Promise.resolve().then(() => setAviso(null));
    }, [numeroZonaActiva]);

    // ── El marcador, arrastrable, igual de espíritu que el de MapView.jsx
    //     para reubicar el equipo tras guardar — aquí sin pegado al borde:
    //     justo lo que se pidió, colocación libre dentro o fuera del trazo.
    useEffect(() => {
        // Aquí es donde se reportó el fallo original: `addTo` (y
        // `setLngLat`, más abajo) proyectan el punto contra el estilo del
        // mapa por dentro — sobre un mapa que perdió el contexto WebGL,
        // "can't access property lng, e is undefined".
        if (!mapaVivo(mapa)) return undefined;
        if (!puntoEquipo) {
            marcadorRef.current?.remove();
            marcadorRef.current = null;
            return undefined;
        }
        if (!marcadorRef.current) {
            // `.setLngLat()` ANTES de `.addTo()`, no después: `addTo()` llama
            // a `_update()` por dentro, que proyecta `this._lngLat` contra el
            // mapa — sin una posición puesta todavía, eso es
            // `undefined.lng` y es EXACTAMENTE el crash reportado
            // ("can't access property 'lng', e is undefined", justo en esta
            // cadena `addTo → _update`). El `.setLngLat(puntoEquipo)` de más
            // abajo se queda igual, para cuando el marcador ya existe y solo
            // cambia de sitio.
            marcadorRef.current = new maplibregl.Marker({
                draggable: true, color: token('--map-marker', '#c0553f'),
            }).setLngLat(puntoEquipo).addTo(mapa);
            // Por el ref y no por `evaluarYFijar` directo: el marcador NO
            // se recrea al cambiar de zona si la zona nueva YA tenía su
            // propio punto (el `if (!marcadorRef.current)` de arriba se
            // salta y solo se mueve con `setLngLat`) — así que un
            // `dragend` capturado aquí en línea se quedaría arrastrando
            // el pozo de OTRA zona. Mismo motivo que el clic del mapa,
            // más abajo.
            marcadorRef.current.on('dragend', () => {
                const { lng, lat } = marcadorRef.current.getLngLat();
                evaluarYFijarRef.current(lng, lat);
            });
        }
        marcadorRef.current.setLngLat(puntoEquipo);
        return undefined;
    }, [mapa, puntoEquipo]);

    useEffect(() => () => marcadorRef.current?.remove(), []);

    // ── Pines quietos de las OTRAS zonas — solo para ubicarse, no se
    //     arrastran ni traen recinto: eso es privilegio de la zona activa.
    //     Reconcilia por número (crea/mueve/quita) en vez de tirar todo y
    //     rehacer, para no parpadear al cambiar de zona activa si esta
    //     zona no cambió de pozo.
    useEffect(() => {
        if (!mapaVivo(mapa)) return undefined;
        const vivos = new Set();
        for (const z of otrasZonas) {
            if (!z.puntoEquipo) continue;
            vivos.add(z.numero);
            let m = marcadoresOtrasZonasRef.current.get(z.numero);
            if (!m) {
                const el = document.createElement('div');
                el.className = 'cuadricula-pozo__pin-otra-zona';
                el.textContent = String(z.numero);
                m = new maplibregl.Marker({ element: el })
                    .setLngLat(z.puntoEquipo).addTo(mapa);
                marcadoresOtrasZonasRef.current.set(z.numero, m);
            } else {
                m.setLngLat(z.puntoEquipo);
            }
        }
        for (const [numero, m] of marcadoresOtrasZonasRef.current) {
            if (!vivos.has(numero)) {
                m.remove();
                marcadoresOtrasZonasRef.current.delete(numero);
            }
        }
        return undefined;
    }, [mapa, otrasZonas]);

    useEffect(() => () => {
        for (const m of marcadoresOtrasZonasRef.current.values()) m.remove();
        marcadoresOtrasZonasRef.current.clear();
    }, []);

    // ── Pedir prestado el lienzo del mapa principal — mismo apretón de
    //     manos que PintorMecates.jsx, ver el comentario grande de allá.
    useEffect(() => {
        const nodo = contenedorRef.current;
        if (!nodo || !onPintorMontado) return undefined;
        onPintorMontado(nodo);
        return () => onPintorDesmontado?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div className="cuadricula-pozo">
            {/* El lienzo del mapa (el destino del portal, ver
                MapView.jsx::portalDestino) y la malla de coordenadas son
                DOS nodos hermanos, no uno anidado dentro del otro: el mapa
                reubica su propio <canvas> WebGL DENTRO de `contenedorRef`
                de forma imperativa, así que si el canvas de la malla fuera
                hijo de ESE MISMO nodo, el orden de quién queda encima
                dependería de en qué momento corre cada efecto — con dos
                hermanos, el que va DESPUÉS en el JSX (la malla) siempre
                pinta encima, sin depender de esa carrera. */}
            <div className="cuadricula-pozo__mapa">
                <div className="cuadricula-pozo__lienzo" ref={contenedorRef} />
                <canvas ref={canvasMallaRef} className="cuadricula-pozo__malla" />

            </div>

            {/* Panel de control ABAJO (§10.1): es la zona del pulgar en
                móvil para lo que sigue siendo una DECISIÓN que tomar
                (riego/orientación). Lo que solo INFORMA (escala, metros de
                tubería, estado) vive arriba del todo, en `__lecturas`:
                estuvo flotando sobre el lienzo y ahí se encimaba con la
                regla y con los controles del propio mapa.

                "Riego por cultivo" y "Orientación del equipo" van en
                COLUMNAS reales (`IonGrid`/`IonCol`, §8: layout responsivo
                nativo, no un `@media` a mano) — apiladas en móvil
                (`size="12"`), lado a lado desde tablet/escritorio
                (`sizeMd="6"`), en vez de una columna angosta centrada que
                no usaba nada del ancho disponible (reportado: "todo al
                centro y raro... se ve mobile [aunque estés] en desktop"). */}
            <div className="cuadricula-pozo__panel">
                {/* ── Lecturas del mapa, FUERA del mapa ──────────────────
                    Estos dos chips (la escala y los metros de tubería) y la
                    banda de estado flotaban sobre el lienzo. Sobre foto
                    satelital, y con la regla graduada ya ocupando los
                    bordes, se encimaban entre ellos y con los controles del
                    propio mapa — reportado varias veces, con capturas.
                    Pedido explícito: "ponlo fuera del mapa [...] no quiero
                    la UI del mapa, lo más limpia posible".

                    Aquí abajo caben, se leen, y el mapa queda para lo que
                    es: ver el terreno y tocar dónde está el pozo. */}
                <div className="cuadricula-pozo__lecturas">
                    {escala && (
                        <IonChip className="cuadricula-pozo__escala" color="medium">
                            <IonIcon icon={locateOutline} />
                            <IonLabel>{`Mecate real ≈ ${MECATE_LADO_M} m · aquí ${escala}`}</IonLabel>
                        </IonChip>
                    )}
                    {tuberiaM != null && (
                        <IonChip className="cuadricula-pozo__tuberia" color="medium">
                            <IonIcon icon={gitCommitOutline} />
                            <IonLabel>{`Tubería al trazo ≈ ${tuberiaM} m`}</IonLabel>
                        </IonChip>
                    )}
                    {aviso && (
                        <IonChip
                            className="cuadricula-pozo__aviso"
                            color={aviso.tono}
                            onClick={() => setAviso(null)}
                        >
                            <IonIcon icon={aviso.tono === 'danger'
                                ? closeCircleOutline : warningOutline} />
                            <IonLabel className="ion-text-wrap">{aviso.texto}</IonLabel>
                        </IonChip>
                    )}
                    {/* "Pozo marcado" ya no es un aviso guardado — se LEE de
                        `puntoEquipo`, la misma prop que dice de qué zona es
                        este dibujo. Así cambia solo al cambiar de zona, sin
                        arrastrar el texto de la zona anterior. */}
                    {pozoLejos && !aviso && (
                        <IonChip className="cuadricula-pozo__aviso" color="warning">
                            <IonIcon icon={warningOutline} />
                            <IonLabel className="ion-text-wrap">
                                {`El pozo de la Zona ${numeroZonaActiva} queda a ${hastaCultivoM} m de `
                                    + 'tubería del primer mecate sembrado. Esos metros no riegan nada: '
                                    + 'se compran y le quitan presión a la bomba. Si hay agua más cerca '
                                    + 'del cultivo, el sistema sale más barato.'}
                            </IonLabel>
                        </IonChip>
                    )}
                    {puntoEquipo && !aviso && !pozoLejos && (
                        <IonChip className="cuadricula-pozo__aviso" color="success">
                            <IonIcon icon={checkmarkCircleOutline} />
                            <IonLabel className="ion-text-wrap">
                                Pozo marcado. Se puede ajustar arrastrando el marcador.
                            </IonLabel>
                        </IonChip>
                    )}
                    {!puntoEquipo && !aviso && modoToque === 'pozo' && (
                        <IonNote className="cuadricula-pozo__ayuda">
                            Toca el mapa donde está tu pozo. Puedes marcarlo
                            dentro o fuera del trazo.
                        </IonNote>
                    )}
                    {/* "Quitar el punto" JUNTO al estado del pozo, no al
                        final del paso: allí quedaba debajo de la cuadrícula
                        de rumbos y del segmento de modos, lejos de lo que
                        quita. Reportado: "el botón de quitar punto está mal
                        ubicado, hasta el final". */}
                    {puntoEquipo && (
                        <IonButton
                            fill="clear"
                            size="small"
                            color="medium"
                            className="cuadricula-pozo__quitar"
                            onClick={() => {
                                onCambiarPuntoEquipo(null);
                                onCambiarOrientacion?.(null);
                                setAviso(null);
                            }}
                        >
                            <IonIcon slot="start" icon={closeCircleOutline} />
                            Quitar el punto
                        </IonButton>
                    )}
                </div>

                {/* ── Qué hace tocar el mapa ─────────────────────────────
                    Solo con dos pozos o más: ahí el toque tiene dos
                    sentidos posibles y hay que poder decir cuál. Con un
                    solo pozo no aparece y todo sigue como siempre.

                    El reparto por cercanía es un punto de partida, no un
                    dogma: el agricultor sabe que ese mecate lo riega la
                    otra bomba aunque la tubería más corta diga otra cosa.
                    Lo que mueva a mano no lo vuelve a mover ningún
                    recálculo. */}
                {(puedeAjustarZonas || puedeQuitarTuberia) && (
                    <div className="cuadricula-pozo__seccion">
                        <IonSegment
                            value={modoToque}
                            onIonChange={(e) => setModoToque(e.detail.value)}
                        >
                            <IonSegmentButton value="pozo">
                                <IonLabel>Mover el pozo</IonLabel>
                            </IonSegmentButton>
                            {puedeAjustarZonas && (
                                <IonSegmentButton value="zonas">
                                    <IonLabel>Ajustar mecates</IonLabel>
                                </IonSegmentButton>
                            )}
                            {puedeQuitarTuberia && (
                                <IonSegmentButton value="tuberia">
                                    <IonLabel>Quitar tubería</IonLabel>
                                </IonSegmentButton>
                            )}
                        </IonSegment>
                        {modoToque === 'zonas' && (
                            <IonNote className="cuadricula-pozo__ayuda">
                                {`Toca un mecate para que lo riegue la bomba de la `
                                 + `Zona ${numeroZonaActiva}. Los que muevas a mano `
                                 + `se quedan como los dejes.`}
                            </IonNote>
                        )}
                        {modoToque === 'tuberia' && (
                            <IonNote className="cuadricula-pozo__ayuda">
                                Toca un mecate para que la tubería no le llegue, y
                                otra vez para devolvérsela. Lo que quites deja de
                                contar para esta bomba: se dimensiona para lo que
                                de verdad riega.
                            </IonNote>
                        )}
                        {Object.keys(zonasManuales).length > 0 && (
                            <IonChip
                                className="cuadricula-pozo__aviso"
                                color="medium"
                                onClick={() => onAsignarZona(null, null)}
                            >
                                <IonIcon icon={refreshOutline} />
                                <IonLabel className="ion-text-wrap">
                                    {Object.keys(zonasManuales).length === 1
                                        ? '1 mecate movido a mano. Toca para volver al reparto automático.'
                                        : `${Object.keys(zonasManuales).length} mecates movidos a mano. `
                                          + 'Toca para volver al reparto automático.'}
                                </IonLabel>
                            </IonChip>
                        )}
                        {sinTuberiaSet.size > 0 && (
                            <IonChip
                                className="cuadricula-pozo__aviso"
                                color="warning"
                                onClick={() => onQuitarTuberia(null)}
                            >
                                <IonIcon icon={warningOutline} />
                                <IonLabel className="ion-text-wrap">
                                    {sinTuberiaSet.size === 1
                                        ? `1 mecate sin tubería en la Zona ${numeroZonaActiva}: está sembrado y esta `
                                          + 'bomba no lo riega. Toca para volver a tenderla.'
                                        : `${sinTuberiaSet.size} mecates sin tubería en la Zona ${numeroZonaActiva}: `
                                          + 'están sembrados y esta bomba no los riega. Toca para volver a tenderla.'}
                                </IonLabel>
                            </IonChip>
                        )}
                    </div>
                )}
                <IonGrid className="cuadricula-pozo__grid">
                        <IonRow>
                            {/* Con qué se riega cada cultivo — lo que ya se
                                decidió en "Cómo riegas cada cultivo" (paso
                                3), recordado aquí, no para editar de
                                nuevo. */}
                            {resumenRiego.length > 0 && (
                                <IonCol size="12" sizeMd="6" sizeXl="4">
                                    <div className="cuadricula-pozo__seccion">
                                        <p className="cuadricula-pozo__etiqueta">Riego por cultivo</p>
                                        <div className="cuadricula-pozo__riego">
                                            {resumenRiego.map(({ cultivo, metodo }) => (
                                                <IonChip key={cultivo} className="cuadricula-pozo__riego-chip" color="medium">
                                                    <IconoCultivo nombre={cultivo} tam={16} />
                                                    <IonIcon icon={metodo.clave === 'goteo' ? waterOutline : sunnyOutline} />
                                                    <IonLabel>{`${cultivo}: ${metodo.nombre}`}</IonLabel>
                                                </IonChip>
                                            ))}
                                        </div>
                                    </div>
                                </IonCol>
                            )}

                            {/* Solo con el punto puesto: elegir hacia dónde
                                antes de saber DÓNDE no tendría de qué
                                partir.

                                La brújula es una CUADRÍCULA de 3×3, no una
                                fila que envuelve — cada rumbo ocupa la
                                posición que le toca de verdad
                                (`POSICION_BRUJULA`, arriba: N arriba, E a
                                la derecha...), así se lee de un vistazo
                                sin tener que leer cada etiqueta una por
                                una. "Automático" va al centro, mismo trato
                                de icono-solo que los ocho rumbos — una
                                palabra suelta ahí, más ancha que una
                                celda, rompía la cuadrícula. */}
                            {/* SIEMPRE montada, deshabilitada mientras no
                                haya pozo — no aparecida de golpe al marcarlo.
                                Reportado: "solo sale cuando pongo el punto,
                                pero debe salir sí o sí, disable". Un control
                                que se materializa reacomoda el panel entero
                                debajo del dedo; apagado, en cambio, dice de
                                entrada que ESTO también hay que decidirlo y
                                qué falta para poder hacerlo (§6). */}
                            <IonCol size="12" sizeMd="6" sizeXl="4">
                                <div className="cuadricula-pozo__seccion">
                                        <p className="cuadricula-pozo__etiqueta">Orientación del equipo</p>
                                        <IonNote className="cuadricula-pozo__ayuda">
                                            {puntoEquipo
                                                ? '¿Hacia dónde va el equipo desde el pozo?'
                                                : 'Marca primero el pozo y aquí eliges hacia dónde va el equipo.'}
                                        </IonNote>
                                        <div className="cuadricula-pozo__brujula">
                                            <IonButton
                                                className="cuadricula-pozo__rumbo"
                                                style={{ gridColumn: 2, gridRow: 2 }}
                                                size="small"
                                                disabled={!puntoEquipo}
                                                fill={orientacionEquipo == null ? 'solid' : 'outline'}
                                                aria-label="Automático"
                                                title="Automático"
                                                onClick={() => onCambiarOrientacion?.(null)}
                                            >
                                                <IonIcon icon={appsOutline} slot="icon-only" />
                                            </IonButton>
                                            {ORIENTACIONES.map((o) => {
                                                const pos = POSICION_BRUJULA[o.grados];
                                                return (
                                                    <IonButton
                                                        key={o.grados}
                                                        className="cuadricula-pozo__rumbo"
                                                        style={{ gridColumn: pos.columna, gridRow: pos.fila }}
                                                        size="small"
                                                        disabled={!puntoEquipo}
                                                        fill={orientacionEquipo === o.grados ? 'solid' : 'outline'}
                                                        aria-label={o.etiqueta}
                                                        title={o.etiqueta}
                                                        onClick={() => onCambiarOrientacion?.(o.grados)}
                                                    >
                                                        <IonIcon
                                                            slot="icon-only"
                                                            icon={navigateOutline}
                                                            style={{ transform: `rotate(${o.grados - SESGO_ICONO_NAVEGAR}deg)` }}
                                                        />
                                                    </IonButton>
                                                );
                                            })}
                                        </div>
                                </div>
                            </IonCol>
                            {/* ── Qué significa lo que se decide aquí ────
                                El panel se veía vacío en pantalla ancha:
                                dos grupos de chips y mucho aire. Pero no se
                                rellena con adorno — se rellena diciendo qué
                                CONSECUENCIA tiene lo que se está eligiendo,
                                que es lo que le falta a esta pantalla para
                                que marcar el pozo sea una decisión y no un
                                trámite. Con cifras reales cuando las hay
                                (§3: el dato y su porqué viajan juntos). */}
                            <IonCol size="12" sizeMd="12" sizeXl="4">
                                <div className="cuadricula-pozo__seccion">
                                    <p className="cuadricula-pozo__etiqueta">Por qué importa dónde esté</p>
                                    <IonNote className="cuadricula-pozo__ayuda">
                                        {tuberiaM != null ? (
                                            <>
                                                De aquí al trazo hay unos <strong>{tuberiaM} m</strong> de
                                                tubería, midiendo en escuadra —recto y giro en la
                                                esquina— que es como se abre una zanja. Cuanta más
                                                tubería, más presión pierde el agua en el camino, y
                                                eso puede pedir una bomba de más potencia.
                                            </>
                                        ) : (
                                            <>
                                                Toca el mapa donde está tu pozo. Cuanto más lejos
                                                quede de la parcela, más tubería hay que tender y
                                                más presión pierde el agua en el camino, así que
                                                puede pedir una bomba de más potencia.
                                            </>
                                        )}
                                    </IonNote>
                                    {puntoEquipo && (
                                        <IonNote className="cuadricula-pozo__ayuda">
                                            El recuadro punteado es el sitio que hay que dejar
                                            libre para el equipo: unos <strong>{RECINTO_FONDO_M} × {RECINTO_ANCHO_M} m</strong>,
                                            contando la holgura para poder rodearlo al montarlo.
                                            Los paneles no se plantan sobre mecates sembrados —
                                            les harían sombra—, así que si el pozo cae sobre
                                            siembra el equipo se corre a la tierra libre más
                                            cercana.
                                        </IonNote>
                                    )}
                                </div>
                            </IonCol>
                        </IonRow>
                </IonGrid>

                {/* Fuera de la cuadrícula, a lo ancho: no es dato de
                    ninguna de las dos columnas, es la salida de las dos a
                    la vez. */}
            </div>
        </div>
    );
};

export default CuadriculaPozo;
