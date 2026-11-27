// Cultivos a escala sobre los mecates pintados: una hilera de matas por surco
// (utils/cultivosSurcos.js), en 3D, con la altura y la separación reales del
// cultivo. Mismo esquema de capa custom que el contorno (trazadoCapa3d.js):
// origen local para no perder precisión, y la matriz de MapLibre en cada
// cuadro.
//
// Una instancia por TRAMO de hilera (~1 m), no por planta: 20 × 20 m de maíz
// son 25 surcos y ~400 tramos, contra 2000 plantas. Cada tramo son tres planos
// con matas dibujadas (atlas procedural: cañas con hojas y espiga, mata,
// rastrera) — el primer intento con prismas se leía como setos de caja.
// Prueba de profundidad normal: un árbol delante los tapa y ellos tapan el
// color del mecate, que va debajo (utils/ordenCapas.js).
//
// ── De cerca, cada planta con su modelo ─────────────────────────────────────
// Reportado: "no parece la mata de cultivo, parece un elemento 3D genérico".
// Cerca de la CÁMARA (por distancia real, no por un punto de la pantalla) cada planta es geometría real, instanciada
// por porte (utils/cultivosModelos.js), con su separación, giro y tamaño
// (`plantasDeSurcos`); más allá quedan los tramos. El reparto lo hace el
// shader con la distancia de cada instancia al ojo (`uOjoLod`, `uR1`, `uR2`), y
// en la GPU solo están las PLANTAS_CERCA más cercanas (según el aparato): con
// la parcela entera instanciada, la GPU procesaba los vértices de ~20 000
// matas por cuadro aunque el shader encogiera las lejanas. La selección se
// rehace cuando el ojo se mueve o gira lo bastante, no en cada cuadro; en la
// frontera las dos representaciones se funden (12 % del radio).
import { rendererDe, soltarRenderer, proyectarCamara } from '../../rendererCompartido.js';
import { dibujarABaja, enMovimiento, precompilarABaja } from '../../dibujoABaja.js';
import { precalentada } from '../../precalentar.js';
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { tramosDeSurcos, plantasDeSurcos, perfilDeCultivo, hilerasDeMecates, hexARgb } from './cultivosSurcos';
import { estiloVisual, onCambioEstiloVisual } from './estiloVisual';
import { modelosDePlanta, modelosSimplesDePlanta } from './cultivosModelos';
import { PLANTAS_CERCA, PLANTAS_MEDIA } from './capacidadDispositivo';
import { gobierno } from '../../gobernador.js';
import { cultivoPorId, cultivoPorNombre, SIN_USAR } from './cultivos';
import { perfEvento } from './perfLog';
import { lucesDeEscena, vestir, ojoDe, DURACION_RESORTE_S, U } from '../../estilo3d.js';
import { vestirBruma, BRUMA, BRUMA_VERT, BRUMA_FRAG, BRUMA_MEZCLA } from '../../bruma.js'; // la niebla por distancia del suelo (mapa/bruma.js)
import { ambienteDelCuadro, pedirLatido, vientoDespierto, vientoCps } from '../../latidoAmbiente.js';

// El lenguaje común (mapa/estilo3d.js) en las matas: degradado de la base a la punta, borde de luz,
// inercia y viento (más flexibles que un árbol) y, al aparecer la siembra, el resorte, cada mata un
// poco después que la anterior (por su semilla) como una ola.
const RETRASO_OLA_S = 0.18;
const vestirMata = (material, clave) => vestirBruma(vestir(material, {
    altura: 'position.y', clave,
    doblar: { h: 'mvPosition.y', alto: 'length(instanceMatrix[1].xyz)', fase: 'fract(dot(instanceMatrix[3].xz, vec2(0.37, 0.53)))', flex: '1.6' },
    nacer: `uEdadCultivo - aSemilla * ${RETRASO_OLA_S.toFixed(2)}`, decl: 'uniform float uEdadCultivo;',
}));

// Por debajo de este zoom un surco de 0.8 m no llega a un píxel: no se dibuja.
export const ZOOM_MIN_CULTIVOS = 16.5;
// Tres niveles, como un juego: CERCA modelo detallado (las PLANTAS_CERCA más
// próximas a la cámara), MEDIA modelo simple por planta (6-12 triángulos, las
// hileras siguen siendo hileras) y LEJOS los tramos, que solo quedan con poco
// zoom o en parcelas que pasan de PLANTAS_MEDIA. Los tramos de cerca se leían
// como paredes de caja con rayas (reportado con captura).
export const ZOOM_MIN_PLANTAS = 18.3;
export const ZOOM_MIN_MEDIA = 17.2;
// LOD por distancia REAL a la cámara (no a un punto de la pantalla): cada
// nivel se decide por cuántos píxeles mide 1 m de planta a esa distancia
// (focal / distancia). Más de PX_M_CERCA px/m → modelo detallado; más de
// PX_M_MEDIA → modelo simple; menos → tramos. Los radios en metros salen de la
// focal de la cámara (`_radiosLod`) y el shader solo compara distancias.
const PX_M_CERCA = 11;
const PX_M_MEDIA = 3.5;
// Selección de las PLANTAS_CERCA: se rehace solo si el ojo se movió, giró o cambió el radio.
const GIRO_RESELECCION_GRADOS = 12;
const PAUSA_RESELECCION_MS = 120;

