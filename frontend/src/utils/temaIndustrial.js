// Tema industrial del MAPA — inspirado en Arknights: Endfield.
//
// Antes el «tema Endfield» (utils/estiloVisual.js) solo vestía el equipo y la
// parcela. Pedido: «un nuevo tema para absolutamente todo el mapa», con las
// referencias del usuario (capturas del juego): suelo negro con una retícula
// de puntos, curvas de nivel amarillo oliva, zonas como placas ámbar, lo
// seleccionado como maqueta blanca con filo amarillo, rótulos en mayúsculas
// espaciadas. En claro, la otra referencia: maqueta de yeso blanco con
// acentos naranja. Los colores son tokens (`--ind-*`, theme/variables.css).
//
// Tres piezas:
//   1. Curvas de nivel generadas AQUÍ de nuestro propio relieve (INEGI 15 m
//      dentro de Yucatán, Terrarium fuera; `teselaElevacion` del protocolo
//      híbrido). Sin servicio externo y sin red, igual que el relieve.
//   2. Tramas (puntos del suelo, rayado del agua y de las placas) como
//      imágenes del estilo.
//   3. El retinte: cada capa existente cambia de color/fuente con
//      `setPaintProperty`/`setLayoutProperty`, guardando el valor original
//      para DESHACERLO entero al apagar el tema (no se recrea el estilo).
import maplibregl from 'maplibre-gl';
import { teselaElevacion } from './relieveHybrid';
import { pixelesDeImagen } from './pixelesImagen';

const ZOOM_DEM_MAX = 13;
export const FUENTE_CURVAS = 'industrial-curvas';
export const CAPA_CURVAS = 'industrial-curvas';
export const CAPA_VELO = 'industrial-puntos';
export const CAPA_TRAMA_PARCELA = 'industrial-trama-parcela';

const token = (nombre, respaldo) =>
    getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || respaldo;

/** Los colores del tema en ESTE momento (claro u oscuro, según la app). */
export function paletaIndustrial() {
    return {
        suelo: token('--ind-suelo', '#0B0C0E'),
        tierra: token('--ind-tierra', '#121417'),
        puntos: token('--ind-puntos', 'rgba(255,255,255,0.1)'),
        agua: token('--ind-agua', '#07090B'),
        aguaTrama: token('--ind-agua-trama', 'rgba(140,150,160,0.16)'),
        curva: token('--ind-curva', 'rgba(196,190,98,0.3)'),
        curvaMaestra: token('--ind-curva-maestra', 'rgba(214,206,104,0.62)'),
        calle: token('--ind-calle', '#3A3D42'),
        calleFilo: token('--ind-calle-filo', '#17191C'),
        edificioBajo: token('--ind-edificio-bajo', '#8D9097'),
        edificioAlto: token('--ind-edificio-alto', '#E4E5E7'),
        texto: token('--ind-texto', '#F2F2EE'),
        textoTenue: token('--ind-texto-tenue', '#A7A9AD'),
        halo: token('--ind-halo', 'rgba(8,9,11,0.85)'),
        limite: token('--ind-limite', 'rgba(196,198,204,0.45)'),
        acento: token('--ind-acento', '#FFE600'),
        placa: token('--ind-placa', '#D9821F'),
        alerta: token('--ind-alerta', '#FF4B2B'),
        sateliteBrillo: Number(token('--ind-satelite-brillo', '0.38')),
        sateliteBase: Number(token('--ind-satelite-base', '0')),
        arbolBajo: token('--ind-arbol-bajo', '#2A2C30'),
        arbolAlto: token('--ind-arbol-alto', '#B9BBBF'),
    };
}

// ── 1. Curvas de nivel ──────────────────────────────────────────────────
//
// Equidistancia por zoom. Yucatán es casi plano (0–250 m): con las de un
// mapa de montaña (10–20 m) no saldría nada fuera del Puuc. Cada 5ª, maestra.
// Más espaciadas de lo que pide un mapa de campo: el karst de Yucatán tiene
// lomitas de 1–3 m por todas partes, y con curvas cada 2 m el llano se
// llenaba de circulitos (medido en captura); así destacan las sierritas.
export const equidistancia = (z) => (z <= 11 ? 20 : z <= 12 ? 10 : z <= 13 ? 5 : z <= 14 ? 4 : z <= 15 ? 2 : 1);
const MAESTRA_CADA = 5;
const MUESTRAS = 129;            // rejilla de muestreo por tesela (128 celdas)
const LADO_SALIDA = 512;         // tesela de 256 px pintada al doble: líneas finas

