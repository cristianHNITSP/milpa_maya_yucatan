// Modo offline del relieve: el usuario descarga el recorte .pmtiles de UN
// municipio (generado por backend/scripts/generar_relieve_offline.py, ~1-8MB
// c/u) y lo guarda en el sistema de archivos del dispositivo vía Capacitor
// Filesystem — el mismo plugin funciona en iOS, Android Y en el navegador
// (su implementación web ya usa IndexedDB por debajo), así que este módulo
// no necesita ramas por plataforma.
//
// Los metadatos (qué se descargó, cuándo, cuánto pesa) van aparte en su
// propio IndexedDB vía idb-keyval: son consultas frecuentes desde la UI
// (listar, saber si ya está descargado) y no vale la pena cruzar el bridge
// nativo de Capacitor solo para eso — Filesystem.readdir()/stat() también
// serviría, pero es más lento y más código para el mismo resultado.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { get, set, del, keys, createStore } from 'idb-keyval';
import { relieveManifestUrl, relieveMunicipioUrl } from './relieveConfig';
import { registrarPmtilesLocal, quitarPmtilesLocal } from './relieveProtocol';

const CARPETA = 'relieve';
const metaStore = createStore('simdes-relieve', 'municipios-descargados');

const rutaArchivo = (clave) => `${CARPETA}/${clave}.pmtiles`;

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

export async function obtenerManifiesto() {
    const res = await fetch(relieveManifestUrl());
    if (!res.ok) throw new Error('No se pudo obtener el catálogo de municipios');
    return res.json();
}

export async function listarDescargados() {
    const claves = await keys(metaStore);
    const entradas = await Promise.all(claves.map((k) => get(k, metaStore)));
    return entradas.filter(Boolean);
}

export async function estaDescargado(clave) {
    return !!(await get(clave, metaStore));
}

// onProgreso(fraccion 0..1) — opcional, para una barra de progreso en la UI.
export async function descargarMunicipio({ clave, nombre, size_bytes }, onProgreso) {
    const res = await fetch(relieveMunicipioUrl(clave));
    if (!res.ok || !res.body) throw new Error(`No se pudo descargar el relieve de ${nombre}`);

    const total = Number(res.headers.get('Content-Length')) || size_bytes || 0;
    const lector = res.body.getReader();
    const partes = [];
    let recibido = 0;
    for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        partes.push(value);
        recibido += value.length;
        if (total && onProgreso) onProgreso(recibido / total);
    }
    const bytes = new Uint8Array(recibido);
    let offset = 0;
    for (const parte of partes) {
        bytes.set(parte, offset);
        offset += parte.length;
    }

    await Filesystem.mkdir({ path: CARPETA, directory: Directory.Data, recursive: true }).catch(() => {});
    await Filesystem.writeFile({
        path: rutaArchivo(clave),
        directory: Directory.Data,
        data: bytesABase64(bytes),
    });

    await set(clave, { clave, nombre, sizeBytes: bytes.length, descargadoEn: new Date().toISOString() }, metaStore);
    registrarPmtilesLocal(clave, bytes);
}

export async function eliminarMunicipio(clave) {
    await Filesystem.deleteFile({ path: rutaArchivo(clave), directory: Directory.Data }).catch(() => {});
    await del(clave, metaStore);
    quitarPmtilesLocal(clave);
    quitarMunicipioActivo(clave);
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
// (para eso ya está el maestro estatal, que es streaming, no descarga).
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
