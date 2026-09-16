// Prueba del motor de árboles en un NAVEGADOR REAL (Chromium + SwiftShader).
//
// Lo que las pruebas de Node no pueden ver: shaders, búferes de instancias,
// pérdida de contexto WebGL, y la cadena completa MapLibre → remuestreo →
// workers → capa. Dos fases:
//
//   1. capa_arboles.html  — la capa sola con puntos sintéticos: cada banda usa
//      sus piezas, sin avisos de WebGL, restauración de contexto limpia, coste
//      de reconstrucción por cuadro.
//   2. cadena_arboles.html — mapa real y dosel real: zoom, giro, paneo; bandas,
//      tamaños de árbol en pantalla y consola sin errores.
//   3. recorrido — gestos como los del usuario (paneo, cambio de nivel, giro,
//      alejar continuo): zonas con bosque que se quedan vacías tras soltar,
//      árboles que mueren en pantalla y renacen (la "capa moribunda"), árboles
//      apilados, y la cámara quieta sin recambio.
//
// Requiere el backend de desarrollo en :5000 (sirve los .pmtiles) para la fase
// 2. Arranca su propio Vite en un puerto libre. Deja capturas en
// $TMPDIR/simdes-arboles-navegador/.
//
//   npm run pruebas:navegador
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const PUERTO = 5199;
const BASE = `http://127.0.0.1:${PUERTO}/src/utils/__pruebas__/navegador`;
const SALIDA = path.join(os.tmpdir(), 'simdes-arboles-navegador');
fs.mkdirSync(SALIDA, { recursive: true });

let fallas = 0;
const ok = (m) => console.log(`OK: ${m}`);
const falla = (m) => { fallas++; console.log(`✗ FALLÓ: ${m}`); };
const comprobar = (c, m) => (c ? ok(m) : falla(m));

async function esperarVite() {
    for (let i = 0; i < 60; i++) {
        try { const r = await fetch(`${BASE}/capa_arboles.html`); if (r.ok) return true; } catch { /* aún no */ }
        await new Promise((r) => setTimeout(r, 500));
    }
    return false;
}

(async () => {
    let vite = null;
    if (!(await fetch(`${BASE}/capa_arboles.html`).then((r) => r.ok).catch(() => false))) {
        vite = spawn('npx', ['vite', '--port', String(PUERTO), '--strictPort', '--host', '127.0.0.1'], { cwd: RAIZ, stdio: 'ignore' });
        if (!(await esperarVite())) { console.log('No arrancó Vite'); process.exit(2); }
    }
    if (process.env.SOLO_ALMACEN) {
        const nav = await chromium.launch();
        try { await faseAlmacen(nav); } finally { await nav.close(); if (vite) vite.kill(); }
        console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
        process.exit(fallas ? 1 : 0);
    }
    if (process.env.SOLO_TACTIL || process.env.SOLO_RECORRIDO) {
        const nav = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        try { await (process.env.SOLO_TACTIL ? faseTactil(nav) : faseRecorrido(nav)); } finally { await nav.close(); if (vite) vite.kill(); }
        console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
        process.exit(fallas ? 1 : 0);
    }
    if (process.env.SOLO_PARCELA) {
        const nav = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        try { await faseParcela(nav); await faseDibujo(nav); } finally { await nav.close(); if (vite) vite.kill(); }
        console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
        process.exit(fallas ? 1 : 0);
    }
    if (process.env.SOLO_COLOR) {
        try { await faseColor(); } finally { if (vite) vite.kill(); }
        console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
        process.exit(fallas ? 1 : 0);
    }
    if (process.env.SOLO_PUENTES) {
        const nav = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
        try { await fasePuentes(nav); } finally { await nav.close(); if (vite) vite.kill(); }
        console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
        process.exit(fallas ? 1 : 0);
    }
    const navegador = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        await faseCapa(navegador);
        if (!process.env.SOLO_CAPA) await faseCadena(navegador);
        if (!process.env.SOLO_CAPA) await faseRecorrido(navegador);
        if (!process.env.SOLO_CAPA) await fasePuentes(navegador);
        if (!process.env.SOLO_CAPA) await faseTactil(navegador);
        if (!process.env.SOLO_CAPA) await faseAlmacen(navegador);
        if (!process.env.SOLO_CAPA) await faseParcela(navegador);
        if (!process.env.SOLO_CAPA) await faseDibujo(navegador);
        if (!process.env.SOLO_CAPA) await faseColor();
    } finally {
        await navegador.close();
        if (vite) vite.kill();
    }
    console.log(fallas ? `\n${fallas} comprobaciones fallaron` : '\nprueba-arboles-navegador: OK');
    process.exit(fallas ? 1 : 0);
})();