const cacheDem = new Map();      // `z/x/y` → Float32Array(256*256) o null
const TOPE_CACHE_DEM = 48;
async function elevaciones(z, x, y) {
    const clave = `${z}/${x}/${y}`;
    if (cacheDem.has(clave)) return cacheDem.get(clave);
    const promesa = (async () => {
        const r = await teselaElevacion(z, x, y);
        if (!r) return null;
        const img = r.pixeles ?? await pixelesDeImagen(new Uint8Array(r.bytes));
        if (!img || img.width !== 256) return null;
        const e = new Float32Array(256 * 256);
        const d = img.data;
        for (let i = 0, k = 0; i < e.length; i += 1, k += 4) {
            // Codificación mapbox: −10000 + (R·65536 + G·256 + B)·0.1
            e[i] = -10000 + (d[k] * 65536 + d[k + 1] * 256 + d[k + 2]) * 0.1;
        }
        return e;
    })();
    cacheDem.set(clave, promesa);
    if (cacheDem.size > TOPE_CACHE_DEM) cacheDem.delete(cacheDem.keys().next().value);
    promesa.catch(() => cacheDem.delete(clave));
    return promesa;
}

/** Rejilla MUESTRAS×MUESTRAS de elevación de la tesela z/x/y (bilineal sobre
 *  el antecesor en z13 cuando se pide más cerca), suavizada 3×3. Exportada
 *  para la prueba. */
