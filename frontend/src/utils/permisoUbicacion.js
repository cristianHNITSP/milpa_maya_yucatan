import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

/**
 * El permiso de ubicación, con las mismas respuestas en navegador y en app.
 *
 * ── Por qué hace falta una capa ─────────────────────────────────────────
 *
 * Las dos plataformas se comportan distinto en lo que más importa, que es
 * el NO:
 *
 *   · En el navegador, denegar es reversible desde el candado de la barra
 *     de direcciones, pero la página no puede abrirlo ni detectar cuándo se
 *     cambió. Y `getCurrentPosition` no vuelve a preguntar: una vez
 *     denegado, falla en silencio para siempre.
 *   · En Android e iOS, denegar dos veces equivale a "no volver a
 *     preguntar": el diálogo del sistema ya no aparece y el único camino
 *     son los ajustes de la aplicación.
 *
 * En los dos casos, insistir con otra llamada no sirve de nada — y eso es
 * justo lo que se hace por instinto. Por eso esto distingue "todavía no ha
 * decidido" de "dijo que no", que son situaciones distintas y piden textos
 * distintos: a la primera se le pregunta, a la segunda se le explica dónde
 * cambiarlo.
 *
 * ── Estados ─────────────────────────────────────────────────────────────
 *
 *   'concedido'     se puede ubicar
 *   'preguntar'     todavía no ha decidido: tiene sentido pedirlo
 *   'denegado'      dijo que no; pedirlo otra vez NO abre ningún diálogo
 *   'no_disponible' el aparato o el navegador no tienen ubicación
 *
 * ── Lo que hay que declarar al crear los proyectos nativos ──────────────
 *
 * Al 2026-08-29 no existen todavía `android/` ni `ios/` (no se ha corrido
 * `npx cap add`), así que esto solo corre en navegador. Cuando se creen, sin
 * estas declaraciones `requestPermissions()` NO abre ningún diálogo y
 * devuelve 'denied' sin decir por qué — es de los fallos que más tiempo
 * cuestan porque el código parece correcto:
 *
 *   android/app/src/main/AndroidManifest.xml
 *     <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
 *     <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
 *
 *   ios/App/App/Info.plist
 *     <key>NSLocationWhenInUseUsageDescription</key>
 *     <string>Para centrar el mapa en tu parcela y ayudarte a marcarla.</string>
 *
 * iOS RECHAZA la app en revisión si falta el texto, y lo enseña tal cual en
 * el diálogo: tiene que decir para qué, no "la app necesita tu ubicación".
 */

export const ESTADO = {
    CONCEDIDO: 'concedido',
    PREGUNTAR: 'preguntar',
    DENEGADO: 'denegado',
    SIN_SENAL: 'sin_senal',
    NO_DISPONIBLE: 'no_disponible',
};

export const esNativo = () => Capacitor.isNativePlatform();
export const plataforma = () => Capacitor.getPlatform();

/** Traduce lo que devuelve Capacitor a nuestros cuatro estados. */
const deCapacitor = (estado) => {
    switch (estado) {
        case 'granted': return ESTADO.CONCEDIDO;
        case 'denied': return ESTADO.DENEGADO;
        // 'prompt-with-rationale' es de Android: ya dijo que no una vez,
        // pero el sistema todavía dejaría preguntar explicando por qué. Se
        // trata como 'preguntar' porque el diálogo SÍ va a salir.
        case 'prompt':
        case 'prompt-with-rationale': return ESTADO.PREGUNTAR;
        default: return ESTADO.PREGUNTAR;
    }
};

/**
 * En qué estado está el permiso, SIN pedirlo.
 *
 * Consultar y pedir son cosas distintas y aquí importa no mezclarlas: un
 * diálogo del sistema nada más abrir la app, sin contexto de para qué, es
 * la forma más rápida de que alguien pulse "No permitir" — y ese "no" es el
 * que luego no se puede deshacer sin ir a los ajustes.
 */
