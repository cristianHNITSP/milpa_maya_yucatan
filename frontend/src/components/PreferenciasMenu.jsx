import { useState, useEffect, useRef } from 'react';
import { IonMenu, IonContent, IonIcon, useIonAlert, createAnimation } from '@ionic/react';
import SquishSwitch from './bits/SquishSwitch';
import { alCambiarConsejosSolos, consejosSolos, fijarConsejosSolos } from '../utils/consejosSolos';
import { alCambiarVoz, fijarVoz, vozActiva } from '../utils/vozHojita';
import { menuController } from '@ionic/core/components';
import { presentarAviso, AVISO_DESCARTABLE } from '../utils/avisos';
import {
    language,
    notifications,
    informationCircleOutline,
    exit,
    chevronForward,
    contrastOutline,
    textOutline,
    accessibilityOutline,
    sunnyOutline,
    moonOutline,
    phonePortraitOutline,
    refreshOutline,
    colorPaletteOutline,
    cloudDownloadOutline,
    cloudOfflineOutline,
    layersOutline,
    bulbOutline, volumeHighOutline,
} from 'ionicons/icons';

import { useTheme } from '../context/ThemeContext';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { usarSoloDescargas, establecerUsarSoloDescargas } from '../hooks/useNetworkStatus';
import { PALETAS } from '../context/themeOptions';
import { useAccessibility, ESCALA_MIN, ESCALA_MAX, ESCALA_PASO } from '../context/AccessibilityContext';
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
import Avatar from './bits/Avatar';
import Cabecera from './bits/Cabecera';
import SpotlightCard from './bits/SpotlightCard';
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
// Desde CUALQUIER punto, como en las apps modernas — pero con criterio.
//
// `maxEdgeStart` no tiene un valor "toda la pantalla": es un número de
// píxeles desde el borde, así que se le pasa uno mayor que cualquier
// pantalla. Eso solo, sin más, es lo que hacía que cualquier arrastre
// horizontal —pestañas, pastillas, carrusel, mapa— abriera o cerrara el
// panel. Quien decide de verdad es el filtro de abajo (`alTocar`), que mira
// DÓNDE nació el toque y apaga el gesto cuando ese sitio ya tiene el suyo.
// Pegarlo al borde tampoco vale: ahí manda el gesto nativo de "atrás" de
// iOS.
const MAX_EDGE_START_PX = 99999;

// ── Cómo entra el panel ────────────────────────────────────────────────────
// En iPhone, el de X: la pantalla entera (cabecera y Dock incluidos) se
// EMPUJA con el dedo hacia la derecha, con sus esquinas redondeadas y
// sombra, y el panel aparece por DEBAJO con un poco de paralaje (entra desde
// un 30 % más atrás, no desde el filo). Tocar la franja de pantalla que queda
// a la vista lo cierra.
//
// Es una animación de menú registrada en Ionic, no un gesto propio: el gesto
// de Ionic la conduce 1:1 con el dedo (`progressStep`), la suelta con su
// inercia y se encarga del foco, del Escape y de la accesibilidad. Solo se
// define QUÉ se mueve. `translate` aquí es navegación (excepción de §1.4).
//
// En Android y en escritorio, el cajón modal de Material 3 (`overlay` de
// Ionic): por encima de la pantalla, con velo. Es lo nativo en cada una.
const TIPO_EMPUJE = 'empuje';
menuController.registerAnimation(TIPO_EMPUJE, (menu) => {
    const ancho = menu.width;
    const signo = menu.isEndSide ? -1 : 1;
    const panel = createAnimation()
        .addElement(menu.menuInnerEl)
        .fromTo('transform', `translateX(${-signo * Math.round(ancho * 0.3)}px)`, 'translateX(0px)');
    const pantalla = createAnimation()
        .addElement(menu.contentEl)
        .fromTo('transform', 'translateX(0px)', `translateX(${signo * ancho}px)`);
    return createAnimation().duration(380).addAnimation([panel, pantalla]);
});

