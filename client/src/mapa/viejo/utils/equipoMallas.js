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
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GAMA } from '../../gama.js';
import { vestir } from '../../estilo3d.js';
const TACTIL = GAMA.tactil;

// ── Paletas ─────────────────────────────────────────────────────────────
const PALETAS = {
    // SIMDES (client): colores con vida, de juguete (como Hojita y devl.dev): azul vivo del motor,
    // amarillo de los bronces, coral del volante, crema de los gabinetes y el verde lima de la marca
    // como acento (la gorra del controlador, los aros del motor, las bolitas de la cerca).
    natural: {
        concreto: '#E2D9C6', agua: '#2E9BE6', acero: '#CBD5DC', aceroOscuro: '#3E5C76',
        motor: '#2F7FE0', laton: '#F2B33D', volante: '#EF5A45', esfera: '#FFFFFF',
        gabinete: '#F4F1E8', visera: '#9CCB3B', pantalla: '#5EE0FF', ledVerde: '#55E07A', ledAmbar: '#FFB547',
        marco: '#F3F5F2', patas: '#6E8296', zapata: '#D8CFBC', grava: '#D9CEB6', cerca: '#7F95A8', alambre: '#C3CDD4',
        acento: '#9CCB3B', franjaA: '#F2C230', franjaB: '#2B2D30',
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
    vestirEquipo(m, tema);
    // Industrial: las luces amarillas siguen el acento del tema del mapa (ver ACENTO_IND).
    if (tema === 'endfield' && emisivo && !mapa && color === '#FFE600') { acentosInd.add(m); m.color.copy(ACENTO_IND); }
    cacheMat.set(k, m);
    return m;
}

// SIMDES (client): el acento del tema industrial, como --ind-acento de index.css: naranja sobre el
// mapa claro, amarillo sobre el oscuro (antes, amarillo siempre: sobre el suelo blanco casi no se
// leía). Cambia el color de los materiales que ya hay, sin reconstruir nada ni gastar por cuadro.
const ACENTO_IND = new THREE.Color('#FFE600');
const acentosInd = new Set();
function aplicarAcentoInd() {
    const oscuro = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    ACENTO_IND.set(oscuro ? '#FFE600' : '#F26B1D');
    for (const m of acentosInd) m.color.copy(ACENTO_IND);
}
aplicarAcentoInd();
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    new MutationObserver(aplicarAcentoInd).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

// SIMDES (client): el lenguaje común de todo lo 3D (mapa/estilo3d.js) en TODO el equipo, desde aquí
// (todos sus materiales salen de `mat`): la oclusión de contacto en el primer metro (la pieza se
// asienta en el suelo), el borde de luz (difuso en Natural, nítido en Industrial) y la inercia de la
// cámara en lo alto (aspersores, poste del controlador), SIN viento: el equipo no se mece.
const DOBLEZ_EQUIPO = { h: 'mvPosition.y', alto: '3.0', fase: '0.0', flex: '0.7', viento: '0.0' };
function vestirEquipo(m, tema) {
    const iluminado = !m.isMeshBasicMaterial;
    return vestir(m, {
        altura: iluminado ? { mundo: 1.1, desde: tema === 'endfield' ? 0.55 : 0.4 } : null,
        luz: iluminado, doblar: DOBLEZ_EQUIPO, clave: `equipo-${tema}`,
    });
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
            c.fillStyle = t < 0.33 ? '#C9BEA6' : t < 0.66 ? '#E6DDCB' : '#BDB199';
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
function tubo(a, b, r, material, lados = 12) {
    const va = new THREE.Vector3(...a); const vb = new THREE.Vector3(...b);
    const largo = va.distanceTo(vb);
    const m = cil(r, largo, material, lados);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
}

// ── Formas de juguete (natural) ─────────────────────────────────────────
// Cantos redondos de un solo segmento de bisel con normales suaves: se leen gorditas y amables sin
// pagar la geometría de una esfera. Todo se hornea igual (una llamada por material).
/** Caja de cantos redondeados (108 triángulos). */
function cajaR(w, h, d, material, r = Math.min(w, h, d) * 0.3) {
    return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 1, Math.min(r, Math.min(w, h, d) / 2 - 1e-4)), material);
}
/** Cápsula sobre el eje Y, de largo TOTAL `largo` (puntas incluidas). */
function capsula(r, largo, material, lados = 10, tapa = 2) {
    return new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(1e-3, largo - 2 * r), tapa, lados), material);
}
function bola(r, material, ancho = 10, alto = 7) { return new THREE.Mesh(new THREE.SphereGeometry(r, ancho, alto), material); }
/** Tubo de puntas redondas entre dos puntos (los extremos quedan dentro de los codos de bola). */
function tuboR(a, b, r, material, lados = 10) {
    const va = new THREE.Vector3(...a); const vb = new THREE.Vector3(...b);
    const m = capsula(r, va.distanceTo(vb) + 2 * r * 0.6, material, lados, 2);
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
    // El casco se dobla igual que la pieza (si no, el contorno se despegaría al inclinarse).
    const negro = vestirEquipo(new THREE.MeshBasicMaterial({ color: CONTORNO, side: THREE.BackSide }), tema);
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
// La copia «color por vértice» de un material, una por material (se comparte entre piezas como el original).
// `clone()` no copia onBeforeCompile: el vestido común (mapa/estilo3d.js) se pasa a mano.
const cachePorVertice = new WeakMap();
function materialPorVertice(m) {
    let v = cachePorVertice.get(m);
    if (!v) {
        v = m.clone();
        v.onBeforeCompile = m.onBeforeCompile;
        v.customProgramCacheKey = m.customProgramCacheKey;
        v.vertexColors = true;
        v.color.set(0xffffff);
        cachePorVertice.set(m, v);
    }
    return v;
}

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
            const m = o.material;
            // Materiales que SOLO difieren en el color: uno con el color en cada vértice. Una bomba eran 11
            // llamadas de dibujo y una estación entera ~40 (medido): casi todo era el mismo material con
            // otro color. Fuera: con textura, luces (Basic: suelen latir) y los acentos que se recolorean en vivo.
            const porColor = m.color && !m.map && !m.vertexColors && !m.isShaderMaterial && !m.isMeshBasicMaterial && !acentosInd.has(m);
            const k = porColor
                ? `vc|${m.type}|${m.side}|${m.transparent}|${m.opacity}|${m.depthWrite}|${m.polygonOffset}|${m.shininess ?? ''}|${m.gradientMap?.uuid ?? ''}|${m.customProgramCacheKey()}|${o.renderOrder}`
                : m.uuid;
            if (porColor) {
                const n = g.attributes.position.count, c = new Float32Array(n * 3);
                for (let i = 0; i < n; i += 1) { c[i * 3] = m.color.r; c[i * 3 + 1] = m.color.g; c[i * 3 + 2] = m.color.b; }
                g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
            }
            if (!porMaterial.has(k)) porMaterial.set(k, { material: m, geos: [], orden: o.renderOrder, porColor });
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
    for (const { material, geos, orden, porColor } of porMaterial.values()) {
        const fundida = new THREE.Mesh(mergeGeometries(geos, false), porColor ? materialPorVertice(material) : material);
        fundida.renderOrder = orden;
        grupo.add(fundida);
        for (const g of geos) g.dispose();
    }
    return grupo;
}

