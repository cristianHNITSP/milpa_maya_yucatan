/**
 * La curva de Kc de un cultivo por etapas (FAO-56), dibujada con los
 * vértices que manda el backend (`Cultivo.curva_kc()`, evaluados con la
 * misma `kc_del_dia` que dimensiona): lo que se ve es lo que se calcula.
 *
 *   <CurvaKc curva={c.curva_kc} mini />           la chispa de la fila
 *   <CurvaKc curva={c.curva_kc} />                la de la guía
 *   <CurvaKc curva={nueva} anterior={guardada} /> la comparación al editar
 *
 * Se dibuja al aparecer y, si cambian las etapas, la línea se TRANSFORMA a
 * la nueva forma (no salta). Con `anterior`, la guardada queda punteada
 * detrás. Sin las cuatro etapas el motor usa el Kc medio plano los doce
 * meses: se dibuja esa línea plana, punteada, y se dice qué falta.
 * Con reducir movimiento o gama baja, sin animación.
 */
import { useRef } from 'react';
import { motion } from 'motion/react';
import { useAncho } from './useAncho';
import { useTheme } from '../../context/ThemeContext';
import { animacionesActivas } from '../../utils/movimiento';
import { PALETA_CLARA, PALETA_OSCURA } from '../graficas/paleta';
import { n, textoFaltaKc } from './formato';

const ETAPAS = ['Inicial', 'Desarrollo', 'Media', 'Final'];
const RESORTE = { type: 'spring', stiffness: 170, damping: 24 };

// La línea de una curva: sus vértices, o la recta plana del Kc medio.
const lineaDe = (curva, fin) => curva?.puntos
    ?? (curva?.kc_plano != null ? [[0, curva.kc_plano], [fin, curva.kc_plano]] : null);

export default function CurvaKc({ curva, anterior = null, mini = false }) {
    const { dark } = useTheme();
    const color = (dark ? PALETA_OSCURA : PALETA_CLARA)[0];
    const animar = animacionesActivas();
    const puntos = curva?.puntos;
    // La grande dibuja con el ancho que tiene: la curva ocupa todo el
    // contenedor y el texto no se escala. La de la fila es fija.
    const lienzo = useRef(null);
    const ancho = useAncho(lienzo, 320);
    if (!lineaDe(curva, 1)) return null;

    const W = mini ? 96 : Math.max(240, ancho);
    // El alto acompaña al ancho (150 px en el teléfono, hasta 240 en una
    // pantalla ancha): a 1 200 px de ancho, 150 de alto se veía aplastada.
    const H = mini ? 26 : Math.round(Math.min(240, Math.max(150, W * 0.2)));
    const m = mini ? { i: 1, d: 1, a: 3, b: 3 } : { i: 30, d: 10, a: 18, b: 34 };
    const finDe = (c) => (c?.puntos ? c.puntos[c.puntos.length - 1][0] : 365);
    // Con comparación, los dos ejes son los de la mayor: si no, la vieja y la
    // nueva se dibujarían a escalas distintas y la comparación mentiría.
    const fin = Math.max(finDe(curva), anterior ? finDe(anterior) : 0);
    const todos = [lineaDe(curva, fin), lineaDe(anterior, fin)].filter(Boolean).flat();
    const kcMax = Math.max(1.2, ...todos.map(([, k]) => k)) * 1.1;
    const x = (d) => m.i + (d / fin) * (W - m.i - m.d);
    const y = (k) => H - m.b - (k / kcMax) * (H - m.a - m.b);
    const trazo = (linea) => linea.map(([dia, k], i) => `${i ? 'L' : 'M'}${x(dia).toFixed(1)},${y(k).toFixed(1)}`).join(' ');
    const d = trazo(lineaDe(curva, fin));
    const plano = !puntos;

    const descripcion = puntos
        ? `Kc ${n(puntos[0][1])} al sembrar, ${n(puntos[2][1])} en la etapa media y ${n(puntos[4][1])} al final, en ${fin} días.`
        : textoFaltaKc(curva);

    return (
        <svg ref={lienzo} className={`curva-kc${mini ? ' curva-kc--mini' : ''}`} viewBox={`0 0 ${W} ${H}`} height={H}
            role="img" aria-label={descripcion}>
            {!mini && puntos && curva.etapas.map((dias, i) => {
                const desde = puntos[i][0];
                // Una etapa muy corta no tiene sitio para su rótulo (pastizal:
                // 10 y 20 días de 365); la tarjeta las dice todas en texto.
                const cabe = x(desde + dias) - x(desde) >= 44;
                return (
                    <g key={ETAPAS[i]}>
                        {i % 2 === 0 && (
                            <motion.rect className="curva-kc__etapa" y={m.a} height={H - m.a - m.b}
                                initial={false} animate={{ x: x(desde), width: x(desde + dias) - x(desde) }}
                                transition={animar ? RESORTE : { duration: 0 }} />
                        )}
                        {cabe && (
                            <>
                                <text className="curva-kc__rotulo" x={(x(desde) + x(desde + dias)) / 2} y={H - m.b + 13}
                                    textAnchor="middle">{ETAPAS[i]}</text>
                                <text className="curva-kc__rotulo curva-kc__rotulo--dias" x={(x(desde) + x(desde + dias)) / 2}
                                    y={H - m.b + 26} textAnchor="middle">{`${dias} d`}</text>
                            </>
                        )}
                    </g>
                );
            })}
            {!mini && [0, 0.5, 1].filter((k) => k < kcMax).map((k) => (
                <g key={k}>
                    <line className="curva-kc__rejilla" x1={m.i} x2={W - m.d} y1={y(k)} y2={y(k)} />
                    <text className="curva-kc__rotulo" x={m.i - 6} y={y(k) + 4} textAnchor="end">{n(k, 1)}</text>
                </g>
            ))}
            {anterior && lineaDe(anterior, fin) && (
                <path className="curva-kc__anterior" d={trazo(lineaDe(anterior, fin))} fill="none" />
            )}
            {/* `key` por FORMA: una curva de 5 vértices se transforma en otra de
                5; entre la curva y la recta plana (2 vértices) no hay
                transformación posible, así que se dibuja de nuevo. */}
            <motion.path key={plano ? 'plana' : 'curva'} fill="none" stroke={color}
                strokeWidth={mini ? 1.6 : 2.2} strokeLinejoin="round"
                strokeDasharray={plano ? '4 3' : undefined}
                // La recta plana va punteada, y `pathLength` usa ese mismo
                // `stroke-dasharray` para dibujarse: se pisarían. Ella entra
                // fundiéndose.
                initial={animar ? (plano ? { opacity: 0, d } : { pathLength: 0, d }) : false}
                animate={plano ? { opacity: 1, d } : { pathLength: 1, d }}
                transition={animar ? { pathLength: { duration: 0.9, ease: 'easeOut' }, opacity: { duration: 0.4 }, d: RESORTE } : { duration: 0 }} />
            {!mini && puntos && [0, 2, 4].map((i) => (
                // El final, DEBAJO del punto: la curva le llega bajando desde la
                // izquierda y encima lo tapaba.
                <motion.text key={i} className="curva-kc__valor"
                    textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}
                    initial={false}
                    animate={{ x: x(puntos[i][0]), y: i === 4 ? y(puntos[i][1]) + 15 : y(puntos[i][1]) - 6 }}
                    transition={animar ? RESORTE : { duration: 0 }}>{n(puntos[i][1])}</motion.text>
            ))}
        </svg>
    );
}
