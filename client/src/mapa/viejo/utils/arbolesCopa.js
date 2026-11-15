// Geometría de copa de árbol de hoja ancha (selva yucateca).
//
// ── Por qué se rehízo (sustituye a arbolesBrocoli.js) ───────────────────────
//
// La versión anterior era UNA esfera con ruido multi-octava: un bulto
// irregular. De lejos pasaba, pero de cerca se leía como un brócoli o una
// piedra, no como un árbol. El problema no era el ruido, era la TOPOLOGÍA:
// un árbol de hoja ancha no es una bola rugosa, es un conjunto de MASAS DE
// FOLLAJE apiladas y solapadas, con huecos entre ellas por donde se ve el
// cielo y las ramas.
//
// Aquí la copa se compone de varios LÓBULOS elipsoidales solapados, cada uno
// con su propio ruido. Eso da tres cosas que la esfera no podía dar:
//
//   · SILUETA recortada, con entrantes reales entre masas — no un contorno
//     circular con bultitos.
//   · CAPAS: los lóbulos de arriba reciben más luz que los de abajo, así que
//     la copa se lee en profundidad aunque la ilumines plana.
//   · PROPORCIÓN de hoja ancha: más ancha que alta, con la masa concentrada
//     en la mitad superior y el tronco asomando por debajo.
//
// ── Presupuesto ────────────────────────────────────────────────────────────
//
// Mismo coste que antes a propósito: 4 lóbulos × icosaedro de subdivisión 1
// (80 caras) = 320 caras por copa, exactamente lo que costaba la esfera de
// subdivisión 3. El detalle ahora se gasta en la SILUETA, que es lo que el
// ojo usa para reconocer un árbol, en vez de en rugosidad de superficie que
// a tamaño de pantalla no se aprecia.
//
// Se conservan del diseño anterior las dos decisiones que sí funcionaban y
// están justificadas en su sitio:
//   · flat shading (caras planas con arista visible),
//   · oclusión ambiental HORNEADA en el color por vértice — sin ella la copa
//     se ve como una mancha plana por mucho relieve que tenga.
import * as THREE from 'three';

// Hash determinístico 3D → 0..1. Mismo truco trigonométrico que usa
// utils/doselSuperficie.js para el terreno; sin librerías.
function hash3(x, y, z, semilla) {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + semilla * 39.3) * 43758.5453;
    return s - Math.floor(s);
}

// Ruido de valor 3D con interpolación suave. Devuelve 0..1.
function ruido3(x, y, z, semilla) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const tx = x - xi, ty = y - yi, tz = z - zi;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), sz = tz * tz * (3 - 2 * tz);
    const lerp = (a, b, t) => a + (b - a) * t;
    const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, semilla);
    const x00 = lerp(c(0, 0, 0), c(1, 0, 0), sx);
    const x10 = lerp(c(0, 1, 0), c(1, 1, 0), sx);
    const x01 = lerp(c(0, 0, 1), c(1, 0, 1), sx);
    const x11 = lerp(c(0, 1, 1), c(1, 1, 1), sx);
    return lerp(lerp(x00, x10, sy), lerp(x01, x11, sy), sz);
}

// Subdivisión POR LÓBULO. 1 = 80 caras. No subir sin bajar el número de
// lóbulos: el presupuesto es lóbulos × caras (ver cabecera).
//
// OJO con la escala del ruido: los vértices de un icosaedro subdividido 1 vez
// están a ~0.55 rad, así que por encima de ~5.7 se pasa el límite de Nyquist
// de la malla y en vez de grano fino sale moteado sucio. Por eso las octavas
// de abajo son más bajas que las de la versión de subdivisión 3.
const SUB_LOBULO = 1;
const OCTAVAS = [
    { escala: 1.6, amplitud: 0.22 }, // deforma el lóbulo entero: nada de esferas
    { escala: 3.4, amplitud: 0.12 }, // masas de follaje dentro del lóbulo
];

// Verdes de selva yucateca. El rango es amplio A PROPÓSITO: el contraste
// entre hueco y punta ES la profundidad. Con un rango estrecho la copa sale
// de un verde uniforme y los lóbulos solo se notan por la iluminación, que a
// tamaño pequeño no alcanza.
//
// Más claro que en la versión anterior (0x9cb862 → 0xa8c46e) siguiendo la
// referencia: el follaje al sol de la foto es verde claro y luminoso, no el
// verde oscuro que teníamos.
const VERDE_SOMBRA = new THREE.Color(0x28381c);
const VERDE_SOL = new THREE.Color(0xa8c46e);

