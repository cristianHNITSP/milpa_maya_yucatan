// Modelos 3D del equipo de bombeo solar, hechos con geometría y a escala real.
//
// Pedido: "un rework a todo lo relacionado con geometría, paneles, bombas…
// quiero algo mega profesional y ya no prototipo". Hasta aquí la bomba y el
// controlador eran CARTELES: un dibujo plano que encaraba a la cámara
// (equipoModelos3d.js::cartel). De cerca se leían como iconos pegados en el
// terreno, y es lo primero que delataba el prototipo.
//
// Cada pieza es ahora un conjunto de primitivas con las medidas de la pieza
// real (bomba superficial de pozo, inversor/controlador en poste, fila de
// módulos en caballete, recinto con cerca), y dos acabados:
//
//   · 'natural'  — Phong con brillo en lo metálico, colores de catálogo
//                  (motor azul de bomba, galvanizado, concreto).
//   · 'endfield' — curiosidad: el lenguaje de Arknights: Endfield. Sombreado
//                  por bandas (MeshToonMaterial con rampa de 3 tonos), contorno
//                  negro por CASCO INVERTIDO (la técnica clásica del anime 3D:
//                  una copia un poco más grande, por dentro y en negro),
//                  cuerpos gris claro industrial, acentos amarillo ácido
//                  (#FFE600), franjas de peligro y cian holográfico.
//
// Origen de cada modelo en el suelo, en su centro; +Z es el FRENTE (riegoCapa3d
// lo gira hacia el pozo). `userData.anchoM` es el ancho que usa
// `ajustarAlZoom` para el mínimo en píxeles, y `userData.animar(t)` —si lo
// hay— mueve lo que se mueve (ventilador, LEDs, anillo holográfico); lo llama
// el render de la capa, así que en reposo (sin latido) no gasta nada.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GAMA } from '../../gama.js';
const TACTIL = GAMA.tactil;

// ── Paletas ─────────────────────────────────────────────────────────────
const PALETAS = {
    natural: {
        concreto: '#C2BDB2', agua: '#1E4A63', acero: '#A9B1B7', aceroOscuro: '#5E666C',
        motor: '#2F6E9E', laton: '#B08A3E', volante: '#B3312A', esfera: '#F2F2EE',
        gabinete: '#D5D9DC', visera: '#BEC3C7', pantalla: '#3FB6D9', ledVerde: '#3BD16F', ledAmbar: '#F2A33A',
        marco: '#C9D0D4', patas: '#8A9398', zapata: '#B4AFA5', grava: '#C4BBA8', cerca: '#7D858A', alambre: '#9AA2A7',
        acento: '#2F6E9E', franjaA: '#F2C230', franjaB: '#2B2D30',
    },
    endfield: {
        concreto: '#8E9095', agua: '#15303D', acero: '#E6E4DC', aceroOscuro: '#2A2C30',
        motor: '#E6E4DC', laton: '#FFE600', volante: '#FFE600', esfera: '#F5F5F0',
        gabinete: '#E6E4DC', visera: '#2A2C30', pantalla: '#36E3FF', ledVerde: '#36E3FF', ledAmbar: '#FFE600',
        marco: '#2A2C30', patas: '#E6E4DC', zapata: '#3A3C41', grava: '#3A3C41', cerca: '#2A2C30', alambre: '#FFE600',
        acento: '#FFE600', franjaA: '#FFE600', franjaB: '#1B1C1F',
    },
};
const CONTORNO = '#141518';
const ANCHO_CONTORNO_M = 0.018;

// ── Materiales, uno por (tema, clave) ───────────────────────────────────
const cacheMat = new Map();
let rampaToon = null;
function rampa() {
    if (rampaToon) return rampaToon;
    // Tres bandas: sombra, medio tono y luz. Es lo que da el "cel" de Endfield.
    const datos = new Uint8Array([70, 160, 255]);
    rampaToon = new THREE.DataTexture(datos, 3, 1, THREE.RedFormat);
    rampaToon.minFilter = THREE.NearestFilter;
    rampaToon.magFilter = THREE.NearestFilter;
    rampaToon.generateMipmaps = false;
    rampaToon.needsUpdate = true;
    return rampaToon;
}

function mat(tema, clave, { emisivo = false, brillo = 30, mapa = null } = {}) {
    // En táctil el brillo no cuenta (Lambert no lo usa): sin él en la clave, el acero de brillo 40 y
    // el de 60 son UN material, y al hornear van en la misma llamada de dibujo.
    const k = `${tema}|${clave}|${emisivo}|${TACTIL && !emisivo && tema !== 'endfield' ? '' : brillo}|${mapa ? mapa.uuid : ''}`;
    if (cacheMat.has(k)) return cacheMat.get(k);
    // Con textura el color es blanco (no la tiñe); sin ella, el de la paleta o
    // el hex literal que se pasó como clave.
    const color = mapa ? '#ffffff' : (PALETAS[tema][clave] ?? clave);
    let m;
    if (emisivo) {
        m = new THREE.MeshBasicMaterial({ color, map: mapa, toneMapped: false });
    } else if (tema === 'endfield') {
        m = new THREE.MeshToonMaterial({ color, gradientMap: rampa(), map: mapa });
    } else {
        // SIMDES (client): en pantallas táctiles, Lambert (luz por vértice, sin brillo especular): en
        // iOS el Phong por píxel bajaba mucho los cuadros con el equipo y los aspersores a la vista
        // (reportado a 7 cuadros por segundo). En computadora sigue el brillo del metal.
        m = TACTIL
            ? new THREE.MeshLambertMaterial({ color, map: mapa })
            : new THREE.MeshPhongMaterial({ color, shininess: brillo, specular: '#3a3a3a', map: mapa });
    }
    cacheMat.set(k, m);
    return m;
}

// ── Texturas de lienzo, una vez ─────────────────────────────────────────
const cacheTex = new Map();
function lienzoTex(clave, ancho, alto, pintar, repetir = true) {
    if (cacheTex.has(clave)) return cacheTex.get(clave);
    const c = document.createElement('canvas');
    c.width = ancho; c.height = alto;
    pintar(c.getContext('2d'), ancho, alto);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repetir) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
    t.anisotropy = 4;
    cacheTex.set(clave, t);
    return t;
}

/** Franjas de peligro diagonales. */
function texFranjas(tema) {
    const p = PALETAS[tema];
    return lienzoTex(`franjas-${tema}`, 64, 64, (c, w, h) => {
        c.fillStyle = p.franjaB; c.fillRect(0, 0, w, h);
        c.fillStyle = p.franjaA;
        for (let i = -h; i < w; i += 32) {
            c.beginPath(); c.moveTo(i, h); c.lineTo(i + 16, h); c.lineTo(i + 16 + h, 0); c.lineTo(i + h, 0); c.closePath(); c.fill();
        }
    });
}

/** Grava (natural) o losa técnica con retícula (endfield). */
function texSuelo(tema) {
    const p = PALETAS[tema];
    return lienzoTex(`suelo-${tema}`, 256, 256, (c, w, h) => {
        c.fillStyle = p.grava; c.fillRect(0, 0, w, h);
        if (tema === 'endfield') {
            c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 2;
            for (let i = 0; i <= w; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); }
            c.strokeStyle = 'rgba(255,230,0,0.35)'; c.lineWidth = 1;
            for (let i = 32; i < w; i += 64) { c.beginPath(); c.moveTo(i - 6, i); c.lineTo(i + 6, i); c.moveTo(i, i - 6); c.lineTo(i, i + 6); c.stroke(); }
            return;
        }
        // Piedrecillas: tres tonos, deterministas.
        let s = 11;
        const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        for (let i = 0; i < 2200; i++) {
            const t = azar();
            // Contraste BAJO: la losa es fondo, no protagonista.
            c.fillStyle = t < 0.33 ? '#B3AA97' : t < 0.66 ? '#D2CAB8' : '#A69D8A';
            c.fillRect(azar() * w, azar() * h, 1 + azar() * 2.5, 1 + azar() * 2.5);
        }
    });
}

