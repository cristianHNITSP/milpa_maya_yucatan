// Modo offline: el usuario descarga un recorte .pmtiles (por municipio, o el
// estado completo) de una capa —relieve, dosel, edificios, calles...— y lo
// guarda en el sistema de archivos del dispositivo vía Capacitor Filesystem
// — el mismo plugin funciona en iOS, Android Y en el navegador (su
// implementación web ya usa IndexedDB por debajo), así que este módulo no
// necesita ramas por plataforma.
//
// Generalizado desde la versión que solo cubría relieve por municipio: el
// molde (descargar → guardar en disco → registrar en el protocolo pmtiles://)
// es el mismo para cualquier capa — lo único que cambia es la URL y la clave
// bajo la que se guarda/registra. "relieve" conserva sus rutas y claves
// PLANAS de siempre (`31050`, sin capa) porque ya está en producción; las
// capas nuevas usan claves con capa (`dosel:31050`, `dosel/31050`) para no
// colisionar con relieve ni entre ellas en el mismo municipio.
//
// Los metadatos (qué se descargó, cuándo, cuánto pesa) van aparte en su
// propio IndexedDB vía idb-keyval: son consultas frecuentes desde la UI
// (listar, saber si ya está descargado) y no vale la pena cruzar el bridge
// nativo de Capacitor solo para eso — Filesystem.readdir()/stat() también
// serviría, pero es más lento y más código para el mismo resultado.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { get, set, del, keys, createStore } from 'idb-keyval';
import {
    relieveManifestUrl, municipioManifestUrl, municipioCapaUrl,
    URL_ESTATAL_POR_CAPA,
} from './relieveConfig';
import {
    registrarPmtilesLocal, quitarPmtilesLocal, fuentePmtilesRemota, fuentePmtilesLocal,
} from './relieveProtocol';

const CARPETA = 'relieve';
const metaStore = createStore('simdes-relieve', 'municipios-descargados');
// Progreso de descargas EN CURSO (no terminadas) — store aparte del de
// metadatos: uno es "qué ya está listo para usar", este es "qué se quedó a
// medias y desde dónde se puede seguir". Se borra en cuanto la descarga
// termina bien; si sigue ahí es justo la señal de "hay algo que reanudar".
const progresoStore = createStore('simdes-relieve', 'progreso-descargas');

const rutaArchivo = (clave) => `${CARPETA}/${clave}.pmtiles`;
const rutaArchivoCapa = (capa, clave) => (capa === 'relieve' ? rutaArchivo(clave) : `${CARPETA}/${capa}/${clave}.pmtiles`);
const carpetaCapa = (capa) => (capa === 'relieve' ? CARPETA : `${CARPETA}/${capa}`);
// Clave de METADATO (idb-keyval) — bare para relieve (compatibilidad con lo
// ya descargado por usuarios reales), `capa:clave` para el resto. Los dos
// formatos conviven en el MISMO store sin colisionar: un CVEGEO real
// (relieve) nunca lleva ":", así que el filtro de `listarDescargados` de
// abajo los distingue sin ambigüedad.
const claveMeta = (capa, clave) => (capa === 'relieve' ? clave : `${capa}:${clave}`);
// Clave de REGISTRO en el protocolo pmtiles:// (relieveProtocol.js) — mismo
// criterio, bare para relieve.
const claveRegistro = (capa, clave) => (capa === 'relieve' ? clave : `${capa}/${clave}`);

// ── Conversión bytes <-> base64 ─────────────────────────────────────────────
// Filesystem.writeFile en nativo (iOS/Android) SOLO acepta base64 para datos
// binarios (Blob es "Web only" — ver definitions.d.ts). Se convierte por
// bloques: expandir un ArrayBuffer de varios MB con
// String.fromCharCode(...bytes) de un tirón revienta el límite de argumentos
// de la función en algunos motores JS.
const BLOQUE = 0x8000;
function bytesABase64(bytes) {
    let binario = '';
    for (let i = 0; i < bytes.length; i += BLOQUE) {
        binario += String.fromCharCode(...bytes.subarray(i, i + BLOQUE));
    }
    return btoa(binario);
}
function base64ABytes(base64) {
    const binario = atob(base64);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return bytes;
}

