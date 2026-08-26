// Gráficas del panel — SVG a mano, sin librería.
//
// Por qué sin librería: Recharts son ~450 KB antes de comprimir y Chart.js
// ~250 KB, para dibujar cuatro formas sobre datos que ya vienen agregados
// del backend. Esta app se usa en el campo, con la red que haya. Lo que
// aporta una librería —ejes automáticos, escalas, animaciones— es
// precisamente lo que aquí se puede escribir en unas decenas de líneas
// porque las escalas son lineales y las categorías vienen contadas.
//
// Todas comparten tres reglas:
//   · Los colores salen de paleta.js, que está validado para daltonismo.
//   · Ningún dato se codifica SOLO por color: siempre hay etiqueta o valor
//     al lado. El color agrupa, no informa por sí solo.
//   · Sin datos se dice "sin datos", no se dibuja un eje vacío que parece
//     una gráfica rota.
import { useMemo } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { colorSerie, colorEstado } from './paleta';
import './Graficas.css';

const fmt = (n, d = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? '—'
    : Number(n).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });

function Vacio({ mensaje = 'Sin datos todavía' }) {
  return <div className="grafica-vacia">{mensaje}</div>;
}

/**
 * Barras HORIZONTALES para categorías.
 *
 * Horizontales y no verticales a propósito: las etiquetas son nombres de
 * municipio y de cultivo, que en vertical o se giran 45° (ilegibles en un
 * teléfono) o se recortan. En horizontal cada nombre se lee de corrido.
 */
