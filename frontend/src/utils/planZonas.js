/**
 * Qué hacer con las zonas extra de una parcela al guardar: cuáles crear,
 * cuáles actualizar y cuáles borrar.
 *
 * ── El defecto que arregla ──────────────────────────────────────────────
 *
 * `MapPage.jsx::_crearZonasExtra` hacía POST a `/zonas` por CADA entrada de
 * `datos.zonas_extra`, siempre. Al editar una parcela, `NuevaParcelaModal`
 * rellena `zonasExtra` con las zonas que YA existen en la base
 * (`parcelaExistente.zonas`, ver su efecto de hidratación), así que guardar
 * sin tocar nada volvía a crearlas — y `crear_zona` numera con
 * `max(numero) + 1` (backend/app/gis/routes.py), así que cada guardado
 * añadía copias con números nuevos:
 *
 *     zonas 1,2        → guardar → 1,2,3        (3 = copia de 2)
 *     zonas 1,2,3      → guardar → 1,2,3,4,5
 *     zonas 1,2,3,4,5  → guardar → 1,…,9
 *
 * Se duplica en cada guardado. Reportado tal cual: "se crea como zona nueva
 * y si trato de editar se va achocando hasta crear infinitas zonas nuevas".
 *
 * Y el segundo defecto de la misma función: el PATCH de después solo
 * mandaba `orientacion` y `redConduccion`, nunca `puntoEquipo` — mover el
 * pozo de una zona extra no se guardaba jamás. Aquí el pozo va en los
 * campos como los otros dos.
 *
 * ── Por qué una función pura y aparte ───────────────────────────────────
 *
 * Es el reparto de tres llamadas de red distintas sobre una lista; el error
 * era de LÓGICA, no de red. Así se puede fijar en una prueba de Node
 * (`__pruebas__/plan_zonas.check.mjs`) sin levantar ni backend ni navegador.
 *
 * @param {Array<{numero:number}>} deseadas  las zonas extra que el usuario
 *        quiere que existan al terminar (lo que trae `datos.zonas_extra`).
 * @param {Array<number>} existentes  los `numero` de las zonas extra que la
 *        parcela YA tiene en la base (sin la 1, que no es una zona extra).
 * @returns {{crear: Array, actualizar: Array, borrar: Array<number>}}
 */
export function planZonas(deseadas, existentes = []) {
    // La 1 nunca es una zona extra: son las columnas de la parcela misma y
    // se guardan con el PATCH normal. Si se colara aquí, el backend
    // devolvería 400 ("La Zona 1 se edita con PATCH /parcelas/<id>").
    const enBase = new Set((existentes ?? []).filter((n) => n >= 2));
    const conservadas = new Set();
    const crear = [];
    const actualizar = [];

    for (const z of deseadas ?? []) {
        if (z == null) continue;
        if (z.numero >= 2 && enBase.has(z.numero)) {
            conservadas.add(z.numero);
            actualizar.push(z);
        } else {
            crear.push(z);
        }
    }

    // Lo que estaba en la base y ya no se quiere. Sin esto, "quitar zona"
    // en el asistente (`quitarZonaActiva`) solo la borraba de la pantalla:
    // al reabrir la parcela seguía ahí.
    const borrar = [...enBase].filter((n) => !conservadas.has(n)).sort((a, b) => a - b);

    return { crear, actualizar, borrar };
}
