// Modo a pie: cámara en tercera persona detrás de un caminante.
//
// DESACTIVADO (MODO_A_PIE en MapPage.jsx). Al usuario le gustó, pero pidió
// algo más sobrio para el día a día —"basta con que la cámara misma tenga un
// poco de colisión"; en móvil los controles saturan— y que no se descarte:
// "no descartes del todo la idea a pie, solo desactívalo". Lo que corre es
// utils/camaraSuelo.js; los dos son excluyentes (los dos mueven la cámara).
//
// Reportado con capturas, la cámara al ras entre los árboles: "a veces la
// sensibilidad se va y puedo moverme volado… atravesamos todo". Con la vista
// de mapa, al ras, arrastrar desplaza el punto del suelo que está bajo el
// dedo — y a 85° ese punto está a cientos de metros: un píxel de arrastre son
// metros de salto. Y el centro de giro de la cámara (el centro del mapa) queda
// lejísimos, en el horizonte, no donde uno está.
//
// Así que al ras la cámara deja de ser de mapa y pasa a ser de juego:
//
//   · El CENTRO del mapa es el caminante, a la altura del hombro
//     (`elevation`, con `centerClampedToGround` apagado: el terreno 3D está
//     apagado en toda la app, el suelo está a 0 m). La cámara orbita a su
//     alrededor a BRAZO_M metros: el zoom del mapa se deriva de ese largo.
//   · Arrastrar GIRA la cámara (grados por píxel fijos, la sensibilidad no
//     depende de la altura ni del zoom). WASD/flechas o el joystick caminan;
//     Mayús o el joystick a fondo corren. La rueda o el pellizco alargan el
//     brazo; pasado BRAZO_MAX_M se vuelve a la vista de mapa.
//   · Colisión de videojuego, no física (utils/colisionSuelo.js): troncos,
//     edificios y equipo, con subpasos para no atravesar nada a ninguna
//     velocidad, y el brazo de la cámara se acorta antes de meterse en una
//     pared o una copa.
//   · Los árboles se cargan en un ANILLO alrededor del caminante, no solo lo
//     que se ve (`configurarSuelo`, arbolesDatos.js): girar la cámara los
//     encuentra ya cargados, y la GPU no dibuja lo que queda fuera de la
//     vista (RECORTE_GLSL, arbolesCapa3d.js).
//
// Coste en reposo: cero. El bucle corre solo mientras hay una tecla, el
// joystick, un arrastre o inercia; un cuadro de colisión cuesta ~0.1 ms.
import * as THREE from 'three';
import maplibregl from 'maplibre-gl';
import { configurarSuelo } from './arbolesDatos';
import { medidasTronco } from './arbolesModelos';
import {
    crearMundo, agregarCirculo, agregarPoligono, mover, resolver, brazoLibre,
} from './colisionSuelo';

// El caminante es un círculo de RADIO_PERSONAJE_M que choca con lo que está a
// ALTURA_CUERPO_M (troncos y paredes sí, copas no).
const RADIO_PERSONAJE_M = 0.35;
const ALTURA_CUERPO_M = 1;
import { modeloCaminante } from './equipoMallas';
import { onCambioEstiloVisual } from './estiloVisual';

// ── Cuándo se entra y se sale ───────────────────────────────────────────
// "Cuando la cámara se pone como yo la tengo": casi horizontal y a pocos
// metros del suelo. Con histéresis para no entrar y salir en el borde.
const PITCH_ENTRAR = 76;
const ALTURA_ENTRAR_M = 45;
const PITCH_REARMAR = 65;
const ALTURA_REARMAR_M = 90;

// ── Cámara ──────────────────────────────────────────────────────────────
const PIVOTE_M = 1.55;          // hombro del caminante
const BRAZO_M = 8;
const BRAZO_MIN_M = 2.5;
const BRAZO_MAX_M = 30;         // más allá, de vuelta a la vista de mapa
const PITCH_MIN = 40;
// Por encima de 90° la cámara baja del hombro y mira hacia arriba (las copas).
const PITCH_MAX = 95;
const ALTURA_CAMARA_MIN_M = 0.35;
// Radio del cilindro cámara→caminante en el que la vegetación se desvanece.
const RADIO_DESVANECIDO_M = 1.3;
const ZOOM_MAX_SUELO = 24.5;
// Grados por píxel CSS. Fijos: la sensibilidad no cambia con nada.
const SENS_RATON = { giro: 0.25, inclina: 0.18 };
const SENS_TACTIL = { giro: 0.4, inclina: 0.3 };

