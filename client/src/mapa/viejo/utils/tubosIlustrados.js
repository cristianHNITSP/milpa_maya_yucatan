// Tubería, manguera, cinta y cable en el estilo «Ilustrado»: cintas PLANAS sobre el suelo con el borde de
// tinta, el brillo y los chevrones de agua que avanzan (el sombreador de ilustrado/planos.js), no tubos 3D.
//
// Mismo contrato que tubosRiego.js::tubosDe (userData.alVer / ajustar / animar / tipo / clave), así que
// riegoCapa3d.js no distingue. El ancho tiene un MÍNIMO en píxeles resuelto en el vértice con la
// distancia a la cámara (como los tubos 3D): de lejos sigue siendo una línea legible. Una malla por
// trozo de la rejilla (culling por trozo, igual que los tubos), con la geometría ya armada: nada por cuadro.
import * as THREE from 'three';
import { TUBO_F } from '../../ilustrado/planos.js';
import { leerPaleta, claro, oscuro } from '../../ilustrado/colores.js';
import { CELDA_RIEGO_M } from './capacidadDispositivo';

// ancho (m) y minPx (px CSS de ancho) por tipo; `energia` = dorado punteado; `guion` = tramo supuesto.
const TIPOS = {
    cinta: { ancho: 0.02, minPx: 1.4, color: 'cinta', altura: 0.03 },
    manguera: { ancho: 0.06, minPx: 4.2, color: 'manguera', altura: 0.04 },
    tuberia: { ancho: 0.16, minPx: 7.5, color: 'agua', altura: 0.05 },
    tuberiaSupuesta: { ancho: 0.16, minPx: 7, color: 'agua', altura: 0.05, guion: [2, 4] },
    cable: { ancho: 0.05, minPx: 3, color: 'energia', energia: true, altura: 0.06 },
};

const VERT = /* glsl */ `
precision highp float;
attribute vec3 aLado;       // perpendicular en XZ y el lado (+1 / -1)
attribute vec2 aUv;         // metros recorridos, borde (0 / 1)
uniform float uHalf, uMinM, uWc, uVer;
varying vec2 vUv;
void main() {
    float w = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).w;
    float r = max(uHalf, uMinM * max(w, 0.0) / uWc) * uVer;
    vec3 p = position + vec3(aLado.x, 0.0, aLado.y) * (aLado.z * r);
    vUv = aUv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
// El sombreador de la tubería ilustrada + la línea punteada de lo supuesto.
const FRAG = TUBO_F.replace('void main() {', 'uniform vec2 uGuion;\nvoid main() {\n    if (uGuion.y > 0.0 && mod(vUv.x, uGuion.y) > uGuion.x) discard;');
const v3 = (c) => new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);

function colores(pal, clave) {
    const base = { agua: pal.agua, cinta: oscuro(pal.agua, 0.3), manguera: pal.verdeAzul, energia: pal.oro }[clave];
    return { cuerpo: v3(base), claro: v3(claro(base, 0.62)), filo: v3(oscuro(base, 0.62)) };
}

/**
 * @param {Array<Array<[number, number]>>} lineas  lng/lat
 * @param {(ll) => [number, number]} local  lng/lat → [x, z] en metros
 * @param {keyof TIPOS} tipo
 */
export function tubosIlustrados(lineas, local, tipo) {
    const T = TIPOS[tipo] ?? TIPOS.tuberia;
    if (!lineas.some((l) => l.length > 1)) return null;
    const pal = leerPaleta();
    const c = colores(pal, T.color);
    const half = (T.ancho * (T.energia ? 0.5 : 1)) / 2 * 1.3;
    const material = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        uniforms: {
            uCuerpo: { value: c.cuerpo }, uClaro: { value: c.claro }, uFilo: { value: c.filo }, uT: { value: 0 },
            uEnergia: { value: T.energia ? 1 : 0 }, uGuion: { value: new THREE.Vector2(...(T.guion ?? [0, 0])) },
            uHalf: { value: half }, uMinM: { value: 0 }, uWc: { value: 1 }, uVer: { value: 1 },
        },
    });
    // Una cinta por línea (con sus uniones suavizadas por la dirección media), agrupadas por trozo.
    const trozos = new Map();
    for (const l of lineas) {
        if (l.length < 2) continue;
        const pts = l.map(local);
        let k0 = 0, k1 = 0;
        for (const q of pts) { k0 += q[0]; k1 += q[1]; }
        const clave = `${Math.floor(k0 / pts.length / CELDA_RIEGO_M)},${Math.floor(k1 / pts.length / CELDA_RIEGO_M)}`;
        let t = trozos.get(clave);
        if (!t) { t = { pos: [], lado: [], uv: [], idx: [], caja: new THREE.Box3().makeEmpty() }; trozos.set(clave, t); }
        const base = t.pos.length / 3;
        let acum = 0;
        for (let i = 0; i < pts.length; i += 1) {
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
            let dx = b[0] - a[0], dz = b[1] - a[1];
            const m = Math.hypot(dx, dz) || 1; dx /= m; dz /= m;
            if (i > 0) acum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
            for (const s of [1, -1]) {
                t.pos.push(pts[i][0], T.altura, pts[i][1]);
                t.lado.push(-dz, dx, s);
                t.uv.push(acum, s > 0 ? 0 : 1);
            }
            if (i > 0) { const j = base + (i - 1) * 2; t.idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
            t.caja.expandByPoint(new THREE.Vector3(pts[i][0], 0, pts[i][1]));
        }
    }
    const g = new THREE.Group();
    const lista = [];
    for (const t of trozos.values()) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
        geo.setAttribute('aLado', new THREE.Float32BufferAttribute(t.lado, 3));
        geo.setAttribute('aUv', new THREE.Float32BufferAttribute(t.uv, 2));
        geo.setIndex(t.idx);
        const malla = new THREE.Mesh(geo, material);
        malla.frustumCulled = false;
        g.add(malla);
        t.caja.max.y = T.altura + 0.1;
        lista.push({ malla, caja: t.caja });
    }
    let margen = 1;
    const _cj = new THREE.Box3();
    g.userData.alVer = (frustum, _o, _f, recalcular = true) => {
        if (!recalcular) return;
        for (const t of lista) {
            _cj.copy(t.caja); _cj.min.addScalar(-margen); _cj.max.addScalar(margen);
            t.malla.visible = frustum.intersectsBox(_cj);
        }
    };
    g.userData.tipo = 'tubo';
    g.userData.clave = tipo;
    g.userData.ajustar = (mPorPx, wc, ver = 1) => {
        const minM = (T.minPx * mPorPx) / 2;
        margen = Math.max(half, minM) * 2 + 0.5;
        const u = material.uniforms;
        u.uMinM.value = minM; u.uWc.value = wc; u.uVer.value = ver;
    };
    // Con lluvia (caudal 0) el flujo se queda donde estaba.
    let congelado = 0;
    g.userData.animar = (tiempo, caudal = 1) => {
        if (caudal > 0.05 || T.energia) congelado = tiempo;
        material.uniforms.uT.value = congelado;
    };
    g.userData.liberar = () => { for (const t of lista) t.malla.geometry.dispose(); material.dispose(); };
    return g;
}