async function faseCapa(navegador) {
    console.log('── Fase 1: la capa sola ──');
    const pagina = await navegador.newPage({ viewport: { width: 1200, height: 720 } });
    const consola = [];
    pagina.on('console', (m) => consola.push(`[${m.type()}] ${m.text()}`));
    pagina.on('pageerror', (e) => consola.push(`[pageerror] ${e.message}`));
    await pagina.goto(`${BASE}/capa_arboles.html`);
    await pagina.waitForFunction(() => window.__listo, null, { timeout: 30000 });

    // La espera de "vegetación lista" (miniaturas) pregunta a la capa si queda
    // algo animándose. El método no existía y la miniatura se capturaba con
    // los árboles a medio crecer o de pie sobre la malla.
    {
        const r = await pagina.evaluate(async () => {
            const c = window.__capa;
            c.actualizarArboles([]);
            const pts = window.__puntos({ n: 125, banda: 'M' });
            c.actualizarArboles(pts);
            const naciendo = c.creciendoOMuriendo();
            await new Promise((res) => setTimeout(res, 900));
            const quietos = c.creciendoOMuriendo();
            const lng = pts.map((t) => t.lng); const lat = pts.map((t) => t.lat);
            const [o, e, s2, n] = [Math.min(...lng) - 1e-4, Math.max(...lng) + 1e-4, Math.min(...lat) - 1e-4, Math.max(...lat) + 1e-4];
            c.aplastarDentroDe([[o, s2], [e, s2], [e, n], [o, n]]);
            const aplastando = c.creciendoOMuriendo();
            await new Promise((res) => setTimeout(res, 700));
            const aplastados = c.creciendoOMuriendo();
            c.aplastarDentroDe(null);
            await new Promise((res) => setTimeout(res, 700));
            return { naciendo, quietos, aplastando, aplastados };
        });
        comprobar(r.naciendo && !r.quietos && r.aplastando && !r.aplastados,
            `creciendoOMuriendo(): naciendo ${r.naciendo}, asentados ${r.quietos}, aplastando ${r.aplastando}, aplastados ${r.aplastados}`);
    }

    // Crecer, encoger y achatar por inclinación los anima el SHADER: medio
    // crecido tapa menos que asentado, y mientras dura no se reescribe
    // ninguna instancia (antes, una reconstrucción completa por cuadro:
    // 10.7 s de 34 s de hilo principal en `bufferSubData`, perfilado).
    for (const [banda, dist, alt] of [['C', 140, 60], ['M', 380, 160]]) {
        const r = await pagina.evaluate(async ([b, d, a]) => {
            const c = window.__capa; const gl = window.__gl;
            const m = window.__matriz(d, a, 45);
            const tapa = () => {
                for (let i = 0; i < 2; i++) window.__dibujar(m);
                const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
                const px = new Uint8Array(w * h * 4);
                gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
                let k = 0;
                for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 222) + Math.abs(px[i + 1] - 230) + Math.abs(px[i + 2] - 207) >= 12) k++;
                return k / (w * h);
            };
            const orig = c._reconstruirInstancias.bind(c);
            let reconstrucciones = 0;
            c._reconstruirInstancias = (p) => { reconstrucciones++; return orig(p); };
            c.actualizarArboles([]);
            const pts = window.__puntos({ n: 125, banda: b });
            c.actualizarArboles(pts);
            const inicio = reconstrucciones;
            // ── Medir el crecimiento sin echarlo a suertes ──────────────
            //
            // El crecimiento dura 450 ms (DURACION_VIDA_MS) y lo lleva la GPU.
            // La primera versión lo muestreaba con `setTimeout(120)`: con
            // render por software ese temporizador puede despertar pasada la
            // animación entera, y entonces la muestra sale ya asentada. La
            // MISMA comprobación, sin tocar el motor, dio 10.48 %, 14.02 %,
            // 15.95 %, 16.37 % y 17.00 % en cinco corridas, con el listón en
            // 15.30 %: un fallo a cara o cruz que no decía nada.
            //
            // Ahora la muestra se toma EN EL ACTO, sin ceder el hilo, y se
            // guarda cuánto tiempo real había pasado desde que se metieron
            // los árboles. En la banda de cerca son 125 mallas de detalle y
            // construirlas puede costar por sí solo más de esos 450 ms —ahí
            // no hay animación que medir, y la prueba lo dice en vez de
            // fallar. Lo que sí se exige SIEMPRE es lo que de verdad se está
            // probando: cero reconstrucciones en CPU durante la animación.
            const t0 = performance.now();
            let medio = tapa();
            const msPrimera = performance.now() - t0;
            for (let i = 0; i < 3; i++) {
                await new Promise((res) => requestAnimationFrame(res));
                medio = Math.min(medio, tapa());
            }
            const durante = reconstrucciones - inicio;
            await new Promise((res) => setTimeout(res, 600));
            const lleno = tapa();
            c.ajustarDetallePorInclinacion(0);
            await new Promise((res) => setTimeout(res, 700));
            const picado = tapa();
            c.ajustarDetallePorInclinacion(60);
            await new Promise((res) => setTimeout(res, 700));
            c._reconstruirInstancias = orig;
            return { medio, lleno, picado, durante, msPrimera, error: gl.getError() };
        }, [banda, dist, alt]);
        // `lleno > 0` en vez de `medio > 0`: lo que se comprueba es que los
        // árboles LLEGAN a verse. La muestra de arranque es justo la que
        // puede valer 0 —el árbol todavía no ha crecido nada—, y exigirle que
        // fuera mayor que cero era pedirle lo contrario de lo que mide.
        const medible = r.msPrimera < 450; // ver la nota del muestreo, arriba
        comprobar(r.error === 0 && r.lleno > 0.005 && r.durante === 0
                  && (!medible || r.medio < r.lleno * 0.9),
            `banda ${banda}: ${medible
                ? `creciendo en la GPU tapa ${(r.medio * 100).toFixed(2)} % y asentado ${(r.lleno * 100).toFixed(2)} %`
                : `asentado ${(r.lleno * 100).toFixed(2)} % (el crecimiento no es medible aquí: construir la banda costó ${r.msPrimera.toFixed(0)} ms, más que los 450 de la animación)`
            }, con ${r.durante} reconstrucciones durante la animación (debe ser 0), gl.getError()=${r.error}`);
        comprobar(r.picado < r.lleno * 0.95,
            `banda ${banda}: en picado el achatado (uniforme) baja lo tapado de ${(r.lleno * 100).toFixed(2)} % a ${(r.picado * 100).toFixed(2)} %`);
    }

    for (const [banda, dist, alt] of [['D', 70, 30], ['C', 140, 60], ['M', 380, 160], ['L', 900, 380], ['P', 1600, 700]]) {
        const r = await pagina.evaluate(async ([b, d, a]) => {
            window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b }));
            await new Promise((res) => setTimeout(res, 700));
            window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b }));
            const m = window.__matriz(d, a, 45);
            for (let i = 0; i < 3; i++) window.__dibujar(m);
            const gl = window.__gl;
            // Lectura del lienzo en el mismo turno del dibujo: qué fracción
            // tapa el bosque y de qué color medio. Atrapa copas negras o
            // blancas (los dos fallos de los sprites viejos) y un impostor que
            // no pinta nada.
            const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
            const px = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
            let n = 0; let sr = 0; let sg = 0; let sb = 0;
            for (let i = 0; i < px.length; i += 4) {
                if (Math.abs(px[i] - 222) + Math.abs(px[i + 1] - 230) + Math.abs(px[i + 2] - 207) < 12) continue;
                n++; sr += px[i]; sg += px[i + 1]; sb += px[i + 2];
            }
            const niveles = [...new Set(window.__capa._piezas.filter((x) => x.follaje.count > 0).map((x) => x.nivel))];
            return {
                error: gl.getError(), niveles, impostores: window.__capa._impostorGeo.instanceCount,
                tapado: n / (w * h), color: n ? [sr / n, sg / n, sb / n].map(Math.round) : [0, 0, 0],
            };
        }, [banda, dist, alt]);
        await pagina.screenshot({ path: path.join(SALIDA, `capa_${banda}.png`) });
        const geometria = banda === 'D' || banda === 'C';
        comprobar(r.error === 0 && (geometria
            ? r.niveles.length === 1 && r.niveles[0] === banda && r.impostores === 0
            : r.niveles.length === 0 && r.impostores === 125),
        `banda ${banda}: ${geometria ? `malla 3D ${r.niveles.join(',')}` : `impostores ${r.impostores}`} y gl.getError()=${r.error}`);
        const [cr, cg, cb] = r.color;
        comprobar(r.tapado > 0.002 && cg >= cr && cg >= cb && cg > 30 && cg < 235,
            `banda ${banda}: tapa ${(r.tapado * 100).toFixed(1)} % del lienzo con color medio rgb(${r.color.join(',')}) (verde, ni negro ni blanco)`);
    }
    // Mismo bosque y misma cámara, dibujado con geometría (C) y con impostor
    // (M): el impostor tiene que tapar lo mismo y con el mismo tono. Si tapa
    // menos, a lo lejos la selva se ve rala ("versiones 2D densas").
    for (const [desdeSur, bandaImp, dist, alt] of [[false, 'M', 260, 110], [true, 'M', 260, 110], [true, 'L', 800, 330]]) {
        const lado = `${desdeSur ? 'desde el sur' : 'desde el norte'} a ${dist} m (${bandaImp})`;
        const par = {};
        for (const banda of ['C', bandaImp]) {
            par[banda] = await pagina.evaluate(async ([b, sur, d, a]) => {
                const gl = window.__gl;
                window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b }));
                await new Promise((res) => setTimeout(res, 700));
                window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b }));
                window.__dibujar(window.__matriz(d, a, 45, sur));
                const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
                const px = new Uint8Array(w * h * 4);
                gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
                // Tapado: todo píxel que no es fondo. Tono: solo los del INTERIOR
                // de la copa (lejos del color de fondo). Si no, la geometría,
                // con antialias, promedia sus bordes con el fondo claro y a lo
                // lejos parece más clara de lo que es.
                let n = 0; let m = 0; let sr = 0; let sg = 0; let sb = 0;
                for (let i = 0; i < px.length; i += 4) {
                    const dif = Math.abs(px[i] - 222) + Math.abs(px[i + 1] - 230) + Math.abs(px[i + 2] - 207);
                    if (dif < 12) continue;
                    n++;
                    if (dif < 150) continue;
                    m++; sr += px[i]; sg += px[i + 1]; sb += px[i + 2];
                }
                return { tapado: n / (w * h), color: [sr / m, sg / m, sb / m].map(Math.round) };
            }, [banda, desdeSur, dist, alt]);
            await pagina.screenshot({ path: path.join(SALIDA, `capa_par_${banda}_${dist}_${desdeSur ? 'sur' : 'norte'}.png`) });
        }
        const imp = par[bandaImp];
        const razon = imp.tapado / par.C.tapado;
        const salto = Math.max(...par.C.color.map((c, i) => Math.abs(c - imp.color[i])));
        comprobar(razon > 0.8 && razon < 1.25,
            `misma cámara ${lado}: el impostor tapa ${(imp.tapado * 100).toFixed(2)} % contra ${(par.C.tapado * 100).toFixed(2)} % de la geometría (razón ${razon.toFixed(2)}, 0.8-1.25)`);
        comprobar(salto < 25,
            `misma cámara ${lado}: tono impostor rgb(${imp.color.join(',')}) contra geometría rgb(${par.C.color.join(',')}), salto ${salto} (tope 25)`);
    }

    // Cada especie del catálogo (selva, manglar y vegetación baja), en detalle
    // y como impostor: dibuja, sin errores de GL, y con color de planta.
    const catalogo = await pagina.evaluate(async () => {
        const { PERFILES } = await import('/src/utils/arbolesModelos.js');
        return PERFILES.map((p) => p.nombre);
    });
    for (let e = 5; e < catalogo.length; e++) {
        for (const [banda, dist, alt] of [['D', 45, 18], ['M', 300, 120]]) {
            const r = await pagina.evaluate(async ([esp, b, d, a]) => {
                const gl = window.__gl;
                window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b, especie: esp }));
                await new Promise((res) => setTimeout(res, 700));
                window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: b, especie: esp }));
                window.__dibujar(window.__matriz(d, a, 45, true));
                const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
                const px = new Uint8Array(w * h * 4);
                gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
                let n = 0;
                for (let i = 0; i < px.length; i += 4) {
                    if (Math.abs(px[i] - 222) + Math.abs(px[i + 1] - 230) + Math.abs(px[i + 2] - 207) >= 12) n++;
                }
                return { error: gl.getError(), tapado: n / (w * h) };
            }, [e, banda, dist, alt]);
            await pagina.screenshot({ path: path.join(SALIDA, `especie_${e}_${banda}.png`) });
            comprobar(r.error === 0 && r.tapado > 0.001,
                `${catalogo[e]} en banda ${banda}: tapa ${(r.tapado * 100).toFixed(2)} % del lienzo, gl.getError()=${r.error}`);
        }
    }

    const costes = await pagina.evaluate(async () => {
        const capa = window.__capa;
        const pts = window.__puntos({ n: 10800, banda: 'M', espaciado: 8 });
        capa.actualizarArboles(pts);
        await new Promise((r) => setTimeout(r, 800));
        const t = [];
        for (let k = 0; k < 15; k++) { const t0 = performance.now(); capa._reconstruirInstancias(pts); t.push(performance.now() - t0); }
        t.sort((a, b) => a - b);
        capa.actualizarArboles([]);
        return t[7];
    });
    comprobar(costes < 10, `reconstrucción por cuadro con 10 800 árboles: ${costes.toFixed(1)} ms (tope 10)`);

    const restauracion = await pagina.evaluate(async () => {
        const gl = window.__gl;
        const ext = gl.getExtension('WEBGL_lose_context');
        window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: 'C' }));
        ext.loseContext();
        await new Promise((r) => setTimeout(r, 300));
        ext.restoreContext();
        await new Promise((r) => setTimeout(r, 600));
        window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: 'C' }));
        await new Promise((r) => setTimeout(r, 700));
        window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: 'C' }));
        window.__dibujar(window.__matriz(140, 60, 45));
        const dibujadosC = window.__capa._piezas.reduce((a, p) => a + p.follaje.count, 0);
        window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: 'M' }));
        await new Promise((r) => setTimeout(r, 700));
        window.__capa.actualizarArboles(window.__puntos({ n: 125, banda: 'M' }));
        window.__dibujar(window.__matriz(380, 160, 45));
        return { error: gl.getError(), dibujados: dibujadosC + window.__capa._impostorGeo.instanceCount, atlas: !!window.__capa._atlas };
    });
    await pagina.screenshot({ path: path.join(SALIDA, 'capa_tras_restaurar.png'), timeout: 120000 });
    comprobar(restauracion.error === 0 && restauracion.dibujados >= 250 && restauracion.atlas,
        `tras perder y restaurar el contexto WebGL: ${restauracion.dibujados} árboles dibujados, gl.getError()=${restauracion.error}`);
    const avisosWebgl = consola.filter((l) => /WebGL:|INVALID_|pageerror|drawElementsInstanced/.test(l));
    comprobar(avisosWebgl.length === 0, `consola sin avisos de WebGL ni errores (${avisosWebgl.length}${avisosWebgl.length ? `: ${avisosWebgl[0]}` : ''})`);
    await pagina.close();
}

