// La cámara al ras: colisión y sensibilidad, sin cambiar de modo.
//
// Reportado con capturas, la cámara casi horizontal entre los árboles: "a
// veces la sensibilidad se va y puedo moverme volado… atravesamos todo". Y,
// tras probar un modo de juego en tercera persona con personaje: "basta con
// que al inclinar la cámara, la cámara misma tenga un poco de colisión… que no
// tenga esa hipersensibilidad y que no atraviese todo, árboles y otras
// entidades". Así que la navegación sigue siendo la del mapa, y al ras
// (inclinación ≥ PITCH_AL_RAS y cámara a menos de ALTURA_AL_RAS_M):
//
//   · COLISIÓN de la cámara con troncos, copas, edificios y equipo
//     (utils/colisionSuelo.js). Va en `transformCameraUpdate`, el gancho de
//     MapLibre por el que pasa TODO cambio de cámara —arrastre, rueda, giro,
//     teclado, animaciones— antes de aplicarse: se corrige una vez, en un
//     solo sitio, sin cortar el gesto. El barrido va en subpasos: ni un gesto
//     rápido atraviesa un tronco. Por encima de un edificio o de una copa se
//     pasa; a su altura, no.
//   · SENSIBILIDAD fija. Arrastrar en un mapa agarra el punto del suelo bajo
//     el dedo, y a 85° ese punto está a cientos de metros: un píxel eran
//     metros ("volado"). Al ras, el arrastre de un dedo o del botón izquierdo
//     desplaza a metros por píxel proporcionales a la altura de la cámara; la
//     rueda y el pellizco acercan hacia el CENTRO, no hacia el cursor (que al
//     ras apunta al horizonte). Girar con el botón derecho y los dos dedos
//     siguen siendo de MapLibre.
//   · Carga en ANILLO alrededor de la cámara (`configurarSuelo`,
//     arbolesDatos.js): girar encuentra los árboles ya cargados; la GPU no
//     dibuja lo que queda fuera de la vista (RECORTE_GLSL, arbolesCapa3d.js).
//   · La vegetación que roza la cámara se desvanece por tramado en vez de
//     llenar la pantalla con el interior de una copa.
//
// Coste en reposo: cero. Por cada cambio de cámara al ras, ~0.05 ms.
import * as THREE from 'three';
import { configurarSuelo } from './arbolesDatos';
import { medidasTronco } from './arbolesModelos';
import { crearMundo, agregarCirculo, agregarPoligono, mover, resolver } from './colisionSuelo';

// ── Cuándo está "al ras" ────────────────────────────────────────────────
// Con histéresis para no entrar y salir en el borde.
const PITCH_AL_RAS = 68;
const ALTURA_AL_RAS_M = 60;
const PITCH_SALIR = 62;
const ALTURA_SALIR_M = 80;

// ── Sensibilidad ────────────────────────────────────────────────────────
// Metros por píxel de arrastre: proporcionales a la altura de la cámara, con
// piso y techo. A 7 m de altura, 300 px de arrastre son ~13 m.
// Tope del arrastre, en metros por píxel por metro de altura de la cámara:
// a 7 m, ~0.04 m/px; a 300 m, ~1.8 m/px. Con piso para no quedarse clavado.
const M_POR_PX_POR_M_ALTURA = 0.006;
const M_POR_PX_MIN = 0.03;
// Desde qué inclinación el arrastre va acotado (con histéresis).
const PITCH_ACOTAR = 45;
const PITCH_ACOTAR_SALIR = 42;

