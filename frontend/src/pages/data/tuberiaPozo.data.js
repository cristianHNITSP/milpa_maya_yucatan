/**
 * Qué tan lejos está el pozo de la parcela — opciones en lenguaje llano.
 *
 * ── Por qué presets y no un campo para escribir metros ──────────────────
 *
 * Aquí había un `IonInput` numérico. Pedía un dato que casi nadie tiene:
 * quien no midió con cinta no sabe si son 40 u 80 m, y el campo vacío no
 * distingue "no lo sé" de "es cero". Reportado tal cual: "sale un input
 * personalizado cuando debieran salir presets, o sea un select con presets
 * estándares o en base a lo que seleccioné en la cuarta etapa".
 *
 * ── Hardcodeados aquí y no en la base ───────────────────────────────────
 *
 * Mismo criterio que ya se fijó para la separación de cintas y el marco de
 * aspersores: un preset demasiado estándar no merece una tabla ni una
 * pantalla de mantenimiento para el técnico. Los que SÍ dependen del
 * mercado o del terreno (diámetro de tubería, accesorios) siguen viviendo
 * en la base, administrables — ver `AccesoriosPreset` en el backend.
 *
 * ── Lo que manda de verdad es el mapa ───────────────────────────────────
 *
 * Con el pozo marcado en "Marca tu pozo" (paso 4 del asistente), la
 * distancia se MIDE del trazo y estas opciones sobran: la pantalla enseña
 * la medida real y deja esto como corrección manual, no como la fuente.
 * Ver `datosFaltantes` en utils/dimensionamiento.js.
 */
export const DISTANCIAS_POZO = [
    {
        valor: 15,
        etiqueta: 'Pegado a la parcela',
        pista: 'El pozo está en la orilla del terreno o a unos pasos.',
    },
    {
        valor: 30,
        etiqueta: 'Cerca',
        pista: 'Se llega caminando en menos de un minuto, sin cruzar otro terreno.',
    },
    {
        valor: 60,
        etiqueta: 'A media distancia',
        pista: 'Como una cuadra. Ya se nota el tendido de manguera.',
    },
    {
        valor: 120,
        etiqueta: 'Lejos',
        pista: 'Más de una cuadra. Hace falta bastante manguera y se pierde presión.',
    },
    {
        valor: 250,
        etiqueta: 'Muy lejos',
        pista: 'El pozo está en otro predio o al final del camino.',
    },
];

/** La opción que corresponde a unos metros dados, si coincide con alguna. */
export const distanciaPresetDe = (metros) =>
    DISTANCIAS_POZO.find((d) => d.valor === Number(metros)) ?? null;
