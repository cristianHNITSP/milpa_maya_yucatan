import { createElement } from 'react';
import { sileo } from 'sileo';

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
 * Hace falta avisar desde sitios que no son componentes (el contexto de
 * sesión, utilidades): `presentarAviso` se llama desde donde sea.
 */


const DURACION_OK = 2000;
const DURACION_ERROR = 3200; // más tiempo: hay algo que leer y decidir

/**
 * Cómo se quita un aviso, en un solo sitio.
 *
 * ── Las dos formas, y por qué hacen falta LAS DOS ───────────────────────
 * Deslizar lo descarta (el gesto de Sileo), que es lo que se espera en un
 * teléfono o una tableta.
 *
 * Pero un gesto no se VE. No hay nada en el aviso que diga que se puede
 * deslizar, y con un ratón directamente no existe: se reportó tal cual —
 * "no veo el quitar ni el deslizar". Así que además va el botón, que es la
 * única de las dos que se puede descubrir mirando.
 *
 * `role: 'cancel'` es lo que `presentarAviso` convierte en el botón
 * "Cerrar": no hay que darle un `handler`.
 */
const CERRAR = { text: 'Cerrar', role: 'cancel' };

/**
 * Lo que hay que esparcir en CUALQUIER toast de la app para que se pueda
 * quitar a mano. Se exporta porque hay pantallas que llaman a
 * `presentarAviso` con sus propias opciones y no tienen por qué volver a
 * decidir cómo se cierra un aviso.
 *
 * Ojo al esparcirlo en un toast que YA trae `buttons`: sobrescribe la
 * lista. En ese caso hay que añadir `CERRAR` a mano al final de la suya.
 */
export const AVISO_DESCARTABLE = {
    swipeGesture: 'vertical',
    buttons: [CERRAR],
};

// ── Todos los avisos van por Sileo ──────────────────────────────────────────
//
// Pedido explícito: "migra todos los toast de Ionic a Sileo, según contexto".
// Se pinta con components/ui/AvisosTrabajo.jsx (piel del sistema de diseño) y
// se monta en `body`, por encima de `ion-app`: así se ve también sobre los
// modales, cosa que un aviso dentro del árbol de la app no conseguía.
//
// `presentarAviso` recibe LAS MISMAS opciones que un toast de Ionic
// (`message`, `header`, `color`, `duration`, `buttons`) para que ninguna
// pantalla tenga que reaprender nada, y las traduce según el contexto:
//   · color → estado: success, danger → error, warning; lo demás, info.
//   · Mensaje corto → cabe en la píldora. Largo → la píldora lleva un
//     título por estado y el texto completo se despliega debajo.
//   · El primer botón que no sea "Cerrar" es la acción de Sileo (un botón).
//     "Cerrar" es una TACHITA en la propia píldora, junto al título: el botón
//     ancho de "Cerrar" se veía pesado (reportado), y deslizar para quitar
//     existe pero no se descubre mirando (ver `CERRAR` arriba).
//
// ── Uno a la vez, en COLA ───────────────────────────────────────────────
// Sileo apila varios, pero despliega solo uno por posición y el desplegado
// crece encima de los demás (medido con cuatro seguidos sobre un modal: el
// texto y el botón quedaban tapados). Como hacía la app con los de Ionic, el
// siguiente espera a que el anterior se vaya.
const ESTADO_POR_COLOR = { success: 'success', danger: 'error', warning: 'warning' };
const TITULO_POR_ESTADO = { success: 'Listo', error: 'No se pudo', warning: 'Atención', info: 'Aviso' };
// Lo que cabe en la píldora (350 px de Sileo, menos icono y márgenes).
const LARGO_PILDORA = 34;
let idAviso = 0;

/**
 * Muestra un aviso con opciones de toast de Ionic. Devuelve una promesa que
 * se resuelve cuando se quita (por tiempo o con su botón), como el
 * `onDidDismiss` que esperaban algunos llamadores.
 */
let colaAvisos = Promise.resolve();

export function presentarAviso(opciones) {
    const turno = colaAvisos.then(() => mostrarAhora(opciones));
    // Un aviso roto no deja a los siguientes esperando para siempre.
    colaAvisos = turno.catch(() => {});
    return turno;
}

