import { useState, useEffect, useRef } from 'react';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonList,
    IonListHeader,
    IonItem,
    IonIcon,
    IonLabel,
    IonNote,
    IonToggle,
    IonRange,
    IonAccordion,
    IonAccordionGroup,
    IonSegment,
    IonSegmentButton,
} from '@ionic/react';
import { leafOutline, layersOutline, optionsOutline, checkmarkOutline, rainyOutline } from 'ionicons/icons';
import { ESTILOS_DOSEL, obtenerEstiloDosel, establecerEstiloDosel, onCambioEstiloDosel } from '../utils/doselEstilo';
import {
    obtenerRasterCapa,
    establecerActivo as establecerRasterActivo,
    establecerOpacidad as establecerRasterOpacidad,
    onCambioRasterCapa,
} from '../utils/rasterCapaEstilo';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, establecerLluviaActiva, onCambioLluviaActiva } from '../utils/lluviaEstilo';
import { MODOS_LLUVIA, obtenerLluviaModo, establecerLluviaModo, onCambioLluviaModo } from '../utils/lluviaModo';
import { doselEstaCaido, onCapaCaida } from '../utils/avisoCapaCaida';
import './PreferenciasMenu.css';

// Etiquetas del selector de modo — ver utils/lluviaModo.js para qué
// significa cada uno. Aparte porque el mismo texto no cabía en el ancho de
// un IonSegmentButton sin envolverse feo.
const ETIQUETAS_MODO_LLUVIA = {
    ambas: 'Ambas',
    '3d': 'En el suelo',
    pantalla: 'En pantalla',
};

/**
 * Vegetación + capas de datos GIS del mapa, en un MODAL de Ionic.
 *
 * ── Por qué modal y no pantalla con ruta propia ─────────────────────────────
 *
 * Estuvo un tiempo como pantalla navegable (`/ajustes-mapa`) dentro del outlet
 * de pestañas, y dio problemas de raíz que no compensaban:
 *
 *   · Ionic NO marcaba como oculta la página inactiva (medido: dos `.ion-page`
 *     en el área principal, cero con `ion-page-hidden`), porque esa ruta no era
 *     una pestaña sino una pantalla apilada dentro del outlet de pestañas. Con
 *     el contenedor de página transparente por defecto, se veía el mapa A
 *     TRAVÉS de los ajustes.
 *   · En escritorio la transición arrastraba el armazón entero, barra lateral
 *     incluida.
 *   · Cada pulsación de la fila apilaba otra copia de la pantalla.
 *
 * Sacar la ruta fuera del outlet de pestañas tampoco valía: rompía la pastilla
 * deslizante de la barra (TabPill.jsx da por hecho que ese árbol no se
 * desmonta). Un modal no tiene ninguno de esos problemas —no toca el router, no
 * convive con otra página, no se apila— y es además el mismo gesto que ya usan
 * "Acerca de" y "Descargas para trabajar sin internet" desde este mismo panel.
 *
 * Vocabulario de dosel/evapotranspiración/nivel freático no es de uso diario:
 * sigue fuera del flujo principal de Preferencias.
 */