/**
 * Reparto de los lóbulos dentro de la copa (radio ~1 en total).
 *
 * `y` sube hacia la punta; `r` es la distancia al eje. El de arriba va
 * centrado y los de abajo repartidos alrededor, más anchos y más achatados:
 * así la copa queda con la masa arriba y la falda ancha, como en la foto de
 * referencia, en vez de una bola centrada.
 *
 * PROPORCIÓN: la copa acaba midiendo ~1.0 de radio por ~0.97 de alto, o sea
 * el doble de ancha que de alta. Es deliberado y es lo que más la separa del
 * modelo anterior: con lóbulos altos y estrechos (primer intento) los árboles
 * se veían como piruletas —mucho tronco desnudo y una bolita encima—, que es
 * justo lo contrario de un árbol de hoja ancha.
 */
const LOBULOS = [
    { y: 0.16, r: 0.00, tam: 0.66, achata: 0.60 },  // masa principal
    { y: -0.10, r: 0.48, tam: 0.56, achata: 0.50 },  // falda ancha
    { y: 0.02, r: 0.52, tam: 0.50, achata: 0.48 },
    { y: -0.18, r: 0.42, tam: 0.48, achata: 0.46 },
];

/**
 * Base de la copa en unidades locales (y mínimo de la geometría, negativo).
 *
 * Se calcula UNA VEZ midiendo la geometría de verdad, no estimándola de
 * LOBULOS: el ruido de octavas desplaza los vértices y una cuenta a mano se
 * queda corta. Lo necesita arbolesCapa3d.js para posar una copa sobre el suelo
 * cuando dibuja masa de selva sin tronco — si el número no coincide con la
 * geometría, la copa flota o se entierra, que es justo el fallo que esto
 * corrige.
 */
export const BASE_COPA = (() => {
    // El MÁS ALTO (menos negativo) de varias semillas, no el de una sola: cada
    // variante tiene su ruido y su base cae a distinta altura. Si se tomara la
    // más profunda, la variante de base alta quedaría flotando — y flotar es
    // el fallo; hundir un poco una masa de selva no se nota.
    let base = -Infinity;
    for (let semilla = 0; semilla < 8; semilla++) {
        const geo = geometriaCopa(semilla);
        geo.computeBoundingBox();
        base = Math.max(base, geo.boundingBox.min.y);
        geo.dispose();
    }
    return base;
})();

/**
 * Copa de hoja ancha. `semilla` distinta = copa con otra forma, para que los
 * árboles no se vean clonados (arbolesCapa3d.js genera varias variantes).
 *
 * Radio ~1: quien la use la escala a metros reales.
 *
 * @param {number} semilla
 * @param {number} subdivision  para el LOD: 1 = normal, 0 = lejano (20 caras
 *                              por lóbulo). La silueta aguanta porque viene de
 *                              los lóbulos, no de la rugosidad.
 */