/** Placa de identificación con texto técnico. */
function texPlaca(tema, texto) {
    return lienzoTex(`placa-${tema}-${texto}`, 256, 64, (c, w, h) => {
        const endf = tema === 'endfield';
        c.fillStyle = endf ? '#1B1C1F' : '#EDEFF0'; c.fillRect(0, 0, w, h);
        if (endf) { c.fillStyle = '#FFE600'; c.fillRect(0, 0, 10, h); }
        c.fillStyle = endf ? '#FFE600' : '#2B2D30';
        c.font = 'bold 30px monospace'; c.textBaseline = 'middle';
        c.fillText(texto, endf ? 22 : 14, h / 2);
    }, false);
}

// ── Primitivas ──────────────────────────────────────────────────────────
function caja(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
function cil(r, h, material, seg = 16, r2 = r) { return new THREE.Mesh(new THREE.CylinderGeometry(r, r2, h, seg), material); }
const en = (m, x, y, z) => { m.position.set(x, y, z); return m; };

/** Tubo recto entre dos puntos. */
function tubo(a, b, r, material) {
    const va = new THREE.Vector3(...a); const vb = new THREE.Vector3(...b);
    const largo = va.distanceTo(vb);
    const m = cil(r, largo, material, 12);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
}

/**
 * Contorno negro por casco invertido, solo en 'endfield'. Para cada malla,
 * una copia por dentro (BackSide) escalada lo justo para asomar
 * ANCHO_CONTORNO_M por cada lado — escala por eje sobre su caja, así una
 * pieza plana y una alargada tienen el mismo grosor de línea.
 */
function conContorno(grupo, tema) {
    if (tema !== 'endfield') return grupo;
    const negro = new THREE.MeshBasicMaterial({ color: CONTORNO, side: THREE.BackSide });
    const cascos = [];
    grupo.traverse((o) => {
        if (!o.isMesh || o.userData.sinContorno) return;
        o.geometry.computeBoundingBox();
        const t = new THREE.Vector3();
        o.geometry.boundingBox.getSize(t);
        const casco = new THREE.Mesh(o.geometry, negro);
        const f = (v) => (v > 1e-4 ? (v + 2 * ANCHO_CONTORNO_M) / v : 1);
        casco.scale.set(f(t.x), f(t.y), f(t.z));
        casco.userData.sinContorno = true;
        cascos.push([o, casco]);
    });
    for (const [o, casco] of cascos) o.add(casco);
    return grupo;
}

/**
 * HORNEADO: todo lo estático que comparte material, en UNA malla.
 *
 * Cada primitiva era una llamada de dibujo: medido, 265 por cuadro en la capa
 * del riego (368 con los contornos de Endfield) — cada poste de la cerca, cada
 * brida, cada casco. Es la lección de Endfield ("batching por clave de
 * material"): se juntan las geometrías por material, con su transformación
 * ya aplicada. Lo que se mueve (`userData.animado`) y las mallas con varios
 * materiales se quedan como estaban.
 */
function hornear(grupo) {
    grupo.updateMatrixWorld(true);
    const inversa = grupo.matrixWorld.clone().invert();
    const porMaterial = new Map();
    const quitar = [];
    const visitar = (o) => {
        if (o.userData.animado) return;
        if (o.isMesh && !Array.isArray(o.material)) {
            const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
            for (const nombre of Object.keys(g.attributes)) {
                if (!['position', 'normal', 'uv'].includes(nombre)) g.deleteAttribute(nombre);
            }
            if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
            g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inversa, o.matrixWorld));
            const k = o.material.uuid;
            if (!porMaterial.has(k)) porMaterial.set(k, { material: o.material, geos: [], orden: o.renderOrder });
            porMaterial.get(k).geos.push(g);
            quitar.push(o);
        }
        for (const hijo of o.children) visitar(hijo);
    };
    for (const hijo of grupo.children) visitar(hijo);
    for (const o of quitar) {
        o.parent?.remove(o);
        o.geometry.dispose();
    }
    for (const { material, geos, orden } of porMaterial.values()) {
        const fundida = new THREE.Mesh(mergeGeometries(geos, false), material);
        fundida.renderOrder = orden;
        grupo.add(fundida);
        for (const g of geos) g.dispose();
    }
    return grupo;
}

