// La cobertura de fuera del dato propio (utils/coberturaGlobal.js) solo se
// pide donde hace falta, y se tiñe con los colores de dentro.
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs src/utils/__pruebas__/cobertura_global.check.mjs
import { lugarDeTesela } from '../coberturaGlobal.js';
import { tintarCoberturaGlobal, CLASES_USO_SUELO } from '../tintesRaster.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const tesela = (lng, lat, z) => {
    const n = 2 ** z;
    const φ = (lat * Math.PI) / 180;
    return [z, Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(φ) + 1 / Math.cos(φ)) / Math.PI) / 2) * n)];
};
// Los límites reales de 31_usosuelo.pmtiles / 31_dosel.pmtiles.
const PROPIA = [-91.4, 18.7, -86.5, 22.6];

assert(lugarDeTesela(...tesela(-89.62, 20.97, 12), PROPIA) === 'dentro', 'Mérida: hay dato propio, no se pide');
assert(lugarDeTesela(...tesela(-89.8, 19.5, 12), PROPIA) === 'dentro', 'norte de Campeche: el archivo propio también lo cubre');
assert(lugarDeTesela(...tesela(-89.6, 18.0, 12), PROPIA) === 'fuera', 'Calakmul sur: fuera del archivo propio');
assert(lugarDeTesela(...tesela(-89.6, 18.7, 12), PROPIA) === 'borde', 'la tesela que corta 18.7° es borde');
assert(lugarDeTesela(...tesela(-89.6, 20.0, 6), PROPIA) === 'borde', 'a z6 la península cruza el borde');
assert(lugarDeTesela(...tesela(-89.6, 20.0, 12), null) === 'fuera', 'sin cabecera no se omite nada');
console.log('OK: dentro / fuera / borde del dato propio');

// Tinte: pastizal (11) con el color de dentro; agua (1) transparente;
// árboles (2) con el tono de copa alta y opacidad tope (medido en el borde).
const px = new Uint8ClampedArray([11, 11, 11, 255, 1, 1, 1, 255, 2, 2, 2, 255]);
tintarCoberturaGlobal(px, 'natural');
assert(px[0] === CLASES_USO_SUELO[30].color[0] && px[3] > 0, 'el pastizal debe llevar el color de dentro');
assert(px[7] === 0, 'el agua debe quedar transparente');
assert(px[11] === 120, 'los árboles deben ir a la opacidad tope del dosel natural');
console.log('cobertura_global.check.mjs: OK');
