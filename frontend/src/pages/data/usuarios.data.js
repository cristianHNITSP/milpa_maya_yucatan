// Usuarios DEMO, co-localizados con la página (convención del repo: no hay API
// conectada todavía).
//
// ⚠️ ESTO NO ES AUTENTICACIÓN. Las contraseñas están en claro y la
// comprobación ocurre en el navegador, así que cualquiera las ve abriendo el
// bundle. Es un maniquí para poder recorrer la app sin backend.
//
// Cuando se conecte el backend real (`/api/auth/login`, JWT en cookies
// HttpOnly + CSRF por double-submit — ver CLAUDE.md), este archivo se BORRA
// entero: `AuthContext.iniciarSesion` pasa a hacer la petición y el resto de la
// app no se entera, porque solo consume el contexto.

export const USUARIOS_DEMO = [
    {
        correo: 'tecnico@simdes.mx',
        password: 'demo1234',
        perfil: {
            id: 'USR-2026-00184',
            usuario: 'cristian.h',
            nombres: 'Cristian',
            apellidoPaterno: 'Hernández',
            apellidoMaterno: 'Canul',
            correo: 'cristian.hernandez@ejemplo.com',
            telefono: '999 123 4567',
            organizacion: 'CICY',
            rol: 'tecnico',
            municipio: 'Motul',
            verificado: true,
            altaEn: '2026-02-11',
        },
    },
    {
        correo: 'admin@simdes.mx',
        password: 'demo1234',
        perfil: {
            id: 'USR-2026-00001',
            usuario: 'admin',
            nombres: 'Rosa',
            apellidoPaterno: 'Uc',
            apellidoMaterno: 'Poot',
            correo: 'admin@simdes.mx',
            telefono: '999 000 1122',
            organizacion: 'CICY',
            rol: 'admin',
            municipio: 'Mérida',
            verificado: true,
            altaEn: '2026-01-05',
        },
    },
    {
        correo: 'productor@simdes.mx',
        password: 'demo1234',
        perfil: {
            id: 'USR-2026-00312',
            usuario: 'jose.milpa',
            nombres: 'José',
            apellidoPaterno: 'Chan',
            apellidoMaterno: 'Dzul',
            correo: 'productor@simdes.mx',
            telefono: '997 445 8890',
            organizacion: 'Ejido Maní',
            rol: 'productor',
            municipio: 'Maní',
            verificado: false,
            altaEn: '2026-05-20',
        },
    },
];

// Se muestran en la propia pantalla de acceso: sin backend no hay forma de
// registrarse ni de recuperar contraseña, así que esconderlas dejaría la demo
// inutilizable para quien la abra por primera vez.
export const PISTA_DEMO = { correo: 'tecnico@simdes.mx', password: 'demo1234' };
