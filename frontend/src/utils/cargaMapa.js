// Qué está trayendo el mapa AHORA MISMO, en una línea, en una esquina.
//
// Pedido explícito: "anexa un toast de Sileo donde diga qué data está
// cargando, si estamos cargando chunks etc.; déjalo pequeño en una esquina
// inferior o superior, verifica dónde quedaría mejor, y pon ahí contextos del
// mapa como trayendo data de mecates, trayendo chunks o etc.; hazlo lo menos
// invasivo posible".
//
// ── NO es un aviso: es una leyenda ──────────────────────────────────────
//
// Empezó siendo un toast de Sileo y estuvo mal por tres motivos, los tres
// reportados de una vez ("no toma en cuenta el espacio de la sidebar en
// escritorio, cuando estoy en detalles sigue saliendo, y su blur es muy
// pesado; lo óptimo es que lo trates como un elemento tipo leyenda que se
// adapta siempre al mapa"):
//
//   1. Los avisos van en un PORTAL a `body`, fuera del árbol de la app, así
//      que se colocaban contra la VENTANA: en escritorio se montaban encima
//      del raíl de 72 px, y sobre el modal de detalle de una parcela —donde
//      esto no pinta nada— salían igual.
//   2. Sileo dibuja su píldora con un filtro SVG *gooey* (`feGaussianBlur` +
//      `feColorMatrix` con el alfa multiplicado por 20 + `feComposite`). Un
//      aviso dura dos segundos y no se nota; un ESTADO de carga dura lo que
//      dure la carga, y ese filtro se rasteriza en cada cuadro ENCIMA del
//      mapa. Eso es "siento el mapa un poco lento".
//   3. Un aviso se atiende; esto solo se lee.
//
// Así que este módulo solo lleva la CUENTA de lo que hay en curso, y quien
// lo pinta es `components/EstadoCargaMapa.jsx`: un div dentro del contenedor
// del mapa, hermano de las leyendas (LeyendaVegetacion.css), que por estar
// ahí se adapta solo al mapa —raíl incluido— y no existe fuera de él.
//
// Dónde: abajo a la IZQUIERDA. Las otras tres esquinas están ocupadas:
//
//   · arriba          → la cabecera de la app (AppHeader) y el buscador.
//   · derecha         → todos los controles de MapLibre (zoom, brújula,
//                       ubicación, capas, vegetación) — `esquinaDeCapas()`.
//   · abajo-derecha   → las leyendas (`.leyendas-mapa` en MapPage).
//
// ── Menos invasivo: tres reglas ─────────────────────────────────────────
//
//  1. NO aparece si el trabajo termina rápido (`RETARDO_MS`): lo que se
//     resuelve en medio segundo no merece una etiqueta parpadeando. La
//     mayoría de las teselas entran aquí y no se ven nunca.
//  2. UNA sola línea para todo. Con varios trabajos a la vez se enseña el
//     más importante (el de menor `prioridad`) y se cuentan los demás, en
//     vez de apilar avisos.
//  3. Sin botón, sin tachita y sin caducidad: no es un aviso que se
//     atienda, es un estado. Se va solo cuando deja de haber trabajo.
//  4. Sin filtros ni desenfoques: una superficie sólida y texto, como las
//     leyendas (§1.8 del sistema de diseño — la app no usa liquid glass).
//
// ── Cómo se engancha algo nuevo ─────────────────────────────────────────
//
//     import { marcarCarga } from '../utils/cargaMapa';
//     const fin = marcarCarga('mecate-dimensionado', 'Trayendo el mecate…');
//     try { await loQueSea(); } finally { fin(); }
//
// La clave identifica el trabajo: volver a marcar la MISMA clave no apila,
// actualiza el texto. `fin()` es idempotente y seguro de llamar dos veces.

/** Cuánto tiene que tardar un trabajo para que valga la pena enseñarlo. */
export const RETARDO_MS = 600;
/** Un trabajo que lleva tanto sin terminar se da por terminado: es información
 *  de fondo, y si el mapa se ocultó o se soltó una fuente mientras cargaba (un
 *  modal encima, otra pantalla), nadie le avisa de que acabó y se quedaba
 *  «Trayendo…» para siempre (reportado). */
export const TOPE_MS = 20000;
/** Y cuánto se queda como mínimo, para que no sea un parpadeo ilegible. */
export const MINIMO_VISIBLE_MS = 700;

