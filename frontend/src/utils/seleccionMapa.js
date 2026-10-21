// La SELECCIÓN de una parcela en el mapa: «fijar blanco», en todos los temas.
//
// Al tocar una parcela: cuatro esquinas de encuadre que se cierran sobre
// ella, su contorno que se traza, una etiqueta con el nombre y las hectáreas
// y, con el tema industrial, anillos polares en el suelo (referencias de
// Arknights: Endfield del usuario).
//
// ── Por qué capas del mapa y no un SVG encima ───────────────────────────
//
// La primera versión era un SVG sobre el lienzo redibujado en cada `move`:
// ~220 `project()` por cuadro, el DOM rehecho con `innerHTML`, el texto
// medido con `getComputedTextLength` (fuerza un recálculo de diseño) y
// filtros de desenfoque compuestos sobre toda la pantalla. Y como se
// pintaba en el rAF SIGUIENTE al del mapa, iba un cuadro tarde: «parece
// temblar tratando de seguir la cámara» (reportado, con el procesador
// cargado al seleccionar).
//
// Ahora lo del suelo son capas GeoJSON de MapLibre (en metros, se mueven en
// el mismo cuadro que el mapa y sin costo propio) y la etiqueta es un
// `Marker` HTML, que MapLibre coloca dentro de su render. La entrada anima
// unos 30 cuadros (`setData`/`setPaintProperty`) y luego CERO trabajo por
// cuadro: la cámara se mueve y nadie recalcula nada.
//
// La etiqueta usa la fuente y el radio de la app (seleccionMapa.css): la
// primera era un rectángulo de esquinas vivas con una fuente propia y se
// salía de su caja (reportado).
import maplibregl from 'maplibre-gl';

const M_POR_GRADO = 111320;
const DURACION_MS = 900;
export const FUENTE_SELECCION = 'seleccion-fuente';
const CAPAS = ['seleccion-anillos', 'seleccion-contorno-halo', 'seleccion-contorno', 'seleccion-esquinas'];

const facil = (t) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
const tramo = (t, desde, hasta) => facil((t - desde) / (hasta - desde));
const menosMovimiento = () => document.body.classList.contains('ax-reduce-motion')
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const token = (nombre, respaldo) =>
    getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || respaldo;

/** Hectáreas de un anillo [lng, lat]. */
export function hectareasDe(anillo) {
    if (!(anillo?.length >= 3)) return 0;
    const lat0 = anillo[0][1] * Math.PI / 180;
    const kx = M_POR_GRADO * Math.cos(lat0);
    let a = 0;
    for (let i = 0; i < anillo.length; i += 1) {
        const [x1, y1] = anillo[i]; const [x2, y2] = anillo[(i + 1) % anillo.length];
        a += (x1 * kx) * (y2 * M_POR_GRADO) - (x2 * kx) * (y1 * M_POR_GRADO);
    }
    return Math.abs(a) / 2 / 10000;
}

/** Marco local en metros alrededor del centro del anillo. Exportado para la
 *  prueba. */
export function marcoDe(anillo) {
    const n = anillo.length;
    const c = anillo.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[1] / n], [0, 0]);
    const kx = M_POR_GRADO * Math.cos(c[1] * Math.PI / 180);
    const xy = anillo.map(([lng, lat]) => [(lng - c[0]) * kx, (lat - c[1]) * M_POR_GRADO]);
    const xs = xy.map((p) => p[0]); const ys = xy.map((p) => p[1]);
    const caja = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const radio = Math.max(...xy.map(([x, y]) => Math.hypot(x, y)));
    const aLL = ([x, y]) => [c[0] + x / kx, c[1] + y / M_POR_GRADO];
    return { c, caja, radio, aLL };
}

/** Las cuatro esquinas de encuadre a `holgura` m de la caja, como líneas. */
export function esquinasEn(marco, holgura) {
    const [x0, y0, x1, y1] = marco.caja;
    const l = Math.max(3, Math.min(14, Math.min(x1 - x0, y1 - y0) * 0.22));
    const e = (x, y, sx, sy) => [[x + sx * l, y], [x, y], [x, y + sy * l]].map(marco.aLL);
    const h = holgura;
    return [e(x0 - h, y0 - h, 1, 1), e(x1 + h, y0 - h, -1, 1), e(x1 + h, y1 + h, -1, -1), e(x0 - h, y1 + h, 1, -1)];
}

function anillosPolares(marco, escala) {
    const lineas = [];
    const radios = [1.35, 2.1, 3.2].map((k) => marco.radio * k * escala);
    for (const r of radios) {
        const anillo = [];
        for (let i = 0; i <= 72; i += 1) {
            const a = (i / 72) * Math.PI * 2;
            anillo.push(marco.aLL([r * Math.cos(a), r * Math.sin(a)]));
        }
        lineas.push(anillo);
    }
    for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        lineas.push([radios[0], radios[2] * 1.08].map((r) => marco.aLL([r * Math.cos(a), r * Math.sin(a)])));
    }
    return lineas;
}

