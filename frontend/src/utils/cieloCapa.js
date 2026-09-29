// Cielo, nubes y lluvia del mapa — una capa EXTRA, apagable en
// Preferencias → Ajustes avanzados del mapa (`preferenciasMapa().cielo`).
//
// ── Lo que se pidió, y lo que se descartó por el camino ──────────────────
//
// "No es necesario meter 3D: basta con que se vea 2D y engañoso, que tenga
// perspectiva y dé la talla de que es 3D… una animación como cuando se
// detecta tormenta en la app del clima… la precipitación con el raster, sí
// o sí." Se probaron (y se quitaron) esferas 3D —óvalos que saltaban al
// mover la cámara— y nubes de satélite —carga de servidor que no se pidió—.
//
// ── Cómo se ve 3D sin serlo ───────────────────────────────────────────────
//
//   · CUATRO láminas de nube a 1 300, 1 750, 2 200 y 2 650 m, del MISMO campo
//     de nubes y cada una un poco más chica que la de abajo. Por perspectiva,
//     cada lámina cae en otro sitio de la pantalla: vistas de lado se apilan
//     en un cúmulo con panza y cima; desde arriba, en un relieve. Es el truco
//     de las "capas de nube" de los simuladores de vuelo baratos.
//   · Ruido con DEFORMACIÓN de dominio: bordes deshilachados y formas que
//     cambian solas (crecen, se parten, se deshacen), nunca óvalos.
//   · Luz: panza gris-azulada, cima al sol casi blanca, bruma a lo lejos; y
//     desde arriba, la sombra de las nubes en el suelo, corrida al sol.
//   · Tormenta donde el raster de PRECIPITACIÓN del mes lo dice (la misma
//     capa del menú de capas): núcleos oscuros, relámpagos dentro de la nube
//     y la lluvia de gotas bajo ella. Una zona seca casi no tiene nubes; una
//     lluviosa, mucho cúmulo y tormentas.
//   · Movimiento a TIEMPO ACELERADO según la altura, como la animación de
//     una app del clima: desde lo alto se ve correr y crecer el temporal;
//     al ras, deriva lenta. Anclado al mundo: al arrastrar el mapa las
//     nubes se quedan donde están.
//
// ── Costo ─────────────────────────────────────────────────────────────────
//
// Nada va dentro del mapa: dos lienzos WebGL propios a MEDIA resolución (las
// nubes son suaves), uno DETRÁS del mapa (el cielo: el lienzo de MapLibre es
// transparente ahí) y otro DELANTE (nubes vistas desde arriba y sus sombras,
// bajo los marcadores). Se animan solos a 24 cps sin redibujar el mapa, que
// sigue en reposo a 0 cuadros. De MapLibre solo se toma la cámara, con una
// capa vacía que no dibuja nada.
import { Matrix4 } from 'three';

const menosMovimiento = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
// Mercator de MapLibre (x, y en 0..1; z en las mismas unidades) y cuántas de
// esas unidades mide un metro a esa latitud.
const CIRCUNFERENCIA = 40075016.68557849;
const mercator = (lng, lat, altM) => {
    const r = lat * Math.PI / 180;
    const u = 1 / (CIRCUNFERENCIA * Math.cos(r));
    return {
        x: (180 + lng) / 360,
        y: (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + r / 2))) / 360,
        z: altM * u,
        u,
    };
};

export const ID_NUBES = 'cielo-nubes';
// Metros por unidad de Mercator en la península (20.8° N), para todo el cielo.
const U_MUNDO = 1 / (CIRCUNFERENCIA * Math.cos((20.8 * Math.PI) / 180));

// Las láminas de nube (m) y cuánto se encoge cada una respecto a la de abajo.
// Dos pisos: cúmulos (4 láminas de 1.5 a 3.3 km) y un piso ALTO a 6.5 km,
// más grande y ralo. Se ven cosas distintas según la altura de la cámara.
export const LAMINAS = [1600, 1950, 2300];
export const PISO_MEDIO = 4200;
// El piso bajo es un VOLUMEN de 1.6 a 3 km (cúmulos): base plana, cima redonda.
export const TOPE_CUMULOS = 3000;
export const PISO_ALTO = 7500;
// Medido: el ruido de nubes varía ~±0.07 alrededor del umbral. Con láminas
// que se encogían 0.035 y bordes de 0.09, las de arriba casi nunca salían y
// todo quedaba a medio opacar: nubes tenues y lechosas ("lluvia cum").
const ENCOGE = 0.035;
// La lluvia de gotas llega hasta la lámina más baja.
const BASE_NUBES_M = LAMINAS[0];
const PERIODO_MS = 6 * 60 * 1000;
const SIN_LLUVIA_AL_ENTRAR_MS = 60 * 1000;
// Rampas largas: el chubasco llega y se va poco a poco.
const RAMPA_LLUVIA_MS = 45 * 1000;
const RAMPA_NUBES_MS = 45 * 1000;
const FPS_CIELO = 24;
const FPS_LLUVIA = 30;
const TOPE_GOTAS = 520;
// Viento (m/s, x al este, y al SUR — el marco de Mercator).
const VIENTO = [7, 2.5];
const CAIDA_M_S = 9; // velocidad terminal de una gota de lluvia

// Octavas del ruido: [escala en m, giro en rad].
//   0 · 90 km: dónde hay sistemas de nubes y dónde cielo despejado;
//   1 · 22 km: la DEFORMACIÓN (y, animada, lo que hace crecer y deshacerse);
//   2-4 · la forma: 8, 3 y 1.1 km (la fina se apaga desde lo alto).
// Grandes a propósito, como las masas de un RADAR del clima (la referencia
// del usuario): con 8/3/1 km salían miles de copitos que llenaban la vista
// y parpadeaban ("lluvia cum"). OJO: la textura de ruido ya trae 4 octavas
// dentro (su detalle más fino es 1/64 de su lado), así que una escala de
// 420 km da masas de ~50 km y bordes de ~7 km, como el radar.
const OCTAVAS = [[1800000, 0.9], [520000, 1.7], [420000, 0.5], [150000, 1.3], [48000, 2.1]];
const giro = (a) => `mat2(${Math.cos(a).toFixed(6)}, ${Math.sin(a).toFixed(6)}, ${(-Math.sin(a)).toFixed(6)}, ${Math.cos(a).toFixed(6)})`;
const leer = (i, extra = '') => `texture2D(uRuido, ${giro(OCTAVAS[i][1])} * w / ${OCTAVAS[i][0].toFixed(1)} + uO[${i}]${extra}).r`;

const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
};
const suave = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Cuánto se acelera el tiempo de las nubes a una altura de cámara (m):
 *  deriva real al ras, "timelapse" de app del clima desde lo alto. Pura. */
export const aceleracion = (alt) => Math.min(40, Math.max(1, alt / 4000));

/**
 * Estado del cielo en el instante `ahora` (ms de reloj) para una
 * precipitación mensual `mm`. Pura: la prueba la llama sin mapa.
 *   · cobertura 0..1 — fracción de cielo con nube.
 *   · lluvia 0..1 — intensidad del chubasco en curso (0 = seco).
 */
