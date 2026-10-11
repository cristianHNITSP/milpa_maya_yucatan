import { useLayoutEffect, useRef, useState } from 'react';
import './DiagramaSistema.css';
import QueEsEsto from './QueEsEsto';

// Las tres partes, con la clave de su explicación en data/explicaciones.js.
// La frase corta va aquí porque es parte del dibujo; el texto largo, allá,
// donde lo puede corregir quien sabe de riego sin tocar React.
const PARTES = [
    { n: 1, clave: 'paneles', frase: 'El sol pega en los paneles y hace la corriente' },
    { n: 2, clave: 'bomba', frase: 'La bomba, metida en el pozo, sube el agua' },
    // La tubería y la manguera NO son lo mismo (se cotizan por separado;
    // reportado): la tubería trae el agua del pozo hasta los mecates, la
    // manguera riega dentro de ellos.
    { n: 3, clave: 'tuberia', frase: 'La tubería lleva el agua del pozo hasta la orilla de tus mecates' },
    { n: 4, clave: 'manguera', frase: 'La manguera reparte el agua entre los mecates y la cinta riega cada mata' },
];

/**
 * Cómo funciona un sistema de riego solar, dibujado.
 *
 * Va en el primer paso del alta de parcela, donde el usuario acaba de medir su
 * tierra y todavía no sabe qué se le va a calcular. Explicarlo con palabras
 * ("dimensionamiento fotovoltaico", "carga dinámica total") no sirve para quien
 * llega a esto sin estudios técnicos, que es buena parte de a quien va dirigida
 * la app. Un dibujo con tres pasos numerados sí.
 *
 * ── Por qué un SVG a mano y no un componente de Ionic ───────────────────────
 * Porque Ionic no tiene ninguno que dibuje esto: su catálogo son controles de
 * interfaz —listas, botones, chips, hojas—, no ilustración. §1.5 obliga a usar
 * el componente nativo CUANDO EXISTE, y aquí no existe. Todo lo que rodea al
 * dibujo en esta pantalla sí es Ionic (`IonList`, `IonItem`, `IonNote`); lo que
 * es CSS propio es el dibujo, que es exactamente el caso que §1.5 deja abierto.
 *
 * ── Dos escenas, no una estirada ────────────────────────────────────────────
 * El primer intento tenía UNA composición (420 × 232) que en escritorio
 * simplemente se agrandaba. Se reportó: "solo lo hiciste más ancho, no
 * panorámico". Y era verdad — una lámina de proporción fija, por grande que se
 * ponga, sigue siendo igual de alta en proporción, así que en una hoja ancha se
 * comía la pantalla a lo alto y se salía por abajo.
 *
 * ── El alto NO se mueve. Nunca ────────────────────────────────────────────
 * En ningún tamaño la lámina crece a lo alto: el alto lo fija el CSS —tres
 * valores, uno por tramo— y el `viewBox` se calcula de la caja real (ver
 * `useAnchoEscena`) para que el ancho lo llene sin bandas ni deformación.
 *
 * Esto no era un capricho estético. Con alto libre, en el tramo intermedio
 * (~930 px de ancho y poca altura de ventana) la lámina se estiraba hasta
 * empujar las tres frases fuera de la pantalla y había que bajar con scroll
 * para leerlas — reportado, y es justo lo que se quería evitar: el dibujo sin
 * sus frases no explica nada.
 *
 * Lo que cambia entre tramos son los ANCLAJES, no la mecánica:
 *
 *   · COMPACTA — teléfono y tableta. Las piezas van juntas porque el ancho es
 *     poco y hay que aprovecharlo.
 *   · PANORÁMICA — escritorio. Las mismas piezas separadas a lo ancho: el pozo
 *     se aleja del panel y la milpa se estira.
 *
 * Y para que el ancho sobrante no sea cielo vacío, la milpa CRECE con él en los
 * dos: se añaden matas mientras quepan, a separación fija. En una pantalla
 * ancha se ven diez o quince surcos regados en vez de cuatro en una esquina.
 *
 * No se duplica el dibujo para lograrlo: toda la geometría se DERIVA de unos
 * pocos anclajes (dónde está el suelo, el poste, el pozo y cada mata), así que
 * cambiar de escena es cambiar esos números. Ver `COMPACTA` / `PANORAMICA`.
 *
 * ── Otras decisiones ────────────────────────────────────────────────────────
 *
 * · **Tres pasos, no cinco.** Sol → bomba → milpa. El controlador, el tanque y
 *   el cabezal de filtrado existen, pero contarlos aquí convierte una idea
 *   simple en un esquema de ingeniería.
 *
 * · **Las etiquetas van en HTML, no en `<text>` dentro del SVG.** El texto de un
 *   SVG no se reajusta si no cabe ni sigue la escala de tipografía del sistema;
 *   una lista de HTML sí, y además se traduce y se lee con VoiceOver como lo que
 *   es. En el dibujo solo quedan los números, que atan cada zona con su frase.
 *
 * · **El pozo se dibuja hondo a propósito.** En Yucatán el agua está en el
 *   subsuelo kárstico y la profundidad es justo lo que decide el tamaño de la
 *   bomba (ver `backend/app/calculos/engine.py`, la CDT). Que se vea hondo no es
 *   adorno: es la razón de que haga falta calcular algo.
 *
 * · **El nombre va en `aria-label`, no en un `<title>` del SVG.** Un `<title>`
 *   lo pinta el navegador como globo nativo al pasar el ratón —recuadro oscuro,
 *   nada que ver con iOS— y salía flotando encima del dibujo.
 */

