// Genera los modelos GLB de las especies de árbol a partir de EZ-Tree
// (https://github.com/dgreenheck/ez-tree, MIT), fuera del runtime de la app.
//
// ── Por qué fuera del runtime ───────────────────────────────────────────────
//
// Se midió importando EZ-Tree en el bundle de la app: pasó de 3 969 KB a
// 8 066 KB, y en gzip de 1 063 KB a 4 051 KB. Los 46 KB de código pesan nada;
// lo que pesa son 20 texturas embebidas en base64, que además no comprimen.
// Cuatro megas de payload extra en una app que corre en móvil vía Capacitor
// no se pagan por unos árboles. Así que EZ-Tree vive en `devDependencies`,
// nunca se importa desde `src/`, y lo único que llega a la app son los GLB
// que este script produce.
//
// ── Por qué con navegador y no con Node a secas ─────────────────────────────
//
// EZ-Tree carga sus texturas al construirse y necesita `document`; en Node
// puro truena con "document is not defined" (comprobado). En vez de montar un
// jsdom, se ejecuta en el Chromium que el proyecto ya tiene por Playwright,
// sirviendo los módulos desde el servidor de desarrollo de Vite — que ya sabe
// resolver `node_modules` y las importaciones bare.
//
// ── Uso ─────────────────────────────────────────────────────────────────────
//
//     node scripts/generar_especies.mjs
//
// No hace falta tener `npm run dev` arriba: el script levanta su PROPIO
// servidor de Vite y lo apaga al terminar. Y tiene que ser el suyo — el
// servidor de desarrollo del proyecto corre dentro de Docker, en `/app`, con
// su propio `node_modules`, así que no ve el EZ-Tree instalado en el host.
//
// Salida: src/assets/arboles/especies/<clave>.glb
//
// ── Cómo afinar una especie ─────────────────────────────────────────────────
//
// Los parámetros de abajo son un punto de partida, NO un resultado aprobado.
// El flujo pensado es el contrario del que veníamos usando (yo ajusto a
// ciegas y mando capturas): se abre https://www.eztree.dev/, se mueve lo que
// haga falta viéndolo en vivo, se copia el JSON de parámetros que da el
// editor, y se pega aquí. El criterio estético lo pone quien mira, no quien
// escribe el código.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SALIDA = resolve(AQUI, '../src/assets/arboles/especies');

// ── Las especies vienen de los JSON exportados por el usuario ──────────────
//
// `scripts/especies/preset-N.json` son los parámetros que el usuario afinó a
// mano en https://www.eztree.dev/ viendo el resultado en vivo. La forma la
// decide quien mira; este script solo la lleva a un presupuesto que se pueda
// dibujar miles de veces.
//
// ── El presupuesto, y de dónde sale ────────────────────────────────────────
//
// Los presets del editor vienen a máxima calidad — `sections: 12`,
// `segments: 12`, `children: {7,4,3}` con 3 niveles — porque están pensados
// para mirar UN árbol de cerca. Medido, eso da entre 20 000 y 42 000
// triángulos por árbol. Aquí se dibujan miles a la vez.
//
// Qué manda, comprobado subiendo y bajando cada perilla por separado:
//   1. `branch.levels`  — cada nivel MULTIPLICA las ramas por `children`. Es
//      el de mayor efecto con diferencia: de 3 a 2 niveles bajó una especie
//      de 39 392 a 5 498 triángulos.
//   2. `branch.children` — cuántas ramas salen de cada nodo.
//   3. `branch.segments` — lados de cada anillo del tubo. Es la "reducción de
//      sección transversal": grueso abajo, casi plano en las puntas, donde el
//      follaje lo tapa y nadie nota que no es redondo.
//   4. `branch.sections` — anillos a lo largo de la rama (la curvatura).
//   5. `leaves.count` — el que MENOS importa, contra lo que parece: con 24
//      hojas a 2 triángulos, las hojas son 48 de 25 000. El 99.8 % es corteza.
//
// `NIVELES` por perfil: LOD0 conserva los 3 niveles del preset para el primer
// plano; LOD1 baja a 2 para la distancia media. No se usa meshoptimizer: es
// más barato y más limpio generar directamente con menos ramas que decimar
// una malla ya construida.
const PERFILES = {
    lod0: { levels: null, sections: [8, 5, 4, 3], segments: [7, 5, 4, 3], children: [5, 3, 2] },
    // `children` a [3,2,2] y no [4,3,2]: medido, una especie cuyo preset ya
    // venía con `levels: 2` no ganaba nada del recorte de niveles y su LOD1
    // se quedaba en el 72 % del LOD0 — o sea que apenas era un LOD. Con menos
    // ramas por nodo, el recorte funciona para todas.
    lod1: { levels: 2, sections: [4, 3, 3, 3], segments: [4, 3, 3, 3], children: [3, 2, 2] },
};