/** Sombra suave en el suelo: sin ella la pieza flota. */
function sombra(ancho, fondo, z = 0) {
    const m = new THREE.Mesh(
        new THREE.CircleGeometry(1, 28),
        new THREE.MeshBasicMaterial({ color: '#0B1216', transparent: true, opacity: 0.24, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.scale.set(ancho / 2, fondo / 2, 1);
    m.position.set(0, 0.02, z);
    m.userData.sinContorno = true;
    return m;
}

/** Anillo holográfico (endfield): gira sobre la pieza. */
function holograma(radio, altura) {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: '#36E3FF', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const aro = new THREE.Mesh(new THREE.RingGeometry(radio * 0.92, radio, 48, 1, 0, Math.PI * 1.6), m);
    aro.rotation.x = -Math.PI / 2;
    const aro2 = new THREE.Mesh(new THREE.RingGeometry(radio * 0.7, radio * 0.74, 48, 1, Math.PI, Math.PI * 0.9), m);
    aro2.rotation.x = -Math.PI / 2;
    g.add(aro, aro2);
    g.position.y = altura;
    g.userData.animado = true;
    g.traverse((o) => { o.userData.sinContorno = true; });
    g.userData.giro = (t) => { aro.rotation.z = t * 0.9; aro2.rotation.z = -t * 1.4; };
    return g;
}

// ── La bomba: superficial, en el brocal del pozo ────────────────────────
/**
 * Brocal de concreto con el agua dentro y su tapa, patín de acero, motor
 * horizontal con aletas y caja de conexiones, voluta, tubo de descarga con
 * bridas, válvula de compuerta con volante y manómetro. ~1.2 × 1.2 m.
 */
export function modeloBomba(tema = 'natural') {
    if (tema === 'endfield') return bombaIndustrial();
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    // Pozo, atrás.
    const brocal = en(cil(0.42, 0.34, M('concreto', { brillo: 5 }), 28, 0.45), 0, 0.17, -0.3);
    const agua = en(new THREE.Mesh(new THREE.CircleGeometry(0.34, 28), M('agua', { brillo: 90 })), 0, 0.345, -0.3);
    agua.rotation.x = -Math.PI / 2;
    const tapa = en(caja(0.36, 0.025, 0.7, M('aceroOscuro', { brillo: 60 })), 0.17, 0.355, -0.3);
    const bajada = tubo([0, 0.2, -0.3], [0, 0.62, -0.3], 0.045, M('acero', { brillo: 80 }));
    const codoPozo = en(new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), M('acero', { brillo: 80 })), 0, 0.62, -0.3);
    const alPozo = tubo([0, 0.62, -0.3], [0, 0.62, -0.02], 0.045, M('acero', { brillo: 80 }));
    const bajaBomba = tubo([0, 0.62, -0.02], [0, 0.3, 0.06], 0.045, M('acero', { brillo: 80 }));
    // Patín (en endfield, franjas de peligro en el canto).
    const skid = en(caja(0.95, 0.08, 0.46, tema === 'endfield' ? mat(tema, 'franjas', { mapa: texFranjas(tema) }) : M('aceroOscuro', { brillo: 40 })), 0, 0.04, 0.3);
    // Motor: cilindro horizontal con aletas.
    const motor = en(cil(0.15, 0.44, M('motor', { brillo: 70 }), 24), -0.14, 0.27, 0.3);
    motor.rotation.z = Math.PI / 2;
    const aletas = [];
    for (let i = 0; i < 6; i++) {
        const a = en(cil(0.162, 0.014, M('motor', { brillo: 70 }), 24), -0.3 + i * 0.058, 0.27, 0.3);
        a.rotation.z = Math.PI / 2; aletas.push(a);
    }
    const tapaVentilador = en(cil(0.14, 0.07, M('aceroOscuro', { brillo: 30 }), 24), -0.4, 0.27, 0.3);
    tapaVentilador.rotation.z = Math.PI / 2;
    // El ventilador, a la vista por la rejilla: aspas que giran.
    const ventilador = new THREE.Group();
    for (let i = 0; i < 4; i++) {
        const aspa = caja(0.012, 0.2, 0.05, M('acero', { brillo: 60 }));
        aspa.rotation.x = (i * Math.PI) / 4;
        ventilador.add(aspa);
    }
    ventilador.position.set(-0.44, 0.27, 0.3);
    hornear(ventilador); // las cuatro aspas en una llamada (gira entero)
    ventilador.userData.animado = true;
    const cajaCon = en(caja(0.12, 0.09, 0.11, M('aceroOscuro', { brillo: 40 })), -0.1, 0.46, 0.3);
    const patas = [-0.3, 0.02].map((x) => en(caja(0.06, 0.1, 0.28, M('aceroOscuro', { brillo: 40 })), x, 0.13, 0.3));
    // Voluta y descarga.
    const voluta = en(cil(0.18, 0.13, M('motor', { brillo: 70 }), 28), 0.16, 0.27, 0.3);
    voluta.rotation.z = Math.PI / 2;
    const brida = (x, y, z, eje) => {
        const b = en(cil(0.085, 0.022, M('acero', { brillo: 80 }), 20), x, y, z);
        if (eje === 'z') b.rotation.x = Math.PI / 2;
        return b;
    };
    const descargaV = tubo([0.16, 0.42, 0.3], [0.16, 0.82, 0.3], 0.05, M('acero', { brillo: 80 }));
    const valvula = en(caja(0.13, 0.13, 0.13, M('laton', { brillo: 90 })), 0.16, 0.6, 0.3);
    const vastago = tubo([0.16, 0.66, 0.3], [0.16, 0.74, 0.3], 0.012, M('acero', { brillo: 80 }));
    const volante = en(new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 24), M('volante', { brillo: 50 })), 0.16, 0.75, 0.3);
    volante.rotation.x = Math.PI / 2;
    const codo = en(new THREE.Mesh(new THREE.SphereGeometry(0.062, 16, 12), M('acero', { brillo: 80 })), 0.16, 0.84, 0.3);
    const descargaH = tubo([0.16, 0.84, 0.3], [0.16, 0.84, 0.62], 0.05, M('acero', { brillo: 80 }));
    const manometro = en(cil(0.052, 0.03, M('esfera', { brillo: 90 }), 20), 0.16, 0.95, 0.3);
    manometro.rotation.x = Math.PI / 2;
    const cuelloMano = tubo([0.16, 0.88, 0.3], [0.16, 0.92, 0.3], 0.01, M('laton', { brillo: 90 }));
    g.add(brocal, agua, tapa, bajada, codoPozo, alPozo, bajaBomba, skid, motor, ...aletas, tapaVentilador, ventilador,
        cajaCon, ...patas, voluta, descargaV, valvula, vastago, volante, codo, descargaH, manometro, cuelloMano,
        brida(0.16, 0.45, 0.3), brida(0.16, 0.53, 0.3), brida(0.16, 0.84, 0.56, 'z'));
    if (tema === 'endfield') {
        const placa = en(caja(0.3, 0.075, 0.005, mat(tema, 'placa-bomba', { emisivo: true, mapa: texPlaca(tema, 'PS-01 PUMP') })), -0.14, 0.27, 0.46);
        placa.userData.sinContorno = true;
        g.add(placa);
    }
    conContorno(g, tema);
    g.add(sombra(1.3, 1.25, 0));
    hornear(g);
    const holo = tema === 'endfield' ? holograma(0.7, 1.25) : null;
    if (holo) g.add(holo);
    g.userData.anchoM = 1.0;
    // `encendido` 0..1: con la lluvia el riego se pausa y el motor FRENA
    // hasta parar (no se congela de golpe). Por eso el giro se acumula en
    // vez de salir de `t` directo.
    let giro = 0; let tAntes = null;
    g.userData.animar = (t, encendido = 1) => {
        if (tAntes !== null) giro += Math.max(0, Math.min(0.1, t - tAntes)) * 22 * encendido;
        tAntes = t;
        ventilador.rotation.x = giro;   // gira rápido: el motor está en marcha
        holo?.userData.giro(t);
    };
    return g;
}

// ── El controlador (inversor de bombeo solar), en su poste ─────────────
export function modeloControlador(tema = 'natural') {
    if (tema === 'endfield') return controladorIndustrial();
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    const base = en(caja(0.26, 0.03, 0.26, M('zapata', { brillo: 5 })), 0, 0.015, 0);
    const poste = en(caja(0.06, 1.35, 0.06, M('patas', { brillo: 60 })), 0, 0.69, -0.02);
    const soporte = en(caja(0.3, 0.05, 0.06, M('patas', { brillo: 60 })), 0, 1.02, 0.03);
    const gabinete = en(caja(0.42, 0.54, 0.2, M('gabinete', { brillo: 40 })), 0, 1.05, 0.14);
    const visera = en(caja(0.5, 0.025, 0.3, M('visera', { brillo: 40 })), 0, 1.345, 0.16);
    visera.rotation.x = 0.2;
    const junta = en(caja(0.004, 0.5, 0.005, M('aceroOscuro')), 0.12, 1.05, 0.242);
    const pantalla = en(caja(0.2, 0.1, 0.006, M('pantalla', { emisivo: true })), -0.05, 1.16, 0.243);
    pantalla.userData.sinContorno = true;
    const leds = ['ledVerde', 'ledVerde', 'ledAmbar'].map((c, i) => {
        const l = en(new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), M(c, { emisivo: true })), -0.12 + i * 0.05, 1.05, 0.245);
        l.userData.sinContorno = true;
        return l;
    });
    const glandulas = [-0.1, 0, 0.1].map((x) => en(cil(0.016, 0.04, M('aceroOscuro'), 10), x, 0.765, 0.14));
    const conduit = tubo([0.1, 0.75, 0.14], [0.1, 0.05, 0.14], 0.018, M('aceroOscuro', { brillo: 40 }));
    const conduit2 = tubo([0.1, 0.05, 0.14], [0.1, 0.03, 0.45], 0.018, M('aceroOscuro', { brillo: 40 }));
    g.add(base, poste, soporte, gabinete, visera, junta, pantalla, ...leds, ...glandulas, conduit, conduit2);
    if (tema === 'endfield') {
        const franja = en(caja(0.422, 0.05, 0.202, mat(tema, 'franjas', { mapa: texFranjas(tema) })), 0, 0.81, 0.14);
        const placa = en(caja(0.3, 0.075, 0.005, mat(tema, 'placa-ctrl', { emisivo: true, mapa: texPlaca(tema, 'INV-01 CTRL') })), -0.02, 0.93, 0.243);
        placa.userData.sinContorno = true;
        g.add(franja, placa);
    }
    conContorno(g, tema);
    g.add(sombra(0.6, 0.6, 0.08));
    const holo = tema === 'endfield' ? holograma(0.42, 1.6) : null;
    if (holo) g.add(holo);
    g.userData.anchoM = 0.5;
    // LEDs: el verde late (hay comunicación). Su material es PROPIO —una
    // copia al crear, no por cuadro—: el de la caché lo comparten todas las
    // piezas y latirían todas a la vez.
    leds[0].material = leds[0].material.clone();
    leds[0].userData.animado = true;
    const colorLed = leds[0].material.color.clone();
    // Después de marcar el LED como animado: si no, se fundiría con el resto.
    hornear(g);
    // En pausa por lluvia el verde deja de latir y se queda tenue: el
    // controlador está vivo pero no bombea.
    g.userData.animar = (t, encendido = 1) => {
        const latido = 0.55 + 0.45 * Math.sin(t * 5.5);
        leds[0].material.color.copy(colorLed).multiplyScalar(0.3 + (latido - 0.3) * encendido);
        holo?.userData.giro(t);
    };
    return g;
}

