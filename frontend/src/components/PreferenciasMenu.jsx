import { useState, useEffect } from 'react';
import {
    IonMenu,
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
    IonSelect,
    IonSelectOption,
    IonRange,
    IonSegment,
    IonSegmentButton,
    IonRadioGroup,
    IonRadio,
    IonChip,
    useIonAlert,
} from '@ionic/react';
import { menuController } from '@ionic/core/components';
import { presentarAviso, AVISO_DESCARTABLE } from '../utils/avisos';
import {
    language,
    notifications,
    informationCircle,
    exit,
    contrastOutline,
    textOutline,
    accessibilityOutline,
    sunnyOutline,
    moonOutline,
    phonePortraitOutline,
    refreshOutline,
    personCircleOutline,
    colorPaletteOutline,
    cloudDownloadOutline,
    cloudOfflineOutline,
    layersOutline,
} from 'ionicons/icons';

import { useTheme } from '../context/ThemeContext';
import { usarSoloDescargas, establecerUsarSoloDescargas } from '../hooks/useNetworkStatus';
import { PALETAS } from '../context/themeOptions';
import { useAccessibility, ESCALA_MIN, ESCALA_MAX, ESCALA_PASO } from '../context/AccessibilityContext';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { useBreakpoint } from '../hooks/useBreakpoint';
// `sinTacto`: si el gesto de arrastre tiene sentido aquí. Importado aparte
// del `isDesktop` de useBreakpoint() de abajo, que es OTRA cosa (ancho de
// pantalla, para elegir popover vs. action-sheet más abajo) — mezclarlas
// fue justo el error: un portátil táctil ancho y una tableta angosta
// quedan cada uno del lado CONTRARIO al que le toca, porque el ancho no
// dice nada de si hay o no un dedo con el que arrastrar. `isDesktop` de
// `utils/platform.js` SÍ pregunta eso — es Ionic nativo, `isPlatform
// ('desktop')`, que por dentro es literalmente `matchMedia('(any-pointer:
// coarse)')` negado: "no hay un puntero basto (dedo) disponible".
import { isDesktop as sinTacto } from '../utils/platform';
import { mapaEstaAbierto, onCambioMapaAbierto } from '../utils/mapaAbierto';
import { ROLES } from '../pages/data/perfil.data';
import { useAuth } from '../context/AuthContext';
import AcercaDeModal from './AcercaDeModal';
import MarcaSimdes from './MarcaSimdes';
import DescargasRelieveModal from './DescargasRelieveModal';
import AjustesMapaModal from './AjustesMapaModal';
import './PreferenciasMenu.css';
// Mismas clases de la tarjeta de ubicación, para el aviso de "hace falta
// recargar" de más abajo — mismo lenguaje visual, sin inventar uno nuevo.
import './AvisoUbicacion.css';

const STORAGE_GENERAL = 'prefs-general';

// Margen del gesto nativo de IonMenu (`maxEdgeStart` más abajo). Ionic ya
// resuelve el arrastre-abre-el-panel — reinventarlo a mano (createGesture o
// Pointer Events propios) es reconstruir algo que el componente ya hace
// bien.
//
// Pedido explícito: que el detector cubra TODA la pantalla, no solo una
// franja desde el borde — el patrón "moderno" es poder abrir el panel
// deslizando desde cualquier punto horizontal, no solo pegado al filo.
// `maxEdgeStart` no tiene un valor "toda la pantalla": es un número de
// píxeles desde el borde, así que se le pasa uno más grande que cualquier
// pantalla real para que, en la práctica, cubra el ancho completo.
const MAX_EDGE_START_PX = 99999;

// English y Maya se enseñan (para que se sepa que están planeados) pero
// deshabilitados: la app entera solo está traducida al español, elegirlos
// no cambiaría nada de verdad y sería un selector que miente.
const IDIOMAS = [
    { valor: 'es-MX', label: 'Español' },
    { valor: 'en', label: 'English', disponible: false },
    { valor: 'yua', label: 'Maya', disponible: false },
];