// ── Descarga y guardado POR BLOQUES, REANUDABLE ─────────────────────────────
//
// Antes se acumulaba el archivo ENTERO en memoria (un arreglo de partes) y
// LUEGO se convertía a base64 de un tirón antes de escribirlo — para un
// recorte de relieve (1-8MB) no truena, pero con capas grandes (edificios,
// 234MB estatal) esos dos pasos a la vez —bytes crudos + el string base64
// completo, que pesa ~33% más— son casi 2.3x el tamaño del archivo en RAM al
// mismo tiempo. En un móvil de campo eso es un OOM real, no hipotético.
//
// Se escribe a disco INCREMENTALMENTE (un `Filesystem.appendFile` por bloque
// que llega de la red, con SU PROPIO base64 chico, no uno gigante) — el pico
// de memoria por la escritura baja a "un bloque a la vez".
//
// Ojo, esto NO elimina el otro uso de memoria: `registrarPmtilesLocal`
// necesita los bytes YA en memoria para que MapLibre los use en esta misma
// sesión (no puede esperar a releerlos del disco). Eliminar también ESE
// consumo pediría una fuente pmtiles respaldada por disco (leer bajo demanda
// con Filesystem, no un `File` en memoria) — se deja anotado como mejora
// aparte, no se inventa aquí a medias.
//
// ── Reanudar, con `Range`, validando `ETag` ─────────────────────────────
//
// El servidor YA soporta `Range` (Werkzeug `conditional=True` por defecto en
// dev, Nginx en prod — PMTiles mismo depende de esto para funcionar,
// confirmado con `curl -H "Range: bytes=1000-"` contra el propio backend:
// 206, ETag real, Content-Range correcto). Si hay progreso guardado de un
// intento anterior (`progresoStore`, ver más abajo) se pide
// `Range: bytes=<bytesRecibidos>-` en vez de repetir todo desde cero.
//
// El `ETag` es la parte que hace esto SEGURO, no solo rápido: si el archivo
// se regeneró en el servidor entre el primer intento y la reanudación (como
// pasó hace poco con el cambio de PNG a WEBP), los bytes 1000+ del archivo
// VIEJO pegados con los bytes 1000+ del archivo NUEVO dan un `.pmtiles`
// corrupto — falla de formas raras y difíciles de diagnosticar, no con un
// error claro. Comparando el `ETag` guardado contra el de la respuesta antes
// de seguir escribiendo, un cambio de archivo se detecta y se reinicia desde
// cero en vez de corromper el archivo local.
let ultimoGuardadoProgreso = 0;
const INTERVALO_GUARDADO_PROGRESO_MS = 800; // no una escritura a IndexedDB por CADA bloque de red

async function leerProgreso(claveProgreso) {
    return (await get(claveProgreso, progresoStore)) ?? null;
}
async function borrarProgreso(claveProgreso) {
    await del(claveProgreso, progresoStore);
}

/** Si hay una descarga a medias para esta clave — para que la UI pueda
 * mostrar "pausada, X% hecho" y un botón "reanudar" sin tener que arrancarla
 * primero solo para averiguarlo. */
export async function progresoPendiente(claveProgreso) {
    const p = await leerProgreso(claveProgreso);
    if (!p) return null;
    return { bytesRecibidos: p.bytesRecibidos, total: p.total };
}

/** `progresoPendiente` para un municipio de una capa — mismo namespace de
 * clave que usa `descargarMunicipioCapa` internamente. */
export function progresoPendienteMunicipio(capa, clave) {
    return progresoPendiente(`municipio:${claveMeta(capa, clave)}`);
}

/** `progresoPendiente` para el estado completo de una capa. */
export function progresoPendienteEstado(capa) {
    return progresoPendiente(`estado:${capa}`);
}

