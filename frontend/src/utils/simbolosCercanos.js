// Íconos que "flotan en la nada" con la cámara al ras.
//
// Reportado con captura de producción: al inclinar la cámara casi horizontal,
// los íconos de negocios, parcelas y demás se amontonan en la raya del
// horizonte y asoman por encima, en el cielo. No es un fallo de colocación:
// un ícono encara la cámara y mide lo mismo de cerca que de lejos (MapLibre
// solo lo encoge a la mitad), mientras el suelo del fondo se comprime a unos
// pocos píxeles. Los íconos de kilómetros adelante quedan más altos que el
// suelo que los sostiene.
//
// MapLibre no tiene `distance-from-center` (es de Mapbox) y la expresión
// `distance` necesita una geometría fija. Pero SÍ hay una distancia gratis:
// con la cámara inclinada, las teselas lejanas se piden a menor zoom (un
// nivel menos cada vez que se dobla la distancia, ver `calculateTileZoom` de
// MapLibre), y los filtros se evalúan con el zoom DE LA TESELA. Así que
// "zoom de la tesela ≥ zoom de la cámara − N" es "a menos de ~2^N veces la
// distancia al centro", sin tocar un solo dato.
//
// El umbral viaja en el estado global del estilo (`global-state`), y solo
// se mueve al cruzar un zoom entero o el umbral de inclinación: cada cambio
// vuelve a maquetar las teselas de esas capas. En picado vale 0 y no filtra
// nada — a cámara plana todas las teselas están a la misma distancia.
export const ESTADO_CERCANIA = 'zoomSimbolosCerca';
// Niveles que se toleran por debajo del zoom de la cámara: 2 (~4 veces la
// distancia al centro de la vista) inclinada, 1 (~2 veces) casi al ras, donde
// el suelo lejano ya ocupa unos pocos píxeles (medido: con 2, al ras a z 17
// seguía una franja de íconos a 2.7 km pegada al horizonte).
export const NIVELES_CERCANIA = 2;
const PITCH_AL_RAS = 70;
const PITCH_ENTRA = 55;
const PITCH_SALE = 50;

/** Filtro de cercanía; `margen` suma niveles (las parcelas llegan más lejos). */
export const filtroCercano = (margen = 0) => ['>=', ['zoom'],
    ['-', ['number', ['global-state', ESTADO_CERCANIA], 0], margen]];

/** `filtro` existente AND cercanía. */
export const conCercania = (filtro, margen = 0) => (filtro
    ? ['all', filtro, filtroCercano(margen)]
    : filtroCercano(margen));

/** El umbral para una cámara: 0 (sin filtro) en picado. Pura, para la prueba. */
export function umbralCercania(zoom, pitch, inclinadaAntes = false) {
    const inclinada = pitch >= PITCH_ENTRA || (inclinadaAntes && pitch > PITCH_SALE);
    const niveles = pitch >= PITCH_AL_RAS ? NIVELES_CERCANIA - 1 : NIVELES_CERCANIA;
    return { inclinada, umbral: inclinada ? Math.floor(zoom) - niveles : 0 };
}

/** Mantiene el umbral al día mientras la cámara se mueve. Devuelve el `off`. */
export function seguirCercania(map) {
    if (typeof map.setGlobalStateProperty !== 'function') return () => {};
    let inclinada = false;
    let actual = null;
    const aplicar = () => {
        const r = umbralCercania(map.getZoom(), map.getPitch(), inclinada);
        inclinada = r.inclinada;
        // MapLibre lo rechaza ("Style is not done loading") antes de 'load'.
        if (r.umbral === actual || !map.style?._loaded) return;
        actual = r.umbral;
        map.setGlobalStateProperty(ESTADO_CERCANIA, r.umbral);
    };
    // Un estilo nuevo arranca sin estado: se vuelve a poner.
    const alCargarEstilo = () => { actual = null; aplicar(); };

    // ── Las marcas HTML (Marker de MapLibre), con el mismo criterio ──────
    // El punto consultado, las distancias y las insignias de los mecates
    // son marcadores DOM: el filtro de arriba no los alcanza, y al ras
    // flotaban en el horizonte igual que los íconos (visto en capturas: el
    // punto rojo y un "55.6 m" suspendidos en el cielo). Se ocultan con una
    // clase propia (MapView.css), sin tocar `display`/`visibility`, que ya
    // usan otros efectos. Una vez por cuadro como mucho.
    let pendiente = 0;
    const marcas = () => {
        pendiente = 0;
        // MapLibre 5 no lleva registro de sus marcadores: se toman del DOM, y
        // su punto de anclaje del `translate(x px, y px)` que el propio
        // Marker escribe (leerlo así no fuerza a maquetar la página).
        const lista = map.getCanvasContainer().querySelectorAll('.maplibregl-marker');
        if (!lista.length) return;
        const pitch = map.getPitch();
        const r = umbralCercania(map.getZoom(), pitch, inclinada);
        const cam = map.transform?.getCameraLngLat?.();
        const c = map.getCenter();
        const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
        const dist = (a) => Math.hypot((a.lng - cam.lng) * kx, (a.lat - cam.lat) * 110_574);
        const tope = cam && r.inclinada ? dist(c) * 2 ** (pitch >= PITCH_AL_RAS ? NIVELES_CERCANIA - 1 : NIVELES_CERCANIA) : Infinity;
        for (const el of lista) {
            let lejos = false;
            if (Number.isFinite(tope)) {
                const t = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(el.style.transform);
                if (t) lejos = dist(map.unproject([Number(t[1]), Number(t[2])])) > tope;
            }
            el.classList.toggle('marcador-lejano', lejos);
        }
    };
    const pedirMarcas = () => { if (!pendiente) pendiente = requestAnimationFrame(marcas); };

    aplicar();
    map.on('move', aplicar);
    map.on('move', pedirMarcas);
    map.on('style.load', alCargarEstilo);
    return () => {
        cancelAnimationFrame(pendiente);
        map.off('move', aplicar);
        map.off('move', pedirMarcas);
        map.off('style.load', alCargarEstilo);
    };
}
