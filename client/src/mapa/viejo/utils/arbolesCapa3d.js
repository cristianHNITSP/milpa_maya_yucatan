// Árboles 3D como geometría real (no un campo de alturas). Es el ÚNICO
// camino para que la copa vuele sobre el tronco: el terreno de MapLibre
// guarda una sola altura por punto, así que ahí una copa que sobresale del
// tronco NO es representable — por eso la antigua fusión del dosel al DEM
// llegaba como mucho a bultos apoyados en el suelo (y se retiró).
//
// Patrón de posicionamiento: el del ejemplo oficial de MapLibre
// (test/examples/add-a-3d-model-using-threejs.html), al pie de la letra,
// porque cada desviación costó un bug real en intentos anteriores:
//
//   · `options.defaultProjectionData.mainMatrix` — NO
//     `modelViewProjectionMatrix`, que da metros Web Mercator crudos (valores
//     en millones) y manda la geometría a la nada.
//   · Escala Y NEGADA: Three.js es Y-arriba y Mercator tiene la Y hacia
//     abajo; sin el signo, todo queda espejado.
//   · Matriz por INSTANCIA multiplicada a mano (no `.position`/`.scale` del
//     objeto): con esta cámara el compositor automático de Three.js no
//     produce el mismo resultado, ya se probó.
//   · `frustumCulled = false`: la cámara aquí no tiene view matrix real, así
//     que el culling automático descarta la malla entera y no se ve NADA.
import { rendererDe, soltarRenderer, proyectarCamara } from '../../rendererCompartido.js';
import * as THREE from 'three';
import { dibujarABaja, enMovimiento, precompilarABaja } from '../../dibujoABaja.js'; // pixelados al moverse (pedido: «pixela un poco más»)
import { precalentada } from '../../precalentar.js';
import { MercatorCoordinate } from 'maplibre-gl';
import { TOPE_ARBOLES } from './arbolesDatos';
import { PITCH_SIN_VOLUMEN, PITCH_VOLUMEN_PLENO } from '../data/arbolesAjustes';
import { geometriaSombra } from './arbolesCopa';
import { tapadosPorCopas, copasDePuntos } from './oclusionArboles';
import { construirModelo, PERFILES, NIVELES, VARIANTES_POR_NIVEL } from './arbolesModelos';
import {
    hornearAtlas, materialImpostor, geometriaImpostor, vectoresDeCamara, columnaAtlas,
    VIDA_GLSL, DURACION_VIDA_MS, planosFrustum,
    APLASTADO_GLSL, MAX_ANILLO, MAX_TUBO, copasDeMasa,
} from './arbolesImpostores';
import { ESPECIES } from './arbolesMuestreo';
import { perf, perfEvento } from './perfLog';
import { U, LUZ_GLSL, DOBLEZ_GLSL, lucesDeEscena, LUZ_SIMPLE, suavizarNormales } from '../../estilo3d.js';
import { vestirBruma, BRUMA } from '../../bruma.js'; // la niebla por distancia, la misma del suelo (mapa/bruma.js)
import { ambienteDelCuadro, pedirLatido, vientoDespierto, vientoCps } from '../../latidoAmbiente.js';

// ── Árboles LEJANOS: sprite 2D de cara a la cámara, no geometría 3D real ────
// Pedido explícito, acotado por el propio usuario a lo que de verdad importa:
// "cuando alejo mucho la cámara o están mega al borde de la pantalla, no me
// importa que se vean 2D porque no podemos diferenciarlos — pero debe seguir
// a la cámara tipo videojuego". Es el "impostor" clásico de LOD de un motor
// de videojuego: de lejos, una silueta plana cuesta una fracción de la
// geometría real (una sola cara en vez de los lóbulos de geometriaCopa()) y
// a esa distancia en pantalla no se nota la diferencia — utils/arbolesDatos.js
// decide QUÉ chunks son "lejanos" (por TAMAÑO EN PANTALLA — `estadoParaChunk`,
// no un umbral de zoom fijo); aquí solo se dibujan.
//
// ── El billboard: cilíndrico (solo gira en Y), no esférico ──────────────────
// Un árbol es un objeto VERTICAL — un billboard esférico (que también
// compensara el pitch) lo haría "acostarse" hacia la cámara al inclinar la
// vista, que se ve mal para algo que se sabe que está de pie. El giro solo
// en Y (billboard cilíndrico) es la técnica estándar para follaje/árboles en
// motores de videojuego, y es exactamente lo que pidió: sigue el GIRO de la
// cámara (bearing), no su inclinación (pitch).
//
// La fórmula (verificada con álgebra, dos casos de control — no "al aire"):
// con el plano por defecto de Three.js mirando hacia +Z local, y el sistema
// local de este archivo (+X=este, +Z=sur, ver `ex`/`ez` en
// _reconstruirInstancias), un giro de Y = -bearing (en radianes) mantiene el
// sprite de cara a la cámara para cualquier bearing:
//   · bearing=0° (norte arriba, cámara al sur mirando al norte): el sprite
//     debe mirar al SUR (hacia la cámara) — que es +Z, el frente por
//     defecto del plano SIN rotar. giro=0 encaja.
//   · bearing=90° (este arriba): la cámara pasa a estar al OESTE del punto
//     mirando al este. giro=-90° rota el frente del plano de +Z(sur) a
//     -X(oeste) — que es justamente hacia donde quedó la cámara.
// Se recalcula en CADA cuadro (render(), no en cada remuestreo) para que
// gire en tiempo real mientras se arrastra la cámara, no a saltos.
// ── No hay sprites ──────────────────────────────────────────────────────────
//
// Aquí vivía `crearTexturaSprite`: un canvas con tres círculos blancos, una
// `CanvasTexture`, un `MeshBasicMaterial` propio y un billboard que rehacía la
// matriz de CADA instancia en CADA cuadro para orientarla a la cámara.
//
// Se fue entero, por tres razones, en este orden:
//
//   1. Costó dos bugs seguidos, los dos reportados con capturas: copas NEGRAS
//      (el material llevaba `vertexColors` y el `PlaneGeometry` no tiene
//      atributo `color`, así que WebGL lo rellenaba con ceros) y copas
//      BLANCAS (sin `vertexColors`, el fragment shader de three no aplica
//      `vColor` — solo lo hace bajo `USE_COLOR`, no bajo
//      `USE_INSTANCING_COLOR`). Un material y una ruta de sombreado aparte
//      para un solo caso es una fuente de fallos que no se paga.
//   2. El billboard rehacía miles de matrices por cuadro. Un `InstancedMesh`
//      normal no toca nada entre remuestreos.
//   3. La idea del usuario es mejor y más simple: "agarra las geometrías que
//      ya tenemos y aplástalas". La copa de `geometriaCopa` con UN solo
//      lóbulo a subdivisión 0 son 20 caras — más barato que discutir con un
//      billboard, con la misma silueta, el mismo material, el mismo atributo
//      de color y la misma ruta de sombreado que las otras dos bandas.

// Varias formas de copa distintas: con una sola, todos los árboles serían
// el mismo objeto girado y el ojo lo detecta enseguida como repetición.
// Cinco variantes + giro y tamaño por instancia dan variedad de sobra.
// ── Reservas de instancias por pieza (nivel × especie × variante) ─────
//
// Cada especie reserva en proporción a lo que pesa en la selva, con holgura:
// las especies van en PARCHES (utils/arbolesMuestreo.js), así que una vista
// dominada por chaká puede llevar mucho más que su 30 % global. Tope del 60 %
// del total por especie. Si aun así una pieza se llena, el árbol baja al nivel
// cerca de SU especie, y si tampoco cabe, a impostor (ver _reconstruirInstancias).
//
// La banda DETALLE reserva poco: es la del zoom de calle, donde caben unas
// decenas de árboles en pantalla, y es la geometría más pesada.
const RESERVA_DETALLE = 256;
const RESERVA_CERCA_MAX = 1024;
// Fracción del tope que puede ocupar una especie. Selva y manglar, por su
// proporción en la comunidad; la vegetación baja (zacate, henequén, arbusto,
// sibal) no tiene proporción — en un pastizal visto de cerca puede ser casi
// todo lo que hay en pantalla —, así que reserva un 35 %.
const fraccionReserva = (especie) => ESPECIES[especie].proporcion ?? 0.35 / 1.8;
function reservaPieza(nivel, especie) {
    // SIMDES (client), memoria: la banda CERCA reservaba hasta el 60 % del tope (6 000) POR especie,
    // y de cerca se ven unos cientos. Medido: las reservas instanciadas eran ~7 MB en el hilo
    // principal (y otro tanto en la GPU). Con 1 024 por especie sobra; lo que no cabe ya cae a
    // impostor (ver _reconstruirInstancias), como antes.
    const base = nivel === 'D'
        ? RESERVA_DETALLE
        : Math.min(RESERVA_CERCA_MAX, Math.ceil(TOPE_ARBOLES * Math.min(0.6, fraccionReserva(especie) * 1.8)));
    return Math.max(16, Math.ceil(base / VARIANTES_POR_NIVEL[nivel]));
}
// Sombra: una por árbol en las bandas con volumen.
const RESERVA_SOMBRA = Math.ceil(TOPE_ARBOLES * 1.25);

// ── Qué bandas son GEOMETRÍA y cuáles IMPOSTOR ─────────────────────────────
//
// Solo detalle y cerca llevan malla 3D: por encima de ~45 px se distingue el
// relieve de la copa y las ramas. Medio, lejos y plano son un rectángulo con
// la foto del modelo (utils/arbolesImpostores.js). Reportado: "no hiciste
// versiones 2D densas que sean fáciles de renderizar, quizá lo lento es que
// renderizas demasiados polígonos" — y el log le daba la razón: a zoom 16,
// 10 666 de 10 800 árboles iban en M/L con 40-92 triángulos cada uno.
const NIVELES_GEOMETRIA = ['D', 'C'];
const esImpostor = (nivel) => !NIVELES_GEOMETRIA.includes(nivel);
// Detalle del impostor por banda (`aBaja`, ver arbolesImpostores.js). Pedido:
// "los últimos pegados al suelo, los medios gráficos bajos". Un árbol de
// geometría que no cupo y cae a impostor va completo.
// SIMDES (client): los lejanos ya no van ACOSTADOS (aBaja 2): de lado se veían como platos
// flotando en el horizonte (reportado). De pie, de cara a la cámara y mezclando la foto lateral
// con la cenital según la inclinación: el mismo costo (2 triángulos).
const BAJA_POR_NIVEL = { M: 1, L: 1, P: 1 };
// Variantes de la foto: las del modelo de detalle, que es el que se fotografía.
const VARIANTES_ATLAS = VARIANTES_POR_NIVEL.D;
const RESERVA_IMPOSTOR = Math.ceil(TOPE_ARBOLES * 1.25);

// ── Temporada: LAI 4.5 en lluvias, 1.2 en secas ────────────────────────
//
// "En temporada de secas el 50 % al 75 % de los árboles tiran sus hojas". De 0
// (lluvias plenas) a 1 (lo más seco, marzo-abril). Solo afecta a las especies
// caducifolias: el ramón es perennifolio y se queda igual.
const SECAS_POR_MES = [0.7, 0.85, 1, 1, 0.8, 0.2, 0, 0, 0, 0, 0.3, 0.5];
// Floración del flamboyán: roja-anaranjada de mayo a julio, pico en junio.
const FLORACION_POR_MES = [0, 0, 0, 0, 0.35, 1, 0.7, 0.15, 0, 0, 0, 0];
export function fraccionFloracion(fecha = new Date()) {
    return FLORACION_POR_MES[fecha.getMonth()];
}
export function fraccionSecas(fecha = new Date()) {
    return SECAS_POR_MES[fecha.getMonth()];
}


// ── Por qué la sombra NO se encoge respecto a la copa ───────────────────────
//
// Estuvo en `radio * anchoDensidad * 0.95`, y ese 0.95 era el motivo de que
// dos árboles cuyas copas SE TOCAN dejaran un hueco de sol entre sus sombras.
// Con copas de 10 m de radio, tocándose (centros a 20 m), las sombras suman
// 19 m: sobra un metro de suelo iluminado entre dos copas que se están
// rozando. En una masa de selva eso son sombras sueltas bajo un techo
// continuo, que es justo lo que se reportó con captura.
//
// El desplazamiento no lo salva: es el MISMO vector para las dos, así que
// mueve las dos sombras a la vez y la distancia entre ellas no cambia.
//
// A 1.0 las sombras se juntan exactamente cuando se juntan las copas, sin
// decidir nada ni agrupar nada: cada árbol sigue con su disco y el encuentro
// pasa solo, según se van creando las instancias. Que es lo que tiene que
// hacer una sombra.
//
// Un poco por encima de 1.0 porque una copa no es un disco plano: es un
// volumen, y su sombra al sol oblicuo es algo más ancha que su ecuador. 1.08
// es lo justo para que el encuentro ocurra un pelo ANTES que el de las copas
// y no quede una rendija por el redondeo.
const SOMBRA_POR_COPA = 1.08;


