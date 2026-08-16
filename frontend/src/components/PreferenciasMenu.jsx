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
    IonChip,
    useIonAlert,
    useIonToast,
} from '@ionic/react';
import { menuController } from '@ionic/core/components';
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
    chevronForwardOutline,
    leafOutline,
    colorPaletteOutline,
    checkmarkOutline,
    cloudDownloadOutline,
    layersOutline,
    optionsOutline,
} from 'ionicons/icons';

import { useTheme } from '../context/ThemeContext';
import { PALETAS } from '../context/themeOptions';
import { useAccessibility, ESCALA_MIN, ESCALA_MAX, ESCALA_PASO } from '../context/AccessibilityContext';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { USUARIO, ROLES } from '../pages/data/perfil.data';
import { useAuth } from '../context/AuthContext';
import { ESTILOS_DOSEL, obtenerEstiloDosel, establecerEstiloDosel, onCambioEstiloDosel } from '../utils/doselEstilo';
import {
    obtenerRasterCapa,
    establecerActivo as establecerRasterActivo,
    establecerOpacidad as establecerRasterOpacidad,
    onCambioRasterCapa,
} from '../utils/rasterCapaEstilo';
import AcercaDeModal from './AcercaDeModal';
import DescargasRelieveModal from './DescargasRelieveModal';
import './PreferenciasMenu.css';

const STORAGE_GENERAL = 'prefs-general';

