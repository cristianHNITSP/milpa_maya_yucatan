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
import { lienzoDeSprite, FRACCION_CABEZAL_ASPERSOR } from './spritesRiego';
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
const MIN_PX = { estructura: 40, bomba: 84, controlador: 80, aspersor: 64, gotero: 6 };

/** Los colores del sprite de la estructura (`dibujoArreglo`), para que la
 *  placa 3D sea la misma pieza y no una parecida. */
const COLOR = {
    marco: '#D7DEE1',
    reverso: '#2E3A42',
    pataTrasera: '#5F696D',
    pataDelantera: '#4E585C',
    riel: '#8A9396',
    sombra: '#0B1216',
};

// ── Texturas, una vez y compartidas ──────────────────────────────────────
const texturas = new Map();
function texturaDe(id) {
    if (texturas.has(id)) return texturas.get(id);
    const lienzo = lienzoDeSprite(id);
    if (!lienzo) { texturas.set(id, null); return null; }
    const t = new THREE.CanvasTexture(lienzo);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    const dato = { textura: t, ancho: lienzo.width, alto: lienzo.height };
    texturas.set(id, dato);
    return dato;
}

/** El plano de un dibujo, plantado en el suelo y con su ancho en metros. */
function cartel(id, anchoM, altoM) {
    const dato = texturaDe(id);
    if (!dato) return null;
    const aspecto = dato.ancho / dato.alto;
    const w = Math.max(anchoM, altoM * aspecto);
    const h = w / aspecto;
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h / 2, 0);
    const mat = new THREE.MeshBasicMaterial({
        map: dato.textura, transparent: true, alphaTest: 0.04,
        side: THREE.DoubleSide, toneMapped: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.userData.cartel = true;  // encara a la cámara (ver `ajustarAlZoom`)
    m.userData.anchoM = w;
    return m;
}

const lambert = (color) => new THREE.MeshLambertMaterial({ color });

/**
 * Una fila de `n` módulos sobre su caballete, FIJA en el terreno.
 * `dim` = [ancho de la fila, largo del módulo, alto] en metros;
 * `inclinacion` en grados (la que manda el backend: la latitud, 21°).
 *
 * Origen en el suelo, en el centro de la fila. El FRENTE (borde bajo) mira
 * a +Z local; `riegoCapa3d` la gira para que ese frente apunte hacia el
 * pozo, que es hacia donde el backend tiende los cables.
 */
function estructura(dim, n = 1, inclinacion = 21) {
    const [anchoFila, largo, alto] = dim;
    const g = new THREE.Group();
    const cara = texturaDe(`riego-cara-modulos-${Math.min(4, Math.max(1, n))}`);
    const tilt = THREE.MathUtils.degToRad(inclinacion);
    const grosor = 0.045;

    // La placa: seis materiales, la cara de arriba con los módulos, el
    // reverso oscuro, los cantos con el marco claro.
    const matCara = cara
        ? new THREE.MeshLambertMaterial({ map: cara.textura, toneMapped: false })
        : lambert('#3D6B8F');
    const matReverso = lambert(COLOR.reverso);
    const matCanto = lambert(COLOR.marco);
    const placa = new THREE.Mesh(
        new THREE.BoxGeometry(anchoFila, grosor, largo),
        [matCanto, matCanto, matCara, matReverso, matCanto, matCanto],
    );
    // Altura del CENTRO de la placa: las patas delanteras son cortas y las
    // traseras altas; la placa cuelga entre ellas.
    const alturaFrente = Math.max(0.35, alto * 0.45);
    const subida = largo * Math.sin(tilt);
    const yCentro = alturaFrente + subida / 2;
    placa.position.y = yCentro;
    placa.rotation.x = -tilt;   // borde bajo hacia +Z (el frente)
    g.add(placa);

    // Patas: dos delanteras (cortas, a +Z) y dos traseras (altas, a −Z),
    // más una por cada junta de módulos cuando hay más de dos.
    const fondo = (largo / 2) * Math.cos(tilt);
    const patas = [];
    const xs = [-anchoFila / 2 + 0.08, anchoFila / 2 - 0.08];
    if (n > 2) for (let i = 1; i < n; i += 1) xs.push(-anchoFila / 2 + (i * anchoFila) / n);
    for (const x of xs) {
        const hTras = alturaFrente + subida;
        const tras = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, hTras, 6), lambert(COLOR.pataTrasera));
        tras.position.set(x, hTras / 2, -fondo * 0.92);
        const del = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, alturaFrente, 6), lambert(COLOR.pataDelantera));
        del.position.set(x, alturaFrente / 2, fondo * 0.92);
        patas.push(tras, del);
    }
    g.add(...patas);
    // El riel delantero que une las patas.
    const riel = new THREE.Mesh(new THREE.BoxGeometry(anchoFila, 0.05, 0.05), lambert(COLOR.riel));
    riel.position.set(0, alturaFrente * 0.55, fondo * 0.92);
    g.add(riel);
    // La sombra en el suelo, como la del sprite: sin ella la pieza flota.
    const sombra = new THREE.Mesh(
        new THREE.CircleGeometry(1, 24),
        new THREE.MeshBasicMaterial({ color: COLOR.sombra, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    sombra.rotation.x = -Math.PI / 2;
    sombra.scale.set(anchoFila / 2 + 0.15, fondo + 0.25, 1);
    sombra.position.set(0, 0.03, 0.1);
    g.add(sombra);

    g.userData.fijo = true;
    g.userData.anchoM = anchoFila;
    return g;
}

/**
 * El modelo de una pieza, a escala y con el origen en el suelo.
 * @param {{tipo, dim, n, inclinacion}} pieza  de `equipoPiezas.js`
 */
export function modeloDePieza(pieza) {
    const [largo, , alto] = pieza?.dim ?? [1, 1, 1];
    let m;
    switch (pieza?.tipo) {
        case 'estructura': m = estructura(pieza.dim, pieza.n, pieza.inclinacion); break;
        case 'bomba': m = cartel('riego-bomba', largo, alto); break;
        case 'controlador': m = cartel('riego-controlador', largo, alto); break;
        case 'aspersor': m = cartel('riego-aspersor-alzado-quieto', largo, alto); break;
        default: return null;
    }
    if (m) m.userData.tipo = pieza.tipo;
    // A qué altura del modelo (sin escalar) queda el cabezal: de ahí salen
    // los chorros. El cartel es cuadrado, así que su alto es su ancho.
    if (m && pieza.tipo === 'aspersor') m.userData.altoCabezalM = m.userData.anchoM * FRACCION_CABEZAL_ASPERSOR;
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
const GOTAS_POR_CHORRO = 26;
export const VUELO_S = 1.15;            // lo que tarda una gota en caer
export const GIRO_RAD_S = (Math.PI * 2) / 6;   // una vuelta cada 6 s (exagerado)

const VERT_CHORRO = /* glsl */ `
uniform float uTiempo;
uniform float uPx;
// Lo que sube el cabezal cuando el modelo crece hasta su mínimo en píxeles
// (ver \`ajustarAlZoom\`): sin esto el agua salía del vástago, no de arriba.
uniform float uAlza;
attribute vec3 aCentro;     // x, altura de la cabeza, z
attribute vec4 aDatos;      // radio, altura donde cae, fase del aspersor, s0
attribute float aChorro;    // 0 | 1: los dos chorros opuestos
varying float vAlfa;
void main() {
    float R = aDatos.x;
    float s = fract(uTiempo / ${VUELO_S.toFixed(3)} + aDatos.w);
    // La dirección es la que tenía la cabeza cuando la gota SALIÓ: así el
    // chorro deja una estela curva, como uno de verdad que va girando.
    float salida = uTiempo - s * ${VUELO_S.toFixed(3)};
    float ang = salida * ${GIRO_RAD_S.toFixed(5)} + aDatos.z + aChorro * 3.14159265;
    float H = max(0.9, R * 0.3);
    float y = mix(aCentro.y + uAlza, aDatos.y, s * s) + 4.0 * H * s * (1.0 - s);
    vec3 p = vec3(aCentro.x + cos(ang) * R * s, y, aCentro.z + sin(ang) * R * s);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uPx * (1.15 - 0.45 * s);
    vAlfa = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.82, 1.0, s));
}`;

const FRAG_CHORRO = /* glsl */ `
uniform vec3 uColor;
varying float vAlfa;
void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d);
    if (r2 > 0.25) discard;
    // Centro más claro: una gota, no un confeti plano.
    vec3 c = mix(vec3(1.0), uColor, smoothstep(0.0, 0.2, r2));
    gl_FragColor = vec4(c, vAlfa * 0.95);
}`;

/**
 * Los chorros de todos los aspersores en UNA malla de puntos.
 * @param {Array<{x:number, z:number, yCabeza:number, ySuelo:number, radio:number}>} lista
 */
export function chorros(lista) {
    const validos = lista.filter((a) => a.radio > 0);
    if (!validos.length) return null;
    const n = validos.length * 2 * GOTAS_POR_CHORRO;
    const centro = new Float32Array(n * 3);
    const datos = new Float32Array(n * 4);
    const chorro = new Float32Array(n);
    let i = 0;
    validos.forEach((a, k) => {
        // Cada aspersor arranca en un ángulo distinto: todos a la vez en la
        // misma dirección se leería como un ventilador, no como un campo.
        const fase = (k * 2.399963) % (Math.PI * 2);
        for (let j = 0; j < 2; j++) {
            for (let g = 0; g < GOTAS_POR_CHORRO; g++) {
                centro.set([a.x, a.yCabeza, a.z], i * 3);
                datos.set([a.radio, a.ySuelo, fase, g / GOTAS_POR_CHORRO], i * 4);
                chorro[i] = j;
                i++;
            }
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(centro, 3));
    geo.setAttribute('aCentro', new THREE.BufferAttribute(centro, 3));
    geo.setAttribute('aDatos', new THREE.BufferAttribute(datos, 4));
    geo.setAttribute('aChorro', new THREE.BufferAttribute(chorro, 1));
    const mat = new THREE.ShaderMaterial({
        vertexShader: VERT_CHORRO,
        fragmentShader: FRAG_CHORRO,
        uniforms: {
            uTiempo: { value: 0 },
            uPx: { value: 5 },
            uAlza: { value: 0 },
            uColor: { value: new THREE.Color(RIEGO_MOJADO) },
        },
        transparent: true,
        depthWrite: false,
    });
    const puntos = new THREE.Points(geo, mat);
    puntos.frustumCulled = false;
    puntos.userData.tipo = 'chorro';
    return puntos;
}

/**
 * La franja que el chorro está mojando AHORA: dos sectores opuestos sobre el
 * disco, que giran con los chorros. Es lo que hace que se lea "riega así,
 * dando la vuelta" desde lejos, donde las gotas ya no se distinguen.
 */
export function barridoMojado(radio, fase) {
    const g = new THREE.Group();
    const ancho = 0.5;
    for (const k of [0, 1]) {
        const m = new THREE.Mesh(
            new THREE.CircleGeometry(radio, 24, k * Math.PI - ancho / 2, ancho),
            new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
        );
        m.rotation.x = -Math.PI / 2;
        g.add(m);
    }
    g.userData.tipo = 'barrido';
    g.userData.fase = fase;
    return g;
}

/**
 * El disco que MOJA un aspersor. El radio lo manda el cálculo
 * (`radio_mojado_m` = el `alcance_m` de la ficha del producto), no una
 * constante.
 */
export function discoMojado(radio) {
    const g = new THREE.Group();
    // El relleno, tenue (varios se solapan a propósito), y su BORDE, más
    // marcado: es el borde el que dice "hasta aquí llega el agua". Sin él,
    // con cuatro discos encimados solo se veía una mancha azul sin forma.
    const relleno = new THREE.Mesh(
        new THREE.CircleGeometry(radio, 48),
        new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    const borde = new THREE.Mesh(
        new THREE.RingGeometry(radio * 0.985, radio, 64),
        new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    for (const m of [relleno, borde]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    g.position.y = 0.05;
    g.userData.tipo = 'disco';
    g.userData.radio = radio;
    return g;
}

/**
 * Los GOTEROS de una cinta: puntos a lo largo de ella, como discos
 * diminutos pegados a la manguera. Instanciados: son cientos por parcela.
 *
 * Van en 3D y no como símbolos porque un símbolo de MapLibre se dibuja sin
 * prueba de profundidad y salía ENCIMA de los árboles que lo tapan
 * (reportado con captura). Como geometría, el árbol que está delante lo
 * tapa, como a todo lo demás.
 *
 * @param {Array<[number, number]>} puntosXZ  posiciones locales en metros
 * @param {number} altura                       la de la cinta
 */
export function goteros(puntosXZ, altura) {
    if (!puntosXZ.length) return null;
    // ESFERAS, no discos tumbados: un disco a ras de suelo se escorza con la
    // cámara inclinada y bajo el cultivo no se veía ("las goteras no se
    // ven"). Una esfera tiene el mismo tamaño desde cualquier ángulo, y va
    // en el aguamarina de lo mojado, no en el azul de la cinta.
    const geo = new THREE.SphereGeometry(1, 8, 6);
    const mat = new THREE.MeshBasicMaterial({ color: RIEGO_MOJADO, toneMapped: false });
    const malla = new THREE.InstancedMesh(geo, mat, puntosXZ.length);
    const m = new THREE.Matrix4();
    for (let i = 0; i < puntosXZ.length; i++) {
        const [x, z] = puntosXZ[i];
        m.makeTranslation(x, altura + 0.06, z);
        malla.setMatrixAt(i, m);
    }
    malla.instanceMatrix.needsUpdate = true;
    malla.userData.tipo = 'gotero';
    malla.userData.puntos = puntosXZ;
    malla.userData.altura = altura;
    return malla;
}

/**
 * Lo de cada cuadro: encarar los carteles y aplicar el mínimo en píxeles.
 *
 * @param piezas   las mallas/grupos de la escena
 * @param ojo      posición de la cámara en coordenadas locales
 * @param mPorPx   metros por píxel al zoom actual
 */
export function ajustarAlZoom(piezas, ojo, mPorPx, derecha = null, arriba = null) {
    const m = new THREE.Matrix4();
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
    let anchoArreglo = 0;
    const centro = new THREE.Vector3();
    let filas = 0;
    for (const p of piezas) {
        if (p.userData?.tipo !== 'estructura') continue;
        if (!p.userData.base) p.userData.base = p.position.clone();
        anchoArreglo = Math.max(anchoArreglo, p.userData.anchoM || 0);
        centro.add(p.userData.base);
        filas += 1;
    }
    if (filas) centro.divideScalar(filas);
    // ── Carteles encarando la cámara en los DOS ejes ────────────────────
    //
    // Solo giraban sobre su eje vertical: con la cámara inclinada la bomba
    // y el controlador se veían de canto —más chicos de lo que son y con
    // una inclinación rara—. Reportado: "no siguen a la cámara, solo se
    // mueven en un eje y no en dos". Con los ejes de pantalla (`derecha`,
    // `arriba`, en coordenadas de la escena) el plano queda de frente, con
    // su base clavada en el suelo (el origen del cartel está abajo).
    const base = derecha && arriba ? new THREE.Matrix4() : null;
    const normal = base ? new THREE.Vector3().crossVectors(derecha, arriba).normalize() : null;
    if (base) base.makeBasis(derecha, arriba, normal);
    for (const p of piezas) {
        const tipo = p.userData?.tipo;
        if (p.userData?.cartel) {
            if (base) p.quaternion.setFromRotationMatrix(base);
            else p.rotation.y = Math.atan2(ojo.x - p.position.x, ojo.z - p.position.z);
        }
        if (tipo === 'gotero') {
            // Radio del gotero: 3 cm reales, o lo que hagan falta para que
            // se vea como un punto de MIN_PX píxeles.
            const r = Math.max(0.03, (MIN_PX.gotero * mPorPx) / 2);
            if (p.userData.radio !== r) {
                p.userData.radio = r;
                const pts = p.userData.puntos;
                for (let i = 0; i < pts.length; i++) {
                    m.makeTranslation(pts[i][0], p.userData.altura + 0.06 + r, pts[i][1]);
                    m.scale(new THREE.Vector3(r, r, r));
                    p.setMatrixAt(i, m);
                }
                p.instanceMatrix.needsUpdate = true;
            }
            continue;
        }
        const minPx = MIN_PX[tipo];
        const anchoM = tipo === 'estructura' ? anchoArreglo : p.userData?.anchoM;
        if (!minPx || !anchoM) continue;
        // Crece hasta el mínimo, nunca encoge por debajo de su tamaño real.
        const escala = Math.max(1, (minPx * mPorPx) / anchoM);
        if (p.scale.x !== escala) {
            p.scale.setScalar(escala);
            if (tipo === 'estructura') {
                const b = p.userData.base;
                p.position.set(centro.x + (b.x - centro.x) * escala, b.y, centro.z + (b.z - centro.z) * escala);
            }
        }
    }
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