/**
 * Sombra de contacto en el suelo: sin ella la pieza flota. Un degradado radial (64 px, una vez) en
 * vez del disco plano de borde duro: oscura al pie y difuminada hacia fuera, como la de un juguete
 * sobre la mesa. Un solo material para todas (el horneado la junta con lo demás).
 */
let matSombra = null;
/** El material de la sombra de contacto, uno para todo (también el lote de aspersores). */
export function materialSombraContacto() {
    matSombra ??= new THREE.MeshBasicMaterial({
        map: lienzoTex('sombra', 64, 64, (c, w, h) => {
            const gr = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
            gr.addColorStop(0, 'rgba(12,22,30,0.55)'); gr.addColorStop(0.45, 'rgba(12,22,30,0.36)'); gr.addColorStop(1, 'rgba(12,22,30,0)');
            c.fillStyle = gr; c.fillRect(0, 0, w, h);
        }, false),
        transparent: true, depthWrite: false,
    });
    return matSombra;
}
function sombra(ancho, fondo, z = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), materialSombraContacto());
    m.rotation.x = -Math.PI / 2;
    m.scale.set(ancho * 0.6, fondo * 0.6, 1);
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
 * SIMDES (client): rediseño «de juguete» (pedido: que el equipo se vea vivo y amable, como devl.dev y
 * Hojita, y no solo los árboles). Las mismas piezas de una bomba superficial de pozo, ahora con
 * formas gorditas de cantos redondos y colores con vida: brocal de labio redondo con el agua azul
 * viva, motor como cápsula azul con dos aros verdes, voluta redonda, tubería con codos de bola y
 * bridas amarillas, válvula amarilla con volante coral y su manómetro. Mismo presupuesto de
 * triángulos (~2 800) y mismas llamadas de dibujo (una por material al hornear). ~1.2 × 1.2 m.
 */
