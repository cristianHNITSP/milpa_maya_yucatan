// Las piezas del equipo de riego EN EL TERRENO: fijas, a escala y con la
// piel de los sprites de siempre.
//
// ── Qué se probó, y qué pidió cada vuelta ───────────────────────────────
//
//   1. Sprites de MapLibre con `icon-size`: la bomba "inmensa" al acercarse
//      (un exponencial sostenía 21 m), y "se hace grande y luego se acopla"
//      — `icon-size` es de LAYOUT, MapLibre lo evalúa al maquetar la tesela
//      y reescala lo viejo hasta que llega la nueva. Ningún valor lo arregla.
//   2. Cajas y cilindros grises: a escala y con lados, pero "no me gustaron".
//   3. El sprite pegado a un plano que encara a la cámara: a escala y con
//      el dibujo de siempre, pero "los paneles no tienen perspectiva, siguen
//      a la cámara cuando he dicho que deben estar fijos y según donde lo
//      vea el modelo se va cambiando".
//
// Esto es lo cuarto, y junta lo que se aprobó de cada una:
//
//   · La ESTRUCTURA es geometría fija: una placa inclinada con la cara de
//     los módulos DIBUJADA encima (`dibujoCaraModulos`, el mismo azul, las
//     mismas celdas y el mismo reflejo del sprite), su marco claro, un
//     reverso oscuro, patas y riel de acero, y su sombra en el suelo. Desde
//     delante se ve como el sprite; al rodearla se ve el canto, las patas
//     traseras más altas y la espalda — que es lo que pide "según donde lo
//     vea se va cambiando".
//   · BOMBA, CONTROLADOR y ASPERSOR siguen siendo el dibujo sobre un plano.
//     Son piezas de revolución o casi (un brocal, un gabinete sobre poste,
//     un vástago): no tienen "espalda" que enseñar, y de canto un plano fijo
//     desaparece. Encaran a la cámara, pero girando SOLO sobre su eje
//     vertical — plantadas en el suelo, nunca tumbadas.
//
// ── A escala, y continua con el zoom ────────────────────────────────────
//
// Todo mide sus metros (`dim_m` del backend; el módulo, de la ficha del
// catálogo). Y como es geometría, el tamaño en pantalla cambia con CADA
// cuadro de zoom, no cuando MapLibre termina de maquetar — que era el
// "no se ajustan de forma continua" reportado.
//
// Lo único que se añade a la escala real es un MÍNIMO en píxeles: un
// controlador de 45 cm es medio píxel a z17 y ahí no hay plano que valga.
// Por debajo de ese mínimo la pieza crece hasta él — de forma continua,
// cuadro a cuadro, sin sprite plano de relevo. Ver `ajustarAlZoom`.
import * as THREE from 'three';
import { vestir } from '../../estilo3d.js';
import { GAMA } from '../../gama.js';
import { modeloBomba, modeloControlador, modeloEstructura, plantillaAspersor } from './equipoMallas';
import { RIEGO_MOJADO } from '../components/graficas/paleta';

/**
 * Píxeles que como mínimo mide una pieza en pantalla, a cualquier zoom.
 *
 * BOMBA y CONTROLADOR van al tamaño de su sprite de siempre (48 px de
 * lienzo, ~42 dibujados), no a escala: "son componentes que miden
 * centímetros, ahí no importa; si los ponemos a escala literal no se ven".
 * Con este mínimo solo se vuelven a escala real al acercarse tanto que su
 * metro real ya mide más de 42 px (a partir de ~z21.5). La ESTRUCTURA sí
 * se queda a escala en cuanto puede: es la que tiene que cubrir su área.
 */
// El aspersor a 48 como la bomba: su dibujo (`alzadoAspersor`) ocupa solo
// la mitad baja del lienzo —cabeza y vástago—, así que con 22 px la cabeza
// medía 10 y no se distinguía del maíz. Reportado: "los aspersores no salen".
// Bomba y controlador subieron de 64/60 a 84/80: "siguen un poco pequeños"
// (reportado con captura de iPhone, tras el primer aumento).
// El aspersor, de 52 a 64 con su dibujo propio de cabezal (spritesRiego.js::
// cabezaAspersor3d): "exagéralos tantito".
// Bomba y controlador bajaron de 84/80 a 48/36 al pasar de carteles a
// modelos 3D: un cartel plano necesitaba ser grande para leerse; un modelo con
// volumen se reconoce más chico, y a 84 px una bomba de 1 m medía 23 m a z19
// y tapaba el recinto entero.
// Aspersor y gotero, rehechos como modelos (ver `aspersores` y `goteros`):
// el aspersor se mide por su brazo (0.42 m), no por un lienzo con aire
// alrededor: 56 px de brazo son ~64 px de cabezal (a 34 era un alambre). El gotero tiene dos
// mínimos: el botón y la mancha que moja.
// 2026-10-06: bomba 90→72 y controlador 70→56 ("ligeramente más pequeños
// si me alejo; se hacen bastante grandes que chocan entre sí").
// 2026-10-09: bomba 72→84 y controlador 56→66 ("el pozo y el controlador,
// un poco más grandes").
// Gotero 5→3 px y gris pizarra: a 5 px casi negros se leían como «pasitas» (reportado).
const MIN_PX = { estructura: 40, bomba: 84, controlador: 66, aspersor: 56, gotero: 3, mancha: 12 };
// Las filas de paneles y los aspersores también con tope: sin él, a zoom de
// parcela (~2 m/px) un arreglo de 4.6 m crecía hasta ~80 m (×17) y tapaba
// calles y parcelas vecinas — reportado en una parcela de 9 ha como "paneles
// en donde sea". A ×3 se siguen viendo de lejos sin aparentar otro sitio.
// El aspersor ya no va aquí: su tope es el radio que moja (ver `aspersores`).
// 2026-10-06: bomba y controlador ×6→×3 (a ×6, con unos metros entre los
// dos, se encimaban), y los paneles ×3→×1.3: crecen desde el centro del
// arreglo y a ×3 sus filas salían del recuadro de la zona del equipo, que va
// a tamaño real (reportado: "cuando me alejo se alejan de su zona").
// 2026-10-09: paneles ×1.3→×1, a su tamaño REAL siempre (pedido: "iguala
// los paneles tanto en z20 como a lo lejos"; al crecer de lejos cambiaban
// de proporción respecto a su zona y a la parcela).
const ESCALA_MAX = { bomba: 3.5, controlador: 3.5, estructura: 1 };
// …pero con TOPE de exageración para los modelos 3D: el zoom máximo del mapa
// es 22, y ahí una bomba real de 1.2 m medía ~50 px — los detalles del modelo
// (válvula, manómetro, aletas) no se leían. Con 90 px de mínimo sin tope, a
// z19 la bomba mediría 25 m. Mínimo en píxeles Y tope en veces su tamaño real:
// a z22 se ve de ~90 px; a z19, 6× (~6 m, ~20 px); más lejos se encoge con el
// mapa en vez de taparlo.

