/**
 * La vista previa del panel de edición de un parámetro: el valor guardado
 * contra el que se está escribiendo, ANTES de guardar.
 *
 *   · La gráfica de rango con los dos: el de antes, hueco; el nuevo, lleno,
 *     que se desliza con resorte. Se puede ARRASTRAR (ratón o dedo) o mover
 *     con las flechas, y escribe en el formulario.
 *   · Cuánto cambia, contado (CountUp de React Bits), y si queda dentro o
 *     fuera de lo que espera su fuente.
 *   · Lo que el motor deriva de él (cuánto llega a la bomba) antes y después.
 *   · "Así cambiaría tu parcela": la parcela propia más reciente calculada
 *     con los dos valores por el backend, sin guardar nada.
 *
 * Todo lo que se compara sale de la base o del motor: la ficha del
 * parámetro, los derivados de GET /api/calculos/parametros y la simulación
 * de POST /api/calculos/parametros/simular.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { arrowForwardOutline, trendingDownOutline, trendingUpOutline } from 'ionicons/icons';
import CountUp from '../bits/CountUp';
import Pastilla from '../bits/Pastilla';
import LatticeLoader from '../bits/LatticeLoader';
import { Nota } from '../bits/Seccion';
import { animacionesActivas } from '../../utils/movimiento';
import { useTheme } from '../../context/ThemeContext';
import { ETIQUETA_ESCENARIO } from '../../utils/escenarios';
import { PALETA_CLARA, PALETA_OSCURA } from '../graficas/paleta';
import { pedirGuiaParametros, simularParametro } from './datosGuia';
import { PERDIDAS_PANEL, esFraccion, n, valorLegible } from './formato';
import { useAncho } from './useAncho';
import './Guia.css';

const RESORTE = { type: 'spring', stiffness: 380, damping: 32 };
const M = 12;

// Cuánto se mueve el valor por paso al arrastrar o con las flechas: un
// punto porcentual en las fracciones; en lo demás, según su tamaño.
function pasoDe(unidad, antes) {
    if (esFraccion(unidad)) return 0.01;
    const mag = Math.abs(antes) || 1;
    return mag >= 100 ? 10 : mag >= 10 ? 1 : mag >= 1 ? 0.1 : 0.01;
}
const decimalesDe = (paso) => Math.max(0, -Math.floor(Math.log10(paso)));

/** La gráfica de rango con el valor de antes y el nuevo, arrastrable. */
function RangoComparado({ antes, nuevo, unidad, ficha, color, editando, onCambiar }) {
    const ref = useRef(null);
    // Dibuja con el ancho que tiene (todo el panel, también en escritorio).
    const W = Math.max(220, useAncho(ref, 300));
    const paso = pasoDe(unidad, antes);
    const k = esFraccion(unidad) ? 100 : 1;
    const rmin = ficha?.rango_min;
    const rmax = ficha?.rango_max;
    const hayRango = rmin != null && rmax != null;

    // El eje NO se mueve mientras se arrastra (si siguiera al valor, el
    // punto huiría del dedo): sale de lo guardado y del rango, y solo se
    // ensancha si se ESCRIBE algo que cae fuera.
    const [lo, hi] = useMemo(() => {
        const base = [antes, ...(hayRango ? [rmin, rmax] : [])];
        let a = Math.min(...base);
        let b = Math.max(...base);
        const ancho = (b - a) || Math.max(Math.abs(antes), paso * 20);
        a = Math.max(0, a - ancho * 0.6);
        b += ancho * 0.6;
        if (esFraccion(unidad)) b = Math.min(1, b);
        return [a, b];
    }, [antes, rmin, rmax, hayRango, paso, unidad]);
    const [vlo, vhi] = nuevo == null ? [lo, hi] : [Math.min(lo, nuevo), Math.max(hi, nuevo)];
    const x = (v) => M + ((v - vlo) / (vhi - vlo || 1)) * (W - 2 * M);
    const fmt = (v) => valorLegible(v, unidad);

    const fijar = (v) => {
        const redondo = Number((Math.round(v / paso) * paso).toFixed(decimalesDe(paso)));
        onCambiar(String(Math.min(vhi, Math.max(vlo, redondo))));
    };
    const desdePuntero = (e) => {
        const r = ref.current.getBoundingClientRect();
        const xv = ((e.clientX - r.left) / r.width) * W;
        fijar(vlo + ((xv - M) / (W - 2 * M)) * (vhi - vlo));
    };
    const arrastrando = useRef(false);
    const manejadores = editando ? {
        onPointerDown: (e) => { arrastrando.current = true; e.currentTarget.setPointerCapture(e.pointerId); desdePuntero(e); },
        onPointerMove: (e) => { if (arrastrando.current) desdePuntero(e); },
        onPointerUp: () => { arrastrando.current = false; },
        onPointerCancel: () => { arrastrando.current = false; },
    } : {};

    const animar = animacionesActivas();
    return (
        <svg ref={ref} className={`guia-rango guia-rango--comparado${editando ? ' guia-rango--arrastrable' : ''}`}
            viewBox={`0 0 ${W} 56`} height={56} {...manejadores}>
            <line className="guia-rango__eje" x1={M} x2={W - M} y1={28} y2={28} />
            {hayRango && (
                <>
                    <motion.rect className="guia-rango__banda" y={20} height={16} rx={3}
                        initial={animar ? { scaleX: 0, opacity: 0 } : false} animate={{ scaleX: 1, opacity: 1, x: x(rmin), width: Math.max(2, x(rmax) - x(rmin)) }}
                        style={{ transformOrigin: 'left center', transformBox: 'fill-box' }}
                        transition={animar ? { ...RESORTE, opacity: { duration: 0.3 } } : { duration: 0 }} />
                    <text className="guia-rango__texto" x={x(rmin)} y={54} textAnchor="middle">{fmt(rmin)}</text>
                    <text className="guia-rango__texto" x={x(rmax)} y={54} textAnchor="middle">{fmt(rmax)}</text>
                </>
            )}
            {/* El de antes: hueco, quieto. */}
            <circle className="guia-rango__antes" cx={x(antes)} cy={28} r={6} />
            <text className="guia-rango__texto" x={x(antes)} y={12} textAnchor="middle">Antes</text>
            {nuevo != null && nuevo !== antes && (
                <motion.line className="guia-rango__tramo" y1={28} y2={28} stroke={color}
                    initial={false} animate={{ x1: x(antes), x2: x(nuevo) }} transition={animar ? RESORTE : { duration: 0 }} />
            )}
            {nuevo != null && (
                <motion.circle cy={28} r={8} fill={color} className="guia-rango__punto guia-rango__nuevo"
                    tabIndex={editando ? 0 : -1} role="slider"
                    aria-label="Valor nuevo" aria-valuenow={nuevo * k} aria-valuetext={fmt(nuevo)}
                    aria-valuemin={vlo * k} aria-valuemax={vhi * k}
                    onKeyDown={editando ? (e) => {
                        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
                        if (d) { e.preventDefault(); fijar(nuevo + d * paso * (e.shiftKey ? 10 : 1)); }
                    } : undefined}
                    initial={animar ? { cx: x(antes), scale: 0 } : false}
                    animate={{ cx: x(nuevo), scale: 1 }}
                    whileHover={editando && animar ? { scale: 1.25 } : undefined}
                    whileTap={editando && animar ? { scale: 1.35 } : undefined}
                    style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                    transition={animar ? RESORTE : { duration: 0 }} />
            )}
        </svg>
    );
}

