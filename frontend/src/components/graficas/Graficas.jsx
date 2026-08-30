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
import { useMemo, useState } from 'react';
import { IonSkeletonText } from '@ionic/react';
import { useTheme } from '../../context/ThemeContext';
import { colorSerie, colorEstado, PALETA_CLARA, PALETA_OSCURA } from './paleta';
import { useTooltip } from './useTooltip';
import { Tooltip } from './Tooltip';
import './Graficas.css';

// "Sin dato" y no un guion: el guion largo está prohibido como marcador de
// hueco (§3.1) porque hay que conocerlo para entenderlo. Aquí además es la
// diferencia entre "no lo sabemos" y "vale cero", que en una gráfica no es
// poca cosa.
const fmt = (n, d = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? 'Sin dato'
    : Number(n).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });

function Vacio({ mensaje = 'Sin datos todavía' }) {
  return <div className="grafica-vacia">{mensaje}</div>;
}

/**
 * Esqueleto CON LA FORMA de la gráfica que va a llegar.
 *
 * Antes el hueco lo llenaba un esqueleto de LISTA: unos renglones grises donde
 * después aparecía una dona o una nube de puntos. Eso no prepara para lo que
 * viene, lo contradice: el bloque cambia de forma al terminar de cargar y la
 * página da un salto. Un esqueleto sirve para que el sitio ya esté reservado y
 * con la silueta correcta.
 *
 * Sin porcentajes ni ejes inventados: se dibuja la ARMAZÓN (el anillo, las
 * pistas, la caja con su rejilla), nunca datos falsos que puedan leerse como
 * reales durante el segundo que dura.
 */
