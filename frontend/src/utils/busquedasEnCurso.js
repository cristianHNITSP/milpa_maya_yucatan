/**
 * Las búsquedas del bot que están corriendo AHORA, fuera de React.
 *
 * ── El defecto que arregla ──────────────────────────────────────────────
 *
 * El estado de "estoy buscando" vivía dentro de `useBusquedaTiendas`, o
 * sea en `useState`/`useRef` de la pantalla que pulsó el botón. Al cambiar
 * de sección ese componente se desmonta y con él se va todo:
 *
 *   · las suscripciones al bus (`return () => soltar()`), así que los
 *     avisos de progreso que llegan después caen al vacío;
 *   · el mapa de búsquedas vivas, así que al volver el hook arranca
 *     limpio y los avisos que SÍ llegan se descartan por su propia
 *     guarda (`if (!vivas.current.has(ev.clave)) return`);
 *   · y el candado del servidor sigue tomado 10 minutos, así que el
 *     botón contesta 409 sin que nada en pantalla explique por qué.
 *
 * Resultado reportado: "veo que si cambio de sección el worker de Celery
 * muere buscando o es frontend quien falla" y "ahora veo que se quedó
 * bucleado". El worker no muere —sigue trabajando y sigue publicando— es
 * la pantalla la que deja de escuchar.
 *
 * Aquí el estado vive en el MÓDULO y la suscripción al bus se hace UNA vez,
 * al importarlo. La búsqueda sigue viéndose igual desde cualquier pantalla,
 * y el panel de avisos (la campana) puede enseñarla aunque nadie esté en
 * Catálogo — que es lo pedido: "si me salgo de la sección debe mandarlo a
 * notificación para que siga mandando elementos y notificando su estado,
 * luego al terminar debe dejar redirigir a la correspondiente sección".
 *
 * Mismo patrón que `utils/parcelasGuardadas.js`: `obtener*` + `onCambio*`.
 */
import { suscribir } from './hubSocket';
import { avisoOk, avisoError, accionIrA } from './avisos';

/** Cuánto se guarda una búsqueda YA TERMINADA para poder enseñar su
 *  resultado en el panel. Pasado ese rato desaparece sola: es un aviso de
 *  algo que pasó, no un historial. */
const VIDA_TERMINADA_MS = 30 * 60 * 1000;

/**
 * `{clave: {clave, titulo, destino, arrancadaEn, progreso, paso,
 *           terminadaEn, diagnostico, error, nuevos}}`
 *
 * `clave` es la MISMA que publica el servidor (`categoria:bomba`,
 * `bomba:123`, `candidato:45`): es lo que empareja cada aviso con su fila.
 */
let busquedas = {};
const oyentes = new Set();

// ── Vigía: una búsqueda que deja de dar señales se da por perdida ───────
//
// El plantón vivía en `useBusquedaTiendas` (6 min desde el ARRANQUE) y se
// iba con la pantalla: al cambiar de sección, `clearTimeout` en el
// desmontaje y nadie más vigilaba. Se vio en vivo: el worker se reinició
// con un trozo a medias (logs: `[celery_dev] cambió el código:
// reiniciando`, sin `succeeded` ni aviso final después) y la barra se
// quedó en 90 % hasta recargar la app a mano.
//
// Aquí vive en el módulo, como el resto del estado, y cuenta desde la
// ÚLTIMA SEÑAL, no desde el arranque: una consulta de categoría tarda
// hasta 2-3 min y publica progreso cada pocos segundos mientras trabaja
// (medido en los logs del hub: un `PANEL_CAMBIO` cada 3-4 s). Cinco
// minutos sin nada es más que el tope duro de una consulta (180 s) más su
// espera en cola, y coincide con lo que tarda el servidor en soltar solo
// el candado de una búsqueda muerta (`_CANDADO_BUSQUEDA_S`, 7 min): cuando
// esto dispara, reintentar ya no contesta "ya se está buscando".
const SIN_SENALES_MS = 5 * 60 * 1000;
const vigias = new Map();

