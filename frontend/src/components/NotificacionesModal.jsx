import { useEffect, useState } from 'react';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonContent,
    IonIcon,
    useIonRouter,
} from '@ionic/react';
import Boton from './bits/Boton';
import BellToggle from './bits/BellToggle';
import Counter from './bits/Counter';
import LatticeLoader from './bits/LatticeLoader';
import ListaVacia from './ListaVacia';
import usePreferenciasGenerales from '../hooks/usePreferenciasGenerales';
import SpotlightCard from './bits/SpotlightCard';
import BorderGlow from './bits/BorderGlow';
import {
    notificationsOffOutline, chevronForwardOutline,
    downloadOutline, leafOutline, cloudDownloadOutline,
} from 'ionicons/icons';
import RefreshButton from './ui/RefreshButton';
import { conTiempoMinimo } from '../utils/tiempoMinimo';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { useAvisosBusquedas } from '../hooks/useAvisosBusquedas';
import { pedirRegistro } from '../utils/accesoInicial';
import { descargarReporte } from '../utils/reportes';
import { avisoError } from '../utils/avisos';
import AvisoDocumento from './AvisoDocumento';
import AvisoBusqueda from './AvisoBusqueda';
import MarcaSimdes from './MarcaSimdes';
import { cuando, peso } from '../utils/formatoAviso';

// Cuántos documentos caben en el panel de la campana. El resto se ve en
// /notificaciones — ver el botón de abajo.
const TOPE_PANEL = 4;
import { useAuth } from '../context/AuthContext';
import { saludoPorHora } from '../utils/saludo';
import './NotificacionesModal.css';
import BlurText from './bits/BlurText';
import ProgresoTrabajo from './bits/ProgresoTrabajo';
import StatusMark from './bits/StatusMark';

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
    <SpotlightCard as="article" className="aviso aviso--accion" onClick={onClick} role="button" tabIndex={0}>
        <div className="aviso__cabecera">
            <span className="aviso__ic">
                <IonIcon icon={icono} aria-hidden="true" />
            </span>
            {/* Quién avisa y de qué, separados por TIPOGRAFÍA y no por un
                carácter: el nombre de la app en versalitas con más peso, la
                categoría detrás en redonda y más clara. Es como lo hace el
                sistema, y es lo que el punto medio estaba imitando mal. */}
            <span className="aviso__app">
                <MarcaSimdes /><span className="aviso__categoria">Primeros pasos</span>
            </span>
        </div>
        <p className="aviso__titulo">{titulo}</p>
        <p className="aviso__cuerpo">{cuerpo}</p>
        <IonIcon className="aviso__flecha" icon={chevronForwardOutline} aria-hidden="true" />
    </SpotlightCard>
);

