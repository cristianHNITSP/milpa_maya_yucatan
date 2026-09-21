import { useState } from 'react';
import { usePlatform } from '../context/PlatformContext';
import { IonHeader, IonToolbar, IonTitle, IonButtons, IonProgressBar, useIonActionSheet } from '@ionic/react';
import { menuController } from '@ionic/core/components';
import {
    search,
    ellipsisHorizontal,
    ellipsisVertical,
    notificationsOutline,
    cog,
    settings,
    exit,
    person,
    personOutline,
} from 'ionicons/icons';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { useAvisosBusquedas } from '../hooks/useAvisosBusquedas';
import NotificacionesModal from './NotificacionesModal';
import { useAuth } from '../context/AuthContext';
import { perfilEnCabeceraMovil } from '../utils/pestanas';
import { useLocation } from 'react-router';
import Counter from './bits/Counter';
import Boton from './bits/Boton';
import { esModoIOS } from '../utils/platform';

/**
 * Barra de navegación superior (móvil).
 *
 * @param {string}  title
 * @param {boolean} loading  muestra la barra de progreso indeterminada pegada
 *                           al borde inferior de la barra de navegación, que es
 *                           donde la ponen tanto iOS como Material. Es el sitio
 *                           nativo: colgada de un toolbar de contenido (el de
 *                           los segmentos) se leía como si estuviera cargando
 *                           ese control, no la pantalla.
 * @param {Function} [onSearch]  qué hacer al tocar la lupa de la barra. El
 *                           botón vivía aquí SIN acción conectada — tocarlo no
 *                           hacía nada (reportado: "presiono la lupa y no pasa
 *                           nada"). Solo la página del mapa tiene hoy algo que
 *                           buscar (pages/MapPage.jsx, ver utils/buscarLugar.js);
 *                           el resto de páginas simplemente no pasa esta prop y
 *                           el botón no se muestra, en vez de quedar muerto.
 */
