// Copiado del mapa viejo (frontend/src/utils/cieloCapa.js) sin cambios de fondo: nubes en láminas,
// lluvia en la GPU por cascadas, rayos en chubasco. MapaVivo.jsx lo monta (colores del tema y la
// lluvia del ráster de precipitación).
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
import { BRUMA } from './bruma';
import { GAMA } from './gama';
import { gobierno } from './gobernador.js';
import { holgura } from './recursos';

// «Reducir movimiento» de Preferencias (clase sin-movimiento) o del sistema.
const menosMovimiento = () => document.documentElement.classList.contains('sin-movimiento') || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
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
// Cobertura máxima: desde abajo el cielo puede cerrarse; vista desde arriba,
// como mucho ~55 %: un temporal no esconde el mapa de quien trabaja en él.
const TOPE_COB_CIELO = 0.95;
const TOPE_COB_ARRIBA = 0.62;
const PERIODO_MS = 6 * 60 * 1000;
const SIN_LLUVIA_AL_ENTRAR_MS = 60 * 1000;
// Rampas largas: el chubasco llega y se va poco a poco.
const RAMPA_LLUVIA_MS = 45 * 1000;
const RAMPA_NUBES_MS = 45 * 1000;
const FPS_CIELO = 24;
// Teléfono (iPhone X): 20 cps, densidad de píxel 1 y la mitad de gotas: la lluvia cuesta casi nada.
const FPS_LLUVIA = GAMA.tactil ? 20 : 30;
// Medido en SwiftShader en pleno chubasco: con las alfas de las capas (0.36-0.55) las rayas de 1 px
// salían a ~9 % de opacidad y no se distinguían del suelo; estos dos factores las llevan a «finas pero legibles».
const ALFA_LLUVIA = 1.7;
const ANCHO_LLUVIA = 1.3;
const GOTAS_FACTOR = GAMA.tactil ? 0.5 : 1;
// Viento (m/s, x al este, y al SUR — el marco de Mercator).
const VIENTO = [7, 2.5];

// ── Lluvia: cajas de gotas en CASCADA, como en los juegos ──────────────────
// Cada capa es una caja de gotas alrededor de la cámara que cubre una BANDA
// de distancia (≈ 0.15-0.5 × su lado), igual que las cascadas de sombra.
// La caída es por capa: 9 m/s reales solo en la de al lado; cuanto más
// lejos, más rápida, para que en PANTALLA siempre se vea caer. Reportado:
// "cuando estoy alto la lluvia se queda suspendida, al ras sí tiene
// animación" — a 2 km, 9 m/s son ~4 px por segundo. Con esto, de 2 600
// px/s (al lado) a ~180 px/s (a kilómetros). El viento, en la misma
// proporción: la inclinación de la lluvia es igual en todas las capas.
export const CAPAS_LLUVIA = [
    { lado: 12, caida: 9, alfa: 0.55, ancho: 1.8, n: 2400 },
    { lado: 36, caida: 11, alfa: 0.5, ancho: 1.5, n: 3000 },
    { lado: 110, caida: 20, alfa: 0.45, ancho: 1.3, n: 3200 },
    { lado: 330, caida: 40, alfa: 0.42, ancho: 1.2, n: 3200 },
    { lado: 1000, caida: 85, alfa: 0.4, ancho: 1.1, n: 3200 },
    { lado: 3000, caida: 190, alfa: 0.38, ancho: 1.1, n: 2400 },
    { lado: 9000, caida: 450, alfa: 0.36, ancho: 1.1, n: 4000 },
    { lado: 27000, caida: 1100, alfa: 0.36, ancho: 1.1, n: 4000 },
];
export const PARTICULAS_MAX = 4000;
// Tiempo de "exposición" de la estela (s): cuánto recorre la gota en la raya.
const EXPO_LLUVIA = 0.045;
// Por encima de esto no hay gotas (desde tan alto manda el radar de nubes).
const ALT_MAX_LLUVIA = 14000;
const VISIBILIDAD_LLUVIA_M = 2500;

const modPos = (a, m) => ((a % m) + m) % m;

/**
 * Las capas de lluvia activas para una cámara. Puro (pruebas de mesa).
 *   altSuelo: altura de la cámara sobre el suelo (m); pitch (°);
 *   foco [x, y]: lo que se mira, relativo a la cámara (m, y al sur);
 *   camX, camY: la cámara en el marco del cielo (m, doble precisión);
 *   tanV: tan(fov/2) vertical; aspecto: ancho/alto; t: reloj de la lluvia (s).
 * Por capa: la caja (lado xy, alto, base z RELATIVA a la cámara), su centro
 * (relativo a la cámara) y el desfase que la ANCLA al mundo: la gota i está
 * en `centro + mod(semilla·lado + desfase, lado) − lado/2`, y como el desfase
 * resta la posición de la cámara en doble precisión, al moverse la cámara la
 * gota se queda en su sitio del mundo (sale por un borde y entra por el
 * opuesto, lejos y desvanecida). Nada de "nacer" en la pantalla: eso era la
 * lluvia que seguía a la cámara.
 */
export function capasLluvia({ altSuelo, pitch, foco, camX, camY, tanV, aspecto, t }) {
    const techo = BASE_NUBES_M;
    if (!(altSuelo < ALT_MAX_LLUVIA)) return [];
    const encima = altSuelo > techo;
    const cosP = Math.max(0.2, Math.cos((pitch * Math.PI) / 180));
    // Distancias a las que hay lluvia que ver: desde la base de las nubes (o
    // la cámara, si está dentro) hasta el suelo que se ve. Dentro de la
    // lluvia, como mucho 2.5 km: bajo un chubasco no se ve más lejos.
    const dMin = Math.max(0, altSuelo - techo);
    const dMax = encima ? (altSuelo / cosP) * 1.6 : VISIBILIDAD_LLUVIA_M;
    const lf = Math.hypot(foco[0], foco[1]);
    const adelante = lf > 1 ? [foco[0] / lf, foco[1] / lf] : [0, 0];
    const out = [];
    CAPAS_LLUVIA.forEach((c, k) => {
        const L = c.lado;
        const bandaMin = k === 0 ? 0 : 0.15 * L;
        if (0.5 * L <= dMin || bandaMin >= dMax) return;
        // Alto: la columna de lluvia (suelo → base de las nubes) o la caja.
        const Z = Math.min(L, techo);
        const zc = Math.min(Math.max(altSuelo, Z / 2), techo - Z / 2);
        const zBase = zc - Z / 2 - altSuelo;
        // Planta: dentro de la lluvia, la caja de la banda, corrida hacia
        // donde se mira (lo de atrás no se ve). Desde encima, la huella de
        // lo que se ve alrededor del punto mirado: con la caja entera de la
        // banda, 4 000 gotas en 9 km dejaban ~90 en pantalla.
        const B = encima ? Math.min(L, Math.max(600, 3.2 * (altSuelo / cosP) * tanV * Math.max(1, aspecto))) : L;
        const centro = encima ? [foco[0], foco[1]] : [adelante[0] * 0.3 * L, adelante[1] * 0.3 * L];
        const r = c.caida / 9;
        const vel = [VIENTO[0] * 0.5 * r, VIENTO[1] * 0.5 * r, -c.caida];
        out.push({
            k, lado: L, caja: B, alto: Z, zBase, centro, vel,
            desfase: [
                modPos(vel[0] * t - (camX + centro[0]) + B / 2, B),
                modPos(vel[1] * t - (camY + centro[1]) + B / 2, B),
                modPos(vel[2] * t - (altSuelo + zBase), Z),
            ],
            dentro: bandaMin, alfa: c.alfa, ancho: c.ancho, n: Math.min(PARTICULAS_MAX, c.n),
        });
    });
    return out;
}