// ── Texturas, una vez y compartidas ──────────────────────────────────────
const texturas = new Map();

/**
 * El modelo de una pieza, a escala y con el origen en el suelo.
 * @param {{tipo, dim, n, inclinacion}} pieza  de `equipoPiezas.js`
 */
export function modeloDePieza(pieza, tema = 'natural') {
    let m;
    switch (pieza?.tipo) {
        // Modelos 3D de verdad (utils/equipoMallas.js); los carteles planos
        // de la bomba y el controlador eran lo que más delataba el prototipo.
        case 'estructura':
            // La cara de los módulos la pinta equipoMallas.js (celdas propias y reflejo en el sombreador).
            m = modeloEstructura(pieza.dim, pieza.n, pieza.inclinacion, tema);
            break;
        case 'bomba': m = modeloBomba(tema); m.userData.fijo = true; break;
        case 'controlador': m = modeloControlador(tema); m.userData.fijo = true; break;
        // El aspersor no pasa por aquí: van TODOS en un lote instanciado
        // (`aspersores`, abajo).
        default: return null;
    }
    if (m) m.userData.tipo = pieza.tipo;
    return m;
}

// (El vástago 3D se quitó: el dibujo del aspersor ya trae el suyo, y un
// tubo gris de dos metros bajo cada cabeza "no hacía nada" — reportado con
// captura. La cabeza asoma sobre el dosel, que es lo que se ve en el campo.)

// ── El agua de los aspersores, animada en la GPU ─────────────────────────
//
// Pedido: "ponerle animación de cómo riegan, exagéralos tantito". Cada
// aspersor lanza dos chorros opuestos que GIRAN (un aspersor de impacto va
// dando la vuelta) y cuyas gotas vuelan en parábola desde la cabeza hasta el
// borde de lo que moja — su radio es el `radio_mojado_m` del cálculo, así que
// el chorro enseña hasta dónde llega el agua de verdad.
//
// Todo el movimiento se calcula en el shader con un solo uniforme de tiempo:
// ni matrices por gota ni subir datos cada cuadro. Mil gotas cuestan lo mismo
// que una.
const GOTAS_POR_CHORRO = 36; // con la cola corta, unas más para que el arco se lea entero
export const VUELO_S = 1.15;            // lo que tarda una gota en caer
export const GIRO_RAD_S = (Math.PI * 2) / 6;   // una vuelta cada 6 s (exagerado)

