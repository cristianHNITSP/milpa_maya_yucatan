import { toastController } from '@ionic/core/components';
import { defineCustomElement } from '@ionic/core/components/ion-toast.js';

/**
 * Avisos de resultado, en un solo sitio.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────
 * Antes cada pantalla escribía su propio `presentToast({...})` con su propia
 * duración, su propio color y su propio texto de respaldo. Eso trajo dos cosas:
 * secciones enteras sin ningún aviso (cerrar sesión, entrar, los enlaces de
 * tienda), y en las que sí lo tenían, un manejo del error que se quedaba corto.
 *
 * El patrón que se repetía era este:
 *
 *     catch (err) { presentToast({ message: err.data?.error || 'No se pudo.' }) }
 *
 * Que falla justo cuando más importa. Un 401 no trae `data.error`, así que la
 * sesión vencida se anunciaba como "No se pudo": el usuario reintenta, vuelve a
 * fallar, y nadie le dice que lo que tiene que hacer es volver a entrar. Con el
 * servidor caído no hay respuesta ninguna, y tampoco `data`, así que un
 * problema de red se leía igual que un dato mal escrito.
 *
 * ── Qué valida ──────────────────────────────────────────────────────────────
 * El éxito no hace falta comprobarlo a mano: `apiCliente.js` ya resuelve la
 * promesa SOLO con 2xx y lanza en cualquier otra cosa, con `status` y `data`
 * puestos en el error. O sea que un `await` que no lanzó es un 200/201 de
 * verdad, y todo lo que llega al `catch` trae su código.
 *
 * Lo que se hace aquí es traducir ese código a algo accionable, que es lo que
 * cambia si el aviso sirve o no: no es lo mismo "no tienes permiso" (no
 * reintentes) que "sin conexión" (reintenta luego) o "la sesión venció" (vuelve
 * a entrar).
 *
 * ── Por qué no es un hook ───────────────────────────────────────────────────
 * `useIonToast` solo se puede llamar dentro de un componente, y hace falta
 * avisar desde sitios que no lo son: el contexto de sesión, y en su momento
 * cualquier utilidad. `toastController` es el mismo mecanismo por debajo (es lo
 * que usa el hook), solo que invocable desde donde sea.
 */

// El controlador imperativo no registra el elemento por su cuenta, a
// diferencia del hook. Sin esto, el primer aviso no aparece.
defineCustomElement();

const DURACION_OK = 2000;
const DURACION_ERROR = 3200; // más tiempo: hay algo que leer y decidir

/**
 * Cómo se quita un aviso, en un solo sitio.
 *
 * ── Las dos formas, y por qué hacen falta LAS DOS ───────────────────────
 * `swipeGesture: 'vertical'` deja descartarlo deslizando (hacia arriba, que
 * es donde salen: `position: 'top'`). Es el gesto nativo de Ionic y es lo
 * que se espera en un teléfono o una tableta.
 *
 * Pero un gesto no se VE. No hay nada en el aviso que diga que se puede
 * deslizar, y con un ratón directamente no existe: se reportó tal cual —
 * "no veo el quitar ni el deslizar". Así que además va el botón, que es la
 * única de las dos que se puede descubrir mirando.
 *
 * `role: 'cancel'` es lo que hace que Ionic lo cierre sin más: no hay que
 * darle un `handler`.
 */
const CERRAR = { text: 'Cerrar', role: 'cancel' };

/**
 * Lo que hay que esparcir en CUALQUIER toast de la app para que se pueda
 * quitar a mano. Se exporta porque hay pantallas que llaman a
 * `useIonToast()` por su cuenta (el hook no se puede usar desde aquí, ver
 * la nota de arriba sobre por qué esto no es un hook) y no tienen por qué
 * volver a decidir cómo se cierra un aviso.
 *
 * Ojo al esparcirlo en un toast que YA trae `buttons`: sobrescribe la
 * lista. En ese caso hay que añadir `CERRAR` a mano al final de la suya.
 */
export const AVISO_DESCARTABLE = {
    swipeGesture: 'vertical',
    buttons: [CERRAR],
};

