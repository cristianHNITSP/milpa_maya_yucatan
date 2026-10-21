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
export const VIDA_GLSL = /* glsl */ `
float escalaVida() {
    float q = clamp((uReloj - aVida.x) / ${(DURACION_VIDA_MS / 1000).toFixed(3)}, 0.0, 1.0);
    if (aVida.y > 0.5) return 1.0 - pow(1.0 - q, 3.0);
    if (aVida.y < -0.5) return pow(1.0 - q, 3.0);
    return 1.0;
}`;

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
float aplastado(vec2 c, float r) {
    if (uAplastar <= 0.0) return 0.0;
    // El disco primero: es una prueba de dos restas, y cuando cae dentro
    // ya no hace falta recorrer el anillo.
    float ap = 0.0;
    if (uDisco.z > 0.0) {
        float dd = length(c - uDisco.xy) - uDisco.z;
        ap = uAplastar * (1.0 - smoothstep(-0.5 * r, r, dd));
        if (ap >= uAplastar) return ap;
    }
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

const VERTEX = /* glsl */ `
attribute vec3 aCentro;   // pie del árbol (x, suelo, z)
attribute vec3 aTam;      // radio de copa, alto, giro
attribute vec2 aVida;     // inicio (s) y modo de la animación, ver VIDA_GLSL
uniform float uReloj;
uniform float uAchatado;
${VIDA_GLSL}
${APLASTADO_GLSL}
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
const float ANCHO = ${ANCHO_ENCUADRE.toFixed(4)};
const float BASE = ${BASE_ENCUADRE.toFixed(4)};
const float TECHO = ${TECHO_ENCUADRE.toFixed(4)};
const float SEN_E = ${SEN_E.toFixed(6)};
const float COS_E = ${COS_E.toFixed(6)};
const float AZIMUTS = ${AZIMUTS.toFixed(1)};
void main() {
    float vida = escalaVida();
    float ap = aplastado(aCentro.xz, aTam.x);
    // El ancho baja con ap²: dentro de la parcela (ap = 1) desaparece del todo
    // —la vista cenital no deja una mancha de copa en el suelo— y el que el
    // borde solo roza queda achatado pero reconocible.
    vec3 tam = vec3(aTam.x * vida * (1.0 - ap * ap), aTam.y * vida * uAchatado * (1.0 - ap), aTam.z);
    vec2 q = position.xy + 0.5;
    float ancho = 2.0 * ANCHO * tam.x;
    float col = mod(aCelda, uCeldas.x);
    float fila0 = floor(aCelda / uCeldas.x) * uFilasBloque;
    vUvCen = vec2((col + q.x) / uCeldas.x, (fila0 + AZIMUTS + q.y) / uCeldas.y);
    vColor = aColor;
    if (aBaja > 1.5) {
        // Acostado: la copa vista desde arriba, girada con su giro (si no,
        // todas iguales), medio metro sobre el suelo como la sombra.
        float c = cos(aTam.z);
        float s = sin(aTam.z);
        vec2 xy = position.xy * ancho;
        vec3 pSuelo = aCentro + vec3(c * xy.x - s * xy.y, 0.5, s * xy.x + c * xy.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pSuelo, 1.0);
        vUvLat = vUvCen;
        vUvLat2 = vUvCen;
        vGiroMezcla = 0.0;
        vCenital = 1.0;
        return;
    }
    vec3 medio = aCentro + vec3(0.0, tam.y * 0.5, 0.0);
    // Qué tan desde arriba lo ve la cámara: seno de la elevación. La foto
    // lateral es de 30° (0.5); a partir de ~50° se va pasando a la cenital.
    float cenital = smoothstep(0.75, 0.97, normalize(uOjo - medio).y);
    // Lateral: pivote en el pie, la foto va de su base a su techo a lo largo
    // del "arriba" de pantalla (con el alto y el radio de ESTE árbol).
    float vLat = mix(BASE * COS_E * tam.y - ANCHO * SEN_E * tam.x,
                     TECHO * COS_E * tam.y + ANCHO * SEN_E * tam.x, q.y);
    // Cenital: la copa vista desde arriba, a la altura de la copa.
    float vCen = position.y * ancho;
    vec3 p = aCentro + vec3(0.0, tam.y * 0.7 * cenital, 0.0)
        + uDerecha * (position.x * ancho) + uArriba * mix(vLat, vCen, cenital);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);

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
}`;

const FRAGMENT = /* glsl */ `
uniform float uIndustrial;
uniform vec3 uTonoBajo;
uniform vec3 uTonoAlto;
uniform sampler2D uAtlas;
uniform vec2 uTexeles;
varying vec2 vUvLat;
varying vec2 vUvLat2;
varying float vGiroMezcla;
varying vec2 vUvCen;
varying float vCenital;
varying vec3 vColor;
float nivelMip(vec2 uv) {
    vec2 p = uv * uTexeles;
    vec2 dx = dFdx(p);
    vec2 dy = dFdy(p);
    return max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
}
void main() {
    // Solo las fotos que de verdad se mezclan: el medio y el acostado leen
    // una. Los valores son constantes en cada rectángulo, así que la rama es
    // la misma para todo el cuadro de píxeles (las derivadas siguen bien).
    vec4 t;
    if (vCenital > 0.999) t = texture2D(uAtlas, vUvCen);
    else {
        vec4 lat = vGiroMezcla < 0.001 ? texture2D(uAtlas, vUvLat)
            : vGiroMezcla > 0.999 ? texture2D(uAtlas, vUvLat2)
            : mix(texture2D(uAtlas, vUvLat), texture2D(uAtlas, vUvLat2), vGiroMezcla);
        t = vCenital < 0.001 ? lat : mix(lat, texture2D(uAtlas, vUvCen), vCenital);
    }
    float alfa = t.a * (1.0 + nivelMip(vCenital < 0.5 ? vUvLat : vUvCen) * 0.5);
    if (alfa < 0.5) discard;
    gl_FragColor = vec4(t.rgb * vColor, 1.0);
    #include <colorspace_fragment>
    // Tema industrial: monocromo (ver GLSL_INDUSTRIAL en arbolesCapa3d.js).
    float l = clamp(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.7, 0.0, 1.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uTonoBajo, uTonoAlto, l), uIndustrial);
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
            uDerecha: { value: new THREE.Vector3(1, 0, 0) },
            uArriba: { value: new THREE.Vector3(0, 0, -1) },
            uOjo: { value: new THREE.Vector3(0, 1e6, 0) },
            uReloj: { value: 0 },
            uAchatado: { value: 1 },
            uIndustrial: { value: 0 },
            uTonoBajo: { value: new THREE.Color('#2a2c30') },
            uTonoAlto: { value: new THREE.Color('#b9bbbf') },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
    });
}

/** Geometría instanciada con `reserva` plazas: un cuadrado de lado 1 centrado. */
export function geometriaImpostor(reserva) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
        -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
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