export function modeloBomba(tema = 'natural') {
    if (tema === 'endfield') return bombaIndustrial();
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    const concreto = M('concreto', { brillo: 8 });
    const azul = M('motor', { brillo: 60 });
    const tubos = M('acero', { brillo: 70 });
    const oscuro = M('aceroOscuro', { brillo: 30 });
    const amarillo = M('laton', { brillo: 60 });
    const acento = M('acento', { brillo: 30 });
    const coral = M('volante', { brillo: 40 });
    // El pozo: brocal de torno con el labio redondeado, y el agua a la vista.
    const perfil = [[0.47, 0], [0.47, 0.25], [0.455, 0.31], [0.42, 0.345], [0.385, 0.335], [0.37, 0.3], [0.37, 0.22]]
        .map(([r, y]) => new THREE.Vector2(r, y));
    const brocal = en(new THREE.Mesh(new THREE.LatheGeometry(perfil, 20), concreto), 0, 0, -0.3);
    const agua = en(new THREE.Mesh(new THREE.CircleGeometry(0.375, 20), M('agua', { brillo: 90 })), 0, 0.27, -0.3);
    agua.rotation.x = -Math.PI / 2;
    // La tubería del pozo a la bomba, con codos de bola.
    const bajada = tuboR([0, 0.2, -0.3], [0, 0.62, -0.3], 0.05, tubos);
    const codoPozo = en(bola(0.068, tubos), 0, 0.62, -0.3);
    const alPozo = tuboR([0, 0.62, -0.3], [0, 0.62, -0.02], 0.05, tubos);
    const codoBaja = en(bola(0.064, tubos), 0, 0.62, -0.02);
    const bajaBomba = tuboR([0, 0.62, -0.02], [0, 0.3, 0.06], 0.05, tubos);
    // Patín redondeado.
    const skid = en(cajaR(0.95, 0.09, 0.48, oscuro, 0.04), 0, 0.045, 0.3);
    // Motor: una cápsula azul (las aletas eran rayas que de lejos ensuciaban), con dos aros verdes.
    const motor = en(capsula(0.15, 0.5, azul, 16, 3), -0.14, 0.27, 0.3);
    motor.rotation.z = Math.PI / 2;
    const aros = [-0.27, -0.03].map((x) => {
        const a = en(new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.014, 4, 14), acento), x, 0.27, 0.3);
        a.rotation.y = Math.PI / 2;
        return a;
    });
    // El ventilador asoma por la punta de la cápsula: aspas que giran.
    const ventilador = new THREE.Group();
    for (let i = 0; i < 4; i++) {
        const aspa = caja(0.02, 0.2, 0.06, tubos);
        aspa.rotation.x = (i * Math.PI) / 4;
        ventilador.add(aspa);
    }
    ventilador.position.set(-0.43, 0.27, 0.3);
    hornear(ventilador); // las cuatro aspas en una llamada (gira entero)
    ventilador.userData.animado = true;
    const cajaCon = en(cajaR(0.15, 0.11, 0.13, acento, 0.035), -0.1, 0.46, 0.3);
    const patas = [-0.3, 0.02].map((x) => en(cajaR(0.07, 0.11, 0.3, oscuro, 0.03), x, 0.13, 0.3));
    // Voluta redonda y la descarga.
    const voluta = en(new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 9), azul), 0.16, 0.27, 0.3);
    voluta.scale.set(0.8, 1, 1);
    const brida = (x, y, z, eje) => {
        const b = en(cil(0.09, 0.032, amarillo, 14), x, y, z);
        if (eje === 'z') b.rotation.x = Math.PI / 2;
        return b;
    };
    const descargaV = tuboR([0.16, 0.42, 0.3], [0.16, 0.84, 0.3], 0.055, tubos);
    const valvula = en(cajaR(0.15, 0.14, 0.15, amarillo, 0.045), 0.16, 0.6, 0.3);
    const vastago = tubo([0.16, 0.66, 0.3], [0.16, 0.74, 0.3], 0.014, tubos);
    const volante = en(new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.019, 6, 16), coral), 0.16, 0.75, 0.3);
    volante.rotation.x = Math.PI / 2;
    const codo = en(bola(0.07, tubos), 0.16, 0.84, 0.3);
    const descargaH = tuboR([0.16, 0.84, 0.3], [0.16, 0.84, 0.64], 0.055, tubos);
    // Manómetro: carátula blanca con bisel coral.
    const manometro = en(cil(0.058, 0.035, M('esfera', { brillo: 90 }), 14), 0.16, 0.96, 0.3);
    manometro.rotation.x = Math.PI / 2;
    const bisel = en(new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.013, 4, 14), coral), 0.16, 0.96, 0.3);
    const cuelloMano = tubo([0.16, 0.88, 0.3], [0.16, 0.92, 0.3], 0.012, amarillo);
    g.add(brocal, agua, bajada, codoPozo, alPozo, codoBaja, bajaBomba, skid, motor, ...aros, ventilador,
        cajaCon, ...patas, voluta, descargaV, valvula, vastago, volante, codo, descargaH, manometro, bisel, cuelloMano,
        brida(0.16, 0.45, 0.3), brida(0.16, 0.53, 0.3), brida(0.16, 0.84, 0.58, 'z'));
    g.add(sombra(1.4, 1.35, 0));
    hornear(g);
    g.userData.anchoM = 1.0;
    // `encendido` 0..1: con la lluvia el riego se pausa y el motor FRENA
    // hasta parar (no se congela de golpe). Por eso el giro se acumula en
    // vez de salir de `t` directo.
    let giro = 0; let tAntes = null;
    g.userData.animar = (t, encendido = 1) => {
        if (tAntes !== null) giro += Math.max(0, Math.min(0.1, t - tAntes)) * 22 * encendido;
        tAntes = t;
        ventilador.rotation.x = giro;   // gira rápido: el motor está en marcha
    };
    return g;
}

