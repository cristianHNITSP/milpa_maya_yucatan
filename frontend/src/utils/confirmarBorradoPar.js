/**
 * La pregunta de "¿y también su par?" — una sola vez, para los ocho sitios.
 *
 * ── Qué problema resuelve ───────────────────────────────────────────────
 *
 * Una parcela y su dimensionamiento son dos filas y dos pantallas, pero
 * para quien las usa son una sola cosa. Antes cada borrado ignoraba al
 * otro: mandar la parcela a la papelera dejaba el cálculo vivo y sin
 * terreno que mirar, borrar el cálculo dejaba la parcela, restaurar
 * devolvía una sola mitad, y purgar la parcela contestaba 409 mientras
 * existiera su proyecto — cuatro pasos por dos pantallas para tirar el
 * par.
 *
 * Reportado tal cual: "mejorar ese flujo que es bastante molesto estar
 * cambiando y cambiando entre menús".
 *
 * Aquí la decisión se toma EN EL MISMO diálogo que ya confirmaba la
 * acción: dos botones destructivos en vez de uno. No es un menú más, es el
 * que ya estaba, con la opción dentro.
 *
 * ── Por qué compartido ──────────────────────────────────────────────────
 *
 * Son ocho sitios (borrar / restaurar / purgar × parcela / proyecto ×
 * una / varias). Ocho copias de la misma pregunta se separan con la
 * primera corrección de texto, y el usuario pidió expresamente que uno y
 * varios se comporten igual.
 */

/**
 * @param {Function} presentAlert  el de `useIonAlert()`
 * @param {object} opciones
 * @param {string} opciones.header
 * @param {string} opciones.message   qué va a pasar, sin el par
 * @param {string} opciones.solo      texto del botón "solo esto"
 * @param {string} opciones.conPar    texto del botón "esto y su par"
 * @param {string} [opciones.nota]    qué añade el par, si hay par
 * @param {boolean} opciones.hayPar   si existe la otra mitad
 * @param {boolean} [opciones.destructivo=true]
 * @returns {Promise<{ok: boolean, conPar: boolean}>}
 */
export function preguntarPorElPar(presentAlert, {
    header, message, solo, conPar, nota, hayPar, destructivo = true,
}) {
    return new Promise((resolver) => {
        // Sin par no hay nada que preguntar: un diálogo con dos botones
        // que hacen lo mismo es peor que uno con uno.
        const botones = hayPar
            ? [
                { text: 'Cancelar', role: 'cancel', handler: () => resolver({ ok: false, conPar: false }) },
                { text: solo, handler: () => resolver({ ok: true, conPar: false }) },
                {
                    text: conPar,
                    role: destructivo ? 'destructive' : undefined,
                    handler: () => resolver({ ok: true, conPar: true }),
                },
            ]
            : [
                { text: 'Cancelar', role: 'cancel', handler: () => resolver({ ok: false, conPar: false }) },
                {
                    text: solo,
                    role: destructivo ? 'destructive' : undefined,
                    handler: () => resolver({ ok: true, conPar: false }),
                },
            ];
        presentAlert({
            header,
            message: hayPar && nota ? `${message} ${nota}` : message,
            buttons: botones,
            // Cerrar por fuera (toque en el fondo, Escape) NO es un sí.
            // Sin esto la promesa se quedaba colgada para siempre y la
            // pantalla con el spinner puesto.
            onDidDismiss: (ev) => {
                if (!ev?.detail?.role && !ev?.detail?.data) resolver({ ok: false, conPar: false });
            },
        });
    });
}

/**
 * El aviso de lo que DE VERDAD pasó, en una frase.
 *
 * Los toasts decían una frase fija ("Parcela eliminada") que ya no puede
 * ser cierta cuando la misma acción tiene dos variantes: hace falta
 * distinguir "la parcela" de "la parcela y su cálculo", y decir el número
 * cuando son varias. El servidor devuelve el conteo exacto justamente
 * para esto (ver `_dar_de_baja_parcela` y compañía en el backend).
 *
 * Pedido: "ajusta mejor los toast […] para este flujo, hacerlo mejor".
 *
 * ── Dos cosas que salieron mal y por las que el texto es así ─────────
 *
 * 1. El contador NO va cuando es una sola. Los seis llamadores pasan como
 *    `singular` el NOMBRE entre comillas, así que la frase salía
 *    «1 «parcela tec» a la papelera»: un número delante de un nombre
 *    propio, que no se dice en ningún idioma. Con `cuantas === 1` se usa
 *    `singular` tal cual, y el contador es cosa del plural.
 *
 * 2. El participio CONCUERDA. Con par, el sujeto es «la parcela y su
 *    cálculo» —femenino + masculino—, que en español pide masculino
 *    plural: «recuperados», no «recuperada». Salía
 *    «"parcela tec" y su cálculo recuperada». Por eso `verboPar`; cuando
 *    el verbo es una frase preposicional («a la papelera») no hay nada
 *    que concordar y se omite.
 *
 * @param {object} o
 * @param {string} o.verbo      'a la papelera' | 'recuperada' | 'borrada del todo'
 * @param {string} [o.verboPar] la MISMA forma para el par ('recuperados'),
 *                              si el verbo concuerda; por omisión, `verbo`
 * @param {number} o.cuantas    de lo principal
 * @param {string} o.singular   el nombre entre comillas, cuando es una
 * @param {string} o.plural     'parcelas'
 * @param {number} o.pares      cuántos del otro lado se movieron
 * @param {string} o.parSingular 'su cálculo'
 * @param {string} o.parPlural   'sus cálculos'
 */
export function fraseDeResultado({
    verbo, verboPar, cuantas, singular, plural, pares = 0, parSingular, parPlural,
}) {
    const que = cuantas === 1 ? singular : `${cuantas} ${plural}`;
    if (!pares) return `${que} ${verbo}.`;
    const conQue = pares === 1 ? parSingular : parPlural;
    return `${que} y ${conQue} ${verboPar || verbo}.`;
}
