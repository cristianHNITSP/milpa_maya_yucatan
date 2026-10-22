import { colocarRotulos } from '../utils/rotulosSinChoque';
import { avisoOk } from '../utils/avisos';
import { yHorizonte, delanteDeCamara, recortarAlHorizonte } from '../utils/horizonte';
import {
    useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import maplibregl from 'maplibre-gl';
import { IonIcon, useIonAlert, IonGrid, IonRow, IonCol } from '@ionic/react';
import {
    locateOutline, eyeOutline, eyeOffOutline, ellipsisHorizontal, bulbOutline, expandOutline, contractOutline, optionsOutline, checkmarkCircleOutline, warningOutline, closeCircleOutline, informationCircleOutline, navigateOutline, appsOutline, waterOutline, sunnyOutline, gitCommitOutline, refreshOutline, gridOutline, cutOutline,
} from 'ionicons/icons';
import { pointInFeature, pointInRing } from '../utils/geo';
import { bordeMasCercano } from '../utils/planTuberia';
import { animacionesActivas } from '../utils/movimiento';
import { PASO_NODO_M, puntosDelLado } from '../utils/redConduccion';
import { crearCanalTrazado } from '../utils/trazadoEnSegundoPlano';
import { crearAvisoDeEspera } from '../utils/avisosTrabajo';
import { mapaVivo, reajustarMapa } from '../utils/mapaVivo';
import { clasificarPunto, impideMarcar } from '../utils/aguaEnMapa';
import yucatanFrontera from '../pages/data/yucatan-frontera.json';
import { distanciaM, metrosPorGradoLat, metrosPorGradoLng, rangoZoomAsistente } from '../utils/mecates';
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
import Pastilla from './bits/Pastilla';
import JellyRadio from './bits/JellyRadio';
import { Nota } from './bits/Seccion';
import Boton from './bits/Boton';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useMenuAcciones } from '../hooks/useMenuAcciones';
import { tragarClicAlSoltar } from '../hooks/useMantenerPresionado';
import { HojaPaso } from './HojaPaso';
import PistaFlotante from './PistaFlotante';
import AvisosSitio from './AvisosSitio';
import { avisosDelPozo } from '../utils/sueloParcela';

