// Dónde está el usuario, y en qué municipio — SIMDES.
//
// ── Para qué sirve la ubicación aquí ────────────────────────────────────────
// NO para saber dónde están las parcelas: eso lo dice el trazo de cada una.
// Sirve para dos cosas, las dos sobre el USUARIO:
//
//   · saber a qué MUNICIPIO pertenece, que es la unidad con la que trabaja
//     todo lo climatológico (HSP, ET0, lluvia se guardan por municipio); y
//   · abrir el mapa cerca de donde está, en vez de sobre Yucatán entero con
//     106 municipios que buscar a mano.
//
// De ahí el orden: primero el municipio, que es el dato que se queda; el
// punto exacto solo sirve mientras dure la sesión del mapa.
//
// ── Por qué vive aquí y no en cada pantalla ─────────────────────────────────
// Estaba en dos sitios y hacían cosas distintas: el modal del mapa resolvía
// el municipio y lo guardaba en el perfil, y la tarjeta de las demás
// pantallas solo pedía el permiso. Así que conceder la ubicación desde Mis
// Parcelas dejaba el perfil igual de vacío que antes, y el mapa seguía
// abriendo sobre el estado. Un mismo botón tiene que hacer lo mismo se pulse
// donde se pulse.

import {
    ESTADO, pedirPermiso, ubicacionActual, consultarPermiso,
} from './permisoUbicacion';
import { apiFetch } from './apiCliente';

/**
 * Pide el permiso, lee la posición y resuelve y guarda el municipio.
 *
 * Devuelve `{ estado, punto, municipio, perfil }`:
 *   · `estado`  — uno de ESTADO. Es lo que decide qué decirle al usuario.
 *   · `punto`   — [lng, lat], o `null` si no se pudo leer.
 *   · `municipio` — nombre resuelto y guardado en el perfil, o `null`.
 *   · `perfil`  — el usuario ya actualizado que devuelve el PATCH, para
 *     dárselo a `actualizarPerfil` del contexto y que la pantalla lo refleje
 *     sin volver a pedirlo ni recargar.
 *
 * NO navega ni enseña avisos: eso lo decide quien llama, porque no es lo
 * mismo hacerlo desde el mapa —donde la cámara debe volar al punto— que
 * desde el perfil, donde lo correcto es no moverse de sitio.
 */
export async function ubicarYGuardarMunicipio() {
    const permiso = await pedirPermiso();
    if (permiso !== ESTADO.CONCEDIDO) {
        return { estado: permiso, punto: null, municipio: null, perfil: null };
    }

    const punto = await ubicacionActual();
    if (!punto) {
        return { estado: ESTADO.SIN_SENAL, punto: null, municipio: null, perfil: null };
    }

    const [lng, lat] = punto;

    // El municipio es lo ÚTIL a largo plazo, pero si falla no se pierde el
    // punto: quien pulsó quería que el mapa fuera donde está, y eso ya se
    // puede hacer. Perder el extra no debe costar lo que sí se pidió.
    let municipio = null;
    let perfil = null;
    try {
        const r = await apiFetch(`/api/gis/municipio-en?lat=${lat}&lng=${lng}`);
        if (r?.municipio?.nombre) {
            const { user } = await apiFetch('/api/auth/me', {
                method: 'PATCH',
                body: JSON.stringify({ municipio: r.municipio.nombre }),
            });
            municipio = r.municipio.nombre;
            perfil = user ?? null;
        }
    } catch { /* sin municipio: el punto sigue valiendo */ }

    return { estado: ESTADO.CONCEDIDO, punto, municipio, perfil };
}

/**
 * Qué decirle al usuario según cómo fue. Un solo sitio para los mensajes:
 * estaban repartidos y se contradecían — uno decía "Ubicación activada" y
 * otro "Listo, estás en X" para exactamente el mismo resultado.
 */
export function mensajeDeUbicacion({ estado, municipio }) {
    if (estado === ESTADO.CONCEDIDO) {
        return municipio
            ? { ok: true, texto: `Ubicación actualizada. Estás en ${municipio}.` }
            : { ok: true, texto: 'Ubicación actualizada.' };
    }
    if (estado === ESTADO.DENEGADO) {
        return {
            ok: false,
            texto: 'Sin ubicación. Puedes elegir tu municipio en Mi perfil.',
        };
    }
    if (estado === ESTADO.SIN_SENAL) {
        // El permiso SÍ quedó dado: decir solo "no se pudo" era media
        // verdad, y por eso parecía que el aviso se contradecía —salía el
        // error y acto seguido el municipio aparecía relleno—.
        //
        // Y la causa NO siempre es estar bajo techo. Un ordenador no tiene
        // GPS: calcula la posición contra un servicio del navegador, y ese
        // servicio puede sencillamente no contestar —el de Firefox lo cerró
        // Mozilla, comprobado: devuelve 404—. Decir "sal a cielo abierto" a
        // quien está en un escritorio es mandarle a hacer algo que no va a
        // cambiar nada, así que se dicen las dos cosas y, sobre todo, la
        // salida: el municipio se puede elegir a mano.
        return {
            ok: false,
            texto: 'Diste el permiso, pero tu aparato no dio ninguna posición. '
                + 'En un teléfono suele ser el techo; en un ordenador, que no '
                + 'tiene GPS. Puedes elegir tu municipio en Mi perfil.',
        };
    }
    return { ok: false, texto: 'Este dispositivo no da ubicación.' };
}


