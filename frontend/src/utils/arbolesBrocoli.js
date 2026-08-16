// Geometría de copa estilo "brócoli": el objetivo visual son las capturas
// de referencia de la malla fotogramétrica de Google Earth — un bulto
// irregular cubierto de lóbulos (florets), NO un domo liso ni un cono de
// pino (los dos intentos anteriores, descartados por eso mismo).
//
// Cómo se consigue, en orden de importancia:
//
//   1. RUIDO 3D MULTI-OCTAVA sobre la dirección de cada vértice de una
//      esfera. Tres escalas encadenadas: lóbulos grandes (los brotes),
//      grumos medianos, y grano fino. Una sola escala daría una papa lisa;
//      son las tres juntas las que dan el aspecto de brócoli.
//   2. FLAT SHADING — cada triángulo con su propia normal, sin promediar.
//      Es lo que produce las caras planas con arista visible del
//      referente; con normales suavizadas vuelve a parecer plastilina.
//   3. COLOR POR VÉRTICE según cuánto sobresale ese punto: las puntas de
//      los lóbulos van más claras y los huecos entre ellos más oscuros.
//      Esto es oclusión ambiental horneada, y es lo que da SENSACIÓN DE
//      PROFUNDIDAD — sin ella la copa se ve como una mancha plana por más
//      relieve que tenga la geometría.
import * as THREE from 'three';

// Hash determinístico 3D → 0..1. Sin librerías: el mismo truco
// trigonométrico que ya usa utils/doselSuperficie.js para el terreno.
function hash3(x, y, z, semilla) {
    const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + semilla * 39.3) * 43758.5453;
    return s - Math.floor(s);
}

// Ruido de valor 3D: interpola suave (smoothstep) entre las 8 esquinas de
// la celda del cubo que contiene al punto. Devuelve 0..1.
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

// Escalas y pesos de las tres octavas. Ajustar con cuidado: subir mucho la
// amplitud de los lóbulos grandes rompe la silueta redondeada y la copa
// empieza a parecer una estrella de mar.
// OJO con las escalas: están atadas a SUBDIVISION. Los vértices de un
// icosaedro subdividido 3 veces están a ~0.14 rad, así que por encima de
// ~11 se pasa el límite de Nyquist de la propia malla: en vez de grano fino
// salen valores casi aleatorios entre vértices vecinos, o sea moteado sucio
// (se probó con 11.7 sobre subdivisión 2 y parecía ruido de TV). Las tres
// octavas se quedan por debajo de ese techo.
//
// Muchos lóbulos PEQUEÑOS es lo que distingue un brócoli de una piedra: con
// pocas caras grandes (subdivisión 2, 180 caras) el resultado se leía como
// roca por más ruido que se le metiera.
const SUBDIVISION = 3; // 320 caras por copa
const OCTAVAS = [
    { escala: 2.2, amplitud: 0.26 }, // lóbulos grandes: la silueta general
    { escala: 5.0, amplitud: 0.16 }, // brotes medianos
    { escala: 9.5, amplitud: 0.09 }, // brotes chicos, los que dan el aspecto de brócoli
];

// Colores de la copa: el degradado va de hueco (oscuro) a punta (claro).
// Tonos de selva yucateca, no verde saturado de caricatura.
// Rango amplio a propósito: el contraste entre hueco y punta ES la
// profundidad. Con un rango estrecho la copa salía de un verde uniforme y
// los lóbulos solo se notaban por la iluminación, que a tamaño pequeño no
// alcanza.
const VERDE_HUECO = new THREE.Color(0x2b3c1d);
const VERDE_PUNTA = new THREE.Color(0x9cb862);

/**
 * Una copa de brócoli. `semilla` distinta = copa con otra forma, para que
 * los árboles no se vean clonados (ver arbolesCapa3d.js: se generan varias
 * variantes y cada árbol usa una).
 *
 * Radio ~1: quien la use la escala a metros reales.
 */
