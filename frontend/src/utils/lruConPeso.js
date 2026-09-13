// LRU sobre un `Map` con tope de PESO (p. ej. árboles) además de entradas.
//
// Puro, para poder probarlo en Node tal cual (__pruebas__/memoria_cache.check.mjs).
// Ver el porqué en utils/arbolesDatos.js, junto a `pesoUltimo`: las cachés de
// chunks se acotaban en entradas, y con chunks de miles de árboles eso eran
// cientos de MB retenidos.
//
// El orden LRU lo da el propio `Map` (orden de inserción): quien acierta debe
// promover con `delete` + `set` de la MISMA clave, que no altera el peso.

export function crearPeso(tope) {
    return { total: 0, porClave: new Map(), tope };
}

export function quitarConPeso(mapa, peso, clave) {
    if (!mapa.has(clave)) return;
    peso.total -= peso.porClave.get(clave) ?? 0;
    peso.porClave.delete(clave);
    mapa.delete(clave);
}

/** Expulsa las menos usadas hasta cumplir el tope de peso y el de entradas.
 *  Nunca vacía del todo: la última entrada se queda aunque ella sola pase del
 *  tope (un chunk enorme en un aparato pequeño tiene que poder dibujarse). */
export function recortarPorPeso(mapa, peso, topeEntradas = Infinity) {
    while (mapa.size > 1 && (peso.total > peso.tope || mapa.size > topeEntradas)) {
        quitarConPeso(mapa, peso, mapa.keys().next().value);
    }
}

/** Inserta (o reemplaza) con su peso y recorta. */
export function ponerConPeso(mapa, peso, clave, valor, pesoValor, topeEntradas) {
    quitarConPeso(mapa, peso, clave);
    mapa.set(clave, valor);
    peso.porClave.set(clave, pesoValor);
    peso.total += pesoValor;
    recortarPorPeso(mapa, peso, topeEntradas);
}

/** Actualiza el peso de una entrada existente (p. ej. al resolver su promesa). */
export function fijarPeso(mapa, peso, clave, pesoValor, topeEntradas) {
    if (!mapa.has(clave)) return;
    peso.total += pesoValor - (peso.porClave.get(clave) ?? 0);
    peso.porClave.set(clave, pesoValor);
    recortarPorPeso(mapa, peso, topeEntradas);
}
