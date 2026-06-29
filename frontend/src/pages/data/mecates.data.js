// Datos de los mecates (unidad maya de superficie, ~20x20 m = 400 m²)
// que componen las parcelas del usuario. Co-localizados con la page que
// los consume (MiParcelasPage) en su propio contexto.
//
// `coords` son [lng, lat] dentro del estado de Yucatán (localidades reales);
// se usan para renderizar un mini-mapa en cada card en vez de una foto.

export const mecates = [
    {
        id: 'MEC-001',
        nombre: 'Mecate del Cenote',
        cultivo: 'Maíz · Frijol · Calabaza',
        localidad: 'Maní, Yucatán',
        coords: [-89.3936, 20.3875],
        superficie: 400, // m²
        estado: 'Crecimiento',
        fechaSiembra: '2026-05-18',
        kwh: 18.4, // generación diaria estimada (kWh)
    },
    {
        id: 'MEC-002',
        nombre: 'Mecate Norte',
        cultivo: 'Maíz nal-tel',
        localidad: 'Oxkutzcab, Yucatán',
        coords: [-89.4183, 20.3017],
        superficie: 400,
        estado: 'Siembra',
        fechaSiembra: '2026-06-10',
        kwh: 12.0,
    },
    {
        id: 'MEC-003',
        nombre: 'Mecate del Sascab',
        cultivo: 'Calabaza · Chile habanero',
        localidad: 'Ticul, Yucatán',
        coords: [-89.5340, 20.3950],
        superficie: 400,
        estado: 'Cosecha',
        fechaSiembra: '2026-02-22',
        kwh: 22.5,
    },
    {
        id: 'MEC-004',
        nombre: 'Mecate del Pozo',
        cultivo: 'Frijol espelón',
        localidad: 'Valladolid, Yucatán',
        coords: [-88.2018, 20.6896],
        superficie: 400,
        estado: 'Descanso',
        fechaSiembra: '2025-11-30',
        kwh: 9.7,
    },
];

// Mapea cada estado a un color custom "muted" (definido en index.css).
export const estadoColor = {
    Siembra: 'siembra',
    Crecimiento: 'crecimiento',
    Cosecha: 'cosecha',
    Descanso: 'descanso',
};