async function guardarPorBloques(claveProgreso, ruta, url, tamanoConocido, onProgreso) {
    const previo = await leerProgreso(claveProgreso);
    let bytesYaEscritos = 0;
    let reanudando = false;
    let res;
    if (previo?.bytesRecibidos > 0) {
        res = await fetch(url, { headers: { Range: `bytes=${previo.bytesRecibidos}-` } });
        if (res.status === 206) {
            reanudando = true;
            bytesYaEscritos = previo.bytesRecibidos;
        }
        // Si el servidor no contestó 206 (ignoró el Range, o el archivo
        // encogió y el rango ya no existe), `res` ya es la respuesta
        // completa desde 0 — se sigue con ella tal cual, sin volver a pedir.
    } else {
        res = await fetch(url);
    }
    if (!res.ok) throw new Error(`Descarga falló: HTTP ${res.status}`);

    if (reanudando) {
        const etagRespuesta = res.headers.get('ETag');
        if (previo.etag && etagRespuesta && previo.etag !== etagRespuesta) {
            // El archivo cambió en el servidor desde el intento anterior —
            // lo parcial ya no corresponde al archivo nuevo. Se descarta y
            // se reinicia desde cero, EN LA MISMA llamada (para no obligar
            // a quien llama a reintentar por su cuenta).
            await Filesystem.deleteFile({ path: ruta, directory: Directory.Data }).catch(() => {});
            await borrarProgreso(claveProgreso);
            reanudando = false;
            bytesYaEscritos = 0;
            res = await fetch(url);
            if (!res.ok) throw new Error(`Descarga falló: HTTP ${res.status}`);
        }
    }

    if (!reanudando) {
        // Arranque limpio: por si quedó un archivo a medias de un intento
        // reiniciado justo arriba, o de una versión vieja sin esta lógica.
        await Filesystem.deleteFile({ path: ruta, directory: Directory.Data }).catch(() => {});
    }

    const etagActual = res.headers.get('ETag') ?? previo?.etag ?? null;
    const totalDeEstaRespuesta = Number(res.headers.get('Content-Length')) || 0;
    const total = (reanudando ? totalDeEstaRespuesta + bytesYaEscritos : totalDeEstaRespuesta) || tamanoConocido || 0;

    if (!res.body) throw new Error('La respuesta no trae cuerpo (stream) para descargar por bloques');
    const lector = res.body.getReader();
    const partesNuevas = []; // solo lo que llega EN ESTA llamada — ver el porqué al final
    let recibido = bytesYaEscritos;
    let esElPrimerBloque = !reanudando;
    for (;;) {
         
        const { done, value } = await lector.read();
        if (done) break;
        partesNuevas.push(value);
        recibido += value.length;
        const datos = bytesABase64(value);
        if (esElPrimerBloque) {
             
            await Filesystem.writeFile({ path: ruta, directory: Directory.Data, data: datos });
            esElPrimerBloque = false;
        } else {
             
            await Filesystem.appendFile({ path: ruta, directory: Directory.Data, data: datos });
        }
        if (total && onProgreso) onProgreso(recibido / total);
        const ahora = performance.now();
        if (ahora - ultimoGuardadoProgreso > INTERVALO_GUARDADO_PROGRESO_MS) {
            ultimoGuardadoProgreso = ahora;
             
            await set(claveProgreso, { bytesRecibidos: recibido, etag: etagActual, total }, progresoStore);
        }
    }
    await borrarProgreso(claveProgreso);

    if (!reanudando) {
        // Camino barato: todo lo escrito vino de ESTA llamada, ya está en
        // `partesNuevas` — no hace falta releer el disco.
        const bytes = new Uint8Array(recibido);
        let offset = 0;
        for (const parte of partesNuevas) {
            bytes.set(parte, offset);
            offset += parte.length;
        }
        return bytes;
    }
    // Reanudada: los bytes de ANTES de esta llamada no están en memoria (se
    // escribieron en un intento previo, quizás en otra carga de la página) —
    // hay que releer el archivo COMPLETO del disco para devolver el
    // resultado íntegro, que es lo que necesita `registrarPmtilesLocal`.
    // Cuesta un pase extra de base64→bytes, pero solo en el camino de
    // reanudar, que es la excepción, no la regla.
    const { data } = await Filesystem.readFile({ path: ruta, directory: Directory.Data });
    return base64ABytes(data);
}

