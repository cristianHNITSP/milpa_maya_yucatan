// Malla de un puente a partir de su eje 3D (backend/scripts/puentes3d.py).
//
// El backend ya resolvió lo que es ingeniería —tipo, rasante con curvas
// verticales, dónde van las pilas sin pisar la vía de abajo, rampas—; aquí
// solo se viste: losa con carpeta, parapetos, trabes AASHTO con su sección en
// I (patín superior, alma, bulbo inferior), cabezales y columnas, estribos,
// terraplén con muros de contención, y los tipos que en Yucatán tienen forma
// propia: el paso peatonal del Periférico (armadura en celosía entre dos
// torres de escalera caladas), el andador de madera sobre el manglar, el
// viaducto cajón del Tren Maya.
//
// Sin Three.js a propósito: devuelve arreglos planos (posición, normal,
// color) para que la prueba de mesa corra en Node y la capa
// (utils/puentesCapa3d.js) solo los envuelva en un BufferGeometry.
// Coordenadas locales en metros: x al este, y arriba, z al sur.

const LOSA = 0.25;

// ── El puente mide lo que mide su CALLE en el mapa ──────────────────────────
//
// Ciudad 3D dibuja las calles con un ancho fijo por clase (MapView.jsx:
// ANCHO_FILO, que crece con base 2 desde z16 y por eso es un ancho en METROS
// constante de ahí para arriba): 8.5 px a z16 las principales y 4.5 px las
// demás, con teselas de 512 px. Con el ancho real de la vía (8-12 m) el tablero
// salía más ancho que su propia calle y, visto desde arriba, parecía otra cosa
// puesta encima ("no están bien cohesionados sobre la carretera", reportado
// con captura). Mismo ancho: el puente se lee como la calle levantada.
const PX_FILO_Z16 = { principal: 8.5, otra: 4.5 };
const PRINCIPALES = new Set(['motorway', 'trunk', 'primary']);
export function anchoVisualM(highway, lat) {
    const mPorPxZ16 = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** 16);
    return (PRINCIPALES.has(highway) ? PX_FILO_Z16.principal : PX_FILO_Z16.otra) * mPorPxZ16;
}
// Una rampa por debajo de esto ya es la calle a ras: la dibuja el mapa.
const RAMPA_VISIBLE_M = 0.3;
const PARAPETO_ALTO = 0.9;
const TRABE_SEPARACION = 2.3;

/** "lng,lat,h,e;..." → [{ lng, lat, h, e }] (vacío si el dato no sirve). */
export function decodificarEje(eje) {
    if (typeof eje !== 'string' || !eje) return [];
    const out = [];
    for (const v of eje.split(';')) {
        const [lng, lat, h, e] = v.split(',').map(Number);
        if (![lng, lat, h, e].every(Number.isFinite)) return [];
        out.push({ lng, lat, h, e });
    }
    return out.length >= 2 ? out : [];
}

// Directo a Float32Array que crece al doble: con arrays JS y `push(...a)` una
// estructura grande tardaba ~50 ms en el hilo principal (tirones al alejar).
function crearBuffer() {
    const B = { n: 0, pos: new Float32Array(9 * 256), nor: new Float32Array(9 * 256), col: new Float32Array(9 * 256) };
    const crecer = () => {
        for (const k of ['pos', 'nor', 'col']) { const t = new Float32Array(B[k].length * 2); t.set(B[k]); B[k] = t; }
    };
    B.tri = (a, b, c, color) => {
        const ux = b[0] - a[0]; const uy = b[1] - a[1]; const uz = b[2] - a[2];
        const vx = c[0] - a[0]; const vy = c[1] - a[1]; const vz = c[2] - a[2];
        let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz);
        if (l < 1e-9) return;
        nx /= l; ny /= l; nz /= l;
        if (B.n + 9 > B.pos.length) crecer();
        const { pos, nor, col } = B; let i = B.n;
        for (const v of [a, b, c]) {
            pos[i] = v[0]; pos[i + 1] = v[1]; pos[i + 2] = v[2];
            nor[i] = nx; nor[i + 1] = ny; nor[i + 2] = nz;
            col[i] = color[0]; col[i + 1] = color[1]; col[i + 2] = color[2];
            i += 3;
        }
        B.n = i;
    };
    B.quad = (a, b, c, d, color) => { B.tri(a, b, c, color); B.tri(a, c, d, color); };
    return B;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const esc = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norma = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Barra de sección rectangular de `p0` a `p1` (celosías, barandales). */
