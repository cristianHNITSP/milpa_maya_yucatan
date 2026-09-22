// Administración → Operación: el tablero.
//
// Un tablero de verdad, no una pizarra de tarjetas iguales (reportado: "no
// parece un dashboard"). Referencia: el tablero de "feedback" de React Bits
// Pro, rehecho con el kit. La distribución es una rejilla de 12 columnas
// (Operacion.css, por consulta de contenedor, no de ventana):
//
//   ┌──────────────┬──────────────┬──────────────┐
//   │ este mes     │ este mes     │ por estado   │   losetas de cifra
//   ├──────────────┴──────────┬───┴──────────────┤
//   │ altas por mes (8)       │ municipios (4)   │   la gráfica GRANDE
//   ├─────────────────────────┼──────────────────┤
//   │ superficie/potencia (8) │ cultivos (4)     │
//   └─────────────────────────┴──────────────────┘
//
// Las gráficas se dibujan al tamaño REAL del hueco (ancho medido con
// ResizeObserver, alto fijo), no con un viewBox que escala: así las letras
// miden lo que deben, las barras son anchas y se puede apuntar con el dedo
// (reportado: "muy pequeña para interactuar").
//
// Todo lo que enseña un dato ENTRA animado (Operacion.css): las barras crecen
// desde la base, las de ranking desde la izquierda, la chispa se traza, los
// puntos de la nube brotan y las cifras cuentan (CountUp). Con reducir
// movimiento o gama baja, nada de eso.
//
// Piezas del kit: SpotlightCard, GlassIcon, CountUp, JellyRadio, Seccion /
// SeccionTitulo, Hueso y la burbuja de lectura (useTooltip / Tooltip).
//
// Dataviz: magnitud = UN tono (rankings en marca; las barras de un mes en el
// color de su serie, las demás en su tinte); el texto lleva tinta de texto;
// los estados sí son identidad (`colorEstado`, validada para daltonismo) y
// llevan leyenda con cuenta; sin datos se dice, no se dibuja un eje vacío.
import { useLayoutEffect, useMemo, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, arrowDownOutline, arrowUpOutline, bulbOutline, checkmarkCircleOutline, chevronForwardOutline, documentTextOutline, flashOutline, gridOutline, hardwareChipOutline, leafOutline, removeOutline, searchOutline, timeOutline, trendingUpOutline, waterOutline } from 'ionicons/icons';
import { useTheme } from '../../context/ThemeContext';
import SpotlightCard from '../bits/SpotlightCard';
import CountUp from '../bits/CountUp';
import JellyRadio from '../bits/JellyRadio';
import { GlassIcon } from '../bits/GlassIcons';
import { Seccion, SeccionTitulo, Rotulo, Renglon } from '../bits/Seccion';
import { Hueso } from '../LoadingSkeletons';
import Boton from '../bits/Boton';
import { leerAccion, TONO_CHIP } from '../../pages/data/auditoria.data';
import { cuando } from '../../utils/formatoAviso';
import { colorEstado, colorSerie } from './paleta';
import { useTooltip } from './useTooltip';
import { Tooltip } from './Tooltip';
import './Operacion.css';

const fmt = (n, d = 0) => (n === null || n === undefined || Number.isNaN(n)
    ? 'Sin dato'
    : Number(n).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));

const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesCorto = (iso) => {
    const m = Number(String(iso).slice(5, 7));
    return MESES[m - 1] ?? String(iso).slice(5);
};
const mesLargo = (iso) => `${mesCorto(iso)} ${String(iso).slice(0, 4)}`;

// El tamaño real de una caja (ResizeObserver): las gráficas se dibujan a
// ese ancho y alto, en píxeles, no escaladas. La caja llena lo que su bloque
// le deja (Operacion.css, `.op-grafica`), así que la gráfica crece con él.
function useMedida(ref) {
    const [medida, setMedida] = useState({ ancho: 0, alto: 0 });
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const leer = (w, h) => setMedida((m) => (m.ancho === w && m.alto === h ? m : { ancho: w, alto: h }));
        leer(el.clientWidth, el.clientHeight);
        const ro = new ResizeObserver(([e]) => leer(Math.round(e.contentRect.width), Math.round(e.contentRect.height)));
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref]);
    return medida;
}

// Marcas de eje en números REDONDOS (0, 5, 10…): el paso 1/2/5 ×10^n que
// deje entre tres y cinco marcas.
function escalaBonita(maximo) {
    if (!(maximo > 0)) return { tope: 1, marcas: [0, 1] };
    const bruto = maximo / 4;
    const magnitud = 10 ** Math.floor(Math.log10(bruto));
    const norm = bruto / magnitud;
    const paso = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * magnitud;
    const tope = Math.ceil(maximo / paso) * paso;
    const marcas = [];
    for (let v = 0; v <= tope + paso / 2; v += paso) marcas.push(Number(v.toFixed(6)));
    return { tope, marcas };
}

// Último mes contra el anterior de una serie [{mes, cantidad}].
function ultimoYDelta(serie) {
    const n = serie?.length ?? 0;
    const ultimo = n ? (serie[n - 1].cantidad || 0) : 0;
    const previo = n > 1 ? (serie[n - 2].cantidad || 0) : null;
    const delta = previo === null ? null : ultimo - previo;
    return { ultimo, previo, delta };
}

/* ── Losetas de cifra ──────────────────────────────────────────────────── */

/**
 * La chispa: los doce meses en una línea con su área, al ancho de la loseta
 * y con lectura. Se TRAZA al entrar (pathLength + dasharray, Operacion.css).
 * Al pasar el puntero (o el dedo) por encima, el mes más cercano se marca y
 * la burbuja dice su cifra: la chispa no es adorno, se puede leer entera
 * (reportado: "no me deja interactuar con la gráfica").
 */