async function faseCadena(navegador) {
    console.log('── Fase 2: la cadena completa con dosel real ──');
    const hayBackend = await fetch(`http://127.0.0.1:${PUERTO}/api/relieve/31_dosel.pmtiles`, { headers: { Range: 'bytes=0-10' } })
        .then((r) => r.status === 206).catch(() => false);
    if (!hayBackend) { console.log('OMITIDA: el backend de desarrollo no sirve 31_dosel.pmtiles en :5000'); return; }

    const pagina = await navegador.newPage({ viewport: { width: 1280, height: 760 } });
    const consola = [];
    pagina.on('console', (m) => consola.push({ tipo: m.type(), texto: m.text() }));
    pagina.on('pageerror', (e) => consola.push({ tipo: 'pageerror', texto: e.message }));
    await pagina.goto(`${BASE}/cadena_arboles.html`);
    await pagina.waitForFunction(() => window.__listo, null, { timeout: 90000 });

    const vistas = () => consola.filter((l) => l.texto.includes('[perf][vista]')).map((l) => l.texto);
    const leerVista = (texto) => {
        const num = (re) => { const m = texto.match(re); return m ? m.slice(1).map(Number) : null; };
        return {
            puntos: num(/puntos=(\d+)/)?.[0],
            bandas: texto.match(/bandas=([\dDCMLP/]+)/)?.[1],
            px: num(/pxArbol=([\d.]+)\.\.([\d.]+)/),
        };
    };
    // Asentar = remuestrear hasta que una vista no lance trabajo nuevo
    // (`nuevos=0`). Comparar identidades antes de eso mide la CARGA, no el
    // gesto: la primera versión de esta prueba comparó a medio cargar y
    // atribuyó al zoom un 21 % de árboles que en realidad seguían llegando.
    const asentar = async () => {
        for (let k = 0; k < 20; k++) {
            await pagina.evaluate(() => window.__remuestrear());
            await new Promise((r) => setTimeout(r, 600));
            const ultima = vistas().at(-1) ?? '';
            if (/ nuevos=0 /.test(ultima)) break;
        }
        await pagina.evaluate(() => window.__remuestrear());
        return leerVista(vistas().at(-1) ?? '');
    };

    const pasos = [
        ['inicial z17 pitch 55', null],
        ['zoom 19', { zoom: 19 }],
        ['zoom 15', { zoom: 15 }],
        ['zoom 17 pitch 70', { zoom: 17, pitch: 70 }],
        ['giro 1 grado', { bearing: 21 }],
        ['zoom +0.1', { zoom: 17.1 }],
        ['paneo', { center: [-89.725, 21.103] }],
    ];
    let anterior = null;
    for (const [nombre, cambio] of pasos) {
        if (cambio) await pagina.evaluate((c) => window.__mapa.jumpTo(c), cambio);
        const v = await asentar();
        await pagina.screenshot({ path: path.join(SALIDA, `cadena_${nombre.replace(/\W+/g, '_')}.png`) });
        comprobar(v.puntos > 0, `${nombre}: ${v.puntos} árboles, bandas ${v.bandas}`);
        if (v.px) {
            comprobar(v.px[1] <= 1280 && Number.isFinite(v.px[0]), `${nombre}: tamaño de árbol en pantalla ${v.px[0]}..${v.px[1]} px (acotado a la pantalla)`);
            // Tamaño REALISTA, no solo finito: un árbol de ~10 m a zoom 17 mide
            // del orden de 18 px en el centro. Un máximo por debajo de 5 px a
            // zoom ≥ 17 es la firma de un fallo de unidades en el modelo de
            // cámara (ya pasó: todo salía a 0 px).
            const zoom = await pagina.evaluate(() => window.__mapa.getZoom());
            if (zoom >= 17) comprobar(v.px[1] > 5, `${nombre}: a zoom ${zoom.toFixed(1)} el árbol más cercano mide ${v.px[1]} px (debe pasar de 5)`);
        }
        // Estabilidad por IDENTIDAD, no por conteo: con la vista topada el
        // conteo es el mismo aunque cambien todos los árboles. Lo que el
        // usuario ve morir y nacer son identidades.
        const claves = await pagina.evaluate(() => window.__capa._ultimosPuntos.map((t) => `${t.lng.toFixed(6)},${t.lat.toFixed(6)}`));
        if ((nombre === 'giro 1 grado' || nombre === 'zoom +0.1') && anterior) {
            const antes = new Set(anterior.claves);
            const siguen = claves.filter((k) => antes.has(k)).length;
            const mueren = 1 - siguen / Math.max(1, antes.size);
            comprobar(mueren < 0.1, `${nombre} hace desaparecer el ${(mueren * 100).toFixed(1)} % de los árboles que había (tope 10 %)`);
        }
        anterior = { ...v, claves };
    }
    const zoom19 = vistas().map(leerVista).find((v) => v.bandas && /\d+D/.test(v.bandas) && Number(v.bandas.match(/(\d+)D/)[1]) > 0);
    comprobar(Boolean(zoom19), 'a zoom 19 hay árboles en la banda de detalle');

    const graves = consola.filter((l) => l.tipo === 'pageerror' || /WebGL:|INVALID_|drawElementsInstanced|Uncaught/.test(l.texto));
    comprobar(graves.length === 0, `consola de la cadena completa sin errores ni avisos de WebGL (${graves.length}${graves.length ? `: ${graves[0].texto}` : ''})`);
    const resumen = consola.filter((l) => l.texto.includes('[perf][vista]')).slice(-3).map((l) => l.texto.replace(/\s+/g, ' ').slice(0, 260));
    console.log('últimas vistas:\n  ' + resumen.join('\n  '));
    await pagina.close();
}

