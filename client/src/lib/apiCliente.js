import { compartida, vaciarLecturasCompartidas } from './peticionCompartida';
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
// ── Ninguna petición espera para siempre ──────────────────────────────────
//
// Reportado en iPhone (Safari, iOS 26): cerrar sesión, irse a otras apps un
// rato, volver —iOS "refresca" la página desde memoria, con sus conexiones
// viejas— y "Entrar sin cuenta" se quedaba en "Entrando…" sin fin. En el
// log de producción: `POST /api/auth/invitado 201` en 0.17 s y sus cookies
// SÍ llegaron (tras recargar a mano, `/me` dio 200), pero la respuesta no
// terminó de llegar al teléfono y `fetch` no tenía límite. Ahora sí: el
// límite cubre también leer el cuerpo, y el error lo dice (`sinRespuesta`).
// Lo más lento medido en producción en una semana: 1.3 s.
const LIMITE_MS = 30_000;
const LIMITE_SESION_MS = 12_000;
const LIMITE_SUBIDA_MS = 120_000;

async function crudo(ruta, opciones = {}, nombreCookieCsrf = 'csrf_access_token') {
    const metodo = (opciones.method || 'GET').toUpperCase();
    const headers = { ...opciones.headers };
    const limite = opciones.body instanceof FormData ? LIMITE_SUBIDA_MS
        : ruta.startsWith('/api/auth/') ? LIMITE_SESION_MS : LIMITE_MS;
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), limite);
    if (opciones.body != null && !(opciones.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }
    if (METODOS_QUE_MUTAN.has(metodo)) {
        const csrf = leerCookie(nombreCookieCsrf);
        if (csrf) headers['X-CSRF-TOKEN'] = csrf;
    }

    let res;
    let data = null;
    try {
        res = await fetch(`${API_BASE}${ruta}`, {
            ...opciones,
            method: metodo,
            credentials: 'include',
            headers,
            signal: control.signal,
        });
        try { data = await res.json(); } catch (e) {
            // Sin cuerpo (204, etc.) no es un fallo; quedarse sin respuesta, sí.
            if (control.signal.aborted) throw e;
        }
    } catch (e) {
        if (!control.signal.aborted) throw e;
        const error = new Error('El servidor no respondió a tiempo. Revisa tu conexión e inténtalo de nuevo.');
        error.sinRespuesta = true;
        throw error;
    } finally {
        clearTimeout(reloj);
    }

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
const RUTAS_SIN_REINTENTO = new Set(['/api/auth/login', '/api/auth/refresh', '/api/auth/register', '/api/auth/invitado', '/api/auth/invitado/resume']);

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

// ── El invitado se REANUDA, no se echa ─────────────────────────────────────
//
// La sesión de un invitado son 5 h (auth/routes.py::HORAS_SESION_INVITADO);
// pasadas, su access y su refresh mueren a la vez. Hasta aquí eso se trataba
// igual que una cuenta vencida: "Tu sesión terminó, vuelve a entrar" y a la
// pantalla de acceso — a alguien que NO tiene cuenta y que a lo mejor estaba
// a media parcela. Y era incoherente: la revalidación al volver a primer
// plano (AuthContext) SÍ lo reanudaba en silencio con `/invitado/resume`,
// pero una petición cualquiera a las 5 h lo echaba. Reportado: "las sesiones
// de esos usuarios no caducan correctamente, se siente raro su flujo".
//
// Ahora el 401 de un invitado pasa por el resume ANTES de darse por vencido,
// y la petición original se reintenta. Solo si el resume también falla
// (cookie de 30 días vencida, fila adjudicada o caducada) se avisa que la
// sesión terminó. La marca la deja AuthContext en localStorage
// (`sesion-invitado`), que es lo único que sobrevive sin cookies.
const CLAVE_INVITADO = 'sesion-invitado';
const esInvitadoLocal = () => { try { return localStorage.getItem(CLAVE_INVITADO) === '1'; } catch { return false; } };
let resumeEnCurso = null;
/** Reanuda al invitado con su cookie de resumen. UNA sola petición en vuelo
 *  para toda la app (la usa también AuthContext al revalidar): en la
 *  reproducción salían tres `/invitado/resume` seguidos para el mismo 401. */
export function reanudarInvitado() {
    if (!resumeEnCurso) {
        resumeEnCurso = crudo('/api/auth/invitado/resume', { method: 'POST' })
            .finally(() => { resumeEnCurso = null; });
    }
    return resumeEnCurso;
}


// ── Sesión terminada ───────────────────────────────────────────────────────
//
// Un 401 que sobrevive al reintento de refresco no es un tropiezo: es que
// esta sesión ya no vale. Pasaba —comprobado— que la app se quedaba dentro:
// cada pantalla enseñaba su propio aviso rojo al fallar su consulta y la
// persona seguía viendo botones que ya no hacían nada, sin que nadie la
// mandara al login.
//
// Se avisa desde AQUÍ, que es el único sitio por el que pasan todas las
// peticiones, y una sola vez: si cinco consultas caen a la vez con 401,
// el usuario merece un aviso, no cinco. La bandera se levanta al volver a
// entrar (`sesionRecuperada`, lo llama AuthContext tras un login bueno).
const oyentes = new Set();
let yaAvisado = false;

/** Se llama cuando la sesión deja de valer. Devuelve cómo darse de baja. */
export function alTerminarSesion(oyente) {
    oyentes.add(oyente);
    return () => oyentes.delete(oyente);
}

/** Tras un login bueno: vuelve a armar el aviso para la próxima vez. */
export function sesionRecuperada() {
    yaAvisado = false;
}

/** Lo llama también el socket de avisos: el hub cierra con 1008 cuando
 *  cerraron esta sesión desde otro dispositivo, y así el aviso sale EN EL
 *  ACTO en vez de esperar a que la persona pulse algo. */
export function notificarSesionRevocada() {
    avisarSesionTerminada({ data: { codigo: 'sesion_revocada' } });
}

function avisarSesionTerminada(error) {
    if (yaAvisado) return;
    yaAvisado = true;
    // `codigo` lo pone el backend (revoked_token_loader en app/__init__.py):
    // distingue "te cerraron la sesión" de "se te venció", que para quien
    // está delante no son lo mismo.
    // `sesion_comprometida`: alguien reusó una copia del acceso y el backend
    // cerró la sesión por seguridad (backend/app/auth/reuso.py). También es
    // un cierre, y además hay que decir por qué.
    const comprometida = error?.data?.codigo === 'sesion_comprometida';
    const revocada = comprometida || error?.data?.codigo === 'sesion_revocada';
    for (const oyente of oyentes) {
        oyente({ revocada, comprometida, error, invitado: error?.invitado, motivo: error?.motivo });
    }
}

// ── Mantenimiento ───────────────────────────────────────────────────────────
//
// `check_maintenance` (backend/app/common/maintenance.py) protege las rutas
// de GIS/cálculos mientras corre la actualización climática mensual — un
// 503 con `{ status: "maintenance", message }`. Sin esto cada pantalla que
// pisara una de esas rutas mostraba su propio error genérico ("no se pudo
// cargar"), que para quien está delante no dice qué pasa ni que es
// pasajero. Mismo patrón pub-sub que `alTerminarSesion`, un solo oyente
// (App.jsx) que decide qué pantalla mostrar.
const oyentesMantenimiento = new Set();

/** Se llama al entrar/salir de mantenimiento. Devuelve cómo darse de baja. */
export function alEntrarEnMantenimiento(oyente) {
    oyentesMantenimiento.add(oyente);
    return () => oyentesMantenimiento.delete(oyente);
}

export function esErrorDeMantenimiento(error) {
    return error?.status === 503 && error?.data?.status === 'maintenance';
}

// ¿Está la pantalla de mantenimiento a la vista? (simdes/Mantenimiento.jsx la marca). Mientras sí, los
// avisos de error y el de «versión nueva» se callan: la pantalla ya dice qué pasa y recarga sola al
// terminar (reportado: «salen dos avisos al mismo tiempo, la pantalla y uno que dice lo mismo»).
let mantenimientoVisible = false;
export const enMantenimiento = () => mantenimientoVisible;
export function marcarMantenimiento(visible) { mantenimientoVisible = Boolean(visible); }

function avisarMantenimiento(error) {
    mantenimientoVisible = true;
    const mensaje = error?.data?.message
        || 'El sistema está en mantenimiento. Vuelve a intentarlo en unos minutos.';
    for (const oyente of oyentesMantenimiento) oyente({ mensaje });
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
/**
 * Un GET repetido dentro del mismo instante es UNA sola petición.
 *
 * ── Lo que se vio en los registros del backend ──────────────────────────
 *
 *     GET /api/calculos/clima-municipio?lat=…&lng=…        ×2
 *     GET /api/calculos/parcelas/23623/calculo/horario…    ×2
 *     GET /api/calculos/proyectos/sin-ver                  ×8 (mismo segundo)
 *
 * Tres causas distintas, un solo remedio: varias copias vivas del mismo hook
 * (Ionic mantiene montadas las páginas ya visitadas, así que hay una cabecera
 * por pestaña), dos componentes que necesitan el mismo dato, y en desarrollo
 * StrictMode montando cada efecto dos veces. Ninguna es un bug de quien
 * llama —todos necesitan el dato— y ninguna se arregla en su sitio sin
 * inventar un estado global por cada dato.
 *
 * Se arregla aquí, que es por donde pasan todos: si ya hay una petición EN
 * VUELO a la misma ruta, se devuelve ESA promesa. Cada duplicado que se
 * ahorra es un viaje de red, un JSON que no se decodifica y un `setState`
 * menos en el hilo principal — que es justo lo que se notaba como "el mapa
 * va lento" mientras se abría una parcela.
 *
 * ── Y por qué solo los GET ──────────────────────────────────────────────
 *
 * Un GET es una pregunta: dos preguntas iguales a la vez tienen la misma
 * respuesta. Un POST/PATCH/DELETE es una orden, y dos órdenes iguales NO son
 * una (dos guardados, dos borrados). Además, cualquier escritura puede
 * cambiar lo que respondería cualquier lectura, así que invalida lo
 * guardado: sin eso, guardar y releer devolvería el estado de antes.
 */
const ES_LECTURA = (opciones) => !opciones?.method || opciones.method.toUpperCase() === 'GET';

export async function apiFetch(ruta, opciones = {}) {
    if (ES_LECTURA(opciones)) {
        return compartida(`GET ${ruta}`, () => conReintento(ruta, opciones));
    }
    // Una escritura puede cambiar lo que respondería cualquier lectura.
    vaciarLecturasCompartidas();
    return conRefresco(ruta, opciones);
}

// Una LECTURA que falla por la red (fetch rechaza con TypeError: la conexión se cortó a media petición) o
// porque el servidor se está reiniciando (502/503/504 que no son el mantenimiento anunciado) se intenta
// UNA vez más. Leer dos veces no cambia nada; sin esto, un tropiezo de un instante dejaba pantallas en
// «El servidor no contesta» hasta salir y volver (reportado en Mi resumen).
async function conReintento(ruta, opciones) {
    try {
        return await conRefresco(ruta, opciones);
    } catch (e) {
        const tropiezo = (e instanceof TypeError && !e.sinRespuesta) || ([502, 503, 504].includes(e?.status) && !esErrorDeMantenimiento(e));
        if (!tropiezo) throw e;
        await new Promise((ok) => setTimeout(ok, e instanceof TypeError ? 400 : 1500));
        return conRefresco(ruta, opciones);
    }
}

async function conRefresco(ruta, opciones) {
    try {
        return await crudo(ruta, opciones);
    } catch (error) {
        if (esErrorDeMantenimiento(error)) avisarMantenimiento(error);
        if (error.status !== 401 || RUTAS_SIN_REINTENTO.has(ruta)) throw error;
        // Sin cookie de refresco no hay NADA que renovar — y tampoco ninguna
        // sesión que se haya "terminado": nunca hubo una. `set_refresh_cookies`/
        // `unset_jwt_cookies` (backend) ponen y quitan esta cookie SIEMPRE junto
        // con el refresh token de verdad (HttpOnly, invisible aquí), así que su
        // ausencia es una señal fiable de "invitado que nunca inició sesión".
        // Sin este corte, /api/auth/me al abrir la app (nunca logueado) fallaba
        // con 401, el intento de refresco fallaba TAMBIÉN con 401 (falta la
        // cookie), y eso disparaba "Tu sesión terminó" para cualquiera que
        // jamás había entrado — reportado tal cual, con captura, en el login.
        // …salvo el invitado, que sin cookies de sesión todavía puede
        // reanudarse con su cookie de resumen (ver `reanudarInvitado`).
        if (!leerCookie('csrf_refresh_token') && !esInvitadoLocal()) throw error;
        try {
            if (leerCookie('csrf_refresh_token')) await refrescarSesion();
            else throw error;
        } catch (fallo) {
            if (esInvitadoLocal() && ruta !== '/api/auth/invitado/resume') {
                try {
                    await reanudarInvitado();
                    return crudo(ruta, opciones);
                } catch (sinResume) {
                    // Ni resume: el invitado ya no existe como tal. El motivo
                    // (auth/routes.py::_resume_con_motivo) viaja en el error
                    // para que AuthContext decida UNA vez qué hacer, sin
                    // volver a pedir `/invitado/resume`. `/me` lo resuelve
                    // revalidarSesion; cualquier otra petición avisa.
                    error.motivoInvitado = sinResume?.data?.motivo ?? 'desconocido';
                    if (ruta !== '/api/auth/me') {
                        avisarSesionTerminada({ ...error, invitado: true, motivo: error.motivoInvitado });
                    }
                    throw error;
                }
            }
            // El refresh también falló: esta sesión se acabó de verdad. Se
            // reporta el 401 original a quien llamó —para que su pantalla
            // haga lo suyo— pero ADEMÁS se avisa a la app, que es la que
            // tiene que sacar a la persona de aquí.
            avisarSesionTerminada(fallo?.status === 401 ? fallo : error);
            throw error;
        }
        return crudo(ruta, opciones);
    }
}
