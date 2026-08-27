import { useCallback, useEffect, useRef, useState } from 'react';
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

/**
 * Ejecuta `cargar` la PRIMERA vez que `activo` se pone en true, y no más.
 *
 * Para listas que se piden enteras una vez y luego se refrescan a mano
 * (tirar hacia abajo) o por el hub. Volver a la pestaña no vuelve a
 * pedirlas: ya están.
 *
 * Los efectos que dependen de un parámetro —la página, el ámbito, el
 * recurso— NO usan esto: siguen siendo un `useEffect` normal con sus
 * dependencias, más la condición de visible. Ahí volver a entrar sí pide
 * de nuevo, que es lo que se quiere en un panel de administración.
 */
export function useCargaPerezosa(activo, cargar) {
    const hecho = useRef(false);
    useEffect(() => {
        if (!activo || hecho.current) return;
        hecho.current = true;
        // Diferida un microtask: llamar a la carga en el cuerpo del efecto
        // encadena un render extra (react-hooks/set-state-in-effect), que es
        // el mismo motivo por el que ya se difería en MiResumenPage.
        Promise.resolve().then(cargar);
    }, [activo, cargar]);

    // Para volver a pedir a mano (tirar hacia abajo, o tras crear algo).
    return useCallback(() => {
        hecho.current = true;
        return cargar();
    }, [cargar]);
}