async function faseRecorrido(navegador) {
    console.log('── Fase 3: recorrido con gestos ──');
    const hayBackend = await fetch(`http://127.0.0.1:${PUERTO}/api/relieve/31_dosel.pmtiles`, { headers: { Range: 'bytes=0-10' } })
        .then((r) => r.status === 206).catch(() => false);
    if (!hayBackend) { console.log('OMITIDA: el backend de desarrollo no sirve 31_dosel.pmtiles en :5000'); return; }
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const pagina = await navegador.newPage({ viewport: { width: 1280, height: 760 } });
    const vistas = [];
    pagina.on('console', (m) => {
        if (m.text().includes('[perf][vista]')) vistas.push(m.text());
    });
    await pagina.goto(`${BASE}/cadena_arboles.html`);
    await pagina.waitForFunction(() => window.__listo, null, { timeout: 90000 });
    // Instrumento: envuelve `actualizarArboles` para contar, EN PANTALLA, los
    // árboles que nacen, mueren y renacen (mueren y vuelven en menos de 4 s).
    await pagina.evaluate(() => {
        const capa = window.__capa; const m = window.__mapa;
        const orig = capa.actualizarArboles.bind(capa);
        const clave = (t) => `${t.lng.toFixed(6)},${t.lat.toFixed(6)}`;
        const met = { nacen: 0, mueren: 0, renacen: 0, vaciados: 0, porEspecie: {} };
        window.__met = met;
        const muertos = new Map(); let previas = new Map();
        const enPantalla = (t) => {
            const q = m.project([t.lng, t.lat]);
            return q.x >= 0 && q.x <= m.getCanvas().clientWidth && q.y >= 0 && q.y <= m.getCanvas().clientHeight;
        };
        capa.actualizarArboles = (pts) => {
            const ahora = performance.now(); const nuevas = new Map(pts.map((t) => [clave(t), t]));
            if (pts.length === 0 && previas.size > 0) met.vaciados++;
            for (const [k, t] of previas) if (!nuevas.has(k) && enPantalla(t)) { met.mueren++; muertos.set(k, ahora); }
            for (const [k, t] of nuevas) {
                if (previas.has(k) || !enPantalla(t)) continue;
                met.nacen++;
                if (muertos.has(k) && ahora - muertos.get(k) < 4000) {
                    met.renacen++;
                    met.porEspecie[t.especie] = (met.porEspecie[t.especie] ?? 0) + 1;
                }
            }
            previas = nuevas; return orig(pts);
        };
        // Pantalla en 8×6 celdas: cuántos árboles caen en cada una.
        window.__celdas = () => {
            const W = m.getCanvas().clientWidth; const H = m.getCanvas().clientHeight; const c = new Array(48).fill(0);
            for (const t of capa._ultimosPuntos) {
                const q = m.project([t.lng, t.lat]);
                if (q.x >= 0 && q.x < W && q.y >= 0 && q.y < H) c[Math.floor((q.y / H) * 6) * 8 + Math.floor((q.x / W) * 8)]++;
            }
            return c;
        };
        // Apilados: tronco de otro árbol dentro de la mitad interior de la copa.
        // Coseno de referencia FIJO (con el de cada punto, a -90° de longitud
        // la medida mete casi un metro de error entre vecinos).
        window.__apilados = () => {
            const pts = capa._ultimosPuntos; if (!pts.length) return 0;
            const c0 = Math.cos((pts[0].lat * Math.PI) / 180); const L = 30; const cel = new Map();
            const xy = pts.map((t) => [(t.lng - pts[0].lng) * 111320 * c0, (t.lat - pts[0].lat) * 110574]);
            xy.forEach(([x, y], i) => { const k = `${Math.floor(x / L)},${Math.floor(y / L)}`; (cel.get(k) ?? cel.set(k, []).get(k)).push(i); });
            let n = 0;
            xy.forEach(([x, y], i) => {
                const cx = Math.floor(x / L); const cy = Math.floor(y / L);
                for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of cel.get(`${cx + dx},${cy + dy}`) ?? []) {
                    if (j !== i && Math.hypot(x - xy[j][0], y - xy[j][1]) < 0.5 * Math.max(pts[i].radio, pts[j].radio)) { n++; return; }
                }
            });
            return n / pts.length;
        };
    });
    const asentar = async () => {
        let previo = null;
        for (let k = 0; k < 30; k++) {
            await esperar(700);
            const u = vistas.at(-1) ?? ''; const n = u.match(/puntos=(\d+)/)?.[1];
            if (/ nuevos=0 /.test(u) && n === previo) break;
            previo = n;
            await pagina.evaluate(() => window.__remuestrear());
        }
    };
    // LOD cuádruple: con la cámara inclinada hasta el horizonte, cada tesela
    // visible se calcula en SU nivel. Reportado con captura: "se mezclan árboles
    // de z20 en z18" — eran `repintados=126` de 190 teselas pintadas con datos
    // prestados de otros niveles, que nunca se recalculaban.
    for (const [nombre, camara] of [
        ['zoom 18 pitch 70', { center: [-89.73, 21.10], zoom: 18, pitch: 70, bearing: 20 }],
        ['zoom 14 pitch 60', { center: [-89.73, 21.10], zoom: 14, pitch: 60, bearing: 20 }],
    ]) {
        await pagina.evaluate((c) => window.__mapa.jumpTo(c), camara);
        await asentar();
        await pagina.evaluate(() => window.__remuestrear()); await esperar(900);
        const u = vistas.at(-1) ?? '';
        const num = (re) => Number(u.match(re)?.[1] ?? NaN);
        const recalculados = num(/recalculados=(\d+)/); const dibujados = num(/dibujados=(\d+)/); const visibles = num(/visibles=(\d+)/);
        const lod = u.match(/lod=(\S+)/)?.[1];
        comprobar(dibujados - recalculados <= Math.ceil(dibujados * 0.05),
            `${nombre}: ${recalculados} teselas calculadas en su nivel de ${dibujados} dibujadas (lod ${lod}); prestadas de otro nivel ${dibujados - recalculados} (tope 5 %)`);
        comprobar(visibles <= 64, `${nombre}: ${visibles} teselas visibles tras el LOD (tope 64; antes 146-269)`);
        // Y cerca de la cámara, teselas FINAS: el nivel más fino del LOD tiene
        // que ser el del zoom (o uno menos), no una tesela gruesa que contiene
        // a la cámara.
        const zoomChunk = num(/zoomChunk=(\d+)/);
        const nivelMasFino = Math.max(...(lod ?? '').split('/').map((p) => Number(p.slice(1).split(':')[0])));
        comprobar(nivelMasFino >= zoomChunk - 1, `${nombre}: la tesela más fina es z${nivelMasFino} con zoomChunk=${zoomChunk} (debe ser ≥ z${zoomChunk - 1})`);
    }

    // Ciénaga y manglar al sur de Progreso, con el uso de suelo REAL del
    // backend: tiene que haber mangles y vegetación baja.
    await pagina.evaluate(() => window.__mapa.jumpTo({ center: [-89.668, 21.262], zoom: 17.5, pitch: 55, bearing: 0 }));
    await asentar();
    const flora = await pagina.evaluate(async () => {
        const { ESPECIES } = await import('/src/utils/arbolesMuestreo.js');
        const conteo = {};
        for (const t of window.__capa._ultimosPuntos) {
            const e = ESPECIES[t.especie];
            conteo[e.comunidad] = (conteo[e.comunidad] ?? 0) + 1;
            conteo[e.nombre] = (conteo[e.nombre] ?? 0) + 1;
        }
        return conteo;
    });
    comprobar((flora.manglar ?? 0) > 0, `ciénaga de Progreso: ${flora.manglar ?? 0} de manglar (${['mangle rojo', 'mangle negro', 'mangle blanco', 'botoncillo'].map((k) => `${k} ${flora[k] ?? 0}`).join(', ')})`);
    comprobar((flora.baja ?? 0) > 0, `ciénaga de Progreso: ${flora.baja ?? 0} de vegetación baja (${['sibal', 'zacate', 'tsiuché', 'henequén'].map((k) => `${k} ${flora[k] ?? 0}`).join(', ')})`);
    await pagina.screenshot({ path: path.join(SALIDA, 'cienaga_progreso.png'), timeout: 120000 });

    // Y a ZOOM 20, donde reportó: "los arbustos desaparecen y no hay más
    // variedad, no veo árboles de manglar". Antes el cupo por hectárea dejaba
    // 1-4 plantas por tesela z20-21 (30-315 en toda la vista).
    await pagina.evaluate(() => window.__mapa.jumpTo({ center: [-89.668, 21.262], zoom: 20.2, pitch: 50, bearing: 0 }));
    await asentar();
    const flora20 = await pagina.evaluate(async () => {
        const { ESPECIES } = await import('/src/utils/arbolesMuestreo.js');
        const conteo = { total: 0 };
        for (const t of window.__capa._ultimosPuntos) {
            const e = ESPECIES[t.especie];
            conteo.total++;
            conteo[e.comunidad] = (conteo[e.comunidad] ?? 0) + 1;
            conteo[e.nombre] = (conteo[e.nombre] ?? 0) + 1;
        }
        return conteo;
    });
    comprobar(flora20.total >= 800, `zoom 20 en la ciénaga: ${flora20.total} plantas en vista (antes 30-315)`);
    comprobar((flora20.manglar ?? 0) > 0 && (flora20.baja ?? 0) > 0,
        `zoom 20 en la ciénaga: ${flora20.manglar ?? 0} de manglar y ${flora20.baja ?? 0} de vegetación baja (sibal ${flora20.sibal ?? 0}, botoncillo ${flora20.botoncillo ?? 0}, mangle rojo ${flora20['mangle rojo'] ?? 0})`);
    await pagina.screenshot({ path: path.join(SALIDA, 'cienaga_z20.png'), timeout: 120000 });

    // Playa del malecón de Progreso (reportado con captura: henequenes y matas
    // sobre la arena). En el uso de suelo real la franja entre el mar y la
    // ciudad es arena (60) con parches de pastizal y humedal: nada de
    // vegetación baja ahí.
    if (!process.env.SIN_PLAYA) {
    await pagina.evaluate(() => window.__mapa.jumpTo({ center: [-89.666, 21.2878], zoom: 18.2, pitch: 45, bearing: 0 }));
    await asentar();
    const playa = await pagina.evaluate(async () => {
        const { ESPECIES } = await import('/src/utils/arbolesMuestreo.js');
        let enArena = 0; let bajaTotal = 0;
        for (const t of window.__capa._ultimosPuntos) {
            if (['arbol', 'mangle'].includes(ESPECIES[t.especie].forma)) continue;
            bajaTotal++;
            // Franja de arena medida en la tesela z14 real: entre el agua y
            // las primeras manzanas (lon -89.669..-89.663).
            if (t.lng > -89.669 && t.lng < -89.663 && t.lat > 21.2866 && t.lat < 21.2889) enArena++;
        }
        return { enArena, bajaTotal };
    });
    comprobar(playa.enArena === 0, `playa del malecón: ${playa.enArena} plantas sobre la arena (de ${playa.bajaTotal} de vegetación baja en vista)`);
    await pagina.screenshot({ path: path.join(SALIDA, 'playa_progreso.png'), timeout: 120000 });
    }

    await pagina.evaluate(() => window.__mapa.jumpTo({ center: [-89.73, 21.10], zoom: 16.4, pitch: 60, bearing: 20 }));
    await asentar();

    // Cámara quieta: remuestrear varias veces no debe cambiar NADA.
    await pagina.evaluate(() => Object.assign(window.__met, { nacen: 0, mueren: 0, renacen: 0 }));
    for (let k = 0; k < 4; k++) { await pagina.evaluate(() => window.__remuestrear()); await esperar(900); }
    const quieta = await pagina.evaluate(() => ({ ...window.__met }));
    comprobar(quieta.mueren + quieta.nacen === 0,
        `cámara quieta, 4 remuestreos: nacen ${quieta.nacen}, mueren ${quieta.mueren} en pantalla (capa moribunda si > 0)`);

    const gestos = [
        ['paneo de media pantalla', 'm.panBy([640, 0], { duration: 0 })', 0, 0.05],
        ['alejar un nivel (16.4→15.4)', 'm.jumpTo({ zoom: 15.4 })', 0, 0.05],
        ['girar 45°', 'm.jumpTo({ bearing: 65 })', 0, 0.05],
        ['acercar dos niveles (15.4→17.4)', 'm.jumpTo({ zoom: 17.4 })', 0, 0.05],
        ['paneo continuo de 2 s', 'm.easeTo({ center: m.unproject([1740, 380]), duration: 2000, easing: (t) => t })', 2000, 0.05],
        ['alejar continuo de 2 s (17.4→14.6)', 'm.easeTo({ zoom: 14.6, duration: 2000, easing: (t) => t })', 2000, 0.15],
    ];
    for (const [nombre, gesto, dur, topeRenacen] of gestos) {
        await pagina.evaluate(() => Object.assign(window.__met, { nacen: 0, mueren: 0, renacen: 0, vaciados: 0, porEspecie: {} }));
        await pagina.evaluate(`((m) => ${gesto})(window.__mapa)`);
        await esperar(dur + 300);
        const alSoltar = await pagina.evaluate(() => window.__celdas());
        await asentar();
        const fin = await pagina.evaluate(() => window.__celdas());
        const met = await pagina.evaluate(() => ({ ...window.__met }));
        const conBosque = fin.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
        // Vacías al soltar SOLO entre las que ya tenían bosque en la vista de
        // antes o por respaldo: se comparan contra el resultado asentado.
        const vacias = conBosque.filter((i) => alSoltar[i] === 0).length;
        const apilados = await pagina.evaluate(() => window.__apilados());
        comprobar(met.vaciados === 0, `${nombre}: ninguna emisión vacía la capa (${met.vaciados})`);
        comprobar(vacias <= Math.ceil(conBosque.length * 0.1),
            `${nombre}: ${vacias} de ${conBosque.length} zonas con bosque vacías 300 ms después de soltar (tope 10 %)`);
        comprobar(met.renacen <= Math.max(20, met.mueren * topeRenacen),
            `${nombre}: en pantalla nacen ${met.nacen}, mueren ${met.mueren}, renacen en < 4 s ${met.renacen} (tope ${Math.round(topeRenacen * 100)} % de las muertes)${met.renacen ? ` por especie ${JSON.stringify(met.porEspecie)}` : ''}`);
        comprobar(apilados < 0.01, `${nombre}: ${(apilados * 100).toFixed(2)} % de árboles apilados (tope 1 %)`);
    }
    await pagina.close();
}

