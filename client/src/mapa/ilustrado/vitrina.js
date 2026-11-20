// Vitrina aislada del estilo «Ilustrado»: todas las piezas animadas sobre un
// suelo, con la cámara orbitando. http://127.0.0.1:5181/src/mapa/ilustrado/vitrina.html
//   ?tema=dark|light  ?gama=alta|media|baja  ?solo=aspersor  ?az=grados ?elev=grados ?dist=m
//   ?estres=1  (2 000 aspersores + 20 000 plantas + 2 000 árboles)  ?orbita=0
//   ?vistas=1  cuadrícula de TODAS las piezas × elevaciones (vistas.js) × algunos azimuts, sin 3D:
//              ?celda=px (112)  ?cuadro=n (0)  ?alfa=0 (sin imitar el descarte del sombreador)
//              ?elevs=0,15,32,55,90  ?azs=0,1,3  ?tipos=maiz,arbol   window.__vistasPNG() → captura
import '../../index.css';
import * as THREE from 'three';
import {
    crearFamiliaIlustrada, crearPaneles, crearTuberia, crearSuelo, crearReloj, memoriaAtlas,
} from './index.js';
import { mulberry32 } from './escena2d.js';
import { leerPaleta } from './colores.js';
import { hornearCanvas } from './atlas.js';
import { hornearVistas, ELEVACIONES } from './vistas.js';
import { PIEZAS } from './dibujos.js';

const q = new URLSearchParams(location.search);
const raiz = document.documentElement;
const aplicarTema = (o) => raiz.classList.toggle('dark', o);
aplicarTema(q.get('tema') === 'dark');
let gama = q.get('gama') || 'alta';
const solo = q.get('solo');
const estres = q.get('estres') === '1';
const VISTAS = q.get('vistas') === '1';
if (VISTAS) mostrarVistas();

/**
 * Modo de revisión de perspectivas: cada fila es una pieza en una variante; las columnas van por
 * elevación (de lado → en planta) y, dentro, por azimut. Imita el descarte del sombreador (alfa < 0.42
 * fuera, lo demás opaco) para que se vea lo mismo que en el mapa.
 */
function mostrarVistas() {
    const celda = +(q.get('celda') ?? 112);
    const cuadro = +(q.get('cuadro') ?? 0);
    const elevs = q.get('elevs') ? q.get('elevs').split(',').map(Number) : ELEVACIONES;
    const azs = q.get('azs') ? q.get('azs').split(',').map(Number) : [0, 1, 3];
    const tipos = q.get('tipos') ? q.get('tipos').split(',') : Object.keys(PIEZAS);
    const alfa = q.get('alfa') !== '0';
    const pal = leerPaleta();
    const filas = tipos.flatMap((t) => Array.from({ length: PIEZAS[t].variantes }, (_, v) => [t, v]));
    const izq = 128, arriba = 44;
    const cv = document.createElement('canvas');
    cv.width = izq + elevs.length * azs.length * celda; cv.height = arriba + filas.length * celda;
    cv.style.cssText = `display:block;width:${cv.width}px;height:${cv.height}px;touch-action:auto`;
    const g = cv.getContext('2d');
    const fondo = `rgb(${(pal.oscuroTema ? pal.tinta : pal.suelo).map((x) => x | 0)})`;
    const tinta = getComputedStyle(raiz).getPropertyValue('--foreground').trim() || 'currentColor';
    g.fillStyle = getComputedStyle(raiz).getPropertyValue('--background').trim() || fondo; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = tinta; g.font = '13px system-ui, sans-serif'; g.textBaseline = 'middle';
    const nombreElev = (el) => (el === 0 ? '0°, de lado' : el === 90 ? '90°, en planta' : el === 32 ? '32°, la del mapa' : `${el}°`);
    elevs.forEach((el, i) => g.fillText(nombreElev(el), izq + i * azs.length * celda + 8, arriba / 2));
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = celda;
    const T = tmp.getContext('2d', { willReadFrequently: true });
    let y = arriba;
    for (const t of tipos) {
        const pz = PIEZAS[t];
        const hojas = hornearVistas(t, { elevaciones: elevs, lado: celda, paleta: pal });
        for (let v = 0; v < pz.variantes; v += 1) {
            g.fillStyle = tinta; g.fillText(pz.variantes > 1 ? `${t} ${v}` : t, 10, y + celda / 2);
            hojas.forEach((h, i) => azs.forEach((k, j) => {
                const x = izq + (i * azs.length + j) * celda;
                g.fillStyle = fondo; g.fillRect(x, y, celda, celda);
                T.clearRect(0, 0, celda, celda);
                T.drawImage(h.canvas, k * celda, (v * pz.frames + Math.min(cuadro, pz.frames - 1)) * celda, celda, celda, 0, 0, celda, celda);
                if (alfa) {
                    const d = T.getImageData(0, 0, celda, celda);
                    for (let p = 3; p < d.data.length; p += 4) d.data[p] = d.data[p] < 107 ? 0 : 255;
                    T.putImageData(d, 0, 0);
                }
                g.drawImage(tmp, x, y);
            }));
            y += celda;
        }
    }
    // Rejilla fina entre elevaciones.
    g.strokeStyle = getComputedStyle(raiz).getPropertyValue('--border').trim() || 'gray';
    for (let i = 0; i <= elevs.length; i += 1) { const x = izq + i * azs.length * celda + 0.5; g.beginPath(); g.moveTo(x, arriba - 6); g.lineTo(x, cv.height); g.stroke(); }
    document.documentElement.style.overflow = document.body.style.overflow = 'auto';
    for (const id of ['barra', 'info']) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }
    document.body.appendChild(cv);
    window.__vistasPNG = () => cv.toDataURL('image/png');
}

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.5, 4000);
const reloj = crearReloj({ gama });

