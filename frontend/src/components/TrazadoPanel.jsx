import { useRef, useEffect, useState } from 'react';
import { IonButton, IonIcon, IonNote, useIonActionSheet } from '@ionic/react';
import {
    arrowUndoOutline, arrowRedoOutline, checkmarkCircleOutline, closeOutline, compassOutline, gridOutline,
    moveOutline, shuffleOutline, syncOutline, warningOutline,
} from 'ionicons/icons';
import {
    areaPoligonoM2, textoMecates, textoArea, mecatesDe, MECATE_LADO_M, MAX_MECATES_PARCELA,
    PRESETS_TAMANO_PARCELA,
} from '../utils/mecates';
import { esModoIOS } from '../utils/platform';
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
const TrazadoPanel = ({
    vertices, cerrado, invalido, onDeshacer, onCerrar, onCancelar, onTopeCambia,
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
}) => {
    const [presentActionSheet] = useIonActionSheet();
    const area = vertices.length >= 3 && !invalido ? areaPoligonoM2(vertices) : 0;
    // Demasiado grande para ser una parcela (ver MAX_MECATES_PARCELA). Se trata
    // igual que el contorno cruzado: se avisa y NO se deja cerrar, en vez de
    // aceptar una superficie que después rompe el dimensionamiento.
    const demasiadoGrande = mecatesDe(area) > MAX_MECATES_PARCELA;
    const puedeCerrar = vertices.length >= 3 && !invalido && !demasiadoGrande;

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
    else if (demasiadoGrande) titulo = 'Área demasiado grande';
    // Con un tamaño elegido, el toque coloca la parcela entera de una — ya
    // no se trata de ir marcando esquinas.
    else if (vertices.length === 0 && presetElegido) titulo = 'Toca el mapa para colocar tu parcela';
    else if (vertices.length === 0) titulo = 'Toca las esquinas de tu parcela';
    else if (vertices.length < 3) titulo = `${vertices.length} de 3 esquinas mínimo`;
    else titulo = textoMecates(area);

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
            const r = cont.getBoundingClientRect();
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
        return () => ro.disconnect();
    }, []);

    // Qué pista dar debajo de la cifra. Una sola variable en vez de cuatro
    // bloques condicionales: así siempre ocupa la MISMA ranura y el panel no
    // cambia de alto según el estado.
    let ayuda;
    if (invalido) ayuda = 'Los lados no pueden cruzarse';
    else if (demasiadoGrande) ayuda = `Máximo ${MAX_MECATES_PARCELA.toLocaleString('es-MX')} mecates`;
    else if (vertices.length === 0 && presetElegido) {
        ayuda = `${presetElegido.mecates} mecate${presetElegido.mecates === 1 ? '' : 's'} (${presetElegido.cols}×${presetElegido.filas})`;
    } else if (vertices.length === 0) ayuda = `Un mecate son ${MECATE_LADO_M} × ${MECATE_LADO_M} metros`;
    // "Unir el trazo" y no "cerrar": ver el botón, más abajo.
    else if (!cerrado && vertices.length >= 3) ayuda = 'Toca la primera esquina para unir el trazo';
    else ayuda = '\u00A0';

    return (
        // SIN `lq-sheet`: esa clase la neutraliza `theme/ios-overlays.css` en
        // `html.ios` (§14.5), y con más especificidad que cualquier regla
        // propia — el panel se quedaba SIN entrada en iOS (medido:
        // `animation: none`). Como aquí no hay transición nativa a la que
        // ceder —este overlay lo monta la página, no Ionic—, la entrada la
        // pone `map-modo-entra` en pages/MapPage.css, que corre en las dos
        // pieles. Mismo gesto que describía lq-sheet: escala desde el borde
        // inferior, sin `translate` (§1.4).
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
                {/* El icono se dibuja SIEMPRE y se oculta con `visibility`
                    cuando no hay nada que avisar, en vez de montarse y
                    desmontarse: así su hueco está siempre reservado y el panel
                    no crece 20 px de golpe al aparecer la alerta. Con
                    `visibility: hidden` sigue sin leerse por lectores de
                    pantalla ni recibir toques. */}
                <IonIcon
                    className={`trazado-panel__alerta${invalido || demasiadoGrande ? '' : ' trazado-panel__alerta--vacia'}`}
                    icon={warningOutline}
                    color="danger"
                    aria-hidden="true"
                />
                <span
                    // `key` con el propio texto: al cambiar la medida React
                    // monta un nodo nuevo y la animación de pulso (ver el CSS)
                    // vuelve a correr. Sin esto la animación solo se veía la
                    // primera vez y los cambios siguientes eran saltos secos.
                    key={titulo}
                    className={`trazado-panel__cifra${vertices.length >= 3 && !invalido && !demasiadoGrande ? '' : ' trazado-panel__cifra--guia'}`}
                    // La medida cambia con cada toque y el usuario puede no
                    // estar mirando el panel: `polite` hace que el lector de
                    // pantalla la anuncie sin interrumpir lo que esté leyendo.
                    aria-live="polite"
                >
                    {titulo}
                </span>
                {/* Ranura de área y ranura de ayuda: SIEMPRE presentes, aunque
                    estén vacías. Antes se montaban y desmontaban según el
                    estado y el panel crecía y encogía en cada toque —dando
                    tumbos justo mientras el usuario intenta apuntar a una
                    esquina—. Reservando el hueco, el texto cambia dentro pero
                    la caja no se mueve. */}
                {/* El área solo se enseña si DICE ALGO DISTINTO de la cifra
                    de arriba. En parcelas pequeñas `textoMecates` ya devuelve
                    metros cuadrados, así que salía el mismo "170 m²" dos veces
                    seguidas — se leía como un fallo, no como dos datos. */}
                <IonNote className="trazado-panel__area">
                    {area > 0 && !demasiadoGrande && textoArea(area) !== titulo
                        ? textoArea(area)
                        : '\u00A0'}
                </IonNote>
                <IonNote className="trazado-panel__ayuda">{ayuda}</IonNote>
            </div>

            <div className="trazado-panel__acciones">
                {/* "Salir" y no "Cancelar": es la palabra que usa el resto de
                    la app para abandonar algo (ver useLogoutConfirm). */}
                <IonButton fill="clear" size="small" color="medium" onClick={onCancelar}>
                    <IonIcon slot="start" icon={closeOutline} />
                    Salir
                </IonButton>
                {/* Colocar la parcela de un toque por tamaño en mecates, en vez
                    de trazarla a mano — solo tiene sentido ANTES de la primera
                    esquina: en cuanto hay algo trazado (a mano o por preset ya
                    colocado) esto desaparece, no hay nada que "elegir" encima
                    de un contorno que ya existe. */}
                {vertices.length === 0 && !cerrado && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        onClick={() => presentActionSheet({
                            header: 'Tamaño de la parcela',
                            buttons: [
                                ...PRESETS_TAMANO_PARCELA.map((p) => ({
                                    text: `${p.mecates} mecate${p.mecates === 1 ? '' : 's'} (${p.cols}×${p.filas})`,
                                    handler: () => onElegirPreset?.(p),
                                })),
                                // Distinto de "Cancelar" (ese solo cierra el
                                // menú sin tocar nada): esto vuelve al trazado
                                // a mano si ya había un tamaño elegido.
                                ...(presetElegido
                                    ? [{ text: 'Trazar a mano', role: 'destructive', handler: () => onElegirPreset?.(null) }]
                                    : []),
                                { text: 'Cancelar', role: 'cancel' },
                            ],
                        })}
                    >
                        {/* "Tamaño" y no "Elegir/Cambiar tamaño": la fila ya
                            tiene hasta 4 botones en algunos estados (ver el
                            comentario de ancho en TrazadoPanel.css) — cuanto
                            más corta la etiqueta, menos aprieta a las demás.
                            El estado (elegir vs. cambiar) ya lo dice el
                            título/ayuda de arriba. */}
                        <IonIcon slot="start" icon={gridOutline} />
                        Tamaño
                    </IonButton>
                )}
                {/* Oculto (no solo deshabilitado) sin nada que deshacer NI
                    mientras Mover/Rotar/Ajustar rejilla está armado — antes
                    se quedaba visible-pero-gris en esos tres modos, y sumado
                    a "Automático"/"Aleatorio" desbordaba la fila (reportado
                    con el HTML: hasta 6 acciones a la vez). Mismo criterio
                    que ya se aplicaba a Mover/Rotar entre sí: un botón
                    inerte solo ocupa sitio sin decir nada útil.
                    Solo-icono SIEMPRE (no solo en pantalla angosta,
                    `.trazado-panel__accion-icono`): con hasta 5 acciones
                    posibles a la vez (Salir/Deshacer/Rehacer/Mover o
                    Rotar/Dimensionar), mantenerlas compactas de forma
                    constante es más predecible que alternar por ancho de
                    pantalla. */}
                {puedeDeshacer && !moviendo && !rotando && !ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        className="trazado-panel__accion-icono"
                        onClick={onDeshacer}
                        aria-label="Deshacer"
                        title="Deshacer"
                    >
                        <IonIcon slot="start" icon={arrowUndoOutline} />
                    </IonButton>
                )}
                {puedeRehacer && !moviendo && !rotando && !ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        className="trazado-panel__accion-icono"
                        onClick={onRehacer}
                        aria-label="Rehacer"
                        title="Rehacer"
                    >
                        <IonIcon slot="start" icon={arrowRedoOutline} />
                    </IonButton>
                )}
                {/* Mover el trazo entero: solo tiene sentido sobre un contorno
                    YA cerrado y válido — abierto o cruzado no hay nada que
                    trasladar todavía. El propio botón alterna el modo (armar/
                    desarmar); el arrastre en sí lo maneja MapPage.jsx sobre el
                    lienzo del mapa.

                    Oculto (no solo deshabilitado) mientras se está ROTANDO:
                    los dos modos son mutuamente excluyentes (ver
                    MapPage.jsx) y un botón inerte aquí solo ocuparía sitio
                    sin decir nada útil — mismo criterio que Deshacer/
                    Rehacer, que también desaparecen en vez de quedarse
                    deshabilitados.

                    ── Tres botones sueltos, o uno con menú ────────────────
                    Mover/Rotar/Ajustar rejilla son tres modos mutuamente
                    excluyentes. Mientras NINGUNO está armado, mostrar los
                    tres a la vez llevaba la fila a 6 acciones — más de las
                    5 que el panel tiene presupuestadas (ver el comentario
                    de ancho en TrazadoPanel.css) y se desbordaba, sobre
                    todo notorio durante la animación de ajuste del ancho
                    (reportado con el HTML de la barra: 6 botones a la vez).
                    Con NINGUNO armado se colapsan en UN botón que abre un
                    menú (mismo `presentActionSheet` que ya usa "Tamaño"
                    más arriba) — la fila vuelve a las 5 de siempre. En
                    cuanto se arma uno, ese botón se PARTE en su versión
                    "Listo" propia (mismo patrón visual de antes), porque
                    ahí ya no hace falta el menú — solo terminar el que está
                    activo. */}
                {/* ── `title` ADEMÁS de `aria-label` ────────────────────
                    Los botones de solo icono de esta fila llevaban su nombre
                    únicamente en `aria-label`. En el DOM servido eso no
                    siempre queda a la vista —Ionic reparte los atributos
                    entre el host y su botón nativo—, y el resultado es un
                    control sin ninguna pista de qué hace: se reportó
                    pegando el elemento tal cual, un `<button
                    class="button-native">` con los slots vacíos y nada más.
                    Con `title` el nombre está en el propio elemento y, de
                    paso, el escritorio enseña el globo al pasar por encima,
                    que es lo que un icono suelto necesita. */}
                {cerrado && !moviendo && !rotando && !ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        className="trazado-panel__accion-icono"
                        disabled={!puedeCerrar}
                        aria-label="Editar el trazo: mover, rotar o ajustar la rejilla"
                        title="Editar el trazo: mover, rotar o ajustar la rejilla"
                        onClick={() => presentActionSheet({
                            header: 'Editar el trazo',
                            buttons: [
                                { text: 'Mover', icon: moveOutline, handler: onAlternarMover },
                                { text: 'Rotar', icon: syncOutline, handler: onAlternarRotar },
                                { text: 'Ajustar rejilla', icon: compassOutline, handler: onAlternarAjustarRejilla },
                                { text: 'Cancelar', role: 'cancel' },
                            ],
                        })}
                    >
                        <IonIcon slot="start" icon={moveOutline} />
                    </IonButton>
                )}
                {moviendo && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="primary"
                        className="trazado-panel__accion-icono"
                        onClick={onAlternarMover}
                        aria-pressed="true"
                        aria-label="Listo, terminar de mover"
                        title="Listo, terminar de mover"
                    >
                        <IonIcon slot="start" icon={checkmarkCircleOutline} />
                    </IonButton>
                )}
                {rotando && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="primary"
                        className="trazado-panel__accion-icono"
                        onClick={onAlternarRotar}
                        aria-pressed="true"
                        aria-label="Listo, terminar de rotar"
                        title="Listo, terminar de rotar"
                    >
                        <IonIcon slot="start" icon={checkmarkCircleOutline} />
                    </IonButton>
                )}
                {ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="primary"
                        className="trazado-panel__accion-icono"
                        onClick={onAlternarAjustarRejilla}
                        aria-pressed="true"
                        aria-label="Listo, terminar de ajustar la rejilla"
                        title="Listo, terminar de ajustar la rejilla"
                    >
                        <IonIcon slot="start" icon={checkmarkCircleOutline} />
                    </IonButton>
                )}
                {/* Acciones de un solo toque, SOLO mientras "Ajustar
                    rejilla" está armado: no hace falta arrastrar para
                    llegar a un ángulo razonable. Solo-icono, NO con texto:
                    con Salir + estas dos + Ajustar rejilla (Listo) +
                    Dimensionar ya son 5 acciones a la vez, y con etiqueta
                    completa desbordaban la fila (reportado con el HTML de
                    la barra armada). Mismo criterio de compactación que
                    Deshacer/Rehacer/Mover/Rotar — el nombre sigue
                    disponible por `aria-label`. */}
                {ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        className="trazado-panel__accion-icono"
                        onClick={onAjusteAutomatico}
                        aria-label="Ajuste automático de la rejilla"
                        title="Ajuste automático de la rejilla"
                    >
                        <IonIcon slot="start" icon={syncOutline} />
                    </IonButton>
                )}
                {ajustandoRejilla && (
                    <IonButton
                        fill="clear"
                        size="small"
                        color="medium"
                        className="trazado-panel__accion-icono"
                        onClick={onAjusteAleatorio}
                        aria-label="Ángulo aleatorio (experimental)"
                        // Experimental — pedido explícito para probar, no
                        // una promesa de que se quede tal cual.
                        title="Experimental: prueba un ángulo al azar"
                    >
                        <IonIcon slot="start" icon={shuffleOutline} />
                    </IonButton>
                )}
                {/* `fill` según la piel: en iOS un botón de barra es texto en
                    azul (el peso lo marca como principal, ver el CSS); en
                    Material el relleno sólido es su forma de señalar la acción
                    por defecto. */}
                <IonButton
                    fill={esModoIOS() ? 'clear' : 'solid'}
                    size="small"
                    // `modoArmado`: ver arriba. El `title`/`aria-label` dice
                    // POR QUÉ está apagado — un botón gris sin motivo es el
                    // mismo callejón sin salida que ya se corrigió en otras
                    // pantallas.
                    disabled={!puedeCerrar || modoArmado}
                    // Esparcido y no `title={porQueNoSePuede}`: IonButton es
                    // un componente web y reenvía la prop al botón nativo,
                    // así que un `undefined` acababa en el DOM como
                    // `title="undefined"` —visto en la verificación— y el
                    // navegador enseñaba un globo que decía "undefined".
                    {...(porQueNoSePuede
                        ? { title: porQueNoSePuede, 'aria-label': porQueNoSePuede }
                        : {})}
                    onClick={onCerrar}
                >
                    <IonIcon slot="start" icon={checkmarkCircleOutline} />
                    {/* "Dimensionar" y no "Guardar": este botón no guarda
                        nada por sí mismo, abre el formulario que lleva al
                        cálculo del sistema (ver MapPage.jsx: onCerrar solo
                        hace `setFormAbierto(true)`) — el guardado real, si el
                        usuario lo pide, es un paso aparte dentro de ese
                        formulario (NuevaParcelaModal.jsx, que sí dice
                        "Guardar"). Con la acción principal del mapa ya
                        abierta al invitado, la palabra "Guardar" aquí
                        prometía algo que un invitado no puede hacer todavía
                        en este punto del flujo. */}
                    {/* "Unir el trazo" y no "Cerrar". Se reportó: "este
                        mensaje de cerrar no se entiende, ¿cerrar qué?" — y con
                        razón, por dos motivos a la vez. Uno: "cerrar" es lo que
                        se le hace a una ventana, no a una línea, así que se
                        leía como "salir de aquí". Dos: justo al lado hay un
                        botón que se llama "Salir", o sea que las dos palabras
                        que más se parecían hacían cosas opuestas.

                        "Unir" dice lo que de verdad pasa: la última esquina se
                        junta con la primera y el contorno queda cerrado. Es
                        además lo mismo que dice la pista de arriba, con las
                        mismas palabras. */}
                    {cerrado ? 'Dimensionar' : 'Unir el trazo'}
                </IonButton>
            </div>
            </div>
        </div>
    );
};

export default TrazadoPanel;
