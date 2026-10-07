import { useRef, useEffect, useLayoutEffect, useState } from 'react';
import { useIonActionSheet } from '@ionic/react';
import Boton from './bits/Boton';
import StatusMark from './bits/StatusMark';
import WarmTooltip from './bits/WarmTooltip';
import {
    arrowUndoOutline, arrowRedoOutline, checkmarkCircleOutline, closeOutline, compassOutline, gridOutline,
    locateOutline, moveOutline, shuffleOutline, syncOutline,
} from 'ionicons/icons';
import {
    areaPoligonoM2, textoMecates, textoArea, mecatesDe, MECATE_LADO_M, MAX_MECATES_PARCELA,
    PRESETS_TAMANO_PARCELA, GRUPOS_TAMANO_PARCELA,
} from '../utils/mecates';
import JellyRadio from './bits/JellyRadio';
import { HojaPaso } from './HojaPaso';
import { createPortal } from 'react-dom';
import { LayoutGroup, motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, bulbOutline, checkmarkCircle } from 'ionicons/icons';
import { animacionesActivas } from '../utils/movimiento';
import './TrazadoPanel.css';

// Panel del modo "marcar parcela": la medida en vivo y los tres controles del
// trazado. Vive sobre la foto satelital, así que lleva superficie sólida
// propia — misma receta que LeyendaVegetacion.css y CoordinateChips.css.
//
// ── La cifra grande es la de MECATES ────────────────────────────────────────
//
// En la milpa la tierra se mide en mecates (20 × 20 m), no en hectáreas. El
// área en m²/ha va debajo y en tono apagado: hace falta para el
// dimensionamiento, pero no es la cifra con la que el usuario piensa.
// `onTopeCambia(pxDesdeArribaDelViewport)`: quien lo use (pages/MapPage.jsx)
// sube el resto de controles justo lo necesario para no taparse con este
// panel. Se manda la POSICIÓN (`getBoundingClientRect().top`), no el alto:
// un primer intento sumaba alto+margen a mano asumiendo que el panel y la
// columna de controles arrancan del mismo cero, y no es así (hay varios
// márgenes de por medio, de MapLibre y del CSS propio) — el hueco resultante
// tan pronto quedaba enorme como se seguía solapando (reportado dos veces:
// "está súper separado" y, con el cálculo anterior, tapado otra vez). Mandar
// la posición real deja que quien la reciba mida la distancia de verdad en
// vez de reconstruir esa cuenta a ciegas.
// Una acción de solo icono: Boton claro con su nombre en un Warm Tooltip.
function AccionIcono({ icono, etiqueta, onClick, activo = false, disabled = false }) {
    return (
        <WarmTooltip content={etiqueta} side="top">
            <Boton
                variante={activo ? 'secundario' : 'claro'}
                tam="sm"
                icono={icono}
                onClick={onClick}
                disabled={disabled}
                aria-label={etiqueta}
                aria-pressed={activo || undefined}
            />
        </WarmTooltip>
    );
}

// ── El foquito: qué hacer AHORA, paso a paso ────────────────────────────────
// El título del panel dice el estado ("Toca las esquinas…") pero no enseña
// el camino entero (pedido: "hace falta foquito para guiar al usuario"). Es
// la misma ayuda del asistente (AyudaPaso): al empezar sale abierta como
// tutorial, se minimiza a la bombilla, vuelve sola si llevas un rato sin
// avanzar, y avisa al unir el trazo.
function consejoTrazado({ vertices, cerrado, presetElegido, moviendo, rotando, ajustandoRejilla, problema }) {
    if (moviendo) return 'Arrastra el trazo hasta donde va tu parcela y toca ✓ para terminar.';
    if (rotando) return 'Arrastra para girar el trazo sobre su centro y toca ✓ para terminar.';
    if (ajustandoRejilla) return 'Arrastra para girar la rejilla de mecates hasta que siga tus surcos, o toca el ajuste automático. Luego toca ✓.';
    if (problema) return 'Toca Deshacer (la flecha) para quitar la última esquina, o, con el trazo unido, usa el botón de editar para moverlo o girarlo a un lugar libre.';
    if (cerrado) return 'Revisa que el contorno siga tu terreno. Con el botón de editar puedes moverlo, girarlo o ajustar la rejilla de mecates. Cuando esté bien, toca «Dimensionar».';
    if (presetElegido) return 'Toca el mapa donde va el centro de tu parcela: se coloca entera con el tamaño que elegiste. Después puedes moverla o girarla.';
    if (vertices.length === 0) return 'Acerca el mapa a tu terreno (o toca «Empezar en mi ubicación») y toca cada esquina de tu parcela, una tras otra, rodeándola. Si ya sabes cuántos mecates mide, toca «Tamaño» y colócala de un toque.';
    if (vertices.length < 3) return 'Sigue tocando las esquinas en orden, dándole la vuelta a tu parcela. Con 3 ya se forma el contorno. ¿Te equivocaste? Toca Deshacer (la flecha).';
    return 'Cuando hayas marcado todas las esquinas, toca la primera o «Unir el trazo» para cerrar el contorno.';
}

