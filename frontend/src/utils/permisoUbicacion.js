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
 * ── Lo declarado en los proyectos nativos ──────────────────────────────
 *
 * Ya existen `android/` e `ios/`, y llevan lo que hace falta. Queda escrito
 * aquí porque sin estas declaraciones `requestPermissions()` NO abre ningún
 * diálogo: devuelve 'denied' sin decir por qué, con el código de este
 * módulo perfectamente correcto. Es de los fallos que más tiempo cuestan.
 *
 *   android/app/src/main/AndroidManifest.xml
 *     ACCESS_COARSE_LOCATION y ACCESS_FINE_LOCATION — las DOS: pidiendo
 *     solo la precisa, un usuario que elige "aproximada" en el conmutador
 *     de Android 12+ deniega la petición entera.
 *
 *   ios/App/App/Info.plist
 *     NSLocationWhenInUseUsageDescription — iOS lo ENSEÑA tal cual dentro
 *     del diálogo, así que dice para qué; y App Review rechaza la app si
 *     falta.
 *
 * Ninguna de las dos pide ubicación en segundo plano: la app solo necesita
 * saber dónde estás mientras la usas.
 */

export const ESTADO = {
    CONCEDIDO: 'concedido',
    PREGUNTAR: 'preguntar',
    DENEGADO: 'denegado',
    SIN_SENAL: 'sin_senal',
    NO_DISPONIBLE: 'no_disponible',
    // La pregunta del navegador se quedó sin contestar (ver
    // `ubicarYGuardarMunicipio`, su tope).
    SIN_RESPUESTA: 'sin_respuesta',
};

export const esNativo = () => Capacitor.isNativePlatform();
export const plataforma = () => Capacitor.getPlatform();

/**
 * El estado combinado de los DOS permisos que devuelve Android.
 *
 * `checkPermissions()` da `{location, coarseLocation}` — precisa y
 * aproximada— y son independientes. Desde Android 12 el diálogo enseña un
 * conmutador y el usuario puede conceder SOLO la aproximada: ahí
 * `location` vuelve 'denied' y `coarseLocation` 'granted'.
 *
 * La primera versión hacía `r.location ?? r.coarseLocation`, y `??` solo
 * cae al segundo si el primero es null o undefined — no si es 'denied'.
 * O sea que conceder la aproximada se leía como una negativa, y se le
 * enseñaban al usuario instrucciones para desbloquear un permiso que
 * acababa de dar.
 *
 * Para centrar un mapa la aproximada basta de sobra, así que cualquiera de
 * las dos concedida es un sí.
 */
const combinar = (r) => {
    const valores = [r?.location, r?.coarseLocation].filter(Boolean);
    if (valores.includes('granted')) return ESTADO.CONCEDIDO;
    // 'denegado' solo si TODAS lo están: si alguna todavía puede preguntar,
    // preguntar es la salida correcta.
    if (valores.length && valores.every((v) => v === 'denied')) return ESTADO.DENEGADO;
    return valores.length ? deCapacitor(valores[0]) : ESTADO.PREGUNTAR;
};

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
            return combinar(await Geolocation.checkPermissions());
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
// ── La posición que ya se obtuvo al pedir permiso ───────────────────────────
// En el navegador, "pedir permiso" ES pedir una posición: el diálogo lo dispara
// `getCurrentPosition`. Así que cuando alguien acepta, YA tenemos sus
// coordenadas — y se estaban tirando. Acto seguido `ubicacionActual()` volvía a
// pedirlas, esta vez con `enableHighAccuracy: true` y sin `maximumAge`: en un
// escritorio sin GPS eso se queda esperando un arreglo preciso que la máquina
// no puede dar, agota los 10 s y devuelve "sin señal".
//
// Ese es el fallo reportado: el permiso se concede, y un segundo después sale
// "no se pudo tomar tu ubicación" — con el permiso dado y la posición ya en la
// mano. Guardarla evita por completo la segunda petición en el caso normal.
let ultimaPosicion = null;   // [lng, lat]
let ultimaPosicionEn = 0;    // performance.now() de cuándo se tomó
const FRESCURA_MS = 60_000;

const recordarPosicion = (coords) => {
    ultimaPosicion = [coords.longitude, coords.latitude];
    ultimaPosicionEn = performance.now();
};

export async function pedirPermiso() {
    if (esNativo()) {
        try {
            // Las DOS explícitas. Pidiendo solo la precisa, un usuario que
            // elige "aproximada" en el conmutador de Android 12+ deniega la
            // petición entera — y para centrar un mapa la aproximada sobra.
            return combinar(await Geolocation.requestPermissions({
                permissions: ['location', 'coarseLocation'],
            }));
        } catch {
            return ESTADO.DENEGADO;
        }
    }

    if (!('geolocation' in navigator)) return ESTADO.NO_DISPONIBLE;

    // En el navegador no hay "pedir permiso" a secas: el diálogo lo dispara
    // la primera petición de posición. Se pide una y se mira si salió.
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            // La posición se GUARDA, no se descarta: es la misma que va a
            // pedir `ubicacionActual` un instante después.
            (p) => { recordarPosicion(p.coords); resolve(ESTADO.CONCEDIDO); },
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
    // Si el permiso se acaba de conceder, la posición ya está aquí: pedirla otra
    // vez es una espera de segundos que puede acabar en fallo sin necesidad.
    if (ultimaPosicion && performance.now() - ultimaPosicionEn < FRESCURA_MS) {
        return ultimaPosicion;
    }
    try {
        if (esNativo()) {
            // `enableHighAccuracy` a false: con permiso solo APROXIMADO,
            // exigir precisión alta hace que la petición falle en vez de
            // devolver la posición gruesa que sí hay. Y para encuadrar un
            // mapa en una parcela, unos metros de más no cambian nada — el
            // agricultor va a ajustar el encuadre igual.
            const p = await Geolocation.getCurrentPosition({
                enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000,
            });
            recordarPosicion(p.coords);
            return ultimaPosicion;
        }
        return await new Promise((resolve) => {
            navigator.geolocation.getCurrentPosition(
                (p) => { recordarPosicion(p.coords); resolve(ultimaPosicion); },
                () => resolve(null),
                // `enableHighAccuracy` en FALSE, al contrario que antes. Un
                // escritorio no tiene GPS: pedirle precisión alta lo deja
                // esperando un arreglo que nunca llega y acaba en timeout. Para
                // centrar un mapa en tu municipio, la posición por red basta y
                // llega en un segundo.
                //
                // `maximumAge` acepta una posición reciente en vez de forzar
                // una medición nueva — otro motivo por el que esto tardaba de
                // más incluso donde sí había GPS.
                { enableHighAccuracy: false, timeout: 15_000, maximumAge: FRESCURA_MS },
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