/** Lo que el motor deriva de este parámetro, antes y después. */
function derivado(clave, escenario, antes, nuevo, derivados) {
    const panel = derivados?.eficiencia_panel?.[escenario];
    const bombeo = derivados?.eficiencia_bombeo?.[escenario];
    if (PERDIDAS_PANEL.includes(clave) && panel != null && antes < 1) {
        // El producto de (1 − pérdida): cambiar una sola es reescalar el total.
        return { que: 'Del sol que cae sobre el panel llega a la bomba', antes: panel, nuevo: panel * (1 - nuevo) / (1 - antes) };
    }
    if ((clave === 'eta_bomba' || clave === 'eta_transporte') && bombeo != null && antes > 0) {
        return { que: 'De lo que llega del panel acaba subiendo agua', antes: bombeo, nuevo: bombeo * nuevo / antes };
    }
    return null;
}

// Las cifras de la parcela que se comparan: más de cualquiera es peor
// (más agua, más paneles, más carga, más costo).
// [clave, rótulo, prefijo, sufijo, decimales]
const CIFRAS = [
    ['agua_m3_dia', 'Agua del mes crítico', '', ' m³/día', 1],
    ['potencia_fv_kwp', 'Paneles', '', ' kWp', 2],
    ['cdt_m', 'Carga de la bomba', '', ' m', 2],
    ['costo_total_mxn', 'Costo total', '$', '', 0],
];