function Chispa({ serie, color, nombre }) {
    const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
    const { ancho: W } = useMedida(cajaRef);
    const [senalado, setSenalado] = useState(null);
    const datos = (serie || []).map((p) => p.cantidad || 0);
    const hay = datos.length >= 2 && datos.some((v) => v > 0);
    const H = 48;
    const max = Math.max(...datos, 1);
    const n = datos.length;
    const x = (i) => 6 + (n > 1 ? (i / (n - 1)) * (W - 12) : 0);
    const y = (v) => 6 + (H - 12) * (1 - v / max);
    const linea = datos.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    const ult = n - 1;
    const idx = senalado ?? ult;

    const apuntar = (ev) => {
        const caja = ev.currentTarget.getBoundingClientRect();
        if (!caja.width || n < 2) return;
        const i = Math.round(((ev.clientX - caja.left - 6) / (W - 12)) * (n - 1));
        const k = Math.max(0, Math.min(n - 1, i));
        setSenalado(k);
        mostrar(ev, { valor: `${fmt(datos[k])} ${nombre}`, serie: mesLargo(serie[k].mes), color });
    };
    const salir = () => { setSenalado(null); ocultar(); };

    return (
        <div
            className="op-chispa"
            ref={cajaRef}
            onPointerDown={hay ? apuntar : undefined}
            onPointerMove={hay ? apuntar : undefined}
            onPointerLeave={hay ? salir : undefined}
        >
            {hay && W > 40 && (
                <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
                    <polygon className="op-chispa__area" points={`${x(0)},${H - 6} ${linea} ${x(ult)},${H - 6}`} fill={color} />
                    <polyline className="op-chispa__linea" pathLength="1" points={linea} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                    {senalado !== null && <line className="op-chispa__guia" x1={x(idx)} x2={x(idx)} y1={4} y2={H - 6} />}
                    <circle className="op-chispa__punto" cx={x(idx)} cy={y(datos[idx])} r={senalado !== null ? 4.5 : 3.5} fill={color} />
                </svg>
            )}
            <Tooltip lectura={lectura} />
        </div>
    );
}

/**
 * Loseta de una cifra: icono mate, rótulo, cifra grande que cuenta, la
 * variación contra el mes anterior como pastilla tintada (sube/baja/igual,
 * siempre con flecha: el color nunca va solo), contexto y la chispa a lo
 * ancho, que se puede leer.
 */
export function LosetaCifra({ icono, color = 'primary', rotulo, valor, contexto, delta, deltaTexto, serie, tono, nombre, indice = 0 }) {
    const signo = delta === null || delta === undefined ? null : Math.sign(delta);
    return (
        <SpotlightCard as="article" className="op-loseta" style={{ '--i': indice }}>
            <div className="op-loseta__cabeza">
                <GlassIcon icon={icono} color={color} tam="2.25rem" />
                <span className="op-loseta__rotulo">{rotulo}</span>
            </div>
            <div className="op-loseta__textos">
                <div className="op-loseta__fila">
                    <span className="op-loseta__cifra"><CountUp to={valor} /></span>
                    {signo !== null && (
                        <span className={`op-delta op-delta--${signo > 0 ? 'sube' : signo < 0 ? 'baja' : 'igual'}`}>
                            <IonIcon icon={signo > 0 ? arrowUpOutline : signo < 0 ? arrowDownOutline : removeOutline} aria-hidden="true" />
                            {deltaTexto}
                        </span>
                    )}
                </div>
                {contexto && <span className="op-loseta__contexto">{contexto}</span>}
            </div>
            <Chispa serie={serie} color={tono} nombre={nombre} />
        </SpotlightCard>
    );
}

/**
 * Los estados de un proyecto son una partición: barra apilada (los tramos
 * crecen al entrar) y leyenda con cuenta y porcentaje. Cabe en una loseta y
 * la cifra de cada parte va escrita, no hay que adivinarla de un ángulo.
 */