const NotificacionesModal = ({ isOpen, onDidDismiss }) => {
    const router = useIonRouter();
    const { pasos, cargando } = usePrimerosPasos();
    const { reportes, cargarLista, marcarLeidos } = useAvisosReportes();
    const { proyectos, refrescar: refrescarProyectos, marcarVistos } = useAvisosProyectos();
    const { desactualizados, enCurso: descargasEnCurso, actualizar: actualizarDescarga } = useAvisosDescargas();
    // Las búsquedas del bot (Catálogo/Candidatos) que siguen corriendo
    // o acaban de terminar. Van aquí porque tardan minutos y el
    // usuario se va de la sección — ver hooks/useAvisosBusquedas.js.
    const busquedas = useAvisosBusquedas();
    // Botón "Actualizar" del header (ver más abajo). Aparte de `cargando`
    // (que solo cubre la primera carga de "Primeros pasos"): un refresco
    // manual necesita su propia señal para que el botón gire mientras
    // trabaja, sin pedirle a `cargando` que signifique dos cosas distintas.
    const [refrescando, setRefrescando] = useState(false);

    // ── Qué se enseña queda fijo; los DATOS de cada uno siguen en vivo ────
    //
    // `marcarLeidos`/`marcarVistos` (más abajo) SÍ tienen que avisarle al
    // servidor que esto ya se vio —para que la PRÓXIMA vez no vuelva a
    // salir como nuevo—, pero antes eso también cambiaba, a los 1200 ms, lo
    // que el usuario tenía delante EN ESE MOMENTO: la insignia "Nuevo" de
    // Reportes se apagaba y las tarjetas de Parcelas desaparecían de la
    // lista, con el panel todavía abierto. Reportado tal cual: "de la
    // nada... todo me dice que es nuevo y luego se actualiza y dice que
    // ya no".
    //
    // La primera corrección congelaba una FOTO completa —todo el objeto,
    // no solo si contaba como leído— y eso se pasó de la raya para el otro
    // lado: un reporte que se está generando de verdad (progreso en vivo
    // por socket, `REPORTE_PROGRESO`) se quedaba con el 0 % de cuando se
    // abrió el panel para siempre. Reportado: "algunas notificaciones se
    // quedan congeladas".
    //
    // La distinción correcta es más fina: lo que NO debe cambiar mientras
    // el panel está abierto es la LISTA de qué aparece y si cuenta como
    // "Nuevo" —eso es lo único que `marcarLeidos`/`marcarVistos` tocan—;
    // el resto de cada tarjeta (progreso, paso, si ya terminó) tiene que
    // seguir viniendo de los hooks en vivo, porque ESO sí cambia por
    // razones reales y ajenas a "se marcó como visto".
    const [idsProyectos, setIdsProyectos] = useState(null); // null = aún no se abrió
    const [idsReportes, setIdsReportes] = useState(null);
    // id → leído, tal como estaba al abrir. Solo los Reportes lo
    // necesitan: `marcarLeidos` cambia ESE campo en el hook en vivo (no
    // quita filas), así que ahí sí hace falta congelar un dato suelto en
    // vez de la fila entera. Estado (no ref): se LEE durante el render
    // —al construir `reportesVisibles`, más abajo— y un ref no se puede
    // leer ahí (regla de hooks: los refs solo se leen en efectos o
    // manejadores, nunca durante el render).
    const [leidoCongelado, setLeidoCongelado] = useState({});
    // Igual para Parcelas: si contaba como visto AL ABRIR. `marcarVistos` ya
    // no quita la fila (queda apagada, como un reporte leído); lo que no
    // debe pasar es que su "Nuevo" se apague con el panel abierto.
    const [vistoCongelado, setVistoCongelado] = useState({});
    // Qué tarjeta de parcela está descargando (id del documento).
    const [descargando, setDescargando] = useState(null);
    // Los Proyectos son distintos: `marcarVistos` los QUITA del arreglo en
    // vivo (no les apaga una bandera), así que aquí lo que hace falta no
    // es congelar un campo sino una caché de la ÚLTIMA fila conocida por
    // id — se sigue actualizando mientras la fila siga en el arreglo en
    // vivo (progreso incluido) y conserva lo último que vio cuando
    // `marcarVistos` la retira. Mismo motivo que arriba: estado, no ref.
    const [cacheProyectos, setCacheProyectos] = useState({});
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCacheProyectos((prev) => {
            let cambio = false;
            const siguiente = { ...prev };
            for (const p of proyectos) {
                if (siguiente[p.proyecto_id] !== p) { siguiente[p.proyecto_id] = p; cambio = true; }
            }
            return cambio ? siguiente : prev;
        });
    }, [proyectos]);

    const avisosListos = idsProyectos !== null && idsReportes !== null;

    useEffect(() => {
        if (!isOpen) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setIdsProyectos(null);
            setIdsReportes(null);
            return undefined;
        }
        let vivo = true;
        // `proyectos` ya está fresco en segundo plano (el hook lo mantiene
        // vivo independiente de que el panel esté abierto) — congelar la
        // lista de ids es tan simple como leerlo tal cual, sin esperar a
        // nada.
        setIdsProyectos(proyectos.map((p) => p.proyecto_id));
        setVistoCongelado(Object.fromEntries(proyectos.map((p) => [p.proyecto_id, Boolean(p.visto)])));
        // `cargarLista()` devuelve el arreglo recién traído — no se puede
        // leer `reportes` (el de arriba, useAvisosReportes) justo después
        // del `await`: `setDatos` adentro del hook es asíncrono y este
        // cierre seguiría viendo el valor de ANTES de pedir la lista.
        cargarLista().then((reportesTraidos) => {
            if (!vivo) return;
            setLeidoCongelado(Object.fromEntries(reportesTraidos.map((r) => [r.id, r.leido])));
            setIdsReportes(reportesTraidos.map((r) => r.id));
        });
        return () => { vivo = false; };
        // Deliberado: solo se vuelve a congelar al ABRIR, no cada vez que
        // `proyectos` cambia en segundo plano (un aviso nuevo por socket
        // mientras el panel ya está abierto no debe reiniciar la lista de
        // qué se enseña).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Lo que de verdad se renderiza: los ids CONGELADOS, con el dato más
    // fresco disponible para cada uno (en vivo si la fila sigue estando,
    // de la caché si ya la quitaron). `leído`, para Reportes, es la única
    // excepción: ese campo sí se congela, por la razón de arriba.
    const proyectosVisibles = (idsProyectos ?? [])
        .map((id) => cacheProyectos[id])
        .filter(Boolean)
        // ── El documento sale de la lista de REPORTES, no de la caché ────
        //
        // Reportado con captura: "la notificación de documento generado se
        // queda congelada, no avanza del 0 %, pero un poco más abajo el
        // documento ya está generado".
        //
        // Y ahí estaba la pista: la sección de abajo es `useAvisosReportes`,
        // que sigue el documento en vivo (`REPORTE_PROGRESO` lo parchea,
        // `REPORTE_LISTO` recarga la lista). La de arriba se servía de
        // `cacheProyectos`, que se alimenta de `useAvisosProyectos` — y ese
        // arreglo deja de contener el proyecto en cuanto `marcarVistos` lo
        // marca (~1.2 s después de abrir el panel, ver el efecto de abajo).
        // A partir de ese instante ningún evento vuelve a tocar su fila: ni
        // el progreso, que la busca por `proyecto_id` y ya no está, ni el
        // `refrescar()` del final, que pide "los SIN ver" y este ya se vio.
        // La tarjeta se quedaba con la foto del momento en que se abrió el
        // panel — el 0 % — para siempre. Eso es "no le da tiempo de
        // detectar correctamente y queda moribunda", literal.
        //
        // Los dos hooks miran el mismo documento, así que se toma el que
        // está vivo: `Reporte.to_dict()` trae `proyecto_id` (ver
        // backend/app/reportes/models.py), que es todo lo que hace falta
        // para cruzarlos.
        .map((p) => {
            // El PRIMERO que coincida es el más reciente: `/api/reportes`
            // ordena por `created_at` descendente (reportes/routes.py:202),
            // que es el mismo criterio con el que `/proyectos/sin-ver` elige
            // cuál enseñar. Si esa ordenación cambiara, aquí habría que
            // elegir a mano.
            const vivo = reportes.find((r) => r.proyecto_id === p.proyecto_id);
            return vivo && vivo !== p.documento ? { ...p, documento: vivo } : p;
        });
    const reportesVisibles = (idsReportes ?? [])
        .map((id) => {
            const r = reportes.find((x) => x.id === id);
            if (!r) return null;
            const leido = id in leidoCongelado ? leidoCongelado[id] : r.leido;
            return leido === r.leido ? r : { ...r, leido };
        })
        .filter(Boolean);

    // "Volver a generar" (AvisoDocumento) cambia un reporte de verdad —no
    // es el reparto de leído/visto que se congela a propósito— así que
    // aquí SÍ hay que refrescar: sin esto, pedir de nuevo el documento
    // actualizaba el hook por dentro pero la lista de ids congelados no se
    // enteraba del reporte NUEVO que acaba de nacer.
    const recargarYCongelar = () => {
        cargarLista().then((reportesTraidos) => {
            setLeidoCongelado(Object.fromEntries(reportesTraidos.map((r) => [r.id, r.leido])));
            setIdsReportes(reportesTraidos.map((r) => r.id));
        });
    };

    // Botón "Actualizar" del header — reportado tal cual: el de escritorio
    // de /notificaciones no daba ninguna señal al tocarlo (ver
    // pages/NotificacionesPage.jsx, mismo motivo de fondo) y este panel ni
    // siquiera TENÍA un botón para pedir de nuevo Proyectos+Reportes fuera
    // del socket. Reutiliza `recargarYCongelar` para Reportes y hace lo
    // mismo a mano para Proyectos (`refrescarProyectos` + re-congelar
    // `idsProyectos`), con `refrescando` dando la vuelta al ícono mientras
    // dura — sin esto, si nada cambió, tocar el botón no se sentía a nada.
    //
    // `conTiempoMinimo` en las dos peticiones: confirmado con logs que la
    // petición y el estado de carga funcionaban bien — el problema era que
    // el único feedback visible (el giro del ícono, `.lq-spin`) dura menos
    // que una vuelta completa en localhost, y con "reducir movimiento"
    // activo ni siquiera gira. Ver utils/tiempoMinimo.js.
    const alActualizar = () => {
        if (refrescando) return;
        setRefrescando(true);
        Promise.all([
            conTiempoMinimo(cargarLista()).then((reportesTraidos) => {
                setLeidoCongelado(Object.fromEntries(reportesTraidos.map((r) => [r.id, r.leido])));
                setIdsReportes(reportesTraidos.map((r) => r.id));
            }),
            conTiempoMinimo(refrescarProyectos()).then((proyectosTraidos) => {
                setIdsProyectos(proyectosTraidos.map((p) => p.proyecto_id));
            }),
        ]).finally(() => setRefrescando(false));
    };

    // Abrir el panel es haberlos visto. Se marca al ABRIR y no al tocar cada
    // uno porque el aviso ya se leyó entero aquí: obligar a tocarlo para
    // apagarlo convertiría "ya lo vi" en una tarea. Los leídos siguen en la
    // lista, apagados, para poder volver a descargar; lo que dejan de hacer es
    // contar en la campana.
    //
    // En un tiempo muerto, y solo cuando la lista de ids ya está congelada
    // (no la lista en vivo): marcar como leído algo que todavía no se
    // terminó de enseñar no tiene sentido, y antes reiniciaba este
    // temporizador cada vez que `proyectos` cambiaba de fondo mientras el
    // panel seguía abierto.
    useEffect(() => {
        if (!isOpen || !avisosListos) return undefined;
        const t = setTimeout(() => {
            marcarLeidos();
            // Se marcan los ids CONGELADOS, no los que `proyectos` tenga
            // ahora mismo: marcar «todos los del usuario» borraría uno que
            // hubiera entrado después de congelar, sin que nadie lo
            // hubiera llegado a ver.
            // Solo los que eran nuevos: los ya vistos no hace falta tocarlos.
            marcarVistos(idsProyectos.filter((id) => !vistoCongelado[id]));
        }, 1200);
        return () => clearTimeout(t);
    }, [isOpen, avisosListos, marcarLeidos, marcarVistos, idsProyectos, vistoCongelado]);
    const { perfil } = useAuth();
    const primerNombre = perfil?.nombre?.split(' ')[0];
    const [general, setGeneral] = usePreferenciasGenerales();
    const totalAvisos = proyectosVisibles.length + reportesVisibles.length
        + desactualizados.length + busquedas.vivas.length + busquedas.terminadas.length;

    // Un paso puede llevar a una PANTALLA o disparar una ACCIÓN. El de "crea
    // una cuenta" es lo segundo: no hay ruta de login a la que ir, salir del
    // modo invitado es lo que devuelve a la pantalla de acceso (ver App.jsx).
    const abrirPaso = (paso) => {
        onDidDismiss();
        if (paso.accion === 'registro') {
            // SIN cerrar sesión. Antes se cerraba, porque era la única forma
            // de que se montara la pantalla de acceso; ahora `App.jsx` la
            // monta para un invitado que pide su cuenta, con la sesión
            // puesta.
            //
            // Y es importante que sea así: cerrar sesión borra la cookie del
            // invitado, y sin ella el backend no puede reconocerlo al
            // registrarse. Crearía una cuenta nueva y la parcela que trazó
            // quedaría colgando de un usuario abandonado. Es exactamente el
            // trabajo perdido que este flujo promete no perder.
            pedirRegistro();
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
            // Sin esto, con contenido largo (varios reportes + primeros
            // pasos) no se podía llegar a "Ver todas las notificaciones":
            // reportado tal cual, "no sale el botón". El botón SÍ estaba
            // en el DOM — lo que faltaba era poder hacer scroll hasta él.
            //
            // Mismo fallo de Ionic ya documentado en ProfilePage.jsx (el
            // modal de cambiar contraseña): la comprobación de "solo
            // arranca el arrastre de la hoja si el contenido está arriba
            // del todo" (modal/gestures/sheet.js) vive dentro de
            // `if (currentBreakpoint === 1)` — con un tope de 0.9 esa
            // rama nunca entra, así que cualquier gesto sobre el
            // contenido se leía como "bajar la hoja" en vez de "hacer
            // scroll", y lo que no cupiera en la pantalla quedaba
            // inalcanzable. `expandToScroll={false}` aplica esa misma
            // comprobación en cualquier breakpoint, no solo en el 100%.
            expandToScroll={false}
            handle
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Avisos</IonTitle>
                    <IonButtons slot="end">
                        {/* Icon-only: junto a "Listo" no hay sitio para la
                            etiqueta completa en una hoja de este ancho. */}
                        <RefreshButton
                            iconOnly
                            loading={refrescando}
                            onReload={alActualizar}
                        />
                        <Boton variante="claro" onClick={onDidDismiss}>
                            Listo
                        </Boton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>

            <IonContent className="avisos__contenido">
                {primerNombre && (
                    <BlurText as="p" className="avisos__saludo" text={`${saludoPorHora()}, ${primerNombre}`} />
                )}

                {/* Cuántos hay (bits/Counter, la cifra rueda al cambiar) y si
                    quieres avisos (bits/BellToggle, la MISMA preferencia que
                    en Preferencias: hooks/usePreferenciasGenerales.js). */}
                <div className="avisos__estado">
                    <span className="avisos__cuenta">
                        <span className="avisos__cuenta-cifra mono"><Counter value={totalAvisos} /></span>
                        {totalAvisos === 1 ? 'aviso' : 'avisos'}
                    </span>
                    <BellToggle
                        size="sm"
                        pressed={general.notif}
                        onChange={(v) => setGeneral({ notif: v })}
                        label="Notificaciones"
                        offLabel="Apagadas"
                        onLabel="Activas"
                    />
                </div>

                {/* ── Un solo spinner, hasta que TODO esté asentado ────────
                    Antes cada sección se enseñaba en cuanto su propio dato
                    llegaba, y el reparto de leído/visto seguía corriendo
                    por detrás y cambiando lo ya mostrado (ver `vista`,
                    arriba). Pedido explícito: nada de ver cómo se
                    actualiza en vivo — primero el spinner, y solo cuando
                    de verdad terminó de traer todo se enseña, ya asentado.
                    `avisosListos` cubre Parcelas+Reportes; `cargando` es
                    Primeros pasos (`usePrimerosPasos`) — las dos tienen
                    que estar listas para que no quede una sección a medio
                    llenar mientras las otras ya se ven. `refrescando` es
                    el botón "Actualizar" del header: sin él aquí, tocarlo
                    apagaba/prendía el ícono pero el contenido se quedaba
                    exactamente igual hasta que la respuesta llegara — se
                    sentía como que no hacía nada. Reportado tal cual. */}
                {!avisosListos || cargando || refrescando ? (
                    <div className="avisos__vacio">
                        <LatticeLoader label="Trayendo tus avisos" />
                    </div>
                ) : (
                <>
                {/* ── El trabajo EN CURSO va primero ──────────────────────
                    Estaba entre "Reportes" y "Sin conexión", y con cuatro
                    documentos en la bandeja quedaba fuera de pantalla: hay
                    que bajar a buscarlo justo cuando se abre el panel PARA
                    saber si la búsqueda sigue. Lo que está pasando ahora
                    manda sobre lo que ya pasó. */}
                {(busquedas.vivas.length > 0 || busquedas.terminadas.length > 0) && (
                    <>
                        <p className="avisos__etiqueta">Búsquedas del bot</p>
                        <div className="avisos__lista lq-stagger">
                            {/* La tarjeta es compartida con /notificaciones:
                                ver components/AvisoBusqueda.jsx. */}
                            {[...busquedas.vivas, ...busquedas.terminadas].map((b) => (
                                <AvisoBusqueda
                                    key={b.clave}
                                    b={b}
                                    onIrA={(bus) => {
                                        const ruta = busquedas.irA(bus);
                                        onDidDismiss?.();
                                        router.push(ruta, 'forward');
                                    }}
                                    onQuitar={busquedas.descartar}
                                />
                            ))}
                        </div>
                    </>
                )}


                {proyectosVisibles.length > 0 && (
                    <>
                        <p className="avisos__etiqueta">Parcelas</p>
                        <div className="avisos__lista lq-stagger">
                            {proyectosVisibles.map((p) => {
                                const doc = p.documento;
                                const listo = doc?.estado === 'listo';
                                const fallo = doc?.estado === 'error';
                                // ── SIN documento no es "generándose" ────
                                //
                                // Guardar dejó de encolar el PDF a propósito
                                // (`generar_reportes` vacío en
                                // components/MecateDetalleModal.jsx: "son dos
                                // cosas distintas y el usuario decide cuándo
                                // quiere el papel"), así que un proyecto
                                // recién dimensionado normalmente NO tiene
                                // fila de reporte — comprobado en la base
                                // para el proyecto de la captura: su
                                // `reporte_id` es NULL.
                                //
                                // Esta tarjeta seguía tratando "no hay
                                // documento" igual que "se está generando": el
                                // `!listo && !fallo` de abajo pintaba
                                // "Generando el documento… 0 %" con la barra
                                // a cero, y ahí se quedaba, porque no había
                                // ninguna tarea que fuera a moverla nunca.
                                const sinPedir = !doc;
                                const generando = Boolean(doc) && !listo && !fallo;
                                const verParcela = () => {
                                    onDidDismiss();
                                    router.push('/Parcelas', 'forward');
                                };
                                // La MISMA tarjeta que la de Reportes
                                // (AvisoDocumento): a ras de la lista, filo
                                // luminoso solo si es nueva, apagada si ya se
                                // vio. Antes iba dentro de un SwipeRow, que le
                                // ponía un segundo marco, la encogía a su
                                // contenido (media anchura, descentrada) y se
                                // quedaba con el toque: "Descargar" no hacía
                                // nada (reportado con capturas).
                                const nuevo = !vistoCongelado[p.proyecto_id];
                                const descargar = async () => {
                                    setDescargando(doc.id);
                                    try {
                                        await descargarReporte(doc.id, doc.titulo || `${p.nombre || 'propuesta'}.pdf`);
                                    } catch (e) {
                                        avisoError(e, 'No se pudo descargar el documento.');
                                    } finally {
                                        setDescargando(null);
                                    }
                                };
                                return (
                                    <SpotlightCard
                                        key={p.proyecto_id}
                                        as="article"
                                        className={`aviso aviso--doc${nuevo ? '' : ' aviso--leido'}`}
                                    >
                                        <BorderGlow encendido={nuevo} />
                                        <div className="aviso__cabecera">
                                            <span className="aviso__ic">
                                                <IonIcon icon={leafOutline} aria-hidden="true" />
                                            </span>
                                            <span className="aviso__app">
                                                <MarcaSimdes /><span className="aviso__categoria">Parcelas</span>
                                            </span>
                                            {nuevo && <span className="aviso__nuevo">Nuevo</span>}
                                            {/* El documento, en un glifo (bits/StatusMark). */}
                                            <StatusMark
                                                size={18}
                                                label=""
                                                status={listo ? 'done' : fallo ? 'failed' : generando ? 'running' : 'pending'}
                                                progress={generando && doc?.progreso != null ? doc.progreso / 100 : undefined}
                                            />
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
                                        {(p.potencia_fv_kwp != null || p.costo_total_mxn != null) && (
                                            <p className="aviso__cuerpo">
                                                {[
                                                    p.potencia_fv_kwp != null && `${p.potencia_fv_kwp.toLocaleString('es-MX', { maximumFractionDigits: 2 })} kWp`,
                                                    p.costo_total_mxn != null && `$${p.costo_total_mxn.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`,
                                                ].filter(Boolean).join(' · ')}
                                            </p>
                                        )}

                                        {/* Qué está haciendo, no solo que está
                                            haciendo algo, y por dónde va. */}
                                        {generando && (
                                            <ProgresoTrabajo paso={doc?.paso} progreso={doc?.progreso} />
                                        )}
                                        {sinPedir && (
                                            <p className="aviso__cuerpo">
                                                El documento no se pide solo: cuando lo
                                                quieras, se genera desde la parcela.
                                            </p>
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

                                        <div className="aviso__acciones">
                                            {listo && (
                                                <Boton
                                                    tam="sm"
                                                    icono={downloadOutline}
                                                    cargando={descargando === doc.id}
                                                    disabled={descargando === doc.id}
                                                    onClick={descargar}
                                                >
                                                    Descargar
                                                </Boton>
                                            )}
                                            <Boton variante="claro" tam="sm" iconoFin={chevronForwardOutline} onClick={verParcela}>
                                                Ver la parcela
                                            </Boton>
                                        </div>
                                    </SpotlightCard>
                                );
                            })}
                        </div>
                    </>
                )}

                {reportesVisibles.length > 0 && (
                    <>
                        <p className="avisos__etiqueta">Reportes</p>
                        <div className="avisos__lista lq-stagger">
                            {reportesVisibles.slice(0, TOPE_PANEL).map((a) => (
                                <AvisoDocumento
                                    key={a.id}
                                    a={a}
                                    // Vuelve a pedir la lista Y a congelar la
                                    // foto con lo que llegó: sin lo segundo,
                                    // "Volver a generar" actualizaba el hook
                                    // pero `vista` —de donde sale lo que se
                                    // ve— se quedaba con el aviso viejo.
                                    onRegenerado={recargarYCongelar}
                                    onDescargado={onDidDismiss}
                                />
                            ))}
                        </div>
                    </>
                )}

                {/* Descargas sin conexión que el servidor ya regeneró (ver
                    comprobarActualizaciones en utils/relieveOffline.js). No se
                    marcan como vistas: dejan de salir al actualizarse. */}
                {desactualizados.length > 0 && (
                    <>
                        <p className="avisos__etiqueta">Sin conexión</p>
                        <div className="avisos__lista lq-stagger">
                            {desactualizados.map((d) => {
                                const progreso = descargasEnCurso.get(d.id);
                                const actualizando = progreso !== undefined;
                                return (
                                    <SpotlightCard as="article" key={d.id} className="aviso aviso--doc">
                                        <div className="aviso__cabecera">
                                            <span className="aviso__ic">
                                                <IonIcon icon={cloudDownloadOutline} aria-hidden="true" />
                                            </span>
                                            <span className="aviso__app">
                                                <MarcaSimdes /><span className="aviso__categoria">Descargas</span>
                                            </span>
                                            <span className="aviso__nuevo">Nuevo</span>
                                        </div>
                                        <p className="aviso__titulo">Hay una versión nueva de {d.nombre}</p>
                                        {actualizando ? (
                                            <StatusMark
                                                className="descarga-progreso"
                                                status="running"
                                                progress={progreso}
                                                label={`Descargando la versión nueva, ${Math.round(progreso * 100)} %`}
                                                fontSize={13}
                                            />
                                        ) : (
                                            <p className="aviso__cuerpo">
                                                Lo que tienes guardado sigue funcionando; vuelve a descargarlo para tener los datos al día.
                                            </p>
                                        )}
                                        {cuando(d.detectadoEn) && !actualizando && (
                                            <p className="aviso__meta">Detectada {cuando(d.detectadoEn).toLowerCase()}</p>
                                        )}
                                        {!actualizando && (
                                            <div className="aviso__acciones">
                                                <Boton tam="sm" icono={downloadOutline} onClick={() => actualizarDescarga(d)}>
                                                    Actualizar
                                                </Boton>
                                            </div>
                                        )}
                                    </SpotlightCard>
                                );
                            })}
                        </div>
                    </>
                )}

                {pasos.length > 0 ? (
                    <>
                        <p className="avisos__etiqueta">Primeros pasos</p>
                        <div className="avisos__lista lq-stagger">
                            {pasos.map((p) => (
                                <PasoOnboarding key={p.id} {...p} onClick={() => abrirPaso(p)} />
                            ))}
                        </div>
                    </>
                ) : (reportesVisibles.length > 0 || proyectosVisibles.length > 0
                      || desactualizados.length > 0
                      || busquedas.vivas.length > 0 || busquedas.terminadas.length > 0) ? null : (
                    // Estado real: no hay avisos pendientes. Se dice con todas las
                    // letras — inventar avisos aquí se leería como recibidos.
                    <ListaVacia
                        icono={notificationsOffOutline}
                        detalle="Cuando tu propuesta de riego esté lista o toque un mantenimiento, aparecerá aquí."
                    >
                        Todavía no tienes avisos
                    </ListaVacia>
                )}
                </>
                )}

                {/* ── El historial, en su propia pantalla ─────────────────
                    Este panel es para lo RECIENTE: se abre desde la campana,
                    de pasada, para ver si hay algo nuevo. Con todo dentro se
                    convertía en una lista interminable metida en una hoja,
                    que es el peor sitio para buscar algo. Lo demás vive en
                    /notificaciones, que es una pantalla de verdad y pagina
                    de diez en diez.

                    Va SUELTO al final del panel, no dentro de la sección de
                    Reportes ni condicionado a cuántos haya. Es la salida DEL
                    PANEL —lleva a Notificaciones, no a los reportes—, y
                    colgarlo de `reportes.length` lo hacía desaparecer justo
                    cuando más falta hace: sin reportes a la vista, este botón
                    es el único camino que existe a esa pantalla (no hay
                    pestaña ni enlace en ninguna otra parte). Un acceso que
                    aparece y desaparece según cuántas filas haya no se
                    aprende nunca. */}
                <Boton
                    variante="claro"
                    bloque
                    className="avisos__ver-todas"
                    iconoFin={chevronForwardOutline}
                    onClick={() => {
                        onDidDismiss();
                        router.push('/notificaciones', 'forward');
                    }}
                >
                    Ver todas las notificaciones
                </Boton>
            </IonContent>
        </IonModal>
    );
};

export default NotificacionesModal;
