import { useEffect, useRef, useState } from 'react';
import { IonContent, IonPage, IonRefresher, IonRefresherContent, IonHeader, IonToolbar, IonTitle, IonIcon, IonProgressBar } from '@ionic/react';
import { refreshOutline } from 'ionicons/icons';
import PanelDeBusqueda from './PanelDeBusqueda';
import AppHeader from './AppHeader';
import AvisoUbicacion from './AvisoUbicacion';
import AvisoMantenimientoProximo from './AvisoMantenimientoProximo';
import LimiteDeError from './LimiteDeError';
import RefreshButton from './ui/RefreshButton';
import './AppLayout.css';

// El `IonRefresher` de abajo usa Pointer Events, y esos también disparan con
// un CLIC SOSTENIDO DE MOUSE, no solo con el dedo. En escritorio, arrastrar
// hacia abajo desde el tope del contenido con el mouse (por ejemplo al
// intentar SELECCIONAR texto, o arrastrar cualquier cosa) dispara sin
// querer una recarga completa de la pantalla. Reportado tal cual: "esa
// funcionalidad fue heredada al navegador también pero con el click... me
// imagino que quiero copiar y deslizar... pum me actualiza todo".
//
// Por eso el arrastre se deshabilita cuando el puntero PRIMARIO es fino
// (mouse/trackpad, no dedo — `disabled` más abajo) y se sustituye por un
// gesto de RUEDA (`useRuedaParaActualizar`): seguir "subiendo" con la rueda
// ya en el tope se siente parecido al tirón táctil y no choca con ningún
// otro uso del clic+arrastre. En un dispositivo táctil (pointer: coarse)
// el `IonRefresher` de siempre sigue intacto, sin tocar.
const usaMousePrimario = () =>
    typeof window !== 'undefined'
    && (window.matchMedia?.('(pointer: fine)').matches ?? false);

// Cuánta rueda "hacia arriba" con el tope ya alcanzado hace falta acumular
// antes de disparar la recarga — ni un solo "notch" (se dispararía con
// cualquier intento normal de subir), ni tanto que se sienta que no
// responde.
//
// Subido de 180 a 420: reportado tal cual "es demasiado sensible cuando
// muevo la ruedita del mouse, hazlo un poco más robusto" — con 180, un
// mouse con rueda de paso grueso (o un trackpad, que manda saltos de
// cientos de píxeles de un tirón) lo alcanzaba con un solo "notch" suave,
// sin que hubiera intención de actualizar nada.
const UMBRAL_RUEDA_PX = 420;

// Cuánto puede contar UN SOLO evento de rueda hacia el acumulado de
// arriba. Sin este tope, un trackpad —que manda su "fling" entero como un
// puñado de eventos con `deltaY` de varios cientos cada uno— cruzaba el
// umbral de un solo tirón brusco, exactamente el gesto accidental que se
// quiere filtrar (por ejemplo, al querer subir rápido tras leer algo).
// Con el tope, ese mismo tirón cuenta como varios "pasos" en vez de uno
// solo, así que hace falta seguir empujando, no solo un golpe.
const TOPE_POR_EVENTO_PX = 60;

// Sin rueda durante esto: se considera que el usuario "soltó" el intento —
// la próxima vez que vuelva a subir con la rueda cuenta como uno NUEVO y
// puede disparar otra vez. Antes solo se rearmaba bajando o alejándose del
// tope, y eso obligaba a "bajar y volver a subir" para forzar una segunda
// recarga estando ya arriba del todo — reportado tal cual: "si ya estoy
// arriba y hago scroll con la rueda... no sale nuevamente, tengo que bajar
// y hacerlo". Con la pausa basta con dejar de girar la rueda un instante.
const PAUSA_REARME_MS = 500;

/** Sustituto del pull-to-refresh táctil para mouse/trackpad: acumula rueda
 * hacia arriba mientras el contenido ya está en su tope y, al pasar el
 * umbral, dispara `onRefresh` una vez — igual que hace el botón "Actualizar"
 * de escritorio (mismo evento falso con `detail.complete` vacío, ver abajo).
 * Devuelve el estado del gesto para poder pintar un aviso — a diferencia del
 * `IonRefresherContent` táctil, aquí no hay ningún indicador nativo del que
 * colgarse. */
