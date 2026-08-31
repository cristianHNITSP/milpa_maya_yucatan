/**
 * Aspersión y goteo, uno al lado del otro.
 *
 * ── Por qué hace falta ──────────────────────────────────────────────────────
 *
 * El sistema pregunta con qué se riega cada cultivo, y de esa respuesta salen
 * cosas grandes: cuánta agua hay que mover, qué bomba cumple, cuánto cuesta el
 * sistema. Pero la pregunta se hacía con dos palabras —"goteo" y "aspersión"—
 * que sólo significan algo para quien ya las conoce.
 *
 * La diferencia se ve en un dibujo y no se explica bien con texto, porque es
 * geométrica: uno moja el cuadro entero y el otro moja franjas con seco en
 * medio. De ahí sale todo lo demás.
 *
 * ── Lo que el dibujo tiene que dejar claro ──────────────────────────────────
 *
 * · **Aspersión moja TODO.** Círculos que se encinan a propósito: si no se
 *   encimaran quedarían esquinas secas. Por eso el marco no es el alcance del
 *   aspersor, es menos.
 * · **Goteo moja FRANJAS.** Entre cinta y cinta el suelo se queda seco, y eso
 *   no es un defecto: es lo que abarata el sistema, porque hay que mover menos
 *   agua. Se dibuja el seco, no sólo el mojado.
 * · **La escala es la misma en los dos.** Los dos cuadros representan el mismo
 *   pedazo de tierra. Sin eso, comparar dos dibujos de tamaños distintos no
 *   dice nada.
 *
 * ── Decisiones de dibujo ────────────────────────────────────────────────────
 *
 * Se sigue el patrón de `DiagramaSistema.jsx`, que ya está probado:
 *
 * · Las etiquetas van en HTML, no en `<text>` del SVG: el texto de un SVG no
 *   se reajusta si no cabe ni sigue la escala de tipografía del sistema, y un
 *   lector de pantalla lo lee peor.
 * · Los colores salen de tokens, nunca escritos a mano (§1 del sistema de
 *   diseño), así que el dibujo funciona en claro y en oscuro sin tocarlo.
 * · `role="img"` con un `<desc>` que cuenta lo mismo seguido, para quien no ve
 *   el dibujo.
 */
import { IonNote } from '@ionic/react';

import './DiagramaRiego.css';

// El cuadro de tierra, en unidades del SVG. Los dos dibujos usan EXACTAMENTE
// el mismo, que es lo que hace que se puedan comparar.
const LADO = 118;
const MARGEN = 11;

// Aspersión: cuatro emisores en cuadro. El radio es mayor que la mitad del
// paso a propósito — así los círculos se encinan y no quedan esquinas secas,
// que es justo la razón de que el marco sea menor que el alcance.
const ASP_PASO = LADO / 2;
const ASP_RADIO = ASP_PASO * 0.72;
const ASP_CENTROS = [0, 1].flatMap((f) =>
    [0, 1].map((c) => [
        MARGEN + ASP_PASO * (c + 0.5),
        MARGEN + ASP_PASO * (f + 0.5),
    ]));

// Goteo: cinco cintas horizontales. El ancho de la franja mojada es menos de
// la mitad del hueco entre cintas, y eso es lo que hay que ver.
const GOTEO_N = 5;
const GOTEO_PASO = LADO / GOTEO_N;
const GOTEO_FRANJA = GOTEO_PASO * 0.42;
const GOTEO_LINEAS = Array.from({ length: GOTEO_N }, (_, i) =>
    MARGEN + GOTEO_PASO * (i + 0.5));

// Dónde caen los goteros sobre cada cinta.
const GOTEO_EMISORES = [0.16, 0.38, 0.6, 0.82];

const Cuadro = ({ children }) => (
    <>
        <rect
            className="dr-tierra"
            x={MARGEN} y={MARGEN} width={LADO} height={LADO} rx="3"
        />
        {children}
        {/* El borde se pinta ENCIMA de lo mojado: si fuera debajo, los
            círculos de la aspersión lo taparían y el cuadro perdería su
            forma justo donde hay que comparar. */}
        <rect
            className="dr-linde"
            x={MARGEN} y={MARGEN} width={LADO} height={LADO} rx="3"
        />
    </>
);

