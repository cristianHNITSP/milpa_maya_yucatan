/**
 * Guía de los parámetros del cálculo, para quien no escribió el motor.
 *
 * En la lista de edición un técnico veía `abatimiento_pozo_m · estudio 1 m`
 * y una fuente: números que parecían puestos al azar. Aquí cada parámetro
 * sale UNA vez (no una fila por escenario), con su nombre, qué mueve si
 * sube, los dos escenarios lado a lado y, donde la fuente lo da, el rango
 * que se espera.
 *
 * Es una sección aparte con su PROPIA data: la pide entera a
 * GET /api/calculos/parametros (agrupado), donde cada clave trae su ficha
 * (`calculos.parametro_ficha`: nombre, tema, efecto, rango) y el motor
 * manda ya calculados los números que deriva de varios a la vez
 * (`derivados`). Nada de lo que se lee aquí está escrito en el código.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { trendingUpOutline } from 'ionicons/icons';
import { ETIQUETA_ESCENARIO } from '../../utils/escenarios';
import { useTheme } from '../../context/ThemeContext';
import { PALETA_CLARA, PALETA_OSCURA } from '../graficas/paleta';
import Pastilla from '../bits/Pastilla';
import SpotlightCard from '../bits/SpotlightCard';
import CountUp from '../bits/CountUp';
import { motion, useInView } from 'motion/react';
import { animacionesActivas } from '../../utils/movimiento';
import { Nota } from '../bits/Seccion';
import { PERDIDAS_PANEL, esFraccion, n, valorLegible } from './formato';
import { pedirGuiaParametros } from './datosGuia';
import { useAncho } from './useAncho';
import './Guia.css';

const ESCENARIOS = ['neutro', 'estudio'];


function useColores() {
    const { dark } = useTheme();
    const paleta = dark ? PALETA_OSCURA : PALETA_CLARA;
    return { neutro: paleta[0], estudio: paleta[1] };
}

/** Un valor que CUENTA hasta su cifra al aparecer (CountUp de React Bits),
 *  con la unidad como se lee (las fracciones en %). */
function CifraViva({ v, unidad }) {
    if (v == null) return 'Sin dato';
    if (esFraccion(unidad)) return <CountUp to={v * 100} decimales={Number.isInteger(v * 100) ? 0 : 1} sufijo=" %" duracion={0.9} />;
    const texto = valorLegible(v, unidad);
    const sufijo = texto.replace(/^[\d.,\s]+/, '').trim();
    const dec = Number.isInteger(v) ? 0 : 2;
    return <CountUp to={v} decimales={dec} sufijo={sufijo ? ` ${sufijo}` : ''} duracion={0.9} />;
}

/** Dónde caen los dos escenarios respecto de lo que dice la fuente. */
function RangoMini({ p, colores }) {
    // "¿Ya se ve?" se pregunta a un contenedor HTML, no a cada pieza del SVG:
    // en el iPhone (Safari) un <rect>/<circle> suelto no avisaba nunca de que
    // entraba en pantalla, y la banda y los puntos se quedaban en escala 0,
    // invisibles (reportado con captura). `CountUp`, que observa un <span>,
    // sí funcionaba allí.
    const caja = useRef(null);
    const visto = useInView(caja, { once: true, amount: 0.2 });
    const ancho = useAncho(caja, 280);
    const f = p.ficha ?? {};
    const k = esFraccion(p.unidad) ? 100 : 1;
    const v = ESCENARIOS.map((e) => p.escenarios[e]?.valor).filter((x) => x != null).map((x) => x * k);
    const r = [f.rango_min, f.rango_max].map((x) => (x == null ? null : x * k));
    const hayRango = r[0] != null && r[1] != null;
    const distintos = new Set(v).size > 1;
    if (!hayRango && !distintos) return null;
    const animar = animacionesActivas();

    const todos = [...v, ...(hayRango ? r : [])];
    let lo = Math.min(...todos);
    let hi = Math.max(...todos);
    const holgura = (hi - lo || Math.abs(hi) || 1) * 0.15;
    lo -= holgura;
    hi += holgura;
    // El ancho real de la tarjeta: la banda ocupa todo, el texto no se escala.
    const W = Math.max(200, ancho);
    const x = (val) => 8 + ((val - lo) / (hi - lo)) * (W - 16);
    const fmt = (val) => (k === 100 ? `${n(val, 1)} %` : n(val));
    const desc = [
        hayRango ? `La fuente espera de ${fmt(r[0])} a ${fmt(r[1])}.` : null,
        ...ESCENARIOS.map((e) => (p.escenarios[e] ? `${ETIQUETA_ESCENARIO[e]} ${fmt(p.escenarios[e].valor * k)}.` : null)),
    ].filter(Boolean).join(' ');

    const ver = visto || !animar;
    return (
        <div ref={caja} className="guia-rango-caja">
        <svg className="guia-rango" viewBox={`0 0 ${W} 46`} height={46} role="img" aria-label={desc}>
            <line className="guia-rango__eje" x1={8} x2={W - 8} y1={23} y2={23} />
            {hayRango && (
                <>
                    <motion.rect className="guia-rango__banda" x={x(r[0])} y={15} width={Math.max(2, x(r[1]) - x(r[0]))} height={16} rx={3}
                        style={{ transformBox: 'fill-box', transformOrigin: 'left center' }}
                        initial={animar ? { scaleX: 0 } : false} animate={{ scaleX: ver ? 1 : 0 }}
                        transition={{ duration: 0.6, ease: 'easeOut' }} />
                    <text className="guia-rango__texto" x={x(r[0])} y={44} textAnchor="middle">{fmt(r[0])}</text>
                    <text className="guia-rango__texto" x={x(r[1])} y={44} textAnchor="middle">{fmt(r[1])}</text>
                </>
            )}
            {ESCENARIOS.map((e, i) => {
                const val = p.escenarios[e]?.valor;
                if (val == null) return null;
                return (
                    <g key={e}>
                        <motion.circle cx={x(val * k)} cy={23} r={6} fill={colores[e]} className="guia-rango__punto"
                            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                            initial={animar ? { scale: 0 } : false} animate={{ scale: ver ? 1 : 0 }}
                            transition={{ type: 'spring', stiffness: 420, damping: 18, delay: 0.15 + i * 0.12 }} />
                        {/* Con banda, los extremos ya van rotulados y los valores
                            están en las pastillas de arriba: rotularlos también
                            repetía "50 %" dos veces. Sin banda, uno arriba y
                            otro abajo, para que no se tapen si caen juntos. */}
                        {!hayRango && (
                            <text className="guia-rango__texto guia-rango__texto--valor" x={x(val * k)}
                                y={i === 0 ? 10 : 44} textAnchor="middle">{fmt(val * k)}</text>
                        )}
                    </g>
                );
            })}
        </svg>
        </div>
    );
}