// ── El controlador (inversor de bombeo solar), en su poste ─────────────
/**
 * SIMDES (client): gabinete crema de cantos redondos con su gorra verde (el acento del tema), poste
 * gordito, la pantallita que brilla suave (un degradado con una curva, sin texto) y tres LEDs.
 */
export function modeloControlador(tema = 'natural') {
    if (tema === 'endfield') return controladorIndustrial();
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    const oscuro = M('aceroOscuro', { brillo: 30 });
    const base = en(cajaR(0.32, 0.05, 0.32, M('zapata', { brillo: 5 }), 0.022), 0, 0.025, 0);
    const poste = en(capsula(0.045, 1.4, M('patas', { brillo: 50 }), 10, 2), 0, 0.68, -0.02);
    const soporte = en(cajaR(0.3, 0.06, 0.07, M('patas', { brillo: 50 }), 0.025), 0, 1.02, 0.03);
    const gabinete = en(cajaR(0.44, 0.56, 0.22, M('gabinete', { brillo: 30 }), 0.06), 0, 1.05, 0.14);
    const visera = en(cajaR(0.52, 0.055, 0.31, M('acento', { brillo: 30 }), 0.026), 0, 1.35, 0.16);
    visera.rotation.x = 0.18;
    const pantalla = en(cajaR(0.22, 0.12, 0.02, mat(tema, 'pantalla-nat', { emisivo: true, mapa: texPantalla() }), 0.008), -0.05, 1.16, 0.25);
    pantalla.userData.sinContorno = true;
    const leds = ['ledVerde', 'ledVerde', 'ledAmbar'].map((c, i) => {
        const l = en(new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), M(c, { emisivo: true })), -0.12 + i * 0.05, 1.04, 0.255);
        l.userData.sinContorno = true;
        return l;
    });
    const glandulas = [-0.1, 0, 0.1].map((x) => en(cil(0.018, 0.04, oscuro, 8), x, 0.755, 0.14));
    const conduit = tuboR([0.1, 0.75, 0.14], [0.1, 0.05, 0.14], 0.02, oscuro, 6);
    const conduit2 = tuboR([0.1, 0.05, 0.14], [0.1, 0.03, 0.45], 0.02, oscuro, 6);
    g.add(base, poste, soporte, gabinete, visera, pantalla, ...leds, ...glandulas, conduit, conduit2);
    g.add(sombra(0.7, 0.7, 0.08));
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
    };
    return g;
}

