// Tubería, manguera, cintas de goteo y cables del riego como TUBOS 3D instanciados.
//
// Antes eran cintas planas con ancho de PANTALLA sin escribir profundidad: parpadeaban al mover
// el mapa (peleaban con el cultivo y con el suelo), de lejos las cintas se fundían en una placa
// azul y la pasada «rayos X» las pintaba encima de las copas (reportado con capturas). Base: el
// intento de la rama feature/tuberias-3d (a7e19ee, TubeGeometry por línea con MeshStandard), aquí
// instanciado y barato:
//
//   - Cada tramo recto es UNA instancia de un cilindro unitario (eje Y, de 0 a 1); cada vértice de
//     la línea, una esfera: el codo queda cerrado y las puntas redondas. Dos llamadas de dibujo
//     por tipo, sean 3 tramos o 3 000.
//   - Radio REAL en metros, con un MÍNIMO en píxeles calculado en el vértice con su propia
//     distancia a la cámara (`uMinM * w / uWc`): de lejos sigue viéndose como una línea fina, de
//     cerca vuelve a su grosor real. Sin tope fijo: lo que crece es solo lo que haría falta para no
//     quedar bajo el píxel (un tubo de menos de un píxel parpadea al moverse).
//   - Opacos y escribiendo profundidad: los tapan árboles, cultivos y edificios como a cualquier
//     modelo, también moviéndose.
//   - El FLUJO: pulsos claros que corren por el tubo (metros recorridos en `aTramo`), con el latido
//     de la capa; con lluvia (`uCaudal` = 0) se detienen.
import * as THREE from 'three';
import { GAMA } from '../../gama.js';
import { U, SOL } from '../../estilo3d.js';
import { BRUMA, BRUMA_VERT, BRUMA_FRAG } from '../../bruma.js';
import { CELDA_RIEGO_M, rejillaPara } from './capacidadDispositivo';

// radio y minPx (de DIÁMETRO, px CSS) por tipo; `flujo` = fuerza del pulso (0 = sin agua); `filo` =
// el canto oscuro que recorta el tubo contra el suelo (el «filo» de la capa plana de la app anterior).
// La tubería y la manguera, más gruesas que antes (3.6 y 2.6 px): «se notan muy poco» (reportado); la
// capa plana anterior las dibujaba a 7.5 y 4.2 px con su filo. La cinta sigue fina: son cientos.
//
// SIMDES (client), rediseño «de juguete» (devl.dev): la tubería más gruesa (6 cm, 7.5 px) y con sus
// UNIONES a la vista (`nudo`: el codo de cada vértice engorda ×`gordo` y se pinta del color de la
// unión, y un cople cada `cople` metros a lo largo del tubo, solo de cerca); la manguera en otro tono
// (verde azulado) para que no se confunda con la cinta, y la cinta en un azul más profundo.
export const TUBOS = {
    cinta: { radio: 0.008, minPx: 1.3, color: '#1F6FB2', brillo: '#CFF3FF', filo: '#174E80', flujo: 0.35, paso: 1.1, vel: 0.9, altura: 0.02 },
    manguera: { radio: 0.018, minPx: 4.2, color: '#22A391', brillo: '#DBFFF7', filo: '#125E55', flujo: 0.75, paso: 1.6, vel: 1.5, altura: 0.03, nudo: '#157A6D', gordo: 1.35 },
    tuberia: { radio: 0.06, minPx: 7.5, color: '#F2F3EE', brillo: '#7FD3F5', filo: '#5E6A72', flujo: 0.6, paso: 2.4, vel: 2.0, altura: 0.04, nudo: '#2F86D6', gordo: 1.4, cople: 6 },
    tuberiaSupuesta: { radio: 0.06, minPx: 7, color: '#F2F3EE', brillo: '#7FD3F5', filo: '#5E6A72', flujo: 0.6, paso: 2.4, vel: 2.0, altura: 0.04, guion: [2, 4], nudo: '#2F86D6', gordo: 1.4 },
    cable: { radio: 0.007, minPx: 1.8, color: '#3A4450', brillo: '#3A4450', filo: '#3A4450', flujo: 0, paso: 1, vel: 0, altura: 0.06 },
};
// Tema industrial: tubería de acero gris con el agua cian (la paleta de la rama feature/tuberias-3d).
// Uniones en grafito, como bridas de máquina (acabado mecánico).
const TUBOS_INDUSTRIAL = {
    manguera: { color: '#727A84', brillo: '#8FE3FF', filo: '#1B1C1F', nudo: '#2B2D31' },
    tuberia: { color: '#9AA2AC', brillo: '#5CC8FF', filo: '#1B1C1F', nudo: '#2B2D31' },
    tuberiaSupuesta: { color: '#9AA2AC', brillo: '#5CC8FF', filo: '#1B1C1F', nudo: '#2B2D31' },
};

