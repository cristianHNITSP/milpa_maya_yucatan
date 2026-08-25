import { ENTORNO } from './entorno';
// Buscador de lugares del mapa: municipio, pueblo, comisaría, ciudad...
// Dos fuentes, cada una para lo que sabe (mismo criterio que arbolesDatos.js
// con foto+dosel):
//
//   · Los 106 MUNICIPIOS de Yucatán (backend `/api/gis/municipios`, tabla
//     gis.municipio) — local, instantáneo, y con tolerancia real a errores
//     de tecleo (Levenshtein) porque son solo 106 nombres cortos: comparar
//     contra todos en cada tecla no cuesta nada.
//   · Photon (komoot, sobre datos de OpenStreetMap) para todo lo que no es
//     un municipio: pueblos, comisarías, rancherías, calles...
//
// ── Por qué Photon y no Nominatim (lo que había antes) ──────────────────────
// Nominatim (el buscador "oficial" de OSM, el que sigue usando
// utils/lugarCercano.js para geocodificación INVERSA — eso no cambia) hace
// coincidencia por PALABRA COMPLETA, no por prefijo: reportado en vivo,
// verificado contra la API real, que buscar "chic" para llegar a "Chicxulub
// Puerto" no devolvía NADA parecido — ni con más resultados pedidos, Nominatim
// de plano no tiene ese caso en su índice para un fragmento de 4 letras
// (confirmado: 1 solo resultado con `limit=15`, el lugar que se llama
// literalmente "Chic"). Es una limitación real del servicio, documentada por
// ellos mismos (Nominatim no es una API de autocompletado).
// Photon SÍ está pensado para autocompletar (Elasticsearch, prefijos de
// palabra) — mismo dato de OSM por debajo, mismo costo (gratis, sin llave),
// pero "chic" SÍ encuentra "Chicxulub Puerto" (verificado contra la API
// real). Es el cambio de proveedor, no un ajuste de parámetros, lo que
// arregla el caso real reportado.
import { GIS_BASE } from './gisRasterDatos';

// Del entorno (utils/entorno.js): el servicio de búsqueda es un tercero y
// puede cambiarse o auto-hospedarse sin tocar este archivo.
const PHOTON_URL = ENTORNO.BUSCADOR_LUGARES;

// Caja de Yucatán (mismo bbox que usa el backend para los rasters — ver
// backend/app/gis/_helpers.py) — limita Photon a resultados relevantes: sin
// esto, buscar "Mérida" también puede devolver la de España.
const BBOX_YUCATAN = { lonMin: -90.4, lonMax: -87.5, latMin: 19.5, latMax: 21.7 };

// ── Normalización: acentos, mayúsculas y espacios NO deben importar ────────
// "Mérida", "merida" y "me rido" (typo con espacio de más) deben encontrar
// lo mismo. Se le quita el acento (NFD + quitar marcas combinantes), se pasa
// a minúsculas y se quita TODO el espacio — no solo se colapsa — porque un
// espacio de más/de menos es justo el tipo de error que se quiere tolerar.
export function normalizar(texto) {
    return texto
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '') // marcas diacríticas combinantes (acentos)
        .toLowerCase()
        .replace(/\s+/g, '');
}

// Distancia de Levenshtein clásica (matriz de programación dinámica). Los
// nombres de municipio son cortos (< 20 caracteres) y la lista tiene 106
// entradas: recalcular la matriz completa en cada tecla no pesa nada.
function distanciaLevenshtein(a, b) {
    const m = a.length, n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const fila = new Array(n + 1);
    for (let j = 0; j <= n; j++) fila[j] = j;
    for (let i = 1; i <= m; i++) {
        let anterior = fila[0];
        fila[0] = i;
        for (let j = 1; j <= n; j++) {
            const temp = fila[j];
            fila[j] = a[i - 1] === b[j - 1]
                ? anterior
                : 1 + Math.min(anterior, fila[j], fila[j - 1]);
            anterior = temp;
        }
    }
    return fila[n];
}

// ── Catálogo de municipios: una sola descarga, cacheada en memoria ─────────
// Exportado además de usarse aquí: ProfilePage.jsx lo reutiliza para el
// <IonSelect> de municipio (antes una lista fija de 6 nombres a mano) — es
// el mismo catálogo completo, no hace falta pedirlo dos veces por separado.
let promesaMunicipios = null;
export function municipios() {
    if (!promesaMunicipios) {
        promesaMunicipios = fetch(`${GIS_BASE}/municipios`)
            .then((res) => (res.ok ? res.json() : []))
            .then((lista) => lista.map((m) => ({ ...m, _norm: normalizar(m.nombre) })))
            .catch(() => []);
    }
    return promesaMunicipios;
}

/**
 * Municipios que calzan con `query`, ordenados de mejor a peor coincidencia.
 * Vacío si `query` está vacío o no hay ninguno razonablemente parecido.
 */
