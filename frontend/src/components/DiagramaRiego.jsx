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
 * · **Aspersión moja TODO.** Círculos que se enciman a propósito: si no se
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
 *
 * ── Cuando la parcela ya tiene UN solo método ───────────────────────────────
 *
 * La comparación de arriba tiene sentido mientras se está ELIGIENDO —o si de
 * verdad hay reparto mixto, un cultivo por aspersión y otro por goteo—. Pero
 * si toda la parcela ya riega igual, partir la escena a la mitad y dejar la
 * otra mitad en gris apagado es mostrar la mitad del dibujo por algo que no
 * existe en esa parcela: no hay ningún goteo que comparar si todo es
 * aspersión.
 *
 * Con `metodo` en `'aspersion'` o `'goteo'` (no `null`), la escena entera se
 * dibuja con ESE método —mismo trazado, misma matemática, solo que el rango
 * horizontal es la parcela completa en vez de una mitad—, sin la línea
 * divisoria ni el realce (no hay nada que distinguir de nada). El pie baja a
 * una sola entrada. `metodo=null` sigue siendo la comparación de dos mitades:
 * la usa el paso de elegir método (antes de decidir, `NuevaParcelaModal.jsx`)
 * y la parcela con reparto de verdad mixto (`MecateDetalleModal.jsx`, cuando
 * `metodosEnUso.size > 1` — ahí SÍ hay dos cosas que comparar).
 */
import { useLayoutEffect, useRef, useState } from 'react';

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
 *  la proporción real de la caja, para que el dibujo la llene sin estirarse.
 *
 * `useLayoutEffect` y NO `useEffect`: con `useEffect` el PRIMER pintado salía
 * con `porDefecto` (420) porque el efecto que mide la caja de verdad corre
 * DESPUÉS de que el navegador ya pintó ese primer fotograma. Un instante
 * después el efecto por fin corría, `setAncho` cambiaba el `viewBox` al
 * ancho real —734, 550, lo que fuera la caja— y como TODA la geometría del
 * dibujo (radios, columnas, separación de cintas) se calcula a partir de
 * `ancho`, la escena entera se recalculaba de golpe: mismo ancho de caja en
 * pantalla, pero de repente representando un número de unidades SVG
 * distinto, así que los círculos y cintas se veían saltar de tamaño y
 * posición — "empieza chido y luego de la nada se expande en el horizontal,
 * casi teletransportándose". `useLayoutEffect` mide la caja ANTES de que el
 * navegador pinte, así que en el caso normal (la caja ya tiene su tamaño
 * final por CSS/flex desde el montaje) el primer pintado ya sale con el
 * ancho correcto y no hay nada que corregir después.
 *
 * ── Y por qué eso NO basta dentro de `MecateDetalleModal` ────────────────
 *
 * Ese modal usa `keepContentsMounted`: el diagrama no se desmonta entre una
 * apertura y la siguiente, sigue vivo (y su contenedor mide 0×0) mientras el
 * modal está CERRADO. `useLayoutEffect` solo corre al MONTAR o cuando
 * cambian sus dependencias — abrir el modal no es ninguna de las dos cosas,
 * es solo un cambio de visibilidad. Así que la medida síncrona de arriba se
 * hizo una vez, con la caja en 0, `medir()` la descartó (`height <= 0`) y
 * `ancho` se quedó en `porDefecto`. Recién cuando el `ResizeObserver` —que
 * es asíncrono por naturaleza, no hay forma de que corra sincronizado con un
 * pintado— nota que la caja pasó de 0 a su tamaño real, se dispara
 * `setAncho` con el valor correcto: un fotograma (o más) DESPUÉS de que el
 * modal ya pintó la versión con `porDefecto`. Mismo salto, ahora en CADA
 * apertura y no solo en el primer montaje.
 *
 * La solución no puede ser "medir antes" —no hay forma síncrona de saberlo
 * mientras la caja mide 0—, así que es no ENSEÑAR nada hasta tener una
 * medida de verdad: `ancho` empieza en `null` ("todavía no se sabe") en vez
 * de en `porDefecto`, y quien use el hook debe tratar `null` como "no
 * dibujar todavía, pero sí reservar el hueco" — ver `DiagramaRiego` más
 * abajo. Así nunca hay un fotograma con la escena calculada al ancho que
 * NO es, que es lo único que de verdad evita el salto.
 */