// ── Los aspersores, TODOS en un lote instanciado ─────────────────────────
//
// El modelo (equipoMallas.js::plantillaAspersor) tiene tres partes —fija,
// cabeza que gira y brazo que golpea— y cada una un puñado de materiales.
// Suelto eran ~8 llamadas de dibujo por aspersor; una parcela lleva decenas.
// Instanciado, una por (parte, material) para todos: lo mismo con 4 que con
// 400. Cada cuadro se recalculan las matrices de cabeza y brazo (decenas de
// multiplicaciones, nada para la CPU) y solo cuando hay latido.
//
// `lista`: [{ x, z, y (origen: medio metro sobre el dosel), yDosel, fase,
// radio, props, lngLat }].
export function aspersores(lista, tema = 'natural') {
    if (!lista.length) return null;
    const P = plantillaAspersor(tema);
    const n = lista.length;
    const g = new THREE.Group();
    const instanciar = (parte) => parte.children.filter((o) => o.isMesh).map((o) => {
        const im = new THREE.InstancedMesh(o.geometry, o.material, n);
        im.frustumCulled = false;
        g.add(im);
        return im;
    });
    const fijas = instanciar(P.base);
    // Lo que va EN EL SUELO al pie del elevador (el trípode del tema industrial).
    const pies = P.pie ? instanciar(P.pie) : [];
    const cabezas = instanciar(P.cabeza);
    const brazos = instanciar(P.brazo);
    // El elevador: un cilindro de alto 1 con la base en 0, estirado por
    // instancia del dosel a la cabeza.
    const geoTubo = new THREE.CylinderGeometry(1, 1, 1, 12);
    geoTubo.translate(0, 0.5, 0);
    const elevador = new THREE.InstancedMesh(geoTubo, P.elevador.material, n);
    elevador.frustumCulled = false;
    g.add(elevador);

    const T = new THREE.Matrix4();
    const R = new THREE.Matrix4();
    const base = new THREE.Matrix4();
    const cab = new THREE.Matrix4();
    const poner = (mallas, i, m) => { for (const im of mallas) im.setMatrixAt(i, m); };
    const marcar = (mallas) => { for (const im of mallas) im.instanceMatrix.needsUpdate = true; };
    // Ángulo de cabeza y brazo por aspersor (los recuerda para escalar sin
    // esperar al siguiente cuadro de animación).
    const angulos = lista.map((a) => [Math.PI / 2 - (a.fase ?? 0), 0]);
    let escala = 1;
    // Aplastar y estirar por aspersor (al aparecer y al tocarlo, ver riegoCapa3d.js): [xz, y].
    const deformes = lista.map(() => [1, 1]);
    const indice = new Map(lista.map((a, i) => [a, i]));

    const matrizBase = (a, out) => {
        const [dxz, dy] = deformes[indice.get(a)];
        return out.makeTranslation(a.x, a.y, a.z).multiply(T.makeScale(escala * dxz, escala * dy, escala * dxz));
    };
    const giro = new THREE.Matrix4();
    // Sin objetos nuevos: corre en cada cuadro con el agua latiendo.
    const colocarCabezas = () => {
        for (let i = 0; i < n; i++) {
            matrizBase(lista[i], base);
            cab.copy(base).multiply(T.makeTranslation(0, P.altoCabeza, 0)).multiply(R.makeRotationY(angulos[i][0]));
            poner(cabezas, i, cab);
            poner(brazos, i, T.copy(cab).multiply(R.makeTranslation(0, P.pivoteBrazo, 0)).multiply(giro.makeRotationY(angulos[i][1])));
        }
        marcar(cabezas); marcar(brazos);
    };
    const colocarTodo = () => {
        lista.forEach((a, i) => {
            poner(fijas, i, matrizBase(a, base));
            // Con trípode (tema industrial) todo arranca del SUELO: el trípode se apoya en él y el
            // elevador sube entre el cultivo (que lo tapa con la profundidad).
            const y0 = pies.length ? 0 : a.yDosel ?? Math.max(0, a.y - 0.5);
            const [dxz, dy] = deformes[i];
            const alto = Math.max(0.001, (a.y + P.elevador.topeM * escala - y0) * dy);
            const r = P.elevador.radio * escala * dxz;
            elevador.setMatrixAt(i, T.makeTranslation(a.x, y0, a.z).multiply(R.makeScale(r, alto, r)));
            if (pies.length) poner(pies, i, T.makeTranslation(a.x, y0, a.z).multiply(R.makeScale(escala * dxz, escala * dy, escala * dxz)));
        });
        marcar(fijas); marcar(pies);
        elevador.instanceMatrix.needsUpdate = true;
        colocarCabezas();
    };
    colocarTodo();

    g.userData.tipo = 'aspersor';
    g.userData.lote = lista;
    g.userData.anchoM = P.anchoM;
    g.userData.altoM = P.altoM;
    g.userData.altoCabezalM = P.altoCabezalM;
    // Tope de exageración: el brazo no pasa del radio que moja. Así nunca
    // invade al vecino (van a ≥ un radio unos de otros) y de lejos sigue
    // viéndose; el ×3 fijo lo dejaba en un píxel a zoom de parcela.
    const radios = lista.map((a) => a.radio).filter((r) => r > 0).sort((a, b) => a - b);
    const radioTipico = radios.length ? radios[Math.floor(radios.length / 2)] : P.anchoM * 3;
    // …y nunca más de ×10 (decisión del usuario: a ×24 de lejos tapaba la parcela). Más lejos queda
    // su MARCA (`marcasAspersor`).
    g.userData.escalaMax = Math.min(10, Math.max(1, radioTipico / P.anchoM));
    g.userData.escala = () => escala;
    // Deformar el aspersor `i` ([xz, y], 1 = su forma) y volver a colocar todo una vez por cuadro.
    g.userData.deformar = (i, dxz, dy) => { deformes[i][0] = Math.max(1e-3, dxz); deformes[i][1] = Math.max(1e-3, dy); };
    g.userData.recolocar = () => colocarTodo();
    g.userData.escalar = (s) => {
        if (s === escala) return;
        escala = s;
        colocarTodo();
    };
    // La caja de cada aspersor, para el globo (riegoCapa3d.js::piezaEn).
    g.userData.cajaDe = (i, caja) => {
        const a = lista[i];
        const w = (P.anchoM * escala) / 2;
        return caja.set(
            new THREE.Vector3(a.x - w, a.y, a.z - w),
            new THREE.Vector3(a.x + w, a.y + P.altoM * escala, a.z + w),
        );
    };
    // El ángulo es ABSOLUTO, el mismo del shader de los chorros (`fase`,
    // GIRO_RAD_S): la boquilla apunta siempre a donde va el agua. En pausa
    // por lluvia la cabeza se queda donde estaba y el brazo, quieto.
    g.userData.animar = (t, encendido = 1) => {
        if (encendido < 0.05) {
            if (angulos.some((a) => a[1] !== 0)) { angulos.forEach((a) => { a[1] = 0; }); colocarCabezas(); }
            return;
        }
        for (let i = 0; i < n; i++) {
            const fase = lista[i].fase ?? 0;
            angulos[i][0] = Math.PI / 2 - (t * GIRO_RAD_S + fase);
            // El golpecito del brazo, ~2.5 por segundo, desfasado por aspersor.
            const f = (t * 2.5 + fase) % 1;
            angulos[i][1] = f < 0.7 ? Math.sin((f / 0.7) * Math.PI) * 0.45 : 0;
        }
        colocarCabezas();
    };
    return g;
}


