// Impostores: el árbol medio, lejano y del horizonte como UN rectángulo
// texturizado (2 triángulos) en vez de geometría.
//
// Reportado: "no veo sus versiones sprite, casi todo es 3D sin importar el z
// ni si es media o lejos... quizá lo lento es que renderizas demasiados
// polígonos". Medido en su log a zoom 16: `bandas=0D/133C/9558M/1108L/1P`,
// es decir 9 558 árboles con la copa de 92 triángulos + ramas y 1 108 con
// la de 40: ~1.2 M de triángulos por cuadro en una Radeon R9 200 que ya
// pierde el contexto. Con impostores, esos 10 666 árboles son 21 332.
//
// Es la técnica estándar de los motores de vegetación (SpeedTree, los
// "billboard impostors" de Unity/Unreal): se fotografía el modelo real una
// vez y a lo lejos se dibuja la foto de cara a la cámara. Tres decisiones,
// cada una contra un fallo que ya costó una ronda con los sprites viejos:
//
//   · La foto sale del MODELO REAL con las MISMAS luces y el mismo material
//     (`hornearAtlas`), renderizada por el mismo three sobre un render target.
//     Los sprites viejos eran círculos pintados a mano con su propio material
//     y salieron negros y luego blancos. Aquí el color es el de la geometría
//     por construcción, y al cruzar de C a M el árbol no cambia de tono.
//   · La orientación hacia la cámara va en el VERTEX SHADER con dos vectores
//     por cuadro (`vectoresDeCamara`). Los viejos rehacían miles de matrices
//     por cuadro en JS.
//   · Dos fotos por modelo, LATERAL y CENITAL, mezcladas por árbol según el
//     ángulo con que lo ve la cámara. Con una sola, desde arriba se vería el
//     tronco de perfil tumbado en el suelo.
//
// La corrección de alfa por nivel de mip es la de Ben Golus ("Anti-aliased
// Alpha Test: The Esoteric Alpha To Coverage", 2017): al reducirse, el
// promedio de alfa de una copa con huecos cae bajo el umbral y el árbol
// adelgaza hasta desaparecer. Escalar el alfa con el nivel de mip conserva la
// cobertura — que es justo "versiones 2D densas". La escala (0.5 por nivel, el
// artículo sugiere 0.25) está medida contra la geometría con la misma cámara:
// a 800 m, 0.25 tapaba el 82 % de lo que tapa la malla y 0.5 el 90 %.

import * as THREE from 'three';
import { GAMA } from '../../gama.js';
import { U, RESORTE_GLSL, DOBLEZ_GLSL } from '../../estilo3d.js';
import { BRUMA, BRUMA_VERT, BRUMA_FRAG } from '../../bruma.js';

/** Lado en píxeles de cada foto del atlas. Un árbol impostor mide como mucho
 *  el umbral de la banda cerca (~45 px CSS, ~60 de dispositivo): 128 sobra. */
export const LADO_CELDA = 128;
// Filas 0-3: foto lateral desde el sur, este, norte y oeste; fila 4: cenital.
// Cuatro azimuts porque la luz va horneada en la foto: con uno solo, al girar
// el mapa el impostor enseñaba la cara en sombra con la luz de la cara al sol
// (medido: salto de tono de 32 contra la geometría mirando desde el norte).
export const AZIMUTS = 4;
export const FILAS_ATLAS = AZIMUTS + 1;

// Encuadre de la foto en unidades del modelo normalizado (utils/arbolesModelos.js:
// copa de radio ~1 centrada en x=z=0, altura 0..1). Las ramas y los racimos de
// borde pasan un poco del radio unidad; 1.25 los deja dentro sin desperdiciar
// resolución.
export const ANCHO_ENCUADRE = 1.25;
export const BASE_ENCUADRE = -0.02;
export const TECHO_ENCUADRE = 1.08;
// Elevación de la foto lateral. A ras (0°) la copa sale de canto y el
// impostor tapaba el 72 % de lo que tapa la geometría con la misma cámara
// (medido en scripts/prueba-arboles-navegador.cjs): la cámara del mapa casi
// nunca mira un árbol medio a ras, sino desde 20-40° con pitch 45-70.
export const ELEVACION_LATERAL = (30 * Math.PI) / 180;
// Límites verticales de la foto lateral, en unidades del modelo: la base baja
// por la profundidad de la copa hacia la cámara, el techo sube por la del lado
// contrario.
const SEN_E = Math.sin(ELEVACION_LATERAL);
const COS_E = Math.cos(ELEVACION_LATERAL);

/** Celda de un modelo en el atlas: una columna por especie × variante. */
export const columnaAtlas = (especie, variante, variantes) => especie * variantes + variante;

// El atlas va en REJILLA: como mucho 16 celdas por fila, y los modelos que no
// caben pasan a otro bloque de filas. Con 15 especies × 2 variantes en una sola
// fila la textura mediría 3 840 px de ancho, al borde de lo que garantiza
// WebGL2 (4 096); en rejilla son 2 048 × 1 280.
export const COLUMNAS_ATLAS_MAX = 16;
export function dimensionesAtlas(celdas) {
    const columnas = Math.min(celdas, COLUMNAS_ATLAS_MAX);
    const bloques = Math.ceil(celdas / columnas);
    return { columnas, bloques, ancho: columnas * LADO_CELDA, alto: bloques * FILAS_ATLAS * LADO_CELDA };
}

/**
 * Fotografía cada modelo en su celda del atlas, lateral y cenital.
 *
 * `modelos[e][v] = { follaje, ramas }` — geometrías, no mallas. Se renderiza con
 * `renderer` sobre un render target nuevo y se devuelve su textura. Deja el
 * renderer apuntando al framebuffer por defecto: quien llama restaura el suyo.
 */