// ── Caminante ───────────────────────────────────────────────────────────
const CAMINAR_MS = 4.5;
const CORRER_MS = 13;
const ACELERACION = 10;         // 1/s: qué tan rápido llega a la velocidad pedida

// ── Carga y mundo de colisión ───────────────────────────────────────────
// Anillos de carga alrededor del caminante: [nivel de chunk, radio]. Cerca,
// teselas finas (con la vegetación baja densa, ver `cupoBajaDe`); lejos,
// gruesas. ~36 teselas en total, contra las ~280 de z21 en todo el anillo.
const ANILLOS = [[18, 180], [19, 90], [20, 40]];
const RADIO_MUNDO_M = 120;      // lo que entra en la rejilla de colisión
const REHACER_MUNDO_M = 45;     // alejarse esto del origen la rehace
const RADIO_EDIFICIOS_M = 220;  // los edificios que se guardan alrededor
const REHACER_EDIFICIOS_M = 70; // alejarse esto vuelve a consultarlos
// Proporción natural copa/altura: la misma que usa el shader para no
// engordar el tronco (TRONCO_POR_ALTO en arbolesCapa3d.js).
const TRONCO_POR_ALTO = 0.45;
// Remuestrear los árboles caminando: por distancia y giro, no por tiempo.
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

const motores = new WeakMap();

/** El motor del modo a pie de `map`, o null. */
export const modoSueloDe = (map) => motores.get(map) ?? null;

/** Lo pregunta MapView antes de remuestrear en cada 'move': en modo a pie,
 *  solo tras caminar REMUESTREO_M o girar REMUESTREO_GRADOS. */
export function remuestreoPermitidoAPie(map) {
    const m = motores.get(map);
    return !m?.activo || m.pideRemuestreo();
}

const esEditable = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|ION-INPUT|ION-TEXTAREA|ION-SEARCHBAR)$/.test(el.tagName));
const TECLAS = {
    KeyW: 'adelante', ArrowUp: 'adelante', KeyS: 'atras', ArrowDown: 'atras',
    KeyA: 'izquierda', ArrowLeft: 'izquierda', KeyD: 'derecha', ArrowRight: 'derecha',
    ShiftLeft: 'correr', ShiftRight: 'correr',
};