// ── Aparición de árboles NUEVOS, no redibujo del bosque entero ─────────────
//
// Se probaron dos enfoques y los dos fallaron por exceso:
//   1) Fundido de opacidad sobre TODO el material en cada cambio de chunk o
//      de nivel de detalle (parpadeo): "se actualiza absolutamente todo el
//      mapa de golpe".
//   2) Disolución cruzada con dos escenas completas (una entrando, una
//      saliendo): mejor, pero seguía animando el bosque COMPLETO en cada
//      cambio, y con la histéresis de zoom era tan seguido que se sentía
//      igual de agresivo, además de doblar el trabajo de la GPU.
//
// El fallo de fondo en los dos: tratar cada remuestreo como "todo el
// contenido cambió" cuando en realidad la enorme mayoría de los puntos son
// LOS MISMOS árboles de la vez anterior (mismo chunk, sin cambio de nivel de
// detalle) — solo un puñado, los del borde recién revelado por el paneo o el
// zoom, son de verdad nuevos. Un motor de videojuego no reconstruye el mundo
// entero cuando entra un chunk: solo instancia lo nuevo.
//
// Aquí se hace lo mismo: cada punto se identifica por su POSICIÓN (mismo
// criterio que la variante/giro más abajo — la rejilla de muestreo es
// determinística, así que el mismo árbol físico cae siempre en la misma
// posición mientras no cambie el nivel de detalle). Un punto cuya posición
// NO estaba en la tanda anterior es "nuevo": crece desde escala 0 hasta su
// tamaño real en `DURACION_CRECER` ms. Uno que ya estaba se escribe en su
// tamaño final de una — nada que animar, nada que se note.
//
// Cuando SÍ cambia el nivel de detalle (chunkZoomPara, ver arbolesDatos.js)
// el muestreo entero es otro y prácticamente todos los puntos "nacen" a la
// vez — el mismo mecanismo cubre ese caso sin rama aparte, y con la
// histéresis de ese archivo (1.1 de zoom) ya no pasa a cada rato.
// 220 → 450: reportado que no se notaba — a 220ms, con decenas de árboles
// naciendo de golpe en un pan grande, la ventana era tan corta que se leía
// como un simple "aparecer", no como un crecimiento. 450ms sigue siendo
// rápido (no estorba mientras se navega) pero ya se alcanza a VER la copa
// abrirse.
const DURACION_CRECER = DURACION_VIDA_MS;
// Simétrico a DURACION_CRECER — pedido explícito ("animación de entrada Y
// salida"). Antes un árbol que salía de la vista (chunk que ya no entra en
// el presupuesto, zoom que cambia de nivel de detalle) se borraba de un
// tirón; ahora se encoge igual de suave que como creció.
const DURACION_MORIR = DURACION_VIDA_MS;

/** Inyecta en un material de three la escala de `VIDA_GLSL` (crecer/encoger en
 *  la GPU, ver arbolesImpostores.js) y, si `achatar`, el achatado por
 *  inclinación en Y. El modelo tiene el pie en y = 0: escalar el objeto antes
 *  de la matriz de instancia lo hace crecer desde el suelo. */
// ── Recorte por frustum, por instancia y EN LA GPU ──────────────────────
//
// Las instancias no se reparten por chunk (van por especie y nivel), así que
// no hay lotes que saltarse en la CPU; y reconstruirlas al girar costaría
// 7-26 ms por giro — el tirón que se nota justo al mover la cámara. En su
// lugar cada árbol se prueba contra los 4 planos con su esfera envolvente
// (radio de copa y media altura, de su propia matriz) y, si queda fuera,
// sale del shader antes de hacer nada más con un vértice que el recorte
// descarta. Los datos siguen ahí: girar la cámara los vuelve a dibujar en
// ese mismo cuadro, sin pedir nada. `uRecorte` = 0 lo apaga (horneado del
// atlas, que no tiene cámara de mapa).
const RECORTE_GLSL = /* glsl */ `
uniform vec4 uPlanos[4];
uniform float uRecorte;
bool fueraDeVista() {
    if (uRecorte < 0.5) return false;
    float rx = length(instanceMatrix[0].xyz);
    float hy = 0.5 * length(instanceMatrix[1].xyz);
    vec3 c = instanceMatrix[3].xyz + vec3(0.0, hy, 0.0);
    float r = sqrt(rx * rx + hy * hy);
    for (int i = 0; i < 4; i++) {
        if (dot(uPlanos[i].xyz, c) + uPlanos[i].w < -r) return true;
    }
    return false;
}`;

// Proporción natural copa/altura: la más ancha de `radioPropio`
// (arbolesMuestreo.js). Por encima, la copa está inflada y el tronco no la sigue.
const TRONCO_POR_ALTO = 0.45;

// Monocromo del tema industrial, compartido con los impostores.
// (× 1.05, antes 1.7: con la luz común de mapa/estilo3d.js las copas ya salen más claras y a 1.7
// se quemaban en blanco.)
export const GLSL_INDUSTRIAL = `uniform float uIndustrial;
uniform vec3 uTonoBajo;
uniform vec3 uTonoAlto;
vec3 industrial(vec3 c) {
    float l = clamp(dot(c, vec3(0.299, 0.587, 0.114)) * 1.05, 0.0, 1.0);
    return mix(c, mix(uTonoBajo, uTonoAlto, l), uIndustrial);
}`;