/** Dónde está (relativo a la cámara) la gota de semilla `s` [0..1)³ de una
 *  capa de `capasLluvia` — lo mismo que hace el sombreador (pruebas). */
export function gotaDeCapa(capa, s) {
    return [
        modPos(s[0] * capa.caja + capa.desfase[0], capa.caja) - capa.caja / 2 + capa.centro[0],
        modPos(s[1] * capa.caja + capa.desfase[1], capa.caja) - capa.caja / 2 + capa.centro[1],
        capa.zBase + modPos(s[2] * capa.alto + capa.desfase[2], capa.alto),
    ];
}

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
    // SIMDES (client): un poco más de nubes de base (pedido: «anexa un poquito más de nubes»); era 0.12.
    // (0.22 tapaba la vista de lejos en un chubasco: a z10 Mérida quedaba bajo un banco blanco.)
    const base = 0.17 + 0.3 * lluviaMes;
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
// El campo de nubes y la precipitacion, COMPARTIDOS por las nubes (FRAG) y
// la lluvia (VERT_LLUVIA): la lluvia cae justo bajo las nubes que se ven.
// Sin acentos: GLSL ES 1.0 solo admite ASCII.
const GLSL_CAMPO = `
uniform vec2 uO[5];
uniform vec2 uEvol;
uniform float uFino;
uniform float uCob;
uniform float uTopeCob;
uniform float uTorm;
uniform sampler2D uRuido;
uniform sampler2D uPrecip;
uniform float uHayPrecip;
uniform float uPrecipMezcla;
uniform vec4 uPrecipCaja;
uniform vec2 uCamMerc;
uniform float uMercPorMetro;
uniform float uNubes;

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
`;