// Mantener presionado (táctil): lo mismo que en el resto de la app.
const MANTENER_MS = 450;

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
    // Pantalla completa: la decide el modal (estándar en táctil, opcional en
    // escritorio). `onAlternarCompleta` null = sin botón.
    completa = false,
    onAlternarCompleta = null,
    puntoEquipo, onCambiarPuntoEquipo,
    // ¿El pozo ya existe (true), hay que hacerlo (false) o no se sabe (null)?
    // Solo se guarda (estadística, auditoría): no entra al cálculo.
    pozoExistente = null, onCambiarPozoExistente = null,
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
    // Recomendación del asistente cuando el usuario lleva rato sin avanzar.
    recomendacion = null,
    // Cambia cada vez que el pozo se pone "por distancia": encuadra pozo y trazo.
    encuadrarPozo = 0,
}) => {
    const [presentAlert] = useIonAlert();
    // En táctil no hay barra de herramientas: el toque INFORMA y lo demás
    // sale al mantener presionado el mapa o el pozo (menú junto al dedo).
    // Pedido: "casi nada de menús… volverlo nativo".
    const { isTouch } = useBreakpoint();
    const menu = useMenuAcciones();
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
    // Qué hace un toque en el mapa. Reportado (móvil y PC): "quitar
    // tuberías, zonas… se siente brusco y torpe". Era así: en el modo de
    // siempre CUALQUIER toque movía el pozo, y en "Quitar tubería" cada toque
    // alternaba un mecate en silencio y el modo se quedaba puesto — así se
    // quitaron 13 tuberías sin notarlo (medido en la base). Ahora:
    //   · 'ver' por defecto en cuanto hay pozo: tocar solo INFORMA; el pozo
    //     se mueve arrastrando su marcador;
    //   · las herramientas se encienden a propósito, un letrero sobre el
    //     mapa dice qué hace el toque y "Listo" las apaga;
    //   · cada cambio lo dice y se puede deshacer.
    const [modoToque, setModoToque] = useState(puntoEquipo ? 'ver' : 'pozo');
    // Guía y ajustes del paso (escala, riego por cultivo, orientación) en
    // pantalla completa: flotan al tocar su botón.
    const [guiaAbierta, setGuiaAbierta] = useState(false);
    // Margen del encuadre: lo leen el encuadre automático (al cambiar de
    // tamaño) y el de pantalla completa, para que no se pisen. En pantalla
    // completa deja libre la cabecera y el pie flotantes del modal.
    const rellenoEncuadreRef = useRef(96);
    // Cuánto se ve la regla (0–1): se funde al inclinar y al enderezar.
    const reglaAlfaRef = useRef({ v: 1, t: 0 });
    // ¿Oculta? Con HISTÉRESIS: se oculta pasados 5° y vuelve bajo 2°. Con un
    // solo umbral, pellizcar o arrastrar con dos dedos inclinaba un pelo,
    // cruzaba los 2° una y otra vez y la regla parpadeaba (medido: la
    // opacidad saltaba 255 ↔ 239 cada pocos cuadros).
    const reglaOcultaRef = useRef(false);
    const reglaOculta = (pitch) => {
        if (!reglaOcultaRef.current && pitch > 5) reglaOcultaRef.current = true;
        else if (reglaOcultaRef.current && pitch <= 2) reglaOcultaRef.current = false;
        return reglaOcultaRef.current;
    };
    // Mapa inclinado = regla oculta: se dice por qué y cómo volver a verla.
    const [inclinado, setInclinado] = useState(false);
    useEffect(() => {
        if (!mapaVivo(mapa)) return undefined;
        const revisar = () => {
            const i = reglaOculta(mapa.getPitch());
            setInclinado((antes) => (antes === i ? antes : i));
        };
        Promise.resolve().then(revisar);
        mapa.on('pitch', revisar);
        return () => mapa.off('pitch', revisar);
    }, [mapa]);
    useEffect(() => {
        if (!mapaVivo(mapa) || !Array.isArray(vertices) || vertices.length < 3) return undefined;
        const t = setTimeout(() => {
            if (!mapaVivo(mapa)) return;
            const css = getComputedStyle(mapa.getContainer());
            const arriba = parseFloat(css.getPropertyValue('--alto-cabecera')) || 0;
            const abajo = (parseFloat(css.getPropertyValue('--alto-pie')) || 0)
                + (parseFloat(css.getPropertyValue('--alto-herramientas')) || 0);
            rellenoEncuadreRef.current = completa
                ? { top: arriba + 40, bottom: abajo + 24, left: 40, right: 24 }
                : 96;
            reajustarMapa(mapa);
            const lngs = vertices.map((v) => v[0]);
            const lats = vertices.map((v) => v[1]);
            mapa.fitBounds(
                [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                { padding: rellenoEncuadreRef.current, duration: 350 },
            );
        }, 160);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [completa]);
    // El alto de las herramientas flotantes cambia con lo que digan (el aviso
    // de "sin tubería" parte en varias líneas): se MIDE y los controles del
    // mapa se colocan encima (`--alto-herramientas`, CuadriculaPozo.css).
    const raizRef = useRef(null);
    useEffect(() => {
        const raiz = raizRef.current;
        const panel = raiz?.querySelector('.cuadricula-pozo__seccion');
        if (!completa || !panel) return undefined;
        // En el MODAL y no solo aquí: la fila de zonas (NuevaParcelaModal)
        // también flota encima de las herramientas y necesita la medida.
        const dueno = raiz.closest('ion-modal') ?? raiz;
        const ro = new ResizeObserver(() => {
            dueno.style.setProperty('--alto-herramientas', `${Math.ceil(panel.getBoundingClientRect().height)}px`);
        });
        ro.observe(panel);
        return () => { ro.disconnect(); dueno.style.removeProperty('--alto-herramientas'); };
    }, [completa]);

    const origen = vertices?.[0] ?? null;

    // ── Que se vea el pozo, aunque quede lejos ───────────────────────────
    //
    // El pozo "puesto por distancia" (hasta 250 m) cae fuera del encuadre del
    // trazo, y el zoom mínimo del asistente no deja alejarse tanto. Cada vez
    // que se pone así (`encuadrarPozo` cambia) se encuadran los dos, con el
    // margen de la cabecera y las barras, y se afloja el mínimo. Un pozo
    // marcado a mano no mueve la cámara.
    useEffect(() => {
        if (!encuadrarPozo || !mapaVivo(mapa) || !puntoEquipo || !Array.isArray(vertices) || vertices.length < 3) return;
        const pts = [...vertices, puntoEquipo];
        const lngs = pts.map((v) => v[0]);
        const lats = pts.map((v) => v[1]);
        const caja = [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
        // Abajo, lo que de verdad tapa: la pila de barras del paso (distancia
        // al pozo, zonas), la tarjeta de ayuda y el pie, medidos ahora.
        const base = rellenoEncuadreRef.current;
        const pad = typeof base === 'number' ? { top: base, bottom: base, left: base, right: base } : { ...base };
        const lienzo = mapa.getContainer().getBoundingClientRect();
        const modal = mapa.getContainer().closest('ion-modal');
        const tapan = [...(modal?.querySelectorAll('.alta-parcela__abajo, ion-footer, .ayuda-paso > *') ?? [])]
            .map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0 && r.top < lienzo.bottom);
        // A los lados, la regla (izquierda), la columna de controles
        // (derecha) y el rótulo "Aquí tu pozo y tu bomba", que se sale del
        // punto: con 40 px quedaban comidos por la regla.
        pad.left = Math.max(pad.left, 120);
        pad.right = Math.max(pad.right, 72);
        if (tapan.length) pad.bottom = Math.max(pad.bottom, Math.ceil(lienzo.bottom - Math.min(...tapan.map((r) => r.top))) + 24);
        const cam = mapa.cameraForBounds(caja, { padding: pad, bearing: 0 });
        if (cam?.zoom != null && cam.zoom < mapa.getMinZoom()) mapa.setMinZoom(Math.max(9, cam.zoom - 0.5));
        // Norte ARRIBA: el lado se eligió en una brújula con N arriba.
        mapa.fitBounds(caja, { padding: pad, bearing: 0, duration: animacionesActivas() ? 450 : 0 });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al poner el pozo por distancia
    }, [encuadrarPozo]);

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
    // Entrando DIRECTO a este paso (mover el pozo desde Mis Parcelas) el mapa
    // llega mirando otra parte (la costa) y salta a la parcela un momento
    // después: a pantalla completa no se enseña hasta el primer encuadre. Si
    // ya la estaba viendo (viniendo de "Cómo riegas"), se enseña de una —
    // ocultarlo ahí sería un parpadeo nuevo.
    const [encuadrado, setEncuadrado] = useState(() => {
        if (!mapaVivo(mapa) || !Array.isArray(vertices) || vertices.length < 3) return false;
        const b = mapa.getBounds();
        return vertices.every(([lng, lat]) => b.contains([lng, lat]));
    });
    useEffect(() => {
        const t = setTimeout(() => setEncuadrado(true), 1500);
        return () => clearTimeout(t);
    }, []);
    useEffect(() => {
        if (!mapaVivo(mapa) || !Array.isArray(vertices) || vertices.length < 3) return undefined;
        const lngs = vertices.map((v) => v[0]);
        const lats = vertices.map((v) => v[1]);
        // Los movimientos que provoca el propio encuadre disparan `moveend`
        // en el acto; sin esta guarda, `alTerminarMovimiento` volvía a
        // encuadrar dentro del encuadre (medido: "Maximum call stack size
        // exceeded" con la parcela fuera de la vista).
        let encuadrando = false;
        const encuadrar = () => {
            if (encuadrando || !mapaVivo(mapa)) return;
            const lienzo = mapa.getCanvas();
            if (!lienzo?.clientWidth || !lienzo?.clientHeight) return;
            encuadrando = true;
            try {
                // Más margen que PintorMecates (36 px): aquí el equipo puede
                // ir FUERA del trazo, así que hace falta ver terreno
                // alrededor, no solo la parcela misma.
                mapa.fitBounds(
                    [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                    { padding: rellenoEncuadreRef.current, duration: 0, maxZoom: 20 },
                );
                const zoomIdeal = mapa.getZoom();
                if (Number.isFinite(zoomIdeal)) {
                    const rango = rangoZoomAsistente(zoomIdeal, mapa.getCenter().lat);
                    mapa.setMinZoom(rango.min);
                    mapa.setMaxZoom(rango.max);
                }
                requestAnimationFrame(() => setEncuadrado(true));
            } finally {
                encuadrando = false;
            }
        };
        const pitchMaxAntes = mapa.getMaxPitch();
        reajustarMapa(mapa);
        // Cenital UNA vez al entrar, como al repartir (al editar llegaba la
        // cámara a 55°); no en cada encuadre, que desharía la inclinación que
        // el usuario ponga. Inclinada, la regla de los bordes se oculta (ver
        // su dibujo) porque mentiría.
        encuadrando = true;
        mapa.jumpTo({ pitch: 0 });
        encuadrando = false;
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
            if (encuadrando || tocoElUsuario || e?.originalEvent) return;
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
            mapa.setMaxPitch(pitchMaxAntes);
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
            // Una BARRA de escala de verdad: el largo "redondo" (1/2/5 ×
            // 10^n m) que quepa en ~90 px, con su ancho real en pantalla.
            // Antes decía "Mecate real ≈ 20 m · aquí 329 m" (lo que medían
            // 80 px), y se leía como si un mecate midiera 329 m.
            const centro = mapa.getContainer().getBoundingClientRect();
            const cx = centro.width / 2, cy = centro.height / 2;
            const a = mapa.unproject([cx - 50, cy]);
            const b = mapa.unproject([cx + 50, cy]);
            const mPorPx = distanciaM([a.lng, a.lat], [b.lng, b.lat]) / 100;
            if (!Number.isFinite(mPorPx) || mPorPx <= 0) { setEscala(null); return; }
            const bruto = mPorPx * 90;
            const pot = 10 ** Math.floor(Math.log10(bruto));
            const m = [5, 2, 1].map((k) => k * pot).find((v) => v <= bruto) ?? pot;
            setEscala({
                px: Math.round(m / mPorPx),
                texto: m < 1000 ? `${m} m` : `${m / 1000} km`,
                mecatePx: Math.round(MECATE_LADO_M / mPorPx),
            });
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

        let cuadroFundido = 0;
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
            // La superficie y el filo de las tarjetas (cabecera, paleta).
            // Opaca en los dos modos: translúcida (escritorio), el mapa se
            // transparentaba y la regla "no cubría" (reportado).
            const papel = token('--surface-solid', '#fdfef9');
            const filo = token('--border-light', '#e0e2dd');
            const sombra = 'rgba(18, 26, 28, 0.14)';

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

            // La regla solo vale con la cámara CENITAL (con inclinación el
            // eje vertical va escorzado y las marcas mentirían): inclinada,
            // queda la barra de escala del centro.
            //
            // En pantalla completa es una pieza más de la interfaz, no un
            // borde de papel pegado a la pantalla: una "L" con las esquinas
            // redondeadas, metida bajo la tarjeta de la cabecera con su
            // mismo margen y su misma superficie (reportado: "que no
            // contraste con el step"), y que termina encima de lo que flota
            // abajo. Sin pantalla completa, el margen graduado de siempre.
            const css = getComputedStyle(cont);
            const leer = (v) => parseFloat(css.getPropertyValue(v)) || 0;
            const margen = leer('--regla-margen');
            const x0 = margen;
            const y0 = Math.max(0, leer('--alto-cabecera') + (margen ? 6 : 0));
            const xFin = Math.min(finRegla, anchoCss - margen);
            const yFin = margen
                ? altoCss - leer('--alto-pie') - leer('--alto-herramientas') - leer('--regla-hueco-abajo') - 8
                : altoCss;
            const radio = margen ? 10 : 0;
            // Inclinada se oculta (mediría mal), pero con un FUNDIDO, no de
            // golpe (reportado: "sale y entra sin animación"); la pista de
            // arriba dice por qué y cómo volver a verla (`inclinado`).
            const objetivo = reglaOculta(mapa.getPitch()) ? 0 : 1;
            const ahora = performance.now();
            const fundido = reglaAlfaRef.current;
            // El primer cuadro del cambio arranca el reloj (antes saltaba entero).
            const pasoAlfa = fundido.t ? Math.min(1, (ahora - fundido.t) / 220) : 1 / 14;
            fundido.t = ahora;
            // Ya en su objetivo, quieta: antes la rama de "bajar" corría
            // también con v === objetivo, le restaba un paso y al cuadro
            // siguiente volvía a subir — el parpadeo al mover el mapa.
            if (objetivo > fundido.v) fundido.v = Math.min(1, fundido.v + pasoAlfa);
            else if (objetivo < fundido.v) fundido.v = Math.max(0, fundido.v - pasoAlfa);
            if (fundido.v !== objetivo && !cuadroFundido) {
                cuadroFundido = requestAnimationFrame(() => { cuadroFundido = 0; redibujar(); });
            }
            if (fundido.v === objetivo) fundido.t = 0;
            const A = fundido.v;
            if (A > 0 && yFin - y0 > GRUESO * 3) {
            ctx.save();
            ctx.globalAlpha = A;
            ctx.translate(x0, y0);
            const ancho = xFin - x0;
            const alto = yFin - y0;
            // La L entera en un solo camino (sombra y relleno de una vez).
            const forma = new Path2D();
            forma.moveTo(radio, 0);
            forma.lineTo(ancho - radio, 0);
            forma.arcTo(ancho, 0, ancho, radio, radio);
            forma.lineTo(ancho, GRUESO - radio);
            forma.arcTo(ancho, GRUESO, ancho - radio, GRUESO, radio);
            forma.lineTo(GRUESO + radio, GRUESO);
            forma.arcTo(GRUESO, GRUESO, GRUESO, GRUESO + radio, radio);
            forma.lineTo(GRUESO, alto - radio);
            forma.arcTo(GRUESO, alto, GRUESO - radio, alto, radio);
            forma.lineTo(radio, alto);
            forma.arcTo(0, alto, 0, alto - radio, radio);
            forma.lineTo(0, radio);
            forma.arcTo(0, 0, radio, 0, radio);
            forma.closePath();
            if (margen) {
                ctx.shadowColor = sombra;
                ctx.shadowBlur = 16;
                ctx.shadowOffsetY = 6;
            }
            ctx.fillStyle = papel;
            ctx.fill(forma);
            ctx.shadowColor = 'transparent';
            // Filo: el fino de las tarjetas, o el interior de un margen
            // graduado de verdad.
            ctx.strokeStyle = margen ? filo : suave;
            ctx.globalAlpha = A * (margen ? 1 : 0.5);
            ctx.lineWidth = 1;
            if (margen) {
                ctx.stroke(forma);
            } else {
                ctx.beginPath();
                ctx.moveTo(0, GRUESO + 0.5);
                ctx.lineTo(ancho, GRUESO + 0.5);
                ctx.moveTo(GRUESO + 0.5, 0);
                ctx.lineTo(GRUESO + 0.5, alto);
                ctx.stroke();
            }
            ctx.globalAlpha = A;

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
            // Las cifras no llegan a la curva de la esquina final.
            const finMarcas = (largo) => largo - radio;

            const marcasEje = (largo, dibujar) => {
                for (let i = 1; i <= MAX_MARCAS; i++) {
                    const d = GRUESO + pasoPx * i;
                    if (d > finMarcas(largo)) break;
                    dibujar(d, i, true);
                    for (let k = 1; k < SUBDIVISIONES; k++) {
                        const dm = GRUESO + pasoPx * (i - 1) + (pasoPx * k) / SUBDIVISIONES;
                        if (dm < finMarcas(largo)) dibujar(dm, i, false);
                    }
                }
            };

            // Borde superior.
            marcasEje(ancho, (x, i, mayor) => {
                ctx.strokeStyle = mayor ? tinta : suave;
                ctx.globalAlpha = A * (mayor ? 1 : 0.6);
                ctx.beginPath();
                ctx.moveTo(x, GRUESO);
                ctx.lineTo(x, GRUESO - (mayor ? 9 : 4));
                ctx.stroke();
                ctx.globalAlpha = A;
                // La cifra que no cabe entera antes de la punta, no se
                // escribe (salía cortada: "60…").
                const cifra = textoDe(pasoM * i);
                if (mayor && x + 3 + ctx.measureText(cifra).width <= ancho - radio - 2) {
                    ctx.fillStyle = tinta;
                    ctx.fillText(cifra, x + 3, 5);
                }
            });
            // Borde izquierdo.
            marcasEje(alto, (y, i, mayor) => {
                ctx.strokeStyle = mayor ? tinta : suave;
                ctx.globalAlpha = A * (mayor ? 1 : 0.6);
                ctx.beginPath();
                ctx.moveTo(GRUESO, y);
                ctx.lineTo(GRUESO - (mayor ? 9 : 4), y);
                ctx.stroke();
                ctx.globalAlpha = A;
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
            ctx.restore();
            }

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
            // El marco sigue a la regla: con ella oculta (cámara inclinada) el
            // recorte se abre con su mismo fundido, y los rótulos de la orilla
            // ya no se cortan contra una regla que no está (reportado: "las
            // etiquetas aún toman en cuenta como si existiera la regla").
            const izq = (x0 + GRUESO + 1) * fundido.v;
            const arr = y0 + (GRUESO + 1) * fundido.v;
            ctx.save();
            ctx.beginPath();
            ctx.rect(izq, arr, anchoCss - izq, altoCss - arr);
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

                // Dónde quedan el pozo y el recinto de los paneles (en el
                // mundo), para la guía con la mano (GuiaAsistente: los
                // resalta y los explica antes de pedir moverlos).
                canvas.dataset.equipo = JSON.stringify({
                    pozo: puntoEquipo,
                    orientacion: orientacionEquipo,
                    paneles: [
                        [DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2],
                        [DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2],
                        [DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2],
                        [DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2],
                    ].map(([a, l]) => enMundo(a, l)),
                });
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

                    // Inicio y fin, dichos con todas las letras. Se JUNTAN
                    // primero y se dibujan al final sin encimarse
                    // (utils/rotulosSinChoque.js): antes cada uno caía donde
                    // caía y se tapaban (reportado con captura).
                    const porColocar = [];
                    const rotular = (texto, x, y, prioridad) => porColocar.push({ texto, x, y, prioridad });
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
                    rotular('Aquí tu pozo y tu bomba', bomba.x, bomba.y - 22, 0);
                    rotular('Aquí los paneles', centro.x, centro.y, 0);
                    for (const r of rotulosRed) rotular(r.texto, r.x, r.y, 2);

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
                        if (n) rotular(`Bloque ${numero}`, sx / n, sy / n, 1);
                    }
                    // Al final, para que ningún trazo posterior los tape.
                    ctx.font = '600 11px system-ui, sans-serif';
                    for (const r of colocarRotulos(porColocar, (t) => ctx.measureText(t).width)) etiqueta(r.texto, r.x, r.y);
                }
            }
            ctx.restore();
        };

        redibujar();
        mapa.on('move', redibujar);
        window.addEventListener('resize', redibujar);
        // Lo que flota abajo cambió de alto (NuevaParcelaModal): la regla
        // termina justo encima.
        document.addEventListener('alto-herramientas', redibujar);
        return () => {
            mapa.off('move', redibujar);
            window.removeEventListener('resize', redibujar);
            document.removeEventListener('alto-herramientas', redibujar);
            cancelAnimationFrame(cuadroFundido);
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
        return true;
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
        const antes = zonaDeCelda?.[celda.clave] ?? numeroZonaActiva;
        if (antes === numeroZonaActiva) {
            setAviso({ tono: 'medium', texto: `Ese mecate ya lo riega la bomba de la Zona ${numeroZonaActiva}.` });
            return;
        }
        onAsignarZona(celda.clave, numeroZonaActiva);
        setAviso(null);
        navigator.vibrate?.(8);
        avisoOk(`Mecate pasado de la Zona ${antes} a la Zona ${numeroZonaActiva}.`,
            { texto: 'Deshacer', onClick: () => onAsignarZona(celda.clave, antes) });
    };

    // Toca un mecate y la tubería deja de llegarle (o vuelve a llegarle).
    // Se hace por MECATE y no tocando la línea: la línea es un ramal que
    // alimenta a varios, y quitar de golpe más de lo que se tocó sorprende.
    // Tocando mecates el ramal desaparece solo cuando ya no alimenta a
    // nadie, y se ve en el momento porque la red se retraza en vivo.
    // Solo informa: qué es este mecate (cultivo, zona, si le llega agua).
    const describirCelda = (lng, lat) => {
        const celda = celdasParcela.find((c) => pointInRing(lng, lat, c.esquinas));
        if (!celda) { setAviso(null); return; }
        const cultivo = celdas?.[celda.clave];
        const zona = zonaDeCelda?.[celda.clave] ?? numeroZonaActiva;
        const agua = !cultivo || cultivo === SIN_USAR ? 'sin sembrar'
            : sinTuberiaSet.has(celda.clave) ? 'sin tubería (quitada a mano)' : 'le llega tubería';
        setAviso({ tono: 'medium', texto: `${cultivo && cultivo !== SIN_USAR ? cultivo : 'Mecate'} · Zona ${zona} · ${agua}` });
    };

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
        const quitada = !sinTuberiaSet.has(celda.clave);
        onQuitarTuberia(celda.clave);
        setAviso(null);
        navigator.vibrate?.(8);
        avisoOk(quitada
            ? `Sin tubería: este mecate de ${cultivo} ya no lo riega la bomba de la Zona ${numeroZonaActiva}.`
            : `Tubería devuelta al mecate de ${cultivo}.`,
        { texto: 'Deshacer', onClick: () => onQuitarTuberia(celda.clave) });
    };

    // ── Mantener presionado el MAPA (táctil): las herramientas de antes ──
    //
    // "Mover el pozo", "Quitar tubería" y "Ajustar mecates" eran un selector
    // de modo fijo abajo y un letrero arriba. Ahora cada cosa sale donde
    // está: se mantiene presionado el mecate (o la tierra) y el menú dice lo
    // que se le puede hacer AHÍ.
    // La brújula del equipo (3 × 3, cada rumbo en su sitio, "Automático" al
    // centro): en la guía de escritorio y en el menú que sale al sostener el
    // pozo o su recuadro rojo (pedido: "el cuadrado que teníamos antes").
    // Lo que dice el menú del equipo, según cómo está ahora (reportado: "los
    // mensajes no se adecuan; si ves que los paneles apuntan a un lugar que
    // no quieres, que diga que puedes cambiarlo").
    const nombreRumboDe = (grados) => ORIENTACIONES[Math.round((((grados % 360) + 360) % 360) / 45) % 8].etiqueta.toLowerCase();
    const textoEquipo = () => {
        if (!puntoEquipo || !Array.isArray(vertices) || vertices.length < 3) return 'Marca primero el pozo.';
        const [ux, uy] = direccionEquipo(vertices, puntoEquipo, orientacionEquipo);
        const hacia = nombreRumboDe((Math.atan2(ux, uy) * 180) / Math.PI);
        // Corto: el menú sale junto al dedo (pedido: "más compacto").
        return `Paneles al ${hacia}${orientacionEquipo == null ? ' (automático)' : ''}. ¿No te convence? Toca otra flecha; el centro es automático.`;
    };
    const brujula = (alElegir = null) => (
        <div className={`cuadricula-pozo__brujula${alElegir ? ' cuadricula-pozo__brujula--menu' : ''}`}>
            <Boton tam="sm" icono={appsOutline} variante={orientacionEquipo == null ? 'principal' : 'secundario'} aria-pressed={orientacionEquipo == null} className="cuadricula-pozo__rumbo" style={{ gridColumn: 2, gridRow: 2 }} disabled={!puntoEquipo} aria-label="Automático" title="Automático" onClick={() => { onCambiarOrientacion?.(null); alElegir?.(); avisoOk('Equipo en automático: hacia el camino más corto a tu parcela.'); }} />
            {ORIENTACIONES.map((o) => {
                const pos = POSICION_BRUJULA[o.grados];
                return (
                    <Boton tam="sm" key={o.grados} variante={orientacionEquipo === o.grados ? 'principal' : 'secundario'} aria-pressed={orientacionEquipo === o.grados} className="cuadricula-pozo__rumbo" style={{ gridColumn: pos.columna, gridRow: pos.fila }} disabled={!puntoEquipo} aria-label={o.etiqueta} title={o.etiqueta} onClick={() => { onCambiarOrientacion?.(o.grados); alElegir?.(); avisoOk(`Los paneles van ahora hacia el ${o.etiqueta.toLowerCase()} del pozo.`); }}>
                        <IonIcon
                            slot="icon-only"
                            icon={navigateOutline}
                            style={{ transform: `rotate(${o.grados - SESGO_ICONO_NAVEGAR}deg)` }}
                        />
                    </Boton>
                );
            })}
        </div>
    );

    // ¿Cae el punto dentro del recuadro rojo del equipo? Las mismas cuentas
    // que su dibujo (ejes "adelante" y "a un lado" desde el pozo).
    const enRecinto = (lng, lat) => {
        if (!puntoEquipo || !Array.isArray(vertices) || vertices.length < 3) return false;
        const [ux, uy] = direccionEquipo(vertices, puntoEquipo, orientacionEquipo);
        const [lngP, latP] = puntoEquipo;
        const dx = (lng - lngP) * metrosPorGradoLng(latP);
        const dy = (lat - latP) * metrosPorGradoLat(latP);
        const adelante = dx * ux + dy * uy;
        const lado = -dx * uy + dy * ux;
        return adelante >= RECINTO_A_MIN && adelante <= RECINTO_A_MAX && lado >= RECINTO_B_MIN && lado <= RECINTO_B_MAX;
    };
    // "Quitar el pozo", en los DOS menús (el del pozo y el de su recuadro
    // rojo): solo estaba en el del pozo, y sosteniendo el equipo no había
    // forma de deshacerse de un pozo mal puesto (reportado).
    // UNA sola función para todos los sitios (menús, botón a la vista, ⋯): quita el
    // pozo de ESTA zona —también la 1— y deja el paso como antes de marcarlo, con
    // «¿No sabes dónde marcarlo?» y sus distancias otra vez a la mano. Con
    // «Deshacer», por si se quitó sin querer.
    const quitarElPozo = () => {
        const previo = puntoEquipo;
        const previaOrientacion = orientacionEquipo;
        onCambiarPuntoEquipo(null);
        onCambiarOrientacion?.(null);
        setAviso(null);
        avisoOk('Pozo quitado: toca el mapa donde está o elige una distancia.', {
            texto: 'Deshacer',
            onClick: () => { onCambiarPuntoEquipo(previo); onCambiarOrientacion?.(previaOrientacion); },
        });
    };
    const accionQuitarPozo = () => ({
        texto: 'Quitar el pozo',
        icono: closeCircleOutline,
        peligro: true,
        alElegir: quitarElPozo,
    });
    const menuDelPunto = (lng, lat, x, y) => {
        // Sobre el recuadro rojo del equipo: hacia dónde va (pedido).
        if (enRecinto(lng, lat)) {
            menu.abrir({ x, y }, {
                titulo: `Equipo de la Zona ${numeroZonaActiva}`,
                subtitulo: textoEquipo(),
                cuerpo: (cerrar) => brujula(cerrar),
                acciones: [accionQuitarPozo()],
            });
            return;
        }
        const celda = celdasParcela.find((c) => pointInRing(lng, lat, c.esquinas));
        const cultivo = celda ? celdas?.[celda.clave] : null;
        const sembrado = Boolean(cultivo) && cultivo !== SIN_USAR;
        const zona = celda ? (zonaDeCelda?.[celda.clave] ?? numeroZonaActiva) : null;
        const sinTubo = celda ? sinTuberiaSet.has(celda.clave) : false;
        const otrasConPozo = [{ numero: numeroZonaActiva, puntoEquipo }, ...otrasZonas]
            .filter((z) => z.puntoEquipo && z.numero !== zona);
        const aMano = Object.keys(zonasManuales).length;
        menu.abrir({ x, y }, {
            titulo: celda ? (sembrado ? cultivo : 'Mecate sin sembrar') : 'Este punto',
            subtitulo: celda
                ? `Zona ${zona}${sembrado ? (sinTubo ? ' · sin tubería' : ' · le llega tubería') : ''}`
                : 'Fuera de los mecates',
            acciones: [
                {
                    texto: puntoEquipo ? `Mover aquí el pozo de la Zona ${numeroZonaActiva}` : 'Mi pozo está aquí',
                    icono: locateOutline,
                    alElegir: () => evaluarYFijar(lng, lat),
                },
                ...(sembrado && puedeQuitarTuberia && zona === numeroZonaActiva ? [{
                    texto: sinTubo ? 'Devolverle la tubería' : 'Quitarle la tubería',
                    icono: sinTubo ? gitCommitOutline : cutOutline,
                    peligro: !sinTubo,
                    alElegir: () => alternarTuberia(lng, lat),
                }] : []),
                ...(celda && puedeAjustarZonas ? otrasConPozo.map((z) => ({
                    texto: `Que lo riegue la Zona ${z.numero}`,
                    icono: gridOutline,
                    alElegir: () => {
                        onAsignarZona(celda.clave, z.numero);
                        navigator.vibrate?.(8);
                        avisoOk(`Mecate pasado de la Zona ${zona} a la Zona ${z.numero}.`,
                            { texto: 'Deshacer', onClick: () => onAsignarZona(celda.clave, zona) });
                    },
                })) : []),
                ...(aMano ? [{
                    texto: `Volver al reparto automático (${aMano} a mano)`,
                    icono: refreshOutline,
                    alElegir: () => onAsignarZona(null, null),
                }] : []),
                ...(sinTuberiaSet.size ? [{
                    texto: `Tender la tubería a ${sinTuberiaSet.size === 1 ? 'el mecate' : `los ${sinTuberiaSet.size} mecates`} sin ella`,
                    icono: refreshOutline,
                    alElegir: () => onQuitarTuberia(null),
                }] : []),
            ],
        });
    };

    // Mantener presionado EL POZO sin arrastrarlo: lo que se le hace.
    // (Arrastrarlo, tras sostenerlo, lo mueve: ver el marcador.)
    const menuDelPozo = (ancla) => {
        // Hacia dónde va el equipo, DIRECTO (sin submenú): es lo que se
        // viene a hacer al sostener el pozo o su recuadro rojo (pedido).
        menu.abrir(ancla, {
            titulo: `Pozo de la Zona ${numeroZonaActiva}`,
            subtitulo: textoEquipo(),
            cuerpo: (cerrar) => brujula(cerrar),
            acciones: [
                accionQuitarPozo(),
            ],
        });
    };

    // Soltar el pozo tras arrastrarlo (táctil): se valida como un toque, y
    // si no se acepta (agua, fuera del estado…) vuelve a donde estaba.
    const soltarPozo = (lng, lat) => {
        const previo = puntoEquipo;
        if (!evaluarYFijar(lng, lat)) {
            if (previo) marcadorRef.current?.setLngLat(previo);
            return;
        }
        navigator.vibrate?.(8);
        if (previo) avisoOk('Pozo movido.', { texto: 'Deshacer', onClick: () => onCambiarPuntoEquipo(previo) });
    };
    const menuDelPuntoRef = useRef(null);
    const menuDelPozoRef = useRef(null);
    const soltarPozoRef = useRef(null);
    const isTouchRef = useRef(isTouch);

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
        menuDelPuntoRef.current = menuDelPunto;
        menuDelPozoRef.current = menuDelPozo;
        soltarPozoRef.current = soltarPozo;
        isTouchRef.current = isTouch;
        alTocarRef.current = (lng, lat) => {
            if (modoToque === 'zonas' && puedeAjustarZonas) asignarPorToque(lng, lat);
            else if (modoToque === 'tuberia' && puedeQuitarTuberia) alternarTuberia(lng, lat);
            else if (modoToque === 'ver' && puntoEquipo) describirCelda(lng, lat);
            else evaluarYFijar(lng, lat);
        };
    });

    useEffect(() => {
        if (!mapaVivo(mapa) || !origen) return undefined;
        const alTocar = (e) => alTocarRef.current?.(e.lngLat.lng, e.lngLat.lat);
        mapa.on('click', alTocar);
        return () => mapa.off('click', alTocar);
    }, [mapa, origen]);

    // Mantener presionado el mapa (táctil) → menú del punto. Un dedo quieto
    // MANTENER_MS; moverse lo cancela (era arrastrar el mapa), un segundo
    // dedo también (pellizco). El pozo tiene su propio gesto (ver abajo).
    useEffect(() => {
        if (!mapaVivo(mapa) || !isTouch) return undefined;
        const cont = mapa.getCanvasContainer();
        let t = 0;
        let x0 = 0;
        let y0 = 0;
        let quieto = false;
        const cancelar = () => { clearTimeout(t); t = 0; };
        const alBajar = (ev) => {
            cancelar();
            if (ev.touches.length !== 1 || ev.target.closest?.('.maplibregl-marker')) return;
            x0 = ev.touches[0].clientX;
            y0 = ev.touches[0].clientY;
            t = setTimeout(() => {
                t = 0;
                if (!mapaVivo(mapa)) return;
                const r = cont.getBoundingClientRect();
                const { lng, lat } = mapa.unproject([x0 - r.left, y0 - r.top]);
                navigator.vibrate?.(8);
                tragarClicAlSoltar();
                // El dedo sigue abajo: que no arrastre el mapa bajo el menú.
                mapa.dragPan.disable();
                quieto = true;
                menuDelPuntoRef.current?.(lng, lat, x0, y0);
            }, MANTENER_MS);
        };
        const alMover = (ev) => {
            const p = ev.touches[0];
            if (t && p && Math.hypot(p.clientX - x0, p.clientY - y0) > 8) cancelar();
        };
        const alSoltar = () => {
            cancelar();
            if (quieto) { quieto = false; mapa.dragPan.enable(); }
        };
        cont.addEventListener('touchstart', alBajar, { passive: true });
        cont.addEventListener('touchmove', alMover, { passive: true });
        cont.addEventListener('touchend', alSoltar);
        cont.addEventListener('touchcancel', alSoltar);
        return () => {
            cont.removeEventListener('touchstart', alBajar);
            cont.removeEventListener('touchmove', alMover);
            cont.removeEventListener('touchend', alSoltar);
            cont.removeEventListener('touchcancel', alSoltar);
            alSoltar();
        };
    }, [mapa, isTouch]);

    // Al quedarse con una sola zona con pozo (se borró la otra) el modo de
    // ajuste dejaría de tener sentido y el mapa se quedaría sordo al toque
    // que coloca el pozo. Diferido, igual que el resto de los setState en
    // efectos de este archivo (`react-hooks/set-state-in-effect`).
    useEffect(() => {
        const sigueValiendo = modoToque === 'pozo'
            || (modoToque === 'ver' && puntoEquipo)
            || (modoToque === 'zonas' && puedeAjustarZonas)
            || (modoToque === 'tuberia' && puedeQuitarTuberia);
        if (!sigueValiendo) Promise.resolve().then(() => setModoToque(puntoEquipo ? 'ver' : 'pozo'));
    }, [modoToque, puedeAjustarZonas, puedeQuitarTuberia, puntoEquipo]);

    // Al cambiar de zona, la herramienta se apaga: lo que se hacía en una
    // zona no debe seguir haciéndose, sin decirlo, en la otra.
    useEffect(() => {
        Promise.resolve().then(() => {
            setModoToque(puntoEquipo ? 'ver' : 'pozo');
            setAviso(null);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [numeroZonaActiva]);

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
                soltarPozoRef.current?.(lng, lat);
            });
            // ── Con el dedo: SOSTENER y luego arrastrar (como un pin de
            //     cualquier mapa del teléfono). Arrastrar de una mueve el
            //     mapa, no el pozo: así no se mueve por accidente al
            //     desplazarse. Sostenido sin arrastrar, abre su menú.
            const el = marcadorRef.current.getElement();
            let t = 0;
            let alzado = false;
            let movido = false;
            let x0 = 0;
            let y0 = 0;
            let dx = 0;
            let dy = 0;
            const bajar = () => {
                clearTimeout(t);
                t = 0;
                if (!alzado) return;
                alzado = false;
                el.classList.remove('cuadricula-pozo__pozo--alzado');
                if (mapaVivo(mapa)) mapa.dragPan.enable();
            };
            el.addEventListener('touchstart', (ev) => {
                if (!isTouchRef.current || ev.touches.length !== 1) { bajar(); return; }
                x0 = ev.touches[0].clientX;
                y0 = ev.touches[0].clientY;
                movido = false;
                t = setTimeout(() => {
                    t = 0;
                    if (!mapaVivo(mapa) || !marcadorRef.current) return;
                    alzado = true;
                    navigator.vibrate?.(8);
                    el.classList.add('cuadricula-pozo__pozo--alzado');
                    mapa.dragPan.disable();
                    // El pozo no salta bajo el dedo: se guarda dónde lo
                    // agarró respecto a su punta.
                    const r = mapa.getCanvasContainer().getBoundingClientRect();
                    const q = mapa.project(marcadorRef.current.getLngLat());
                    dx = x0 - (r.left + q.x);
                    dy = y0 - (r.top + q.y);
                }, MANTENER_MS);
            }, { passive: true });
            el.addEventListener('touchmove', (ev) => {
                const p = ev.touches[0];
                if (!alzado) {
                    if (t && Math.hypot(p.clientX - x0, p.clientY - y0) > 8) { clearTimeout(t); t = 0; }
                    return;
                }
                ev.preventDefault();
                movido = true;
                const r = mapa.getCanvasContainer().getBoundingClientRect();
                marcadorRef.current?.setLngLat(mapa.unproject([p.clientX - r.left - dx, p.clientY - r.top - dy]));
            }, { passive: false });
            el.addEventListener('touchend', (ev) => {
                const eraAlzado = alzado;
                bajar();
                if (!eraAlzado) return;
                // Sin clic sintético: caería sobre el menú recién abierto.
                ev.preventDefault();
                if (movido) {
                    const { lng, lat } = marcadorRef.current.getLngLat();
                    soltarPozoRef.current?.(lng, lat);
                } else {
                    menuDelPozoRef.current?.(el);
                }
            });
            el.addEventListener('touchcancel', bajar);
        }
        marcadorRef.current.setDraggable(!isTouch);
        marcadorRef.current.setLngLat(puntoEquipo);
        return undefined;
    }, [mapa, puntoEquipo, isTouch]);

    // El ref se vacía con el marcador: si no, al volver a montar (StrictMode
    // en desarrollo, o al volver a este paso) el efecto de arriba creía que
    // el pozo seguía en el mapa y no lo volvía a poner (medido: sin pin).
    useEffect(() => () => {
        marcadorRef.current?.remove();
        marcadorRef.current = null;
    }, []);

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
    //     Antes de pintar (`useLayoutEffect`), igual que allá: sin cuadro
    //     en blanco al pasar de "Cómo riegas" a este paso.
    useLayoutEffect(() => {
        const nodo = contenedorRef.current;
        if (!nodo || !onPintorMontado) return undefined;
        onPintorMontado(nodo);
        return () => onPintorDesmontado?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const estado = aviso
        ? { tono: aviso.tono, texto: aviso.texto, icono: aviso.tono === 'danger' ? closeCircleOutline : aviso.tono === 'medium' ? informationCircleOutline : warningOutline }
        : inclinado && completa
            ? {
                tono: 'medium',
                texto: 'La regla se oculta con el mapa inclinado: ahí mediría mal. Toca aquí para verlo desde arriba.',
                icono: eyeOffOutline,
                accion: () => { if (mapaVivo(mapa)) mapa.easeTo({ pitch: 0, duration: 500 }); },
            }
        : recomendacion
            ? { tono: 'medium', texto: recomendacion, icono: bulbOutline }
        : pozoLejos
            ? { tono: 'warning', texto: `El pozo queda a ${hastaCultivoM} m de tubería del primer mecate sembrado. Toca ⋯ para ver qué implica.`, icono: warningOutline }
            : !isTouch ? null
                : !puntoEquipo
                    ? { tono: 'medium', texto: `Toca el mapa donde está el pozo${numeroZonaActiva > 1 ? ` de la Zona ${numeroZonaActiva}` : ''}.`, icono: locateOutline }
                    // Que se sepa que el equipo se GIRA (pedido: "que diga que
                    // puedes mover el ángulo de la infraestructura si no te
                    // convence").
                    : { tono: 'medium', texto: '¿No te convence hacia dónde quedaron los paneles? Mantén presionado el recuadro rojo o el pozo para girarlos. ¿Lo marcaste por error? Toca la X roja de arriba para quitarlo. En ⋯, la tubería que lleva y la guía.', icono: informationCircleOutline };

    // Lo que dice el sitio del punto del pozo (agua, suelo desnudo,
    // construcciones cerca): sugerencias, no impiden nada. Con respiro para
    // no consultar a cada arrastre.
    const clavePozo = puntoEquipo ? `${puntoEquipo[0]},${puntoEquipo[1]}` : null;
    const [avisosPozo, setAvisosPozo] = useState({ clave: null, lista: [] });
    useEffect(() => {
        if (!clavePozo) return undefined;
        const control = new AbortController();
        const espera = setTimeout(async () => {
            const lista = await avisosDelPozo(clavePozo.split(',').map(Number), { signal: control.signal });
            if (!control.signal.aborted) setAvisosPozo({ clave: clavePozo, lista });
        }, 500);
        return () => { clearTimeout(espera); control.abort(); };
    }, [clavePozo]);
    const avisosDeEstePozo = clavePozo && avisosPozo.clave === clavePozo ? avisosPozo.lista : [];

    const lecturasYGuia = (
        <>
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
                {isTouch && (
                    <Nota className="cuadricula-pozo__ayuda">
                        Toca el mapa para saber qué hay ahí. Mantén presionado un
                        mecate o la tierra para poner ahí el pozo, quitar o
                        devolver la tubería, o pasarlo a otra zona. El pozo se
                        coloca presionándolo hasta que se levante, llevándolo a su
                        lugar y soltándolo; sostenido sin moverlo, se orienta o
                        se quita.
                    </Nota>
                )}
                <div className="cuadricula-pozo__lecturas">
                    {escala && (
                        <Pastilla className="cuadricula-pozo__escala" color="medium"
                            title={`Un mecate (${MECATE_LADO_M} m) mide ${escala.mecatePx} px en pantalla`}>
                            <span className="cuadricula-pozo__barra" style={{ width: `${escala.px}px` }} aria-hidden="true" />
                            {escala.texto}
                        </Pastilla>
                    )}
                    {tuberiaM != null && (
                        <Pastilla className="cuadricula-pozo__tuberia" color="medium">
                            <IonIcon icon={gitCommitOutline} />
                            {`Tubería al trazo ≈ ${tuberiaM} m`}
                        </Pastilla>
                    )}
                    {/* A la vista, junto al estado del pozo: si se marcó por error (también
                        el de la Zona 1) se quita aquí y vuelven la distancia y los preajustes
                        de «¿No sabes dónde marcarlo?». */}
                    {puntoEquipo && (
                        <Pastilla color="danger" onClick={quitarElPozo} aria-label="Quitar el pozo marcado">
                            <IonIcon icon={closeCircleOutline} aria-hidden="true" />
                            Quitar el pozo
                        </Pastilla>
                    )}
                    {/* Los avisos son TARJETAS (párrafos), no píldoras: una
                        píldora redonda con cinco renglones dentro se veía rara
                        (reportado con captura). Las medidas sí van en píldora. */}
                    {aviso && (
                        <div className={`cuadricula-pozo__aviso cuadricula-pozo__aviso--${aviso.tono}`} role="status">
                            <IonIcon icon={aviso.tono === 'danger' ? closeCircleOutline : warningOutline} aria-hidden="true" />
                            <span>{aviso.texto}</span>
                        </div>
                    )}
                    {/* "Pozo marcado" ya no es un aviso guardado — se LEE de
                        `puntoEquipo`, la misma prop que dice de qué zona es
                        este dibujo. Así cambia solo al cambiar de zona, sin
                        arrastrar el texto de la zona anterior. */}
                    {puntoEquipo && <AvisosSitio avisos={avisosDeEstePozo} />}
                    {puntoEquipo && onCambiarPozoExistente && (
                        <div className="cuadricula-pozo__origen" role="group" aria-label="¿El pozo ya existe?">
                            <p className="cuadricula-pozo__etiqueta">¿Este pozo ya existe?</p>
                            <div className="cuadricula-pozo__origen-opciones">
                                {[[true, 'Ya existe'], [false, 'Hay que hacerlo'], [null, 'No lo sé']].map(([valor, texto]) => (
                                    <Boton
                                        key={String(valor)}
                                        tam="sm"
                                        variante={pozoExistente === valor ? 'principal' : 'secundario'}
                                        aria-pressed={pozoExistente === valor}
                                        onClick={() => onCambiarPozoExistente(valor)}
                                    >
                                        {texto}
                                    </Boton>
                                ))}
                            </div>
                        </div>
                    )}
                    {pozoLejos && !aviso && (
                        <div className="cuadricula-pozo__aviso cuadricula-pozo__aviso--warning" role="status">
                            <IonIcon icon={warningOutline} aria-hidden="true" />
                            <span>
                                {`El pozo de la Zona ${numeroZonaActiva} queda a ${hastaCultivoM} m de `
                                    + 'tubería del primer mecate sembrado. Esos metros no riegan nada: '
                                    + 'se compran y le quitan presión a la bomba. Si hay agua más cerca '
                                    + 'del cultivo, el sistema sale más barato.'}
                            </span>
                        </div>
                    )}
                    {puntoEquipo && !aviso && !pozoLejos && (
                        <div className="cuadricula-pozo__aviso cuadricula-pozo__aviso--success" role="status">
                            <IonIcon icon={checkmarkCircleOutline} aria-hidden="true" />
                            <span>Pozo marcado. Para ajustarlo, presiónalo y llévalo a su lugar.</span>
                        </div>
                    )}
                    {!puntoEquipo && !aviso && modoToque === 'pozo' && (
                        <Nota className="cuadricula-pozo__ayuda">
                            Toca el mapa donde está tu pozo. Puedes marcarlo
                            dentro o fuera del trazo.
                        </Nota>
                    )}
                    {/* "Quitar el punto" JUNTO al estado del pozo, no al
                        final del paso: allí quedaba debajo de la cuadrícula
                        de rumbos y del segmento de modos, lejos de lo que
                        quita. Reportado: "el botón de quitar punto está mal
                        ubicado, hasta el final". */}
                    {puntoEquipo && (
                        <Boton variante="claro" tam="sm" icono={closeCircleOutline} className="cuadricula-pozo__quitar" onClick={quitarElPozo}>
                            Quitar el pozo
                        </Boton>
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
        </>
    );
    const herramientas = (
        <>
                {puntoEquipo && !isTouch && (
                    <div className="cuadricula-pozo__seccion">
                        <JellyRadio
                            etiqueta="Qué hace el toque en la cuadrícula"
                            value={modoToque}
                            onChange={(v) => {
                                setModoToque(v);
                                setAviso(null);
                                // El selector va DEBAJO del mapa: al elegir
                                // una herramienta el mapa quedaba fuera de la
                                // pantalla en el teléfono. Se trae a la vista.
                                if (v !== 'ver') {
                                    requestAnimationFrame(() => contenedorRef.current
                                        ?.closest('.cuadricula-pozo__mapa')
                                        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
                                }
                            }}
                            items={[
                                { value: 'ver', label: 'Solo ver', icon: eyeOutline },
                                { value: 'pozo', label: 'Mover el pozo', icon: locateOutline },
                                ...(puedeAjustarZonas ? [{ value: 'zonas', label: 'Ajustar mecates', icon: gridOutline }] : []),
                                ...(puedeQuitarTuberia ? [{ value: 'tuberia', label: 'Quitar tubería', icon: cutOutline }] : []),
                            ]}
                        />
                        {modoToque === 'zonas' && (
                            <Nota className="cuadricula-pozo__ayuda">
                                {`Toca un mecate para que lo riegue la bomba de la `
                                 + `Zona ${numeroZonaActiva}. Los que muevas a mano `
                                 + `se quedan como los dejes.`}
                            </Nota>
                        )}
                        {modoToque === 'tuberia' && (
                            <Nota className="cuadricula-pozo__ayuda">
                                Toca un mecate para que la tubería no le llegue, y
                                otra vez para devolvérsela. Lo que quites deja de
                                contar para esta bomba: se dimensiona para lo que
                                de verdad riega.
                            </Nota>
                        )}
                        {Object.keys(zonasManuales).length > 0 && (
                            <Pastilla
                                className="cuadricula-pozo__aviso"
                                color="medium"
                                onClick={() => onAsignarZona(null, null)}
                            >
                                <IonIcon icon={refreshOutline} />
                                <span className="pastilla__texto">
                                    {Object.keys(zonasManuales).length === 1
                                        ? '1 mecate movido a mano. Toca para volver al reparto automático.'
                                        : `${Object.keys(zonasManuales).length} mecates movidos a mano. `
                                          + 'Toca para volver al reparto automático.'}
                            </span>
                            </Pastilla>
                        )}
                        {sinTuberiaSet.size > 0 && (
                            <Pastilla
                                className="cuadricula-pozo__aviso"
                                color="warning"
                                onClick={() => onQuitarTuberia(null)}
                            >
                                <IonIcon icon={warningOutline} />
                                <span className="pastilla__texto">
                                    {sinTuberiaSet.size === 1
                                        ? `1 mecate sin tubería en la Zona ${numeroZonaActiva}: está sembrado y esta `
                                          + 'bomba no lo riega. Toca para volver a tenderla.'
                                        : `${sinTuberiaSet.size} mecates sin tubería en la Zona ${numeroZonaActiva}: `
                                          + 'están sembrados y esta bomba no los riega. Toca para volver a tenderla.'}
                            </span>
                            </Pastilla>
                        )}
                    </div>
                )}
        </>
    );
    const rejillaGuia = (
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
                                                <Pastilla key={cultivo} className="cuadricula-pozo__riego-chip" color="medium">
                                                    <IconoCultivo nombre={cultivo} tam={16} />
                                                    <IonIcon icon={metodo.clave === 'goteo' ? waterOutline : sunnyOutline} />
                                                    {`${cultivo}: ${metodo.nombre}`}
                                                </Pastilla>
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
                            {/* En táctil la orientación se elige manteniendo
                                presionado el pozo o su recuadro (menú junto
                                al dedo); aquí repetida era redundante. */}
                            {!isTouch && <IonCol size="12" sizeMd="6" sizeXl="4">
                                <div className="cuadricula-pozo__seccion">
                                        <p className="cuadricula-pozo__etiqueta">Orientación del equipo</p>
                                        <Nota className="cuadricula-pozo__ayuda">
                                            {puntoEquipo
                                                ? '¿Hacia dónde va el equipo desde el pozo?'
                                                : 'Marca primero el pozo y aquí eliges hacia dónde va el equipo.'}
                                        </Nota>
                                        {brujula()}
                                </div>
                            </IonCol>}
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
                                    <Nota className="cuadricula-pozo__ayuda">
                                        {tuberiaM != null ? (
                                            <>
                                                De aquí al trazo hay unos <strong>{tuberiaM} m</strong> de
                                                tubería, midiendo en escuadra (recto y giro en la
                                                esquina), que es como se abre una zanja. Cuanta más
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
                                    </Nota>
                                    {puntoEquipo && (
                                        <Nota className="cuadricula-pozo__ayuda">
                                            El recuadro punteado es el sitio que hay que dejar
                                            libre para el equipo: unos <strong>{RECINTO_FONDO_M} × {RECINTO_ANCHO_M} m</strong>,
                                            contando la holgura para poder rodearlo al montarlo.
                                            Los paneles no se plantan sobre mecates sembrados
                                            porque les harían sombra, así que si el pozo cae sobre
                                            siembra el equipo se corre a la tierra libre más
                                            cercana.
                                        </Nota>
                                    )}
                                </div>
                            </IonCol>
                        </IonRow>
                </IonGrid>
    );

    return (
        <div ref={raizRef} className={`cuadricula-pozo${completa ? ' cuadricula-pozo--completa' : ''}${completa && guiaAbierta ? ' cuadricula-pozo--guia' : ''}${isTouch ? ' cuadricula-pozo--tactil' : ''}${encuadrado ? ' cuadricula-pozo--encuadrado' : ''}${inclinado ? ' cuadricula-pozo--sin-regla' : ''}`}>
            {menu.elemento}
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
                {onAlternarCompleta && (
                    <button
                        type="button"
                        className="cuadricula-pozo__completa"
                        aria-pressed={completa}
                        aria-label={completa ? 'Salir de pantalla completa' : 'Mapa a pantalla completa'}
                        onClick={onAlternarCompleta}
                    >
                        <IonIcon icon={completa ? contractOutline : expandOutline} aria-hidden="true" />
                    </button>
                )}
                {completa && puntoEquipo && (
                    // Quitar el pozo SIEMPRE a la mano en pantalla completa (donde las
                    // lecturas van dentro de la hoja): marcarlo por error no puede
                    // dejar sin salida.
                    <button
                        type="button"
                        className="cuadricula-pozo__quitar-boton"
                        aria-label="Quitar el pozo marcado"
                        title="Quitar el pozo"
                        onClick={quitarElPozo}
                    >
                        <IonIcon icon={closeCircleOutline} aria-hidden="true" />
                    </button>
                )}
                {completa && (
                    // Directo a la guía (era un menú con UNA opción), y con un
                    // punto cuando dentro hay un aviso que leer (pedido: "que
                    // las sugerencias digan que presione los 3 puntos para
                    // saber si estoy haciéndolo bien").
                    <button
                        type="button"
                        className={`cuadricula-pozo__guia-boton${aviso || pozoLejos ? ' cuadricula-pozo__guia-boton--aviso' : ''}`}
                        aria-haspopup="dialog"
                        aria-label={aviso || pozoLejos ? 'Guía, medidas y avisos de este paso (hay un aviso)' : 'Guía, medidas y ajustes de este paso'}
                        onClick={() => setGuiaAbierta(true)}
                    >
                        <IonIcon icon={isTouch ? ellipsisHorizontal : optionsOutline} aria-hidden="true" />
                    </button>
                )}
                {/* Qué hace el toque AHORA, sobre el mapa mismo, con su
                    salida a la mano. Sin esto la herramienta quedaba puesta
                    sin que se viera (ver `modoToque`). */}
                {!isTouch && puntoEquipo && modoToque !== 'ver' && (
                    <div className={`cuadricula-pozo__letrero cuadricula-pozo__letrero--${modoToque}`} role="status">
                        <span>
                            {modoToque === 'pozo' && 'Toca donde está el pozo'}
                            {modoToque === 'zonas' && `Toca un mecate: lo riega la Zona ${numeroZonaActiva}`}
                            {modoToque === 'tuberia' && 'Toca un mecate: quita o devuelve su tubería'}
                        </span>
                        <Boton tam="sm" variante="claro" onClick={() => { setModoToque('ver'); setAviso(null); }}>
                            Listo
                        </Boton>
                    </div>
                )}
                {/* Pantalla completa: UNA línea de estado arriba, siempre en
                    el mismo sitio — lo que dijo el último toque, o qué hacer
                    ahora. Abajo, debajo de la guía cerrada, no se veía. */}
                {completa && estado && (
                    <PistaFlotante
                        className="cuadricula-pozo__estado"
                        texto={estado.texto}
                        icono={estado.icono}
                        tono={estado.tono}
                        onAccion={estado.accion}
                    />
                )}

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
            {completa ? (
                <>
                    {/* Escritorio: las herramientas siguen flotando abajo
                        (en táctil no hay: todo es mantener presionado). */}
                    {herramientas}
                    {/* La guía y los ajustes del paso, en una HOJA que sube
                        desde abajo — no un panel flotante: en iPhone sus
                        columnas desbordaban y descolocaban todo (reportado). */}
                    <HojaPaso abierta={guiaAbierta} onCerrar={() => setGuiaAbierta(false)} titulo="Guía y ajustes del pozo">
                        <div className="cuadricula-pozo__panel cuadricula-pozo__panel--hoja">
                            {lecturasYGuia}
                            {rejillaGuia}
                        </div>
                    </HojaPaso>
                </>
            ) : (
                <div className="cuadricula-pozo__panel">
                    {lecturasYGuia}
                    {herramientas}
                    {rejillaGuia}
                </div>
            )}
        </div>
    );
};

export default CuadriculaPozo;