// La cara de los módulos, UNA por tema y textura (era un material nuevo por fila: un programa y una
// llamada de más por cada fila de paneles).
const cacheCara = new Map();
function matCaraModulos(tema, textura) {
    const k = `${tema}|${textura.uuid}`;
    if (!cacheCara.has(k)) {
        // Con el borde de luz común (mapa/estilo3d.js): de canto, el panel brilla como vidrio.
        const m = vestirEquipo(tema === 'endfield'
            ? new THREE.MeshToonMaterial({ map: textura, gradientMap: rampa() })
            : TACTIL ? new THREE.MeshLambertMaterial({ map: textura }) : new THREE.MeshPhongMaterial({ map: textura, shininess: 80, specular: '#5f7896' }), tema);
        cacheCara.set(k, tema === 'endfield' ? m : conReflejo(m));
    }
    return cacheCara.get(k);
}

/**
 * El reflejo del cielo que CORRE por el vidrio al mover la cámara (natural): una franja ancha y una
 * fina, en diagonal, según hacia dónde rebota la vista en la placa. Unas sumas en el sombreador que
 * ya hay (sin texturas ni llamadas de más); sin seno: gaussianas de argumentos chicos.
 */
function conReflejo(m) {
    const previo = m.onBeforeCompile;
    const previaClave = m.customProgramCacheKey.bind(m);
    m.onBeforeCompile = (sh, r) => {
        previo.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
    vec3 vReflejo = reflect(-normalize(uOjo + vViewPosition), normalize(normal));
    float sReflejo = dot(vReflejo.xz, vec2(0.6, 0.8)) + (vMapUv.x - vMapUv.y) * 0.55;
    float qa = (sReflejo - 0.08) * 5.0, qb = (sReflejo - 0.42) * 14.0;
    outgoingLight += vec3(0.74, 0.88, 1.0) * (exp(-qa * qa) * 0.42 + exp(-qb * qb) * 0.3);
}
#include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `${previaClave()}|reflejo`;
    m.needsUpdate = true;
    return m;
}

/** Celdas del módulo (natural): azul profundo en degradado, celdas de esquinas suaves, sin reflejo
 *  pintado (el reflejo lo pone el sombreador y se mueve con la cámara). 64 × 128 px. */
function texCeldaNat() {
    return lienzoTex('celda-nat', 64, 128, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#4A8EDB'); gr.addColorStop(0.5, '#2560B4'); gr.addColorStop(1, '#173F86');
        c.fillStyle = '#E9EEF2'; c.fillRect(0, 0, w, h);
        const cols = 2, filas = 6, m = 2, gx = (w - m * 2) / cols, gy = (h - m * 2) / filas;
        for (let i = 0; i < cols; i++) {
            for (let j = 0; j < filas; j++) {
                c.fillStyle = gr;
                c.beginPath();
                c.roundRect(m + i * gx + 1, m + j * gy + 1, gx - 2, gy - 2, 3);
                c.fill();
            }
        }
    }, false);
}

/** La pantallita del controlador: brilla suave, con una curva de bombeo (sin texto). 64 × 32 px. */
function texPantalla() {
    return lienzoTex('pantalla-nat', 64, 32, (c, w, h) => {
        const gr = c.createRadialGradient(w * 0.4, h * 0.35, 2, w * 0.5, h * 0.5, w * 0.6);
        gr.addColorStop(0, '#C9FBFF'); gr.addColorStop(0.55, '#4FD3F0'); gr.addColorStop(1, '#1E7FA8');
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2.2; c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(6, 22);
        for (const [x, y] of [[16, 20], [24, 12], [32, 15], [42, 8], [52, 10], [58, 6]]) c.lineTo(x, y);
        c.stroke();
    }, false);
}

// ── La fila de módulos sobre su caballete ───────────────────────────────
/**
 * `dim` = [ancho de la fila, largo del módulo, alto]; `n` módulos; inclinación
 * en grados (la latitud). SIMDES (client), natural: cada módulo es una losa blanca de esquinas
 * redondas con su vidrio azul profundo encima (reflejo que corre con la cámara), sobre patas
 * gorditas con pies de domo. Mismos triángulos por módulo que el marco de cuatro listones de antes.
 */