// La cara de los módulos, UNA por tema y textura (era un material nuevo por fila: un programa y una
// llamada de más por cada fila de paneles).
const cacheCara = new Map();
function matCaraModulos(tema, textura) {
    const k = `${tema}|${textura.uuid}`;
    if (!cacheCara.has(k)) {
        cacheCara.set(k, tema === 'endfield'
            ? new THREE.MeshToonMaterial({ map: textura, gradientMap: rampa() })
            : TACTIL ? new THREE.MeshLambertMaterial({ map: textura }) : new THREE.MeshPhongMaterial({ map: textura, shininess: 120, specular: '#6f7f8f' }));
    }
    return cacheCara.get(k);
}

// ── La fila de módulos sobre su caballete ───────────────────────────────
/**
 * `dim` = [ancho de la fila, largo del módulo, alto]; `n` módulos; inclinación
 * en grados (la latitud). Cada módulo con su marco de aluminio; patas de
 * perfil cuadrado sobre zapatas, arriostrado diagonal y riel delantero.
 */
export function modeloEstructura(dim, n = 1, inclinacion = 21, tema = 'natural', caraModulo = null) {
    if (tema === 'endfield') return estructuraIndustrial(dim, n, inclinacion);
    const [anchoFila, largo, alto] = dim;
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    const tilt = THREE.MathUtils.degToRad(inclinacion);
    const alturaFrente = Math.max(0.45, alto * 0.5);
    const subida = largo * Math.sin(tilt);
    const yCentro = alturaFrente + subida / 2;
    const fondo = (largo / 2) * Math.cos(tilt);

    // Los módulos, cada uno con su celda y su marco, en un grupo inclinado.
    const placa = new THREE.Group();
    placa.position.y = yCentro;
    placa.rotation.x = -tilt;
    const anchoModulo = anchoFila / n;
    const matCara = caraModulo ? matCaraModulos(tema, caraModulo) : M('#1F3F66', { brillo: 120 });
    for (let i = 0; i < n; i++) {
        const x = -anchoFila / 2 + anchoModulo * (i + 0.5);
        // La placa con UN material (marco) y la cara de celdas como plano encima: con seis
        // materiales por caja no se horneaba y cada módulo costaba seis llamadas de dibujo.
        const cara = en(caja(anchoModulo - 0.03, 0.03, largo - 0.03, M('marco', { brillo: 90 })), x, 0, 0);
        const celdas = en(new THREE.Mesh(new THREE.PlaneGeometry(anchoModulo - 0.03, largo - 0.03), matCara), x, 0.0155, 0);
        celdas.rotation.x = -Math.PI / 2;
        celdas.userData.sinContorno = true;
        placa.add(celdas);
        const bordes = [
            en(caja(anchoModulo, 0.045, 0.035, M('marco', { brillo: 90 })), x, 0.005, largo / 2 - 0.0175),
            en(caja(anchoModulo, 0.045, 0.035, M('marco', { brillo: 90 })), x, 0.005, -largo / 2 + 0.0175),
            en(caja(0.035, 0.045, largo, M('marco', { brillo: 90 })), x - anchoModulo / 2 + 0.0175, 0.005, 0),
            en(caja(0.035, 0.045, largo, M('marco', { brillo: 90 })), x + anchoModulo / 2 - 0.0175, 0.005, 0),
        ];
        placa.add(cara, ...bordes);
    }
    // Largueros bajo los módulos.
    for (const z of [-largo * 0.3, largo * 0.3]) placa.add(en(caja(anchoFila, 0.05, 0.05, M('patas', { brillo: 60 })), 0, -0.05, z));
    g.add(placa);

    // Patas, zapatas y arriostrado, en cada extremo y en las juntas.
    const xs = [-anchoFila / 2 + 0.1, anchoFila / 2 - 0.1];
    if (n > 2) for (let i = 1; i < n; i += 1) xs.push(-anchoFila / 2 + (i * anchoFila) / n);
    const hTras = alturaFrente + subida;
    for (const x of xs) {
        const tras = en(caja(0.06, hTras, 0.06, M('patas', { brillo: 60 })), x, hTras / 2, -fondo * 0.9);
        const del = en(caja(0.06, alturaFrente, 0.06, M('patas', { brillo: 60 })), x, alturaFrente / 2, fondo * 0.9);
        const zt = en(caja(0.2, 0.12, 0.2, M('zapata', { brillo: 5 })), x, 0.06, -fondo * 0.9);
        const zd = en(caja(0.2, 0.12, 0.2, M('zapata', { brillo: 5 })), x, 0.06, fondo * 0.9);
        const diag = tubo([x, 0.12, fondo * 0.9], [x, hTras * 0.85, -fondo * 0.9], 0.02, M('patas', { brillo: 60 }));
        g.add(tras, del, zt, zd, diag);
    }
    g.add(en(caja(anchoFila, 0.05, 0.05, M('patas', { brillo: 60 })), 0, alturaFrente * 0.5, fondo * 0.9));
    if (tema === 'endfield') {
        g.add(en(caja(anchoFila + 0.1, 0.035, 0.07, mat(tema, 'franjas', { mapa: texFranjas(tema) })), 0, 0.14, fondo * 0.9 + 0.08));
    }
    conContorno(g, tema);
    g.add(sombra(anchoFila + 0.4, fondo * 2 + 0.6, 0.1));
    hornear(g);
    g.userData.fijo = true;
    g.userData.anchoM = anchoFila;
    return g;
}

// ── El recinto del equipo: plataforma y cerca ──────────────────────────
/**
 * `anillo`: vértices del recinto en coordenadas LOCALES [x, z] (metros).
 * Una losa de grava (o de concreto técnico en endfield) apenas elevada, y una
 * cerca de postes con dos hilos — en endfield, barrera baja con franjas.
 */
