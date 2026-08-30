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
    const t = await toastController.create({
        message: mensaje,
        duration: accion ? DURACION_OK * 2 : DURACION_OK,
        position: 'top',
        color: 'success',
        // Deslizar hacia arriba lo quita antes de que termine el tiempo —
        // gesto táctil nativo de Ionic (móvil, tableta y escritorio con
        // pantalla táctil), sin necesitar un botón cuando no hay `accion`.
        swipeGesture: 'vertical',
        buttons: accion
            ? [{ text: accion.texto, role: 'info', handler: accion.onClick }]
            : undefined,
    });
    await t.present();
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
export async function avisoError(
    err,
    respaldo = 'No se pudo completar la acción.',
    accion = null,
) {
    const t = await toastController.create({
        message: mensajeDeError(err, respaldo),
        duration: accion ? DURACION_ERROR * 2 : DURACION_ERROR,
        position: 'top',
        color: 'danger',
        swipeGesture: 'vertical',
        buttons: [
            ...(accion
                ? [{ text: accion.texto, role: 'info', handler: accion.onClick }]
                : []),
            { text: 'Cerrar', role: 'cancel' },
        ],
    });
    await t.present();
}

/** Ni éxito ni fallo: algo que conviene saber (sin conexión, modo invitado). */
export async function avisoInfo(mensaje) {
    const t = await toastController.create({
        message: mensaje,
        duration: DURACION_OK,
        position: 'top',
        swipeGesture: 'vertical',
    });
    await t.present();
}
