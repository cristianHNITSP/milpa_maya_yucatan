// Modo offline: el usuario descarga el .pmtiles del estado completo de una
// capa —dosel, edificios, calles, negocios...— y lo guarda en el sistema de archivos del dispositivo vía Capacitor Filesystem
// — el mismo plugin funciona en iOS, Android Y en el navegador (su
// implementación web ya usa IndexedDB por debajo), así que este módulo no
// necesita ramas por plataforma.
//
// El molde (descargar → guardar en disco → registrar en el protocolo
// pmtiles://) es el mismo para cualquier capa: solo cambian la URL y la clave
// (`estado:<capa>`). El relieve ya no se descarga (solo alimenta el sombreado,
// en streaming); `retirarRelieveDescargado` limpia lo que quedó de antes.
//
// Los metadatos (qué se descargó, cuándo, cuánto pesa) van aparte en su
// propio IndexedDB vía idb-keyval: son consultas frecuentes desde la UI
// (listar, saber si ya está descargado) y no vale la pena cruzar el bridge
// nativo de Capacitor solo para eso — Filesystem.readdir()/stat() también
// serviría, pero es más lento y más código para el mismo resultado.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { podar as podarPrecargado, vaciarCachePersistente } from './arbolesCachePersistente';
import { versionCambio, etagDistinto } from './versionDescarga';
import { get, set, del, keys } from 'idb-keyval';
import { almacenCompartido } from './almacenIdb';
import { formatoBytes } from './perfLog';
import { URL_ESTATAL_POR_CAPA } from './relieveConfig';
import {
    registrarPmtilesLocal, quitarPmtilesLocal, fuentePmtilesRemota, fuentePmtilesLocal,
} from './relieveProtocol';

const CARPETA = 'relieve';
// Dos almacenes en la MISMA base: con `createStore` de idb-keyval el segundo
// no llegaba a existir (ver utils/almacenIdb.js).
const metaStore = almacenCompartido('simdes-relieve', 'municipios-descargados');
// Progreso de descargas EN CURSO (no terminadas) — store aparte del de
// metadatos: uno es "qué ya está listo para usar", este es "qué se quedó a
// medias y desde dónde se puede seguir". Se borra en cuanto la descarga
// termina bien; si sigue ahí es justo la señal de "hay algo que reanudar".
const progresoStore = almacenCompartido('simdes-relieve', 'progreso-descargas');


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
// LUEGO se convertía a base64 de un tirón antes de escribirlo — con capas
// grandes (edificios, ~150MB estatal) esos dos pasos a la vez —bytes crudos + el string base64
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
        if (etagDistinto(previo.etag, etagRespuesta)) {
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
    // Los validadores HTTP del archivo que se está guardando. Van al metadato
    // al terminar: son lo que luego compara `comprobarActualizaciones` para
    // saber si el servidor regeneró el archivo.
    const version = { etag: etagActual, modificado: res.headers.get('Last-Modified') ?? previo?.modificado ?? null };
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
             
            await set(claveProgreso, { bytesRecibidos: recibido, etag: etagActual, total, actualizado: Date.now() }, progresoStore);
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
        return { bytes, ...version };
    }
    // Reanudada: los bytes de ANTES de esta llamada no están en memoria (se
    // escribieron en un intento previo, quizás en otra carga de la página) —
    // hay que releer el archivo COMPLETO del disco para devolver el
    // resultado íntegro, que es lo que necesita `registrarPmtilesLocal`.
    // Cuesta un pase extra de base64→bytes, pero solo en el camino de
    // reanudar, que es la excepción, no la regla.
    const { data } = await Filesystem.readFile({ path: ruta, directory: Directory.Data });
    return { bytes: base64ABytes(data), ...version };
}

