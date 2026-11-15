// Niveles de chunk por zoom de mapa. Puro, para que las pruebas importen la
// tabla REAL (antes tres pruebas la copiaban a mano, y una copia desfasada
// sigue pasando mientras el código cambia).
//
// ── Un nivel de chunk por nivel de zoom ─────────────────────────────────
//
// Durante un tiempo los niveles fueron de DOS en dos (13, 15, 17, 19, 21). La
// razón era de peso: cada cambio de nivel mataba el bosque entero y lo hacía
// renacer, porque el muestreo dependía del nivel del chunk. Medido con dosel
// real en la cadena completa: al pasar de z17 a z15 sobrevivía el 0 % de los
// árboles. Con menos cambios de nivel, menos veces se rompía todo.
//
// Pero el escalonado de dos cobraba su propio precio: con chunks de dos
// niveles más gruesos, una tesela llegaba a medir más que la pantalla y su
// cupo se repartía por hectáreas que no se veían. Medido: a zoom 16.4 sobre
// chunks z15, la tesela más cercana medía 1 135 px y el corte por presupuesto
// se quedaba en el mínimo de 6 chunks — 2 720 árboles donde un instante antes,
// en z17, había 7 064. La densidad visible caía a la mitad al cruzar el nivel.
//
// Desde que el muestreo usa celdas globales de nivel fijo
// (utils/arbolesMuestreo.js), cambiar de nivel ya NO mueve los árboles: el
// chunk más grueso es un subconjunto del más fino. Así que la razón del
// escalonado desapareció, y su precio no. Un nivel por nivel de zoom deja cada
// tesela entre 512 y 1024 px (hasta ~1 448 px con la histéresis), nunca mucho
// más grande que la pantalla, y el cupo se gasta en lo que se ve.
//
// El corte de cada nivel está en su propio zoom (`desde: z`), no medio nivel
// antes: así la tesela nunca baja de 512 px al principio del tramo, que es lo
// que acota cuántas hacen falta para tapar una pantalla 4K (ver
// __pruebas__/zoom_chunk.check.mjs).

export const CORTES_CHUNK_ZOOM = [21, 20, 19, 18, 17, 16, 15, 14]
    .map((z) => ({ desde: z, z }))
    .concat([{ desde: -Infinity, z: 13 }]);

// Histéresis en unidades de zoom de mapa: medio nivel de margen para volver a
// cruzar un corte. Frena el temblor de cámara justo en el umbral; con el
// muestreo anidado entre niveles, cruzarlo tampoco sería ya una catástrofe.
export const HISTERESIS_CHUNK_ZOOM = 0.5;

/** Nivel de chunk sin histéresis. */
export const nivelCrudo = (zoomMapa) => CORTES_CHUNK_ZOOM.find((c) => zoomMapa >= c.desde).z;

/** Nivel de chunk con histéresis respecto al anterior (o `null`). */
export function nivelConHisteresis(zoomMapa, anterior) {
    if (anterior == null) return nivelCrudo(zoomMapa);
    const i = CORTES_CHUNK_ZOOM.findIndex((c) => c.z === anterior);
    if (i >= 0) {
        const desde = CORTES_CHUNK_ZOOM[i].desde;
        const hasta = i === 0 ? Infinity : CORTES_CHUNK_ZOOM[i - 1].desde;
        if (zoomMapa >= desde - HISTERESIS_CHUNK_ZOOM && zoomMapa < hasta + HISTERESIS_CHUNK_ZOOM) return anterior;
    }
    return nivelCrudo(zoomMapa);
}