export function modeloRecinto(anillo, tema = 'natural') {
    const g = new THREE.Group();
    if (!anillo || anillo.length < 3) return g;
    if (tema === 'endfield') return recintoIndustrial(anillo);
    const forma = new THREE.Shape(anillo.map(([x, z]) => new THREE.Vector2(x, -z)));
    const losa = new THREE.Mesh(
        new THREE.ExtrudeGeometry(forma, { depth: 0.06, bevelEnabled: false }),
        mat(tema, 'losa', { mapa: texSuelo(tema) }),
    );
    // Las UV de ExtrudeGeometry van en metros: una baldosa de textura cada 4 m.
    const uv = losa.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
    losa.rotation.x = -Math.PI / 2;
    losa.userData.sinContorno = true;
    g.add(losa);

    const M = (k, o) => mat(tema, k, o);
    const cerrado = [...anillo, anillo[0]];
    for (let i = 0; i + 1 < cerrado.length; i++) {
        const [ax, az] = cerrado[i];
        const [bx, bz] = cerrado[i + 1];
        const largo = Math.hypot(bx - ax, bz - az);
        const pasos = Math.max(1, Math.round(largo / 2.5));
        for (let k = 0; k < pasos; k++) {
            const f = k / pasos;
            const x = ax + (bx - ax) * f;
            const z = az + (bz - az) * f;
            g.add(en(tema === 'endfield' ? caja(0.08, 0.7, 0.08, M('cerca')) : cil(0.035, 1.3, M('cerca', { brillo: 40 }), 8), x, tema === 'endfield' ? 0.35 : 0.65, z));
        }
        if (tema === 'endfield') {
            const barrera = tubo([ax, 0.55, az], [bx, 0.55, bz], 0.035, M('franjas', { mapa: texFranjas(tema) }));
            g.add(barrera);
        } else {
            for (const h of [0.55, 1.1]) g.add(tubo([ax, h, az], [bx, h, bz], 0.008, M('alambre', { brillo: 60 })));
        }
    }
    conContorno(g, tema);
    return hornear(g);
}

// ── El caminante del modo a pie (utils/modoSuelo.js) ────────────────────
/**
 * Técnico de campo a escala real (1.72 m): guayabera, pantalón de trabajo,
 * botas y sombrero de palma; en 'endfield', traje industrial gris claro con
 * hombreras amarillas y visor cian. +Z es el frente. Piernas y brazos cuelgan
 * de pivotes en cadera y hombro, y `userData.paso(dt, velocidad)` los mece
 * con la zancada: la frecuencia sale de la velocidad (una zancada de ~0.75 m),
 * así que al correr no patina ni al caminar corre en el sitio.
 */
export function modeloCaminante(tema = 'natural') {
    const g = new THREE.Group();
    const ef = tema === 'endfield';
    const M = (k, o) => mat(tema, k, o);
    const camisa = M(ef ? '#E6E4DC' : '#EDEBE4', { brillo: 8 });
    const pantalon = M(ef ? '#2A2C30' : '#5E5140', { brillo: 8 });
    const piel = M('#8D5A3B', { brillo: 12 });
    const botas = M(ef ? '#1B1C1F' : '#3A2E25', { brillo: 20 });
    const acento = M(ef ? '#FFE600' : '#D8C38A', { brillo: 10 });

    const pierna = (x) => {
        const p = new THREE.Group();
        p.position.set(x, 0.92, 0);
        p.add(en(caja(0.15, 0.82, 0.16, pantalon), 0, -0.41, 0));
        p.add(en(caja(0.16, 0.1, 0.27, botas), 0, -0.87, 0.04));
        p.userData.animado = true;
        return p;
    };
    const brazo = (x) => {
        const b = new THREE.Group();
        b.position.set(x, 1.42, 0);
        b.add(en(caja(0.11, 0.56, 0.12, camisa), 0, -0.28, 0));
        b.add(en(caja(0.09, 0.12, 0.1, piel), 0, -0.62, 0));
        b.userData.animado = true;
        return b;
    };
    const piernas = [pierna(-0.1), pierna(0.1)];
    const brazos = [brazo(-0.27), brazo(0.27)];
    const torso = en(caja(0.44, 0.58, 0.24, camisa), 0, 1.2, 0);
    const cinto = en(caja(0.45, 0.06, 0.25, M(ef ? '#FFE600' : '#4A3A2A', { brillo: 30 })), 0, 0.93, 0);
    const cuello = en(cil(0.06, 0.08, piel, 10), 0, 1.53, 0);
    const cabeza = en(new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), piel), 0, 1.63, 0);
    g.add(...piernas, ...brazos, torso, cinto, cuello, cabeza);
    if (ef) {
        const hombros = [-0.27, 0.27].map((x) => en(caja(0.16, 0.08, 0.2, acento), x, 1.47, 0));
        const visor = en(caja(0.2, 0.05, 0.02, M('#36E3FF', { emisivo: true })), 0, 1.65, 0.105);
        visor.userData.sinContorno = true;
        const casco = en(new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M('#E6E4DC', { brillo: 20 })), 0, 1.65, 0);
        g.add(...hombros, visor, casco);
    } else {
        // Sombrero de palma: ala ancha y copa baja.
        const ala = en(cil(0.27, 0.02, acento, 24), 0, 1.72, 0);
        const copa = en(cil(0.11, 0.12, acento, 16, 0.13), 0, 1.79, 0);
        const cinta = en(cil(0.131, 0.025, M('#4A3A2A'), 16), 0, 1.745, 0);
        g.add(ala, copa, cinta);
    }
    conContorno(g, tema);
    g.add(sombra(0.7, 0.55));
    hornear(g);

    let fase = 0;
    let amplitud = 0;
    g.userData.paso = (dt, velocidad) => {
        // Amplitud que se acerca a la de la velocidad: al parar, los brazos
        // bajan en vez de congelarse a media zancada.
        const meta = Math.min(0.75, velocidad * 0.16);
        amplitud += (meta - amplitud) * Math.min(1, dt * 10);
        fase += dt * (velocidad / 0.75) * Math.PI;
        const s = Math.sin(fase) * amplitud;
        piernas[0].rotation.x = s; piernas[1].rotation.x = -s;
        brazos[0].rotation.x = -s * 0.8; brazos[1].rotation.x = s * 0.8;
    };
    return g;
}

// ── El aspersor de impacto, sobre su elevador ───────────────────────────
/**
 * Pedido: "los aspersores y goteros no han recibido un remake visual a escala
 * como la bomba, el controlador y los paneles". Era un dibujo plano que
 * encaraba a la cámara. Ahora es la pieza del campo: tubo elevador
 * galvanizado que sale del cultivo, cople y cojinete de latón, el cuerpo con
 * su boquilla inclinada 25° y el BRAZO DE IMPACTO con la cuchara que corta el
 * chorro, su resorte y su contrapeso. ~0.42 m de brazo, 0.48 m de cabezal.
 *
 * Devuelve la PLANTILLA en tres partes horneadas (una malla por material en
 * cada una): lo fijo, la cabeza que gira y el brazo que golpea. Una parcela
 * lleva decenas de aspersores y cada parte suelta era una llamada de dibujo
 * (8 por aspersor, ~700 con 86): equipoModelos3d.js::aspersores las
 * instancia, así todos juntos cuestan lo que uno.
 *
 * Origen a medio metro sobre el dosel (lo pone riegoCapa3d.js): el elevador
 * baja desde ahí y se mete en el cultivo, como en el campo. +Z de la cabeza
 * es hacia donde dispara la boquilla.
 */