// ── La capa COMPLETA, todo el estado ─────────────────────────────────────
//
// Cada capa descargable se guarda entera (vegetación, Ciudad 3D, negocios),
// con el guardado por bloques de arriba y la URL del maestro estatal
// (`URL_ESTATAL_POR_CAPA`, relieveConfig.js).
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
 * directo — `usarLocal` es `usarLocalCiudad3D` de MapPage.jsx (`!conectado`,
 * donde `conectado` ya refleja "Usar solo lo descargado" — ver
 * hooks/useNetworkStatus.js).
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
    await asegurarEspacio(await tamanoRemotoDe(construirUrl()));
    const { bytes, etag, modificado } = await guardarPorBloques(`estado:${capa}`, rutaEstado(capa), construirUrl(), 0, onProgreso);

    await set(claveMetaEstado(capa), {
        capa, sizeBytes: bytes.length, descargadoEn: new Date().toISOString(), etag, modificado,
    }, metaStore);
    registrarPmtilesLocal(claveRegistroEstado(capa), bytes);
    estadoDisponibleLocal.add(capa);
    avisarCambioDescargas();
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
    // Limpiar el progreso a medias, si lo había, para no dejar un registro
    // huérfano en `progresoStore`. Cubre TAMBIÉN cancelar una descarga que
    // nunca llegó a completarse (pausada), no solo borrar una ya lista.
    await borrarProgreso(`estado:${capa}`);
    quitarPmtilesLocal(claveRegistroEstado(capa));
    estadoDisponibleLocal.delete(capa);
    avisarCambioDescargas();
}

/** Registra en el protocolo pmtiles:// una capa descargada en una sesión
 * anterior (el registro en memoria no sobrevive un refresh, el archivo sí).
 * Por capa: puedes tener dosel estatal pero no edificios. */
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


// ── Actualizaciones de lo descargado ────────────────────────────────────────
//
// Lo descargado es una COPIA de un archivo que el servidor regenera (puentes
// nuevos, dosel reprocesado, calles de OSM al día). Sin comprobarlo, quien
// trabaja sin conexión se queda para siempre con la versión del día que
// descargó. El mecanismo es el estándar de HTTP para eso: los validadores
// `ETag` y `Last-Modified` que Flask y nginx ya mandan con cada archivo. Se
// guardan al descargar y, con conexión, un `HEAD` (sin cuerpo, unos cientos de
// bytes) dice si el archivo del servidor sigue siendo el mismo. Si cambió, la
// entrada queda marcada y la campana de Avisos lo dice con un botón para
// volver a descargar (utils/../hooks/useAvisosDescargas.js).
//
// Lo descargado antes de esto no trae ETag: se compara `Last-Modified` contra
// la fecha de descarga, que para un archivo regenerado después basta.
const INTERVALO_COMPROBACION_MS = 12 * 3600 * 1000;
const CLAVE_ULTIMA_COMPROBACION = 'simdes:descargas-comprobadas';
const oyentesDescargas = new Set();

/** Suscribe a cambios en lo descargado (altas, bajas, desactualizaciones). */
export function onCambioDescargas(cb) {
    oyentesDescargas.add(cb);
    return () => oyentesDescargas.delete(cb);
}
function avisarCambioDescargas() {
    for (const cb of oyentesDescargas) {
        try { cb(); } catch { /* un oyente roto no tumba a los demás */ }
    }
}

async function tamanoRemotoDe(url) {
    try {
        const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        return Number(res.headers.get('Content-Length')) || 0;
    } catch {
        return 0;
    }
}

/** URL de servidor de una entrada de metadatos. */
function urlDeEntrada(clave, meta) {
    if (String(clave).startsWith('estado:')) return URL_ESTATAL_POR_CAPA[meta.capa]?.() ?? null;
    return null;
}


/**
 * Pregunta al servidor por cada descarga. Como mucho cada 12 h (salvo
 * `forzar`), solo con conexión, y sin lanzar nunca: sin red simplemente no
 * hay nada nuevo que saber.
 */
let comprobando = null;
export function comprobarActualizaciones(opciones) {
    // Varias pantallas lo piden al montar (campana de escritorio y de móvil):
    // una sola comprobación en curso a la vez.
    comprobando ??= comprobar(opciones).finally(() => { comprobando = null; });
    return comprobando;
}
async function comprobar({ forzar = false } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    let ultima = 0;
    try { ultima = Number(localStorage.getItem(CLAVE_ULTIMA_COMPROBACION)) || 0; } catch { /* modo privado */ }
    if (!forzar && Date.now() - ultima < INTERVALO_COMPROBACION_MS) return;
    let cambios = false;
    try {
        const claves = await keys(metaStore);
        for (const clave of claves) {
            const meta = await get(clave, metaStore);
            const url = meta && urlDeEntrada(clave, meta);
            if (!url) continue;
            let res;
            try {
                res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
            } catch {
                return; // se fue la red a mitad: se reintenta en la próxima
            }
            if (!res.ok) continue;
            const cabeceras = { etag: res.headers.get('ETag'), modificado: res.headers.get('Last-Modified') };
            const desactualizado = versionCambio(meta, cabeceras);
            if (desactualizado !== Boolean(meta.desactualizado)) {
                await set(clave, { ...meta, desactualizado: desactualizado ? { detectadoEn: new Date().toISOString() } : null }, metaStore);
                cambios = true;
            }
        }
        try { localStorage.setItem(CLAVE_ULTIMA_COMPROBACION, String(Date.now())); } catch { /* modo privado */ }
    } catch {
        return;
    }
    if (cambios) avisarCambioDescargas();
}