function barra(B, p0, p1, grueso, color, alto = grueso) {
    const d = sub(p1, p0);
    if (Math.hypot(...d) < 1e-6) return;
    const eje = norma(d);
    const w = Math.abs(eje[1]) > 0.95 ? [1, 0, 0] : norma(cruz(eje, [0, 1, 0]));
    const v = norma(cruz(w, eje));
    const ow = esc(w, grueso / 2); const ov = esc(v, alto / 2);
    const esquinas = (p) => [add(add(p, ow), ov), add(sub(p, ow), ov), sub(sub(p, ow), ov), sub(add(p, ow), ov)];
    const a = esquinas(p0); const b = esquinas(p1);
    for (let k = 0; k < 4; k++) B.quad(a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k], color);
}

/** Cilindro vertical (columnas, pilotes). */
function columna(B, x, z, y0, y1, radio, lados, color) {
    if (y1 - y0 < 0.05) return;
    for (let k = 0; k < lados; k++) {
        const a0 = (k / lados) * Math.PI * 2; const a1 = ((k + 1) / lados) * Math.PI * 2;
        const p = (a, y) => [x + Math.cos(a) * radio, y, z + Math.sin(a) * radio];
        B.quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), color);
        B.tri([x, y1, z], p(a0, y1), p(a1, y1), color);
    }
}

/** Caja orientada: centro, eje longitudinal horizontal (unitario), medias medidas. */
function caja(B, c, dir, largo, ancho, y0, y1, color) {
    const lat = [-dir[2], 0, dir[0]];
    const e = (sl, sa, y) => [c[0] + dir[0] * sl * largo / 2 + lat[0] * sa * ancho / 2, y,
        c[2] + dir[2] * sl * largo / 2 + lat[2] * sa * ancho / 2];
    const abajo = [e(-1, -1, y0), e(1, -1, y0), e(1, 1, y0), e(-1, 1, y0)];
    const arriba = [e(-1, -1, y1), e(1, -1, y1), e(1, 1, y1), e(-1, 1, y1)];
    for (let k = 0; k < 4; k++) B.quad(abajo[k], abajo[(k + 1) % 4], arriba[(k + 1) % 4], arriba[k], color);
    B.quad(arriba[0], arriba[1], arriba[2], arriba[3], color);
}

/**
 * Barre una sección 2D a lo largo de estaciones. Cada punto de la sección es
 * [u, v] (u lateral desde el eje, v vertical desde la rasante) o
 * [u, 'suelo'] (clavado a y = 0). `cerrada` une el último punto con el primero.
 */
function barrer(B, estaciones, seccion, color, cerrada = false) {
    // La superficie de rodamiento va a su propio búfer: se dibuja con desfase
    // de profundidad (ver puentesCapa3d.js) para no parpadear contra la losa
    // cuando la inclinación achata el puente.
    if (B.tablero && B.esTablero(color)) B = B.tablero;
    const n = seccion.length;
    const aMundo = (est, [u, v]) => [
        est.x + est.lat[0] * u,
        v === 'suelo' ? 0 : est.y + v,
        est.z + est.lat[2] * u,
    ];
    for (let s = 0; s < estaciones.length - 1; s++) {
        const a = estaciones[s]; const b = estaciones[s + 1];
        for (let k = 0; k < (cerrada ? n : n - 1); k++) {
            const p = seccion[k]; const q = seccion[(k + 1) % n];
            B.quad(aMundo(a, p), aMundo(a, q), aMundo(b, q), aMundo(b, p), color);
        }
    }
}