export function modeloEstructura(dim, n = 1, inclinacion = 21, tema = 'natural') {
    if (tema === 'endfield') return estructuraIndustrial(dim, n, inclinacion);
    const [anchoFila, largo, alto] = dim;
    const g = new THREE.Group();
    const M = (k, o) => mat(tema, k, o);
    const tilt = THREE.MathUtils.degToRad(inclinacion);
    const alturaFrente = Math.max(0.45, alto * 0.5);
    const subida = largo * Math.sin(tilt);
    const yCentro = alturaFrente + subida / 2;
    const fondo = (largo / 2) * Math.cos(tilt);
    const marco = M('marco', { brillo: 60 });
    const patas = M('patas', { brillo: 50 });

    const placa = new THREE.Group();
    placa.position.y = yCentro;
    placa.rotation.x = -tilt;
    const anchoModulo = anchoFila / n;
    const matCara = matCaraModulos(tema, texCeldaNat());
    for (let i = 0; i < n; i++) {
        const x = -anchoFila / 2 + anchoModulo * (i + 0.5);
        placa.add(en(losaRedonda(anchoModulo - 0.03, largo - 0.03, 0.05, 0.07, marco, 3), x, -0.03, 0));
        const celdas = en(new THREE.Mesh(new THREE.PlaneGeometry(anchoModulo - 0.11, largo - 0.11), matCara), x, 0.022, 0);
        celdas.rotation.x = -Math.PI / 2;
        celdas.userData.sinContorno = true;
        placa.add(celdas);
    }
    // Largueros bajo los módulos.
    for (const z of [-largo * 0.3, largo * 0.3]) placa.add(en(caja(anchoFila, 0.05, 0.05, patas), 0, -0.06, z));
    g.add(placa);

    // Patas redondas sobre pies de domo, y el arriostrado.
    const xs = [-anchoFila / 2 + 0.1, anchoFila / 2 - 0.1];
    if (n > 2) for (let i = 1; i < n; i += 1) xs.push(-anchoFila / 2 + (i * anchoFila) / n);
    const hTras = alturaFrente + subida;
    const pie = M('zapata', { brillo: 5 });
    const domo = (x, z) => {
        const d = en(new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), pie), x, 0, z);
        d.scale.y = 0.7;
        return d;
    };
    for (const x of xs) {
        g.add(
            en(cil(0.038, hTras, patas, 8), x, hTras / 2, -fondo * 0.9),
            en(cil(0.038, alturaFrente, patas, 8), x, alturaFrente / 2, fondo * 0.9),
            domo(x, -fondo * 0.9), domo(x, fondo * 0.9),
            tubo([x, 0.12, fondo * 0.9], [x, hTras * 0.85, -fondo * 0.9], 0.022, patas),
        );
    }
    g.add(tubo([-anchoFila / 2, alturaFrente * 0.5, fondo * 0.9], [anchoFila / 2, alturaFrente * 0.5, fondo * 0.9], 0.028, patas));
    g.add(sombra(anchoFila + 0.5, fondo * 2 + 0.7, 0.1));
    hornear(g);
    g.userData.fijo = true;
    g.userData.anchoM = anchoFila;
    return g;
}

// ── El recinto del equipo: plataforma y cerca ──────────────────────────
/**
 * `anillo`: vértices del recinto en coordenadas LOCALES [x, z] (metros).
 * Natural: una losa de grava clara de canto redondeado, y una cerca de postes gorditos con su bolita
 * verde en la punta y dos hilos. En endfield, barrera baja con franjas.
 */