// clave → { texto, prioridad, desde }
const trabajos = new Map();
const oyentes = new Set();
let relojAlta = null;
let visibleDesde = 0;
let relojBaja = null;
/** Lo que el pintor debe enseñar AHORA, ya pasados los dos retardos. */
let enPantalla = null;

/** El trabajo que manda: el de menor `prioridad`, y a igualdad, el más viejo. */
export function cargaActual() {
    let mejor = null;
    for (const t of trabajos.values()) {
        if (!mejor || t.prioridad < mejor.prioridad
            || (t.prioridad === mejor.prioridad && t.desde < mejor.desde)) mejor = t;
    }
    if (!mejor) return null;
    return { texto: mejor.texto, cuantos: trabajos.size };
}

/** Lo que hay que PINTAR: `null`, o `{texto, cuantos}` ya con sus retardos
 *  aplicados. Es lo que consume `components/EstadoCargaMapa.jsx`. */
export const cargaVisible = () => enPantalla;

/**
 * Se dispara con `{ texto, cuantos }` o `null` cada vez que cambia lo que hay
 * que pintar. `cb` se llama de entrada con el valor actual, mismo patrón que
 * `onCambioEstiloDosel` o `onCambioMapaAbierto`.
 */
export function onCargaMapa(cb) {
    oyentes.add(cb);
    cb(enPantalla);
    return () => oyentes.delete(cb);
}

/**
 * Marca que empezó un trabajo de carga. Devuelve la función que lo termina.
 *
 * @param {string} clave      identifica el trabajo (no se apila consigo mismo)
 * @param {string} texto      lo que se lee: "Trayendo los mecates…"
 * @param {number} prioridad  menor manda cuando hay varios a la vez
 */
export function marcarCarga(clave, texto, prioridad = 5) {
    clearTimeout(trabajos.get(clave)?.tope);
    const t = { texto, prioridad, desde: performance.now(), tope: 0 };
    trabajos.set(clave, t);
    programar();
    let terminado = false;
    const fin = () => {
        if (terminado) return;
        terminado = true;
        // Como siempre, terminar una clave la termina (la misma clave no se apila):
        // también se suelta el tope del trabajo vigente, no el de uno ya reemplazado.
        clearTimeout(t.tope);
        clearTimeout(trabajos.get(clave)?.tope);
        trabajos.delete(clave);
        programar();
    };
    t.tope = setTimeout(fin, TOPE_MS);
    return fin;
}

/** Sin trabajos: todo lo que hubiera en curso se da por terminado. */
export function limpiarCargaMapa() {
    trabajos.forEach((t) => clearTimeout(t.tope));
    trabajos.clear();
    programar();
}

function pintar(v) {
    // Se compara el TEXTO, no el objeto: `cargaActual()` devuelve uno nuevo
    // cada vez y avisar por eso repintaría sin que nada hubiera cambiado.
    const antes = enPantalla;
    if (antes === v) return;
    if (antes && v && antes.texto === v.texto && antes.cuantos === v.cuantos) return;
    if (!antes && v) visibleDesde = performance.now();
    enPantalla = v;
    oyentes.forEach((cb) => cb(enPantalla));
}

function programar() {
    const estado = cargaActual();
    if (estado) {
        clearTimeout(relojBaja);
        relojBaja = null;
        if (enPantalla !== null) { pintar(estado); return; }
        // Todavía no se enseña: se espera a ver si esto tarda de verdad.
        if (relojAlta == null) relojAlta = setTimeout(() => { relojAlta = null; pintar(cargaActual()); }, RETARDO_MS);
        return;
    }
    // Ya no hay trabajo.
    clearTimeout(relojAlta);
    relojAlta = null;
    if (enPantalla === null) return;
    // Y si acaba de aparecer, se queda lo justo para poder leerse.
    const falta = Math.max(0, MINIMO_VISIBLE_MS - (performance.now() - visibleDesde));
    clearTimeout(relojBaja);
    relojBaja = setTimeout(() => { relojBaja = null; pintar(null); }, falta);
}

/** Solo para las pruebas: deja el módulo como recién cargado. */
export function _reiniciarCargaMapa() {
    clearTimeout(relojAlta); clearTimeout(relojBaja);
    relojAlta = null; relojBaja = null; enPantalla = null;
    trabajos.forEach((t) => clearTimeout(t.tope));
    trabajos.clear(); oyentes.clear();
}