export function climaDelCiclo(ahora, mm, desde = -Infinity) {
    const lluviaMes = Math.min(1, Math.max(0, (mm ?? 50) / 220));
    const base = 0.12 + 0.3 * lluviaMes;
    const ciclo = Math.floor(ahora / PERIODO_MS);
    const enCiclo = ahora - ciclo * PERIODO_MS;
    // Probabilidad de chubasco en este ciclo: de 1 de cada 12 en secas a
    // 4 de cada 5 en plena temporada de lluvias.
    const hayChubasco = hash(ciclo) < 0.08 + 0.72 * lluviaMes;
    if (!hayChubasco) return { cobertura: base, lluvia: 0 };
    const inicio = PERIODO_MS * (0.15 + 0.3 * hash(ciclo + 0.5));
    // Con rampas de 45 s a cada lado: sin meseta, el chubasco era casi solo
    // llegar e irse.
    const dura = PERIODO_MS * (0.3 + 0.25 * lluviaMes);
    const fin = inicio + dura;
    const nubes = suave(inicio - RAMPA_NUBES_MS, inicio, enCiclo) * (1 - suave(fin, fin + RAMPA_NUBES_MS, enCiclo));
    const envolvente = suave(inicio, inicio + RAMPA_LLUVIA_MS, enCiclo) * (1 - suave(fin - RAMPA_LLUVIA_MS, fin, enCiclo));
    // "Cuando llevamos suficiente tiempo": el primer minuto, solo nubes.
    const permitida = Number.isFinite(desde)
        ? suave(desde + SIN_LLUVIA_AL_ENTRAR_MS, desde + SIN_LLUVIA_AL_ENTRAR_MS + RAMPA_LLUVIA_MS, ahora)
        : 1;
    return {
        cobertura: base + (0.92 - base) * nubes,
        lluvia: envolvente * permitida * (0.35 + 0.65 * lluviaMes),
    };
}

// Ruido de valor TILEABLE en una textura de 256² (R8), generado una vez: las
// nubes son 3 lecturas de textura por píxel en vez de ruido calculado en el
// shader — la técnica de siempre en juegos para GPU modestas.
let ruidoCache = null;
export function ruidoTileable(lado = 256) {
    if (ruidoCache) return ruidoCache;
    const datos = new Uint8Array(lado * lado);
    const octavas = [[8, 0.5], [16, 0.25], [32, 0.15], [64, 0.1]];
    const acum = new Float32Array(lado * lado);
    for (const [g, peso] of octavas) {
        const rej = new Float32Array(g * g);
        for (let i = 0; i < rej.length; i += 1) rej[i] = hash(i * 1.37 + g * 91.1);
        const paso = lado / g;
        for (let y = 0; y < lado; y += 1) {
            const fy = y / paso; const y0 = Math.floor(fy); const ty = fy - y0;
            const sy = ty * ty * (3 - 2 * ty);
            const f0 = (y0 % g) * g; const f1 = ((y0 + 1) % g) * g;
            for (let x = 0; x < lado; x += 1) {
                const fx = x / paso; const x0 = Math.floor(fx); const tx = fx - x0;
                const sx = tx * tx * (3 - 2 * tx);
                const c0 = x0 % g; const c1 = (x0 + 1) % g;
                const a = rej[f0 + c0] + (rej[f0 + c1] - rej[f0 + c0]) * sx;
                const b = rej[f1 + c0] + (rej[f1 + c1] - rej[f1 + c0]) * sx;
                acum[y * lado + x] += (a + (b - a) * sy) * peso;
            }
        }
    }
    for (let i = 0; i < acum.length; i += 1) datos[i] = Math.round(Math.min(1, acum[i]) * 255);
    ruidoCache = { datos, lado };
    return ruidoCache;
}

const VERT = `
attribute vec2 aPos;
varying vec2 vNdc;
void main() {
    vNdc = aPos;
    gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Sin acentos ni comentarios con caracteres raros: GLSL ES 1.0 solo admite
// ASCII (y de todos modos se quitan los comentarios antes de compilar).
const FRAG = `
precision highp float;
varying vec2 vNdc;
uniform mat4 uInv;
uniform float uAlt;
uniform vec2 uO[5];
uniform vec2 uEvol;
uniform float uFino;
uniform float uCob;
uniform float uTopeCob;
uniform float uTorm;
uniform float uTormCielo;
uniform float uModo;
uniform float uSombra;
uniform vec3 uCenit;
uniform vec3 uHorizonte;
uniform vec3 uNiebla;
uniform vec3 uNube;
uniform vec3 uPanza;
uniform vec3 uTormenta;
uniform sampler2D uRuido;
uniform sampler2D uPrecip;
uniform float uHayPrecip;
uniform float uPrecipMezcla;
uniform vec4 uPrecipCaja;
uniform vec2 uCamMerc;
uniform float uMercPorMetro;
uniform vec2 uFoco;
uniform float uHueco;
uniform float uRayo;
uniform vec2 uRayoPos;
const float BASE = ${LAMINAS[0].toFixed(1)};
const float PASO = ${(LAMINAS[1] - LAMINAS[0]).toFixed(1)};
const float ENCOGE = ${ENCOGE.toFixed(3)};
const float PISO_ALTO = ${PISO_ALTO.toFixed(1)};
const float PISO_MEDIO = ${PISO_MEDIO.toFixed(1)};
const float TOPE = ${TOPE_CUMULOS.toFixed(1)};
const int PASOS = 7;
// Sol del noroeste, alto: direccion horizontal de las sombras (y al sur).
const vec2 SOL_H = vec2(-0.82, -0.57);

// Precipitacion del mes (0..1 = 0..250 mm) en un punto, del raster; y
// "region": 1 sobre la peninsula y bajando POCO A POCO hasta 0 a ~450 km,
// como el borde difuso de un radar (antes un rectangulo recortaba seco).
float precipEn(vec2 p, out float region) {
    vec2 m = uCamMerc + p * uMercPorMetro;
    float lon = m.x * 360.0 - 180.0;
    float k = 3.14159265 * (1.0 - 2.0 * m.y);
    float lat = degrees(atan(0.5 * (exp(k) - exp(-k))));
    vec2 dg = vec2((lon + 89.0) * 0.935, (lat - 20.4) * 1.15);
    region = 1.0 - smoothstep(2.0, 4.2, length(dg));
    if (uHayPrecip < 0.5) return 0.45;
    vec2 uv = (vec2(lon, lat) - uPrecipCaja.xy) / (uPrecipCaja.zw - uPrecipCaja.xy);
    vec2 borde = min(uv, 1.0 - uv);
    float dentro = smoothstep(-0.05, 0.05, min(borde.x, borde.y));
    return mix(0.45, texture2D(uPrecip, clamp(uv, 0.0, 1.0)).r, dentro * uPrecipMezcla);
}