/** Sección AASHTO en I escalada al peralte `T`, con su parte superior en v=0. */
function seccionAashto(T) {
    const bt = 0.5; const bb = 0.66; const tw = 0.2;
    return [
        [-bt / 2, 0], [bt / 2, 0], [bt / 2, -0.2], [tw / 2, -0.34],
        [tw / 2, -(T - 0.42)], [bb / 2, -(T - 0.2)], [bb / 2, -T],
        [-bb / 2, -T], [-bb / 2, -(T - 0.2)], [-tw / 2, -(T - 0.42)],
        [-tw / 2, -0.34], [-bt / 2, -0.2],
    ];
}

/** Estaciones del eje en metros locales, con su vector lateral horizontal. */
function estacionesDe(eje, aLocal) {
    const pts = eje.map((p) => { const [x, z] = aLocal(p.lng, p.lat); return { x, z, y: p.h, e: p.e }; });
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
        if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        pts[i].s = s;
        const a = pts[Math.max(0, i - 1)]; const b = pts[Math.min(pts.length - 1, i + 1)];
        let tx = b.x - a.x; let tz = b.z - a.z;
        const l = Math.hypot(tx, tz) || 1;
        tx /= l; tz /= l;
        pts[i].dir = [tx, 0, tz];
        pts[i].lat = [-tz, 0, tx];
    }
    return pts;
}

/** Punto interpolado a distancia `s` sobre las estaciones. */
function enS(est, s) {
    for (let i = 0; i < est.length - 1; i++) {
        const a = est[i]; const b = est[i + 1];
        if (s <= b.s || i === est.length - 2) {
            const t = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
            return {
                x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t,
                s, dir: a.dir, lat: a.lat,
            };
        }
    }
    return est[0];
}

/** Tramos consecutivos de estaciones que cumplen `pred` (por segmento). */
function tramos(est, pred) {
    const out = [];
    let actual = null;
    for (let i = 0; i < est.length - 1; i++) {
        if (pred(est[i], est[i + 1])) {
            if (!actual) { actual = [est[i]]; out.push(actual); }
            actual.push(est[i + 1]);
        } else {
            actual = null;
        }
    }
    return out;
}

// ── Tipos ──────────────────────────────────────────────────────────────────