// Nombre para el usuario de cada paquete. Ciudad 3D y Vegetación son varios
// archivos por dentro pero un solo botón en Descargas, así que se avisan como
// uno.
function paqueteDe(clave, meta) {
    if (String(clave).startsWith('estado:')) {
        if (CAPAS_CIUDAD3D.includes(meta.capa)) return { id: 'estado:ciudad3d', nombre: 'Ciudad 3D del estado', tipo: 'estado', capa: 'ciudad3d' };
        if (CAPAS_VEGETACION.includes(meta.capa)) return { id: 'estado:dosel', nombre: 'Vegetación del estado', tipo: 'estado', capa: 'dosel' };
        if (meta.capa === 'negocios') return { id: 'estado:negocios', nombre: 'Negocios del estado', tipo: 'estado', capa: 'negocios' };
    }
    return null;
}

/** Paquetes descargados cuya versión del servidor cambió. */
export async function listarDesactualizados() {
    try {
        const claves = await keys(metaStore);
        const porPaquete = new Map();
        for (const clave of claves) {
            const meta = await get(clave, metaStore);
            if (!meta?.desactualizado) continue;
            const paquete = paqueteDe(clave, meta);
            if (!paquete) continue;
            const previo = porPaquete.get(paquete.id);
            const detectadoEn = meta.desactualizado.detectadoEn;
            porPaquete.set(paquete.id, { ...paquete, detectadoEn: previo && previo.detectadoEn < detectadoEn ? previo.detectadoEn : detectadoEn });
        }
        return [...porPaquete.values()];
    } catch {
        return [];
    }
}

/** Vuelve a descargar un paquete desactualizado (reemplaza el archivo). */
export async function volverADescargar(paquete, onProgreso) {
    if (paquete.capa === 'ciudad3d') return descargarCiudad3DCompleta(onProgreso);
    if (paquete.capa === 'dosel') return descargarVegetacionCompleta(onProgreso);
    return descargarEstadoCompleto(paquete.capa, onProgreso);
}

// ── Espacio ─────────────────────────────────────────────────────────────────
//
// El espacio para descargar NO es el disco entero: es la cuota que el
// navegador da al sitio (`navigator.storage.estimate()`), y dentro de ella ya
// vive lo que el mapa precarga solo mientras navegas (árboles calculados,
// miniaturas). Así que lo disponible baja conforme se precarga, que es lo
// correcto — pero lo precargado es LIBERABLE: si una descarga no cabe, se
// suelta primero eso antes de rendirse.
export class SinEspacioError extends Error {}

/**
 * Para `[perf][almacén]`: cada capa descargada con su tamaño y si está
 * REGISTRADA ahora en el protocolo (`en uso`) o solo guardada en disco. Y el
 * almacenamiento del sitio, con el desglose que da Chromium (`usageDetails`:
 * indexedDB, caches, serviceWorkerRegistrations…).
 */
export async function resumenDescargas() {
    const metas = [];
    for (const k of await keys(metaStore)) {
        if (typeof k !== 'string' || !k.startsWith('estado:')) continue;
        const capa = k.slice(7);
        const meta = await get(k, metaStore);
        metas.push(`${capa} ${formatoBytes(meta?.sizeBytes ?? 0)}${estadoDisponibleLocal.has(capa) ? ' en uso' : ' guardado'}`);
    }
    const e = await navigator.storage?.estimate?.().catch(() => null);
    const detalle = e?.usageDetails
        ? ` (${Object.entries(e.usageDetails).map(([t, b]) => `${t} ${formatoBytes(b)}`).join(', ')})` : '';
    return `sitio ${e ? `${formatoBytes(e.usage ?? 0)} de ${formatoBytes(e.quota ?? 0)}${detalle}` : 'n/d'}`
        + ` · descargas ${metas.length ? metas.join(', ') : 'ninguna'}`;
}

/** { usado, cuota, disponible } en bytes, o null si el navegador no lo dice. */
export async function espacioAlmacenamiento() {
    try {
        const e = await navigator.storage?.estimate?.();
        if (!e?.quota) return null;
        return { usado: e.usage ?? 0, cuota: e.quota, disponible: Math.max(0, e.quota - (e.usage ?? 0)) };
    } catch {
        return null;
    }
}

