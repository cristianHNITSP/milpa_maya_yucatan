/**
 * La miniatura de una parcela: un CROQUIS visto desde arriba, en SVG.
 *
 * Pedido: "yo quiero que sea instantáneo", "un croquis bien hecho 3D, sin
 * dependencias del mapa a menos que lo abra en Ver más información", "que
 * esté súper completo y bien logrado". Antes la miniatura era una foto de un
 * mapa WebGL montado aparte (FabricaMiniaturas): ~9 s la primera, y cada mapa
 * soltado forzaba la pérdida de un contexto WebGL hasta agotar los que el
 * navegador concede (en el iPhone, la pestaña se reiniciaba). Esto se dibuja
 * en el primer cuadro y no toca la GPU.
 *
 * Qué se dibuja, de atrás hacia delante:
 *   · la sombra y la LOSA de tierra (el trazo, con espesor);
 *   · cada mecate del color de su cultivo, con sus SURCOS en perspectiva (y
 *     plantitas cuando son pocos); los "sin usar", tierra pelona;
 *   · el riego: cintas de goteo y aspersores con su círculo mojado;
 *   · la tubería (con su filo), los cables y la zona del equipo;
 *   · bomba, controlador y paneles como piezas 3D (exageradas: a tamaño real
 *     medirían menos de un píxel en una parcela grande).
 *
 * Vista casi aérea desde el sur, con el norte arriba como en el mapa. Mismas medidas que el trazado: los mecates salen de
 * `mecatesPintados`, el equipo de `trazadoVigente` (o la previa sin cálculo).
 */
import { useEffect, useMemo, useState } from 'react';
import { mecatesPintados } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
import { metrosPorGradoLat, metrosPorGradoLng } from '../utils/mecates';
import { estiloVisual, onCambioEstiloVisual } from '../utils/estiloVisual';
import './CroquisParcela.css';

const ANCHO = 400;
const ALTO = 200;
// Casi aérea y con el norte ARRIBA, como el mapa (pedido: "un poco más de
// vista aérea"; girada 30° y más rasante, la forma no se parecía a la del
// detalle).
const GIRO = 0;
// PLANO, visto desde arriba (pedido 2026-10-08: "ya no quiero perspectiva
// 3D del croquis"): sin acortar el norte ni levantar alturas. Las piezas
// del equipo quedan como su planta.
const ACHATE = 1;     // cuánto se acorta el eje norte (1 = cenital)
const ALZA = 0;       // cuánto sube en pantalla un metro de altura
// Topes para que una parcela enorme no reviente el SVG de una tarjeta.
const TOPE_SURCOS_MECATES = 400;
const TOPE_PLANTAS_MECATES = 160;
const TOPE_GOTEROS = 2500;
const TOPE_CINTAS = 300;
const TOPE_ASPERSORES = 250;