export function EsqueletoGrafica({ tipo, titulo, filas = 4 }) {
  return (
    <section className="grafica grafica--esqueleto" aria-busy="true">
      <h3>{titulo}</h3>

      {tipo === 'dona' && (
        <div className="dona-fila">
          <svg viewBox="0 0 140 140" className="dona" aria-hidden="true">
            <circle cx="70" cy="70" r="54" className="esq-anillo" />
          </svg>
          <ul className="leyenda">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i}>
                <IonSkeletonText animated style={{ width: '0.6rem', height: '0.6rem', borderRadius: '50%' }} />
                <IonSkeletonText animated style={{ width: `${55 - i * 8}%` }} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {tipo === 'barras' && (
        <ul className="barras-lista">
          {Array.from({ length: filas }, (_, i) => (
            <li key={i}>
              <IonSkeletonText animated style={{ width: '4.5rem' }} />
              <span className="barra-pista">
                <IonSkeletonText animated style={{ width: `${85 - i * 15}%`, height: '100%', margin: 0 }} />
              </span>
              <IonSkeletonText animated style={{ width: '1.2rem' }} />
            </li>
          ))}
        </ul>
      )}

      {tipo === 'dispersion' && (
        <svg viewBox="0 0 320 200" className="dispersion" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <line key={i} className="rejilla" x1="46" x2="306" y1={12 + i * 37} y2={12 + i * 37} />
          ))}
          <line className="eje" x1="46" x2="306" y1="160" y2="160" />
          <line className="eje" x1="46" x2="46" y1="12" y2="160" />
        </svg>
      )}
    </section>
  );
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
  const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
  const maximo = useMemo(
    () => Math.max(...(datos || []).map((d) => d.cantidad || 0), 0),
    [datos],
  );

  if (!datos?.length) return <section className="grafica"><h3>{titulo}</h3><Vacio /></section>;

  const total = datos.reduce((a, d) => a + (d.cantidad || 0), 0);

  return (
    <section className="grafica" ref={cajaRef}>
      <h3>{titulo}</h3>
      <ul className="barras-lista">
        {datos.map((d, i) => {
          const etiqueta = d[claveEtiqueta];
          // Porcentaje sobre el MÁXIMO, no sobre el total: la comparación
          // que importa aquí es entre categorías, y sobre el total la
          // barra más larga ocuparía una franja mínima cuando hay muchas.
          const ancho = maximo > 0 ? (d.cantidad / maximo) * 100 : 0;
            // La fila ENTERA es el blanco, no la barra pintada: una barra de
            // valor bajo mide unos pocos píxeles y sería imposible de acertar
            // con el dedo. El área de lectura incluye la etiqueta, la pista
            // vacía y el valor.
            const detalle = total > 0 ? `${fmt((d.cantidad / total) * 100, 0)}% del total` : null;
            const abrir = (ev) => mostrar(ev, {
              valor: `${fmt(d.cantidad)}${sufijo}`,
              serie: etiqueta,
              detalle,
              color: colorSerie(i, dark),
            });
            return (
            <li
              key={etiqueta}
              tabIndex={0}
              onPointerDown={abrir}
              onPointerEnter={abrir}
              onPointerMove={abrir}
              onPointerLeave={ocultar}
              onFocus={abrir}
              onBlur={ocultar}
            >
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
      <Tooltip lectura={lectura} />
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
export function Dona({
  datos,
  titulo,
  claveEtiqueta = 'estado',
  // Cómo se colorea cada porción.
  //
  // `'estado'` usa el color que ya significa algo en la aplicación (un
  // proyecto calculado es verde, uno obsoleto es ámbar). `'serie'` reparte
  // la paleta categórica por POSICIÓN, que es lo que hace falta cuando las
  // porciones no son estados: `colorEstado` devuelve el mismo gris para todo
  // lo que no reconoce, y los tres roles salían idénticos — una dona de un
  // solo color no dice nada.
  color = 'estado',
  // Cómo se llama lo que se cuenta. Decía "proyectos" siempre, porque era la
  // única dona que había: en la de usuarios por rol el globo informativo
  // habría dicho "3 proyectos" señalando a tres agricultores.
  unidad = 'proyecto',
  unidadPlural = 'proyectos',
}) {
  // De qué campo sale el nombre de cada porción.
  //
  // Estaba clavado en `d.estado` porque la única dona era la de proyectos.
  // Con un dato igual de repartido pero con otra clave —los usuarios por
  // rol— no se podía reutilizar: se habría copiado el componente entero
  // para cambiar una palabra. El valor por omisión mantiene intactas las
  // llamadas que ya había.
  const { dark } = useTheme();
  const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
  const total = useMemo(
    () => (datos || []).reduce((s, d) => s + (d.cantidad || 0), 0),
    [datos],
  );

  if (!datos?.length || total === 0) {
    return <section className="grafica"><h3>{titulo}</h3><Vacio /></section>;
  }

  const R = 54;
  // Anillo FINO. Estaba en 22 sobre un radio de 54: casi la mitad del disco
  // pintada de un color plano, y en una interfaz mate eso es lo que se leía
  // como "las gráficas contrastan demasiado". El dato es el mismo con 12 —el
  // ángulo, no el grosor, es lo que codifica la proporción— y además deja
  // respirar el total del centro, que es lo que de verdad se viene a buscar.
  const GROSOR = 12;
  // Hueco de 2px de superficie entre porciones: es lo que las separa, en vez
  // de un borde alrededor de cada una (que sería tinta que no es dato).
  const HUECO = 2;
  const circunferencia = 2 * Math.PI * R;

  // Los desfases salen de una suma acumulada SIN mutar nada: nada de un
  // contador que se va sumando dentro del .map(). Además de que el linter
  // lo prohíbe (react-hooks/immutability), un render reejecutado a medias
  // encontraría el contador donde lo dejó el anterior y los segmentos
  // saldrían corridos. La lista tiene 4 estados: el coste de rehacer la
  // suma en cada uno es irrelevante.
  const paleta = dark ? PALETA_OSCURA : PALETA_CLARA;
  const colorDe = (etiqueta, i) => (color === 'serie'
    ? paleta[i % paleta.length]
    : colorEstado(etiqueta, dark));

  const fracciones = datos.map((d) => d.cantidad / total);
  const segmentos = datos.map((d, i) => ({
    estado: d[claveEtiqueta],
    cantidad: d.cantidad,
    fraccion: fracciones[i],
    // El hueco se descuenta del trazo, no se añade: sumándolo, la última
    // porción daba la vuelta y se montaba sobre la primera.
    trazo: Math.max(fracciones[i] * circunferencia - HUECO, 0.5),
    desfase: -fracciones.slice(0, i).reduce((a, b) => a + b, 0) * circunferencia,
  }));

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      <div className="dona-fila" ref={cajaRef}>
        <svg viewBox="0 0 140 140" className="dona" role="img"
             aria-label={`${titulo}: ${datos.map((d) => `${d[claveEtiqueta]} ${d.cantidad}`).join(', ')}`}>
          {segmentos.map((s, i) => {
            const abrir = (ev) => mostrar(ev, {
              valor: `${fmt(s.cantidad)} ${s.cantidad === 1 ? unidad : unidadPlural}`,
              serie: s.estado,
              detalle: `${fmt(s.fraccion * 100, 0)}% del total`,
              color: colorDe(s.estado, i),
            });
            return (
            <circle
              key={s.estado}
              cx="70" cy="70" r={R}
              fill="none"
              stroke={colorDe(s.estado, i)}
              strokeWidth={GROSOR}
              // El blanco de lectura es MÁS ANCHO que la porción pintada: 12px
              // de anillo son difíciles de acertar con el dedo. `pointer-events`
              // en el trazo hace que cuente el grosor completo, no el dibujo.
              strokeLinecap="butt"
              onPointerDown={abrir}
              onPointerEnter={abrir}
              onPointerMove={abrir}
              onPointerLeave={ocultar}
              strokeDasharray={`${s.trazo} ${circunferencia - s.trazo}`}
              strokeDashoffset={s.desfase}
              // -90°: sin esto el primer segmento arranca a las 3 en punto
              // y la lectura no coincide con el orden de la leyenda.
              transform="rotate(-90 70 70)"
            />
            );
          })}
          <text x="70" y="66" className="dona-total">{fmt(total)}</text>
          {/* Lo que se cuenta, no "proyectos" siempre. En la dona de
              usuarios por rol decía "5 proyectos" habiendo cinco USUARIOS —
              el número correcto con la palabra equivocada, que es peor que no
              poner nada. */}
          <text x="70" y="82" className="dona-rotulo">
            {total === 1 ? unidad : unidadPlural}
          </text>
        </svg>
        <ul className="leyenda">
          {/* `claveEtiqueta` y `colorDe`, NO `d.estado` ni `colorEstado`.
              Estaban puestos en duro, y en cualquier dona que no sea de
              estados —usuarios por rol— eso da `undefined`: la leyenda salía
              con el texto VACÍO y los tres puntos del mismo gris, que es el
              color con el que `colorEstado` responde a lo que no reconoce.
              El arco sí se pintaba bien, porque ese sí usaba `colorDe`. */}
          {datos.map((d, i) => {
            const etiqueta = d[claveEtiqueta];
            const tono = colorDe(etiqueta, i);
            const abrir = (ev) => mostrar(ev, {
              valor: `${fmt(d.cantidad)} ${d.cantidad === 1 ? unidad : unidadPlural}`,
              serie: etiqueta,
              detalle: `${fmt((d.cantidad / total) * 100, 0)}% del total`,
              color: tono,
            });
            return (
            <li
              key={etiqueta}
              tabIndex={0}
              onPointerDown={abrir}
              onPointerEnter={abrir}
              onPointerMove={abrir}
              onPointerLeave={ocultar}
              onFocus={abrir}
              onBlur={ocultar}
            >
              <span className="punto" style={{ background: tono }} />
              <span className="leyenda-texto">{etiqueta}</span>
              <span className="leyenda-valor">
                {fmt(d.cantidad)} ({fmt((d.cantidad / total) * 100, 0)}%)
              </span>
            </li>
            );
          })}
        </ul>
        <Tooltip lectura={lectura} />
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
  const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
  // Qué mes está señalado. Aparte del tooltip porque el SVG también lo usa,
  // para dibujar la línea guía y engordar los puntos de ese mes.
  const [mesSenalado, setMesSenalado] = useState(null);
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

  // ── La lectura busca el MES, no el punto ──────────────────────────────────
  //
  // En una gráfica de líneas nadie apunta a un punto de 2.5px: apunta a una
  // posición del eje. Se toma la X del puntero, se traduce a la escala interna
  // del SVG y se redondea al mes más cercano. Así basta con estar CERCA, que es
  // lo que se puede pedir con un dedo, y además funciona igual cuando las dos
  // series están pegadas al cero y sus puntos se superponen.
  const alApuntar = (ev) => {
    const svg = ev.currentTarget.ownerSVGElement || ev.currentTarget;
    const caja = svg.getBoundingClientRect();
    if (!caja.width) return;
    // De píxeles de pantalla a unidades del viewBox.
    const xInterno = ((ev.clientX - caja.left) / caja.width) * W;
    const i = puntos > 1
      ? Math.round(((xInterno - MARGEN.i) / anchoUtil) * (puntos - 1))
      : 0;
    const idx = Math.max(0, Math.min(puntos - 1, i));
    setMesSenalado(idx);
    mostrar(ev, {
      serie: activas[0].datos[idx]?.mes ?? '',
      filas: activas.map((s, n) => ({
        serie: s.nombre,
        valor: fmt(s.datos[idx]?.cantidad || 0),
        color: colorSerie(n, dark),
      })),
    });
  };
  const alSalir = () => { setMesSenalado(null); ocultar(); };

  return (
    <section className="grafica" ref={cajaRef}>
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
        {/* Línea guía del mes señalado, POR DEBAJO de los datos para que no
            los tape. Es lo que ancla la lectura al eje. */}
        {mesSenalado !== null && (
          <line className="guia" x1={x(mesSenalado)} x2={x(mesSenalado)}
                y1={MARGEN.s} y2={H - MARGEN.inf} />
        )}
        {/* Punto engordado en el mes señalado: confirma DÓNDE se está leyendo,
            que es lo que evita dudar de si el número corresponde a ese mes o al
            de al lado. */}
        {mesSenalado !== null && activas.map((s, idx) => (
          <circle key={`sel-${s.nombre}`} cx={x(mesSenalado)} cy={y(s.datos[mesSenalado]?.cantidad || 0)}
                  r="4" className="punto-dato" fill={colorSerie(idx, dark)} />
        ))}
        {/* Zona sensible: un rectángulo invisible sobre TODA el área de trazado.
            Sin él habría que acertar en una línea de 2px o en un punto de 2.5,
            que con el dedo no se acierta nunca. */}
        <rect x={MARGEN.i} y={MARGEN.s} width={anchoUtil} height={altoUtil}
              fill="transparent"
              onPointerDown={alApuntar}
              onPointerMove={alApuntar}
              onPointerLeave={alSalir} />
        {activas[0].datos.map((p, i) => (
          // Una etiqueta de cada dos: con doce meses en el ancho de un
          // teléfono, todas se solapan y no se lee ninguna.
          //
          // Se cuenta desde el FINAL, no desde el principio. Con doce puntos
          // y `i % 2`, las etiquetas caían en 0,2,4…10 y el mes MÁS RECIENTE
          // —el único que casi siempre se busca— se quedaba sin rótulo.
          (puntos - 1 - i) % 2 === 0 ? (
            <text key={p.mes} x={x(i)} y={H - 6} className="eje-texto" textAnchor="middle">
              {p.mes.slice(5)}
            </text>
          ) : null
        ))}
      </svg>
      <Tooltip lectura={lectura} />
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
// Marcas de eje en números REDONDOS (0, 5, 10…), no en el máximo exacto de los
// datos. Un eje rotulado "0 · 10.4" obliga a interpolar de cabeza; rotulado
// "0 · 5 · 10" se lee de un vistazo. Se elige el paso 1/2/5 ×10^n que deje
// entre tres y cinco marcas, que es el reparto que no amontona.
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

export function Dispersion({ puntos, regresion, titulo, ejeX, ejeY, total, agregado }) {
  const { dark } = useTheme();
  const { lectura, cajaRef, mostrar, ocultar } = useTooltip();
  if (!puntos?.length) {
    return (
      <section className="grafica">
        <h3>{titulo}</h3>
        <Vacio mensaje="Hacen falta proyectos dimensionados para ver esta relación" />
      </section>
    );
  }

  const W = 320;
  const H = 200;
  // Márgenes mayores que antes: ahora los ejes llevan NÚMEROS, y sin sitio se
  // recortaban contra el borde del SVG. Se reportó como "no se ven los
  // valores": los ejes estaban rotulados con su magnitud ("kWp", "Superficie
  // (ha)") pero sin una sola cifra, así que un punto podía estar en 2 o en 200.
  const M = { i: 46, d: 14, s: 12, inf: 40 };
  const escX = escalaBonita(Math.max(...puntos.map((p) => p.x), 0));
  const escY = escalaBonita(Math.max(...puntos.map((p) => p.y), 0));
  const maxX = escX.tope;
  const maxY = escY.tope;
  const px = (v) => M.i + (v / maxX) * (W - M.i - M.d);
  const py = (v) => H - M.inf - (v / maxY) * (H - M.s - M.inf);

  const color = colorSerie(0, dark);
  const debil = regresion && regresion.r2 < 0.3;

  return (
    <section className="grafica">
      <h3>{titulo}</h3>
      <div className="dispersion-caja" ref={cajaRef}>
      <svg viewBox={`0 0 ${W} ${H}`} className="dispersion" role="img"
           aria-label={agregado
             ? `${titulo}. ${total} proyectos, agrupados en ${puntos.length} celdas.`
             : `${titulo}. ${total ?? puntos.length} proyectos.`}>
        {/* Rejilla ANTES que los datos, y de un solo paso respecto de la
            superficie: tiene que poder ignorarse. Horizontal nada más — con
            las dos direcciones la caja se convierte en papel milimetrado y
            compite con los puntos. */}
        {escY.marcas.map((v) => (
          <line key={`gy-${v}`} className="rejilla"
                x1={M.i} x2={W - M.d} y1={py(v)} y2={py(v)} />
        ))}
        {escY.marcas.map((v) => (
          <text key={`ty-${v}`} className="eje-marca" x={M.i - 6} y={py(v) + 3} textAnchor="end">
            {fmt(v, v < 10 && v % 1 !== 0 ? 1 : 0)}
          </text>
        ))}
        {escX.marcas.map((v) => (
          <text key={`tx-${v}`} className="eje-marca" x={px(v)} y={H - M.inf + 14} textAnchor="middle">
            {fmt(v, v < 10 && v % 1 !== 0 ? 1 : 0)}
          </text>
        ))}
        <line x1={M.i} x2={W - M.d} y1={H - M.inf} y2={H - M.inf} className="eje" />
        <line x1={M.i} x2={M.i} y1={M.s} y2={H - M.inf} className="eje" />
        {regresion && (() => {
          // ── La recta se RECORTA al área, no se sale de ella ────────────
          //
          // Se dibujaba siempre de x=0 a x=maxX, y cuando en ese extremo la
          // recta pasa del tope del eje Y, `py()` devuelve un valor negativo
          // y la línea sale disparada por encima del recuadro, cruzando el
          // título y lo que haya al lado. Se veía en "Superficie contra
          // potencia propuesta".
          //
          // Se corta donde la recta cruza el borde, no se aplasta: recortar
          // conserva la PENDIENTE, que es lo que la gráfica está diciendo.
          // Aplastarla al tope la dejaría mintiendo.
          const { pendiente: m, interseccion: b } = regresion;
          const y = (x) => m * x + b;

          // El tramo de X en el que la recta cae DENTRO del eje Y, cortado
          // además por el ancho del propio eje X. Se resuelve como un
          // intervalo y no corte a corte: emparejar cada cruce con el borde
          // que le toca a mano es justo donde se cuela el error.
          let x0 = 0;
          let x1 = maxX;
          if (m === 0) {
            // Horizontal: o se ve entera o no se ve.
            if (b < 0 || b > maxY) return null;
          } else {
            const xa = (0 - b) / m;        // donde cruza el suelo
            const xb = (maxY - b) / m;     // donde cruza el techo
            x0 = Math.max(0, Math.min(xa, xb));
            x1 = Math.min(maxX, Math.max(xa, xb));
          }

          // Fuera de rango de punta a punta: no hay recta que enseñar.
          if (x1 <= x0) return null;
          return (
            <line
              x1={px(x0)} y1={py(y(x0))}
              x2={px(x1)} y2={py(y(x1))}
              className={debil ? 'recta recta-debil' : 'recta'}
              stroke={color}
            />
          );
        })()}
        {puntos.map((p) => {
          // La lectura ES una relación: tanta superficie da tanta potencia.
          // Con la flecha se lee de corrido y en el orden de los ejes; con el
          // valor arriba y "sobre 10.41 ha" debajo había que recomponerla de
          // cabeza. La flecha no es adorno: es el único carácter aquí que
          // significa algo por sí mismo.
          const abrir = (ev) => mostrar(ev, {
            valor: `${fmt(p.x, 2)} ha → ${fmt(p.y, 2)} kWp`,
            serie: p.nombre || `Proyecto ${p.id}`,
            color,
          });
          return (
            <g key={p.id}
               onPointerDown={abrir}
              onPointerEnter={abrir} onPointerMove={abrir} onPointerLeave={ocultar}>
              {/* Blanco INVISIBLE y grande alrededor del punto. Un punto de 4px
                  es un alfiler que nadie acierta con el dedo; este círculo
                  transparente le da el área cómoda sin engordar la marca. */}
              <circle cx={px(p.x)} cy={py(p.y)} r="14" fill="transparent" />
              {/* Anillo del color de la superficie: es lo que mantiene legible
                  un punto donde se cruza con la recta o con otro punto, sin
                  dibujarle un borde de tinta que no es dato. */}
              <circle cx={px(p.x)} cy={py(p.y)} r="4.5" className="punto-dato" fill={color} />
            </g>
          );
        })}
        <text x={W / 2} y={H - 6} className="eje-texto" textAnchor="middle">{ejeX}</text>
        <text x={12} y={(M.s + H - M.inf) / 2} className="eje-texto" textAnchor="middle"
              transform={`rotate(-90 12 ${(M.s + H - M.inf) / 2})`}>{ejeY}</text>
      </svg>
      <Tooltip lectura={lectura} />
      </div>
      {regresion ? (
        <p className={`nota-regresion${debil ? ' nota-debil' : ''}`}>
          {fmt(regresion.pendiente, 2)} kWp por hectárea, con r² de{' '}
          {fmt(regresion.r2, 2)} sobre {regresion.n} proyectos
          {debil && '. La recta explica poco de la dispersión, así que no sirve para estimar'}
        </p>
      ) : (
        <p className="nota-regresion nota-debil">
          Hacen falta al menos 3 proyectos para trazar una tendencia
        </p>
      )}
    </section>
  );
}