const AjustesMapaModal = ({ isOpen, onDidDismiss }) => {
    // Se suscribe (no lee una sola vez): el mismo valor puede cambiar desde
    // otra pestaña/ventana (localStorage compartido) y así el check no queda
    // desactualizado.
    const [estiloDosel, setEstiloDosel] = useState(obtenerEstiloDosel);
    useEffect(() => onCambioEstiloDosel(setEstiloDosel), []);

    const [rasterCapa, setRasterCapa] = useState(obtenerRasterCapa);
    useEffect(() => onCambioRasterCapa(setRasterCapa), []);

    const [lluviaActiva, setLluviaActiva] = useState(obtenerLluviaActiva);
    useEffect(() => onCambioLluviaActiva(setLluviaActiva), []);
    const [lluviaModo, setLluviaModo] = useState(obtenerLluviaModo);
    useEffect(() => onCambioLluviaModo(setLluviaModo), []);

    // Los tres estilos de vegetación salen del MISMO archivo
    // (`31_dosel.pmtiles`, ver utils/dosel.js) — si no responde, ninguno de
    // los tres funciona, así que se deshabilitan los tres en vez de dejar
    // elegible una opción que se sabe de antemano que no va a cargar.
    // Reportado tal cual: "invalida las opciones que no pueden entrar,
    // déjalas disabled [...] y que no se puedan forzar".
    const [doselCaido, setDoselCaido] = useState(doselEstaCaido);
    useEffect(() => onCapaCaida(() => setDoselCaido(doselEstaCaido())), []);

    // Los dos acordeones de abajo (capa de datos, lluvia) van CONTROLADOS
    // por su interruptor, no por sí mismos — ver el porqué largo junto a
    // cada uno. `ion-accordion` de fábrica alterna con tocar CUALQUIER
    // parte de su `slot="header"` (`onClick: () => this.toggleExpanded()`
    // en accordion.js, en un div DENTRO de su propio shadow root que
    // envuelve el slot entero), y eso pasa aunque el interruptor esté
    // apagado. Reportado tal cual, dos veces: "aunque la capa no esté
    // activa [se puede] extender el acordeón... no está correctamente
    // validado".
    //
    // ── Los DOS intentos que no sirvieron (comprobados con Playwright,
    // no a ojo — cada uno se dio por bueno una vez y se reportó roto
    // después) ──────────────────────────────────────────────────────────
    //
    //   1. `stopPropagation` en el `onClick` de React del header: no
    //      sirve porque el div de Ionic que alterna el acordeón vive
    //      DENTRO de su shadow root, un ANCESTRO real del `slot="header"`
    //      — React delega sus eventos sintéticos desde la raíz de la app,
    //      mucho más arriba en el árbol real, así que para cuando React
    //      llega a despachar nuestro `onClick`, el div de Ionic (que
    //      escucha el clic NATIVO, en fase de burbuja, mucho antes) ya
    //      alternó el acordeón.
    //   2. Revertir `value` a mano en el `ionChange` del grupo (que SÍ se
    //      dispara, confirmado con logs): entra en carrera con la propia
    //      animación de Ionic (transición CSS de 300ms en
    //      `accordion.md.css`) — pedir el colapso mientras la apertura
    //      sigue en curso deja al acordeón atascado a medio camino
    //      (`accordion-expanding` para siempre, o resolviendo igual a
    //      `accordion-expanded`, según cuánto se esperara antes de
    //      revertir). Ponerle un retraso fijo (350ms) para dejar que la
    //      apertura TERMINE antes de pedir el colapso tampoco alcanzó:
    //      Ionic seguía sin completar esa segunda transición
    //      (`accordion-collapsing` atascado, comprobado hasta 4s
    //      después) — probablemente porque `collapseAccordion()` calcula
    //      el alto de partida a partir de un `contentEl.offsetHeight` que
    //      la transición anterior, interrumpida, había dejado en un
    //      estado intermedio.
    //
    // ── La que sí funciona ───────────────────────────────────────────────
    //
    // En vez de reaccionar DESPUÉS de que el clic ya disparó algo, se
    // corta el clic ANTES de que le llegue al div de Ionic — con un
    // listener NATIVO (no de React) en fase de CAPTURA, puesto en el
    // propio `<ion-accordion>` (el host, un ANCESTRO del div de Ionic en
    // el árbol compuesto). La fase de captura visita a los ancestros de
    // afuera hacia adentro ANTES de que el evento llegue a su objetivo —
    // así que un listener de captura en `ion-accordion` corre ANTES de
    // que el evento entre siquiera a su shadow root, mucho antes del div
    // que alterna el acordeón (que escucha en burbuja, la fase que viene
    // después). `stopPropagation()` ahí corta el evento en seco: el div
    // de Ionic nunca llega a verlo, así que `toggleExpanded()` nunca
    // corre, y sin eso no hay ninguna animación que revertir ni con la
    // que pelear.
    //
    // OJO: el interruptor está DENTRO del mismo header que se bloquea, así
    // que `stopPropagation()` en fase de captura también le corta el paso
    // A ÉL si no se distingue — comprobado: la primera versión de esto
    // bloqueaba el header entero sin mirar el objetivo, y el interruptor
    // se quedaba sin ninguna forma de prenderse. Por eso cada listener
    // primero revisa con `composedPath()` si el clic cayó dentro del
    // propio `ion-toggle` (ver `cayoEnElInterruptor`) y, si es así, lo
    // deja pasar igual — solo se corta cuando el clic fue a CUALQUIER
    // OTRA parte del header.
    //
    // Un `useRef` + `useEffect` normal (la primera versión de esto) se
    // quedó pegado en el elemento SIEMPRE null: `IonModal` sin
    // `keepContentsMounted` no monta su contenido en el DOM mientras está
    // cerrado, así que el efecto —que solo corre al montar el componente
    // o cuando cambia `rasterCapa.activo`— agarraba la ref ANTES de que
    // el acordeón existiera de verdad, y nunca volvía a correr cuando por
    // fin se abría el modal. Comprobado con Playwright: el listener nunca
    // llegó a agregarse.
    //
    // Una ref de CALLBACK sí sirve, porque React la llama exactamente
    // cuando el nodo aparece/desaparece del DOM —sin importar CUÁNDO
    // pasa eso—, no solo al montar el componente. El "valor más
    // reciente" de `activo` se guarda aparte (`rasterActivoRef`/
    // `lluviaActivoRef`) porque el propio callback de la ref solo corre
    // una vez por aparición del nodo, no en cada render — sin esto, el
    // listener se quedaría leyendo para siempre el valor de `activo` del
    // instante en que el acordeón se montó.
    const rasterActivoRef = useRef(rasterCapa.activo);
    useEffect(() => { rasterActivoRef.current = rasterCapa.activo; }, [rasterCapa.activo]);
    const lluviaActivoRef = useRef(lluviaActiva);
    useEffect(() => { lluviaActivoRef.current = lluviaActiva; }, [lluviaActiva]);

    // El interruptor está DENTRO del mismo header que se bloquea, así que
    // hace falta distinguir "el clic cayó en el interruptor" (dejarlo
    // pasar, es la única forma de prender la capa) de "el clic cayó en
    // cualquier otra parte del header" (bloquearlo). La primera versión de
    // esto bloqueaba TODO el header sin distinguir, y el interruptor se
    // quedaba sin forma de prenderse — comprobado con Playwright:
    // `toggle.click()` ya no cambiaba nada. `composedPath()` trae la ruta
    // completa del evento, atravesando shadow roots, así que encuentra el
    // `ion-toggle` aunque el clic haya caído en un nodo de SU PROPIO
    // interior (el riel, la bolita).
    const cayoEnElInterruptor = (ev) =>
        (ev.composedPath?.() ?? [ev.target]).some((n) => n?.tagName === 'ION-TOGGLE');

    const asignarAccordionRaster = (el) => {
        if (!el) return;
        el.addEventListener('click', (ev) => {
            if (!rasterActivoRef.current && !cayoEnElInterruptor(ev)) ev.stopPropagation();
        }, true);
    };
    const asignarAccordionLluvia = (el) => {
        if (!el) return;
        el.addEventListener('click', (ev) => {
            if (!lluviaActivoRef.current && !cayoEnElInterruptor(ev)) ev.stopPropagation();
        }, true);
    };

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Ajustes del mapa</IonTitle>
                    <IonButtons slot="end">
                        {/* "Listo" y no un botón atrás: esto ya no es una
                            pantalla de navegación, es una hoja que se cierra.
                            Es además la misma palabra que cierra Preferencias. */}
                        <IonButton onClick={onDidDismiss}>Listo</IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent className="prefs-content">
                {/* ── Vegetación (mapa) ───────────────────────────────── */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>
                            Vegetación en el mapa
                            {doselCaido && (
                                <IonNote className="prefs-hint" color="danger">
                                    No disponible ahora mismo — el servidor no tiene este dato.
                                </IonNote>
                            )}
                        </IonLabel>
                    </IonListHeader>

                    {ESTILOS_DOSEL.map((e, i) => (
                        <IonItem
                            key={e.valor}
                            button={!doselCaido}
                            disabled={doselCaido}
                            detail={false}
                            lines={i === ESTILOS_DOSEL.length - 1 ? 'none' : 'full'}
                            onClick={() => { if (!doselCaido) establecerEstiloDosel(e.valor); }}
                        >
                            <IonIcon
                                slot="start"
                                icon={leafOutline}
                                color={estiloDosel === e.valor ? 'primary' : 'medium'}
                                aria-hidden="true"
                            />
                            <IonLabel>
                                {e.label}
                                <IonNote className="prefs-hint">{e.detalle}</IonNote>
                            </IonLabel>
                            {estiloDosel === e.valor && (
                                <IonIcon slot="end" icon={checkmarkOutline} color="primary" aria-hidden="true" />
                            )}
                        </IonItem>
                    ))}
                </IonList>

                {/* ── Capas de datos GIS (mapa) ───────────────────────── */}
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Capas de datos</IonLabel>
                    </IonListHeader>

                    {/* IonAccordion y no un `&&` que monta y desmonta: el
                        control de opacidad aparecía y desaparecía de golpe,
                        dando un salto en la lista. El acordeón lo despliega con
                        la animación de la plataforma, que es lo que se espera
                        cuando un ajuste revela sus opciones.

                        Va CONTROLADO por `rasterCapa.activo`: quien manda es
                        el interruptor, no el acordeón — ver el porqué largo
                        (con los dos intentos que no sirvieron) junto a
                        `useBloqueoAcordeon`, arriba del todo. */}
                    <IonAccordionGroup value={rasterCapa.activo ? 'opacidad' : undefined}>
                        <IonAccordion ref={asignarAccordionRaster} value="opacidad">
                            <IonItem
                                slot="header"
                                lines={rasterCapa.activo ? 'full' : 'none'}
                            >
                                <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                                <IonToggle
                                    checked={rasterCapa.activo}
                                    onIonChange={(e) => establecerRasterActivo(e.detail.checked)}
                                >
                                    <IonLabel>
                                        Mostrar capa de datos
                                        <IonNote className="prefs-hint">
                                            Pinta datos de clima y suelo sobre el mapa.
                                        </IonNote>
                                    </IonLabel>
                                </IonToggle>
                            </IonItem>

                            {/* Solo activo/opacidad aquí — QUÉ variable ver ya
                                se elige desde el propio mapa (botón "Capas de
                                datos" de la columna de controles). Tenerlo
                                también aquí era el mismo control por partida
                                doble. */}
                            <div slot="content">
                                <IonItem lines="none">
                                    <IonIcon slot="start" icon={optionsOutline} color="medium" aria-hidden="true" />
                                    <IonRange
                                        aria-label="Opacidad de la capa de datos"
                                        min={10}
                                        max={80}
                                        step={5}
                                        snaps
                                        /* Sin `pin`: su burbuja es un círculo de
                                           tamaño fijo en Material y el
                                           porcentaje se le sale. El valor va en
                                           la etiqueta de la derecha, siempre
                                           visible. Ver el comentario largo en
                                           PreferenciasMenu.jsx. */
                                        value={Math.round(rasterCapa.opacidad * 100)}
                                        onIonInput={(e) => establecerRasterOpacidad(e.detail.value / 100)}
                                    >
                                        <IonLabel slot="start" style={{ fontSize: '0.75rem' }}>Opacidad</IonLabel>
                                        <IonLabel slot="end" className="prefs-escala-valor">
                                            {Math.round(rasterCapa.opacidad * 100)}%
                                        </IonLabel>
                                    </IonRange>
                                </IonItem>
                            </div>
                        </IonAccordion>
                    </IonAccordionGroup>
                </IonList>

                {/* ── Lluvia animada (mapa) ───────────────────────────── */}
                {/* Descartada — LLUVIA_HABILITADA en utils/lluviaEstilo.js.
                    Ninguna ronda de rediseño (ondas 3D, luego tsParticles +
                    sombra CSS) convenció, así que en vez de dejar un
                    interruptor que enciende algo a medio pulir, la sección
                    entera desaparece: inaccesible desde la UI, no solo
                    apagada por defecto. */}
                {LLUVIA_HABILITADA && <IonList inset>
                    <IonListHeader>
                        <IonLabel>Lluvia animada</IonLabel>
                    </IonListHeader>
                    {/* Mismo criterio que la capa de datos de arriba: el
                        acordeón lo controla el propio interruptor (ver
                        `useBloqueoAcordeon`, arriba del todo). */}
                    <IonAccordionGroup value={lluviaActiva ? 'modo' : undefined}>
                        <IonAccordion ref={asignarAccordionLluvia} value="modo">
                            <IonItem
                                slot="header"
                                lines={lluviaActiva ? 'full' : 'none'}
                            >
                                <IonIcon slot="start" icon={rainyOutline} color="medium" aria-hidden="true" />
                                <IonToggle
                                    checked={lluviaActiva}
                                    onIonChange={(e) => establecerLluviaActiva(e.detail.checked)}
                                >
                                    <IonLabel>
                                        Mostrar lluvia
                                        <IonNote className="prefs-hint">
                                            Adorno sobre el mapa y las miniaturas de Mis Parcelas, según la
                                            precipitación de cada zona.
                                        </IonNote>
                                    </IonLabel>
                                </IonToggle>
                            </IonItem>

                            {/* Dos sistemas conviven a propósito —ondas
                                sobre el terreno real y partículas en
                                pantalla, cada uno resolviendo algo distinto
                                (ver utils/lluviaModo.js)— pero mientras se
                                decide cuál se queda, este selector deja
                                comparar los dos en vivo sin tocar código. */}
                            <div slot="content">
                                <IonItem lines="none">
                                    <IonSegment
                                        value={lluviaModo}
                                        onIonChange={(e) => establecerLluviaModo(e.detail.value)}
                                        aria-label="Cómo se ve la lluvia"
                                    >
                                        {MODOS_LLUVIA.map((m) => (
                                            <IonSegmentButton key={m} value={m}>
                                                <IonLabel>{ETIQUETAS_MODO_LLUVIA[m]}</IonLabel>
                                            </IonSegmentButton>
                                        ))}
                                    </IonSegment>
                                </IonItem>
                            </div>
                        </IonAccordion>
                    </IonAccordionGroup>
                </IonList>}
            </IonContent>
        </IonModal>
    );
};

export default AjustesMapaModal;