function useRuedaParaActualizar(hostRef, onRefresh) {
    const alDisparoRef = useRef(onRefresh);
    useEffect(() => { alDisparoRef.current = onRefresh; }, [onRefresh]);
    const activo = Boolean(onRefresh);

    // 'inactivo' | 'tirando' | 'cargando'
    const [estado, setEstado] = useState('inactivo');
    const [progreso, setProgreso] = useState(0); // 0..1, solo mientras 'tirando'

    useEffect(() => {
        if (!activo || !usaMousePrimario()) return undefined;
        const host = hostRef.current;
        if (!host) return undefined;

        let scrollEl = null;
        let cancelado = false;
        host.getScrollElement?.()?.then((el) => { if (!cancelado) scrollEl = el; });

        let acumulado = 0;
        let disparado = false; // ya se lanzó esta racha; espera la pausa de abajo
        let pausa = null;

        const soltar = () => {
            acumulado = 0;
            disparado = false;
            setEstado((e) => (e === 'cargando' ? e : 'inactivo'));
            setProgreso(0);
        };

        const alRueda = (ev) => {
            if (!scrollEl) return;
            clearTimeout(pausa);
            // Con una tecla modificadora encima, la rueda ya significa OTRA
            // cosa (Alt/Ctrl/Cmd suelen ser zoom o navegación de historial;
            // Shift es el atajo estándar del navegador para convertir la
            // rueda vertical en scroll HORIZONTAL) — y lo mismo si el propio
            // gesto ya viene predominantemente horizontal (`deltaX`), como
            // un trackpad o una rueda inclinable haciendo scroll de lado.
            // Ninguno de los dos es "quiero actualizar". Reportado tal
            // cual: "si presionar otra tecla... alt + mover porque ahora
            // estoy haciendo un scroll horizontal no vertical, entonces no
            // debería servir".
            const esGestoVertical = !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey
                && Math.abs(ev.deltaY) > Math.abs(ev.deltaX);
            const enElTope = scrollEl.scrollTop <= 0;
            if (!enElTope || !esGestoVertical || ev.deltaY >= 0) {
                soltar();
                return;
            }
            if (!disparado) {
                acumulado += Math.min(-ev.deltaY, TOPE_POR_EVENTO_PX);
                setEstado('tirando');
                setProgreso(Math.min(1, acumulado / UMBRAL_RUEDA_PX));
                if (acumulado >= UMBRAL_RUEDA_PX) {
                    disparado = true;
                    setEstado('cargando');
                    setProgreso(1);
                    Promise.resolve(
                        alDisparoRef.current({
                            detail: { complete: () => setEstado((e) => (e === 'cargando' ? 'inactivo' : e)) },
                        }),
                    ).catch(() => setEstado('inactivo'));
                }
            }
            // Cuenta como "soltado" tanto al alejarse del tope como a una
            // pausa sin rueda — lo que pase primero.
            pausa = setTimeout(soltar, PAUSA_REARME_MS);
        };

        host.addEventListener('wheel', alRueda, { passive: true });
        return () => {
            cancelado = true;
            clearTimeout(pausa);
            host.removeEventListener('wheel', alRueda);
        };
    }, [activo, hostRef]);

    return { estado, progreso };
}