// GLSL común: factor 0..1 de visibilidad por distancia al OJO (metros) para
// los tres niveles: 0 detallado, 1 simple, 2 tramos. El fundido es ancho
// proporcional al radio. Sin ramas por vértice más allá del nivel (constante).
const LOD_GLSL = /* glsl */ `
uniform vec3 uOjoLod;
uniform float uR1;
uniform float uR2;
uniform float uTramos;
float visibleLod(vec2 c, int nivel) {
    float d = distance(vec3(c.x, 0.0, c.y), uOjoLod);
    float s1 = smoothstep(uR1 - max(1.5, 0.12 * uR1), uR1, d);
    float s2 = smoothstep(uR2 - max(1.5, 0.12 * uR2), uR2, d);
    if (nivel == 0) return 1.0 - s1;
    if (nivel == 1) return s1 * (1.0 - s2);
    return s2;
}`;

const FORMAS = 3;          // columnas del atlas: caña alta, mata, rastrera
const LADO_ATLAS = 256;    // px por celda del atlas

/**
 * Atlas de matas, dibujado una vez en un canvas: FORMAS columnas × 2 filas
 * (fila 0 de perfil, fila 1 vista cenital). Rojo = luz de la hoja, verde =
 * máscara de espiga/flor/fruto, alfa = silueta. El color real lo pone el
 * shader con el de cada cultivo.
 */
function pintarAtlas() {
    const L = LADO_ATLAS;
    const lienzo = document.createElement('canvas');
    lienzo.width = L * FORMAS;
    lienzo.height = L * 2;
    const c = lienzo.getContext('2d');
    let semilla = 7;
    const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
    const hoja = (luz) => `rgb(${Math.round(150 + luz * 105)},0,0)`;
    const punta = 'rgb(200,255,0)';

    // ── Caña alta (maíz): cañas con hojas arqueadas y espiga ─────────────
    // La fila 0 va de ABAJO (v=0, suelo) a ARRIBA: el canvas crece hacia
    // abajo, así que se dibuja con y = L - altura.
    // Trazos GRUESOS a propósito: a z19-20 un tramo de 1.2 m son ~20 px en
    // pantalla y el mipmap funde las líneas finas en una banda (medido en el
    // arnés); con trazo grueso la silueta de caña y hoja sobrevive.
    for (let k = 0; k < 3; k++) {
        const x = L * (0.17 + k * 0.33 + (azar() - 0.5) * 0.06);
        const alto = L * (0.82 + azar() * 0.14);
        c.strokeStyle = hoja(0.25);
        c.lineWidth = 11;
        c.beginPath(); c.moveTo(x, L); c.lineTo(x, L - alto); c.stroke();
        for (let h = 0; h < 6; h++) {
            const y0 = L - alto * (0.2 + h * 0.12);
            const lado = h % 2 ? 1 : -1;
            const largo = L * (0.20 + azar() * 0.10) * (1 - h * 0.06);
            c.strokeStyle = hoja(0.45 + azar() * 0.4);
            c.lineWidth = 16 - h * 1.5;
            c.beginPath();
            c.moveTo(x, y0);
            c.quadraticCurveTo(x + lado * largo * 0.6, y0 - L * 0.10, x + lado * largo, y0 + L * 0.06);
            c.stroke();
        }
        c.strokeStyle = punta;
        c.lineWidth = 7;
        for (let e = -1; e <= 1; e++) {
            c.beginPath(); c.moveTo(x, L - alto); c.lineTo(x + e * 12, L - alto - L * 0.1); c.stroke();
        }
        // Mazorca.
        c.fillStyle = 'rgb(180,120,0)';
        c.beginPath(); c.ellipse(x + 12, L - alto * 0.45, 9, 24, 0.35, 0, Math.PI * 2); c.fill();
    }
    // Cenital de la caña: estrellas de hojas.
    for (let k = 0; k < 4; k++) {
        const cx = L * (0.12 + k * 0.25), cy = L + L * (0.5 + (azar() - 0.5) * 0.2);
        for (let h = 0; h < 7; h++) {
            const a = (h / 7) * Math.PI * 2 + azar();
            c.strokeStyle = hoja(0.4 + azar() * 0.5);
            c.lineWidth = 13;
            c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * L * 0.2, cy + Math.sin(a) * L * 0.2); c.stroke();
        }
    }

    // ── Mata (frijol, chile): domo de hojas pequeñas con flores/frutos ────
    const domo = (ox, oy, radioX, radioY, base, cuantas, tam) => {
        for (let h = 0; h < cuantas; h++) {
            const a = azar() * Math.PI, r = Math.sqrt(azar());
            const x = ox + Math.cos(a) * r * radioX * (azar() < 0.5 ? -1 : 1);
            const y = base - Math.sin(a) * r * radioY;
            c.fillStyle = azar() < 0.06 ? punta : hoja(0.25 + (1 - r) * 0.2 + azar() * 0.45);
            c.beginPath(); c.ellipse(x, y, tam, tam * 0.62, azar() * Math.PI, 0, Math.PI * 2); c.fill();
        }
    };
    for (let k = 0; k < 3; k++) domo(L + L * (0.18 + k * 0.32), 0, L * 0.17, L * 0.8, L, 90, L * 0.08);
    for (let k = 0; k < 3; k++) {
        const cx = L + L * (0.18 + k * 0.32), cy = L + L * 0.5;
        for (let h = 0; h < 120; h++) {
            const a = azar() * Math.PI * 2, r = Math.sqrt(azar()) * L * 0.2;
            c.fillStyle = azar() < 0.06 ? punta : hoja(0.3 + azar() * 0.6);
            c.beginPath(); c.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, L * 0.045, L * 0.028, a, 0, Math.PI * 2); c.fill();
        }
    }

    // ── Rastrera (calabaza): hojas anchas a ras de suelo, flores amarillas ─
    const hojaAncha = (x, y, r, luz) => {
        c.fillStyle = hoja(luz);
        for (let l = 0; l < 5; l++) {
            const a = -Math.PI / 2 + (l - 2) * 0.55;
            c.beginPath(); c.ellipse(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.5, r * 0.34, a, 0, Math.PI * 2); c.fill();
        }
    };
    for (let h = 0; h < 26; h++) {
        const x = 2 * L + azar() * L, y = L - azar() * L * 0.55;
        hojaAncha(x, y, L * (0.07 + azar() * 0.06), 0.3 + azar() * 0.6);
        if (azar() < 0.18) { c.fillStyle = punta; c.beginPath(); c.arc(x, y - L * 0.06, L * 0.025, 0, Math.PI * 2); c.fill(); }
    }
    for (let h = 0; h < 40; h++) {
        const x = 2 * L + L * (0.1 + azar() * 0.8), y = L + L * (0.1 + azar() * 0.8);
        hojaAncha(x, y, L * (0.08 + azar() * 0.07), 0.3 + azar() * 0.6);
        if (azar() < 0.15) { c.fillStyle = punta; c.beginPath(); c.arc(x, y, L * 0.03, 0, Math.PI * 2); c.fill(); }
    }
    // Rastrera: un calabazo de vez en cuando.
    for (let h = 0; h < 3; h++) {
        c.fillStyle = 'rgb(200,255,0)';
        c.beginPath(); c.ellipse(2 * L + L * (0.2 + azar() * 0.6), L - L * 0.07, L * 0.06, L * 0.045, 0, 0, Math.PI * 2); c.fill();
    }

    const tex = new THREE.CanvasTexture(lienzo);
    tex.colorSpace = THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 4;
    return tex;
}