const useAnchoEscena = (ref, alto, porDefecto) => {
    const [ancho, setAncho] = useState(null);

    useLayoutEffect(() => {
        if (!ref.current) return undefined;
        const el = ref.current;
        const medir = () => {
            const { width, height } = el.getBoundingClientRect();
            // Caja sin tamaño real todavía (el modal sigue cerrado, una
            // transición a medias): no hay nada honesto que medir, se deja
            // `ancho` como estaba en vez de inventar un valor con un 0.
            if (height <= 0 || width <= 0) return;
            // Suelo de seguridad: por debajo de la escena base los emisores se
            // apretarían hasta solaparse.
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
        frase: 'Moja toda la tierra. Los chorros se enciman a propósito; '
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

/** Los centros de una rejilla de aspersores dentro de [xDesde, xHasta].
 *
 * Parametrizado por rango horizontal y no por "la mitad izquierda" a
 * propósito: es el mismo cálculo tanto si el aspersor ocupa medio dibujo
 * (reparto mixto o sin decidir) como si ocupa el dibujo entero (parcela con
 * un solo método) — la única diferencia es cuánto ancho hay para repartir.
 *
 * El radio es mayor que medio paso: así los círculos se enciman y no quedan
 * esquinas secas, que es justo la razón de que el marco de un aspersor sea
 * MENOR que su alcance.
 */
function rejillaAspersion(xDesde, xHasta, alto) {
    const aspPaso = alto / 2;
    const aspRadio = aspPaso * 0.74;
    const anchoDisponible = xHasta - xDesde;
    const columnas = Math.max(2, Math.round(anchoDisponible / aspPaso));
    const centros = [];
    for (let f = 0; f < 2; f += 1) {
        for (let c = 0; c < columnas; c += 1) {
            centros.push([
                xDesde + ((c + 0.5) * anchoDisponible) / columnas,
                SUELO_ARRIBA + aspPaso * (f + 0.5),
            ]);
        }
    }
    return { centros, radio: aspRadio };
}

/** Las cinco cintas de goteo dentro de [xDesde, xHasta].
 *
 * La franja mojada es menos de la mitad del hueco entre cintas: el seco que
 * queda en medio es el dato, no un descuido del dibujo. Igual que la
 * aspersión, se parametriza por rango horizontal para servir tanto a la
 * mitad del dibujo como al dibujo entero.
 */
function cintasGoteo(xDesde, xHasta, alto) {
    const gotN = 5;
    const gotPaso = alto / gotN;
    const franja = gotPaso * 0.4;
    const lineas = Array.from({ length: gotN }, (_, i) => SUELO_ARRIBA + gotPaso * (i + 0.5));
    const emisores = [0.14, 0.32, 0.5, 0.68, 0.86];
    return { lineas, franja, emisores, xDesde, xHasta };
}

const DiagramaRiego = ({ metodo = null }) => {
    const svgRef = useRef(null);
    const ancho = useAnchoEscena(svgRef, ALTO, 420);

    // Todavía sin medida real (la caja mide 0 — el caso típico es este
    // diagrama viviendo, sin desmontarse, dentro de un
    // `MecateDetalleModal` con `keepContentsMounted` mientras el modal está
    // cerrado; ver el porqué en `useAnchoEscena`). Se reserva el hueco con
    // el MISMO `<svg className="dr-svg">` —mismo alto fijo por CSS— pero
    // sin geometría: dibujar con un ancho inventado es exactamente lo que
    // causaba el salto que se reportó. `aria-hidden`: no hay nada que
    // describir todavía, y en cuanto se mida el `<desc>` de verdad toma su
    // lugar.
    if (ancho == null) {
        return (
            <figure className="dr">
                <svg ref={svgRef} className="dr-svg" aria-hidden="true" />
            </figure>
        );
    }

    const mitad = ancho / 2;
    const alto = SUELO_ABAJO - SUELO_ARRIBA;

    // Un solo método real (no la comparación de "elegir" ni un reparto mixto
    // de verdad): la escena entera es ESE método. Ver el comentario grande de
    // cabecera, "Cuando la parcela ya tiene UN solo método".
    const soloUno = metodo === 'aspersion' || metodo === 'goteo';

    const asp = soloUno && metodo === 'aspersion'
        ? rejillaAspersion(MARGEN, ancho - MARGEN, alto)
        : rejillaAspersion(MARGEN, mitad, alto);
    const got = soloUno && metodo === 'goteo'
        ? cintasGoteo(MARGEN, ancho - MARGEN, alto)
        : cintasGoteo(mitad, ancho - MARGEN, alto);

    // Con un solo método no hay nada que distinguir de nada: ni realce (ya
    // ES toda la escena) ni línea divisoria (no hay dónde dividir).
    const clase = (clave) => `dr-zona${!soloUno && metodo === clave ? ' dr-zona--activa' : ''}`;

    return (
        <figure className="dr">
            <svg
                ref={svgRef}
                className="dr-svg"
                viewBox={`0 0 ${ancho} ${ALTO}`}
                role="img"
                aria-label={soloUno
                    ? `Cómo riega esta parcela: ${metodo === 'aspersion' ? 'aspersión' : 'goteo'}`
                    : 'Aspersión y goteo sobre la misma parcela'}
                aria-describedby="dr-desc"
                preserveAspectRatio="xMidYMid meet"
            >
                {/* El texto describe lo que de verdad se dibuja: partido en
                    dos para comparar, o la parcela entera con su único
                    método — decirle a quien no ve el dibujo que hay "dos
                    mitades" cuando sólo hay una sería describir un dibujo
                    distinto del que está mirando. */}
                <desc id="dr-desc">
                    {soloUno ? (
                        metodo === 'aspersion'
                            ? 'Aspersores repartidos en cuadro sobre toda la parcela: cada uno moja un círculo, y los círculos se enciman para que no queden esquinas secas.'
                            : 'Mangueras tendidas a lo largo de toda la parcela: cada una moja una franja angosta, y entre franja y franja la tierra queda seca.'
                    ) : (
                        'Una misma parcela partida por la mitad. En la izquierda, aspersores repartidos en cuadro: cada uno moja un círculo y los círculos se enciman, así que se moja toda la tierra. En la derecha, mangueras tendidas a lo largo: cada una moja una franja angosta y entre franja y franja la tierra queda seca.'
                    )}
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
                    Va DEBAJO del agua para no teñirla. Sólo tiene sentido
                    partiendo la escena en dos — con un solo método, la escena
                    ENTERA ya es ese método, y no hay "mitad que resaltar". */}
                {!soloUno && metodo && (
                    <rect
                        className="dr-realce"
                        x={metodo === 'goteo' ? mitad : MARGEN}
                        y={SUELO_ARRIBA}
                        width={mitad - MARGEN} height={alto}
                    />
                )}

                {(soloUno ? metodo === 'aspersion' : true) && (
                    <g className={clase('aspersion')}>
                        {asp.centros.map(([cx, cy]) => (
                            <circle key={`a-${cx}-${cy}`} className="dr-mojado-asp"
                                    cx={cx} cy={cy} r={asp.radio} />
                        ))}
                        {asp.centros.map(([cx, cy]) => (
                            <circle key={`e-${cx}-${cy}`} className="dr-emisor"
                                    cx={cx} cy={cy} r="2.6" />
                        ))}
                    </g>
                )}

                {(soloUno ? metodo === 'goteo' : true) && (
                    <g className={clase('goteo')}>
                        {got.lineas.map((y) => (
                            <rect key={`f-${y}`} className="dr-mojado-goteo"
                                  x={got.xDesde} y={y - got.franja / 2}
                                  width={got.xHasta - got.xDesde} height={got.franja}
                                  rx={got.franja / 2} />
                        ))}
                        {got.lineas.map((y) => (
                            <line key={`c-${y}`} className="dr-cinta"
                                  x1={got.xDesde} y1={y} x2={got.xHasta} y2={y} />
                        ))}
                        {got.lineas.map((y) => got.emisores.map((t) => (
                            <circle key={`g-${y}-${t}`} className="dr-emisor"
                                    cx={got.xDesde + (got.xHasta - got.xDesde) * t}
                                    cy={y} r="1.7" />
                        )))}
                    </g>
                )}

                {/* La linde entre las dos mitades. Sólo existe si hay dos
                    mitades. Encima del agua: si fuera debajo, los círculos de
                    la aspersión la taparían justo donde hay que ver dónde
                    acaba un método y empieza el otro. */}
                {!soloUno && (
                    <line className="dr-linde" x1={mitad} y1={SUELO_ARRIBA}
                          x2={mitad} y2={SUELO_ABAJO} />
                )}

                {/* El número, atando el dibujo con su frase de abajo. Con un
                    solo método sólo hace falta uno, en la esquina de una
                    escena que ya no está partida. */}
                {(soloUno ? metodo === 'aspersion' : true) && (
                    <g className="dr-numero">
                        <circle cx={MARGEN + 16} cy={SUELO_ARRIBA + 16} r={RADIO_NUMERO} />
                        <text x={MARGEN + 16} y={SUELO_ARRIBA + 21}>1</text>
                    </g>
                )}
                {(soloUno ? metodo === 'goteo' : true) && (
                    <g className="dr-numero">
                        <circle cx={(soloUno ? MARGEN : mitad) + 16} cy={SUELO_ARRIBA + 16} r={RADIO_NUMERO} />
                        <text x={(soloUno ? MARGEN : mitad) + 16} y={SUELO_ARRIBA + 21}>
                            {soloUno ? '1' : '2'}
                        </text>
                    </g>
                )}
            </svg>

            {/* Las frases. `aria-hidden`: el `<desc>` del SVG ya cuenta lo
                mismo seguido, y un lector de pantalla lo diría dos veces.
                Con un solo método, sólo su entrada — no tiene sentido
                mostrar (y hacer sitio para) la frase de un método que esta
                parcela no usa. */}
            <figcaption className={`dr-pies${soloUno ? ' dr-pies--solo' : ''}`} aria-hidden="true">
                {PARTES.filter(({ clave }) => !soloUno || clave === metodo).map(({ n, clave, titulo, frase }) => (
                    // Activa siempre que sea la única (soloUno) o cuando
                    // coincide con el método resaltado en el dibujo partido.
                    <p key={clave} className={`dr-pie${soloUno || metodo === clave ? ' dr-pie--activo' : ''}`}>
                        <span className="dr-n">{soloUno ? 1 : n}</span>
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