export function crearModoSuelo(map) {
    const oyentes = new Set();
    const contenedor = map.getContainer();
    const lienzos = map.getCanvasContainer();

    // Estado del caminante: posición en metros sobre un origen local (el del
    // mundo de colisión), rumbo y velocidad.
    let origen = null; // { lng, lat, kx, ky }
    const pos = { x: 0, y: 0 };
    const vel = { x: 0, y: 0 };
    let rumbo = 0;
    let pitch = 80;
    let brazoUsuario = BRAZO_M;
    let brazo = BRAZO_M;
    let mundo = crearMundo();
    let firmaMundo = null;
    let edificiosSucios = true;
    let edificios = [];
    let firmaEdificios = null;
    let centroEdificios = null;
    let idleEdificios = 0;
    let ultimoRemuestreo = null;
    const teclas = new Set();
    const joy = { x: 0, y: 0 };
    let bucle = 0;
    let tAnterior = 0;
    let quieto = 0;
    let arrastre = false;
    let propio = false; // la cámara la movemos nosotros
    let bloqueoAuto = false;
    let previos = null;
    let capa = null;
    let modelo = null;
    let rumboCaminante = 0;
    let quitarEstilo = null;

    const motor = {
        activo: false,
        suscribir(cb) { oyentes.add(cb); cb(estado()); return () => oyentes.delete(cb); },
        entrar,
        salir,
        joystick(x, y) { joy.x = x; joy.y = y; despertar(); },
        pideRemuestreo() {
            const aqui = aLngLat(pos.x, pos.y);
            if (!ultimoRemuestreo) { ultimoRemuestreo = { ...aqui, rumbo }; return true; }
            const dx = (aqui.lng - ultimoRemuestreo.lng) * origen.kx;
            const dy = (aqui.lat - ultimoRemuestreo.lat) * origen.ky;
            const giro = Math.abs(((rumbo - ultimoRemuestreo.rumbo + 540) % 360) - 180);
            if (Math.hypot(dx, dy) < REMUESTREO_M && giro < REMUESTREO_GRADOS) return false;
            ultimoRemuestreo = { ...aqui, rumbo };
            return true;
        },
        destruir,
    };
    motores.set(map, motor);
    function estado() { return { activo: motor.activo }; }
    const avisar = () => oyentes.forEach((cb) => cb(estado()));

    // ── Coordenadas locales ───────────────────────────────────────────
    const fijarOrigen = (lng, lat) => {
        const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
        origen = { lng, lat, kx, ky: 110_574 };
    };
    const aLocal = (lng, lat) => [(lng - origen.lng) * origen.kx, (lat - origen.lat) * origen.ky];
    function aLngLat(x, y) { return { lng: origen.lng + x / origen.kx, lat: origen.lat + y / origen.ky }; }

    // ── Mundo de colisión ──────────────────────────────────────────────
    const rehacerMundo = () => {
        // Recentrar el origen en el caminante: las coordenadas locales se
        // quedan chicas y exactas.
        const aqui = aLngLat(pos.x, pos.y);
        fijarOrigen(aqui.lng, aqui.lat);
        pos.x = 0; pos.y = 0;
        mundo = crearMundo();
        const R = RADIO_MUNDO_M;

        const arboles = map.getLayer('arboles-3d')?.implementation;
        const puntos = arboles?._ultimosPuntos ?? [];
        for (const p of puntos) {
            const m = medidasTronco(p.especie);
            if (!m) continue;
            const [x, y] = aLocal(p.lng, p.lat);
            if (Math.abs(x) > R || Math.abs(y) > R) continue;
            // El tronco mide lo mismo que el dibujado: pie × radio de copa,
            // sin pasar de la proporción natural (ver aTronco).
            const r = Math.max(0.12, m.pie * Math.min(p.radio, TRONCO_POR_ALTO * p.alto));
            const yCopa = m.fuste * p.alto;
            agregarCirculo(mundo, x, y, r, 0, yCopa);
            agregarCirculo(mundo, x, y, p.radio * 0.8, yCopa, p.alto);
        }

        // Edificios: de la caché que llena `consultarEdificios` en tiempo
        // ocioso (la consulta cuesta 11-50 ms: nunca dentro de un cuadro).
        for (const { anillo, alto } of edificios) {
            const local = anillo.map(([lng, lat]) => aLocal(lng, lat));
            if (local.every(([x, y]) => Math.abs(x) > R + 30 || Math.abs(y) > R + 30)) continue;
            agregarPoligono(mundo, local, alto);
        }

        // Equipo del riego: la huella girada de su caja, en su propio marco
        // (x al este, z al sur, +Z el frente).
        const riego = map.getLayer('riego-3d')?.implementation;
        const caja = new THREE.Box3();
        const inv = new THREE.Matrix4();
        const rel = new THREE.Matrix4();
        for (const o of riego?._piezas3d ?? []) {
            const tipo = o.userData?.props?.tipo;
            if (!PIEZAS_SOLIDAS.has(tipo) || !o.userData.lngLat) continue;
            o.updateMatrixWorld(true);
            inv.copy(o.matrixWorld).invert();
            caja.makeEmpty();
            o.traverse((h) => {
                if (!h.isMesh) return;
                h.geometry.computeBoundingBox();
                caja.union(h.geometry.boundingBox.clone().applyMatrix4(rel.multiplyMatrices(inv, h.matrixWorld)));
            });
            if (caja.isEmpty()) continue;
            const [cx, cy] = aLocal(o.userData.lngLat[0] ?? o.userData.lngLat.lng, o.userData.lngLat[1] ?? o.userData.lngLat.lat);
            const a = o.rotation.y; const c = Math.cos(a); const s = Math.sin(a);
            const esquinas = [[caja.min.x, caja.min.z], [caja.max.x, caja.min.z], [caja.max.x, caja.max.z], [caja.min.x, caja.max.z]]
                .map(([x, z]) => [cx + (x * c + z * s), cy - (-x * s + z * c)]);
            agregarPoligono(mundo, esquinas, caja.max.y);
        }
        firmaMundo = puntos;
        firmaEdificios = edificios;
        // Si el mundo nuevo trae algo encima del caminante, fuera de él.
        resolver(mundo, pos, ALTURA_CUERPO_M, RADIO_PERSONAJE_M);
    };
    const mundoAlDia = () => {
        const puntos = map.getLayer('arboles-3d')?.implementation?._ultimosPuntos ?? [];
        if (puntos !== firmaMundo || edificios !== firmaEdificios || Math.hypot(pos.x, pos.y) > REHACER_MUNDO_M) rehacerMundo();
        const aqui = aLngLat(pos.x, pos.y);
        const lejos = !centroEdificios
            || Math.hypot((aqui.lng - centroEdificios.lng) * origen.kx, (aqui.lat - centroEdificios.lat) * origen.ky) > REHACER_EDIFICIOS_M;
        if (edificiosSucios || lejos) pedirEdificios();
    };

    // `querySourceFeatures` devuelve TODO lo cargado de la fuente (medido: 49
    // mil edificios, 11 ms en caliente y 50 en frío en escritorio; en un
    // teléfono, el triple). Se hace en tiempo ocioso, solo al alejarse
    // REHACER_EDIFICIOS_M o al llegar teselas nuevas, y se guardan solo los
    // de los alrededores.
    function pedirEdificios() {
        if (idleEdificios) return;
        const ocioso = window.requestIdleCallback ?? ((cb) => setTimeout(cb, 50));
        idleEdificios = ocioso(consultarEdificios, { timeout: 1000 });
    }
    function consultarEdificios() {
        idleEdificios = 0;
        if (!motor.activo) return;
        const aqui = aLngLat(pos.x, pos.y);
        const kx = origen.kx; const ky = origen.ky;
        const R = RADIO_EDIFICIOS_M;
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
                if (Math.abs((lng0 - aqui.lng) * kx) > R || Math.abs((lat0 - aqui.lat) * ky) > R) continue;
                const alto = f.alto(r.properties ?? {});
                if (!(alto > 0.8)) continue;
                for (const pol of poligonos) lista.push({ anillo: pol[0], alto });
            }
        }
        edificios = lista;
        centroEdificios = aqui;
        edificiosSucios = false;
    }
    const alLlegarDatos = (e) => {
        if (motor.activo && e.isSourceLoaded && FUENTES_EDIFICIOS.some((f) => f.fuente === e.sourceId)) edificiosSucios = true;
    };

    // ── La cámara ──────────────────────────────────────────────────────
    const zoomParaBrazo = (largo, lat) => {
        const ctcd = map.transform.cameraToCenterDistance;
        return Math.log2((ctcd * 40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * largo));
    };
    const pitchPermitido = (p, largo) => {
        // Mirando hacia arriba la cámara baja del hombro: no bajo el suelo.
        const tope = 90 + (Math.asin(Math.min(1, (PIVOTE_M - ALTURA_CAMARA_MIN_M) / largo)) * 180) / Math.PI;
        return Math.min(Math.max(p, PITCH_MIN), PITCH_MAX, tope);
    };
    const aplicarCamara = () => {
        const ll = aLngLat(pos.x, pos.y);
        propio = true;
        try {
            map.jumpTo({
                center: [ll.lng, ll.lat], elevation: PIVOTE_M, zoom: zoomParaBrazo(brazo, ll.lat),
                bearing: rumbo, pitch: pitchPermitido(pitch, brazo),
            });
        } finally {
            propio = false;
        }
        capa && map.triggerRepaint();
        // Lo que quede entre la cámara y el caminante, desvanecido.
        map.getLayer('arboles-3d')?.implementation?.desvanecerCercanos?.(RADIO_DESVANECIDO_M, { ...ll, alto: PIVOTE_M });
    };

    // ── El bucle: solo mientras algo se mueve ─────────────────────────
    function despertar() {
        if (!motor.activo || bucle) return;
        tAnterior = performance.now();
        bucle = requestAnimationFrame(tic);
    }
    function tic(t) {
        bucle = 0;
        if (!motor.activo) return;
        const dt = Math.min(0.05, Math.max(0, (t - tAnterior) / 1000));
        tAnterior = t;
        mundoAlDia();

        // Entrada → velocidad deseada, en el marco de la cámara.
        let adelante = (teclas.has('adelante') ? 1 : 0) - (teclas.has('atras') ? 1 : 0) + joy.y;
        let lado = (teclas.has('derecha') ? 1 : 0) - (teclas.has('izquierda') ? 1 : 0) + joy.x;
        const mag = Math.hypot(adelante, lado);
        if (mag > 1) { adelante /= mag; lado /= mag; }
        const correr = teclas.has('correr') || Math.hypot(joy.x, joy.y) > 0.92;
        const rapidez = correr ? CORRER_MS : CAMINAR_MS;
        const b = (rumbo * Math.PI) / 180;
        const fx = Math.sin(b); const fy = Math.cos(b);   // adelante: este, norte
        const rx = Math.cos(b); const ry = -Math.sin(b);  // derecha
        const qx = (fx * adelante + rx * lado) * rapidez;
        const qy = (fy * adelante + ry * lado) * rapidez;
        const k = Math.min(1, dt * ACELERACION);
        vel.x += (qx - vel.x) * k;
        vel.y += (qy - vel.y) * k;
        const rapidezReal = Math.hypot(vel.x, vel.y);
        if (rapidezReal > 0.02) {
            mover(mundo, pos, vel.x * dt, vel.y * dt, ALTURA_CUERPO_M, RADIO_PERSONAJE_M);
            // El caminante mira hacia donde camina (giro suave).
            const meta = Math.atan2(vel.x, -vel.y);
            const d = Math.atan2(Math.sin(meta - rumboCaminante), Math.cos(meta - rumboCaminante));
            rumboCaminante += d * Math.min(1, dt * 12);
        } else {
            vel.x = 0; vel.y = 0;
        }

        // Brazo: se acorta de golpe (nunca atraviesa) y vuelve con suavidad.
        const libre = brazoLibre(mundo, pos.x, pos.y, PIVOTE_M, fx, fy,
            (pitchPermitido(pitch, brazoUsuario) * Math.PI) / 180, brazoUsuario);
        brazo = libre < brazo ? libre : brazo + (libre - brazo) * Math.min(1, dt * 4);
        aplicarCamara();
        if (modelo) {
            modelo.userData.paso(dt, rapidezReal);
            modelo.rotation.y = rumboCaminante;
        }

        // Tras parar, 0.4 s más: brazos y piernas bajan en vez de congelarse.
        quieto = rapidezReal > 0.02 ? 0 : quieto + dt;
        const sigue = mag > 0.01 || quieto < 0.4 || Math.abs(libre - brazo) > 0.01 || arrastre;
        if (sigue) bucle = requestAnimationFrame(tic);
    }

    // ── Entrada: teclado ───────────────────────────────────────────────
    const alTecla = (e) => {
        if (!motor.activo || esEditable(e.target)) return;
        if (e.type === 'keydown' && e.code === 'Escape') { salir(); return; }
        const accion = TECLAS[e.code];
        if (!accion) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'keydown') teclas.add(accion); else teclas.delete(accion);
        despertar();
    };
    const alPerderFoco = () => { teclas.clear(); joy.x = 0; joy.y = 0; };

    // ── Entrada: arrastre para mirar, rueda y pellizco para el brazo ────
    // Los eventos del lienzo se cortan en fase de CAPTURA en el contenedor:
    // MapLibre (que los escucha en el contenedor del lienzo) no llega a
    // verlos y no desplaza el mapa. Los controles del mapa no son del lienzo
    // y siguen funcionando. Ni se tocan los `enable()/disable()` de MapLibre,
    // que otros efectos de MapView también gobiernan.
    const deLienzo = (e) => lienzos.contains(e.target);
    const cortar = (e) => {
        if (!motor.activo || !deLienzo(e)) return;
        e.stopPropagation();
        if (e.type === 'wheel') {
            e.preventDefault();
            ajustarBrazo(brazoUsuario * Math.exp(e.deltaY * 0.0015));
        }
        if (e.type === 'contextmenu' || e.type === 'touchmove') e.preventDefault();
    };
    const CORTADOS = ['mousedown', 'touchstart', 'touchmove', 'touchend', 'dblclick', 'wheel', 'contextmenu'];
    const punteros = new Map();
    let movido = 0;
    let pellizco = null;
    const alBajar = (e) => {
        if (!motor.activo || !deLienzo(e)) return;
        if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
        punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
        try { e.target.setPointerCapture?.(e.pointerId); } catch { /* sin captura, sigue */ }
        arrastre = true;
        movido = 0;
        if (punteros.size === 2) {
            const [a, b2] = [...punteros.values()];
            pellizco = { d: Math.hypot(a.x - b2.x, a.y - b2.y), brazo: brazoUsuario };
        }
        despertar();
    };
    const alMoverPuntero = (e) => {
        const p = punteros.get(e.pointerId);
        if (!motor.activo || !p) return;
        const dx = e.clientX - p.x; const dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        movido += Math.abs(dx) + Math.abs(dy);
        if (punteros.size >= 2 && pellizco) {
            const [a, b2] = [...punteros.values()];
            const d = Math.hypot(a.x - b2.x, a.y - b2.y);
            ajustarBrazo(pellizco.brazo * (pellizco.d / Math.max(20, d)));
            return;
        }
        const s = e.pointerType === 'touch' ? SENS_TACTIL : SENS_RATON;
        rumbo = (rumbo + dx * s.giro + 360) % 360;
        pitch = pitchPermitido(pitch - dy * s.inclina, brazoUsuario);
        despertar();
    };
    const alSubir = (e) => {
        if (!punteros.delete(e.pointerId)) return;
        if (punteros.size < 2) pellizco = null;
        if (punteros.size === 0) arrastre = false;
    };
    // Un clic de verdad (sin arrastrar) sigue llegando al mapa: los globos
    // de las piezas y las parcelas funcionan igual a pie.
    const alClic = (e) => {
        if (motor.activo && deLienzo(e) && movido > 6) e.stopPropagation();
    };
    function ajustarBrazo(largo) {
        if (largo > BRAZO_MAX_M) { salir(); return; }
        brazoUsuario = Math.max(BRAZO_MIN_M, largo);
        despertar();
    }

    // ── Entrar y salir ────────────────────────────────────────────────
    function entrar() {
        if (motor.activo) return;
        const cam = map.transform.getCameraLngLat();
        rumbo = map.getBearing();
        pitch = Math.min(84, Math.max(70, map.getPitch()));
        brazoUsuario = BRAZO_M;
        brazo = BRAZO_M;
        // El caminante, delante de donde está la cámara ahora: así la cámara
        // casi no se mueve al entrar.
        fijarOrigen(cam.lng, cam.lat);
        const atras = BRAZO_M * Math.sin((pitch * Math.PI) / 180);
        const b = (rumbo * Math.PI) / 180;
        pos.x = Math.sin(b) * atras; pos.y = Math.cos(b) * atras;
        vel.x = 0; vel.y = 0;
        rumboCaminante = Math.atan2(Math.sin(b), -Math.cos(b));
        previos = { maxZoom: map.getMaxZoom(), maxPitch: map.getMaxPitch() };
        motor.activo = true;
        ultimoRemuestreo = null;
        // Al entrar sí se consulta en el acto: sin eso los primeros pasos no
        // tendrían paredes. Es una vez, con la cámara quieta.
        consultarEdificios();
        rehacerMundo();
        map.setMaxZoom(Math.max(previos.maxZoom, ZOOM_MAX_SUELO));
        map.setMaxPitch(PITCH_MAX);
        map.setCenterClampedToGround(false);
        configurarSuelo(map, { anillos: ANILLOS });
        montarCaminante();
        aplicarCamara();
        avisar();
    }

    function salir({ animar = true } = {}) {
        if (!motor.activo) return;
        motor.activo = false;
        bloqueoAuto = true;
        cancelAnimationFrame(bucle);
        bucle = 0;
        if (idleEdificios) (window.cancelIdleCallback ?? clearTimeout)(idleEdificios);
        idleEdificios = 0;
        edificios = [];
        centroEdificios = null;
        teclas.clear(); punteros.clear(); arrastre = false; joy.x = 0; joy.y = 0;
        configurarSuelo(map, null);
        map.getLayer('arboles-3d')?.implementation?.desvanecerCercanos?.(0);
        desmontarCaminante();
        map.setCenterClampedToGround(true);
        const restaurar = () => {
            if (!previos) return;
            map.setMaxPitch(previos.maxPitch);
            map.setMaxZoom(previos.maxZoom);
            previos = null;
        };
        const ll = aLngLat(pos.x, pos.y);
        if (animar) {
            // De vuelta a una vista de mapa sobre el mismo sitio.
            map.easeTo({ center: [ll.lng, ll.lat], elevation: 0, zoom: Math.min(previos.maxZoom, 18.5), pitch: 60, duration: 550 });
            map.once('moveend', restaurar);
        } else {
            restaurar();
        }
        avisar();
    }

    // Entrada automática: al terminar un gesto con la cámara al ras.
    const alterminar = () => {
        if (propio || motor.activo) return;
        const alturaCamara = map.transform.getCameraAltitude?.() ?? Infinity;
        const p = map.getPitch();
        if (bloqueoAuto) {
            if (p < PITCH_REARMAR || alturaCamara > ALTURA_REARMAR_M) bloqueoAuto = false;
            return;
        }
        if (p >= PITCH_ENTRAR && alturaCamara <= ALTURA_ENTRAR_M) entrar();
    };
    // Otro movió la cámara (buscador, "ubícame", encuadre de una parcela): se
    // le cede sin pelear.
    const alEmpezar = () => {
        if (motor.activo && !propio) salir({ animar: false });
    };

    // ── El caminante en el mapa: su propia capa, solo mientras se camina ─
    function montarCaminante() {
        if (capa || !map.getStyle()) return;
        capa = {
            id: 'caminante-3d',
            type: 'custom',
            renderingMode: '3d',
            onAdd(m, gl) {
                this.renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
                this.renderer.autoClear = false;
                this.scene = new THREE.Scene();
                this.camera = new THREE.Camera();
                this.scene.add(new THREE.AmbientLight(0xffffff, 0.45));
                this.scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x9c8a62, 0.75));
                const sol = new THREE.DirectionalLight(0xffffff, 1.4);
                sol.position.set(0.4, 1, 0.6);
                this.scene.add(sol);
                const poner = (tema) => {
                    if (modelo) this.scene.remove(modelo);
                    modelo = modeloCaminante(tema);
                    modelo.rotation.y = rumboCaminante;
                    this.scene.add(modelo);
                    m.triggerRepaint();
                };
                quitarEstilo = onCambioEstiloVisual(poner);
            },
            render(gl, opciones) {
                const ll = aLngLat(pos.x, pos.y);
                const mc = maplibregl.MercatorCoordinate.fromLngLat([ll.lng, ll.lat], 0);
                const esc = mc.meterInMercatorCoordinateUnits();
                this.camera.projectionMatrix = new THREE.Matrix4()
                    .fromArray(opciones.defaultProjectionData.mainMatrix)
                    .multiply(new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z))
                    .multiply(new THREE.Matrix4().makeScale(esc, -esc, esc))
                    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
                this.renderer.resetState();
                this.renderer.render(this.scene, this.camera);
            },
            onRemove() {
                quitarEstilo?.();
                quitarEstilo = null;
                modelo = null;
                this.renderer?.dispose();
            },
        };
        map.addLayer(capa);
    }
    function desmontarCaminante() {
        if (!capa) return;
        if (map.getLayer(capa.id)) map.removeLayer(capa.id);
        capa = null;
    }

    // ── Conexión ──────────────────────────────────────────────────────
    CORTADOS.forEach((t) => contenedor.addEventListener(t, cortar, { capture: true, passive: false }));
    contenedor.addEventListener('pointerdown', alBajar, true);
    window.addEventListener('pointermove', alMoverPuntero, true);
    window.addEventListener('pointerup', alSubir, true);
    window.addEventListener('pointercancel', alSubir, true);
    contenedor.addEventListener('click', alClic, true);
    window.addEventListener('keydown', alTecla, true);
    window.addEventListener('keyup', alTecla, true);
    window.addEventListener('blur', alPerderFoco);
    map.on('moveend', alterminar);
    map.on('movestart', alEmpezar);
    map.on('sourcedata', alLlegarDatos);

    function destruir() {
        salir({ animar: false });
        CORTADOS.forEach((t) => contenedor.removeEventListener(t, cortar, { capture: true }));
        contenedor.removeEventListener('pointerdown', alBajar, true);
        window.removeEventListener('pointermove', alMoverPuntero, true);
        window.removeEventListener('pointerup', alSubir, true);
        window.removeEventListener('pointercancel', alSubir, true);
        contenedor.removeEventListener('click', alClic, true);
        window.removeEventListener('keydown', alTecla, true);
        window.removeEventListener('keyup', alTecla, true);
        window.removeEventListener('blur', alPerderFoco);
        map.off('moveend', alterminar);
        map.off('movestart', alEmpezar);
        map.off('sourcedata', alLlegarDatos);
        motores.delete(map);
        oyentes.clear();
    }

    return motor;
}
