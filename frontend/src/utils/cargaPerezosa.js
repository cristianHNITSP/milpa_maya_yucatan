import { useState } from 'react';
import { useIonViewWillEnter, useIonViewWillLeave } from '@ionic/react';

/**
 * Carga perezosa: nada se pide hasta que se abre la sección que lo enseña.
 *
 * ── El problema que resuelve ────────────────────────────────────────────
 *
 * Al entrar a la app —con el MAPA en pantalla, sin tocar ninguna pestaña—
 * salían ya estas peticiones (medido en navegador):
 *
 *     /api/gis/parcelas            Mi Resumen
 *     /api/calculos/proyectos      Mi Resumen
 *     /api/auth/admin/usuarios     Administración
 *     /api/panel/estadisticas      Administración
 *
 * Ionic mantiene las páginas de las pestañas montadas, así que sus efectos
 * de carga corrían aunque la pestaña no estuviera a la vista. El usuario
 * pagaba —en datos móviles y en tiempo del servidor— cuatro consultas de
 * pantallas que a lo mejor no abría.
 *
 * ── Cómo ────────────────────────────────────────────────────────────────
 *
 * `usePantallaVisible()` va con el ciclo de vida de Ionic, no con el
 * montaje: `ionViewWillEnter` / `ionViewWillLeave`. Es la única señal que
 * distingue "esta página existe" de "esta página se está viendo".
 *
 * Con eso, un efecto de carga se escribe igual que antes pero con una
 * condición más:
 *
 *     const visible = usePantallaVisible();
 *     useEffect(() => {
 *         if (!visible || segmento !== 'clima') return;
 *         cargarClima(municipioId);
 *     }, [visible, segmento, municipioId]);
 *
 * OJO con la señal de Ionic: solo llega si la página está dentro de un
 * `IonPage` que cuelgue de un `IonRouterOutlet`. Todas las de la app lo
 * están vía AppLayout, pero un componente suelto que use esto se quedaría
 * en `false` para siempre — y sin datos, en silencio.
 */
export function usePantallaVisible() {
    const [visible, setVisible] = useState(false);
    useIonViewWillEnter(() => setVisible(true));
    useIonViewWillLeave(() => setVisible(false));
    return visible;
}