/** Anclajes de cada escena. Todo lo demás se calcula a partir de esto. */
const COMPACTA = {
    ancho: 420,
    alto: 232,
    // Línea del suelo, y dónde empieza la roca (bajo la tierra de labor).
    suelo: 152,
    roca: 180,
    sol: [42, 34],
    panelX: 127,
    pozoX: 202,
    // Altura a la que corre la manguera principal.
    tuboY: 122,
    milpaDesde: 276,
    radioNumero: 12,
};

const PANORAMICA = {
    // `ancho` es solo el valor de arranque, antes de medir la caja: en cuanto
    // el ResizeObserver contesta, manda el ancho real (ver `useAnchoEscena`).
    ancho: 660,
    alto: 214,
    suelo: 144,
    roca: 172,
    sol: [54, 32],
    panelX: 155,
    pozoX: 300,
    tuboY: 112,
    // Dónde empieza la milpa. Las posiciones de las matas no se listan: se
    // calculan hasta donde llegue el ancho (ver el cuerpo del componente).
    milpaDesde: 390,
    radioNumero: 11,
};

/**
 * Ancho del `viewBox` para que la lámina llene la caja SIN letterbox y sin
 * crecer de alto.
 *
 * El alto lo fija el CSS (`.diagrama__svg` en escritorio). Con
 * `preserveAspectRatio` de por medio, si la proporción del `viewBox` no coincide
 * con la de la caja el navegador mete bandas a los lados —eso era el dibujo
 * centrado con hueco alrededor—. Igualando las dos proporciones, el ancho del
 * `viewBox` sale de una regla de tres: `alto × (anchoCaja / altoCaja)`.
 *
 * Se mide la caja REAL y no se calcula desde `rem`: la escala de tipografía del
 * sistema cambia cuánto mide un `rem`, y con un valor supuesto la lámina
 * volvería a descuadrarse en cuanto alguien suba el tamaño de letra.
 *
 * `useLayoutEffect` y NO `useEffect`, mismo motivo que `DiagramaRiego.jsx`:
 * con `useEffect` el primer pintado sale con `porDefecto` y un instante
 * después la geometría entera se recalcula al ancho real, así que el dibujo
 * se ve "teletransportarse" a otro tamaño. Midiendo antes de pintar, el caso
 * normal (la caja ya tiene su tamaño final por CSS al montar) no llega a
 * mostrar el valor de arranque.
 *
 * Y por lo mismo `ancho` arranca en `null` ("todavía no se sabe"), no en
 * `porDefecto`: una caja de 0 px durante una transición SÍ ocurre (el
 * comentario de `medir()` ya lo decía), y en ese instante no hay forma
 * síncrona de conocer el ancho real — `useLayoutEffect` no ayuda si lo que
 * hay que medir todavía no tiene tamaño. Devolver `porDefecto` ahí dibujaba
 * la escena a un ancho que no era, y el `ResizeObserver` (asíncrono por
 * naturaleza) la corregía un fotograma después: el mismo salto que en
 * `DiagramaRiego.jsx`. Con `null`, quien use el hook sabe que toca esperar
 * en vez de dibujar con un valor inventado — ver el `if (ancho == null)` en
 * `DiagramaSistema` más abajo.
 */
