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

export const ALTURA_MINIMA = 2.5; // m: por debajo es milpa/matorral, no un árbol que valga dibujar

// Las cuatro bandas de DIBUJO. Solo deciden qué malla usa cada árbol en la capa
// (arbolesCapa3d.js); no tocan el muestreo, ni la identidad del árbol, ni la
// clave de caché. Se deciden por árbol, por su tamaño en pantalla (ver
// `bandaDeArbol` y `tamanoArbolEnPantalla` en utils/arbolesDatos.js).
//
// Aquí vivían además `verdor`, `SEPARACION_MUESTREO_M`, `FUSION_EXTRA` y
// `estadoDe`, con varias pantallas de historia de las rampas por zoom. Se
// quitaron con el muestreo por retícula: el muestreo nuevo
// (utils/arbolesMuestreo.js) no usa ninguno.
export const ESTADOS = {
    detalle: { clave: 'D' },   // 320 caras: el árbol ocupa >110 px
    cerca: { clave: 'C' },     // 80 caras + tronco + sombra
    medio: { clave: 'M' },     // 80 caras
    lejos: { clave: 'L' },     // 40 caras
    // El aplastado "tipo sprite", en geometría real: 8 caras con el tono de la
    // especie, para el horizonte (ver `construirModelo(…, 'P')` en
    // utils/arbolesModelos.js).
    plano: { clave: 'P' },
};