const MODOS_TEMA = [
    { valor: 'sistema', label: 'Sistema', icono: phonePortraitOutline },
    { valor: 'claro', label: 'Claro', icono: sunnyOutline },
    { valor: 'oscuro', label: 'Oscuro', icono: moonOutline },
];

const cargarGeneral = () => {
    try {
        return { idioma: 'es-MX', notif: true, ...(JSON.parse(localStorage.getItem(STORAGE_GENERAL)) || {}) };
    } catch {
        return { idioma: 'es-MX', notif: true };
    }
};

/**
 * Vista previa en vivo del tema: el usuario ve el efecto de tema, alto
 * contraste, escala de texto y negrita sin tener que cerrar Preferencias y
 * recorrer la app. Usa exactamente los mismos tokens que el resto del sistema.
 */
const PreferenciasMenu = ({ type = 'push' }) => {
    const { modo, setModo, dark, paleta, setPaleta, paletaFijaModo } = useTheme();
    const {
        escalaTexto, setEscalaTexto,
        altoContraste, setAltoContraste,
        negrita, setNegrita,
        reducirMovimiento, setReducirMovimiento,
        restablecer, enDefecto, reinicioPendiente,
    } = useAccessibility();
    const confirmLogout = useLogoutConfirm();
    const { isDesktop } = useBreakpoint();
    const [presentAlert] = useIonAlert();
    const presentToast = presentarAviso; // Sileo, ver utils/avisos.js

    const [general, setGeneral] = useState(cargarGeneral);
    const [acercaAbierto, setAcercaAbierto] = useState(false);
    const [descargasAbierto, setDescargasAbierto] = useState(false);
    const [ajustesMapaAbierto, setAjustesMapaAbierto] = useState(false);
    const [soloDescargas, setSoloDescargas] = useState(usarSoloDescargas);
    // Vegetación + capas de datos GIS del mapa: modal propio
    // (components/AjustesMapaModal.jsx), igual que "Acerca de" y las
    // descargas sin conexión. Ver ahí por qué dejó de ser una pantalla con ruta.

    useEffect(() => {
        localStorage.setItem(STORAGE_GENERAL, JSON.stringify(general));
    }, [general]);

    // El mapa (MapPage.jsx) y los modales con su propio mapa interactivo
    // (MecateDetalleModal.jsx) tienen gestos horizontales propios —
    // arrastrar el trazo, la cámara, el pintor de mecates. El gesto nativo
    // de abajo se apaga por completo mientras cualquiera de los dos esté
    // montado, para no competir con ninguno. Ver utils/mapaAbierto.js.
    const [mapaAbierto, setMapaAbierto] = useState(mapaEstaAbierto);
    useEffect(() => onCambioMapaAbierto(setMapaAbierto), []);

    const { esInvitado, perfil } = useAuth();
    const rol = perfil ? (ROLES[perfil.rol] ?? { label: perfil.rol, tono: 'medium' }) : null;
    const mostrarRol = perfil && perfil.rol !== 'agricultor';

    const confirmarRestablecer = () =>
        presentAlert({
            header: 'Restablecer accesibilidad',
            message: 'Los ajustes de texto, contraste y movimiento vuelven a sus valores por defecto. El tema no cambia.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Restablecer',
                    handler: () => {
                        restablecer();
                        presentToast({
                            message: 'Ajustes de accesibilidad restablecidos.',
                            duration: 2200,
                            position: 'top',
                            color: 'success',
                            ...AVISO_DESCARTABLE,
                        });
                    },
                },
            ],
        });

    const irAPerfil = () => menuController.close('preferencias');

    return (
        // SIEMPRE por la izquierda, en las tres presentaciones.
        //
        // En escritorio entraba por la derecha (`side="end"`) para no chocar con
        // el rail lateral, pero eso lo dejaba distinto de móvil y del patrón que
        // la gente espera de un panel de ajustes — Android abre el drawer desde
        // la izquierda, y aquí conviene que el gesto y la dirección sean los
        // mismos en cualquier pantalla. El rail no es un problema: el menú se
        // superpone.
        <IonMenu
            menuId="preferencias"
            contentId="main-content"
            type={type}
            side="start"
            // Con mouse/trackpad el arrastre no tiene sentido —no hay un
            // dedo que deslice un "borde de pantalla"— y ahí ya está el
            // rail lateral propio. La condición correcta es esa, tener o
            // no tacto (`sinTacto`, Ionic nativo: `isPlatform('desktop')`,
            // que por dentro es `!matchMedia('(any-pointer:coarse)')`), NO
            // el ancho de pantalla: un portátil táctil ancho SÍ tiene dedo
            // con qué arrastrar, y una tableta angosta también — el ancho
            // no dice nada de eso. Antes se usaba el `isDesktop` de
            // useBreakpoint() (ancho), y quedaba ARMADO en portátiles
            // anchos sin pantalla táctil igual: un arrastre horizontal
            // cualquiera (dentro de un mapa, un carrusel, lo que fuera)
            // podía abrir el menú sin que el usuario lo buscara.
            //
            // Mientras hay un mapa interactivo montado (el grande o el de un
            // modal, ver utils/mapaAbierto.js) también se apaga: ahí el
            // arrastre horizontal ya significa otra cosa (mover la cámara,
            // el trazo, el pintor de mecates) y compite con eso.
            //
            // El botón de abrir (menuController.open) sigue funcionando
            // siempre en los dos casos — esto solo apaga el ARRASTRE.
            swipeGesture={!sinTacto() && !mapaAbierto}
            // El borde por defecto de Ionic (`maxEdgeStart`, 50 px) es justo
            // la franja que en muchos teléfonos reclama el gesto nativo de
            // "atrás" del sistema — empezar el arrastre AHÍ manda para atrás
            // en vez de abrir el menú, reportado tal cual. Con más margen
            // (subido de 100 a 130), el gesto arranca más adentro, lejos de
            // esa franja, y además hace falta acertar menos el borde exacto.
            maxEdgeStart={MAX_EDGE_START_PX}
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Preferencias</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={() => menuController.close('preferencias')}>
                            Listo
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent className="prefs-content">
                <div className="lq-stagger">
                    {/* ── Cuenta ──────────────────────────────────────────── */}
                    <IonList inset>
                        {/* `detail` y no un IonIcon de chevron a mano: es el
                            mismo glifo, colocado y coloreado por Ionic según la
                            piel, y de paso marca la fila como navegable para
                            lectores de pantalla. */}
                        <IonItem
                            button
                            detail
                            lines="none"
                            routerLink="/perfil"
                            routerDirection="root"
                            onClick={irAPerfil}
                        >
                            {/* El rol va DENTRO de la columna de datos, no en
                                `slot="end"`: ahí competía con el chevron y
                                descuadraba la fila. */}
                            <span className="ident-ic prefs-cuenta__ic" slot="start">
                                <IonIcon icon={personCircleOutline} />
                            </span>
                            {/* El invitado no tiene nombre, correo ni rol que
                                mostrar: la tarjeta explica qué le falta en vez
                                de fingir una cuenta con datos de nadie. Sigue
                                llevando a /perfil, que es donde está el bloqueo
                                con el botón para entrar (ui/RequiereCuenta). */}
                            <IonLabel className="prefs-cuenta">
                                <h2 className="prefs-cuenta__nombre">
                                    {esInvitado ? 'Sin cuenta' : `${perfil?.nombre ?? ''} ${perfil?.apellido_paterno ?? ''}`}
                                </h2>
                                <IonNote className="prefs-cuenta__correo">
                                    {esInvitado
                                        ? 'Entra con tu cuenta para ver tu perfil y tus parcelas'
                                        : perfil?.email}
                                </IonNote>
                                {mostrarRol && (
                                    <IonChip className={`chip-tint chip-tint--${rol.tono}`}>
                                        {rol.label}
                                    </IonChip>
                                )}
                            </IonLabel>
                        </IonItem>
                    </IonList>

                    {/* ── Apariencia ──────────────────────────────────────────
                        La paleta y el modo claro/oscuro eran DOS listas
                        separadas, "Tema" y "Apariencia", y no tenía sentido:
                        son la misma decisión —cómo se ve la app— y además la
                        segunda depende de la primera (la paleta Deep es oscura
                        nativa y desactiva el modo). Juntas, se leen como lo que
                        son; separadas, parecían dos ajustes sin relación.

                        La paleta pasa a `IonRadioGroup` + `IonRadio`, que es el
                        componente de Ionic para "elige uno de estos". Antes era
                        una lista de botones con un icono de check pintado a
                        mano en el elegido: se veía parecido, pero ni anunciaba
                        el grupo a un lector de pantalla ni respondía a las
                        flechas del teclado (§1.5). */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Apariencia</IonLabel>
                        </IonListHeader>

                        <IonRadioGroup value={paleta} onIonChange={(e) => setPaleta(e.detail.value)}>
                            {PALETAS.map((p) => (
                                <IonItem key={p.valor}>
                                    <IonIcon
                                        slot="start"
                                        icon={colorPaletteOutline}
                                        color={paleta === p.valor ? 'primary' : 'medium'}
                                        aria-hidden="true"
                                    />
                                    {/* `justify="space-between"` deja la marca
                                        pegada al borde derecho, que es donde la
                                        pone iOS; por defecto se acerca al texto
                                        y queda flotando a media fila. */}
                                    <IonRadio value={p.valor} justify="space-between" labelPlacement="start">
                                        <IonLabel>
                                            {p.label}
                                            <IonNote className="prefs-hint">
                                                {p.valor === 'deep'
                                                    ? 'Azul profundo, oscuro nativo (Yucatán Milpa).'
                                                    : 'Paleta CICY mate, con modo claro y oscuro.'}
                                            </IonNote>
                                        </IonLabel>
                                    </IonRadio>
                                </IonItem>
                            ))}
                        </IonRadioGroup>

                        <IonItem lines="none">
                            <IonSegment
                                value={paletaFijaModo ? 'oscuro' : modo}
                                disabled={paletaFijaModo}
                                onIonChange={(e) => setModo(e.detail.value)}
                                aria-label="Tema de la aplicación"
                            >
                                {/* Solo iconos: teléfono, sol y luna se leen sin
                                    texto y así el segmento no se aprieta con la
                                    escala de texto grande. La etiqueta sigue
                                    disponible para lectores de pantalla y como
                                    tooltip, y se explica bajo el segmento. */}
                                {MODOS_TEMA.map(({ valor, label, icono }) => (
                                    <IonSegmentButton
                                        key={valor}
                                        value={valor}
                                        aria-label={label}
                                        title={label}
                                    >
                                        <IonIcon icon={icono} aria-hidden="true" />
                                    </IonSegmentButton>
                                ))}
                            </IonSegment>
                        </IonItem>

                    </IonList>

                    {/* Nota AL PIE del grupo, fuera de la lista. Estaba dentro,
                        en un `IonItem` sin nada más, y un renglón de texto
                        metido en una fila de lista se lee como una opción que
                        no responde al tocarla. Debajo del grupo es donde iOS
                        pone las explicaciones, y ahí no finge ser una fila. */}
                    <IonNote className="prefs-nota">
                        {paletaFijaModo
                            ? 'El tema SIMDES Deep es oscuro nativo: el modo claro/oscuro no aplica.'
                            : modo === 'sistema'
                              ? `Sigue al dispositivo, que ahora pide tema ${dark ? 'oscuro' : 'claro'}.`
                              : `Siempre en tema ${modo}, sin importar el ajuste del dispositivo.`}
                    </IonNote>

                    {/* ── General ─────────────────────────────────────────── */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>General</IonLabel>
                        </IonListHeader>
                        <IonItem>
                            <IonIcon slot="start" icon={language} color="medium" aria-hidden="true" />
                            <IonSelect
                                label="Idioma"
                                value={general.idioma}
                                interface={isDesktop ? 'popover' : 'action-sheet'}
                                cancelText="Cancelar"
                                onIonChange={(e) => setGeneral((g) => ({ ...g, idioma: e.detail.value }))}
                            >
                                {IDIOMAS.map(({ valor, label, disponible = true }) => (
                                    <IonSelectOption key={valor} value={valor} disabled={!disponible}>
                                        {label}
                                    </IonSelectOption>
                                ))}
                            </IonSelect>
                        </IonItem>
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={notifications} color="medium" aria-hidden="true" />
                            <IonToggle
                                checked={general.notif}
                                onIonChange={(e) => setGeneral((g) => ({ ...g, notif: e.detail.checked }))}
                            >
                                <IonLabel>
                                    Notificaciones
                                    <IonNote className="prefs-hint">
                                        Avisos de mantenimiento estimado y nuevas propuestas.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>

                    </IonList>

                    {/* Aquí SOLO se decide si quieres avisos. Leerlos es otra
                        cosa y vive en su propio panel, que se abre desde la
                        campana de la barra superior y desde el raíl de
                        escritorio (components/NotificacionesModal.jsx). Estuvo
                        aquí una muestra del aviso y se reportó que no pintaba
                        nada en Preferencias — es la misma separación que hace
                        cualquier sistema entre Ajustes y la bandeja. */}
                    <IonNote className="prefs-nota">
                        {general.notif
                            ? 'Los avisos que recibas se leen en la campana de arriba.'
                            : 'Con los avisos apagados no te llegará nada, ni de mantenimiento ni de propuestas nuevas.'}
                    </IonNote>

                    {/* ── Mapa y datos ───────────────────────────────────────
                        Las dos entradas van JUNTAS y bajo una cabecera. Estaban
                        en dos listas sueltas —una sin título siquiera— y con
                        otra lista metida en medio, cuando las dos hacen lo
                        mismo: abrir un modal con ajustes del mapa. Sueltas se
                        leían como cajones perdidos; agrupadas, como un apartado.

                        Vegetación y capas de datos abren un MODAL propio
                        (components/AjustesMapaModal.jsx). Se probó como
                        IonAccordion plegado aquí mismo (empujaba el resto de
                        Preferencias hacia abajo) y como pantalla con ruta
                        propia (ver ese archivo: transparencia entre páginas,
                        arrastre del armazón en escritorio y copias apiladas).
                        El modal es el mismo gesto que el resto de este panel. */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Mapa y datos</IonLabel>
                        </IonListHeader>
                        <IonItem button detail onClick={() => setAjustesMapaAbierto(true)}>
                            <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                            <IonLabel>
                                Ajustes avanzados del mapa
                                <IonNote className="prefs-hint">
                                    Cómo se ve la vegetación y qué datos se pintan encima.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                        <IonItem button detail onClick={() => setDescargasAbierto(true)}>
                            <IonIcon slot="start" icon={cloudDownloadOutline} color="medium" aria-hidden="true" />
                            <IonLabel>
                                Descargas para trabajar sin internet
                                <IonNote className="prefs-hint">
                                    Vegetación, Ciudad 3D, negocios y capas de datos de todo el estado.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                        {/* "Usar solo lo descargado", NO "modo sin conexión" — el punto no
                            es simular estar desconectado, es forzar a la app a comportarse
                            como si SOLO existiera lo ya guardado en el dispositivo, aunque
                            haya red de sobra, para comprobar qué tanto del mapa funciona
                            offline sin cortar la conexión de verdad (modo avión, devtools).
                            Ver hooks/useNetworkStatus.js para el porqué del nombre y el
                            mecanismo. Va AQUÍ, en "Mapa y datos" — no dentro del modal de
                            descargas, porque no descarga nada, cambia cómo se COMPORTA el
                            mapa con lo que ya se descargó. */}
                        <IonItem lines="none">
                            <IonIcon slot="start" icon={cloudOfflineOutline} color="medium" aria-hidden="true" />
                            <IonToggle
                                checked={soloDescargas}
                                onIonChange={(e) => {
                                    establecerUsarSoloDescargas(e.detail.checked);
                                    setSoloDescargas(e.detail.checked);
                                }}
                            >
                                <IonLabel className="ion-text-wrap">
                                    Usar solo lo descargado
                                    <IonNote className="prefs-hint">
                                        Para probar el mapa sin internet, sin desconectarte de verdad.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>
                    </IonList>

                    {/* ── Accesibilidad ───────────────────────────────────── */}
                    <IonList inset>
                        {/* "Restablecer" va AL LADO del título, al final de su
                            fila, y solo baja a una segunda línea si no cabe.

                            Antes bajaba SIEMPRE, forzado por un separador
                            invisible de ancho completo. Eso se pidió en su
                            momento y ahora se pidió al revés, así que el
                            separador sobra: el reparto por defecto de
                            `ion-list-header::part(inner)` (theme/
                            info-patterns.css) ya hace exactamente esto —
                            `flex-wrap: wrap` con el título en `flex: 1 1 auto`
                            y su `min-width` intacto, así que cuando el espacio
                            aprieta el que salta de línea es el botón y nunca
                            se parte "Accesibilidad". */}
                        <IonListHeader>
                            <IonLabel>Accesibilidad</IonLabel>
                            {!enDefecto && (
                                <IonButton fill="clear" size="small" onClick={confirmarRestablecer}>
                                    <IonIcon slot="start" icon={refreshOutline} aria-hidden="true" />
                                    Restablecer
                                </IonButton>
                            )}
                        </IonListHeader>

                        <IonItem lines="full">
                            <IonRange
                                aria-label="Tamaño de texto"
                                min={Math.round(ESCALA_MIN * 100)}
                                max={Math.round(ESCALA_MAX * 100)}
                                step={Math.round(ESCALA_PASO * 100)}
                                snaps
                                ticks
                                /* Sin `pin`. Su burbuja es un círculo de tamaño
                                   FIJO en Material —relleno horizontal cero y
                                   una gota de 26 px dibujada con `::before`, ver
                                   range.md.css— así que `100%` se sale por los
                                   lados, y no se puede ensanchar desde fuera:
                                   `.range-pin` vive en el shadow DOM y este
                                   componente solo expone las partes `bar` y
                                   `label`.

                                   Se probó sustituir `IonRange` por un control
                                   propio con `<input type="range">`. Se
                                   descartó: dentro del menú, arrastrarlo
                                   secuestraba el gesto de deslizar el panel y la
                                   UI se movía entera. `IonRange` bloquea ese
                                   conflicto con el controlador de gestos de
                                   Ionic, y reimplementarlo es rehacer lo que el
                                   componente ya resuelve.

                                   El valor no se pierde: va al lado, en la
                                   etiqueta de la derecha. Visible siempre, sin
                                   depender de una burbuja que no cabe. */
                                value={Math.round(escalaTexto * 100)}
                                onIonInput={(e) => setEscalaTexto(e.detail.value / 100)}
                            >
                                <IonLabel slot="start" style={{ fontSize: '0.8rem' }} aria-hidden="true">A</IonLabel>
                                <IonLabel slot="end" aria-hidden="true">
                                    <span style={{ fontSize: '1.4rem' }}>A</span>
                                    <span className="prefs-escala-valor">{Math.round(escalaTexto * 100)}%</span>
                                </IonLabel>
                            </IonRange>
                            {/* SIN badge de porcentaje al lado. Había uno fijo y
                                sobraba por dos motivos:

                                · Duplicaba al `pin`, que es el indicador NATIVO
                                  de Ionic — la burbuja que sale sobre el pomo
                                  mientras arrastras. Dos indicadores del mismo
                                  número, uno de ellos siempre presente.
                                · No es nativo en ningún contexto: iOS (Ajustes →
                                  Tamaño del texto) no muestra cifra alguna, solo
                                  la A pequeña y la A grande con las marcas;
                                  Material 3 muestra el valor en la etiqueta del
                                  pomo, o sea el pin; y en escritorio pasa igual.

                                El valor sigue disponible para lectores de
                                pantalla: IonRange expone `aria-valuenow` por su
                                cuenta, y el control tiene `aria-label`. */}
                        </IonItem>

                        <IonItem>
                            <IonIcon slot="start" icon={contrastOutline} color="medium" aria-hidden="true" />
                            <IonToggle
                                checked={altoContraste}
                                onIonChange={(e) => setAltoContraste(e.detail.checked)}
                            >
                                <IonLabel>
                                    Alto contraste
                                    <IonNote className="prefs-hint">
                                        Colores más marcados y sin efectos de cristal.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>

                        <IonItem>
                            <IonIcon slot="start" icon={textOutline} color="medium" aria-hidden="true" />
                            <IonToggle checked={negrita} onIonChange={(e) => setNegrita(e.detail.checked)}>
                                {/* Con pista, como sus dos vecinos. Era el
                                    único de los tres sin ella y la fila se veía
                                    a media altura entre las otras dos. */}
                                <IonLabel>
                                    Texto en negrita
                                    <IonNote className="prefs-hint">
                                        Engrosa la letra de toda la app sin cambiar su tamaño.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>

                        {/* Igual que el `animated` de Ionic (main.jsx): el
                            valor con el que arrancó la app es el que
                            gobierna hasta la próxima carga — ni Ionic ni
                            nuestras animaciones "liquid glass" lo cambian a
                            mitad de sesión (ver AccessibilityContext.jsx,
                            `reducirMovimientoAlArrancar`). Alternarlo en
                            caliente reiniciaba de golpe las animaciones que
                            ya estaban asentadas en pantalla — el parpadeo
                            reportado. */}
                        {reinicioPendiente && (
                            <div className="aviso-ubicacion__banner lq-enter prefs-aviso-reinicio">
                                <div className="aviso-ubicacion__content">
                                    <p className="aviso-ubicacion__titulo">Hace falta recargar</p>
                                    <p className="aviso-ubicacion__cuerpo">
                                        "Reducir movimiento" se aplica del todo hasta que
                                        recargues la app — igual que las animaciones propias
                                        de Ionic (ventanas y avisos emergentes).
                                    </p>
                                    <div className="aviso-ubicacion__acciones">
                                        <IonButton
                                            size="small"
                                            onClick={() => window.location.reload()}
                                        >
                                            <IonIcon slot="start" icon={refreshOutline} />
                                            Recargar ahora
                                        </IonButton>
                                    </div>
                                </div>
                            </div>
                        )}

                        <IonItem lines="none">
                            <IonIcon slot="start" icon={accessibilityOutline} color="medium" aria-hidden="true" />
                            <IonToggle
                                checked={reducirMovimiento}
                                onIonChange={(e) => setReducirMovimiento(e.detail.checked)}
                            >
                                <IonLabel>
                                    Reducir movimiento
                                    <IonNote className="prefs-hint">
                                        Quita las animaciones de entrada y las transiciones entre pantallas.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>
                    </IonList>

                    {/* ── Información ─────────────────────────────────────── */}
                    <IonList inset>
                        <IonItem button detail lines="none" onClick={() => setAcercaAbierto(true)}>
                            <IonIcon slot="start" icon={informationCircle} color="medium" aria-hidden="true" />
                            <IonLabel>Acerca de <MarcaSimdes /></IonLabel>
                        </IonItem>
                    </IonList>

                    {/* ── Sesión ──────────────────────────────────────────── */}
                    <IonList inset>
                        {/* "Salir" en los dos casos: al invitado, "cerrar
                            sesión" le sugiere que tenía una cuenta. La
                            diferencia se explica en el aviso de confirmación
                            (ver utils/useLogoutConfirm). */}
                        <IonItem button detail={false} lines="none" onClick={() => confirmLogout()}>
                            <IonIcon slot="start" icon={exit} color="danger" aria-hidden="true" />
                            <IonLabel color="danger">Salir</IonLabel>
                        </IonItem>
                    </IonList>

                    <IonNote className="prefs-version">
                        <MarcaSimdes /> versión <span className="mono">1.0.0</span>
                    </IonNote>
                </div>
            </IonContent>

            <AcercaDeModal isOpen={acercaAbierto} onDidDismiss={() => setAcercaAbierto(false)} />
            <AjustesMapaModal
                isOpen={ajustesMapaAbierto}
                onDidDismiss={() => setAjustesMapaAbierto(false)}
            />

            <DescargasRelieveModal isOpen={descargasAbierto} onDidDismiss={() => setDescargasAbierto(false)} />
        </IonMenu>
    );
};

export default PreferenciasMenu;
