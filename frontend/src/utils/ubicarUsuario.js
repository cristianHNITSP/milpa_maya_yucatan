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

import { ESTADO, pedirPermiso, ubicacionActual } from './permisoUbicacion';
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
        return {
            ok: false,
            texto: 'No se pudo leer tu ubicación. Prueba a cielo abierto.',
        };
    }
    return { ok: false, texto: 'Este dispositivo no da ubicación.' };
}
