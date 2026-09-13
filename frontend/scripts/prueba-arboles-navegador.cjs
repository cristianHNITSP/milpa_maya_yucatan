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
    const navegador = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        await faseCapa(navegador);
        if (!process.env.SOLO_CAPA) await faseCadena(navegador);
        if (!process.env.SOLO_CAPA) await faseRecorrido(navegador);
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
    await pagina.screenshot({ path: path.join(SALIDA, 'capa_tras_restaurar.png') });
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
    pagina.on('console', (m) => { if (m.text().includes('[perf][vista]')) vistas.push(m.text()); });
    await pagina.goto(`${BASE}/cadena_arboles.html`);
    await pagina.waitForFunction(() => window.__listo, null, { timeout: 90000 });
    // Instrumento: envuelve `actualizarArboles` para contar, EN PANTALLA, los
    // árboles que nacen, mueren y renacen (mueren y vuelven en menos de 4 s).
    await pagina.evaluate(() => {
        const capa = window.__capa; const m = window.__mapa;
        const orig = capa.actualizarArboles.bind(capa);
        const clave = (t) => `${t.lng.toFixed(6)},${t.lat.toFixed(6)}`;
        const met = { nacen: 0, mueren: 0, renacen: 0, vaciados: 0 };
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
                if (muertos.has(k) && ahora - muertos.get(k) < 4000) met.renacen++;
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
    await pagina.screenshot({ path: path.join(SALIDA, 'cienaga_progreso.png') });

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
    await pagina.screenshot({ path: path.join(SALIDA, 'cienaga_z20.png') });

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
        await pagina.evaluate(() => Object.assign(window.__met, { nacen: 0, mueren: 0, renacen: 0, vaciados: 0 }));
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
            `${nombre}: en pantalla nacen ${met.nacen}, mueren ${met.mueren}, renacen en < 4 s ${met.renacen} (tope ${Math.round(topeRenacen * 100)} % de las muertes)`);
        comprobar(apilados < 0.01, `${nombre}: ${(apilados * 100).toFixed(2)} % de árboles apilados (tope 1 %)`);
    }
    await pagina.close();
}