const useAnchoEscena = (ref, alto, porDefecto) => {
    const [ancho, setAncho] = useState(null);

    useLayoutEffect(() => {
        if (!ref.current) return undefined;
        const el = ref.current;
        const medir = () => {
            const { width, height } = el.getBoundingClientRect();
            if (height <= 0 || width <= 0) return;
            // Suelo de seguridad: por debajo de la escena base el dibujo se
            // apretaría hasta solaparse.
            setAncho(Math.max(porDefecto, Math.round(alto * (width / height))));
        };
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref, alto, porDefecto]);

    return ancho;
};

// La escena se elige por el ANCHO DE SU CAJA, no por el de la ventana: dentro
// de una hoja de 600 px en un escritorio salía la panorámica apretada, con
// bandas arriba y abajo y las frases cortadas (reportado). Desde este ancho
// (px de su caja) cabe la panorámica.
const ANCHO_PANORAMICA_PX = 640;

const useAnchoCaja = (ref) => {
    const [ancho, setAncho] = useState(0);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const medir = () => setAncho(Math.round(el.getBoundingClientRect().width));
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref]);
    return ancho;
};

const DiagramaSistema = () => {
    const cajaRef = useRef(null);
    const anchoCaja = useAnchoCaja(cajaRef);
    const escena = anchoCaja >= ANCHO_PANORAMICA_PX ? PANORAMICA : COMPACTA;
    const svgRef = useRef(null);

    const [solX, solY] = escena.sol;
    const { alto, suelo, roca, panelX, pozoX, tuboY, radioNumero: rn } = escena;

    // El ancho del dibujo lo manda la caja, en TODOS los tamaños. El alto no se
    // mueve: lo fija el CSS.
    const ancho = useAnchoEscena(svgRef, alto, escena.ancho);

    // Todavía sin medida real (ver el porqué en `useAnchoEscena`, "una caja
    // de 0 px durante una transición sí ocurre"): se reserva el hueco con el
    // MISMO `<svg className="diagrama__svg">` —mismo alto fijo por CSS—
    // pero sin geometría. Dibujar con `ancho` inventado es justo lo que
    // causaba que la escena se viera "teletransportarse" a otro tamaño.
    if (ancho == null) {
        return (
            <figure ref={cajaRef} className="diagrama">
                <svg ref={svgRef} className="diagrama__svg" aria-hidden="true" />
            </figure>
        );
    }

    // Tantas matas como quepan hasta cerca del borde derecho.
    //
    // La separación se saca del ALTO de la escena y no es un número fijo por
    // tramo. El motivo: el alto del `viewBox` y el alto en píxeles son los que
    // fijan la escala del dibujo, así que atar el paso al alto deja los surcos
    // separados los mismos milímetros en pantalla en todos los tamaños. Con un
    // paso fijo por escena, al ensancharse la ventana en el tramo intermedio
    // salían dieciocho matas apelotonadas y en escritorio seis muy sueltas.
    const pasoMata = Math.round(alto * 0.3);
    const matas = Array.from(
        { length: Math.max(3, Math.floor((ancho - 30 - escena.milpaDesde) / pasoMata) + 1) },
        (_, i) => escena.milpaDesde + i * pasoMata,
    );
    const primeraMata = matas[0];
    const ultimaMata = matas[matas.length - 1];
    // Donde acaba la tubería y empieza la manguera: la orilla de la milpa.
    const inicioManguera = primeraMata - 18;

    return (
        <figure ref={cajaRef} className={`diagrama${escena === PANORAMICA ? ' diagrama--ancha' : ''}`}>
            <svg
                ref={svgRef}
                className="diagrama__svg"
                viewBox={`0 0 ${ancho} ${alto}`}
                role="img"
                aria-label="Cómo riega un sistema solar"
                aria-describedby="diagrama-desc"
                preserveAspectRatio="xMidYMid meet"
            >
                <desc id="diagrama-desc">
                    El sol pega en unos paneles, los paneles mueven una bomba metida
                    en el pozo, y la bomba sube el agua hasta las mangueras que
                    riegan la milpa. No hace falta diésel ni luz de la calle.
                </desc>

                <clipPath id="dg-marco">
                    <rect x="0" y="0" width={ancho} height={alto} rx="14" />
                </clipPath>

                {/* TODO el dibujo va dentro del marco redondeado: el trazo de la
                    bomba y el tubo asomaban un par de píxeles por debajo del
                    borde y parecía que el pozo se salía de la lámina. */}
                <g clipPath="url(#dg-marco)">
                    {/* ── Cielo y suelo ───────────────────────────────────────
                        El suelo se parte en dos tonos: arriba la tierra que se
                        trabaja y abajo la roca, que es donde está el agua. Sin
                        esa separación el pozo parecía un agujero flotando. */}
                    <rect className="dg-cielo" x="0" y="0" width={ancho} height={suelo} />
                    <rect className="dg-tierra" x="0" y={suelo} width={ancho} height={roca - suelo} />
                    <rect className="dg-roca" x="0" y={roca} width={ancho} height={alto - roca} />
                    <line className="dg-linea-suelo" x1="0" y1={suelo} x2={ancho} y2={suelo} />

                    {/* ── 1 · El sol ─────────────────────────────────────── */}
                    <g className="dg-sol">
                        <circle cx={solX} cy={solY} r="14" />
                        {/* Ocho rayos alrededor. Van a mano y no con un bucle
                            porque son ocho y así se leen en el archivo. */}
                        <g className="dg-rayos">
                            <line x1={solX} y1={solY - 26} x2={solX} y2={solY - 20} />
                            <line x1={solX} y1={solY + 20} x2={solX} y2={solY + 26} />
                            <line x1={solX - 26} y1={solY} x2={solX - 20} y2={solY} />
                            <line x1={solX + 20} y1={solY} x2={solX + 26} y2={solY} />
                            <line x1={solX - 19} y1={solY - 19} x2={solX - 15} y2={solY - 15} />
                            <line x1={solX + 15} y1={solY + 15} x2={solX + 19} y2={solY + 19} />
                            <line x1={solX + 19} y1={solY - 19} x2={solX + 15} y2={solY - 15} />
                            <line x1={solX - 15} y1={solY + 15} x2={solX - 19} y2={solY + 19} />
                        </g>
                    </g>

                    {/* Luz que baja hacia el panel: ata el sol con el panel sin
                        tener que escribirlo. */}
                    <g className="dg-luz">
                        <line x1={solX + 16} y1={solY + 14} x2={panelX - 41} y2={suelo - 78} />
                        <line x1={solX + 28} y1={solY + 10} x2={panelX - 27} y2={suelo - 82} />
                    </g>

                    {/* ── Los paneles ────────────────────────────────────── */}
                    <g className="dg-panel">
                        {/* Placa inclinada. Las cuatro esquinas van a mano para
                            que la inclinación se vea de verdad; un `rect` rotado
                            se deforma con el `preserveAspectRatio`. */}
                        <path
                            className="dg-panel-cara"
                            d={`M${panelX - 39} ${suelo - 56} L${panelX + 19} ${suelo - 78} `
                                + `L${panelX + 39} ${suelo - 60} L${panelX - 19} ${suelo - 38} Z`}
                        />
                        {/* Las celdas: tres líneas con la misma inclinación. */}
                        <path className="dg-panel-celda" d={`M${panelX - 20} ${suelo - 63} L${panelX} ${suelo - 45}`} />
                        <path className="dg-panel-celda" d={`M${panelX - 1} ${suelo - 70} L${panelX + 19} ${suelo - 52}`} />
                        <path className="dg-panel-celda" d={`M${panelX - 29} ${suelo - 51} L${panelX + 29} ${suelo - 73}`} />
                        {/* Poste y base */}
                        <path className="dg-panel-poste" d={`M${panelX} ${suelo - 48} L${panelX} ${suelo}`} />
                        <path className="dg-panel-poste" d={`M${panelX - 13} ${suelo} L${panelX + 13} ${suelo}`} />
                    </g>

                    {/* Cable del panel a la bomba. Discontinuo para que se lea
                        como cable y no como tubo de agua. */}
                    <path
                        className="dg-cable"
                        d={`M${panelX} ${suelo - 22} L${panelX} ${suelo - 8} `
                            + `L${pozoX - 6} ${suelo - 8} L${pozoX - 6} ${suelo + 16}`}
                    />

                    {/* ── 2 · El pozo y la bomba ─────────────────────────── */}
                    <g className="dg-pozo">
                        <rect className="dg-pozo-boca" x={pozoX - 26} y={suelo - 6} width="52" height="10" rx="4" />
                        <rect className="dg-pozo-hueco" x={pozoX - 18} y={suelo + 4} width="36" height={alto - suelo - 4} />
                        <rect className="dg-agua" x={pozoX - 18} y={suelo + 38} width="36" height={alto - suelo - 38} />
                        <path
                            className="dg-agua-linea"
                            d={`M${pozoX - 18} ${suelo + 38} Q${pozoX - 9} ${suelo + 34} ${pozoX} ${suelo + 38} `
                                + `T${pozoX + 18} ${suelo + 38}`}
                        />
                        <rect className="dg-bomba" x={pozoX - 14} y={suelo + 44} width="28" height="20" rx="5" />
                        <circle className="dg-bomba-eje" cx={pozoX} cy={suelo + 54} r="4" />
                    </g>

                    {/* La TUBERÍA: sube desde la bomba y corre hasta la orilla
                        de la milpa. Gruesa y clara, como un tubo de PVC. */}
                    <path
                        className="dg-tubo-pvc"
                        d={`M${pozoX} ${suelo + 44} L${pozoX} ${tuboY + 8} `
                            + `Q${pozoX} ${tuboY} ${pozoX + 8} ${tuboY} L${inicioManguera} ${tuboY}`}
                    />
                    {/* La MANGUERA: dentro de lo sembrado, más fina y azul. La
                        unión entre las dos se marca con una llave. */}
                    <path className="dg-tubo" d={`M${inicioManguera} ${tuboY} L${ultimaMata + 8} ${tuboY}`} />
                    <circle className="dg-union" cx={inicioManguera} cy={tuboY} r="4.5" />

                    {/* Chorros que bajan a cada surco */}
                    <g className="dg-gota">
                        {matas.map((x) => (
                            <path key={x} d={`M${x} ${tuboY} L${x} ${suelo - 12}`} />
                        ))}
                    </g>

                    {/* ── 3 · La milpa ───────────────────────────────────── */}
                    <g className="dg-milpa">
                        {/* Una mata por chorro. Tallo más dos hojas: la silueta
                            mínima que se lee como planta de maíz. */}
                        {matas.map((x) => (
                            <g key={x}>
                                <path className="dg-tallo" d={`M${x} ${suelo} L${x} ${suelo - 14}`} />
                                <path className="dg-hoja" d={`M${x} ${suelo - 10} Q${x - 11} ${suelo - 16} ${x - 13} ${suelo - 6}`} />
                                <path className="dg-hoja" d={`M${x} ${suelo - 7} Q${x + 11} ${suelo - 13} ${x + 13} ${suelo - 3}`} />
                            </g>
                        ))}
                        <path className="dg-surco" d={`M${primeraMata - 14} ${suelo + 10} L${ultimaMata + 18} ${suelo + 10}`} />
                        <path className="dg-surco" d={`M${primeraMata - 8} ${suelo + 18} L${ultimaMata + 12} ${suelo + 18}`} />
                    </g>
                </g>

                {/* ── Los números ────────────────────────────────────────────
                    Atan cada zona del dibujo con su frase de abajo. Van encima
                    de todo para que ningún trazo los cruce. */}
                <g className="dg-numero">
                    <circle cx={panelX} cy={suelo - 90} r={rn} />
                    <text x={panelX} y={suelo - 85}>1</text>
                </g>
                <g className="dg-numero">
                    <circle cx={pozoX - 56} cy={suelo + 48} r={rn} />
                    <text x={pozoX - 56} y={suelo + 53}>2</text>
                </g>
                <g className="dg-numero">
                    <circle cx={(pozoX + inicioManguera) / 2} cy={tuboY - 20} r={rn} />
                    <text x={(pozoX + inicioManguera) / 2} y={tuboY - 15}>3</text>
                </g>
                <g className="dg-numero">
                    <circle cx={matas[Math.min(2, matas.length - 1)] - 20} cy={tuboY - 26} r={rn} />
                    <text x={matas[Math.min(2, matas.length - 1)] - 20} y={tuboY - 21}>4</text>
                </g>
            </svg>

            {/* Las frases. `aria-hidden`: el `<desc>` del SVG ya cuenta lo mismo
                seguido, y un lector de pantalla lo diría dos veces. */}
            {/* Cada frase abre su explicación.
                El dibujo dice CÓMO encajan las tres partes; tocar una dice
                QUÉ es y para qué sirve saberlo. Sin eso, el diagrama se
                entiende como estampa y no como algo que se pueda preguntar.

                `aria-hidden` se quitó: ahora hay botones aquí y esconderlos
                del lector de pantalla los dejaría inalcanzables. La
                repetición con el `<desc>` del SVG se evita marcando el
                texto de la frase, no el bloque entero. */}
            <figcaption className="diagrama__pies">
                {PARTES.map(({ n, clave, frase }) => (
                    <p className="diagrama__pie" key={clave}>
                        <span className="diagrama__n" aria-hidden="true">{n}</span>
                        <span aria-hidden="true">{frase}</span>
                        <QueEsEsto clave={clave} />
                    </p>
                ))}
            </figcaption>
        </figure>
    );
};

export default DiagramaSistema;
