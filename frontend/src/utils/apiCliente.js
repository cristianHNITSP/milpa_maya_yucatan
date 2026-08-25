import { ENTORNO } from './entorno';
// Cliente HTTP contra la API real. Patrón fijado en docs/CLAUDE.md: el JWT
// viaja en cookies HttpOnly (el navegador las manda solo, nunca se leen ni
// se guardan a mano) y la protección es CSRF *double-submit* — el backend
// también deja el valor CSRF en una cookie NO-HttpOnly (`csrf_access_token`,
// `JWT_CSRF_IN_COOKIES=True` en config.py) precisamente para que el cliente
// la lea y la reenvíe en la cabecera `X-CSRF-TOKEN` de toda petición que
// mute estado. No hay "guardar el token" en ningún lado de este archivo —
// es justo lo que evita el esquema de cookies.
// Base del API.
//
// Vacía por defecto = MISMO ORIGEN que la app, y el servidor de desarrollo
// reenvía `/api` al backend (ver el `proxy` en vite.config.js). Así el
// navegador nunca ve dos sitios distintos y las cookies de sesión no se
// rechazan por cross-site — pasaba al entrar por `127.0.0.1` en vez de por
// `localhost`, y también desde el teléfono por IP.
//
// `VITE_API_BASE_URL` sigue mandando si está puesta: en producción el API vive
// en otro dominio y ahí sí hace falta la URL absoluta.
const API_BASE = ENTORNO.API_BASE;

function leerCookie(nombre) {
    const fila = document.cookie.split('; ').find((f) => f.startsWith(`${nombre}=`));
    return fila ? decodeURIComponent(fila.slice(nombre.length + 1)) : null;
}

const METODOS_QUE_MUTAN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Petición cruda, sin reintento de sesión — la usan tanto `apiFetch` como el
// propio refresh interno (que NO puede llamarse a sí mismo vía `apiFetch` o
// un 401 de sesión realmente vencida entraría en bucle).
//
// `nombreCookieCsrf` es configurable porque `/api/auth/refresh` NO usa la
// cookie CSRF del access token (`csrf_access_token`, la que usa todo lo
// demás) sino la propia del refresh token (`csrf_refresh_token`) — son dos
// cookies distintas y flask-jwt-extended rechaza la petición si se manda la
// que no toca.
async function crudo(ruta, opciones = {}, nombreCookieCsrf = 'csrf_access_token') {
    const metodo = (opciones.method || 'GET').toUpperCase();
    const headers = { ...opciones.headers };
    if (opciones.body != null && !(opciones.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }
    if (METODOS_QUE_MUTAN.has(metodo)) {
        const csrf = leerCookie(nombreCookieCsrf);
        if (csrf) headers['X-CSRF-TOKEN'] = csrf;
    }

    const res = await fetch(`${API_BASE}${ruta}`, {
        ...opciones,
        method: metodo,
        credentials: 'include',
        headers,
    });

    let data = null;
    try { data = await res.json(); } catch { /* respuesta sin cuerpo (204, etc.) — no es un fallo */ }

    if (!res.ok) {
        const error = new Error(data?.error || `Error ${res.status}`);
        error.status = res.status;
        error.data = data;
        throw error;
    }
    return data;
}

// Rutas propias del flujo de sesión — nunca deben disparar el reintento de
// abajo (si /login o /refresh mismos devuelven 401, es una sesión de verdad
// vencida/inválida, no algo que un refresh vaya a arreglar).
const RUTAS_SIN_REINTENTO = new Set(['/api/auth/login', '/api/auth/refresh', '/api/auth/register']);

// El refresh ROTA el refresh token (ver auth/routes.py: el usado queda en la
// blocklist). Si dos peticiones chocan con 401 casi a la vez y cada una
// llama a /refresh por su cuenta, la segunda llegaría con el refresh que la
// primera ya invalidó — fallaría con un 401 real de sesión "vencida" que no
// lo estaba. Se comparte UN solo intento en vuelo entre todas las
// peticiones que lo pidan al mismo tiempo, para que la segunda espere el
// resultado de la primera en vez de duplicar la llamada.
let refrescoEnCurso = null;
function refrescarSesion() {
    if (!refrescoEnCurso) {
        refrescoEnCurso = crudo('/api/auth/refresh', { method: 'POST' }, 'csrf_refresh_token')
            .finally(() => { refrescoEnCurso = null; });
    }
    return refrescoEnCurso;
}

/**
 * Envuelve `fetch` con lo que TODA petición a esta API necesita:
 *   · `credentials: 'include'` — manda las cookies de sesión.
 *   · `X-CSRF-TOKEN` en las que mutan estado (leído de la cookie legible,
 *     no de algo que este cliente haya guardado — se renueva solo cada vez
 *     que el backend pone cookies nuevas, p. ej. tras /auth/refresh).
 *   · Content-Type/JSON de entrada y salida.
 *   · Renovación automática de sesión: un 401 aquí casi siempre es el
 *     access token vencido (dura 24h — ver config.py), no una sesión
 *     realmente muerta, porque el refresh token dura 90 días. Antes esto no
 *     existía: cualquier petición pasadas esas 24h fallaba en silencio hasta
 *     recargar la app entera. Ahora, ante un 401, se intenta
 *     `/api/auth/refresh` UNA vez y, si sale bien, se reintenta la petición
 *     original con las cookies ya renovadas — quien llamó a `apiFetch` ni se
 *     entera de que hubo un tropiezo en medio. Si el refresh también falla
 *     (token realmente vencido/revocado, o sin red), se deja pasar el 401
 *     original tal cual: eso sí es una sesión que de verdad se acabó, y le
 *     toca a AuthContext (que atrapa el 401 de /auth/me) mandar al login.
 *
 * En respuestas no-2xx lanza un Error con `.status` (código HTTP) y `.data`
 * (el cuerpo JSON de error, si lo hubo) — quien llama decide cómo mostrarlo,
 * mismo patrón que ya usan los `catch` del resto del frontend.
 */
export async function apiFetch(ruta, opciones = {}) {
    try {
        return await crudo(ruta, opciones);
    } catch (error) {
        if (error.status !== 401 || RUTAS_SIN_REINTENTO.has(ruta)) throw error;
        try {
            await refrescarSesion();
        } catch {
            throw error; // el refresh falló (sin red, o sesión de verdad vencida) — se reporta el 401 original
        }
        return crudo(ruta, opciones);
    }
}
