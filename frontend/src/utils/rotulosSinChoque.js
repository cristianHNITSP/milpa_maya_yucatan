// Rótulos de un lienzo que NO se enciman, como los de cualquier mapa.
//
// Reportado con captura en "Marca tu pozo": "20 m al bloque 1" repetido y
// encima de "Bloque 1", "Aquí los paneles" y "Aquí tu pozo" — se dibujaban
// todos donde caían. Aquí se colocan por PRIORIDAD (lo que más importa
// primero): cada uno prueba su sitio, luego arriba y abajo (hasta dos renglones); si choca
// con todo, se omite (salvo prioridad 0, que siempre va). El mismo texto a
// menos de `repetidoPx` de otro ya puesto tampoco se repite.

const choca = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * @param {Array<{texto:string, x:number, y:number, prioridad?:number}>} rotulos
 * @param {(texto:string, rotulo:object)=>number} ancho  ancho del texto en px
 * @returns {Array<object>} los que se dibujan, con sus campos y la `y` ya
 *          corrida a su sitio
 */
// `pasos`: cuántos renglones se puede correr un rótulo de su punto (2 por
// omisión). Las insignias de cultivo usan 1: corridas dos renglones (~100 px
// en un teléfono) se leían como de otro mecate (reportado: "Calabaza" lejos).
export function colocarRotulos(rotulos, ancho, { alto = 17, margen = 3, repetidoPx = 90, pasos = 2 } = {}) {
    const puestos = [];
    const orden = rotulos.map((r, i) => ({ ...r, orden_: i })).sort((a, b) => (a.prioridad ?? 1) - (b.prioridad ?? 1) || a.orden_ - b.orden_);
    for (const r of orden) {
        if (puestos.some((p) => p.texto === r.texto && Math.hypot(p.x - r.x, p.y - r.y) < repetidoPx)) continue;
        const w = ancho(r.texto, r) + 10;
        const caja = (y) => ({ x0: r.x - w / 2 - margen, x1: r.x + w / 2 + margen, y0: y - alto / 2 - margen, y1: y + alto / 2 + margen });
        const y = [r.y, r.y - alto - 2, r.y + alto + 2, r.y - 2 * (alto + 2), r.y + 2 * (alto + 2)]
            .slice(0, 1 + 2 * pasos)
            .find((yy) => !puestos.some((p) => choca(p.caja, caja(yy))));
        if (y === undefined && (r.prioridad ?? 1) > 0) continue;
        const yy = y ?? r.y;
        puestos.push({ ...r, y: yy, caja: caja(yy) });
    }
    return puestos.map((p) => {
        const r = { ...p };
        delete r.caja;
        delete r.orden_;
        return r;
    });
}