// scrollY / fullscreen: pasan a IonContent.
// search: permite el buscador del encabezado de escritorio. Por sí sola no
// dibuja nada — hace falta `busqueda`, que es lo que dice QUÉ filtra. Antes
// esta bandera pintaba un campo sin manejador: se escribía y no pasaba nada.
// pageHead: encabezado de página (título + búsqueda) en escritorio. Las páginas
// a pantalla completa (p. ej. el mapa) lo desactivan con pageHead={false}.
// loading: barra de progreso indeterminada en la barra de NAVEGACIÓN (ver
// AppHeader). Ojo: la prop ya se pasaba desde alguna página pero AppLayout no
// la declaraba, así que se ignoraba en silencio.
// onRefresh: si se pasa, activa pull-to-refresh nativo de Ionic (IonRefresher)
// EN MÓVIL y un botón "Actualizar" en el encabezado de ESCRITORIO.
// Recibe el evento y debe llamar a event.detail.complete() al terminar de
// recargar — el botón le pasa un evento falso con `detail.complete` vacío para
// que la página no tenga que distinguir de dónde vino la recarga.
// onSearch: qué hacer al tocar la lupa de la barra MÓVIL (ver AppHeader). Sin
// esta prop el botón ni se muestra — antes se mostraba siempre sin acción
// conectada, un botón muerto (ver el comentario largo en AppHeader.jsx).
// Nada que ver con `search`/IonSearchbar de abajo, que es la búsqueda de
// ESCRITORIO dentro del encabezado de página.
// largeTitle: título grande dentro del contenido que colapsa en el título chico
// del AppHeader al hacer scroll — el "Collapsible Large Title" nativo de iOS
// (UINavigationController). Por defecto sigue a `pageHead`: si una página no
// quiere encabezado grande en escritorio (p. ej. el mapa, pageHead={false}),
// tampoco lo quiere en móvil. Es 100% nativo de Ionic (IonHeader
// collapse="condense" + IonTitle size="large"): Ionic mismo detecta que no
// está en modo iOS y no hace nada — por eso se oculta aparte en Android
// (theme/material.css) para no dejarlo como un título grande duplicado y
// estático. Ver docs/SISTEMA-DE-DISENO-REFERENCIA.md.
const AppLayout = ({
    title,
    children,
    // Botón flotante de la pantalla. Va APARTE de `children` porque Ionic
    // solo reconoce `slot="fixed"` en hijos DIRECTOS de `ion-content`:
    // dentro del div de columnas, el slot se ignora y el botón cae en el
    // flujo normal —pegado al contenido y desplazándose con él— en vez de
    // quedarse fijo en la esquina. Mismo motivo que el refresher.
    fab = null,
    scrollY = true,
    fullscreen = false,
    search = true,
    // Qué filtra el buscador de escritorio: `{ valor, onCambio, placeholder,
    // resultados }`. Sin esto no se dibuja — ver la nota de abajo.
    busqueda = null,
    // Botones del panel que acompaña al buscador: `[{ texto, icono, onClick,
    // activo }]`. Son de la PANTALLA, así que los pone la pantalla.
    herramientas = [],
    pageHead = true,
    largeTitle = pageHead,
    loading = false,
    onRefresh,
    onSearch,
    // Para que la propia pantalla pueda pedir scroll al tope (p. ej. al
    // cambiar de página en un paginador) sin que AppLayout tenga que saber
    // nada de paginadores. Opcional: sin él, IonContent sigue igual.
    contentRef,
}) => {
    // Ref propia SIEMPRE (la usa el gesto de rueda de abajo), combinada con
    // la que la pantalla haya pasado — las dos deben apuntar al mismo nodo.
    const internoRef = useRef(null);
    const asignarContentRef = (el) => {
        internoRef.current = el;
        if (contentRef) contentRef.current = el;
    };
    const { estado: estadoRueda, progreso: progresoRueda } = useRuedaParaActualizar(internoRef, onRefresh);

    return (
    <IonPage>
        {/* Header móvil (oculto en escritorio vía .app-header en CSS). Es el
            título CHICO/fijo — el grande de abajo colapsa hacia este al
            scrollear (nativo de Ionic, requiere los dos headers presentes). */}
        <AppHeader title={title} loading={loading} onSearch={onSearch} />

        {/* Fondo por defecto (--ion-background-color): las cards (--surface-solid)
            quedan RAISED encima en ambos modos. Con color="light" el orden se
            invertía en oscuro (light = #2A3538 es más claro que la card #20282a,
            así que las cards se veían hundidas). Ver §2 del sistema de diseño. */}
        <IonContent
            ref={asignarContentRef}
            scrollY={scrollY}
            fullscreen={fullscreen}
            // Con scroll, el final gana el hueco del Dock del teléfono
            // (desktop-nav.css); sin scroll (el mapa) va entero por debajo.
            className={scrollY === false ? undefined : 'contenido-bajo-dock'}
        >
            {/* Pull-to-refresh nativo: debe ir como primer hijo de IonContent.
                `disabled` con mouse/trackpad (puntero fino) — ver el porqué
                largo junto a `usaMousePrimario` arriba. En táctil sigue tal
                cual. */}
            {onRefresh && (
                <IonRefresher slot="fixed" onIonRefresh={onRefresh} disabled={usaMousePrimario()}>
                    <IonRefresherContent
                        pullingText="Desliza para actualizar"
                        refreshingSpinner="crescent"
                        refreshingText="Actualizando..."
                    />
                </IonRefresher>
            )}

            {/* Aviso del gesto de RUEDA (mouse/trackpad) — el `IonRefresher`
                de arriba ya trae su propio indicador nativo, pero va
                `disabled` justo para este caso (ver `usaMousePrimario`), así
                que sin esto el gesto de rueda no avisaba nada: reportado
                tal cual: "no sale el spinner como sale en mobile". `slot=
                "fixed"` lo posiciona igual que el refresher/FAB, flotando
                sobre el contenido sin desplazarse con el scroll. */}
            {onRefresh && estadoRueda !== 'inactivo' && (
                <div slot="fixed" className="rueda-actualizar-aviso" data-cargando={estadoRueda === 'cargando'}>
                    <IonIcon
                        icon={refreshOutline}
                        className={estadoRueda === 'cargando' ? 'lq-spin' : undefined}
                        style={estadoRueda === 'tirando' ? { transform: `rotate(${progresoRueda * 180}deg)` } : undefined}
                        aria-hidden="true"
                    />
                    <span>{estadoRueda === 'cargando' ? 'Actualizando...' : 'Sigue para actualizar'}</span>
                </div>
            )}

            {/* Aviso de mantenimiento próximo: mismo motivo que el de
                ubicación (justo abajo) para vivir aquí y no a nivel de
                App.jsx — antes era una barra `position: sticky` sin
                contenedor de scroll del que colgar, así que quedaba fija
                encima de TODO. Primero en la fila: es más urgente que el
                de ubicación, así que si algún día coinciden se lee arriba.

                `flotante`: el Mapa (`scrollY={false}`) no tiene el scroll
                normal del que un banner en flujo pueda "empujar" el resto
                —el mapa llena el content de borde a borde por su cuenta,
                no porque los hermanos de arriba lo dejen sitio— así que
                ahí este mismo banner en flujo terminaba flotando ENCIMA
                del mapa y de sus propios controles (chips, "Marcar
                parcela"…) en vez de correr con la página, tapándolos.
                Reportado con captura. En vez de una talla única, en
                páginas sin scroll normal se convierte en una tarjeta
                flotante propia, con más z-index que cualquier control del
                mapa (ver AvisoMantenimientoProximo.css). */}
            <AvisoMantenimientoProximo flotante={!scrollY} />

            {/* Aviso de ubicación: DENTRO de IonContent y arriba del todo, no
                a nivel de app. Antes vivía fuera de cualquier layout (fixed en
                App.jsx) y el `position: sticky` no tenía de qué colgar — el
                scroll real ocurre dentro del shadow DOM de `ion-content`, no
                en el documento, así que la tarjeta se quedaba clavada en el
                viewport en vez de pegarse al borde superior del contenido al
                bajar. Aquí sí es parte del flujo de la página: se decide sola
                en qué rutas aparece (ver su `RUTAS_CON_AVISO`), y al vivir
                dentro del contenido hereda igual que el resto de la pantalla
                la escala de texto y el alto contraste de Preferencias. */}
            <AvisoUbicacion />

            {/* Título grande (móvil, oculto en escritorio y en Android — ver
                arriba). Debe vivir DENTRO de IonContent para que Ionic lo
                encuentre y anime el colapso.
                --background: var(--ion-background-color) — el título grande
                NO es una card (§2 del sistema de diseño: el fondo por defecto
                es --ion-background-color y las cards, en --surface-solid,
                quedan RAISED encima). Sin esto, el toolbar cae al token de
                fondo de toolbar por defecto de Ionic, que no coincide con el
                fondo de página: se veía como una franja aparte pegada al
                contenido en vez de fundirse con él (patrón nativo de iOS: el
                título grande vive sobre el fondo de la página, no en una
                barra de color distinto). */}
            {largeTitle && (
                <IonHeader collapse="condense" className="app-header-condense">
                    <IonToolbar style={{ '--background': 'var(--ion-background-color)' }}>
                        <IonTitle size="large">{title}</IonTitle>
                    </IonToolbar>
                </IonHeader>
            )}

            {/* Encabezado de página para escritorio: título grande + búsqueda.
                Oculto en móvil (.desktop-page-head en CSS). */}
            {pageHead && (
                <div className="desktop-page-head">
                    {/* Misma barra que AppHeader.jsx pinta en móvil — ahí
                        vive pegada a la barra de navegación, que en
                        escritorio está oculta del todo (`.app-header` con
                        `display:none`, ver desktop-nav.css), así que en
                        escritorio esa señal NO existía: un refresco sobre
                        una lista con datos ya en pantalla (que a propósito
                        NO se sustituye por un esqueleto, ver el porqué largo
                        en MiParcelasPage.jsx) se sentía como si no hubiera
                        pasado nada — solo el ícono del botón giraba.
                        Reportado tal cual: "solo se actualiza el botón
                        mismo... no estoy seguro si se está actualizando algo
                        o no". Esta es la versión de escritorio de esa misma
                        barra, pegada al borde inferior de este encabezado. */}
                    {loading && (
                        <IonProgressBar
                            type="indeterminate"
                            color="primary"
                            className="desktop-page-head__progreso"
                        />
                    )}
                    <h1>{title}</h1>
                    {/* ── El buscador, y que BUSQUE ──────────────────────
                        Era un `IonSearchbar` sin `value` ni manejador: se
                        escribía en él y no pasaba nada. Un campo que no hace
                        lo que dice es peor que no tenerlo, porque el usuario
                        prueba, no funciona, y deja de fiarse del resto.

                        Ahora solo aparece si la pantalla dice qué filtrar
                        (`busqueda`), y lo hace de verdad. La bandera `search`
                        se conserva para poder apagarlo aun teniéndolo. */}
                    {search && busqueda && (
                        <PanelDeBusqueda
                            valor={busqueda.valor}
                            onCambio={busqueda.onCambio}
                            placeholder={busqueda.placeholder}
                            resultados={busqueda.resultados}
                            herramientas={herramientas}
                        />
                    )}
                    {/* Refrescar en escritorio.
                        El pull-to-refresh de arriba es un GESTO táctil —
                        con mouse/trackpad queda deshabilitado a propósito
                        (ver `usaMousePrimario` arriba) y lo sustituye la
                        rueda (`useRuedaParaActualizar`), pero ese gesto de
                        rueda es sutil y nadie lo va a descubrir solo. Así
                        que en escritorio hace falta ADEMÁS un botón visible
                        — la única salida sin él era F5, que recarga la app
                        entera. La referencia
                        de diseño ya lo decía con todas las letras (§6: "el
                        RefreshButton queda para escritorio y como alternativa
                        accesible"), pero el componente existía sin usarse en
                        ninguna pantalla.

                        Se le pasa un evento con `detail.complete` vacío: las
                        páginas ya llaman a `event.detail.complete()` al
                        terminar, así que no tienen que saber si la recarga vino
                        del gesto o del botón. */}
                    {onRefresh && (
                        <RefreshButton
                            className="desktop-page-head__refrescar"
                            loading={loading}
                            onReload={() => onRefresh({ detail: { complete: () => {} } })}
                        />
                    )}
                </div>
            )}

            {/* El contenido de la página va envuelto para poder repartirlo en
                DOS COLUMNAS en pantalla ancha (ver `.pagina-columnas` en
                theme/desktop-nav.css). Sin el envoltorio no hay forma: los hijos
                son ranurados dentro del shadow DOM de `ion-content` y no se
                pueden maquetar desde fuera.

                El `ion-refresher` y el título grande quedan FUERA a propósito:
                Ionic exige que sean hijos directos de `ion-content` para
                encontrarlos. */}
            {/* Un fallo de render aquí dentro se come ESTA página y deja
                las pestañas en pie. Sin él, React desmonta el árbol entero
                y la pantalla se queda en blanco — que es lo que pasaba. */}
            <LimiteDeError donde={`página: ${title ?? 'sin título'}`}>
                <div className="pagina-columnas">
                    {children}
                </div>
            </LimiteDeError>

            {/* Hijo DIRECTO de ion-content, por lo dicho en el prop `fab`. */}
            {fab}
        </IonContent>
    </IonPage>
    );
};

export default AppLayout;