// ── Nombres que sí dicen algo ───────────────────────────────────────────
//
// El id de la fuente es de MapLibre ('ciudad3d-poi-fuente'); lo que se lee
// en la esquina tiene que ser lo que el usuario entiende. Los que no están
// aquí caen al genérico: se sigue avisando de que hay trabajo, sin inventar
// un nombre. Hermano de `NOMBRES_CAPA` en utils/avisoCapaCaida.js, pero por
// id de FUENTE y no por archivo .pmtiles — son dos llaves distintas del
// mismo mapa y juntarlas obligaría a una tabla de equivalencias.
const NOMBRE_FUENTE = {
    celdas: 'Trayendo los mecates…',
    'rejilla-mecates': 'Trazando la rejilla…',
    'celda-foco': 'Trayendo los mecates…',
    dibujo: 'Trazando la parcela…',
    'riego-trazado': 'Trayendo el riego…',
    'riego-equipo-src': 'Trayendo el equipo…',
    topo: 'Trayendo el mapa…',
    etiquetas: 'Trayendo los rótulos…',
    dosel: 'Trayendo la vegetación…',
    usosuelo: 'Trayendo el uso de suelo…',
    'raster-capa-color': 'Trayendo la capa de datos…',
    municipios: 'Trayendo los límites…',
    'denue-poi': 'Trayendo los negocios…',
    'ciudad3d-calles': 'Trayendo las calles…',
    'ciudad3d-puentes3d-fuente': 'Trayendo los puentes…',
    'ciudad3d-agua': 'Trayendo el agua…',
    'ciudad3d-humedal': 'Trayendo los humedales…',
    'ciudad3d-oceano': 'Trayendo el mar…',
    'ciudad3d-rotulos-fuente': 'Trayendo los rótulos…',
    'ciudad3d-poi-fuente': 'Trayendo los puntos de interés…',
    'ciudad3d-historicos-fuente': 'Trayendo las zonas arqueológicas…',
    'ciudad3d-infraestructura-fuente': 'Trayendo la infraestructura…',
    'ciudad3d-edificios-overture': 'Trayendo los edificios…',
};
/** Lo que se lee para una fuente de MapLibre. Pura: la prueba la llama. */
export const textoDeFuente = (id) => NOMBRE_FUENTE[id] ?? 'Trayendo datos del mapa…';

// Prioridades: lo que el usuario PIDIÓ manda sobre el relleno del mapa.
// Menor = se enseña antes cuando hay varias cosas a la vez.
export const PRIORIDAD = {
    /** Lo que se está calculando o dimensionando ahora mismo. */
    trabajo: 1,
    /** Mecates, riego, trazo: el dato de ESTA parcela. */
    parcela: 2,
    /** Árboles y su relieve: es lo que más tarda y lo que más se nota. */
    vegetacion: 3,
    /** Calles, agua, rótulos, edificios: el relleno del mapa. */
    base: 6,
};

/**
 * Engancha el estado de carga a un mapa de MapLibre. Devuelve cómo soltarlo.
 *
 * Una sola suscripción para TODAS las fuentes: `dataloading` marca y
 * `sourcedata` con `isSourceLoaded` desmarca, con `idle` de red de seguridad
 * (una fuente que se quita del estilo a media carga no vuelve a emitir nada,
 * y sin esto su marca se quedaría puesta para siempre).
 */
export function seguirCargaDelMapa(map) {
    const finales = new Map();
    const empezar = (e) => {
        if (e?.dataType !== 'source' || !e.sourceId) return;
        if (finales.has(e.sourceId)) return;
        const id = e.sourceId;
        finales.set(id, marcarCarga(`fuente:${id}`, textoDeFuente(id),
            id in NOMBRE_FUENTE && !id.startsWith('ciudad3d') && id !== 'topo'
                ? PRIORIDAD.parcela : PRIORIDAD.base));
    };
    const acabar = (e) => {
        if (e?.dataType !== 'source' || !e.sourceId) return;
        // `isSourceLoaded` es "ya no le falta nada para lo que se ve ahora".
        if (e.isSourceLoaded === false) return;
        finales.get(e.sourceId)?.();
        finales.delete(e.sourceId);
    };
    const todo = () => { finales.forEach((fin) => fin()); finales.clear(); };
    map.on('dataloading', empezar);
    map.on('sourcedata', acabar);
    map.on('idle', todo);
    return () => {
        map.off('dataloading', empezar);
        map.off('sourcedata', acabar);
        map.off('idle', todo);
        todo();
    };
}