// ── Fase 7: detalle de una parcela (MapView real) ────────────────────────────
//
// Reportado con captura: los árboles por encima de las bombas y los emisores,
// la malla que no aplastaba los árboles, la malla y los vértices con retraso, y
// los mecates poco realistas. La página monta la MISMA MapView con una parcela
// sintética (malla, mecates de maíz/frijol/calabaza, equipo y emisores).
async function faseParcela(navegador) {
    console.log('── Fase 7: detalle de parcela ──');
    const contexto = await navegador.newContext({ viewport: { width: 1000, height: 700 } });
    await contexto.addInitScript(() => { localStorage.setItem('dosel-estilo', 'arboles3d'); localStorage.setItem('simdes_perf', '0'); });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on('pageerror', (e) => errores.push(e.message));
    pagina.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) errores.push(m.text()); });
    await pagina.goto(`${BASE}/mapa_parcela.html?lat=21.0555&lng=-89.6495`);
    await pagina.waitForFunction(() => window.__mapa, null, { timeout: 90000 });
    await pagina.waitForFunction(() => {
        const l = __mapa.style?._layers?.['arboles-3d'];
        return (l?.implementation ?? l)?.cuantosArboles?.() > 0 && __mapa.style._layers['cultivos-3d'];
    }, null, { timeout: 90000 }).catch(() => {});
    await pagina.waitForTimeout(3000);
    // Y a que estén TODAS las capas del riego. La comprobación de abajo es
    // sobre el ORDEN, así que hacerla antes de que existan no prueba nada:
    // medido, salían en -1 y el fallo no decía nada del orden. Las capas de
    // riego se añaden cuando el estilo queda usable (`cuandoEstiloUsable`),
    // que llega después del primer `idle`.
    await pagina.waitForFunction(() => ['riego-equipo', 'riego-emisores', 'riego-tuberia']
        .every((id) => __mapa.getLayer(id)), null, { timeout: 30000 }).catch(() => {});
    const capa = (id) => `(() => { const l = __mapa.style._layers['${id}']; return l?.implementation ?? l; })()`;
    const r = await pagina.evaluate(`(() => {
        const orden = [...__mapa.style._order];
        const pos = (id) => orden.indexOf(id);
        const arboles = ${capa('arboles-3d')};
        const trazado = ${capa('trazado-3d')};
        const cultivos = ${capa('cultivos-3d')};
        return {
            pos: { celdas: pos('celdas-relleno'), tuberia: pos('riego-tuberia'), arboles: pos('arboles-3d'), cultivos: pos('cultivos-3d'),
                   trazado: pos('trazado-3d'), equipo: pos('riego-equipo'), emisores: pos('riego-emisores'), poi: pos('denue-poi-rotulos') },
            aplastando: Boolean(arboles?._anilloAplastar), nArboles: arboles?.cuantosArboles?.() ?? 0,
            malla: Boolean(trazado?._cuadricula || trazado?._mallaRejilla),
            riego3d: (() => { const l = __mapa.style._layers['riego-3d']; const c = l?.implementation ?? l; return { mallas: c?._mallas?.length ?? 0, pos: pos('riego-3d') }; })(),
            lineaPlana: __mapa.getLayer('riego-tuberia') ? __mapa.getPaintProperty('riego-tuberia', 'line-opacity') : null, tramos: cultivos?._malla?.count ?? 0,
        };
    })()`);
    const p = r.pos;
    comprobar(p.celdas >= 0 && p.celdas < p.arboles && p.tuberia < p.arboles, `mecates y tubería por debajo de los árboles (${p.celdas}, ${p.tuberia} < ${p.arboles})`);
    comprobar(p.arboles < p.trazado && p.cultivos < p.trazado, `malla por encima de árboles y cultivos (${p.arboles}, ${p.cultivos} < ${p.trazado})`);
    comprobar(p.trazado < p.equipo && p.trazado < p.emisores && p.arboles < p.poi, `equipo, emisores y rótulos encima de todo (${p.equipo}, ${p.emisores}, ${p.poi})`);
    comprobar(r.malla, 'la malla 3D existe desde el montaje, sin esperar a otro render');
    comprobar(r.riego3d.mallas > 0 && r.riego3d.pos > p.arboles && r.riego3d.pos > p.cultivos && r.riego3d.pos < p.trazado && r.lineaPlana === 0,
        `tuberías en 3D, después de árboles y cultivos (rayos X) y bajo la malla (${JSON.stringify(r.riego3d)}, línea plana ${r.lineaPlana})`);
    comprobar(r.aplastando && r.nArboles > 0, `los árboles se aplastan bajo la parcela (${r.nArboles} árboles)`);
    comprobar(r.tramos > 2000, `surcos de cultivo a escala (${r.tramos} tramos)`);
    // Un re-render del padre con derivados nuevos (mismo contenido) no rehace
    // la malla ni los surcos.
    const rehechos = await pagina.evaluate(`(async () => {
        const trazado = ${capa('trazado-3d')};
        const cultivos = ${capa('cultivos-3d')};
        const malla0 = trazado._mallaRejilla, surcos0 = cultivos._malla;
        for (let i = 0; i < 10; i++) { window.__renderPadre(); await new Promise((res) => setTimeout(res, 50)); }
        await new Promise((res) => setTimeout(res, 500));
        return { malla: trazado._mallaRejilla !== malla0, surcos: cultivos._malla !== surcos0 };
    })()`);
    comprobar(!rehechos.malla && !rehechos.surcos, `10 renders del padre: malla rehecha ${rehechos.malla}, surcos rehechos ${rehechos.surcos}`);
    // Grosor de la malla por uniform: al cambiar el zoom no se reconstruye.
    const zoomRehace = await pagina.evaluate(`(async () => {
        const trazado = ${capa('trazado-3d')};
        const m0 = trazado._mallaRejilla;
        __mapa.jumpTo({ zoom: __mapa.getZoom() - 0.8 });
        await new Promise((res) => setTimeout(res, 800));
        return { rehecha: trazado._mallaRejilla !== m0, radio: trazado._uRadioRejilla.value };
    })()`);
    comprobar(!zoomRehace.rehecha && zoomRehace.radio > 0, `cambiar el zoom no reconstruye la malla (radio ${zoomRehace.radio.toFixed(3)} m)`);
    await pagina.screenshot({ path: path.join(SALIDA, 'parcela.png'), timeout: 120000 });

    // De cerca: plantas con modelo alrededor del foco, tramos más allá.
    const cerca = await pagina.evaluate(async () => {
        const c = __mapa.style._layers['cultivos-3d'];
        const cap = c?.implementation ?? c;
        __mapa.jumpTo({ zoom: 20.2, pitch: 62 });
        await new Promise((r) => { __mapa.once('idle', r); setTimeout(r, 6000); });
        await new Promise((r) => { __mapa.once('render', r); __mapa.triggerRepaint(); });
        const mallas = (cap?._plantas ?? []).filter(Boolean);
        const plantas = mallas.reduce((t, m) => t + m.count, 0);
        return { plantas, total: cap?._todas?.n ?? 0, visibles: mallas.every((m) => m.visible), radio: cap?._uniformesLod?.uRadioLod.value ?? 0 };
    });
    await pagina.screenshot({ path: path.join(SALIDA, 'cultivo_cerca.png'), timeout: 120000 });
    comprobar(cerca.plantas > 1000 && cerca.plantas <= 12000 && cerca.plantas < cerca.total && cerca.visibles && cerca.radio > 10 && cerca.radio < 200,
        `de cerca, las plantas más cercanas con su modelo (${cerca.plantas} de ${cerca.total}, radio LOD ${cerca.radio.toFixed(0)} m)`);

    // ── Los iconos del riego que un árbol tapa ──────────────────────────
    //
    // MapLibre dibuja las capas `symbol` SIN prueba de profundidad: la bomba
    // y los aspersores se pintan encima de cualquier árbol, esté delante o
    // detrás. Reportado dos veces ("los árboles según el ángulo tapan la
    // tubería o viceversa"), y se ve en las capturas de esta misma fase a
    // cámara rasante. La oclusión se calcula aparte
    // (utils/oclusionArboles.js) y se pinta atenuando el rasgo.
    //
    // Lo que se comprueba es justo lo que decía el reporte: que el resultado
    // DEPENDA DE LA CÁMARA. Un número fijo (todos tapados, o ninguno) sería
    // el fallo con otra cara.
    const porRumbo = [];
    for (const bearing of [-180, -45, 45, 135]) {
        porRumbo.push(await pagina.evaluate(async (b) => {
            __mapa.jumpTo({ pitch: 80, bearing: b, zoom: 19.2 });
            await new Promise((r) => { __mapa.once('idle', r); setTimeout(r, 6000); });
            await new Promise((r) => setTimeout(r, 500));
            let tapados = 0;
            for (let i = 0; i < 16; i++) {
                if (__mapa.getFeatureState({ source: 'riego-trazado', id: i })?.tapado === true) tapados++;
            }
            return tapados;
        }, bearing));
    }
    comprobar(porRumbo.some((n) => n > 0) && new Set(porRumbo).size > 1,
        `los iconos tapados por un árbol cambian con la cámara (aspersores tapados por rumbo: ${porRumbo.join(', ')} de 16)`);

    // ── El estado de carga del mapa ─────────────────────────────────────
    //
    // Ya NO es un aviso de Sileo: es un div hermano del mapa
    // (components/EstadoCargaMapa.jsx). Se comprueban las tres cosas que se
    // reportaron rotas cuando sí lo era — que diga QUÉ está trayendo, que no
    // se coma gestos, y que no arrastre un filtro SVG encima del mapa.
    const carga = await pagina.evaluate(async () => {
        // `window.__cargaMapa` y no un `import()` dinámico: en desarrollo
        // Vite le añade `?t=<marca>` a lo recompilado, así que importarlo
        // desde aquí daba una SEGUNDA instancia del módulo, con su propio
        // estado, que el componente de la app no escucha. Lo expone la
        // propia página de prueba (mapa_parcela.jsx), que lo importa normal.
        const mod = window.__cargaMapa;
        const vistos = [];
        // Se mira la CUENTA (`cargaActual`) y no lo visible: lo que dura
        // menos de 600 ms no llega a pintarse nunca —esa es justo la regla
        // que lo hace no invasivo— y aquí lo que se comprueba es que el mapa
        // SEPA qué está trayendo.
        const mirar = setInterval(() => { const e = mod.cargaActual(); if (e) vistos.push(e.texto); }, 60);
        __mapa.jumpTo({ center: [-89.58, 20.94], zoom: 17, pitch: 55 });
        await new Promise((r) => { __mapa.once('idle', r); setTimeout(r, 12000); });
        clearInterval(mirar);
        // Sostenido a mano: bajo SwiftShader la carga real puede terminar
        // antes de poder mirar el DOM.
        const fin = mod.marcarCarga('arnes', 'Trayendo los mecates…', 2);
        await new Promise((r) => setTimeout(r, mod.RETARDO_MS + 400));
        const el = document.querySelector('.carga-mapa');
        const est = el && getComputedStyle(el);
        const visto = {
            texto: el?.querySelector('.carga-mapa__texto')?.textContent ?? null,
            gestos: est?.pointerEvents ?? null,
            // Ningún filtro en el propio chip NI en la píldora de Sileo: el
            // *gooey* de fábrica (feGaussianBlur + feColorMatrix) se
            // rasterizaba en cada cuadro encima del mapa.
            filtroChip: est?.filter ?? null,
            filtroSileo: (() => {
                const svg = document.querySelector('[data-sileo-svg]');
                return svg ? getComputedStyle(svg).filter : 'sin avisos';
            })(),
        };
        fin();
        await new Promise((r) => setTimeout(r, mod.MINIMO_VISIBLE_MS + 400));
        return { ...visto, vistos: [...new Set(vistos)], seFue: !document.querySelector('.carga-mapa') };
    });
    comprobar(carga.vistos.length >= 2 && carga.vistos.some((t) => /árboles|vegetación/i.test(t)),
        `el mapa dice qué está trayendo (${carga.vistos.slice(0, 4).join(' · ')})`);
    comprobar(carga.texto?.startsWith('Trayendo los mecates') && carga.gestos === 'none',
        `la etiqueta se lee y no se come gestos del mapa (${JSON.stringify(carga.texto)}, pointer-events ${carga.gestos})`);
    comprobar(carga.filtroChip === 'none' && carga.filtroSileo !== 'sin avisos' ? carga.filtroSileo === 'none' : carga.filtroChip === 'none',
        `sin filtros SVG encima del mapa (chip ${carga.filtroChip}, píldora ${carga.filtroSileo})`);
    comprobar(carga.seFue,
        'al terminar el trabajo, la etiqueta se va sola (no es un aviso que haya que cerrar)');

    comprobar(errores.length === 0, `sin errores de página (${errores.slice(0, 3).join(' | ')})`);
    await contexto.close();
}