export async function obtenerManifiesto() {
    const res = await fetch(relieveManifestUrl());
    if (!res.ok) throw new Error('No se pudo obtener el catálogo de municipios');
    return res.json();
}

/** Mismo manifiesto que `obtenerManifiesto`, pero de OTRA capa (dosel,
 * edificios, ...) — ver `generar_relieve_offline.py --capa <capa>`. */
export async function obtenerManifiestoCapa(capa) {
    const res = await fetch(municipioManifestUrl(capa));
    if (!res.ok) throw new Error(`No se pudo obtener el catálogo de municipios de "${capa}"`);
    return res.json();
}

export async function listarDescargados() {
    const claves = await keys(metaStore);
    // Filtra las claves compuestas (`capa:clave`, `estado:capa`) — este
    // listado es específicamente el de RELIEVE por municipio (lo que ya
    // consume DescargasRelieveModal), no un volcado de todo el store.
    const soloRelieve = claves.filter((k) => !String(k).includes(':'));
    const entradas = await Promise.all(soloRelieve.map((k) => get(k, metaStore)));
    return entradas.filter(Boolean);
}

export async function estaDescargado(clave) {
    return !!(await get(clave, metaStore));
}

/** Municipios descargados de OTRA capa — mismo filtro que `listarDescargados`
 * pero para el prefijo `capa:`. */
export async function listarDescargadosCapa(capa) {
    const prefijo = `${capa}:`;
    const claves = await keys(metaStore);
    const propias = claves.filter((k) => String(k).startsWith(prefijo));
    const entradas = await Promise.all(propias.map((k) => get(k, metaStore)));
    return entradas.filter(Boolean);
}

export async function estaDescargadoCapa(capa, clave) {
    return !!(await get(claveMeta(capa, clave), metaStore));
}

// onProgreso(fraccion 0..1) — opcional, para una barra de progreso en la UI.
export async function descargarMunicipioCapa(capa, { clave, nombre, size_bytes }, onProgreso) {
    const url = municipioCapaUrl(capa, clave);
    await Filesystem.mkdir({ path: carpetaCapa(capa), directory: Directory.Data, recursive: true }).catch(() => {});
    const bytes = await guardarPorBloques(
        `municipio:${claveMeta(capa, clave)}`, rutaArchivoCapa(capa, clave), url, size_bytes, onProgreso,
    );

    await set(claveMeta(capa, clave), {
        capa, clave, nombre, sizeBytes: bytes.length, descargadoEn: new Date().toISOString(),
    }, metaStore);
    registrarPmtilesLocal(claveRegistro(capa, clave), bytes);
}

/** Compatibilidad: firma de siempre para relieve — ver DescargasRelieveModal
 * y MapPage, que ya llaman esto sin saber de capas. */
export async function descargarMunicipio(municipio, onProgreso) {
    return descargarMunicipioCapa('relieve', municipio, onProgreso);
}

export async function eliminarMunicipioCapa(capa, clave) {
    await Filesystem.deleteFile({ path: rutaArchivoCapa(capa, clave), directory: Directory.Data }).catch(() => {});
    await del(claveMeta(capa, clave), metaStore);
    // Limpia TAMBIÉN el progreso de una descarga a medias, si la había —
    // sin esto, borrar algo que se había pausado dejaba un registro
    // huérfano en `progresoStore` (IndexedDB) para siempre: nadie más lo
    // iba a leer (el archivo ya no existe), pero tampoco se borraba solo.
    await borrarProgreso(`municipio:${claveMeta(capa, clave)}`);
    quitarPmtilesLocal(claveRegistro(capa, clave));
    if (capa === 'relieve') quitarMunicipioActivo(clave);
}

export async function eliminarMunicipio(clave) {
    return eliminarMunicipioCapa('relieve', clave);
}

