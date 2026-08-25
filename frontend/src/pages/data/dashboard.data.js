// Panel de administración (mock). Vista agregada para técnicos/admin del uso de
// la plataforma de DIMENSIONAMIENTO: parcelas registradas, proyectos y catálogo.
// No es telemetría ni flujo en tiempo real.

export const dashboard = {
    kpis: {
        usuarios: 128,
        parcelas: 342,
        proyectos: 210, // proyectos de dimensionamiento generados
        potenciaFvKwp: 486, // suma de potencia propuesta
        inversionMxn: 14200000, // inversión total propuesta acumulada
        hspRegion: 5.6, // HSP promedio de la región
        et0Region: 4.7, // ET0 promedio de la región (mm/día)
        reportes: 174, // reportes generados
    },

    // Usuarios de la plataforma (gestionables: alta / baja). Los conteos de la
    // vista se derivan de esta lista para mantener todo consistente.
    usuarios: [
        { id: 'USR-001', nombre: 'Cristian Pech', email: 'cpech@simdes.mx', rol: 'admin', activo: true },
        { id: 'USR-002', nombre: 'Ana Uc', email: 'auc@simdes.mx', rol: 'tecnico', activo: true },
        { id: 'USR-003', nombre: 'Manuel Canul', email: 'mcanul@simdes.mx', rol: 'tecnico', activo: true },
        { id: 'USR-004', nombre: 'Rosa Dzib', email: 'rdzib@simdes.mx', rol: 'agricultor', activo: true },
        { id: 'USR-005', nombre: 'Jorge Ek', email: 'jek@simdes.mx', rol: 'agricultor', activo: false },
        { id: 'USR-006', nombre: 'Lucía Poot', email: 'lpoot@simdes.mx', rol: 'tecnico', activo: false },
    ],

    // Proyectos por estado
    proyectosPorEstado: [
        { estado: 'Dimensionado', cantidad: 156, color: 'success' },
        { estado: 'Revisión', cantidad: 32, color: 'warning' },
        { estado: 'Borrador', cantidad: 22, color: 'medium' },
    ],

    // Distribución de parcelas por cultivo
    porCultivo: [
        { cultivo: 'Maíz', parcelas: 138 },
        { cultivo: 'Frijol', parcelas: 74 },
        { cultivo: 'Calabaza', parcelas: 71 },
        { cultivo: 'Chile habanero', parcelas: 59 },
    ],

    // Distribución de parcelas por municipio
    porMunicipio: [
        { municipio: 'Maní', parcelas: 104 },
        { municipio: 'Oxkutzcab', parcelas: 88 },
        { municipio: 'Ticul', parcelas: 81 },
        { municipio: 'Valladolid', parcelas: 69 },
    ],

    // Componentes disponibles en el catálogo
    catalogo: { bombas: 18, paneles: 12, controladores: 9 },

    // Auditoría reciente de la plataforma (más reciente primero)
    auditoria: [
        { accion: 'Proyecto aprobado', usuario: 'C. Pech', fecha: '2026-07-05' },
        { accion: 'Catálogo actualizado', usuario: 'A. Uc', fecha: '2026-07-04' },
        { accion: 'Alta de usuario', usuario: 'M. Canul', fecha: '2026-07-03' },
        { accion: 'Reporte generado', usuario: 'C. Pech', fecha: '2026-07-02' },
    ],
};
