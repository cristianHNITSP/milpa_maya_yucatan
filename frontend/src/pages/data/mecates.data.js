// Parcelas del usuario con su PROPUESTA de dimensionamiento (mock, sin API).
// Alineado con el backend: Parcela + ProyectoDimensionamiento + climatología.
// El propósito es dimensionar/proponer un sistema de riego solar, NO monitorear.
//
// `coords` [lng, lat] dentro de Yucatán (para el mini-mapa).
// `hsp` = horas sol pico promedio del municipio (climatología).
// `mantenimientoDias` = limpieza sugerida estimada por clima (recomendación).
// `precipitacionMm` = precipitación promedio de temporada de lluvias
// (mm/mes, climatología NASA PRECTOTCORR — el backend YA la calcula en
// app/gis/interpolacion.py::interpolar_precipitacion y la usa para el
// déficit hídrico del riego, pero no se le enseñaba al usuario). Pedido
// explícito: que el agricultor vea cuánto llueve en su zona al dimensionar,
// no solo el número que sale de ahí (el déficit).

export const parcelas = [
    {
        id: 'PAR-001',
        nombre: 'Parcela del Cenote',
        cultivo: 'Maíz',
        municipio: 'Maní, Yucatán',
        coords: [-89.3936, 20.3875],
        areaM2: 5000, // 0.5 ha
        cicloRiego: 'Goteo',
        hsp: 5.6,
        precipitacionMm: 145,
        estadoProyecto: 'Dimensionado',
        mantenimientoDias: 90,
        propuesta: {
            deficitM3Dia: 18.4,
            cdtM: 32.3,
            potenciaFvKwp: 1.2,
            numPaneles: 4,
            bomba: 'Grundfos SQF 2.5-2',
            costoMxn: 48500,
        },
    },
    {
        id: 'PAR-002',
        nombre: 'Parcela Norte',
        cultivo: 'Frijol',
        municipio: 'Oxkutzcab, Yucatán',
        coords: [-89.4183, 20.3017],
        areaM2: 4000, // 0.4 ha
        cicloRiego: 'Goteo',
        hsp: 5.8,
        precipitacionMm: 135,
        estadoProyecto: 'Borrador',
        mantenimientoDias: 75,
        propuesta: {
            deficitM3Dia: 12.0,
            cdtM: 28.5,
            potenciaFvKwp: 0.9,
            numPaneles: 3,
            bomba: 'Shakti SSP-1.8',
            costoMxn: 36200,
        },
    },
    {
        id: 'PAR-003',
        nombre: 'Parcela del Sascab',
        cultivo: 'Chile habanero',
        municipio: 'Ticul, Yucatán',
        coords: [-89.5340, 20.3950],
        areaM2: 8000, // 0.8 ha
        cicloRiego: 'Aspersión',
        hsp: 5.5,
        precipitacionMm: 152,
        estadoProyecto: 'Dimensionado',
        mantenimientoDias: 60,
        propuesta: {
            deficitM3Dia: 26.7,
            cdtM: 41.0,
            potenciaFvKwp: 2.0,
            numPaneles: 6,
            bomba: 'Grundfos SQF 5A-7',
            costoMxn: 72800,
        },
    },
    {
        id: 'PAR-004',
        nombre: 'Parcela del Pozo',
        cultivo: 'Calabaza',
        municipio: 'Valladolid, Yucatán',
        coords: [-88.2018, 20.6896],
        areaM2: 4000, // 0.4 ha
        cicloRiego: 'Goteo',
        hsp: 5.4,
        precipitacionMm: 168,
        estadoProyecto: 'Revisión',
        mantenimientoDias: 120,
        propuesta: {
            deficitM3Dia: 9.7,
            cdtM: 24.8,
            potenciaFvKwp: 0.8,
            numPaneles: 3,
            bomba: 'Shakti SSP-1.5',
            costoMxn: 31900,
        },
    },
];

// Color de Ionic por estado del proyecto de dimensionamiento.
export const estadoProyectoColor = {
    Dimensionado: 'success',
    Revisión: 'warning',
    Borrador: 'medium',
};