function ImpactoParcela({ clave, escenario, antes, nuevo }) {
    const [estado, setEstado] = useState({ cargando: false, datos: null, error: null });
    const cambia = nuevo != null && Number.isFinite(nuevo) && nuevo !== antes;

    // Se pide cuando se deja de mover el valor (cada cálculo son 1 a 2 s):
    // arrastrar el punto no lanza una petición por cada píxel.
    useEffect(() => {
        if (!cambia) return undefined;
        let vivo = true;
        const t = setTimeout(() => {
            setEstado((e) => ({ ...e, cargando: true, error: null }));
            simularParametro({ clave, escenario, valor: nuevo })
                .then((datos) => { if (vivo) setEstado({ cargando: false, datos, error: null }); })
                .catch((err) => {
                    if (vivo) setEstado({ cargando: false, datos: null, error: err?.data?.error || err?.message || 'No se pudo calcular.' });
                });
        }, 650);
        return () => { vivo = false; clearTimeout(t); };
    }, [clave, escenario, nuevo, cambia]);

    if (!cambia) {
        return <Nota>Mueve el valor (escríbelo o arrastra el punto) para ver cómo cambiaría una parcela tuya.</Nota>;
    }
    const vigente = estado.datos && estado.datos.valor_nuevo === nuevo && estado.datos.clave === clave;
    return (
        <div className="guia-impacto" aria-live="polite">
            <div className="guia-impacto__cabeza">
                <span>
                    {vigente
                        ? `Así cambiaría «${estado.datos.parcela.nombre}» (${ETIQUETA_ESCENARIO[escenario]})`
                        : 'Así cambiaría tu parcela'}
                </span>
                {estado.cargando && <LatticeLoader soloGlifo label="Calculando" />}
            </div>
            {estado.error && !estado.cargando && <Nota>{estado.error}</Nota>}
            {vigente && CIFRAS.map(([c, rotulo, prefijo, sufijo, dec]) => {
                const fmt = (v) => `${v < 0 ? '−' : ''}${prefijo}${n(Math.abs(v), dec)}${sufijo}`;
                const a = estado.datos.antes[c];
                const b = estado.datos.nuevo[c];
                if (a == null || b == null) return null;
                // Sobre las cifras que se VEN: con 40.84 → 40.75 redondeadas a
                // una cifra salía "40.8 → 40.8, −0.1 m".
                const redondo = (v) => Math.round(v * 10 ** dec) / 10 ** dec;
                const dif = redondo(b) - redondo(a);
                const igual = Math.abs(dif) < 10 ** -dec / 2;
                return (
                    <div key={c} className="guia-impacto__fila lq-enter">
                        <span className="guia-impacto__rotulo">{rotulo}</span>
                        <span className="guia-compara__antes">{fmt(a)}</span>
                        <IonIcon icon={arrowForwardOutline} aria-hidden="true" />
                        <strong><CountUp from={a} to={b} decimales={dec} prefijo={prefijo} sufijo={sufijo} duracion={0.8} /></strong>
                        <Pastilla className={`chip-tint ${igual ? '' : dif > 0 ? 'chip-tint--warning' : 'chip-tint--success'}`}>
                            {igual ? 'igual' : `${dif > 0 ? '+' : ''}${fmt(dif)}`}
                        </Pastilla>
                    </div>
                );
            })}
            <Nota>Nada se guarda hasta que pulses Guardar.</Nota>
        </div>
    );
}

