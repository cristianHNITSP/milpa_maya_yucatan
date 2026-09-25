// Las piezas del riego que se pueden dibujar EN EL TERRENO, y con qué medidas.
//
// Puro: sin Three ni MapLibre. Lo usa utils/equipoModelos3d.js y lo prueba
// __pruebas__/equipo_piezas.check.mjs.
//
// ── Por qué esto existe ─────────────────────────────────────────────────
//
// Las piezas iban como sprites de MapLibre, con tamaño de PANTALLA. Eso
// arrastraba tres defectos a la vez, los tres reportados:
//
//   1. "Si hago mucho zoom in los tamaños se desproporcionan, la bomba se ve
//      inmensa" — un `icon-size` que dobla por nivel sostiene un tamaño fijo
//      EN METROS, y el que sostenía eran 21 m.
//   2. "Se ve chico y hago un zoom out rápido, no lo detecta correctamente y
//      se hace grande, y ya luego se acopla solo" — `icon-size` es una
//      propiedad de LAYOUT: MapLibre la evalúa al maquetar la tesela, y
//      mientras no la rehace reescala lo que ya tenía. Ese "se acopla solo"
//      es la tesela llegando tarde. No hay valor que lo arregle.
//   3. "Los paneles deben cubrir su área, no importa el zoom in o out" — un
//      sprite no cubre un área: cubre píxeles.
//
// Y uno más: pedido explícito de "3D sprite perspective, que si muevo la
// cámara se vea su parte trasera, delantera", con permiso para hacerlo modelo
// 3D. Un billboard no tiene parte trasera.
//
// Dibujándolas como GEOMETRÍA en metros los cuatro se van juntos: ocupan lo
// que ocupan, la cámara las rodea, y no hay maquetado de teselas de por medio.
//
// ── De dónde salen las medidas ──────────────────────────────────────────
//
// Del backend, pegadas a cada rasgo (`dim_m` = [largo, ancho, alto] en
// metros; ver calculos/trazado.py::sprites_equipo). El panel sale de la ficha
// del módulo elegido en el catálogo (`catalogo.panel_solar.largo_mm/ancho_mm`
// — medido: 2278 × 1134 mm); el resto son medidas de pieza estándar hasta que
// el catálogo guarde las suyas. Aquí solo van los RESPALDOS, para un trazado
// viejo guardado antes de que el backend mandara `dim_m`.

/** Respaldo de [largo, ancho, alto] en metros, por tipo de pieza. */
export const DIM_RESPALDO = {
    bomba: [1.2, 1.2, 1.1],
    controlador: [0.45, 0.25, 0.55],
    panel: [2.278, 1.134, 0.04],
    estructura: [2.288, 2.278, 1.0],
    aspersor: [0.12, 0.12, 0.85],
};

/** Los tipos que se dibujan en 3D. El resto del `equipo` son líneas
 *  (tubería, cables), rótulos o polígonos, y ya tienen quien los pinte. */
export const TIPOS_3D = ['bomba', 'controlador', 'estructura', 'aspersor'];

/**
 * Las piezas colocables de un trazado, con su medida ya resuelta.
 *
 * El `panel` NO sale en la lista: cada fila de módulos se dibuja entera en su
 * `estructura` (así lo hace también la capa de sprites, y por lo mismo — doce
 * módulos con su icono encima de sus rieles eran la maraña que se reportó).
 * Su medida sí se usa, para saber cuántos módulos van sobre cada riel.
 *
 * @param {object} equipo   GeoJSON `equipo` del trazado
 * @param {object} emisores GeoJSON `emisores` del trazado
 * @returns {Array<{tipo, lngLat, dim, giro, n, radio}>}
 */
export function piezasDelTrazado(equipo, emisores) {
    const piezas = [];
    const punto = (f) => (f?.geometry?.type === 'Point' ? f.geometry.coordinates : null);

    for (const f of equipo?.features ?? []) {
        const p = f?.properties ?? {};
        const xy = punto(f);
        if (!xy || !TIPOS_3D.includes(p.tipo)) continue;
        piezas.push({
            tipo: p.tipo,
            lngLat: xy,
            dim: medidaDe(p),
            n: Number(p.paneles_en_fila ?? p.n ?? 1) || 1,
            // Con qué inclinación se monta la fila (el backend manda la
            // latitud, 21°). Solo la estructura la usa.
            inclinacion: Number.isFinite(p.inclinacion_grados) ? Number(p.inclinacion_grados) : 21,
            etiqueta: p.etiqueta ?? null,
            // El rasgo entero, para el globo que la nombra al pasar por
            // encima (MapView.jsx::nombrar): nombre, etiqueta y `detalle`.
            props: p,
        });
    }

    for (const f of emisores?.features ?? []) {
        const p = f?.properties ?? {};
        const xy = punto(f);
        if (!xy || p.tipo !== 'aspersor') continue;
        piezas.push({
            tipo: 'aspersor',
            lngLat: xy,
            dim: medidaDe(p),
            // Lo que MOJA, en metros, del propio cálculo. Sin esto el mapa
            // dibujaba un disco de tamaño inventado y no decía nada del
            // riego real ("no veo que rieguen la distancia real").
            radio: Number.isFinite(p.radio_mojado_m) && p.radio_mojado_m > 0
                ? Number(p.radio_mojado_m) : null,
            sector: p.sector ?? null,
            // El cultivo que riega: de él sale la altura de su vástago (ver
            // riegoCapa3d — un aspersor de 0.85 m dentro de maíz de 2.2 m
            // no se ve; se monta sobre el dosel, como en el campo).
            cultivo: p.cultivo ?? null,
            etiqueta: p.etiqueta ?? null,
            props: p,
        });
    }
    return piezas;
}

/** [largo, ancho, alto] en metros: lo que mande el backend, o el respaldo. */
export function medidaDe(props) {
    const d = props?.dim_m;
    if (Array.isArray(d) && d.length === 3 && d.every((v) => Number.isFinite(v) && v > 0)) {
        return [Number(d[0]), Number(d[1]), Number(d[2])];
    }
    return DIM_RESPALDO[props?.tipo] ?? [1, 1, 1];
}