function inyectarVida(material, uniformes, achatar) {
    material.onBeforeCompile = (sh) => {
        // Los del estilo común (mapa/estilo3d.js) primero; los propios de la capa encima (uOjo es el
        // de la capa, que `render` copia también al común).
        Object.assign(sh.uniforms, U);
        for (const nombre of ['uReloj', 'uAchatado', 'uAnillo', 'uNAnillo', 'uCajaAnillo', 'uAplastar', 'uDisco', 'uTubo', 'uNTubo', 'uPlanos', 'uRecorte', 'uOjo', 'uFoco', 'uDesvanecer', 'uIndustrial', 'uTonoBajo', 'uTonoAlto']) {
            sh.uniforms[nombre] = uniformes[nombre];
        }
        // Tema industrial: el color final pasa a luminancia y se lleva a la
        // rampa monocroma del tema (después del espacio de color, así los
        // tonos de la rampa son los del token tal cual).
        sh.fragmentShader = `${GLSL_INDUSTRIAL}\n${sh.fragmentShader.replace('#include <dithering_fragment>',
            'gl_FragColor.rgb = industrial(gl_FragColor.rgb);\n#include <dithering_fragment>')}`;
        // SIMDES (client): el lenguaje común (mapa/estilo3d.js) en copas y troncos: degradado de la
        // base a la punta (la base de la copa más profunda, la punta clara y cálida: su oclusión) y el
        // borde de luz que la despega del suelo. La altura es la del MODELO (0 al pie, 1 en la punta).
        if (achatar) {
            sh.fragmentShader = sh.fragmentShader
                .replace('#include <common>', `#include <common>\n${LUZ_GLSL.replace('uniform vec3 uOjo;', '')}\nvarying float vAlturaN;`)
                .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= degradado(vAlturaN);')
                .replace('#include <opaque_fragment>', 'outgoingLight += bordeDeLuz(normal, -vViewPosition, diffuseColor.rgb);\n#include <opaque_fragment>');
        }
        // Desvanecido por TRAMADO de lo que queda entre la cámara y el
        // caminante (modo a pie, utils/modoSuelo.js): la técnica de los juegos
        // en tercera persona para que un arbusto no tape al personaje. Se
        // descartan fragmentos con ruido en pantalla —sin transparencia, sin
        // ordenar nada— más cuanto más cerca del ojo. `uDesvanecer` = 0 lo
        // apaga (toda vista que no es a pie). En este espacio la vista es la
        // identidad (la cámara lo lleva todo en la proyección), así que
        // −vViewPosition es la posición local del fragmento.
        if (achatar) {
            // Dos volúmenes: un CILINDRO del ojo al hombro del caminante
            // (`uFoco`, radio `uDesvanecer`, más fino hacia él) —lo que lo
            // tapa— y una esfera chica alrededor del ojo —lo que roza la
            // cámara—. Lo de detrás del caminante no se toca.
            sh.fragmentShader = 'uniform vec3 uOjo;\nuniform vec3 uFoco;\nuniform float uDesvanecer;\n'
                + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
    if (uDesvanecer > 0.0) {
        vec3 p = -vViewPosition;
        vec3 eje = uFoco - uOjo;
        float t = dot(p - uOjo, eje) / max(dot(eje, eje), 1e-4);
        float radio = uDesvanecer * (1.0 - 0.4 * clamp(t, 0.0, 1.0));
        float enEje = length(p - (uOjo + eje * clamp(t, 0.0, 1.0)));
        float a = t < 0.97 ? smoothstep(radio * 0.55, radio, enEje) : 1.0;
        a = min(a, smoothstep(1.2, 2.6, length(p - uOjo)));
        float ruido = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (a < ruido) discard;
    }`);
        }
        // Aplastado bajo la parcela (APLASTADO_GLSL): centro y radio salen de
        // la matriz de la instancia. Solo en dibujo instanciado — el horneado
        // del atlas usa el mismo material sin instancias.
        const aplastar = achatar
            ? 'transformed.y *= 1.0 - ap; transformed.xz *= 1.0 - ap * ap;'
            : 'transformed *= 1.0 - ap;';
        // Tronco (`aTronco` en arbolesModelos.js): la instancia estira el XZ
        // con el radio de copa; el tronco se devuelve hacia su eje cuando la
        // copa pasa de TRONCO_POR_ALTO veces la altura, para que su grosor
        // siga a la altura del árbol y no al tamaño de la masa que dibuja.
        const tronco = achatar ? `
    #ifdef USE_INSTANCING
    float anchoI = length(instanceMatrix[0].xyz);
    float kTronco = min(1.0, ${TRONCO_POR_ALTO.toFixed(3)} * length(instanceMatrix[1].xyz) / max(anchoI, 1e-4));
    transformed.xz = mix(transformed.xz, aTronco.yz + (transformed.xz - aTronco.yz) * kTronco, aTronco.x);
    #endif` : '';
        sh.vertexShader = `attribute vec2 aVida;\n${achatar ? `attribute vec3 aTronco;\nvarying float vAlturaN;\n${DOBLEZ_GLSL}\n` : ''}uniform float uReloj;\nuniform float uAchatado;\n${VIDA_GLSL}\n${APLASTADO_GLSL}\n#ifdef USE_INSTANCING\n${RECORTE_GLSL}\n#endif\n`
            + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
    // Fuera del frustum: un punto más allá del plano lejano, que el recorte
    // de primitivas tira sin rasterizar (ver RECORTE_GLSL).
    if (fueraDeVista()) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    // Más allá de donde la bruma ya es opaca (mapa/bruma.js): invisible, no se rasteriza (el árbol no se mueve de sitio).
    if (brumaFuera(instanceMatrix[3].xyz, uOjo)) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    #endif${tronco}
    ${achatar ? 'vAlturaN = position.y;' : ''}
    transformed *= escalaVida3();
    ${achatar ? 'transformed.y *= uAchatado;' : ''}
    #ifdef USE_INSTANCING
    float ap = aplastado(vec2(instanceMatrix[3][0], instanceMatrix[3][2]), length(instanceMatrix[0].xyz));
    ${aplastar}
    #endif`);
        // Inercia de la cámara y viento (mapa/estilo3d.js): tras la matriz de la instancia, en metros
        // del marco local; el pie del árbol no se mueve, la punta sí. Fase por árbol (su posición).
        if (achatar) {
            sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
    mvPosition.xz += doblez(mvPosition.y - instanceMatrix[3].y, length(instanceMatrix[1].xyz), fract(dot(instanceMatrix[3].xz, vec2(0.0731, 0.0419))), 1.0, 1.0);
    #endif
    mvPosition = modelViewMatrix * mvPosition;
    gl_Position = projectionMatrix * mvPosition;`);
        }
    };
    material.customProgramCacheKey = () => `vida-aplastado-${achatar}-estilo3d`;
    vestirBruma(material);
}

/** Atributo por instancia (inicio, modo) de la animación de vida. */
function atributoVida(reserva) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(reserva * 2), 2);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
}

/** Clave estable de un punto por su posición geográfica — el mismo árbol
 * físico da la misma clave mientras la rejilla de muestreo no cambie.
 *
 * Lleva además la REPRESENTACIÓN (`L`ejos=sprite 2D, `M`edio=geometría 3D de
 * baja resolución, `C`erca=geometría 3D completa — ver `p.lejano`/`p.medio`
 * en utils/arbolesDatos.js) a propósito: cuando un árbol cruza un umbral de
 * distancia y cambia de representación, esto hace que cuente como "otro"
 * punto para `actualizarArboles` — la representación VIEJA cae sola en
 * `_muriendo` (se encoge) y la NUEVA en `_nacidos` (crece) sin ningún código
 * aparte para el reemplazo. Es la misma máquina de entrada/salida de
 * siempre, solo que aquí las mitades quedan encadenadas en el mismo
 * instante — pedido explícito: "que reemplace por uno real cuando nos
 * aproximamos y que tenga la animación" (mismo criterio se extendió al
 * escalón M↔C: un cambio de malla —80 caras↔320 caras— también merece la
 * transición suave, no un salto). */
// La identidad de un árbol es DÓNDE ESTÁ. Nada más.
//
// Llevaba pegada la banda (`#C`/`#M`/`#L`) para que un árbol que cruza un
// umbral de distancia se animara solo, sin código de reemplazo aparte. Esa
// idea costó carísimo: cambiar de banda NO es morirse. Con la banda en la
// clave, cualquier cosa que reclasificara un chunk —un gesto de zoom, una
// tesela que entra por el borde, el propio temblor de la cámara— mataba y
// volvía a parir sus ~300 árboles. Es el "chunks moribundos" que se persiguió
// durante toda esta sesión, y la contramedida que se le puso encima
// (detección de reclasificación masiva, con su umbral y sus dos mapas
// auxiliares) era un parche sobre la causa, no la causa.
//
// Un árbol que pasa de CERCA a MEDIO es el mismo árbol: la instancia se mueve
// de una malla a otra y ya está. Sin nacimiento, sin muerte, sin animación.
// MEMORIZADA en el propio punto. Se pide tres veces por árbol en cada
// `actualizarArboles` (conjunto nuevo, nacidos, los que salen) y con ~8 600
// árboles eso eran 26 000 cadenas nuevas por cada arrastre de la cámara:
// perfilado, `clavePunto` + las búsquedas en Set/Map de esas cadenas eran el
// grueso del hilo principal al mover el mapa "tantito". Los objetos punto
// viven entre vistas (arbolesDatos.js escribe la banda en sitio) y su
// posición no cambia, así que la clave tampoco; y V8 guarda el hash en la
// cadena, así que las búsquedas repetidas salen casi gratis.
// Propiedad PROPIA (`_claveIdentidad`), no `_clave`: el aclareo de
// arbolesDatos.js ya memoriza `_clave` con otro formato (precisión completa),
// y compartir el nombre hacía que el formato dependiera de quién la escribiera
// primero — el mismo árbol con dos claves, muerto y renacido sin moverse.
// SIMDES (client): NUMÉRICA, con la misma precisión que antes (1e-6 °, ~0.1 m): la longitud y la
// latitud desplazadas a la región (−92°, 18°) caben en 23 + 23 bits, lejos del tope exacto de un
// número (2^53). Medido en Firefox: armar y buscar ~27 000 cadenas por actualización era de lo
// más caro de la siembra. Fuera de la región la clave puede repetirse, pero ahí no hay árboles 3D.
const clavePunto = (p) => p._claveNum
    ?? (p._claveNum = Math.round((p.lng + 92) * 1e6) * 8_388_608 + Math.round((p.lat - 18) * 1e6));
// Bandas que ya no se animan al nacer ni al morir (ver `actualizarArboles`).
const esLejano = (p) => {
    const n = nivelDe(p);
    return n === 'L' || n === 'P';
};


// ── Aplastado del área que se está marcando ─────────────────────────────────
//
// Los árboles bajo la parcela se aplastan hasta desaparecer (una parcela
// desmontada no tiene copas; en su lugar van los surcos, utils/cultivosCapa3d.js),
// y los que el borde solo roza, a medias. Se calcula en el vertex shader con el
// polígono en uniformes (APLASTADO_GLSL, utils/arbolesImpostores.js), así que
// sigue al trazo en el mismo cuadro mientras se arrastra. Esta es la duración
// de la rampa al encender o apagar el aplastado.
const DURACION_APLASTAR = 340; // ms

// ── Achatado por INCLINACIÓN de cámara (vista de pájaro) ────────────────
//
// Segundo motor del MISMO par de factores de arriba, no un sistema paralelo:
// en picado el árbol se acuesta hacia el suelo, igual que ya hacen los
// edificios de Ciudad 3D (MapView.jsx::alInclinar) y la infraestructura
// (puentesCapa3d.js::ajustarVolumen). Las tres usan las mismas rampas de
// PITCH_SIN_VOLUMEN a PITCH_VOLUMEN_PLENO, así que la escena entera se
// acuesta como una sola cosa y no como tres capas que animan por su cuenta.
//
// `alInclinar` en MapView.jsx llevaba tiempo llamando a
// `ajustarDetallePorInclinacion?.()` con `?.` — el método no existía y la
// llamada no hacía nada. El comentario de allí ya lo decía: "se quedó
// huérfano". Esto es lo que faltaba al otro lado.
//
// A 0.22 y no a APLASTADO_ALTO (0.04): aquel es "algo se posó encima de la
// parcela" y debe quedar a ras; este es "estás mirando desde arriba", donde
// la copa todavía tiene que leerse como copa. Mismo valor que ACHATADO_MIN de
// puentesCapa3d.js, por lo mismo.
const ACHATADO_PITCH_MIN = 0.22;

// Y en picado la sombra pierde sentido: no hay volumen que la proyecte y se
// lee como una mancha suelta. Se desvanece hasta esta fracción de su opacidad.
const SOMBRA_PITCH_MIN = 0.15;

// Opacidad base de la sombra, con nombre para poder escalarla por el achatado
// de arriba sin perder el valor original en cada cuadro.
const OPACIDAD_SOMBRA = 0.39;

// Pasos en los que se cuantiza el factor de inclinación. NO es cosmético:
// `alInclinar` está colgado de `move`, así que sin cuantizar, arrastrar el
// pitch cambiaría el destino en CADA cuadro y cada cambio reconstruye las
// instancias (8-17 ms medidos con el bosque lleno). Con 16 pasos sobre la
// rampa de 20 grados, un arrastre completo cuesta 16 reconstrucciones en vez
// de una por cuadro, y 1.25 grados de pitch no se distinguen a ojo. Un paneo
// sin cambio de pitch no cuesta ninguna.
const PASOS_PITCH = 16;

// Entrada más lenta que la salida, misma asimetría y misma curva cúbica que
// usan edificios e infraestructura.
const DURACION_PITCH_ENTRA = 550;
const DURACION_PITCH_SALE = 300;


export class CapaArboles3D {
    /**
     * `sinAnimacion`: los árboles aparecen y se van DE UNA, sin los 450 ms
     * de nacer ni de morir. Lo pide la fábrica de miniaturas: la captura
     * espera a que no quede nada animándose (`creciendoOMuriendo`), y en una
     * foto fija la animación no aporta nada — solo suma, por cada tanda de
     * chunks que llega, otros 450 ms de espera antes de poder capturar.
     * Reportado: "la miniatura se tarda demasiado en cargar".
     */
    constructor({ sinAnimacion = false } = {}) {
        this.sinAnimacion = sinAnimacion;
        this.id = 'arboles-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._ultimosPuntos = [];
        // Claves de la última tanda ESCRITA (para detectar cuáles son
        // nuevas en la siguiente) y el reloj de nacimiento de las que aún
        // están creciendo — ver DURACION_CRECER arriba.
        this._clavesAnteriores = new Set();
        this._nacidos = new Map();
        // Últimos puntos VIVOS completos (no solo sus claves) — hace falta
        // el punto entero (suelo/radio/alto/densidad), no solo la clave,
        // para poder seguir dibujando un árbol que ya no está en la tanda
        // nueva mientras se encoge. `_muriendo`: clave → {t0, punto}.
        this._puntosAnteriores = [];
        this._muriendo = new Map();
        // Aplastado: el anillo activo, cuándo empezó la transición y hacia
        // dónde va. El caché evita repetir la prueba de punto en polígono en
        // cada cuadro: los árboles no se mueven, así que su respuesta solo
        // cambia cuando cambia el anillo.
        this._anilloAplastar = null;
        this._tAplastar = 0;
        this._aplastando = false;
        // Achatado por inclinación de cámara: 1 = volumen pleno, 0 = picado.
        // Arranca en 1 y no en el pitch real porque la capa se construye
        // antes de que `alInclinar` corra por primera vez; el primer `move`
        // lo pone en su sitio sin animación visible.
        this._volumenPitch = 1;
        this._volumenPitchDestino = 1;
        this._pitchAnim = 0;
        this._firmaAplastar = null;
        this._creciendoId = null;
        // Cuántas veces se ha perdido el contexto WebGL en esta sesión. Lo
        // lee el pulso de diagnóstico (utils/perfLog.js). Sin este número no
        // hay forma de saber si la espiral de pérdida/fuga se cortó de
        // verdad o solo se hizo más lenta: el síntoma que ve el usuario
        // (animación de entrada de la nada, todo más lento con el uso) es
        // idéntico en los dos casos.
        this._contextosPerdidos = 0;
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);

        // MapLibre re-crea SUS recursos al recuperar el contexto, pero una
        // capa custom es responsabilidad de quien la escribe (lo dice el
        // contrato de CustomLayerInterface). Sin esto, tras un
        // "WebGL context was lost" (pasó en pruebas reales) la capa se queda
        // apuntando a un contexto muerto: no truena, pero no vuelve a dibujar.
        const canvas = map.getCanvas();
        this._onLost = (e) => {
            e.preventDefault();
            this._contextosPerdidos++;
            // Los objetos de GPU murieron con el contexto. Pedirle al renderer
            // que los borre DESPUÉS, sobre el contexto restaurado, da un
            // `INVALID_OPERATION: delete: object does not belong to this
            // context` por cada búfer — 40 avisos por restauración, medidos en
            // la prueba en navegador real. Se marcan como perdidos y la
            // liberación se salta el `dispose` de GPU.
            this._gpuPerdida = true;
        };
        this._onRestored = () => {
            this._construir(this._gl);
            this._gpuPerdida = false;
            this.actualizarArboles(this._ultimosPuntos);
        };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
    }

    /** Tema industrial (utils/temaIndustrial.js): árboles en monocromo de
     *  `bajo` a `alto` (colores CSS), o su color si `activo` es false. Se
     *  guarda aunque la escena aún no exista y se aplica al construirla. */
    fijarIndustrial(activo, bajo, alto) {
        this._industrial = { activo: Boolean(activo), bajo, alto };
        const u = this._uniformesVida;
        if (!u) return;
        u.uIndustrial.value = activo ? 1 : 0;
        if (bajo) u.uTonoBajo.value.setStyle(bajo);
        if (alto) u.uTonoAlto.value.setStyle(alto);
        this.map?.triggerRepaint();
    }

    onRemove() {
        this._quitarEstilo?.();
        cancelAnimationFrame(this._creciendoId);
        // El lerp del achatado por inclinación tiene su propio identificador
        // (arranca desde `move`, no desde el bucle de crecimiento): sin
        // cancelarlo aquí seguiría reconstruyendo instancias de una capa ya
        // desmontada durante el medio segundo de la animación.
        cancelAnimationFrame(this._pitchAnim);
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this._liberarGPU();
    }

    /**
     * Suelta TODO lo que vive en la tarjeta gráfica.
     *
     * Existe como método aparte porque hacen falta dos llamantes: `onRemove`
     * (desmontar la capa) y `_construir` (rehacerla tras perder el contexto
     * WebGL). Antes solo lo hacía `onRemove`, así que cada restauración de
     * contexto creaba geometrías, materiales, texturas y un renderer nuevos
     * SIN soltar los anteriores.
     *
     * Eso era una espiral: se pierde el contexto → se fuga un juego completo
     * de recursos → más presión de memoria de GPU → se vuelve a perder el
     * contexto antes → se fuga otro juego. Con el log del usuario mostrando
     * `WebGL context was lost` siete veces en una sesión, son siete juegos
     * completos fugados. Es la causa medible de "conforme más navego más
     * lento se pone".
     */
    _liberarGPU() {
        // `geometry.dispose()` NO libera los búferes de instancias: el
        // `instanceMatrix` (y el `instanceColor`) viven en la malla, no en la
        // geometría, y es `InstancedMesh.dispose()` quien emite el evento que
        // el renderer escucha para soltarlos (ver node_modules/three/src/
        // objects/InstancedMesh.js). Son 2700 instancias × 64 bytes por malla,
        // 25 mallas entre las cuatro bandas más tronco y sombra.
        //
        // Dicho sin inflarlo: el único camino que llega aquí con recursos
        // vivos es la restauración de contexto WebGL, y ahí el contexto
        // perdido ya se llevó su memoria de GPU por delante. Esto es higiene
        // —y lo correcto según la API—, no el agujero de memoria que se
        // estaba buscando.
        // Con el contexto perdido no hay nada en la GPU que soltar: basta con
        // soltar las referencias y dejar que el recolector haga el resto.
        const soltar = this._gpuPerdida
            ? () => {}
            : (m) => { m.geometry.dispose(); m.dispose(); };
        for (const pieza of this._piezas ?? []) {
            soltar(pieza.follaje);
            if (pieza.ramas) soltar(pieza.ramas);
        }
        this._piezas = null;
        this._modelos = null;
        if (this._sombra) soltar(this._sombra);
        this._impostor = null;
        if (!this._gpuPerdida) {
            this._impostorGeo?.dispose();
            this._impostorMat?.dispose();
            this._atlas?.dispose();
            this._material?.dispose();
            this._materialRamas?.dispose();
            this._sombraMat?.dispose();
            // El renderer es el recurso más caro de los que se recreaban:
            // lleva su propia caché de programas compilados y su propio
            // estado de GL.
            soltarRenderer(this.renderer, this);
        }
    }

    // Todo lo que depende del contexto WebGL, aparte para poder repetirlo
    // tal cual cuando el contexto se recupera (ver onAdd).
    //
    // ── Solo GPU: la IDENTIDAD de los árboles NO se toca aquí ────────────
    //
    // Antes este método empezaba borrando `_clavesAnteriores`, `_nacidos`,
    // `_puntosAnteriores` y `_muriendo`. Parecía inocente ("empezar de
    // cero"), pero `_onRestored` llama a esto y JUSTO DESPUÉS a
    // `actualizarArboles(this._ultimosPuntos)` — los MISMOS puntos. Con
    // `_clavesAnteriores` vacío, la comprobación de "¿es nuevo?" daba `true`
    // para CADA árbol del bosque, así que todos entraban en `_nacidos` y se
    // disparaba la animación de entrada completa. Sin que el usuario tocara
    // la cámara. Eso es exactamente lo reportado: "de la nada se dispara
    // animación de entrada y salida cuando en teoría no debería moverse".
    //
    // Perder el contexto NO es que los árboles hayan nacido de nuevo: es que
    // se perdió su representación en la tarjeta. Su identidad es
    // contabilidad de CPU y sobrevive intacta — ya se inicializa en el
    // constructor, que es el único sitio donde tiene sentido hacerlo.
    _construir(gl) {
        // Soltar el juego anterior antes de crear el nuevo. En el primer
        // `onAdd` no hay nada que soltar y los `?.` lo dejan pasar.
        this._liberarGPU();
        // Las instancias acaban de irse con los recursos de GPU, así que la
        // firma de "esto ya está dibujado" deja de ser cierta: sin borrarla,
        // el atajo de `actualizarArboles` se saltaría la reconstrucción tras
        // una pérdida de contexto y la capa se quedaría vacía. Es estado de
        // GPU, no de identidad — por eso va aquí y no en el constructor.
        this._firmaPuntos = null;
        this._lugares = null;


        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();

        // Luz direccional dominante desde el NO, igual criterio que el
        // hillshade del terreno ('hillshade-illumination-anchor': 'map', ver
        // MapView.jsx): si los árboles se iluminaran desde otro lado que el
        // suelo, el ojo lo nota enseguida. El relleno opuesto evita que la
        // cara en sombra se vaya a negro y se pierdan los lóbulos.
        // Ambiente BAJO a propósito. Estaba en 0.68, que es luz plana: ilumina
        // todas las caras por igual sin importar su orientación, así que las
        // copas salían de un verde uniforme y no se distinguían del suelo
        // (reportado). Con 0.32 y la clave más fuerte, cada lóbulo tiene cara
        // al sol y cara en sombra, que es de donde sale el volumen. El brillo
        // total apenas cambia: lo que cambia es el REPARTO.
        // SIMDES (client): la luz ÚNICA de todo lo 3D (mapa/estilo3d.js): cielo y suelo suaves y un
        // sol desde el noroeste. La de antes llevaba la clave por DEBAJO (y = −0.55) y las copas
        // salían oscuras por arriba.
        // Guardadas: el atlas de impostores se fotografía con ESTAS luces.
        this._luces = lucesDeEscena();
        for (const luz of this._luces) this.scene.add(luz);

        // SIN flatShading a propósito, aunque el look buscado sea facetado:
        // la geometría no tiene índices, así que computeVertexNormals() ya
        // le da a los 3 vértices de cada cara la MISMA normal (la de la
        // cara) — el resultado es idéntico al facetado, pero usando el
        // atributo de normales en vez de derivadas de pantalla.
        //
        // Importa porque `flatShading: true` calcula la normal con dFdx/dFdy
        // en el fragment shader, y una cara vista casi de canto tiene
        // derivadas ~0: la normal sale degenerada y el triángulo se pinta
        // NEGRO (bug real, se vio como parches negros sobre las copas).
        //
        // Opaco, SIN fundido de opacidad: la aparición de un árbol nuevo se
        // anima por ESCALA (ver DURACION_CRECER arriba), no por transparencia
        // del material — no hace falta `transparent`/animar `opacity` aquí.
        const material = new THREE.MeshLambertMaterial({ vertexColors: true });
        this._material = material;
        // Reloj y achatado COMPARTIDOS por todos los materiales del bosque:
        // `render` los actualiza una vez por cuadro.
        this._uniformesVida ??= {
            uReloj: { value: 0 },
            uAchatado: { value: 1 },
            uAnillo: { value: Array.from({ length: MAX_ANILLO }, () => new THREE.Vector2()) },
            uNAnillo: { value: 0 },
            uCajaAnillo: { value: new THREE.Vector4() },
            uAplastar: { value: 0 },
            // Claro del equipo: xy = centro, z = radio. Todo en las unidades
            // locales de la capa, que SON metros (`_escala` sale de
            // `meterInMercatorCoordinateUnits`). z = 0 lo apaga, que es el
            // caso de siempre: sin riego calculado no hay equipo que
            // despejar. Ver APLASTADO_GLSL en arbolesImpostores.js.
            uDisco: { value: new THREE.Vector3(0, 0, 0) },
            uTubo: { value: Array.from({ length: MAX_TUBO }, () => new THREE.Vector2()) },
            uNTubo: { value: 0 },
            uPlanos: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
            uRecorte: { value: 0 },
            // Ojo en coordenadas locales (lo calcula `render`) y radio del
            // desvanecido cercano (ver `desvanecerCercanos`).
            uOjo: { value: new THREE.Vector3(0, 1e6, 0) },
            uFoco: { value: new THREE.Vector3() },
            uDesvanecer: { value: 0 },
            // Tema industrial (utils/temaIndustrial.js): los árboles en
            // monocromo, de `uTonoBajo` (sombra) a `uTonoAlto` (luz). 0 = color.
            uIndustrial: { value: 0 },
            uTonoBajo: { value: new THREE.Color('#2a2c30') },
            uTonoAlto: { value: new THREE.Color('#b9bbbf') },
        };
        if (this._industrial) this.fijarIndustrial(this._industrial.activo, this._industrial.bajo, this._industrial.alto);
        this._firmaAnilloLocal = null; // escena nueva: reponer el anillo
        this._t0Reloj ??= performance.now();
        inyectarVida(material, this._uniformesVida, true);
        // Las RAMAS con su propio material, igual en todo. Compartían el del
        // follaje, pero el follaje lleva color por instancia y las ramas no:
        // para three son dos programas distintos del mismo material, y al
        // alternar follaje/ramas en cada dibujo recalculaba sus parámetros
        // cada vez (medido a pie: `getParameters` 132 ms en 6 s, en todas las
        // vistas, no solo a pie).
        const materialRamas = new THREE.MeshLambertMaterial({ vertexColors: true });
        inyectarVida(materialRamas, this._uniformesVida, true);
        // Relleno de cielo para la MADERA: a contraluz (sol bajo detrás de los árboles) la cara que
        // se ve quedaba casi negra y el tronco no se leía (reportado). Piso de brillo proporcional a
        // su propio color (conserva el rojizo del chaká, el gris del ramón…), antes del tema.
        const compilarVida = materialRamas.onBeforeCompile;
        materialRamas.onBeforeCompile = (sh, r) => {
            compilarVida(sh, r);
            sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
                'outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.55);\n#include <opaque_fragment>');
        };
        materialRamas.customProgramCacheKey = () => 'vida-aplastado-true-madera-estilo3d';
        this._materialRamas = materialRamas;

        // ── El catálogo de modelos: nivel × especie × variante ─────────────
        //
        // Cada pieza son dos InstancedMesh que comparten índice de instancia:
        // el follaje y las ramas (con el fuste). Van separadas y no en una
        // sola geometría porque el tinte por instancia (variación, densidad,
        // temporada) es del FOLLAJE: aplicado a una malla única teñiría
        // también la corteza.
        //
        // Construir las 40 geometrías cuesta ~75 ms (medido en
        // modelos_arboles.check.mjs), una vez por montaje o por pérdida de
        // contexto.
        this._modelos = {};
        this._piezas = [];
        for (const nivel of NIVELES_GEOMETRIA) {
            this._modelos[nivel] = [];
            for (let e = 0; e < PERFILES.length; e++) {
                const variantes = [];
                const reserva = reservaPieza(nivel, e);
                for (let v = 0; v < VARIANTES_POR_NIVEL[nivel]; v++) {
                    const { follaje, ramas } = construirModelo(e, nivel, v);
                    // Volúmenes redondeados (mapa/estilo3d.js): la copa sin el facetado duro.
                    suavizarNormales(follaje, 0.6);
                    follaje.setAttribute('aVida', atributoVida(reserva));
                    const mFollaje = new THREE.InstancedMesh(follaje, material, reserva);
                    // Creado de antemano: el bucle escribe el color directo en
                    // el búfer, sin `setColorAt` (que lo crearía perezoso).
                    mFollaje.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(reserva * 3), 3);
                    mFollaje.count = 0;
                    mFollaje.frustumCulled = false; // ver comentario de cabecera
                    this.scene.add(mFollaje);
                    let mRamas = null;
                    if (ramas) {
                        ramas.setAttribute('aVida', atributoVida(reserva));
                        mRamas = new THREE.InstancedMesh(ramas, materialRamas, reserva);
                        mRamas.count = 0;
                        mRamas.frustumCulled = false;
                        this.scene.add(mRamas);
                    }
                    const pieza = { nivel, especie: e, variante: v, follaje: mFollaje, ramas: mRamas, n: 0 };
                    variantes.push(pieza);
                    this._piezas.push(pieza);
                }
                this._modelos[nivel].push(variantes);
            }
        }

        // Sombras en el suelo. Material propio y BASIC (sin iluminar): una
        // sombra no recibe luz, y con Lambert se aclaraba por el lado del sol,
        // que es justo lo contrario de lo que hace una sombra.
        //
        // `depthWrite: false` + `renderOrder: -1`: se dibuja antes que copas y
        // troncos y no escribe profundidad, así nunca recorta al árbol que
        // tiene encima ni a la sombra vecina con la que se solapa.
        //
        // Esta sí es `transparent` con opacidad fija — no anima, es
        // simplemente cómo se ve una sombra suave siempre.
        //
        // ── La opacidad, y por qué es más alta que antes ────────────────
        //
        // El disco ya no es plano: se desvanece hacia el borde para que dos
        // sombras vecinas se fundan sin costura (ver `geometriaSombra` en
        // arbolesCopa.js). Eso quita tinta — medido sobre el área, el disco
        // suave oscurece un 62 % de lo que oscurecía el plano.
        //
        // Así que 0.39, que multiplicado por ese 62 % deja la misma tinta
        // media que el 0.24 plano de antes. No es subir la sombra: es
        // compensar lo que se fue en el difuminado.
        //
        // `vertexColors` es lo que lee el alfa de la geometría; sin esto el
        // borde se pintaría a plena opacidad y volveríamos al disco duro.
        // En la lista OPACA con mezcla propia: three dibuja lo `transparent` DESPUÉS de todo lo
        // opaco (el `renderOrder: -1` no lo adelanta), así que la sombra se pintaba encima del pie
        // de cada tronco como un calcetín oscuro (reportado). Con `CustomBlending` mezcla igual
        // (alfa normal) pero va antes que troncos y copas, que la tapan donde están delante.
        this._sombraMat = new THREE.MeshBasicMaterial({
            color: 0x1a2413,
            vertexColors: true,
            transparent: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.SrcAlphaFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            // El ALFA aparte, como los impostores: sin esto three usa SrcAlpha/OneMinusSrcAlpha
            // también en el alfa y cada sombra BAJABA el alfa del lienzo (0.3 → 0.79): donde se
            // juntaban muchas, el mapa quedaba casi transparente y se veía el fondo de la página
            // (el «corte» claro u olivo al mover, medido en GPU real: 92 de 94 cuadros; sin la
            // sombra, 0). Con One / OneMinusSrcAlpha el alfa solo sube.
            blendSrcAlpha: THREE.OneFactor,
            blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
            opacity: OPACIDAD_SOMBRA,
            depthWrite: false,
        });
        inyectarVida(this._sombraMat, this._uniformesVida, false);
        const geoSombra = geometriaSombra();
        geoSombra.setAttribute('aVida', atributoVida(RESERVA_SOMBRA));
        this._sombra = new THREE.InstancedMesh(geoSombra, this._sombraMat, RESERVA_SOMBRA);
        this._sombra.count = 0;
        this._sombra.frustumCulled = false;
        this._sombra.renderOrder = -1;
        this.scene.add(this._sombra);

        // Impostores: una sola malla instanciada para las tres bandas lejanas.
        // El atlas se hornea en el primer `render` (ver `_hornearSiFalta`):
        // ahí MapLibre ya espera que la capa toque el estado de GL.
        this._impostorGeo = geometriaImpostor(RESERVA_IMPOSTOR);
        this._impostorMat = materialImpostor(PERFILES.length * VARIANTES_ATLAS);
        this._impostorMat.uniforms.uReloj = this._uniformesVida.uReloj;
        this._impostorMat.uniforms.uVariantes.value = VARIANTES_ATLAS;
        for (const u of ['uIndustrial', 'uTonoBajo', 'uTonoAlto']) this._impostorMat.uniforms[u] = this._uniformesVida[u];
        this._impostorMat.uniforms.uAchatado = this._uniformesVida.uAchatado;
        for (const nombre of ['uAnillo', 'uNAnillo', 'uCajaAnillo', 'uAplastar', 'uDisco', 'uTubo', 'uNTubo']) {
            this._impostorMat.uniforms[nombre] = this._uniformesVida[nombre];
        }
        // Las MISMAS luces de la escena para la luz de lejos de los impostores (LUZ_LEJOS_GLSL en
        // arbolesImpostores.js). Constantes: se fijan aquí una vez, nada por cuadro.
        const um = this._impostorMat.uniforms;
        um.uLuzDir.value[0].copy(LUZ_SIMPLE.dir);
        um.uLuzDir.value[1].copy(LUZ_SIMPLE.dir);
        um.uLuzInt.value.set(LUZ_SIMPLE.fuerza, 0);
        um.uLuzAmb.value = LUZ_SIMPLE.ambiente;
        um.uColorSombra.value.copy(this._sombraMat.color);
        this._impostor = new THREE.Mesh(this._impostorGeo, this._impostorMat);
        this._impostor.frustumCulled = false;
        // Después de las copas de cerca (que no descartan): sus píxeles tapados se rechazan por
        // profundidad ANTES del shader, que con `discard` es lo más caro en las GPU de teléfono.
        this._impostor.renderOrder = 1;
        this.scene.add(this._impostor);
        this._atlas = null;

        this.renderer = rendererDe(this.map, gl, this); // uno por mapa, compartido (mapa/rendererCompartido.js)
    }

    /** Fotografía los modelos de detalle en el atlas, una vez por contexto.
     *  Guarda y restaura el framebuffer y el viewport de MapLibre: con terreno
     *  activo la capa puede estar dibujando sobre un framebuffer que no es el
     *  del lienzo, y el render target lo desengancharía. */
    _hornearSiFalta(gl) {
        if (this._atlas || !this._modelos?.D) return;
        const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        const vp = gl.getParameter(gl.VIEWPORT);
        const t0 = performance.now();
        const modelos = this._modelos.D.map((variantes) => variantes.map((p) => ({
            follaje: p.follaje.geometry, ramas: p.ramas?.geometry ?? null,
        })));
        this.renderer.resetState();
        // La foto del atlas, siempre con el árbol entero: sin achatar y sin el
        // atributo de vida (un dibujo NO instanciado leería el de la instancia
        // 0, que puede estar a medio crecer). Sin atributo vale (0, 0): quieto.
        const achatado = this._uniformesVida.uAchatado.value;
        this._uniformesVida.uAchatado.value = 1;
        const aplastar = this._uniformesVida.uAplastar.value;
        this._uniformesVida.uAplastar.value = 0;
        // Y a COLOR: el monocromo industrial lo pone el shader del impostor al
        // dibujar. Horneado con el tema puesto, el atlas se quedaba gris para
        // siempre y, al quitar el tema, los árboles lejanos seguían grises
        // en Topográfico y Ciudad 3D (reportado).
        const industrial = this._uniformesVida.uIndustrial.value;
        this._uniformesVida.uIndustrial.value = 0;
        // Sin borde de luz: depende del ojo y lo pone el impostor al dibujar (ver arbolesImpostores.js).
        const rim = U.uRim.value.w;
        U.uRim.value.w = 0;
        // Ni la bruma por distancia (mapa/bruma.js): la foto es del árbol solo, no del que está lejos del ojo del mapa.
        const bruma = BRUMA.uBruma.value.clone();
        BRUMA.uBruma.value.set(1e9, 2e9);
        const vidas = [];
        for (const m of modelos.flat()) {
            for (const g of [m.follaje, m.ramas]) {
                if (!g?.getAttribute('aVida')) continue;
                vidas.push([g, g.getAttribute('aVida')]);
                g.deleteAttribute('aVida');
            }
        }
        this._atlas = hornearAtlas(this.renderer, this._material, this._luces, modelos, VARIANTES_ATLAS);
        for (const [g, a] of vidas) g.setAttribute('aVida', a);
        this._uniformesVida.uAchatado.value = achatado;
        this._uniformesVida.uAplastar.value = aplastar;
        this._uniformesVida.uIndustrial.value = industrial;
        U.uRim.value.w = rim;
        BRUMA.uBruma.value.copy(bruma);
        this._impostorMat.uniforms.uAtlas.value = this._atlas.texture;
        this.renderer.resetState();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.viewport(vp[0], vp[1], vp[2], vp[3]);
        this._msHorneado = performance.now() - t0; // lo lee el arnés (y el aviso de la primera vez)
        perf(`[perf][impostores] atlas horneado en ${this._msHorneado.toFixed(1)}ms`);
    }

    /**
     * puntos: [{ lng, lat, suelo, radio, alto }]
     *   suelo = metros s.n.m. del terreno YA exagerado (debe coincidir con lo
     *           que MapLibre dibuja, o el árbol flota o se entierra —
     *           ver utils/arbolesDatos.js).
     *   radio = radio de la copa en metros; alto = altura total del árbol.
     */
    /**
     * Aplasta los árboles que caen dentro de `anillo`; con `null`, los levanta.
     *
     * Es la respuesta al problema de que la vegetación tapa lo que se está
     * marcando: los árboles ESTORBAN al dimensionar y el relleno de los
     * mecates no se ve por debajo. Apagarlos del todo sería lo fácil, pero
     * deja un agujero pelado justo donde hay que entender el terreno; y bajar
     * su opacidad no ayuda, porque el problema es que se interponen en el
     * espacio, no que sean opacos.
     *
     * Se APLASTAN, que es lo que pasa de verdad cuando algo se posa sobre
     * vegetación. Cuesta prácticamente nada: la capa ya anima la escala de
     * cada instancia (los árboles nacen creciendo y mueren encogiéndose), así
     * que esto solo añade un factor más a esa misma multiplicación. Sin
     * shaders y sin una pasada de render extra.
     */
    /** ¿Queda algún árbol naciendo, muriendo o aplastándose? MapView espera a
     *  que esto sea falso antes de avisar "vegetación lista" (lo usa la fábrica
     *  de miniaturas para capturar). No existía: la espera de MapView llamaba
     *  `capa.creciendoOMuriendo?.()`, que daba `undefined`, y la miniatura se
     *  capturaba con los árboles aún creciendo o de pie encima de la malla. */
    creciendoOMuriendo() {
        return this._nacidos.size > 0 || this._muriendo.size > 0 || this._animandoAplastado();
    }

    _animandoAplastado() {
        return performance.now() - this._tAplastar < DURACION_APLASTAR;
    }

    /**
     * Anillo bajo el que se aplastan los árboles, o null para levantarlos.
     * Todo en la GPU (APLASTADO_GLSL en arbolesImpostores.js): aquí solo se
     * guarda el polígono y el reloj del encendido/apagado. Arrastrar el
     * polígono no reconstruye instancias: `render` sube el anillo nuevo en el
     * mismo cuadro y cada árbol se aplasta según le pase el borde por encima.
     */
    aplastarDentroDe(anillo, claroEquipo = null, tubos = null) {
        const nuevo = Array.isArray(anillo) && anillo.length >= 3 ? anillo : null;
        // Tubería: lista de líneas [[lng, lat], …]; van con la parcela (sin parcela no hay tubería).
        this._tubos = nuevo && Array.isArray(tubos) ? tubos.filter((l) => l?.length > 1) : null;
        // ── El claro del EQUIPO, además del anillo de la parcela ────────
        //
        // `{centro: [lng, lat], radioM}`, o null. Es una región MÁS, no un
        // sustituto: la parcela y la instalación se despejan a la vez y con
        // la misma rampa.
        //
        // Hacía falta porque el equipo casi siempre cae FUERA del contorno
        // de la parcela —se planta en el hueco de al lado del pozo— y ahí
        // el bosque seguía de pie encima de los paneles. Ver
        // APLASTADO_GLSL para por qué un disco y no un segundo polígono.
        const claro = claroEquipo?.centro && claroEquipo.radioM > 0 ? claroEquipo : null;
        const firma = [
            nuevo ? nuevo.map((v) => `${v[0]},${v[1]}`).join(';') : '',
            claro ? `d${claro.centro[0]},${claro.centro[1]},${claro.radioM}` : '',
            this._tubos ? `t${this._tubos.map((l) => l.map((q) => q.join(',')).join(';')).join('/')}` : '',
        ].join('|');
        if (firma === this._firmaAplastar) return;
        this._firmaAplastar = firma;
        // El anillo viejo se conserva al apagar: los árboles se levantan
        // desde donde estaban aplastados, no desde ningún sitio.
        if (nuevo) this._anilloAplastar = nuevo;
        if (claro) this._claroEquipo = claro;
        // El reloj solo se reinicia al cambiar de ESTADO (encender/apagar),
        // nunca por mover el polígono: con el reloj reiniciado en cada
        // `pointermove` la rampa no llegaba a asentarse ("el árbol rebota").
        const aplastandoAhora = !!(nuevo || claro);
        if (aplastandoAhora !== this._aplastando) {
            // Desde donde vaya la rampa ahora, no desde el extremo.
            this._aplastarDesde = this._uniformesVida?.uAplastar.value ?? (aplastandoAhora ? 0 : 1);
            this._tAplastar = performance.now();
        }
        this._aplastando = aplastandoAhora;
        this._firmaAnilloLocal = null;
        this.map?.triggerRepaint();
    }

    /** Sube el anillo (en metros del origen local de la capa) y la rampa. */
    _actualizarAplastado() {
        const u = this._uniformesVida;
        const f = Math.min(1, (performance.now() - this._tAplastar) / DURACION_APLASTAR);
        const e = 1 - (1 - f) ** 3;
        const hasta = this._aplastando ? 1 : 0;
        u.uAplastar.value = (this._aplastarDesde ?? hasta) + (hasta - (this._aplastarDesde ?? hasta)) * e;
        if (f < 1) this.map?.triggerRepaint();
        const apagarTodo = () => { u.uNAnillo.value = 0; u.uNTubo.value = 0; u.uDisco.value.set(0, 0, 0); };
        if (!this._aplastando && f >= 1) {
            apagarTodo();
            this._anilloAplastar = null;
            this._claroEquipo = null;
            this._firmaAnilloLocal = null;
            return;
        }
        const anillo = this._anilloAplastar;
        // Con claro de equipo y sin anillo (o al revés) hay que seguir: cada
        // región se sube por su cuenta más abajo.
        if ((!anillo && !this._claroEquipo) || !this._origen) { apagarTodo(); return; }
        const clave = `${this._firmaAplastar}|${this._origen.x},${this._origen.y}`;
        if (clave === this._firmaAnilloLocal) return;
        this._firmaAnilloLocal = clave;
        // El disco, en las MISMAS unidades locales que el anillo — y esas
        // unidades son metros, así que el radio va tal cual.
        const claro = this._claroEquipo;
        if (claro) {
            const mc = MercatorCoordinate.fromLngLat(
                { lng: claro.centro[0], lat: claro.centro[1] }, 0);
            u.uDisco.value.set(
                (mc.x - this._origen.x) / this._escala,
                (mc.y - this._origen.y) / this._escala,
                claro.radioM,
            );
        } else {
            u.uDisco.value.set(0, 0, 0);
        }
        // Los tramos de tubería, como pares de puntos locales (a lo más MAX_TUBO / 2 tramos).
        let nt = 0;
        for (const l of this._tubos ?? []) {
            for (let i = 1; i < l.length && nt + 1 < MAX_TUBO; i++) {
                for (const q of [l[i - 1], l[i]]) {
                    const mc = MercatorCoordinate.fromLngLat({ lng: q[0], lat: q[1] }, 0);
                    u.uTubo.value[nt++].set((mc.x - this._origen.x) / this._escala, (mc.y - this._origen.y) / this._escala);
                }
            }
        }
        u.uNTubo.value = nt;
        if (!anillo) { u.uNAnillo.value = 0; return; }
        // Más vértices que el tope: se toma uno de cada `paso` (una parcela
        // de más de 128 esquinas es un trazo a mano muy fino; el error es de
        // centímetros sobre el borde).
        const paso = Math.ceil(anillo.length / MAX_ANILLO);
        let n = 0;
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (let i = 0; i < anillo.length && n < MAX_ANILLO; i += paso) {
            const mc = MercatorCoordinate.fromLngLat({ lng: anillo[i][0], lat: anillo[i][1] }, 0);
            const x = (mc.x - this._origen.x) / this._escala;
            const z = (mc.y - this._origen.y) / this._escala;
            u.uAnillo.value[n++].set(x, z);
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        }
        u.uNAnillo.value = n;
        u.uCajaAnillo.value.set(x0, z0, x1, z1);
    }

    /**
     * Cuáles de esos puntos del suelo quedan TAPADOS por una copa, desde
     * donde está la cámara ahora mismo.
     *
     * Existe porque MapLibre dibuja las capas `symbol` sin prueba de
     * profundidad: la bomba y los aspersores no pueden quedar detrás de un
     * árbol por muy detrás que estén, y eso cambia de aspecto con cada giro
     * de cámara ("según el contexto", reportado). Ver utils/oclusionArboles.js
     * para el porqué completo; aquí solo se pone el dato que hace falta —los
     * árboles y el ojo— que solo esta capa tiene.
     *
     * @param {Array<[number, number]>} lngLats
     * @returns {boolean[]|null} uno por punto, o `null` si TODAVÍA no se puede
     *   decidir (sin árboles, o antes del primer cuadro: el ojo aún no
     *   existe). `null` y no "ninguno tapado" a propósito — quien llama
     *   memoriza por posición de cámara, y confundir "no lo sé" con "no hay
     *   nada tapado" le dejaría esa respuesta guardada para siempre.
     */
    tapados(lngLats) {
        const puntos = this._ultimosPuntos;
        if (!puntos?.length || !this._origen || !this._impostorMat) return null;
        const ojoV = this._impostorMat.uniforms.uOjo.value;
        // Antes del primer `render()` el ojo sigue en su valor de fábrica
        // (0, 1e6, 0): con eso no se puede decidir nada.
        if (!(ojoV.y < 1e5)) return null;
        const o = this._origen, esc = this._escala;
        const aLocal = (p) => {
            const mc = MercatorCoordinate.fromLngLat({ lng: p.lng, lat: p.lat }, 0);
            return [(mc.x - o.x) / esc, (mc.y - o.y) / esc];
        };
        // Las copas se rehacen solo cuando cambian los árboles: entre
        // cuadros lo único que se mueve es la cámara.
        if (this._copasFirma !== puntos) {
            this._copasFirma = puntos;
            this._copas = copasDePuntos(puntos, aLocal);
        }
        const suelo = lngLats.map(([lng, lat]) => {
            const [x, z] = aLocal({ lng, lat });
            return { x, y: 0, z };
        });
        return tapadosPorCopas({ x: ojoV.x, y: ojoV.y, z: ojoV.z }, suelo, this._copas);
    }

    actualizarArboles(puntos, cambios = null) {
        // `cambios` = { nuevos, salen } (o un arreglo: solo nuevos, compatibilidad).
        const nuevos = Array.isArray(cambios) ? cambios : cambios?.nuevos ?? null;
        const salen = Array.isArray(cambios) ? [] : cambios?.salen ?? [];
        const tAct0 = performance.now();
        this._ultimosPuntos = puntos;
        if (!this._modelos) return;
        // SIMDES (client, fase 2): solo se AGREGAN `nuevos` (una tanda del sembrador): O(tanda), no
        // O(todos). Medido: el sembrador mandaba la lista entera en cada tanda (~216 pasadas de ~9 300
        // árboles en un recorrido).
        if (nuevos && this._lugares && puntos.length) {
            const ahora = performance.now();
            // Con la cámara QUIETA, lo que entra o sale FUERA de la vista (el margen del reparto) no
            // se anima ni pide cuadros: nadie lo ve crecer. Medido: tras soltar, cada tanda traía
            // ~20 nacimientos y ~14 muertes animados, todos fuera de pantalla, y cada uno pedía
            // 450 ms de cuadros (los «5 s de cuadros» tras un arrastre de 2 s).
            const fuera = this._fueraDeVista();
            let seVe = !fuera;
            // Los lejanos crecen al aparecer SOLO moviéndose: esos cuadros se dibujan de todos modos
            // (quieto, animarlos pediría cuadros de más; entran ya hechos, como antes).
            const moviendo = Boolean(this.map?.isMoving?.() || (this.map?.__velocidadPx ?? 0) > 0.5); // al ras, jumpTo no cuenta como isMoving
            for (const p of nuevos) {
                const clave = clavePunto(p);
                const oculto = fuera !== null && fuera(p);
                if (!oculto) seVe = true;
                if (!this.sinAnimacion && !oculto && !this._clavesAnteriores.has(clave) && !this._nacidos.has(clave) && (!esLejano(p) || moviendo)) this._nacidos.set(clave, ahora);
                this._clavesAnteriores.add(clave);
                this._muriendo.delete(clave);
            }
            // Los que salen se encogen (su animación) o, lejanos, fuera de la vista o sin animación, se van ya.
            const encogen = [], ya = [];
            // Lo que llega en `nuevos` NO sale, aunque también venga en `salen` (otro objeto del mismo
            // árbol): se quedaba muriendo y al acabar la animación se quitaba estando mostrado.
            const entran = salen.length ? new Set(nuevos.map(clavePunto)) : null;
            for (const p of salen) {
                const clave = clavePunto(p);
                if (entran.has(clave)) continue;
                this._clavesAnteriores.delete(clave);
                const oculto = fuera !== null && fuera(p);
                if (!oculto) seVe = true;
                if (this.sinAnimacion || esLejano(p) || oculto) ya.push(clave);
                else if (!this._muriendo.has(clave)) { this._muriendo.set(clave, { t0: ahora, punto: p }); encogen.push(p); }
            }
            this._puntosAnteriores = puntos;
            this._firmaPuntos = null;
            this._reconstruirInstancias(puntos, encogen.length ? nuevos.concat(encogen) : nuevos, ya, seVe);
            if (this._nacidos.size > 0 || this._muriendo.size > 0) this._animarCrecimiento();
            return;
        }

        if (!puntos.length) {
            // Sin nada que mostrar: se limpia directo, sin encogimiento —
            // salir del rango de zoom o apagar el dosel ya es de por sí un
            // cambio de contexto evidente (toda la capa desaparece de
            // golpe), a diferencia del caso normal de abajo (un puñado de
            // árboles sale por el borde mientras el resto se queda quieto),
            // que sí es donde vale la pena que se note el encogimiento.
            cancelAnimationFrame(this._creciendoId);
            for (const pieza of this._piezas) {
                pieza.n = 0;
                pieza.follaje.count = 0;
                if (pieza.ramas) pieza.ramas.count = 0;
            }
            this._sombra.count = 0;
            this._impostorGeo.instanceCount = 0;
            this._clavesAnteriores = new Set();
            this._nacidos.clear();
            this._puntosAnteriores = [];
            this._muriendo.clear();
            // La firma de "esto ya está dibujado" deja de ser cierta: las
            // instancias acaban de ponerse a cero. Sin borrarla, volver a la
            // MISMA vista (salir del rango de zoom y regresar, apagar y
            // encender el dosel) daría la misma firma, el atajo de más abajo
            // dispararía, y la capa se quedaría vacía para siempre.
            this._firmaPuntos = null;
            this._lugares = null;
            this.map?.triggerRepaint();
            return;
        }

        // ── Atajo: si NADA cambió, no hay nada que reconstruir ──────────
        //
        // En el log del usuario, `árboles ×96 (sin cambios 70)`: el 73% de las
        // reconstrucciones de la capa producían exactamente el mismo bosque.
        // A 8-17 ms cada una eso es casi un segundo de hilo principal tirado
        // por cada cinco, y es lo que hace que el mapa se sienta espeso
        // mientras el usuario no está haciendo nada.
        //
        // La firma se calcula con aritmética, no con cadenas: recorrer 6000
        // puntos construyendo `clavePunto` para cada uno ya cuesta más que el
        // resto del método. Aquí solo se multiplica y se suma.
        //
        // El atajo NO se toma si hay animación de entrada o salida en curso
        // (`_nacidos`, `_muriendo`): ahí el mismo conjunto de puntos SÍ se
        // dibuja distinto cuadro a cuadro. El aplastado no hace falta
        // comprobarlo: vive en el bucle de `_animarCrecimiento`, que llama a
        // `_reconstruirInstancias` por su cuenta sin pasar por aquí.
        //
        // Y la firma se invalida en los DOS sitios donde las instancias dejan
        // de reflejarla: al vaciar la capa (arriba) y al recrear los recursos
        // de GPU (`_construir`). Si se añade un tercero, tiene que borrarla
        // también o la capa se quedará congelada en lo último que dibujó.
        // La firma tiene que cubrir TODO lo que decide el dibujo, no solo la
        // posición. Solo distinguía `lejano`/`medio` (0/1/2), así que DETALLE,
        // CERCA y PLANO daban la misma firma: al acercar o alejar la cámara
        // los árboles cambiaban de banda sin moverse, el atajo decía "nada
        // cambió" y se quedaban con el modelo anterior. Era "lo que está cerca
        // se renderiza como si estuviera lejos", y lo cazó la prueba en
        // navegador real (Chromium + SwiftShader), no ninguna de Node.
        //
        // `radio` y `suelo` también: en el muestreo nuevo el radio de un árbol
        // cambia con el cupo sin que el árbol se mueva (depende de cuántos
        // individuos representa), y el suelo cambia al llegar la elevación.
        let firma = puntos.length;
        for (const p of puntos) {
            const nivel = NIVELES.indexOf(nivelDe(p)) + 1;
            firma = (firma * 31 + ((p.lng * 1e6) | 0)) | 0;
            firma = (firma * 31 + ((p.lat * 1e6) | 0)) | 0;
            firma = (firma * 31 + nivel) | 0;
            firma = (firma * 31 + ((p.radio * 100) | 0)) | 0;
            firma = (firma * 31 + (((p.suelo ?? 0) * 10) | 0)) | 0;
        }
        if (firma === this._firmaPuntos
            && this._nacidos.size === 0 && this._muriendo.size === 0) {
            perfEvento('árboles', performance.now() - tAct0, { 'sin cambios': true });
            return;
        }
        this._firmaPuntos = firma;
        const clavesNuevas = new Set(puntos.map(clavePunto));


        // Cualquier clave que no estuviera ya en la tanda anterior NI ya
        // creciendo (una ráfaga de remuestreos puede tocar el mismo punto
        // nuevo varias veces mientras aún está en su ventana de aparición)
        // es un árbol de verdad nuevo: arranca su reloj de crecimiento.
        let hayNuevos = false;
        for (const p of puntos) {
            const clave = clavePunto(p);
            // Solo se ANIMA lo que se alcanza a ver crecer. Un árbol de banda
            // lejos o plano mide menos de ~15 px: su crecimiento no se distingue,
            // pero mantenerlo en `_nacidos` obliga a reescribir TODAS las
            // instancias en cada cuadro durante 450 ms. A zoom 14 eso era
            // permanente mientras llegaban chunks (`nacen 24506` en 5 s en el
            // log del usuario, a 9 fps). Aparecen de una.
            if (!this.sinAnimacion && !this._clavesAnteriores.has(clave) && !this._nacidos.has(clave) && !esLejano(p)) {
                this._nacidos.set(clave, performance.now());
                hayNuevos = true;
            }
            // Reapareció (un pan de ida y vuelta rápido) antes de terminar
            // de encogerse del todo: sigue vivo, se cancela su salida.
            this._muriendo.delete(clave);
        }

        // Simétrico al bucle de arriba: cualquier clave que SÍ estaba en la
        // tanda anterior pero ya no está en la nueva, y que no estuviera ya
        // encogiéndose, empieza su reloj de desaparición. Se guarda el
        // PUNTO completo (no solo la clave) porque `_reconstruirInstancias`
        // necesita su `suelo`/`radio`/`alto`/`densidad` para poder seguir
        // dibujándolo mientras se encoge — ya no viene en la tanda nueva de
        // `puntosArbolesEnVista`.
        let haySaliendo = false;
        // ── Salir sin encimarse ──────────────────────────────────────────
        //
        // Reportado: "se crean muchas instancias cuando muevo, como árboles
        // encima de árboles". Un árbol que sale por un reajuste de densidad
        // (aclareo, cambio de nivel) se encogía 450 ms JUSTO donde el árbol
        // que lo reemplaza ya estaba o estaba creciendo: medio segundo con dos
        // copas en el mismo sitio. Si algún árbol vivo tiene su tronco a menos
        // de medio radio del que sale, el que sale se va sin animación — el
        // hueco ya está tapado. La salida animada se queda para los que dejan
        // hueco de verdad.
        let rejilla = null;
        const LADO_REJILLA_M = 24;
        const cosRef = Math.cos(((puntos[0]?.lat ?? 0) * Math.PI) / 180);
        // SIMDES (client): con claves NUMÉRICAS y coordenadas planas (antes, una clave de texto y un
        // arreglo [x, y] por árbol cada vez: medido en Brave, ~4 ms de cada actualización).
        const clave = (cx, cy) => cx * 4_194_304 + cy; // celdas de 24 m: sobra rango para Yucatán
        const tapado = (p) => {
            if (!rejilla) {
                rejilla = new Map();
                for (const q of puntos) {
                    const x = q.lng * 111_320 * cosRef, y = q.lat * 110_574;
                    const k = clave(Math.floor(x / LADO_REJILLA_M), Math.floor(y / LADO_REJILLA_M));
                    const lista = rejilla.get(k);
                    if (lista) lista.push(x, y); else rejilla.set(k, [x, y]);
                }
            }
            const x = p.lng * 111_320 * cosRef, y = p.lat * 110_574;
            const cx = Math.floor(x / LADO_REJILLA_M);
            const cy = Math.floor(y / LADO_REJILLA_M);
            const r2 = (0.5 * p.radio) ** 2;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const lista = rejilla.get(clave(cx + dx, cy + dy));
                    if (!lista) continue;
                    for (let k = 0; k < lista.length; k += 2) {
                        if ((lista[k] - x) ** 2 + (lista[k + 1] - y) ** 2 < r2) return true;
                    }
                }
            }
            return false;
        };
        for (const p of this._puntosAnteriores) {
            const clave = clavePunto(p);
            if (!clavesNuevas.has(clave) && !this._muriendo.has(clave)) {
                // Lo barato primero: lejos se va sin animación (ver arriba) y no hace falta la rejilla.
                if (this.sinAnimacion || esLejano(p) || tapado(p)) continue;
                this._muriendo.set(clave, { t0: performance.now(), punto: p });
                haySaliendo = true;
            }
        }

        this._clavesAnteriores = clavesNuevas;
        this._puntosAnteriores = puntos;
        this._reconstruirInstancias(puntos);

        if (hayNuevos || haySaliendo || this._nacidos.size > 0 || this._muriendo.size > 0) this._animarCrecimiento();
    }

    /** Prueba «este árbol queda fuera de la vista» con los planos del ÚLTIMO cuadro (los mismos
     *  del recorte en la GPU, RECORTE_GLSL), con holgura de sobra; o null si no se puede decidir
     *  (cámara moviéndose, sin cuadro dibujado o con el origen recién cambiado). */
    _fueraDeVista() {
        const L = this._lugares, u = this._uniformesVida;
        if (!L || !u || this._origen !== L.origen || u.uRecorte.value !== 1 || this.map?.isMoving?.() !== false) return null;
        const pl = u.uPlanos.value, o = L.origen, esc = L.escala;
        return (p) => {
            const d = derivado(p);
            const x = (d.mx - o.x) / esc, z = (d.my - o.y) / esc;
            const hy = 0.5 * (p.alto || 0), y = (p.suelo || 0) + hy;
            const r = 1.5 * Math.hypot(p.radio || 0, hy) + 10;
            for (let i = 0; i < 4; i++) { const q = pl[i]; if (q.x * x + q.y * y + q.z * z + q.w < -r) return true; }
            return false;
        };
    }

    /** Cuántos árboles hay colocados AHORA. Lo lee el pulso de diagnóstico
     *  (utils/perfLog.js): junto a los fotogramas dice si la caída de
     *  rendimiento viene de la vegetación o de otra cosa. */
    /** Pérdidas de contexto WebGL en esta sesión — ver `_contextosPerdidos`. */
    contextosPerdidos() {
        return this._contextosPerdidos;
    }

    /** Desvanece por tramado la vegetación entre la cámara y `foco`
     *  ({ lng, lat, alto } en m), en un cilindro de `radioM`; sin foco, en una
     *  esfera de `radioM` alrededor de la cámara; `radioM` 0 lo apaga. Lo
     *  llaman la cámara al ras (utils/camaraSuelo.js, esfera) y el modo a pie
     *  (utils/modoSuelo.js, cilindro hasta el caminante). */
    desvanecerCercanos(radioM, foco = null) {
        const u = this._uniformesVida;
        if (!u) return;
        u.uDesvanecer.value = radioM;
        // Sin foco, el cilindro degenera en una ESFERA alrededor del ojo
        // (`render` iguala el foco al ojo): lo que roza la cámara.
        this._desvanecerConFoco = Boolean(foco);
        if (radioM > 0 && foco && this._origen) {
            const mc = MercatorCoordinate.fromLngLat([foco.lng, foco.lat], 0);
            // El marco local de las instancias: metros al este (x), arriba (y)
            // y al SUR (z), desde `_origen` (ver _reconstruirInstancias).
            u.uFoco.value.set((mc.x - this._origen.x) / this._escala, foco.alto, (mc.y - this._origen.y) / this._escala);
        }
    }

    cuantosArboles() {
        return this._puntosAnteriores?.length ?? 0;
    }

    /** Achata el bosque hacia el suelo en vista de pájaro y lo devuelve a su
     *  volumen al inclinar la cámara. Lo llama `alInclinar` en MapView.jsx en
     *  cada `move`, con la misma rampa que edificios e infraestructura.
     *
     *  Es un uniforme del shader (`uAchatado`): animarlo no reescribe ninguna
     *  instancia. */
    ajustarDetallePorInclinacion(pitch) {
        const crudo = Math.min(1, Math.max(0,
            (pitch - PITCH_SIN_VOLUMEN) / (PITCH_VOLUMEN_PLENO - PITCH_SIN_VOLUMEN)));
        const destino = Math.round(crudo * PASOS_PITCH) / PASOS_PITCH;
        if (destino === this._volumenPitchDestino) return;
        this._volumenPitchDestino = destino;

        // Sin recursos de GPU (antes de `onAdd`, o entre una pérdida de
        // contexto y su restauración) o sin un solo árbol que achatar, el
        // factor se apunta y se aplicará en la próxima reconstrucción de
        // verdad. Reconstruir aquí con una lista vacía pondría todos los
        // contadores a cero y dejaría la capa en blanco.
        if (!this._modelos || !this._ultimosPuntos?.length) {
            this._volumenPitch = destino;
            return;
        }

        const sinMovimiento = typeof matchMedia === 'function'
            && matchMedia('(prefers-reduced-motion: reduce)').matches;
        cancelAnimationFrame(this._pitchAnim);
        if (sinMovimiento) {
            this._volumenPitch = destino;
            this.map?.triggerRepaint();
            return;
        }

        const desde = this._volumenPitch;
        const dur = destino > desde ? DURACION_PITCH_ENTRA : DURACION_PITCH_SALE;
        const t0 = performance.now();
        const paso = () => {
            const q = Math.min(1, (performance.now() - t0) / dur);
            // Solo el uniforme (ver `render`): sin reescribir instancias.
            this._volumenPitch = desde + (destino - desde) * (1 - (1 - q) ** 3);
            this.map?.triggerRepaint();
            if (q < 1) this._pitchAnim = requestAnimationFrame(paso);
        };
        paso();
    }

    /** Mientras haya árboles con su reloj de crecimiento, de desaparición o de
     * APLASTADO corriendo, reconstruye en cada cuadro (los que ya terminaron
     * se escriben en su estado final siempre, así que no se nota que se
     * repitan) hasta que no quede ninguno en transición.
     *
     * El aplastado se apunta a este mismo bucle en vez de abrir el suyo: dos
     * `requestAnimationFrame` reconstruyendo las mismas instancias harían el
     * doble de trabajo para pintar exactamente lo mismo. */
    _animarCrecimiento() {
        cancelAnimationFrame(this._creciendoId);
        const paso = () => {
            const ahora = performance.now();
            // Crecer y encoger los anima el shader con el reloj: aquí solo se
            // da de baja a quien terminó. Un árbol que terminó de CRECER no
            // cambia nada en los búferes; uno que terminó de ENCOGERSE sí hay
            // que sacarlo, y eso es UNA reconstrucción por tanda, no una por
            // cuadro.
            for (const [clave, t0] of this._nacidos) if (ahora - t0 >= DURACION_CRECER) this._nacidos.delete(clave);
            // Solo se da de baja a quien terminó de encogerse (antes: una reconstrucción completa).
            // El aplastado va en la GPU (`_actualizarAplastado` en render).
            const terminaron = [];
            for (const m of this._muriendo.values()) if (ahora - m.t0 >= DURACION_MORIR) terminaron.push(m.punto);
            if (terminaron.length) {
                if (this._lugares) this._reconstruirInstancias(this._ultimosPuntos, terminaron);
                else { for (const p of terminaron) this._muriendo.delete(clavePunto(p)); this._reconstruirInstancias(this._ultimosPuntos); }
            }
            this.map?.triggerRepaint();
            if (this._nacidos.size > 0 || this._muriendo.size > 0) {
                this._creciendoId = requestAnimationFrame(paso);
            }
        };
        this._creciendoId = requestAnimationFrame(paso);
    }

    /** Vuelca `puntosVivos` (más los que aún se están encogiendo tras salir
     * de la vista, ver `_muriendo`) en las mallas de instancias. */
    _reconstruirInstancias(puntosVivos, soloEstos = null, quitarYa = null, repintar = true) {
        // SIMDES (client, fase 2 de rendimiento): LUGARES ESTABLES por árbol, como los lotes de
        // deck.gl o el BatchedMesh de three (addInstance/deleteInstance). Antes, cada actualización
        // recalculaba el origen (la media de TODOS los árboles: si cambiaba uno se movían todos) y
        // reescribía las ~9 000 instancias; medido, lo más caro del hilo principal tras las costuras.
        // Ahora el origen se queda fijo (se reubica solo si la vista se alejó más de 2 km) y cada árbol
        // conserva su lugar en su pieza: al entrar se escribe una vez; al salir, el ÚLTIMO de su pieza
        // ocupa su hueco (dos escrituras); si cambia de nivel, de radio o de vida, se mueve. Se suben a
        // la GPU solo los tramos tocados. Lo que se escribe por árbol es lo mismo que antes.
        const tPerf0 = performance.now();
        // Parcial (`soloEstos`): solo se agregan/actualizan esos; nada se quita ni se mueve el origen.
        const parcial = Boolean(soloEstos && this._lugares && this._lugares.firmaColor === fraccionSecas() * 1009 + fraccionFloracion());
        const puntos = parcial ? soloEstos : this._muriendo.size === 0
            ? puntosVivos
            : [...puntosVivos, ...[...this._muriendo.values()].map((m) => m.punto)];
        // Parcial sin nada que escribir (una tanda que solo QUITA lejanos o lo de fuera de la vista):
        // sigue abajo con `quitarYa`. Antes caía aquí y vaciaba el bosque ENTERO hasta la tanda
        // siguiente, que lo rehacía completo.
        if (!puntos.length && !parcial) {
            // Sin árboles: todo vacío (sin origen nuevo: `0 / 0` sería NaN, ver la historia en git).
            if (this._lugares) { for (const pieza of this._piezas) pieza.n = 0; this._lugares = null; }
            if (this._piezas) for (const pieza of this._piezas) { pieza.follaje.visible = false; if (pieza.ramas) pieza.ramas.visible = false; pieza.follaje.count = 0; }
            if (this._sombra) this._sombra.count = 0;
            if (this._impostorGeo) this._impostorGeo.instanceCount = 0;
            this.map?.triggerRepaint();
            return;
        }
        const secas = fraccionSecas();
        const floracion = fraccionFloracion();
        const firmaColor = secas * 1009 + floracion;
        let sumaLng = 0, sumaLat = 0;
        if (!parcial) for (const p of puntos) { sumaLng += p.lng; sumaLat += p.lat; }
        const lngO = parcial ? 0 : sumaLng / puntos.length, latO = parcial ? 0 : sumaLat / puntos.length;
        if (!Number.isFinite(lngO) || !Number.isFinite(latO)) return;

        // ¿Se empieza de cero? Primera vez, recursos de GPU nuevos, la temporada cambió el color o la
        // vista se fue lejos del origen (float32 en metros: lejos pierde precisión).
        let L = this._lugares;
        if (L && !parcial) {
            const m = MercatorCoordinate.fromLngLat({ lng: lngO, lat: latO }, 0);
            const lejos = Math.hypot(m.x - L.origen.x, m.y - L.origen.y) / L.escala > 2000;
            if (lejos || L.firmaColor !== firmaColor) L = null;
        }
        if (!L) {
            const origen = MercatorCoordinate.fromLngLat({ lng: lngO, lat: latO }, 0);
            L = this._lugares = { origen, escala: origen.meterInMercatorCoordinateUnits(), firmaColor, porClave: new Map(),
                imp: { n: 0, dueno: [] }, sombra: { n: 0, dueno: [] } };
            for (const pieza of this._piezas) { pieza.n = 0; pieza.dueno = []; }
        }
        this._origen = L.origen;
        this._escala = L.escala;
        const { origen, escala } = L;

        const geoI = this._impostorGeo.attributes;
        const aCentro = geoI.aCentro.array, aTam = geoI.aTam.array, aCelda = geoI.aCelda.array, aColor = geoI.aColor.array, aVidaImp = geoI.aVida.array, aBaja = geoI.aBaja.array;
        const reservaImpostor = geoI.aCentro.count;
        const sMat = this._sombra.instanceMatrix.array, sVida = this._sombra.geometry.attributes.aVida.array;
        const ahora = performance.now();
        // Lugares tocados por contenedor: se sube uno por uno (three 0.185 ordena y junta los contiguos).
        // Con un solo tramo de menor a mayor, el intercambio desde el final subía casi todo el búfer.
        const sucio = new Map();
        const ensucia = (cont, i) => { const t = sucio.get(cont); if (t) t.push(i); else sucio.set(cont, [i]); };
        const copiar = (arr, tam, de, a) => { for (let k = 0; k < tam; k++) arr[a * tam + k] = arr[de * tam + k]; };

        // Quitar el lugar `i` de un contenedor: el último pasa a ocuparlo.
        const quitarDe = (cont, i) => {
            const u = --cont.n;
            if (i !== u) {
                if (cont === L.imp) {
                    copiar(aCentro, 3, u, i); copiar(aTam, 3, u, i); copiar(aCelda, 1, u, i); copiar(aColor, 3, u, i); copiar(aVidaImp, 2, u, i); copiar(aBaja, 1, u, i);
                } else if (cont === L.sombra) {
                    copiar(sMat, 16, u, i); copiar(sVida, 2, u, i);
                } else {
                    copiar(cont.follaje.instanceMatrix.array, 16, u, i); copiar(cont.follaje.instanceColor.array, 3, u, i); copiar(cont.follaje.geometry.attributes.aVida.array, 2, u, i);
                    if (cont.ramas) { copiar(cont.ramas.instanceMatrix.array, 16, u, i); copiar(cont.ramas.geometry.attributes.aVida.array, 2, u, i); }
                }
                const movido = cont.dueno[u];
                cont.dueno[i] = movido;
                const lm = L.porClave.get(movido);
                if (lm) { if (cont === L.sombra) lm.iSombra = i; else lm.i = i; }
                ensucia(cont, i);
            }
            cont.dueno.length = u;
        };
        const soltar = (clave, l) => { quitarDe(l.cont, l.i); if (l.iSombra >= 0) quitarDe(L.sombra, l.iSombra); L.porClave.delete(clave); };
        if (parcial && quitarYa) for (const clave of quitarYa) { const l = L.porClave.get(clave); if (l) soltar(clave, l); }

        const porNivel = { D: 0, C: 0, M: 0, L: 0, P: 0 };
        let desbordes = 0;
        const vuelta = parcial ? L.vuelta : (L.vuelta = (L.vuelta ?? 0) + 1);
        for (let n = 0; n < puntos.length; n++) {
            const punto = puntos[n];
            const { suelo, radio, alto, densidad = 0 } = punto;
            const der = derivado(punto);
            const clave = der.clave;
            // Vida (crecer / encoger): igual que antes; la curva la aplica el shader (VIDA_GLSL).
            const tNacimiento = this._nacidos.get(clave), muerte = this._muriendo.get(clave);
            let vidaInicio = 0, vidaModo = 0;
            if (tNacimiento != null) {
                if (ahora - tNacimiento >= DURACION_CRECER) this._nacidos.delete(clave);
                else { vidaInicio = (tNacimiento - this._t0Reloj) / 1000; vidaModo = 1; }
            } else if (muerte != null) {
                if (ahora - muerte.t0 >= DURACION_MORIR) {
                    this._muriendo.delete(clave);
                    if (parcial) { const l = L.porClave.get(clave); if (l) soltar(clave, l); }
                    continue;
                }
                vidaInicio = (muerte.t0 - this._t0Reloj) / 1000;
                vidaModo = -1;
            }
            const nivel = nivelDe(punto);
            // Firma de lo que decide su dibujo: si no cambió, su lugar se queda tal cual.
            // (Un árbol que TERMINÓ de crecer deja la vida en 0/0 y la curva del shader ya lo daba
            // pleno: no hace falta reescribirlo; por eso la vida solo cuenta si va hacia abajo.)
            const muere = vidaModo === -1 ? vidaInicio : 0;
            const ya = L.porClave.get(clave);
            if (ya && ya.nivel === nivel && ya.radio === radio && ya.alto === alto && ya.suelo === suelo && ya.muere === muere) {
                ya.vuelta = vuelta; porNivel[ya.nivelDibujado]++; continue;
            }
            if (ya) soltar(clave, ya);

            // ── Dónde va (misma regla que antes, con el respaldo si su pieza se llenó) ──
            const { especie, forma, giro } = der;
            const perfil = PERFILES[especie];
            // Una MASA (copa inflada que representa a varios, ver copasDeMasa en arbolesImpostores.js)
            // va siempre de bosquecillo en impostor, también de cerca: como modelo sería un plato y
            // cambiaría de forma al cruzar de banda (reportado). Cuesta menos que la geometría.
            const masa = !esImpostor(nivel) && copasDeMasa(radio, alto) > 1;
            let impostor = esImpostor(nivel) || masa;
            let pieza = null;
            if (impostor) {
                if (L.imp.n >= reservaImpostor) { desbordes++; continue; }
            } else {
                const nVar = VARIANTES_POR_NIVEL[nivel];
                pieza = this._modelos[nivel][especie][Math.min(nVar - 1, Math.floor(forma * nVar))];
                if (pieza.n >= pieza.follaje.instanceMatrix.count) {
                    const menor = nivel === 'D' ? this._modelos.C[especie][0] : null;
                    desbordes++;
                    if (menor && menor.n < menor.follaje.instanceMatrix.count) pieza = menor;
                    else if (L.imp.n < reservaImpostor) { pieza = null; impostor = true; }
                    else continue;
                }
            }
            const ex = (der.mx - origen.x) / escala, ez = (der.my - origen.y) / escala;
            const lugar = { nivel, radio, alto, suelo, muere, vuelta, cont: impostor ? L.imp : pieza, i: -1, iSombra: -1, nivelDibujado: nivel };

            // Sombra, solo en las bandas con volumen (detalle y cerca).
            if ((nivel === 'D' || nivel === 'C') && !masa && L.sombra.n < this._sombra.instanceMatrix.count) {
                const herbacea = perfil.forma === 'zacate' || perfil.forma === 'mata' || perfil.forma === 'agave';
                const rSombra = radio * (herbacea ? 0.7 : SOMBRA_POR_COPA);
                const iS = L.sombra.n++;
                escribirTRS(sMat, iS, ex + rSombra * 0.22, suelo + 0.35, ez + rSombra * 0.22, 0, rSombra, 1, rSombra);
                sVida[iS * 2] = vidaInicio; sVida[iS * 2 + 1] = vidaModo;
                L.sombra.dueno[iS] = clave; lugar.iSombra = iS; ensucia(L.sombra, iS);
            }

            const sinHojas = perfil.caduca ? secas : 0;
            const anchoFollaje = 1 - 0.32 * sinHojas;
            const paja = perfil.pasto ? secas : 0;
            const flor = perfil.flor ? floracion : 0;
            let tr, tg, tb;
            if (der.firmaColor === firmaColor) { tr = der.tr; tg = der.tg; tb = der.tb; } else {
                const t = der.tinte, sombraDosel = 1 - densidad * 0.18;
                tr = (0.88 + t * 0.22) * sombraDosel * (1 + 0.20 * sinHojas);
                tg = (0.90 + t * 0.18) * sombraDosel * (1 - 0.22 * sinHojas);
                tb = (0.84 + t * 0.20) * sombraDosel * (1 - 0.30 * sinHojas);
                if (paja > 0) { const [hr, hg, hb] = perfil.hoja; tr *= 1 + paja * (0.80 / hr - 1) * 0.85; tg *= 1 + paja * (0.70 / hg - 1) * 0.85; tb *= 1 + paja * (0.45 / hb - 1) * 0.85; }
                if (flor > 0) { const [hr, hg, hb] = perfil.hoja, [fr, fg, fb] = perfil.flor, mezcla = flor * (0.45 + 0.3 * der.tinte); tr *= 1 + mezcla * (fr / hr - 1); tg *= 1 + mezcla * (fg / hg - 1); tb *= 1 + mezcla * (fb / hb - 1); }
                der.firmaColor = firmaColor; der.tr = tr; der.tg = tg; der.tb = tb;
            }

            if (impostor) {
                const i = L.imp.n++, o3 = i * 3;
                aCentro[o3] = ex; aCentro[o3 + 1] = suelo; aCentro[o3 + 2] = ez;
                aTam[o3] = radio * anchoFollaje; aTam[o3 + 1] = alto; aTam[o3 + 2] = giro;
                aCelda[i] = columnaAtlas(especie, Math.min(VARIANTES_ATLAS - 1, Math.floor(forma * VARIANTES_ATLAS)), VARIANTES_ATLAS);
                aColor[o3] = tr; aColor[o3 + 1] = tg; aColor[o3 + 2] = tb;
                aVidaImp[i * 2] = vidaInicio; aVidaImp[i * 2 + 1] = vidaModo;
                // + .25 en zacate, matas y agaves: su sombra de contacto es más chica (ver VERTEX en
                // arbolesImpostores.js), como la de los cercanos.
                const herbacea = perfil.forma === 'zacate' || perfil.forma === 'mata' || perfil.forma === 'agave';
                aBaja[i] = (BAJA_POR_NIVEL[nivel] ?? 0) + (herbacea ? 0.25 : 0);
                L.imp.dueno[i] = clave; lugar.i = i; ensucia(L.imp, i);
            } else {
                const i = pieza.n++;
                escribirTRS(pieza.follaje.instanceMatrix.array, i, ex, suelo, ez, giro, radio * anchoFollaje, alto, radio * anchoFollaje);
                const vf = pieza.follaje.geometry.attributes.aVida.array;
                vf[i * 2] = vidaInicio; vf[i * 2 + 1] = vidaModo;
                const col = pieza.follaje.instanceColor.array;
                col[i * 3] = tr; col[i * 3 + 1] = tg; col[i * 3 + 2] = tb;
                if (pieza.ramas) {
                    escribirTRS(pieza.ramas.instanceMatrix.array, i, ex, suelo, ez, giro, radio, alto, radio);
                    const vr = pieza.ramas.geometry.attributes.aVida.array;
                    vr[i * 2] = vidaInicio; vr[i * 2 + 1] = vidaModo;
                }
                pieza.dueno[i] = clave; lugar.i = i; ensucia(pieza, i);
            }
            L.porClave.set(clave, lugar);
            porNivel[nivel]++;
        }
        // Los que ya no están: fuera (su hueco lo ocupa el último de su pieza).
        if (!parcial) for (const [clave, l] of L.porClave) if (l.vuelta !== vuelta) soltar(clave, l);

        // Subir SOLO los tramos tocados; el conteo de cada pieza es su `n`.
        const subir = (attr, t) => {
            if (!attr) return;
            const k = attr.itemSize;
            // Los tramos que aún no subieron se CONSERVAN (three los borra al subir): borrarlos aquí
            // perdía los de otra llamada en el mismo cuadro y la GPU se quedaba con datos viejos.
            // Demasiados: sin tramos, three sube el búfer entero (siempre correcto).
            if (attr.updateRanges.length > 2000) { attr.clearUpdateRanges(); attr.needsUpdate = true; return; }
            if (t.length > 1500) { let lo = Infinity, hi = -1; for (const i of t) { if (i < lo) lo = i; if (i > hi) hi = i; } attr.addUpdateRange(lo * k, (hi - lo + 1) * k); }
            else for (const i of t) attr.addUpdateRange(i * k, k);
            attr.needsUpdate = true;
        };
        for (const pieza of this._piezas) {
            pieza.follaje.visible = pieza.n > 0;
            if (pieza.ramas) pieza.ramas.visible = pieza.n > 0;
            pieza.follaje.count = pieza.n;
            if (pieza.ramas) pieza.ramas.count = pieza.n;
            const t = sucio.get(pieza);
            if (!t) continue;
            subir(pieza.follaje.instanceMatrix, t); subir(pieza.follaje.instanceColor, t); subir(pieza.follaje.geometry.attributes.aVida, t);
            if (pieza.ramas) { subir(pieza.ramas.instanceMatrix, t); subir(pieza.ramas.geometry.attributes.aVida, t); }
        }
        this._sombra.count = L.sombra.n;
        if (sucio.has(L.sombra)) { subir(this._sombra.instanceMatrix, sucio.get(L.sombra)); subir(this._sombra.geometry.attributes.aVida, sucio.get(L.sombra)); }
        this._impostorGeo.instanceCount = L.imp.n;
        if (sucio.has(L.imp)) for (const nombre of ['aCentro', 'aTam', 'aCelda', 'aColor', 'aVida', 'aBaja']) subir(geoI[nombre], sucio.get(L.imp));

        const nacidosAhora = this._nacidos.size, muriendoAhora = this._muriendo.size;
        perfEvento('árboles', performance.now() - tPerf0, {
            nacen: Math.max(0, nacidosAhora - (this._nacidosPerfAnterior ?? 0)),
            mueren: Math.max(0, muriendoAhora - (this._muriendoPerfAnterior ?? 0)),
        });
        this._nacidosPerfAnterior = nacidosAhora;
        this._muriendoPerfAnterior = muriendoAhora;
        this.__conteo = { puntos: puntos.length, tocados: [...sucio.values()].reduce((a, t) => a + t.length, 0), ...porNivel } // SIMDES (client): para medir desde el arnés
        perf(`[perf][actualizarArboles] puntos=${puntos.length} niveles=${NIVELES.map((k) => `${porNivel[k]}${k}`).join('/')} sombra=${L.sombra.n}${desbordes ? ` desbordes=${desbordes}` : ''} total=${(performance.now() - tPerf0).toFixed(1)}ms`);
        // Todo lo tocado quedó fuera de la vista: los búferes suben en el próximo cuadro que pida
        // cualquiera; pedir uno ahora pintaría lo mismo.
        if (repintar) this.map?.triggerRepaint();
    }

    render(gl, options) {
        // Traza (perfLog): log 1 de cada 30 cuadros — a cada frame inundaría la
        // consola y el propio console.log alteraría la medición.
        this._perfFrame = (this._perfFrame ?? 0) + 1;
        const medirEsteFrame = this._perfFrame % 30 === 0;
        const tFrame0 = medirEsteFrame ? performance.now() : 0;

        if (!this.renderer || !this._origen) return;

        // Reloj de la animación de vida y achatado por inclinación: uniformes,
        // una vez por cuadro para todo el bosque (ver VIDA_GLSL). La sombra se
        // va con el volumen: en vista de pájaro una mancha oscura se lee como
        // suciedad en el mapa.
        this._uniformesVida.uReloj.value = (performance.now() - this._t0Reloj) / 1000;
        this._uniformesVida.uAchatado.value = ACHATADO_PITCH_MIN + (1 - ACHATADO_PITCH_MIN) * this._volumenPitch;
        this._actualizarAplastado();
        if (this._sombraMat) {
            this._sombraMat.opacity = OPACIDAD_SOMBRA
                * (SOMBRA_PITCH_MIN + (1 - SOMBRA_PITCH_MIN) * this._volumenPitch);
            // La sombra de contacto de los impostores, igual que la de los cercanos.
            this._impostorMat.uniforms.uSombra.value = this._sombraMat.opacity;
        }

        // Billboard de los sprites lejanos — CADA CUADRO, no en cada
        // remuestreo, para que giren en tiempo real mientras se arrastra la
        // cámara (pedido explícito: "que siga a la cámara tipo videojuego").
        //
        // ESFÉRICO, no cilíndrico. Antes solo giraba en Y (-bearing): el plano
        // seguía a la cámara al girar en horizontal, pero se quedaba SIEMPRE
        // vertical. Mirando en picado (pitch bajo) eso deja el sprite casi de
        // canto y el árbol se ve como una raya. Pedido explícito: "que giren
        // en los tres ejes siguiendo rotaciones, movimientos y
        // desplazamientos de la cámara".
        //
        // La normal del `PlaneGeometry` es +Z. Tras el giro en Y apunta en
        // horizontal hacia la cámara; falta inclinarla hacia arriba lo que
        // la cámara esté inclinada hacia abajo:
        //
        //   rotX(θ) manda +Z a (0, -sen θ, cos θ), con θ = pitch - 90°
        //     · pitch 0  (cámara cenital) → θ=-90° → normal (0,1,0): el sprite
        //       se acuesta y se ve la copa desde arriba. ✓
        //     · pitch 90 (cámara al ras)  → θ=0°   → normal (0,0,1): el sprite
        //       queda vertical, como antes. ✓
        // (Aquí estaba el billboard de los sprites, que rehacía la matriz de
        // cada instancia EN CADA CUADRO. La banda lejana ahora es geometría
        // real: gira sola con la cámara y no toca nada entre remuestreos.)

        // La conversión de METROS LOCALES a Mercator se hace AQUÍ, una sola
        // vez por cuadro y en doble precisión, en vez de repetirla dentro de
        // cada matriz de instancia (que es float32 y no tiene rango para
        // ello — ver el comentario de _reconstruirInstancias):
        //
        //   mapa · T(origen) · S(escala, -escala, escala) · Rx(90°)
        //
        // · Rx(90°) pasa del sistema Y-arriba de Three.js al Z-arriba de
        //   Mercator: (este, arriba, sur) → (este, norte, arriba).
        // · La Y se escala NEGADA porque la Y de Mercator crece hacia el sur.
        const esc = this._escala;
        proyectarCamara(this.camera, options.defaultProjectionData.mainMatrix, this._origen, esc);
        this._hornearSiFalta(gl);
        planosFrustum(this.camera.projectionMatrix.elements, this._uniformesVida.uPlanos.value);
        this._uniformesVida.uRecorte.value = 1;
        const u = this._impostorMat.uniforms;
        vectoresDeCamara(this.camera.projectionMatrix.elements, u.uDerecha.value, u.uArriba.value, u.uOjo.value);
        this._uniformesVida.uOjo.value.copy(u.uOjo.value);
        // El estilo común (mapa/estilo3d.js): el ojo para el borde de luz, y la inercia y el viento de
        // este cuadro (mapa/latidoAmbiente.js). Viento solo de cerca y con árboles 3D cercanos en la
        // escena (los de geometría, D y C: nacen de lo que hay en vista).
        U.uOjo.value.copy(u.uOjo.value);
        ambienteDelCuadro(this.map);
        if (vientoDespierto(this.map) && this.map.getLayoutProperty(this.id, 'visibility') !== 'none' && this._piezas.some((p) => p.n > 0)) pedirLatido(this.map, 'viento-arboles', vientoCps());
        if (!this._desvanecerConFoco) this._uniformesVida.uFoco.value.copy(u.uOjo.value);
        // SIMDES (client): al MOVER la cámara (no al solo presionar: la velocidad la mide
        // mapa/movimiento.js) los árboles —lo más pesado del mapa— se pintan a media resolución y
        // se pegan con su profundidad (mapa/dibujoABaja.js); el barrido de movimiento lo disimula.
        // `?arbolesNitidos` lo apaga, para comparar.
        if (!precalentada(this.map, this.renderer, this.scene, this.camera)) return;
        const v = this.map.__velocidadPx ?? 0;
        this._aBaja = enMovimiento.escala < 1 && (this._aBaja ? v > 0.5 : v > 1.5);
        if (this._aBaja) dibujarABaja(this.renderer, gl, enMovimiento.escala, () => this.renderer.render(this.scene, this.camera));
        else {
            this.renderer.resetState();
            this.renderer.render(this.scene, this.camera);
            // Quieta: la variante «a baja» de lo nuevo, para que el primer arrastre no compile.
            if (v < 0.3) precompilarABaja(this.renderer, gl, this.scene, this.camera);
        }

        // Traza (perfLog).
        if (medirEsteFrame) {
            perfEvento('render', performance.now() - tFrame0);
            perf(
                `[perf][render] instancias=${this._piezas.reduce((a, p) => a + p.follaje.count, 0) + this._impostorGeo.instanceCount}`
                + ` (impostores ${this._impostorGeo.instanceCount})`
                + ` triángulos≈${Math.round(2 * this._impostorGeo.instanceCount + this._piezas.reduce((a, p) => a
                    + p.follaje.count * (p.follaje.geometry.attributes.position.count / 3
                        + (p.ramas ? p.ramas.geometry.attributes.position.count / 3 : 0)), 0))}` +
                ` frame=${(performance.now() - tFrame0).toFixed(2)}ms`,
            );
        }
    }
}