export function BarrasCategoria({ datos, claveEtiqueta, titulo, sufijo = '' }) {
  const { dark } = useTheme();
  const maximo = useMemo(
    () => Math.max(...(datos || []).map((d) => d.cantidad || 0), 0),
    [datos],
  );

  if (!datos?.length) return <section className="grafica"><h3>{titulo}</h3><Vacio /></section>;

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      <ul className="barras-lista">
        {datos.map((d, i) => {
          const etiqueta = d[claveEtiqueta];
          // Porcentaje sobre el MÁXIMO, no sobre el total: la comparación
          // que importa aquí es entre categorías, y sobre el total la
          // barra más larga ocuparía una franja mínima cuando hay muchas.
          const ancho = maximo > 0 ? (d.cantidad / maximo) * 100 : 0;
          return (
            <li key={etiqueta}>
              <span className="barra-etiqueta" title={etiqueta}>{etiqueta}</span>
              <span className="barra-pista">
                <span
                  className="barra-relleno"
                  style={{ width: `${ancho}%`, background: colorSerie(i, dark) }}
                />
              </span>
              <span className="barra-valor">{fmt(d.cantidad)}{sufijo}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Dona para una partición (proyectos por estado).
 *
 * Dona y no pastel: el agujero central sirve para poner el total, que es el
 * dato que de verdad se busca al mirar esta gráfica. Y se usa solo aquí,
 * porque un pastel únicamente funciona cuando las partes suman un todo —
 * "parcelas por municipio" NO es eso y por eso va en barras.
 */
export function Dona({ datos, titulo }) {
  const { dark } = useTheme();
  const total = useMemo(
    () => (datos || []).reduce((s, d) => s + (d.cantidad || 0), 0),
    [datos],
  );

  if (!datos?.length || total === 0) {
    return <section className="grafica"><h3>{titulo}</h3><Vacio /></section>;
  }

  const R = 54;
  const GROSOR = 22;
  const circunferencia = 2 * Math.PI * R;

  // Los desfases salen de una suma acumulada SIN mutar nada: nada de un
  // contador que se va sumando dentro del .map(). Además de que el linter
  // lo prohíbe (react-hooks/immutability), un render reejecutado a medias
  // encontraría el contador donde lo dejó el anterior y los segmentos
  // saldrían corridos. La lista tiene 4 estados: el coste de rehacer la
  // suma en cada uno es irrelevante.
  const fracciones = datos.map((d) => d.cantidad / total);
  const segmentos = datos.map((d, i) => ({
    estado: d.estado,
    trazo: fracciones[i] * circunferencia,
    desfase: -fracciones.slice(0, i).reduce((a, b) => a + b, 0) * circunferencia,
  }));

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      <div className="dona-fila">
        <svg viewBox="0 0 140 140" className="dona" role="img"
             aria-label={`${titulo}: ${datos.map((d) => `${d.estado} ${d.cantidad}`).join(', ')}`}>
          {segmentos.map((s) => (
            <circle
              key={s.estado}
              cx="70" cy="70" r={R}
              fill="none"
              stroke={colorEstado(s.estado, dark)}
              strokeWidth={GROSOR}
              strokeDasharray={`${s.trazo} ${circunferencia - s.trazo}`}
              strokeDashoffset={s.desfase}
              // -90°: sin esto el primer segmento arranca a las 3 en punto
              // y la lectura no coincide con el orden de la leyenda.
              transform="rotate(-90 70 70)"
            />
          ))}
          <text x="70" y="66" className="dona-total">{fmt(total)}</text>
          <text x="70" y="82" className="dona-rotulo">proyectos</text>
        </svg>
        <ul className="leyenda">
          {datos.map((d) => (
            <li key={d.estado}>
              <span className="punto" style={{ background: colorEstado(d.estado, dark) }} />
              <span className="leyenda-texto">{d.estado}</span>
              <span className="leyenda-valor">
                {fmt(d.cantidad)} · {fmt((d.cantidad / total) * 100, 0)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Tendencia mensual: una o dos series.
 *
 * Un SOLO eje y, siempre. Dos escalas distintas en la misma caja permiten
 * que el autor elija dónde se cruzan las líneas, o sea que la gráfica dice
 * lo que quien la hizo quiera que diga. Aquí ambas series son conteos, así
 * que comparten escala de verdad.
 */
export function Tendencia({ series, titulo }) {
  const { dark } = useTheme();
  const activas = (series || []).filter((s) => s.datos?.length);

  const maximo = useMemo(() => {
    const todos = activas.flatMap((s) => s.datos.map((p) => p.cantidad || 0));
    return Math.max(...todos, 1);
  }, [activas]);

  if (!activas.length) return <section className="grafica"><h3>{titulo}</h3><Vacio /></section>;

  const W = 320;
  const H = 120;
  const MARGEN = { i: 28, d: 8, s: 10, inf: 22 };
  const anchoUtil = W - MARGEN.i - MARGEN.d;
  const altoUtil = H - MARGEN.s - MARGEN.inf;
  const puntos = activas[0].datos.length;
  const x = (i) => MARGEN.i + (puntos > 1 ? (i / (puntos - 1)) * anchoUtil : anchoUtil / 2);
  const y = (v) => MARGEN.s + altoUtil - (v / maximo) * altoUtil;

  const hayAlgo = activas.some((s) => s.datos.some((p) => (p.cantidad || 0) > 0));

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      {!hayAlgo && <Vacio mensaje="Sin movimientos en el periodo" />}
      <svg viewBox={`0 0 ${W} ${H}`} className="tendencia" role="img"
           aria-label={`${titulo}. ${activas.map((s) => `${s.nombre}: ${s.datos.map((p) => `${p.mes} ${p.cantidad}`).join(', ')}`).join('. ')}`}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={MARGEN.i} x2={W - MARGEN.d} y1={y(maximo * f)} y2={y(maximo * f)}
                  className="rejilla" />
            <text x={MARGEN.i - 5} y={y(maximo * f) + 3} className="eje-texto" textAnchor="end">
              {fmt(maximo * f)}
            </text>
          </g>
        ))}
        {activas.map((s, idx) => (
          <g key={s.nombre}>
            <polyline
              className="linea"
              stroke={colorSerie(idx, dark)}
              points={s.datos.map((p, i) => `${x(i)},${y(p.cantidad || 0)}`).join(' ')}
            />
            {s.datos.map((p, i) => (
              <circle key={p.mes} cx={x(i)} cy={y(p.cantidad || 0)} r="2.5"
                      fill={colorSerie(idx, dark)} />
            ))}
          </g>
        ))}
        {activas[0].datos.map((p, i) => (
          // Una etiqueta de cada dos: con doce meses en el ancho de un
          // teléfono, todas se solapan y no se lee ninguna.
          i % 2 === 0 ? (
            <text key={p.mes} x={x(i)} y={H - 6} className="eje-texto" textAnchor="middle">
              {p.mes.slice(5)}
            </text>
          ) : null
        ))}
      </svg>
      <ul className="leyenda leyenda-horizontal">
        {activas.map((s, idx) => (
          <li key={s.nombre}>
            <span className="punto" style={{ background: colorSerie(idx, dark) }} />
            <span className="leyenda-texto">{s.nombre}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Dispersión con recta de mínimos cuadrados.
 *
 * La recta se dibuja SOLO si el backend la mandó, y siempre acompañada de su
 * r². Una recta sin r² es una afirmación sin respaldo: con cuatro puntos
 * dispersos se puede trazar igual, y parece una relación establecida.
 */
export function Dispersion({ puntos, regresion, titulo, ejeX, ejeY }) {
  const { dark } = useTheme();
  if (!puntos?.length) {
    return (
      <section className="grafica">
        <h3>{titulo}</h3>
        <Vacio mensaje="Hacen falta proyectos dimensionados para ver esta relación" />
      </section>
    );
  }

  const W = 320;
  const H = 180;
  const M = { i: 34, d: 10, s: 10, inf: 28 };
  const maxX = Math.max(...puntos.map((p) => p.x), 0.0001);
  const maxY = Math.max(...puntos.map((p) => p.y), 0.0001);
  const px = (v) => M.i + (v / maxX) * (W - M.i - M.d);
  const py = (v) => H - M.inf - (v / maxY) * (H - M.s - M.inf);

  const color = colorSerie(0, dark);
  const debil = regresion && regresion.r2 < 0.3;

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} className="dispersion" role="img"
           aria-label={`${titulo}. ${puntos.length} proyectos.`}>
        <line x1={M.i} x2={W - M.d} y1={H - M.inf} y2={H - M.inf} className="eje" />
        <line x1={M.i} x2={M.i} y1={M.s} y2={H - M.inf} className="eje" />
        {regresion && (
          <line
            x1={px(0)} y1={py(Math.max(0, regresion.interseccion))}
            x2={px(maxX)} y2={py(Math.max(0, regresion.pendiente * maxX + regresion.interseccion))}
            className={debil ? 'recta recta-debil' : 'recta'}
            stroke={color}
          />
        )}
        {puntos.map((p) => (
          <circle key={p.id} cx={px(p.x)} cy={py(p.y)} r="3.5" fill={color} fillOpacity="0.75">
            <title>{`${p.nombre || 'Proyecto ' + p.id}: ${fmt(p.x, 2)} ha → ${fmt(p.y, 2)} kWp`}</title>
          </circle>
        ))}
        <text x={W / 2} y={H - 6} className="eje-texto" textAnchor="middle">{ejeX}</text>
        <text x={10} y={H / 2} className="eje-texto" textAnchor="middle"
              transform={`rotate(-90 10 ${H / 2})`}>{ejeY}</text>
      </svg>
      {regresion ? (
        <p className={`nota-regresion${debil ? ' nota-debil' : ''}`}>
          {fmt(regresion.pendiente, 2)} kWp por hectárea · r² {fmt(regresion.r2, 2)} ·
          {' '}{regresion.n} proyectos
          {debil && ' — la recta explica poco de la dispersión; no la use para estimar'}
        </p>
      ) : (
        <p className="nota-regresion nota-debil">
          Hacen falta al menos 3 proyectos para trazar una tendencia
        </p>
      )}
    </section>
  );
}