export function geometriaCopa(semilla, subdivision = SUB_LOBULO, soloLobulos = 0) {
    const trozos = [];

    // `soloLobulos` > 0: se queda con los primeros N lóbulos en vez de los
    // cuatro. Es el nivel de detalle MÁS lejano, y nace de una idea del
    // usuario que es la correcta: para un árbol de pocos píxeles no hace
    // falta inventar un sprite con su textura, su billboard y su material
    // aparte —que ya costó dos bugs seguidos, copas negras y copas blancas—;
    // basta con la MISMA copa de siempre con menos lóbulos. Misma silueta,
    // mismo material, mismo atributo de color, misma ruta de sombreado. Un
    // solo lóbulo a subdivisión 0 son 20 caras.
    const usados = soloLobulos > 0 ? LOBULOS.slice(0, soloLobulos) : LOBULOS;
    usados.forEach((lob, indice) => {
        // PolyhedronGeometry viene SIN índices (vértices duplicados por cara),
        // que es justo lo que necesita el flat shading — y como el
        // desplazamiento depende solo de la DIRECCIÓN, los duplicados de un
        // mismo punto se desplazan igual y no se abren grietas entre caras.
        const geo = new THREE.IcosahedronGeometry(1, subdivision);
        const pos = geo.attributes.position;
        const v = new THREE.Vector3();

        // Cada lóbulo con su propia semilla: si compartieran una, todos
        // saldrían con la misma deformación y volvería el aire de clon.
        const sem = semilla * 7.1 + indice * 31.7;

        // Ángulo de reparto alrededor del eje, también determinístico.
        const ang = hash3(indice + 1, semilla, 3.3, semilla) * Math.PI * 2;
        const cx = Math.cos(ang) * lob.r;
        const cz = Math.sin(ang) * lob.r;

        const radios = new Float32Array(pos.count);
        let rMin = Infinity, rMax = -Infinity;

        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).normalize();
            let r = 1;
            for (const { escala, amplitud } of OCTAVAS) {
                r += (ruido3(v.x * escala + 10, v.y * escala + 20, v.z * escala + 30, sem) - 0.5) * 2 * amplitud;
            }
            // El mín/máx se toman del valor YA guardado en el Float32Array, no
            // del `r` de doble precisión: al guardarlo se redondea a float32 y
            // podía quedar por DEBAJO del rMin calculado con el double.
            // Después, al releerlo, `t` salía negativo y `Math.pow(negativo,
            // fraccionario)` da NaN → color de vértice NaN → cara NEGRA. Bug
            // real de la versión anterior; se conserva la precaución.
            radios[i] = r;
            if (radios[i] < rMin) rMin = radios[i];
            if (radios[i] > rMax) rMax = radios[i];
        }

        const colores = new Float32Array(pos.count * 3);
        const color = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).normalize();
            const dirY = v.y;
            const r = radios[i];
            v.multiplyScalar(r * lob.tam);
            v.y *= lob.achata;          // lóbulo achatado: masa de follaje, no bola
            v.x += cx;
            v.z += cz;
            v.y += lob.y;
            pos.setXYZ(i, v.x, v.y, v.z);

            // Dos factores en el color, y los dos importan:
            //   · cuánto SOBRESALE el punto en su lóbulo → oclusión horneada,
            //     lo que hunde los huecos entre masas de follaje;
            //   · lo ALTO que está en la copa → las capas de arriba reciben el
            //     sol y las de abajo quedan en sombra propia. Es lo que hace
            //     que se lea como un árbol por capas y no como un bulto.
            const bruto = rMax > rMin ? (r - rMin) / (rMax - rMin) : 0.5;
            const relieve = Math.min(1, Math.max(0, bruto));
            const altura = Math.min(1, Math.max(0, (lob.y + dirY * lob.tam * lob.achata + 0.5) / 1.1));
            const t = Math.min(1, Math.max(0, relieve * 0.55 + altura * 0.45));
            color.copy(VERDE_SOMBRA).lerp(VERDE_SOL, Math.pow(t, 1.1));
            colores[i * 3] = color.r;
            colores[i * 3 + 1] = color.g;
            colores[i * 3 + 2] = color.b;
        }

        geo.setAttribute('color', new THREE.BufferAttribute(colores, 3));
        trozos.push(geo);
    });

    // Fusión a mano y no con BufferGeometryUtils: las geometrías son NO
    // indexadas y con los mismos atributos, así que concatenar los buffers es
    // trivial y evita arrastrar un módulo de examples/ al bundle.
    const totalVertices = trozos.reduce((n, g) => n + g.attributes.position.count, 0);
    const posiciones = new Float32Array(totalVertices * 3);
    const colores = new Float32Array(totalVertices * 3);
    let off = 0;
    for (const g of trozos) {
        posiciones.set(g.attributes.position.array, off * 3);
        colores.set(g.attributes.color.array, off * 3);
        off += g.attributes.position.count;
        g.dispose();
    }

    const copa = new THREE.BufferGeometry();
    copa.setAttribute('position', new THREE.BufferAttribute(posiciones, 3));
    copa.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    // Sin índices: computeVertexNormals da una normal por cara (flat shading),
    // que es lo que produce las facetas con arista visible.
    copa.computeVertexNormals();
    return copa;
}

/**
 * Tronco: fuste cónico vertical, cerrado.
 *
 * ── Por qué NO lleva ramas ──────────────────────────────────────────────────
 *
 * Se intentó con tres ramas inclinadas saliendo de una bifurcación, siguiendo
 * la foto de referencia. Se ve muy bien aislado y se rompe en el mapa, por una
 * razón que no es de modelado sino de cómo se instancia:
 *
 *   arbolesCapa3d.js escala cada tronco con `makeScale(radio*0.9,
 *   alturaTronco, radio*0.9)` — NO UNIFORME, porque el ancho sale del radio de
 *   copa y el alto de la altura del árbol, y no guardan proporción fija.
 *
 * Un cilindro vertical es invariante a ese escalado: se estira a lo alto y se
 * estrecha a lo ancho, y sigue siendo un tronco. Una rama INCLINADA no: el
 * escalado no uniforme la cizalla, y con árboles altos y estrechos salía
 * convertida en una púa larga. En pantalla se veía como dos astillas en V bajo
 * la copa, con esquirlas sueltas (reportado con capturas).
 *
 * Arreglarlo "bien" pediría escalar uniforme y compensar la altura por otra
 * vía, lo que cambia el contrato con la capa y afecta también a copa y sombra.
 * No compensa: el tronco casi siempre queda tapado por la copa, y el detalle
 * que aporta no paga ese riesgo.
 *
 * `openEnded: false` a propósito: sin tapas, mirando desde abajo se veía el
 * interior hueco del cilindro.
 *
 * CONTRATO con arbolesCapa3d.js: altura 1 y CENTRADO en el origen
 * (-0.5..0.5). Su matriz hace `translate(suelo + altura/2) · scale(_, altura,
 * _)`, que solo apoya el tronco en el suelo si la geometría viene centrada.
 * `CylinderGeometry` ya nace centrada, así que no hay que recolocar nada.
 */