// Las seis especies, con el papel que juega cada una. El nombre del archivo
// de origen es el que dio el editor; el papel lo decide dónde se siembra.
const ESPECIES = {
    'selva-1': { preset: 'preset-0', nota: 'Selva mediana, ejemplar tipo.' },
    'selva-2': { preset: 'preset-1', nota: 'Selva mediana, copa más abierta.' },
    'selva-3': { preset: 'preset-2', nota: 'Segundo estrato, más bajo y ramificado.' },
    'selva-4': { preset: 'preset-3', nota: 'Variante de silueta, para romper la repetición.' },
    'palma': { preset: 'preset-4', nota: 'Perenne (evergreen), porte distinto al resto.' },
    'flamboyan': { preset: 'preset-5', nota: 'Ornamental urbano: copa ancha y aparasolada.' },
};

// Todo el trabajo pesado corre DENTRO de la página: importar EZ-Tree, generar
// y exportar. Aquí fuera solo se recibe el binario y se escribe a disco.
async function generarEnPagina(page, clave, especie, parametros, perfil) {
    return page.evaluate(async ({ clave: k, especie: e, params: pr, perfil: pf }) => {
        // Vía el puente de `src/__autoria/eztree.js`, NO por `/node_modules/`
        // directo: el bundle de EZ-Tree importa `three` como especificador
        // bare, y un módulo servido en crudo no lo resuelve en el navegador.
        // Pasando por un archivo de `src/`, Vite reescribe esas importaciones.
        const { Tree, TreePreset, GLTFExporter, MeshStandardMaterial } = await import('/src/__autoria/eztree.js');

        const arbol = new Tree();
        // ── Base válida primero, geometría del usuario encima ────────────
        //
        // El JSON del editor trae las TEXTURAS serializadas dentro
        // (`bark.maps.color`, `leaves.map`) y, copiado tal cual, EZ-Tree
        // truena con "Cannot read properties of undefined (reading 'ao')":
        // espera el juego completo de mapas y el export solo trae algunos.
        //
        // Da igual, porque las texturas se tiran de todos modos más abajo
        // (la app pone las suyas). Así que se parte de un preset de la
        // librería —que sí tiene los mapas completos y consistentes— y se
        // encima SOLO lo que define la forma: semilla, tipo, ramificación y
        // los números de la hoja. Nada de `maps`/`map`.
        arbol.options.copy(TreePreset['Ash Medium']);
        // Lista BLANCA, no negra. Se intentó primero excluir las claves de
        // textura y seguía fallando: `bark.type` del editor ("Bark001") y
        // `leaves.type` nombran juegos de mapas que la instancia recién
        // creada no tiene cargados, y EZ-Tree los busca al generar. Con una
        // lista blanca se copia solo lo que es forma y no queda ninguna
        // referencia a texturas del editor.
        const encimar = (destino, origen) => {
            for (const [k, v] of Object.entries(origen ?? {})) {
                if (v && typeof v === 'object' && !Array.isArray(v)) {
                    if (destino[k] && typeof destino[k] === 'object') encimar(destino[k], v);
                } else if (typeof v !== 'object' || v === null) {
                    destino[k] = v;
                }
            }
        };
        arbol.options.seed = pr.seed ?? arbol.options.seed;
        arbol.options.type = pr.type ?? arbol.options.type;
        encimar(arbol.options.branch, pr.branch);
        // De la hoja, solo los NÚMEROS: cuántas, de qué tamaño, en qué
        // ángulo y desde dónde. Ni `type` ni `map` — la silueta de la hoja la
        // pone la app con sus propias texturas (`hoja-selva.png` y
        // `flor-flamboyan.png`).
        for (const k of ['angle', 'count', 'start', 'size', 'sizeVariance', 'alphaTest']) {
            if (pr.leaves?.[k] !== undefined) arbol.options.leaves[k] = pr.leaves[k];
        }
        // ── Presupuesto ──────────────────────────────────────────────────
        //
        // Se recorta SIN tocar lo que da carácter (semilla, ángulos, fuerzas,
        // tipo de hoja): solo la resolución de la malla y cuántas ramas.
        const b = arbol.options.branch;
        if (pf.levels !== null) b.levels = Math.min(b.levels, pf.levels);
        for (let i = 0; i < 4; i++) {
            if (b.sections && b.sections[i] !== undefined) {
                b.sections[i] = Math.min(b.sections[i], pf.sections[i]);
            }
            if (b.segments && b.segments[i] !== undefined) {
                b.segments[i] = Math.min(b.segments[i], pf.segments[i]);
            }
            if (b.children && b.children[i] !== undefined && pf.children[i] !== undefined) {
                b.children[i] = Math.min(b.children[i], pf.children[i]);
            }
        }
        arbol.generate();

        // ── Se exporta GEOMETRÍA, no texturas ────────────────────────────
        //
        // Con los materiales de EZ-Tree tal cual, cada GLB salía de 7 MB:
        // el exportador embebe las texturas de corteza y hoja dentro del
        // archivo, una copia por especie. Siete especies serían ~49 MB de
        // recursos para una app móvil, y encima repitiendo la misma corteza
        // siete veces.
        //
        // La app ya tiene sus propias texturas (utils/arbolesFollaje.js),
        // compartidas entre TODAS las instancias y cargadas una sola vez. Lo
        // único que hace falta de aquí es la forma. Se sustituye cada
        // material por uno liso que conserva el color y de qué lado se ve,
        // que es lo que el runtime necesita para saber qué es corteza y qué
        // es hoja.
        arbol.traverse((o) => {
            if (!o.isMesh || !o.material) return;
            const viejo = Array.isArray(o.material) ? o.material[0] : o.material;
            // El NOMBRE del material es lo que la app usa para saber qué
            // textura suya ponerle: `hoja` -> texturaHoja()/texturaFlor(),
            // `corteza` -> texturaCorteza(). Se decide por `alphaTest`, que
            // en EZ-Tree solo lo llevan las hojas (recorte binario).
            const esHoja = (viejo.alphaTest ?? 0) > 0;
            o.material = new MeshStandardMaterial({
                color: viejo.color ? viejo.color.clone() : 0x8a8a8a,
                side: viejo.side,
                alphaTest: viejo.alphaTest ?? 0,
                name: esHoja ? 'hoja' : 'corteza',
            });
        });

        let triangulos = 0;
        arbol.traverse((o) => {
            if (!o.isMesh) return;
            const g = o.geometry;
            triangulos += (g.index ? g.index.count : g.attributes.position.count) / 3;
        });

        const glb = await new Promise((ok, mal) => {
            new GLTFExporter().parse(arbol, ok, mal, { binary: true });
        });
        // ArrayBuffer no cruza `evaluate`: se devuelve como arreglo normal.
        return { clave: k, bytes: [...new Uint8Array(glb)], triangulos: Math.round(triangulos) };
    }, { clave, especie, params: parametros, perfil });
}