function vigilar(clave) {
    clearTimeout(vigias.get(clave));
    vigias.set(clave, setTimeout(() => {
        vigias.delete(clave);
        const b = busquedas[clave];
        if (!b || b.terminadaEn) return;
        darPorPerdida(clave, 'La búsqueda dejó de dar señales durante cinco '
            + 'minutos. Lo que alcanzó a encontrar ya está en Candidatos; '
            + 'puedes volver a lanzarla.');
    }, SIN_SENALES_MS));
}

function dejarDeVigilar(clave) {
    clearTimeout(vigias.get(clave));
    vigias.delete(clave);
}

const avisar = () => { oyentes.forEach((cb) => cb(busquedas)); };

/**
 * Un nombre presentable a partir de la clave del servidor, para cuando el
 * aviso llega sin que nadie haya pulsado el botón EN ESTA PESTAÑA.
 *
 * Pasa de verdad y no es un caso raro: basta recargar la página con una
 * búsqueda corriendo, o haberla lanzado en el teléfono y abrir el
 * navegador. El primer intento descartaba esos avisos ("no es nuestra") y
 * el resultado era justo lo que se quería evitar — trabajo en curso
 * invisible.
 */
const nombreDeClave = (clave, payload = {}) => {
    const [tipo, resto] = String(clave).split(':');
    if (tipo === 'categoria') {
        const cat = payload.tipo_producto || resto || '';
        return `Buscando ${cat.replace(/_/g, ' ')}`.trim();
    }
    if (tipo === 'candidato') return `Tiendas del candidato #${resto}`;
    return `Tiendas de ${tipo} #${resto}`;
};

const escribir = (clave, campos, payload = {}) => {
    const antes = busquedas[clave];
    // Sin entrada previa se CREA, en vez de descartar el aviso: ver
    // `nombreDeClave`. El destino por omisión es Candidatos, que es donde
    // van los resultados de las tres búsquedas que existen hoy; el
    // servidor manda el suyo en el aviso final y ese gana.
    const base = antes || {
        clave,
        titulo: nombreDeClave(clave, payload),
        destino: 'candidatos',
        arrancadaEn: Date.now(),
        progreso: 0,
        paso: null,
        terminadaEn: null,
        diagnostico: null,
        error: null,
        nuevos: null,
    };
    busquedas = { ...busquedas, [clave]: { ...base, ...campos } };
    avisar();
};

export const obtenerBusquedas = () => busquedas;

/** Las que siguen trabajando. */
export const busquedasVivas = () => Object.values(busquedas)
    .filter((b) => !b.terminadaEn);

/** Las que terminaron y todavía tienen algo que contar. */
export const busquedasTerminadas = () => Object.values(busquedas)
    .filter((b) => b.terminadaEn)
    .sort((a, b) => b.terminadaEn - a.terminadaEn);

export function onCambioBusquedas(cb) {
    oyentes.add(cb);
    cb(busquedas);
    return () => oyentes.delete(cb);
}

/**
 * Registra una búsqueda que se acaba de pedir.
 *
 * `titulo` es cómo se le llama en pantalla ("Bombas", "ALTAMIRA KOR2") y
 * `destino` a qué sección lleva su resultado — los dos los sabe quien
 * pulsa el botón, no el servidor.
 */
export function anotarBusqueda(clave, { titulo, destino } = {}) {
    busquedas = {
        ...busquedas,
        [clave]: {
            clave,
            titulo: titulo || clave,
            destino: destino || null,
            arrancadaEn: Date.now(),
            progreso: 0,
            paso: 'Encolando la búsqueda',
            terminadaEn: null,
            diagnostico: null,
            error: null,
            nuevos: null,
        },
    };
    vigilar(clave);
    avisar();
}