const AppHeader = ({ title, loading = false, onSearch }) => {

    const { isIOS } = usePlatform();
    const { puedeAdministrar } = useAuth();
    // Con un número impar de pestañas, "Mi perfil" sale del Dock (para que
    // el «+» quede al centro) y vive aquí, como avatar (utils/pestanas.js).
    const perfilAqui = perfilEnCabeceraMovil(puedeAdministrar);
    // Estando en Mi perfil, el avatar hace de "pestaña activa" (el Dock no
    // tiene ninguna encendida entonces).
    const enPerfil = useLocation().pathname.toLowerCase() === '/perfil';

    const [present] = useIonActionSheet();
    const confirmLogout = useLogoutConfirm();
    const [avisosAbierto, setAvisosAbierto] = useState(false);
    // La chapita sale de la MISMA fuente que el panel (utils/primerosPasos.js,
    // pub-sub): si cada uno contara por su cuenta, tarde o temprano la campana
    // diría "2" y el panel enseñaría uno.
    const { pasos: pasosPendientes } = usePrimerosPasos();
    const { sinLeer: reportesSinLeer } = useAvisosReportes();
    // Los dos conteos suman en la MISMA campana: para quien la mira hay
    // «cosas nuevas», no «cosas nuevas de dos clases». Separarlos en dos
    // insignias haría que la pantalla explicara su propia arquitectura.
    const { sinVer: proyectosSinVer } = useAvisosProyectos();
    // La campana cuenta lo que RECLAMA ATENCIÓN: pasos por hacer y reportes
    // que aún no se han visto. Un reporte ya leído sigue en el panel para poder
    // volver a descargarlo, pero deja de contar — si no, el número no baja
    // nunca y la campana pasa a ser decorativa.
    // Y las descargas sin conexión que el servidor ya actualizó.
    const { pendientes: descargasViejas } = useAvisosDescargas();
    // Las búsquedas del bot también cuentan en la campana: una que sigue
    // corriendo es justo lo que el usuario quiere poder consultar tras
    // cambiar de sección, y sin número nadie abre el panel a comprobar.
    const { pendientes: busquedasPendientes } = useAvisosBusquedas();
    const pendientes = pasosPendientes.length + reportesSinLeer + proyectosSinVer
        + descargasViejas + busquedasPendientes;

    const openOptions = () => present({
        header: 'Opciones',
        buttons: [
            {
                text: 'Preferencias',
                icon: isIOS ? cog : settings,
                handler: () => menuController.open('preferencias')
            },
            {
                text: 'Salir',
                icon: exit,
                role: 'destructive',
                handler: () => confirmLogout(),
            },
            {
                text: 'Cancelar',
                role: 'cancel'
            }
        ],
    });

    return (
    <IonHeader className="app-header">
        <IonToolbar>
            {/* Antes se montaba SIEMPRE, con o sin `onSearch` — un botón que no
                hace nada es peor que no tener botón: invita a tocarlo. */}
            {onSearch && (
                <IonButtons slot="start">
                    <Boton variante="claro" icono={search} onClick={onSearch} aria-label="Buscar" />
                </IonButtons>
            )}

            <IonTitle>{title}</IonTitle>

            <IonButtons slot="end">
                {/* Mi perfil, cuando no cabe simétrico en el Dock: un icono
                    más de la barra, como sus vecinos (antes una foto que el
                    botón recortaba en un cuadro). Relleno y de color de
                    marca estando en Mi perfil: la "pestaña activa". */}
                {perfilAqui && (
                    <Boton variante="claro" icono={enPerfil ? person : personOutline} className={`header-perfil${enPerfil ? ' header-perfil--activo' : ''}`} aria-current={enPerfil ? 'page' : undefined} onClick={() => document.getElementById('tab-button-perfil')?.click()} aria-label="Mi perfil" />
                )}
                {/* La campana, ANTES del menú de opciones. Los avisos tienen
                    panel propio (components/NotificacionesModal.jsx) y no viven
                    dentro de Preferencias: ahí se decide si los quieres, aquí se
                    leen. Es la misma separación que hace cualquier sistema
                    operativo entre Ajustes y la bandeja de notificaciones.

                    A la izquierda del botón de opciones porque en las dos
                    plataformas lo accesorio va pegado al borde y lo frecuente
                    hacia dentro. */}
                {/* La insignia cuelga de la esquina del icono, como se marca
                    una campana; va en el propio botón (bits/Boton ya no recorta
                    lo que sale de él, a diferencia del IonButton de antes). */}
                <Boton
                    variante="claro"
                    icono={notificationsOutline}
                    className="header-avisos"
                    onClick={() => setAvisosAbierto(true)}
                    aria-label={`Avisos${pendientes ? `, ${pendientes} sin leer` : ''}`}
                >
                    {pendientes > 0 && (
                        <span className="header-avisos__insignia mono" aria-hidden="true">
                            <Counter value={pendientes} />
                        </span>
                    )}
                </Boton>
                <Boton
                    variante="claro"
                    icono={esModoIOS() ? ellipsisHorizontal : ellipsisVertical}
                    onClick={openOptions}
                    aria-label="Más opciones"
                />
            </IonButtons>

            {/* Dentro del IonToolbar, Ionic la ancla en absoluto a su borde
                inferior — por eso no desplaza nada al aparecer.

                Antes se mantenía SIEMPRE montada, cruzando solo la opacidad
                por estilo en línea, para evitar un salto de un frame al
                aparecer. Se cambió a montar/desmontar por `loading`:
                verificado en vivo que, con la página oculta por el router de
                pestañas (ir a otra pantalla y volver — ver
                components/AjustesMapaModal.jsx), Ionic reinicia el elemento nativo
                por su cuenta y le borra el estilo en línea; como `loading`
                no había cambiado, React nunca lo volvía a escribir, así que
                la barra se quedaba con la opacidad que le dejara Ionic al
                reactivarse la página — a veces visible, a veces "pegada"
                mostrando carga infinita sin que nada estuviera cargando de
                verdad (reportado con captura). Sin el nodo montado no hay
                estilo que perder: se pierde el fundido de entrada, pero no
                hay forma de que quede atascada. */}
            {loading && (
                <IonProgressBar type="indeterminate" color="primary" />
            )}
        </IonToolbar>

        <NotificacionesModal
            isOpen={avisosAbierto}
            onDidDismiss={() => setAvisosAbierto(false)}
        />
    </IonHeader>
    );
};

export default AppHeader;
