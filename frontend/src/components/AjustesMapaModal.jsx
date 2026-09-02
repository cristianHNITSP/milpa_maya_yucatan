import { useState, useEffect } from 'react';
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
 * "Acerca de" y "Relieve por municipio" desde este mismo panel.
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

                        Va CONTROLADO por `rasterCapa.activo`: quien manda es el
                        interruptor, no el acordeón. Así no hay dos estados que
                        puedan discrepar — abierto pero apagado, o al revés. */}
                    <IonAccordionGroup value={rasterCapa.activo ? 'opacidad' : undefined}>
                        <IonAccordion value="opacidad">
                            <IonItem slot="header" lines={rasterCapa.activo ? 'full' : 'none'}>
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
                        acordeón lo controla el propio interruptor, no hay
                        dos estados que puedan discrepar. */}
                    <IonAccordionGroup value={lluviaActiva ? 'modo' : undefined}>
                        <IonAccordion value="modo">
                            <IonItem slot="header" lines={lluviaActiva ? 'full' : 'none'}>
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