// ── La gota: la bombilla del hub que se ESTIRA en la tarjeta ────────────────
// La bombilla vive arriba de la columna de controles (abajo a la derecha);
// al tocarla —o cuando la ayuda se abre sola— sube y se expande en la
// tarjeta de arriba como una gota, y al cerrarla se compacta y vuelve a su
// sitio (pedido tal cual). Es UN elemento compartido (`layoutId`): motion
// lleva la caja de un sitio al otro con un resorte, y el radio de 12 (el de
// los controles) al de la tarjeta.
//
// Se monta en una ranura propia de la columna de MapLibre (que es DOM, no
// React): un portal. La ranura conserva el hueco mientras la gota está
// arriba, así la columna no salta.
function GotaAyuda({ mapa, modo, clave, titulo, texto, consejo }) {
    const [ranura] = useState(() => {
        const div = document.createElement('div');
        div.className = 'maplibregl-ctrl gota-ayuda__ranura';
        return div;
    });
    useLayoutEffect(() => {
        const esquina = mapa?.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
        if (!esquina) return undefined;
        esquina.prepend(ranura);
        return () => ranura.remove();
    }, [mapa, ranura]);
    // Cerrada = este mensaje ya se cerró (se guarda CUÁL: uno nuevo sale
    // abierto otra vez). `aMano`: abierta desde la bombilla.
    const [cerradaPara, setCerradaPara] = useState(null);
    const [aMano, setAMano] = useState(false);
    const conAviso = Boolean(modo) && cerradaPara !== clave;
    const abierta = conAviso || aMano;
    const cerrar = () => { setCerradaPara(clave); setAMano(false); };
    const ver = conAviso ? modo : 'consejo';
    const animar = animacionesActivas();
    // Con algo de rebote: una gota, no una caja que se desliza.
    const resorte = animar ? { type: 'spring', stiffness: 320, damping: 26, mass: 0.9 } : { duration: 0 };
    return (
        <LayoutGroup id="gota-ayuda">
            {createPortal(
                !abierta && (
                    <motion.button
                        type="button"
                        layoutId="gota-ayuda"
                        className="gota-ayuda__bombilla"
                        // El fondo EN LÍNEA: mientras vuela queda bajo el
                        // puntero, y el `:hover`/`:active` de los botones de
                        // MapLibre (más específicos) lo dejaban transparente.
                        style={{ borderRadius: 12, backgroundColor: 'var(--surface-raised)' }}
                        // Sin fundido: la gota es UNA pieza opaca que viaja,
                        // no dos que se cruzan (se veía translúcida).
                        layoutCrossfade={false}
                        transition={resorte}
                        aria-label="¿Cómo marco mi parcela? Ver la ayuda"
                        onClick={() => setAMano(true)}
                    >
                        {/* `layout`: el icono no se deforma mientras la caja
                            cambia de tamaño. */}
                        <motion.span layout className="gota-ayuda__icono-bombilla">
                            <IonIcon icon={bulbOutline} aria-hidden="true" />
                        </motion.span>
                    </motion.button>
                ),
                ranura,
            )}
            {abierta && (
                <div className="gota-ayuda">
                    <motion.div
                        layoutId="gota-ayuda"
                        className={`gota-ayuda__tarjeta gota-ayuda__tarjeta--${ver}`}
                        style={{ borderRadius: 16 }}
                        layoutCrossfade={false}
                        transition={resorte}
                        role="status"
                        aria-live="polite"
                    >
                        <div className="gota-ayuda__cuerpo">
                            {/* El icono viaja con la gota desde el primer
                                cuadro (sin deformarse, `layout`), igual que
                                el foquito del botón al volver. */}
                            <motion.span layout className={`gota-ayuda__icono gota-ayuda__icono--${ver}`} aria-hidden="true">
                                <IonIcon icon={ver === 'listo' ? checkmarkCircle : ver === 'trabado' ? alertCircleOutline : bulbOutline} />
                            </motion.span>
                            {/* El texto aparece cuando la gota ya casi llegó. */}
                            <motion.div
                                layout
                                key={`${ver}-${clave}`}
                                className="gota-ayuda__textos"
                                initial={animar ? { opacity: 0 } : false}
                                animate={{ opacity: 1 }}
                                transition={{ delay: animar ? 0.18 : 0, duration: 0.2 }}
                            >
                                <p className="gota-ayuda__titulo">{conAviso ? titulo : 'Cómo marcar tu parcela'}</p>
                                <p className="gota-ayuda__texto">{conAviso ? texto : consejo}</p>
                            </motion.div>
                            <motion.button
                                layout
                                type="button"
                                className="gota-ayuda__cerrar"
                                aria-label="Cerrar la ayuda"
                                onClick={cerrar}
                                initial={animar ? { opacity: 0 } : false}
                                animate={{ opacity: 1 }}
                                transition={{ delay: animar ? 0.18 : 0, duration: 0.2 }}
                            >
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </motion.button>
                        </div>
                    </motion.div>
                </div>
            )}
        </LayoutGroup>
    );
}