/**
 * Antes de descargar `bytes`: pide almacenamiento persistente (para que el
 * navegador no borre lo descargado bajo presión, `storage.persist()`), y si no
 * cabe con 10 % de margen libera lo precargado; si aun así no cabe, lanza
 * SinEspacioError. Sin estimación posible (algunos WebView) no bloquea.
 */
export async function asegurarEspacio(bytes) {
    try { await navigator.storage?.persist?.(); } catch { /* sin API: sigue igual */ }
    if (!bytes) return;
    const necesario = bytes * 1.1;
    let espacio = await espacioAlmacenamiento();
    if (!espacio || espacio.disponible >= necesario) return;
    await vaciarCachePersistente();
    espacio = await espacioAlmacenamiento();
    if (espacio && espacio.disponible < necesario) {
        throw new SinEspacioError(`Faltan ${Math.ceil((necesario - espacio.disponible) / 1e6)} MB de espacio`);
    }
}

// ── Descargas a medias abandonadas ──────────────────────────────────────────
//
// Una descarga pausada guarda su archivo parcial para reanudarse. Si nadie la
// retoma en dos semanas, ocupa espacio para nada: se borra al arrancar.
const ABANDONO_MS = 14 * 24 * 3600 * 1000;
export async function limpiarDescargasAbandonadas(ahora = Date.now()) {
    try {
        for (const clave of await keys(progresoStore)) {
            const p = await get(clave, progresoStore);
            if (p?.actualizado && ahora - p.actualizado < ABANDONO_MS) continue;
            if (!p?.actualizado) {
                // De antes de guardar la fecha: se le pone hoy y se le da su plazo.
                await set(clave, { ...p, actualizado: ahora }, progresoStore);
                continue;
            }
            const [tipo, resto] = String(clave).split(/:(.+)/);
            if (tipo === 'estado') await Filesystem.deleteFile({ path: rutaEstado(resto), directory: Directory.Data }).catch(() => {});
            await borrarProgreso(clave);
        }
    } catch { /* sin IndexedDB no hay nada que limpiar */ }
}

/** El relieve dejó de descargarse (solo queda el sombreado, que se pide en
 *  línea): se borra lo que hubiera guardado de él — por municipio o del estado
 *  entero, con su progreso a medias — para devolver ese espacio. */
export async function retirarRelieveDescargado() {
    try {
        for (const clave of await keys(metaStore)) {
            const texto = String(clave);
            // Por municipio: CVEGEO a secas (relieve) o `capa:CVEGEO`.
            const municipal = !texto.startsWith('estado:');
            if (!municipal && texto !== 'estado:relieve') continue;
            await del(clave, metaStore);
        }
        for (const clave of await keys(progresoStore)) {
            if (String(clave).startsWith('municipio:') || clave === 'estado:relieve') await borrarProgreso(clave);
        }
        await Filesystem.deleteFile({ path: rutaEstado('relieve'), directory: Directory.Data }).catch(() => {});
        // Los recortes por municipio vivían como `relieve/<CVEGEO>.pmtiles` y
        // `relieve/<capa>/<CVEGEO>.pmtiles`; las descargas de estado siguen en
        // la misma carpeta como `estado-<capa>.pmtiles`.
        const { files } = await Filesystem.readdir({ path: CARPETA, directory: Directory.Data }).catch(() => ({ files: [] }));
        for (const f of files) {
            const nombre = typeof f === 'string' ? f : f.name;
            const esDirectorio = typeof f !== 'string' && f.type === 'directory';
            if (esDirectorio) await Filesystem.rmdir({ path: `${CARPETA}/${nombre}`, directory: Directory.Data, recursive: true }).catch(() => {});
            else if (/^\d+\.pmtiles$/.test(nombre)) await Filesystem.deleteFile({ path: `${CARPETA}/${nombre}`, directory: Directory.Data }).catch(() => {});
        }
        localStorage.removeItem('relieve-municipios-activos');
    } catch { /* sin almacenamiento no hay nada que retirar */ }
}

/** Mantenimiento al arrancar: poda lo precargado caducado, limpia descargas
 *  abandonadas y pregunta por actualizaciones. Una vez por sesión. */
let mantenido = false;
export function mantenimientoDescargas() {
    if (mantenido) return;
    mantenido = true;
    podarPrecargado();
    retirarRelieveDescargado();
    limpiarDescargasAbandonadas();
    comprobarActualizaciones();
}