export function crearSeleccion(map) {
    let marcador = null;
    let raf = 0;
    let vigente = null;   // { anillo, marco, industrial, t0 }

    const colores = (industrial) => (industrial
        ? { acento: token('--ind-acento', '#FFE600'), tenue: token('--ind-curva-maestra', 'rgba(214,206,104,0.62)') }
        : { acento: token('--ion-color-primary', '#235c74'), tenue: token('--ion-color-primary', '#235c74') });

    const coleccion = (esq, anillos) => ({
        type: 'FeatureCollection',
        features: [
            { type: 'Feature', properties: { k: 'contorno' }, geometry: { type: 'LineString', coordinates: [...vigente.anillo, vigente.anillo[0]] } },
            { type: 'Feature', properties: { k: 'esquinas' }, geometry: { type: 'MultiLineString', coordinates: esq } },
            ...(anillos ? [{ type: 'Feature', properties: { k: 'anillos' }, geometry: { type: 'MultiLineString', coordinates: anillos } }] : []),
        ],
    });

    function asegurarCapas() {
        if (!map.getSource(FUENTE_SELECCION)) {
            map.addSource(FUENTE_SELECCION, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, lineMetrics: true });
        }
        const { acento, tenue } = colores(vigente?.industrial);
        const linea = (id, k, paint) => {
            if (map.getLayer(id)) return;
            map.addLayer({
                id, type: 'line', source: FUENTE_SELECCION, filter: ['==', ['get', 'k'], k],
                layout: { 'line-cap': 'round', 'line-join': 'round' }, paint,
            });
        };
        linea('seleccion-anillos', 'anillos', { 'line-color': tenue, 'line-width': 1, 'line-opacity': 0 });
        linea('seleccion-contorno-halo', 'contorno', { 'line-color': acento, 'line-width': 9, 'line-blur': 6, 'line-opacity': 0 });
        linea('seleccion-contorno', 'contorno', { 'line-color': acento, 'line-width': 2.4, 'line-opacity': 1 });
        linea('seleccion-esquinas', 'esquinas', { 'line-color': acento, 'line-width': 2.6, 'line-opacity': 0 });
    }

    function pintarColores() {
        const { acento, tenue } = colores(vigente.industrial);
        for (const id of ['seleccion-contorno-halo', 'seleccion-contorno', 'seleccion-esquinas']) {
            map.setPaintProperty(id, 'line-color', acento);
        }
        map.setPaintProperty('seleccion-anillos', 'line-color', tenue);
    }

    // Un cuadro de la entrada. `t` en ms desde que se eligió.
    function cuadro() {
        raf = 0;
        if (!vigente || !map.style || !map.getSource(FUENTE_SELECCION)) return;
        const t = menosMovimiento() ? DURACION_MS : performance.now() - vigente.t0;
        const { marco, industrial } = vigente;
        const lado = Math.max(marco.caja[2] - marco.caja[0], marco.caja[3] - marco.caja[1]);
        const k = tramo(t, 0, 420);
        const esq = esquinasEn(marco, lado * 0.06 + (1 - k) * lado * 0.6);
        const anillos = industrial ? anillosPolares(marco, 0.7 + 0.3 * tramo(t, 80, 800)) : null;
        map.getSource(FUENTE_SELECCION).setData(coleccion(esq, anillos));
        // El contorno se TRAZA: degradado sobre el avance de la línea.
        const p = tramo(t, 200, 800);
        const { acento } = colores(industrial);
        map.setPaintProperty('seleccion-contorno', 'line-gradient', p >= 1 ? null
            : ['step', ['line-progress'], acento, Math.max(0.0001, p), 'rgba(0,0,0,0)']);
        map.setPaintProperty('seleccion-esquinas', 'line-opacity', k);
        map.setPaintProperty('seleccion-contorno-halo', 'line-opacity', 0.55 * Math.sin(Math.min(1, t / 900) * Math.PI) + 0.12 * p);
        map.setPaintProperty('seleccion-anillos', 'line-opacity', industrial ? 0.5 * tramo(t, 80, 800) : 0);
        if (t < DURACION_MS) raf = requestAnimationFrame(cuadro);
    }

    function etiqueta(nombre, hectareas, industrial) {
        const el = document.createElement('div');
        el.className = `seleccion-etiqueta${industrial ? ' seleccion-etiqueta--industrial' : ''}`;
        el.setAttribute('aria-hidden', 'true');
        const titulo = document.createElement('span');
        titulo.className = 'seleccion-etiqueta__titulo';
        titulo.textContent = nombre || 'Parcela';
        const sub = document.createElement('span');
        sub.className = 'seleccion-etiqueta__sub';
        sub.textContent = `${hectareas.toFixed(2)} ha`;
        el.append(titulo, sub);
        // MapLibre coloca el marcador con `transform` en SU elemento: la
        // animación de entrada va en el de dentro o lo descolocaría.
        const caja = document.createElement('div');
        caja.append(el);
        return caja;
    }

    return {
        /** Fija la selección sobre `anillo` ([lng, lat], ≥ 3 vértices). */
        mostrar(anillo, { nombre = '', industrial = false } = {}) {
            const marco = marcoDe(anillo);
            vigente = { anillo, marco, industrial, t0: performance.now() };
            asegurarCapas();
            pintarColores();
            // La etiqueta, sobre el punto más al norte del contorno: no tapa
            // la parcela y queda por encima de ella al inclinar la cámara.
            const norte = anillo.reduce((m, q) => (q[1] > m[1] ? q : m), anillo[0]);
            marcador?.remove();
            marcador = new maplibregl.Marker({
                element: etiqueta(nombre, hectareasDe(anillo), industrial), anchor: 'bottom', offset: [0, -10],
            }).setLngLat(norte).addTo(map);
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(cuadro);
        },
        ocultar() {
            vigente = null;
            cancelAnimationFrame(raf); raf = 0;
            marcador?.remove(); marcador = null;
            if (map.style) map.getSource(FUENTE_SELECCION)?.setData({ type: 'FeatureCollection', features: [] });
        },
        destruir() {
            this.ocultar();
            if (!map.style) return;
            for (const id of CAPAS) if (map.getLayer(id)) map.removeLayer(id);
            if (map.getSource(FUENTE_SELECCION)) map.removeSource(FUENTE_SELECCION);
        },
    };
}
