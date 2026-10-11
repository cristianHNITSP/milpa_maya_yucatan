/**
 * Qué trazado se dibuja en "Ver más información", de entre los cuatro que puede
 * haber a la vez.
 *
 * Vive aquí, fuera del JSX, porque esta decisión ya se equivocó dos veces
 * en producción y las dos se vieron igual —el mapa enseñando un sistema
 * que no correspondía a lo que había en pantalla— así que tiene una
 * comprobación propia (`__pruebas__/trazadoVisible.check.mjs`).
 *
 * Los cuatro candidatos, de más fresco a más viejo:
 *
 *   · `crudo`      — el cálculo que se acaba de hacer en pantalla, sin
 *                    guardar. Es del AGREGADO: `/dimensionar` no es por
 *                    zona.
 *   · `porZonas`   — el sistema de cada pozo, fundido o de una zona sola,
 *                    de `/zonas/dimensionar`. Solo existe con varias zonas.
 *   · `guardado`   — el trazado de la propuesta guardada. De UN solo
 *                    sistema: con dos pozos es el de la zona 1.
 *   · `previo`     — lo que el agricultor MARCÓ: el pozo, la bomba y la
 *                    tubería de cada zona. Nada de equipo.
 *
 * Las dos reglas que importan:
 *
 *   1. Sin cálculo, la PREVIA. Dibujar paneles y controlador antes de
 *      calcular es inventarse dónde van — no hay propuesta de la que
 *      salgan. Reportado: "se dimensionan paneles y controlador y no tiene
 *      sentido, no está la información de dónde está todo eso".
 *   2. Con varias zonas, NUNCA un trazado de parcela. `crudo` y `guardado`
 *      son de un solo sistema, así que enseñarían el arreglo de la zona 1
 *      como si fuera el de todas, y cambiar de pestaña no movería el mapa.
 *      Enseñar menos (la previa) es correcto; enseñar el de otra bomba, no.
 */
export function trazadoVisible({
    variasZonas, faltaCalcular, crudo, porZonas, guardado, previo,
}) {
    if (faltaCalcular) return previo ?? null;
    if (variasZonas) return porZonas ?? previo ?? null;
    return crudo ?? guardado ?? previo ?? null;
}

/**
 * La PREVIA: lo que el agricultor marcó —el pozo y la tubería de cada zona—
 * como trazado, sin equipo ni emisores. Existe sin calcular nada: vive en la
 * parcela (`punto_equipo`, `red_conduccion`, y las de `zonas`). La usan el
 * detalle y el mapa grande, que antes solo dibujaba lo calculado
 * (reportado: "quiero que se vea la previa de la bomba y las tuberías").
 */
export function trazadoPrevioDe(puntoPozo, redPrevia, zonasDeParcela) {
    const rasgos = [];
    const agregarSistema = (numero, punto, red) => {
        const etiquetaZona = numero > 1 ? ` (zona ${numero})` : '';
        if (punto) {
            rasgos.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: punto },
                properties: { tipo: 'bomba', etiqueta: `Tu pozo y tu bomba${etiquetaZona}` },
            });
        }
        if (red?.tramos?.length) {
            // Tubería y MANGUERA por separado: el backend marca al guardar
            // qué ramal corre entre mecates del mismo bloque
            // (calculos/trazado.py::marcar_manguera). Una red guardada antes
            // de eso no trae la marca y sale toda como tubería.
            const ramales = red.ramales ?? [];
            const esManguera = (i) => ramales[i]?.manguera === true;
            const suma = (pred) => Math.round(ramales.reduce((t, r, i) => t + (pred(i) ? Number(r?.longitud_m) || 0 : 0), 0) * 100) / 100;
            const mangueraM = suma(esManguera);
            const tuberia = red.tramos.filter((_, i) => !esManguera(i));
            const manguera = red.tramos.filter((_, i) => esManguera(i));
            if (tuberia.length) {
                rasgos.push({
                    type: 'Feature',
                    geometry: { type: 'MultiLineString', coordinates: tuberia },
                    properties: {
                        tipo: 'tuberia',
                        longitud_m: mangueraM ? suma((i) => !esManguera(i)) : red.longitud_m,
                        manguera_m: mangueraM || null,
                    },
                });
            }
            if (manguera.length) {
                rasgos.push({
                    type: 'Feature',
                    geometry: { type: 'MultiLineString', coordinates: manguera },
                    properties: { tipo: 'manguera_red', etiqueta: 'Manguera entre los mecates', longitud_m: mangueraM },
                });
            }
            ramales.forEach((r, i) => {
                const tramo = red.tramos[i];
                if (!tramo || r?.longitud_m == null) return;
                rasgos.push({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: tramo[Math.floor(tramo.length / 2)] },
                    properties: {
                        tipo: 'tuberia_ramal',
                        etiqueta: (esManguera(i) ? 'Manguera'
                            : r.bloque == null ? 'Tubería desde el pozo' : `Tubería al bloque ${r.bloque}`) + etiquetaZona,
                        longitud_m: r.longitud_m,
                        manguera: esManguera(i),
                    },
                });
            });
        }
    };
    agregarSistema(1, puntoPozo, redPrevia);
    // Con más de un pozo, "solo sale una bomba" (reportado tal cual):
    // este preview —antes de calcular— solo miraba las columnas de la
    // parcela (zona 1) y nunca `parcela.zonas`, así que un segundo
    // pozo anexado en el paso 4 no aparecía por ningún lado aquí.
    for (const z of (zonasDeParcela ?? [])) {
        if (z.numero === 1) continue;
        agregarSistema(z.numero, z.punto_equipo, z.red_conduccion);
    }
    if (!rasgos.length) return null;
    return { equipo: { type: 'FeatureCollection', features: rasgos } };
}