function mostrarAhora(opciones) {
    const o = typeof opciones === 'string' ? { message: opciones } : (opciones ?? {});
    const estado = ESTADO_POR_COLOR[o.color] ?? 'info';
    const texto = String(o.message ?? '').trim();
    const cabecera = o.header ? String(o.header).trim() : '';
    const corto = !cabecera && texto.length <= LARGO_PILDORA;
    const id = `aviso-${++idAviso}`;
    const botones = Array.isArray(o.buttons) ? o.buttons.filter((b) => b && typeof b === 'object') : [];
    const accion = botones.find((b) => b.role !== 'cancel' && b.text);
    const conCerrar = botones.some((b) => b.role === 'cancel');
    const duracion = o.duration && o.duration > 0 ? o.duration : null;

    return new Promise((resolver) => {
        let resuelto = false;
        const terminar = () => { if (!resuelto) { resuelto = true; resolver(); } };
        // Quitar SIEMPRE quita, aunque la promesa ya se hubiera resuelto: la
        // primera versión miraba la misma marca y, si el aviso seguía en
        // pantalla pasado su tiempo, "Cerrar" no hacía nada (reportado).
        const quitar = () => { sileo.dismiss(id); terminar(); };
        const alTeclado = (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopPropagation();
            quitar();
        };
        const textoPildora = cabecera || (corto ? texto : TITULO_POR_ESTADO[estado]);
        const titulo = conCerrar || accion
            ? createElement('span', { className: 'aviso-titulo' },
                createElement('span', null, textoPildora),
                // `data-sileo-button`: Sileo no arranca el gesto de deslizar
                // (que captura el puntero y se come el clic) sobre ese atributo.
                createElement('span', {
                    className: 'aviso-cerrar',
                    'data-sileo-button': '',
                    'data-aviso-id': id,
                    role: 'button',
                    tabIndex: 0,
                    'aria-label': 'Cerrar aviso',
                    onClick: (e) => { e.preventDefault(); e.stopPropagation(); quitar(); },
                    onKeyDown: alTeclado,
                }, createElement('svg', { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' },
                    createElement('path', { d: 'M6 6l12 12M18 6L6 18', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', fill: 'none' }))))
            : createElement('span', { 'data-aviso-id': id }, textoPildora);
        // Siempre ARRIBA, en toda la app (lo fija el Toaster, ver
        // AvisosTrabajo.jsx): nada de decidirlo por contexto.
        sileo.show({
            id,
            type: estado,
            title: titulo,
            description: corto ? undefined : texto,
            duration: duracion,
            button: accion ? { title: accion.text, onClick: () => { accion.handler?.(); quitar(); } } : undefined,
            // Con algo que leer o decidir, desplegado casi en el acto y hasta
            // que se va.
            ...(corto && !accion ? {} : { autopilot: { expand: 150, collapse: duracion ?? 0 } }),
        });
        if (!duracion) return;
        // ── Que caduque DE VERDAD ────────────────────────────────────────
        // Sileo pausa sus temporizadores mientras el puntero está encima, con
        // UNA marca para todos: si un aviso desaparece bajo el cursor (al
        // pulsar su botón) nunca le llega el "mouseleave", la marca se queda
        // puesta y ningún aviso vuelve a caducar (reportado: "no caducan").
        // Cumplido su tiempo, se quita en cuanto el puntero no esté encima.
        const vigilar = () => {
            const el = document.querySelector(`[data-aviso-id="${id}"]`)?.closest('[data-sileo-toast]');
            if (!el) { terminar(); return; }
            if (!el.matches(':hover')) { quitar(); return; }
            setTimeout(vigilar, 400);
        };
        setTimeout(vigilar, duracion + 50);
    });
}

const encolarAviso = presentarAviso;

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
        case 404: {
            // Sin inventar el porqué ("puede que alguien lo haya borrado" es
            // una suposición), pero diciendo QUÉ no está y qué se intentaba.
            // Antes era "Eso ya no existe." para todo, y no se sabía si eso
            // era el documento, el proyecto o la parcela (reportado). El
            // servidor sí lo dice ("Proyecto no encontrado"); la pantalla
            // dice qué se quería hacer.
            const accion = respaldo?.replace(/\.\s*$/, '');
            const que = delServidor
                ? `${delServidor.charAt(0).toLowerCase()}${delServidor.slice(1).replace(/\.\s*$/, '')}`
                : 'ya no está';
            if (accion) return `${accion}: ${que}.`;
            return delServidor ? `${delServidor.replace(/\.\s*$/, '')}.` : 'Lo que pediste ya no está.';
        }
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

// ── "Llévame al panel de avisos" ─────────────────────────────────────────
//
// Pedido explícito: "cuando se calcula y salga el de documento generado,
// anexa un botón al Sileo que diga mandar a notificaciones, y claramente
// manda al panel, primero cerrando modales etc., y lo manda a la sección".
//
// Mismo reparto que `alPedirCuenta` de arriba, y por lo mismo: este módulo
// no conoce el router ni los modales abiertos, así que el armazón de
// pestañas (components/MainTabs.jsx) registra el CÓMO una sola vez al
// montarse y aquí solo se ofrece el botón.
let irAAvisos = null;

/** La registra MainTabs al montarse. Devuelve cómo darla de baja. */
export function alPedirAvisos(oyente) {
    irAAvisos = oyente;
    return () => { if (irAAvisos === oyente) irAAvisos = null; };
}

/**
 * La acción "Ver en avisos" lista para `avisoOk`/`avisoError`, o `null` si
 * nadie la registró (fuera del armazón de pestañas: la pantalla de acceso,
 * una prueba). Devolver `null` y no un botón muerto es la diferencia entre
 * un aviso con una acción que no hace nada y un aviso sin ella.
 */
export const accionVerAvisos = (texto = 'Ver en avisos') => (
    irAAvisos ? { texto, onClick: () => irAAvisos() } : null
);

// ── "Llévame a la sección", no al panel ──────────────────────────────────
//
// Los avisos de las búsquedas del bot llevaban a "Ver en avisos", y de ahí
// el usuario tenía que dar un segundo toque para llegar a Candidatos.
// Reportado dos veces: "los toast manda a avisos, o sea el panel, no a la
// sección" y "el toast sigue mandando al panel de avisos en vez de la
// ruta". El panel se queda como HISTORIAL (ahí la búsqueda sigue con su
// botón hasta que se descarta); el toast lleva directo a donde está el
// resultado.
//
// Mismo reparto que `alPedirAvisos`: este módulo no conoce el router, así
// que el armazón registra el CÓMO y aquí solo se ofrece el botón.
let irARuta = null;

/** La registra MainTabs al montarse. Devuelve cómo darla de baja. */
export function alPedirRuta(oyente) {
    irARuta = oyente;
    return () => { if (irARuta === oyente) irARuta = null; };
}

/**
 * La acción "Ver en X" que navega a `ruta`, o `null` fuera del armazón.
 * `antes` corre justo antes de navegar: para dejar pedida la pestaña de
 * destino (ver `pedirSeccionAdmin` en utils/busquedasEnCurso.js).
 */
export const accionIrA = (texto, ruta, antes = null) => (
    irARuta ? { texto, onClick: () => { antes?.(); irARuta(ruta); } } : null
);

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