export async function consultarPermiso() {
    if (esNativo()) {
        try {
            const r = await Geolocation.checkPermissions();
            return deCapacitor(r.location ?? r.coarseLocation);
        } catch {
            return ESTADO.NO_DISPONIBLE;
        }
    }

    if (!('geolocation' in navigator)) return ESTADO.NO_DISPONIBLE;

    // La Permissions API es la única forma de saberlo en el navegador SIN
    // disparar el diálogo. Safari no la implementa para 'geolocation', y
    // ahí no queda más que decir 'preguntar': es la respuesta honesta —no
    // se sabe— y además la que lleva a la acción correcta.
    if (!navigator.permissions?.query) return ESTADO.PREGUNTAR;
    try {
        const r = await navigator.permissions.query({ name: 'geolocation' });
        return deCapacitor(r.state);
    } catch {
        return ESTADO.PREGUNTAR;
    }
}

/**
 * Pide el permiso. Devuelve el estado resultante.
 *
 * Llamar a esto con el permiso ya denegado no abre ningún diálogo en
 * ninguna de las dos plataformas: devuelve 'denegado' otra vez. Quien
 * llame debe mirar `consultarPermiso()` primero y, si es 'denegado',
 * enseñar `instruccionesParaActivar()` en vez de insistir.
 */
export async function pedirPermiso() {
    if (esNativo()) {
        try {
            const r = await Geolocation.requestPermissions();
            return deCapacitor(r.location ?? r.coarseLocation);
        } catch {
            return ESTADO.DENEGADO;
        }
    }

    if (!('geolocation' in navigator)) return ESTADO.NO_DISPONIBLE;

    // En el navegador no hay "pedir permiso" a secas: el diálogo lo dispara
    // la primera petición de posición. Se pide una y se mira si salió.
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            () => resolve(ESTADO.CONCEDIDO),
            // Los tres fallos de la API son cosas distintas y llevan a
            // salidas distintas: denegar es definitivo hasta que se cambie
            // en el navegador; un timeout o una posición no disponible son
            // pasajeros y reintentar sí puede servir. Meterlos en el mismo
            // saco hacía que "estoy bajo techo" se leyera como "dijiste que
            // no", y se le enseñaban al usuario instrucciones para
            // desbloquear un permiso que nunca bloqueó.
            (err) => resolve(err.code === err.PERMISSION_DENIED
                ? ESTADO.DENEGADO
                : ESTADO.SIN_SENAL),
            { timeout: 10_000, maximumAge: 60_000 },
        );
    });
}

/** La posición actual, o `null` si no se pudo. */
export async function ubicacionActual() {
    try {
        if (esNativo()) {
            const p = await Geolocation.getCurrentPosition({
                enableHighAccuracy: true, timeout: 10_000,
            });
            return [p.coords.longitude, p.coords.latitude];
        }
        return await new Promise((resolve) => {
            navigator.geolocation.getCurrentPosition(
                (p) => resolve([p.coords.longitude, p.coords.latitude]),
                () => resolve(null),
                { enableHighAccuracy: true, timeout: 10_000 },
            );
        });
    } catch {
        return null;
    }
}

/**
 * Cómo activarlo cuando ya se dijo que no. Texto, no acción: en ninguna de
 * las dos plataformas puede la app llevar al usuario ahí por sí sola sin un
 * plugin nativo aparte, y prometer un botón que no funciona es peor que dar
 * las indicaciones.
 */
export function instruccionesParaActivar() {
    switch (plataforma()) {
        case 'android':
            return {
                titulo: 'Activa la ubicación desde los ajustes',
                pasos: [
                    'Abre los Ajustes del teléfono.',
                    'Entra en Aplicaciones y busca SIMDES.',
                    'Toca Permisos y luego Ubicación.',
                    'Elige “Permitir solo mientras se usa la app”.',
                ],
            };
        case 'ios':
            return {
                titulo: 'Activa la ubicación desde los ajustes',
                pasos: [
                    'Abre Ajustes.',
                    'Baja hasta SIMDES y tócalo.',
                    'Entra en Ubicación.',
                    'Elige “Al usar la app”.',
                ],
            };
        default:
            return {
                titulo: 'Activa la ubicación en el navegador',
                pasos: [
                    'Toca el candado (o el icono de ajustes) junto a la dirección.',
                    'Busca Ubicación en la lista de permisos.',
                    'Cámbialo a Permitir.',
                    'Recarga la página.',
                ],
            };
    }
}
