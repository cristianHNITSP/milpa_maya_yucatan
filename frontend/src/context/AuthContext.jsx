import { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { apiFetch } from '../utils/apiCliente';

const AuthContext = createContext(null);

// Solo el modo INVITADO se persiste aquí. La sesión con cuenta ya no —con
// cookies HttpOnly la manda el servidor; el cliente solo pregunta "¿quién
// soy?" contra /api/auth/me al abrir (ver el efecto de más abajo). Guardar
// el invitado en claro sigue teniendo sentido: no pasa por el backend, así
// que no hay nada que el servidor pueda contestar por él.
const CLAVE_INVITADO = 'sesion-invitado';

// Roles con acceso al panel de Administración. Se declara aquí, junto a la
// sesión, para que no haya dos listas que puedan discrepar.
//
// ⚠️ Esto solo decide qué se PINTA. No es un control de acceso: el filtro real
// lo tiene que imponer la API en cada endpoint, porque el cliente es
// manipulable (ver el aviso del provider).
const ROLES_ADMIN = ['admin', 'tecnico'];

/**
 * Sesión de la app. Tres estados posibles:
 *
 *   null                            → sin sesión: se muestra la pantalla de acceso
 *   { tipo: 'invitado' }            → entró sin cuenta: navega y ve el mapa, pero
 *                                     las secciones con datos personales están
 *                                     bloqueadas (ver components/ui/RequiereCuenta)
 *   { tipo: 'usuario', perfil }     → sesión real contra /api/auth (JWT en
 *                                     cookies HttpOnly, ver docs/CLAUDE.md)
 *
 * Conectado a la API real: `iniciarSesion`/`cerrarSesion` hacen la petición
 * de verdad, y al MONTAR se pregunta /api/auth/me para restaurar la sesión
 * si la cookie sigue siendo válida — por eso existe `cargandoSesion`
 * (mientras se resuelve esa primera pregunta no se sabe todavía si hay
 * sesión o no, y mostrar el login de entrada sería un parpadeo falso para
 * quien sí la tenía).
 */
// El invitado no pasa por el backend, así que su restauración es puramente
// local — se resuelve en el estado inicial (síncrono, como antes), no en un
// efecto. Función aparte porque la necesitan DOS useState de abajo (sesión Y
// si hace falta preguntar /api/auth/me) y tiene que ser la MISMA lectura
// para las dos, no una por cada uno.
function eraInvitado() {
    try {
        return localStorage.getItem(CLAVE_INVITADO) === '1';
    } catch {
        // Modo privado / cuota llena: se sigue de largo como si no hubiera
        // nada guardado, no es motivo para romper el arranque.
        return false;
    }
}

export const AuthProvider = ({ children }) => {
    const [sesion, setSesion] = useState(() => (eraInvitado() ? { tipo: 'invitado' } : null));
    // Si ya se restauró como invitado no hay nada que preguntarle al
    // servidor — arranca "no cargando" de una. Si no, sigue sin saberse si
    // hay sesión hasta que /api/auth/me conteste (ver el efecto de abajo).
    const [cargandoSesion, setCargandoSesion] = useState(() => !eraInvitado());

    useEffect(() => {
        // El invitado ya quedó resuelto en el estado inicial de arriba —
        // nada que hacer aquí, y sobre todo, no llamar a /api/auth/me: no
        // tiene cookie que validar.
        if (sesion?.tipo === 'invitado') return undefined;

        let vigente = true;
        apiFetch('/api/auth/me')
            .then(({ user }) => { if (vigente) setSesion({ tipo: 'usuario', perfil: user }); })
            // 401 (sin cookie o cookie vencida) es el caso normal de "nunca
            // entró" — no es un error que haya que avisar, solo se queda sin
            // sesión y ve el login.
            .catch(() => { if (vigente) setSesion(null); })
            .finally(() => { if (vigente) setCargandoSesion(false); });

        return () => { vigente = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- una sola vez al montar, a propósito
    }, []);

    /**
     * @returns {Promise<{ ok: true } | { ok: false, error: string }>} el error
     * viene en español y listo para pintar; la pantalla de acceso no traduce
     * nada.
     */
    const iniciarSesion = useCallback(async (correo, password) => {
        try {
            const { user } = await apiFetch('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email: String(correo || '').trim().toLowerCase(), password }),
            });
            setSesion({ tipo: 'usuario', perfil: user });
            return { ok: true };
        } catch (err) {
            // 423 = cuenta bloqueada temporalmente por intentos fallidos
            // (ver app/auth/routes.py, MAX_INTENTOS_FALLIDOS) — sí conviene
            // decir POR QUÉ, a diferencia de credenciales simplemente malas.
            if (err.status === 423) {
                return { ok: false, error: 'Cuenta bloqueada temporalmente por varios intentos fallidos. Intenta en unos minutos.' };
            }
            // Mismo mensaje genérico para "no existe" y "contraseña mala" —
            // distinguirlos le confirma a un atacante qué correos existen.
            // El backend YA responde así (A07); aquí solo se respeta.
            return { ok: false, error: 'Correo o contraseña incorrectos.' };
        }
    }, []);

    const entrarComoInvitado = useCallback(() => {
        try {
            localStorage.setItem(CLAVE_INVITADO, '1');
        } catch {
            // Sin storage persistente el modo invitado no sobrevive un
            // refresco, pero sigue sirviendo para esta sesión de pestaña.
        }
        setSesion({ tipo: 'invitado' });
    }, []);

    const cerrarSesion = useCallback(() => {
        try {
            localStorage.removeItem(CLAVE_INVITADO);
        } catch {
            // idem arriba
        }
        // Best-effort: revoca el token en el servidor (lo mete a la
        // blocklist) y limpia las cookies. Si la red falla a mitad de
        // cierre de sesión, el usuario igual sale de la app — no tiene
        // sentido bloquear la salida por eso.
        apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});

        // Se rebobina la URL a la raíz ANTES de tirar la sesión.
        //
        // Sin esto: al cerrar sesión, App desmonta el router (pasa a mostrar el
        // login) pero la barra de direcciones se queda donde estabas. Al volver
        // a entrar, el router se monta de nuevo LEYENDO esa URL, así que
        // aterrizabas en /admin en vez del mapa — y como invitado, directo al
        // cartel de bloqueo de una pestaña que ni siquiera se le muestra.
        //
        // `replaceState` y no `pushState`: cerrar sesión no es un paso de
        // navegación, no debe quedar en el historial ni poder deshacerse con el
        // botón atrás. Y no notifica a React Router (solo escucha `popstate`),
        // así que no dispara una navegación en el router que está a punto de
        // desmontarse. Desde '/' el <Redirect> de App lleva al mapa.
        try {
            window.history.replaceState(null, '', '/');
        } catch {
            // Entornos sin History API (o con origen restringido): como mucho se
            // vuelve a entrar en la ruta anterior. No es motivo para no salir.
        }
        setSesion(null);
    }, []);

    const value = useMemo(() => ({
        sesion,
        cargandoSesion,
        perfil: sesion?.tipo === 'usuario' ? sesion.perfil : null,
        autenticado: sesion?.tipo === 'usuario',
        esInvitado: sesion?.tipo === 'invitado',
        haySesion: sesion != null,
        rol: sesion?.tipo === 'usuario' ? sesion.perfil?.rol ?? null : null,
        puedeAdministrar:
            sesion?.tipo === 'usuario' && ROLES_ADMIN.includes(sesion.perfil?.rol),
        iniciarSesion,
        entrarComoInvitado,
        cerrarSesion,
    }), [sesion, cargandoSesion, iniciarSesion, entrarComoInvitado, cerrarSesion]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