function TarjetaParametro({ p, colores }) {
    const f = p.ficha ?? {};
    const [a, b] = ESCENARIOS.map((e) => p.escenarios[e]?.valor);
    const iguales = a != null && a === b;
    return (
        <SpotlightCard as="article" className="guia-tarjeta">
            <header>
                <h4 className="guia-tarjeta__nombre">{f.nombre ?? p.clave}</h4>
                <code className="guia-tarjeta__clave">{p.clave}</code>
            </header>
            <div className="guia-tarjeta__valores">
                {iguales ? (
                    <span className="guia-valor"><strong><CifraViva v={a} unidad={p.unidad} /></strong> en los dos escenarios</span>
                ) : ESCENARIOS.filter((e) => p.escenarios[e]).map((e) => (
                    <span key={e} className="guia-valor">
                        <span className="guia-valor__punto" style={{ background: colores[e] }} aria-hidden="true" />
                        {ETIQUETA_ESCENARIO[e]} <strong><CifraViva v={p.escenarios[e].valor} unidad={p.unidad} /></strong>
                    </span>
                ))}
            </div>
            <RangoMini p={p} colores={colores} />
            {f.efecto && (
                <p className="guia-tarjeta__efecto">
                    <IonIcon icon={trendingUpOutline} aria-hidden="true" />
                    <span>{f.efecto}</span>
                </p>
            )}
            {f.afecta && <Pastilla className="chip-tint chip-tint--secondary">{f.afecta}</Pastilla>}
            {(p.descripcion || p.fuente || f.rango_fuente) && (
                <details className="guia-tarjeta__mas">
                    <summary>De dónde sale</summary>
                    {p.descripcion && <Nota>{p.descripcion}</Nota>}
                    {p.fuente && <Nota>{`Fuente: ${p.fuente}`}</Nota>}
                    {f.rango_fuente && <Nota>{`Rango: ${f.rango_fuente}`}</Nota>}
                </details>
            )}
        </SpotlightCard>
    );
}

