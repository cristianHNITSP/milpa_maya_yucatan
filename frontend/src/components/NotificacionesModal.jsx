import { useEffect } from 'react';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonIcon,
    IonNote,
    IonSpinner,
    IonProgressBar,
    useIonRouter,
} from '@ionic/react';
import {
    notificationsOffOutline, chevronForwardOutline,
    downloadOutline, leafOutline,
} from 'ionicons/icons';
import { esModoIOS } from '../utils/platform';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { pedirRegistro } from '../utils/accesoInicial';
import { descargarReporte } from '../utils/reportes';
import AvisoDocumento from './AvisoDocumento';
import { cuando, peso } from '../utils/formatoAviso';

// Cuántos documentos caben en el panel de la campana. El resto se ve en
// /notificaciones — ver el botón de abajo.
const TOPE_PANEL = 4;
import { useAuth } from '../context/AuthContext';
import { saludoPorHora } from '../utils/saludo';
import './NotificacionesModal.css';

/**
 * Avisos de SIMDES. Panel propio, no un apartado de Preferencias.
 *
 * Estuvo un rato dentro de Preferencias, bajo el interruptor de Notificaciones,
 * y se reportó que no pintaba nada ahí. Y es cierto: Preferencias es donde se
 * DECIDE si quieres avisos; leerlos es otra cosa y merece su sitio, igual que en
 * cualquier sistema operativo el interruptor está en Ajustes y los avisos en su
 * propia bandeja. Aquí solo hay avisos, nada más.
 *
 * Se abre desde la campana de la barra superior (components/AppHeader.jsx) y,
 * en escritorio, desde el raíl lateral (components/MainTabs.jsx).
 *
 * ── El único tipo de aviso real: "Primeros pasos" ──────────────────────────
 * No hay backend push ni WebSocket detrás de esto (ver utils/primerosPasos.js
 * para el porqué: no hace falta, el cliente puede simplemente PREGUNTAR).
 * Cada paso desaparece solo cuando su condición real deja de cumplirse — no
 * hay "marcar como visto". Sin pasos pendientes, se enseña el estado vacío de
 * verdad: no hay ningún otro tipo de aviso conectado todavía.
 */

const PasoOnboarding = ({ icono, titulo, cuerpo, onClick }) => (
    <article className="aviso aviso--accion" onClick={onClick} role="button" tabIndex={0}>
        <div className="aviso__cabecera">
            <span className="aviso__ic">
                <IonIcon icon={icono} aria-hidden="true" />
            </span>
            {/* Quién avisa y de qué, separados por TIPOGRAFÍA y no por un
                carácter: el nombre de la app en versalitas con más peso, la
                categoría detrás en redonda y más clara. Es como lo hace el
                sistema, y es lo que el punto medio estaba imitando mal. */}
            <span className="aviso__app">
                SIMDES<span className="aviso__categoria">Primeros pasos</span>
            </span>
        </div>
        <p className="aviso__titulo">{titulo}</p>
        <p className="aviso__cuerpo">{cuerpo}</p>
        <IonIcon className="aviso__flecha" icon={chevronForwardOutline} aria-hidden="true" />
    </article>
);