// ── Colisión ────────────────────────────────────────────────────────────
// Un salto de cámara mayor que esto no se barre (un "ir a" del buscador): la
// cámara aparece donde va y solo se saca de lo que pise.
const SALTO_M = 150;
const RADIO_MUNDO_M = 120;      // lo que entra en la rejilla de colisión
const REHACER_MUNDO_M = 45;     // alejarse esto del origen la rehace
const RADIO_EDIFICIOS_M = 220;
const REHACER_EDIFICIOS_M = 70;
// Proporción natural copa/altura: la misma que usa el shader para no
// engordar el tronco (TRONCO_POR_ALTO en arbolesCapa3d.js).
const TRONCO_POR_ALTO = 0.45;
// De la copa solo choca el NÚCLEO: el borde es follaje ralo, y chocar con él
// frenaría la cámara a metros de lo que se ve. Lo que queda, se desvanece.
const NUCLEO_COPA = 0.7;
const RADIO_DESVANECIDO_M = 4.5;

// ── Carga ───────────────────────────────────────────────────────────────
// Anillos alrededor de la cámara: [nivel de chunk, radio]. Cerca, teselas
// finas (con la vegetación baja densa, ver `cupoBajaDe`); lejos, gruesas.
const ANILLOS = [[18, 180], [19, 90], [20, 40]];
// Remuestrear los árboles al ras: por distancia y giro, no por tiempo.
const REMUESTREO_M = 20;
const REMUESTREO_GRADOS = 35;

const FUENTES_EDIFICIOS = [
    {
        capa: 'ciudad3d-edificios', fuente: 'ciudad3d-edificios-overture', capaFuente: 'edificios',
        alto: (p) => p.height ?? (p.num_floors != null ? p.num_floors * 3.2 : 4),
    },
    { capa: 'ciudad3d-historicos-volumen', fuente: 'ciudad3d-historicos-fuente', capaFuente: 'historicos', alto: (p) => (p.class === 'castle' ? 9 : 3) },
];
const PIEZAS_SOLIDAS = new Set(['bomba', 'controlador', 'estructura']);
const CIRCUNFERENCIA_M = 40_075_016.686;

const camaras = new WeakMap();

/** Lo pregunta MapView antes de remuestrear en cada 'move': al ras, solo tras
 *  moverse REMUESTREO_M o girar REMUESTREO_GRADOS. */
export function remuestreoPermitidoEnSuelo(map) {
    const c = camaras.get(map);
    return !c?.alRas || c.pideRemuestreo();
}