/** Quitar una del panel (la cierra el usuario, o al navegar a su destino). */
export function olvidarBusqueda(clave) {
    dejarDeVigilar(clave);
    if (!busquedas[clave]) return;
    const resto = { ...busquedas };
    delete resto[clave];
    busquedas = resto;
    avisar();
}

/**
 * Marca una como terminada SIN aviso del servidor: el vigía de arriba, o
 * la petición que no llegó a encolarla. No se borra: "no contestó" es
 * información.
 *
 * `anunciar: false` cuando quien llama ya va a enseñar el error él mismo
 * (la pantalla, en el `catch` de su petición, con su propio texto de
 * respaldo): dos avisos rojos para un solo fallo es peor que uno.
 */
export function darPorPerdida(clave, error, { anunciar = true } = {}) {
    dejarDeVigilar(clave);
    escribir(clave, { terminadaEn: Date.now(), error, progreso: null });
    if (anunciar) anunciarFinal(busquedas[clave]);
}

// ── "Llévame a donde quedó su resultado" ────────────────────────────────
//
// El panel de avisos vive en la cabecera, sobre cualquier pantalla, así
// que para llevar a Candidatos hace falta navegar a /admin Y abrir esa
// pestaña. La ruta no la lleva (es un segmento dentro de la página), así
// que se deja pedida y `AdminResumenPage` la consume al entrar — mismo
// mecanismo de bandera de un solo uso que `pedirAbrirDetalle` y compañía
// en utils/parcelasGuardadas.js.
let seccionPedida = null;
const oyentesSeccion = new Set();
// El filtro que acompaña a la sección pedida; ver `consumirFiltroCandidatos`.
let filtroPedido = null;

/**
 * `'candidatos'`, `'catalogo'`… el `value` de un segmento de /admin.
 *
 * `filtro` (opcional) es lo que la pestaña debe dejar puesto al abrirse:
 * `{ tipoProducto, desde }` para que Candidatos enseñe LOS DE ESA
 * BÚSQUEDA y no la cola entera. Reportado: "al presionar ver candidatos
 * no hay una sección que me los filtre mejor".
 */
export const pedirSeccionAdmin = (valor, filtro = null) => {
    seccionPedida = valor || null;
    filtroPedido = filtro;
    // Y se avisa: si /admin YA está a la vista, no va a haber ningún
    // "entrar" que consuma la bandera —`router.push` a la misma ruta no
    // remonta ni dispara `useIonViewWillEnter`— y el botón del aviso no
    // haría nada. Con esto la página, si está visible, cambia de pestaña
    // en el acto. Ver `onSeccionAdmin`.
    oyentesSeccion.forEach((cb) => cb(seccionPedida, filtroPedido));
};

export function consumirSeccionAdmin() {
    const pedida = seccionPedida;
    seccionPedida = null;
    return pedida;
}

/** Para la página que YA está montada y visible (ver `pedirSeccionAdmin`). */
export function onSeccionAdmin(cb) {
    oyentesSeccion.add(cb);
    return () => oyentesSeccion.delete(cb);
}

// ── El filtro que la pestaña Candidatos aplica al abrirse ───────────────
//
// Aparte de la sección porque la consume OTRO componente (CandidatosPanel,
// que se monta al mostrarse la pestaña) y en otro momento: la sección se
// consume al entrar a /admin, el filtro al montarse el panel — o en el
// acto, si el panel ya está montado (mismo motivo que `onSeccionAdmin`).
export function consumirFiltroCandidatos() {
    const f = filtroPedido;
    filtroPedido = null;
    return f;
}