// ── El agua: estelas, no bolitas ─────────────────────────────────────────
//
// Eran `THREE.Points` redondos y celestes: «bolitas de disparo de Megaman» (reportado). Ahora cada
// gota es un trazo FINO alargado en la dirección en que vuela (su posición ahora y hace un instante,
// proyectadas a pantalla), semitransparente, con el núcleo claro en la punta y la cola que se
// apaga. Las colas de gotas vecinas se encadenan y el chorro se lee como un arco de agua; cada gota
// cae a una distancia algo distinta y se abre un poco a un lado, y al caer se ensancha y se apaga
// (el rocío donde moja). Ancho en píxeles, largo y trayectoria en metros. Todo en el shader con un
// solo reloj: nada se sube ni se asigna por cuadro.
const VERT_CHORRO = /* glsl */ `
uniform float uTiempo;
uniform float uPx;         // ancho del trazo (px del lienzo)
uniform vec2 uViewport;    // medio lienzo (px)
// Lo que sube el cabezal cuando el modelo crece hasta su mínimo en píxeles
// (ver \`ajustarAlZoom\`): sin esto el agua salía del vástago, no de arriba.
uniform float uAlza;
// 1 = regando; 0 = en pausa (llueve, ver riegoCapa3d.js::fijarLluvia). Al
// bajar, el chorro pierde presion: llega menos lejos y se desvanece.
uniform float uCaudal;
attribute vec3 aCentro;     // x, altura de la cabeza, z
attribute vec4 aDatos;      // radio, altura donde cae, fase del aspersor, s0
attribute vec4 aGota;       // chorro (0|1), punta (0 cola | 1 cabeza), lado (-1|1), azar
varying vec2 vUv;
varying float vAlfa;
varying float vRocio;
vec3 enVuelo(float s, float ang, float R, float abre) {
    float H = max(0.9, R * 0.3);
    float y = mix(aCentro.y + uAlza, aDatos.y, s * s) + 4.0 * H * s * (1.0 - s);
    vec2 dir = vec2(cos(ang), sin(ang));
    vec2 xz = aCentro.xz + dir * R * s + vec2(-dir.y, dir.x) * abre * R * s * s;
    return vec3(xz.x, y, xz.y);
}
void main() {
    float azar = aGota.w;
    float R = aDatos.x * (0.15 + 0.85 * uCaudal) * mix(0.8, 1.0, azar);
    float s = fract(uTiempo / ${VUELO_S.toFixed(3)} + aDatos.w);
    // La dirección es la que tenía la cabeza cuando la gota SALIÓ: el chorro deja una estela curva,
    // como uno de verdad que va girando.
    float salida = uTiempo - s * ${VUELO_S.toFixed(3)};
    float ang = salida * ${GIRO_RAD_S.toFixed(5)} + aDatos.z + aGota.x * 3.14159265;
    float abre = (fract(azar * 7.31) - 0.5) * 0.16;
    vec4 cc = projectionMatrix * modelViewMatrix * vec4(enVuelo(s, ang, R, abre), 1.0);
    // Cola CORTA (era 0.1 a 0.15 del vuelo y las colas se fundían en un hilo): cada gota se lee como
    // gota, en fila a lo largo del arco.
    vec4 ct = projectionMatrix * modelViewMatrix * vec4(enVuelo(max(0.0, s - 0.065 - 0.03 * azar), ang, R, abre), 1.0);
    if (cc.w <= 0.0 || ct.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 d = cc.xy / cc.w * uViewport - ct.xy / ct.w * uViewport;
    float L = length(d);
    vec2 dir = L > 0.001 ? d / L : vec2(0.0, 1.0);
    vRocio = smoothstep(0.7, 1.0, s);
    float ancho = uPx * (1.0 + 2.4 * vRocio);
    vec4 cp = aGota.y > 0.5 ? cc : ct;
    vec2 desvio = (vec2(-dir.y, dir.x) * aGota.z + dir * (aGota.y * 2.0 - 1.0)) * ancho * 0.5 / uViewport;
    gl_Position = vec4(cp.xy + desvio * cp.w, cp.z, cp.w);
    vUv = aGota.yz;
    vAlfa = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.86, 1.0, s)) * smoothstep(0.0, 0.35, uCaudal);
}`;

// Solo color y alfa, en `mediump` en pantallas táctiles (mitad de costo por píxel).
const FRAG_CHORRO = /* glsl */ `${GAMA.tactil ? 'precision mediump float;' : ''}
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlfa;
varying float vRocio;
void main() {
    // Una LÁGRIMA: la cabeza (vUv.x = 1) llena y redonda, la cola se afina y se apaga.
    float ancho = mix(0.3, 1.0, smoothstep(0.0, 0.8, vUv.x));
    float lado = 1.0 - smoothstep(ancho * 0.45, ancho, abs(vUv.y));
    float a = vAlfa * lado * mix(0.12, 1.0, vUv.x * vUv.x) * mix(0.95, 0.35, vRocio);
    if (a < 0.008) discard;
    // El cuerpo en azul vivo y un brillo blanco en la cabeza: agua al sol, limpia.
    vec3 c = mix(uColor, vec3(1.0), 0.1 + 0.75 * (1.0 - abs(vUv.y)) * smoothstep(0.55, 1.0, vUv.x) * (1.0 - vRocio));
    gl_FragColor = vec4(c, a);
}`;

/**
 * Los chorros de todos los aspersores en UNA malla de trazos.
 * @param {Array<{x:number, z:number, yCabeza:number, ySuelo:number, radio:number}>} lista
 */