let familias = [];
let suelo;
const cam = { az: +(q.get('az') ?? 25) * Math.PI / 180, elev: +(q.get('elev') ?? 34) * Math.PI / 180, dist: +(q.get('dist') ?? (estres ? 260 : 60)), t: new THREE.Vector3(0, 1, -4), orbita: q.get('orbita') !== '0' };
if (solo) { cam.dist = +(q.get('dist') ?? 17); cam.t.set(0, 1.2, 0); }

function montar() {
    for (const f of familias) { scene.remove(f.mesh); f.dispose(); }
    if (suelo) { scene.remove(suelo.mesh); suelo.dispose(); }
    familias = [];
    const pal = leerPaleta();
    scene.background = new THREE.Color(`rgb(${(pal.oscuroTema ? pal.tinta : pal.suelo).map((x) => x | 0)})`);
    const add = (f) => { scene.add(f.mesh); familias.push(f); return f; };
    const r = mulberry32(7);

    if (solo) {
        suelo = crearSuelo({ lado: 120 }); scene.add(suelo.mesh);
        const f = add(crearFamiliaIlustrada(solo, { capacidad: 8, gama }));
        const esc = solo === 'arbol' ? 1 : solo === 'aspersor' ? 2.2 : 1.6;
        const nv = f.pieza.variantes;
        f.poner(0, 0, 0, 0, esc, 0, +(q.get('v') ?? 0)); f.confirmar(1);
        if (q.get('fila') === '1') { for (let i = 0; i < Math.min(nv, 3); i += 1) f.poner(i, (i - (Math.min(nv, 3) - 1) / 2) * f.pieza.ancho * esc * 0.7, 0, 0, esc, i * 0.3, i); f.confirmar(Math.min(nv, 3)); }
        return;
    }

    if (estres) {
        suelo = crearSuelo({ lado: 900 }); scene.add(suelo.mesh);
        const lado = 300;
        const A = add(crearFamiliaIlustrada('aspersor', { capacidad: 2000, gama }));
        const M = add(crearFamiliaIlustrada('maiz', { capacidad: 12000, gama }));
        const F = add(crearFamiliaIlustrada('frijol', { capacidad: 4000, gama }));
        const C = add(crearFamiliaIlustrada('calabaza', { capacidad: 4000, gama }));
        const T = add(crearFamiliaIlustrada('arbol', { capacidad: 2000, gama }));
        const rp = () => (r() - 0.5) * lado;
        for (let i = 0; i < 2000; i += 1) A.poner(i, rp(), 0, rp(), 1.2, r());
        for (let i = 0; i < 12000; i += 1) M.poner(i, rp(), 0, rp(), 0.9 + r() * 0.3, r(), (r() * 3) | 0);
        for (let i = 0; i < 4000; i += 1) F.poner(i, rp(), 0, rp(), 1, r(), (r() * 3) | 0);
        for (let i = 0; i < 4000; i += 1) C.poner(i, rp(), 0, rp(), 1, r(), (r() * 3) | 0);
        for (let i = 0; i < 2000; i += 1) T.poner(i, rp(), 0, rp(), 0.8 + r() * 0.5, r(), (r() * 4) | 0);
        A.confirmar(2000); M.confirmar(12000); F.confirmar(4000); C.confirmar(4000); T.confirmar(2000);
        return;
    }

    // ── La milpa de muestra ──
    suelo = crearSuelo({ lado: 260, surcos: { min: [-13, -17], max: [13, 1.4] } });
    scene.add(suelo.mesh);
    const maiz = add(crearFamiliaIlustrada('maiz', { capacidad: 2000, gama }));
    const frijol = add(crearFamiliaIlustrada('frijol', { capacidad: 600, gama }));
    const calabaza = add(crearFamiliaIlustrada('calabaza', { capacidad: 300, gama }));
    let nm = 0, nf = 0, nc = 0;
    for (let j = 0; j < 15; j += 1) {
        const z = -16.2 + j * 1.2; // la cresta de cada surco (ver SUELO_F)
        for (let i = 0; i < 34; i += 1) {
            const x = -12.8 + i * 0.76 + (r() - 0.5) * 0.08;
            if (j % 3 === 1 && i % 4 === 2) frijol.poner(nf++, x, 0, z + 0.3, 1, r(), (r() * 3) | 0);
            else if (j % 5 === 2 && i % 7 === 3) calabaza.poner(nc++, x, 0, z + 0.3, 1, r(), (r() * 3) | 0);
            else maiz.poner(nm++, x, 0, z, 0.85 + r() * 0.15, r(), (r() * 3) | 0);
        }
    }
    maiz.confirmar(nm); frijol.confirmar(nf); calabaza.confirmar(nc);
    const asp = add(crearFamiliaIlustrada('aspersor', { capacidad: 32, gama }));
    let na = 0;
    for (let j = 0; j < 3; j += 1) for (let i = 0; i < 4; i += 1) asp.poner(na++, -9.5 + i * 6.3, 0, -14.4 + j * 6.9 + (i % 2) * 0, 1.55, r());
    asp.confirmar(na);
    // Equipo
    const bomba = add(crearFamiliaIlustrada('bomba', { capacidad: 2, gama }));
    bomba.poner(0, -20, 0, -5, 1.15, 0); bomba.confirmar(1);
    const ctl = add(crearFamiliaIlustrada('controlador', { capacidad: 2, gama }));
    ctl.poner(0, -16.5, 0, -2.2, 1.0, 0); ctl.confirmar(1);
    const pan = add(crearPaneles({ capacidad: 16 }));
    let np = 0;
    for (let j = 0; j < 2; j += 1) for (let i = 0; i < 5; i += 1) pan.poner(np++, -31 + i * 3.4, 0, -16 + j * 4.4, 1.6, i * 0.17, 0.0);
    pan.confirmar(np);
    // Tubería: de la bomba, por el borde, hasta cada fila de aspersores.
    add(crearTuberia([[-18.2, 0, -4.7], [-15, 0, -4.7], [-15, 0, 2.5], [14, 0, 2.5], [14, 0, -10]], { ancho: 0.4 }));
    add(crearTuberia([[-9.5, 0, 2.5], [-9.5, 0, -14.4], [9.4, 0, -14.4]], { ancho: 0.26 }));
    add(crearTuberia([[-9.5, 0, -7.5], [9.4, 0, -7.5]], { ancho: 0.26 }));
    add(crearTuberia([[-29, 0, -13], [-27.5, 0, -9], [-19, 0, -3.6], [-16.5, 0, -2.2]], { ancho: 0.28, tipo: 'energia' }));
    // Árboles de la orilla
    const arb = add(crearFamiliaIlustrada('arbol', { capacidad: 64, gama }));
    let nar = 0;
    for (const [x, z, v] of [[-30, -28, 0], [-8, -30, 1], [14, -29, 3], [30, -20, 1], [32, -2, 0], [24, 8, 2], [-6, 9, 3], [-33, 8, 1], [-35, -6, 2], [18, -34, 2], [-22, -32, 3], [36, -34, 0]]) arb.poner(nar++, x, 0, z, 0.9 + r() * 0.3, r(), v);
    arb.confirmar(nar);
}
if (!VISTAS) montar();
else renderer.domElement.style.display = 'none';