const Aspersion = () => (
    <svg
        className="dr-svg"
        viewBox={`0 0 ${LADO + MARGEN * 2} ${LADO + MARGEN * 2}`}
        role="img"
        aria-label="Riego por aspersión"
        aria-describedby="dr-asp-desc"
        preserveAspectRatio="xMidYMid meet"
    >
        <desc id="dr-asp-desc">
            Cuatro aspersores repartidos en cuadro. Cada uno moja un círculo, y
            los círculos se encinan entre sí, así que se moja toda la tierra sin
            dejar esquinas secas.
        </desc>
        <Cuadro>
            {ASP_CENTROS.map(([cx, cy]) => (
                <circle key={`${cx}-${cy}`} className="dr-mojado-asp"
                        cx={cx} cy={cy} r={ASP_RADIO} />
            ))}
            {ASP_CENTROS.map(([cx, cy]) => (
                <g key={`e-${cx}-${cy}`}>
                    {/* El chorro: dos arcos cortos que salen del emisor. Dicen
                        que el agua va por el aire, que es la diferencia física
                        con el goteo. */}
                    <path className="dr-chorro"
                          d={`M${cx} ${cy} q ${ASP_RADIO * 0.5} ${-ASP_RADIO * 0.42} ${ASP_RADIO * 0.86} ${-ASP_RADIO * 0.1}`} />
                    <path className="dr-chorro"
                          d={`M${cx} ${cy} q ${-ASP_RADIO * 0.5} ${-ASP_RADIO * 0.42} ${-ASP_RADIO * 0.86} ${-ASP_RADIO * 0.1}`} />
                    <circle className="dr-emisor" cx={cx} cy={cy} r="3" />
                </g>
            ))}
        </Cuadro>
    </svg>
);

const Goteo = () => (
    <svg
        className="dr-svg"
        viewBox={`0 0 ${LADO + MARGEN * 2} ${LADO + MARGEN * 2}`}
        role="img"
        aria-label="Riego por goteo"
        aria-describedby="dr-got-desc"
        preserveAspectRatio="xMidYMid meet"
    >
        <desc id="dr-got-desc">
            Cinco mangueras tendidas a lo largo. Cada una moja una franja
            angosta a sus lados, y entre franja y franja la tierra se queda
            seca.
        </desc>
        <Cuadro>
            {GOTEO_LINEAS.map((y) => (
                <rect key={`f-${y}`} className="dr-mojado-goteo"
                      x={MARGEN} y={y - GOTEO_FRANJA / 2}
                      width={LADO} height={GOTEO_FRANJA} rx={GOTEO_FRANJA / 2} />
            ))}
            {GOTEO_LINEAS.map((y) => (
                <g key={`c-${y}`}>
                    <line className="dr-cinta"
                          x1={MARGEN} y1={y} x2={MARGEN + LADO} y2={y} />
                    {GOTEO_EMISORES.map((t) => (
                        <circle key={`${y}-${t}`} className="dr-emisor"
                                cx={MARGEN + LADO * t} cy={y} r="1.9" />
                    ))}
                </g>
            ))}
        </Cuadro>
    </svg>
);

/**
 * @param {'goteo'|'aspersion'|null} metodo  Cuál resaltar. Con `null` o con un
 *   valor desconocido se enseñan los dos por igual, que es lo correcto cuando
 *   la parcela lleva los dos métodos o todavía no se ha decidido.
 */
const DiagramaRiego = ({ metodo = null }) => {
    // Se enseñan SIEMPRE los dos, incluso cuando ya hay método elegido. El
    // dibujo no está para confirmar la elección sino para que se entienda, y
    // eso sólo pasa comparando: un cuadro mojado entero no dice nada hasta
    // que se ve al lado de uno con franjas secas.
    const marca = (clave) => (metodo === clave ? ' dr-panel--activo' : '');

    return (
        <div className="dr">
            {/* El orden de los paneles es deliberado: primero aspersión, luego goteo. 
            <figure className={`dr-panel${marca('aspersion')}`}>
                <Aspersion />
                <figcaption className="dr-pie">
                    <h4>Aspersión</h4>
                    <IonNote>
                        Moja toda la tierra. Los chorros se encinan a propósito;
                        si no, quedarían esquinas secas. Gasta más agua, y por
                        eso pide una bomba más grande.
                    </IonNote>
                </figcaption>
            </figure>

            <figure className={`dr-panel${marca('goteo')}`}>
                <Goteo />
                <figcaption className="dr-pie">
                    <h4>Goteo</h4>
                    <IonNote>
                        Moja una franja a lo largo de cada manguera, y en medio
                        la tierra queda seca. Eso no es un defecto: regar menos
                        tierra es lo que abarata el sistema entero.
                    </IonNote>
                </figcaption>
            </figure>
            */}
        </div>
    );
};

export default DiagramaRiego;
