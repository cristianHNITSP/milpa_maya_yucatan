/**
 * Paginación en el SERVIDOR: qué página pedir después de quitar filas.
 *
 * Al eliminar (o restaurar, o purgar) de una lista paginada, recortar el
 * arreglo en memoria deja la hoja a medias o vacía y el paginador mintiendo
 * (`meta.total` viejo). Reportado: "elimino de 10 en 10 y la página 1 queda
 * vacía, tengo que ir a la 2 a mano". Lo correcto es VOLVER A PEDIR: la
 * misma página, para que las filas de la siguiente suban a ocupar el hueco,
 * o la anterior si la actual ya no existe (se quitó todo lo que había en la
 * última).
 *
 * Devuelve la página a la que hay que ir. Quien llama compara con la actual:
 * si cambió, la fija (y su efecto recarga); si no, recarga a mano.
 */
export function paginaTrasQuitar(meta, quitados, pagina) {
    if (!meta?.por_pagina) return pagina;
    const total = Math.max(0, (meta.total ?? 0) - Math.max(0, quitados));
    const paginas = Math.max(1, Math.ceil(total / meta.por_pagina));
    return Math.max(1, Math.min(pagina, paginas));
}

/**
 * Atajo con la decisión ya tomada: fija la página si cambia, recarga si no.
 *   recargarTrasQuitar({ meta, quitados, pagina, irAPagina, recargar })
 */
export function recargarTrasQuitar({ meta, quitados, pagina, irAPagina, recargar }) {
    const destino = paginaTrasQuitar(meta, quitados, pagina);
    if (destino !== pagina) irAPagina(destino);
    else recargar(pagina);
    return destino;
}