const NotificacionesModal = ({ isOpen, onDidDismiss }) => {
    const router = useIonRouter();
    const { pasos, cargando } = usePrimerosPasos();
    const { reportes, cargarLista, marcarLeidos } = useAvisosReportes();
    const { proyectos, marcarVistos } = useAvisosProyectos();

    // Abrir el panel es haberlos visto. Se marca al ABRIR y no al tocar cada
    // uno porque el aviso ya se leyó entero aquí: obligar a tocarlo para
    // apagarlo convertiría "ya lo vi" en una tarea. Los leídos siguen en la
    // lista, apagados, para poder volver a descargar; lo que dejan de hacer es
    // contar en la campana.
    //
    // En un tiempo muerto: marcarlos en el mismo cuadro en que se abre haría
    // que la señal de "nuevo" desapareciera antes de que la vista llegue.
    useEffect(() => {
        if (!isOpen) return undefined;
        cargarLista();
        const t = setTimeout(() => {
            marcarLeidos();
            // Se marcan los que se ESTÁN enseñando, por id. Marcar «todos
            // los del usuario» borraría uno que hubiera entrado entre pedir
            // la lista y marcarla, sin que nadie lo hubiera visto.
            marcarVistos(proyectos.map((p) => p.proyecto_id));
        }, 1200);
        return () => clearTimeout(t);
    }, [isOpen, cargarLista, marcarLeidos, marcarVistos, proyectos]);
    const { perfil, cerrarSesion } = useAuth();
    const primerNombre = perfil?.nombre?.split(' ')[0];

    // Un paso puede llevar a una PANTALLA o disparar una ACCIÓN. El de "crea
    // una cuenta" es lo segundo: no hay ruta de login a la que ir, salir del
    // modo invitado es lo que devuelve a la pantalla de acceso (ver App.jsx).
    const abrirPaso = (paso) => {
        onDidDismiss();
        if (paso.accion === 'registro') {
            // El orden importa: primero se deja pedida la intención y luego se
            // sale del modo invitado, porque salir es lo que monta la pantalla
            // de acceso y esa lee la bandera al montarse. Al revés llegaría
            // tarde y aterrizaría en el login.
            pedirRegistro();
            cerrarSesion();
            return;
        }
        router.push(paso.ruta, 'forward');
    };

    return (
        <IonModal
            className="avisos"
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            // Hoja arrastrable, igual que el resto de paneles de la app. Aquí no
            // hay nada que perder al cerrar —solo se lee—, así que sin `canDismiss`
            // ni confirmación: se baja y ya.
            //
            // ── Nunca a pantalla completa ───────────────────────────────
            // El tope era `1`, o sea el 100% del alto: la hoja tapaba la
            // pantalla entera y dejaba de leerse como una bandeja que se
            // asoma sobre lo que estabas haciendo — parecía otra pantalla,
            // y encima sin forma de ver qué había debajo. Se corta en 0.9:
            // sigue cabiendo todo y siempre queda el fondo asomando, que es
            // lo que dice "esto se baja y vuelves a lo tuyo".
            breakpoints={[0, 0.9]}
            initialBreakpoint={0.9}
            handle
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Avisos</IonTitle>
                    <IonButtons slot="end">
                        <IonButton strong={esModoIOS()} onClick={onDidDismiss}>
                            Listo
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent className="avisos__contenido">
                {primerNombre && (
                    <p className="avisos__saludo">{saludoPorHora()}, {primerNombre}</p>
                )}

                {proyectos.length > 0 && (
                    <>
                        <p className="avisos__etiqueta">Parcelas</p>
                        <div className="avisos__lista lq-stagger">
                            {proyectos.map((p) => {
                                const doc = p.documento;
                                const listo = doc?.estado === 'listo';
                                const fallo = doc?.estado === 'error';
                                return (
                                    <article
                                        key={p.proyecto_id}
                                        className="aviso aviso--doc"
                                    >
                                        <div className="aviso__cab">
                                            <span className="aviso__ic">
                                                <IonIcon icon={leafOutline} aria-hidden="true" />
                                            </span>
                                            <span className="aviso__app">
                                                SIMDES<span className="aviso__categoria">Parcelas</span>
                                            </span>
                                            <span className="aviso__nuevo">Nuevo</span>
                                        </div>
                                        <p className="aviso__titulo">
                                            {p.nombre || `Parcela ${p.parcela_id}`} ha sido dimensionada
                                        </p>
                                        <p className="aviso__de">
                                            {p.nombre || 'Parcela'}
                                            {p.parcela_id != null && (
                                                <span className="aviso__num">#{p.parcela_id}</span>
                                            )}
                                        </p>
                                        <p className="aviso__cuerpo">
                                            {p.num_paneles != null && `${p.num_paneles} paneles`}
                                            {p.costo_total_mxn != null
                                                && ` · $${p.costo_total_mxn.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`}
                                        </p>

                                        {/* Qué está haciendo, no solo que está
                                            haciendo algo, y por dónde va. */}
                                        {!listo && !fallo && (
                                            <>
                                                <p className="aviso__cuerpo">
                                                    {doc?.paso ? `${doc.paso}…` : 'Generando el documento…'}
                                                    <span className="aviso__pct">
                                                        {doc?.progreso ?? 0} %
                                                    </span>
                                                </p>
                                                <IonProgressBar
                                                    className="aviso__barra"
                                                    value={Math.min(1, (doc?.progreso ?? 0) / 100)}
                                                />
                                            </>
                                        )}
                                        {fallo && (
                                            <p className="aviso__cuerpo">
                                                El documento no se pudo generar. Se puede volver a pedir.
                                            </p>
                                        )}
                                        {listo && cuando(doc?.generado_en) && (
                                            <p className="aviso__meta">
                                                {[cuando(doc.generado_en),
                                                    peso(doc.tamano_bytes), 'PDF']
                                                    .filter(Boolean).join(', ')}
                                            </p>
                                        )}

                                        {/* Dos acciones distintas y dos
                                            botones: bajarse el documento no
                                            es lo mismo que ir a la parcela, y
                                            antes las dos eran "tocar la
                                            tarjeta" según el estado. */}
                                        <div className="aviso__acciones">
                                            {listo && (
                                                <IonButton
                                                    className="aviso__accion"
                                                    size="small"
                                                    fill="solid"
                                                    onClick={() => descargarReporte(doc.id, doc.titulo)}
                                                >
                                                    <IonIcon slot="start" icon={downloadOutline} />
                                                    Descargar
                                                </IonButton>
                                            )}
                                            <IonButton
                                                className="aviso__accion"
                                                size="small"
                                                fill="clear"
                                                onClick={() => {
                                                    onDidDismiss();
                                                    router.push('/mis-parcelas');
                                                }}
                                            >
                                                Ver la parcela
                                                <IonIcon slot="end" icon={chevronForwardOutline} />
                                            </IonButton>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    </>
                )}

                {reportes.length > 0 && (
                    <>
                        <p className="avisos__etiqueta">Reportes</p>
                        <div className="avisos__lista lq-stagger">
                            {reportes.slice(0, TOPE_PANEL).map((a) => (
                                <AvisoDocumento
                                    key={a.id}
                                    a={a}
                                    // Al volver a pedirlo aparece un aviso
                                    // NUEVO, en estado "generando". Sin
                                    // recargar aquí, la lista seguía
                                    // enseñando el viejo y parecía que no
                                    // había pasado nada.
                                    onRegenerado={cargarLista}
                                />
                            ))}
                        </div>
                        {/* ── Y el resto, en su propia pantalla ──────────
                            Este panel es para lo RECIENTE: se abre desde la
                            campana, de pasada, para ver si hay algo nuevo.
                            Con todo el historial dentro se convertía en una
                            lista interminable dentro de una hoja, que es el
                            peor sitio para buscar algo.

                            Lo demás vive en /notificaciones, que es una
                            pantalla de verdad y pagina de diez en diez.

                            SIEMPRE visible, no solo al pasar del tope: este
                            botón es el ÚNICO camino a /notificaciones (no
                            hay pestaña ni enlace en ninguna otra parte), así
                            que con cuatro documentos o menos la pantalla no
                            existía para el usuario. Un acceso que aparece y
                            desaparece según cuántas filas haya no se aprende
                            nunca. */}
                        <IonButton
                            expand="block"
                            fill="clear"
                            className="avisos__ver-todas"
                            onClick={() => {
                                onDidDismiss();
                                router.push('/notificaciones', 'forward');
                            }}
                        >
                            Ver todas las notificaciones
                            <IonIcon slot="end" icon={chevronForwardOutline} />
                        </IonButton>
                    </>
                )}

                {cargando ? (
                    <div className="avisos__vacio">
                        <IonSpinner name="dots" />
                    </div>
                ) : pasos.length > 0 ? (
                    <>
                        <p className="avisos__etiqueta">Primeros pasos</p>
                        <div className="avisos__lista lq-stagger">
                            {pasos.map((p) => (
                                <PasoOnboarding key={p.id} {...p} onClick={() => abrirPaso(p)} />
                            ))}
                        </div>
                    </>
                ) : (reportes.length > 0 || proyectos.length > 0) ? null : (
                    // Estado real: no hay avisos pendientes. Se dice con todas las
                    // letras — inventar avisos aquí se leería como recibidos.
                    <div className="avisos__vacio">
                        <IonIcon icon={notificationsOffOutline} aria-hidden="true" />
                        <p className="avisos__vacio-titulo">Todavía no tienes avisos</p>
                        <IonNote className="avisos__vacio-sub">
                            Cuando tu propuesta de riego esté lista o toque un mantenimiento,
                            aparecerá aquí.
                        </IonNote>
                    </div>
                )}
            </IonContent>
        </IonModal>
    );
};

export default NotificacionesModal;