export function plantillaAspersor(tema = 'natural') {
    if (tema === 'endfield') return plantillaAspersorIndustrial();
    const M = (k, o) => mat(tema, k, o);
    const galv = M('acero', { brillo: 80 });
    const laton = M('laton', { brillo: 95 });
    const oscuro = M('aceroOscuro', { brillo: 50 });
    // Proporciones de un aspersor de impacto de 3/4", ENGROSADAS ~1.6× en
    // tubos y brazo: a escala real son varillas de 1-2 cm y a la distancia de
    // la cámara se leían como un alambre con un punto (medido con captura a
    // z22). Mismo criterio que la bomba: reconocible antes que milimétrico.
    const ALTO_CABEZA = 0.29;
    const PIVOTE_BRAZO = 0.13;
    const subida = Math.tan((25 * Math.PI) / 180);

    // El ELEVADOR no va aquí: lo instancia equipoModelos3d.js aparte, del
    // dosel a la cabeza, para que al crecer la cabeza (mínimo en píxeles) el
    // tubo se estire hacia arriba y no se hunda bajo el suelo.
    const base = new THREE.Group();
    base.add(
        en(cil(0.036, 0.04, galv, 16), 0, 0.15, 0),                // rosca
        en(cil(0.046, 0.07, laton, 20), 0, 0.2, 0),                // cople
        en(cil(0.036, 0.06, laton, 20), 0, 0.26, 0),               // cojinete
    );
    if (tema === 'endfield') {
        // Collarín con franjas de peligro donde el elevador sale del cultivo.
        base.add(en(cil(0.05, 0.05, mat(tema, 'franjas', { mapa: texFranjas(tema) }), 20), 0, 0.08, 0));
    }

    const cabeza = new THREE.Group();
    const punta = en(cil(0.022, 0.035, oscuro, 14), 0, 0.045 + 0.2 * subida, 0.21);
    punta.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, subida, 1).normalize());
    const resorte = en(new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 18), galv), 0, 0.165, 0);
    resorte.rotation.x = Math.PI / 2;
    cabeza.add(
        en(cil(0.042, 0.08, laton, 20), 0, 0.04, 0),               // cuerpo
        tubo([0, 0.05, 0.02], [0, 0.045 + 0.19 * subida, 0.2], 0.018, laton), // boquilla
        punta,
        tubo([-0.034, 0.07, 0], [-0.034, 0.15, 0], 0.01, laton),   // yugo
        tubo([0.034, 0.07, 0], [0.034, 0.15, 0], 0.01, laton),
        tubo([-0.034, 0.15, 0], [0.034, 0.15, 0], 0.01, laton),
        resorte,
    );

    const brazo = new THREE.Group();
    const cuchara = en(caja(0.05, 0.045, 0.02, laton), 0, -0.018, 0.2);
    cuchara.rotation.x = -0.5;
    const contrapeso = en(cil(0.032, 0.055, oscuro, 14), 0, 0, -0.19);
    contrapeso.rotation.x = Math.PI / 2;
    brazo.add(en(caja(0.022, 0.022, 0.4, oscuro), 0, 0, 0), cuchara, contrapeso);

    for (const parte of [base, cabeza, brazo]) hornear(conContorno(parte, tema));
    return {
        base, cabeza, brazo,
        altoCabeza: ALTO_CABEZA,
        pivoteBrazo: PIVOTE_BRAZO,
        anchoM: 0.42,
        // Altura (sin escalar) desde la que sale el agua: la punta de la boquilla.
        altoCabezalM: ALTO_CABEZA + 0.045 + 0.2 * subida,
        altoM: ALTO_CABEZA + 0.19,
        // Del elevador: radio, material y hasta dónde llega (sin escalar).
        elevador: { radio: 0.03, material: galv, topeM: 0.17 },
    };
}

// ════════════════════════════════════════════════════════════════════════
// ── Tema INDUSTRIAL: componentes al estilo de la fábrica de Endfield ─────
// ════════════════════════════════════════════════════════════════════════
//
// Pedido con capturas del juego: «la infraestructura no se parece a
// Arknights: Endfield, solo por la paleta». Ahí cada máquina es un MÓDULO:
// cuerpo blanco-gris redondeado sobre un ZÓCALO oscuro de esquinas
// chaflanadas, con una banda de acento verde-amarillo, ranuras/rejillas
// emisivas naranja, anillos de luz amarilla en la base y acoples naranja
// que brillan en las tuberías. No buscamos sus texturas ni su detalle:
// la silueta, las proporciones y la iluminación de piezas.
//
//   · bomba       → «Fluid Supply Unit»: torre en reloj de arena.
//   · controlador → «Thermal Bank»: gabinete con rejilla naranja.
//   · paneles     → losas oscuras de esquinas redondeadas en un bastidor.
//   · recinto     → plataforma oscura con escuadras naranja y borde de luz.
//   · aspersor    → «Sprinkler»: cabezal sobre trípode con anillo amarillo.
const IND = {
    cuerpo: '#D8D9D5', cuerpo2: '#B9BBB8', zocalo: '#2B2D31', zocalo2: '#3A3D42',
    banda: '#C9D41E', naranja: '#FF8A1F', amarillo: '#FFE600', vidrio: '#1D2A30',
};
const mI = (clave, o) => mat('endfield', IND[clave] ?? clave, o);