const TrazadoPanel = ({
    vertices, cerrado, invalido, encimaDe = null, sobreCiudad = null, onDeshacer, onCerrar, onCancelar, onTopeCambia,
    // Deshacer/Rehacer del trazado — pila de verdad en MapPage.jsx, así que
    // la visibilidad depende de si hay algo en cada pila, no de
    // `vertices.length`: cubre también deshacer hasta vacío (Deshacer
    // desaparece, Rehacer aparece) o mover el trazo (también apila).
    puedeDeshacer = false, puedeRehacer = false, onRehacer,
    // Mover el trazo YA cerrado (traslación rígida, sin cambiar la forma) —
    // independiente de si se usaron presets de mecates o no, eso vive en el
    // paso de reparto (PintorMecates.jsx) y no tiene ningún cruce con esto.
    moviendo = false, onAlternarMover,
    // Girar el trazo YA cerrado alrededor de su propio centro — mismo
    // espíritu que "Mover", mutuamente excluyente con él (armar uno
    // desarma el otro, ver MapPage.jsx).
    rotando = false, onAlternarRotar,
    // Girar SOLO la rejilla interior, dejando el contorno quieto — distinto
    // de "Rotar" de arriba. Mutuamente excluyente con Mover Y Rotar (ver
    // MapPage.jsx). Mientras está armado aparecen dos acciones más:
    // "Automático" (ángulo dominante del contorno, ver
    // utils/mecates.js::anguloDominante) y "Aleatorio" (experimental,
    // pedido explícito para probar distribuciones — un ángulo al azar por
    // toque, puede que no llegue a producción).
    ajustandoRejilla = false, onAlternarAjustarRejilla, onAjusteAutomatico, onAjusteAleatorio,
    // Colocar la parcela de un toque, por tamaño en mecates (1/2/4/6/8/10/16,
    // ver PRESETS_TAMANO_PARCELA) en vez de trazarla esquina por esquina.
    // `presetElegido` es el objeto {mecates, cols, filas} armado, o `null`
    // — el toque que lo coloca lo maneja MapPage.jsx sobre el mapa.
    presetElegido = null, onElegirPreset,
    // La sugerencia de ubicación (MapPage decide cuándo): empezar a marcar la
    // parcela sobre tu terreno, de un toque. `null` = no se enseña.
    sugerenciaUbicacion = null,
    // El mapa: la bombilla de ayuda se cuelga de su columna de controles.
    mapa = null,
}) => {
    const [presentActionSheet] = useIonActionSheet();
    // "Tamaño": una hoja con los tamaños por grupo (pastillas) en vez de una
    // lista de nueve (pedido: "navegación con jelly radios… más presets").
    const [hojaTamano, setHojaTamano] = useState(false);
    const [grupoTamano, setGrupoTamano] = useState(
        () => PRESETS_TAMANO_PARCELA.find((p) => p === presetElegido)?.grupo ?? GRUPOS_TAMANO_PARCELA[0].clave);
    const area = vertices.length >= 3 && !invalido ? areaPoligonoM2(vertices) : 0;
    // Demasiado grande para ser una parcela (ver MAX_MECATES_PARCELA). Se trata
    // igual que el contorno cruzado: se avisa y NO se deja cerrar, en vez de
    // aceptar una superficie que después rompe el dimensionamiento.
    const demasiadoGrande = mecatesDe(area) > MAX_MECATES_PARCELA;
    // `encimaDe`: el nombre de la parcela ya trazada que este trazo pisa
    // (utils/traslapeParcelas.js). Tampoco se cierra así.
    // `sobreCiudad`: lo que el backend dice que el trazo pisa ("cruza Calle
    // 21", "pisa un edificio"…; utils/sueloParcela.js). Tampoco se cierra así.
    const puedeCerrar = vertices.length >= 3 && !invalido && !demasiadoGrande && !encimaDe && !sobreCiudad;

    // ── Un modo de edición armado BLOQUEA "Dimensionar" ─────────────────
    //
    // Mover / Rotar / Ajustar rejilla son modos que se quedan encendidos
    // esperando un arrastre, y el "Listo" (✓) es lo que los cierra. Con
    // uno armado, "Dimensionar" abría el formulario con el gesto todavía
    // a medias: el trazo que viajaba era el de ese instante, el modo
    // seguía capturando el puntero detrás del formulario y al volver el
    // mapa no se sabía si el giro había quedado aplicado o no.
    //
    // Pedido tal cual: que quede deshabilitado hasta dar el ✓. Es además
    // lo que el propio ✓ ya significa —"esto ya está como lo quiero"—, así
    // que confirmar deja de ser opcional justo donde importa.
    const modoArmado = moviendo || rotando || ajustandoRejilla;
    const porQueNoSePuede = modoArmado
        ? `Termina de ${moviendo ? 'mover' : rotando ? 'rotar' : 'ajustar la rejilla'} `
          + '(toca ✓) para continuar'
        : undefined;

    const panelRef = useRef(null);
    const contenidoRef = useRef(null);
    // Primer pintado: el tamaño se fija SIN animar (ver la clase en el CSS), o
    // el panel se vería crecer desde cero al abrirse, pisándose con su propia
    // animación de entrada.
    const [midiendo, setMidiendo] = useState(true);
    useEffect(() => {
        const el = panelRef.current;
        if (!el || !onTopeCambia) return;
        const ro = new ResizeObserver(() => onTopeCambia(el.getBoundingClientRect().top));
        ro.observe(el);
        return () => ro.disconnect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Qué decir arriba. Son tres estados distintos y cada uno necesita su
    // frase: sin esto, el panel arrancaba con "0 m²", que se lee como que algo
    // falló en vez de como que aún no has marcado nada.
    let titulo;
    if (invalido) titulo = 'El contorno se cruza';
    else if (encimaDe) titulo = 'Pisa otra parcela';
    else if (sobreCiudad) titulo = 'Sobre la ciudad';
    else if (demasiadoGrande) titulo = 'Área demasiado grande';
    // Con un tamaño elegido, el toque coloca la parcela entera de una — ya
    // no se trata de ir marcando esquinas.
    else if (vertices.length === 0 && presetElegido) titulo = 'Toca el mapa para colocar tu parcela';
    else if (vertices.length === 0) titulo = 'Toca las esquinas de tu parcela';
    else if (vertices.length < 3) titulo = `${vertices.length} de 3 esquinas mínimo`;
    else titulo = textoMecates(area);
    // `textoArea` sin lo que ya dice el título (ver la cifra de abajo).
    const areaTexto = area > 0 ? textoArea(area) : '';
    const areaSinTitulo = areaTexto.startsWith(titulo)
        ? areaTexto.slice(titulo.length).trim().replace(/^\(|\)$/g, '')
        : areaTexto;

    // ── Burbuja: medir el contenido y escribir el tamaño ────────────────────
    //
    // `width`/`height` no se pueden transicionar desde `auto`, así que se miden
    // y se escriben en píxeles; la curva elástica vive en el CSS.
    //
    // Se observa el CONTENIDO, no el panel: observar el panel al que se le está
    // escribiendo el tamaño es un bucle (mides, escribes, eso dispara otra
    // medición...). El contenido fluye libre y su tamaño natural es el objetivo.
    useEffect(() => {
        const panel = panelRef.current;
        const cont = contenidoRef.current;
        if (!panel || !cont) return;

        const medir = () => {
            // `offsetWidth`/`offsetHeight` y NO `getBoundingClientRect`: el
            // panel entra con una animación de ESCALA (map-modo-entra), y el
            // rectángulo de pantalla sale escalado mientras dura — se escribía
            // un ancho un 4 % menor y "Unir el trazo" quedaba cortado
            // (reportado con captura). El tamaño de maquetación no se escala.
            const r = { width: cont.offsetWidth, height: cont.offsetHeight };
            const cs = getComputedStyle(panel);
            const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
            const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
            // El ANCHO solo se escribe en pantalla ancha. En móvil el panel va
            // de borde a borde por CSS (ver la media query): escribirle un
            // ancho medido lo encogería otra vez y volvería a partir los
            // botones en dos filas.
            const estrecha = window.matchMedia('(max-width: 30rem)').matches;
            panel.style.width = estrecha ? '' : `${Math.ceil(r.width + padX)}px`;
            panel.style.height = `${Math.ceil(r.height + padY)}px`;
            // Ya hay una medida escrita: a partir de aquí los cambios se animan.
            setMidiendo(false);
        };

        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(cont);
        // Y cuando las fuentes terminan de cargar (cambia el ancho del texto).
        document.fonts?.ready.then(medir);
        return () => ro.disconnect();
    }, []);
    // Tras cada pintado (otro estado = otros botones), sin esperar al observador.
    useLayoutEffect(() => {
        const panel = panelRef.current;
        const cont = contenidoRef.current;
        if (!panel || !cont) return;
        const r = { width: cont.offsetWidth, height: cont.offsetHeight };
        const cs = getComputedStyle(panel);
        const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
        const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        if (!window.matchMedia('(max-width: 30rem)').matches) panel.style.width = `${Math.ceil(r.width + padX)}px`;
        panel.style.height = `${Math.ceil(r.height + padY)}px`;
    });

    // El foquito (ver consejoTrazado): "¿te atoraste?" tras 12 s sin avanzar,
    // "listo" al unir el trazo, y al empezar abierto como tutorial.
    const problema = Boolean(invalido || encimaDe || sobreCiudad || demasiadoGrande);
    const consejo = consejoTrazado({ vertices, cerrado, presetElegido, moviendo, rotando, ajustandoRejilla, problema });
    const firmaAvance = [vertices.length, cerrado, moviendo, rotando, ajustandoRejilla, presetElegido?.mecates, problema].join('|');
    const [inactivoEn, setInactivoEn] = useState(null);
    useEffect(() => {
        const t = setTimeout(() => setInactivoEn(firmaAvance), 12000);
        return () => clearTimeout(t);
    }, [firmaAvance]);
    const recienUnido = cerrado && puedeCerrar && !modoArmado;
    const modoAyuda = recienUnido ? 'listo'
        : inactivoEn === firmaAvance ? 'trabado'
            : vertices.length === 0 && !cerrado && !presetElegido ? 'consejo' : null;

    // Qué pista dar debajo de la cifra. Una sola variable en vez de cuatro
    // bloques condicionales: así siempre ocupa la MISMA ranura y el panel no
    // cambia de alto según el estado.
    let ayuda;
    if (invalido) ayuda = 'Los lados no pueden cruzarse';
    else if (encimaDe) ayuda = `Se encima con «${encimaDe}»: solo pueden tocarse por la orilla`;
    else if (sobreCiudad) ayuda = `${sobreCiudad[0].toUpperCase()}${sobreCiudad.slice(1)}: una parcela no puede ir sobre calles, edificios ni zona urbana`;
    else if (demasiadoGrande) ayuda = `Máximo ${MAX_MECATES_PARCELA.toLocaleString('es-MX')} mecates`;
    else if (vertices.length === 0 && presetElegido) {
        ayuda = `${presetElegido.mecates} mecate${presetElegido.mecates === 1 ? '' : 's'} (${presetElegido.cols}×${presetElegido.filas})`;
    } else if (vertices.length === 0) ayuda = `Un mecate son ${MECATE_LADO_M} × ${MECATE_LADO_M} metros`;
    // "Unir el trazo" y no "cerrar": ver el botón, más abajo.
    else if (!cerrado && vertices.length >= 3) ayuda = 'Toca la primera esquina para unir el trazo';
    else ayuda = '\u00A0';

    return (
        <>
        {/* El foquito: bombilla en el hub, tarjeta arriba (GotaAyuda). Queda
            por debajo de las hojas y menús de Ionic. */}
        {(
            <GotaAyuda
                mapa={mapa}
                consejo={consejo}
                modo={modoAyuda}
                clave={modoAyuda === 'listo' ? 'listo-unido' : modoAyuda === 'consejo' ? 'inicio' : `trabado-${firmaAvance}`}
                titulo={modoAyuda === 'listo' ? '¡Listo, ya está tu contorno!' : modoAyuda === 'trabado' ? '¿Te atoraste?' : 'Cómo marcar tu parcela'}
                texto={modoAyuda === 'listo'
                    ? 'Toca «Dimensionar» abajo para elegir qué siembras y cómo riegas. Si el contorno no quedó bien, edítalo antes con el botón de editar.'
                    : consejo}
            />
        )}
        {/* SIN `lq-sheet`: esa clase la neutraliza `theme/ios-overlays.css` en
            `html.ios` (§14.5), y con más especificidad que cualquier regla
            propia — el panel se quedaba SIN entrada en iOS (medido:
            `animation: none`). Como aquí no hay transición nativa a la que
            ceder —este overlay lo monta la página, no Ionic—, la entrada la
            pone `map-modo-entra` en pages/MapPage.css, que corre en las dos
            pieles. Mismo gesto que describía lq-sheet: escala desde el borde
            inferior, sin `translate` (§1.4). */}
        <div
            className={`trazado-panel${midiendo ? ' trazado-panel--sin-animar' : ''}`}
            role="region"
            aria-label="Marcar parcela"
            ref={panelRef}
        >
            {/* Envoltorio que FLUYE libre: es lo que se mide para saber a qué
                tamaño llevar la burbuja. El panel de fuera lleva el tamaño
                escrito y la transición. */}
            <div className="trazado-panel__cont" ref={contenidoRef}>
            <div className="trazado-panel__medida">
                {/* El estado en un glifo (bits/StatusMark): pendiente sin
                    esquinas, en curso llenándose con cada esquina hasta la
                    tercera, hecho con un contorno válido, fallido si se cruza
                    o es demasiado grande. Antes un triángulo de aviso que solo
                    aparecía en el error. */}
                <StatusMark
                    size={22}
                    status={invalido || demasiadoGrande || encimaDe || sobreCiudad ? 'failed'
                        : vertices.length >= 3 ? 'done'
                            : vertices.length > 0 ? 'running' : 'pending'}
                    progress={vertices.length > 0 && vertices.length < 3 ? vertices.length / 3 : undefined}
                    label=""
                />
                <span className="trazado-panel__textos">
                    <span
                        key={titulo}
                        className={`trazado-panel__cifra${vertices.length >= 3 && !invalido && !demasiadoGrande && !encimaDe && !sobreCiudad ? '' : ' trazado-panel__cifra--guia'}`}
                        aria-live="polite"
                    >
                        {titulo}
                    </span>
                    {/* El área, sin repetir la cifra de arriba: en parcelas
                        pequeñas el título ya es "170 m²" y aquí solo queda la
                        hectárea. */}
                    <span className="trazado-panel__ayuda">
                        {area > 0 && !demasiadoGrande && areaSinTitulo
                            ? <><span className="trazado-panel__area mono">{areaSinTitulo}</span> · </>
                            : null}
                        {ayuda}
                    </span>
                </span>
            </div>

            {/* ── Empezar sobre tu terreno ──────────────────────────────────
                El momento en que la ubicación sirve de verdad: vas a marcar
                tu parcela y el mapa no sabe dónde estás. Una línea, un toque,
                descartable, y solo antes de la primera esquina: no es una
                pregunta que bloquee, es un atajo (ver MapPage.jsx). */}
            {sugerenciaUbicacion && vertices.length === 0 && !cerrado && (
                <div className="trazado-panel__sugerencia">
                    <Boton
                        variante="claro"
                        tam="sm"
                        icono={locateOutline}
                        className="trazado-panel__sugerencia-accion"
                        cargando={sugerenciaUbicacion.trabajando}
                        disabled={sugerenciaUbicacion.trabajando}
                        onClick={sugerenciaUbicacion.onUsar}
                    >
                        Empezar en mi ubicación
                    </Boton>
                    <Boton variante="claro" tam="sm" icono={closeOutline} aria-label="Ahora no" onClick={sugerenciaUbicacion.onDescartar} />
                </div>
            )}

            <div className="trazado-panel__acciones">
                {/* "Salir" y no "Cancelar": la palabra del resto de la app
                    para abandonar algo (ver useLogoutConfirm). */}
                <Boton variante="claro" tam="sm" icono={closeOutline} onClick={onCancelar}>
                    Salir
                </Boton>
                {/* Colocar la parcela de un toque por tamaño en mecates: solo
                    ANTES de la primera esquina. */}
                {vertices.length === 0 && !cerrado && (
                    <Boton
                        variante="claro"
                        tam="sm"
                        icono={gridOutline}
                        onClick={() => setHojaTamano(true)}
                    >
                        Tamaño
                    </Boton>
                )}
                <HojaPaso abierta={hojaTamano} onCerrar={() => setHojaTamano(false)} titulo="Tamaño de la parcela">
                    <div className="tamano-parcela">
                        <JellyRadio
                            etiqueta="Grupo de tamaños"
                            barge={0}
                            value={grupoTamano}
                            onChange={setGrupoTamano}
                            items={GRUPOS_TAMANO_PARCELA.map((g) => ({ value: g.clave, label: g.nombre }))}
                        />
                        <div className="tamano-parcela__rejilla" role="list">
                            {PRESETS_TAMANO_PARCELA.filter((p) => p.grupo === grupoTamano).map((p) => {
                                const elegido = presetElegido === p;
                                const ha = (p.mecates * MECATE_LADO_M * MECATE_LADO_M) / 10000;
                                return (
                                    <button
                                        key={`${p.cols}x${p.filas}`}
                                        type="button"
                                        role="listitem"
                                        aria-pressed={elegido}
                                        className={`tamano-parcela__opcion${elegido ? ' tamano-parcela__opcion--elegida' : ''}`}
                                        onClick={() => { onElegirPreset?.(p); setHojaTamano(false); }}
                                    >
                                        {/* La forma, a escala: se ve si es larga o cuadrada. */}
                                        <span className="tamano-parcela__caja" aria-hidden="true">
                                        <span className="tamano-parcela__forma"
                                              style={{
                                                  width: `${p.cols * Math.min(48 / p.cols, 28 / p.filas)}px`,
                                                  height: `${p.filas * Math.min(48 / p.cols, 28 / p.filas)}px`,
                                              }} />
                                        </span>
                                        <strong>{`${p.mecates.toLocaleString('es-MX')} mecate${p.mecates === 1 ? '' : 's'}`}</strong>
                                        <span className="tamano-parcela__medida">
                                            {`${(p.cols * MECATE_LADO_M).toLocaleString('es-MX')} × ${(p.filas * MECATE_LADO_M).toLocaleString('es-MX')} m · `
                                                + textoArea(ha * 10000)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <p className="tamano-parcela__nota">Elige uno y toca el mapa donde va el centro de tu parcela.</p>
                        {presetElegido && (
                            <Boton variante="claro" tam="sm" onClick={() => { onElegirPreset?.(null); setHojaTamano(false); }}>
                                Mejor trazar a mano
                            </Boton>
                        )}
                    </div>
                </HojaPaso>
                {/* Los de solo icono llevan su nombre en un Warm Tooltip
                    (bits/): al pasar el ratón, o con un toque largo en el
                    teléfono. Ocultos —no grises— cuando no aplican: un botón
                    inerte solo ocupa sitio (la fila tiene presupuesto de 5). */}
                {puedeDeshacer && !moviendo && !rotando && !ajustandoRejilla && (
                    <AccionIcono icono={arrowUndoOutline} etiqueta="Deshacer" onClick={onDeshacer} />
                )}
                {puedeRehacer && !moviendo && !rotando && !ajustandoRejilla && (
                    <AccionIcono icono={arrowRedoOutline} etiqueta="Rehacer" onClick={onRehacer} />
                )}
                {/* Mover/Rotar/Ajustar rejilla: tres modos excluyentes en UN
                    botón con menú; armado uno, ese botón es su "Listo". */}
                {cerrado && !moviendo && !rotando && !ajustandoRejilla && (
                    <AccionIcono
                        icono={moveOutline}
                        etiqueta="Editar el trazo: mover, rotar o ajustar la rejilla"
                        // SIEMPRE disponible con el trazo cerrado, también
                        // si está donde no se puede: moverlo o rotarlo es
                        // justo como se saca de ahí. Estaba atado a
                        // `puedeCerrar` y un trazo sobre una calle quedaba
                        // atrapado (reportado). Lo que no se puede es
                        // DIMENSIONAR (el botón de al lado), y el backend lo
                        // rechaza igual (409, gis/suelo_urbano.py): no hay
                        // bypass por aquí.
                        disabled={vertices.length < 3}
                        onClick={() => presentActionSheet({
                            header: 'Editar el trazo',
                            buttons: [
                                { text: 'Mover', icon: moveOutline, handler: onAlternarMover },
                                { text: 'Rotar', icon: syncOutline, handler: onAlternarRotar },
                                { text: 'Ajustar rejilla', icon: compassOutline, handler: onAlternarAjustarRejilla },
                                { text: 'Cancelar', role: 'cancel' },
                            ],
                        })}
                    />
                )}
                {moviendo && (
                    <AccionIcono activo icono={checkmarkCircleOutline} etiqueta="Listo, terminar de mover" onClick={onAlternarMover} />
                )}
                {rotando && (
                    <AccionIcono activo icono={checkmarkCircleOutline} etiqueta="Listo, terminar de rotar" onClick={onAlternarRotar} />
                )}
                {ajustandoRejilla && (
                    <AccionIcono activo icono={checkmarkCircleOutline} etiqueta="Listo, terminar de ajustar la rejilla" onClick={onAlternarAjustarRejilla} />
                )}
                {ajustandoRejilla && (
                    <AccionIcono icono={syncOutline} etiqueta="Ajuste automático de la rejilla" onClick={onAjusteAutomatico} />
                )}
                {ajustandoRejilla && (
                    <AccionIcono icono={shuffleOutline} etiqueta="Experimental: prueba un ángulo al azar" onClick={onAjusteAleatorio} />
                )}
                {/* "Unir el trazo" (no "Cerrar": se leía como cerrar la
                    ventana, junto a "Salir") y luego "Dimensionar" (no
                    "Guardar": abre el formulario, no guarda nada). */}
                <Boton
                    tam="sm"
                    destacado
                    icono={checkmarkCircleOutline}
                    disabled={!puedeCerrar || modoArmado}
                    {...(porQueNoSePuede
                        ? { title: porQueNoSePuede, 'aria-label': porQueNoSePuede }
                        : {})}
                    onClick={onCerrar}
                >
                    {cerrado ? 'Dimensionar' : 'Unir el trazo'}
                </Boton>
            </div>
            </div>
        </div>
        </>
    );
};

export default TrazadoPanel;
