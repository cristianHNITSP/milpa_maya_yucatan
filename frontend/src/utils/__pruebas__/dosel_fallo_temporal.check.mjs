// Un chunk que NO se pudo traer no es un chunk vacío.
//
// Reportado: "si queda vacío por alguna circunstancia esas capas, que el
// worker pueda verificarlo y llenar solo". La causa: red caída / tope / fetch
// roto caían en `null` = "fuera de cobertura", vacío definitivo, guardado en
// IndexedDB. Ahora lo temporal es `FALLO_TEMPORAL` → provisional → reintento.
import { strict as assert } from 'node:assert';
import fs from 'node:fs';

const sup = fs.readFileSync(new URL('../doselSuperficie.js', import.meta.url), 'utf8');
const worker = fs.readFileSync(new URL('../../workers/arbolesChunkWorker.js', import.meta.url), 'utf8');
const datos = fs.readFileSync(new URL('../arbolesDatos.js', import.meta.url), 'utf8');
const cache = fs.readFileSync(new URL('../arbolesCachePersistente.js', import.meta.url), 'utf8');

// 1. La superficie distingue "no hay" de "no llegó".
assert(/export const FALLO_TEMPORAL = Symbol/.test(sup), 'existe el sentinela');
assert(/navigator\.onLine === false\) return FALLO_TEMPORAL/.test(sup), 'sin red = temporal, no vacío');
assert(/t === TIEMPO_AGOTADO \? FALLO_TEMPORAL/.test(sup), 'tope agotado = temporal');
assert(/if \(tile === FALLO_TEMPORAL\) \{\s*\/\/[^\n]*\n\s*ancestrosCrudos\.delete\(clave\)/.test(sup), 'lo temporal NO se cachea en el worker');
assert(/if \(base === FALLO_TEMPORAL\) return FALLO_TEMPORAL/.test(sup), 'alturasDoselCrudas lo propaga');

// 2. El worker lo devuelve provisional, no definitivo.
assert(/if \(sup === FALLO_TEMPORAL\) return \{ elegidos: \[\], quitados: 0, provisional: true/.test(worker));
assert(/if \(sup === FALLO_TEMPORAL\) throw new Error/.test(worker), 'el tinte lanza, no devuelve vacío');

// 3. El hilo principal: fallo del worker = provisional, y la vista se reintenta.
assert(/vacio\.provisional = true;\s*return vacio;/.test(datos), 'worker caído → provisional');
assert(/if \(r\.provisional\) elevacionCompleta = false;/.test(datos), 'provisional deja la vista incompleta → reintento');
assert(/if \(calculado && !calculado\.provisional\) guardarChunk/.test(datos), 'provisional no se persiste');

// 4. Y la caché persistente tira lo envenenado.
// ≥ 17 y no == 17: lo que importa es que lo guardado ANTES de la 17 se tire;
// versiones posteriores (18: `rango` por árbol) lo siguen cumpliendo.
assert(Number(cache.match(/const VERSION = (\d+);/)?.[1]) >= 17, 'versión nueva de caché');

console.log('dosel_fallo_temporal: OK — lo que no llegó se vuelve a pedir; no se guarda como vacío');