// ── Fase 8: trazar y mover el trazo (mapa grande) ────────────────────────────
//
// Reportado con capturas: al "Mover" el trazo, el contorno y los rótulos iban
// al día y el área y los vértices se quedaban varios cuadros atrás; la
// cuadrícula desaparecía o quedaba a medias al soltar; y lo aplastado no se
// actualizaba hasta mover la cámara. Se mide cuadro a cuadro.
async function faseDibujo(navegador) {
    console.log('── Fase 8: mover el trazo ──');
    const contexto = await navegador.newContext({ viewport: { width: 1000, height: 700 } });
    await contexto.addInitScript(() => { localStorage.setItem('dosel-estilo', 'arboles3d'); localStorage.setItem('simdes_perf', '0'); });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on('pageerror', (e) => errores.push(e.message));
    pagina.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) errores.push(m.text()); });
    await pagina.goto(`${BASE}/mapa_parcela.html?lat=21.0555&lng=-89.6495&modo=dibujo`);
    await pagina.waitForFunction(() => window.__mapa && window.__mover, null, { timeout: 90000 });
    await pagina.waitForFunction(() => {
        const l = __mapa.style?._layers?.['arboles-3d'];
        return (l?.implementation ?? l)?.cuantosArboles?.() > 0 && __mapa.style._layers['trazado-3d'];
    }, null, { timeout: 90000 }).catch(() => {});
    await pagina.waitForTimeout(1500);
    const capa = (id) => `(() => { const l = __mapa.style._layers['${id}']; return l?.implementation ?? l; })()`;
    const inicio = await pagina.evaluate(`(() => {
        const t = ${capa('trazado-3d')};
        const a = ${capa('arboles-3d')};
        const u = a._uniformesVida;
        return {
            cuadricula: Boolean(t._cuadricula), relleno: Boolean(t._relleno), vertices: t._vertices?.geometry.attributes.position.count ?? 0,
            glRelleno: __mapa.getPaintProperty('dibujo-relleno', 'fill-opacity'), glVertices: __mapa.getPaintProperty('dibujo-vertices', 'circle-opacity'),
            nAnillo: u.uNAnillo.value, aplastar: u.uAplastar.value,
        };
    })()`);
    comprobar(inicio.cuadricula && inicio.relleno && inicio.vertices === 4,
        `área, cuadrícula por shader y 4 vértices en la capa del trazo (${JSON.stringify(inicio)})`);
    comprobar(inicio.glRelleno === 0 && inicio.glVertices === 0, 'las capas GeoJSON de área y vértices, apagadas en 3D');
    const aro = await pagina.evaluate(`(() => {
        const t = ${capa('trazado-3d')};
        const u = t._vertices.geometry.attributes.aUltimo.array;
        return { ultimo: Array.from(u), glAro: __mapa.getPaintProperty('dibujo-vertice-nuevo', 'circle-stroke-opacity') };
    })()`);
    comprobar(aro.ultimo.join() === '0,0,0,1' && aro.glAro === 0,
        `aro fijo del último vértice en la capa 3D, no en GeoJSON (${JSON.stringify(aro)})`);
    comprobar(inicio.nAnillo === 4 && inicio.aplastar > 0.99, `aplastado en la GPU encendido (anillo ${inicio.nAnillo}, rampa ${inicio.aplastar})`);

    // Arrastre: 12 pasos de 3 m. Tras cada uno, cuántos cuadros tarda la capa
    // en tener los vértices nuevos, y si área, vértices y anillo de aplastado
    // van en el MISMO estado que el contorno.
    const pasos = await pagina.evaluate(`(async () => {
        const t = ${capa('trazado-3d')};
        const a = ${capa('arboles-3d')};
        const cuadro = () => new Promise((r) => requestAnimationFrame(r));
        const out = [];
        for (let k = 1; k <= 12; k++) {
            const lng0 = t._datos.vertices[0][0];
            window.__mover(k * 3, 0, true);
            let n = 0;
            while (t._datos.vertices[0][0] === lng0 && n < 30) { await cuadro(); n++; }
            // Un cuadro DEL MAPA (no uno propio): ahí dibujan las dos capas.
            await new Promise((r) => { __mapa.once('render', r); __mapa.triggerRepaint(); });
            const pos = t._vertices.geometry.attributes.position.array;
            const u = a._uniformesVida;
            const mcA = { x: (t._datos.vertices[0][0] + 180) / 360 };
            const xAnillo = (mcA.x - a._origen.x) / a._escala;
            const desfaseAnilloM = Math.abs(u.uAnillo.value[0].x - xAnillo);
            const mc = { x: (t._datos.vertices[0][0] + 180) / 360 };
            const xEsperado = (mc.x - t._origen.x) / t._escala;
            out.push({ cuadros: n, desfaseM: Math.abs(pos[0] - xEsperado), anillo: u.uNAnillo.value === 4 && desfaseAnilloM < 0.05, desfaseAnilloM });
        }
        return out;
    })()`);
    const peor = pasos.reduce((m, p) => Math.max(m, p.cuadros), 0);
    comprobar(peor <= 2, `el trazo llega a la capa en ≤ 2 cuadros (${pasos.map((p) => p.cuadros).join(',')})`);
    comprobar(pasos.every((p) => p.desfaseM < 0.05), `vértices en el mismo cuadro que el contorno (desfase máx ${Math.max(...pasos.map((p) => p.desfaseM)).toFixed(3)} m)`);
    comprobar(pasos.every((p) => p.anillo), `el aplastado sigue al trazo en cada paso, sin mover la cámara (${JSON.stringify(pasos.find((p) => !p.anillo) ?? {})})`);

    // Soltar en la misma posición: la cuadrícula tiene que quedar entera.
    const suelta = await pagina.evaluate(`(async () => {
        const t = ${capa('trazado-3d')};
        window.__mover(36, 0, false);
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
        return { cuadricula: Boolean(t._cuadricula), oculta: t._ocultarRejilla, visible: t._cuadricula?.visible };
    })()`);
    comprobar(suelta.cuadricula && !suelta.oculta && suelta.visible !== false, `al soltar, la cuadrícula sigue ahí (${JSON.stringify(suelta)})`);
    await pagina.screenshot({ path: path.join(SALIDA, 'dibujo.png'), timeout: 120000 });
    comprobar(errores.length === 0, `sin errores de página (${errores.slice(0, 3).join(' | ')})`);
    await contexto.close();
}

