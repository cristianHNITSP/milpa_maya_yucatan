// Parcelas que el usuario traza en el mapa. Mismo patrón pub-sub que
// utils/doselEstilo.js y utils/calidadVisual.js: `obtenerX` / `onCambioX`, con
// `cb` llamado de entrada con el valor actual.
//
// ── Por qué localStorage y no el backend ────────────────────────────────────
//
// ESTE MÓDULO NO HABLA CON EL BACKEND. No hay fetch, no hay axios, no hay
// ninguna petición: guardar es una llamada a `localStorage.setItem` y nada
// más. Nada de lo que el usuario traza sale del navegador.
//
// La app todavía no tiene API conectada (ver CLAUDE.md: los datos viven en
// pages/data/*.data.js como mock). Esto guarda en el navegador para que lo
// trazado sobreviva a un recargar.
//
// La forma de cada objeto imita deliberadamente la de `parcelas` en
// pages/data/mecates.data.js —mismos nombres de campo— para que el día que se
// conecte el backend baste con cambiar la fuente, sin tocar la UI que las
// pinta. Eso es una previsión de diseño, no algo que ocurra hoy.
//
// Lo que NO hace, y conviene tener claro antes de confiarle nada: no sincroniza
// entre dispositivos, no sobrevive a borrar los datos del navegador y no lo ve
// nadie más. Es un borrador local, no un registro.

const STORAGE_KEY = 'parcelas-trazadas';

const leer = () => {
    try {
        const crudo = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return Array.isArray(crudo) ? crudo : [];
    } catch {
        // JSON corrupto (edición a mano, escritura a medias): se empieza de
        // cero en vez de romper la pantalla entera de Mis Parcelas.
        return [];
    }
};

let parcelas = leer();
const oyentes = new Set();

const avisar = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(parcelas));
    oyentes.forEach((cb) => cb(parcelas));
};

export const obtenerParcelasTrazadas = () => parcelas;

export function onCambioParcelasTrazadas(cb) {
    oyentes.add(cb);
    cb(parcelas);
    return () => oyentes.delete(cb);
}

/**
 * Identificador corto y único.
 *
 * Corto porque MecateCard lo pinta en una insignia como `#${id.split('-')[1]}`:
 * con la marca de tiempo entera salía "#MSW5VLQQ" junto a "#001" y se leía como
 * otra clase de dato. Se usan los últimos 4 dígitos en base 36.
 *
 * Truncar puede colisionar (cuatro dígitos base 36 dan la vuelta cada ~17
 * días), y una colisión de id no es cosmética: rompe las keys de React y haría
 * que borrar una parcela se llevara la otra. Por eso se comprueba contra las
 * que ya hay y se alarga solo si hace falta — el caso normal se queda en cuatro
 * caracteres.
 */
function idCorto() {
    const base = Date.now().toString(36).slice(-4).toUpperCase();
    let candidato = `TRZ-${base}`;
    let sufijo = 1;
    while (parcelas.some((p) => p.id === candidato)) {
        candidato = `TRZ-${base}${sufijo.toString(36).toUpperCase()}`;
        sufijo++;
    }
    return candidato;
}

/** Guarda una parcela nueva y devuelve el objeto ya con su id. */
export function guardarParcelaTrazada(datos) {
    const parcela = {
        ...datos,
        id: idCorto(),
        trazada: true, // la distingue de las de mecates.data.js al pintarlas
        creadaEn: new Date().toISOString(),
    };
    parcelas = [parcela, ...parcelas];
    avisar();
    return parcela;
}

export function borrarParcelaTrazada(id) {
    parcelas = parcelas.filter((p) => p.id !== id);
    avisar();
}

// ── Petición de trazado desde otra pestaña ──────────────────────────────────
//
// "Nueva parcela" vive en Mis Parcelas pero el trazado ocurre en el Mapa, que
// es otra pestaña con su propio componente montado. En vez de pasar estado por
// el router (que obliga a que MapPage lea la ruta y a limpiarla después para
// que no se reactive al volver), se deja una BANDERA que MapPage consume una
// sola vez al entrar.
//
// Se consume, no se lee: si se quedara puesta, volver al Mapa por cualquier
// otro camino arrancaría el modo dibujo sin que nadie lo pidiera.
let dibujoPedido = false;

export const pedirModoDibujo = () => { dibujoPedido = true; };

export function consumirModoDibujo() {
    const pedido = dibujoPedido;
    dibujoPedido = false;
    return pedido;
}
