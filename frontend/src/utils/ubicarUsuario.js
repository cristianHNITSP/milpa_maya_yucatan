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
// Se guarda el PUNTO real en la cuenta (`usuario.ubicacion`), y de él el
// servidor saca el municipio en la misma petición. Así el mapa abre donde
// estás en cualquiera de tus dispositivos, no solo en el que concedió el
// permiso. Antes solo se guardaba el municipio y el punto se perdía.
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
// Tope de cada parte. Mientras el navegador pregunta por el permiso su propio
// `timeout` NO corre, y si la pregunta se cierra sin contestar (Firefox lo
// hace) nunca vuelve: el botón se quedaba "trabajando" para siempre
// (reportado: "se bloquea y ya no deja").
const TOPE_PERMISO_MS = 30_000;
const TOPE_POSICION_MS = 20_000;
const conTope = (promesa, ms, valor) => Promise.race([promesa, new Promise((ok) => setTimeout(() => ok(valor), ms))]);

// `alPaso(etapa)`: 'permiso' | 'buscando' | 'guardando', para decir en vivo
// qué está pasando (pedido: "no da estados de buscando, localizado…").
export async function ubicarYGuardarMunicipio({ alPaso = null } = {}) {
    alPaso?.('permiso');
    const permiso = await conTope(pedirPermiso(), TOPE_PERMISO_MS, ESTADO.SIN_RESPUESTA);
    if (permiso !== ESTADO.CONCEDIDO) {
        return { estado: permiso, punto: null, municipio: null, perfil: null };
    }

    alPaso?.('buscando');
    const punto = await conTope(ubicacionActual(), TOPE_POSICION_MS, null);
    if (!punto) {
        return { estado: ESTADO.SIN_SENAL, punto: null, municipio: null, perfil: null };
    }

    alPaso?.('guardando');
    const perfil = await guardarUbicacion(punto);
    // `guardado` en falso = hubo posición pero el servidor no la guardó (sin
    // red, sesión caducada). Sin distinguirlo, el aviso decía "Ubicación
    // actualizada" y el perfil "no cae en ningún municipio": las dos, mentira.
    return { estado: ESTADO.CONCEDIDO, punto, municipio: perfil?.municipio ?? null, perfil, guardado: Boolean(perfil) };
}

/**
 * Guarda el punto ([lng, lat]) en la cuenta; el servidor resuelve el
 * municipio y marca la decisión como aceptada. Devuelve el usuario
 * actualizado, o `null` si no se pudo (sin red, invitado caducado…): el
 * punto sigue valiendo para mover el mapa aunque no se guarde.
 */
export async function guardarUbicacion([lng, lat]) {
    try {
        const { user } = await apiFetch('/api/auth/me', {
            method: 'PATCH',
            body: JSON.stringify({ ubicacion: { lat, lng } }),
        });
        return user ?? null;
    } catch {
        return null;
    }
}

/**
 * "No, gracias": se guarda en la CUENTA, así que el mapa no vuelve a
 * preguntar en ningún dispositivo. Devuelve el usuario actualizado o `null`.
 */
export async function rechazarUbicacion() {
    try {
        const { user } = await apiFetch('/api/auth/me', {
            method: 'PATCH',
            body: JSON.stringify({ ubicacion_decision: 'rechazada' }),
        });
        return user ?? null;
    } catch {
        return null;
    }
}

/** Distancia aproximada en metros entre dos [lng, lat] (basta para decidir si
 *  vale la pena volver a guardar). */
export function metrosEntre([lng1, lat1], [lng2, lat2]) {
    const r = Math.PI / 180;
    const x = (lng2 - lng1) * r * Math.cos(((lat1 + lat2) / 2) * r);
    const y = (lat2 - lat1) * r;
    return Math.hypot(x, y) * 6371000;
}

export const NO_SE_GUARDO = 'No se pudo guardar tu ubicación. Inténtalo otra vez en un rato.';

/**
 * Qué decirle al usuario según cómo fue. Un solo sitio para los mensajes:
 * estaban repartidos y se contradecían — uno decía "Ubicación activada" y
 * otro "Listo, estás en X" para exactamente el mismo resultado.
 */
export function mensajeDeUbicacion({ estado, municipio, guardado }) {
    if (estado === ESTADO.CONCEDIDO && guardado === false) {
        return { ok: false, texto: NO_SE_GUARDO };
    }
    if (estado === ESTADO.CONCEDIDO) {
        // "Estás en Progreso" se leía como un estado, no como el municipio
        // Progreso (reportado): se nombra el municipio como tal.
        return municipio
            ? { ok: true, texto: `Ubicación guardada. Tu municipio es ${municipio}.` }
            : { ok: true, texto: 'Ubicación guardada.' };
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
    if (estado === ESTADO.SIN_RESPUESTA) {
        return {
            ok: false,
            texto: 'No contestaste la pregunta del navegador sobre tu ubicación. '
                + 'Vuelve a tocar «Empezar en mi ubicación» y elige «Permitir», o busca tu lugar.',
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