const VERT = /* glsl */ `
attribute vec2 aTramo;     // metros desde el inicio de la línea, largo del tramo (0 en los codos)
uniform vec3 uForma;       // (1,0,1) cilindro: el radio va en X y Z; (1,1,1) esfera
uniform float uRadio;      // radio real (m)
uniform float uMinM;       // radio mínimo en el centro de la vista (m)
uniform float uWc;         // w de recorte del centro de la vista
uniform float uAltura;     // aire bajo el tubo (m)
uniform float uVer;        // 1 = entero; hacia 0 adelgaza hasta desaparecer (entrada por zoom)
uniform float uGordo;      // el codo (esfera) engorda: la unión se ve; 1 en los tramos
uniform vec3 uOjo;         // la cámara, en las coordenadas de la escena
${BRUMA_VERT}
varying float vDist;
varying vec3 vN;
varying vec3 vP;
void main() {
    // El punto del EJE que le toca a este vértice: su distancia a la cámara decide el mínimo.
    vec3 eje = (instanceMatrix * vec4(0.0, position.y * (1.0 - uForma.y), 0.0, 1.0)).xyz;
    float w = (projectionMatrix * modelViewMatrix * vec4(eje, 1.0)).w;
    float r = max(uRadio, uMinM * max(w, 0.0) / uWc) * uVer;
    vec3 q = position * mix(vec3(1.0), vec3(r * uGordo), uForma);
    vec3 p = (instanceMatrix * vec4(q, 1.0)).xyz;
    p.y += uAltura + r; // apoyado en el suelo, crezca lo que crezca (la unión, centrada en el eje)
    vN = normalize(mat3(instanceMatrix) * normal);
    vDist = aTramo.x + position.y * aTramo.y;
    vP = p;
    vBruma = brumaDe(p, uOjo); // la bruma del horizonte (mapa/bruma.js)
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `${GAMA.tactil ? 'precision mediump float;' : ''}
uniform vec3 uColor;
uniform vec3 uBrillo;
uniform float uFlujo;
uniform float uPaso;
uniform float uVel;
uniform float uTiempo;
uniform float uCaudal;
uniform vec2 uGuion;       // (largo, periodo) en metros; periodo 0 = continuo
uniform vec3 uFilo;
// highp: el vértice también lo usa (la bruma) y en el táctil este fragmento va en mediump; con precisiones
// distintas el programa no enlaza («Precisions of uniform 'uOjo' differ») y los tubos no se dibujaban.
uniform highp vec3 uOjo;   // la cámara, en las coordenadas de la escena
${BRUMA_FRAG}
uniform vec3 uNudo;        // color de las uniones
uniform float uEsNudo;     // 1 en los codos
uniform vec2 uCople;       // (periodo en m, 0..1 de cerca): un cople a lo largo del tubo
// El lenguaje común (mapa/estilo3d.js): el mismo sol y el mismo borde de luz que todo lo 3D.
uniform vec4 uRim;
uniform float uRimExp;
uniform float uRimDuro;
varying float vDist;
varying vec3 vN;
varying vec3 vP;
void main() {
    if (uGuion.y > 0.0 && mod(vDist, uGuion.y) > uGuion.x) discard;
    vec3 n = normalize(vN);
    // Lo que el tubo muestra de canto, hacia el filo: así se recorta contra el suelo claro y contra
    // el cultivo oscuro (antes, PVC claro sobre tierra clara «se notaba muy poco»).
    float canto = 1.0 - abs(dot(n, normalize(uOjo - vP)));
    // La unión: el codo entero, o un anillo de 18 cm cada uCople.x metros (solo de cerca; de lejos
    // mediría menos de un píxel y parpadearía). Sin seno: fract de la distancia.
    float dCople = abs(fract(vDist / max(uCople.x, 0.01) + 0.5) - 0.5) * uCople.x;
    float union_ = max(uEsNudo, uCople.y * step(0.01, uCople.x) * (1.0 - smoothstep(0.08, 0.1, dCople)));
    vec3 base = mix(uColor, uNudo, union_);
    // Cielo arriba, rebote cálido abajo y el sol de la escena (misma receta que el equipo).
    float dif = max(dot(n, vec3(${SOL.x.toFixed(4)}, ${SOL.y.toFixed(4)}, ${SOL.z.toFixed(4)})), 0.0);
    vec3 c = base * (0.5 + 0.22 * (n.y * 0.5 + 0.5) + 0.42 * dif);
    // Un filo de luz a lo largo del lomo: es lo que hace leer «tubo» y no «barra».
    c += vec3(0.16) * pow(max(n.y, 0.0), 10.0);
    // El agua corriendo: un pulso por periodo, con la cola larga hacia atrás.
    float f = fract((vDist - uTiempo * uVel) / uPaso);
    float pulso = smoothstep(0.0, 0.18, f) * (1.0 - smoothstep(0.18, 0.75, f));
    c = mix(c, uBrillo, pulso * uFlujo * uCaudal * (0.55 + 0.45 * max(n.y, 0.0)));
    // Natural: borde de luz suave (el tubo se lee redondo y se despega del suelo) y el filo oscuro
    // apenas; Industrial: el filo nítido de siempre.
    c += mix(uRim.rgb, c * 1.6, 0.35) * uRim.a * pow(canto, uRimExp) * (1.0 - uRimDuro) * (0.6 + 0.4 * max(n.y, 0.0));
    c = mix(c, uFilo, smoothstep(0.62, 0.95, canto) * mix(0.45, 1.0, uRimDuro));
    gl_FragColor = vec4(mix(c, uBrumaColor, vBruma), 1.0);
}`;

// Lado de la rejilla en que se reparten los tubos para descartar los que quedan fuera de la vista.
const CELDA_TUBOS_M = CELDA_RIEGO_M;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const _y = new THREE.Vector3(0, 1, 0);

/**
 * Tubos de UN tipo para todas sus líneas.
 * @param {Array<Array<[number, number]>>} lineas  en lng/lat
 * @param {(ll: [number, number]) => [number, number]} local  lng/lat → [x, z] en metros
 * @param {keyof TUBOS} tipo
 * @returns {THREE.Group|null}  con `userData.ajustar(minM, wc)` y `userData.animar(t, caudal)`
 */
export function tubosDe(lineas, local, tipo, tema = 'natural') {
    const T = { ...TUBOS[tipo], ...(tema === 'endfield' ? TUBOS_INDUSTRIAL[tipo] : null) };
    let tramos = 0;
    let nudos = 0;
    for (const l of lineas) { tramos += l.length - 1; nudos += l.length; }
    if (!tramos) return null;
    // Geometría propia (unos KB): compartida, soltar una malla borraba los búferes de las demás.
    // Tubos de pocos píxeles: 6 a 8 lados bastan. El codo es media esfera de pocas caras (cientos de
    // cintas tienen dos puntas cada una: la esfera fina eran la mayoría de los triángulos).
    // La tubería y la manguera, más redondas (se ven de cerca y son pocos tramos); cinta y cable igual.
    const lados = (GAMA.tactil ? 6 : 8) + (T.nudo ? 2 : 0);
    const geoCilindro = new THREE.CylinderGeometry(1, 1, 1, lados, 1, true).translate(0, 0.5, 0);
    const geoEsfera = new THREE.SphereGeometry(1, lados, 4);
    const ojo = { value: new THREE.Vector3(0, 1e6, 0) }; // compartido por tubos y codos
    const conNudo = Boolean(T.nudo);
    const material = (forma) => new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
            uForma: { value: new THREE.Vector3(...forma) },
            uRadio: { value: T.radio },
            uMinM: { value: 0 },
            uWc: { value: 1 },
            uAltura: { value: T.altura },
            uVer: { value: 1 },
            uColor: { value: new THREE.Color(T.color) },
            uBrillo: { value: new THREE.Color(T.brillo) },
            uFlujo: { value: T.flujo },
            uPaso: { value: T.paso },
            uVel: { value: T.vel },
            uTiempo: { value: 0 },
            uCaudal: { value: 1 },
            uGuion: { value: new THREE.Vector2(...(T.guion ?? [0, 0])) },
            uFilo: { value: new THREE.Color(T.filo) },
            uOjo: ojo, uBruma: BRUMA.uBruma, uBrumaColor: BRUMA.uBrumaColor,
            uRim: U.uRim, uRimExp: U.uRimExp, uRimDuro: U.uRimDuro,
            uGordo: { value: conNudo && forma[1] ? T.gordo : 1 },
            uNudo: { value: new THREE.Color(T.nudo ?? T.color) },
            uEsNudo: { value: conNudo && forma[1] ? 1 : 0 },
            uCople: { value: new THREE.Vector2(forma[1] ? 0 : T.cople ?? 0, 0) },
        },
    });
    const matTubo = material([1, 0, 1]);
    const matCodo = material([1, 1, 1]);
    // SIMDES (client): los tramos y codos se reparten en TROZOS por rejilla (CELDA_M): cada uno es su
    // propia malla instanciada y `alVer` descarta los que caen fuera de la vista. Antes era UNA malla
    // con todas las parcelas: con 1 800 cintas se dibujaban 430 000 triángulos mirase donde mirase.
    const segs = [];
    const nodos = [];
    for (const l of lineas) {
        let previo = local(l[0]);
        let dist = 0;
        nodos.push({ m: new THREE.Matrix4().makeTranslation(previo[0], 0, previo[1]), d: 0, x: previo[0], z: previo[1] });
        for (let i = 1; i < l.length; i++) {
            const actual = local(l[i]);
            const dx = actual[0] - previo[0];
            const dz = actual[1] - previo[1];
            const largo = Math.hypot(dx, dz);
            _q.setFromUnitVectors(_y, _d.set(dx, 0, dz).normalize());
            if (largo < 1e-6) _q.identity();
            segs.push({
                m: new THREE.Matrix4().compose(_p.set(previo[0], 0, previo[1]), _q, _s.set(1, Math.max(largo, 1e-4), 1)),
                d: dist, largo, x: (previo[0] + actual[0]) / 2, z: (previo[1] + actual[1]) / 2,
                x0: Math.min(previo[0], actual[0]), x1: Math.max(previo[0], actual[0]),
                z0: Math.min(previo[1], actual[1]), z1: Math.max(previo[1], actual[1]),
            });
            dist += largo;
            nodos.push({ m: new THREE.Matrix4().makeTranslation(actual[0], 0, actual[1]), d: dist, x: actual[0], z: actual[1] });
            previo = actual;
        }
    }
    const trozos = new Map();
    const celdaDe = rejillaPara(CELDA_TUBOS_M, nodos.map((nd) => [nd.x, nd.z])); // los tramos caen entre nodos
    const trozoDe = (x, z) => {
        const k = celdaDe(x, z);
        if (!trozos.has(k)) trozos.set(k, { segs: [], nodos: [], caja: new THREE.Box3().makeEmpty() });
        return trozos.get(k);
    };
    for (const sg of segs) {
        const t = trozoDe(sg.x, sg.z);
        t.segs.push(sg);
        t.caja.expandByPoint(_p.set(sg.x0, 0, sg.z0)).expandByPoint(_p.set(sg.x1, 0, sg.z1));
    }
    for (const nd of nodos) {
        const t = trozoDe(nd.x, nd.z);
        t.nodos.push(nd);
        t.caja.expandByPoint(_p.set(nd.x, 0, nd.z));
    }
    const g = new THREE.Group();
    const lista = [];
    const hacer = (base, mat, items, esTramo) => {
        if (!items.length) return null;
        // Geometría del trozo: comparte posición, normal e índice con la base; solo `aTramo` es suyo.
        const geo = new THREE.BufferGeometry();
        geo.index = base.index;
        for (const nombre of Object.keys(base.attributes)) geo.setAttribute(nombre, base.attributes[nombre]);
        const aT = new Float32Array(items.length * 2);
        const malla = new THREE.InstancedMesh(geo, mat, items.length);
        items.forEach((it, i) => { malla.setMatrixAt(i, it.m); aT[i * 2] = it.d; aT[i * 2 + 1] = esTramo ? it.largo : 0; });
        geo.setAttribute('aTramo', new THREE.InstancedBufferAttribute(aT, 2));
        malla.instanceMatrix.needsUpdate = true;
        malla.frustumCulled = false;
        g.add(malla);
        return malla;
    };
    for (const t of trozos.values()) {
        const mallas = [hacer(geoCilindro, matTubo, t.segs, true), hacer(geoEsfera, matCodo, t.nodos, false)].filter(Boolean);
        t.caja.max.y = T.altura + T.radio * 2;
        lista.push({ mallas, caja: t.caja });
    }
    const mats = [matTubo, matCodo];
    let margen = 1;
    const _cj = new THREE.Box3();
    /** Cada cuadro: solo los trozos que caen en la vista (frustum) se dibujan. */
    g.userData.alVer = (frustum, _o, _f, recalcular = true) => {
        if (!recalcular) return;
        for (const t of lista) {
            _cj.copy(t.caja);
            _cj.min.addScalar(-margen); _cj.max.addScalar(margen);
            const ve = frustum.intersectsBox(_cj);
            for (const m of t.mallas) m.visible = ve;
        }
    };
    g.userData.tipo = 'tubo';
    g.userData.clave = tipo;
    g.userData.conFlujo = T.flujo > 0;
    /** Metros por píxel CSS y `w` de recorte en el centro de la vista; `ver` 0..1 (entrada). */
    g.userData.ajustar = (mPorPx, wc, ver = 1, ojoCamara = null) => {
        const minM = (T.minPx * mPorPx) / 2;
        margen = Math.max(T.radio, minM) * 2 + 0.5;
        // Los coples solo cuando el tubo ya va a su grosor real (de cerca).
        const cerca = Math.min(1, Math.max(0, (T.radio * 1.6 - minM) / (T.radio * 0.6)));
        for (const m of mats) { m.uniforms.uMinM.value = minM; m.uniforms.uWc.value = wc; m.uniforms.uVer.value = ver; m.uniforms.uCople.value.y = cerca; }
        if (ojoCamara) ojo.value.copy(ojoCamara);
    };
    g.userData.animar = (tiempo, caudal = 1) => {
        for (const m of mats) { m.uniforms.uTiempo.value = tiempo; m.uniforms.uCaudal.value = caudal; }
    };
    return g;
}