function puenteVial(B, est, props, paleta, alto) {
    const ferro = props.tipo === 'ferroviario';
    const W = ferro ? props.ancho : anchoVisualM(props.highway, props.lat ?? 21);
    const T = props.trabe || 1.5;
    const tipo = props.tipo;
    // e: 0 rampa sobre vía vecina, 1/2 estructura (2 con pila), 3 terraplén o
    // tramo a nivel dentro del propio puente de OSM (backend puentes3d.py).
    const enEstructura = (p) => p.e === 1 || p.e === 2;
    const esEstructura = (a, b) => enEstructura(a) && enEstructura(b);

    // Terraplén de las rampas: carpeta arriba, muros de contención a los lados.
    // La rampa sobre una vía vecina solo donde sube del suelo (a ras, esa calle
    // ya la pinta el mapa). El tramo del propio puente de OSM (e = 3), SIEMPRE:
    // la capa de calles no dibuja un way marcado como puente, y a ras quedaba
    // un hueco — la gaza de Progreso "que no llega a nada".
    const rampaVisible = (a, b) => a.e === 3 || b.e === 3 || a.y > RAMPA_VISIBLE_M || b.y > RAMPA_VISIBLE_M;
    for (const t of tramos(est, (a, b) => !esEstructura(a, b) && rampaVisible(a, b))) {
        barrer(B, t, [[-W / 2, 0], [W / 2, 0]], ferro ? paleta.balasto : paleta.rodamiento);
        if (t.some((p) => p.y > 0.15)) {
            barrer(B, t, [[W / 2, 0], [W / 2, 'suelo']], paleta.muro);
            barrer(B, t, [[-W / 2, 'suelo'], [-W / 2, 0]], paleta.muro);
        }
        // Rampa que se acaba en alto (la vía de empalme no dio para bajar a
        // tierra, ver `rampa` en backend/scripts/puentes3d.py): se cierra con
        // su muro en vez de dejar el terraplén hueco.
        for (const p of [t[0], t[t.length - 1]]) {
            if (p.y <= 0.15 || (p !== est[0] && p !== est[est.length - 1])) continue;
            caja(B, [p.x, 0, p.z], p.dir, 0.4, W, 0, p.y, paleta.muro);
        }
    }

    for (const t of tramos(est, esEstructura)) {
        if (ferro) {
            // Trabe cajón trapecial del viaducto, con muretes laterales.
            barrer(B, t, [[-W / 2, 0], [W / 2, 0]], paleta.balasto);
            barrer(B, t, [[W / 2, 0], [W / 2, -0.35], [W * 0.28, -2.2], [-W * 0.28, -2.2], [-W / 2, -0.35], [-W / 2, 0]], paleta.concreto);
        } else {
            barrer(B, t, [[-W / 2, 0], [W / 2, 0]], paleta.rodamiento);
            barrer(B, t, [[W / 2, 0], [W / 2, -LOSA], [-W / 2, -LOSA], [-W / 2, 0]], paleta.concreto);
            if (alto) {
                const n = Math.max(2, Math.round(W / TRABE_SEPARACION));
                const sec = seccionAashto(T);
                for (let k = 0; k < n; k++) {
                    const u = -W / 2 + (W / n) * (k + 0.5);
                    barrer(B, t, sec.map(([a, v]) => [u + a, v - LOSA]), paleta.trabe, true);
                }
            } else {
                // Lejos, la silueta: un solo bloque bajo la losa.
                barrer(B, t, [[W * 0.45, -LOSA], [W * 0.45, -LOSA - T], [-W * 0.45, -LOSA - T], [-W * 0.45, -LOSA]], paleta.trabe, true);
            }
        }
    }

    // Parapetos (barrera tipo New Jersey) donde la rasante ya va levantada.
    for (const t of tramos(est, (a, b) => a.y > 0.6 || b.y > 0.6)) {
        for (const lado of [1, -1]) {
            const b0 = lado * W / 2; const b1 = lado * (W / 2 - 0.38);
            const sec = alto
                ? [[b1, 0], [b1 + lado * 0.08, 0.33], [lado * (W / 2 - 0.16), PARAPETO_ALTO], [b0, PARAPETO_ALTO], [b0, 0]]
                : [[b1, 0], [b1, PARAPETO_ALTO], [b0, PARAPETO_ALTO], [b0, 0]];
            barrer(B, t, ferro ? [[b1, 0], [b1, 0.6], [b0, 0.6], [b0, 0]] : sec, paleta.parapeto, true);
        }
    }

    // Pilas.
    const fondoTrabe = ferro ? 2.2 : LOSA + T;
    for (const p of est) {
        if (p.e !== 2) continue;
        const yTope = p.y - fondoTrabe;
        if (yTope < 0.3) continue;
        const lados = alto ? 12 : 6;
        if (ferro) {
            columna(B, p.x, p.z, 0, yTope, 1.1, lados, paleta.concreto);
            continue;
        }
        const cabezal = Math.min(1.2, yTope * 0.4);
        caja(B, [p.x, 0, p.z], p.lat, W * 0.92, 1.3, yTope - cabezal, yTope, paleta.concreto);
        if (tipo === 'agua') {
            const n = Math.max(3, Math.round(W / 3.2));
            for (let k = 0; k < n; k++) {
                const u = -W * 0.4 + (W * 0.8 * k) / (n - 1);
                // Pilote de 0.76 m: con 8 caras ya se lee redondo.
                columna(B, p.x + p.lat[0] * u, p.z + p.lat[2] * u, 0, yTope - cabezal, 0.38, alto ? 8 : 5, paleta.concreto);
            }
        } else {
            const us = W >= 9 ? [-W * 0.26, W * 0.26] : [0];
            for (const u of us) {
                columna(B, p.x + p.lat[0] * u, p.z + p.lat[2] * u, 0, yTope - cabezal, W >= 9 ? 0.6 : 0.8, lados, paleta.concreto);
            }
        }
    }

    // Estribos: el muro donde la estructura se apoya en el terraplén.
    for (let i = 0; i < est.length; i++) {
        const p = est[i];
        if (!enEstructura(p) || p.y < 0.8) continue;
        const antes = i > 0 ? enEstructura(est[i - 1]) : false;
        const despues = i < est.length - 1 ? enEstructura(est[i + 1]) : false;
        if (antes && despues) continue;
        caja(B, [p.x, 0, p.z], p.dir, 1.0, W + 1.2, 0, p.y - (ferro ? 0.4 : LOSA), paleta.muro);
    }
}