// Cámara orbital
let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; cam.orbita = false; renderer.domElement.setPointerCapture(e.pointerId); });
addEventListener('pointerup', () => { drag = null; reloj.despertar(); });
addEventListener('pointermove', (e) => { if (!drag) return; cam.az -= (e.clientX - drag[0]) * 0.006; cam.elev = Math.max(0.12, Math.min(1.45, cam.elev + (e.clientY - drag[1]) * 0.005)); drag = [e.clientX, e.clientY]; });
addEventListener('wheel', (e) => { cam.dist = Math.max(4, cam.dist * (1 + Math.sign(e.deltaY) * 0.08)); });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const $ = (id) => document.getElementById(id);
$('tema').onclick = () => { aplicarTema(!raiz.classList.contains('dark')); montar(); };
$('orbita').onclick = () => { cam.orbita = !cam.orbita; };
$('estres').onclick = () => { q.set('estres', estres ? '0' : '1'); location.search = q.toString(); };
$('gama').onclick = () => { q.set('gama', gama === 'alta' ? 'baja' : gama === 'baja' ? 'media' : 'alta'); location.search = q.toString(); };
$('gama').textContent = `Gama: ${gama}`;

const tamP = new THREE.Vector3();
function posCam() {
    camera.position.set(cam.t.x + Math.sin(cam.az) * Math.cos(cam.elev) * cam.dist, cam.t.y + Math.sin(cam.elev) * cam.dist, cam.t.z + Math.cos(cam.az) * Math.cos(cam.elev) * cam.dist);
    camera.lookAt(cam.t);
}
// Muestras de tiempo de cuadro y de JS.
const muestras = { cuadro: [], js: [], gpu: [] };
let ult = performance.now();
const gl = renderer.getContext();
function cuadro(ahora) {
    const t0 = performance.now();
    if (cam.orbita) cam.az += 0.0035;
    posCam();
    const t = reloj.tiempo(ahora);
    for (const f of familias) f.animar(t, camera);
    suelo?.animar?.(t);
    const t1 = performance.now();
    renderer.render(scene, camera);
    const t2 = performance.now();
    if (window.__medir) { gl.finish(); muestras.gpu.push(performance.now() - t2); }
    muestras.js.push(t2 - t0); muestras.cuadro.push(ahora - ult); ult = ahora;
    if (muestras.cuadro.length > 400) { muestras.cuadro.shift(); muestras.js.shift(); }
    requestAnimationFrame(cuadro);
}
if (!VISTAS) requestAnimationFrame(cuadro);
// Mediana sin los primeros cuadros: la compilación de shaders y el 1.er dibujo no son el costo por cuadro.
const prom = (a) => { const s = a.slice(12).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
if (!VISTAS) setInterval(() => {
    const tri = renderer.info.render.triangles;
    $('info').textContent = `cuadro ${prom(muestras.cuadro).toFixed(1)} ms · JS ${prom(muestras.js).toFixed(2)} ms\natlas ${(memoriaAtlas() / 1048576).toFixed(2)} MB · draw ${renderer.info.render.calls} · tri ${tri}\ngama ${gama} · ${raiz.classList.contains('dark') ? 'oscuro' : 'claro'}`;
}, 500);
// Para revisar el arte: el atlas horneado de una pieza sobre un fondo, como PNG.
function atlasPNG(tipo, oscuro, g = 'alta') {
    aplicarTema(oscuro);
    const pal = leerPaleta();
    const h = hornearCanvas(tipo, g, pal);
    const c = document.createElement('canvas'); c.width = h.canvas.width; c.height = h.canvas.height;
    const x = c.getContext('2d');
    x.fillStyle = oscuro ? '#1b2418' : '#a9b58a'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(h.canvas, 0, 0);
    x.strokeStyle = 'rgba(255,255,255,.08)';
    for (let i = 0; i <= 8; i += 1) { x.beginPath(); x.moveTo(i * h.S, 0); x.lineTo(i * h.S, c.height); x.stroke(); }
    return c.toDataURL('image/png');
}
window.__v = {
    atlasPNG,
    cam, camera, renderer, reloj, montar, memoriaAtlas, muestras,
    fijar({ t, ...o }) { Object.assign(cam, o); if (t) cam.t.set(...t); posCam(); },
    tema(oscuro) { aplicarTema(oscuro); montar(); },
    stats: () => ({ cuadro: prom(muestras.cuadro), js: prom(muestras.js), gpu: prom(muestras.gpu), atlasMB: memoriaAtlas() / 1048576, draws: renderer.info.render.calls, tex: renderer.info.memory.textures }),
};