/** De todo el sol que cae sobre el panel, cuánto queda tras cada pérdida. */
function CascadaPanel({ porClave, derivados, colores }) {
    // Una sola pregunta de "¿ya se ve?" para toda la figura (ver RangoMini).
    const figura = useRef(null);
    const vista = useInView(figura, { once: true, amount: 0.2 });
    const animar = animacionesActivas();
    const filas = PERDIDAS_PANEL.filter((c) => porClave[c]);
    if (!filas.length) return null;
    const queda = { neutro: 1, estudio: 1 };
    const pasos = filas.map((c) => {
        const p = porClave[c];
        for (const e of ESCENARIOS) queda[e] *= 1 - (p.escenarios[e]?.valor ?? 0);
        return { clave: c, nombre: p.ficha?.nombre ?? c, ...Object.fromEntries(ESCENARIOS.map((e) => [e, queda[e]])) };
    });
    const final = derivados?.eficiencia_panel ?? {};
    const barra = (e, v) => (
        <span key={e} className="guia-cascada__barra" title={`${ETIQUETA_ESCENARIO[e]} ${n(v * 100, 1)} %`}>
            <motion.span style={{ background: colores[e] }}
                initial={animar ? { width: 0 } : false}
                animate={{ width: vista || !animar ? `${v * 100}%` : 0 }}
                transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.1 }} />
        </span>
    );
    return (
        <figure ref={figura} className="guia-cascada">
            <figcaption>
                De todo el sol que cae sobre el panel, cuánto llega a la bomba
            </figcaption>
            <div className="guia-cascada__fila guia-cascada__fila--cabeza">
                <span />
                {ESCENARIOS.map((e) => <span key={e}>{ETIQUETA_ESCENARIO[e]}</span>)}
            </div>
            <div className="guia-cascada__fila">
                <span>Sol sobre el panel</span>
                {ESCENARIOS.map((e) => <span key={e} className="guia-cascada__celda">{barra(e, 1)}<span className="guia-cascada__pct">100 %</span></span>)}
            </div>
            {pasos.map((paso) => (
                <div key={paso.clave} className="guia-cascada__fila">
                    <span>{`Tras ${paso.nombre.toLowerCase()}`}</span>
                    {ESCENARIOS.map((e) => (
                        <span key={e} className="guia-cascada__celda">{barra(e, paso[e])}<span className="guia-cascada__pct">{`${n(paso[e] * 100, 1)} %`}</span></span>
                    ))}
                </div>
            ))}
            <div className="guia-cascada__fila guia-cascada__fila--total">
                <span>Llega a la bomba</span>
                {ESCENARIOS.map((e) => (
                    <span key={e} className="guia-cascada__celda"><strong>{final[e] != null ? `${n(final[e] * 100, 1)} %` : 'Sin dato'}</strong></span>
                ))}
            </div>
        </figure>
    );
}

export default function GuiaParametros() {
    const colores = useColores();
    const [datos, setDatos] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let vivo = true;
        pedirGuiaParametros()
            .then((d) => { if (vivo) setDatos(d); })
            .catch((e) => { if (vivo) setError(e?.data?.error || e?.message || 'No se pudo cargar la guía.'); });
        return () => { vivo = false; };
    }, []);

    const { grupos, porClave } = useMemo(() => {
        const lista = [...(datos?.parametros ?? [])].sort(
            (a, b) => (a.ficha?.orden ?? 999) - (b.ficha?.orden ?? 999) || a.clave.localeCompare(b.clave));
        const g = new Map();
        for (const p of lista) {
            const nombre = p.ficha?.grupo ?? 'Sin ficha todavía';
            if (!g.has(nombre)) g.set(nombre, []);
            g.get(nombre).push(p);
        }
        return { grupos: [...g.entries()], porClave: Object.fromEntries(lista.map((p) => [p.clave, p])) };
    }, [datos]);

    if (error) return <Nota>{error}</Nota>;
    if (!datos) return <Nota>Cargando la guía…</Nota>;

    const bombeo = datos.derivados?.eficiencia_bombeo ?? {};
    return (
        <div className="guia">
            <Nota>
                Cada número con el que calcula el sistema, en palabras: qué es, qué mueve si sube y qué
                se espera según su fuente. Para cambiar uno, ve a «Editar valores».
            </Nota>
            <div className="guia__leyenda" aria-hidden="true">
                {ESCENARIOS.map((e) => (
                    <span key={e} className="guia-valor">
                        <span className="guia-valor__punto" style={{ background: colores[e] }} />{ETIQUETA_ESCENARIO[e]}
                    </span>
                ))}
                <span className="guia-valor"><span className="guia-valor__banda" />Lo que espera su fuente</span>
            </div>
            {grupos.map(([grupo, params]) => (
                <section key={grupo} className="guia__grupo" aria-label={grupo}>
                    <h3 className="guia__grupo-titulo">{grupo}</h3>
                    {grupo === 'Panel solar' && (
                        <CascadaPanel porClave={porClave} derivados={datos.derivados} colores={colores} />
                    )}
                    {grupo === 'Bomba y tubería' && bombeo.neutro != null && (
                        <Nota className="guia__dato">
                            {ESCENARIOS.every((e) => bombeo[e] === bombeo.neutro)
                                ? `De cada 100 W que llegan del panel, ${n(bombeo.neutro * 100, 0)} acaban subiendo agua (bomba por conducción eléctrica).`
                                : `De cada 100 W que llegan del panel acaban subiendo agua ${ESCENARIOS.map((e) => `${n(bombeo[e] * 100, 0)} en el ${ETIQUETA_ESCENARIO[e].toLowerCase()}`).join(' y ')}.`}
                        </Nota>
                    )}
                    <div className="guia__tarjetas lq-stagger">
                        {params.map((p) => <TarjetaParametro key={p.clave} p={p} colores={colores} />)}
                    </div>
                </section>
            ))}
        </div>
    );
}
