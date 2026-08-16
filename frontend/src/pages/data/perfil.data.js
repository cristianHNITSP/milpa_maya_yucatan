// Datos mock del perfil, co-localizados con la página (convención del repo:
// no hay API conectada todavía; la forma de cada objeto está pensada para
// sustituirse por la respuesta del backend sin tocar la UI).

export const USUARIO = {
    id: 'USR-2026-00184',
    usuario: 'cristian.h',
    nombres: 'Cristian',
    apellidoPaterno: 'Hernández',
    apellidoMaterno: 'Canul',
    correo: 'cristian.hernandez@ejemplo.com',
    telefono: '999 123 4567',
    organizacion: 'CICY',
    rol: 'tecnico', // admin | tecnico | productor
    municipio: 'Motul',
    verificado: true,
    altaEn: '2026-02-11',
};

// Rol -> etiqueta y tono semántico del chip (el color VIVE en el chip, §4).
export const ROLES = {
    admin: { label: 'Administrador', tono: 'primary' },
    tecnico: { label: 'Técnico', tono: 'tertiary' },
    productor: { label: 'Productor', tono: 'secondary' },
};

// Resumen de la cuenta. Refleja el alcance real de SIMDES: parcelas
// registradas y propuestas de dimensionamiento, NO telemetría.
export const RESUMEN_CUENTA = [
    { clave: 'parcelas', label: 'Parcelas', valor: 4, tono: 'secondary' },
    { clave: 'propuestas', label: 'Propuestas', valor: 7, tono: 'primary' },
    { clave: 'borradores', label: 'Borradores', valor: 2, tono: 'warning' },
];

// Sesiones activas (para la sección de seguridad).
export const SESIONES = [
    {
        id: 'ses-1',
        dispositivo: 'Android · Pixel 7',
        ubicacion: 'Mérida, Yucatán',
        ultimoAcceso: 'Ahora',
        actual: true,
    },
    {
        id: 'ses-2',
        dispositivo: 'Chrome · Windows',
        ubicacion: 'Mérida, Yucatán',
        ultimoAcceso: 'Hace 2 días',
        actual: false,
    },
    {
        id: 'ses-3',
        dispositivo: 'iPad · Safari',
        ubicacion: 'Motul, Yucatán',
        ultimoAcceso: 'Hace 3 semanas',
        actual: false,
    },
];