export function crearCamaraSuelo(map) {
    const contenedor = map.getContainer();
    const lienzos = map.getCanvasContainer();

    let alRas = false;
    let origen = null; // { lng, lat, kx, ky }
    let mundo = crearMundo();
    let firmaArboles = null;
    let firmaEdificios = null;
    let edificios = [];
    let centroEdificios = null;
    let edificiosSucios = true;
    let idleEdificios = 0;
    let ultimaCamara = null; // { lng, lat } ya corregida
    let ultimoRemuestreo = null;
    let arrastre = null; // { id, x, y }

    const fijarOrigen = (lng, lat) => {
        origen = { lng, lat, kx: 111_320 * Math.cos((lat * Math.PI) / 180), ky: 110_574 };
    };
    const aLocal = (lng, lat) => [(lng - origen.lng) * origen.kx, (lat - origen.lat) * origen.ky];
    const aLngLat = (x, y) => ({ lng: origen.lng + x / origen.kx, lat: origen.lat + y / origen.ky });

    // ── La cámara que resultaría de un estado propuesto ───────────────
    // Metros de la cámara al centro: la distancia en píxeles de MapLibre por
    // los metros por píxel del zoom. Detrás del centro por el rumbo, y arriba
    // por la inclinación.
    const camaraDe = ({ center, zoom, pitch, bearing, elevation }) => {
        const lat = center.lat;
        const mPorPx = (CIRCUNFERENCIA_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
        const d = map.transform.cameraToCenterDistance * mPorPx;
        const p = (pitch * Math.PI) / 180; const b = (bearing * Math.PI) / 180;
        const atras = d * Math.sin(p);
        const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
        return {
            lng: center.lng - (Math.sin(b) * atras) / kx,
            lat: lat - (Math.cos(b) * atras) / 110_574,
            h: (elevation ?? 0) + d * Math.cos(p),
        };
    };

    // ── El mundo de colisión ───────────────────────────────────────────
    const rehacerMundo = (lng, lat) => {
        fijarOrigen(lng, lat);
        mundo = crearMundo();
        const R = RADIO_MUNDO_M;
        const puntos = map.getLayer('arboles-3d')?.implementation?._ultimosPuntos ?? [];
        for (const p of puntos) {
            const m = medidasTronco(p.especie);
            if (!m) continue;
            const [x, y] = aLocal(p.lng, p.lat);
            if (Math.abs(x) > R || Math.abs(y) > R) continue;
            // El tronco mide lo mismo que el dibujado: pie × radio de copa,
            // sin pasar de la proporción natural (ver aTronco).
            const yCopa = m.fuste * p.alto;
            agregarCirculo(mundo, x, y, Math.max(0.12, m.pie * Math.min(p.radio, TRONCO_POR_ALTO * p.alto)), 0, yCopa);
            agregarCirculo(mundo, x, y, p.radio * NUCLEO_COPA, yCopa, p.alto);
        }
        for (const { anillo, alto } of edificios) {
            const local = anillo.map(([a, b]) => aLocal(a, b));
            if (local.every(([x, y]) => Math.abs(x) > R + 30 || Math.abs(y) > R + 30)) continue;
            agregarPoligono(mundo, local, alto);
        }
        // Equipo del riego: la huella girada de su caja, en su propio marco
        // (x al este, z al sur).
        const riego = map.getLayer('riego-3d')?.implementation;
        const caja = new THREE.Box3();
        const inv = new THREE.Matrix4();
        const rel = new THREE.Matrix4();
        for (const o of riego?._piezas3d ?? []) {
            if (!PIEZAS_SOLIDAS.has(o.userData?.props?.tipo) || !o.userData.lngLat) continue;
            o.updateMatrixWorld(true);
            inv.copy(o.matrixWorld).invert();
            caja.makeEmpty();
            o.traverse((h) => {
                if (!h.isMesh) return;
                h.geometry.computeBoundingBox();
                caja.union(h.geometry.boundingBox.clone().applyMatrix4(rel.multiplyMatrices(inv, h.matrixWorld)));
            });
            if (caja.isEmpty()) continue;
            const ll = o.userData.lngLat;
            const [cx, cy] = aLocal(ll[0] ?? ll.lng, ll[1] ?? ll.lat);
            const a = o.rotation.y; const c = Math.cos(a); const s = Math.sin(a);
            const esquinas = [[caja.min.x, caja.min.z], [caja.max.x, caja.min.z], [caja.max.x, caja.max.z], [caja.min.x, caja.max.z]]
                .map(([x, z]) => [cx + (x * c + z * s), cy - (-x * s + z * c)]);
            agregarPoligono(mundo, esquinas, caja.max.y);
        }
        firmaArboles = puntos;
        firmaEdificios = edificios;
    };
    const mundoAlDia = (lng, lat) => {
        const puntos = map.getLayer('arboles-3d')?.implementation?._ultimosPuntos ?? [];
        const lejos = !origen || Math.hypot(...aLocal(lng, lat)) > REHACER_MUNDO_M;
        if (lejos || puntos !== firmaArboles || edificios !== firmaEdificios) rehacerMundo(lng, lat);
        const sinEdificios = !centroEdificios
            || Math.hypot((lng - centroEdificios.lng) * origen.kx, (lat - centroEdificios.lat) * origen.ky) > REHACER_EDIFICIOS_M;
        if (edificiosSucios || sinEdificios) pedirEdificios();
    };

    // `querySourceFeatures` devuelve TODO lo cargado de la fuente (medido: 49
    // mil edificios, 11 ms en caliente y 50 en frío en escritorio; en un
    // teléfono, el triple). En tiempo ocioso, solo al alejarse o al llegar
    // teselas nuevas, y se guardan solo los de alrededor.
    function pedirEdificios() {
        if (idleEdificios) return;
        const ocioso = window.requestIdleCallback ?? ((cb) => setTimeout(cb, 50));
        idleEdificios = ocioso(consultarEdificios, { timeout: 1000 });
    }
    function consultarEdificios() {
        idleEdificios = 0;
        if (!alRas || !ultimaCamara) return;
        const { lng, lat } = ultimaCamara;
        const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
        const lista = [];
        for (const f of FUENTES_EDIFICIOS) {
            if (!map.getLayer(f.capa) || map.getLayoutProperty(f.capa, 'visibility') === 'none' || !map.getSource(f.fuente)) continue;
            let rasgos;
            try { rasgos = map.querySourceFeatures(f.fuente, { sourceLayer: f.capaFuente }); } catch { rasgos = []; }
            for (const r of rasgos) {
                const g = r.geometry;
                const poligonos = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
                if (!poligonos.length) continue;
                const [lng0, lat0] = poligonos[0][0][0];
                // Descarte barato por su primer vértice antes de nada más.
                if (Math.abs((lng0 - lng) * kx) > RADIO_EDIFICIOS_M || Math.abs((lat0 - lat) * 110_574) > RADIO_EDIFICIOS_M) continue;
                const alto = f.alto(r.properties ?? {});
                if (!(alto > 0.8)) continue;
                for (const pol of poligonos) lista.push({ anillo: pol[0], alto });
            }
        }
        edificios = lista;
        centroEdificios = { lng, lat };
        edificiosSucios = false;
    }
    const alLlegarDatos = (e) => {
        if (alRas && e.isSourceLoaded && FUENTES_EDIFICIOS.some((f) => f.fuente === e.sourceId)) edificiosSucios = true;
    };

    // ── El gancho: toda cámara propuesta pasa por aquí ────────────────
    const anterior = map.transformCameraUpdate;
    map.transformCameraUpdate = (sig) => {
        const previo = anterior ? { ...sig, ...anterior(sig) } : sig;
        if (!alRas) { ultimaCamara = null; return previo; }
        const cam = camaraDe(previo);
        mundoAlDia(cam.lng, cam.lat);
        const [nx, ny] = aLocal(cam.lng, cam.lat);
        let p;
        if (!ultimaCamara) {
            p = { x: nx, y: ny };
            resolver(mundo, p, cam.h);
        } else {
            const [ux, uy] = aLocal(ultimaCamara.lng, ultimaCamara.lat);
            if (Math.hypot(nx - ux, ny - uy) > SALTO_M) {
                p = { x: nx, y: ny };
                resolver(mundo, p, cam.h);
            } else {
                p = { x: ux, y: uy };
                mover(mundo, p, nx - ux, ny - uy, cam.h);
            }
        }
        ultimaCamara = aLngLat(p.x, p.y);
        const dx = p.x - nx; const dy = p.y - ny;
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return previo;
        // La cámara se corrige moviendo el CENTRO lo mismo: la vista se
        // traslada sin cambiar de ángulo ni de zoom.
        return {
            ...previo,
            center: new previo.center.constructor(previo.center.lng + dx / origen.kx, previo.center.lat + dy / origen.ky),
        };
    };

    // ── Dos estados, cada uno con su umbral ───────────────────────────
    //
    //   · INCLINADA (≥ PITCH_ACOTAR, a cualquier altura): el arrastre va
    //     acotado y la rueda acerca hacia el centro. Era solo "al ras" (a
    //     menos de 60 m), y reportado con capturas a cientos de metros: "de la
    //     nada ya se puede hacer ese movimiento ultra mega rápido, no es nada
    //     robusto". Con la cámara inclinada, el punto que se agarra cerca del
    //     horizonte está a kilómetros a CUALQUIER altura; y el cambio de
    //     sensibilidad al cruzar los 60/80 m era, él mismo, un salto.
    //   · AL RAS (bajo y casi horizontal): además, colisión, anillo de carga
    //     y desvanecido de lo que roza la cámara.
    let inclinada = false;
    const alMover = () => {
        const alt = map.transform.getCameraAltitude?.() ?? Infinity;
        const pitch = map.getPitch();
        const incl = inclinada ? pitch >= PITCH_ACOTAR_SALIR : pitch >= PITCH_ACOTAR;
        if (incl !== inclinada) {
            inclinada = incl;
            // Rueda y pellizco hacia el CENTRO: inclinada, el cursor suele
            // apuntar lejos, y acercarse "hacia él" es salir volando.
            const opciones = inclinada ? { around: 'center' } : undefined;
            if (map.scrollZoom.isEnabled()) map.scrollZoom.enable(opciones);
            if (map.touchZoomRotate.isEnabled()) map.touchZoomRotate.enable(opciones);
            if (!inclinada) arrastre = null;
        }
        const ahora = alRas ? !(pitch < PITCH_SALIR || alt > ALTURA_SALIR_M) : (pitch >= PITCH_AL_RAS && alt <= ALTURA_AL_RAS_M);
        if (ahora === alRas) return;
        alRas = ahora;
        const capa = map.getLayer('arboles-3d')?.implementation;
        if (alRas) {
            configurarSuelo(map, { anillos: ANILLOS });
            capa?.desvanecerCercanos?.(RADIO_DESVANECIDO_M);
            ultimoRemuestreo = null;
        } else {
            configurarSuelo(map, null);
            capa?.desvanecerCercanos?.(0);
            ultimaCamara = null;
        }
    };

    // ── Arrastre acotado ──────────────────────────────────────────────
    //
    // Por píxel, lo mismo que haría MapLibre (el suelo bajo el dedo lo
    // sigue), pero con TOPE: `M_POR_PX_POR_M_ALTURA` × la altura de la
    // cámara. Cerca del borde de abajo el suelo sigue al dedo tal cual; hacia
    // el horizonte, donde un píxel son cientos de metros, manda el tope. Sin
    // umbrales de altura: la sensibilidad cambia de forma continua.
    //
    // MapLibre sigue recibiendo el INICIO y el FIN del gesto (su lógica de
    // clic, globos y vértices queda intacta); solo el MOVIMIENTO se le corta
    // mientras dura un arrastre acotado: el del ratón en la captura de
    // `window`, que corre ANTES que su escucha en `document`, y el del dedo en
    // el contenedor. Así no desplaza el mapa ni lanza inercia. Un segundo dedo
    // devuelve el gesto a MapLibre (pellizco). Solo si su `dragPan` está
    // activo: los modos que lo apagan (mover o girar un trazo, MapPage.jsx)
    // tienen sus propios gestos.
    const deLienzo = (e) => lienzos.contains(e.target);
    const cortarMovimiento = (e) => {
        if (!arrastre) return;
        if (e.type === 'touchmove') {
            if (e.touches.length !== 1) { arrastre = null; return; }
            if (e.cancelable) e.preventDefault();
        }
        e.stopPropagation();
    };
    const alBajar = (e) => {
        if (!inclinada || !deLienzo(e) || arrastre || !map.dragPan.isEnabled()) return;
        if (e.pointerType === 'mouse' && (e.button !== 0 || e.ctrlKey)) return;
        arrastre = { id: e.pointerId, x: e.clientX, y: e.clientY, movido: 0 };
    };
    const alMoverPuntero = (e) => {
        if (!arrastre || e.pointerId !== arrastre.id || !inclinada) return;
        const r = map.getCanvas().getBoundingClientRect();
        const antes = [arrastre.x - r.left, arrastre.y - r.top];
        const ahora = [e.clientX - r.left, e.clientY - r.top];
        const px = Math.hypot(ahora[0] - antes[0], ahora[1] - antes[1]);
        arrastre.x = e.clientX; arrastre.y = e.clientY;
        arrastre.movido += px;
        if (px === 0) return;
        const c = map.getCenter();
        const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
        // El desplazamiento natural: el punto del suelo que estaba bajo el
        // dedo pasa a estar bajo el dedo otra vez.
        const a = map.unproject(antes); const b = map.unproject(ahora);
        let este = (a.lng - b.lng) * kx; let norte = (a.lat - b.lat) * 110_574;
        const natural = Math.hypot(este, norte);
        const alt = map.transform.getCameraAltitude?.() ?? 100;
        const tope = Math.max(M_POR_PX_MIN, alt * M_POR_PX_POR_M_ALTURA) * px;
        if (!Number.isFinite(natural) || natural === 0) return;
        if (natural > tope) { este *= tope / natural; norte *= tope / natural; }
        // Pasa por `transformCameraUpdate`: al ras, la colisión lo corrige.
        map.jumpTo({ center: [c.lng + este / kx, c.lat + norte / 110_574] });
    };
    // Un clic sin arrastre sigue siendo un clic del mapa; el que cierra un
    // arrastre, no (MapLibre no vio el movimiento y lo tomaría por clic).
    let movidoUltimo = 0;
    const alSubir = (e) => {
        if (!arrastre || e.pointerId !== arrastre.id) return;
        movidoUltimo = arrastre.movido;
        arrastre = null;
    };
    const alClic = (e) => {
        if (deLienzo(e) && movidoUltimo > 6) e.stopPropagation();
        movidoUltimo = 0;
    };

    contenedor.addEventListener('pointerdown', alBajar, true);
    window.addEventListener('pointermove', alMoverPuntero, true);
    window.addEventListener('pointerup', alSubir, true);
    window.addEventListener('pointercancel', alSubir, true);
    window.addEventListener('mousemove', cortarMovimiento, true);
    contenedor.addEventListener('touchmove', cortarMovimiento, { capture: true, passive: false });
    contenedor.addEventListener('click', alClic, true);
    map.on('move', alMover);
    map.on('sourcedata', alLlegarDatos);
    alMover();

    const camara = {
        get alRas() { return alRas; },
        pideRemuestreo() {
            const c = map.getCenter(); const b = map.getBearing();
            if (!ultimoRemuestreo) { ultimoRemuestreo = { lng: c.lng, lat: c.lat, b }; return true; }
            const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
            const d = Math.hypot((c.lng - ultimoRemuestreo.lng) * kx, (c.lat - ultimoRemuestreo.lat) * 110_574);
            const giro = Math.abs(((b - ultimoRemuestreo.b + 540) % 360) - 180);
            if (d < REMUESTREO_M && giro < REMUESTREO_GRADOS) return false;
            ultimoRemuestreo = { lng: c.lng, lat: c.lat, b };
            return true;
        },
        destruir() {
            if (inclinada) {
                if (map.scrollZoom.isEnabled()) map.scrollZoom.enable();
                if (map.touchZoomRotate.isEnabled()) map.touchZoomRotate.enable();
            }
            alRas = false;
            inclinada = false;
            arrastre = null;
            if (idleEdificios) (window.cancelIdleCallback ?? clearTimeout)(idleEdificios);
            configurarSuelo(map, null);
            map.getLayer('arboles-3d')?.implementation?.desvanecerCercanos?.(0);
            map.transformCameraUpdate = anterior ?? null;
            window.removeEventListener('mousemove', cortarMovimiento, true);
            contenedor.removeEventListener('touchmove', cortarMovimiento, { capture: true });
            contenedor.removeEventListener('pointerdown', alBajar, true);
            window.removeEventListener('pointermove', alMoverPuntero, true);
            window.removeEventListener('pointerup', alSubir, true);
            window.removeEventListener('pointercancel', alSubir, true);
            contenedor.removeEventListener('click', alClic, true);
            map.off('move', alMover);
            map.off('sourcedata', alLlegarDatos);
            camaras.delete(map);
        },
    };
    camaras.set(map, camara);
    return camara;
}