// Exceso del campo de nubes sobre el umbral en p (m, relativo a la camara):
// > 0 hay nube, y cuanto mas, mas gruesa. pr/region: los de la zona (se
// leen una vez por pixel, no por paso: van despacio).
float campo(vec2 p, vec2 semilla, float pr, float region) {
    // semilla: un desplazamiento FIJO del mundo (otro campo para otro piso).
    // Nunca escalar p: rompe el anclaje y las nubes siguen a la camara.
    vec2 w = p + semilla;
    float wa = ${leer(1, ' + uEvol')};
    float wb = ${leer(1, ' + vec2(0.5, 0.23) - uEvol.yx')};
    w += (vec2(wa, wb) - 0.5) * 60000.0;
    float sistema = smoothstep(0.30, 0.66, ${leer(0)});
    float n = ${leer(2)} * 0.62 + ${leer(3)} * 0.26 + mix(0.5, ${leer(4)}, uFino) * 0.12;
    // Seco = pocas nubes sueltas; lluvioso = sistemas grandes. Y durante un
    // chubasco (uTorm), las zonas lluviosas se cierran.
    float cob = uCob * (0.55 + 1.3 * sistema) * (0.6 + 1.0 * pr) + uTorm * pr * 0.35;
    return n - (0.635 - 0.30 * clamp(cob, 0.0, uTopeCob)) - (1.0 - region) * 0.3;
}

// Borde suave que nunca es mas fino que un pixel: sin esto, a lo lejos los
// bordes median menos de un pixel y al mover la camara "brillaban".
float cubre(float e, float umbral, float borde) {
#ifdef AA
    borde = max(borde, fwidth(e) * 1.5);
#endif
    return smoothstep(umbral, umbral + borde, e);
}

// Ruido fijo por pixel (interleaved gradient noise): desfasa los pasos del
// rayo para que no se vean escalones.
float ign(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }

// Claro hacia lo que se mira (solo en el lienzo de delante): un CONO
// alrededor de la linea de vision camara -> punto mirado. En pantalla es un
// circulo al centro (no el "palo" del claro anterior), y solo quita lo que
// esta ANTES del punto mirado.
float claro(vec3 q) {
    if (uModo < 0.5 || uHueco <= 0.0) return 1.0;
    vec3 foco = vec3(uFoco, -uAlt);
    float dF = length(foco);
    vec3 f = foco / dF;
    float along = dot(q, f);
    float lat = length(q - f * along);
    float dentro = smoothstep(0.28, 0.62, lat / max(along, 1.0));
    float antes = 1.0 - smoothstep(0.92, 1.0, along / dF);
    return mix(1.0, dentro, antes * uHueco);
}

// Una lamina plana (pisos medio y alto). Devuelve color premultiplicado.
vec4 lamina(vec3 o, vec3 d, float z, vec2 semilla, float umbral, float borde, float opac, vec3 color) {
    float t = (z - uAlt - o.z) / d.z;
    vec2 p = o.xy + d.xy * max(t, 0.0);
    float pr; float region;
    pr = precipEn(p, region);
    float an = cubre(campo(p, semilla, pr, region), umbral, borde) * step(0.0, t) * opac * claro(o + d * max(t, 0.0));
    float lejos = smoothstep(max(40000.0, uAlt * 1.5), max(160000.0, uAlt * 4.0), length(p));
    an *= 1.0 - lejos * 0.9;
    return vec4(mix(color, uHorizonte, lejos * 0.6) * an, an);
}