const f1 = (n) => Math.round(n * 10) / 10;
const camino = (pts, cerrar = true) => `M${pts.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L')}${cerrar ? 'Z' : ''}`;
const mezcla = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export default function CroquisParcela({ parcela, className = '' }) {
    // Fuera del memo y en variables propias (como `puntoPozo` en
    // MecateDetalleModal.jsx): el compilador de React no preserva un memo que
    // navega `parcela?.x` por dentro.
    const vertices = parcela?.vertices;
    const celdas = parcela?.celdas;
    const meta = parcela?.rejilla_meta;
    const trazado = parcela?.trazadoVigente ?? parcela?.trazadoPrevio ?? null;
    const d = useMemo(() => (Array.isArray(vertices) && vertices.length >= 3
        ? armar(vertices, celdas, meta, trazado) : null), [vertices, celdas, meta, trazado]);
    // El estilo visual del mapa ('natural' | 'endfield'): el croquis lo sigue.
    const [estilo, setEstilo] = useState(estiloVisual);
    useEffect(() => onCambioEstiloVisual(setEstilo), []);
    if (!d) return null;
    return (
        <svg className={`croquis croquis--${estilo} ${className}`} viewBox={`0 0 ${ANCHO} ${ALTO}`}
             preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <defs>
                {/* El suelo alejándose: más claro hacia el horizonte. */}
                <linearGradient id="croquis-fondo" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" className="croquis__fondo-lejos" />
                    <stop offset="1" className="croquis__fondo-cerca" />
                </linearGradient>
                <filter id="croquis-difuso" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="6" />
                </filter>
            </defs>
            <rect width={ANCHO} height={ALTO} fill="url(#croquis-fondo)" />
            {/* El suelo en perspectiva: una cuadrícula tenue alrededor de la
                parcela, para que no flote en un fondo vacío. */}
            <path d={d.suelo} className="croquis__suelo" />
            <path d={d.sombra} className="croquis__sombra" filter="url(#croquis-difuso)" />
            {/* La losa: el trazo bajado su espesor, y las caras que dan a la cámara. */}
            <path d={d.fondoLosa} className="croquis__losa-lado" />
            {d.lados.map((l) => <path key={l.k} d={l.d} className="croquis__losa-lado" style={{ opacity: l.luz }} />)}
            <path d={d.tapa} className="croquis__tierra" />
            {/* SIN recortar al trazo: el mecate del borde se cuenta ENTERO en
                el cálculo y el mapa 3D lo dibuja entero; recortado, el croquis
                decía otra cosa (reportado). */}
            <g>
            {d.mecates.map((m) => (
                <path key={m.k} d={m.d} style={{ fill: m.color }}
                      className={m.sembrado ? 'croquis__mecate' : 'croquis__mecate croquis__mecate--sin-usar'} />
            ))}
            {Object.entries(d.surcos).map(([color, ds]) => (
                <path key={color} d={ds.join('')} style={{ stroke: color }} className="croquis__surco" />
            ))}
            {/* Matas vistas desde arriba: una roseta de hojas con su centro. */}
            {d.plantas.map((p) => (
                <g key={p.k}>
                    <circle cx={p.x} cy={p.y} r={p.r} style={{ fill: p.color }} className="croquis__mata" />
                    <circle cx={p.x} cy={p.y} r={p.r * 0.35} className="croquis__brote" />
                </g>
            ))}
            {d.cintas.length > 0 && <path d={d.cintas.join('')} className="croquis__cinta" />}
            {d.goteros.length > 0 && <path d={d.goteros.join('')} className="croquis__gotero" />}
            </g>
            {d.mojado.map((a) => <ellipse key={a.k} cx={a.x} cy={a.y} rx={a.rx} ry={a.ry} className="croquis__mojado" />)}
            <path d={d.tapa} className="croquis__filo" />
            {d.zonaEquipo && <path d={d.zonaEquipo} className="croquis__zona-equipo" />}
            {d.cables.length > 0 && <path d={d.cables.join('')} className="croquis__cable" />}
            {/* La TUBERÍA (PVC claro con filo, del pozo a la orilla) y la
                MANGUERA (azul, más fina, entre los mecates): distintas, como
                en el mapa y la propuesta. */}
            {d.tuberias.length > 0 && (
                <>
                    <path d={d.tuberias.join('')} className="croquis__tuberia-filo" />
                    <path d={d.tuberias.join('')} className="croquis__tuberia" />
                </>
            )}
            {d.mangueras.length > 0 && <path d={d.mangueras.join('')} className="croquis__manguera" />}
            {d.aspersores.map((a) => (
                <g key={a.k} className="croquis__aspersor">
                    <circle cx={a.x} cy={a.y} r={a.r} />
                    <path d={`M${a.x - a.r * 1.5} ${a.y}H${a.x + a.r * 1.5}M${a.x} ${a.y - a.r * 1.5}V${a.y + a.r * 1.5}`} className="croquis__aspersor-brazo" />
                </g>
            ))}
            {d.piezas.map((p) => <g key={p.k} className={`croquis__pieza croquis__pieza--${p.tipo}`}>{p.dibujo}</g>)}
        </svg>
    );
}

