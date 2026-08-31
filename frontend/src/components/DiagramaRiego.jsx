/**
 * Aspersión y goteo, sobre el MISMO pedazo de tierra.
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
 * ── Una escena, no dos tarjetas ─────────────────────────────────────────────
 *
 * La primera versión eran dos cuadrados lado a lado, cada uno con su borde,
 * su radio y su superficie. Se rechazó, y con razón: en una pantalla plana
 * —el mapa sin marco, las listas nativas de Ionic— dos cajas con marco propio
 * se leen como un componente prestado de otra parte de la aplicación. Y
 * cuadradas ocupaban un alto enorme para lo poco que decían.
 *
 * Ahora es UNA franja panorámica, del mismo talle que `DiagramaSistema.jsx`:
 * una sola parcela partida por la mitad, regada de un modo a la izquierda y
 * del otro a la derecha. Que sea la MISMA tierra es lo que hace la
 * comparación — con dos dibujos separados hay que fiarse de que estén a la
 * misma escala; aquí no hay nada de qué fiarse, se ve.
 *
 * ── Lo que el dibujo tiene que dejar claro ──────────────────────────────────
 *
 * · **Aspersión moja TODO.** Círculos que se encinan a propósito: si no se
 *   encimaran quedarían esquinas secas. Por eso el marco no es el alcance del
 *   aspersor, es menos.
 * · **Goteo moja FRANJAS.** Entre cinta y cinta el suelo se queda seco, y eso
 *   no es un defecto: es lo que abarata el sistema, porque hay que mover menos
 *   agua. Se dibuja el seco, no sólo el mojado.
 *
 * ── Decisiones de dibujo ────────────────────────────────────────────────────
 *
 * Se sigue el patrón de `DiagramaSistema.jsx`, que ya está probado:
 *
 * · **El ancho lo manda la caja y el alto lo fija el CSS.** El `viewBox` se
 *   recalcula con el ancho real (ver `useAnchoEscena`), así que la escena
 *   llena la pantalla sin bandas ni deformación, y las frases de abajo no se
 *   van fuera de la vista al ensanchar.
 * · **En el dibujo sólo quedan los números.** El texto de un SVG no se
 *   reajusta si no cabe ni sigue la escala de tipografía del sistema; las
 *   frases van en HTML debajo, atadas por el número.
 * · **Los colores salen de tokens**, nunca escritos a mano (§1 del sistema de
 *   diseño), así que funciona en claro, oscuro y alto contraste sin tocarlo.
 */
import { useEffect, useRef, useState } from 'react';

import './DiagramaRiego.css';

// El alto de la escena, en unidades del SVG. El ancho NO se fija: lo pone la
// caja (ver `useAnchoEscena`), que es lo que la hace panorámica de verdad en
// vez de una lámina de proporción fija con aire a los lados.
const ALTO = 132;
const MARGEN = 12;
const SUELO_ARRIBA = MARGEN + 8;
const SUELO_ABAJO = ALTO - MARGEN - 8;
const RADIO_NUMERO = 11;

/** Mismo mecanismo que `DiagramaSistema.jsx`: el ancho del `viewBox` sale de
 *  la proporción real de la caja, para que el dibujo la llene sin estirarse. */
const useAnchoEscena = (ref, alto, porDefecto) => {
    const [ancho, setAncho] = useState(porDefecto);

    useEffect(() => {
        if (!ref.current) return undefined;
        const el = ref.current;
        const medir = () => {
            const { width, height } = el.getBoundingClientRect();
            if (height <= 0) return;
            // Suelo de seguridad: por debajo de la escena base los emisores se
            // apretarían hasta solaparse. Una caja de 0 px durante una
            // transición sí ocurre.
            setAncho(Math.max(porDefecto, Math.round(alto * (width / height))));
        };
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref, alto, porDefecto]);

    return ancho;
};

const PARTES = [
    {
        n: 1,
        clave: 'aspersion',
        titulo: 'Aspersión',
        frase: 'Moja toda la tierra. Los chorros se encinan a propósito; '
             + 'si no, quedarían esquinas secas. Gasta más agua, y por eso '
             + 'pide una bomba más grande.',
    },
    {
        n: 2,
        clave: 'goteo',
        titulo: 'Goteo',
        frase: 'Moja una franja a lo largo de cada manguera, y en medio la '
             + 'tierra queda seca. Eso no es un defecto: regar menos tierra '
             + 'es lo que abarata el sistema entero.',
    },
];