// ── Fase 9: color de los tintes en Chromium Y en WebKit ─────────────────────
//
// Reportado desde un iPhone 13: la vegetación "fosforescente, tipo
// remarcador". WebKit sube a WebGL el ImageBitmap de un OffscreenCanvas como
// si no estuviera premultiplicado. Se mide el bitmap REAL de los tintes
// (utils/pixelesImagen.js::bitmapDePixeles) con la mezcla que usa MapLibre.
// WebKit solo corre si está instalado (npx playwright install webkit).
async function faseColor() {
    console.log('── Fase 9: color de los tintes (Chromium y WebKit) ──');
    const { webkit } = require('playwright');
    const esperado = [80, 160, 40].map((c) => Math.round(c * 110 / 255 + 0.9 * 255 * (1 - 110 / 255)));
    for (const [nombre, tipo, opciones] of [
        ['Chromium', chromium, { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }],
        ['WebKit', webkit, {}],
    ]) {
        let nav;
        try { nav = await tipo.launch(opciones); } catch (e) {
            console.log(`   (${nombre} no disponible: ${String(e.message).split('\n')[0].slice(0, 90)})`);
            continue;
        }
        try {
            const pagina = await nav.newPage();
            await pagina.goto(`${BASE}/capa_arboles.html`);
            const px = await pagina.evaluate(async () => {
                const { bitmapDePixeles } = await import('/src/utils/pixelesImagen.js');
                const w = 4, h = 4, rgba = new Uint8ClampedArray(w * h * 4);
                for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 80; rgba[i + 1] = 160; rgba[i + 2] = 40; rgba[i + 3] = 110; }
                const bitmap = await bitmapDePixeles(rgba, w, h);
                const lienzo = document.createElement('canvas'); lienzo.width = w; lienzo.height = h;
                const gl = lienzo.getContext('webgl', { preserveDrawingBuffer: true });
                gl.clearColor(0.9, 0.9, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT);
                const prog = gl.createProgram();
                for (const [t, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0,1); }'],
                    [gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 uv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, uv); }']]) {
                    const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
                }
                gl.linkProgram(prog); gl.useProgram(prog);
                gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
                gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
                gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
                gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); // como MapLibre (texture.ts)
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                const out = new Uint8Array(4); gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
                return Array.from(out).slice(0, 3);
            });
            const error = Math.max(...px.map((c, i) => Math.abs(c - esperado[i])));
            comprobar(error <= 3, `${nombre}: tinte semitransparente con el color correcto (${JSON.stringify(px)} ≈ ${JSON.stringify(esperado)})`);

            // iPhone: WebKit informa 2 hilos; la capacidad se estima midiendo.
            const iphone = await nav.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
            await iphone.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 2 }); });
            const pi = await iphone.newPage();
            await pi.goto(`${BASE}/capa_arboles.html`);
            const cap = await pi.evaluate(async () => {
                const m = await import('/src/utils/capacidadDispositivo.js');
                const q = await import('/src/utils/calidadVisual.js');
                return { nucleos: m.NUCLEOS, capacidad: m.CAPACIDAD, chunks: m.CHUNKS_A_LA_VEZ, informados: navigator.hardwareConcurrency, detallado: q.equipoSoportaDetallado() };
            });
            comprobar(cap.informados === 2 && cap.nucleos >= 4 && cap.capacidad > 0.3,
                `${nombre} como iPhone (informa 2 hilos): capacidad estimada ${cap.capacidad.toFixed(2)}, ${cap.nucleos} núcleos, ${cap.chunks} chunks, calidad ${cap.detallado ? 'detallada' : 'ligera'}`);
            await iphone.close();
        } finally {
            await nav.close();
        }
    }
}

// ── Fase 6: dos almacenes de IndexedDB en la misma base ──────────────────────
//
// relieveOffline.js guarda metadatos de descargas y progreso reanudable en la
// misma base. Con `createStore` de idb-keyval el segundo almacén no llegaba a
// existir y la descarga de negocios reventaba con NotFoundError. Se prueban
// los tres estados en que puede estar la base de un usuario real.
async function faseAlmacen(navegador) {
    console.log('── Fase 6: almacenes de IndexedDB compartidos ──');
    const pagina = await navegador.newPage();
    await pagina.goto(`${BASE}/capa_arboles.html`);
    const r = await pagina.evaluate(async () => {
        const { get, set, keys } = await import('/node_modules/.vite/deps/idb-keyval.js');
        const { almacenCompartido } = await import('/src/utils/almacenIdb.js');
        const borrar = (n) => new Promise((ok) => { const q = indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = q.onblocked = () => ok(); });
        const crearCon = (n, almacen) => new Promise((ok, mal) => {
            const q = indexedDB.open(n); q.onupgradeneeded = () => q.result.createObjectStore(almacen);
            q.onsuccess = () => { q.result.close(); ok(); }; q.onerror = () => mal(q.error);
        });
        const casos = {};
        for (const [nombre, previo] of [['vacía', null], ['solo progreso', 'progreso-descargas'], ['solo metadatos', 'municipios-descargados']]) {
            const base = `prueba-almacen-${nombre.replace(' ', '-')}`;
            await borrar(base);
            if (previo) await crearCon(base, previo);
            const meta = almacenCompartido(base, 'municipios-descargados');
            const progreso = almacenCompartido(base, 'progreso-descargas');
            try {
                // A la vez, como pasa al arrancar una descarga.
                await Promise.all([set('estado:negocios', { capa: 'negocios' }, meta), set('estado:negocios', { bytes: 10 }, progreso)]);
                casos[nombre] = (await get('estado:negocios', meta))?.capa === 'negocios'
                    && (await get('estado:negocios', progreso))?.bytes === 10
                    && (await keys(meta)).length === 1;
            } catch (e) { casos[nombre] = String(e); }
            await borrar(base);
        }
        return casos;
    });
    for (const [nombre, ok] of Object.entries(r)) {
        comprobar(ok === true, `base ${nombre}: metadatos y progreso se escriben y leen en la misma base (${ok})`);
    }
    await pagina.close();
}