/** Prisma de esquinas chaflanadas (el zócalo de todas las máquinas). */
function zocalo(ancho, fondo, alto, chaflan, material) {
    const w = ancho / 2; const d = fondo / 2; const c = Math.min(chaflan, w, d);
    const forma = new THREE.Shape([
        [-w + c, -d], [w - c, -d], [w, -d + c], [w, d - c], [w - c, d], [-w + c, d], [-w, d - c], [-w, -d + c],
    ].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(forma, { depth: alto, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, material);
}

/** Anillo de luz plano (emisivo, sin contorno). `animado` para latir. */
function anilloLuz(r, grosor, color, y, animado = false) {
    const m = new THREE.Mesh(
        new THREE.RingGeometry(r - grosor, r, 48),
        animado ? new THREE.MeshBasicMaterial({ color, toneMapped: false }) : mI(color, { emisivo: true }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.userData.sinContorno = true;
    if (animado) m.userData.animado = true;
    return m;
}

/** Losa redondeada (panel solar, tapas): ExtrudeGeometry con bisel. */
function losaRedonda(ancho, fondo, grueso, radio, material) {
    const w = ancho / 2 - radio; const d = fondo / 2 - radio;
    const forma = new THREE.Shape();
    forma.moveTo(-w, -d - radio);
    forma.lineTo(w, -d - radio); forma.absarc(w, -d, radio, -Math.PI / 2, 0, false);
    forma.lineTo(w + radio, d); forma.absarc(w, d, radio, 0, Math.PI / 2, false);
    forma.lineTo(-w, d + radio); forma.absarc(-w, d, radio, Math.PI / 2, Math.PI, false);
    forma.lineTo(-w - radio, -d); forma.absarc(-w, -d, radio, Math.PI, Math.PI * 1.5, false);
    const geo = new THREE.ExtrudeGeometry(forma, { depth: grueso, bevelEnabled: false, curveSegments: 6 });
    geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, material);
}

/** La celda del panel: oscura, retícula tenue y un brillo en diagonal. */
function texCeldaInd() {
    return lienzoTex('celda-ind', 128, 128, (c, w, h) => {
        c.fillStyle = '#25282D'; c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(160,170,180,0.22)'; c.lineWidth = 1;
        for (let i = 0; i <= w; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); }
        const gr = c.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.05)');
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
    }, false);
}

/** Losa de la plataforma: oscura, con juntas y tornillería en las esquinas. */
function texPlataformaInd() {
    return lienzoTex('plataforma-ind', 256, 256, (c, w, h) => {
        c.fillStyle = '#2A2C30'; c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 3;
        c.strokeRect(2, 2, w - 4, h - 4);
        c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 1;
        c.strokeRect(10, 10, w - 20, h - 20);
        c.fillStyle = 'rgba(255,255,255,0.18)';
        for (const [x, y] of [[18, 18], [w - 18, 18], [18, h - 18], [w - 18, h - 18]]) { c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill(); }
    });
}

/** Material propio (no de la caché) para lo que late: cada pieza el suyo. */
const luzPropia = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

// ── «Fluid Supply Unit»: la bomba ───────────────────────────────────────
function bombaIndustrial() {
    const g = new THREE.Group();
    // Zócalo de dos escalones, chaflanado, con pilares en las esquinas.
    g.add(en(zocalo(1.36, 1.36, 0.12, 0.26, mI('zocalo', { brillo: 10 })), 0, 0, 0));
    g.add(en(zocalo(1.1, 1.1, 0.07, 0.2, mI('zocalo2', { brillo: 10 })), 0, 0.12, 0));
    for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
        g.add(en(caja(0.09, 0.42, 0.09, mI('zocalo', { brillo: 10 })), x, 0.4, z));
        g.add(en(caja(0.1, 0.03, 0.1, mI('naranja', { emisivo: true })), x, 0.62, z));
    }
    // El anillo de luz del zócalo: late con la bomba.
    const anillo = anilloLuz(0.46, 0.035, IND.amarillo, 0.195, true);
    g.add(anillo);
    // Cuerpo en reloj de arena: estrecho al medio, tolva ancha arriba.
    const perfil = [[0, 0.19], [0.24, 0.19], [0.27, 0.3], [0.21, 0.55], [0.2, 0.78], [0.3, 1.0], [0.36, 1.22], [0.35, 1.3], [0, 1.3]]
        .map(([r, y]) => new THREE.Vector2(r, y));
    g.add(new THREE.Mesh(new THREE.LatheGeometry(perfil, 32), mI('cuerpo', { brillo: 20 })));
    // Banda de acento y tapa oscura.
    g.add(en(cil(0.362, 0.07, mI('banda', { brillo: 20 }), 32), 0, 1.16, 0));
    g.add(en(cil(0.31, 0.05, mI('zocalo', { brillo: 10 }), 32), 0, 1.32, 0));
    // Panel frontal oscuro con su ranura de luz.
    g.add(en(caja(0.2, 0.26, 0.06, mI('zocalo', { brillo: 10 })), 0, 0.5, 0.21));
    g.add(en(caja(0.1, 0.03, 0.02, mI('amarillo', { emisivo: true })), 0, 0.56, 0.245));
    // La descarga: tubo blanco con acoples naranja que brillan.
    g.add(tubo([0.28, 0.95, 0], [0.82, 0.95, 0], 0.07, mI('cuerpo', { brillo: 20 })));
    const acoples = [0.5, 0.7].map((x) => {
        const a = en(cil(0.09, 0.05, luzPropia(IND.naranja), 20), x, 0.95, 0);
        a.rotation.z = Math.PI / 2;
        a.userData.animado = true;
        a.userData.sinContorno = true;
        return a;
    });
    g.add(...acoples);
    g.add(en(cil(0.1, 0.04, mI('zocalo', { brillo: 10 }), 20), 0.82, 0.95, 0).rotateZ(Math.PI / 2));
    conContorno(g, 'endfield');
    g.add(sombra(1.6, 1.6, 0));
    hornear(g);
    g.userData.anchoM = 1.36;
    const base = new THREE.Color(IND.amarillo);
    const naranja = new THREE.Color(IND.naranja);
    g.userData.animar = (t, encendido = 1) => {
        // El anillo late; los acoples parpadean en secuencia (el agua pasa).
        anillo.material.color.copy(base).multiplyScalar(0.55 + 0.45 * encendido * (0.6 + 0.4 * Math.sin(t * 3)));
        acoples.forEach((a, i) => a.material.color.copy(naranja)
            .multiplyScalar(0.35 + 0.65 * encendido * (0.5 + 0.5 * Math.sin(t * 6 - i * 1.4))));
    };
    return g;
}

// ── «Thermal Bank»: el controlador ──────────────────────────────────────
function controladorIndustrial() {
    const g = new THREE.Group();
    g.add(en(zocalo(0.78, 0.66, 0.1, 0.12, mI('zocalo', { brillo: 10 })), 0, 0, 0));
    g.add(en(zocalo(0.6, 0.5, 0.06, 0.08, mI('zocalo2', { brillo: 10 })), 0, 0.1, 0));
    // Gabinete blanco con tapa oscura y laterales con cantos.
    g.add(en(caja(0.52, 0.86, 0.44, mI('cuerpo', { brillo: 20 })), 0, 0.59, 0));
    g.add(en(caja(0.56, 0.06, 0.48, mI('zocalo', { brillo: 10 })), 0, 1.05, 0));
    g.add(en(caja(0.04, 0.86, 0.46, mI('cuerpo2', { brillo: 20 })), -0.27, 0.59, 0));
    g.add(en(caja(0.04, 0.86, 0.46, mI('cuerpo2', { brillo: 20 })), 0.27, 0.59, 0));
    // La rejilla naranja del frente: hueco oscuro con lamas que brillan.
    // Por las DOS caras: la cámara da la vuelta y de espaldas era una caja lisa.
    const lamas = new THREE.Group();
    const luzLamas = luzPropia(IND.naranja);
    for (const lado of [1, -1]) {
        g.add(en(caja(0.38, 0.5, 0.03, mI('zocalo', { brillo: 10 })), 0, 0.6, 0.215 * lado));
        for (let i = 0; i < 7; i += 1) lamas.add(en(caja(0.34, 0.025, 0.02, luzLamas), 0, 0.4 + i * 0.065, 0.235 * lado));
    }
    lamas.userData.animado = true;
    lamas.traverse((o) => { o.userData.sinContorno = true; });
    g.add(lamas);
    // Placa con la marca y el piloto de arriba.
    g.add(en(caja(0.2, 0.06, 0.01, mI('banda', { brillo: 20 })), 0, 0.93, 0.225));
    const piloto = en(new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), luzPropia(IND.amarillo)), 0.17, 1.1, 0.12);
    piloto.userData.animado = true; piloto.userData.sinContorno = true;
    g.add(piloto);
    conContorno(g, 'endfield');
    g.add(sombra(0.9, 0.8, 0));
    hornear(g);
    g.userData.anchoM = 0.6;
    const naranja = new THREE.Color(IND.naranja);
    const amarillo = new THREE.Color(IND.amarillo);
    g.userData.animar = (t, encendido = 1) => {
        // La rejilla respira como un intercambiador de calor, el piloto late.
        const k = 0.45 + 0.55 * encendido * (0.75 + 0.25 * Math.sin(t * 1.6));
        luzLamas.color.copy(naranja).multiplyScalar(k);
        piloto.material.color.copy(amarillo).multiplyScalar(0.3 + 0.7 * encendido * (0.5 + 0.5 * Math.sin(t * 5)));
    };
    return g;
}

