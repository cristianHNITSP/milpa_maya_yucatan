// La familia de TARJETAS: una InstancedBufferGeometry por tipo (un draw call),
// cada instancia una tarjeta vertical que gira sola en el eje Y hacia la cámara
// y elige en el atlas el dibujo del azimut más cercano. La animación vive en el
// shader: cuadro del atlas (aspersor, bomba, controlador) y mecido del viento
// (cultivos, árboles) desfasados por instancia, sin trabajo de CPU por cuadro.
import * as THREE from 'three';
import { PIEZAS } from './dibujos.js';
import { pedirAtlas, pedirAtlasAsync, AZIMUTS } from './atlas.js';

const VERT = /* glsl */`
precision highp float;
attribute vec3 aPos;
attribute vec4 aInfo;            // escala, fase [0,1), variante, -
uniform vec3 uCam;
uniform float uT, uAncho, uPie, uCols, uFilas, uFrames, uFps, uSway, uLejos, uEsc;
varying vec2 vUvl;
varying float vCol, vFila, vF, vTono;
void main() {
    vec2 d = uCam.xz - aPos.xz + vec2(1e-4, 1e-4);
    float dist = length(d);
    float phi = atan(d.x, d.y);                       // 0 = cámara en +z, crece hacia +x
    float x = phi * 1.2732395;                         // azimut continuo en unidades de 45°
    float k0 = mod(floor(x), 8.0);
    vec3 right = vec3(cos(phi), 0.0, -sin(phi));
    vec3 fwd = vec3(sin(phi), 0.0, cos(phi));
    float w = aInfo.x * uAncho * uEsc;
    float h = clamp(position.y + uPie, 0.0, 1.0);
    float cerca = 1.0 - step(uLejos, dist);           // lo lejano queda quieto
    float seg = floor(uT * 12.0) / 12.0;
    float ph = aInfo.y * 6.2831853;
    float viento = sin(seg * 1.7 + ph + aPos.x * 0.23 + aPos.z * 0.19) + 0.5 * sin(seg * 3.1 + ph * 2.0);
    float off = viento * uSway * h * h * w * cerca;
    vec3 p = aPos + right * (position.x * w + off) + vec3(0.0, position.y * w, 0.0) + fwd * (off * 0.25);
    float frame = uFrames > 1.0 ? mod(floor(uT * uFps + aInfo.y * uFrames), uFrames) * cerca : 0.0;
    float fila = aInfo.z * uFrames + frame;
    vUvl = vec2(position.x + 0.5, position.y + uPie);
    vCol = k0; vFila = fila; vF = x - floor(x);
    vTono = 0.92 + 0.14 * fract(aInfo.y * 13.7);
    vec4 cp = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    // La parte de la tarjeta bajo el suelo (sombra, pie) no debe quedar tapada por él:
    // misma posición en pantalla, pero con la profundidad del punto donde su rayo toca el suelo.
    if (p.y < aPos.y) {
        vec3 v = uCam - p;
        vec3 q = p + v * ((aPos.y - p.y) / max(v.y, 1e-3));
        vec4 cq = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
        cp.z = cq.z / cq.w * cp.w;
    }
    gl_Position = cp;
}`;
const FRAG = /* glsl */`
precision highp float;
uniform sampler2D uAtlas;
uniform vec3 uTinte;
uniform float uCols, uFilas, uS;
varying vec2 vUvl;
varying float vCol, vFila, vF, vTono;
void main() {
    vec2 l = vUvl;
    // TODAS las derivadas antes de cualquier discard (en WebKit/Metal, derivar en control de flujo no uniforme es indefinido).
    float fila = floor(vFila + 0.5);
    vec2 uvb = vec2((floor(vCol + 0.5) + l.x) / uCols, 1.0 - (fila + 1.0 - l.y) / uFilas);
    vec2 gx = dFdx(uvb), gy = dFdy(uvb);
    vec2 dx = dFdx(l) * uS, dy = dFdy(l) * uS;
    float lod = 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6));
    // Margen por celda: a mips bajos el vecino «sangra» en el borde; se recorta ese borde según el nivel.
    float m = exp2(max(lod, 0.0)) * 0.75 / uS;
    if (l.x < m || l.x > 1.0 - m || l.y < m || l.y > 1.0 - m) discard;
    // Azimut más cercano. Se probó un fundido con ruido entre dos azimuts: cuarteaba árboles y plantas quietos (peor que el salto), se descartó.
    // Las columnas/filas llegan INTERPOLADAS (7.0000003): hay que redondearlas o mod() da 7.9999 y se lee fuera de la celda.
    float k = mod(floor(vCol + 0.5) + step(0.5, vF), 8.0);
    vec2 uv = vec2((k + l.x) / uCols, 1.0 - (fila + 1.0 - l.y) / uFilas);
    vec4 c = textureGrad(uAtlas, uv, gx, gy);
    if (c.a < 0.42) discard;
    gl_FragColor = vec4(min(c.rgb * vTono, vec3(1.0)) * uTinte, 1.0);
}`;

