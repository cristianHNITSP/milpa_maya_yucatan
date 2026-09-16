// Miniaturas de parcela: los árboles se aplastan bajo la malla igual que en el
// detalle, y la captura espera a que termine la animación.
//
// Reportado con captura: en la tarjeta de una parcela con goteo, los árboles de
// pie encima de la malla. Dos causas: la regla excluía a la miniatura
// (`!capturable`), y la espera de MapView llamaba `capa.creciendoOMuriendo?.()`
// sobre una capa que no tenía ese método — `undefined`, espera nula, captura con
// los árboles a medio crecer o aplastar.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const mapView = readFileSync(join(raiz, 'components/MapView.jsx'), 'utf8');
const capa = readFileSync(join(raiz, 'utils/arbolesCapa3d.js'), 'utf8');

assert(/\n {4}creciendoOMuriendo\(\) \{/.test(capa), 'CapaArboles3D define creciendoOMuriendo()');
assert(mapView.includes('capa.creciendoOMuriendo'), 'MapView espera a creciendoOMuriendo antes de avisar vegetación lista');
const regla = mapView.slice(mapView.indexOf('const hayQueDespejar'), mapView.indexOf('const anillo = cerrado && hayQueDespejar'));
assert(regla.length > 0 && !regla.includes('capturable'), 'la miniatura sigue la misma regla de aplastado que el detalle');
assert(/trazadoRiego/.test(regla) && /celdasPintadas\?\.length/.test(regla) && /rejilla\?\.length/.test(regla),
    'se aplasta con riego, con celdas (array) o con la malla debajo');
assert(!/celdasPintadas\?\.features/.test(regla), 'celdasPintadas es un array, no un FeatureCollection');
console.log('miniatura_aplastado: OK');
