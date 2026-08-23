// Catálogo de cultivos de la milpa: color con el que se pintan sus mecates y
// coeficiente Kc para el dimensionamiento.
//
// ── Por qué el Kc vive aquí y no lo escribe el usuario ──────────────────────
//
// El simulador antiguo (tools/test_calculos.html) pedía el Kc a mano, en un
// campo numérico. Eso vale para una herramienta de ingeniería, no para quien
// siembra: nadie sabe de memoria que el maíz en fase media va por 1.20. Se
// asocia al cultivo y se calcula solo.
//
// Los valores son los de la FAO-56 (Allen et al., "Crop evapotranspiration",
// tabla 12) para la FASE MEDIA de desarrollo, que es la de mayor consumo y por
// tanto la que manda al dimensionar: un sistema que aguanta el pico aguanta el
// resto del ciclo. Usar el Kc medio del ciclo daría un equipo corto justo en el
// mes crítico, que es exactamente lo que el cálculo busca evitar.
//
// Quien cambie estos números debe saber que van directos a `deficitHidrico`
// (utils/dimensionamiento.js) y de ahí a la potencia del sistema.

/** Marca de "este mecate no se siembra". No es un cultivo: no consume agua. */
export const SIN_USAR = '__sin_usar__';

export const CULTIVOS = [
    { nombre: 'Maíz', kc: 1.20, color: '#e0a32e' },
    { nombre: 'Frijol', kc: 1.15, color: '#7a9b3f' },
    { nombre: 'Calabaza', kc: 1.00, color: '#d97b3a' },
    { nombre: 'Chile habanero', kc: 1.05, color: '#c0453f' },
    { nombre: 'Hortalizas', kc: 1.05, color: '#4a9b7f' },
    { nombre: 'Frutales', kc: 0.95, color: '#8a6ea8' },
];

// Gris neutro y no un color de cultivo: un mecate sin usar es ausencia de
// siembra, no una siembra más. Con un color saturado se leería como un cultivo
// que nadie recuerda haber elegido.
export const COLOR_SIN_USAR = '#8b8f8a';

const PORNOMBRE = new Map(CULTIVOS.map((c) => [c.nombre, c]));

export const cultivoPorNombre = (nombre) => PORNOMBRE.get(nombre) ?? null;

export const colorDeCultivo = (nombre) =>
    nombre === SIN_USAR ? COLOR_SIN_USAR : (PORNOMBRE.get(nombre)?.color ?? COLOR_SIN_USAR);

/**
 * Agrupa el reparto de celdas en lo que necesita el dimensionamiento.
 *
 * Los mecates SIN USAR se quedan fuera del resultado a propósito: cuentan para
 * la superficie de la parcela pero no consumen agua, así que no deben entrar en
 * el balance hídrico. Es justo la distinción que pidió el usuario.
 *
 * @param {Record<string, string>} celdas  clave de celda → nombre de cultivo
 * @returns {Array<{cultivo: string, kc: number, mecates: number, areaHa: number}>}
 */
export function gruposDeCultivo(celdas) {
    const cuenta = new Map();
    for (const nombre of Object.values(celdas ?? {})) {
        if (nombre === SIN_USAR) continue;
        cuenta.set(nombre, (cuenta.get(nombre) ?? 0) + 1);
    }

    return [...cuenta.entries()].map(([nombre, mecates]) => ({
        cultivo: nombre,
        kc: PORNOMBRE.get(nombre)?.kc ?? 1.0,
        mecates,
        // Un mecate son 400 m²; 25 mecates, una hectárea.
        areaHa: (mecates * 400) / 10000,
    }));
}

/** Cuántos mecates se dejaron marcados como no sembrados. */
export const contarSinUsar = (celdas) =>
    Object.values(celdas ?? {}).filter((n) => n === SIN_USAR).length;