const DiagramaRiego = ({ metodo = null }) => {
    const svgRef = useRef(null);
    const ancho = useAnchoEscena(svgRef, ALTO, 420);

    const mitad = ancho / 2;
    const alto = SUELO_ABAJO - SUELO_ARRIBA;

    // ── Aspersión, en la mitad izquierda ────────────────────────────────
    //
    // El radio es mayor que medio paso a propósito: así los círculos se
    // encinan y no quedan esquinas secas, que es justo la razón de que el
    // marco de un aspersor sea MENOR que su alcance.
    const aspPaso = alto / 2;
    const aspRadio = aspPaso * 0.74;
    const aspColumnas = Math.max(2, Math.round((mitad - MARGEN) / aspPaso));
    const aspCentros = [];
    for (let f = 0; f < 2; f += 1) {
        for (let c = 0; c < aspColumnas; c += 1) {
            aspCentros.push([
                MARGEN + ((c + 0.5) * (mitad - MARGEN)) / aspColumnas,
                SUELO_ARRIBA + aspPaso * (f + 0.5),
            ]);
        }
    }

    // ── Goteo, en la mitad derecha ──────────────────────────────────────
    //
    // La franja mojada es menos de la mitad del hueco entre cintas: el seco
    // que queda en medio es el dato, no un descuido del dibujo.
    const gotN = 5;
    const gotPaso = alto / gotN;
    const gotFranja = gotPaso * 0.4;
    const gotLineas = Array.from({ length: gotN }, (_, i) =>
        SUELO_ARRIBA + gotPaso * (i + 0.5));
    const gotEmisores = [0.14, 0.32, 0.5, 0.68, 0.86];

    const clase = (clave) => `dr-zona${metodo === clave ? ' dr-zona--activa' : ''}`;

    return (
        <figure className="dr">
            <svg
                ref={svgRef}
                className="dr-svg"
                viewBox={`0 0 ${ancho} ${ALTO}`}
                role="img"
                aria-label="Aspersión y goteo sobre la misma parcela"
                aria-describedby="dr-desc"
                preserveAspectRatio="xMidYMid meet"
            >
                <desc id="dr-desc">
                    Una misma parcela partida por la mitad. En la izquierda,
                    aspersores repartidos en cuadro: cada uno moja un círculo y
                    los círculos se encinan, así que se moja toda la tierra. En
                    la derecha, mangueras tendidas a lo largo: cada una moja una
                    franja angosta y entre franja y franja la tierra queda seca.
                </desc>

                {/* La tierra, de un lado al otro. Es UNA sola: que la parcela
                    sea la misma es lo que hace que los dos lados se puedan
                    comparar sin fiarse de nada. */}
                <rect
                    className="dr-tierra"
                    x={MARGEN} y={SUELO_ARRIBA}
                    width={ancho - MARGEN * 2} height={alto}
                />

                {/* Realce de la mitad que corresponde al método de la parcela.
                    Va DEBAJO del agua para no teñirla. */}
                {metodo && (
                    <rect
                        className="dr-realce"
                        x={metodo === 'goteo' ? mitad : MARGEN}
                        y={SUELO_ARRIBA}
                        width={mitad - MARGEN} height={alto}
                    />
                )}

                <g className={clase('aspersion')}>
                    {aspCentros.map(([cx, cy]) => (
                        <circle key={`a-${cx}-${cy}`} className="dr-mojado-asp"
                                cx={cx} cy={cy} r={aspRadio} />
                    ))}
                    {aspCentros.map(([cx, cy]) => (
                        <circle key={`e-${cx}-${cy}`} className="dr-emisor"
                                cx={cx} cy={cy} r="2.6" />
                    ))}
                </g>

                <g className={clase('goteo')}>
                    {gotLineas.map((y) => (
                        <rect key={`f-${y}`} className="dr-mojado-goteo"
                              x={mitad} y={y - gotFranja / 2}
                              width={ancho - MARGEN - mitad} height={gotFranja}
                              rx={gotFranja / 2} />
                    ))}
                    {gotLineas.map((y) => (
                        <line key={`c-${y}`} className="dr-cinta"
                              x1={mitad} y1={y} x2={ancho - MARGEN} y2={y} />
                    ))}
                    {gotLineas.map((y) => gotEmisores.map((t) => (
                        <circle key={`g-${y}-${t}`} className="dr-emisor"
                                cx={mitad + (ancho - MARGEN - mitad) * t}
                                cy={y} r="1.7" />
                    )))}
                </g>

                {/* La linde entre las dos mitades. Encima del agua: si fuera
                    debajo, los círculos de la aspersión la taparían justo
                    donde hay que ver dónde acaba un método y empieza el otro. */}
                <line className="dr-linde" x1={mitad} y1={SUELO_ARRIBA}
                      x2={mitad} y2={SUELO_ABAJO} />

                {/* Los números, atando cada mitad con su frase de abajo. Van
                    encima de todo para que ningún trazo los cruce. */}
                <g className="dr-numero">
                    <circle cx={MARGEN + 16} cy={SUELO_ARRIBA + 16} r={RADIO_NUMERO} />
                    <text x={MARGEN + 16} y={SUELO_ARRIBA + 21}>1</text>
                </g>
                <g className="dr-numero">
                    <circle cx={mitad + 16} cy={SUELO_ARRIBA + 16} r={RADIO_NUMERO} />
                    <text x={mitad + 16} y={SUELO_ARRIBA + 21}>2</text>
                </g>
            </svg>

            {/* Las frases. `aria-hidden`: el `<desc>` del SVG ya cuenta lo
                mismo seguido, y un lector de pantalla lo diría dos veces. */}
            <figcaption className="dr-pies" aria-hidden="true">
                {PARTES.map(({ n, clave, titulo, frase }) => (
                    <p
                        key={clave}
                        className={`dr-pie${metodo === clave ? ' dr-pie--activo' : ''}`}
                    >
                        <span className="dr-n">{n}</span>
                        <span>
                            <b>{titulo}.</b> {frase}
                        </span>
                    </p>
                ))}
            </figcaption>
        </figure>
    );
};

export default DiagramaRiego;