async function buscarMunicipios(query, limite) {
    const q = normalizar(query);
    if (!q) return [];
    const lista = await municipios();

    // Umbral de tolerancia PROPORCIONAL al largo de la palabra: "Akil" (4
    // letras) no puede tolerar los mismos 3 errores que "Tzucacab" (8) sin
    // volverse una coincidencia con cualquier cosa. ~30% del largo, con un
    // piso de 1 para que una sola letra de más/menos siempre pase.
    const tolerancia = Math.max(1, Math.round(q.length * 0.3));

    const puntuados = lista
        .map((m) => {
            let score;
            if (m._norm === q) score = 0; // exacto
            else if (m._norm.startsWith(q)) score = 0.5; // "meri" → "merida"
            else if (m._norm.includes(q)) score = 1; // dentro del nombre
            else {
                const d = distanciaLevenshtein(q, m._norm);
                if (d > tolerancia) return null; // demasiado distinto: descartar
                score = 2 + d; // typo tolerado, pero peor que un match literal
            }
            return { ...m, score };
        })
        .filter(Boolean)
        .sort((a, b) => a.score - b.score || a.nombre.localeCompare(b.nombre, 'es'));

    return puntuados.slice(0, limite).map((m) => ({
        tipo: 'municipio',
        // Los 106 municipios se etiquetan todos igual ("Municipio") salvo
        // uno: Mérida no es solo un municipio más, es la CAPITAL del estado
        // — reportado como confuso ("no está bien etiquetado... comisarías
        // y capital del estado [con la misma etiqueta]"). Es un solo caso
        // fijo (Yucatán tiene una sola capital) así que no hace falta columna
        // nueva en gis.municipio ni tocar el backend: se marca aquí, por
        // nombre normalizado (sin acentos/mayúsculas, mismo criterio que el
        // resto de este archivo).
        capital: m._norm === 'merida',
        nombre: m.nombre,
        lng: m.lng,
        lat: m.lat,
    }));
}

/**
 * Pueblos/comisarías/rancherías/calles vía Photon, acotado a Yucatán. Se le
 * pasa `signal` para poder cancelar la petición anterior si el usuario ya
 * escribió otra letra (patrón AbortController, igual que
 * utils/lugarCercano.js).
 */
// Cuántos resultados pedirle a Photon, SIEMPRE — independiente de cuántos
// huecos queden por llenar en la lista final (eso lo decide `limite` en
// buscarLugar). Mismo motivo que cuando esto usaba Nominatim: puede traer
// el mismo lugar duplicado (una vez como municipio/frontera administrativa,
// otra como el pueblo/nodo en sí — se ve tal cual en la respuesta real para
// "Chicxulub Pueblo") y esos duplicados no deben comerse los pocos huecos
// que hacían falta. Pedir de sobra y recortar/deduplicar DESPUÉS (ver
// buscarLugar) es lo que evita eso.
const PHOTON_LIMITE_CRUDO = 25;

async function buscarPhoton(query, signal) {
    const { lonMin, lonMax, latMin, latMax } = BBOX_YUCATAN;
    const params = new URLSearchParams({
        q: query,
        bbox: `${lonMin},${latMin},${lonMax},${latMax}`,
        limit: String(PHOTON_LIMITE_CRUDO),
    });
    try {
        const res = await fetch(`${PHOTON_URL}?${params}`, { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) return [];
        const { features } = await res.json();
        return (features ?? [])
            // Photon a veces trae un feature sin `name` (p. ej. un punto de
            // dirección genérico) — sin nombre no hay nada que mostrar ni
            // por qué elegirlo sobre otro resultado.
            .filter((f) => f.properties?.name)
            .map((f) => ({
                tipo: 'lugar',
                nombre: f.properties.name,
                lng: f.geometry.coordinates[0],
                lat: f.geometry.coordinates[1],
            }));
    } catch {
        return []; // sin red, o la petición se canceló: no hay resultados de esta fuente
    }
}

/**
 * Búsqueda combinada: municipios (local, instantáneo, tolerante a typos)
 * primero, y Photon (pueblos/comisarías/lo que no sea municipio) después —
 * sin repetir un nombre que ya salió en la primera tanda.
 */
// 6 (el valor anterior) se quedaba corto de verdad: verificado contra la API
// real que para "chic", Photon SÍ trae "Chicxulub Puerto" — pero en el
// puesto 9 de sus propios resultados, detrás de nombres más genéricos
// ("Chichén Itzá", "Chic ché"...). Con 6 huecos totales y 2 ya ocupados por
// municipios locales (Chichimilá, Chicxulub Pueblo), nunca alcanzaba a
// entrar. El modal de búsqueda (MapaBuscadorModal.jsx) es una pantalla
// completa con espacio de sobra, no un cuadrito angosto — 10 es un default
// razonable sin que se sienta abarrotado.
export async function buscarLugar(query, signal, limite = 10) {
    const texto = query.trim();
    if (texto.length < 2) return [];

    const locales = await buscarMunicipios(texto, limite);
    if (locales.length >= limite) return locales;

    // Photon se pide COMPLETO (PHOTON_LIMITE_CRUDO, no `limite -
    // locales.length`) y se deduplica/recorta AQUÍ — ver el comentario junto
    // a PHOTON_LIMITE_CRUDO para el motivo. Photon ya viene ordenado de
    // mejor a peor coincidencia, así que quedarse con la PRIMERA aparición
    // de cada nombre normalizado es quedarse con la de mejor puntaje, no una
    // al azar.
    const photon = await buscarPhoton(texto, signal);
    const nombresYaVistos = new Set(locales.map((m) => normalizar(m.nombre)));
    const extra = [];
    for (const r of photon) {
        const n = normalizar(r.nombre);
        if (nombresYaVistos.has(n)) continue;
        nombresYaVistos.add(n);
        extra.push(r);
        if (locales.length + extra.length >= limite) break;
    }

    return [...locales, ...extra];
}