// ── Fase 4: puentes 3D reales ────────────────────────────────────────────────
//
// Con el PMTiles real (backend en :5000) y la capa real: cada tipo de puente
// se construye en su coordenada exacta, sin errores de WebGL, con menos detalle
// de lejos, nada por debajo de z14, achatado en picado y de vuelta tras perder
// el contexto. Las capturas son para revisar forma gruesa (SwiftShader); la
// estética se juzga en GPU real.
async function fasePuentes(navegador) {
    console.log('── Fase 4: puentes 3D ──');
    const geo = JSON.parse(fs.readFileSync(path.join(RAIZ, '..', 'backend', 'scripts', 'data', 'calles_tmp', 'puentes3d.geojson'), 'utf8'));
    const centro = (f) => {
        const v = f.properties.eje.split(';').map((t) => t.split(',').map(Number));
        const est = v.filter((p) => p[3] >= 1);
        const m = (est.length ? est : v)[Math.floor((est.length ? est : v).length / 2)];
        return [m[0], m[1]];
    };
    const porId = (id) => geo.features.find((f) => f.properties.id === id);
    const mayor = (tipo) => geo.features.filter((f) => f.properties.tipo === tipo)
        .sort((a, b) => b.properties.eje.length - a.properties.eje.length)[0];
    const casos = [
        ['paso del Periférico', porId(202756084), 17.4, 60, 25],
        ['peatonal del Periférico', porId(885987886), 19.2, 62, 60],
        ['carretera al puerto de Progreso', porId(1242685642) ?? mayor('agua'), 16.6, 60, 200],
        ['viaducto del Tren Maya', mayor('ferroviario'), 16.2, 60, 30],
        ['andador', mayor('andador'), 18.5, 60, 0],
        // Salida de Progreso a Mérida (reportado con capturas: puentes cortados
        // y rampas que no llevaban a ningún lado).
        ['enlace de Progreso inclinado', porId(548492224), 16.8, 60, 200],
        ['enlace de Progreso en picado', porId(548492224), 16.8, 0, 0],
    ];
    const pagina = await navegador.newPage({ viewport: { width: 1280, height: 760 } });
    const consola = [];
    pagina.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consola.push(m.text()); });
    await pagina.goto(`${BASE}/puentes.html`);
    await pagina.waitForFunction(() => window.__listo, null, { timeout: 60000 });
    const esperarTriangulos = async () => {
        for (let i = 0; i < 60; i++) {
            const t = await pagina.evaluate(() => window.__puentes.triangulos());
            if (t > 0) return t;
            await new Promise((r) => setTimeout(r, 500));
        }
        return 0;
    };
    const glError = () => pagina.evaluate(() => { const gl = window.__mapa.getCanvas().getContext('webgl2'); return gl ? gl.getError() : -1; });

    for (const [nombre, f, zoom, pitch, bearing] of casos) {
        if (!f) { falla(`${nombre}: existe en el PMTiles generado`); continue; }
        await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(f), zoom, pitch, bearing });
        const tris = await esperarTriangulos();
        await new Promise((r) => setTimeout(r, 900));
        comprobar(tris > 0, `${nombre} (${f.properties.tipo}, id ${f.properties.id}): ${tris} triángulos a la vista`);
        comprobar((await glError()) === 0, `${nombre}: gl.getError()=0`);
        await pagina.screenshot({ path: path.join(SALIDA, `puente_${f.properties.tipo}_${f.properties.id}_p${pitch}.png`) });
    }

    // Detalle: el mismo paso lejos del centro/zoom bajo cuesta menos.
    const paso = porId(202756084);
    await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(paso), zoom: 17.4, pitch: 60, bearing: 25 });
    const cerca = await esperarTriangulos();
    await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(paso), zoom: 15.2, pitch: 60, bearing: 25 });
    await new Promise((r) => setTimeout(r, 1500));
    const lejos = await pagina.evaluate(() => window.__puentes.triangulos());
    const puentesLejos = await pagina.evaluate(() => window.__puentes._root.children.length);
    comprobar(lejos > 0, `z15.2: ${puentesLejos} puentes a la vista, ${lejos} triángulos`);
    const triPorPuenteLejos = lejos / Math.max(1, puentesLejos);
    comprobar(triPorPuenteLejos < cerca, `de lejos cada puente cuesta menos (${Math.round(triPorPuenteLejos)} vs ${cerca} de cerca)`);

    // Por debajo de z14 no hay 3D (la calle plana lo dibuja).
    await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(paso), zoom: 13.2, pitch: 40, bearing: 0 });
    await new Promise((r) => setTimeout(r, 900));
    comprobar((await pagina.evaluate(() => window.__puentes.triangulos())) === 0, 'z13.2: sin puentes 3D');

    // En picado se achata hacia el suelo.
    await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(paso), zoom: 17.4, pitch: 0, bearing: 0 });
    await esperarTriangulos();
    await new Promise((r) => setTimeout(r, 900));
    const escalaY = await pagina.evaluate(() => { window.__mapa.triggerRepaint(); return window.__puentes._root.scale.y; });
    await new Promise((r) => setTimeout(r, 300));
    const escalaY2 = await pagina.evaluate(() => window.__puentes._root.scale.y);
    comprobar(Math.min(escalaY, escalaY2) < 0.3, `pitch 0: achatado a ${Math.min(escalaY, escalaY2).toFixed(2)} de su alto`);

    // Pérdida y restauración de contexto.
    await pagina.evaluate((c) => window.__mapa.jumpTo(c), { center: centro(paso), zoom: 17.4, pitch: 60, bearing: 25 });
    await esperarTriangulos();
    await pagina.evaluate(() => {
        const ext = window.__mapa.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context');
        window.__ext = ext; ext.loseContext();
    });
    await new Promise((r) => setTimeout(r, 500));
    await pagina.evaluate(() => window.__ext.restoreContext());
    await new Promise((r) => setTimeout(r, 2500));
    const trasRestaurar = await esperarTriangulos();
    const enMapa = await pagina.evaluate(() => Boolean(window.__mapa.getLayer('ciudad3d-puentes-3d')));
    comprobar(enMapa && trasRestaurar > 0, `tras restaurar el contexto: capa de vuelta en el mapa (${enMapa}) con ${trasRestaurar} triángulos`);
    await pagina.screenshot({ path: path.join(SALIDA, 'puente_tras_restaurar.png'), timeout: 120000 });
    const errores = await pagina.evaluate(() => window.__errores);
    // "cannot be restored after WebGL context loss" es el aviso documentado de
    // MapLibre para toda capa custom; la app (y esta página) la vuelven a
    // crear, y eso es lo que se comprueba arriba.
    const avisosGl = consola.filter((t) => /GL_|WebGL|shader/i.test(t)
        && !/context (was )?lost/i.test(t) && !/cannot be restored after WebGL context loss/.test(t));
    comprobar(errores.length === 0, `sin errores de mapa (${errores.slice(0, 2).join(' | ')})`);
    comprobar(avisosGl.length === 0, `sin avisos de WebGL (${avisosGl.slice(0, 2).join(' | ')})`);
    await pagina.close();
}

// ── Fase 5: densidad en un teléfono ──────────────────────────────────────────
//
// Reportado: "bug de densidad en dispositivos táctiles". El cupo por hoja del
// LOD salía del presupuesto, que ya se escala por área de pantalla y por tipo
// de equipo: un teléfono traía cada hoja 8 veces más pelona. Misma cámara en
// escritorio y en un iPhone emulado (DPR 3, táctil): los árboles por píxel CSS
// de pantalla tienen que ser comparables.
async function faseTactil(navegador) {
    console.log('── Fase 5: densidad táctil ──');
    const camara = { center: [-89.73, 21.10], zoom: 17, pitch: 50, bearing: 20 };
    const medir = async (contexto, nombre, pantalla) => {
        const pagina = await contexto.newPage();
        await pagina.goto(`${BASE}/cadena_arboles.html`);
        await pagina.waitForFunction(() => window.__listo, null, { timeout: 90000 });
        // La página fija el mapa a 1280×760; aquí ocupa la pantalla del aparato,
        // como en la app (si no, el "teléfono" tendría pantalla de escritorio).
        await pagina.evaluate(({ width, height }) => {
            const c = window.__mapa.getContainer();
            c.style.width = `${width}px`;
            c.style.height = `${height}px`;
            window.__mapa.resize();
        }, pantalla);
        await pagina.evaluate((c) => window.__mapa.jumpTo(c), camara);
        let n = 0;
        for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 750));
            const m = await pagina.evaluate(() => window.__capa._ultimosPuntos.length);
            if (m > 0 && m === n) break;
            n = m;
        }
        const r = await pagina.evaluate(() => {
            const l = window.__mapa.getCanvas();
            return { arboles: window.__capa._ultimosPuntos.length, area: l.clientWidth * l.clientHeight, dpr: window.devicePixelRatio };
        });
        await pagina.screenshot({ path: path.join(SALIDA, `densidad_${nombre}.png`) });
        await pagina.close();
        return r;
    };
    const escritorio = await navegador.newContext({ viewport: { width: 1280, height: 760 } });
    const telefono = await navegador.newContext({
        viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
    try {
        const e = await medir(escritorio, 'escritorio', { width: 1280, height: 760 });
        const t = await medir(telefono, 'telefono', { width: 390, height: 844 });
        const de = e.arboles / e.area; const dt = t.arboles / t.area;
        comprobar(t.arboles > 0, `teléfono (DPR ${t.dpr}): ${t.arboles} árboles`);
        comprobar(dt >= de * 0.5, `densidad en pantalla: teléfono ${(dt * 1e4).toFixed(1)} vs escritorio ${(de * 1e4).toFixed(1)} árboles por 100×100 px CSS`);
    } finally {
        await escritorio.close();
        await telefono.close();
    }
}
