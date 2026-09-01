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

// ── TRES ESTADOS, y nada continuo ───────────────────────────────────────────
//
// Aquí había dos rampas continuas por zoom (`separacionPara` y
// `factorEscalaPorZoom`) y en la capa una tercera (`factorZoom`). Las tres
// multiplicaban el TAMAÑO de la misma copa a la vez:
//
//     zoom  separación  escalaZoom  factorZoom  producto
//      13     10.0 m      1.35x       1.60x      2.16x
//      15      7.0 m      1.18x       1.40x      1.65x
//      17      4.0 m      1.00x       1.00x      1.00x
//
// Tres rampas para lo mismo —"de lejos se ve ralo, agranda"— cada una con su
// pendiente, sumadas a un cupo en once cubetas, un peso armónico por tesela y
// un paso adaptativo. Demasiadas perillas para un solo efecto: cualquier
// movimiento de cámara las movía todas a la vez y por eso el bosque
// "respiraba" sin que se pudiera señalar qué lo causaba.
//
// Se sustituyen por TRES ESTADOS discretos, elegidos por DISTANCIA a la
// cámara y no por zoom. Es la misma división que la capa ya hacía para
// decidir cómo dibujar (copa completa / copa de baja resolución / sprite 2D):
// existía, pero sólo mandaba sobre la geometría, mientras el tamaño y el
// muestreo iban por su cuenta. Ahora manda sobre las tres cosas.
//
//   CERCA  Lo que se tiene delante. Copa completa, muestreo fino, sin fundir
//          de más: aquí se distinguen los árboles y hay que respetarlo.
//   MEDIO  Copa de baja resolución. Se funde el doble: a esa distancia el
//          ojo ya no cuenta ejemplares, ve manchas.
//   LEJOS  Sprite 2D. Se funde el triple. Es el horizonte: lo único que
//          importa es que haya monte y no huecos.
//
// La fusión sustituye a las rampas de tamaño, y es mejor por lo mismo que
// discutimos con la densidad: en vez de agrandar un árbol para disimular que
// faltan nueve, se dibuja UNA copa que de verdad representa a esos diez.
// `fusionExtra` va 1 → 1.5 → 2 y no 1 → 2 → 3: con el tope de fusión del
// worker (MAX_FUSION = 5, para que una copa fundida no acabe midiendo 24 m de
// radio) los saltos grandes chocaban contra el tope y `medio` y `lejos`
// acababan dando exactamente lo mismo. Con estos, cada estado se distingue
// del anterior en todo el rango de densidad.
export const ESTADOS = {
    cerca: { clave: 'C', separacionM: 4, fusionExtra: 1 },
    medio: { clave: 'M', separacionM: 6, fusionExtra: 1.5 },
    lejos: { clave: 'L', separacionM: 9, fusionExtra: 2 },
};

/** El estado a partir de su clave corta, con `cerca` como respaldo.
 *
 *  La clave viaja en el punto y en el mensaje al worker: es una letra, no el
 *  objeto, para que cruzar el `postMessage` no cueste serializar nada. */
export function estadoDe(clave) {
    if (clave === ESTADOS.lejos.clave) return ESTADOS.lejos;
    if (clave === ESTADOS.medio.clave) return ESTADOS.medio;
    return ESTADOS.cerca;
}