/** Toda la geometría ya proyectada a la caja del SVG. Pura. */
function armar(vertices, celdas, meta, trazado) {
    const cLng = vertices.reduce((s, v) => s + v[0], 0) / vertices.length;
    const cLat = vertices.reduce((s, v) => s + v[1], 0) / vertices.length;
    const mLng = metrosPorGradoLng(cLat);
    const mLat = metrosPorGradoLat(cLat);
    const cos = Math.cos(GIRO); const sin = Math.sin(GIRO);
    // [lng, lat] → metros locales girados. `z` (altura) en metros.
    const giro = ([lng, lat]) => {
        const x = (lng - cLng) * mLng; const y = (lat - cLat) * mLat;
        return [x * cos - y * sin, x * sin + y * cos];
    };
    const plano = ([gx, gy], z = 0) => [gx, -gy * ACHATE - z * ALZA];

    const anillo = vertices.map(giro);
    const xs = anillo.map((p) => p[0]); const ys = anillo.map((p) => p[1]);
    const lado = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
    const espesor = lado * 0.035;      // la losa, delgada: es un corte de tierra

    // Escala y centro: la losa entera en el 76 % del ancho, un poco arriba
    // del centro (abajo van los chips de la tarjeta).
    // Con el EQUIPO dentro del encuadre: al agrandar el croquis, un pozo
    // fuera de la parcela se salía de la tarjeta.
    const puntosEquipo = (trazado?.equipo?.features ?? [])
        .filter((f) => f.geometry?.type === 'Point').map((f) => giro(f.geometry.coordinates));
    const proyectados = [...anillo.map((p) => plano(p)), ...anillo.map((p) => plano(p, -espesor)), ...puntosEquipo.map((p) => plano(p))];
    const px0 = Math.min(...proyectados.map((p) => p[0])); const px1 = Math.max(...proyectados.map((p) => p[0]));
    const py0 = Math.min(...proyectados.map((p) => p[1])); const py1 = Math.max(...proyectados.map((p) => p[1]));
    // Alto útil: la tarjeta es más ancha que 2:1 y el `slice` recorta ~8 %
    // arriba y abajo; y los chips tapan el último cuarto.
    // 0.46: en escritorio la tarjeta es casi 3:1 y el recorte vertical llega
    // al 14 % por lado (medido: rozaba el borde con 0.56).
    // Más grande (2026-10-09, "hazlos un poco más grandes, se ven re bien"):
    // 70 %→82 % del ancho y 40 %→46 % del alto (más, y en escritorio tocaba el borde de arriba).
    const k = Math.min((ANCHO * 0.82) / Math.max(px1 - px0, 1e-6), (ALTO * 0.46) / Math.max(py1 - py0, 1e-6));
    const ox = ANCHO / 2 - ((px0 + px1) / 2) * k;
    const oy = ALTO * 0.45 - ((py0 + py1) / 2) * k;
    const P = (g, z = 0) => { const [a, b] = plano(g, z); return [ox + a * k, oy + b * k]; };
    const Pll = (ll, z = 0) => P(giro(ll), z);

    const d = { lados: [], mecates: [], surcos: {}, plantas: [], mojado: [], cintas: [], goteros: [], cables: [], tuberias: [], mangueras: [], aspersores: [], piezas: [] };

    // ── El suelo: cuadrícula en perspectiva, más allá de la parcela ──────
    {
        const paso = lado / 4;
        const gx0 = Math.min(...xs) - lado * 3; const gx1 = Math.max(...xs) + lado * 3;
        const gy0 = Math.min(...ys) - lado * 3; const gy1 = Math.max(...ys) + lado * 3;
        const lineas = [];
        for (let x = Math.ceil(gx0 / paso) * paso; x <= gx1; x += paso) lineas.push(camino([P([x, gy0], -espesor), P([x, gy1], -espesor)], false));
        for (let y = Math.ceil(gy0 / paso) * paso; y <= gy1; y += paso) lineas.push(camino([P([gx0, y], -espesor), P([gx1, y], -espesor)], false));
        d.suelo = lineas.join('');
    }

    // ── La losa ─────────────────────────────────────────────────────────
    d.tapa = camino(anillo.map((g) => P(g)));
    d.fondoLosa = camino(anillo.map((g) => P(g, -espesor)));
    d.sombra = camino(anillo.map((g) => P([g[0] + lado * 0.04, g[1] - lado * 0.05], -espesor)));
    for (let i = 0; i < anillo.length; i += 1) {
        const a = anillo[i]; const b = anillo[(i + 1) % anillo.length];
        // Solo los cantos que dan al sur (a la cámara): en pantalla, el
        // borde de abajo de la tapa. Con el anillo en cualquier sentido.
        const [sa, sb] = [P(a), P(b)];
        const medio = P([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - lado * 0.01]);
        const dentro = puntoEnAnillo(medio, anillo.map((g) => P(g)));
        if (dentro) continue;
        if (Math.abs(sb[0] - sa[0]) < 1e-6) continue;
        const luz = 0.7 + 0.3 * Math.abs(sb[0] - sa[0]) / Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
        d.lados.push({ k: `l${i}`, d: camino([sa, sb, P(b, -espesor), P(a, -espesor)]), luz });
    }

    // ── Los mecates ─────────────────────────────────────────────────────
    const mecates = mecatesPintados(vertices, celdas, meta?.expandidas, colorDeCultivoId, meta?.angulo ?? 0);
    const sembrados = mecates.filter((m) => m.cultivoId != null);
    for (const m of mecates) {
        d.mecates.push({ k: m.clave, d: camino(m.esquinas.map((v) => Pll(v))), color: m.color, sembrado: m.cultivoId != null });
    }
    if (sembrados.length <= TOPE_SURCOS_MECATES) {
        const conPlantas = sembrados.length <= TOPE_PLANTAS_MECATES;
        const metroPx = k * Math.hypot(cos, sin);
        for (const m of sembrados) {
            const [c0, c1, c2, c3] = m.esquinas;
            if (!c3) continue;
            const surcos = 5;
            for (let s = 1; s <= surcos; s += 1) {
                const t = s / (surcos + 1);
                const a = mezcla(c0, c3, t); const b = mezcla(c1, c2, t);
                const pa = Pll(a); const pb = Pll(b);
                (d.surcos[m.color] ??= []).push(`M${f1(pa[0])} ${f1(pa[1])}L${f1(pb[0])} ${f1(pb[1])}`);
                if (conPlantas) {
                    for (let q = 1; q <= 5; q += 1) {
                        const [x, y] = Pll(mezcla(a, b, (q - 0.5) / 5));
                        d.plantas.push({ k: `${m.clave}-${s}-${q}`, x: f1(x), y: f1(y), r: f1(Math.max(0.8, Math.min(1.8, metroPx * 0.45))), color: m.color });
                    }
                }
            }
        }
    }

    // ── El riego ────────────────────────────────────────────────────────
    const emisores = trazado?.emisores?.features ?? [];
    // Las cintas y sus GOTEROS, a su separación (la elegida; o a un
    // múltiplo, para que no se vuelvan una raya).
    const cintasRiego = emisores.filter((f) => f.properties?.tipo === 'cinta' && f.geometry?.type === 'LineString').slice(0, TOPE_CINTAS);
    for (const c of cintasRiego) {
        const pts = c.geometry.coordinates.map((v) => Pll(v));
        d.cintas.push(camino(pts, false));
        const sepPx = Number(c.properties?.separacion_goteros_m ?? 0.3) * k;
        const paso = sepPx * Math.max(1, Math.ceil(3.2 / Math.max(sepPx, 1e-6)));
        for (let i = 1; i < pts.length && d.goteros.length < TOPE_GOTEROS; i += 1) {
            const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i];
            const largo = Math.hypot(x1 - x0, y1 - y0);
            for (let t = paso / 2; t < largo && d.goteros.length < TOPE_GOTEROS; t += paso) {
                const x = x0 + ((x1 - x0) * t) / largo; const y = y0 + ((y1 - y0) * t) / largo;
                d.goteros.push(`M${f1(x)} ${f1(y)}h0`);
            }
        }
    }
    emisores.filter((f) => f.properties?.tipo === 'aspersor' && f.geometry?.type === 'Point').slice(0, TOPE_ASPERSORES)
        .forEach((a, i) => {
            const [x, y] = Pll(a.geometry.coordinates);
            const radio = Number(a.properties?.radio_mojado_m ?? a.properties?.alcance_m ?? 0) * k;
            if (radio > 1) d.mojado.push({ k: `m${i}`, x: f1(x), y: f1(y), rx: f1(radio), ry: f1(radio * ACHATE) });
            d.aspersores.push({ k: `a${i}`, x: f1(x), y: f1(y), r: f1(Math.max(1.8, k * 0.5)) });
        });

    // ── El equipo ───────────────────────────────────────────────────────
    const equipo = trazado?.equipo?.features ?? [];
    for (const f of equipo) {
        const t = f.properties?.tipo; const g = f.geometry;
        if (!g) continue;
        if (t === 'tuberia') {
            const lineas = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];
            for (const l of lineas) if (l.length >= 2) d.tuberias.push(camino(l.map((v) => Pll(v)), false));
        } else if (t === 'manguera_red') {
            const lineas = g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : [];
            for (const l of lineas) if (l.length >= 2) d.mangueras.push(camino(l.map((v) => Pll(v)), false));
        } else if ((t === 'cable_cc' || t === 'cable_bomba') && g.type === 'LineString') {
            d.cables.push(camino(g.coordinates.map((v) => Pll(v)), false));
        } else if (t === 'zona_equipo' && g.type === 'Polygon') {
            d.zonaEquipo = camino(g.coordinates[0].map((v) => Pll(v)));
        }
    }
    // Las piezas, en PLANTA y exageradas hasta un mínimo legible (pedido:
    // "el pozo y el controlador, un poco más grandes").
    for (const [i, f] of equipo.entries()) {
        const tipo = f.properties?.tipo;
        if (!['bomba', 'controlador', 'estructura'].includes(tipo) || f.geometry?.type !== 'Point') continue;
        const [x, y] = Pll(f.geometry.coordinates);
        const [w0, d0] = f.properties.dim_m ?? [1, 1, 1];
        if (tipo === 'bomba') d.piezas.push({ k: `b${i}`, tipo, dibujo: pozo(x, y, Math.max(8, (Math.max(w0, d0) * k) / 2)) });
        else if (tipo === 'controlador') d.piezas.push({ k: `c${i}`, tipo, dibujo: controlador(x, y, Math.max(13, w0 * k), Math.max(9, d0 * k)) });
        else {
            const n = Math.max(1, Number(f.properties.paneles_en_fila ?? f.properties.n ?? 1));
            const mod = Math.max(6, (w0 * k) / n);
            d.piezas.push({ k: `e${i}`, tipo: 'panel', dibujo: filaPaneles(x, y, n, mod, Math.max(9, d0 * k)) });
        }
    }
    return d;
}