export function chorros(lista, tema = 'natural') {
    const validos = lista.filter((a) => a.radio > 0);
    if (!validos.length) return null;
    const n = validos.length * 2 * GOTAS_POR_CHORRO;
    const centro = new Float32Array(n * 4 * 3);
    const datos = new Float32Array(n * 4 * 4);
    const gota = new Float32Array(n * 4 * 4);
    const indices = new Uint32Array(n * 6);
    const esquinas = [[0, -1], [0, 1], [1, 1], [1, -1]];
    let i = 0;
    validos.forEach((a, k) => {
        // Cada aspersor arranca en un ángulo distinto: todos a la vez en la
        // misma dirección se leería como un ventilador, no como un campo.
        const fase = (k * 2.399963) % (Math.PI * 2);
        for (let j = 0; j < 2; j++) {
            for (let g = 0; g < GOTAS_POR_CHORRO; g++) {
                // Azar fijo por gota (se rehace igual en cada recarga).
                const azar = ((i * 0.618034) + k * 0.31) % 1;
                for (let e = 0; e < 4; e++) {
                    const v = i * 4 + e;
                    centro.set([a.x, a.yCabeza, a.z], v * 3);
                    datos.set([a.radio, a.ySuelo, fase, g / GOTAS_POR_CHORRO], v * 4);
                    gota.set([j, esquinas[e][0], esquinas[e][1], azar], v * 4);
                }
                const b = i * 4;
                indices.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
                i++;
            }
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(centro, 3));
    geo.setAttribute('aCentro', new THREE.BufferAttribute(centro, 3));
    geo.setAttribute('aDatos', new THREE.BufferAttribute(datos, 4));
    geo.setAttribute('aGota', new THREE.BufferAttribute(gota, 4));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    const mat = new THREE.ShaderMaterial({
        vertexShader: VERT_CHORRO,
        fragmentShader: FRAG_CHORRO,
        uniforms: {
            uTiempo: { value: 0 },
            uPx: { value: 2 },
            uViewport: { value: new THREE.Vector2(1, 1) },
            uAlza: { value: 0 },
            uCaudal: { value: 1 },
            uColor: { value: new THREE.Color(tema === 'endfield' ? AGUA_CHORRO_IND : AGUA_CHORRO) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const malla = new THREE.Mesh(geo, mat);
    malla.frustumCulled = false;
    malla.userData.tipo = 'chorro';
    return malla;
}
// SIMDES (client): azul vivo con brillo blanco en la cabeza de cada gota (pedido: «agua con un azul
// vivo y transparencia limpia»). Lo que la hacía leer como disparo era el trazo largo y parejo, no el
// color: ahora cada gota es una lágrima corta. Industrial: el cian de su tubería.
const AGUA_CHORRO = '#8ED4FF';
const AGUA_CHORRO_IND = '#5CC8FF';

// ── La marca del aspersor, de lejos ──────────────────────────────────────
//
// Con el tope ×10 el modelo deja de crecer y de lejos mide pocos píxeles: «solo queda la zona de
// riego y sus círculos, sin aspersor» (reportado). Donde el modelo ya no se lee, un punto de
// tamaño FIJO en pantalla (aro claro con el centro azul del agua), sobre la cabeza y con prueba de
// profundidad. Aparece mientras el modelo se achica (`uVer`, riegoCapa3d.js).
const VERT_MARCA = /* glsl */ `
uniform float uPx;
uniform float uAlza;
void main() {
    vec3 p = position;
    p.y += uAlza;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uPx;
}`;
const FRAG_MARCA = /* glsl */ `${GAMA.tactil ? 'precision mediump float;' : ''}
uniform vec3 uColor;
uniform float uVer;
void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    vec3 c = mix(uColor, vec3(1.0), smoothstep(0.42, 0.58, r));
    gl_FragColor = vec4(c, uVer * (1.0 - smoothstep(0.82, 1.0, r)));
}`;

/** Un punto por aspersor en su cabeza (`lista`: { x, z, yCabeza }). */
export function marcasAspersor(lista) {
    if (!lista.length) return null;
    const pos = new Float32Array(lista.length * 3);
    lista.forEach((a, i) => pos.set([a.x, a.yCabeza, a.z], i * 3));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.ShaderMaterial({
        vertexShader: VERT_MARCA,
        fragmentShader: FRAG_MARCA,
        uniforms: { uPx: { value: 9 }, uAlza: { value: 0 }, uVer: { value: 0 }, uColor: { value: new THREE.Color('#2F86C4') } },
        transparent: true,
        depthWrite: false,
    });
    const puntos = new THREE.Points(geo, mat);
    puntos.frustumCulled = false;
    puntos.renderOrder = 60;
    puntos.userData.tipo = 'marca';
    return puntos;
}

// ── Lo que moja cada aspersor, INSTANCIADO ──────────────────────────────
//
// Eran cuatro mallas por aspersor (relleno y borde del disco, y los dos
// sectores del barrido), cada una con su geometría y su material: con 225
// aspersores, 900 llamadas de dibujo y 900 materiales que three.js revisaba
// en cada cuadro (`getParameters`/`getProgram`, 13 % del perfil; apagar el
// riego 3D bajaba el cuadro de 391 a 255 ms, medido). Un iPhone X se
// atragantaba con parcelas grandes (reportado). Ahora son TRES mallas para
// toda la parcela: geometría unitaria escalada a cada radio.

const ANCHO_BARRIDO = 0.5;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _e = new THREE.Vector3();
const _ejeY = new THREE.Vector3(0, 1, 0);

function instancias(geo, material, lista, tipo) {
    const malla = new THREE.InstancedMesh(geo, material, lista.length);
    lista.forEach((a, i) => {
        _p.set(a.x, a.y, a.z);
        _e.set(a.radio, 1, a.radio);
        malla.setMatrixAt(i, _m.compose(_p, _q.identity(), _e));
    });
    malla.instanceMatrix.needsUpdate = true;
    malla.frustumCulled = false;
    malla.userData.tipo = tipo;
    return malla;
}

/**
 * Los discos que MOJAN los aspersores (`lista`: { x, y, z, radio } con el
 * radio del cálculo, `radio_mojado_m`). El relleno, tenue (varios se solapan
 * a propósito), y su BORDE, más marcado: es el borde el que dice "hasta aquí
 * llega el agua".
 */
export function discosMojados(lista) {
    if (!lista.length) return null;
    const material = (opacity) => new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const g = new THREE.Group();
    g.add(instancias(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), material(0.09), lista, 'disco'));
    g.add(instancias(new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2), material(0.36), lista, 'disco'));
    g.userData.tipo = 'disco';
    g.traverse((o) => { o.renderOrder = -1; o.frustumCulled = false; });
    return g;
}

/**
 * La franja que el chorro está mojando AHORA en cada aspersor: dos sectores
 * opuestos que giran con los chorros (`girarBarridos`). Es lo que hace que se
 * lea "riega así, dando la vuelta" desde lejos. `lista`: { x, y, z, radio,
 * fase }.
 */
export function barridosMojados(lista) {
    if (!lista.length) return null;
    const sector = (k) => new THREE.CircleGeometry(1, 24, k * Math.PI - ANCHO_BARRIDO / 2, ANCHO_BARRIDO).toNonIndexed();
    const a = sector(0);
    const b = sector(1);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const malla = instancias(geo, material, lista, 'barrido');
    malla.renderOrder = -1;
    malla.userData.lista = lista;
    malla.userData.opacidad = 0.22;
    return malla;
}

/** Gira todos los barridos al ángulo de su chorro: `angulo(fase)` en rad. */
export function girarBarridos(malla, angulo) {
    const lista = malla.userData.lista;
    for (let i = 0; i < lista.length; i++) {
        const a = lista[i];
        _p.set(a.x, a.y, a.z);
        _e.set(a.radio, 1, a.radio);
        _q.setFromAxisAngle(_ejeY, angulo(a.fase));
        malla.setMatrixAt(i, _m.compose(_p, _q, _e));
    }
    malla.instanceMatrix.needsUpdate = true;
}

// ── Los goteros ──────────────────────────────────────────────────────────
//
// Eran esferas aguamarina: puntos sin forma. Ahora, como en el campo:
//
//   · el GOTERO, un botón oscuro sobre la cinta;
//   · el BULBO HÚMEDO, la mancha que moja en la tierra, que respira y lanza
//     una onda cuando cae la gota;
//   · la GOTA, que se forma y cae, cada gotero con su fase.
//
// Tres mallas para todos los goteros de la parcela (cientos): instanciadas, y
// todo el movimiento en el shader con un solo uniforme de tiempo.
//
// Van en 3D y no como símbolos porque un símbolo de MapLibre se dibuja sin
// prueba de profundidad y salía ENCIMA de los árboles que lo tapan.
const CICLO_GOTA_S = 1.6;

const VERT_MANCHA = /* glsl */ `
attribute float aFase;
uniform float uTiempo;
uniform float uCaudal;
uniform float uR;         // radio de la mancha (m), del zoom: las matrices no se tocan
varying vec2 vUv;
varying float vCiclo;
void main() {
    vUv = uv;
    vCiclo = fract(uTiempo / ${CICLO_GOTA_S.toFixed(2)} + aFase);
    // Respira un poco al recibir la gota; en pausa (lluvia) se queda quieta.
    float crece = 1.0 - 0.12 * uCaudal * (1.0 - smoothstep(0.0, 0.35, vCiclo));
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * vec3(crece * uR, 1.0, crece * uR), 1.0);
}`;
const FRAG_MANCHA = /* glsl */ `
uniform vec3 uColor;
uniform float uCaudal;
varying vec2 vUv;
varying float vCiclo;
void main() {
    float d = length(vUv - 0.5) * 2.0;
    if (d > 1.0) discard;
    // Tierra mojada: más oscura al centro, borde difuso. Oscura y no cian: en fila las manchas se
    // juntaban en franjas celestes brillantes y la cinta entera se leía como una placa azul.
    float mancha = (1.0 - smoothstep(0.3, 1.0, d)) * 0.42;
    // La onda que sale cuando cae la gota, clara.
    float onda = (1.0 - smoothstep(0.0, 0.09, abs(d - vCiclo))) * (1.0 - vCiclo) * 0.45 * uCaudal;
    gl_FragColor = vec4(mix(uColor, vec3(0.86, 0.95, 1.0), onda / (mancha + onda + 0.001)), mancha + onda);
}`;

const VERT_GOTA = /* glsl */ `
attribute float aFase;
uniform float uTiempo;
uniform float uCaudal;
uniform float uPx;
uniform float uCaida;
varying float vAlfa;
void main() {
    float c = fract(uTiempo / ${CICLO_GOTA_S.toFixed(2)} + aFase);
    // 0..0.75 se forma colgando del gotero; 0.75..1 cae.
    float cae = smoothstep(0.75, 1.0, c);
    vec3 p = position;
    p.y += uCaida * (1.0 - cae * cae);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uPx * mix(0.55, 1.0, smoothstep(0.0, 0.7, c));
    vAlfa = smoothstep(0.0, 0.15, c) * uCaudal;
}`;
// Una LÁGRIMA (punta arriba), no una bolita: así se lee que cae.
const FRAG_GOTA = /* glsl */ `${GAMA.tactil ? 'precision mediump float;' : ''}
uniform vec3 uColor;
varying float vAlfa;
void main() {
    vec2 q = gl_PointCoord - vec2(0.5, 0.64);
    float h = clamp(-q.y / 0.56, 0.0, 1.0);          // 0 en el centro del bulbo, 1 en la punta
    float borde = q.y < 0.0 ? abs(q.x) - 0.3 * (1.0 - h) : length(q) - 0.3;
    if (borde > 0.0) discard;
    vec3 c = mix(vec3(1.0), uColor, smoothstep(0.0, 0.2, length(q - vec2(-0.08, -0.04))));
    gl_FragColor = vec4(c, vAlfa * 0.9);
}`;

/**
 * @param {Array<[number, number]>} puntosXZ  posiciones locales en metros
 * @param {{altura:number, radio:number, minPx:number}} cinta  el tubo de la cinta (tubosRiego.js::TUBOS.cinta):
 *   el gotero va MONTADO en él, a su altura y algo más grueso que él
 * @param {number} separacionM                  entre goteros (tope de tamaño)
 * @param {number[]} angulos                    giro (rad, eje Y) de la cinta en cada gotero
 */
export function goteros(puntosXZ0, cinta, separacionM = 0.3, tema = 'natural', angulos0 = null) {
    if (!puntosXZ0.length) return null;
    // ── Orden por NIVELES (LOD sin tocar matrices) ──
    // El diezmado en pantalla dibuja uno de cada k = 2^L. Ordenados por cuántos ceros tiene su índice
    // al final (los de i % 64 == 0 primero, luego los de i % 32 …), los de un nivel quedan juntos AL
    // PRINCIPIO y basta con `count`: las matrices se escriben UNA vez y el tamaño va en uniformes.
    // Antes, cada peldaño de zoom reescribía y subía las de todos (~400 KB por cuadro con 8 000).
    const NIVELES = 10;
    const nivel = (i) => { if (i === 0) return NIVELES; let l = 0; while (l < NIVELES && !(i & (1 << l))) l++; return l; };
    const orden = puntosXZ0.map((_, i) => i).sort((a, b) => nivel(b) - nivel(a) || a - b);
    const puntosXZ = orden.map((i) => puntosXZ0[i]);
    const angulos = angulos0 ? orden.map((i) => angulos0[i]) : null;
    const cuantos = Array.from({ length: NIVELES + 1 }, (_, L) => orden.filter((i) => nivel(i) >= L).length);
    const n = puntosXZ.length;
    const fases = new Float32Array(n);
    // Fase fija por gotero (no aleatoria: se rehace igual en cada recarga).
    for (let i = 0; i < n; i++) fases[i] = (orden[i] * 0.618034) % 1;

    const geoMancha = new THREE.CircleGeometry(1, 14);
    geoMancha.rotateX(-Math.PI / 2);
    geoMancha.setAttribute('aFase', new THREE.InstancedBufferAttribute(fases, 1));
    const matMancha = new THREE.ShaderMaterial({
        vertexShader: VERT_MANCHA, fragmentShader: FRAG_MANCHA,
        uniforms: { uTiempo: { value: 0 }, uCaudal: { value: 1 }, uR: { value: 0.15 }, uColor: { value: new THREE.Color('#3F6F86') } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const manchas = new THREE.InstancedMesh(geoMancha, matMancha, n);
    manchas.renderOrder = -1;

    // El gotero: una CUENTA alargada a lo largo de la cinta (el emisor en línea abulta la cinta), más
    // clara que ella para que se lea el ritmo sobre el azul. Era un disco oscuro flotando sobre la
    // cinta (iba a la altura de la cinta plana de antes, 8 cm): de lejos, «pasitas».
    // Industrial: amarillo, como los acentos del tema. Un solo material: una llamada de dibujo.
    // Su tamaño y su altura (el eje de la cinta, que engorda con su mínimo en px) van en uniformes.
    const geoBoton = new THREE.SphereGeometry(1, 6, 3); // de pocos px: 6 lados bastan
    // Natural: aguamarina clara sobre la cinta azul profundo (se lee el ritmo de gotas de cerca).
    const matBoton = new THREE.MeshLambertMaterial({ color: tema === 'endfield' ? '#E8D52A' : '#3FC6F5', emissive: tema === 'endfield' ? '#000000' : '#0B4F72' });
    const uBoton = { value: new THREE.Vector4(0.02, 0.05, 0, 0) }; // radio, altura del eje
    matBoton.onBeforeCompile = (sh) => {
        sh.uniforms.uBoton = uBoton;
        sh.vertexShader = `uniform vec4 uBoton;\n${sh.vertexShader}`.replace('#include <begin_vertex>',
            '#include <begin_vertex>\n\ttransformed = transformed * vec3(1.9, 1.0, 1.0) * uBoton.x + vec3(0.0, uBoton.y, 0.0);');
    };
    matBoton.customProgramCacheKey = () => 'gotero-boton';
    vestir(matBoton, { clave: 'gotero' }); // el borde de luz común (mapa/estilo3d.js)
    const botones = new THREE.InstancedMesh(geoBoton, matBoton, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
        const [x, z] = puntosXZ[i];
        manchas.setMatrixAt(i, m.makeTranslation(x, 0.02, z));
        botones.setMatrixAt(i, m.makeRotationY(angulos?.[i] ?? 0).setPosition(x, 0, z));
    }

    const pos = new Float32Array(n * 3);
    const altura = cinta.altura;
    puntosXZ.forEach(([x, z], i) => pos.set([x, altura + cinta.radio * 2, z], i * 3));
    const geoGota = new THREE.BufferGeometry();
    geoGota.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geoGota.setAttribute('aFase', new THREE.BufferAttribute(fases, 1));
    const matGota = new THREE.ShaderMaterial({
        vertexShader: VERT_GOTA, fragmentShader: FRAG_GOTA,
        uniforms: {
            uTiempo: { value: 0 }, uCaudal: { value: 1 }, uPx: { value: 4 },
            uCaida: { value: 0.05 }, uColor: { value: new THREE.Color(tema === 'endfield' ? '#5CC8FF' : '#2FA8F0') },
        },
        transparent: true, depthWrite: false,
    });
    const gotas = new THREE.Points(geoGota, matGota);

    const g = new THREE.Group();
    for (const o of [manchas, botones, gotas]) { o.frustumCulled = false; g.add(o); }
    g.userData.tipo = 'gotero';
    g.userData.cuantos = cuantos;
    g.userData.cinta = cinta;
    g.userData.separacionM = separacionM;
    g.userData.partes = { manchas, botones, gotas, uBoton };
    g.userData.animar = (t, encendido = 1) => {
        for (const mt of [matMancha, matGota]) {
            mt.uniforms.uTiempo.value = t;
            mt.uniforms.uCaudal.value = encendido;
        }
    };
    return g;
}

/**
 * Lo de cada cuadro: encarar los carteles y aplicar el mínimo en píxeles.
 *
 * @param piezas   las mallas/grupos de la escena
 * @param ojo      posición de la cámara en coordenadas locales
 * @param mPorPx   metros por píxel al zoom actual
 */
// Reusados en cada cuadro (sin basura para el recolector con el agua latiendo a 30 cps).
const _mAjuste = new THREE.Matrix4();
const _baseCartel = new THREE.Matrix4();
const _normalCartel = new THREE.Vector3();
// Los grupos de filas de paneles no cambian entre cuadros: se arman una vez por lista de piezas.
const _gruposEst = new WeakMap();
export function ajustarAlZoom(piezas, ojo, mPorPxReal, derecha = null, arriba = null, razon = 1) {
    const m = _mAjuste;
    // Los tamaños en píxeles se recalculan por PELDAÑOS de 1/16 de nivel de zoom (~4 %), no con cada
    // cuadro: los metros por píxel cambian con la latitud del centro, así que al arrastrar el mapa se
    // reescribían y SUBÍAN a la GPU las matrices de todos los goteros y aspersores en cada cuadro
    // (~120 KB por cuadro con dos parcelas, medido; con ocho, varias veces eso). Un 4 % no se nota.
    const mPorPx = 2 ** (Math.round(Math.log2(mPorPxReal) * 16) / 16);
    // ── Las filas del arreglo, con UNA sola escala ──────────────────────
    //
    // Cada `estructura` crecía hasta su mínimo POR SEPARADO: una fila de un
    // módulo (1.1 m) crecía el doble que una de cuatro (4.6 m), así que en
    // el mismo arreglo unas se veían bien y otra desbordada, y la diferencia
    // cambiaba con el zoom. Reportado con captura. Ahora todas usan la
    // escala que necesita la MÁS ANCHA: el arreglo crece entero y en
    // proporción, como una sola pieza.
    //
    // Y crecen alrededor del CENTRO del arreglo, no cada una del suyo: si
    // no, dos filas a unos metros se encimaban al alejar. La posición real
    // de cada fila se guarda la primera vez (`userData.base`).
    //
    // POR ARREGLO, no de todos: con dos zonas el centro de TODAS las filas
    // caía entre los dos arreglos, y al alejar cada uno se empujaba lejos de
    // su recuadro (reportado con captura: un panel suelto a decenas de
    // metros). Las filas a menos de `JUNTAS_M` de otra son el mismo arreglo.
    const JUNTAS_M = 25;
    let est = _gruposEst.get(piezas);
    if (!est || est.n !== piezas.length) {
        let anchoArreglo = 0;
        const filasEst = [];
        for (const p of piezas) {
            if (p.userData?.tipo !== 'estructura') continue;
            if (!p.userData.base) p.userData.base = p.position.clone();
            anchoArreglo = Math.max(anchoArreglo, p.userData.anchoM || 0);
            filasEst.push(p);
        }
        const grupoDe = new Map();
        const grupos = [];
        for (const p of filasEst) {
            let g = grupos.find((gr) => gr.some((q) => q.userData.base.distanceTo(p.userData.base) < JUNTAS_M));
            if (!g) { g = []; grupos.push(g); }
            g.push(p);
        }
        for (const g of grupos) {
            const c = new THREE.Vector3();
            for (const p of g) c.add(p.userData.base);
            c.divideScalar(g.length);
            for (const p of g) grupoDe.set(p, c);
        }
        est = { n: piezas.length, anchoArreglo, grupoDe };
        _gruposEst.set(piezas, est);
    }
    const { anchoArreglo, grupoDe } = est;
    // ── Carteles encarando la cámara en los DOS ejes ────────────────────
    //
    // Solo giraban sobre su eje vertical: con la cámara inclinada la bomba
    // y el controlador se veían de canto —más chicos de lo que son y con
    // una inclinación rara—. Reportado: "no siguen a la cámara, solo se
    // mueven en un eje y no en dos". Con los ejes de pantalla (`derecha`,
    // `arriba`, en coordenadas de la escena) el plano queda de frente, con
    // su base clavada en el suelo (el origen del cartel está abajo).
    const base = derecha && arriba ? _baseCartel : null;
    const normal = base ? _normalCartel.crossVectors(derecha, arriba).normalize() : null;
    if (base) base.makeBasis(derecha, arriba, normal);
    for (const p of piezas) {
        const tipo = p.userData?.tipo;
        if (p.userData?.cartel) {
            if (base) p.quaternion.setFromRotationMatrix(base);
            else p.rotation.y = Math.atan2(ojo.x - p.position.x, ojo.z - p.position.z);
        }
        if (tipo === 'gotero') {
            ajustarGoteros(p, mPorPx, m, razon);
            continue;
        }
        if (tipo === 'aspersor' && p.userData.lote) {
            const s = Math.min(p.userData.escalaMax, Math.max(1, (MIN_PX.aspersor * mPorPx) / p.userData.anchoM));
            p.userData.escalar(s);
            continue;
        }
        const minPx = MIN_PX[tipo];
        const anchoM = tipo === 'estructura' ? anchoArreglo : p.userData?.anchoM;
        if (!minPx || !anchoM) continue;
        // Crece hasta el mínimo, nunca encoge por debajo de su tamaño real.
        const escala = Math.min(ESCALA_MAX[tipo] ?? Infinity, Math.max(1, (minPx * mPorPx) / anchoM));
        if (p.scale.x !== escala) {
            p.scale.setScalar(escala);
            if (tipo === 'estructura') {
                const b = p.userData.base;
                const centro = grupoDe.get(p) ?? b;
                p.position.set(centro.x + (b.x - centro.x) * escala, b.y, centro.z + (b.z - centro.z) * escala);
            }
        }
    }
}

// Tamaños de los goteros con el zoom: lo REAL (botón de 1.2 cm, mancha de
// 15 cm), o lo que haga falta para verse — pero nunca más de lo que da la
// separación: de lejos las manchas se tocan y se lee la franja que moja a lo
// largo de la cinta, en vez de bolas encimadas.
function ajustarGoteros(p, mPorPx, m, razon = 1) {
    const sep = p.userData.separacionM || 0.3;
    // ── Diezmado en pantalla (LOD de elementos repetidos) ──
    // A zoom de parcela los goteros quedan a menos de un píxel unos de otros y no se veía ninguno
    // (reportado: «que los goteros se vean»). Se dibuja UNO de cada k = 2^L (ver el orden por niveles
    // en `goteros`), de modo que queden a ≥ ~10 px: se lee el ritmo sobre la cinta. De cerca, todos.
    const cuantos = p.userData.cuantos;
    const L = Math.min(cuantos.length - 1, Math.max(0, Math.ceil(Math.log2((10 * mPorPx) / sep))));
    const sepVista = sep * 2 ** L;
    // La cinta en el centro de la vista (su mínimo en píxeles, tubosRiego.js): el gotero va sobre su
    // eje y un 70 % más grueso que ella, así se lee como parte de la cinta a cualquier zoom.
    const cinta = p.userData.cinta;
    const rCinta = Math.max(cinta.radio, (cinta.minPx * mPorPx) / 2);
    // Más gordito que antes (×2.2 la cinta, 1.7 cm de radio): de cerca se lee la cuenta azul de cada gotero.
    const rBoton = Math.min(sepVista * 0.3, Math.max(0.017, rCinta * 2.2, (MIN_PX.gotero * mPorPx) / 2));
    // La mancha húmeda con su tope de la separación REAL (no la diezmada): con la diezmada crecía con
    // la distancia y de lejos las manchas se fundían en una losa azul (reportado).
    const rMancha = Math.min(sep * 0.55, Math.max(0.15, (MIN_PX.mancha * mPorPx) / 2));
    const { manchas, botones, gotas, uBoton } = p.userData.partes;
    uBoton.value.set(rBoton, cinta.altura + rCinta, 0, 0);
    manchas.material.uniforms.uR.value = rMancha;
    // La gota, de 7 px CSS (en el lienzo, por la razón del MAPA, que no es la de la pantalla: con
    // `devicePixelRatio` salía del doble) y cayendo desde un poco sobre el botón; de lejos no se
    // distingue y no se pinta.
    gotas.material.uniforms.uPx.value = 7 * razon; // 7 px: la gota azul se reconoce de cerca
    gotas.material.uniforms.uCaida.value = rBoton * 3 + rCinta + 0.02;
    gotas.visible = mPorPx < 0.12;
    // Solo los de este nivel (están al principio): nada se reescribe ni se sube.
    const n = cuantos[L];
    manchas.count = n;
    botones.count = n;
    gotas.geometry.setDrawRange(0, n);
}

/** Suelta la geometría y materiales de una pieza. Las texturas compartidas
 *  no: viven lo que viva la página (ver `soltarTexturasEquipo`). */
export function soltarModelo(obj) {
    obj?.traverse?.((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) if (mt && !mt.map) mt.dispose?.();
    });
}

export function soltarTexturasEquipo() {
    for (const d of texturas.values()) d?.textura?.dispose?.();
    texturas.clear();
}