const FRAG = `
precision highp float;
varying vec2 vNdc;
uniform mat4 uInv;
uniform float uAlt;
uniform float uTormCielo;
uniform float uModo;
uniform float uSombra;
uniform vec3 uCenit;
uniform vec3 uHorizonte;
uniform vec3 uNiebla;
uniform vec3 uNube;
uniform vec3 uPanza;
uniform vec3 uTormenta;
uniform vec2 uFoco;
uniform float uHueco;
uniform float uRayo;
uniform vec2 uRayoPos;
uniform vec2 uBruma;
const float BASE = ${LAMINAS[0].toFixed(1)};
const float PASO = ${(LAMINAS[1] - LAMINAS[0]).toFixed(1)};
const float ENCOGE = ${ENCOGE.toFixed(3)};
const float PISO_ALTO = ${PISO_ALTO.toFixed(1)};
const float PISO_MEDIO = ${PISO_MEDIO.toFixed(1)};
const float TOPE = ${TOPE_CUMULOS.toFixed(1)};
const int PASOS = 7;
// Sol del noroeste, alto: direccion horizontal de las sombras (y al sur).
const vec2 SOL_H = vec2(-0.82, -0.57);

${GLSL_CAMPO}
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

    // Sin nubes (preferencia): queda el cielo solo.
    acc *= uNubes; al *= uNubes;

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
        // La bruma del suelo (mapa/bruma.js) ya cubre lo lejano: una sombra encima lo oscurecería, y se vería una costura con el cielo.
        float s = cubre(e, 0.02, 0.12) * (0.1 + 0.12 * uTorm * prS) * uSombra * uNubes * step(d.z, 0.0)
                * (1.0 - smoothstep(max(15000.0, uAlt * 1.5), max(60000.0, uAlt * 4.0), length(p)))
                * (1.0 - smoothstep(uBruma.x, uBruma.y, length(vec3(o.xy + d.xy * t, uAlt))));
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

// ── Lo que comparten los pintores (cielo y lluvia) ──────────────────────
const NOMBRES_CAMPO = ['uO', 'uEvol', 'uFino', 'uCob', 'uTopeCob', 'uTorm', 'uRuido', 'uPrecip', 'uHayPrecip',
    'uPrecipCaja', 'uPrecipMezcla', 'uCamMerc', 'uMercPorMetro', 'uNubes'];

function compilar(gl, vert, frag) {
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
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vert));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
}

/** La textura de ruido y la de precipitación de un contexto. */
function texturasCampo(gl) {
    const { datos, lado } = ruidoTileable();
    const ruido = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, ruido);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, lado, lado, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, datos);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const precip = gl.createTexture();
    let precipDe = null;
    return {
        ruido,
        precip,
        subirPrecip(g) {
            if (!g || precipDe === g) return;
            gl.bindTexture(gl.TEXTURE_2D, precip);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, g.ancho, g.alto, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, g.bytes);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            precipDe = g;
        },
        destruir() { gl.deleteTexture(ruido); gl.deleteTexture(precip); },
    };
}

/** Los uniforms del campo de nubes (GLSL_CAMPO), iguales para todos. Deja el
 *  ruido en la unidad 0 y la precipitación en la 1. */
function fijarCampo(gl, U, tex, est, cam, topeCob) {
    gl.uniform2fv(U.uO, est.desfases(cam));
    gl.uniform2f(U.uEvol, est.evol, est.evol * 0.61);
    gl.uniform1f(U.uFino, 1 - suave(6000, 30000, cam.alt));
    // SIMDES (client): desde muy alto (la península entera) eran tantas nubes que estorbaban
    // (pedido). Se adelgazan con la altura: de cerca igual que antes, desde arriba un poco menos (pidió «tantito» más que la primera rebaja).
    const lejos = suave(20000, 150000, cam.alt);
    gl.uniform1f(U.uCob, est.clima.cobertura * (1 - 0.4 * lejos));
    gl.uniform1f(U.uTopeCob, topeCob * (1 - 0.32 * lejos));
    gl.uniform1f(U.uTorm, est.clima.lluvia);
    gl.uniform2f(U.uCamMerc, cam.mcX, cam.mcY);
    gl.uniform1f(U.uMercPorMetro, cam.u);
    // "Nubes y lluvia" apagado en Ajustes avanzados: el cielo sigue, sin nubes.
    gl.uniform1f(U.uNubes, est.nubes === false ? 0 : 1);
    const g = est.precip;
    tex.subirPrecip(g);
    gl.uniform1f(U.uHayPrecip, g ? 1 : 0);
    // El raster llega tarde: sus nubes aparecen en 2.5 s, no de golpe
    // (en la primera carga el cielo "parpadeaba" al llegar).
    gl.uniform1f(U.uPrecipMezcla, g ? suave(0, 2500, performance.now() - (est.precipDesde ?? 0)) : 0);
    if (g) gl.uniform4f(U.uPrecipCaja, g.lonMin, g.latMin, g.lonMax, g.latMax);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.ruido);
    gl.uniform1i(U.uRuido, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, g ? tex.precip : tex.ruido);
    gl.uniform1i(U.uPrecip, 1);
}

/** El que pinta el cielo en un contexto WebGL propio (fondo o frente). */
class PintorCielo {
    constructor(gl) {
        this.gl = gl;
        const p = compilar(gl, VERT, FRAG);
        this._prog = p;
        this._u = {};
        for (const n of [...NOMBRES_CAMPO, 'uInv', 'uAlt', 'uTormCielo', 'uModo', 'uSombra',
            'uCenit', 'uHorizonte', 'uNiebla', 'uNube', 'uPanza', 'uTormenta', 'uFoco', 'uHueco', 'uRayo', 'uRayoPos', 'uBruma']) {
            this._u[n] = gl.getUniformLocation(p, n);
        }
        this._aPos = gl.getAttribLocation(p, 'aPos');
        this._buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        this._tex = texturasCampo(gl);
    }

    destruir() {
        const { gl } = this;
        gl.deleteProgram(this._prog);
        gl.deleteBuffer(this._buf);
        this._tex.destruir();
    }

    dibujar(est, cam, modo, sombra) {
        const { gl } = this;
        const U = this._u;
        const c = est.colores;
        gl.useProgram(this._prog);
        gl.uniformMatrix4fv(U.uInv, false, cam.inv);
        gl.uniform1f(U.uAlt, cam.alt);
        // Vistas desde arriba, como mucho ~55 % de cielo tapado: un temporal
        // no puede esconder el mapa entero de quien trabaja en él.
        fijarCampo(gl, U, this._tex, est, cam, modo === 0 ? TOPE_COB_CIELO : TOPE_COB_ARRIBA);
        gl.uniform1f(U.uTormCielo, est.lluviaLocal);
        gl.uniform1f(U.uModo, modo);
        gl.uniform1f(U.uSombra, sombra);
        gl.uniform3fv(U.uCenit, c.cenit);
        gl.uniform3fv(U.uHorizonte, c.horizonte);
        gl.uniform3fv(U.uNiebla, c.niebla);
        gl.uniform3fv(U.uNube, c.nube);
        gl.uniform3fv(U.uPanza, c.panza);
        gl.uniform3fv(U.uTormenta, c.tormenta);
        gl.uniform2f(U.uFoco, cam.foco[0], cam.foco[1]);
        // El claro alrededor de lo que se mira: a zooms de trabajo; desde muy
        // alto (vista de la península) ya no hay parcela que proteger.
        // Claro hacia lo que se mira: a zooms de trabajo sí, desde muy alto no.
        gl.uniform1f(U.uHueco, 1 - suave(15000, 40000, cam.alt));
        gl.uniform1f(U.uRayo, est.rayo.intensidad);
        gl.uniform2f(U.uRayoPos, est.rayo.x - cam.camX, est.rayo.y - cam.camY);
        gl.uniform2f(U.uBruma, BRUMA.uBruma.value.x, BRUMA.uBruma.value.y);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.enableVertexAttribArray(this._aPos);
        gl.vertexAttribPointer(this._aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
}

// Tras perder el contexto, cuánto esperar para volver a crear el lienzo.
const REINTENTO_CONTEXTO_MS = 2000;

/**
 * Un lienzo WebGL que SOBREVIVE a perder su contexto. Reportado: "al
 * calcular y trazar, las nubes y la lluvia desaparecen para siempre y hay
 * que recargar". Medido: el navegador tiene un tope de contextos WebGL
 * (~16) y, al abrir más (los mini-mapas de Mis Parcelas, el del detalle),
 * mata los más viejos — los del cielo — y NO los devuelve nunca, aunque
 * esos mapas se cierren. Antes el pintor quedaba en null para siempre.
 * Ahora, al siguiente cuadro que lo necesite (y no antes de 2 s, para no
 * pelear por el tope), se cambia el lienzo muerto por uno nuevo en el mismo
 * sitio del DOM, con su propio pintor.
 *   · colocar(lienzo): lo mete en el DOM la primera vez;
 *   · crearPintor(gl): el pintor para ese contexto (puede lanzar).
 * `vivo()` → { lienzo, gl, pintor } o null (sin contexto ahora mismo).
 */
function lienzoRecuperable({ clase, estilo, opcionesGl, colocar, crearPintor }) {
    let lienzo = null; let gl = null; let pintor = null;
    let muerto = false; let desde = 0;
    const alPerder = (e) => {
        e.preventDefault();
        pintor = null; muerto = true; desde = performance.now();
    };
    const crear = () => {
        const nuevo = document.createElement('canvas');
        nuevo.className = clase;
        nuevo.setAttribute('aria-hidden', 'true');
        Object.assign(nuevo.style, estilo);
        if (lienzo) {
            nuevo.style.opacity = lienzo.style.opacity;
            lienzo.removeEventListener('webglcontextlost', alPerder);
            lienzo.replaceWith(nuevo);
        } else {
            colocar(nuevo);
        }
        lienzo = nuevo;
        lienzo.addEventListener('webglcontextlost', alPerder);
        gl = lienzo.getContext('webgl', opcionesGl);
        muerto = false;
        try { pintor = gl ? crearPintor(gl) : null; } catch (e) {
            console.warn(`[cielo] no se pudo compilar el sombreador (${clase}):`, e?.message);
            pintor = null;
        }
    };
    // SIMDES (client): AL PRIMER USO, no al montarse. Antes los tres lienzos del cielo pedían su contexto WebGL de
    // entrada aunque no se fueran a ver (satélite desde arriba: el fondo nunca; noviembre: la lluvia casi nunca), y
    // cada mapa que nacía costaba 4 contextos. Una vez creado se QUEDA: pasar de 2D a 3D no lo crea ni lo destruye
    // (pedido: «si no se ve no se dibuja, pero precargado, que no empiece de cero»). Tras un rato sin verse se
    // ENCOGE a 1×1 (suelta casi toda su memoria y conserva contexto y shaders); al volver a verse se agranda.
    let reposo = 0;
    return {
        lienzo: () => lienzo,
        /** El pintor listo: lo crea la primera vez y lo revive si murió hace rato. */
        vivo() {
            clearTimeout(reposo); reposo = 0;
            if (!lienzo || (muerto && performance.now() - desde > REINTENTO_CONTEXTO_MS)) crear();
            return pintor ? { lienzo, gl, pintor } : null;
        },
        /** Dejó de verse: si sigue así un rato, se encoge (más pronto si el equipo va justo: recursos.js). */
        descansar() {
            if (!lienzo || reposo || lienzo.width <= 1) return;
            reposo = setTimeout(() => { reposo = 0; if (lienzo) { lienzo.width = 1; lienzo.height = 1; } }, 10_000 + 20_000 * holgura());
        },
        // Sin crear todavía cuenta como disponible: se creará al hacer falta (el mapa ya probó que hay WebGL).
        disponible: () => !lienzo || Boolean(pintor) || muerto,
        destruir() {
            clearTimeout(reposo);
            if (!lienzo) return;
            lienzo.removeEventListener('webglcontextlost', alPerder);
            try { pintor?.destruir(); } catch { /* contexto ya perdido */ }
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            lienzo.remove();
        },
    };
}

/** Un lienzo WebGL propio a media resolución. `detras`: el cielo, detrás
 *  del mapa; si no, las nubes vistas desde arriba, delante (bajo los
 *  marcadores). */
function crearLienzo(map, detras) {
    const base = lienzoRecuperable({
        clase: detras ? 'cielo-fondo' : 'cielo-frente',
        estilo: {
            position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '0',
            transition: 'opacity 400ms ease-out',
        },
        opcionesGl: {
            alpha: !detras, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
            powerPreference: 'low-power',
        },
        // Delante: SIEMPRE después de la lluvia (si existe), se cree antes una u otra (ahora nacen al primer uso).
        colocar: (l) => (detras ? map.getContainer().prepend(l) : (map.getContainer().querySelector('.cielo-lluvia') ?? map.getCanvas()).after(l)),
        crearPintor: (gl) => new PintorCielo(gl),
    });
    return {
        disponible: base.disponible,
        pintar(est, cam, visible, sombra = 0) {
            const v = visible ? base.vivo() : null;
            const lienzo = base.lienzo();
            if (!lienzo) return; // todavía no hizo falta: ni se crea
            // Aparece y se va fundiéndose: el encendido seco era un parpadeo.
            const op = v ? '1' : '0';
            if (lienzo.style.opacity !== op) lienzo.style.opacity = op;
            if (!v) { base.descansar(); return; }
            const { gl, pintor } = v;
            // Media resolución de lo que dibuja el mapa (resolución dinámica
            // incluida): las nubes son suaves y así cuestan la cuarta parte.
            // SIMDES (client): en gama media, a un tercio (las nubes son difusas; medido: costaban ~10 fps).
            // Tamaño FIJO (antes 0.22 en gesto / 0.34 quieto): reasignar lienzo.width al empezar y terminar cada
            // gesto realoja el búfer y, en WebKit, podía mostrar un cuadro vacío (destello de las nubes de delante).
            const r = (map.getPixelRatio?.() ?? window.devicePixelRatio ?? 1) * 0.28;
            const w = Math.max(1, Math.round(lienzo.clientWidth * r));
            const h = Math.max(1, Math.round(lienzo.clientHeight * r));
            if (lienzo.width !== w) lienzo.width = w;
            if (lienzo.height !== h) lienzo.height = h;
            gl.viewport(0, 0, w, h);
            if (!detras) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
            pintor.dibujar(est, cam, detras ? 0 : 1, sombra);
        },
        destruir: base.destruir,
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
 * La lluvia: partículas SIN ESTADO en la GPU, en cajas en cascada alrededor
 * de la cámara (capasLluvia), como la lluvia de los juegos. Reportado, con
 * capturas, sobre la versión anterior (gotas en un canvas 2D):
 *
 *   · "se mueve con la cámara": las gotas NACÍAN en puntos al azar de la
 *     pantalla cada vez que salían de ella. Ahora cada gota es un punto fijo
 *     del mundo que cae (anclado en doble precisión, ver capasLluvia).
 *   · "desde lo alto se queda suspendida": caía a 9 m/s reales, y a 2 km
 *     eso son ~4 px por segundo. Ahora cada banda de distancia cae a su
 *     ritmo: siempre se ve caer.
 *   · "llueve por encima de las nubes": el lienzo de la lluvia iba ENCIMA
 *     del de las nubes vistas desde arriba. Ahora va debajo, y solo hay
 *     gotas entre el suelo y la base de las nubes.
 *   · "gotas 3D, opacas": ahora son rayas de ~1 px con la cabeza marcada y
 *     la cola que se desvanece, translúcidas (alfa 0.2-0.34).
 *   · Estela de CÁMARA (el "efecto relativista" de los juegos): la cola se
 *     proyecta también con la cámara del cuadro anterior, así que al girar o
 *     avanzar las rayas se estiran en la dirección del movimiento, y se
 *     aclaran lo que se alargan (la misma agua repartida en más píxeles).
 *   · Dónde llueve: bajo las nubes de tormenta del MISMO campo que pinta las
 *     nubes (GLSL_CAMPO) y según el raster de precipitación: se ve llover
 *     justo bajo los núcleos oscuros, y en zona seca, no.
 *   · Al ras, no atraviesa techos, copas ni puentes: un mapa de alturas de lo
 *     sólido horneado desde arriba (colisionSuelo.hornearColumnas), y cada
 *     gota comprueba el tramo gota→cámara en 14 muestras.
 *
 * Costo: la CPU solo pone uniforms (nada por gota); la GPU mueve ≤ 16 000
 * vértices a 30 cps en su propio lienzo, sin redibujar el mapa.
 */
const VERT_LLUVIA = `
precision highp float;
attribute vec4 aSem;
attribute vec2 aEsq;
uniform mat4 uVP;
uniform mat4 uVPPrev;
uniform vec3 uDeltaCam;
uniform float uMezclaPrev;
uniform vec3 uCaja;
uniform vec2 uCentro;
uniform vec3 uOff;
uniform vec3 uSemCapa;
uniform vec3 uVel;
uniform float uExpo;
uniform float uDentro;
uniform float uLado;
uniform float uAlfa;
uniform float uAncho;
uniform vec2 uPantalla;
uniform float uAltSuelo;
uniform float uLluvia;
uniform sampler2D uCol;
uniform vec4 uColCaja;
varying float vAlfa;
varying vec2 vEsq;
${GLSL_CAMPO}