// ── La capa COMPLETA, todo el estado ─────────────────────────────────────
//
// Pedido explícito: no solo por municipio — a veces se quiere el estado
// entero (por ejemplo, dosel o Ciudad 3D para trabajar en cualquier parte de
// Yucatán sin ir eligiendo municipio por municipio). Mismo mecanismo de
// guardado por bloques que arriba; la diferencia es que la URL es el maestro
// estatal (`URL_ESTATAL_POR_CAPA`, relieveConfig.js) en vez de un recorte.
//
// Archivos grandes de verdad (edificios ronda 234MB) — la UI que llama esto
// debe avisar el tamaño ANTES de arrancar, no como sorpresa a medio camino.
const rutaEstado = (capa) => `${CARPETA}/estado-${capa}.pmtiles`;
const claveMetaEstado = (capa) => `estado:${capa}`;
const claveRegistroEstado = (capa) => `estado/${capa}`;

// ── Disponibilidad EN MEMORIA, síncrona ─────────────────────────────────────
// `estaEstadoDescargado` es async (lee IndexedDB) — perfecto para la UI, que
// ya espera promesas, pero MapView.jsx arma el estilo del mapa (`buildStyle`)
// de forma SÍNCRONA, así que no puede `await` esto en medio de esa función.
// Este Set se llena/vacía junto con cada cambio real (descargar, eliminar,
// reactivar al montar la app) y es lo que consulta
// `estadoDisponibleLocalSync` — la única fuente de verdad síncrona sobre
// "¿tengo esta capa completa guardada AHORA MISMO?".
const estadoDisponibleLocal = new Set();

/** Síncrono a propósito — ver el comentario de arriba. Usado por MapView.jsx
 * para decidir, al armar el estilo, si una fuente debe apuntar al archivo
 * local (`pmtiles://estado/<capa>`) o a la URL remota de siempre. */
export function estadoDisponibleLocalSync(capa) {
    return estadoDisponibleLocal.has(capa);
}

/**
 * URL de fuente para el estado completo de una capa — local
 * (`pmtiles://estado/<capa>`) si `usarLocal` pide sin conexión Y esa capa
 * está descargada; la URL remota de siempre en cualquier otro caso (incluido
 * "se pidió local pero no hay descarga" — MapView.jsx simplemente no
 * encontrará nada si de verdad no hay red, no se le miente con una fuente
 * que no existe).
 *
 * Mismo punto donde antes se armaba `fuentePmtilesRemota(edificiosUrl())`
 * directo — `usarLocal` es el MISMO booleano que ya usa MapPage.jsx para
 * `offlineClaves` de relieve (`!conectado`, donde `conectado` ya refleja
 * "Usar solo lo descargado" — ver hooks/useNetworkStatus.js), así que no
 * hace falta una señal nueva.
 */
export function fuenteCapaSegunConexion(capa, usarLocal) {
    if (usarLocal && estadoDisponibleLocalSync(capa)) {
        return fuentePmtilesLocal(claveRegistroEstado(capa));
    }
    const construirUrl = URL_ESTATAL_POR_CAPA[capa];
    return fuentePmtilesRemota(construirUrl());
}

export async function descargarEstadoCompleto(capa, onProgreso) {
    const construirUrl = URL_ESTATAL_POR_CAPA[capa];
    if (!construirUrl) throw new Error(`Capa desconocida: "${capa}"`);
    await Filesystem.mkdir({ path: CARPETA, directory: Directory.Data, recursive: true }).catch(() => {});
    const bytes = await guardarPorBloques(`estado:${capa}`, rutaEstado(capa), construirUrl(), 0, onProgreso);

    await set(claveMetaEstado(capa), { capa, sizeBytes: bytes.length, descargadoEn: new Date().toISOString() }, metaStore);
    registrarPmtilesLocal(claveRegistroEstado(capa), bytes);
    estadoDisponibleLocal.add(capa);
}

export async function estaEstadoDescargado(capa) {
    return !!(await get(claveMetaEstado(capa), metaStore));
}

export async function tamanoEstadoDescargado(capa) {
    const meta = await get(claveMetaEstado(capa), metaStore);
    return meta?.sizeBytes ?? 0;
}

