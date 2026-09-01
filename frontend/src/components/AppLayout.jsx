import { IonContent, IonPage, IonRefresher, IonRefresherContent, IonHeader, IonToolbar, IonTitle } from '@ionic/react';
import PanelDeBusqueda from './PanelDeBusqueda';
import AppHeader from './AppHeader';
import AvisoUbicacion from './AvisoUbicacion';
import LimiteDeError from './LimiteDeError';
import RefreshButton from './ui/RefreshButton';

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
}) => (
    <IonPage>
        {/* Header móvil (oculto en escritorio vía .app-header en CSS). Es el
            título CHICO/fijo — el grande de abajo colapsa hacia este al
            scrollear (nativo de Ionic, requiere los dos headers presentes). */}
        <AppHeader title={title} loading={loading} onSearch={onSearch} />

        {/* Fondo por defecto (--ion-background-color): las cards (--surface-solid)
            quedan RAISED encima en ambos modos. Con color="light" el orden se
            invertía en oscuro (light = #2A3538 es más claro que la card #20282a,
            así que las cards se veían hundidas). Ver §2 del sistema de diseño. */}
        <IonContent ref={contentRef} scrollY={scrollY} fullscreen={fullscreen}>
            {/* Pull-to-refresh nativo: debe ir como primer hijo de IonContent. */}
            {onRefresh && (
                <IonRefresher slot="fixed" onIonRefresh={onRefresh}>
                    <IonRefresherContent
                        pullingText="Desliza para actualizar"
                        refreshingSpinner="crescent"
                        refreshingText="Actualizando..."
                    />
                </IonRefresher>
            )}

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
                        El pull-to-refresh de arriba es un GESTO: existe en el
                        teléfono y no existe con un ratón. Así que en escritorio
                        estas pantallas no tenían forma de recargarse — la única
                        salida era F5, que recarga la app entera. La referencia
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

export default AppLayout;