export function geometriaCopa(semilla) {
    // PolyhedronGeometry viene SIN
    // índices (vértices duplicados por cara), que es justo lo que necesita
    // el flat shading — y como el desplazamiento depende solo de la
    // DIRECCIÓN, los duplicados de un mismo punto se desplazan igual y no
    // se abren grietas entre caras.
    const geo = new THREE.IcosahedronGeometry(1, SUBDIVISION);
    const pos = geo.attributes.position;
    const colores = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    const color = new THREE.Color();

    // Rango real de radios de esta copa, para normalizar el color: si se
    // usara un rango fijo, una copa poco rugosa saldría toda del mismo tono
    // y perdería la profundidad.
    const radios = new Float32Array(pos.count);
    let rMin = Infinity, rMax = -Infinity;

    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).normalize();
        let r = 1;
        for (const { escala, amplitud } of OCTAVAS) {
            r += (ruido3(v.x * escala + 10, v.y * escala + 20, v.z * escala + 30, semilla) - 0.5) * 2 * amplitud;
        }
        // El mín/máx se toman del valor YA guardado en el Float32Array, no
        // del `r` de doble precisión: al guardarlo se redondea a float32 y
        // podía quedar por DEBAJO del rMin calculado con el double. Después,
        // al releerlo, `t` salía negativo y `Math.pow(negativo, 1.15)` da
        // NaN → el color del vértice era NaN y la cara se pintaba NEGRA
        // (bug real: 6 vértices NaN por copa, parches negros sobre el
        // follaje). El clamp de más abajo es el cinturón de seguridad.
        radios[i] = r;
        const guardado = radios[i];
        if (guardado < rMin) rMin = guardado;
        if (guardado > rMax) rMax = guardado;
    }

    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).normalize();
        const dirY = v.y; // -1..1, ANTES de desplazar: varía suave por la esfera
        const r = radios[i];
        v.multiplyScalar(r);
        // Copa más ancha que alta, y algo más recogida por abajo (hacia el
        // tronco) que por arriba. El factor se interpola CONTINUAMENTE con
        // la latitud de la esfera: con un `if (v.y < 0) v.y *= 0.72` los
        // vértices a un lado y otro del ecuador recibían escalas distintas,
        // lo que torcía los triángulos que lo cruzaban hasta invertirles la
        // normal — se veían como parches negros sobre la copa (bug real).
        v.y *= 0.82 - 0.08 * (1 - dirY);
        pos.setXYZ(i, v.x, v.y, v.z);

        // Profundidad horneada: cuánto sobresale este punto respecto al
        // rango de la propia copa. El sesgo (potencia) mantiene los huecos
        // oscuros sin apagar toda la copa — con 1.6 casi toda la superficie
        // caía del lado oscuro y el árbol se leía como una mancha negra.
        // Clamp a [0,1]: Math.pow con base negativa y exponente fraccionario
        // devuelve NaN, y un color NaN pinta la cara de negro (ver el
        // comentario del mín/máx más arriba). Barato y evita la clase entera
        // de fallo, no solo el caso de precisión ya corregido.
        const bruto = rMax > rMin ? (r - rMin) / (rMax - rMin) : 0.5;
        const t = Math.min(1, Math.max(0, bruto));
        color.copy(VERDE_HUECO).lerp(VERDE_PUNTA, Math.pow(t, 1.15));
        colores[i * 3] = color.r;
        colores[i * 3 + 1] = color.g;
        colores[i * 3 + 2] = color.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    geo.computeVertexNormals();
    return geo;
}

/**
 * Tronco: cono truncado corto y ancho. Apenas se ve (la copa lo tapa casi
 * siempre), pero sin él la copa parece flotando al mirarla desde muy bajo.
 */
export function geometriaTronco() {
    const geo = new THREE.CylinderGeometry(0.13, 0.2, 1, 6);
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