void main() {
    vec4 a = uInv * vec4(vNdc, -1.0, 1.0);
    vec4 b = uInv * vec4(vNdc, 1.0, 1.0);
    vec3 o = a.xyz / a.w;
    vec3 d = normalize(b.xyz / b.w - o);
    float dz = abs(d.z) < 1e-4 ? 1e-4 : d.z;
    vec3 dd = vec3(d.xy, dz);

    // ── Piso bajo: VOLUMEN, no laminas ────────────────────────────────────
    // Se recorre el rayo dentro de la capa BASE..TOPE en pasos: base plana,
    // cima redondeada (cuanto mas alto, mas "grueso" tiene que ser el campo
    // para que haya nube). Al ras el rayo cruza la capa en diagonal y las
    // nubes se ven con su altura; desde arriba, con su relieve.
    float tA = (BASE - uAlt - o.z) / dz;
    float tB = (TOPE - uAlt - o.z) / dz;
    float t0 = max(min(tA, tB), 0.0);
    float t1 = max(max(tA, tB), 0.0);
    t1 = min(t1, t0 + 60000.0);
    float largo = t1 - t0;
    vec2 pm = o.xy + d.xy * (t0 + largo * 0.5);
    float pr; float region;
    pr = precipEn(pm, region);
    float paso = largo / float(PASOS);
    float jit = ign(gl_FragCoord.xy);
    vec3 bajo = vec3(0.0);
    float aBajo = 0.0;
    for (int k = 0; k < PASOS; k++) {
        float t = t0 + (float(k) + jit) * paso;
        vec3 q = o + d * t;
        float h = clamp((q.z + uAlt - BASE) / (TOPE - BASE), 0.0, 1.0);
        float e = campo(q.xy, vec2(0.0), pr, region);
        float perfil = 0.015 + 0.17 * h * h;
        float dens = cubre(e, perfil, 0.07) * smoothstep(0.0, 0.05, h);
        float an = dens * (1.0 - exp(-paso / 420.0)) * claro(q) * step(0.001, largo);
        float grueso = clamp((e - perfil) / 0.2, 0.0, 1.0);
        vec3 c = mix(uPanza, uNube, clamp(0.2 + 0.85 * h + 0.25 * grueso, 0.0, 1.0));
        float tormenta = uTorm * smoothstep(0.25, 0.6, pr) * smoothstep(perfil + 0.04, perfil + 0.2, e);
        c = mix(c, uTormenta, tormenta * (0.95 - 0.55 * h));
        vec2 r = q.xy - uRayoPos;
        c += vec3(1.0, 0.97, 0.9) * uRayo * tormenta * exp(-dot(r, r) / 4.0e7) * 1.6;
        // Bruma: desde el suelo los cumulos se ven a 10-50 km (5-10 grados
        // sobre el horizonte, lo unico que deja ver la camara); una bruma
        // que empezara antes los borraba y el cielo quedaba plano.
        float lejos = smoothstep(max(45000.0, uAlt * 1.5), max(170000.0, uAlt * 4.0), length(q.xy));
        c = mix(c, uHorizonte, lejos * 0.5);
        an *= 1.0 - lejos * 0.8;
        bajo += (1.0 - aBajo) * an * c;
        aBajo += (1.0 - aBajo) * an;
    }

    // ── Pisos medio (4.2 km) y alto (7.5 km): cada uno con su campo ───────
    vec4 medio = lamina(o, dd, PISO_MEDIO, vec2(137000.0, -91000.0), 0.05, 0.1, 0.85, mix(uNube, uPanza, 0.15));
    vec4 alto = lamina(o, dd, PISO_ALTO, vec2(-251000.0, 173000.0), 0.07, 0.2, 0.4, mix(uNube, uHorizonte, 0.25));

    // El lienzo de DELANTE (modo 1) solo pinta lo que esta por DEBAJO de la
    // camara: lo que se ve hacia arriba es cielo y va en el lienzo de
    // detras, donde arboles y edificios lo tapan. Pintado delante, al ras
    // las nubes atravesaban los arboles (reportado con captura).
    if (uModo > 0.5) {
        float abajo = 1.0 - step(-0.002, d.z);
        bajo *= abajo; aBajo *= abajo; medio *= abajo; alto *= abajo;
    }
    // De delante hacia atras segun se mire.
    vec3 acc = vec3(0.0);
    float al = 0.0;
    if (d.z > 0.0) {
        acc = bajo; al = aBajo;
        acc += (1.0 - al) * medio.rgb; al += (1.0 - al) * medio.a;
        acc += (1.0 - al) * alto.rgb; al += (1.0 - al) * alto.a;
    } else {
        acc = alto.rgb; al = alto.a;
        acc += (1.0 - al) * medio.rgb; al += (1.0 - al) * medio.a;
        acc += (1.0 - al) * bajo; al += (1.0 - al) * aBajo;
    }

    if (uModo < 0.5) {
        float e = d.z;
        vec3 cielo = e <= 0.0 ? mix(uHorizonte, uNiebla, 0.6) : mix(uHorizonte, uCenit, smoothstep(0.0, 0.5, e));
        cielo = mix(cielo, uTormenta, uTormCielo * 0.5) + vec3(uRayo * 0.08);
        gl_FragColor = vec4(cielo * (1.0 - al) + acc, 1.0);
        return;
    }

    // Sombra de las nubes en el suelo, corrida lejos del sol lo que mide la
    // base: es lo que hace ver que flotan.
    {
        float t = max((-uAlt - o.z) / min(d.z, -0.0001), 0.0);
        vec2 p = o.xy + d.xy * t - SOL_H * BASE;
        float prS; float regS;
        prS = precipEn(p, regS);
        float e = campo(p, vec2(0.0), prS, regS);
        float s = cubre(e, 0.02, 0.12) * (0.1 + 0.12 * uTorm * prS) * uSombra * step(d.z, 0.0)
                * (1.0 - smoothstep(max(15000.0, uAlt * 1.5), max(60000.0, uAlt * 4.0), length(p)));
        acc += (1.0 - al) * s * uTormenta * 0.2;
        al += (1.0 - al) * s;
    }
    gl_FragColor = vec4(acc, al);
}`;

const aRgb = (color) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(color || '');
    if (m) {
        const n = parseInt(m[1], 16);
        return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }
    const r = /rgba?\(([^)]+)\)/.exec(color || '');
    if (r) return r[1].split(',').slice(0, 3).map((v) => Number(v) / 255);
    return [0.8, 0.85, 0.9];
};

/** El que pinta el cielo en un contexto WebGL propio (fondo o frente). */
class PintorCielo {
    constructor(gl) {
        this.gl = gl;
        const sh = (tipo, fuente) => {
            const s = gl.createShader(tipo);
            let src = fuente.replace(/\/\/[^\n]*/g, '');
            // Bordes al tamaño de un píxel (fwidth): WebGL 1 lo trae como extensión.
            if (tipo === gl.FRAGMENT_SHADER && gl.getExtension('OES_standard_derivatives')) {
                src = `#extension GL_OES_standard_derivatives : enable\n#define AA 1\n${src}`;
            }
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
            return s;
        };
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(p);
        this._prog = p;
        this._u = {};
        for (const n of ['uInv', 'uAlt', 'uO', 'uEvol', 'uFino', 'uCob', 'uTopeCob', 'uTorm', 'uTormCielo', 'uModo', 'uSombra',
            'uCenit', 'uHorizonte', 'uNiebla', 'uNube', 'uPanza', 'uTormenta', 'uRuido', 'uPrecip', 'uHayPrecip',
            'uPrecipCaja', 'uPrecipMezcla', 'uCamMerc', 'uMercPorMetro', 'uFoco', 'uHueco', 'uRayo', 'uRayoPos']) {
            this._u[n] = gl.getUniformLocation(p, n);
        }
        this._aPos = gl.getAttribLocation(p, 'aPos');
        this._buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const { datos, lado } = ruidoTileable();
        this._tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this._tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, lado, lado, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, datos);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this._texPrecip = gl.createTexture();
        this._precipDe = null;
    }

    _subirPrecip(g) {
        const { gl } = this;
        gl.bindTexture(gl.TEXTURE_2D, this._texPrecip);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, g.ancho, g.alto, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, g.bytes);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this._precipDe = g;
    }

    destruir() {
        const { gl } = this;
        gl.deleteProgram(this._prog);
        gl.deleteBuffer(this._buf);
        gl.deleteTexture(this._tex);
        gl.deleteTexture(this._texPrecip);
    }

    dibujar(est, cam, modo, sombra) {
        const { gl } = this;
        const U = this._u;
        const c = est.colores;
        gl.useProgram(this._prog);
        gl.uniformMatrix4fv(U.uInv, false, cam.inv);
        gl.uniform1f(U.uAlt, cam.alt);
        gl.uniform2fv(U.uO, est.desfases(cam));
        gl.uniform2f(U.uEvol, est.evol, est.evol * 0.61);
        gl.uniform1f(U.uFino, 1 - suave(6000, 30000, cam.alt));
        gl.uniform1f(U.uCob, est.clima.cobertura);
        // Vistas desde arriba, como mucho ~55 % de cielo tapado: un temporal
        // no puede esconder el mapa entero de quien trabaja en él.
        gl.uniform1f(U.uTopeCob, modo === 0 ? 0.95 : 0.62);
        gl.uniform1f(U.uTorm, est.clima.lluvia);
        gl.uniform1f(U.uTormCielo, est.lluviaLocal);
        gl.uniform1f(U.uModo, modo);
        gl.uniform1f(U.uSombra, sombra);
        gl.uniform3fv(U.uCenit, c.cenit);
        gl.uniform3fv(U.uHorizonte, c.horizonte);
        gl.uniform3fv(U.uNiebla, c.niebla);
        gl.uniform3fv(U.uNube, c.nube);
        gl.uniform3fv(U.uPanza, c.panza);
        gl.uniform3fv(U.uTormenta, c.tormenta);
        gl.uniform2f(U.uCamMerc, cam.mcX, cam.mcY);
        gl.uniform1f(U.uMercPorMetro, cam.u);
        gl.uniform2f(U.uFoco, cam.foco[0], cam.foco[1]);
        // El claro alrededor de lo que se mira: a zooms de trabajo; desde muy
        // alto (vista de la península) ya no hay parcela que proteger.
        // Claro hacia lo que se mira: a zooms de trabajo sí, desde muy alto no.
        gl.uniform1f(U.uHueco, 1 - suave(15000, 40000, cam.alt));
        gl.uniform1f(U.uRayo, est.rayo.intensidad);
        gl.uniform2f(U.uRayoPos, est.rayo.x - cam.camX, est.rayo.y - cam.camY);
        const g = est.precip;
        if (g && this._precipDe !== g) this._subirPrecip(g);
        gl.uniform1f(U.uHayPrecip, g ? 1 : 0);
        // El raster llega tarde: sus nubes aparecen en 2.5 s, no de golpe
        // (en la primera carga el cielo "parpadeaba" al llegar).
        gl.uniform1f(U.uPrecipMezcla, g ? suave(0, 2500, performance.now() - (est.precipDesde ?? 0)) : 0);
        if (g) gl.uniform4f(U.uPrecipCaja, g.lonMin, g.latMin, g.lonMax, g.latMax);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this._tex);
        gl.uniform1i(U.uRuido, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, g ? this._texPrecip : this._tex);
        gl.uniform1i(U.uPrecip, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.enableVertexAttribArray(this._aPos);
        gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
}