export function rejillaDe(dem, dz, sx, sy) {
    const n = MUESTRAS;
    const g = new Float32Array(n * n);
    const lado = 256 / 2 ** dz;
    for (let j = 0; j < n; j += 1) {
        const v = Math.min(255, sy * lado + (j / (n - 1)) * lado);
        const y0 = Math.min(254, Math.floor(v)); const fy = v - y0;
        for (let i = 0; i < n; i += 1) {
            const u = Math.min(255, sx * lado + (i / (n - 1)) * lado);
            const x0 = Math.min(254, Math.floor(u)); const fx = u - x0;
            const a = dem[y0 * 256 + x0]; const b = dem[y0 * 256 + x0 + 1];
            const c = dem[(y0 + 1) * 256 + x0]; const d = dem[(y0 + 1) * 256 + x0 + 1];
            g[j * n + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
        }
    }
    // Suavizado (dos pasadas 3×3): el CEM de 15 m trae ruido de ±0.5 m que,
    // con curvas cada metro, dibuja dientes de sierra en vez de líneas.
    return suavizar(suavizar(g, n), n);
}

function suavizar(g, n) {
    const s = new Float32Array(n * n);
    for (let j = 0; j < n; j += 1) {
        for (let i = 0; i < n; i += 1) {
            let t = 0; let k = 0;
            for (let dj = -1; dj <= 1; dj += 1) {
                const jj = j + dj; if (jj < 0 || jj >= n) continue;
                for (let di = -1; di <= 1; di += 1) {
                    const ii = i + di; if (ii < 0 || ii >= n) continue;
                    t += g[jj * n + ii]; k += 1;
                }
            }
            s[j * n + i] = t / k;
        }
    }
    return s;
}

/** Segmentos de las curvas (marching squares) sobre la rejilla `g`, como
 *  `{ menor: [x0,y0,x1,y1,...], maestra: [...] }` en celdas. Exportada para la
 *  prueba. Sin curva en ≤ 0.5 m: el mar, plano, no tiene nada que dibujar. */
export function segmentosCurvas(g, n, intervalo) {
    const menor = []; const maestra = [];
    for (let j = 0; j < n - 1; j += 1) {
        for (let i = 0; i < n - 1; i += 1) {
            const a = g[j * n + i]; const b = g[j * n + i + 1];
            const c = g[(j + 1) * n + i + 1]; const d = g[(j + 1) * n + i];
            const lo = Math.min(a, b, c, d); const hi = Math.max(a, b, c, d);
            let nivel = Math.ceil(lo / intervalo) * intervalo;
            for (; nivel <= hi; nivel += intervalo) {
                if (nivel <= 0.5) continue;
                const caso = (a >= nivel ? 8 : 0) | (b >= nivel ? 4 : 0) | (c >= nivel ? 2 : 0) | (d >= nivel ? 1 : 0);
                if (caso === 0 || caso === 15) continue;
                const t = (p, q) => (nivel - p) / ((q - p) || 1e-6);
                const arriba = [i + t(a, b), j]; const derecha = [i + 1, j + t(b, c)];
                const abajo = [i + t(d, c), j + 1]; const izquierda = [i, j + t(a, d)];
                const lista = Math.round(nivel / intervalo) % MAESTRA_CADA === 0 ? maestra : menor;
                const seg = (p, q) => lista.push(p[0], p[1], q[0], q[1]);
                switch (caso) {
                    case 1: case 14: seg(izquierda, abajo); break;
                    case 2: case 13: seg(abajo, derecha); break;
                    case 3: case 12: seg(izquierda, derecha); break;
                    case 4: case 11: seg(arriba, derecha); break;
                    case 6: case 9: seg(arriba, abajo); break;
                    case 7: case 8: seg(izquierda, arriba); break;
                    case 5: seg(izquierda, arriba); seg(abajo, derecha); break;
                    case 10: seg(arriba, derecha); seg(izquierda, abajo); break;
                    default: break;
                }
            }
        }
    }
    return { menor, maestra };
}

let versionCurvas = 0;
let registrado = false;
export function registrarProtocoloCurvas() {
    if (registrado) return;
    registrado = true;
    maplibregl.addProtocol('curvas-ind', async (params) => {
        const m = params.url.match(/curvas-ind:\/\/\d+\/(\d+)\/(\d+)\/(\d+)/);
        if (!m) throw new Error(`URL de curvas inválida: ${params.url}`);
        const [z, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const zd = Math.min(z, ZOOM_DEM_MAX);
        const dz = z - zd;
        const dem = await elevaciones(zd, x >> dz, y >> dz);
        const lienzo = new OffscreenCanvas(LADO_SALIDA, LADO_SALIDA);
        if (dem) {
            const sx = x & ((1 << dz) - 1); const sy = y & ((1 << dz) - 1);
            const g = rejillaDe(dem, dz, sx, sy);
            const { menor, maestra } = segmentosCurvas(g, MUESTRAS, equidistancia(z));
            const p = paletaIndustrial();
            const k = LADO_SALIDA / (MUESTRAS - 1);
            const ctx = lienzo.getContext('2d');
            ctx.lineCap = 'round';
            for (const [lista, color, ancho] of [[menor, p.curva, 1.3], [maestra, p.curvaMaestra, 2.2]]) {
                if (!lista.length) continue;
                ctx.strokeStyle = color;
                ctx.lineWidth = ancho;
                ctx.beginPath();
                for (let q = 0; q < lista.length; q += 4) {
                    ctx.moveTo(lista[q] * k, lista[q + 1] * k);
                    ctx.lineTo(lista[q + 2] * k, lista[q + 3] * k);
                }
                ctx.stroke();
            }
        }
        // BYTES y no un ImageBitmap: MapLibre sube cada tesela a una textura
        // compartida y un bitmap invalidado la dejaba con otra tesela dentro
        // (ver utils/sateliteTeselas.js, la misma trampa).
        const blob = await lienzo.convertToBlob({ type: 'image/png' });
        return { data: await blob.arrayBuffer() };
    });
}

const fuenteCurvas = () => ({
    type: 'raster',
    tiles: [`curvas-ind://${versionCurvas}/{z}/{x}/{y}`],
    tileSize: 256,
    minzoom: 10,
    maxzoom: 17,
});

// ── 2. Tramas ───────────────────────────────────────────────────────────
function imagen(lado, pintar) {
    const c = document.createElement('canvas');
    c.width = lado; c.height = lado;
    const g = c.getContext('2d');
    pintar(g, lado);
    return g.getImageData(0, 0, lado, lado);
}
function tramas(p) {
    return {
        // La retícula de puntos del suelo (todas las referencias la tienen).
        'ind-puntos': imagen(14, (g, l) => {
            g.fillStyle = p.suelo; g.fillRect(0, 0, l, l);
            g.fillStyle = p.puntos; g.beginPath(); g.arc(l / 2, l / 2, 1.05, 0, Math.PI * 2); g.fill();
        }),
        'ind-puntos-tierra': imagen(14, (g, l) => {
            g.fillStyle = p.tierra; g.fillRect(0, 0, l, l);
            g.fillStyle = p.puntos; g.beginPath(); g.arc(l / 2, l / 2, 1.05, 0, Math.PI * 2); g.fill();
        }),
        // La retícula de puntos SOBRE la foto y la vegetación (fondo
        // transparente): en la referencia el suelo entero lleva los puntos.
        'ind-puntos-velo': imagen(14, (g, l) => {
            g.clearRect(0, 0, l, l);
            g.fillStyle = p.puntos; g.beginPath(); g.arc(l / 2, l / 2, 1.05, 0, Math.PI * 2); g.fill();
        }),
        // El agua rayada fino, casi negra.
        'ind-agua': imagen(12, (g, l) => {
            g.fillStyle = p.agua; g.fillRect(0, 0, l, l);
            g.strokeStyle = p.aguaTrama; g.lineWidth = 1;
            g.beginPath(); g.moveTo(0, l); g.lineTo(l, 0); g.moveTo(-l / 2, l / 2); g.lineTo(l / 2, -l / 2);
            g.moveTo(l / 2, l * 1.5); g.lineTo(l * 1.5, l / 2); g.stroke();
        }),
        // El rayado diagonal de las zonas («THE HUB» de la referencia).
        'ind-trama-placa': imagen(10, (g, l) => {
            g.clearRect(0, 0, l, l);
            g.strokeStyle = p.acento; g.globalAlpha = 0.55; g.lineWidth = 1.4;
            g.beginPath(); g.moveTo(0, l); g.lineTo(l, 0); g.moveTo(-l / 2, l / 2); g.lineTo(l / 2, -l / 2);
            g.moveTo(l / 2, l * 1.5); g.lineTo(l * 1.5, l / 2); g.stroke();
        }),
    };
}
function ponerTramas(map, p) {
    for (const [id, datos] of Object.entries(tramas(p))) {
        if (map.hasImage(id)) map.updateImage(id, datos);
        else map.addImage(id, datos, { pixelRatio: 2 });
    }
}

// ── 3. El retinte, reversible ───────────────────────────────────────────
const originales = new WeakMap();   // map → Map('tipo|id|prop' → valor)
function poner(map, tipo, id, prop, valor) {
    if (!map.getLayer(id)) return;
    let guardados = originales.get(map);
    if (!guardados) { guardados = new Map(); originales.set(map, guardados); }
    const clave = `${tipo}|${id}|${prop}`;
    if (!guardados.has(clave)) {
        guardados.set(clave, tipo === 'paint' ? map.getPaintProperty(id, prop) : map.getLayoutProperty(id, prop));
    }
    try {
        if (tipo === 'paint') map.setPaintProperty(id, prop, valor);
        else map.setLayoutProperty(id, prop, valor);
    } catch (err) {
        console.warn('[tema industrial] no se pudo cambiar', id, prop, err?.message ?? err);
    }
}
function restaurar(map) {
    const guardados = originales.get(map);
    if (!guardados) return;
    for (const [clave, valor] of guardados) {
        const [tipo, id, prop] = clave.split('|');
        if (!map.getLayer(id)) continue;
        try {
            if (tipo === 'paint') map.setPaintProperty(id, prop, valor ?? null);
            else map.setLayoutProperty(id, prop, valor ?? null);
        } catch { /* la capa cambió de forma: se queda como esté */ }
    }
    guardados.clear();
}

const CALLES = ['topo-calles', 'ciudad3d-calles', 'ciudad3d-calles-tunel', 'ciudad3d-calles-puente-plano', 'ciudad3d-peatonales'];
const FILOS = ['topo-calles-filo', 'ciudad3d-calles-filo', 'ciudad3d-calles-puente-filo', 'ciudad3d-peatonales-filo'];
const ROTULOS_AREA = ['estados-nombres', 'municipios-nombres'];
const ROTULOS_PUNTO = ['rotulos-ciudades', 'rotulos-villas', 'rotulos-pueblos', 'ciudad3d-rotulos',
    'ciudad3d-historicos-rotulos', 'ciudad3d-infraestructura-rotulos', 'ciudad3d-calles-rotulos',
    'ciudad3d-poi-rotulos', 'denue-poi-rotulos', 'mis-parcelas-rotulo'];
const RASTERS_VEGETACION = ['cobertura-global', 'usosuelo', 'dosel', 'etiquetas'];
const conPrincipal = (ids) => ids.flatMap((id) => [id, `${id}-principal`]);

/** Mete las curvas y la capa de placas si faltan, en su sitio de la pila. */
function asegurarCapas(map, p) {
    if (!map.getSource(FUENTE_CURVAS)) map.addSource(FUENTE_CURVAS, fuenteCurvas());
    // Sobre la foto y la vegetación, debajo de calles y edificios.
    const debajoDe = ['topo-calles-filo', 'ciudad3d-calles-tunel', 'raster-capa-color'].find((id) => map.getLayer(id));
    if (!map.getLayer(CAPA_VELO)) {
        map.addLayer({ id: CAPA_VELO, type: 'background', paint: { 'background-pattern': 'ind-puntos-velo' } }, debajoDe);
    }
    if (!map.getLayer(CAPA_CURVAS)) {
        map.addLayer({ id: CAPA_CURVAS, type: 'raster', source: FUENTE_CURVAS, paint: { 'raster-fade-duration': 250 } }, debajoDe);
    }
    // El rayado de las parcelas, sobre su relleno ámbar.
    if (map.getSource('contornos-parcelas') && !map.getLayer(CAPA_TRAMA_PARCELA)) {
        map.addLayer({
            id: CAPA_TRAMA_PARCELA, type: 'fill', source: 'contornos-parcelas', minzoom: 12,
            paint: { 'fill-pattern': 'ind-trama-placa', 'fill-opacity': 0.8 },
        }, map.getLayer('contornos-parcelas-linea') ? 'contornos-parcelas-linea' : undefined);
    }
    void p;
}

// El cielo de MapLibre (el de respaldo: el nuestro, utils/cieloCapa.js, se
// apaga con este tema): azul con un horizonte duro sobre el suelo negro.
// Se funde con el suelo y la niebla, y se guarda el de antes para volver.
const cielosOriginales = new WeakMap();
function cieloIndustrial(map, p) {
    if (!cielosOriginales.has(map)) cielosOriginales.set(map, map.getSky?.() ?? null);
    try {
        map.setSky({
            'sky-color': p.suelo, 'horizon-color': p.tierra, 'fog-color': p.suelo,
            'fog-ground-blend': 0.6, 'horizon-fog-blend': 0.9, 'sky-horizon-blend': 0.9, 'atmosphere-blend': 0,
        });
    } catch { /* sin cielo en este mapa */ }
}

/** Aplica (o reaplica, tras cambiar claro/oscuro) el tema al mapa. */
export function aplicarTemaIndustrial(map) {
    if (!map?.getLayer?.('satelite')) return;
    const p = paletaIndustrial();
    cieloIndustrial(map, p);
    ponerTramas(map, p);
    asegurarCapas(map, p);

    // Suelo y tierra: negro (o yeso) con la retícula de puntos.
    for (const id of ['fondo-mundo', 'ciudad3d-fondo']) {
        poner(map, 'paint', id, 'background-color', p.suelo);
        poner(map, 'paint', id, 'background-pattern', 'ind-puntos');
    }
    for (const id of ['mundo-tierra', 'ciudad3d-mundo-tierra']) poner(map, 'paint', id, 'fill-pattern', 'ind-puntos-tierra');
    for (const id of ['ciudad3d-oceano', 'ciudad3d-agua']) poner(map, 'paint', id, 'fill-pattern', 'ind-agua');
    for (const id of ['ciudad3d-humedal-wc', 'ciudad3d-humedal-osm']) {
        poner(map, 'paint', id, 'fill-color', p.agua);
        poner(map, 'paint', id, 'fill-opacity', 0.55);
    }

    // La foto: en gris, apagada (oscuro) o lavada a yeso (claro). Sigue
    // ahí para reconocer el terreno, debajo de las curvas.
    poner(map, 'paint', 'satelite', 'raster-saturation', -1);
    poner(map, 'paint', 'satelite', 'raster-contrast', 0.12);
    poner(map, 'paint', 'satelite', 'raster-brightness-max', p.sateliteBrillo);
    poner(map, 'paint', 'satelite', 'raster-brightness-min', p.sateliteBase);
    // El topográfico de colores no casa con nada de esto: lo sustituyen las
    // curvas propias y las calles vectoriales que ya trae esa base.
    poner(map, 'paint', 'topo', 'raster-opacity', 0);
    for (const id of RASTERS_VEGETACION) {
        poner(map, 'paint', id, 'raster-saturation', -1);
        poner(map, 'paint', id, 'raster-brightness-max', p.sateliteBrillo);
        poner(map, 'paint', id, 'raster-brightness-min', p.sateliteBase);
    }

    // Calles: grafito con filo negro (yeso blanco con filo gris en claro).
    for (const id of conPrincipal(CALLES)) poner(map, 'paint', id, 'line-color', p.calle);
    for (const id of conPrincipal(FILOS)) poner(map, 'paint', id, 'line-color', p.calleFilo);
    poner(map, 'paint', 'ciudad3d-plazas', 'fill-color', p.calle);
    poner(map, 'paint', 'ciudad3d-plazas', 'fill-outline-color', p.calleFilo);

    // Edificios: maqueta monocroma, más clara cuanto más alta.
    const alto = ['coalesce', ['get', 'height'], ['get', 'render_height'], 6];
    poner(map, 'paint', 'ciudad3d-edificios', 'fill-extrusion-color',
        ['interpolate', ['linear'], alto, 0, p.edificioBajo, 30, p.edificioAlto]);
    poner(map, 'paint', 'ciudad3d-edificios-huella', 'fill-color', p.edificioBajo);
    poner(map, 'paint', 'ciudad3d-historicos-volumen', 'fill-extrusion-color', p.edificioAlto);
    poner(map, 'paint', 'ciudad3d-historicos-huella', 'fill-color', p.edificioBajo);
    poner(map, 'paint', 'ciudad3d-muelles', 'fill-extrusion-color', p.edificioAlto);

    // Límites: rayados finos.
    poner(map, 'paint', 'municipios-limite', 'line-color', p.limite);
    poner(map, 'paint', 'municipios-limite', 'line-dasharray', [3, 2]);
    poner(map, 'paint', 'municipios-limite-halo', 'line-opacity', 0);

    // Rótulos: mayúsculas espaciadas; las ÁREAS en cursiva, como los
    // nombres de zona de la referencia («VALLEY PASS», «THE HUB»).
    for (const id of ROTULOS_AREA) {
        poner(map, 'layout', id, 'text-transform', 'uppercase');
        poner(map, 'layout', id, 'text-letter-spacing', 0.28);
        poner(map, 'layout', id, 'text-font', ['Noto Sans Italic']);
        poner(map, 'paint', id, 'text-color', p.textoTenue);
        poner(map, 'paint', id, 'text-halo-color', p.halo);
    }
    for (const id of ROTULOS_PUNTO) {
        poner(map, 'layout', id, 'text-transform', 'uppercase');
        poner(map, 'layout', id, 'text-letter-spacing', 0.12);
        poner(map, 'paint', id, 'text-color', p.texto);
        poner(map, 'paint', id, 'text-halo-color', p.halo);
    }
    poner(map, 'layout', 'rotulos-ciudades', 'text-font', ['Noto Sans Bold']);

    // Mis otras parcelas: placas ámbar rayadas con filo de acento.
    poner(map, 'paint', 'contornos-parcelas-relleno', 'fill-color', p.placa);
    poner(map, 'paint', 'contornos-parcelas-relleno', 'fill-opacity', 0.28);
    poner(map, 'paint', 'contornos-parcelas-linea', 'line-color', p.acento);
    // La parcela abierta: filo de acento sobre los mecates.
    poner(map, 'paint', 'celdas-borde', 'line-color', p.acento);
}

/** Lo quita entero: valores originales, sin curvas ni rayado. */
export function quitarTemaIndustrial(map) {
    if (!map?.getStyle?.()) return;
    for (const id of [CAPA_CURVAS, CAPA_VELO, CAPA_TRAMA_PARCELA]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(FUENTE_CURVAS)) map.removeSource(FUENTE_CURVAS);
    restaurar(map);
    if (cielosOriginales.has(map)) {
        try { map.setSky(cielosOriginales.get(map) ?? undefined); } catch { /* sin cielo */ }
        cielosOriginales.delete(map);
    }
}

/** Tras cambiar claro/oscuro: las curvas se pintan con los colores de
 *  entonces, así que se piden de nuevo con otra versión de URL. */
export function renovarCurvas(map) {
    versionCurvas += 1;
    map?.getSource?.(FUENTE_CURVAS)?.setTiles?.(fuenteCurvas().tiles);
}