export function geometriaTronco() {
    const geo = new THREE.CylinderGeometry(0.11, 0.19, 1, 8);
    const pos = geo.attributes.position;
    const colores = new Float32Array(pos.count * 3);
    const cafe = new THREE.Color(0x4a3626);
    for (let i = 0; i < pos.count; i++) {
        colores[i * 3] = cafe.r;
        colores[i * 3 + 1] = cafe.g;
        colores[i * 3 + 2] = cafe.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    return geo;
}

/**
 * Disco de sombra proyectada en el suelo, bajo cada copa.
 *
 * Es lo que más separa un árbol del terreno. Sin sombra, la copa y el suelo
 * comparten tono y el ojo no tiene ninguna pista de que una está POR ENCIMA
 * del otro — se leen como manchas del mismo plano (reportado: "no hay mucho
 * contraste, los árboles se distinguen bastante poco").
 *
 * Se dibuja plano en XZ (radio 1, para escalarlo al de la copa) y sin
 * iluminar: una sombra no recibe luz. El material lo pone arbolesCapa3d.js.
 *
 * ── Y con el borde DIFUMINADO, que es lo que la hace juntarse ──────────────
 *
 * Era un `CircleGeometry` a secas: un disco de borde duro y opacidad pareja.
 * Con eso, dos árboles juntos daban dos sombras que se tocaban pero NO se
 * fundían: en la zona común la transparencia se apila y queda una lente más
 * oscura con dos arcos nítidos marcando de dónde sale cada una. Se siguen
 * contando los círculos uno por uno, que es justo lo que se reportó con
 * captura: "no aparece una sola cuando se juntan árboles".
 *
 * El truco es el de las sombras de bulto de cualquier videojuego: el disco no
 * termina de golpe, se desvanece hacia el borde. Dos manchas que se
 * desvanecen se suman sin costura — el resultado tiene un centro más oscuro,
 * como una sombra de verdad bajo dos copas, pero ningún filo que delate
 * dónde acaba una y empieza la otra.
 *
 * Tres anillos de vértices:
 *
 *     centro (alfa 1) ── NUCLEO r=0.55 (alfa 1) ── borde r=1 (alfa 0)
 *
 * El núcleo sólido es importante: con un cono desde el centro hasta el borde
 * la sombra quedaría aguada y perdería el contraste que la hace útil. Así
 * mantiene cuerpo en el medio y sólo se deshace en la orilla.
 *
 * El alfa viaja en el COLOR de vértice (RGBA), no en una textura: no hay que
 * cargar nada, funciona con el mismo `InstancedMesh` de siempre y la
 * geometría se construye una vez para todas las instancias.
 *
 * 16 segmentos y dos anillos = 48 triángulos. Al lado de las 320 caras de la
 * copa sigue siendo calderilla, y compra que la selva tenga una sombra y no
 * un mosaico de círculos.
 */
const SOMBRA_SEGMENTOS = 16;
const SOMBRA_NUCLEO = 0.55;

export function geometriaSombra() {
    const geo = new THREE.BufferGeometry();
    const pos = [0, 0, 0];
    const col = [1, 1, 1, 1];

    // Los dos anillos, en el plano XZ (ya tumbado: no hace falta rotar).
    for (const [radio, alfa] of [[SOMBRA_NUCLEO, 1], [1, 0]]) {
        for (let i = 0; i < SOMBRA_SEGMENTOS; i++) {
            const a = (i / SOMBRA_SEGMENTOS) * Math.PI * 2;
            pos.push(Math.cos(a) * radio, 0, Math.sin(a) * radio);
            col.push(1, 1, 1, alfa);
        }
    }

    const indices = [];
    const nucleo = 1;                      // primer vértice del anillo interior
    const borde = 1 + SOMBRA_SEGMENTOS;    // primero del exterior
    for (let i = 0; i < SOMBRA_SEGMENTOS; i++) {
        const j = (i + 1) % SOMBRA_SEGMENTOS;
        // Abanico del centro al núcleo.
        indices.push(0, nucleo + j, nucleo + i);
        // Banda que se desvanece, entre núcleo y borde.
        indices.push(nucleo + i, nucleo + j, borde + j);
        indices.push(nucleo + i, borde + j, borde + i);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // itemSize 4: el cuarto canal es el alfa, y `MeshBasicMaterial` con
    // `vertexColors: true` lo multiplica por su propia `opacity`.
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(indices);
    return geo;
}