export async function eliminarEstadoDescargado(capa) {
    await Filesystem.deleteFile({ path: rutaEstado(capa), directory: Directory.Data }).catch(() => {});
    await del(claveMetaEstado(capa), metaStore);
    // Mismo motivo que en eliminarMunicipioCapa: limpiar el progreso a
    // medias, si lo había, para no dejar un registro huérfano en
    // `progresoStore`. Cubre TAMBIÉN el caso de cancelar una descarga que
    // nunca llegó a completarse (pausada) — no solo borrar una ya lista.
    await borrarProgreso(`estado:${capa}`);
    quitarPmtilesLocal(claveRegistroEstado(capa));
    estadoDisponibleLocal.delete(capa);
}

/** Como `reactivarDescargasLocales` (abajo) pero para el estado completo de
 * UNA capa — se llama por capa porque a diferencia del municipio (que se
 * activa/desactiva como conjunto) el estado completo de cada capa es
 * independiente: puedes tener dosel estatal pero no edificios. */
export async function reactivarEstadoLocal(capa) {
    const meta = await get(claveMetaEstado(capa), metaStore);
    if (!meta) return false;
    try {
        const { data } = await Filesystem.readFile({ path: rutaEstado(capa), directory: Directory.Data });
        registrarPmtilesLocal(claveRegistroEstado(capa), base64ABytes(data));
        estadoDisponibleLocal.add(capa);
        return true;
    } catch {
        await del(claveMetaEstado(capa), metaStore);
        return false;
    }
}

// ── "Ciudad 3D" como un solo paquete ────────────────────────────────────────
//
// Edificios/calles/puentes3d/agua/humedal/océano/rótulos/poi/históricos/
// infraestructura son 10 archivos que MapView.jsx SIEMPRE pinta juntos como
// la base "Ciudad 3D" — nadie descarga uno sin los demás en la práctica, así
// que se ofrecen como un solo botón con una sola barra de progreso, no 10
// secciones sueltas. `descargarEstadoCompleto` no cambia: esto solo la llama
// 10 veces en secuencia (no en paralelo, para no saturar la conexión de un
// móvil de campo con 10 descargas grandes a la vez).
export const CAPAS_CIUDAD3D = [
    'edificios', 'calles', 'puentes3d', 'agua', 'humedal', 'oceano',
    'rotulos', 'poi', 'historicos', 'infraestructura',
];

export async function ciudad3DCompletaDescargada() {
    const estados = await Promise.all(CAPAS_CIUDAD3D.map(estaEstadoDescargado));
    return estados.every(Boolean);
}

export async function tamanoCiudad3DDescargada() {
    const tamanos = await Promise.all(CAPAS_CIUDAD3D.map(tamanoEstadoDescargado));
    return tamanos.reduce((a, b) => a + b, 0);
}

/** onProgreso(fracción 0..1) del PAQUETE completo, no de una sola capa. */
// ── Vegetación como un solo paquete ─────────────────────────────────────────
//
// El dosel dice DÓNDE hay copa y a qué altura; el uso de suelo dice QUÉ
// vegetación es (manglar, ciénaga, matorral, pastizal, cultivo). El motor de
// árboles necesita los dos para cada chunk, así que sin conexión uno sin el
// otro deja el manglar y la vegetación baja sin dato. Mismo patrón que Ciudad
// 3D: un botón, descarga en secuencia.
export const CAPAS_VEGETACION = ['dosel', 'usosuelo'];

export async function descargarVegetacionCompleta(onProgreso) {
    for (let i = 0; i < CAPAS_VEGETACION.length; i++) {
        const capa = CAPAS_VEGETACION[i];
        await descargarEstadoCompleto(capa, (frac) => onProgreso?.((i + frac) / CAPAS_VEGETACION.length));
    }
}

export async function eliminarVegetacionCompleta() {
    await Promise.all(CAPAS_VEGETACION.map(eliminarEstadoDescargado));
}

export async function reactivarVegetacionLocal() {
    await Promise.all(CAPAS_VEGETACION.map(reactivarEstadoLocal));
}

export async function vegetacionCompletaDescargada() {
    const estados = await Promise.all(CAPAS_VEGETACION.map(estaEstadoDescargado));
    return estados.every(Boolean);
}

export async function tamanoVegetacionDescargada() {
    const tamanos = await Promise.all(CAPAS_VEGETACION.map(tamanoEstadoDescargado));
    return tamanos.reduce((a, b) => a + b, 0);
}

