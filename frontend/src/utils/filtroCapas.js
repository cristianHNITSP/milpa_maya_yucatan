// Qué se puede apagar de una parcela en el mapa, y qué capas toca cada cosa.
//
// Pedido: "solo ver trazados, solo ver mecate frijol, solo ver tuberías, solo
// ver área de infraestructura". Una parcela con riego apila siete cosas en el
// mismo sitio (lindero, mecates, rejilla, tubería, cables, equipo, emisores) y
// para leer UNA hay que poder quitar las otras.
//
// Puro: sin MapLibre ni React. Lo usa components/MapView.jsx (el control del
// filtro) y lo prueba __pruebas__/filtro_capas.check.mjs.
//
// El estado es un objeto `ocultos` { clave: true }: lo que no está, se ve. Así
// el valor por omisión ({}) es "todo a la vista" y una fila nueva que se añada
// aquí nace encendida sin migrar nada.

/** Las capas PLANAS de MapLibre de cada grupo. Las que no existan en ese
 *  momento (sin relieve no hay `trazado-3d`; sin riego no hay tubería) se
 *  saltan al aplicar. */
export const CAPAS_DE_GRUPO = {
    // `trazado-3d` NO va aquí: con relieve lleva lindero Y malla en la misma
    // capa, y se filtra por dentro (`visiblesTrazado3D`).
    linderos: [
        'dibujo-relleno', 'dibujo-linea-plana', 'dibujo-vertices',
        'dibujo-vertice-nuevo', 'dibujo-vertice-alta', 'dibujo-vertice-cierre',
        // Las DEMÁS parcelas también son linderos: "solo trazados" es ver
        // cómo se reparten el terreno.
        'contornos-parcelas-relleno', 'contornos-parcelas-linea',
    ],
    rejilla: ['rejilla-mecates'],
    tuberia: ['riego-tuberia', 'riego-tuberia-flujo', 'riego-tuberia-ejemplo',
              'riego-tuberia-etiqueta', 'riego-tuberia-ramal'],
    cables: ['riego-cableado-halo', 'riego-cableado'],
    equipo: ['riego-equipo'],
    zona: ['riego-zona-equipo', 'riego-zona-equipo-filo'],
    aspersores: ['riego-emisores-lejos', 'riego-emisores', 'riego-emisores-alzado'],
    goteo: ['riego-lineas-halo', 'riego-lineas', 'riego-gotas-lejos', 'riego-gotas'],
};

/** Los grupos de la capa 3D del riego (riegoCapa3d.js::setVisibles) que
 *  gobierna cada fila. */
const RIEGO_3D_DE_GRUPO = {
    tuberia: ['tuberia'],
    cables: ['cable'],
    equipo: ['equipo'],
    aspersores: ['aspersores'],
    goteo: ['cinta', 'goteros'],
    // La losa y la cerca 3D del recinto (utils/equipoMallas.js::modeloRecinto).
    zona: ['recinto'],
};

const NOMBRES = {
    linderos: 'Linderos',
    rejilla: 'Rejilla de mecates',
    tuberia: 'Tubería',
    cables: 'Cables',
    equipo: 'Bomba y paneles',
    zona: 'Área del equipo',
    aspersores: 'Aspersores',
    goteo: 'Goteo',
};

/** Clave de la fila de un cultivo. `null` = mecates sin usar. */
export const claveCultivo = (id) => `cultivo:${id ?? 'sin'}`;

/**
 * Las filas que TIENEN algo detrás en esta parcela, en orden de lectura.
 *
 * @param {object} p
 * @param {Array}  p.celdas        mecatesPintados (con `cultivoId`)
 * @param {Array}  p.rejilla       segmentos de la rejilla
 * @param {object} p.trazado       { emisores, equipo } del backend
 * @param {boolean} p.hayLinderos  hay contorno propio o de otras parcelas
 * @param {(id) => string} p.nombreCultivo
 * @returns {Array<{clave, nombre, seccion, cultivoId?}>}
 */
export function gruposDisponibles({ celdas, rejilla, trazado, hayLinderos, nombreCultivo }) {
    const filas = [];
    const fila = (clave, seccion, extra = {}) => filas.push({ clave, nombre: NOMBRES[clave], seccion, ...extra });

    if (hayLinderos) fila('linderos', 'Parcela');
    if (rejilla?.length) fila('rejilla', 'Parcela');

    // Un cultivo por fila, en el orden en que aparece: es el mismo orden
    // del reparto, y así no bailan al repintar un mecate.
    const vistos = new Set();
    for (const c of celdas ?? []) {
        const id = c?.cultivoId ?? null;
        if (vistos.has(id)) continue;
        vistos.add(id);
        filas.push({
            clave: claveCultivo(id),
            nombre: id == null ? 'Sin usar' : (nombreCultivo?.(id) ?? 'Cultivo'),
            seccion: 'Mecates',
            cultivoId: id,
        });
    }

    const equipo = trazado?.equipo?.features ?? [];
    const emisores = trazado?.emisores?.features ?? [];
    const hayTipo = (lista, tipos) => lista.some((f) => tipos.includes(f?.properties?.tipo));
    if (hayTipo(equipo, ['tuberia'])) fila('tuberia', 'Riego');
    if (hayTipo(equipo, ['cable_cc', 'cable_bomba'])) fila('cables', 'Riego');
    if (hayTipo(equipo, ['bomba', 'controlador', 'estructura', 'panel'])) fila('equipo', 'Riego');
    if (hayTipo(equipo, ['zona_equipo'])) fila('zona', 'Riego');
    if (emisores.some((f) => f?.geometry?.type === 'Point')) fila('aspersores', 'Riego');
    if (emisores.some((f) => f?.geometry?.type === 'LineString')) fila('goteo', 'Riego');
    return filas;
}

/** "Solo esto": todas las demás filas ocultas. */
export function soloEste(grupos, clave) {
    return Object.fromEntries(grupos.filter((g) => g.clave !== clave).map((g) => [g.clave, true]));
}

/** Lo que la capa 3D del riego tiene que esconder, en su formato. */
export function visiblesRiego3D(ocultos) {
    const vis = {};
    for (const [fila, grupos3d] of Object.entries(RIEGO_3D_DE_GRUPO)) {
        for (const g of grupos3d) vis[g] = !ocultos?.[fila];
    }
    return vis;
}

/** Lo que la capa 3D del trazado (trazadoCapa3d.js::setVisibles) tiene que
 *  esconder: su lindero y su malla van por separado. */
export function visiblesTrazado3D(ocultos) {
    return { linderos: !ocultos?.linderos, rejilla: !ocultos?.rejilla };
}

/** Los mecates que se siguen dibujando. Devuelve el MISMO array si no hay
 *  cultivo oculto, para no reconstruir las capas por nada. */
export function celdasVisibles(celdas, ocultos) {
    if (!Array.isArray(celdas) || !ocultos) return celdas;
    if (!Object.keys(ocultos).some((k) => k.startsWith('cultivo:'))) return celdas;
    return celdas.filter((c) => !ocultos[claveCultivo(c?.cultivoId ?? null)]);
}
