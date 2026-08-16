import { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { USUARIOS_DEMO } from '../pages/data/usuarios.data';

const AuthContext = createContext(null);

const CLAVE = 'sesion';

// Roles con acceso al panel de Administración. Se declara aquí, junto a la
// sesión, para que no haya dos listas que puedan discrepar.
//
// ⚠️ Esto solo decide qué se PINTA. No es un control de acceso: el filtro real
// lo tiene que imponer la API en cada endpoint, porque el cliente es
// manipulable (ver el aviso del provider). Ocultar la pestaña evita que un
// productor llegue a una pantalla que no le sirve, nada más.
const ROLES_ADMIN = ['admin', 'tecnico'];

/**
 * Sesión de la app. Tres estados posibles:
 *
 *   null                            → sin sesión: se muestra la pantalla de acceso
 *   { tipo: 'invitado' }            → entró sin cuenta: navega y ve el mapa, pero
 *                                     las secciones con datos personales están
 *                                     bloqueadas (ver components/ui/RequiereCuenta)
 *   { tipo: 'usuario', perfil }     → sesión con cuenta
 *
 * ⚠️ ES UNA MAQUETA. La comprobación de credenciales ocurre en el navegador
 * contra una lista en claro (pages/data/usuarios.data.js), así que NO protege
 * nada: cualquiera entra editando el localStorage. Sirve para recorrer los
 * flujos de la app sin backend.
 *
 * Al conectar el backend real (ver CLAUDE.md: JWT en cookies HttpOnly + CSRF
 * double-submit contra `/api/auth/login`) solo cambia `iniciarSesion` y
 * `cerrarSesion` — el resto de la app consume el contexto y no se entera.
 * También habrá que dejar de persistir el perfil aquí: con cookies HttpOnly la
 * sesión la manda el servidor, y el cliente solo pregunta "¿quién soy?".
 */
export const AuthProvider = ({ children }) => {
    // Se lee de forma síncrona en el primer render: si se hiciera en un efecto,
    // la app parpadearía mostrando el login antes de restaurar la sesión.
    const [sesion, setSesion] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem(CLAVE)) || null;
        } catch {
            return null;
        }
    });

    useEffect(() => {
        try {
            if (sesion) localStorage.setItem(CLAVE, JSON.stringify(sesion));
            else localStorage.removeItem(CLAVE);
        } catch {
            // Modo privado / cuota llena: la sesión seguirá viva en memoria
            // hasta recargar. No es motivo para romper la app.
        }
    }, [sesion]);

    /**
     * @returns {{ ok: true } | { ok: false, error: string }} el error viene en
     * español y listo para pintar; la pantalla de acceso no traduce nada.
     */
    const iniciarSesion = useCallback((correo, password) => {
        const limpio = String(correo || '').trim().toLowerCase();
        const u = USUARIOS_DEMO.find((x) => x.correo === limpio);

        // Mismo mensaje si falla el correo o la contraseña: distinguirlos le
        // confirma a un atacante qué cuentas existen. Aquí da igual porque es
        // una demo, pero el hábito se queda cuando esto se conecte de verdad.
        if (!u || u.password !== password) {
            return { ok: false, error: 'Correo o contraseña incorrectos.' };
        }
        setSesion({ tipo: 'usuario', perfil: u.perfil });
        return { ok: true };
    }, []);

    const entrarComoInvitado = useCallback(() => {
        setSesion({ tipo: 'invitado' });
    }, []);

    const cerrarSesion = useCallback(() => {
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
    }), [sesion, iniciarSesion, entrarComoInvitado, cerrarSesion]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