const IDIOMAS = [
    { valor: 'es-MX', label: 'Español' },
    { valor: 'en', label: 'English' },
    { valor: 'yua', label: 'Maya' },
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
const VistaPrevia = () => (
    <div className="prefs-preview lq-fade" aria-hidden="true">
        <div className="prefs-preview__row">
            <span className="ident-ic ident-ic--secondary">
                <IonIcon icon={leafOutline} />
            </span>
            <div className="prefs-preview__text">
                <strong>Parcela San Antonio</strong>
                <span className="prefs-preview__sub"><span className="mono">2.4</span> ha en Motul</span>
            </div>
        </div>
        <div className="chain">
            <span className="chain__seg">Maíz</span>
            <span className="chain__seg">HSP 5.6</span>
            <span className="chain__tag">Viable</span>
        </div>
    </div>
);

const PreferenciasMenu = ({ type = 'push' }) => {
    const { modo, setModo, dark, paleta, setPaleta, paletaFijaModo } = useTheme();
    const {
        escalaTexto, setEscalaTexto,
        altoContraste, setAltoContraste,
        negrita, setNegrita,
        reducirMovimiento, setReducirMovimiento,
        restablecer, enDefecto,
    } = useAccessibility();
    const confirmLogout = useLogoutConfirm();
    const { isDesktop } = useBreakpoint();
    const [presentAlert] = useIonAlert();
    const [presentToast] = useIonToast();

    const [general, setGeneral] = useState(cargarGeneral);
    const [acercaAbierto, setAcercaAbierto] = useState(false);
    const [descargasAbierto, setDescargasAbierto] = useState(false);
    // Estilo de color de la vegetación en el mapa (utils/doselEstilo.js) —
    // se suscribe en vez de leer una sola vez porque el mismo valor puede
    // cambiar desde otra pestaña/ventana (localStorage compartido) y así el
    // check ✓ de la lista no queda desactualizado.
    const [estiloDosel, setEstiloDoselState] = useState(obtenerEstiloDosel);
    useEffect(() => onCambioEstiloDosel(setEstiloDoselState), []);

    const [rasterCapa, setRasterCapaState] = useState(obtenerRasterCapa);
    useEffect(() => onCambioRasterCapa(setRasterCapaState), []);

    useEffect(() => {
        localStorage.setItem(STORAGE_GENERAL, JSON.stringify(general));
    }, [general]);

    const rol = ROLES[USUARIO.rol] ?? ROLES.productor;
    const { esInvitado } = useAuth();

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
                            position: 'bottom',
                            color: 'success',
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
                        <IonItem
                            button
                            detail={false}
                            lines="none"
                            routerLink="/perfil"
                            routerDirection="root"
                            onClick={irAPerfil}
                        >
                            {/* Una fila con dos columnas: los datos de la cuenta
                                (nombre, correo, rol) apilados, y el chevron
                                centrado aparte. El rol va DENTRO de la columna
                                de datos, no en slot="end": ahí competía con el
                                chevron y descuadraba la fila. */}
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
                                    {esInvitado ? 'Sin cuenta' : `${USUARIO.nombres} ${USUARIO.apellidoPaterno}`}
                                </h2>
                                <IonNote className="prefs-cuenta__correo">
                                    {esInvitado
                                        ? 'Entra con tu cuenta para ver tu perfil y tus parcelas'
                                        : USUARIO.correo}
                                </IonNote>
                                {!esInvitado && (
                                    <IonChip className={`chip-tint chip-tint--${rol.tono}`}>
                                        {rol.label}
                                    </IonChip>
                                )}
                            </IonLabel>
                            <IonIcon slot="end" icon={chevronForwardOutline} color="medium" aria-hidden="true" />
                        </IonItem>
                    </IonList>

                    {/* ── Tema (paleta / design system) ───────────────────── */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Tema</IonLabel>
                        </IonListHeader>

                        {PALETAS.map((p) => (
                            <IonItem
                                key={p.valor}
                                button
                                detail={false}
                                lines={p.valor === PALETAS[PALETAS.length - 1].valor ? 'none' : 'full'}
                                onClick={() => setPaleta(p.valor)}
                            >
                                <IonIcon
                                    slot="start"
                                    icon={colorPaletteOutline}
                                    color={paleta === p.valor ? 'primary' : 'medium'}
                                    aria-hidden="true"
                                />
                                <IonLabel>
                                    {p.label}
                                    <IonNote className="prefs-hint">
                                        {p.valor === 'deep'
                                            ? 'Azul profundo, oscuro nativo (Yucatán Milpa).'
                                            : 'Paleta CICY mate, con modo claro y oscuro.'}
                                    </IonNote>
                                </IonLabel>
                                {paleta === p.valor && (
                                    <IonIcon slot="end" icon={checkmarkOutline} color="primary" aria-hidden="true" />
                                )}
                            </IonItem>
                        ))}
                    </IonList>

                    {/* ── Apariencia ──────────────────────────────────────── */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Apariencia</IonLabel>
                        </IonListHeader>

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

                        <IonItem lines="none">
                            <IonNote className="prefs-hint">
                                {paletaFijaModo
                                    ? 'El tema SIMDES Deep es oscuro nativo: el modo claro/oscuro no aplica.'
                                    : modo === 'sistema'
                                      ? `Sigue al dispositivo, que ahora pide tema ${dark ? 'oscuro' : 'claro'}.`
                                      : `Siempre en tema ${modo}, sin importar el ajuste del dispositivo.`}
                            </IonNote>
                        </IonItem>

                        <IonItem lines="none">
                            <VistaPrevia />
                        </IonItem>
                    </IonList>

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
                                onIonChange={(e) => setGeneral((g) => ({ ...g, idioma: e.detail.value }))}
                            >
                                {IDIOMAS.map(({ valor, label }) => (
                                    <IonSelectOption key={valor} value={valor}>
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

                    {/* ── Accesibilidad ───────────────────────────────────── */}
                    <IonList inset>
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
                                pin
                                pinFormatter={(v) => `${v}%`}
                                value={Math.round(escalaTexto * 100)}
                                onIonInput={(e) => setEscalaTexto(e.detail.value / 100)}
                            >
                                <IonLabel slot="start" style={{ fontSize: '0.8rem' }} aria-hidden="true">A</IonLabel>
                                <IonLabel slot="end" style={{ fontSize: '1.4rem' }} aria-hidden="true">A</IonLabel>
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
                                Texto en negrita
                            </IonToggle>
                        </IonItem>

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

                    {/* ── Vegetación (mapa) ───────────────────────────────── */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Vegetación en el mapa</IonLabel>
                        </IonListHeader>

                        {ESTILOS_DOSEL.map((e, i) => (
                            <IonItem
                                key={e.valor}
                                button
                                detail={false}
                                lines={i === ESTILOS_DOSEL.length - 1 ? 'none' : 'full'}
                                onClick={() => establecerEstiloDosel(e.valor)}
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

                        <IonItem lines={rasterCapa.activo ? 'full' : 'none'}>
                            <IonIcon slot="start" icon={layersOutline} color="medium" aria-hidden="true" />
                            <IonToggle
                                checked={rasterCapa.activo}
                                onIonChange={(e) => establecerRasterActivo(e.detail.checked)}
                            >
                                <IonLabel>
                                    Mostrar capa de datos
                                    {/* Antes enumeraba las seis variables aquí.
                                        Sobraba: el selector "Variable" de justo
                                        debajo ya las lista, y en la columna
                                        estrecha del menú el texto caía en seis
                                        líneas cortas que ahogaban la fila. La
                                        pista dice QUÉ hace; el QUÉ variables lo
                                        responde el control siguiente. */}
                                    <IonNote className="prefs-hint">
                                        Pinta datos de clima y suelo sobre el mapa.
                                    </IonNote>
                                </IonLabel>
                            </IonToggle>
                        </IonItem>

                        {/* Solo activo/opacidad aquí — QUÉ variable ver ya se
                            elige desde el propio mapa (botón "Capas de
                            datos" en la columna de controles, ver
                            MapView.jsx/MapPage.jsx). Tenerlo también aquí
                            era el mismo control por partida doble, sin
                            necesidad: nadie abre Preferencias para elegir la
                            variable estando ya sobre el mapa mirándola. */}
                        {rasterCapa.activo && (
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={optionsOutline} color="medium" aria-hidden="true" />
                                <IonRange
                                    aria-label="Opacidad de la capa de datos"
                                    min={10}
                                    max={80}
                                    step={5}
                                    snaps
                                    pin
                                    pinFormatter={(v) => `${v}%`}
                                    value={Math.round(rasterCapa.opacidad * 100)}
                                    onIonInput={(e) => establecerRasterOpacidad(e.detail.value / 100)}
                                >
                                    <IonLabel slot="start" style={{ fontSize: '0.75rem' }}>Opacidad</IonLabel>
                                </IonRange>
                            </IonItem>
                        )}
                    </IonList>

                    {/* ── Datos sin conexión ──────────────────────────────── */}
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Datos sin conexión</IonLabel>
                        </IonListHeader>
                        <IonItem button detail lines="none" onClick={() => setDescargasAbierto(true)}>
                            <IonIcon slot="start" icon={cloudDownloadOutline} color="medium" aria-hidden="true" />
                            <IonLabel>
                                Relieve por municipio
                                <IonNote className="prefs-hint">
                                    Descarga el terreno de tu zona para usarlo en el mapa sin internet.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                    </IonList>

                    {/* ── Información ─────────────────────────────────────── */}
                    <IonList inset>
                        <IonItem button detail lines="none" onClick={() => setAcercaAbierto(true)}>
                            <IonIcon slot="start" icon={informationCircle} color="medium" aria-hidden="true" />
                            <IonLabel>Acerca de SIMDES</IonLabel>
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
                        SIMDES versión <span className="mono">1.0.0</span>
                    </IonNote>
                </div>
            </IonContent>

            <AcercaDeModal isOpen={acercaAbierto} onDidDismiss={() => setAcercaAbierto(false)} />
            <DescargasRelieveModal isOpen={descargasAbierto} onDidDismiss={() => setDescargasAbierto(false)} />
        </IonMenu>
    );
};

export default PreferenciasMenu;