// ── Uno a la vez, no amontonados ────────────────────────────────────────────
//
// `position: 'top'` en IonToast no apila: cada aviso es su PROPIO overlay a
// pantalla completa con el mismo `top: 0` fijo por dentro, así que dos que
// coinciden —dos capas del mapa caídas casi a la vez, por ejemplo— caen uno
// ENCIMA del otro en vez de uno arriba y el siguiente debajo. Reportado tal
// cual, con captura: se leía el texto de uno asomando detrás del otro.
//
// Ionic no expone ninguna variable CSS para desplazar un aviso del
// siguiente (no hay `--offset-top`, y el `top: 0` vive en el Shadow DOM del
// propio componente, no en algo que se pueda pisar desde fuera sin
// adivinarle la altura). La solución robusta no es una: es NINGUNA a la vez
// salvo la que se está leyendo — se ENCOLAN, y el siguiente se presenta en
// cuanto el anterior termina de irse (`onDidDismiss`), no antes. Un aviso
// que espera su turno un segundo sigue siendo información a tiempo; dos
// pisándose no se pueden leer ninguno de los dos.
let colaAvisos = Promise.resolve();

/** Encola la creación+presentación de un toast para que nunca coincida con
 *  otro en pantalla. `opciones` es lo mismo que se le pasaría a
 *  `toastController.create()`. */
function encolarAviso(opciones) {
    const turno = colaAvisos.then(async () => {
        const t = await toastController.create(opciones);
        await t.present();
        await t.onDidDismiss();
    });
    // Seguir encolando aunque este turno falle (p. ej. el propio `create`
    // rechaza): un aviso roto no debe dejar a todos los que vengan después
    // esperando para siempre.
    colaAvisos = turno.catch(() => {});
    return turno;
}

/**
 * Traduce el fallo a una frase que dice QUÉ hacer.
 *
 * `respaldo` es lo que se dice cuando el código no aporta nada por sí solo
 * (400, 409): ahí el mensaje del servidor o el de la pantalla son mejores que
 * cualquier texto genérico de aquí.
 *
 * ── "Sin status" NO quiere decir "sin red" ──────────────────────────────
 *
 * Durante un tiempo sí: `case undefined` devolvía «Sin conexión con el
 * servidor». Y eso convertía en un fallo de red CUALQUIER cosa que no
 * fuera una respuesta HTTP — un texto que la pantalla quería decir, un
 * `err.message`, un fallo de geolocalización. Reportado con captura: al
 * denegar la ubicación salía «Sin conexión con el servidor. Revisa tu
 * internet», con el wifi perfectamente puesto.
 *
 * Lo insidioso es que también rompía el camino contrario:
 * `avisoError(e.message)` pasa un STRING, así que el 409 del límite de
 * parcelas o un 400 de validación —que traen un mensaje bueno del
 * servidor— se anunciaban igual como "sin conexión".
 *
 * Ahora se mira la FORMA de lo que llega: un texto es un texto, y solo un
 * Error sin `status` —que es lo que lanza `fetch` cuando no hay red— se
 * lee como un fallo de conexión.
 */
function mensajeDeError(err, respaldo) {
    // Un texto es lo que la pantalla quiso decir: se dice, tal cual.
    if (typeof err === 'string') return err.trim() || respaldo;

    const delServidor = err?.data?.error;
    const detalle = err?.data?.detalle;
    const primerDetalle = detalle && Object.values(detalle).flat()[0];

    switch (err?.status) {
        // Sin `status` no hubo respuesta: el servidor no contestó o no hay red.
        case undefined:
        case 0: {
            // Pero solo si de verdad venía de la red. `fetch` falla con un
            // TypeError y sin mensaje útil; un Error con mensaje propio —el
            // que lanza una pantalla— tiene algo mejor que decir que
            // inventarle un problema de internet que a lo mejor no existe.
            const propio = typeof err?.message === 'string' ? err.message.trim() : '';
            const esDeFetch = err instanceof TypeError
                || /failed to fetch|networkerror|load failed/i.test(propio);
            if (propio && !esDeFetch) return propio;
            return 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.';
        }
        case 400:
        case 422:
            return primerDetalle || delServidor || respaldo;
        case 401:
            return 'Tu sesión terminó. Vuelve a entrar para continuar.';
        case 403:
            return 'No tienes permiso para hacer esto.';
        case 404:
            // Sin inventar el porqué: "puede que alguien lo haya borrado" es
            // una suposición contada como si se supiera. Lo que consta es que
            // ya no está.
            return 'Eso ya no existe.';
        case 409:
            return delServidor || respaldo;
        case 413:
            return 'El archivo pesa demasiado.';
        case 423:
            return 'Cuenta bloqueada un momento por varios intentos fallidos. Intenta en unos minutos.';
        case 429:
            return 'Demasiados intentos seguidos. Espera un momento.';
        default:
            if (err?.status >= 500) {
                // Genérico y sin consolar. "No es cosa tuya" sugiere que
                // alguien pensó que podía serlo, y con eso planta una duda que
                // no estaba. Lo único accionable es que se reintente luego.
                return 'El servidor ha fallado. Intenta de nuevo más tarde.';
            }
            return delServidor || respaldo;
    }
}