/** Un lienzo WebGL propio a media resolución. `detras`: el cielo, detrás
 *  del mapa; si no, las nubes vistas desde arriba, delante (bajo los
 *  marcadores). */
function crearLienzo(map, detras) {
    const lienzo = document.createElement('canvas');
    lienzo.className = detras ? 'cielo-fondo' : 'cielo-frente';
    lienzo.setAttribute('aria-hidden', 'true');
    Object.assign(lienzo.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '0',
        transition: 'opacity 400ms ease-out',
    });
    if (detras) map.getContainer().prepend(lienzo);
    else map.getCanvas().after(lienzo);
    const gl = lienzo.getContext('webgl', {
        alpha: !detras, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
        powerPreference: 'low-power',
    });
    let pintor = null;
    try { pintor = gl ? new PintorCielo(gl) : null; } catch (e) {
        // Sin cielo propio el mapa sigue con el de MapLibre; se deja dicho.
        console.warn('[cielo] no se pudo compilar el sombreador:', e?.message);
        pintor = null;
    }
    const perdido = (e) => { e.preventDefault(); pintor = null; };
    lienzo.addEventListener('webglcontextlost', perdido);
    return {
        disponible: () => Boolean(pintor),
        pintar(est, cam, visible, sombra = 0) {
            // Aparece y se va fundiéndose: el encendido seco era un parpadeo.
            const op = visible && pintor ? '1' : '0';
            if (lienzo.style.opacity !== op) lienzo.style.opacity = op;
            if (!visible || !pintor) return;
            // Media resolución de lo que dibuja el mapa (resolución dinámica
            // incluida): las nubes son suaves y así cuestan la cuarta parte.
            const r = (map.getPixelRatio?.() ?? window.devicePixelRatio ?? 1) * 0.5;
            const w = Math.max(1, Math.round(lienzo.clientWidth * r));
            const h = Math.max(1, Math.round(lienzo.clientHeight * r));
            if (lienzo.width !== w) lienzo.width = w;
            if (lienzo.height !== h) lienzo.height = h;
            gl.viewport(0, 0, w, h);
            if (!detras) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
            pintor.dibujar(est, cam, detras ? 0 : 1, sombra);
        },
        destruir() {
            lienzo.removeEventListener('webglcontextlost', perdido);
            try { pintor?.destruir(); } catch { /* contexto ya perdido */ }
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            lienzo.remove();
        },
    };
}

/** Capa custom VACÍA: solo toma de MapLibre la cámara de cada cuadro. */
class CapaCamara {
    constructor(alDibujar) {
        this.id = ID_NUBES;
        this.type = 'custom';
        this.renderingMode = '2d';
        this._alDibujar = alDibujar;
    }

    onAdd(map) { this.map = map; }

    render(_gl, options) { this._alDibujar(options); }
}

/**
 * La lluvia: gotas EN EL MUNDO, dibujadas en un lienzo 2D sobre el mapa.
 *
 * Reportado con captura: la primera versión era la "lluvia de GTA Trilogy"
 * — rayas y un velo gris PEGADOS a la cámara, que llovían igual estando
 * encima de las nubes que bajo un cielo despejado. Ahora, como en un juego:
 *
 *   · cada gota es un punto 3D (metros) en una caja alrededor de la cámara,
 *     que cae a 9 m/s con el viento de las nubes y se proyecta con la MISMA
 *     matriz que el mapa: al girar, inclinar o avanzar, la lluvia se queda
 *     en su sitio del mundo y da profundidad (cerca gruesa, lejos fina);
 *   · la caja va del suelo a la base de las nubes: con la cámara POR
 *     ENCIMA de las nubes no hay gotas;
 *   · llueve durante el chubasco del ciclo y según la precipitación del mes
 *     BAJO la cámara (el raster): zona seca, apenas; zona lluviosa, fuerte;
 *   · la lluvia arranca y para poco a poco: rampas de 45 s del chubasco, y
 *     al bajar la intensidad las gotas no se borran, terminan de caer;
 *   · al ras, una gota dentro de un edificio, un tronco o un puente no se
 *     dibuja (el mundo de colisión de utils/camaraSuelo.js).
 *
 * Sigue en un lienzo aparte, no en el mapa: animarla dentro obligaría a
 * redibujar el mapa entero 30 veces por segundo.
 */
