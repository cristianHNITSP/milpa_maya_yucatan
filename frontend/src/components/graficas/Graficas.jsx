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
import { Hueso } from '../LoadingSkeletons';
import { useTheme } from '../../context/ThemeContext';
import { colorEstado, PALETA_CLARA, PALETA_OSCURA } from './paleta';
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
 * Esqueleto CON LA FORMA de la dona que va a llegar (Usuarios por rol): el
 * anillo y tres renglones de leyenda. Un esqueleto de lista donde después
 * aparece una dona cambia de forma al cargar y la página da un salto.
 * Huesos del kit (LoadingSkeletons), no ion-skeleton-text.
 */
export function EsqueletoGrafica({ titulo }) {
  return (
    <section className="grafica grafica--esqueleto" aria-busy="true">
      <h3>{titulo}</h3>
      <div className="dona-fila">
        <svg viewBox="0 0 140 140" className="dona" aria-hidden="true">
          <circle cx="70" cy="70" r="54" className="esq-anillo" />
        </svg>
        <ul className="leyenda">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i}>
              <Hueso ancho={10} alto={10} radio={3} />
              <Hueso ancho={`${55 - i * 8}%`} alto={12} />
            </li>
          ))}
        </ul>
      </div>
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
