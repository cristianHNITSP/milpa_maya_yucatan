import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { PaginasVivas, useRouter } from '../utils/enrutador';
import { useAuth } from '../context/AuthContext';
import { CabeceraTelefono, CajonMovil, DockTelefono } from '../simdes/Telefono';
import { ejecutarBusqueda, useCargandoPantalla, useHayBusqueda } from '../utils/cargaPantalla';
import { BarChart3Icon, GaugeIcon, MapIcon, SproutIcon } from 'lucide-react';
import { BarraLateral, Hoja, PanelPrefs, precargarPrefs } from '../simdes/Armazon';
import { useTheme } from '../context/ThemeContext';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import ClickSpark from './bits/ClickSpark';
import { esArmazonAncho, onCambioArmazon } from '../utils/armazon';
import { usePrimerosPasos } from '../hooks/usePrimerosPasos';
import { useAvisosReportes } from '../hooks/useAvisosReportes';
import { useAvisosProyectos } from '../hooks/useAvisosProyectos';
import { useAvisosDescargas } from '../hooks/useAvisosDescargas';
import { useAvisosBusquedas } from '../hooks/useAvisosBusquedas';
import { rutaInicioPorRol } from '../pages/data/perfil.data';
import { alPedirAvisos, alPedirRuta, avisoOk, accionVerAvisos } from '../utils/avisos';
import { iniciarHub, suscribir } from '../utils/hubSocket';
import { arrancarNuevaParcela } from '../utils/nuevaParcela';

import { add } from 'ionicons/icons';
import { TABS, esActivo, pestanasVisibles, perfilEnCabeceraMovil } from '../utils/pestanas';

import Cargando from '../vistas/Cargando';

// Cada página baja su código al abrirse, no todas juntas al entrar (el mapa
// arrastra MapLibre y three). `Pagina` da el aviso de carga mientras llega.
const MapPage           = lazy(() => import('../pages/MapPage'));
const MiResumenPage     = lazy(() => import('../pages/MiResumenPage'));
const PacelasPage       = lazy(() => import('../pages/MiParcelasPage'));
const AdminResumenPage  = lazy(() => import('../pages/AdminResumenPage'));
const NotificacionesPage = lazy(() => import('../pages/NotificacionesPage'));
const ProfilePage       = lazy(() => import('../pages/ProfilePage'));

const Pagina = ({ de: Comp }) => (
    <Suspense fallback={<Cargando entera={false} />}>
        <Comp />
    </Suspense>
);