// ── Las piezas del equipo, vistas desde arriba (px de la caja del SVG) ──
/** El pozo: brocal, agua al fondo y la bomba con su tubo de salida. */
function pozo(x, y, r) {
    return (
        <>
            <circle cx={x} cy={y} r={r * 1.15} className="croquis__sombra-pieza" />
            <circle cx={x} cy={y} r={r} className="croquis__brocal" />
            <circle cx={x} cy={y} r={r * 0.68} className="croquis__agua" />
            <rect x={x - r * 0.32} y={y - r * 0.32} width={r * 0.64} height={r * 0.64} rx={r * 0.12} className="croquis__bomba" />
            <circle cx={x} cy={y} r={r * 0.12} className="croquis__eje" />
        </>
    );
}

/** El controlador: gabinete con su pantalla y su luz. */
function controlador(x, y, w, h) {
    return (
        <>
            <rect x={x - w / 2 + 1} y={y - h / 2 + 1.2} width={w} height={h} rx={1.6} className="croquis__sombra-pieza" />
            <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={1.6} className="croquis__gabinete" />
            <rect x={x - w * 0.32} y={y - h * 0.3} width={w * 0.46} height={h * 0.38} rx={0.6} className="croquis__pantalla" />
            <circle cx={x + w * 0.3} cy={y - h * 0.12} r={Math.max(0.9, h * 0.1)} className="croquis__led" />
        </>
    );
}