// Girar el teléfono con el panel abriéndose o cerrándose cortaba la animación
// de Ionic a medias: la pantalla quedaba EMPUJADA (corrida a la derecha, sin
// panel a la vista) o el cierre se perdía (reportado con captura;
// reproducido). Al asentarse el giro, el panel se cierra SIN animación: Ionic
// limpia su estado y la pantalla vuelve a su sitio. Fuera de React a
// propósito: girar cambia el armazón y el componente se vuelve a montar, lo
// que cancelaba un temporizador del efecto (medido).
if (typeof window !== 'undefined') {
    let reloj = 0;
    let ancho = window.innerWidth;
    const alGirar = () => {
        if (Math.abs(window.innerWidth - ancho) < 2) return; // la barra del navegador no cuenta
        ancho = window.innerWidth;
        clearTimeout(reloj);
        let intentos = 0;
        const cerrar = async () => {
            const m = document.querySelector('ion-menu[menu-id="preferencias"]');
            if (!m) return;
            await m.close(false);
            // Ionic ignora el cierre mientras su animación corre, y a media
            // apertura aún no cuenta como «abierto»: se insiste (máx. ~2 s).
            if ((m.isAnimating || await m.isOpen()) && ++intentos < 10) reloj = setTimeout(cerrar, 200);
        };
        reloj = setTimeout(cerrar, 450);
    };
    window.addEventListener('resize', alGirar);
    window.addEventListener('orientationchange', alGirar);
}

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
const PreferenciasMenu = () => {
    const { modo, setModo, dark, paleta, setPaleta, paletaFijaModo } = useTheme();
    const {
        escalaTexto, setEscalaTexto,
        altoContraste, setAltoContraste,
        negrita, setNegrita,
        reducirMovimiento, setReducirMovimiento,
        restablecer, enDefecto, reinicioPendiente,
    } = useAccessibility();
    const [presentAlert] = useIonAlert();
    const presentToast = presentarAviso; // ver utils/avisos.js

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


    // ── Quién puede abrir el panel deslizando ──────────────────────────────
    // La REGLA DE BASE (la de siempre, como en Android e iOS): el gesto cubre
    // toda la pantalla, solo con tacto, y se APAGA ENTERO mientras haya un
    // mapa interactivo montado (el grande o el de un modal): ahí el arrastre
    // horizontal ya es la cámara, el trazo o el pintor de mecates.
    //
    // Encima, un VETO por toque: si el dedo nace sobre algo que ya usa el
    // arrastre (pestañas, pastillas, un deslizador, una fila que se desliza,
    // una tira que se desplaza de lado…), ese toque no abre ni cierra el
    // panel. El veto solo APAGA; nunca enciende lo que la regla de base tiene
    // apagado. Antes, al soltar, lo volvía a encender a ciegas, y en el mapa
    // bastaba un toque para que el panel volviera a abrirse al deslizar
    // (reportado: "en el mapa grande no puede activarse… y lo volviste
    // global, rompiendo").
    //
    // Se aplica DIRECTO sobre el `ion-menu` (su propiedad `swipeGesture`
    // desengancha el gesto en el acto): `menuController.swipeGesture` es
    // asíncrono y podía llegar después de que Ionic ya hubiera armado el
    // gesto con ESE toque. Y se escucha en `pointerdown` Y `touchstart`, en
    // captura: Ionic arma su gesto en el `touchstart` del documento (fase de
    // burbuja), y el orden entre puntero y toque no es el mismo en todos los
    // navegadores.
    const [consejosAuto, setConsejosAuto] = useState(consejosSolos);
    useEffect(() => alCambiarConsejosSolos(setConsejosAuto), []);
    const [vozHojita, setVozHojita] = useState(vozActiva);
    useEffect(() => alCambiarVoz(setVozHojita), []);
    const menuRef = useRef(null);
    const baseRef = useRef(false);
    const base = !sinTacto() && !mapaAbierto;
    useEffect(() => {
        baseRef.current = base;
        if (menuRef.current) menuRef.current.swipeGesture = base;
    }, [base]);
    useEffect(() => {
        if (sinTacto()) return undefined;
        // Todo lo que YA usa el dedo de lado (o lo arrastra). `[data-gesto-
        // propio]` es la puerta para lo que venga.
        const PROPIOS = [
            '.rubber-segment', '.rubber-segment-desliza', '.jelly-radio', '.filtro-pildoras',
            '.carrusel', '.bits-dock', '.swipe-row', '.slide-commit', '.scrub-field',
            '.wake-slider', '.sling-button', '.hold-button', '.fuse-button', '.squish-switch',
            'input[type="range"]', 'ion-range', 'ion-reorder', 'canvas', '.maplibregl-map',
            '.op-grafica', '.op-chispa', '.dispersion-caja', '.op-ranking', '.op-barras',
            '.glide-select__menu', '.glide-select__disparador',
            // Una tabla ancha NO va aquí: si de verdad se desplaza de lado la
            // atrapa `conDesplazamientoLateral`, y si cabe no tiene gesto. Ni
            // la rejilla de parcelas: vetarla dejaba toda Mis Parcelas sin
            // poder abrir el panel deslizando.
            // Dentro de una hoja o un diálogo manda su propio gesto (cerrar
            // deslizando), no el del panel de al lado.
            'ion-modal', 'ion-popover', 'ion-action-sheet', 'ion-alert',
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
        const poner = (v) => {
            const m = menuRef.current;
            if (m && m.swipeGesture !== v) m.swipeGesture = v;
        };
        let vetado = false;
        // ── "Tirar para actualizar" no le gana a un arrastre de LADO ─────────
        //
        // Con la lista arriba del todo (lo normal al entrar a una página), el
        // IonRefresher de AppLayout arma su gesto en cada toque con prioridad
        // 31, y el del panel tiene 30. El del panel se decide a los 10 px, el
        // del refresher a los 20: durante ese tramo el refresher sigue
        // "pendiente" con más prioridad, el panel pierde la captura y ABORTA
        // el gesto entero. Medido en Mis Parcelas con toques CDP: desde
        // ningún punto de las tarjetas se abría; con la lista bajada 40 px
        // (sin refresher armado), desde todos. Reportado: "no deja deslizar
        // para abrir el menú… tengo que deslizar sobre espacios muy concretos".
        //
        // Un dedo que va claramente de lado no está tirando para actualizar:
        // en cuanto se ve la intención (unos 6 px, antes de los 10 del panel)
        // se desactivan los refresher —su propiedad `disabled`, que libera su
        // turno en el árbitro de gestos de Ionic— y se reactivan al soltar.
        let inicio = null;
        let apagados = [];
        const alMover = (e) => {
            if (!inicio || apagados.length || e.touches?.length !== 1) return;
            const t = e.touches[0];
            const dx = Math.abs(t.clientX - inicio.x);
            const dy = Math.abs(t.clientY - inicio.y);
            if (dx * dx + dy * dy < 36) return;
            if (dx > dy * 1.2) {
                apagados = [...document.querySelectorAll('ion-refresher')].filter((r) => !r.disabled);
                apagados.forEach((r) => { r.disabled = true; });
            }
            inicio = null; // decidido: ya no se vuelve a mirar en este toque
        };
        const alTocar = (e) => {
            if (e.pointerType === 'mouse') return;
            const t = e.target;
            vetado = Boolean(t?.closest?.(PROPIOS)) || conDesplazamientoLateral(t);
            poner(baseRef.current && !vetado);
            if (e.type === 'touchstart' && e.touches.length === 1) {
                inicio = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
        };
        const alSoltar = () => {
            inicio = null;
            if (apagados.length) {
                apagados.forEach((r) => { r.disabled = false; });
                apagados = [];
            }
            if (!vetado) return;
            vetado = false;
            poner(baseRef.current);
        };
        const cap = { capture: true, passive: true };
        document.addEventListener('pointerdown', alTocar, cap);
        document.addEventListener('touchstart', alTocar, cap);
        document.addEventListener('touchmove', alMover, cap);
        document.addEventListener('pointerup', alSoltar, cap);
        document.addEventListener('pointercancel', alSoltar, cap);
        document.addEventListener('touchend', alSoltar, cap);
        document.addEventListener('touchcancel', alSoltar, cap);
        return () => {
            document.removeEventListener('pointerdown', alTocar, cap);
            document.removeEventListener('touchstart', alTocar, cap);
            document.removeEventListener('touchmove', alMover, cap);
            document.removeEventListener('pointerup', alSoltar, cap);
            document.removeEventListener('pointercancel', alSoltar, cap);
            document.removeEventListener('touchend', alSoltar, cap);
            document.removeEventListener('touchcancel', alSoltar, cap);
        };
    }, []);
    useEffect(() => onCambioMapaAbierto(setMapaAbierto), []);

    const { esInvitado, perfil } = useAuth();
    const confirmLogout = useLogoutConfirm();
    const rol = perfil ? (ROLES[perfil.rol] ?? { label: perfil.rol, tono: 'medium' }) : null;
    // Al invitado no: su nombre YA dice "Invitado" y la pastilla lo repetía.
    const mostrarRol = perfil && !esInvitado && perfil.rol !== 'agricultor';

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

    const cerrar = () => menuController.close('preferencias');
    // A Mi perfil por el botón de su pestaña (el mismo camino que el Dock:
    // con IonTabs es el único fiable, ver MainTabs.jsx).
    const irAPerfil = () => {
        cerrar();
        document.getElementById('tab-button-perfil')?.click();
    };

    return (
        // SIEMPRE por la izquierda, y SIEMPRE empujando la pantalla (pedido:
        // "no me gusta que el panel esté sobre el contenido"): la animación
        // `empuje` de arriba, en todas las plataformas.
        <IonMenu
            ref={menuRef}
            menuId="preferencias"
            contentId="main-content"
            type={TIPO_EMPUJE}
            side="start"
            className="cajon"
            // Con mouse/trackpad el arrastre no tiene sentido; y mientras hay un
            // mapa interactivo montado tampoco (ver `base` arriba). El botón de
            // abrir (el avatar de la cabecera, o el raíl) funciona siempre.
            swipeGesture={base}
            // Desde CUALQUIER punto de la pantalla, no solo desde el filo (ahí
            // manda el gesto de "atrás" de iOS). Quién puede y quién no lo
            // decide el veto de arriba.
            maxEdgeStart={MAX_EDGE_START_PX}
            // Mientras el panel EMPUJA la pantalla, lo que lleva vidrio
            // (leyendas, créditos, controles del mapa) deja el desenfoque:
            // WebKit (iPhone) deja de pintar lo que tiene `backdrop-filter`
            // dentro de algo que se anima con `transform`, y desaparecían a
            // media animación (reportado). Ver PreferenciasMenu.css.
            onIonWillOpen={() => document.documentElement.classList.add('cajon-empuja')}
            onIonDidClose={() => document.documentElement.classList.remove('cajon-empuja')}
        >
            <Cabecera
                variante="hoja"
                titulo="Preferencias"
                fin={<Boton variante="claro" onClick={cerrar}>Listo</Boton>}
            />

            <IonContent className="prefs-content">
                <div className="lq-stagger">
                    {/* ── Tu cuenta ───────────────────────────────────────────
                        Una tarjeta del kit (SpotlightCard: la luz sigue al
                        cursor o sale donde tocas) con tu cara, tu nombre, tu
                        correo y tu rol; toda ella lleva a Mi perfil. El
                        invitado no tiene nombre ni correo: se dice qué le
                        falta en vez de fingir una cuenta de nadie. */}
                    <SpotlightCard as="button" type="button" className="seccion prefs-cuenta" onClick={irAPerfil}>
                        <Avatar perfil={perfil} invitado={esInvitado} tam={52} />
                        <span className="prefs-cuenta__datos">
                            <span className="prefs-cuenta__nombre">
                                {/* "Invitado", no "Sin cuenta": SÍ tiene una sesión, con sus
                                    parcelas y sus cálculos; lo que no tiene es una cuenta que
                                    los conserve (reportado). */}
                                {esInvitado ? 'Invitado' : `${perfil?.nombre ?? ''} ${perfil?.apellido_paterno ?? ''}`.trim()}
                            </span>
                            <span className="prefs-cuenta__correo">
                                {esInvitado ? 'Crea tu cuenta para conservar tus parcelas y cálculos' : perfil?.email}
                            </span>
                            {mostrarRol && (
                                <Pastilla className={`chip-tint chip-tint--${rol.tono} prefs-cuenta__rol`}>{rol.label}</Pastilla>
                            )}
                        </span>
                        <IonIcon icon={chevronForward} className="prefs-cuenta__flecha" aria-hidden="true" />
                    </SpotlightCard>

                    {/* ── Apariencia ──────────────────────────────────────────
                        La paleta y el modo claro/oscuro son la misma decisión
                        —cómo se ve la app— y la segunda depende de la primera
                        (Deep es oscura nativa y desactiva el modo). */}
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>Apariencia</Rotulo>
                        </SeccionTitulo>
                        <GrupoRadio value={paleta} onIonChange={(e) => setPaleta(e.detail.value)} aria-label="Paleta">
                            {PALETAS.map((x) => (
                                <Renglon key={x.valor}>
                                    <IonIcon
                                        slot="start"
                                        icon={colorPaletteOutline}
                                        color={paleta === x.valor ? 'primary' : 'medium'}
                                        aria-hidden="true"
                                    />
                                    <OpcionRadio value={x.valor}>
                                        <Rotulo>
                                            {x.label}
                                            <Nota className="prefs-hint">{x.nota}</Nota>
                                        </Rotulo>
                                    </OpcionRadio>
                                </Renglon>
                            ))}
                        </GrupoRadio>
                        <Renglon lines="none">
                            {/* Un selector y no pastillas: tres opciones con
                                nombre no caben en una fila del panel, y una
                                fila que se desliza de lado competía con el
                                gesto del propio panel. */}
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
                    <Nota className="prefs-nota">
                        {paletaFijaModo
                            ? `El tema ${PALETAS.find((x) => x.valor === paleta)?.label ?? ''} es oscuro nativo: el modo claro/oscuro no aplica.`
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
                                    <Opcion key={valor} value={valor} disabled={!disponible}>{label}</Opcion>
                                ))}
                            </GlideSelect>
                        </Renglon>
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={notifications} color="medium" aria-hidden="true" />
                            <Rotulo>
                                Notificaciones
                                <Nota className="prefs-hint">Avisos de mantenimiento estimado y nuevas propuestas.</Nota>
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
                    {/* Aquí solo se decide si quieres avisos; leerlos es la
                        campana de la cabecera (NotificacionesModal). */}
                    <Nota className="prefs-nota">
                        {general.notif
                            ? 'Los avisos que recibas se leen en la campana de arriba.'
                            : 'Con los avisos apagados no te llegará nada, ni de mantenimiento ni de propuestas nuevas.'}
                    </Nota>

                    {/* ── Mapa y datos ──────────────────────────────────────── */}
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>Mapa y datos</Rotulo>
                        </SeccionTitulo>
                        <Renglon button detail onClick={() => setAjustesMapaAbierto(true)}>
                            <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                            <Rotulo>
                                Ajustes avanzados del mapa
                                <Nota className="prefs-hint">Cómo se ve la vegetación y qué datos se pintan encima.</Nota>
                            </Rotulo>
                        </Renglon>
                        <Renglon button detail onClick={() => setDescargasAbierto(true)}>
                            <IonIcon slot="start" icon={cloudDownloadOutline} color="medium" aria-hidden="true" />
                            <Rotulo>
                                Descargas para trabajar sin internet
                                <Nota className="prefs-hint">Vegetación, Ciudad 3D, negocios y capas de datos de todo el estado.</Nota>
                            </Rotulo>
                        </Renglon>
                        {/* "Usar solo lo descargado": obliga a la app a
                            comportarse como si SOLO existiera lo guardado en el
                            dispositivo, aunque haya red, para comprobar qué
                            tanto del mapa funciona sin internet sin cortar la
                            conexión de verdad (hooks/useNetworkStatus.js). */}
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
                                    <Nota className="prefs-hint">Para probar el mapa sin internet, sin desconectarte de verdad.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                    </Seccion>

                    {/* ── Ayuda (Hojita) ─────────────────────────────────── */}
                    <Seccion>
                        <SeccionTitulo>
                            <Rotulo>Ayuda</Rotulo>
                        </SeccionTitulo>
                        <Renglon>
                            <IonIcon slot="start" icon={bulbOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch checked={consejosAuto} onIonChange={(e) => { fijarConsejosSolos(e.detail.checked); setConsejosAuto(e.detail.checked); }}>
                                <Rotulo className="ion-text-wrap">
                                    Consejos automáticos
                                    <Nota className="prefs-hint">El asistente abre consejos solo cuando te quedas quieto. Apagado, solo salen al tocar el foco.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={volumeHighOutline} color="medium" aria-hidden="true" />
                            {/* Encendido = silenciado: el interruptor dice lo que se HACE. */}
                            <SquishSwitch checked={!vozHojita} onIonChange={(e) => { fijarVoz(!e.detail.checked); setVozHojita(!e.detail.checked); }}>
                                <Rotulo className="ion-text-wrap">
                                    Silenciar asistente
                                    <Nota className="prefs-hint">Encendido, el asistente deja de leer en voz alta las guías y los consejos.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                    </Seccion>

                    {/* ── Accesibilidad ───────────────────────────────────── */}
                    <Seccion>
                        {/* "Restablecer" al lado del título; baja de línea
                            solo si no cabe. */}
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
                            {/* WakeSlider: la barra entera es el blanco del
                                dedo y el valor se ve siempre. Sus toques no
                                suben al documento: el gesto del panel no se
                                los lleva. */}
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
                            <SquishSwitch checked={altoContraste} onIonChange={(e) => setAltoContraste(e.detail.checked)}>
                                <Rotulo>
                                    Alto contraste
                                    <Nota className="prefs-hint">Colores más marcados y sin efectos de cristal.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                        <Renglon>
                            <IonIcon slot="start" icon={textOutline} color="medium" aria-hidden="true" />
                            <SquishSwitch checked={negrita} onIonChange={(e) => setNegrita(e.detail.checked)}>
                                <Rotulo>
                                    Texto en negrita
                                    <Nota className="prefs-hint">Engrosa la letra de toda la app sin cambiar su tamaño.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                        {/* El valor con el que arrancó la app gobierna hasta la
                            próxima carga (AccessibilityContext.jsx): alternarlo
                            en caliente reiniciaba de golpe las animaciones ya
                            asentadas. */}
                        {reinicioPendiente && (
                            <div className="aviso-ubicacion__banner lq-enter prefs-aviso-reinicio">
                                <div className="aviso-ubicacion__content">
                                    <p className="aviso-ubicacion__titulo">Hace falta recargar</p>
                                    <p className="aviso-ubicacion__cuerpo">
                                        "Reducir movimiento" se aplica del todo hasta que
                                        recargues la app, igual que las animaciones propias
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
                            <SquishSwitch checked={reducirMovimiento} onIonChange={(e) => setReducirMovimiento(e.detail.checked)}>
                                <Rotulo>
                                    Reducir movimiento
                                    <Nota className="prefs-hint">Quita las animaciones de entrada y las transiciones entre pantallas.</Nota>
                                </Rotulo>
                            </SquishSwitch>
                        </Renglon>
                    </Seccion>

                    {/* ── Información ─────────────────────────────────────── */}
                    <Seccion>
                        <Renglon button detail lines="none" onClick={() => setAcercaAbierto(true)}>
                            <IonIcon slot="start" icon={informationCircleOutline} color="medium" aria-hidden="true" />
                            <Rotulo>Acerca de <MarcaSimdes /></Rotulo>
                        </Renglon>
                    </Seccion>

                    {/* ── Sesión ──────────────────────────────────────────────
                        "Salir" en los dos casos: al invitado, "cerrar sesión"
                        le sugiere que tenía una cuenta. La diferencia la
                        explica el aviso de confirmación (utils/useLogoutConfirm). */}
                    <Seccion>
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