function puentePeatonal(B, est, props, paleta, alto) {
    const W = Math.max(2.4, Math.min(4, props.ancho || 3));
    const ALTO_ARMADURA = 2.6;
    const piso = est[0].y;
    const largo = est[est.length - 1].s;
    const color = paleta.peatonal;
    const grueso = alto ? 0.14 : 0.22;

    // Piso.
    barrer(B, est, [[-W / 2, 0], [W / 2, 0]], paleta.piso);
    barrer(B, est, [[W / 2, 0], [W / 2, -0.35], [-W / 2, -0.35], [-W / 2, 0]], color);

    // Armadura: cuerdas, montantes y diagonales en X a cada lado.
    const paneles = Math.max(2, Math.round(largo / (alto ? 2.5 : 5)));
    for (const lado of [1, -1]) {
        const u = lado * W / 2;
        const punto = (s, v) => { const q = enS(est, s); return [q.x + q.lat[0] * u, q.y + v, q.z + q.lat[2] * u]; };
        for (let k = 0; k < paneles; k++) {
            const s0 = (largo * k) / paneles; const s1 = (largo * (k + 1)) / paneles;
            barra(B, punto(s0, 0), punto(s1, 0), grueso * 1.4, color);
            barra(B, punto(s0, ALTO_ARMADURA), punto(s1, ALTO_ARMADURA), grueso * 1.4, color);
            barra(B, punto(s0, 0), punto(s0, ALTO_ARMADURA), grueso, color);
            barra(B, punto(s0, 0), punto(s1, ALTO_ARMADURA), grueso * 0.8, color);
            if (alto) barra(B, punto(s0, ALTO_ARMADURA), punto(s1, 0), grueso * 0.8, color);
        }
        barra(B, punto(largo, 0), punto(largo, ALTO_ARMADURA), grueso, color);
    }
    // Travesaños superiores que cierran el cajón.
    for (let k = 0; k <= paneles; k++) {
        const q = enS(est, (largo * k) / paneles);
        barra(B, [q.x + q.lat[0] * W / 2, q.y + ALTO_ARMADURA, q.z + q.lat[2] * W / 2],
            [q.x - q.lat[0] * W / 2, q.y + ALTO_ARMADURA, q.z - q.lat[2] * W / 2], grueso, color);
    }

    // Pila central en Y (en el camellón).
    for (const p of est) {
        if (p.e !== 2) continue;
        const yHorquilla = piso - 1.8;
        caja(B, [p.x, 0, p.z], p.dir, 1.0, 1.1, 0, yHorquilla, paleta.concreto);
        for (const lado of [1, -1]) {
            barra(B, [p.x, yHorquilla - 0.2, p.z],
                [p.x + p.lat[0] * lado * W / 2, piso - 0.35, p.z + p.lat[2] * lado * W / 2], 0.45, paleta.concreto);
        }
    }

    // Torres de escalera caladas en los dos extremos.
    const LADO = 5.2;
    const altoTorre = piso + ALTO_ARMADURA + 1.4;
    for (const [p, signo] of [[est[0], -1], [est[est.length - 1], 1]]) {
        const c = [p.x + p.dir[0] * signo * LADO / 2, 0, p.z + p.dir[2] * signo * LADO / 2];
        const esquina = (a, b, y) => [c[0] + p.dir[0] * a * LADO / 2 + p.lat[0] * b * LADO / 2, y,
            c[2] + p.dir[2] * a * LADO / 2 + p.lat[2] * b * LADO / 2];
        const esquinas = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (const [a, b] of esquinas) barra(B, esquina(a, b, 0), esquina(a, b, altoTorre), grueso * 2, color);
        const pisos = Math.max(3, Math.round(altoTorre / (alto ? 1.6 : 3.2)));
        for (let k = 0; k <= pisos; k++) {
            const y = (altoTorre * k) / pisos;
            for (let f = 0; f < 4; f++) {
                const [a0, b0] = esquinas[f]; const [a1, b1] = esquinas[(f + 1) % 4];
                barra(B, esquina(a0, b0, y), esquina(a1, b1, y), grueso, color);
                if (k < pisos && alto) {
                    const y1 = (altoTorre * (k + 1)) / pisos;
                    // Rombo de la celosía: dos diagonales por cara y por tramo.
                    barra(B, esquina(a0, b0, y), esquina(a1, b1, y1), grueso * 0.7, color);
                    barra(B, esquina(a1, b1, y), esquina(a0, b0, y1), grueso * 0.7, color);
                    const m0 = [(a0 + a1) / 2, (b0 + b1) / 2];
                    barra(B, esquina(m0[0], m0[1], y), esquina(m0[0], m0[1], y1), grueso * 0.6, color);
                }
            }
        }
        caja(B, c, p.dir, LADO, LADO, altoTorre - 0.2, altoTorre, color);
    }
}