/** `{ tipoProducto, desde }` de una búsqueda, o `null` si no acota nada. */
export function filtroDe(b) {
    if (!b) return null;
    const [tipo, resto] = String(b.clave).split(':');
    // Solo la búsqueda por CATEGORÍA crea candidatos nuevos que se puedan
    // acotar. Las otras dos ("más tiendas" de un producto o candidato)
    // añaden enlaces a filas que ya existen: ahí no hay "nuevos" que
    // filtrar, y la fila ya se ve en su sitio.
    if (tipo !== 'categoria') return null;
    // Con margen de dos minutos si no vino la hora del servidor: el reloj
    // del teléfono puede ir adelantado y dejaría fuera lo primero que se
    // guardó. Con `iniciada_en` no hace falta, es la hora de la base.
    const desde = b.desde || new Date(b.arrancadaEn - 2 * 60 * 1000).toISOString();
    return { tipoProducto: resto, desde };
}

// ── El aviso final, desde AQUÍ y a la SECCIÓN ───────────────────────────
//
// Lo daba cada pantalla al resolverse su `await buscar(...)`. Dos fallos:
// si el usuario se había ido de la sección, la promesa se soltaba al
// desmontar y el aviso no salía nunca; y cuando sí salía, su botón llevaba
// al panel de avisos, no al resultado. Reportado tal cual: "el toast sigue
// mandando al panel de avisos en vez de la ruta".
//
// Se anuncia una vez, desde el módulo (que sigue vivo con todas las
// pantallas desmontadas), con el botón que lleva DIRECTO a la sección. El
// panel sigue teniendo su propia entrada con el mismo botón, como
// historial.
const RUTA_DE_DESTINO = { candidatos: '/admin', catalogo: '/admin' };

function fraseFinal(b) {
    const que = String(b.clave).startsWith('candidato:') ? ['tienda', 'tiendas'] : ['candidato', 'candidatos'];
    const n = typeof b.nuevos === 'number' ? b.nuevos : null;
    // "Consulta 5 de 10 — toca Buscar para seguir": cada clic hace una
    // consulta y para. Sin esto el usuario no sabía que había más por
    // pedir, ni que la búsqueda había terminado de verdad.
    const cola = typeof b.quedan !== 'number' ? ''
        : b.quedan > 0
            ? ` Consulta ${b.consulta} de ${b.consultas}; toca Buscar para seguir.`
            : ` Se hicieron las ${b.consultas} consultas.`;
    if (n === null) return `Terminó: ${b.titulo}.${cola}`;
    if (n === 0) return `Terminó ${b.titulo}: nada nuevo que revisar.${cola}`;
    return `${b.titulo}: ${n} ${n === 1 ? que[0] : que[1]} ${n === 1 ? 'nuevo' : 'nuevos'} por revisar.${cola}`;
}

// ── "Alguien tocó la cola de Candidatos" ────────────────────────────────
//
// El badge de la pestaña y la lista de Candidatos solo se releían al
// entrar/salir de la pestaña o al aprobar/descartar desde ahí: lo que el
// bot iba GUARDANDO mientras buscaba no se veía hasta refrescar a mano.
// Reportado tal cual: "se buscaron candidatos pero en el badge no se
// actualiza, debo refrescar yo manual o abrir la pestaña".
//
// Dos señales, por si una no llega: `PANEL_CAMBIO` lo publica el ORM al
// confirmar una fila de `producto_candidato` (con antirrebote de 3 s en
// el servidor, así que un lote de guardados puede juntarse en uno), y
// `BUSQUEDA_TIENDAS_LISTA` es el final de cada búsqueda, que llega
// siempre. Un `PANEL_CAMBIO` sin `tablas` es de una versión vieja del
// servidor: se atiende igual, que releer de más no duele.
export function onCandidatosCambiados(cb) {
    const a = suscribir('PANEL_CAMBIO', (ev) => {
        if (!Array.isArray(ev?.tablas) || ev.tablas.includes('producto_candidato')) cb();
    });
    const b = suscribir('BUSQUEDA_TIENDAS_LISTA', () => cb());
    return () => { a?.(); b?.(); };
}