export function ReparoEstados({ datos }) {
    const { dark } = useTheme();
    const total = (datos || []).reduce((a, d) => a + (d.cantidad || 0), 0);
    if (!total) return <span className="op-loseta__contexto">Sin proyectos todavía</span>;
    return (
        <div className="op-loseta__textos op-loseta__textos--estados">
            <div className="op-loseta__fila">
                <span className="op-loseta__cifra"><CountUp to={total} /></span>
                <span className="op-loseta__contexto">{total === 1 ? 'proyecto' : 'proyectos'}</span>
            </div>
            <div className="op-apilada" role="img" aria-label={datos.map((d) => `${capital(d.estado)}: ${d.cantidad}`).join(', ')}>
                {datos.map((d, i) => (
                    <span
                        key={d.estado}
                        className="op-apilada__tramo"
                        title={`${capital(d.estado)}: ${fmt(d.cantidad)}`}
                        style={{ '--i': i, flexGrow: d.cantidad || 0, background: colorEstado(d.estado, dark) }}
                    />
                ))}
            </div>
            <ul className="op-leyenda">
                {datos.map((d) => (
                    <li key={d.estado}>
                        <span className="op-leyenda__punto" style={{ background: colorEstado(d.estado, dark) }} />
                        <span className="op-leyenda__texto">{capital(d.estado)}</span>
                        <span className="op-leyenda__valor">{fmt(d.cantidad)} · {fmt((d.cantidad / total) * 100, 0)}%</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/* ── Ranking ───────────────────────────────────────────────────────────── */

/**
 * Puesto, nombre, cuenta, cuota del total y una barra fina que crece al
 * entrar. La barra va sobre el MÁXIMO (compara entre filas); la cuota, sobre
 * el total. Un solo tono: es magnitud, no identidad. Se numera porque aquí
 * el orden SÍ es información. Toda la fila responde al puntero.
 */
export function Ranking({ datos, claveEtiqueta, titulo, unidad = 'parcelas', maximoFilas = 7, resumen }) {
    const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
    const filas = useMemo(() => (datos || []).slice(0, maximoFilas), [datos, maximoFilas]);
    const total = (datos || []).reduce((a, d) => a + (d.cantidad || 0), 0);
    const maximo = Math.max(0, ...filas.map((d) => d.cantidad || 0));
    return (
        <Seccion className="op-bloque">
            <SeccionTitulo>
                <Rotulo>{titulo}</Rotulo>
                {total > 0 && <span className="op-bloque__nota">{fmt(total)} {unidad}</span>}
            </SeccionTitulo>
            {resumen && <p className="op-bloque__resumen">{resumen}</p>}
            {!filas.length ? (
                <p className="op-vacio">Sin datos todavía</p>
            ) : (
                <div className="op-ranking__caja" ref={cajaRef}>
                <ol className="op-ranking" aria-label={`${titulo}, ${unidad}`}>
                    {filas.map((d, i) => {
                        const nombre = d[claveEtiqueta];
                        const cuota = total ? (d.cantidad / total) * 100 : 0;
                        const ancho = maximo ? (d.cantidad / maximo) * 100 : 0;
                        const abrir = (ev) => mostrar(ev, {
                            valor: `${fmt(d.cantidad)} ${d.cantidad === 1 ? unidad.replace(/s$/, '') : unidad}`,
                            serie: nombre,
                            detalle: `${fmt(cuota, 0)}% del total`,
                        });
                        return (
                            <li
                                key={nombre}
                                className="op-ranking__fila"
                                style={{ '--i': i }}
                                tabIndex={0}
                                onPointerEnter={abrir}
                                onPointerMove={abrir}
                                onPointerLeave={ocultar}
                                onFocus={abrir}
                                onBlur={ocultar}
                            >
                                <span className="op-ranking__puesto mono">{String(i + 1).padStart(2, '0')}</span>
                                <span className="op-ranking__nombre" title={nombre}>{nombre}</span>
                                <span className="op-ranking__cuenta mono">{fmt(d.cantidad)}</span>
                                <span className="op-ranking__cuota">{fmt(cuota, 0)}%</span>
                                <span className="op-ranking__pista">
                                    <span className="op-ranking__barra" style={{ width: `${ancho}%` }} />
                                </span>
                            </li>
                        );
                    })}
                </ol>
                <Tooltip lectura={lectura} />
                </div>
            )}
        </Seccion>
    );
}

/* ── Altas por mes ─────────────────────────────────────────────────────── */

/**
 * Una barra por mes de la serie elegida con las pastillas (Parcelas /
 * Proyectos), al ancho real del bloque. Barras y no líneas porque cada mes es
 * una cuenta cerrada. El mes en curso va lleno y con su cifra encima; los
 * demás, en el tinte de la misma serie. Al apuntar (o tocar) un mes, ese
 * pasa a ser el destacado y la burbuja da su cifra. Las barras crecen desde
 * la base al entrar y al cambiar de serie.
 */
export function BarrasMes({ series, titulo }) {
    const { dark } = useTheme();
    const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
    const { ancho, alto } = useMedida(cajaRef);
    const [clave, setClave] = useState(series?.[0]?.clave ?? '');
    const [senalado, setSenalado] = useState(null);
    const idxSerie = Math.max(0, (series || []).findIndex((s) => s.clave === clave));
    const serie = series?.[idxSerie];
    const datos = useMemo(() => serie?.datos ?? [], [serie]);
    const tono = colorSerie(idxSerie, dark);
    const maximo = useMemo(() => Math.max(1, ...datos.map((p) => p.cantidad || 0)), [datos]);
    const hayAlgo = datos.some((p) => (p.cantidad || 0) > 0);
    const meses = datos.length;
    const destacado = senalado ?? meses - 1;
    const total = datos.reduce((a, p) => a + (p.cantidad || 0), 0);

    const W = ancho;
    const H = alto;
    const M = { i: 40, d: 12, s: 28, inf: 30 };
    const anchoUtil = Math.max(0, W - M.i - M.d);
    const altoUtil = H - M.s - M.inf;
    const paso = meses ? anchoUtil / meses : anchoUtil;
    const anchoBarra = Math.min(48, Math.max(6, paso * 0.56));
    const xBarra = (i) => M.i + i * paso + (paso - anchoBarra) / 2;
    const marcas = escalaBonita(maximo);
    const cadaCuantos = paso >= 34 ? 1 : 2;

    const apuntar = (ev) => {
        const caja = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
        if (!caja?.width || !meses) return;
        const idx = Math.max(0, Math.min(meses - 1, Math.floor((ev.clientX - caja.left - M.i) / paso)));
        setSenalado(idx);
        mostrar(ev, { valor: fmt(datos[idx]?.cantidad || 0), serie: mesLargo(datos[idx]?.mes ?? ''), color: tono });
    };
    const salir = () => { setSenalado(null); ocultar(); };

    return (
        <Seccion className="op-bloque op-bloque--altas">
            <SeccionTitulo>
                <Rotulo>{titulo}</Rotulo>
                {series?.length > 1 && (
                    <JellyRadio
                        className="op-cambio"
                        etiqueta="Qué contar por mes"
                        value={clave}
                        onChange={(v) => { setClave(v); setSenalado(null); }}
                        items={series.map((s) => ({ value: s.clave, label: s.nombre }))}
                    />
                )}
            </SeccionTitulo>
            <p className="op-bloque__resumen">
                <strong className="mono">{fmt(total)}</strong> {serie?.nombre?.toLowerCase()} en los últimos {meses} meses
            </p>
            <div className="op-grafica" ref={cajaRef}>
                {!hayAlgo ? (
                    <p className="op-vacio">Sin movimientos en el periodo</p>
                ) : W > 60 && H > 60 && (
                    <svg
                        key={clave}
                        width={W}
                        height={H}
                        viewBox={`0 0 ${W} ${H}`}
                        className="op-barras"
                        role="img"
                        aria-label={`${titulo}, ${serie.nombre}: ${datos.map((p) => `${mesCorto(p.mes)} ${p.cantidad}`).join(', ')}`}
                    >
                        {marcas.marcas.map((v) => {
                            const y = M.s + altoUtil * (1 - v / marcas.tope);
                            return (
                                <g key={v}>
                                    <line x1={M.i} x2={W - M.d} y1={y} y2={y} className="op-rejilla" />
                                    <text x={M.i - 8} y={y + 4} className="op-eje-texto" textAnchor="end">{fmt(v)}</text>
                                </g>
                            );
                        })}
                        {/* La banda del mes señalado, detrás de su barra. */}
                        {senalado !== null && (
                            <rect className="op-columna" x={M.i + senalado * paso} y={M.s} width={paso} height={altoUtil} rx="6" />
                        )}
                        {datos.map((p, i) => {
                            const v = p.cantidad || 0;
                            const h = altoUtil * (v / marcas.tope);
                            const alto2 = Math.max(v > 0 ? 3 : 0, h);
                            const es = i === destacado;
                            return (
                                <g key={p.mes} className={es ? 'op-mes op-mes--destacado' : 'op-mes'} style={{ '--i': i }}>
                                    <rect
                                        className="op-barra"
                                        x={xBarra(i)}
                                        y={M.s + altoUtil - alto2}
                                        width={anchoBarra}
                                        height={alto2}
                                        rx="4"
                                        fill={tono}
                                    />
                                    {es && (
                                        <text
                                            x={xBarra(i) + anchoBarra / 2}
                                            y={M.s + altoUtil - alto2 - 8}
                                            className="op-barra__cifra"
                                            textAnchor="middle"
                                        >
                                            {fmt(v)}
                                        </text>
                                    )}
                                </g>
                            );
                        })}
                        <line className="op-eje" x1={M.i} x2={W - M.d} y1={M.s + altoUtil} y2={M.s + altoUtil} />
                        {datos.map((p, i) => (
                            (meses - 1 - i) % cadaCuantos === 0 ? (
                                <text
                                    key={p.mes}
                                    x={M.i + i * paso + paso / 2}
                                    y={H - 10}
                                    className={`op-eje-texto${i === destacado ? ' op-eje-texto--activo' : ''}`}
                                    textAnchor="middle"
                                >
                                    {mesCorto(p.mes)}
                                </text>
                            ) : null
                        ))}
                        <rect x={M.i} y={M.s} width={anchoUtil} height={altoUtil} fill="transparent"
                              onPointerDown={apuntar} onPointerMove={apuntar} onPointerLeave={salir} />
                    </svg>
                )}
                <Tooltip lectura={lectura} />
            </div>
        </Seccion>
    );
}

/* ── Superficie contra potencia ────────────────────────────────────────── */

/**
 * Nube de puntos con recta de mínimos cuadrados, al ancho real del bloque.
 * La recta se dibuja SOLO si el backend la mandó, recortada al área (conserva
 * la pendiente, que es lo que dice), y acompañada de su lectura en tres
 * hechos: kWp por hectárea, r² y cuántos proyectos.
 *
 * Lectura por CERCANÍA: al mover el puntero (o el dedo) por el área, se
 * señala el punto más cercano —no hay que acertarle a un círculo— con sus
 * guías punteadas a los dos ejes y el valor de cada uno en su pastilla, y la
 * burbuja con el proyecto. Los demás puntos se apagan un poco. Los puntos
 * brotan al entrar y la recta se traza.
 */
export function Dispersion({ puntos, regresion, titulo, ejeX, ejeY, total, agregado }) {
    const { dark } = useTheme();
    const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
    const { ancho, alto } = useMedida(cajaRef);
    const [cerca, setCerca] = useState(null);
    const color = colorSerie(0, dark);
    const hay = puntos?.length > 0;
    const debil = regresion && regresion.r2 < 0.3;

    const W = ancho;
    const H = alto;
    const M = { i: 60, d: 24, s: 24, inf: 52 };
    const escX = escalaBonita(hay ? Math.max(...puntos.map((p) => p.x), 0) : 0);
    const escY = escalaBonita(hay ? Math.max(...puntos.map((p) => p.y), 0) : 0);
    const px = (v) => M.i + (v / escX.tope) * (W - M.i - M.d);
    const py = (v) => H - M.inf - (v / escY.tope) * (H - M.s - M.inf);

    const recta = (() => {
        if (!regresion || !hay) return null;
        const { pendiente: m, interseccion: b } = regresion;
        const y = (x) => m * x + b;
        let x0 = 0;
        let x1 = escX.tope;
        if (m === 0) {
            if (b < 0 || b > escY.tope) return null;
        } else {
            const xa = (0 - b) / m;
            const xb = (escY.tope - b) / m;
            x0 = Math.max(0, Math.min(xa, xb));
            x1 = Math.min(escX.tope, Math.max(xa, xb));
        }
        if (x1 <= x0) return null;
        return { x1: px(x0), y1: py(y(x0)), x2: px(x1), y2: py(y(x1)) };
    })();

    const apuntar = (ev) => {
        const caja = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
        if (!caja?.width || !hay) return;
        const mx = ev.clientX - caja.left;
        const my = ev.clientY - caja.top;
        let mejor = 0;
        let dist = Infinity;
        puntos.forEach((p, i) => {
            const d = Math.hypot(px(p.x) - mx, py(p.y) - my);
            if (d < dist) { dist = d; mejor = i; }
        });
        const p = puntos[mejor];
        setCerca(mejor);
        // La burbuja se ancla al PUNTO, no al puntero: se lee dónde está.
        mostrar({ clientX: caja.left + px(p.x), clientY: caja.top + py(p.y) - 16 }, {
            valor: `${fmt(p.x, 2)} ha → ${fmt(p.y, 2)} kWp`,
            serie: p.nombre || `Proyecto ${p.id}`,
            detalle: regresion ? `La recta esperaba ${fmt(regresion.pendiente * p.x + regresion.interseccion, 2)} kWp` : undefined,
            color,
        });
    };
    const salir = () => { setCerca(null); ocultar(); };
    const sel = cerca !== null ? puntos[cerca] : null;

    return (
        <Seccion className="op-bloque op-bloque--nube">
            <SeccionTitulo>
                <Rotulo>{titulo}</Rotulo>
                {hay && (
                    <span className="op-bloque__nota">
                        {agregado ? `${fmt(total)} proyectos en ${fmt(puntos.length)} celdas` : `${fmt(total ?? puntos.length)} proyectos`}
                    </span>
                )}
            </SeccionTitulo>
            {!hay ? (
                <p className="op-vacio">Hacen falta proyectos dimensionados para ver esta relación</p>
            ) : (
                <>
                    <p className="op-bloque__resumen">
                        Cada punto es un proyecto: cuánta superficie riega y cuánta potencia se le propuso. Pasa por encima para leerlo.
                    </p>
                    <div className="op-hechos">
                        {regresion ? (
                            <>
                                <div className="op-hecho">
                                    <span className="op-hecho__cifra mono"><CountUp to={regresion.pendiente} decimales={2} /></span>
                                    <span className="op-hecho__rotulo">kWp por hectárea</span>
                                </div>
                                <div className="op-hecho">
                                    <span className="op-hecho__cifra mono"><CountUp to={regresion.r2} decimales={2} /></span>
                                    <span className="op-hecho__rotulo">r² {debil ? '· la recta explica poco' : '· ajuste de la recta'}</span>
                                </div>
                                <div className="op-hecho">
                                    <span className="op-hecho__cifra mono"><CountUp to={regresion.n} /></span>
                                    <span className="op-hecho__rotulo">proyectos en la recta</span>
                                </div>
                            </>
                        ) : (
                            <p className="op-vacio op-vacio--corto">Hacen falta al menos 3 proyectos para trazar una tendencia</p>
                        )}
                    </div>
                    <div className={`op-grafica op-grafica--nube${sel ? ' op-grafica--leyendo' : ''}`} ref={cajaRef}>
                        {W > 60 && H > 60 && (
                            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="op-nube" role="img"
                                 aria-label={agregado
                                     ? `${titulo}. ${total} proyectos, agrupados en ${puntos.length} celdas.`
                                     : `${titulo}. ${total ?? puntos.length} proyectos.`}>
                                {escY.marcas.map((v) => (
                                    <g key={v}>
                                        <line className="op-rejilla" x1={M.i} x2={W - M.d} y1={py(v)} y2={py(v)} />
                                        <text className="op-eje-texto" x={M.i - 10} y={py(v) + 4} textAnchor="end">
                                            {fmt(v, v < 10 && v % 1 !== 0 ? 1 : 0)}
                                        </text>
                                    </g>
                                ))}
                                {escX.marcas.map((v) => (
                                    <text key={v} className="op-eje-texto" x={px(v)} y={H - M.inf + 20} textAnchor="middle">
                                        {fmt(v, v < 10 && v % 1 !== 0 ? 1 : 0)}
                                    </text>
                                ))}
                                <line x1={M.i} x2={W - M.d} y1={H - M.inf} y2={H - M.inf} className="op-eje" />
                                <line x1={M.i} x2={M.i} y1={M.s} y2={H - M.inf} className="op-eje" />
                                {recta && (
                                    <>
                                        {/* Bajo la recta, un velo que se apaga hacia el
                                            suelo: da cuerpo a la tendencia sin sumar
                                            tinta (el color sigue viviendo en la marca). */}
                                        <defs>
                                            <linearGradient id={`op-velo-${W}`} x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0" stopColor={color} stopOpacity="0.16" />
                                                <stop offset="1" stopColor={color} stopOpacity="0" />
                                            </linearGradient>
                                        </defs>
                                        <polygon
                                            className="op-recta__velo"
                                            points={`${recta.x1},${recta.y1} ${recta.x2},${recta.y2} ${recta.x2},${H - M.inf} ${recta.x1},${H - M.inf}`}
                                            fill={`url(#op-velo-${W})`}
                                        />
                                        <line
                                            {...recta}
                                            pathLength="1"
                                            className={`op-recta${debil ? ' op-recta--debil' : ''}`}
                                            stroke={color}
                                        />
                                    </>
                                )}
                                {sel && (
                                    <g className="op-guias" aria-hidden="true">
                                        <line className="op-guia" x1={M.i} x2={px(sel.x)} y1={py(sel.y)} y2={py(sel.y)} />
                                        <line className="op-guia" x1={px(sel.x)} x2={px(sel.x)} y1={py(sel.y)} y2={H - M.inf} />
                                        <g transform={`translate(${M.i - 8} ${py(sel.y)})`}>
                                            <rect className="op-guia__pastilla" x="-46" y="-10" width="46" height="20" rx="6" />
                                            <text className="op-guia__texto" x="-23" y="4" textAnchor="middle">{fmt(sel.y, 2)}</text>
                                        </g>
                                        <g transform={`translate(${px(sel.x)} ${H - M.inf + 10})`}>
                                            <rect className="op-guia__pastilla" x="-26" y="0" width="52" height="20" rx="6" />
                                            <text className="op-guia__texto" x="0" y="14" textAnchor="middle">{fmt(sel.x, 2)}</text>
                                        </g>
                                    </g>
                                )}
                                {puntos.map((p, i) => (
                                    <g key={p.id} className={`op-punto${i === cerca ? ' op-punto--cerca' : ''}`} style={{ '--i': Math.min(i, 40) }}>
                                        {i === cerca && <circle cx={px(p.x)} cy={py(p.y)} r="14" className="op-punto__halo" fill={color} />}
                                        <circle cx={px(p.x)} cy={py(p.y)} r={i === cerca ? 7.5 : 6} className="op-punto__marca" fill={color} />
                                    </g>
                                ))}
                                <text x={M.i + (W - M.i - M.d) / 2} y={H - 8} className="op-eje-rotulo" textAnchor="middle">{ejeX}</text>
                                <text x={16} y={(M.s + H - M.inf) / 2} className="op-eje-rotulo" textAnchor="middle"
                                      transform={`rotate(-90 16 ${(M.s + H - M.inf) / 2})`}>{ejeY}</text>
                                {/* Zona sensible sobre TODA el área: el punto se elige por cercanía. */}
                                <rect x={M.i} y={M.s} width={Math.max(0, W - M.i - M.d)} height={Math.max(0, H - M.s - M.inf)} fill="transparent"
                                      onPointerDown={apuntar} onPointerMove={apuntar} onPointerLeave={salir} />
                            </svg>
                        )}
                        <Tooltip lectura={lectura} />
                    </div>
                </>
            )}
        </Seccion>
    );
}

/* ── El tablero ────────────────────────────────────────────────────────── */

/**
 * La fila de las tres losetas. Las dos primeras son EL MES: cuántas parcelas
 * y proyectos se dieron de alta este mes y cómo va contra el anterior, con la
 * chispa de doce meses. Los totales ya están en la rejilla de indicadores de
 * arriba de la página (KpiCard); aquí van como contexto.
 */
export function CifrasOperacion({ kpis, tendencias, proyectosPorEstado }) {
    const { dark } = useTheme();
    const parcelas = ultimoYDelta(tendencias?.parcelas);
    const proyectos = ultimoYDelta(tendencias?.proyectos);
    const contexto = (u, total, nombre) => (u.previo === null
        ? `${fmt(total)} ${nombre} en total`
        : `${fmt(u.previo)} el mes anterior · ${fmt(total)} en total`);
    const deltaTexto = (u) => (u.delta === null ? '' : `${u.delta > 0 ? '+' : ''}${fmt(u.delta)}`);
    return (
        <div className="op-cifras" role="group" aria-label="Cifras de operación">
            <LosetaCifra
                indice={0} icono={leafOutline} color="success" tono={colorSerie(0, dark)}
                rotulo="Parcelas nuevas este mes" valor={parcelas.ultimo}
                contexto={contexto(parcelas, kpis.parcelas, 'parcelas')}
                delta={parcelas.delta} deltaTexto={deltaTexto(parcelas)} serie={tendencias?.parcelas} nombre="parcelas"
            />
            <LosetaCifra
                indice={1} icono={documentTextOutline} color="primary" tono={colorSerie(1, dark)}
                rotulo="Proyectos este mes" valor={proyectos.ultimo}
                contexto={contexto(proyectos, kpis.proyectos, 'proyectos')}
                delta={proyectos.delta} deltaTexto={deltaTexto(proyectos)} serie={tendencias?.proyectos} nombre="proyectos"
            />
            <SpotlightCard as="article" className="op-loseta" style={{ '--i': 2 }}>
                <div className="op-loseta__cabeza">
                    <GlassIcon icon={documentTextOutline} color="medium" tam="2.25rem" />
                    <span className="op-loseta__rotulo">Proyectos por estado</span>
                </div>
                <ReparoEstados datos={proyectosPorEstado} />
            </SpotlightCard>
        </div>
    );
}

// "3 veces más", "la mitad": la relación entre dos meses en palabras.
const veces = (a, b) => {
    if (!b) return null;
    const r = a / b;
    if (r >= 1.9) return `${fmt(Math.round(r))} veces más que el mes anterior`;
    if (r >= 1.15) return `un ${fmt((r - 1) * 100, 0)}% más que el mes anterior`;
    if (r <= 0.5) return `${r === 0 ? 'nada' : `menos de la mitad`} frente al mes anterior`;
    if (r <= 0.85) return `un ${fmt((1 - r) * 100, 0)}% menos que el mes anterior`;
    return 'parecido al mes anterior';
};

/**
 * La lectura del mes: lo que los datos DICEN, en frases. Un tablero de puras
 * gráficas obliga a interpretar; estas líneas hacen esa lectura por quien
 * mira (pedido: "se ve vacío, pura gráfica, le hace falta texto"). Cada
 * hallazgo lleva su tono: aviso cuando algo pide atención (ningún proyecto
 * aprobado, ninguna alta), logro cuando va bien, neutro para el dato.
 */
function lecturasDe({ kpis, tendencias, porMunicipio, porCultivo, proyectosPorEstado, dispersion }) {
    const L = [];
    const par = ultimoYDelta(tendencias?.parcelas);
    const pro = ultimoYDelta(tendencias?.proyectos);

    if (par.ultimo === 0 && par.previo === 0) {
        L.push({ tono: 'aviso', icono: leafOutline, texto: 'Ningún alta de parcela en los dos últimos meses.' });
    } else if (par.ultimo === 0) {
        L.push({ tono: 'aviso', icono: leafOutline, texto: `Este mes no ha entrado ninguna parcela; el anterior entraron ${fmt(par.previo)}.` });
    } else {
        const rel = veces(par.ultimo, par.previo);
        L.push({ tono: par.delta > 0 ? 'logro' : 'dato', icono: leafOutline, texto: `Este mes entraron ${fmt(par.ultimo)} ${par.ultimo === 1 ? 'parcela' : 'parcelas'}${rel ? `, ${rel}` : ''}${par.previo !== null ? ` (${fmt(par.previo)})` : ''}.` });
    }

    if (pro.ultimo > 0 && par.ultimo > 0) {
        const tasa = Math.min(100, (pro.ultimo / par.ultimo) * 100);
        L.push({ tono: tasa >= 50 ? 'logro' : 'dato', icono: documentTextOutline, texto: `${fmt(pro.ultimo)} ${pro.ultimo === 1 ? 'proyecto dimensionado' : 'proyectos dimensionados'} este mes: ${fmt(tasa, 0)}% de las parcelas nuevas ya tienen propuesta.` });
    } else if (par.ultimo > 0 && pro.ultimo === 0) {
        L.push({ tono: 'aviso', icono: documentTextOutline, texto: 'Las parcelas nuevas de este mes todavía no tienen ningún proyecto dimensionado.' });
    }

    const total = (proyectosPorEstado || []).reduce((a, d) => a + (d.cantidad || 0), 0);
    if (total > 0) {
        const de = (e) => proyectosPorEstado.find((d) => String(d.estado).toLowerCase() === e)?.cantidad || 0;
        const aprobados = de('aprobado');
        const instalados = de('instalado');
        if (aprobados + instalados === 0) {
            L.push({ tono: 'aviso', icono: checkmarkCircleOutline, texto: `Ninguno de los ${fmt(total)} proyectos está aprobado ni instalado: todos siguen en cálculo o borrador.` });
        } else {
            L.push({ tono: 'logro', icono: checkmarkCircleOutline, texto: `${fmt(aprobados + instalados)} de ${fmt(total)} proyectos ya están aprobados${instalados ? ` (${fmt(instalados)} instalados)` : ''}: ${fmt(((aprobados + instalados) / total) * 100, 0)}% del total.` });
        }
    }

    const top = (lista, clave) => {
        const t = (lista || []).reduce((a, d) => a + (d.cantidad || 0), 0);
        if (!t || !lista.length) return null;
        const [a, b] = lista;
        return { a, b, t, cuotaA: (a.cantidad / t) * 100, cuotaAB: b ? ((a.cantidad + b.cantidad) / t) * 100 : null, nombre: (d) => d[clave] };
    };
    const m = top(porMunicipio, 'municipio');
    if (m) {
        L.push({ tono: 'dato', icono: gridOutline, texto: m.b && m.cuotaAB >= 50
            ? `${m.nombre(m.a)} concentra el ${fmt(m.cuotaA, 0)}% de las parcelas; con ${m.nombre(m.b)}, ${m.cuotaAB >= 66 ? 'dos de cada tres' : 'más de la mitad'}.`
            : `${m.nombre(m.a)} es el municipio con más parcelas: ${fmt(m.cuotaA, 0)}% del total.` });
    }
    const c = top(porCultivo, 'cultivo');
    if (c) {
        L.push({ tono: 'dato', icono: leafOutline, texto: c.cuotaA >= 75
            ? `${c.nombre(c.a)} domina: ${fmt(c.cuotaA, 0)}% de las parcelas; el resto se reparte entre ${fmt(porCultivo.length - 1)} cultivos.`
            : `${c.nombre(c.a)} es el cultivo más frecuente (${fmt(c.cuotaA, 0)}%), seguido de ${c.b ? c.nombre(c.b) : 'nada más'}.` });
    }

    const r = dispersion?.regresion;
    if (r) {
        L.push({ tono: r.r2 >= 0.5 ? 'dato' : 'aviso', icono: trendingUpOutline, texto: r.r2 >= 0.5
            ? `Cada hectárea pide unos ${fmt(r.pendiente, 1)} kWp de potencia; la relación es firme (r² ${fmt(r.r2, 2)}) y sirve para estimar.`
            : `La potencia por hectárea varía mucho entre proyectos (r² ${fmt(r.r2, 2)}): la media de ${fmt(r.pendiente, 1)} kWp/ha no sirve para estimar.` });
    }

    if (kpis?.potencia_fv_kwp > 0) {
        L.push({ tono: 'dato', icono: flashOutline, texto: `La potencia propuesta suma ${fmt(kpis.potencia_fv_kwp, 1)} kWp${kpis.superficie_ha ? ` sobre ${fmt(kpis.superficie_ha, 1)} ha` : ''}${kpis.inversion_mxn ? `, con una inversión estimada de ${new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(kpis.inversion_mxn)}` : ''}.` });
    }
    return L;
}

const ICONO_TONO = { aviso: alertCircleOutline, logro: checkmarkCircleOutline, dato: bulbOutline };

/** Los hallazgos, en renglones con su tono. */
function LecturaDelMes({ lecturas }) {
    return (
        <Seccion className="op-bloque op-lecturas">
            <SeccionTitulo>
                <Rotulo>Lectura del mes</Rotulo>
                <span className="op-bloque__nota">{fmt(lecturas.length)} hallazgos</span>
            </SeccionTitulo>
            <p className="op-bloque__resumen">Lo que dicen los datos, en palabras. Los avisos piden atención.</p>
            {lecturas.length === 0 ? (
                <p className="op-vacio">Todavía no hay datos suficientes para leer nada.</p>
            ) : (
                <ol className="op-lecturas__lista">
                    {lecturas.map((l, i) => (
                        <li key={i} className={`op-lectura op-lectura--${l.tono}`} style={{ '--i': i }}>
                            <span className="op-lectura__glifo" aria-hidden="true"><IonIcon icon={ICONO_TONO[l.tono]} /></span>
                            <span className="op-lectura__texto">{l.texto}</span>
                            <span className="op-lectura__tono">{l.tono === 'aviso' ? 'Aviso' : l.tono === 'logro' ? 'Va bien' : 'Dato'}</span>
                        </li>
                    ))}
                </ol>
            )}
        </Seccion>
    );
}

/**
 * El catálogo y lo pendiente: cuánto equipo hay dado de alta y qué espera
 * revisión, con acceso directo a su pestaña. Es lo que un administrador
 * abre después de mirar las cifras, así que va aquí y no escondido.
 */
function CatalogoYPendientes({ catalogo, pendientes, reportes, onIrA }) {
    const filas = [
        { clave: 'catalogo', icono: waterOutline, color: 'primary', texto: 'Bombas en catálogo', valor: catalogo?.bombas },
        { clave: 'catalogo', icono: gridOutline, color: 'warning', texto: 'Paneles solares', valor: catalogo?.paneles },
        { clave: 'catalogo', icono: hardwareChipOutline, color: 'medium', texto: 'Controladores', valor: catalogo?.controladores },
        { clave: 'candidatos', icono: searchOutline, color: pendientes > 0 ? 'danger' : 'success', texto: 'Candidatos por revisar', valor: pendientes, aviso: pendientes > 0 },
        { clave: null, icono: documentTextOutline, color: 'success', texto: 'Documentos generados', valor: reportes },
    ];
    return (
        <Seccion className="op-bloque op-pendientes">
            <SeccionTitulo>
                <Rotulo>Catálogo y pendientes</Rotulo>
            </SeccionTitulo>
            <p className="op-bloque__resumen">Equipo disponible para dimensionar y lo que espera revisión.</p>
            <div className="op-pendientes__lista">
                {filas.map((f, i) => (
                    <Renglon
                        key={f.texto}
                        className={`op-pendiente${f.aviso ? ' op-pendiente--aviso' : ''}`}
                        style={{ '--i': i }}
                        lines={i === filas.length - 1 ? 'none' : 'full'}
                        onClick={f.clave && onIrA ? () => onIrA(f.clave) : undefined}
                        detail={Boolean(f.clave && onIrA)}
                    >
                        <GlassIcon slot="start" icon={f.icono} color={f.color} tam="1.9rem" />
                        <Rotulo>{f.texto}</Rotulo>
                        <span slot="end" className="op-pendiente__cifra mono">{f.valor === null || f.valor === undefined ? 'Sin dato' : <CountUp to={f.valor} />}</span>
                    </Renglon>
                ))}
            </div>
        </Seccion>
    );
}

/**
 * Lo último que pasó: las entradas más recientes de la auditoría (quién hizo
 * qué y cuándo), con salto a la pestaña completa. Un tablero sin actividad
 * es una foto; con ella se ve que la plataforma se está usando.
 */
function ActividadReciente({ filas, cargando, onVerTodo }) {
    return (
        <Seccion className="op-bloque op-actividad">
            <SeccionTitulo>
                <Rotulo>Actividad reciente</Rotulo>
                {onVerTodo && (
                    <Boton variante="claro" tam="sm" onClick={() => onVerTodo('auditoria')}>
                        Toda la auditoría
                        <IonIcon slot="end" icon={chevronForwardOutline} aria-hidden="true" />
                    </Boton>
                )}
            </SeccionTitulo>
            {cargando ? (
                <ol className="op-actividad__lista" aria-busy="true">
                    {[0, 1, 2, 3].map((i) => (
                        <li key={i} className="op-actividad__fila">
                            <Hueso ancho={30} alto={30} radio={9} />
                            <span className="esqueleto__textos"><Hueso ancho="55%" alto={12} /><Hueso ancho="35%" alto={11} /></span>
                        </li>
                    ))}
                </ol>
            ) : !filas?.length ? (
                <p className="op-vacio">Sin movimientos registrados todavía.</p>
            ) : (
                <ol className="op-actividad__lista">
                    {filas.map((a, i) => {
                        const leido = leerAccion(a.accion);
                        return (
                            <li key={`${a.created_at}-${i}`} className="op-actividad__fila" style={{ '--i': i }}>
                                <span className={`op-actividad__glifo ${TONO_CHIP[leido.tono] ? `chip-tint ${TONO_CHIP[leido.tono]}` : ''}`} aria-hidden="true">
                                    <IonIcon icon={leido.icono} />
                                </span>
                                <span className="op-actividad__texto">
                                    <span className="op-actividad__que">{leido.texto}</span>
                                    <span className="op-actividad__quien">{a.usuario}{a.tabla_afectada ? ` · ${a.tabla_afectada}` : ''}</span>
                                </span>
                                <span className="op-actividad__cuando">{cuando(a.created_at)}</span>
                            </li>
                        );
                    })}
                </ol>
            )}
        </Seccion>
    );
}

/** Tablero completo: cabecera, losetas, la lectura y los bloques en su rejilla. */
export function TableroOperacion({ kpis, tendencias, proyectosPorEstado, porMunicipio, porCultivo, dispersion, generadoEn, pendientes, actividad, actividadCargando, onIrA }) {
    const hora = generadoEn ? new Date(generadoEn) : null;
    const lecturas = useMemo(
        () => lecturasDe({ kpis, tendencias, porMunicipio, porCultivo, proyectosPorEstado, dispersion }),
        [kpis, tendencias, porMunicipio, porCultivo, proyectosPorEstado, dispersion],
    );
    const resumenDe = (lista, clave, unidad) => {
        const t = (lista || []).reduce((a, d) => a + (d.cantidad || 0), 0);
        if (!t) return null;
        const [a, b] = lista;
        const dos = b ? ((a.cantidad + b.cantidad) / t) * 100 : (a.cantidad / t) * 100;
        return b
            ? `${a[clave]} y ${b[clave]} suman el ${fmt(dos, 0)}% de las ${unidad}; ${fmt(Math.max(0, lista.length - 2))} más se reparten el resto.`
            : `${a[clave]} tiene todas las ${unidad}.`;
    };
    return (
        <div className="op-tablero col-completa">
            <header className="op-cabecera" style={{ '--i': 0 }}>
                <span className="op-cabecera__titulo">Operación · últimos {tendencias?.meses?.length || 12} meses</span>
                {hora && !Number.isNaN(hora.getTime()) && (
                    <span className="op-cabecera__hora">
                        <IonIcon icon={timeOutline} aria-hidden="true" />
                        Actualizado a las {hora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                )}
            </header>
            <CifrasOperacion kpis={kpis} tendencias={tendencias} proyectosPorEstado={proyectosPorEstado} />
            <div className="op-area op-area--lectura" style={{ '--i': 4 }}>
                <LecturaDelMes lecturas={lecturas} />
            </div>
            <div className="op-area op-area--pendientes" style={{ '--i': 5 }}>
                <CatalogoYPendientes catalogo={kpis?.catalogo} pendientes={pendientes} reportes={kpis?.reportes} onIrA={onIrA} />
            </div>
            <div className="op-area op-area--altas" style={{ '--i': 6 }}>
                <BarrasMes
                    titulo="Altas por mes"
                    series={[
                        { clave: 'parcelas', nombre: 'Parcelas', datos: tendencias?.parcelas },
                        { clave: 'proyectos', nombre: 'Proyectos', datos: tendencias?.proyectos },
                    ]}
                />
            </div>
            <div className="op-area op-area--municipio" style={{ '--i': 7 }}>
                <Ranking datos={porMunicipio} claveEtiqueta="municipio" titulo="Parcelas por municipio" resumen={resumenDe(porMunicipio, 'municipio', 'parcelas')} />
            </div>
            <div className="op-area op-area--nube" style={{ '--i': 8 }}>
                <Dispersion
                    titulo="Superficie contra potencia propuesta"
                    puntos={dispersion?.puntos}
                    regresion={dispersion?.regresion}
                    total={dispersion?.total}
                    agregado={dispersion?.agregado}
                    ejeX="Superficie (ha)"
                    ejeY="kWp"
                />
            </div>
            <div className="op-area op-area--cultivo" style={{ '--i': 9 }}>
                <Ranking datos={porCultivo} claveEtiqueta="cultivo" titulo="Parcelas por cultivo" resumen={resumenDe(porCultivo, 'cultivo', 'parcelas')} />
            </div>
            <div className="op-area op-area--actividad" style={{ '--i': 10 }}>
                <ActividadReciente filas={actividad} cargando={actividadCargando} onVerTodo={onIrA} />
            </div>
        </div>
    );
}

/** El hueco con la misma silueta y la misma rejilla mientras llegan los datos. */
function BloqueEsqueleto({ area, alto, titulo = 160 }) {
    return (
        <section className={`seccion op-bloque op-area op-area--${area} op-bloque--esqueleto`} aria-busy="true">
            <header className="seccion__titulo"><Hueso ancho={titulo} alto={12} /><Hueso ancho={70} alto={11} /></header>
            <div className="op-grafica"><Hueso alto={alto} radio={10} /></div>
        </section>
    );
}

export function EsqueletoOperacion() {
    return (
        <div className="op-tablero col-completa op-tablero--esqueleto" aria-busy="true" aria-label="Cargando el tablero">
            <header className="op-cabecera"><Hueso ancho={220} alto={12} /><Hueso ancho={140} alto={12} /></header>
            <div className="op-cifras">
                {[0, 1, 2].map((i) => (
                    <article key={i} className="op-loseta op-loseta--esqueleto">
                        <div className="op-loseta__cabeza">
                            <Hueso ancho={36} alto={36} radio={11} />
                            <Hueso ancho="45%" alto={11} />
                        </div>
                        <div className="op-loseta__textos">
                            <Hueso ancho={72} alto={34} radio={8} />
                            <Hueso ancho="80%" alto={11} style={{ marginTop: 10 }} />
                        </div>
                        <Hueso alto={48} radio={8} />
                    </article>
                ))}
            </div>
            <BloqueEsqueleto area="lectura" alto={200} titulo={130} />
            <BloqueEsqueleto area="pendientes" alto={200} titulo={170} />
            <BloqueEsqueleto area="altas" alto={280} />
            <BloqueEsqueleto area="municipio" alto={280} titulo={190} />
            <BloqueEsqueleto area="nube" alto={320} titulo={260} />
            <BloqueEsqueleto area="cultivo" alto={320} titulo={170} />
            <BloqueEsqueleto area="actividad" alto={200} titulo={150} />
        </div>
    );
}
