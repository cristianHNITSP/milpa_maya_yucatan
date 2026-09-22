import { useState, useEffect } from 'react';
import { IonMenu, IonHeader, IonToolbar, IonTitle, IonButtons, IonContent, IonIcon, useIonAlert } from '@ionic/react';
import SquishSwitch from './bits/SquishSwitch';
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
// `sinTacto`: si el gesto de arrastre tiene sentido aquí. NO el `isDesktop`
// de useBreakpoint(), que es OTRA cosa (ancho de pantalla) — mezclarlas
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
import GlideSelect, { Opcion } from './bits/GlideSelect';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import WakeSlider from './bits/WakeSlider';
import BellToggle from './bits/BellToggle';
import usePreferenciasGenerales from '../hooks/usePreferenciasGenerales';
import Pastilla from './bits/Pastilla';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';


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
// El CUARTO izquierdo de la pantalla, no el borde exacto.
//
// Dos extremos que ya se probaron y no valen: a pantalla completa (99999
// px) cualquier arrastre horizontal —cambiar de pestaña, mover una fila de
// pastillas, un carrusel, el mapa— abría o cerraba el panel; pegado al
// borde (44 px) choca con el gesto NATIVO de "atrás" de iOS, que vive justo
// ahí y gana siempre (reportado: "si está muy al borde, como es iOS, choca
// con el gesto de ir hacia atrás").
//
// Un cuarto del ancho deja empezar el arrastre bien adentro —lejos de la
// franja de iOS— y a la vez deja los otros tres cuartos libres para lo que
// se desliza por su cuenta. Lo que caiga dentro de ese cuarto y tenga gesto
// propio lo sigue protegiendo el filtro de más abajo. Se recalcula al girar
// el teléfono: es un número en píxeles, no un porcentaje.
const CUARTO_DE_PANTALLA = () => Math.round((typeof window === 'undefined' ? 1024 : window.innerWidth) / 4);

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
    const [presentAlert] = useIonAlert();
    const presentToast = presentarAviso; // Sileo, ver utils/avisos.js

    // Compartidas con el panel de Avisos (hooks/usePreferenciasGenerales.js).
    const [general, setGeneral] = usePreferenciasGenerales();
    const [acercaAbierto, setAcercaAbierto] = useState(false);
    const [descargasAbierto, setDescargasAbierto] = useState(false);
    const [ajustesMapaAbierto, setAjustesMapaAbierto] = useState(false);
    const [soloDescargas, setSoloDescargas] = useState(usarSoloDescargas);
    // Vegetación + capas de datos GIS del mapa: modal propio
    // (components/AjustesMapaModal.jsx), igual que "Acerca de" y las
    // descargas sin conexión. Ver ahí por qué dejó de ser una pantalla con ruta.

    // El mapa (MapPage.jsx) y los modales con su propio mapa interactivo
    // (MecateDetalleModal.jsx) tienen gestos horizontales propios —
    // arrastrar el trazo, la cámara, el pintor de mecates. El gesto nativo
    // de abajo se apaga por completo mientras cualquiera de los dos esté
    // montado, para no competir con ninguno. Ver utils/mapaAbierto.js.
    const [mapaAbierto, setMapaAbierto] = useState(mapaEstaAbierto);
    // Ancho de la franja donde puede empezar el arrastre (ver la constante).
    const [margenGesto, setMargenGesto] = useState(CUARTO_DE_PANTALLA);
    useEffect(() => {
        const medir = () => setMargenGesto(CUARTO_DE_PANTALLA());
        window.addEventListener('resize', medir);
        window.addEventListener('orientationchange', medir);
        return () => {
            window.removeEventListener('resize', medir);
            window.removeEventListener('orientationchange', medir);
        };
    }, []);

    // ── El arrastre no gana a lo que ya se desliza de lado ──────────────────
    // El borde (arriba) ya evita que un arrastre en medio de la pantalla
    // abra el panel. Esto cubre lo otro: CERRARLO. El gesto de cerrar vale
    // desde cualquier punto del panel abierto, así que mover una fila de
    // pastillas (los temas), una lista que se desliza o un control de
    // arrastre lo cerraba a media maniobra.
    //
    // Se escucha en `pointerdown` y en CAPTURA a propósito: Ionic arma su
    // gesto en `pointerdown`, que ocurre ANTES que `touchstart` — con
    // `touchstart` (el primer intento) la orden de apagar llegaba tarde y
    // el gesto ya estaba en marcha. Si el toque nace sobre algo que se
    // desliza por su cuenta, se apaga para ESE toque y se reenciende al
    // soltar. El botón de abrir no se ve afectado.
    useEffect(() => {
        if (sinTacto()) return undefined;
        const PROPIOS = [
            '.rubber-segment', '.rubber-segment-desliza', '.jelly-radio', '.filtro-pildoras',
            '.carrusel', '.bits-dock', '.swipe-row', '.slide-commit', '.scrub-field',
            '.wake-slider', '.sling-button', '.hold-button', '.fuse-button',
            'input[type="range"]', 'ion-range', 'ion-reorder', 'canvas', '.maplibregl-map',
            '.op-grafica', '.op-chispa', '.dispersion-caja', '.glide-select__menu',
            '[data-gesto-propio]',
        ].join(',');
        const conDesplazamientoLateral = (el) => {
            for (let n = el; n && n !== document.body; n = n.parentElement) {
                if (n.scrollWidth > n.clientWidth + 1) {
                    const ox = getComputedStyle(n).overflowX;
                    if (ox === 'auto' || ox === 'scroll') return true;
                }
            }
            return false;
        };
        // Lo mismo dentro del panel abierto: su propio contenido se
        // desplaza, y arrastrar ahí no debe cerrarlo por error.
        const enElPanel = (el) => Boolean(el?.closest?.('ion-menu'));
        let apagado = false;
        const alTocar = (e) => {
            if (e.pointerType === 'mouse') return;
            const t = e.target;
            const bloquear = Boolean(t?.closest?.(PROPIOS))
                || conDesplazamientoLateral(t)
                || enElPanel(t);
            if (bloquear !== apagado) {
                apagado = bloquear;
                menuController.swipeGesture(!bloquear, 'preferencias');
            }
        };
        const alSoltar = () => {
            if (!apagado) return;
            apagado = false;
            menuController.swipeGesture(true, 'preferencias');
        };
        document.addEventListener('pointerdown', alTocar, { capture: true, passive: true });
        document.addEventListener('pointerup', alSoltar, { capture: true, passive: true });
        document.addEventListener('pointercancel', alSoltar, { capture: true, passive: true });
        return () => {
            document.removeEventListener('pointerdown', alTocar, { capture: true });
            document.removeEventListener('pointerup', alSoltar, { capture: true });
            document.removeEventListener('pointercancel', alSoltar, { capture: true });
        };
    }, []);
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
            maxEdgeStart={margenGesto}
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Preferencias</IonTitle>
                    <IonButtons slot="end">
                        <Boton variante="claro" onClick={() => menuController.close('preferencias')}>
                            Listo
                        </Boton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent className="prefs-content">
                <div className="lq-stagger">
                    {/* ── Cuenta ──────────────────────────────────────────── */}
                    <Seccion>
                        {/* `detail` y no un IonIcon de chevron a mano: es el
                            mismo glifo, colocado y coloreado por Ionic según la
                            piel, y de paso marca la fila como navegable para
                            lectores de pantalla. */}
                        <Renglon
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
                            <Rotulo className="prefs-cuenta">
                                <h2 className="prefs-cuenta__nombre">
                                    {esInvitado ? 'Sin cuenta' : `${perfil?.nombre ?? ''} ${perfil?.apellido_paterno ?? ''}`}
                                </h2>
                                <Nota className="prefs-cuenta__correo">
                                    {esInvitado
                                        ? 'Entra con tu cuenta para ver tu perfil y tus parcelas'
                                        : perfil?.email}
                                </Nota>
                                {mostrarRol && (
                                    <Pastilla className={`chip-tint chip-tint--${rol.tono}`}>
                                        {rol.label}
                                    </Pastilla>
                                )}
                            </Rotulo>
                        </Renglon>
                    </Seccion>

                    {/* ── Apariencia ──────────────────────────────────────────
                        La paleta y el modo claro/oscuro eran DOS listas
                        separadas, "Tema" y "Apariencia", y no tenía sentido:
                        son la misma decisión —cómo se ve la app— y además la
                        segunda depende de la primera (la paleta Deep es oscura
                        nativa y desactiva el modo). Juntas, se leen como lo que
                        son; separadas, parecían dos ajustes sin relación.

                        La paleta es un grupo de radio (`GrupoRadio` +
                        `OpcionRadio`, bits/JellyRadio.jsx): "elige uno de
                        estos". Antes era
                        una lista de botones con un icono de check pintado a
                        mano en el elegido: se veía parecido, pero ni anunciaba
                        el grupo a un lector de pantalla ni respondía a las
                        flechas del teclado (§1.5). */}
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>Apariencia</Rotulo>
                        </SeccionTitulo>

                        <GrupoRadio value={paleta} onIonChange={(e) => setPaleta(e.detail.value)}>
                            {PALETAS.map((p) => (
                                <Renglon key={p.valor}>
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
                                    <OpcionRadio value={p.valor}>
                                        <Rotulo>
                                            {p.label}
                                            <Nota className="prefs-hint">
                                                {p.valor === 'deep'
                                                    ? 'Azul profundo, oscuro nativo (Yucatán Milpa).'
                                                    : 'Paleta CICY mate, con modo claro y oscuro.'}
                                            </Nota>
                                        </Rotulo>
                                    </OpcionRadio>
                                </Renglon>
                            ))}
                        </GrupoRadio>

                        <Renglon lines="none">
                            {/* GlideSelect (bits/) y no las pastillas de antes:
                                tres opciones con icono y nombre no caben en una
                                fila del panel, así que la fila se DESLIZABA de
                                lado… y ese arrastre competía con el del propio
                                panel (reportado: "si intento hacer scroll
                                horizontal en los temas se cierra el panel").
                                Un selector no pide sitio: enseña el tema puesto
                                y abre la lista al tocarlo, con el mismo gesto
                                de mantener-y-deslizar que el resto de selectores
                                de la app. */}
                            <GlideSelect
                                label="Tema"
                                labelPlacement="start"
                                aria-label="Tema de la aplicación"
                                value={paletaFijaModo ? 'oscuro' : modo}
                                disabled={paletaFijaModo}
                                onIonChange={(e) => setModo(e.detail.value)}
                            >
                                {MODOS_TEMA.map(({ valor, label }) => (
                                    <Opcion key={valor} value={valor}>{label}</Opcion>
                                ))}
                            </GlideSelect>
                        </Renglon>

                    </Seccion>

                    {/* Nota AL PIE del grupo, fuera de la lista. Estaba dentro,
                        en un `IonItem` sin nada más, y un renglón de texto
                        metido en una fila de lista se lee como una opción que
                        no responde al tocarla. Debajo del grupo es donde iOS
                        pone las explicaciones, y ahí no finge ser una fila. */}
                    <Nota className="prefs-nota">
                        {paletaFijaModo
                            ? 'El tema SIMDES Deep es oscuro nativo: el modo claro/oscuro no aplica.'
                            : modo === 'sistema'
                              ? `Sigue al dispositivo, que ahora pide tema ${dark ? 'oscuro' : 'claro'}.`
                              : `Siempre en tema ${modo}, sin importar el ajuste del dispositivo.`}
                    </Nota>

                    {/* ── General ─────────────────────────────────────────── */}
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>General</Rotulo>
                        </SeccionTitulo>
                        <Renglon>
                            <IonIcon slot="start" icon={language} color="medium" aria-hidden="true" />
                            <GlideSelect
                                label="Idioma"
                                value={general.idioma}
                                onIonChange={(e) => setGeneral((g) => ({ ...g, idioma: e.detail.value }))}
                            >
                                {IDIOMAS.map(({ valor, label, disponible = true }) => (
                                    <Opcion key={valor} value={valor} disabled={!disponible}>
                                        {label}
                                    </Opcion>
                                ))}
                            </GlideSelect>
                        </Renglon>
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={notifications} color="medium" aria-hidden="true" />
                            {/* BellToggle (bits/, de React Bits): la pastilla
                                de "avísame" con campana que suena al encenderla. */}
                            <Rotulo>
                                Notificaciones
                                <Nota className="prefs-hint">
                                    Avisos de mantenimiento estimado y nuevas propuestas.
                                </Nota>
                            </Rotulo>
                            <BellToggle
                                slot="end"
                                size="sm"
                                pressed={general.notif}
                                onChange={(v) => setGeneral((g) => ({ ...g, notif: v }))}
                                label="Notificaciones"
                                offLabel="Apagadas"
                                onLabel="Activas"
                            />
                        </Renglon>

                    </Seccion>

                    {/* Aquí SOLO se decide si quieres avisos. Leerlos es otra
                        cosa y vive en su propio panel, que se abre desde la
                        campana de la barra superior y desde el raíl de
                        escritorio (components/NotificacionesModal.jsx). Estuvo
                        aquí una muestra del aviso y se reportó que no pintaba
                        nada en Preferencias — es la misma separación que hace
                        cualquier sistema entre Ajustes y la bandeja. */}
                    <Nota className="prefs-nota">
                        {general.notif
                            ? 'Los avisos que recibas se leen en la campana de arriba.'
                            : 'Con los avisos apagados no te llegará nada, ni de mantenimiento ni de propuestas nuevas.'}
                    </Nota>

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
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>Mapa y datos</Rotulo>
                        </SeccionTitulo>
                        <Renglon button detail onClick={() => setAjustesMapaAbierto(true)}>
                            <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                            <Rotulo>
                                Ajustes avanzados del mapa
                                <Nota className="prefs-hint">
                                    Cómo se ve la vegetación y qué datos se pintan encima.
                                </Nota>
                            </Rotulo>
                        </Renglon>
                        <Renglon button detail onClick={() => setDescargasAbierto(true)}>
                            <IonIcon slot="start" icon={cloudDownloadOutline} color="medium" aria-hidden="true" />
                            <Rotulo>
                                Descargas para trabajar sin internet
                                <Nota className="prefs-hint">
                                    Vegetación, Ciudad 3D, negocios y capas de datos de todo el estado.
                                </Nota>
                            </Rotulo>
                        </Renglon>
                        {/* "Usar solo lo descargado", NO "modo sin conexión" — el punto no
                            es simular estar desconectado, es forzar a la app a comportarse
                            como si SOLO existiera lo ya guardado en el dispositivo, aunque
                            haya red de sobra, para comprobar qué tanto del mapa funciona
                            offline sin cortar la conexión de verdad (modo avión, devtools).
                            Ver hooks/useNetworkStatus.js para el porqué del nombre y el
                            mecanismo. Va AQUÍ, en "Mapa y datos" — no dentro del modal de
                            descargas, porque no descarga nada, cambia cómo se COMPORTA el
                            mapa con lo que ya se descargó. */}
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={cloudOfflineOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch
                                checked={soloDescargas}
                                onIonChange={(e) => {
                                    establecerUsarSoloDescargas(e.detail.checked);
                                    setSoloDescargas(e.detail.checked);
                                }}
                            >
                                <Rotulo className="ion-text-wrap">
                                    Usar solo lo descargado
                                    <Nota className="prefs-hint">
                                        Para probar el mapa sin internet, sin desconectarte de verdad.
                                    </Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                    </Seccion>

                    {/* ── Accesibilidad ───────────────────────────────────── */}
                    <Seccion>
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
                        <SeccionTitulo>
                            <Rotulo>Accesibilidad</Rotulo>
                            {!enDefecto && (
                                <Boton variante="claro" tam="sm" icono={refreshOutline} onClick={confirmarRestablecer}>
                                    
                                    Restablecer
                                </Boton>
                            )}
                        </SeccionTitulo>

                        <Renglon lines="full">
                            <IonIcon slot="start" icon={textOutline} color="medium" aria-hidden="true" />
                            {/* WakeSlider (bits/, de React Bits): una barra por
                                paso, se arrastra y la estela sigue al dedo. Antes
                                era un ScrubField —se arrastraba el RÓTULO y el
                                foco se quedaba pegado en su campo de texto—:
                                con el dedo se perdía a media maniobra y no se
                                sabía si estabas arrastrando o escribiendo
                                (reportado: "no se siente bien deslizarlo... se
                                queda autofocuseado, no está nada pulido"). Aquí
                                el blanco es la barra entera, el valor se ve
                                siempre y no hay campo de texto que enfocar. Es
                                el MISMO control que ya gradúa la opacidad de la
                                capa de datos (AjustesMapaModal), así que no se
                                estrena un gesto nuevo para esto. Sus toques no
                                suben al documento, así que el gesto del panel no
                                se los lleva. */}
                            <WakeSlider
                                aria-label="Tamaño de texto"
                                min={Math.round(ESCALA_MIN * 100)}
                                max={Math.round(ESCALA_MAX * 100)}
                                step={Math.round(ESCALA_PASO * 100)}
                                value={Math.round(escalaTexto * 100)}
                                onIonInput={(e) => setEscalaTexto(e.detail.value / 100)}
                                formatValue={(v) => `${v}%`}
                            />
                        </Renglon>

                        <Renglon>
                            <IonIcon slot="start" icon={contrastOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch
                                checked={altoContraste}
                                onIonChange={(e) => setAltoContraste(e.detail.checked)}
                            >
                                <Rotulo>
                                    Alto contraste
                                    <Nota className="prefs-hint">
                                        Colores más marcados y sin efectos de cristal.
                                    </Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>

                        <Renglon>
                            <IonIcon slot="start" icon={textOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch checked={negrita} onIonChange={(e) => setNegrita(e.detail.checked)}>
                                {/* Con pista, como sus dos vecinos. Era el
                                    único de los tres sin ella y la fila se veía
                                    a media altura entre las otras dos. */}
                                <Rotulo>
                                    Texto en negrita
                                    <Nota className="prefs-hint">
                                        Engrosa la letra de toda la app sin cambiar su tamaño.
                                    </Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>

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
                                        <Boton tam="sm" icono={refreshOutline} onClick={() => window.location.reload()}>
                                            
                                            Recargar ahora
                                        </Boton>
                                    </div>
                                </div>
                            </div>
                        )}

                        <Renglon lines="none">
                            <IonIcon slot="start" icon={accessibilityOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch
                                checked={reducirMovimiento}
                                onIonChange={(e) => setReducirMovimiento(e.detail.checked)}
                            >
                                <Rotulo>
                                    Reducir movimiento
                                    <Nota className="prefs-hint">
                                        Quita las animaciones de entrada y las transiciones entre pantallas.
                                    </Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                    </Seccion>

                    {/* ── Información ─────────────────────────────────────── */}
                    <Seccion>
                        <Renglon button detail lines="none" onClick={() => setAcercaAbierto(true)}>
                            <IonIcon slot="start" icon={informationCircle} color="medium" aria-hidden="true" />
                            <Rotulo>Acerca de <MarcaSimdes /></Rotulo>
                        </Renglon>
                    </Seccion>

                    {/* ── Sesión ──────────────────────────────────────────── */}
                    <Seccion>
                        {/* "Salir" en los dos casos: al invitado, "cerrar
                            sesión" le sugiere que tenía una cuenta. La
                            diferencia se explica en el aviso de confirmación
                            (ver utils/useLogoutConfirm). */}
                        <Renglon button detail={false} lines="none" onClick={() => confirmLogout()}>
                            <IonIcon slot="start" icon={exit} color="danger" aria-hidden="true" />
                            <Rotulo color="danger">Salir</Rotulo>
                        </Renglon>
                    </Seccion>

                    <Nota className="prefs-version">
                        <MarcaSimdes /> versión <span className="mono">1.0.0</span>
                    </Nota>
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