export function modeloRecinto(anillo, tema = 'natural') {
    const g = new THREE.Group();
    if (!anillo || anillo.length < 3) return g;
    if (tema === 'endfield') return recintoIndustrial(anillo);
    const forma = new THREE.Shape(anillo.map(([x, z]) => new THREE.Vector2(x, -z)));
    const losa = new THREE.Mesh(
        new THREE.ExtrudeGeometry(forma, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.06, bevelSegments: 1 }),
        mat(tema, 'losa', { mapa: texSuelo(tema) }),
    );
    // Las UV de ExtrudeGeometry van en metros: una baldosa de textura cada 4 m.
    const uv = losa.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
    losa.rotation.x = -Math.PI / 2;
    losa.position.y = 0.025; // la cara de arriba a 6 cm, como antes: los cables van encima
    losa.userData.sinContorno = true;
    g.add(losa);

    const M = (k, o) => mat(tema, k, o);
    const poste = M('cerca', { brillo: 40 });
    const punta = M('acento', { brillo: 30 });
    const hilo = M('alambre', { brillo: 60 });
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
            g.add(en(cil(0.045, 1.2, poste, 8), x, 0.6, z));
            g.add(en(new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 4), punta), x, 1.22, z));
        }
        for (const h of [0.5, 1.0]) g.add(tubo([ax, h, az], [bx, h, bz], 0.012, hilo, 6));
    }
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
    const galv = M('acero', { brillo: 70 });
    const amarillo = M('laton', { brillo: 60 });
    const azul = M('aceroOscuro', { brillo: 40 });
    const verde = M('acento', { brillo: 30 });
    // SIMDES (client): el aspersor de impacto «de juguete»: cuerpo amarillo redondo como una gota,
    // boquilla con su punta verde, yugo en arco, brazo azul de puntas redondas con su contrapeso de
    // bola. Engrosado como antes (reconocible antes que milimétrico) y con MENOS triángulos que el
    // de piezas rectas (~840 contra 968: se instancia decenas de veces).
    const ALTO_CABEZA = 0.29;
    const PIVOTE_BRAZO = 0.13;
    const subida = Math.tan((25 * Math.PI) / 180);

    // El ELEVADOR no va aquí: lo instancia equipoModelos3d.js aparte, del
    // dosel a la cabeza, para que al crecer la cabeza (mínimo en píxeles) el
    // tubo se estire hacia arriba y no se hunda bajo el suelo.
    const base = new THREE.Group();
    base.add(
        en(cil(0.04, 0.04, galv, 10), 0, 0.15, 0),                 // rosca
        en(cil(0.052, 0.07, amarillo, 12), 0, 0.2, 0),             // cople
        en(cil(0.04, 0.06, amarillo, 12), 0, 0.26, 0),             // cojinete
    );

    const cabeza = new THREE.Group();
    const cuerpo = en(new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8), amarillo), 0, 0.05, 0);
    cuerpo.scale.set(1, 1.18, 1);
    const yugo = en(new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 5, 10, Math.PI), amarillo), 0, 0.11, 0);
    const resorte = en(new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.009, 5, 12), galv), 0, 0.165, 0);
    resorte.rotation.x = Math.PI / 2;
    cabeza.add(
        cuerpo,
        tubo([0, 0.05, 0.03], [0, 0.045 + 0.19 * subida, 0.2], 0.022, amarillo, 10), // boquilla
        en(bola(0.03, verde, 8, 6), 0, 0.045 + 0.2 * subida, 0.21),                  // su punta
        yugo,
        resorte,
    );

    const brazo = new THREE.Group();
    const varilla = en(capsula(0.016, 0.42, azul, 6, 2), 0, 0, 0);
    varilla.rotation.x = Math.PI / 2;
    const cuchara = en(caja(0.055, 0.05, 0.024, verde), 0, -0.02, 0.2);
    cuchara.rotation.x = -0.5;
    brazo.add(varilla, cuchara, en(bola(0.036, azul, 8, 6), 0, 0, -0.19));

    // SIMDES (client): el aspersor NO flota. El elevador baja hasta el suelo (equipoModelos3d.js) y en su
    // pie lleva una estaca clavada: plato de apoyo y el tubo que sale de él. Como el trípode del
    // industrial, va en el SUELO (`pie`), no arriba.
    const pie = new THREE.Group();
    pie.add(
        en(cil(0.12, 0.03, azul, 10), 0, 0.015, 0),                // plato
        en(cil(0.052, 0.16, galv, 10, 0.07), 0, 0.1, 0),           // collar cónico que sostiene el tubo
    );
    // De lejos (LOD): un solo cuerpo de pocas caras en lugar de ~840 triángulos del detalle.
    const lejos = new THREE.Group();
    lejos.add(
        en(cil(0.05, 0.14, amarillo, 6), 0, 0.2, 0),
        en(new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), amarillo), 0, ALTO_CABEZA + 0.05, 0),
        tubo([0, ALTO_CABEZA + 0.05, 0.03], [0, ALTO_CABEZA + 0.045 + 0.19 * subida, 0.2], 0.026, amarillo, 5),
        tubo([0, ALTO_CABEZA, -0.19], [0, ALTO_CABEZA, 0.2], 0.03, azul, 4),
    );
    for (const parte of [base, pie, lejos, cabeza, brazo]) hornear(parte);
    return {
        base, pie, lejos, cabeza, brazo,
        altoCabeza: ALTO_CABEZA,
        pivoteBrazo: PIVOTE_BRAZO,
        anchoM: 0.42,
        // Altura (sin escalar) desde la que sale el agua: la punta de la boquilla.
        altoCabezalM: ALTO_CABEZA + 0.045 + 0.2 * subida,
        altoM: ALTO_CABEZA + 0.19,
        // Del elevador: radio, material y hasta dónde llega (sin escalar).
        elevador: { radio: 0.034, material: galv, topeM: 0.17 },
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
        animado ? vestirEquipo(new THREE.MeshBasicMaterial({ color, toneMapped: false }), 'endfield') : mI(color, { emisivo: true }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.userData.sinContorno = true;
    if (animado) m.userData.animado = true;
    return m;
}

/** Losa redondeada (panel solar, tapas): ExtrudeGeometry con bisel. */
function losaRedonda(ancho, fondo, grueso, radio, material, segs = 6) {
    const w = ancho / 2 - radio; const d = fondo / 2 - radio;
    const forma = new THREE.Shape();
    forma.moveTo(-w, -d - radio);
    forma.lineTo(w, -d - radio); forma.absarc(w, -d, radio, -Math.PI / 2, 0, false);
    forma.lineTo(w + radio, d); forma.absarc(w, d, radio, 0, Math.PI / 2, false);
    forma.lineTo(-w, d + radio); forma.absarc(-w, d, radio, Math.PI / 2, Math.PI, false);
    forma.lineTo(-w - radio, -d); forma.absarc(-w, -d, radio, Math.PI, Math.PI * 1.5, false);
    const geo = new THREE.ExtrudeGeometry(forma, { depth: grueso, bevelEnabled: false, curveSegments: segs });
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
const luzPropia = (color) => vestirEquipo(new THREE.MeshBasicMaterial({ color, toneMapped: false }), 'endfield');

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
    const naranja = new THREE.Color(IND.naranja);
    g.userData.animar = (t, encendido = 1) => {
        // El anillo late (con el acento del tema); los acoples parpadean en secuencia (el agua pasa).
        anillo.material.color.copy(ACENTO_IND).multiplyScalar(0.55 + 0.45 * encendido * (0.6 + 0.4 * Math.sin(t * 3)));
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
    g.userData.animar = (t, encendido = 1) => {
        // La rejilla respira como un intercambiador de calor, el piloto late.
        const k = 0.45 + 0.55 * encendido * (0.75 + 0.25 * Math.sin(t * 1.6));
        luzLamas.color.copy(naranja).multiplyScalar(k);
        piloto.material.color.copy(ACENTO_IND).multiplyScalar(0.3 + 0.7 * encendido * (0.5 + 0.5 * Math.sin(t * 5)));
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
    // De lejos (LOD): el cabezal como una caja y su cañón, sin contorno ni detalle.
    const lejos = new THREE.Group();
    lejos.add(
        en(caja(0.13, 0.13, 0.2, mI('cuerpo', { brillo: 20 })), 0, ALTO_CABEZA + 0.06, 0),
        tubo([0, ALTO_CABEZA + 0.07, 0.08], [0, ALTO_CABEZA + 0.07 + 0.16 * subida, 0.24], 0.028, mI('zocalo', { brillo: 10 }), 5),
    );
    hornear(lejos);
    for (const parte of [base, pie, cabeza, brazo]) hornear(conContorno(parte, 'endfield'));
    return {
        base, pie, lejos, cabeza, brazo,
        altoCabeza: ALTO_CABEZA,
        pivoteBrazo: PIVOTE_BRAZO,
        anchoM: 0.42,
        altoCabezalM: ALTO_CABEZA + 0.07 + 0.16 * subida,
        altoM: ALTO_CABEZA + 0.16,
        elevador: { radio: 0.028, material: mI('zocalo', { brillo: 10 }), topeM: 0.22 },
    };
}