function andador(B, est, props, paleta) {
    const W = Math.max(1.5, Math.min(4, props.ancho || 2));
    const color = props.material === 'madera' ? paleta.madera : paleta.parapeto;
    barrer(B, est, [[-W / 2, 0], [W / 2, 0]], color);
    barrer(B, est, [[W / 2, 0], [W / 2, -0.15], [-W / 2, -0.15], [-W / 2, 0]], color);
    const largo = est[est.length - 1].s;
    const claro = props.claro || 3;
    const n = Math.max(1, Math.round(largo / claro));
    const BARANDAL = 1.0;
    let previos = null;
    for (let k = 0; k <= n; k++) {
        const q = enS(est, (largo * k) / n);
        const postes = [1, -1].map((lado) => [q.x + q.lat[0] * lado * (W / 2 - 0.06), q.z + q.lat[2] * lado * (W / 2 - 0.06)]);
        postes.forEach(([x, z], i) => {
            barra(B, [x, 0, z], [x, q.y + BARANDAL, z], 0.12, color);
            if (previos) barra(B, [previos[i][0], previos.y + BARANDAL, previos[i][1]], [x, q.y + BARANDAL, z], 0.08, color);
        });
        previos = Object.assign(postes, { y: q.y });
    }
}

/**
 * Malla de un puente. `props` son las propiedades de la tesela (tipo, eje,
 * ancho, trabe, claro, material); `aLocal(lng, lat)` → [x, z] en metros;
 * `paleta` colores RGB 0..1 (concreto, trabe, parapeto, muro, rodamiento,
 * balasto, peatonal, piso, madera); `alto` el nivel de detalle.
 * Devuelve { posiciones, normales, colores } o null si el eje no sirve.
 */
export function construirPuente(props, aLocal, paleta, alto = true) {
    const eje = decodificarEje(props?.eje);
    if (!eje.length) return null;
    const est = estacionesDe(eje, aLocal);
    props = { ...props, lat: eje[0].lat };
    const B = crearBuffer();
    B.tablero = crearBuffer();
    B.esTablero = (color) => color === paleta.rodamiento || color === paleta.balasto || color === paleta.piso;
    switch (props.tipo) {
        case 'peatonal': puentePeatonal(B, est, props, paleta, alto); break;
        case 'andador': andador(B, est, props, paleta); break;
        default: puenteVial(B, est, props, paleta, alto);
    }
    const T = B.tablero;
    if (!B.n && !T.n) return null;
    // El tablero primero: `triangulosTablero` marca dónde acaba su grupo.
    const juntar = (k) => { const out = new Float32Array(T.n + B.n); out.set(T[k].subarray(0, T.n)); out.set(B[k].subarray(0, B.n), T.n); return out; };
    return {
        posiciones: juntar('pos'),
        normales: juntar('nor'),
        colores: juntar('col'),
        triangulosTablero: T.n / 9,
    };
}
