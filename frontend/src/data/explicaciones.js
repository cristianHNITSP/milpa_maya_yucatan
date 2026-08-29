/**
 * Qué es cada cosa, explicado para quien no lo calculó.
 *
 * ── Por qué en un archivo de datos ──────────────────────────────────────
 *
 * Porque son TEXTOS, no lógica: cambiarlos no debería obligar a tocar un
 * componente ni a entender React. Quien mejor puede corregir "carga
 * dinámica total" es un agrónomo, y aquí lo tiene todo junto.
 *
 * ── Cómo están escritas ─────────────────────────────────────────────────
 *
 * `titulo` es el nombre técnico, que sigue haciendo falta: es el que va a
 * ver en la ficha del equipo y el que va a usar su técnico. Esconderlo no
 * enseña, solo aplaza el momento de tropezarse con él.
 *
 * `quees` lo dice sin jerga y en una frase.
 * `porque` explica para qué sirve saberlo — que es lo que convierte un dato
 * en algo que se puede usar para decidir.
 * `ejemplo`, cuando una cifra concreta aclara más que otra frase.
 *
 * Tuteo y palabras de campo ("manguera", no "lateral de riego"): esto lo
 * lee quien siembra, no quien diseña.
 */
export const EXPLICACIONES = {
    // ── Las tres partes del sistema (DiagramaSistema) ──────────────────
    paneles: {
        titulo: 'Paneles solares',
        quees: 'Las placas que convierten la luz del sol en corriente.',
        porque: 'Cuantos más pide tu parcela, más cuesta el sistema. El '
            + 'número sale del agua que necesitas y de las horas de sol que '
            + 'hay aquí, no de un catálogo.',
        ejemplo: 'Una parcela de media hectárea con goteo suele pedir entre '
            + 'dos y seis paneles.',
    },
    bomba: {
        titulo: 'Bomba sumergible',
        quees: 'Va metida en el pozo y sube el agua hasta el terreno.',
        porque: 'Tiene que poder con dos cosas a la vez: la profundidad del '
            + 'pozo y la presión que piden tus emisores. Una bomba que sirve '
            + 'para uno y no para el otro deja el riego sin llegar al final.',
    },
    mangueras: {
        titulo: 'Mangueras y emisores',
        quees: 'Por donde el agua llega hasta cada planta.',
        porque: 'En goteo el agua sale gota a gota junto a la mata y moja '
            + 'una franja; en aspersión sale a chorro y moja todo. De eso '
            + 'depende cuánta agua hace falta, y es la mitad del presupuesto.',
    },

    // ── Las cifras de la propuesta ─────────────────────────────────────
    cdt: {
        titulo: 'Carga dinámica total (CDT)',
        quees: 'La altura total que la bomba tiene que vencer, en metros.',
        porque: 'No es solo lo hondo que está el agua. Se le suma lo que '
            + 'baja el nivel al bombear, la presión que piden los goteros y '
            + 'lo que se pierde por rozamiento en la manguera. Es lo que '
            + 'decide qué bomba sirve.',
        ejemplo: 'Un pozo de 19 m puede pedir una bomba de 32 m de CDT: los '
            + '13 de diferencia son presión y rozamiento.',
    },
    caudal: {
        titulo: 'Caudal',
        quees: 'Cuánta agua mueve el sistema por hora.',
        porque: 'Si el caudal que piden todos tus emisores a la vez supera '
            + 'el de la bomba, no se puede regar todo junto: hay que hacerlo '
            + 'por turnos. De ahí salen los sectores.',
    },
    kwp: {
        titulo: 'Potencia fotovoltaica (kWp)',
        quees: 'Lo que tiene que dar el conjunto de paneles, en kilowatts.',
        porque: 'Sale del agua del MES MÁS EXIGENTE del año, no del '
            + 'promedio: un sistema que solo alcanza en promedio se queda '
            + 'corto justo cuando más falta hace, en plena seca.',
    },
    sectores: {
        titulo: 'Sectores de riego',
        quees: 'En cuántos turnos hay que dividir el riego.',
        porque: 'La bomba no da para abrir toda la parcela a la vez, así que '
            + 'se riega por partes. Más sectores no es peor sistema: es una '
            + 'bomba más chica y más barata, a cambio de tardar más.',
    },
    demanda: {
        titulo: 'Agua al día',
        quees: 'Los metros cúbicos que pide tu parcela en el mes más seco.',
        porque: 'Es el número del que sale todo lo demás. Depende de lo que '
            + 'siembras, de cuánta superficie mojas de verdad y de la lluvia '
            + 'que se aprovecha.',
        ejemplo: 'Un metro cúbico son mil litros.',
    },
    hsp: {
        titulo: 'Horas de sol pico (HSP)',
        quees: 'Cuántas horas al día el sol pega con fuerza suficiente.',
        porque: 'No son las horas de luz. Un día puede tener doce de luz y '
            + 'cinco de sol útil, y son esas las que mueven la bomba.',
    },
};

/** La explicación de una clave, o `null`. Devolver null y no un texto
 *  inventado: una explicación equivocada es peor que ninguna. */
export const explicacionDe = (clave) => EXPLICACIONES[clave] ?? null;
