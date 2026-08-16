// Datos del usuario para "Mi Resumen". Los indicadores de parcelas/proyectos se
// calculan a partir de sus parcelas (mecates.data); aquí va la identidad, la
// climatología del municipio y la trazabilidad (últimos resultados y reportes).
// Todo es histórico/estimado — NO telemetría en tiempo real.

// `rol` en minúsculas ('admin' | 'tecnico' | 'consultor') para que coincida con
// los roles del backend y con la lista de usuarios de dashboard.data.js; se
// usa para decidir qué segmentos de Mi Resumen / Dashboard se cargan.
export const usuarioResumen = {
    nombre: 'Cristian Pech',
    rol: 'admin',
    municipio: 'Maní, Yucatán',
    avatar: 'https://ionicframework.com/docs/img/demos/avatar.svg',
};

// Etiqueta legible por rol para mostrar en la UI (badges, encabezados).
export const rolLabel = { admin: 'Admin', tecnico: 'Técnico', consultor: 'Consultor' };

// Resumen climático del municipio principal (promedios del periodo, no en vivo).
export const climaMunicipio = {
    municipio: 'Maní, Yucatán',
    hsp: 5.6, // horas sol pico promedio
    et0MmDia: 4.8, // evapotranspiración de referencia
    precipitacionMm: 62, // precipitación media mensual
    nivelFreaticoM: 19.3, // profundidad al nivel freático
};

// Reportes generados por el usuario (trazabilidad; el más reciente primero).
export const reportesRecientes = [
    { id: 'REP-014', tipo: 'Propuesta', parcela: 'Parcela del Cenote', fecha: '2026-07-02' },
    { id: 'REP-011', tipo: 'Técnico', parcela: 'Parcela del Sascab', fecha: '2026-06-28' },
    { id: 'REP-009', tipo: 'Resumen', parcela: 'Parcela Norte', fecha: '2026-06-15' },
];
