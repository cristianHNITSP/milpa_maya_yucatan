// Funciones puras de geometría/muestreo para los chunks de árboles, SIN
// ninguna dependencia de `map` ni del DOM (aparte de nada — son matemática
// pura). Viven en su propio archivo para poder importarse tal cual desde DOS
// hilos distintos sin duplicar una sola línea:
//
//   · el hilo principal (utils/arbolesDatos.js) — solo necesita `esquinaTile`
//     para la sonda de terreno previa y `tileDeLngLat` para elegir chunks.
//   · el worker (workers/arbolesChunkWorker.js) — necesita el resto, para el
//     bucle de candidatos que antes vivía en el hilo principal.
//
// Repetir estas funciones a mano en el worker (en vez de importarlas) habría
// sido la fuente de bugs más probable de este cambio: dos copias que
// silenciosamente se desincronizan la primera vez que alguien ajuste una
// sola de ellas.

export function tileDeLngLat(lng, lat, z) {
    const n = 2 ** z;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    return [x, y];
}

export function esquinaTile(x, y, z) {
    const n = 2 ** z;
    const lng = (x / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
    return [lng, (latRad * 180) / Math.PI];
}

// Aleatorio determinístico: el MISMO pixel del MISMO chunk saca siempre el
// mismo número, así que un árbol conserva su sitio, su tamaño y su forma
// entre remuestreos.
export function azar(a, b) {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
}

// Índice de verdor sobre RGB. No es NDVI (haría falta infrarrojo), pero
// separa bien lo verde de techos, calles y suelo desnudo.
export const verdor = (r, g, b) => (2 * g - r - b) / (2 * g + r + b + 1);

export const ALTURA_MINIMA = 2.5; // m: por debajo es milpa/matorral, no un árbol que valga dibujar

// ── Separación de muestreo y escala, ADAPTATIVAS AL ZOOM ────────────────────
// Ver el comentario grande equivalente que había en arbolesDatos.js (mismo
// razonamiento, solo movido de archivo): cerca, más árboles y más finos;
// lejos, menos instancias pero cada una escalada un poco más grande para que
// la masa se siga leyendo llena.
export function separacionPara(z) {
    const t = (z - 13) / (17 - 13); // 0 (chunk más lejano) .. 1 (más cercano)
    return 10 - t * 6; // 10 m a z13, 4 m a z17
}
export function factorEscalaPorZoom(z) {
    const t = (z - 13) / (17 - 13);
    return 1.35 - t * 0.35; // 1.35x a z13, 1.0x (tamaño real) a z17
}