function crearLluvia(map, estado) {
    const lienzo = document.createElement('canvas');
    lienzo.className = 'cielo-lluvia';
    lienzo.setAttribute('aria-hidden', 'true');
    Object.assign(lienzo.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%',
        pointerEvents: 'none', zIndex: '1',
    });
    map.getCanvasContainer().after(lienzo);
    const ctx = lienzo.getContext('2d');
    // Gotas en metros del marco del cielo (x al este, y al sur) y z sobre el
    // suelo.
    const gotas = [];
    let raf = 0;
    let ultimo = 0;

    const cuadro = (ts) => {
        raf = 0;
        const cam = estado.camaraActual();
        const intensidad = estado.lluviaLocal;
        const hayGotas = gotas.length > 0;
        if (!estado.activo || document.hidden || !cam || (!hayGotas && intensidad <= 0.01)) {
            ctx.clearRect(0, 0, lienzo.width, lienzo.height);
            gotas.length = 0;
            return;
        }
        // Con "reducir movimiento" del sistema: la lluvia se PINTA, quieta.
        const animar = !menosMovimiento();
        if (animar) raf = requestAnimationFrame(cuadro);
        if (animar && ts - ultimo < 1000 / FPS_LLUVIA - 2) return;
        const dt = animar ? Math.min(0.1, ultimo ? (ts - ultimo) / 1000 : 0.016) : 0;
        ultimo = ts;
        const W = cam.ancho; const H = cam.alto;
        if (lienzo.width !== W) lienzo.width = W;
        if (lienzo.height !== H) lienzo.height = H;

        // ── Dónde hay lluvia que ver ──────────────────────────────────────
        // Entre el suelo y la base de las nubes. Al ras, alrededor de la
        // cámara (35-140 m); desde arriba, la columna de lluvia de ABAJO, a
        // la distancia del suelo: así se ve igual que se ve la lluvia desde
        // un avión, rayas cortas y lentas que caen hacia el suelo, y al ras
        // rayas largas y rápidas que pasan por delante.
        const cerca = cam.alt < 150;
        const bajoNubes = cam.alt < BASE_NUBES_M;
        const dSuelo = cam.alt / Math.max(0.2, Math.cos((cam.pitch * Math.PI) / 180));
        const dMin = cerca ? 5 : Math.max(20, (cam.alt - BASE_NUBES_M) * 0.95);
        const dMax = cerca ? Math.min(140, Math.max(35, cam.alt * 1.2)) : dSuelo * 1.05;
        // Desde arriba la lluvia se reparte en toda la columna hasta el suelo:
        // hacen falta más gotas para que se lea (trazar 900 líneas cuesta poco).
        const meta = cerca
            ? Math.round(Math.min(TOPE_GOTAS, 40 + 480 * intensidad))
            : Math.round(Math.min(900, 80 + 820 * intensidad));
        const inv = cam.inv;
        const punto = (x, y, z) => {
            const w = inv[3] * x + inv[7] * y + inv[11] * z + inv[15];
            return [(inv[0] * x + inv[4] * y + inv[8] * z + inv[12]) / w,
                (inv[1] * x + inv[5] * y + inv[9] * z + inv[13]) / w,
                (inv[2] * x + inv[6] * y + inv[10] * z + inv[14]) / w];
        };
        // Las gotas NACEN dentro de lo que se ve: un punto de pantalla al azar,
        // llevado hacia atrás a una distancia al azar (más densas cerca).
        const nueva = (g) => {
            const nx = Math.random() * 2.2 - 1.1; const ny = Math.random() * 2.3 - 1.1;
            const a = punto(nx, ny, -1); const f = punto(nx, ny, 1);
            let dx = f[0] - a[0]; let dy = f[1] - a[1]; let dz = f[2] - a[2];
            const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
            let d = dMin + (dMax - dMin) * Math.random() ** (cerca ? 1.6 : 1);
            // Sin pasar del suelo ni de la base de las nubes.
            if (dz < 0) d = Math.min(d, (-cam.alt - a[2]) / dz);
            if (dz > 0) d = Math.min(d, (BASE_NUBES_M - cam.alt - a[2]) / dz);
            g.x = cam.camX + a[0] + dx * d; g.y = cam.camY + a[1] + dy * d;
            g.z = Math.min(BASE_NUBES_M, Math.max(0, cam.alt + a[2] + dz * d));
            g.d = d;
            return g;
        };
        while (gotas.length < meta) gotas.push(nueva({}));
        const e = cam.directa;
        const kx = 111_320 * Math.cos((cam.lngLat.lat * Math.PI) / 180);
        const vx = VIENTO[0] * 0.5; const vy = VIENTO[1] * 0.5;
        const buckets = [[], [], [], []]; // cerca, medio, lejos, vista desde arriba
        const descarte = { detras: 0, fuera: 0, solido: 0 };
        let pruebas = 0;
        const aLngLat = (x, y) => [cam.lngLat.lng + x / kx, cam.lngLat.lat - y / 110_574];
        for (let i = gotas.length - 1; i >= 0; i -= 1) {
            const g = gotas[i];
            g.x += vx * dt; g.y += vy * dt; g.z -= CAIDA_M_S * dt;
            // Llegó al suelo o se quedó lejos: si sobran gotas porque la lluvia
            // amaina, se retira —así para poco a poco—; si no, renace.
            if (g.z < 0 || Math.hypot(g.x - cam.camX, g.y - cam.camY) > dMax * 1.5) {
                if (gotas.length > meta) { gotas.splice(i, 1); continue; }
                nueva(g);
            }
            const x = g.x - cam.camX; const y = g.y - cam.camY; const z = g.z - cam.alt;
            const w1 = e[3] * x + e[7] * y + e[11] * z + e[15];
            if (w1 <= 0.5) { descarte.detras += 1; continue; }
            const dist = Math.hypot(x, y, z);
            // Estela = lo recorrido en la "exposición" de la vista: de cerca,
            // 70 ms (raya larga y rápida); de lejos, más, para que siga
            // leyéndose como lluvia y no como polvo.
            // Desde arriba, estela aún más larga: a un kilómetro la gota recorre
            // pocos píxeles y se leía como puntitos (la "lluvia lenta" que se
            // ve desde lo alto).
            const expo = cerca ? 0.07 * Math.max(1, Math.sqrt(dist / 20)) : 0.07 * Math.max(1, dist / 40);
            const x2 = x - vx * expo; const y2 = y - vy * expo; const z2 = z + CAIDA_M_S * expo;
            const w2 = e[3] * x2 + e[7] * y2 + e[11] * z2 + e[15];
            if (w2 <= 0.5) continue;
            const sx1 = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w1 + 1) * 0.5 * W;
            const sy1 = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w1) * 0.5 * H;
            if (sx1 < -20 || sx1 > W + 20 || sy1 < -40 || sy1 > H + 40) {
                descarte.fuera += 1;
                if (gotas.length <= meta) nueva(g); else gotas.splice(i, 1);
                continue;
            }
            const sx2 = ((e[0] * x2 + e[4] * y2 + e[8] * z2 + e[12]) / w2 + 1) * 0.5 * W;
            const sy2 = (1 - (e[1] * x2 + e[5] * y2 + e[9] * z2 + e[13]) / w2) * 0.5 * H;
            // PROFUNDIDAD: la gota no se ve si está dentro de algo sólido o si
            // hay un tronco, una copa, un edificio o un puente ENTRE ella y la
            // cámara (el problema 3 de la "lluvia de GTA": atravesaba techos).
            // Se prueba el tramo cámara→gota cada ~4 m, con tope por cuadro.
            if (estado.solidoEn && cerca && bajoNubes && dist < 90 && pruebas < 5000) {
                const n = Math.max(1, Math.ceil(dist / 4));
                let tapa = false;
                for (let k = 1; k <= n && !tapa; k += 1) {
                    const f = k / n;
                    const [lng, lat] = aLngLat(x * f, y * f);
                    tapa = estado.solidoEn(lng, lat, cam.alt + z * f);
                    pruebas += 1;
                }
                if (tapa) { descarte.solido += 1; continue; }
            }
            buckets[cerca ? (dist < 12 ? 0 : dist < 45 ? 1 : 2) : 3].push(sx1, sy1, sx2, sy2);
        }
        estado.gotasDibujadas = buckets.reduce((n, b) => n + b.length / 4, 0);
        estado.gotasTotal = gotas.length;
        estado.descarte = descarte;
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = estado.colores.gota;
        ctx.lineCap = 'round';
        // Translúcidas y finas: el agua deja ver lo de detrás. Blancas y
        // opacas es justo la "lluvia de leche" de GTA Trilogy.
        const GROSOR = [1.3, 0.9, 0.6];
        const ALFA = [0.34, 0.24, 0.16];
        const fuerza = 0.45 + 0.55 * Math.min(1, intensidad * 1.5);
        buckets.forEach((b, k) => {
            if (!b.length) return;
            ctx.beginPath();
            for (let i = 0; i < b.length; i += 4) { ctx.moveTo(b[i], b[i + 1]); ctx.lineTo(b[i + 2], b[i + 3]); }
            // Desde arriba la lluvia se ve contra el suelo claro: gris
            // pizarra y no el blanco azulado, que ahí desaparecía.
            ctx.strokeStyle = k === 3 ? estado.colores.gotaLejos : estado.colores.gota;
            ctx.lineWidth = k === 3 ? 1.4 : GROSOR[k];
            ctx.globalAlpha = (k === 3 ? 0.6 : ALFA[k]) * fuerza;
            ctx.stroke();
        });
        ctx.globalAlpha = 1;
    };

    return {
        despertar() { if (!raf) { ultimo = 0; raf = requestAnimationFrame(cuadro); } },
        destruir() { cancelAnimationFrame(raf); lienzo.remove(); },
    };
}

