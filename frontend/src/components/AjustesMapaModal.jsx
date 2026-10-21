import { useState, useEffect } from 'react';
import Cabecera from './bits/Cabecera';
import { IonModal, IonContent, IonIcon } from '@ionic/react';
import SquishSwitch from './bits/SquishSwitch';
import { leafOutline, layersOutline, optionsOutline, checkmarkOutline, rainyOutline, partlySunnyOutline } from 'ionicons/icons';
import { ESTILOS_DOSEL } from '../utils/doselEstilo';
import { ESTILOS_VISUALES, estiloVisual, establecerEstiloVisual, onCambioEstiloVisual } from '../utils/estiloVisual';
import {
    obtenerRasterCapa,
    establecerActivo as establecerRasterActivo,
    establecerOpacidad as establecerRasterOpacidad,
    onCambioRasterCapa,
} from '../utils/rasterCapaEstilo';
import { LLUVIA_HABILITADA, obtenerLluviaActiva, establecerLluviaActiva, onCambioLluviaActiva } from '../utils/lluviaEstilo';
import { MODOS_LLUVIA, obtenerLluviaModo, establecerLluviaModo, onCambioLluviaModo } from '../utils/lluviaModo';
import { doselEstaCaido, onCapaCaida } from '../utils/avisoCapaCaida';
import { preferenciasMapa, guardarPreferenciaMapa, onCambioPreferenciasMapa } from '../utils/preferenciasMapa';
import './PreferenciasMenu.css';
import WakeSlider from './bits/WakeSlider';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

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
    const [estiloVis, setEstiloVis] = useState(estiloVisual);
    useEffect(() => onCambioEstiloVisual(setEstiloVis), []);

    const [cielo, setCielo] = useState(() => preferenciasMapa().cielo);
    // Con el tema industrial no hay cielo (MapView no lo dibuja): se enseña
    // apagado y sin poder tocarse, diciendo por qué.
    const cieloBloqueado = estiloVis === 'endfield';
    const [nubes, setNubes] = useState(() => preferenciasMapa().nubes);
    useEffect(() => onCambioPreferenciasMapa((p) => { setCielo(p.cielo); setNubes(p.nubes); }), []);

    const [doselCaido, setDoselCaido] = useState(doselEstaCaido);
    useEffect(() => onCapaCaida(() => setDoselCaido(doselEstaCaido())), []);

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <Cabecera
                variante="hoja"
                titulo="Ajustes del mapa"
                fin={(
                    <>
                        {/* "Listo" y no un botón atrás: esto ya no es una
                            pantalla de navegación, es una hoja que se cierra.
                            Es además la misma palabra que cierra Preferencias. */}
                        <Boton variante="claro" onClick={onDidDismiss}>Listo</Boton>
                    </>
                )}
            />

            <IonContent className="prefs-content">
                {/* ── Vegetación (mapa) ───────────────────────────────── */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>
                            Vegetación en el mapa
                            {doselCaido && (
                                <Nota className="prefs-hint" color="danger">
                                    No disponible ahora mismo. El servidor no tiene este dato.
                                </Nota>
                            )}
                        </Rotulo>
                    </SeccionTitulo>

                    {/* Una sola presentación —árboles 3D— así que esto ya no
                        es un selector: es la fila que dice qué hay y si el
                        servidor lo tiene. Ver ESTILOS_DOSEL. */}
                    {ESTILOS_DOSEL.map((e) => (
                        <Renglon key={e.valor} lines="none" detail={false} disabled={doselCaido}>
                            <IonIcon slot="start" icon={leafOutline} color={doselCaido ? 'medium' : 'primary'} aria-hidden="true" />
                            <Rotulo>
                                {e.label}
                                <Nota className="prefs-hint">{e.detalle}</Nota>
                            </Rotulo>
                            {!doselCaido && (
                                <IonIcon slot="end" icon={checkmarkOutline} color="primary" aria-hidden="true" />
                            )}
                        </Renglon>
                    ))}
                </Seccion>

                {/* ── Estilo del equipo y la parcela ─────────────────── */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Tema del mapa</Rotulo>
                    </SeccionTitulo>
                    <Renglon lines="none">
                        <GrupoRadio
                            aria-label="Tema del mapa"
                            value={estiloVis}
                            onIonChange={(e) => establecerEstiloVisual(e.detail.value)}
                        >
                            {ESTILOS_VISUALES.map((e) => (
                                <OpcionRadio key={e.valor} value={e.valor}>{e.label}</OpcionRadio>
                            ))}
                        </GrupoRadio>
                    </Renglon>
                    <Renglon lines="none">
                        <Rotulo>
                            <Nota className="prefs-hint">
                                {ESTILOS_VISUALES.find((e) => e.valor === estiloVis)?.detalle}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                </Seccion>

                {/* ── Capas de datos GIS (mapa) ───────────────────────── */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Capas de datos</Rotulo>
                    </SeccionTitulo>

                    {/* La opacidad se DESPLIEGA al encender la capa (y se
                        pliega al apagarla): la manda el interruptor, no un
                        acordeón. Antes era un IonAccordion con un oyente de
                        captura para que el encabezado no lo abriera con la
                        capa apagada — y ese oyente, que buscaba un
                        `ion-toggle`, acabó cortando también el clic del
                        interruptor nuevo: la capa no se podía encender desde
                        aquí. Un panel controlado no tiene nada que bloquear. */}
                    <Renglon lines={rasterCapa.activo ? 'full' : 'none'}>
                        <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                        <SquishSwitch
                            checked={rasterCapa.activo}
                            onIonChange={(e) => establecerRasterActivo(e.detail.checked)}
                        >
                            <Rotulo>
                                Mostrar capa de datos
                                <Nota className="prefs-hint">
                                    Pinta datos de clima y suelo sobre el mapa.
                                </Nota>
                            </Rotulo>
                        </SquishSwitch>
                    </Renglon>
                    <div className="desplegable" data-abierto={rasterCapa.activo ? '' : undefined} inert={!rasterCapa.activo}>
                        <div className="desplegable__dentro">
                                <Renglon lines="none">
                                    <IonIcon slot="start" icon={optionsOutline} color="medium" aria-hidden="true" />
                                    <WakeSlider
                                        aria-label="Opacidad de la capa de datos"
                                        min={10}
                                        max={80}
                                        step={5}
                                        value={Math.round(rasterCapa.opacidad * 100)}
                                        onIonInput={(e) => establecerRasterOpacidad(e.detail.value / 100)}
                                        izquierda={<span style={{ fontSize: '0.75rem' }}>Opacidad</span>}
                                        formatValue={(v) => `${v}%`}
                                    />
                                </Renglon>
                        </div>
                    </div>
                </Seccion>

                {/* ── Cielo y clima (utils/cieloCapa.js) ──────────────── */}
                <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Cielo</Rotulo>
                    </SeccionTitulo>
                    <Renglon lines="none">
                        <IonIcon slot="start" icon={partlySunnyOutline} color="medium" aria-hidden="true" />
                        <SquishSwitch
                            checked={cielo && !cieloBloqueado}
                            disabled={cieloBloqueado}
                            onIonChange={(e) => guardarPreferenciaMapa({ cielo: e.detail.checked })}
                        >
                            <Rotulo className="ion-text-wrap">
                                Cielo
                                <Nota className="prefs-hint">
                                    {cieloBloqueado
                                        ? 'Desactivado con el tema Industrial: el mapa usa su propio fondo.'
                                        : 'El cielo con su luz al inclinar la cámara. Apagado, el horizonte queda liso.'}
                                </Nota>
                            </Rotulo>
                        </SquishSwitch>
                    </Renglon>
                    {/* Aparte del cielo (pedido: "quitar las nubes y la lluvia,
                        pero que se siga viendo cielo"). Sin cielo no hay nubes,
                        así que se deshabilita en vez de esconderse. */}
                    <Renglon lines="none">
                        <IonIcon slot="start" icon={rainyOutline} color="medium" aria-hidden="true" />
                        <SquishSwitch
                            checked={cielo && nubes && !cieloBloqueado}
                            disabled={!cielo || cieloBloqueado}
                            onIonChange={(e) => guardarPreferenciaMapa({ nubes: e.detail.checked })}
                        >
                            <Rotulo className="ion-text-wrap">
                                Nubes y lluvia
                                <Nota className="prefs-hint">
                                    Nubes desde lo alto y de vez en cuando un chubasco, más seguido
                                    donde el mes es más lluvioso. Apagadas, el cielo queda despejado.
                                </Nota>
                            </Rotulo>
                        </SquishSwitch>
                    </Renglon>
                </Seccion>

                {/* ── Lluvia animada (mapa) ───────────────────────────── */}
                {/* Descartada — LLUVIA_HABILITADA en utils/lluviaEstilo.js.
                    Ninguna ronda de rediseño (ondas 3D, luego tsParticles +
                    sombra CSS) convenció, así que en vez de dejar un
                    interruptor que enciende algo a medio pulir, la sección
                    entera desaparece: inaccesible desde la UI, no solo
                    apagada por defecto. */}
                {LLUVIA_HABILITADA && <Seccion>
                    <SeccionTitulo>
                        <Rotulo>Lluvia animada</Rotulo>
                    </SeccionTitulo>
                    {/* Mismo criterio que la capa de datos de arriba. */}
                    <Renglon lines={lluviaActiva ? 'full' : 'none'}>
                        <IonIcon slot="start" icon={rainyOutline} color="medium" aria-hidden="true" />
                        <SquishSwitch
                            checked={lluviaActiva}
                            onIonChange={(e) => establecerLluviaActiva(e.detail.checked)}
                        >
                            <Rotulo>
                                Mostrar lluvia
                                <Nota className="prefs-hint">
                                    Adorno sobre el mapa y las miniaturas de Mis Parcelas, según la
                                    precipitación de cada zona.
                                </Nota>
                            </Rotulo>
                        </SquishSwitch>
                    </Renglon>
                    <div className="desplegable" data-abierto={lluviaActiva ? '' : undefined} inert={!lluviaActiva}>
                        <div className="desplegable__dentro">
                                <Renglon lines="none">
                                    {/* Casillas, no un control segmentado: es una opción, no
                                        una sección (reportado: "usa checks en vez de abusar de
                                        esa navegación"). */}
                                    <GrupoRadio
                                        aria-label="Cómo se ve la lluvia"
                                        value={lluviaModo}
                                        onIonChange={(e) => establecerLluviaModo(e.detail.value)}
                                    >
                                        {MODOS_LLUVIA.map((m) => (
                                            <OpcionRadio key={m} value={m}>{ETIQUETAS_MODO_LLUVIA[m]}</OpcionRadio>
                                        ))}
                                    </GrupoRadio>
                                </Renglon>
                        </div>
                    </div>
                </Seccion>}
            </IonContent>
        </IonModal>
    );
};

export default AjustesMapaModal;