// ── Paneles: losas oscuras redondeadas en un bastidor ───────────────────
function estructuraIndustrial(dim, n, inclinacion) {
    const [anchoFila, largo, alto] = dim;
    const g = new THREE.Group();
    const tilt = THREE.MathUtils.degToRad(inclinacion);
    const alturaFrente = Math.max(0.45, alto * 0.5);
    const subida = largo * Math.sin(tilt);
    const fondo = (largo / 2) * Math.cos(tilt);
    const placa = new THREE.Group();
    placa.position.y = alturaFrente + subida / 2;
    placa.rotation.x = -tilt;
    const anchoModulo = anchoFila / n;
    const celda = matCaraModulos('endfield', texCeldaInd());
    // El bastidor: una losa gris claro bajo todas, y cada módulo encima,
    // oscuro, con esquinas redondeadas y una junta entre ellos.
    placa.add(en(losaRedonda(anchoFila + 0.06, largo + 0.06, 0.03, 0.06, mI('cuerpo2', { brillo: 30 })), 0, -0.035, 0));
    for (let i = 0; i < n; i += 1) {
        const x = -anchoFila / 2 + anchoModulo * (i + 0.5);
        placa.add(en(losaRedonda(anchoModulo - 0.05, largo - 0.05, 0.035, 0.07, celda), x, 0, 0));
    }
    g.add(placa);
    // Patas oscuras sobre zapatas chaflanadas; travesaño con franja de luz.
    const xs = [-anchoFila / 2 + 0.12, anchoFila / 2 - 0.12];
    if (n > 2) for (let i = 1; i < n; i += 1) xs.push(-anchoFila / 2 + (i * anchoFila) / n);
    const hTras = alturaFrente + subida;
    for (const x of xs) {
        g.add(en(caja(0.07, hTras, 0.07, mI('zocalo', { brillo: 10 })), x, hTras / 2, -fondo * 0.85));
        g.add(en(caja(0.07, alturaFrente, 0.07, mI('zocalo', { brillo: 10 })), x, alturaFrente / 2, fondo * 0.85));
        g.add(en(zocalo(0.24, 0.24, 0.1, 0.06, mI('zocalo2', { brillo: 10 })), x, 0, -fondo * 0.85));
        g.add(en(zocalo(0.24, 0.24, 0.1, 0.06, mI('zocalo2', { brillo: 10 })), x, 0, fondo * 0.85));
    }
    g.add(en(caja(anchoFila, 0.06, 0.06, mI('zocalo', { brillo: 10 })), 0, alturaFrente * 0.5, fondo * 0.85));
    const franja = en(caja(anchoFila, 0.02, 0.012, mI('amarillo', { emisivo: true })), 0, alturaFrente * 0.5, fondo * 0.85 + 0.036);
    franja.userData.sinContorno = true;
    g.add(franja);
    conContorno(g, 'endfield');
    g.add(sombra(anchoFila + 0.4, fondo * 2 + 0.6, 0.1));
    hornear(g);
    g.userData.fijo = true;
    g.userData.anchoM = anchoFila;
    return g;
}

// ── La plataforma del equipo ────────────────────────────────────────────
function recintoIndustrial(anillo) {
    const g = new THREE.Group();
    const forma = new THREE.Shape(anillo.map(([x, z]) => new THREE.Vector2(x, -z)));
    const losa = new THREE.Mesh(
        new THREE.ExtrudeGeometry(forma, { depth: 0.12, bevelEnabled: false }),
        mI('plataforma', { mapa: texPlataformaInd() }),
    );
    const uv = losa.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    losa.rotation.x = -Math.PI / 2;
    losa.userData.sinContorno = true;
    g.add(losa);
    const cerrado = [...anillo, anillo[0]];
    const n = anillo.length;
    for (let i = 0; i < n; i += 1) {
        const [ax, az] = cerrado[i]; const [bx, bz] = cerrado[i + 1];
        const largo = Math.hypot(bx - ax, bz - az);
        // Borde de luz amarilla a ras de la losa (la valla iluminada).
        const filo = tubo([ax, 0.14, az], [bx, 0.14, bz], 0.022, mI('amarillo', { emisivo: true }));
        filo.userData.sinContorno = true;
        g.add(filo);
        // Bolardos oscuros cada ~2.5 m.
        const pasos = Math.max(1, Math.round(largo / 2.5));
        for (let k = 1; k < pasos; k += 1) {
            const f = k / pasos;
            g.add(en(caja(0.12, 0.3, 0.12, mI('zocalo', { brillo: 10 })), ax + (bx - ax) * f, 0.27, az + (bz - az) * f));
        }
        // Escuadra naranja en cada esquina, hacia dentro por los dos lados.
        const [px, pz] = cerrado[(i - 1 + n) % n];
        const ux = (bx - ax) / largo; const uz = (bz - az) / largo;
        const l0 = Math.hypot(ax - px, az - pz);
        const vx = (px - ax) / l0; const vz = (pz - az) / l0;
        const L = Math.min(1.2, largo * 0.25, l0 * 0.25);
        const ent = 0.35;
        const ox = ax + (ux + vx) * ent; const oz = az + (uz + vz) * ent;
        for (const [dx, dz] of [[ux, uz], [vx, vz]]) {
            const b = tubo([ox, 0.135, oz], [ox + dx * L, 0.135, oz + dz * L], 0.04, mI('naranja', { emisivo: true }));
            b.userData.sinContorno = true;
            g.add(b);
        }
    }
    conContorno(g, 'endfield');
    return hornear(g);
}

// ── «Sprinkler»: cabezal sobre trípode ──────────────────────────────────
function plantillaAspersorIndustrial() {
    const ALTO_CABEZA = 0.3;
    const PIVOTE_BRAZO = 0.16;
    const subida = Math.tan((25 * Math.PI) / 180);
    // Arriba del elevador, solo el collarín que sujeta el cabezal. El TRÍPODE va abajo, en el suelo,
    // al pie del elevador (`pie`): antes iba aquí arriba y quedaba parado en el aire sobre la punta
    // del tubo (reportado: «el trípode está sobre una varilla, como si flotara»).
    const base = new THREE.Group();
    base.add(en(cil(0.05, 0.08, mI('zocalo', { brillo: 10 }), 16), 0, 0.22, 0));
    // Trípode de soporte: collarín oscuro y tres patas blancas abiertas que llegan al suelo.
    const pie = new THREE.Group();
    pie.add(en(cil(0.05, 0.06, mI('zocalo', { brillo: 10 }), 16), 0, 0.3, 0));
    for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
        pie.add(tubo([0, 0.3, 0], [Math.cos(a) * 0.24, 0.02, Math.sin(a) * 0.24], 0.016, mI('cuerpo', { brillo: 20 })));
        pie.add(en(cil(0.03, 0.02, mI('zocalo', { brillo: 10 }), 10), Math.cos(a) * 0.24, 0.01, Math.sin(a) * 0.24));
    }
    // Cabezal: caja blanca con tapa oscura, cañón con anillo amarillo.
    const cabeza = new THREE.Group();
    cabeza.add(en(caja(0.13, 0.11, 0.2, mI('cuerpo', { brillo: 20 })), 0, 0.055, 0));
    cabeza.add(en(caja(0.135, 0.03, 0.205, mI('zocalo', { brillo: 10 })), 0, 0.125, 0));
    cabeza.add(en(caja(0.012, 0.06, 0.12, mI('banda', { brillo: 20 })), 0.07, 0.06, 0));
    const canon = tubo([0, 0.07, 0.08], [0, 0.07 + 0.16 * subida, 0.24], 0.026, mI('zocalo', { brillo: 10 }));
    const anillo = tubo([0, 0.07 + 0.11 * subida, 0.19], [0, 0.07 + 0.125 * subida, 0.205], 0.034, mI('amarillo', { emisivo: true }));
    anillo.userData.sinContorno = true;
    cabeza.add(canon, anillo);
    // «Brazo»: la aleta del sensor, que oscila (era el brazo de impacto).
    const brazo = new THREE.Group();
    brazo.add(en(caja(0.016, 0.07, 0.16, mI('zocalo', { brillo: 10 })), 0, 0, -0.04));
    const punta = en(caja(0.018, 0.02, 0.03, mI('naranja', { emisivo: true })), 0, 0.03, -0.11);
    punta.userData.sinContorno = true;
    brazo.add(punta);
    for (const parte of [base, pie, cabeza, brazo]) hornear(conContorno(parte, 'endfield'));
    return {
        base, pie, cabeza, brazo,
        altoCabeza: ALTO_CABEZA,
        pivoteBrazo: PIVOTE_BRAZO,
        anchoM: 0.42,
        altoCabezalM: ALTO_CABEZA + 0.07 + 0.16 * subida,
        altoM: ALTO_CABEZA + 0.16,
        elevador: { radio: 0.028, material: mI('zocalo', { brillo: 10 }), topeM: 0.22 },
    };
}