/**
 * Monta el cielo en `map`. `colores()` devuelve los tokens del tema
 * (--map-sky/-horizon/-fog/-nube/-tormenta/-lluvia). `opciones`:
 *   · solidoEn(lng, lat, h): si hay algo sólido ahí (la lluvia no se pinta
 *     dentro de edificios), ver utils/camaraSuelo.js;
 *   · alCambiarFondo(propio): el cielo lo pinta este módulo (sobra el de
 *     MapLibre) o no.
 */
export function crearCielo(map, colores, opciones = {}) {
    const montado = performance.now();
    const t0Reloj = Date.now();
    let camCache = null;
    const estado = {
        activo: false,
        clima: { cobertura: 0, lluvia: 0 },
        mm: null,
        // Precipitación BAJO la cámara (0..1), del raster.
        precipAqui: null,
        // Intensidad de la lluvia de gotas donde está la cámara (0..1).
        lluviaLocal: 0,
        solidoEn: opciones.solidoEn ?? null,
        colores: null,
        // El raster de precipitación como textura: bytes 0..255 = 0..250 mm.
        precip: null,
        // Desplazamiento acumulado por el viento (m) y "edad" de las formas.
        deriva: [0, 0],
        evol: 0,
        rayo: { intensidad: 0, x: 0, y: 0 },
        camaraActual: () => camCache?.valor ?? null,
        /** Dónde cae la cámara en cada octava del ruido, en doble precisión y
         *  reducido a 0..1 (en float32, millones de metros no distinguen un
         *  paso de otro y las nubes temblarían). */
        desfases(cam) {
            const cx = cam.camX - estado.deriva[0];
            const cy = cam.camY - estado.deriva[1];
            const out = new Float32Array(OCTAVAS.length * 2);
            OCTAVAS.forEach(([esc, a], i) => {
                const gx = (Math.cos(a) * cx - Math.sin(a) * cy) / esc;
                const gy = (Math.sin(a) * cx + Math.cos(a) * cy) / esc;
                out[i * 2] = gx - Math.floor(gx);
                out[i * 2 + 1] = gy - Math.floor(gy);
            });
            return out;
        },
        // La cámara de este cuadro: la inversa de la matriz de MapLibre en un
        // marco LOCAL a la cámara, en metros, en doble precisión.
        camara(m, options) {
            const mat = options?.defaultProjectionData?.mainMatrix;
            if (!mat) return null;
            const tr = m.transform;
            const clave = `${tr.center.lng},${tr.center.lat},${tr.zoom},${tr.pitch},${tr.bearing},${tr.width},${tr.height}`;
            if (camCache?.clave === clave) return camCache.valor;
            const alt = tr.getCameraAltitude?.();
            const ll = tr.getCameraLngLat?.();
            if (!Number.isFinite(alt) || !ll) return null;
            const mc = mercator(ll.lng, ll.lat, alt);
            // Escala FIJA (la de la península) y no la de la latitud de la
            // cámara. Con la de la cámara, el mundo de nubes (a ~9 000 km del
            // origen de Mercator) se re-escalaba cada vez que la cámara
            // cambiaba de latitud —y al ROTAR, la cámara orbita y cambia de
            // latitud—: las nubes resbalaban y seguían a la cámara (medido: el
            // suelo se movía 150 px y las nubes 184). Es el "efecto lluvia cum".
            const u = U_MUNDO;
            // La altura, en los mismos metros del marco.
            const altM = mc.z / u;
            const directa = new Matrix4().fromArray(mat)
                .multiply(new Matrix4().makeTranslation(mc.x, mc.y, mc.z))
                .multiply(new Matrix4().makeScale(u, u, u));
            const e = directa.clone().invert().elements;
            const punto = (x, z) => {
                const w = e[3] * x + e[7] + e[11] * z + e[15];
                return [0, 1, 2].map((i) => (e[i] * x + e[4 + i] + e[8 + i] * z + e[12 + i]) / w);
            };
            const rayoZ = (x) => {
                const a = punto(x, -1); const b = punto(x, 1);
                const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
                return d[2] / Math.hypot(...d);
            };
            const cen = mercator(tr.center.lng, tr.center.lat, 0);
            const valor = {
                inv: new Float32Array(e), directa: Float64Array.from(directa.elements), alt: altM,
                camX: mc.x / u, camY: mc.y / u, mcX: mc.x, mcY: mc.y, u, lngLat: ll,
                foco: [(cen.x - mc.x) / u, (cen.y - mc.y) / u],
                pitch: tr.pitch,
                // ¿Se ve cielo (o casi)? Una esquina de arriba mira hacia arriba.
                veCielo: Math.max(rayoZ(-1), rayoZ(1)) > -0.08,
                ancho: tr.width, alto: tr.height,
            };
            camCache = { clave, valor };
            return valor;
        },
    };

    const leerColores = () => {
        const c = colores();
        const nube = aRgb(c.nube);
        estado.colores = {
            cenit: aRgb(c.sky), horizonte: aRgb(c.horizon), niebla: aRgb(c.fog),
            nube, panza: nube.map((v, i) => v * [0.7, 0.74, 0.82][i]), tormenta: aRgb(c.tormenta),
            gota: c.lluvia, gotaLejos: c.tormenta,
        };
    };
    leerColores();

    const fondo = crearLienzo(map, true);
    const frente = crearLienzo(map, false);
    const lluvia = crearLluvia(map, estado);

    // ── Pintar: al dibujarse el mapa (misma cámara, sin desfase) y solo, a
    // FPS_CIELO, para que las nubes se muevan con el mapa quieto. ──────────
    const pintar = () => {
        const cam = estado.camaraActual();
        if (!cam) return false;
        const on = estado.activo;
        const verCielo = on && cam.veCielo;
        // Delante: nubes por debajo de la cámara (desde lo alto o inclinada) y
        // las sombras en el suelo con la cámara inclinada.
        const sombra = suave(35, 60, cam.pitch);
        const verFrente = on && (cam.alt > LAMINAS[0] || sombra > 0);
        fondo.pintar(estado, cam, verCielo);
        frente.pintar(estado, cam, verFrente, sombra);
        return verCielo || verFrente;
    };
    let raf = 0; let ultimo = 0; let acelSuave = 1;
    const cuadro = (ts) => {
        raf = 0;
        if (!estado.activo || document.hidden) return;
        const dt = ultimo ? Math.min(0.1, (ts - ultimo) / 1000) : 0;
        if (ultimo && ts - ultimo < 1000 / FPS_CIELO - 2) { raf = requestAnimationFrame(cuadro); return; }
        ultimo = ts;
        const cam = estado.camaraActual();
        // La aceleración sigue a la altura con retardo (~2 s): al hacer zoom
        // las nubes no cambian de ritmo de golpe.
        acelSuave += (aceleracion(cam?.alt ?? 1000) - acelSuave) * Math.min(1, dt / 2);
        const acel = acelSuave;
        estado.deriva[0] += VIENTO[0] * acel * dt;
        estado.deriva[1] += VIENTO[1] * acel * dt;
        estado.evol += 0.0004 * acel * dt;
        rayos(ts);
        if (pintar() && !menosMovimiento()) raf = requestAnimationFrame(cuadro);
        else ultimo = 0;
    };
    const despertar = () => { if (!raf && estado.activo) raf = requestAnimationFrame(cuadro); };
    const tap = new CapaCamara((options) => {
        estado.camara(map, options);
        pintar();
        despertar();
    });

    // ── Relámpagos: en chubasco, cada 3-9 s un destello doble cerca de lo
    // que se mira (el shader solo lo enseña donde hay núcleo de tormenta).
    let proximoRayo = 0; let inicioRayo = -1;
    function rayos(ts) {
        const tormenta = estado.clima.lluvia * (0.4 + 0.6 * (estado.precipAqui ?? 0.5));
        if (tormenta < 0.3 || menosMovimiento()) { estado.rayo.intensidad = 0; return; }
        if (!proximoRayo) proximoRayo = ts + 3000 + Math.random() * 6000;
        if (ts >= proximoRayo) {
            const cam = estado.camaraActual();
            if (cam) {
                const r = Math.max(4000, cam.alt * 1.2);
                estado.rayo.x = cam.camX + cam.foco[0] + (Math.random() - 0.5) * r * 2;
                estado.rayo.y = cam.camY + cam.foco[1] + (Math.random() - 0.5) * r * 2;
            }
            inicioRayo = ts;
            proximoRayo = ts + (3000 + Math.random() * 6000) / tormenta;
        }
        const t = ts - inicioRayo;
        // Dos golpes: 0-90 ms y 170-300 ms.
        estado.rayo.intensidad = inicioRayo < 0 ? 0
            : t < 90 ? 1 - t / 90 : t > 170 && t < 300 ? 0.7 * (1 - (t - 170) / 130) : 0;
    }

    const montar = () => {
        if (!map.style?._loaded) return;
        if (!map.getLayer(ID_NUBES)) map.addLayer(tap);
    };
    const desmontar = () => { if (map.getLayer(ID_NUBES)) map.removeLayer(ID_NUBES); };

    // La precipitación BAJO la cámara, del raster (para la lluvia y los rayos).
    const precipEn = (lng, lat) => {
        const g = estado.precip;
        if (!g) return null;
        const fx = (lng - g.lonMin) / (g.lonMax - g.lonMin);
        const fy = (lat - g.latMin) / (g.latMax - g.latMin);
        if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return null;
        const x = Math.min(g.ancho - 1, Math.round(fx * g.ancho - 0.5));
        const y = Math.min(g.alto - 1, Math.round(fy * g.alto - 0.5));
        return g.bytes[y * g.ancho + x] / 255;
    };

    // El reloj del clima: cada segundo, aritmética barata.
    const tic = () => {
        if (!estado.activo) return;
        estado.clima = climaDelCiclo(Date.now(), estado.mm, t0Reloj);
        const cam = estado.camaraActual();
        // Lo que llueve donde se MIRA (al ras es donde está la cámara).
        const mira = cam ? map.getCenter() : null;
        estado.precipAqui = mira ? precipEn(mira.lng, mira.lat) : null;
        // Llueve durante el chubasco, más donde el mes es más lluvioso; y se
        // acerca a ese valor poco a poco (~7 s): nunca se corta de golpe.
        const meta = estado.clima.lluvia * suave(0.1, 0.5, estado.precipAqui ?? (estado.mm ?? 50) / 250);
        estado.lluviaLocal += (meta - estado.lluviaLocal) * 0.15;
        if (estado.lluviaLocal < 0.005 && meta === 0) estado.lluviaLocal = 0;
        if (estado.lluviaLocal > 0.01) lluvia.despertar();
        despertar();
    };
    const reloj = setInterval(tic, 1000);
    const alVisibilidad = () => { if (!document.hidden) despertar(); };
    document.addEventListener('visibilitychange', alVisibilidad);
    map.on('style.load', montar);

    return {
        fijarActivo(v) {
            if (v === estado.activo) return;
            estado.activo = v;
            if (v) { tic(); montar(); } else { desmontar(); estado.clima = { cobertura: 0, lluvia: 0 }; pintar(); }
            // Con cielo propio, MapView quita el de MapLibre (lo taparía).
            opciones.alCambiarFondo?.(v && fondo.disponible());
            lluvia.despertar();
            map.triggerRepaint();
        },
        fijarPrecipitacion(mm) {
            estado.mm = Number.isFinite(mm) ? mm : null;
            tic();
        },
        /** El raster de precipitación (utils/gisRasterDatos.js, `grid`). */
        fijarGrilla(grid) {
            if (!grid?.valores) return;
            const bytes = new Uint8Array(grid.ancho * grid.alto);
            for (let i = 0; i < bytes.length; i += 1) {
                const v = grid.valores[i];
                bytes[i] = v == null ? 0 : Math.round(Math.min(1, Math.max(0, v / 250)) * 255);
            }
            estado.precipDesde = performance.now();
            estado.precip = {
                bytes, ancho: grid.ancho, alto: grid.alto,
                lonMin: grid.lonMin, latMin: grid.latMin,
                lonMax: grid.lonMin + grid.ancho * grid.res, latMax: grid.latMin + grid.alto * grid.res,
            };
            tic();
        },
        recolorear() { leerColores(); pintar(); },
        usaFondoPropio: () => estado.activo && fondo.disponible(),
        /** La cámara del último cuadro (pruebas del arnés). */
        camara: () => estado.camaraActual(),
        /** Para el pulso de rendimiento y las pruebas del arnés. */
        estado: () => ({
            ...estado.clima, local: estado.lluviaLocal, precipAqui: estado.precipAqui, mm: estado.mm,
            gotas: [estado.gotasDibujadas, estado.gotasTotal], activo: estado.activo,
            montadoMs: performance.now() - montado, deriva: [...estado.deriva],
            precipCaja: estado.precip && [estado.precip.lonMin, estado.precip.latMin, estado.precip.lonMax, estado.precip.latMax, estado.precip.ancho, estado.precip.alto],
        }),
        destruir() {
            clearInterval(reloj);
            cancelAnimationFrame(raf);
            document.removeEventListener('visibilitychange', alVisibilidad);
            map.off('style.load', montar);
            lluvia.destruir();
            fondo.destruir();
            frente.destruir();
            try { desmontar(); } catch { /* mapa ya destruido */ }
        },
    };
}