// Servidor propio, efímero, en el `node_modules` del host. `port: 0` deja
// que el sistema elija uno libre, así no choca con el de desarrollo.
const servidor = await createServer({
    root: resolve(AQUI, '..'),
    logLevel: 'error',
    server: { port: 0, host: '127.0.0.1' },
});
await servidor.listen();
const url = servidor.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${servidor.config.server.port}`;

const navegador = await chromium.launch();
const pagina = await navegador.newPage();
const errores = [];
pagina.on('pageerror', (e) => errores.push(e.message));
await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

// Primer import fuera del bucle: el primero dispara la transformación de
// Vite (y la descarga del bundle de EZ-Tree), y hacerlo dentro del bucle
// hacía fallar la primera especie por contexto destruido.
await pagina.evaluate(() => import('/src/__autoria/eztree.js'));

await mkdir(SALIDA, { recursive: true });
const resumen = [];
for (const [clave, especie] of Object.entries(ESPECIES)) {
    const ruta = resolve(AQUI, 'especies', `${especie.preset}.json`);
    let parametros;
    try {
        parametros = JSON.parse(await readFile(ruta, 'utf8'));
    } catch {
        resumen.push({ clave, error: `no se pudo leer ${ruta}` });
        continue;
    }
    for (const [nivel, perfil] of Object.entries(PERFILES)) {
        const nombre = `${clave}.${nivel}`;
        try {
            const r = await generarEnPagina(pagina, clave, especie, parametros, perfil);
            await writeFile(resolve(SALIDA, `${nombre}.glb`), Buffer.from(r.bytes));
            resumen.push({ clave: nombre, triangulos: r.triangulos, kb: Math.round(r.bytes.length / 1024) });
        } catch (err) {
            resumen.push({ clave: nombre, error: String(err).slice(0, 160) });
        }
    }
}
await navegador.close();
await servidor.close();

console.log(`Salida: ${SALIDA}`);
for (const r of resumen) {
    if (r.error) console.log(`  ${r.clave.padEnd(18)} FALLO  ${r.error}`);
    else console.log(`  ${r.clave.padEnd(18)} ${String(r.triangulos).padStart(7)} tris  ${String(r.kb).padStart(6)} KB`);
}
if (errores.length) console.log('Errores de página:', errores.slice(0, 3).join(' | '));
