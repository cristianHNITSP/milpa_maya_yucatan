import { useRef, useEffect, useState } from 'react';
import { IonButton, IonIcon, IonNote } from '@ionic/react';
import { arrowUndoOutline, checkmarkCircleOutline, closeOutline, warningOutline } from 'ionicons/icons';
import { areaPoligonoM2, textoMecates, textoArea, mecatesDe, MECATE_LADO_M, MAX_MECATES_PARCELA } from '../utils/mecates';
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
const TrazadoPanel = ({ vertices, cerrado, invalido, onDeshacer, onCerrar, onCancelar, onTopeCambia }) => {
    const area = vertices.length >= 3 && !invalido ? areaPoligonoM2(vertices) : 0;
    // Demasiado grande para ser una parcela (ver MAX_MECATES_PARCELA). Se trata
    // igual que el contorno cruzado: se avisa y NO se deja cerrar, en vez de
    // aceptar una superficie que después rompe el dimensionamiento.
    const demasiadoGrande = mecatesDe(area) > MAX_MECATES_PARCELA;
    const puedeCerrar = vertices.length >= 3 && !invalido && !demasiadoGrande;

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
    else if (vertices.length === 0) ayuda = `Un mecate son ${MECATE_LADO_M} × ${MECATE_LADO_M} metros`;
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
                <IonButton
                    fill="clear"
                    size="small"
                    color="medium"
                    disabled={vertices.length === 0}
                    onClick={onDeshacer}
                >
                    <IonIcon slot="start" icon={arrowUndoOutline} />
                    Deshacer
                </IonButton>
                {/* `fill` según la piel: en iOS un botón de barra es texto en
                    azul (el peso lo marca como principal, ver el CSS); en
                    Material el relleno sólido es su forma de señalar la acción
                    por defecto. */}
                <IonButton
                    fill={esModoIOS() ? 'clear' : 'solid'}
                    size="small"
                    disabled={!puedeCerrar}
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
