// Catálogo de cultivos de la milpa: color con el que se pintan sus mecates y
// coeficiente Kc para el dimensionamiento.
//
// ── Por qué el Kc vive en el backend y no lo escribe el usuario ─────────────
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
// (utils/dimensionamiento.js) y de ahí a la potencia del sistema — pero ya NO
// se cambian aquí: viven en `parcelas.cultivo` (backend/app/parcelas/models.py)
// y llegan vía utils/catalogos.js::cargarCatalogos(). Este archivo es la
// fachada sobre ese catálogo — mismas funciones de siempre, ahora leyendo del
// catálogo cargado en vez de un array fijo.

import { obtenerCatalogos, onCambioCatalogos } from './catalogos';

/** Marca de "este mecate no se siembra". No es un cultivo: no consume agua. */
export const SIN_USAR = '__sin_usar__';

// ── Dos colores, no uno ─────────────────────────────────────────────────────
//
// Empezaron siendo el mismo gris, y eso escondía dos cosas distintas:
//
//   · SIN USAR es una DECISIÓN: el agricultor dijo "aquí no siembro". Ese
//     mecate no consume agua, no lleva cinta y no entra en el presupuesto, y
//     como esa decisión cambia el dimensionamiento hay que verla de lejos.
//     Rojo intenso: no es una advertencia de error, es "aquí no va nada" —
//     el mismo lenguaje que un tachado.
//
//   · DESCONOCIDO es falta de DATOS: un cultivo que la celda referencia y el
//     catálogo no tiene (borrado, o todavía sin cargar). Ahí el gris es lo
//     honesto, porque no se sabe.
//
// Pintarlos igual hacía que un catálogo a medio cargar tiñera la parcela
// entera de "sin usar" sin dar ningún error — y ahora, con el rojo, ese
// mismo fallo se leería como que el agricultor decidió no sembrar nada.
export const COLOR_SIN_USAR = '#c62828';
export const COLOR_CULTIVO_DESCONOCIDO = '#8b8f8a';

/** Cultivos del catálogo (vacío hasta que `cargarCatalogos()` resuelve). */
export const obtenerCultivos = () => obtenerCatalogos().cultivos;

/** true mientras el catálogo no ha llegado del backend (ni éxito ni error). */
export const cultivosCargando = () => obtenerCatalogos().cargando;

/** Suscripción — se dispara con el estado actual y de nuevo cuando cambie. */
export function onCambioCultivos(cb) {
    return onCambioCatalogos(({ cultivos, cargando }) => cb(cultivos, cargando));
}

export const cultivoPorNombre = (nombre) =>
    obtenerCultivos().find((c) => c.nombre === nombre) ?? null;

// Inverso de `cultivoPorNombre` — hace falta al reabrir una parcela para
// editarla: el backend guarda `cultivo_id` por mecate, no el nombre.
export const cultivoPorId = (id) =>
    id == null ? null : obtenerCultivos().find((c) => c.id === id) ?? null;

export const colorDeCultivo = (nombre) =>
    nombre === SIN_USAR
        ? COLOR_SIN_USAR
        : (cultivoPorNombre(nombre)?.color ?? COLOR_CULTIVO_DESCONOCIDO);

// ── Un icono por cultivo, además del color ───────────────────────────────
//
// Pedido explícito: "haz que salga un icono flotante de maíz o calabaza
// según el cultivo". El color YA distingue un cultivo de otro, pero solo
// para quien recuerda cuál es cuál en ESTA parcela — con dos o tres
// cultivos de colores parecidos (o para quien no distingue bien los
// colores) el icono da una segunda pista, más directa, sin tener que leer
// la etiqueta de texto.
//
// El catálogo (`parcelas.cultivo` en el backend) no trae un icono propio
// —solo nombre, color y Kc—, así que esto es una tabla LOCAL por palabra
// clave del nombre, no un campo de la base. Cualquier cultivo que no
// encaje con ninguna clave cae al brote genérico: no hay "sin icono".
const ICONOS_CULTIVO = [
    [/ma[ií]z|milpa/i, '🌽'],
    [/calabaza/i, '🎃'],
    [/frijol/i, '🫘'],
];
const ICONO_CULTIVO_GENERICO = '🌱';

/** Un emoji que representa el cultivo, para una insignia flotante sobre sus
 *  mecates — mismo criterio de "por palabra clave" en las dos funciones
 *  de arriba, no un campo del catálogo. */
export const iconoDeCultivo = (nombre) => {
    if (nombre === SIN_USAR || !nombre) return null;
    const coincidencia = ICONOS_CULTIVO.find(([patron]) => patron.test(nombre));
    return coincidencia ? coincidencia[1] : ICONO_CULTIVO_GENERICO;
};

/** El color desde el ID, que es como la API guarda el cultivo de cada mecate.
 *
 *  El pintor trabaja con NOMBRES (es lo que el usuario toca en los chips) y la
 *  base con IDs. La vista previa lee de la base, así que necesita esta puerta;
 *  sin ella habría que traducir en cada pantalla que dibuje mecates guardados,
 *  y una traducción olvidada pinta la parcela entera del gris de "sin usar"
 *  sin dar ningún error. */
export const colorDeCultivoId = (id) =>
    id == null
        ? COLOR_SIN_USAR                       // NULL en la base = sin usar
        : (cultivoPorId(id)?.color ?? COLOR_CULTIVO_DESCONOCIDO);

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
        kc: cultivoPorNombre(nombre)?.kc ?? 1.0,
        mecates,
        // Un mecate son 400 m²; 25 mecates, una hectárea.
        areaHa: (mecates * 400) / 10000,
    }));
}

/** Cuántos mecates se dejaron marcados como no sembrados. */
export const contarSinUsar = (celdas) =>
    Object.values(celdas ?? {}).filter((n) => n === SIN_USAR).length;