export async function descargarCiudad3DCompleta(onProgreso) {
    for (let i = 0; i < CAPAS_CIUDAD3D.length; i++) {
        const capa = CAPAS_CIUDAD3D[i];
        await descargarEstadoCompleto(capa, (frac) => onProgreso?.((i + frac) / CAPAS_CIUDAD3D.length));
    }
}

export async function eliminarCiudad3DCompleta() {
    await Promise.all(CAPAS_CIUDAD3D.map(eliminarEstadoDescargado));
}

export async function reactivarCiudad3DLocal() {
    await Promise.all(CAPAS_CIUDAD3D.map(reactivarEstadoLocal));
}

// ── Municipios "activos" para el modo sin conexión ──────────────────────────
// Sin red no hay forma de saber dónde está el usuario sin GPS ni de servir
// el estatal completo (streaming online es justo lo que no hay); en vez de
// adivinar, el usuario elige cuáles de sus descargas usar como terreno
// mientras esté offline (ver DescargasRelieveModal). Es un CONJUNTO, no un
// solo municipio: una parcela real puede caer justo en la línea entre dos
// (o tres) municipios, y el terreno tiene que verse continuo ahí también —
// ver utils/relieveProtocol.js::fuentePmtilesCombo, que prueba cada uno en
// orden para el mismo tile. Tope de MAX_ACTIVOS: cada uno son varios MB, y
// el sentido de esto es "la zona donde trabajo", no "todo el estado offline"
// (para eso está `descargarEstadoCompleto`, que es streaming/descarga única,
// no un conjunto que combinar). SOLO aplica a relieve — el resto de capas
// (dosel, Ciudad 3D) no tienen hoy esta combinación por municipio en
// MapView, ver el aviso en DescargasRelieveModal.
export const MAX_MUNICIPIOS_ACTIVOS = 3;
const STORAGE_ACTIVOS = 'relieve-municipios-activos';

function leerActivos() {
    try {
        const v = JSON.parse(localStorage.getItem(STORAGE_ACTIVOS));
        return Array.isArray(v) ? v : [];
    } catch {
        return [];
    }
}

export function obtenerMunicipiosActivos() {
    return leerActivos();
}

// true/false según si quedó activo tras la llamada (para que la UI sepa si
// el límite lo bloqueó, sin tener que releer el estado aparte).
export function alternarMunicipioActivo(clave) {
    const actuales = leerActivos();
    const yaEsta = actuales.includes(clave);
    let nuevos;
    if (yaEsta) {
        nuevos = actuales.filter((c) => c !== clave);
    } else {
        if (actuales.length >= MAX_MUNICIPIOS_ACTIVOS) return false;
        nuevos = [...actuales, clave];
    }
    localStorage.setItem(STORAGE_ACTIVOS, JSON.stringify(nuevos));
    return !yaEsta;
}

function quitarMunicipioActivo(clave) {
    const actuales = leerActivos();
    if (!actuales.includes(clave)) return;
    localStorage.setItem(STORAGE_ACTIVOS, JSON.stringify(actuales.filter((c) => c !== clave)));
}

// Debe llamarse antes de referenciar `pmtiles://<clave>` en una fuente de
// MapLibre (p. ej. al entrar a MapPage): registra en el protocolo los
// municipios que ya se descargaron en una sesión anterior — el registro en
// memoria (relieveProtocol.js) no sobrevive un refresh/reinicio de la app,
// aunque el archivo en disco sí.
export async function reactivarDescargasLocales() {
    const descargados = await listarDescargados();
    await Promise.all(
        descargados.map(async ({ clave }) => {
            try {
                const { data } = await Filesystem.readFile({ path: rutaArchivo(clave), directory: Directory.Data });
                registrarPmtilesLocal(clave, base64ABytes(data));
            } catch {
                // Archivo borrado por fuera de la app (limpieza de almacenamiento
                // del SO, etc.) — se limpia el metadato huérfano.
                await del(clave, metaStore);
            }
        }),
    );
    return descargados.map((d) => d.clave);
}
