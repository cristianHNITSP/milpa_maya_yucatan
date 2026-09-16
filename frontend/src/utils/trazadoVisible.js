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