const MainTabs = () => {
    const { pathname } = useLocation();
    const { puedeAdministrar, rol, perfil: datosCuenta, esInvitado } = useAuth();
    const { modo, setModo, paletaFijaModo } = useTheme();
    // A dónde manda "/" — antes SIEMPRE '/map', sin mirar el rol, así que
    // un técnico entraba al mapa en vez de a su panel de administración.
    // rutaInicioPorRol (pages/data/perfil.data.js) es el único lugar que
    // decide esto; agregar/cambiar un rol no toca este archivo.
    // Los roles con panel FUERA de esta app (admin → Flask, en /interno)
    // ni siquiera llegan hasta aquí: App.jsx los saca antes de montar el
    // router, para que no lleguen a ver la app un instante. Así que este
    // valor siempre es una ruta interna.
    const rutaInicio = rutaInicioPorRol(rol);

    // Las pestañas visibles dependen del permiso. Todo lo de abajo (índice
    // activo, pastilla, navegación al soltar) trabaja sobre ESTA lista, no
    // sobre TABS, o los índices se descuadrarían al ocultar una.
    const tabsVisibles = pestanasVisibles(puedeAdministrar);

    // Los avisos se abren desde el Dock en escritorio. El estado vive aquí, en
    // el armazón, y no dentro del Dock: el modal tiene que quedar fuera de él
    // para que su fondo cubra la pantalla entera.
    const [avisosAbierto, setAvisosAbierto] = useState(false);

    // ── "Ver en avisos", desde cualquier aviso de la app ─────────────────
    //
    // Pedido: que el aviso de documento generado lleve un botón que "manda
    // al panel, primero cerrando modales, y lo manda a la sección".
    //
    // Los modales se cierran por el DOM y no por estado: los abre quien sea
    // (el detalle de una parcela, el de un mecate, una hoja de opciones) y
    // el armazón no tiene forma de saber cuáles hay ni referencias a ellos.
    // `dismiss()` sobre un modal que no está presentado no hace nada, así
    // que barrerlos todos es seguro — incluido el de avisos, que en ese
    // momento está cerrado.
    useEffect(() => alPedirAvisos(() => {
        document.querySelectorAll('ion-modal').forEach((m) => m.dismiss?.());
        setAvisosAbierto(true);
    }), []);

    // Y "Ver en Candidatos" (o donde sea) desde un aviso: misma barrida de
    // modales, y luego la ruta. Es lo que usan los avisos de las
    // búsquedas del bot (utils/busquedasEnCurso.js) para llevar a la
    // sección y no al panel.
    const router = useRouter();
    useEffect(() => alPedirRuta((ruta) => {
        document.querySelectorAll('ion-modal').forEach((m) => m.dismiss?.());
        router.push(ruta, 'forward');
        // `router` de useIonRouter se recrea por render; lo que importa es
        // registrarse una vez y usar el último `push`, que es estable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), []);

    // ── El documento terminó: se dice, se esté donde se esté ─────────────
    //
    // El aviso vivía dentro de MiResumenPage y solo con su pestaña de
    // documentos a la vista: un PDF tarda unos segundos y suele terminar con
    // el usuario mirando otra cosa —el mapa, una parcela—, y entonces nadie
    // decía nada. Aquí, en el armazón, llega siempre.
    //
    // El botón lleva al panel de avisos, que es donde están el documento y
    // su descarga. Se registra arriba, así que `accionVerAvisos()` ya no
    // devuelve `null` cuando este efecto corre.
    useEffect(() => {
        iniciarHub();
        return suscribir('REPORTE_LISTO', (ev) => {
            // Un documento que terminó MAL ya tiene su propio aviso en la
            // tarjeta ("no se pudo generar, se puede volver a pedir"):
            // anunciarlo aquí en verde sería mentir.
            if (ev?.estado === 'error') return;
            avisoOk('Tu documento está listo.', accionVerAvisos());
        });
    }, []);
    // ── La campana del raíl cuenta LO MISMO que la de la barra móvil ─────
    //
    // Aquí solo se contaban los "primeros pasos", así que en escritorio
    // —donde no hay barra superior y este raíl es el único acceso a los
    // avisos— pedir un documento no encendía nada: ni al encolarse ni al
    // quedar listo. Reportado tal cual: "no sale nada en el badge".
    // Las tres fuentes son las de AppHeader.jsx, y por el mismo motivo van
    // sumadas: quien mira la campana ve "cosas nuevas", no cosas nuevas de
    // tres clases.
    const { pasos: pasosPendientes } = usePrimerosPasos();
    const { sinLeer: reportesSinLeer } = useAvisosReportes();
    const { sinVer: proyectosSinVer } = useAvisosProyectos();
    // Y las descargas sin conexión que el servidor ya actualizó.
    const { pendientes: descargasViejas } = useAvisosDescargas();
    // Y las búsquedas del bot en curso (la campana del teléfono ya las sumaba).
    const { pendientes: busquedasPendientes } = useAvisosBusquedas();
    const pendientes = pasosPendientes.length + reportesSinLeer + proyectosSinVer + descargasViejas + busquedasPendientes;

    // ¿Armazón de escritorio? Solo decide si el Dock suma Avisos y
    // Preferencias (en el teléfono están en la cabecera). Mismo origen que
    // el CSS (`html.armazon-ancho`), para que no se contradigan.
    const [ancho, setAncho] = useState(esArmazonAncho);
    useEffect(() => onCambioArmazon(setAncho), []);
    // Cambiar de pestaña = pulsar su botón (invisible) de la barra de Ionic:
    // ver el comentario del hueco del Dock, abajo.
    const irAPestana = (tab) => router.push(TABS.find((t) => t.tab === tab).href);

    // El «+»: trazar una parcela nueva desde cualquier pantalla (va al mapa
    // en modo de trazado). Lo pidió el usuario; sustituye al botón flotante
    // de Mis Parcelas.
    const itemNueva = {
        clave: 'nueva', etiqueta: 'Nueva parcela', icono: add, destacado: true,
        onClick: () => arrancarNuevaParcela(router),
    };
    const itemDe = ({ tab, href, label, on, off }) => ({
        clave: tab, etiqueta: label, icono: off, iconoActivo: on,
        activo: esActivo(pathname, href),
        onClick: () => irAPestana(tab),
    });
    const sinPerfil = tabsVisibles.filter((t) => t.tab !== 'perfil');

    // Teléfono (el escritorio usa la barra lateral de simdes/Armazon.jsx).
    // Teléfono en vertical: los destinos Y el «+» tras Mis Parcelas. El
    // «+» solo se quita con el teléfono TUMBADO (arriba, `bajo`: el
    // raíl no tiene alto para él) — pedido dos veces: "en horizontal
    // quitarlo" y después "en vertical la cruz desaparece, te dije que
    // solo en horizontal". Mi perfil va a la cabecera cuando el número
    // es impar (utils/pestanas.js, `perfilEnCabeceraMovil`).
    const base = (perfilEnCabeceraMovil(puedeAdministrar) ? sinPerfil : tabsVisibles).map(itemDe);
    const iParcelas = base.findIndex((i) => i.clave === 'Parcelas') + 1;
    const itemsDock = [...base.slice(0, iParcelas), itemNueva, ...base.slice(iParcelas)].map((i) => ({
        id: i.clave, label: i.etiqueta, activo: i.activo, onClick: i.onClick,
    }));

    // Las pantallas, como páginas vivas (utils/enrutador.jsx). `Pagina` baja el
    // código de cada una al abrirla. /admin ni siquiera monta el componente para
    // quien no puede administrar: redirige antes (la pantalla ya se defendía con
    // su RequiereCuenta, pero el componente sí llegaba a correr).
    const rutas = [
        { id: 'raiz', path: '/', redirect: rutaInicio },
        { id: 'map', path: '/map', render: () => <Pagina de={MapPage} /> },
        { id: 'miresumen', path: '/miresumen', render: () => <Pagina de={MiResumenPage} /> },
        { id: 'Parcelas', path: '/Parcelas', render: () => <Pagina de={PacelasPage} /> },
        // Todas las notificaciones, paginadas: sin pestaña propia, es a donde lleva el aviso.
        { id: 'notificaciones', path: '/notificaciones', render: () => <Pagina de={NotificacionesPage} /> },
        ...(puedeAdministrar
            ? [{ id: 'admin', path: '/admin', render: () => <Pagina de={AdminResumenPage} /> }]
            : [{ id: 'admin-no', path: '/admin', redirect: '/map' }]),
        { id: 'perfil', path: '/perfil', render: () => <Pagina de={ProfilePage} /> },
    ];
    const tabs = <PaginasVivas rutas={rutas} alternativa={rutaInicio} />;

    // ── Escritorio: barra lateral sobre el suelo + hoja de contenido ──────
    const [plegada, setPlegada] = useState(() => {
        try { return localStorage.getItem('simdes:barra-plegada') === '1'; } catch { return false; }
    });
    const [prefsAbiertas, setPrefsAbiertas] = useState(false);
    // Preferencias se baja aparte: se precarga cuando el navegador está libre
    // (después del mapa), para que al abrirla no haya que esperar.
    useEffect(() => {
        const bajar = () => { precargarPrefs().catch(() => {}); };
        if ('requestIdleCallback' in window) { const id = requestIdleCallback(bajar, { timeout: 6000 }); return () => cancelIdleCallback(id); }
        const id = setTimeout(bajar, 3000);
        return () => clearTimeout(id);
    }, []);
    // Salir pregunta antes (el aviso explica qué pasa con un invitado).
    const confirmarSalida = useLogoutConfirm();
    const irAPerfil = () => { setPrefsAbiertas(false); irAPestana('perfil'); };
    const irAPestanaPerfil = () => irAPestana('perfil');
    const plegar = () => setPlegada((p) => {
        try { localStorage.setItem('simdes:barra-plegada', p ? '0' : '1'); } catch { /* sin almacenamiento */ }
        return !p;
    });
    useEffect(() => {
        if (!ancho) return undefined;
        const tecla = (e) => {
            if (e.key === '[' && !e.target.closest?.('input, textarea, [contenteditable]')) plegar();
            if (e.key === 'Escape' && !document.querySelector('ion-modal, ion-alert, ion-popover')) setPrefsAbiertas(false);
        };
        window.addEventListener('keydown', tecla);
        return () => window.removeEventListener('keydown', tecla);
    }, [ancho]);

    const ICONOS = { map: MapIcon, Parcelas: SproutIcon, miresumen: GaugeIcon, admin: BarChart3Icon };
    const seccion = ({ tab, href, label }) => ({
        id: tab, label, icon: ICONOS[tab], activo: esActivo(pathname, href), onClick: () => irAPestana(tab),
    });
    const grupos = [
        { titulo: 'Tu trabajo', items: sinPerfil.filter((t) => t.tab !== 'admin').map(seccion) },
        ...(puedeAdministrar ? [{ titulo: 'Equipo técnico', items: sinPerfil.filter((t) => t.tab === 'admin').map(seccion) }] : []),
    ];
    const nombre = esInvitado ? 'Invitado' : `${datosCuenta?.nombre ?? ''} ${datosCuenta?.apellido_paterno ?? ''}`.trim() || 'Mi cuenta';
    const cuenta = {
        nombre,
        correo: esInvitado ? 'Sin cuenta' : datosCuenta?.email ?? '',
        iniciales: esInvitado ? '?' : `${(datosCuenta?.nombre ?? '')[0] ?? ''}${(datosCuenta?.apellido_paterno ?? '')[0] ?? ''}`.toUpperCase() || (datosCuenta?.email?.[0] ?? '').toUpperCase(),
        foto: esInvitado ? null : datosCuenta?.avatar_url,
        activa: esActivo(pathname, '/perfil'),
        invitado: esInvitado,
    };
    const actual = TABS.find((t) => esActivo(pathname, t.href));
    const titulo = actual?.label ?? (pathname.toLowerCase() === '/notificaciones' ? 'Notificaciones' : 'SIMDES');
    const oscuroDe = (m) => (m === 'sistema' ? window.matchMedia('(prefers-color-scheme: dark)').matches : m === 'oscuro');
    const cabecera = {
        titulo, onNueva: () => arrancarNuevaParcela(router),
        avisos: { cuenta: pendientes, abierto: avisosAbierto, onCambio: setAvisosAbierto, ir: (ruta) => router.push(ruta, 'forward') },
        tema: { modo, setModo, fijo: paletaFijaModo, oscuroDe },
    };

    const cargando = useCargandoPantalla();
    const hayBusqueda = useHayBusqueda();
    const [cajon, setCajon] = useState(false);
    useEffect(() => {
        const abrir = () => setCajon(true);
        window.addEventListener('simdes:abrir-cajon', abrir);
        return () => window.removeEventListener('simdes:abrir-cajon', abrir);
    }, []);

    // ── Teléfono: cabecera, dock flotante y el cajón de cuenta ────────────
    if (!ancho) {
        return (
            <div className="tabs-shell">
                <CajonMovil abierto={cajon} setAbierto={setCajon} cuenta={cuenta} onPerfil={irAPestanaPerfil}>
                    <div className="absolute inset-0 flex flex-col">
                        <CabeceraTelefono titulo={titulo} cargando={cargando} avisos={cabecera.avisos} tema={cabecera.tema}
                            cuenta={cuenta} onCuenta={() => setCajon(true)}
                            onBuscar={hayBusqueda && esActivo(pathname, '/map') ? ejecutarBusqueda : null} />
                        <div className="relative min-h-0 flex-1">{tabs}</div>
                        <DockTelefono apps={itemsDock} onOpen={(a) => a.onClick()} />
                    </div>
                </CajonMovil>
                <ClickSpark />
            </div>
        );
    }

    return (
        // Shell de escritorio: llena el ion-page. en móvil usa
        // display:contents (CSS) y todo queda como antes. La navegación es el
        // Dock, flotante, fuera del flujo.
        <div className="tabs-shell">
            <>
                    <BarraLateral plegada={plegada} onPlegar={plegar} grupos={grupos} cuenta={cuenta} prefsAbiertas={prefsAbiertas}
                        acciones={{
                            onPreferencias: () => setPrefsAbiertas((a) => !a),
                            onPerfil: irAPerfil,
                            onSalir: confirmarSalida,
                        }} />
                    <PanelPrefs abierto={prefsAbiertas} onCerrar={() => setPrefsAbiertas(false)} cuenta={cuenta} onPerfil={irAPerfil} />
            </>

            <div className="tabs-shell__main">
                <Hoja cabecera={cabecera}>{tabs}</Hoja>

                <ClickSpark />
            </div>
        </div>
    );
};

export default MainTabs;