export function hornearAtlas(renderer, material, luces, modelos, variantes) {
    const { columnas, ancho, alto } = dimensionesAtlas(modelos.length * variantes);
    const rt = new THREE.WebGLRenderTarget(ancho, alto, {
        // Los mips se generan UNA vez, en la última foto (ver abajo). Con `true`
        // desde el principio three los generaba al crear el render target, sin
        // contenido, y Firefox avisaba "generateMipmap: Tex image TEXTURE_2D
        // level 0 is incurring lazy initialization" (log del usuario).
        generateMipmaps: false,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
    });
    const escena = new THREE.Scene();
    for (const luz of luces) escena.add(luz.clone());

    // Cámara ortográfica elevada, desde el sur (como la del mapa sin girar),
    // con el pie del árbol en v = 0 de la foto: así el impostor se clava en el
    // suelo por el mismo punto que la geometría.
    const laterales = [];
    for (let k = 0; k < AZIMUTS; k++) {
        const az = (k * 2 * Math.PI) / AZIMUTS; // 0 = cámara al sur (+z local)
        const cam = new THREE.OrthographicCamera(-ANCHO_ENCUADRE, ANCHO_ENCUADRE,
            TECHO_ENCUADRE * COS_E + ANCHO_ENCUADRE * SEN_E, BASE_ENCUADRE * COS_E - ANCHO_ENCUADRE * SEN_E, 0.1, 20);
        cam.position.set(5 * COS_E * Math.sin(az), 5 * SEN_E, 5 * COS_E * Math.cos(az));
        cam.lookAt(0, 0, 0);
        laterales.push(cam);
    }
    const cenital = new THREE.OrthographicCamera(-ANCHO_ENCUADRE, ANCHO_ENCUADRE, ANCHO_ENCUADRE, -ANCHO_ENCUADRE, 0.1, 20);
    cenital.position.set(0, 5, 0);
    cenital.up.set(0, 0, -1); // norte arriba en la foto, como en el mapa sin girar
    cenital.lookAt(0, 0, 0);

    renderer.setRenderTarget(rt);
    // Fondo con el tono medio de la copa y alfa 0: al promediar mips, el borde
    // de la copa se mezcla con verde y no con negro (el halo oscuro típico).
    //
    // Con GL directo y no con `renderer.setClearColor`: three PREMULTIPLICA el
    // color de limpieza por el alfa, así que con alfa 0 el fondo quedaba negro
    // y los mips pequeños mezclaban la copa con negro. Medido antes de esto: a
    // 800 m el impostor salía rgb(51,65,42) contra rgb(94,109,81) de la
    // geometría con la misma cámara. El color va en lineal, que es lo que
    // escribe el sombreado en un render target.
    const gl = renderer.getContext();
    const fondo = new THREE.Color(0x5a6b46); // sRGB → lineal al construir
    rt.scissorTest = false;
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(fondo.r, fondo.g, fondo.b, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    renderer.resetState();
    renderer.setRenderTarget(rt);
    rt.scissorTest = true;
    for (let e = 0; e < modelos.length; e++) {
        for (let v = 0; v < variantes; v++) {
            const { follaje, ramas } = modelos[e][v];
            const mallas = [new THREE.Mesh(follaje, material)];
            if (ramas) mallas.push(new THREE.Mesh(ramas, material));
            for (const m of mallas) escena.add(m);
            const celda = columnaAtlas(e, v, variantes);
            const x = (celda % columnas) * LADO_CELDA;
            const y0 = Math.floor(celda / columnas) * FILAS_ATLAS * LADO_CELDA;
            [...laterales, cenital].forEach((camara, fila) => {
                rt.viewport.set(x, y0 + fila * LADO_CELDA, LADO_CELDA, LADO_CELDA);
                rt.scissor.set(x, y0 + fila * LADO_CELDA, LADO_CELDA, LADO_CELDA);
                const ultima = e === modelos.length - 1 && v === variantes - 1 && fila === AZIMUTS;
                rt.texture.generateMipmaps = ultima;
                renderer.setRenderTarget(rt);
                renderer.render(escena, camara);
            });
            for (const m of mallas) escena.remove(m);
        }
    }
    renderer.setRenderTarget(null);
    // SIMDES (client): la profundidad solo hacía falta para HORNEAR; el atlas ya no se vuelve a
    // pintar en este contexto. Se suelta: 2 048 × 1 280 × 4 B ≈ 10 MB de memoria de GPU que se
    // quedaban para siempre (medido por asignaciones; en un teléfono es RAM).
    const prt = renderer.properties.get(rt);
    if (prt.__webglDepthbuffer) {
        renderer.getContext().deleteRenderbuffer(prt.__webglDepthbuffer);
        prt.__webglDepthbuffer = null;
    }
    return rt;
}

/**
 * Derecha y arriba de la PANTALLA, y el ojo, en el espacio local de la capa, a
 * partir de la matriz combinada (proyección · vista · modelo) de este cuadro.
 *
 * Un desplazamiento que no cambie ni la `y` ni la `w` de recorte solo mueve en
 * horizontal en pantalla: es perpendicular a las filas 1 y 3 de la matriz. Es
 * exacto con cualquier proyección, incluida la descentrada que usa MapLibre
 * con padding, y no hace falta separar vista de proyección.
 *
 * El ojo es el punto que la matriz manda a `w = 0` con `x = y = 0`: la columna
 * 2 de la inversa.
 */
export function vectoresDeCamara(elementos, derecha, arriba, ojo) {
    const e = elementos; // column-major
    const f0 = new THREE.Vector3(e[0], e[4], e[8]);
    const f1 = new THREE.Vector3(e[1], e[5], e[9]);
    const f3 = new THREE.Vector3(e[3], e[7], e[11]);
    derecha.crossVectors(f1, f3).normalize();
    if (derecha.dot(f0) < 0) derecha.negate();
    arriba.crossVectors(f3, f0).normalize();
    if (arriba.dot(f1) < 0) arriba.negate();
    const inv = new THREE.Matrix4().fromArray(e).invert().elements;
    const w = inv[11];
    if (Math.abs(w) > 1e-12) ojo.set(inv[8] / w, inv[9] / w, inv[10] / w);
}

/**
 * Planos laterales del frustum (Gribb-Hartmann) de una matriz de vista-
 * proyección column-major, normalizados, en `destino` (4 × Vector4): un punto
 * `p` está dentro si `dot(n, p) + d >= 0` para los cuatro. Solo los laterales:
 * juntos forman una cuña con el vértice en el ojo, así que ya dejan fuera lo
 * que queda detrás de la cámara sin necesitar el plano cercano.
 */
export function planosFrustum(e, destino) {
    const fila = (r) => [e[r], e[4 + r], e[8 + r], e[12 + r]];
    const w = fila(3);
    const x = fila(0);
    const y = fila(1);
    const combos = [[x, 1], [x, -1], [y, 1], [y, -1]];
    for (let i = 0; i < 4; i++) {
        const [f, s] = combos[i];
        const a = w[0] + s * f[0]; const b = w[1] + s * f[1]; const c = w[2] + s * f[2]; const d = w[3] + s * f[3];
        const n = Math.hypot(a, b, c) || 1;
        destino[i].set(a / n, b / n, c / n, d / n);
    }
    return destino;
}

/**
 * Crecer y encoger EN LA GPU. `aVida` = (inicio en segundos del reloj de la
 * capa, modo): modo 1 crece con ease-out cúbico, −1 se encoge con ease-in,
 * 0 quieto. Antes la escala se horneaba en la matriz de cada instancia y,
 * mientras UN solo árbol animaba, se reescribían y resubían TODAS en cada
 * cuadro: perfilado en Mérida alejando, 10.7 s de 34 s de hilo principal en
 * `bufferSubData` (log del usuario: `árboles × 219` en 5 s).
 */
export const DURACION_VIDA_MS = 450;
// SIMDES (client): al NACER crece con el RESORTE común (mapa/estilo3d.js: sobrepaso leve y aplastar y
// estirar, seco en Industrial) en vez de la curva cúbica; termina EXACTAMENTE en su tamaño de siempre.
// Encoger sigue igual. Vector: (ancho, alto, ancho).
// escalaVida3 con UNA sola salida: con varios return, el compilador de Direct3D (ANGLE en Windows)
// avisaba «X4000: use of potentially uninitialized variable (f_escalaVida3)» en la consola (reportado).
export const VIDA_GLSL = /* glsl */ `
${RESORTE_GLSL}
vec3 escalaVida3() {
    float t = uReloj - aVida.x;
    float q = clamp(t / ${(DURACION_VIDA_MS / 1000).toFixed(3)}, 0.0, 1.0);
    vec3 e = vec3(1.0);
    if (aVida.y > 0.5) e = escalaResorte(t);
    else if (aVida.y < -0.5) e = vec3(pow(1.0 - q, 3.0));
    return e;
}`;

// ── La copa de MASA como bosquecillo, no como plato ──────────────────────
//
// Reportado desde iPhone: «una franja de árboles a media distancia se ve como manchas planas,
// gigantes y aplastadas, y al acercarse cambian de golpe a árboles normales». Medido (scratchpad
// simdes-pruebas/lod_medir.cjs y masas.cjs, monte en -88.93, 20.86, viewport de iPhone): en una
// tesela gruesa caben menos árboles y cada uno REPRESENTA a varios (arbolesMuestreo.js,
// `radioRepresentado`, hasta RADIO_MAX_MASA), así que su copa se infla con el mismo alto: radio/alto
// mediano 1.1-1.2 (p90 ~2) a z15.5 contra ~0.55 del árbol suelto. El modelo escalado (radio, alto,
// radio) es entonces un plato; y la foto del impostor, encajada con esa proporción, salía además
// más chata que la geometría del mismo árbol (alto 0.67×, área 0.71×). Con la cámara inclinada las
// teselas lejanas son las gruesas: de ahí la FRANJA, y el salto al acercarse (tesela fina, copa
// propia).
//
// La masa se dibuja como lo que representa, un BOSQUECILLO: de lado, el mismo rectángulo con `k`
// copas de proporción de árbol una junto a otra (cada una de la variante siguiente del atlas y un
// poco más baja o alta), con el mismo ancho total, así que cubre lo mismo. Desde arriba se mezcla
// con la foto cenital de la copa entera, como siempre. Mismo costo: 2 triángulos y una lectura.
// `k` = radio / (ASPECTO_LADO · alto), redondeado, de 1 a MAX_COPAS_MASA. Una masa con k ≥ 2 va
// siempre en impostor, también de cerca (`esMasa`, arbolesCapa3d.js): así no cambia de forma al
// cruzar de banda.
export const ASPECTO_LADO = 0.55;
export const MAX_COPAS_MASA = 4;
export const copasDeMasa = (radio, alto) => Math.min(MAX_COPAS_MASA, Math.max(1, Math.floor(radio / (ASPECTO_LADO * Math.max(alto, 0.05)) + 0.5)));

// ── Aplastado bajo la parcela, en la GPU ────────────────────────────────
//
// Se hacía en la CPU al reconstruir las instancias, con una animación que
// solo corría 340 ms tras encender o apagar el aplastado. Arrastrar el trazo
// no reconstruía nada: lo que quedaba pelón o de pie no se actualizaba hasta
// mover la cámara (reportado). Ahora el polígono va en uniformes y cada árbol
// calcula en el vertex shader su distancia firmada al borde: se va aplastando
// a medida que el borde le pasa por encima —de pleno si la copa entera cae
// dentro, a medias si solo la roza— en el mismo cuadro, sin tocar búferes.
// `uAplastar` (0..1) anima el encendido y apagado de todo el aplastado.
export const MAX_ANILLO = 128;
// Tramos de TUBERÍA (pares de puntos: a, b, a, b…): el bosque y el pasto a su lado se acuestan en
// un corredor angosto (pedido: «las tuberías también deberían deformar el césped o árboles»).
export const MAX_TUBO = 48;
export const APLASTADO_GLSL = /* glsl */ `
uniform vec2 uAnillo[${MAX_ANILLO}];
uniform int uNAnillo;
uniform vec4 uCajaAnillo;
uniform float uAplastar;
// El CLARO DEL EQUIPO: bomba, controlador y filas de paneles.
//
// El anillo de arriba es el contorno de la PARCELA, y el equipo casi
// siempre queda FUERA de él —se planta en el hueco de al lado del pozo,
// que es justo la gracia de buscarle un sitio despejado—. Así que el
// bosque seguía de pie justo encima de los paneles y se los comía.
// Reportado tal cual, con captura: "el área donde están los paneles no
// deforma en shader los árboles como lo hace la geometría del cultivo,
// básicamente el bosque se lo traga".
//
// Va como DISCO (xy = centro, z = radio, todo en metros del origen local de
// la capa) y no como segundo polígono: la zona del equipo es un rectángulo
// pequeño, y un disco que lo cubra entero cuesta tres flotantes y dos
// líneas, contra otros 128 vec2 y otro bucle. Radio 0 lo apaga, que es el
// caso de siempre (sin riego calculado no hay equipo que despejar).
//
// OJO: sin comillas invertidas en los comentarios de aquí abajo — todo
// este bloque vive dentro de un template literal de JS, así que una
// comilla invertida CIERRA la cadena y rompe el archivo al parsearlo.
uniform vec3 uDisco;
uniform vec2 uTubo[${MAX_TUBO}];
uniform int uNTubo;
float aplastado(vec2 c, float r) {
    if (uAplastar <= 0.0) return 0.0;
    // El corredor de la tubería (1.5 m a cada lado): del todo si el tronco cae en él, y a medias
    // mientras su copa alcance el tubo, con el radio topado a 6 m para no abrir una brecha ancha.
    float apT = 0.0;
    // Acotado y en positivo: con un radio en cero o negativo (impostores acostados de lejos) los
    // bordes del smoothstep quedaban invertidos (resultado indefinido) y se acostaban TODOS.
    float rt = clamp(abs(r), 0.5, 6.0);
    for (int i = 0; i < ${MAX_TUBO}; i += 2) {
        if (i + 1 >= uNTubo) break;
        vec2 a = uTubo[i];
        vec2 ab = uTubo[i + 1] - a;
        float t = clamp(dot(c - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
        float dt = length(c - (a + ab * t)) - 1.5;
        apT = max(apT, uAplastar * (1.0 - smoothstep(0.0, rt, dt)));
    }
    // El disco primero: es una prueba de dos restas, y cuando cae dentro
    // ya no hace falta recorrer el anillo.
    float ap = 0.0;
    if (uDisco.z > 0.0) {
        float dd = length(c - uDisco.xy) - uDisco.z;
        ap = uAplastar * (1.0 - smoothstep(-0.5 * r, r, dd));
        if (ap >= uAplastar) return ap;
    }
    ap = max(ap, apT);
    if (uNAnillo < 3) return ap;
    if (c.x < uCajaAnillo.x - r || c.x > uCajaAnillo.z + r
        || c.y < uCajaAnillo.y - r || c.y > uCajaAnillo.w + r) return ap;
    bool dentro = false;
    float d2 = 1e20;
    for (int i = 0; i < ${MAX_ANILLO}; i++) {
        if (i >= uNAnillo) break;
        vec2 a = uAnillo[i == 0 ? uNAnillo - 1 : i - 1];
        vec2 b = uAnillo[i];
        if ((b.y > c.y) != (a.y > c.y) && c.x < (a.x - b.x) * (c.y - b.y) / (a.y - b.y) + b.x) dentro = !dentro;
        vec2 ab = b - a;
        float t = clamp(dot(c - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
        vec2 e = c - (a + ab * t);
        d2 = min(d2, dot(e, e));
    }
    float d = dentro ? -sqrt(d2) : sqrt(d2);
    // Copa dentro (d ≤ −r/2): del todo. Rozando (d hasta +r): a medias.
    // Se toma el MÁXIMO con el disco: manda la región que más aplaste, así
    // que un árbol en el solape no se levanta a medias por promediar dos
    // fuentes.
    return max(ap, uAplastar * (1.0 - smoothstep(-0.5 * r, r, d)));
}`;

// ── Luz y sombra de lejos, casi gratis ──────────────────────────────────
//
// Pedido: «a larga distancia se ve plano porque dejan de tener iluminación y sombras». La foto del
// atlas SÍ trae la luz (se hornea con las luces de la escena), pero de lejos se lee en un mip chico:
// el promedio de la cara al sol y la de sombra da un verde parejo, y la copa se vuelve una mancha.
// Aquí, por píxel y sin leer nada más: la copa como ESFERA (normal analítica desde `vEsfera`, con
// los vectores de pantalla y el ojo) iluminada con las MISMAS luces que la geometría (Lambert), y
// dividida entre el promedio de esa esfera para no cambiar el tono medio: solo reparte luz y sombra.
// Más oclusión en el pie (de lado) y un poco más de luz en los árboles altos. Entra con el nivel de
// mip (de cerca la foto ya tiene su detalle: nada cambia) y cuesta unas sumas por píxel.
const LUZ_LEJOS_GLSL = /* glsl */ `
float mediaDisco(float vl) { return vl >= 0.0 ? 0.212 + 0.455 * vl : 0.212 * (1.0 + vl); }
vec3 luzLejos(float mip, vec2 esfera) {
    float w = smoothstep(0.75, 2.75, mip) * 0.85;
    if (w <= 0.0) return vec3(1.0);
    vec2 e = esfera / max(1.0, length(esfera));
    vec3 v = normalize(vAlOjo);
    vec3 n = normalize(uDerecha * e.x + uArriba * e.y + v * sqrt(max(0.0, 1.0 - dot(e, e))));
    float luz = uLuzAmb + uLuzInt.x * max(dot(n, uLuzDir[0]), 0.0) + uLuzInt.y * max(dot(n, uLuzDir[1]), 0.0);
    float media = uLuzAmb + uLuzInt.x * mediaDisco(dot(v, uLuzDir[0])) + uLuzInt.y * mediaDisco(dot(v, uLuzDir[1]));
    float f = clamp(luz / max(media, 1e-3), 0.55, 1.45);
    // Oclusión en el pie (solo de lado: desde arriba no se ve el pie) y tono por altura.
    f *= mix(1.0, mix(0.78, 1.0, smoothstep(0.02, 0.25, vPie)), 1.0 - vCenital);
    f *= mix(0.94, 1.06, clamp((vAlto - 5.0) / 15.0, 0.0, 1.0));
    return vec3(mix(1.0, f, w));
}`;

const VERTEX = /* glsl */ `
attribute vec3 aCentro;   // pie del árbol (x, suelo, z)
attribute vec3 aTam;      // radio de copa, alto, giro
attribute vec2 aVida;     // inicio (s) y modo de la animación, ver VIDA_GLSL
uniform float uReloj;
uniform float uAchatado;
${VIDA_GLSL}
${APLASTADO_GLSL}
${DOBLEZ_GLSL}
${BRUMA_VERT}
attribute float aCelda;   // columna del atlas
attribute vec3 aColor;    // tinte por árbol (el mismo que la geometría)
// Detalle por banda (BAJA_* en arbolesCapa3d.js). 0: completo. 1: medio, una
// sola foto lateral sin mezclar ángulos. 2: lejos, ACOSTADO en el suelo con
// la foto cenital (pedido: "los últimos pegados al suelo"): de pie, en el
// horizonte se apilaban cientos de rectángulos uno detrás de otro (sobredibujo);
// en el suelo ocupan unos pocos píxeles y no se tapan entre sí.
attribute float aBaja;
uniform vec3 uDerecha;
uniform vec3 uArriba;
uniform vec3 uOjo;
uniform vec2 uCeldas;     // columnas del atlas, filas totales
uniform float uFilasBloque;
varying vec2 vUvLat;
varying vec2 vUvLat2;
varying float vGiroMezcla;
varying vec2 vUvCen;
varying float vCenital;
varying vec3 vColor;
// Luz y sombra BARATAS de lejos (ver LUZ_LEJOS_GLSL): coordenadas de la copa como esfera (−1..1 en
// pantalla), hacia dónde está el ojo, altura en la foto (0 = pie) y alto del árbol.
varying vec2 vEsfera;
varying vec3 vAlOjo;
varying float vPie;
varying float vAlto;
// La sombra de contacto: xy = posición en el disco (−1..1); z = 1 si este vértice es de la sombra.
varying vec3 vSombra;
// Bosquecillo (masa, ver copasDeMasa): x = copas (1 = árbol suelto), y = posición en el rectángulo
// (0..1) a lo ancho, z = a lo alto, w = altura del pie en la foto (0..1).
varying vec4 vMasa;
// Celda base de la masa: especie × variantes, variante, y las dos filas de azimut.
varying vec4 vCeldaMasa;
uniform float uVariantes;
const float ASPECTO_LADO = ${ASPECTO_LADO.toFixed(3)};
const float MAX_COPAS = ${MAX_COPAS_MASA.toFixed(1)};
const float ANCHO = ${ANCHO_ENCUADRE.toFixed(4)};
const float BASE = ${BASE_ENCUADRE.toFixed(4)};
const float TECHO = ${TECHO_ENCUADRE.toFixed(4)};
const float SEN_E = ${SEN_E.toFixed(6)};
const float COS_E = ${COS_E.toFixed(6)};
const float AZIMUTS = ${AZIMUTS.toFixed(1)};
void main() {
    vBruma = brumaDe(aCentro, uOjo); // la bruma por distancia de todo el sprite (mapa/bruma.js)
    // Ya opaca la bruma (mapa/bruma.js): invisible, no se rasteriza.
    if (brumaFuera(aCentro, uOjo)) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec3 vida3 = escalaVida3();
    float vida = vida3.x;
    float ap = aplastado(aCentro.xz, aTam.x);
    // El ancho baja con ap²: dentro de la parcela (ap = 1) desaparece del todo
    // —la vista cenital no deja una mancha de copa en el suelo— y el que el
    // borde solo roza queda achatado pero reconocible.
    vec3 tam = vec3(aTam.x * vida * (1.0 - ap * ap), aTam.y * vida3.y * uAchatado * (1.0 - ap), aTam.z);
    vSombra = vec3(0.0);
    vMasa = vec4(1.0, 0.0, 0.0, 0.0);
    vCeldaMasa = vec4(0.0);
    vEsfera = vec2(0.0);
    vAlOjo = vec3(0.0, 1.0, 0.0);
    vPie = 1.0;
    vAlto = aTam.y;
    if (position.z > 0.5) {
        // SOMBRA DE CONTACTO en el mismo dibujo (4 vértices más por árbol, ver geometriaImpostor):
        // un disco suave corrido lejos del sol, como la de los árboles cercanos, a ras del suelo y
        // sin mapa de sombras (un cuadro con un degradado radial). Un poco más chica que la de los
        // cercanos (SOMBRA_POR_COPA = 1.08): la copa de foto, de pie, tapa menos suelo que la de
        // volumen y el disco asomaba como un charco gris. Zacate y matas (aBaja .25): 0.7 × 0.85.
        float rS = aTam.x * vida * (1.0 - ap * ap) * (fract(aBaja) > 0.1 ? 0.6 : 0.9);
        vec2 xy = position.xy * 2.0 * rS;
        vec3 pS = aCentro + vec3(xy.x + 0.22 * rS, 0.35, xy.y + 0.22 * rS);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pS, 1.0);
        vSombra = vec3(position.xy * 2.0, 1.0);
        vUvLat = vec2(0.0); vUvLat2 = vec2(0.0); vUvCen = vec2(0.0);
        vGiroMezcla = 0.0; vCenital = 1.0; vColor = vec3(1.0);
        return;
    }
    // Copas del bosquecillo, con el tamaño QUIETO del dato (no cambia al nacer ni al aplastar).
    float copas = clamp(floor(aTam.x / (ASPECTO_LADO * max(aTam.y, 0.05)) + 0.5), 1.0, MAX_COPAS);
    // El octágono corta las esquinas, y en un bosquecillo ahí hay copas: cuadrado completo.
    vec2 pos = copas > 1.5 ? sign(position.xy) * 0.5 : position.xy;
    vec2 q = pos + 0.5;
    float ancho = 2.0 * ANCHO * tam.x;
    // Radio de CADA copa (el ancho total sigue siendo el de la masa).
    float rCopa = tam.x / copas;
    float col = mod(aCelda, uCeldas.x);
    float fila0 = floor(aCelda / uCeldas.x) * uFilasBloque;
    vUvCen = vec2((col + q.x) / uCeldas.x, (fila0 + AZIMUTS + q.y) / uCeldas.y);
    vColor = aColor;
    if (aBaja > 1.5) {
        // Acostado: la copa vista desde arriba, girada con su giro (si no,
        // todas iguales), medio metro sobre el suelo como la sombra.
        float c = cos(aTam.z);
        float s = sin(aTam.z);
        vec2 xy = pos * ancho;
        vec3 pSuelo = aCentro + vec3(c * xy.x - s * xy.y, 0.5, s * xy.x + c * xy.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pSuelo, 1.0);
        vUvLat = vUvCen;
        vUvLat2 = vUvCen;
        vGiroMezcla = 0.0;
        vCenital = 1.0;
        vEsfera = pos * 2.0 * ANCHO;
        return;
    }
    vec3 medio = aCentro + vec3(0.0, tam.y * 0.5, 0.0);
    // Qué tan desde arriba lo ve la cámara: seno de la elevación. La foto
    // lateral es de 30° (0.5); a partir de ~50° se va pasando a la cenital.
    float cenital = smoothstep(0.75, 0.97, normalize(uOjo - medio).y);
    // Lateral: pivote en el pie, la foto va de su base a su techo a lo largo
    // del "arriba" de pantalla (con el alto y el radio de ESTE árbol).
    // En un bosquecillo, con el radio de cada copa (su profundidad hacia la cámara).
    float vLat0 = BASE * COS_E * tam.y - ANCHO * SEN_E * rCopa;
    float vLat1 = TECHO * COS_E * tam.y + ANCHO * SEN_E * rCopa;
    float vLat = mix(vLat0, vLat1, q.y);
    // Cenital: la copa vista desde arriba, a la altura de la copa.
    float vCen = pos.y * ancho;
    vec3 p = aCentro + vec3(0.0, tam.y * 0.7 * cenital, 0.0)
        + uDerecha * (pos.x * ancho) + uArriba * mix(vLat, vCen, cenital);
    // Inercia de la cámara y viento (mapa/estilo3d.js): la punta se va, el pie no.
    p.xz += doblez(p.y - aCentro.y, tam.y, fract(dot(aCentro.xz, vec2(0.0731, 0.0419))), 1.0, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    // La copa como ESFERA en pantalla: de lado, centrada a ~0.62 del alto y con radio vertical del
    // radio de copa (más su escorzo); desde arriba, el disco de radio de copa. Lineal en el cuadro,
    // así que el rasterizado la interpola exacta.
    float rC = max(rCopa, 0.05);
    vec2 esfLat = vec2(pos.x * ancho / rC, (vLat - 0.62 * COS_E * tam.y) / (rC * (COS_E + SEN_E)));
    vEsfera = mix(esfLat, pos * 2.0 * ANCHO, cenital);
    vAlOjo = normalize(uOjo - medio);
    vPie = q.y;

    // Azimut de la cámara visto desde el árbol, en cuartos de vuelta: se
    // mezclan las dos fotos laterales más cercanas. Sin giros ni espejos: la
    // luz va horneada y girar la foto giraría también el lado del sol. La
    // variedad la ponen especie, variante, tamaño y tinte.
    vec3 d = uOjo - medio;
    float f = mod(atan(d.x, d.z) / 6.2831853 * AZIMUTS + AZIMUTS, AZIMUTS);
    float k0 = floor(f);
    float k1 = mod(k0 + 1.0, AZIMUTS);
    // Medio: la foto más cercana sin mezclar (una lectura del atlas, no dos).
    vGiroMezcla = aBaja > 0.5 ? step(0.5, f - k0) : smoothstep(0.3, 0.7, f - k0);
    vUvLat = vec2((col + q.x) / uCeldas.x, (fila0 + k0 + q.y) / uCeldas.y);
    vUvLat2 = vec2((col + q.x) / uCeldas.x, (fila0 + k1 + q.y) / uCeldas.y);
    vCenital = cenital;
    if (copas > 1.5) {
        // Bosquecillo: el fragmento arma la celda de cada copa (ver FRAGMENT). Con la foto más
        // cercana, sin mezclar azimuts (una lectura).
        float variante = mod(aCelda, uVariantes);
        vMasa = vec4(copas, q.x, q.y, -vLat0 / max(vLat1 - vLat0, 1e-4));
        vCeldaMasa = vec4(aCelda - variante, variante, vGiroMezcla > 0.5 ? k1 : k0, 0.0);
    }
}`;

// En pantallas TÁCTILES el color va en `mediump` (en iPhone y en las GPU de Android, la mitad de
// costo por píxel); las coordenadas del atlas siguen en `highp` (en 16 bits las fotos temblarían).
// Solo el fragment shader: en el vertex las posiciones en metros saltarían de a metro.
const FRAGMENT = /* glsl */ `${GAMA.tactil ? 'precision mediump float;' : ''}
uniform float uIndustrial;
uniform vec3 uTonoBajo;
uniform vec3 uTonoAlto;
uniform sampler2D uAtlas;
uniform highp vec2 uTexeles;
varying highp vec2 vUvLat;
varying highp vec2 vUvLat2;
varying float vGiroMezcla;
varying highp vec2 vUvCen;
varying float vCenital;
varying vec3 vColor;
varying vec2 vEsfera;
varying vec3 vAlOjo;
varying float vPie;
varying float vAlto;
varying vec3 vSombra;
varying highp vec4 vMasa;
varying highp vec4 vCeldaMasa;
uniform highp float uVariantes;
uniform highp vec2 uCeldas;
uniform highp float uFilasBloque;
// highp explícito: en táctil este shader va en mediump y un uniforme compartido con el de vértices
// tiene que tener la misma precisión en los dos (si no, el programa no enlaza).
uniform highp vec3 uDerecha;
uniform highp vec3 uArriba;
uniform vec3 uLuzDir[2];
uniform vec2 uLuzInt;       // intensidad de la clave y del relleno (las de la escena)
uniform float uLuzAmb;      // la del ambiente
uniform float uSombra;      // opacidad de la sombra (la de los cercanos, con la inclinación)
uniform vec3 uColorSombra;
uniform vec4 uRim;
uniform float uRimDuro;
${BRUMA_FRAG}
${LUZ_LEJOS_GLSL}
float nivelMip(vec2 uv) {
    vec2 p = uv * uTexeles;
    vec2 dx = dFdx(p);
    vec2 dy = dFdy(p);
    return max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
}
void main() {
    if (vSombra.z > 0.5) {
        // La sombra de contacto: plena en el centro y se desvanece hacia el borde (más suave que el
        // disco de los cercanos, geometriaSombra en arbolesCopa.js), sin leer el atlas.
        float a = (1.0 - smoothstep(0.3, 1.0, length(vSombra.xy))) * uSombra * (1.0 - vBruma);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColorSombra, a);
        #include <colorspace_fragment>
        return;
    }
    // Solo las fotos que de verdad se mezclan: el medio y el acostado leen
    // una. Los valores son constantes en cada rectángulo, así que la rama es
    // la misma para todo el cuadro de píxeles (las derivadas siguen bien).
    vec4 t;
    float mip;
    vec2 esfera = vEsfera;
    if (vMasa.x > 1.5 && vCenital < 0.999) {
        // BOSQUECILLO (ver copasDeMasa): la copa j del rectángulo es la variante j siguiente, un poco
        // más alta o más baja (escalada desde su pie). El nivel de mip sale de la coordenada
        // CONTINUA: con la cortada, en la unión de dos copas el cuadro de 2×2 píxeles saltaba de
        // celda y leía un mip altísimo (una raya).
        // highp: son coordenadas del atlas (en táctil el resto del fragmento va en mediump).
        highp float j = floor(vMasa.y * vMasa.x);
        highp float u = fract(vMasa.y * vMasa.x);
        highp float celda = vCeldaMasa.x + mod(vCeldaMasa.y + j, uVariantes);
        highp float col = mod(celda, uCeldas.x);
        highp float fila = floor(celda / uCeldas.x) * uFilasBloque + vCeldaMasa.z;
        highp float escala = 1.0 - 0.07 * mod(j + vCeldaMasa.y, 3.0);
        highp float v = vMasa.w + (vMasa.z - vMasa.w) / escala;
        highp vec2 continua = vec2(vMasa.y * vMasa.x, vMasa.z) / uCeldas;
        vec2 dx = dFdx(continua), dy = dFdy(continua);
        vec4 lat = (v < 0.0 || v > 1.0) ? vec4(0.0)
            : textureGrad(uAtlas, vec2((col + u) / uCeldas.x, (fila + v) / uCeldas.y), dx, dy);
        t = vCenital < 0.001 ? lat : mix(lat, texture2D(uAtlas, vUvCen), vCenital);
        mip = vCenital < 0.5 ? max(0.0, 0.5 * log2(max(dot(dx * uTexeles, dx * uTexeles), dot(dy * uTexeles, dy * uTexeles)))) : nivelMip(vUvCen);
        esfera.x = mix(u - 0.5, vMasa.y - 0.5, vCenital) * ${(2 * ANCHO_ENCUADRE).toFixed(4)};
    } else {
    if (vCenital > 0.999) t = texture2D(uAtlas, vUvCen);
    else {
        vec4 lat = vGiroMezcla < 0.001 ? texture2D(uAtlas, vUvLat)
            : vGiroMezcla > 0.999 ? texture2D(uAtlas, vUvLat2)
            : mix(texture2D(uAtlas, vUvLat), texture2D(uAtlas, vUvLat2), vGiroMezcla);
        t = vCenital < 0.001 ? lat : mix(lat, texture2D(uAtlas, vUvCen), vCenital);
    }
    mip = nivelMip(vCenital < 0.5 ? vUvLat : vUvCen);
    }
    float alfa = t.a * (1.0 + mip * 0.5);
    if (alfa < 0.5) discard;
    gl_FragColor = vec4(t.rgb * vColor * luzLejos(mip, esfera), 1.0);
    // Borde de luz (el de mapa/estilo3d.js) en la orilla de la copa vista como esfera, más arriba que
    // abajo: despega la copa del suelo también de lejos. La foto del atlas se hornea sin él.
    float orilla = smoothstep(0.55, 1.0, length(esfera)) * mix(0.55, 1.0, smoothstep(0.2, 0.9, vPie));
    orilla = mix(orilla, step(0.8, orilla) * 0.8, uRimDuro);
    gl_FragColor.rgb += mix(uRim.rgb, gl_FragColor.rgb * 1.6, 0.35) * uRim.a * orilla * 0.7;
    #include <colorspace_fragment>
    // Tema industrial: monocromo (ver GLSL_INDUSTRIAL en arbolesCapa3d.js).
    float l = clamp(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.05, 0.0, 1.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uTonoBajo, uTonoAlto, l), uIndustrial);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uBrumaColor, vBruma); // la bruma, al final (mapa/bruma.js)
}`;

/** Material de los impostores. `atlas` se asigna al hornear. */
export function materialImpostor(celdas) {
    const { columnas, bloques, ancho, alto } = dimensionesAtlas(celdas);
    return new THREE.ShaderMaterial({
        uniforms: {
            uAtlas: { value: null },
            uTexeles: { value: new THREE.Vector2(ancho, alto) },
            uCeldas: { value: new THREE.Vector2(columnas, bloques * FILAS_ATLAS) },
            uFilasBloque: { value: FILAS_ATLAS },
            uVariantes: { value: 1 }, // variantes por especie en el atlas: la fija la capa
            uDerecha: { value: new THREE.Vector3(1, 0, 0) },
            uArriba: { value: new THREE.Vector3(0, 0, -1) },
            uOjo: { value: new THREE.Vector3(0, 1e6, 0) },
            uReloj: { value: 0 },
            uAchatado: { value: 1 },
            uIndustrial: { value: 0 },
            uTonoBajo: { value: new THREE.Color('#2a2c30') },
            uTonoAlto: { value: new THREE.Color('#b9bbbf') },
            // Las luces de la escena (las fija la capa al construir) y la sombra de contacto.
            uLuzDir: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] },
            uLuzInt: { value: new THREE.Vector2(1, 0) },
            uLuzAmb: { value: 0.3 },
            uSombra: { value: 0 },
            uColorSombra: { value: new THREE.Color(0x1a2413) },
            // Los compartidos del estilo (resorte, doblez, borde de luz): por referencia.
            uResorte: U.uResorte, uInercia: U.uInercia, uViento: U.uViento, uRim: U.uRim, uRimDuro: U.uRimDuro,
            uBruma: BRUMA.uBruma, uBrumaColor: BRUMA.uBrumaColor, uCorte: BRUMA.uCorte,
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        // Opaco (sigue en la lista opaca, con su prueba de profundidad temprana) pero con mezcla: la
        // copa sale con alfa 1 (igual que antes) y solo la sombra de contacto se mezcla con el suelo.
        // El alfa se compone premultiplicado (One): así también queda bien en el búfer chico de
        // mapa/dibujoABaja.js, que lo pega como color premultiplicado.
        transparent: false,
        // De los dos lados: la sombra va acostada en el suelo y, según el giro, su cara queda de
        // espaldas a la cámara. La copa siempre mira a la cámara: no cambia nada para ella.
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
}

/** Geometría instanciada con `reserva` plazas: un cuadrado de lado 1 centrado. */
export function geometriaImpostor(reserva) {
    // OCTÁGONO inscrito en el cuadrado (técnica de impostores de silueta ajustada): las esquinas del
    // cuadrado siempre son transparentes y cada píxel suyo corría el shader solo para descartarse
    // (`discard`), que en las GPU de teléfono (iPhone, Mali, Adreno) apaga además la escritura
    // temprana de profundidad. ~17 % menos píxeles por árbol lejano; la textura no cambia (las UV
    // salen lineales de la posición, ver `q` en VERTEX).
    const g = new THREE.InstancedBufferGeometry();
    const a = 0.5 * (Math.SQRT2 - 1);
    // Y 4 vértices más (z = 1) para la SOMBRA DE CONTACTO en el suelo, en el mismo dibujo (ver VERTEX).
    // Primero la sombra: el pie de la copa se pinta encima de la suya.
    g.setAttribute('position', new THREE.Float32BufferAttribute([
        -a, -0.5, 0, a, -0.5, 0, 0.5, -a, 0, 0.5, a, 0, a, 0.5, 0, -a, 0.5, 0, -0.5, a, 0, -0.5, -a, 0,
        -0.5, -0.5, 1, 0.5, -0.5, 1, 0.5, 0.5, 1, -0.5, 0.5, 1,
    ], 3));
    g.setIndex([8, 9, 10, 8, 10, 11, 0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    const instanciado = (n) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(reserva * n), n);
        a.setUsage(THREE.DynamicDrawUsage);
        return a;
    };
    g.setAttribute('aCentro', instanciado(3));
    g.setAttribute('aTam', instanciado(3));
    g.setAttribute('aVida', instanciado(2));
    g.setAttribute('aCelda', instanciado(1));
    g.setAttribute('aColor', instanciado(3));
    g.setAttribute('aBaja', instanciado(1));
    g.instanceCount = 0;
    return g;
}
