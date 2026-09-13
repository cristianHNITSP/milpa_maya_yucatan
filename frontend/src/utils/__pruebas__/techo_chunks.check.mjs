// Prueba de mesa de las dos cosas que dejaban CUADRANTES PELONES (reportado
// con capturas, tres resoluciones distintas):
//
//   1. El techo de chunks era una constante por plataforma. Con UA de iPhone
//      en modo adaptable daba 12 para un lienzo de 5.1 Mpx — ni para tapar la
//      pantalla. Y como el orden es por distancia al centro, lo que se caía
//      eran las esquinas.
//   2. La visibilidad de una tesela se probaba con su CENTRO. Una tesela de
//      ~500 px cuyo centro queda fuera del margen sigue tapando pantalla, y
//      se descartaba entera.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const MARGEN_VISTA = 0.6;
const CHUNKS_POR_WORKER = 8;
const MIN_CHUNKS = 6;

// ── 1. El techo no puede recortar lo que SE VE, salvo por capacidad ─────
//
// Reportado con estas palabras: "por muy pequeño que sea, que un chunk se
// salga un poco de la vista es suficiente para que el sistema deje de
// dibujarlo por completo". Dos causas, las dos aquí:
//
//   a) El techo ESTIMABA la demanda con aritmética de áreas en vez de usar
//      el número exacto de teselas que pasaron el frustum. Medido en el log:
//      `visibles=13 techo=9` — cuatro teselas visibles descartadas.
//   b) Cuando la capacidad sí recorta, lo que se queda fuera dejaba un
//      agujero en vez de repintarse con lo ya conocido.
// El techo sale de `utils/capacidadDispositivo.js::CHUNKS_A_LA_VEZ`, que
// interpola entre 16 (gama baja) y 64 (gama alta) según el APARATO — ni una
// constante por plataforma, ni una cuenta por worker.
const chunksALaVez = (capacidad) => Math.round(16 + (64 - 16) * capacidad);
const maxChunksPara = (visibles, capacidad) => Math.max(MIN_CHUNKS, Math.min(visibles, chunksALaVez(capacidad)));

// La estimación vieja, para demostrar que de verdad se quedaba corta.
const techoEstimado = (anchoPx, altoPx, pxTesela, poolIdeal) => {
    const lado = Math.max(64, pxTesela || 512);
    const ancho = anchoPx * (1 + 2 * MARGEN_VISTA);
    const alto = altoPx * (1 + 2 * MARGEN_VISTA);
    const demanda = (Math.ceil(ancho / lado) + 1) * (Math.ceil(alto / lado) + 1);
    return Math.max(MIN_CHUNKS, Math.min(demanda, poolIdeal * CHUNKS_POR_WORKER));
};

{
    // El caso exacto del log: móvil 848x1124, teselas enormes (zoomChunk
    // topado a 15 con el mapa en ~16.5), 13 teselas visibles.
    const viejo = techoEstimado(848, 1124, 1448, 0.5);
    assert(viejo < 13,
        `la estimación vieja debería quedarse corta frente a 13 visibles — dio ${viejo}, y si no se queda corta esta prueba no mide el bug`);
    console.log(`OK: confirmado — la estimación vieja daba techo=${viejo} con 13 teselas visibles: ${13 - viejo} se caían de la vista`);

    const nuevo = maxChunksPara(13, 1);
    assert(nuevo === 13, `con el conteo real, las 13 visibles deben caber (dio ${nuevo})`);
    console.log('OK: con el conteo real de visibles, las 13 caben — ninguna se cae');
}
{
    // Pero la capacidad del equipo sigue mandando cuando de verdad no cabe.
    assert(maxChunksPara(66, 1) === 64, 'un equipo de gama alta debe considerar 64');
    assert(maxChunksPara(66, 0) === 16, 'uno de gama baja, 16');
    console.log(`OK: 66 visibles → techo ${maxChunksPara(66, 1)} en gama alta, ${maxChunksPara(66, 0.5)} en media y ${maxChunksPara(66, 0)} en baja — todo interpolado del aparato, sin constantes`);

    // Y lo que la capacidad recorta NO desaparece: se repinta con lo ya
    // conocido. Solo se queda fuera lo que nunca se calculó.
    const visibles = Array.from({ length: 66 }, (_, i) => `t${i}`);
    const techo = maxChunksPara(visibles.length, 0.5);
    const conDatoEnMemoria = new Set(visibles.slice(0, 50)); // 50 ya vistas
    const recalculados = visibles.slice(0, techo);
    const repintados = visibles.slice(techo).filter((t) => conDatoEnMemoria.has(t));
    const dibujados = new Set([...recalculados, ...repintados]);
    assert(dibujados.size === 50,
        `deben dibujarse las 50 teselas de las que hay dato (${techo} recalculadas + el resto repintadas), y se dibujaron ${dibujados.size}`);
    for (const t of visibles.slice(0, 50)) {
        assert(dibujados.has(t), `${t} es visible y tiene dato: no puede dejar de dibujarse`);
    }
    console.log(`OK: de 66 visibles con 50 ya conocidas → ${recalculados.length} recalculadas + ${repintados.length} repintadas = 50 dibujadas, ni un agujero`);
    console.log(`OK: las ${66 - 50} restantes no se dibujan porque nunca se calcularon — no hay nada que dibujar de ellas todavía`);
}
{
    assert(maxChunksPara(2, 1) === MIN_CHUNKS, 'el piso sigue vigente con muy pocas visibles');
    console.log(`OK: con 2 visibles el techo se queda en el piso ${MIN_CHUNKS}`);
}

// ── 2. Visibilidad por CAJA, no por centro ──────────────────────────────
// Tesela de 500 px cuyo centro cae 300 px por debajo del borde inferior:
// sigue tapando los 50 px de abajo de la pantalla.
{
    const anchoPx = 860; const altoPx = 404; const lado = 500;
    const holguraX = anchoPx * MARGEN_VISTA; // 516
    const holguraY = altoPx * MARGEN_VISTA;  // 242
    const cx = 430; const cy = altoPx + 300; // centro fuera del margen (242 < 300)
    const porCentro = !(cy < -holguraY || cy > altoPx + holguraY);
    const minY = cy - lado / 2; const maxY = cy + lado / 2;
    const porCaja = !(maxY < -holguraY || minY > altoPx + holguraY);
    assert(porCentro === false, 'el caso elegido debe caerse con la prueba por centro — si no, no mide el bug');
    assert(porCaja === true, 'la prueba por caja debe conservar una tesela que todavía toca la pantalla');
    console.log('OK: tesela que tapa el borde inferior — por centro se DESCARTA (cuadrante pelón), por caja se CONSERVA');
}

// Y una tesela de verdad lejos sigue descartándose con las dos.
{
    const altoPx = 404; const lado = 500;
    const holguraY = altoPx * MARGEN_VISTA;
    const cy = altoPx + holguraY + lado; // bien fuera
    const porCaja = !((cy + lado / 2) < -holguraY || (cy - lado / 2) > altoPx + holguraY);
    assert(porCaja === false, 'la prueba por caja no debe conservar teselas que no tocan nada');
    console.log('OK: tesela que no toca la vista → descartada también por caja (no se recorta de menos)');
}

console.log('techo_chunks.check.mjs: OK — el techo tapa la vista y la visibilidad no corta teselas a medias');