// ── "Llévame ahí cuando entre al mapa" ──────────────────────────────────────
//
// Conceder la ubicación desde Mis Parcelas o desde el perfil no debe sacarte
// de esa pantalla —eso ya se corrigió—, pero cuando DESPUÉS vas al mapa, lo
// que esperas es que abra donde estás. Y no lo hacía: ganaba el encuadre
// guardado de la última visita, así que el mapa te devolvía a donde estabas
// mirando antes y la ubicación que acababas de dar no servía de nada.
//
// ── Un DISPARADOR, no un temporizador ───────────────────────────────────────
//
// La primera versión caducaba a la media hora, para que una nota vieja no te
// secuestrara el mapa al cabo de los días. Y estaba mal planteado: media hora
// es un número inventado, y el problema real no era la antigüedad de la nota
// sino la de las COORDENADAS. Unas coordenadas envejecen —a los dos días ya
// no dices dónde estás—; una intención, no: "quiero que el mapa me lleve a mi
// ubicación" sigue queriendo decir lo mismo dentro de un mes.
//
// Así que lo que se guarda es la intención, y el punto se vuelve a leer en el
// momento de usarla (`ubicacionSiYaHayPermiso`). El punto guardado se queda
// solo como respaldo para no dejar el mapa esperando mientras llega la
// lectura nueva. Sin caducidad y sin reloj: se pone al conceder la ubicación
// y se gasta al entrar al mapa, que son los dos únicos momentos que
// importan.
const CLAVE_IR_A = 'simdes:ir-a-mi-ubicacion';

export function recordarPuntoParaElMapa(punto) {
    try {
        localStorage.setItem(CLAVE_IR_A, JSON.stringify({
            // El respaldo, para tener algo que enseñar sin esperar. Puede
            // faltar: la intención vale igual.
            punto: Array.isArray(punto) && punto.length === 2 ? punto : null,
        }));
    } catch { /* modo privado: el mapa abrirá donde suele */ }
}

/**
 * ¿Hay que llevar al usuario a su ubicación? Se BORRA al leerlo: un solo uso.
 *
 * Devuelve `{ respaldo }` cuando la hay —con el punto de cuando se concedió,
 * que puede ser `null`— o `null` cuando no hay nada pendiente.
 */
export function consumirPuntoParaElMapa() {
    try {
        const crudo = localStorage.getItem(CLAVE_IR_A);
        if (!crudo) return null;
        localStorage.removeItem(CLAVE_IR_A);
        const { punto } = JSON.parse(crudo);
        return { respaldo: Array.isArray(punto) && punto.length === 2 ? punto : null };
    } catch {
        return null;
    }
}

/**
 * Dónde estoy, SIN preguntar nada — solo si el permiso ya estaba dado.
 *
 * ── Por qué hace falta ──────────────────────────────────────────────────
 *
 * La nota de "llévame ahí" y el encuadre de la última visita viven los dos en
 * el navegador, y el navegador se limpia: modo privado, borrar datos del
 * sitio, otro dispositivo, o simplemente que la nota caducó. Sin esto, en
 * cuanto pasaba cualquiera de esas cosas el mapa volvía a abrir sobre el
 * municipio del perfil —o sobre Yucatán entero— aunque el usuario tuviera la
 * ubicación concedida desde hacía meses.
 *
 * Y el permiso NO vive en `localStorage`: lo guarda el navegador o el
 * sistema. Así que sigue ahí cuando todo lo demás se ha ido, y se puede
 * volver a preguntar dónde estamos sin pedirle nada a nadie. Con eso el ciclo
 * se recompone solo: se lee la posición, se deja la nota otra vez, y a partir
 * de ahí todo funciona como si nunca se hubiera borrado.
 *
 * `consultarPermiso` no dispara el diálogo del sistema —esa es toda la
 * gracia—, así que esto nunca interrumpe: o el permiso ya estaba dado y se
 * usa, o no lo estaba y se devuelve `null` sin que el usuario se entere.
 *
 * Devuelve `[lng, lat]` o `null`.
 */
export async function ubicacionSiYaHayPermiso() {
    try {
        if (await consultarPermiso() !== ESTADO.CONCEDIDO) return null;
        return await ubicacionActual();
    } catch {
        return null;
    }
}