export default function ComparaParametro({ item, form, editando, cambiar }) {
    const { dark } = useTheme();
    const color = (dark ? PALETA_OSCURA : PALETA_CLARA)[item.escenario === 'estudio' ? 1 : 0];
    const [derivados, setDerivados] = useState(null);
    useEffect(() => {
        let vivo = true;
        pedirGuiaParametros().then((d) => { if (vivo) setDerivados(d.derivados); }).catch(() => {});
        return () => { vivo = false; };
    }, []);

    const antes = Number(item.valor);
    const crudo = form.valor;
    const nuevo = crudo === '' || crudo === null || crudo === undefined || Number.isNaN(Number(crudo)) ? null : Number(crudo);
    const ficha = item.ficha;
    const k = esFraccion(item.unidad) ? 100 : 1;
    const cambio = nuevo != null && nuevo !== antes;
    const fuera = ficha?.rango_min != null && ficha?.rango_max != null && nuevo != null
        && (nuevo < ficha.rango_min || nuevo > ficha.rango_max);
    const der = cambio ? derivado(item.clave, item.escenario, antes, nuevo, derivados) : null;

    return (
        <section className="guia-compara lq-enter" aria-label={`Comparar ${ficha?.nombre ?? item.clave}`}>
            <div className="guia-compara__cifras">
                <span className="guia-compara__antes">{valorLegible(antes, item.unidad)}</span>
                <IonIcon icon={arrowForwardOutline} aria-hidden="true" />
                <strong className="guia-compara__nuevo">
                    {nuevo == null ? 'Sin dato' : (
                        <CountUp from={antes * k} to={nuevo * k} decimales={k === 100 ? (Number.isInteger(Math.round(nuevo * 1000) / 10) ? 0 : 1) : decimalesDe(pasoDe(item.unidad, antes))}
                            sufijo={k === 100 ? ' %' : (item.unidad ? ` ${item.unidad}` : '')} duracion={0.5} />
                    )}
                </strong>
                {cambio && (
                    <Pastilla className="chip-tint chip-tint--primary">
                        <IonIcon icon={nuevo > antes ? trendingUpOutline : trendingDownOutline} aria-hidden="true" />
                        {`${nuevo > antes ? 'Sube' : 'Baja'} ${k === 100 ? `${n(Math.abs(nuevo - antes) * 100, 1)} puntos` : valorLegible(Math.abs(nuevo - antes), item.unidad)}`}
                    </Pastilla>
                )}
                {ficha?.rango_min != null && nuevo != null && (
                    <Pastilla className={`chip-tint ${fuera ? 'chip-tint--warning' : 'chip-tint--success'}`}>
                        {fuera ? 'Fuera de lo que espera su fuente' : 'Dentro de lo que espera su fuente'}
                    </Pastilla>
                )}
            </div>

            <RangoComparado antes={antes} nuevo={nuevo} unidad={item.unidad} ficha={ficha} color={color}
                editando={editando} onCambiar={(v) => cambiar('valor', v)} />
            {editando && <Nota>Arrastra el punto lleno, o usa las flechas sobre él.</Nota>}

            {cambio && ficha?.efecto && (
                <p className="guia-tarjeta__efecto">
                    <IonIcon icon={nuevo > antes ? trendingUpOutline : trendingDownOutline} aria-hidden="true" />
                    <span>{nuevo > antes ? ficha.efecto : `Baja, así que pasa lo contrario de esto: «${ficha.efecto}»`}</span>
                </p>
            )}

            {der && (
                <div className="guia-compara__derivado">
                    <span>{der.que}</span>
                    <span className="guia-compara__antes">{`${n(der.antes * 100, 1)} %`}</span>
                    <IonIcon icon={arrowForwardOutline} aria-hidden="true" />
                    <strong><CountUp from={der.antes * 100} to={der.nuevo * 100} decimales={1} sufijo=" %" duracion={0.6} /></strong>
                </div>
            )}

            {editando && <ImpactoParcela clave={item.clave} escenario={item.escenario} antes={antes} nuevo={nuevo} />}
        </section>
    );
}