/** Una fila de paneles: cada módulo con su marco y sus celdas. */
function filaPaneles(x, y, n, mod, alto) {
    const ancho = n * mod;
    const x0 = x - ancho / 2; const y0 = y - alto / 2;
    return (
        <>
            <rect x={x0 + 1} y={y0 + 1.4} width={ancho} height={alto} className="croquis__sombra-pieza" />
            {Array.from({ length: n }, (_, j) => {
                const xm = x0 + j * mod;
                const celdas = [];
                for (let c = 1; c < 3; c += 1) celdas.push(`M${f1(xm + (mod * c) / 3)} ${f1(y0)}V${f1(y0 + alto)}`);
                for (let c = 1; c < 4; c += 1) celdas.push(`M${f1(xm)} ${f1(y0 + (alto * c) / 4)}H${f1(xm + mod)}`);
                return (
                    <g key={j}>
                        <rect x={xm + 0.3} y={y0} width={mod - 0.6} height={alto} className="croquis__panel" />
                        <path d={celdas.join('')} className="croquis__celda" />
                    </g>
                );
            })}
        </>
    );
}

function puntoEnAnillo([x, y], anillo) {
    let dentro = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i, i += 1) {
        const [xi, yi] = anillo[i]; const [xj, yj] = anillo[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
}
