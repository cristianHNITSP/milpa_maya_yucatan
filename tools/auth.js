/**
 * SIMDES — Módulo de Autenticación (Arquitectura HttpOnly + CSRF)
 * El almacenamiento del token de sesión es manejado 100% por el Backend vía cookies HttpOnly.
 * Este script solo gestiona el token CSRF para prevenir falsificaciones de peticiones.
 */

const AUTH = {
    /**
     * Extrae el token CSRF de las cookies no-HttpOnly enviadas por el backend.
     * Flask-JWT-Extended usa 'csrf_access_token' por defecto.
     */
    getCSRFToken: () => {
        return localStorage.getItem('simdes_csrf_access_token');
    },

    /**
     * Extrae el payload del token JWT desde la respuesta del servidor (endpoint /me).
     * Como el token real está en una cookie HttpOnly, no podemos leerlo directamente.
     * Almacenamos temporalmente la información del usuario devuelta por el servidor.
     */
    setUserInfo: (info, csrf_access = null, csrf_refresh = null) => {
        if (info) {
            localStorage.setItem('simdes_user_info', JSON.stringify(info));
            if (csrf_access) localStorage.setItem('simdes_csrf_access_token', csrf_access);
            if (csrf_refresh) localStorage.setItem('simdes_csrf_refresh_token', csrf_refresh);
        } else {
            localStorage.removeItem('simdes_user_info');
            localStorage.removeItem('simdes_csrf_access_token');
            localStorage.removeItem('simdes_csrf_refresh_token');
        }
    },

    getUserInfo: () => {
        const info = localStorage.getItem('simdes_user_info');
        return info ? JSON.parse(info) : null;
    },

    isAuthenticated: () => {
        // La prueba real es si el backend acepta nuestra petición (gracias a la cookie HttpOnly).
        // Como heurística rápida para la UI, comprobamos si tenemos info guardada y un token CSRF.
        return !!AUTH.getUserInfo() && !!AUTH.getCSRFToken();
    },

    clearSession: async () => {
        try {
            // Llamar al backend para invalidar las cookies HttpOnly
            await fetch(`${CONFIG.API_URL}/api/auth/logout`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'X-CSRF-TOKEN': AUTH.getCSRFToken() || ''
                }
            });
        } catch(e) {
            console.error("Error al cerrar sesión en el servidor:", e);
        }
        AUTH.setUserInfo(null);
    },

    /**
     * Wrapper de fetch con principios de robustez y seguridad
     */
    fetch: async (endpoint, options = {}) => {
        const url = endpoint.startsWith('http') ? endpoint : `${CONFIG.API_URL}${endpoint}`;
        
        options.headers = {
            'Content-Type': 'application/json',
            ...options.headers
        };

        // Importantísimo: esto permite que el navegador envíe las cookies HttpOnly
        options.credentials = 'include';

        // Inyectar protección CSRF para peticiones que mutan estado
        const method = (options.method || 'GET').toUpperCase();
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            const csrfToken = AUTH.getCSRFToken();
            if (csrfToken) {
                options.headers['X-CSRF-TOKEN'] = csrfToken;
            }
        }

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), CONFIG.FETCH_TIMEOUT);
            options.signal = controller.signal;

            let response = await fetch(url, options);
            clearTimeout(timeoutId);

            if (response.status === 401) {
                console.warn('Sesión no autorizada, intentando renovación...');
                const refreshed = await AUTH.refreshSession();
                if (refreshed) {
                    // Reintentar con el nuevo token CSRF si la renovación fue exitosa
                    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
                        options.headers['X-CSRF-TOKEN'] = AUTH.getCSRFToken();
                    }
                    response = await fetch(url, options);
                } else {
                    AUTH.setUserInfo(null);
                    if (!window.location.pathname.includes('test_auth.html')) {
                        window.location.href = 'test_auth.html?msg=expired';
                    }
                }
            }

            return response;
        } catch (error) {
            console.error('Error de comunicación:', error);
            throw error;
        }
    },

    refreshSession: async () => {
        const csrfRefresh = localStorage.getItem('simdes_csrf_refresh_token') || '';

        try {
            const response = await fetch(`${CONFIG.API_URL}/api/auth/refresh`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'X-CSRF-TOKEN': csrfRefresh
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.csrf_access_token) {
                    localStorage.setItem('simdes_csrf_access_token', data.csrf_access_token);
                }
                return true;
            }
            return false;
        } catch (e) {
            return false;
        }
    }
};

window.AUTH = AUTH;