/**
 * Mata normalizada: largo 1 en X (centrada), alto 1 en Y (base en 0). Dos
 * planos de perfil a lo largo del surco (a ±0.22 del eje, para que tenga
 * cuerpo al mirar en diagonal) y uno cenital a 0.8 de alto para cuando se mira
 * desde arriba. `aVista` dice qué fila del atlas usa cada plano.
 */
function geometriaMata() {
    const pos = [], uv = [], vista = [], idx = [];
    const quad = (v, fila) => {
        const b = pos.length / 3;
        for (const p of v) pos.push(...p);
        uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        vista.push(fila, fila, fila, fila);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    for (const z of [-0.22, 0.22]) quad([[-0.5, 0, z], [0.5, 0, z], [0.5, 1, z], [-0.5, 1, z]], 0);
    quad([[-0.5, 0.8, 0.36], [0.5, 0.8, 0.36], [0.5, 0.8, -0.36], [-0.5, 0.8, -0.36]], 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aVista', new THREE.Float32BufferAttribute(vista, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

function perfilDe(cultivo) {
    if (cultivo == null || cultivo === SIN_USAR) return null;
    const fila = typeof cultivo === 'number' ? cultivoPorId(cultivo) : cultivoPorNombre(cultivo);
    const nombre = fila?.nombre ?? (typeof cultivo === 'string' ? cultivo : null);
    return perfilDeCultivo(nombre, fila?.separacion_cintas_sugerida_m);
}

// ── Suelo labrado bajo las matas ──────────────────────────────────────
//
// Pedido: "como se ve el cultivo a nivel visual… algo más de videojuego,
// refinado". Debajo de las matas solo estaba la foto satelital con el color
// del mecate encima: las plantas flotaban sobre una mancha. Un juego de granja
// pinta TIERRA LABRADA: camellones claros bajo cada hilera y surcos oscuros
// entre ellas, orientados con la hilera y a su separación real (`surco` del
// perfil), en fase con las matas (`hilerasDeMecates`). Un toque del color del
// cultivo deja seguir leyendo qué mecate es de qué. En 'endfield', bandas
// duras de dos tonos, como el resto del estilo.
const VERT_SUELO = /* glsl */ `
attribute vec2 aPerp;
attribute float aSep;
attribute float aFase;
attribute vec3 aTinte;
uniform vec3 uOjo;
varying float vFila;
varying vec3 vTinte;
varying vec2 vXZ;
${BRUMA_VERT}
void main() {
    vBruma = brumaDe(position, uOjo);
    vFila = (dot(position.xz, aPerp) - aFase) / aSep;
    vTinte = aTinte;
    vXZ = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG_SUELO = /* glsl */ `
uniform float uEstilo;
${BRUMA_FRAG}
varying float vFila;
varying vec3 vTinte;
varying vec2 vXZ;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
    // 1 en el eje de la hilera (camellón), -1 a media separación (surco).
    float cresta = cos(fract(vFila) * 6.2831853);
    vec3 color;
    if (uEstilo > 0.5) {
        float banda = step(0.1, cresta);
        color = mix(vec3(0.23, 0.19, 0.16), vec3(0.42, 0.35, 0.28), banda);
        color = mix(color, vTinte, 0.16);
    } else {
        float c = smoothstep(-0.6, 0.95, cresta);
        // La cara del camellón que mira al sol, un poco más clara.
        float ladera = 0.08 * sin(fract(vFila) * 6.2831853);
        // Tierra con vida (mapa/estilo3d.js): el surco más profundo y fresco, el camellón cálido.
        color = mix(vec3(0.29, 0.2, 0.14), vec3(0.6, 0.44, 0.27), c) * (1.0 + ladera);
        // Grano de tierra: terrones de ~12 cm.
        color *= 0.9 + 0.2 * h(floor(vXZ * 8.0));
        color = mix(color, vTinte, 0.14);
    }
    gl_FragColor = vec4(color, 1.0);
    ${BRUMA_MEZCLA}
}`;

export class CapaCultivos3D {
    constructor() {
        this.id = 'cultivos-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._celdas = null;
        this._firma = null;
        this._malla = null;
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);
        const canvas = map.getCanvas();
        this._onLost = (e) => e.preventDefault();
        this._onRestored = () => { this._construir(this._gl); this._firma = null; this.actualizar(this._celdas); };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
        if (this._celdas) { this._firma = null; this.actualizar(this._celdas); }
        // El estilo visual solo cambia un uniforme del suelo: sin reconstruir.
        this._uEstiloSuelo ??= { value: 0 };
        this._quitarEstilo = onCambioEstiloVisual((e) => {
            this._uEstiloSuelo.value = e === 'endfield' ? 1 : 0;
            this.map?.triggerRepaint();
        });
    }

    onRemove() {
        this._quitarEstilo?.();
        clearTimeout(this._espera);
        const canvas = this.map?.getCanvas();
        canvas?.removeEventListener('webglcontextlost', this._onLost);
        canvas?.removeEventListener('webglcontextrestored', this._onRestored);
        this._soltarMalla();
        this._geo?.dispose();
        this._atlas?.dispose();
        this._material?.dispose();
        this._materialPlanta?.dispose();
        this._materialMedia?.dispose();
        for (const g of [...(this._modelos ?? []), ...(this._modelosSimples ?? [])]) g.dispose();
        soltarRenderer(this.renderer, this);
    }

    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        // Misma luz que los árboles: clave desde el NO (como el sombreado del
        // relieve) y un relleno frío opuesto. Ejes locales: X este, Y arriba,
        // Z sur.
        // La luz única de todo lo 3D (mapa/estilo3d.js).
        for (const luz of lucesDeEscena()) this.scene.add(luz);

        this._geo = geometriaMata();
        this._atlas?.dispose();
        this._atlas = pintarAtlas();
        // Recorte por alfa (sin mezcla): las matas se ordenan solas con la
        // profundidad, sin ordenar miles de instancias por distancia.
        this._material = new THREE.MeshLambertMaterial({
            map: this._atlas, alphaTest: 0.45, side: THREE.DoubleSide,
        });
        this._material.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', `#include <common>
${LOD_GLSL}
attribute vec3 aHoja;
attribute vec3 aPunta;
attribute vec3 aTinte;
attribute float aSemilla;
attribute float aForma;
attribute float aVista;
varying vec3 vHoja;
varying vec3 vPunta;`)
                .replace('#include <uv_vertex>', `#include <uv_vertex>
// Celda del atlas: columna por porte, fila por vista; el tramo de cada
// instancia se desplaza para que dos vecinos no repitan la misma mata.
// CanvasTexture voltea la Y: la mitad de ARRIBA del canvas (perfil) queda en
// v ∈ [0.5, 1] y la de abajo (cenital) en [0, 0.5].
vMapUv = vec2((fract(uv.x + aSemilla * 0.37) + aForma) / ${FORMAS}.0, (uv.y + 1.0 - aVista) / 2.0);`)
                .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed *= visibleLod(vec2(instanceMatrix[3][0], instanceMatrix[3][2]), 2) * uTramos;
vHoja = mix(aHoja, aTinte, 0.22) * (0.9 + 0.2 * aSemilla);
vPunta = aPunta;`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
varying vec3 vHoja;
varying vec3 vPunta;`)
                .replace('#include <map_fragment>', `vec4 atlas = texture2D( map, vMapUv );
diffuseColor.rgb = mix(vHoja * (0.45 + 0.75 * atlas.r), vPunta, atlas.g);
diffuseColor.a = atlas.a;`);
        };
        // uEdadCultivo: segundos desde que apareció la siembra (grande = ya crecida). Ver `render`.
        this._uniformesLod = { uOjoLod: { value: new THREE.Vector3() }, uR1: { value: 0 }, uR2: { value: 0 }, uTramos: { value: 1 }, uEdadCultivo: { value: 99 } };
        this._material.onBeforeCompile = ((previo) => (shader) => {
            Object.assign(shader.uniforms, this._uniformesLod);
            previo(shader);
        })(this._material.onBeforeCompile);
        vestirMata(this._material, 'tramo');

        // Plantas con modelo: sin textura, color por instancia con la luz y la
        // máscara de punta de cada vértice (`aCanal`). Dos materiales que solo
        // cambian de qué lado del radio de LOD se ven.
        for (const g of [...(this._modelos ?? []), ...(this._modelosSimples ?? [])]) g.dispose();
        this._modelos = modelosDePlanta();
        this._modelosSimples = modelosSimplesDePlanta();
        const materialPlanta = (nivel) => {
            const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
            mat.onBeforeCompile = (shader) => {
                Object.assign(shader.uniforms, this._uniformesLod);
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', `#include <common>
${LOD_GLSL}
attribute vec2 aCanal;
attribute vec3 aHoja;
attribute vec3 aPunta;
attribute vec3 aTinte;
attribute float aSemilla;
varying vec3 vColorPlanta;`)
                    .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed *= visibleLod(vec2(instanceMatrix[3][0], instanceMatrix[3][2]), ${nivel});
vec3 hojaP = mix(aHoja, aTinte, 0.18) * (0.88 + 0.24 * aSemilla);
// Luz propia de la hoja y algo de oclusión abajo: la base de la mata en sombra.
float sombraBase = 0.62 + 0.38 * clamp(position.y * 1.6, 0.0, 1.0);
vColorPlanta = mix(hojaP * (0.55 + 0.6 * aCanal.x) * sombraBase, aPunta, aCanal.y);`);
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', `#include <common>
varying vec3 vColorPlanta;`)
                    .replace('#include <map_fragment>', 'diffuseColor.rgb = vColorPlanta;');
            };
            mat.customProgramCacheKey = () => `planta-cultivo-${nivel}`;
            return vestirMata(mat, `planta-${nivel}`);
        };
        this._materialPlanta?.dispose();
        this._materialMedia?.dispose();
        this._materialPlanta = materialPlanta(0);
        this._materialMedia = materialPlanta(1);

        this.renderer = rendererDe(this.map, gl, this); // uno por mapa, compartido (mapa/rendererCompartido.js)
        this._malla = null;
        this._plantas = [];
        this._media = [];
    }

    _soltarMalla() {
        if (this._suelo) {
            this.scene?.remove(this._suelo);
            this._suelo.geometry.dispose();
            this._suelo.material.dispose();
            this._suelo = null;
        }
        for (const m of [...(this._plantas ?? []), ...(this._media ?? [])]) {
            if (!m) continue;
            this.scene?.remove(m);
            m.geometry.dispose();
        }
        this._plantas = [];
        this._media = [];
        this._todas = null;
        if (!this._malla) return;
        this.scene?.remove(this._malla);
        this._malla.geometry.dispose();
        this._malla = null;
    }

    /**
     * Todas las plantas de la parcela, precalculadas (matriz, colores) en
     * arrays planos, y una InstancedMesh por porte con hueco para
     * PLANTAS_CERCA. Lo que entra en la GPU lo decide `_seleccionarPlantas`.
     */
    _construirPlantas(celdas, o) {
        const plantas = plantasDeSurcos(celdas, perfilDe);
        this._todas = null;
        if (!plantas.length) return 0;
        const n = plantas.length;
        const t = {
            n, x: new Float32Array(n), z: new Float32Array(n), forma: new Uint8Array(n),
            mat: new Float32Array(n * 16), hoja: new Float32Array(n * 3), punta: new Float32Array(n * 3),
            tinte: new Float32Array(n * 3), semilla: new Float32Array(n), d2: new Float32Array(n),
        };
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const eje = new THREE.Vector3(0, 1, 0);
        const p = new THREE.Vector3();
        const s = new THREE.Vector3();
        const porForma = [0, 0, 0];
        for (let i = 0; i < n; i++) {
            const pl = plantas[i];
            const mc = MercatorCoordinate.fromLngLat({ lng: pl.lng, lat: pl.lat }, 0);
            t.x[i] = (mc.x - o.x) / this._escala;
            t.z[i] = (mc.y - o.y) / this._escala;
            t.forma[i] = Math.min(2, Math.max(0, pl.forma ?? 1));
            porForma[t.forma[i]]++;
            p.set(t.x[i], 0, t.z[i]);
            q.setFromAxisAngle(eje, pl.giro);
            s.set(pl.ancho * 2, pl.alto, pl.ancho * 2);
            m.compose(p, q, s);
            m.toArray(t.mat, i * 16);
            t.hoja.set(pl.color, i * 3);
            t.punta.set(pl.punta, i * 3);
            t.tinte.set(pl.tinte ?? pl.color, i * 3);
            t.semilla[i] = pl.semilla;
        }
        this._todas = t;
        porForma.forEach((cuantas, forma) => {
            const cap = Math.min(cuantas, PLANTAS_CERCA);
            if (!cap) { this._plantas[forma] = null; return; }
            const base = this._modelos[forma];
            const geo = new THREE.InstancedBufferGeometry();
            for (const nombre of ['position', 'normal', 'aCanal']) geo.setAttribute(nombre, base.attributes[nombre]);
            const attr = (tam) => new THREE.InstancedBufferAttribute(new Float32Array(cap * tam), tam).setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('aHoja', attr(3));
            geo.setAttribute('aPunta', attr(3));
            geo.setAttribute('aTinte', attr(3));
            geo.setAttribute('aSemilla', attr(1));
            const malla = new THREE.InstancedMesh(geo, this._materialPlanta, cap);
            malla.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            malla.count = 0;
            malla.frustumCulled = false;
            this.scene.add(malla);
            this._plantas[forma] = malla;
        });
        // Vista media: TODAS las plantas con el modelo simple, fijas (no se
        // reseleccionan). Si la parcela pasa del tope, se queda con tramos.
        if (n <= PLANTAS_MEDIA) {
            porForma.forEach((cuantas, forma) => {
                if (!cuantas) return;
                const base = this._modelosSimples[forma];
                const geo = new THREE.InstancedBufferGeometry();
                for (const nombre of ['position', 'normal', 'aCanal']) geo.setAttribute(nombre, base.attributes[nombre]);
                const hoja = new Float32Array(cuantas * 3), punta = new Float32Array(cuantas * 3);
                const tinte = new Float32Array(cuantas * 3), semilla = new Float32Array(cuantas);
                const malla = new THREE.InstancedMesh(geo, this._materialMedia, cuantas);
                let j = 0;
                for (let i = 0; i < n; i++) {
                    if (t.forma[i] !== forma) continue;
                    malla.instanceMatrix.array.set(t.mat.subarray(i * 16, i * 16 + 16), j * 16);
                    hoja.set(t.hoja.subarray(i * 3, i * 3 + 3), j * 3);
                    punta.set(t.punta.subarray(i * 3, i * 3 + 3), j * 3);
                    tinte.set(t.tinte.subarray(i * 3, i * 3 + 3), j * 3);
                    semilla[j] = t.semilla[i];
                    j++;
                }
                geo.setAttribute('aHoja', new THREE.InstancedBufferAttribute(hoja, 3));
                geo.setAttribute('aPunta', new THREE.InstancedBufferAttribute(punta, 3));
                geo.setAttribute('aTinte', new THREE.InstancedBufferAttribute(tinte, 3));
                geo.setAttribute('aSemilla', new THREE.InstancedBufferAttribute(semilla, 1));
                malla.frustumCulled = false;
                this.scene.add(malla);
                this._media.push(malla);
            });
        }
        this._focoPlantas = null;
        return n;
    }

    /**
     * Pasa a la GPU las PLANTAS_CERCA plantas más cercanas al OJO (a menos de
     * `radioMax` m) y que caen en la vista (con holgura), y devuelve el radio
     * real cubierto: lo que quede fuera lo dibuja el modelo simple o los tramos.
     * `m` = matriz del cuadro (local → clip).
     */
    _seleccionarPlantas(ex, ey, ez, radioMax, m) {
        const t = this._todas;
        if (!t) return 0;
        const r2 = radioMax * radioMax;
        const e = m.elements, H = 1.6;
        let dentro = 0;
        for (let i = 0; i < t.n; i++) {
            const x = t.x[i], z = t.z[i];
            const dx = x - ex, dz = z - ez;
            const d2 = dx * dx + dz * dz + ey * ey;
            t.d2[i] = Infinity;
            if (d2 > r2) continue;
            const w = e[3] * x + e[11] * z + e[15];
            if (w <= 0) continue;
            const cx = e[0] * x + e[8] * z + e[12], cy = e[1] * x + e[9] * z + e[13];
            if (Math.abs(cx) > H * w || Math.abs(cy) > H * w) continue;
            t.d2[i] = d2;
            dentro++;
        }
        let umbral = r2;
        if (dentro > PLANTAS_CERCA) {
            const cand = new Float32Array(dentro);
            let k = 0;
            for (let i = 0; i < t.n; i++) if (t.d2[i] !== Infinity) cand[k++] = t.d2[i];
            cand.sort();
            umbral = cand[PLANTAS_CERCA - 1];
        }
        const cuenta = [0, 0, 0];
        for (let i = 0; i < t.n; i++) {
            if (t.d2[i] > umbral) continue;
            const malla = this._plantas[t.forma[i]];
            const j = cuenta[t.forma[i]];
            if (!malla || j >= malla.instanceMatrix.count) continue;
            malla.instanceMatrix.array.set(t.mat.subarray(i * 16, i * 16 + 16), j * 16);
            const g = malla.geometry.attributes;
            g.aHoja.array.set(t.hoja.subarray(i * 3, i * 3 + 3), j * 3);
            g.aPunta.array.set(t.punta.subarray(i * 3, i * 3 + 3), j * 3);
            g.aTinte.array.set(t.tinte.subarray(i * 3, i * 3 + 3), j * 3);
            g.aSemilla.array[j] = t.semilla[i];
            cuenta[t.forma[i]] = j + 1;
        }
        this._plantas.forEach((malla, forma) => {
            if (!malla) return;
            malla.count = cuenta[forma];
            malla.instanceMatrix.needsUpdate = true;
            for (const nombre of ['aHoja', 'aPunta', 'aTinte', 'aSemilla']) malla.geometry.attributes[nombre].needsUpdate = true;
        });
        return Math.sqrt(umbral);
    }

    /** `celdas`: las de `mecatesPintados` (con `cultivoId`, `angulo`, `origen`). */
    actualizar(celdas) {
        this._celdas = celdas;
        if (!this.scene) return;
        const firma = (celdas ?? []).map((c) => `${c.clave}=${c.cultivoId}@${c.angulo ?? 0}${c.color}`).join('|');
        if (firma === this._firma) return;
        // Pintando mecates arrastrando llega un cambio por celda: la primera
        // siembra va en el acto y las siguientes se juntan (una reconstrucción
        // cada 150 ms como mucho) en vez de rehacer la parcela entera por cada
        // pincelada.
        if (this._malla && !this._forzar) {
            clearTimeout(this._espera);
            this._espera = setTimeout(() => { this._forzar = true; this.actualizar(this._celdas); this._forzar = false; }, 150);
            return;
        }
        clearTimeout(this._espera);
        this._firma = firma;
        const t0 = performance.now();
        // La siembra APARECE (no había nada): crece con el resorte. Repintar mecates no la rebota.
        if (!this._malla) this._tNacio = t0;
        this._soltarMalla();
        const tramos = tramosDeSurcos(celdas, perfilDe);
        if (!tramos.length) { this.map?.triggerRepaint(); return; }

        const o = MercatorCoordinate.fromLngLat({ lng: tramos[0].lng, lat: tramos[0].lat }, 0);
        this._origen = o;
        this._escala = o.meterInMercatorCoordinateUnits();

        const n = tramos.length;
        const geo = new THREE.InstancedBufferGeometry();
        geo.index = this._geo.index;
        for (const nombre of ['position', 'normal', 'uv', 'aVista']) geo.setAttribute(nombre, this._geo.attributes[nombre]);
        const hoja = new Float32Array(n * 3);
        const punta = new Float32Array(n * 3);
        const semilla = new Float32Array(n);
        const tinte = new Float32Array(n * 3);
        const forma = new Float32Array(n);
        const malla = new THREE.InstancedMesh(geo, this._material, n);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const eje = new THREE.Vector3(0, 1, 0);
        const p = new THREE.Vector3();
        const s = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
            const t = tramos[i];
            const mc = MercatorCoordinate.fromLngLat({ lng: t.lng, lat: t.lat }, 0);
            p.set((mc.x - o.x) / this._escala, 0, (mc.y - o.y) / this._escala);
            // Rotación sobre Y por el giro de la rejilla: +X local va a
            // (cos a, −sin a) en (este, sur), que es el eje de los surcos.
            q.setFromAxisAngle(eje, t.angulo);
            s.set(t.largo, t.alto, t.ancho);
            m.compose(p, q, s);
            malla.setMatrixAt(i, m);
            hoja.set(t.color, i * 3);
            punta.set(t.punta, i * 3);
            semilla[i] = t.semilla;
            tinte.set(t.tinte ?? t.color, i * 3);
            forma[i] = t.forma ?? 1;
        }
        geo.setAttribute('aHoja', new THREE.InstancedBufferAttribute(hoja, 3));
        geo.setAttribute('aPunta', new THREE.InstancedBufferAttribute(punta, 3));
        geo.setAttribute('aSemilla', new THREE.InstancedBufferAttribute(semilla, 1));
        geo.setAttribute('aTinte', new THREE.InstancedBufferAttribute(tinte, 3));
        geo.setAttribute('aForma', new THREE.InstancedBufferAttribute(forma, 1));
        malla.frustumCulled = false;
        this.scene.add(malla);
        this._malla = malla;
        const plantas = this._construirPlantas(celdas, o);
        this._construirSuelo(celdas, o);
        perfEvento('cultivos', performance.now() - t0, { tramos: n, plantas });
        this.map?.triggerRepaint();
    }

    /** El suelo labrado de cada mecate sembrado (ver VERT_SUELO arriba). */
    _construirSuelo(celdas, o) {
        const hileras = hilerasDeMecates(celdas, perfilDe);
        if (!hileras.size) return;
        const local = ([lng, lat]) => {
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            return [(mc.x - o.x) / this._escala, (mc.y - o.y) / this._escala];
        };
        const pos = []; const perp = []; const sep = []; const fase = []; const tinte = [];
        for (const [celda, { perfil, punto }] of hileras) {
            const esq = celda.esquinas;
            if (!esq || esq.length < 3) continue;
            const a = celda.angulo ?? 0;
            // Eje de la hilera en local (este, sur) = (cos a, −sin a); la
            // perpendicular, (sin a, cos a). Ver `actualizar`.
            const nx = Math.sin(a); const nz = Math.cos(a);
            const [px, pz] = local(punto);
            const f = px * nx + pz * nz;
            const rgb = hexARgb(celda.color) ?? [0.5, 0.45, 0.3];
            const v = esq.map(local);
            for (let k = 1; k + 1 < v.length; k++) {
                for (const [x, z] of [v[0], v[k], v[k + 1]]) {
                    pos.push(x, 0.015, z);
                    perp.push(nx, nz); sep.push(perfil.surco); fase.push(f); tinte.push(...rgb);
                }
            }
        }
        if (!pos.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('aPerp', new THREE.Float32BufferAttribute(perp, 2));
        geo.setAttribute('aSep', new THREE.Float32BufferAttribute(sep, 1));
        geo.setAttribute('aFase', new THREE.Float32BufferAttribute(fase, 1));
        geo.setAttribute('aTinte', new THREE.Float32BufferAttribute(tinte, 3));
        this._uEstiloSuelo ??= { value: estiloVisual() === 'endfield' ? 1 : 0 };
        const mat = new THREE.ShaderMaterial({
            vertexShader: VERT_SUELO, fragmentShader: FRAG_SUELO,
            uniforms: { uEstilo: this._uEstiloSuelo, uOjo: U.uOjo, uBruma: BRUMA.uBruma, uBrumaColor: BRUMA.uBrumaColor }, side: THREE.DoubleSide,
        });
        this._suelo = new THREE.Mesh(geo, mat);
        this._suelo.frustumCulled = false;
        // Antes que las matas: es el fondo sobre el que se paran.
        this._suelo.renderOrder = -1;
        this.scene.add(this._suelo);
    }

    render(gl, options) {
        const zoom = this.map.getZoom();
        if (!this._malla || !this.renderer || zoom < ZOOM_MIN_CULTIVOS) return;
        // ── PRIMERO se aplanan los árboles, LUEGO aparece esto ──────────
        //
        // Reportado: "parpadea mucho; que primero aplane y luego cargue lo
        // demás". Al elegirse una parcela, su geometría llegaba en el mismo
        // cuadro en que los árboles EMPEZABAN a aplanarse (340 ms de rampa):
        // durante ese tramo se veía debajo del bosque y luego "saltaba"
        // arriba. Mientras la capa de árboles siga en su rampa, esta no se
        // dibuja; en cuanto termina, aparece de una sobre el suelo ya limpio.
        if (this.map.getLayer('arboles-3d')?.implementation?._animandoAplastado?.()) {
            this.map.triggerRepaint();
            return;
        }
        const esc = this._escala;
        proyectarCamara(this.camera, options.defaultProjectionData.mainMatrix, this._origen, esc);
        {
            // El estilo común: ojo (borde de luz), inercia y viento del cuadro; el resorte de la entrada.
            const ojo = ojoDe(this.camera);
            const u = this._uniformesLod;
            u.uOjoLod.value.copy(ojo);
            // LOD por distancia a la cámara: radios en metros desde la focal (px de 1 m = focal / distancia).
            const focal = this.map.transform.cameraToCenterDistance || 1;
            const hOjo = Math.abs(ojo.y);
            // × detalle del gobernador: con la gráfica ahogada, el modelo simple empieza más cerca (menos polígonos).
            const r1 = (focal / PX_M_CERCA) * gobierno.detalle, r2 = (focal / PX_M_MEDIA) * gobierno.detalle;
            const conMedia = this._media.length > 0 && zoom >= ZOOM_MIN_MEDIA && r2 > hOjo;
            for (const m of this._media) m.visible = conMedia;
            u.uTramos.value = 1;
            const conPlantas = Boolean(this._todas) && zoom >= ZOOM_MIN_PLANTAS && r1 > hOjo;
            let radio1 = 0;
            if (conPlantas) {
                const f = this._focoPlantas;
                const ahora = performance.now();
                const bear = this.map.getBearing(), pitch = this.map.getPitch();
                const dBear = f ? Math.abs(((bear - f.bear + 540) % 360) - 180) : 0;
                if (!f || (ahora - f.t > PAUSA_RESELECCION_MS && (
                    Math.hypot(ojo.x - f.x, ojo.z - f.z) > Math.max(f.radio, f.radioMax * 0.5) * 0.2 || dBear > GIRO_RESELECCION_GRADOS
                    || Math.abs(pitch - f.pitch) > GIRO_RESELECCION_GRADOS || Math.abs(r1 - f.radioMax) > f.radioMax * 0.15))) {
                    this._focoPlantas = {
                        x: ojo.x, z: ojo.z, radioMax: r1, bear, pitch, t: ahora,
                        radio: this._seleccionarPlantas(ojo.x, ojo.y, ojo.z, r1, this.camera.projectionMatrix),
                    };
                }
                radio1 = this._focoPlantas.radio;
            }
            u.uR1.value = radio1;
            u.uR2.value = conMedia ? Math.max(r2, radio1) : radio1;
            for (const m of this._plantas) if (m) m.visible = conPlantas;
            ambienteDelCuadro(this.map);
            const edad = (performance.now() - (this._tNacio ?? -1e9)) / 1000;
            u.uEdadCultivo.value = Math.min(99, edad);
            if (edad < DURACION_RESORTE_S + RETRASO_OLA_S) this.map.triggerRepaint();
            if (vientoDespierto(this.map) && this.map.getBounds().contains(this._origen.toLngLat())) pedirLatido(this.map, 'viento-cultivos', vientoCps());
        }
        // SIMDES (client): al MOVER la cámara se pinta pixelado a baja resolución, como los árboles
        // (pedido: «cuando nos movemos, los componentes y los cultivos como tuberías no se pixelean»).
        if (!precalentada(this.map, this.renderer, this.scene, this.camera)) return;
        const v = this.map?.__velocidadPx ?? 0;
        this._aBaja = enMovimiento.escala < 1 && (this._aBaja ? v > 0.5 : v > 1.5);
        if (this._aBaja) dibujarABaja(this.renderer, gl, enMovimiento.escala, () => this.renderer.render(this.scene, this.camera));
        else {
            this.renderer.resetState();
            this.renderer.render(this.scene, this.camera);
            // Quieta: la variante «a baja» de lo nuevo, para que el primer arrastre no compile.
            if (v < 0.3) precompilarABaja(this.renderer, gl, this.scene, this.camera);
        }
    }
}
