// `USUARIO`/`RESUMEN_CUENTA`/`SESIONES` (datos mock) se fueron de aquí: la
// pantalla ya lee /api/auth/me, /api/auth/me/resumen y /api/auth/sessions
// de verdad (ver ProfilePage.jsx). Lo que queda es UI (color y texto del
// chip de cada rol, tono de cada tarjeta del resumen) MÁS, desde ahora,
// los permisos por rol — antes repartidos como constantes sueltas y
// duplicadas en varios archivos (`ROLES_ADMIN` en AuthContext.jsx,
// `ROLES_ASIGNABLES` en AdminResumenPage.jsx, la ruta de aterrizaje de
// MainTabs.jsx hardcodeada a '/map' sin importar el rol...). Un solo lugar
// de verdad: si mañana hay que agregar un rol o cambiar quién administra,
// se edita AQUÍ y ya — nadie tiene que ir a buscar el resto de los sitios
// que lo repetían.

// Rol -> metadatos completos. Claves reales, sembradas por
// backend/migrations/versions/0001_initial_schema.py + backend/seed.py —
// `agricultor` es quien traza sus parcelas (el rol que antes el mock
// llamaba, sin que existiera, 'productor').
//
//   label       — texto del chip (§4, el color vive en el chip)
//   tono        — tono semántico del chip
//   administra  — ve el panel de administración (antes `ROLES_ADMIN`
//                 hardcodeado en AuthContext.jsx) — admin y técnico
//   asignable   — un técnico o admin lo puede asignar al dar de alta un
//                 usuario (antes `ROLES_ASIGNABLES` en
//                 AdminResumenPage.jsx) — no incluye 'superadmin' (nadie
//                 se autoasciende desde el alta normal) ni los roles sin
//                 función real ('lectura', 'sin_rol')
//   rutaInicio  — a dónde aterriza este rol al iniciar sesión (antes
//                 MainTabs.jsx redirigía SIEMPRE a '/map', sin mirar el
//                 rol — un técnico entraba al mapa en vez de a su panel)
//   externa     — `rutaInicio` NO es una ruta de esta app: hay que salir
//                 del SPA con una navegación completa del navegador. Es el
//                 caso de admin, que aterriza en el panel de Flask
//                 (/interno). Sin esta marca, el router de Ionic buscaría
//                 '/interno' entre sus propias rutas, no lo encontraría, y
//                 dejaría la pantalla en blanco.
export const ROLES = {
    // admin y superadmin aterrizan en el panel de FLASK (/interno), no en
    // el de la app. Es la misma sesión —Flask-Admin lee la misma cookie
    // JWT que la app—, solo cambia a dónde se entra. La barra final
    // importa: sin ella Flask responde un 308 y el navegador hace un salto
    // de más.
    superadmin: { label: 'Super administrador', tono: 'primary', administra: true, asignable: false, rutaInicio: '/interno/', externa: true },
    admin: { label: 'Administrador', tono: 'primary', administra: true, asignable: true, rutaInicio: '/interno/', externa: true },
    tecnico: { label: 'Técnico', tono: 'tertiary', administra: true, asignable: true, rutaInicio: '/admin' },
    agricultor: { label: 'Agricultor', tono: 'secondary', administra: false, asignable: true, rutaInicio: '/map' },
    lectura: { label: 'Solo lectura', tono: 'medium', administra: false, asignable: false, rutaInicio: '/map' },
    // Lo que devuelve el backend cuando una cuenta no tiene ningún rol asignado
    // (auth/models.py::to_dict). Sin esta entrada, la pantalla de
    // administración caía al `?? u.rol` y pintaba el código crudo `sin_rol` en
    // un chip, con guion bajo incluido — reportado. Tono de advertencia y no
    // neutro a propósito: una cuenta sin rol no puede hacer nada en la app, así
    // que es algo que alguien tiene que arreglar, no un estado más.
    sin_rol: { label: 'Sin rol asignado', tono: 'warning', administra: false, asignable: false, rutaInicio: '/map' },
    // Una sesión sin cuenta (POST /auth/invitado): tiene fila y rol de
    // verdad, pero nada que editar ni asignar — en el panel solo se elimina.
    invitado: { label: 'Invitado', tono: 'medium', administra: false, asignable: false, rutaInicio: '/map' },
};

// Derivados de ROLES — nunca se vuelven a hardcodear como lista aparte.
export const ROLES_ADMIN = Object.keys(ROLES).filter((clave) => ROLES[clave].administra);
export const ROLES_ASIGNABLES = Object.keys(ROLES).filter((clave) => ROLES[clave].asignable);

// Ruta de aterrizaje tras iniciar sesión / al entrar a "/", según el rol
// vigente (AuthContext.jsx::rol). '/map' de respaldo — invitado, sin
// sesión, o un rol que no está en la tabla (no debería pasar, pero un
// dato inesperado del backend no debe dejar a nadie sin a dónde ir).
export const rutaInicioPorRol = (rol) => ROLES[rol]?.rutaInicio ?? '/map';

/** ¿Ese aterrizaje está FUERA de la app React? (admin → panel de Flask).
 *  Quien redirige tiene que salir con `window.location`, no con el router. */
export const inicioEsExterno = (rol) => Boolean(ROLES[rol]?.externa);

// clave (GET /api/auth/me/resumen) -> tono de la tarjeta.
export const TONO_RESUMEN = {
    parcelas: 'secondary',
    propuestas: 'primary',
    borradores: 'warning',
};
