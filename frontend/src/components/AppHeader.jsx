import { useState } from 'react';
import { menuController } from '@ionic/core/components';
import { search, notificationsOutline } from 'ionicons/icons';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { useAvisosBusquedas } from '../hooks/useAvisosBusquedas';
import NotificacionesModal from './NotificacionesModal';
import { useAuth } from '../context/AuthContext';
import { useLocation } from 'react-router';
import Counter from './bits/Counter';
import Boton from './bits/Boton';
import Cabecera from './bits/Cabecera';
import Avatar from './bits/Avatar';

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
    const { perfil, esInvitado } = useAuth();
    // Estando en Mi perfil, el avatar hace de "pestaña activa".
    const enPerfil = useLocation().pathname.toLowerCase() === '/perfil';

    const [avisosAbierto, setAvisosAbierto] = useState(false);
    // La chapita sale de la MISMA fuente que el panel (utils/primerosPasos.js,
    // pub-sub): si cada uno contara por su cuenta, tarde o temprano la campana
    // diría "2" y el panel enseñaría uno.
    const { pasos: pasosPendientes } = usePrimerosPasos();
    const { sinLeer: reportesSinLeer } = useAvisosReportes();
    // Los conteos suman en la MISMA campana: para quien la mira hay «cosas
    // nuevas», no «cosas nuevas de cinco clases». Cuenta lo que RECLAMA
    // ATENCIÓN: pasos por hacer, reportes y proyectos sin ver, descargas que
    // el servidor ya actualizó y búsquedas del bot en curso.
    const { sinVer: proyectosSinVer } = useAvisosProyectos();
    const { pendientes: descargasViejas } = useAvisosDescargas();
    const { pendientes: busquedasPendientes } = useAvisosBusquedas();
    const pendientes = pasosPendientes.length + reportesSinLeer + proyectosSinVer
        + descargasViejas + busquedasPendientes;

    return (
        <Cabecera
            className="app-header"
            titulo={title}
            cargando={loading}
            // ── El avatar abre el panel: el patrón de X ─────────────────────
            // Tu cara, arriba a la izquierda, lleva a TU sitio: la cuenta y
            // las preferencias (components/PreferenciasMenu.jsx), que también
            // se abre deslizando. Sustituye al menú "…" (Preferencias, Salir)
            // y al icono de Mi perfil, que solo repetían lo que ya está en el
            // panel: dos puertas a lo mismo, y ninguna decía de quién era la
            // cuenta.
            inicio={(
                <button
                    type="button"
                    className="cabecera__avatar"
                    data-activo={enPerfil ? '' : undefined}
                    aria-current={enPerfil ? 'page' : undefined}
                    aria-haspopup="menu"
                    aria-label="Tu cuenta y preferencias"
                    onClick={() => menuController.toggle('preferencias')}
                >
                    <Avatar perfil={perfil} invitado={esInvitado} tam={32} />
                </button>
            )}
            fin={(
                <>
                    {/* Solo si la pantalla tiene algo que buscar: un botón
                        que no hace nada invita a tocarlo (reportado: "presiono
                        la lupa y no pasa nada"). */}
                    {onSearch && (
                        <Boton variante="claro" icono={search} onClick={onSearch} aria-label="Buscar" />
                    )}
                    {/* La campana: los avisos tienen panel propio
                        (NotificacionesModal) y no viven en Preferencias. Ahí se
                        decide si los quieres; aquí se leen. La insignia cuelga
                        de la esquina del icono. */}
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
                </>
            )}
        >
            <NotificacionesModal
                isOpen={avisosAbierto}
                onDidDismiss={() => setAvisosAbierto(false)}
            />
        </Cabecera>
    );
};

export default AppHeader;