function anunciarFinal(b) {
    if (!b) return;
    const destino = b.destino || 'candidatos';
    const accion = accionIrA(
        `Ver en ${destino === 'catalogo' ? 'Catálogo' : 'Candidatos'}`,
        RUTA_DE_DESTINO[destino] || '/admin',
        () => { pedirSeccionAdmin(destino, filtroDe(b)); olvidarBusqueda(b.clave); },
    );
    if (b.error) {
        avisoError(b.error, 'La búsqueda no terminó bien.', accion);
    } else {
        avisoOk(fraseFinal(b), accion);
    }
}

// ── El bus, una sola vez ────────────────────────────────────────────────
//
// A nivel de módulo y no dentro de un hook: es lo único que garantiza que
// los avisos se sigan recogiendo con TODAS las pantallas desmontadas.
suscribir('BUSQUEDA_TIENDAS_PROGRESO', (ev) => {
    if (!ev?.clave) return;
    // `progreso: -1` es "solo texto, no muevas la barra" — lo manda
    // `Bitacora.hallado` al guardar un producto, que no sabe por dónde va
    // la consulta en curso (ver backend/app/scraping/busqueda_abierta.py).
    const campos = { paso: ev.paso };
    if (typeof ev.progreso === 'number' && ev.progreso >= 0) {
        campos.progreso = ev.progreso;
    }
    // Y el recuento vivo, si el paso lo trae: "Guardado 7: …".
    const m = /^Guardado (\d+):/.exec(ev.paso || '');
    if (m) campos.nuevos = Number(m[1]);
    escribir(ev.clave, campos, ev);
    // Cada señal reinicia la cuenta del vigía: mientras el worker hable,
    // no hay plantón.
    if (!busquedas[ev.clave]?.terminadaEn) vigilar(ev.clave);
});

suscribir('BUSQUEDA_TIENDAS_LISTA', (ev) => {
    if (!ev?.clave) return;
    dejarDeVigilar(ev.clave);
    // Lo encontrado, con el nombre que cada búsqueda le da en su aviso
    // final: `nuevos` (categoría), `candidatos_nuevos` (producto) o
    // `fuentes_agregadas` (candidato). Ver `_terminar_busqueda` y sus
    // llamadores en backend/app/tasks.py.
    const encontrados = [ev.nuevos, ev.candidatos_nuevos, ev.fuentes_agregadas]
        .find((v) => typeof v === 'number');
    escribir(ev.clave, {
        terminadaEn: Date.now(),
        progreso: null,
        paso: null,
        error: ev.error || null,
        diagnostico: ev.diagnostico ?? null,
        // Desde cuándo son "sus" candidatos: la hora del SERVIDOR en que
        // arrancó la cadena (`iniciada_en`, ver `buscar_categoria_paso`),
        // que es la misma con la que se sella `encontrado_en`. Sin ella
        // (otras búsquedas, o una versión vieja del worker) se queda la
        // hora local de cuando se pidió, ver `filtroDe`.
        ...(ev.iniciada_en ? { desde: ev.iniciada_en } : {}),
        // El servidor dice a qué sección lleva su resultado; si no, se
        // conserva el que anotó quien pulsó el botón.
        ...(ev.destino ? { destino: ev.destino } : {}),
        nuevos: typeof encontrados === 'number' ? encontrados : undefined,
        // Cuál fue y cuántas quedan (búsqueda por categoría: una consulta
        // por clic, ver `buscar_categoria_paso` en app/tasks.py). Es lo
        // que convierte "Buscar" en "Seguir buscando (5 de 10)".
        ...(typeof ev.quedan === 'number'
            ? { consulta: ev.consulta, consultas: ev.consultas, quedan: ev.quedan } : {}),
    }, ev);
    anunciarFinal(busquedas[ev.clave]);
    // Se limpia sola al rato. `setTimeout` y no un barrido periódico: hay
    // como mucho un puñado de búsquedas a la vez.
    setTimeout(() => olvidarBusqueda(ev.clave), VIDA_TERMINADA_MS);
});