void fuera() {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vAlfa = 0.0;
    vEsq = aEsq;
}

void main() {
    // Donde esta la gota (m, relativa a la camara): ver capasLluvia.
    vec3 s = fract(aSem.xyz + uSemCapa);
    vec2 enCaja = mod(s.xy * uCaja.x + uOff.xy, uCaja.x);
    float zCaja = mod(s.z * uCaja.y + uOff.z, uCaja.y);
    vec3 p = vec3(enCaja - 0.5 * uCaja.x + uCentro, uCaja.z + zCaja);
    float d = length(p);
    // Se desvanece al acercarse a los bordes de su caja (por donde da la
    // vuelta), al nacer bajo la nube, y fuera de su banda de distancia.
    vec2 b = abs(enCaja / uCaja.x - 0.5) * 2.0;
    float fz = zCaja / uCaja.y;
    float a = uAlfa
        * (1.0 - smoothstep(0.7, 1.0, max(b.x, b.y)))
        * smoothstep(0.0, 0.03, fz) * (1.0 - smoothstep(0.92, 1.0, fz))
        * smoothstep(uDentro * 0.6, uDentro + 0.001, d)
        * (1.0 - smoothstep(0.42 * uLado, 0.6 * uLado, d));
    if (a < 0.002) { fuera(); return; }

    // Donde llueve: bajo las nubes de tormenta (el mismo campo que se ve) y
    // segun la precipitacion. aSem.w: el umbral de esta gota, para que la
    // lluvia se espese y se aclare gota a gota, sin parpadeos.
    float region;
    float pr = precipEn(p.xy, region);
    float e = campo(p.xy, vec2(0.0), pr, region);
    // Durante el chubasco llueve en toda la zona lluviosa, mas fuerte bajo
    // los nucleos (sin nubes encima, una lluvia fina; nunca un corte seco).
    // uLluvia llega a ~0.55 como mucho (chubasco en un mes lluvioso): ×1.8 lo lleva a 0..1, para
    // que un chubasco en pleno se vea lluvia y no 3 gotas (era la causa: dens ~0.1 en noviembre).
    // La precipitacion del lugar solo decide SI llueve ahi (≥12 mm al mes) y cuanto (hasta 55 mm).
    float dens = min(1.0, uLluvia * 1.8) * mix(0.5, 1.0, smoothstep(0.05, 0.22, pr)) * smoothstep(0.03, 0.09, pr)
        * mix(0.4, 1.0, smoothstep(-0.05, 0.12, e));
    a *= smoothstep(aSem.w - 0.06, aSem.w, dens) * (0.6 + 0.4 * dens);
    if (a < 0.002) { fuera(); return; }

    // Tapada por lo solido entre ella y la camara (o metida en ello).
    if (uColCaja.w > 0.5) {
        for (int i = 1; i <= 14; i++) {
            float f = float(i) / 14.0;
            vec3 q = p * (f * f);
            vec2 uv = (q.xy - uColCaja.xy) / uColCaja.z;
            if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
            vec2 c = texture2D(uCol, uv).rg * 127.5;
            float z = q.z + uAltSuelo;
            if (c.y > 0.0 && z >= c.x - 0.3 && z <= c.y + 0.3) { fuera(); return; }
        }
    }

    // La raya: cabeza = la gota ahora; cola = donde estaba hace uExpo s,
    // vista con la camara de entonces (estela de camara).
    vec3 t = p - uVel * uExpo;
    vec4 h = uVP * vec4(p, 1.0);
    if (h.w < 0.1) { fuera(); return; }
    vec4 c1 = uVP * vec4(t, 1.0);
    vec4 c0 = uVPPrev * vec4(t + uDeltaCam, 1.0);
    vec4 tc = mix(c1, c0, uMezclaPrev);
    if (tc.w < 0.1) tc = c1.w < 0.1 ? h : c1;
    vec2 ph = h.xy / h.w * 0.5 * uPantalla;
    vec2 dv = tc.xy / tc.w * 0.5 * uPantalla - ph;
    float L = length(dv);
    vec2 dir = L > 0.001 ? dv / L : vec2(0.0, 1.0);
    // La misma agua repartida en una raya mas larga se ve mas tenue.
    a *= clamp(sqrt(36.0 * uAncho / max(L, 1.0)), 0.45, 1.0);
    L = clamp(L, uAncho * 2.0, 0.22 * uPantalla.y);
    vec2 n = vec2(-dir.y, dir.x);
    // 1.8x de ancho: el borde se desvanece dentro del fragmento.
    vec2 pos = ph + dir * (L * aEsq.x) + n * (aEsq.y * uAncho * 0.9);
    gl_Position = vec4(pos / (0.5 * uPantalla), 0.0, 1.0);
    vAlfa = a;
    vEsq = aEsq;
}`;

const FRAG_LLUVIA = `
precision mediump float;
uniform vec3 uColor;
varying float vAlfa;
varying vec2 vEsq;
void main() {
    float lado = 1.0 - abs(vEsq.y);
    float a = vAlfa * lado * mix(1.0, 0.2, vEsq.x) * smoothstep(0.0, 0.06, vEsq.x + 0.02);
    gl_FragColor = vec4(uColor * a, a);
}`;

/** Pinta la lluvia en su propio contexto WebGL. */
class PintorLluvia {
    constructor(gl) {
        this.gl = gl;
        this._prog = compilar(gl, VERT_LLUVIA, FRAG_LLUVIA);
        this._u = {};
        for (const n of [...NOMBRES_CAMPO, 'uVP', 'uVPPrev', 'uDeltaCam', 'uMezclaPrev', 'uCaja', 'uCentro', 'uOff',
            'uSemCapa', 'uVel', 'uExpo', 'uDentro', 'uLado', 'uAlfa', 'uAncho', 'uPantalla', 'uAltSuelo', 'uLluvia',
            'uCol', 'uColCaja', 'uColor']) {
            this._u[n] = gl.getUniformLocation(this._prog, n);
        }
        this._aSem = gl.getAttribLocation(this._prog, 'aSem');
        this._aEsq = gl.getAttribLocation(this._prog, 'aEsq');
        // Cuatro esquinas por gota: [semilla xyz, umbral] + [a lo largo, de lado].
        const N = PARTICULAS_MAX;
        const datos = new Float32Array(N * 4 * 6);
        const indices = new Uint16Array(N * 6);
        for (let i = 0; i < N; i += 1) {
            const sem = [hash(i * 4 + 1), hash(i * 4 + 2), hash(i * 4 + 3), hash(i * 4 + 4)];
            [[0, -1], [0, 1], [1, -1], [1, 1]].forEach(([al, la], v) => {
                datos.set([...sem, al, la], (i * 4 + v) * 6);
            });
            indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
        }
        this._buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.bufferData(gl.ARRAY_BUFFER, datos, gl.STATIC_DRAW);
        this._ind = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ind);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        this._tex = texturasCampo(gl);
        this._col = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this._col);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    subirColumnas(bytes, n) {
        const { gl } = this;
        gl.bindTexture(gl.TEXTURE_2D, this._col);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    }

    destruir() {
        const { gl } = this;
        gl.deleteProgram(this._prog);
        gl.deleteBuffer(this._buf);
        gl.deleteBuffer(this._ind);
        gl.deleteTexture(this._col);
        this._tex.destruir();
    }

    /** `c`: { est, cam, capas, previa, mezcla, delta, altSuelo, color,
     *  colCaja, escala, w, h }. */
    dibujar(c) {
        const { gl } = this;
        const U = this._u;
        gl.useProgram(this._prog);
        fijarCampo(gl, U, this._tex, c.est, c.cam, c.altSuelo > BASE_NUBES_M ? TOPE_COB_ARRIBA : TOPE_COB_CIELO);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this._col);
        gl.uniform1i(U.uCol, 2);
        gl.uniform4fv(U.uColCaja, c.colCaja);
        gl.uniformMatrix4fv(U.uVP, false, Float32Array.from(c.cam.directa));
        gl.uniformMatrix4fv(U.uVPPrev, false, Float32Array.from(c.previa));
        gl.uniform3fv(U.uDeltaCam, c.delta);
        gl.uniform1f(U.uMezclaPrev, c.mezcla);
        gl.uniform1f(U.uExpo, EXPO_LLUVIA);
        gl.uniform2f(U.uPantalla, c.w, c.h);
        gl.uniform1f(U.uAltSuelo, c.altSuelo);
        gl.uniform1f(U.uLluvia, c.est.lluviaCiclo);
        gl.uniform3fv(U.uColor, c.color);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._buf);
        gl.enableVertexAttribArray(this._aSem);
        gl.vertexAttribPointer(this._aSem, 4, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(this._aEsq);
        gl.vertexAttribPointer(this._aEsq, 2, gl.FLOAT, false, 24, 16);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ind);
        for (const k of c.capas) {
            gl.uniform3f(U.uCaja, k.caja, k.alto, k.zBase);
            gl.uniform2f(U.uCentro, k.centro[0], k.centro[1]);
            gl.uniform3f(U.uOff, k.desfase[0], k.desfase[1], k.desfase[2]);
            gl.uniform3f(U.uSemCapa, hash(k.k * 7 + 1), hash(k.k * 7 + 2), hash(k.k * 7 + 3));
            gl.uniform3f(U.uVel, k.vel[0], k.vel[1], k.vel[2]);
            gl.uniform1f(U.uDentro, k.dentro);
            gl.uniform1f(U.uLado, k.lado);
            gl.uniform1f(U.uAlfa, Math.min(1, k.alfa * ALFA_LLUVIA) * c.alfaGlobal);
            gl.uniform1f(U.uAncho, k.ancho * ANCHO_LLUVIA * c.escala);
            gl.drawElements(gl.TRIANGLES, Math.round(k.n * GOTAS_FACTOR * gobierno.ritmo) * 6, gl.UNSIGNED_SHORT, 0); // menos gotas si el equipo se ahoga
        }
    }
}

// El mapa de alturas de lo sólido para la lluvia: 256 m alrededor de la
// cámara en celdas de 1 m (lo que cubre el mundo de colisión al ras).
const LADO_COLUMNAS_M = 256;
const N_COLUMNAS = 256;

function crearLluvia(map, estado, opciones) {
    const base = lienzoRecuperable({
        clase: 'cielo-lluvia',
        estilo: { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' },
        opcionesGl: {
            alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
            powerPreference: 'low-power',
        },
        // Justo encima del mapa y DEBAJO de las nubes vistas desde arriba (ya
        // montadas: `after` la deja entre las dos) y de los marcadores.
        colocar: (l) => map.getCanvas().after(l),
        // El sombreador lee texturas en los VÉRTICES (nubes, precipitación,
        // alturas): toda GPU con WebGL 2 —la que MapLibre 5 exige— lo tiene.
        crearPintor: (gl) => (gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) >= 3 ? new PintorLluvia(gl) : null),
    });
    let pintor = null; let gl = null; let lienzo = null;

    let raf = 0; let espera = 0;
    let ultimo = 0;
    let reloj = 0; // s de lluvia (quieto con "reducir movimiento")
    let previa = null; // la cámara del cuadro anterior
    let pintado = false;
    let col = null; // { firma, lng, lat, ts }

    const limpiar = () => {
        const v = pintado ? base.vivo() : null;
        pintado = false;
        if (!v) return;
        v.gl.clearColor(0, 0, 0, 0);
        v.gl.clear(v.gl.COLOR_BUFFER_BIT);
    };

    // El mapa de alturas: se hornea al entrar al ras, al alejarse la cámara
    // un cuarto de su lado y cuando el mundo de colisión se rehace.
    const columnasAlDia = (cam, ts) => {
        const firma = opciones.firmaSuelo?.() ?? null;
        if (!firma) { col = null; return; }
        const kx = 111_320 * Math.cos((cam.lngLat.lat * Math.PI) / 180);
        const lejos = !col || Math.hypot((cam.lngLat.lng - col.lng) * kx, (cam.lngLat.lat - col.lat) * 110_574) > LADO_COLUMNAS_M / 4;
        if (col && col.firma === firma && !lejos) return;
        if (col && ts - col.ts < 250) return;
        const r = opciones.columnas?.(cam.lngLat.lng, cam.lngLat.lat, LADO_COLUMNAS_M, N_COLUMNAS);
        if (!r) { col = null; return; }
        pintor.subirColumnas(r.bytes, N_COLUMNAS);
        col = { firma: r.firma, lng: cam.lngLat.lng, lat: cam.lngLat.lat, ts };
    };
    const cajaColumnas = (cam) => {
        if (!col) return [0, 0, 1, 0];
        // Metros del mundo de colisión (reales) → metros del marco del cielo.
        const lado = LADO_COLUMNAS_M * (Math.cos((20.8 * Math.PI) / 180) / Math.cos((col.lat * Math.PI) / 180));
        const m = mercator(col.lng, col.lat, 0);
        const cx = (m.x - cam.mcX) / cam.u; const cy = (m.y - cam.mcY) / cam.u;
        return [cx - lado / 2, cy - lado / 2, lado, 1];
    };

    const cuadro = (ts) => {
        raf = 0;
        const cam = estado.camaraActual();
        const quiere = estado.activo && !document.hidden && cam && estado.lluviaCiclo > 0.004;
        const v = quiere ? base.vivo() : null;
        // Contexto nuevo (el anterior se perdió): su textura de alturas
        // está vacía, hay que volver a hornearla.
        if (v && v.pintor !== pintor) col = null;
        pintor = v?.pintor ?? null; gl = v?.gl ?? null; lienzo = v?.lienzo ?? null;
        const hay = quiere && pintor;
        const tr = map.transform;
        const capas = hay ? capasLluvia({
            altSuelo: cam.altSuelo, pitch: cam.pitch, foco: cam.foco, camX: cam.camX, camY: cam.camY,
            tanV: Math.tan(((tr.fov ?? 36.87) * Math.PI) / 360), aspecto: cam.ancho / Math.max(1, cam.alto), t: reloj,
        }) : [];
        estado.lluviaCapas = capas.map((c) => c.lado);
        if (!capas.length) { limpiar(); previa = null; ultimo = 0; base.descansar(); return; }
        const animar = !menosMovimiento();
        // Espera con temporizador (no girar rAF a 60 para pintar 20-30): menos despertares y calor.
        if (animar && ultimo && ts - ultimo < 1000 / (FPS_LLUVIA * gobierno.ritmo) - 2) {
            if (!espera) espera = setTimeout(() => { espera = 0; if (!raf) raf = requestAnimationFrame(cuadro); }, 1000 / (FPS_LLUVIA * gobierno.ritmo) - (ts - ultimo));
            return;
        }
        if (animar) { clearTimeout(espera); espera = setTimeout(() => { espera = 0; if (!raf) raf = requestAnimationFrame(cuadro); }, 1000 / (FPS_LLUVIA * gobierno.ritmo) - 4); }
        const dt = ultimo ? (ts - ultimo) / 1000 : 0;
        ultimo = ts;
        if (animar) reloj += Math.min(dt, 0.1);

        // Media resolución de más no: rayas de 1 px necesitan su píxel, pero
        // más de 1.5 por píxel CSS no se nota y cuesta.
        const escala = Math.min(GAMA.tactil ? 1 : 1.5, map.getPixelRatio?.() ?? window.devicePixelRatio ?? 1);
        const w = Math.max(1, Math.round(lienzo.clientWidth * escala));
        const h = Math.max(1, Math.round(lienzo.clientHeight * escala));
        if (lienzo.width !== w) lienzo.width = w;
        if (lienzo.height !== h) lienzo.height = h;
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        columnasAlDia(cam, ts);

        // Estela de cámara solo entre cuadros seguidos (tras una pausa o un
        // salto, la cámara de antes ya no dice nada).
        const seguido = animar && previa && dt > 0 && dt < 0.15;
        const delta = seguido
            ? [(cam.mcX - previa.mcX) / cam.u, (cam.mcY - previa.mcY) / cam.u, cam.alt - previa.alt]
            : [0, 0, 0];
        // Un tono MEDIO entre la lluvia y la tormenta: se lee como raya clara
        // sobre los árboles y como raya gris sobre el suelo claro de la
        // ciudad (la lluvia clara sola desaparecía ahí). Desde arriba, contra
        // el suelo, algo más oscura.
        const arriba = suave(150, 1500, cam.altSuelo);
        const c0 = estado.colores.gotaRgb; const c1 = estado.colores.tormenta;
        const color = c0.map((v, i) => v + (c1[i] - v) * (0.55 + 0.3 * arriba));
        pintor.dibujar({
            est: estado, cam, capas,
            previa: seguido ? previa.directa : cam.directa,
            mezcla: seguido ? Math.min(1, EXPO_LLUVIA / dt) : 0,
            delta, altSuelo: cam.altSuelo, color, escala, w, h,
            colCaja: cajaColumnas(cam),
            alfaGlobal: 1 - suave(9000, ALT_MAX_LLUVIA, cam.altSuelo),
        });
        pintado = true;
        previa = { directa: cam.directa, mcX: cam.mcX, mcY: cam.mcY, alt: cam.alt };
    };

    return {
        despertar() { if (!raf && !espera) raf = requestAnimationFrame(cuadro); },
        /** Si hay mapa de alturas (pruebas del arnés). */
        columnas: () => Boolean(col),
        destruir() {
            cancelAnimationFrame(raf); clearTimeout(espera);
            base.destruir();
        },
    };
}

/**
 * Monta el cielo en `map`. `colores()` devuelve los tokens del tema
 * (--map-sky/-horizon/-fog/-nube/-tormenta/-lluvia). `opciones`:
 *   · columnas(lng, lat, lado, n) / firmaSuelo(): lo sólido alrededor de la
 *     cámara al ras, para que la lluvia no atraviese techos ni copas (ver
 *     utils/camaraSuelo.js::columnasEnSuelo);
 *   · alCambiarFondo(propio): el cielo lo pinta este módulo (sobra el de
 *     MapLibre) o no.
 */
export function crearCielo(map, colores, opciones = {}) {
    const montado = performance.now();
    const t0Reloj = Date.now();
    let camCache = null;
    const estado = {
        activo: false,
        // Nubes y lluvia, aparte del cielo (Ajustes avanzados): sin ellas el
        // cielo sigue con su degradado, sin nubes, chubascos ni rayos.
        nubes: true,
        clima: { cobertura: 0, lluvia: 0 },
        mm: null,
        // Precipitación BAJO la cámara (0..1), del raster.
        precipAqui: null,
        // Lo que llueve donde se mira (0..1): oscurece el cielo y trae rayos.
        lluviaLocal: 0,
        // El chubasco del ciclo, suavizado (0..1): la lluvia de gotas cae
        // con esto bajo las nubes de tormenta (ver VERT_LLUVIA).
        lluviaCiclo: 0,
        lluviaCapas: [],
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
            // Altura sobre el SUELO (con relieve, getCameraAltitude es sobre el
            // mar): la lluvia llega al suelo y los sólidos miden desde él.
            let suelo;
            try { suelo = m.queryTerrainElevation?.(ll, { exaggerated: true }) ?? 0; } catch { suelo = 0; }
            const valor = {
                inv: new Float32Array(e), directa: Float64Array.from(directa.elements), alt: altM,
                altSuelo: Math.max(0.5, altM - suelo),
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
            gotaRgb: aRgb(c.lluvia),
        };
    };
    leerColores();

    const fondo = crearLienzo(map, true);
    const frente = crearLienzo(map, false);
    const lluvia = crearLluvia(map, estado, opciones);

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
        const verFrente = on && estado.nubes && (cam.alt > LAMINAS[0] || sombra > 0);
        fondo.pintar(estado, cam, verCielo);
        frente.pintar(estado, cam, verFrente, sombra);
        return verCielo || verFrente;
    };
    let raf = 0; let espera = 0; let ultimo = 0; let acelSuave = 1;
    const cuadro = (ts) => {
        raf = 0;
        if (!estado.activo || document.hidden) return;
        const dt = ultimo ? Math.min(0.1, (ts - ultimo) / 1000) : 0;
        // Espera al siguiente paso con un temporizador, no girando requestAnimationFrame a 60 por
        // segundo para pintar 24 (medido en el Brave del usuario: ~50 llamadas por segundo en reposo).
        if (ultimo && ts - ultimo < 1000 / (FPS_CIELO * gobierno.ritmo) - 2) {
            espera = setTimeout(() => { espera = 0; raf = requestAnimationFrame(cuadro); }, 1000 / (FPS_CIELO * gobierno.ritmo) - (ts - ultimo));
            return;
        }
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
        // Se sigue animando SOLO si hay nubes a la vista (pedido: «si no se están viendo, detenerlas; al alejarnos
        // siguen su animación, sin saltar de repente»). Sombras en el suelo al ras o cielo despejado: quedan dibujadas
        // y quietas (se repintan cuando el mapa se mueve). Al reanudar no hay salto: `ultimo = 0` hace que el primer
        // paso sea 0, y la deriva solo avanza mientras se anima (en pausa no se acumula).
        if (pintar() && nubesALaVista() && !menosMovimiento()) espera = setTimeout(() => { espera = 0; raf = requestAnimationFrame(cuadro); }, 1000 / (FPS_CIELO * gobierno.ritmo) - 4);
        else ultimo = 0;
    };
    // ¿Se ven NUBES? Desde arriba (la cámara por encima de la lámina más baja) o el cielo al inclinar, y que haya
    // nubes de verdad (cobertura). Medido con el mapa quieto en Calles z16: el cielo era ~92 % del consumo en reposo.
    const nubesALaVista = () => {
        const cam = estado.camaraActual();
        return Boolean(cam && estado.activo && estado.nubes && estado.clima.cobertura > 0.02 && (cam.veCielo || cam.alt > LAMINAS[0]));
    };
    const despertar = () => { if (!raf && !espera && estado.activo) raf = requestAnimationFrame(cuadro); };
    const tap = new CapaCamara((options) => {
        estado.camara(map, options);
        pintar();
        despertar();
        if (estado.lluviaCiclo > 0.004) lluvia.despertar();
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
    // Sin estilo = el mapa ya se destruyó (map.remove() borra `style`): apagar el cielo de un mapa muerto (la limpieza de
    // MapaVivo lo hace en un `.then`, y al abrir el asistente el mapa en reserva muere antes) lanzaba «this.style.getLayer».
    const desmontar = () => { if (map.style && map.getLayer(ID_NUBES)) map.removeLayer(ID_NUBES); };
    // Si el MAPA pierde su contexto y lo recupera, MapLibre no restaura las
    // capas custom ("cannot be restored after WebGL context loss"): sin
    // volver a montarla, el cielo se quedaba sin cámara y congelado.
    const alRecuperarMapa = () => { if (!estado.activo) return; desmontar(); montar(); };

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

    /** Lo que llueve en (lng, lat), 0..1: el chubasco por la precipitación
     *  del lugar — donde VERT_LLUVIA dibuja al menos su lluvia fina. Con el
     *  cielo apagado no llueve (no se ve llover). */
    const lluviaEn = (lng, lat) => {
        if (!estado.activo || !estado.nubes) return 0;
        const pr = precipEn(lng, lat) ?? (estado.mm ?? 50) / 250;
        return estado.lluviaCiclo * suave(0.03, 0.09, pr);
    };

    // El reloj del clima: cada segundo, aritmética barata.
    const tic = () => {
        if (!estado.activo) return;
        estado.clima = estado.nubes ? climaDelCiclo(Date.now(), estado.mm, t0Reloj) : { cobertura: 0, lluvia: 0 };
        const cam = estado.camaraActual();
        // Lo que llueve donde se MIRA (al ras es donde está la cámara).
        const mira = cam ? map.getCenter() : null;
        estado.precipAqui = mira ? precipEn(mira.lng, mira.lat) : null;
        // Llueve durante el chubasco, más donde el mes es más lluvioso; y se
        // acerca a ese valor poco a poco (~7 s): nunca se corta de golpe.
        const meta = estado.clima.lluvia * suave(0.1, 0.5, estado.precipAqui ?? (estado.mm ?? 50) / 250);
        estado.lluviaLocal += (meta - estado.lluviaLocal) * 0.15;
        if (estado.lluviaLocal < 0.005 && meta === 0) estado.lluviaLocal = 0;
        estado.lluviaCiclo += (estado.clima.lluvia - estado.lluviaCiclo) * 0.15;
        if (estado.lluviaCiclo < 0.004 && estado.clima.lluvia === 0) estado.lluviaCiclo = 0;
        if (estado.lluviaCiclo > 0.004) lluvia.despertar();
        opciones.alLatir?.(lluviaEn);
        if (nubesALaVista()) despertar(); // sin nubes a la vista, el reloj del clima no despierta el dibujo
    };
    const reloj = setInterval(tic, 1000);
    const alVisibilidad = () => { if (!document.hidden) despertar(); };
    document.addEventListener('visibilitychange', alVisibilidad);
    map.on('style.load', montar);
    map.on('webglcontextrestored', alRecuperarMapa);

    return {
        fijarActivo(v) {
            if (v === estado.activo) return;
            estado.activo = v;
            if (v) { tic(); montar(); } else {
                desmontar(); estado.clima = { cobertura: 0, lluvia: 0 }; pintar();
                // Sin cielo no llueve: lo que estaba en pausa vuelve a regar.
                opciones.alLatir?.(lluviaEn);
            }
            // Con cielo propio, MapView quita el de MapLibre (lo taparía).
            opciones.alCambiarFondo?.(v && fondo.disponible());
            lluvia.despertar();
            map.triggerRepaint();
        },
        /** Nubes y lluvia (sin tocar el cielo). */
        fijarNubes(v) {
            const nubes = v !== false;
            if (nubes === estado.nubes) return;
            estado.nubes = nubes;
            tic();
            if (!nubes) { estado.lluviaLocal = 0; estado.lluviaCiclo = 0; opciones.alLatir?.(lluviaEn); }
            pintar();
            lluvia.despertar();
            despertar();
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
        lluviaEn,
        usaFondoPropio: () => estado.activo && fondo.disponible(),
        /** La cámara del último cuadro (pruebas del arnés). */
        camara: () => estado.camaraActual(),
        /** Para el pulso de rendimiento y las pruebas del arnés. */
        estado: () => ({
            ...estado.clima, local: estado.lluviaLocal, precipAqui: estado.precipAqui, mm: estado.mm,
            ciclo: estado.lluviaCiclo, capasLluvia: estado.lluviaCapas, columnas: lluvia.columnas(), activo: estado.activo,
            montadoMs: performance.now() - montado, deriva: [...estado.deriva],
            precipCaja: estado.precip && [estado.precip.lonMin, estado.precip.latMin, estado.precip.lonMax, estado.precip.latMax, estado.precip.ancho, estado.precip.alto],
        }),
        destruir() {
            clearInterval(reloj);
            cancelAnimationFrame(raf); clearTimeout(espera);
            document.removeEventListener('visibilitychange', alVisibilidad);
            map.off('style.load', montar);
            map.off('webglcontextrestored', alRecuperarMapa);
            lluvia.destruir();
            fondo.destruir();
            frente.destruir();
            try { desmontar(); } catch { /* mapa ya destruido */ }
        },
    };
}