// Aleatorio determinístico a partir de la posición geográfica: el mismo
// árbol saca siempre el mismo número aunque cambie su lugar en el array.
// ── Lo que se deriva de la POSICIÓN de un punto, calculado una vez ─────
//
// Durante la animación de crecer o de aplastar, la reconstrucción corre en
// CADA cuadro sobre los mismos objetos punto. Medido en navegador real con
// 10 800 árboles: 14.4 ms por cuadro, casi el presupuesto entero de 60 fps. Y
// buena parte era rehacer, cuadro tras cuadro, cosas que solo dependen de la
// posición: un `MercatorCoordinate` nuevo por árbol, la clave con dos
// `toFixed`, tres `sin()`. Se guardan en el propio objeto, bajo un Symbol para
// no chocar con ningún campo del dato ni viajar a la caché de disco.
const DERIVADO = Symbol('derivado');
function derivado(punto) {
    let d = punto[DERIVADO];
    if (d) return d;
    const mc = MercatorCoordinate.fromLngLat({ lng: punto.lng, lat: punto.lat }, 0);
    d = {
        clave: clavePunto(punto),
        mx: mc.x,
        my: mc.y,
        giro: azarPos(punto.lat, punto.lng) * Math.PI * 2,
        tinte: azarPos(punto.lng + 7.1, punto.lat - 3.3),
        especie: Number.isInteger(punto.especie) && punto.especie >= 0 && punto.especie < PERFILES.length
            ? punto.especie
            : Math.min(PERFILES.length - 1, Math.floor(azarPos(punto.lng, punto.lat) * PERFILES.length)),
        forma: Number.isFinite(punto.forma) ? punto.forma : azarPos(punto.lat + 1.7, punto.lng),
    };
    punto[DERIVADO] = d;
    return d;
}

// Matriz T·Ry·S escrita en forma cerrada en el búfer de instancias (orden de
// columnas de three). Tres `Matrix4.multiply` por árbol eran la otra mitad del
// coste por cuadro.
function escribirTRS(arr, i, tx, ty, tz, giro, sx, sy, sz) {
    const o = i * 16;
    const c = Math.cos(giro);
    const sn = Math.sin(giro);
    arr[o] = c * sx; arr[o + 1] = 0; arr[o + 2] = -sn * sx; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = sn * sz; arr[o + 9] = 0; arr[o + 10] = c * sz; arr[o + 11] = 0;
    arr[o + 12] = tx; arr[o + 13] = ty; arr[o + 14] = tz; arr[o + 15] = 1;
}

// Nivel de detalle de un punto: la banda que escribió `emitir`
// (arbolesDatos.js), o las banderas sueltas de antes para quien aún las use.
function nivelDe(p) {
    if (p.banda) return p.banda;
    return p.detalle ? 'D' : p.plano ? 'P' : p.lejano ? 'L' : p.medio ? 'M' : 'C';
}

function azarPos(a, b) {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
