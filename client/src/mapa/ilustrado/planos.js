// Piezas PLANAS, fijas en el suelo con el dibujo encima: paneles solares
// inclinados sobre su estructura, tubería con flujo, surcos y suelo. Todo
// procedural en el shader (sin texturas): el brillo que cruza los paneles y el
// agua que corre son función del tiempo (cuantizado a 12 cps por el reloj).
import * as THREE from 'three';
import { leerPaleta } from './colores.js';

const v3 = (c) => new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);
const mezc = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const claroC = (c, t) => mezc(c, [255, 255, 255], t);
const oscC = (c, t, tinta) => mezc(c, tinta, t);

// ───────────────────────── Paneles ─────────────────────────
const LARGO = 2.0, PEND = 1.3, INCL = (28 * Math.PI) / 180, ALTO_BAJO = 0.45;
// Azul marino casi negro como los módulos del PDF.
const vid = (p) => mezc(p.tinta, p.agua, 0.13);
function geometriaPanel() {
    // Quads (a, b, c, d, tipo, u/v...). Sombra primero (se pinta con mezcla), luego patas, luego el vidrio.
    const pos = [], uv = [], tipo = [], idx = [];
    const quad = (a, b, c, d, t, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) => {
        const i = pos.length / 3;
        for (const p of [a, b, c, d]) pos.push(...p);
        for (const q of uvs) uv.push(...q);
        tipo.push(t, t, t, t);
        idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    const zf = (PEND * Math.cos(INCL)) / 2, zb = -zf;
    const yb = ALTO_BAJO, ya = ALTO_BAJO + PEND * Math.sin(INCL);
    const hx = LARGO / 2;
    // sombra en el suelo, corrida a la derecha-atrás (luz arriba-izquierda)
    quad([-hx + 0.5, 0.02, zf - 0.1], [hx + 0.5, 0.02, zf - 0.1], [hx + 0.8, 0.02, zb - 0.45], [-hx + 0.8, 0.02, zb - 0.45], 2);
    // patas: dos cruces de quads por pata (visibles desde cualquier lado)
    for (const x of [-hx * 0.72, hx * 0.72]) {
        for (const [z, y] of [[zf, yb], [zb, ya]]) {
            const w = 0.045;
            quad([x - w, 0, z], [x + w, 0, z], [x + w, y, z], [x - w, y, z], 1);
            quad([x, 0, z - w], [x, 0, z + w], [x, y, z + w], [x, y, z - w], 1);
        }
        // larguero bajo el panel
        quad([x - 0.04, yb - 0.03, zf], [x + 0.04, yb - 0.03, zf], [x + 0.04, ya - 0.03, zb], [x - 0.04, ya - 0.03, zb], 1);
    }
    // el vidrio inclinado: uv.x ancho, uv.y pendiente (0 abajo → 1 arriba)
    quad([-hx, yb, zf], [hx, yb, zf], [hx, ya, zb], [-hx, ya, zb], 0);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aTipo', new THREE.Float32BufferAttribute(tipo, 1));
    g.setIndex(idx);
    return g;
}

const PANEL_V = /* glsl */`
precision highp float;
attribute vec3 aPos; attribute vec4 aInfo; // x,y,z · escala, fase, yaw
attribute vec2 aUv; attribute float aTipo;
varying vec2 vUv; varying float vTipo; varying float vFase;
void main() {
    float c = cos(aInfo.z), s = sin(aInfo.z);
    vec3 q = position * aInfo.x;
    vec3 p = aPos + vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);
    vUv = aUv; vTipo = aTipo; vFase = aInfo.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const PANEL_F = /* glsl */`
precision mediump float;
uniform vec3 uVidrio, uMarco, uTinta, uMetal, uBrillo;
uniform float uT, uBrilla;
varying vec2 vUv; varying float vTipo; varying float vFase;
float linea(float x, float n, float w) { float f = abs(fract(x * n - 0.5) - 0.5) / (n * max(fwidth(x), 1e-4)); return 1.0 - smoothstep(w, w + 1.0, f); }
void main() {
    if (vTipo > 1.5) { gl_FragColor = vec4(uTinta, 0.26); return; }
    if (vTipo > 0.5) { gl_FragColor = vec4(mix(uMetal, uTinta, 0.12), 1.0); return; }
    vec2 u = vUv;
    vec3 col = uVidrio;
    col = mix(col, uBrillo * 0.55, smoothstep(0.35, 1.0, u.y) * 0.2);          // reflejo del cielo arriba
    float celdas = max(linea(u.x * 6.0, 1.0, 0.6), linea(u.y * 10.0, 1.0, 0.6));
    col = mix(col, uBrillo * 0.9, celdas * 0.5);
    float barras = linea(u.x * 18.0, 1.0, 0.5) * 0.12;                           // barras colectoras finas
    col = mix(col, uBrillo, barras);
    // Brillo que cruza el panel (diagonal), desfasado por panel, a 12 cps.
    float seg = floor(uT * 12.0) / 12.0;
    float p = fract(u.x * 0.8 + u.y * 0.55 - seg * 0.16 - vFase);
    float banda = smoothstep(0.0, 0.05, p) * (1.0 - smoothstep(0.05, 0.16, p));
    col += uBrillo * banda * 0.32 * uBrilla;
    // Marco de aluminio claro y filo oscuro.
    vec2 m = min(u, 1.0 - u) * vec2(${LARGO.toFixed(2)}, ${PEND.toFixed(2)});
    float borde = min(m.x, m.y);
    col = mix(uMarco, col, smoothstep(0.06, 0.066, borde));
    col = mix(uTinta, col, smoothstep(0.0, 0.016, borde));
    col = mix(col, uBrillo, smoothstep(0.62, 0.48, u.y) * 0.0);
    gl_FragColor = vec4(col + 0.02, 1.0);
}`;

// ───────────────────────── Tubería ─────────────────────────
const TUBO_V = /* glsl */`
precision highp float;
attribute vec2 aUv; varying vec2 vUv;
void main() { vUv = aUv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const TUBO_F = /* glsl */`
precision mediump float;
uniform vec3 uCuerpo, uClaro, uFilo; uniform float uT, uEnergia;
varying vec2 vUv;
void main() {
    float v = vUv.y, u = vUv.x;
    float e = abs(v - 0.5) * 2.0;
    if (e > 0.98) discard;
    float seg = floor(uT * 12.0) / 12.0;
    if (uEnergia > 0.5) {                                   // energía: dorado punteado
        float d = step(fract(u * 2.6), 0.5);
        float r = 1.0 - smoothstep(0.55, 1.0, e);
        if (d * r < 0.5) discard;
        gl_FragColor = vec4(uCuerpo, 1.0); return;
    }
    if (e > 0.78) { gl_FragColor = vec4(uFilo, 0.3 + step(e, 0.8) * 0.0); if (e > 0.9) gl_FragColor.a = 0.2; if (e < 0.86) gl_FragColor = vec4(uFilo, 1.0); return; }
    vec3 col = uCuerpo;
    col = mix(col, uClaro, smoothstep(0.55, 0.18, abs(v - 0.34)) * 0.55);   // brillo arriba-izquierda
    col = mix(col, uFilo, smoothstep(0.35, 0.78, v) * 0.22);                  // lado oscuro
    float f = fract(u * 0.55 - seg * 0.55 + e * 0.22);                         // chevrones que avanzan
    col = mix(col, uClaro, smoothstep(0.0, 0.03, f) * (1.0 - smoothstep(0.12, 0.2, f)) * 0.75);
    gl_FragColor = vec4(col, 1.0);
}`;

// ───────────────────────── Suelo y surcos ─────────────────────────
const SUELO_V = /* glsl */`
precision highp float; varying vec2 vXZ;
void main() { vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SUELO_F = /* glsl */`
precision highp float;
uniform vec3 uA, uB, uC; uniform float uSurcos; uniform vec2 uMin, uMax;
varying vec2 vXZ;
// Hash sin sin(): el sin(dot()) grande da NaN/basura en WebKit y en Radeon.
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
    vec2 p = vXZ;
    float r = n(p * 0.35) * 0.6 + n(p * 1.7) * 0.3 + n(p * 7.0) * 0.1;
    vec3 col = mix(uA, uB, smoothstep(0.35, 0.7, r));
    if (uSurcos > 0.5 && p.x > uMin.x && p.x < uMax.x && p.y > uMin.y && p.y < uMax.y) {
        float s = fract(p.y / 1.2);
        float lomo = smoothstep(0.0, 0.5, s) * (1.0 - smoothstep(0.5, 1.0, s));   // cresta de cada surco
        col = mix(uC * 0.72, uC * 1.12, lomo);
        col += (n(p * 14.0) - 0.5) * 0.07;
    }
    col += (h(floor(p * 40.0)) - 0.5) * 0.025;
    gl_FragColor = vec4(col, 1.0);
}`;

/** Paneles solares: `poner(i, x, y, z, escala, fase, yawRad)`. */
export function crearPaneles({ capacidad = 64 } = {}) {
    const pal = leerPaleta();
    const geo = geometriaPanel();
    const aPos = new THREE.InstancedBufferAttribute(new Float32Array(capacidad * 3), 3);
    const aInfo = new THREE.InstancedBufferAttribute(new Float32Array(capacidad * 4), 4);
    geo.setAttribute('aPos', aPos); geo.setAttribute('aInfo', aInfo); geo.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
        vertexShader: PANEL_V, fragmentShader: PANEL_F, side: THREE.DoubleSide, transparent: true,
        uniforms: {
            uVidrio: { value: v3(vid(pal)) }, uMarco: { value: v3(pal.panelMarco) }, uTinta: { value: v3(pal.tinta) },
            uMetal: { value: v3(pal.metal) }, uBrillo: { value: v3(claroC(pal.agua, 0.55)) }, uT: { value: 0 }, uBrilla: { value: 1 },
        },
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    return {
        mesh, tipo: 'panel',
        poner(i, x, y, z, escala = 1, fase = 0, yaw = 0) { aPos.setXYZ(i, x, y, z); aInfo.setXYZW(i, escala, fase, yaw, 0); },
        confirmar(n) { geo.instanceCount = n; aPos.needsUpdate = aInfo.needsUpdate = true; },
        animar(t) { material.uniforms.uT.value = t; },
        recargarTema() { const p = leerPaleta(), u = material.uniforms; u.uVidrio.value = v3(vid(p)); u.uMarco.value = v3(p.panelMarco); u.uTinta.value = v3(p.tinta); u.uMetal.value = v3(p.metal); u.uBrillo.value = v3(claroC(p.agua, 0.55)); },
        dispose() { geo.dispose(); material.dispose(); },
        get info() { return { bytes: 0, instancias: geo.instanceCount }; },
    };
}

/** Tubería por una polilínea [[x,y,z]...]. tipo: 'agua' | 'energia'. */
export function crearTuberia(puntos, { ancho = 0.34, tipo = 'agua' } = {}) {
    const pal = leerPaleta();
    const pos = [], uv = [], idx = [];
    let acum = 0;
    const k = tipo === 'energia' ? 0.5 : 1.0;
    const w = (ancho * k) / 2 * 1.3; // el 30 % extra es la sombra de contacto
    for (let i = 0; i < puntos.length; i += 1) {
        const a = puntos[Math.max(0, i - 1)], b = puntos[Math.min(puntos.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[2] - a[2];
        const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m;
        if (i > 0) acum += Math.hypot(puntos[i][0] - puntos[i - 1][0], puntos[i][2] - puntos[i - 1][2]);
        const y = puntos[i][1] + 0.03;
        pos.push(puntos[i][0] - dz * w, y, puntos[i][2] + dx * w, puntos[i][0] + dz * w, y, puntos[i][2] - dx * w);
        uv.push(acum, 0, acum, 1);
        if (i > 0) { const j = (i - 1) * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const cuerpo = tipo === 'energia' ? pal.oro : pal.agua;
    const material = new THREE.ShaderMaterial({
        vertexShader: TUBO_V, fragmentShader: TUBO_F, side: THREE.DoubleSide, transparent: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        uniforms: { uCuerpo: { value: v3(cuerpo) }, uClaro: { value: v3(claroC(cuerpo, 0.62)) }, uFilo: { value: v3(oscC(cuerpo, 0.62, pal.tinta)) }, uT: { value: 0 }, uEnergia: { value: tipo === 'energia' ? 1 : 0 } },
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    return {
        mesh, tipo: `tuberia:${tipo}`, animar(t) { material.uniforms.uT.value = t; },
        recargarTema() { const p = leerPaleta(), c = tipo === 'energia' ? p.oro : p.agua, u = material.uniforms; u.uCuerpo.value = v3(c); u.uClaro.value = v3(claroC(c, 0.62)); u.uFilo.value = v3(oscC(c, 0.62, p.tinta)); },
        dispose() { geo.dispose(); material.dispose(); }, get info() { return { bytes: 0 }; },
    };
}

/** Suelo de tierra y hierba con un rectángulo de surcos (opcional). */
export function crearSuelo({ lado = 200, surcos = null } = {}) {
    const pal = leerPaleta();
    const geo = new THREE.PlaneGeometry(lado, lado, 1, 1).rotateX(-Math.PI / 2);
    const tema = (p, c) => (p.oscuroTema ? mezc(c, p.tinta, 0.6) : c);
    const colores = (p) => [v3(tema(p, claroC(mezc(p.suelo, p.hoja, 0.22), 0.22))), v3(tema(p, claroC(mezc(p.suelo, p.tierra, 0.4), 0.3))), v3(tema(p, claroC(p.tierra, 0.12)))];
    const [A, B, C] = colores(pal);
    const material = new THREE.ShaderMaterial({
        vertexShader: SUELO_V, fragmentShader: SUELO_F,
        uniforms: { uA: { value: A }, uB: { value: B }, uC: { value: C }, uSurcos: { value: surcos ? 1 : 0 }, uMin: { value: new THREE.Vector2(...(surcos?.min ?? [0, 0])) }, uMax: { value: new THREE.Vector2(...(surcos?.max ?? [0, 0])) } },
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    return {
        mesh, tipo: 'suelo', animar() {},
        recargarTema() { const [a, b, c] = colores(leerPaleta()), u = material.uniforms; u.uA.value = a; u.uB.value = b; u.uC.value = c; },
        dispose() { geo.dispose(); material.dispose(); }, get info() { return { bytes: 0 }; },
    };
}
