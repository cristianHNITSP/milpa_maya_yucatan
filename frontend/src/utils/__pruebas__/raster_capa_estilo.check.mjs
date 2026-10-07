// Prueba de mesa de utils/rasterCapaEstilo.js (sin navegador).
globalThis.localStorage = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
const m = await import('../rasterCapaEstilo.js');
const ok = (c, t) => { if (!c) { console.error('FALLA', t); process.exit(1); } console.log('ok', t); };
let e = m.obtenerRasterCapa();
ok(!e.activo && !e.pinta, 'apagada al empezar');
m.alternarDimension('precipitacion'); e = m.obtenerRasterCapa();
ok(e.activo && e.pinta && e.dimension === 'precipitacion', 'una capa: pinta');
m.alternarDimension('et0'); e = m.obtenerRasterCapa();
ok(e.activo && !e.pinta && e.dimensiones.length === 2, 'dos capas: no pinta');
m.alternarDimension('precipitacion'); e = m.obtenerRasterCapa();
ok(e.pinta && e.dimension === 'et0', 'quitar una de dos: vuelve a pintar la otra');
m.alternarDimension('et0'); e = m.obtenerRasterCapa();
ok(!e.activo && !e.pinta, 'quitar la última: apagada');
m.establecerDimension('aptitud'); m.establecerActivo(true); e = m.obtenerRasterCapa();
ok(e.pinta && e.dimensiones.join() === 'aptitud', 'API de antes: una sola');
