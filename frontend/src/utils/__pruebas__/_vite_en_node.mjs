// Registro para ejecutar pruebas de Node contra los MÓDULOS REALES del motor,
// en vez de espejos copiados a mano que se desincronizan en silencio.
//
//   node --import ./src/utils/__pruebas__/_vite_en_node.mjs <prueba>.check.mjs
//
// Hace en Node las dos cosas que Vite hace al servir el código y que Node no:
//   · resolver imports sin extensión (`'./relieveConfig'` → `relieveConfig.js`)
//   · dar un `import.meta.env` (modo prueba: DEV, no PROD)
import { registerHooks, createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.__VITE_ENV__ = { DEV: true, PROD: false, MODE: 'test', BASE_URL: '/' };

// maplibre-gl es UMD: Node no ve sus exportaciones con nombre
// (`import { MercatorCoordinate } from 'maplibre-gl'` falla). Se sirve un
// puente que lo carga con `require` y las re-exporta.
const requerir = createRequire(import.meta.url);
const PUENTE_MAPLIBRE = `data:text/javascript,${encodeURIComponent(`
import { createRequire } from 'node:module';
const m = createRequire(${JSON.stringify(import.meta.url)})('maplibre-gl');
export default m;
export const { ${Object.keys(requerir('maplibre-gl')).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k)).join(', ')} } = m;
`)}`;

registerHooks({
    resolve(especificador, contexto, siguiente) {
        if (especificador === 'maplibre-gl') return { url: PUENTE_MAPLIBRE, shortCircuit: true };
        const relativo = especificador.startsWith('./') || especificador.startsWith('../');
        if (relativo && contexto.parentURL && !/\.[cm]?[jt]sx?(\?.*)?$/.test(especificador)) {
            const base = fileURLToPath(new URL(especificador, contexto.parentURL));
            for (const ext of ['.js', '.jsx', '/index.js']) {
                if (existsSync(base + ext)) return siguiente(pathToFileURL(base + ext).href, contexto);
            }
        }
        return siguiente(especificador, contexto);
    },
    load(url, contexto, siguiente) {
        const r = siguiente(url, contexto);
        if (url.includes('/node_modules/') || !url.startsWith('file:')) return r;
        const fuente = r.source?.toString?.();
        if (!fuente || !fuente.includes('import.meta.env')) return r;
        return { ...r, source: fuente.replaceAll('import.meta.env', 'globalThis.__VITE_ENV__') };
    },
});