/** Salió bien. Corto, en pasado y diciendo QUÉ pasó, no "Listo". */
export async function avisoOk(mensaje, accion = null) {
    // `accion` = { texto, onClick } para un deshacer al lado del mensaje.
    //
    // Va AQUÍ y no en cada pantalla porque el deshacer solo sirve mientras
    // el aviso está a la vista: si cada quien lo montara por su cuenta,
    // acabaría habiendo dos duraciones distintas para lo mismo y un botón
    // que desaparece antes de que dé tiempo a leerlo. Con acción el aviso
    // dura más —hay algo que decidir, no solo que leer.
    await encolarAviso({
        message: mensaje,
        duration: accion ? DURACION_OK * 2 : DURACION_OK,
        position: 'top',
        color: 'success',
        swipeGesture: 'vertical',
        // "Cerrar" SIEMPRE, lleve acción o no: es lo único que se ve. El
        // gesto de deslizar va aparte y no se descubre solo.
        buttons: [
            ...(accion
                ? [{ text: accion.texto, role: 'info', handler: accion.onClick }]
                : []),
            CERRAR,
        ],
    });
}

/**
 * Salió mal. `respaldo` es la frase de la pantalla para los códigos que no
 * dicen nada por sí solos ("No se pudo eliminar el enlace.").
 *
 * `accion` = `{ texto, onClick }`, igual que en `avisoOk`. Existe para los
 * errores que se pueden RESOLVER yendo a algún sitio: el caso que lo pidió
 * es "no puedes borrar esta parcela porque su proyecto todavía existe", que
 * sin un botón deja al usuario buscando ese proyecto a mano por la
 * aplicación. Decirle qué le bloquea y no llevarle es media ayuda.
 *
 * Con acción el aviso dura el doble: hay algo que decidir, no solo que leer.
 */
// ── "Para esto necesitas una cuenta" ─────────────────────────────────────
//
// Quien entra sin cuenta puede trazar SU parcela y calcularla, pero no
// guardar ni tener una segunda. El backend contesta 409 con
// `necesita_cuenta` (ver `rechazo_de_invitado` en common/decorators.py).
//
// Se atiende AQUÍ, en el aviso, y no en cada pantalla que pueda toparse con
// ello: mismo criterio que el manejador del backend. Si mañana se protege
// un endpoint más, su aviso ya sale bien sin que nadie se acuerde de este
// caso — y olvidarse habría significado enseñar un error rojo a alguien que
// no hizo nada mal.
//
// Quién LLEVA al registro no lo sabe este módulo (no conoce el router), así
// que la aplicación lo registra una vez al arrancar, igual que
// `alTerminarSesion` en apiCliente.js.
let irARegistro = null;

/** La registra la app al arrancar. Devuelve cómo darla de baja. */
export function alPedirCuenta(oyente) {
    irARegistro = oyente;
    return () => { if (irARegistro === oyente) irARegistro = null; };
}

const pideCuenta = (err) => err?.data?.necesita_cuenta === true;

export async function avisoError(
    err,
    respaldo = 'No se pudo completar la acción.',
    accion = null,
) {
    // No es un fallo: es una invitación. En rojo y con "Cerrar" se lee como
    // que algo se rompió, cuando lo que pasa es que falta un paso que se
    // puede dar ahora mismo. Por eso cambia el color, el texto y el botón.
    if (pideCuenta(err)) {
        await encolarAviso({
            message: `${err.data.error}. ${err.data.detalle ?? ''}`.trim(),
            duration: DURACION_ERROR * 2,
            position: 'top',
            color: 'warning',
            swipeGesture: 'vertical',
            buttons: [
                ...(irARegistro
                    ? [{ text: 'Crear cuenta', role: 'info', handler: () => irARegistro() }]
                    : []),
                CERRAR,
            ],
        });
        return;
    }

    await encolarAviso({
        message: mensajeDeError(err, respaldo),
        duration: accion ? DURACION_ERROR * 2 : DURACION_ERROR,
        position: 'top',
        color: 'danger',
        swipeGesture: 'vertical',
        buttons: [
            ...(accion
                ? [{ text: accion.texto, role: 'info', handler: accion.onClick }]
                : []),
            CERRAR,
        ],
    });
}

/** Ni éxito ni fallo: algo que conviene saber (sin conexión, modo invitado). */
export async function avisoInfo(mensaje) {
    await encolarAviso({
        message: mensaje,
        duration: DURACION_OK,
        position: 'top',
        ...AVISO_DESCARTABLE,
    });
}