const _v = new THREE.Vector3();

/**
 * @param {string} tipo  aspersor | bomba | controlador | maiz | frijol | calabaza | planta | arbol
 * @param {{capacidad?:number, gama?:'alta'|'media'|'baja', lejos?:number}} o
 *   `lejos`: metros desde la cámara a partir de los cuales la pieza deja de animarse.
 * @returns {{mesh, poner, confirmar, animar, tinte, recargarTema, dispose, info}}
 */
export function crearFamiliaIlustrada(tipo, o = {}) {
    return construir(tipo, o, pedirAtlas(tipo, o.gama ?? 'alta'));
}
/** Igual, pero hornea el atlas en pedazos (sin congelar el hilo). Preferir en el mapa. */
export async function crearFamiliaIlustradaAsync(tipo, o = {}) {
    return construir(tipo, o, await pedirAtlasAsync(tipo, o.gama ?? 'alta'));
}
function construir(tipo, { capacidad = 1024, gama = 'alta', lejos = 600 } = {}, atlas) {
    const pz = PIEZAS[tipo];
    if (!pz) throw new Error(`Pieza ilustrada desconocida: ${tipo}`);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -pz.pie, 0, 0.5, -pz.pie, 0, 0.5, 1 - pz.pie, 0, -0.5, 1 - pz.pie, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const aPos = new THREE.InstancedBufferAttribute(new Float32Array(capacidad * 3), 3);
    const aInfo = new THREE.InstancedBufferAttribute(new Float32Array(capacidad * 4), 4);
    aPos.setUsage(THREE.DynamicDrawUsage); aInfo.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', aPos); geo.setAttribute('aInfo', aInfo);
    geo.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
        uniforms: {
            uAtlas: { value: atlas.textura }, uCam: { value: new THREE.Vector3() }, uT: { value: 0 },
            uAncho: { value: pz.ancho }, uPie: { value: pz.pie }, uCols: { value: AZIMUTS }, uFilas: { value: atlas.filas }, uS: { value: atlas.S },
            uFrames: { value: pz.frames }, uFps: { value: pz.fps }, uSway: { value: pz.sway }, uLejos: { value: lejos }, uEsc: { value: 1 },
            uTinte: { value: new THREE.Vector3(1, 1, 1) },
        },
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false; // las instancias están por toda la escena
    mesh.name = `ilustrado:${tipo}`;
    let n = 0;
    return {
        mesh, tipo, pieza: pz,
        get info() { return { lado: atlas.S, bytes: atlas.bytes, instancias: n, capacidad }; },
        /** i-ésima instancia. escala 1 = tamaño nominal (pz.ancho metros de celda). fase en [0,1). */
        poner(i, x, y, z, escala = 1, fase = 0, variante = 0) {
            aPos.setXYZ(i, x, y, z);
            aInfo.setXYZW(i, escala, fase - Math.floor(fase), Math.min(variante | 0, pz.variantes - 1), 0);
        },
        /** Tras un lote de poner(): cuántas hay y subir los buffers una vez. */
        confirmar(cuantas) {
            n = Math.min(cuantas, capacidad);
            geo.instanceCount = n;
            aPos.needsUpdate = true; aInfo.needsUpdate = true;
        },
        /** t en segundos (del reloj); camara: THREE.Camera o Vector3 en coordenadas locales del mesh. */
        animar(t, camara) {
            const u = material.uniforms;
            u.uT.value = t;
            if (camara?.isCamera) { camara.getWorldPosition(_v); mesh.worldToLocal(_v); u.uCam.value.copy(_v); }
            else if (camara) u.uCam.value.copy(camara);
        },
        /** Multiplica el tamaño de TODAS las instancias (el mínimo en píxeles al alejar el mapa), sin reescribir buffers. */
        escalar(e) { material.uniforms.uEsc.value = e; },
        /** Tono multiplicativo (día/noche, niebla). */
        tinte(r, g, b) { material.uniforms.uTinte.value.set(r, g, b); },
        /** Tras cambiar claro/oscuro: vuelve a hornear con los tokens nuevos. */
        recargarTema() {
            // Síncrono: el tema cambió y hay que repintar ya (usa recargarTemaAsync si prefieres no congelar).
            const nuevo = pedirAtlas(tipo, gama);
            atlas.soltar(); atlas = nuevo;
            material.uniforms.uAtlas.value = nuevo.textura; material.uniforms.uS.value = nuevo.S;
        },
        async recargarTemaAsync() {
            const nuevo = await pedirAtlasAsync(tipo, gama);
            atlas.soltar(); atlas = nuevo;
            material.uniforms.uAtlas.value = nuevo.textura; material.uniforms.uS.value = nuevo.S;
        },
        dispose() { geo.dispose(); material.dispose(); atlas.soltar(); },
    };
}
