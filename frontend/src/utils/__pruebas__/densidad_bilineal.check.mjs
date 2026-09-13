// Prueba de mesa del muestreo de densidad de `construirCandidatos`
// (workers/arbolesChunkWorker.js). Se ejecuta con `node` a secas:
//
//     node src/utils/__pruebas__/densidad_bilineal.check.mjs
//
// Réplica del indexado, no un import: el worker depende de APIs de hilo y lo
// que hay que blindar aquí es solo la aritmética.
//
// Qué defiende: la densidad se mide en una rejilla REJ x REJ por tesela. Si se
// lee por VECINO MÁS CERCANO, el valor es constante dentro de cada celda y
// salta en el borde — y todo lo que cuelga de la densidad (cuántas copas, de
// qué tamaño, si se funde, si hay sotobosque) hereda esa cuadrícula. Es lo
// que se reportó como "se ve todo muy cuadrado".
const REJ = 16;
const ANCHO = 256;

// Campo de prueba: una rampa diagonal, o sea densidad que crece de forma
// continua. Si el muestreo es correcto, lo que sale también es continuo.
const rejilla = new Float64Array(REJ * REJ);
for (let cy = 0; cy < REJ; cy++) {
    for (let cx = 0; cx < REJ; cx++) rejilla[cy * REJ + cx] = (cx + cy) / (2 * (REJ - 1));
}

const cercano = (px, py) => rejilla[
    Math.min(REJ - 1, ((py / ANCHO) * REJ) | 0) * REJ + Math.min(REJ - 1, ((px / ANCHO) * REJ) | 0)
];

const bilineal = (px, py) => {
    const fx = (px / ANCHO) * REJ - 0.5;
    const fy = (py / ANCHO) * REJ - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const en = (cx, cy) => rejilla[
        Math.min(REJ - 1, Math.max(0, cy)) * REJ + Math.min(REJ - 1, Math.max(0, cx))
    ];
    return (en(x0, y0) * (1 - tx) + en(x0 + 1, y0) * tx) * (1 - ty)
        + (en(x0, y0 + 1) * (1 - tx) + en(x0 + 1, y0 + 1) * tx) * ty;
};

// Salto máximo entre dos píxeles CONTIGUOS a lo largo de una fila. Con vecino
// más cercano hay un escalón del tamaño de un paso de celda; con bilineal, el
// cambio se reparte y el salto cae al orden de 1/ancho.
function saltoMaximo(muestrear) {
    let peor = 0;
    const y = ANCHO / 2;
    for (let x = 1; x < ANCHO; x++) {
        peor = Math.max(peor, Math.abs(muestrear(x, y) - muestrear(x - 1, y)));
    }
    return peor;
}

const saltoCercano = saltoMaximo(cercano);
const saltoBilineal = saltoMaximo(bilineal);
const pasoDeCelda = 1 / (2 * (REJ - 1)); // cuánto sube la rampa de una celda a la siguiente

console.log('salto maximo entre pixeles contiguos');
console.log(`  vecino mas cercano : ${saltoCercano.toFixed(5)}  (paso de celda = ${pasoDeCelda.toFixed(5)})`);
console.log(`  bilineal           : ${saltoBilineal.toFixed(5)}`);
console.log(`  mejora             : ${(saltoCercano / saltoBilineal).toFixed(1)}x menos escalon`);
console.log(saltoCercano > pasoDeCelda * 0.9 ? '  OK: el cercano SI escalona (como se esperaba)' : '  FALLA: el caso base no reproduce el defecto');
console.log(saltoBilineal < pasoDeCelda * 0.15 ? '  OK: el bilineal NO escalona' : '  FALLA: el bilineal sigue escalonando');

// Y no debe inventar: nada fuera del rango del campo original.
let mn = Infinity; let mx = -Infinity;
for (let y = 0; y < ANCHO; y += 3) {
    for (let x = 0; x < ANCHO; x += 3) {
        const v = bilineal(x, y);
        mn = Math.min(mn, v); mx = Math.max(mx, v);
    }
}
const rmn = Math.min(...rejilla); const rmx = Math.max(...rejilla);
console.log(`rango original [${rmn.toFixed(3)}, ${rmx.toFixed(3)}] -> bilineal [${mn.toFixed(3)}, ${mx.toFixed(3)}]`);
console.log(mn >= rmn - 1e-9 && mx <= rmx + 1e-9 ? '  OK: no inventa valores fuera del dato' : '  FALLA: se sale del rango');
