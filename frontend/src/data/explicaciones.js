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
    // La tubería y la manguera NO son lo mismo (se cotizan por separado):
    // ver `tuberia` y `manguera`, abajo.
    mangueras: {
        titulo: 'Mangueras y emisores',
        quees: 'Por donde el agua llega hasta cada planta, ya DENTRO de tus mecates.',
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
    // ── El glosario del cálculo (las mismas palabras que la propuesta y
    //    el detalle de la parcela; acordado con quien hace el cálculo) ──
    mecate: {
        titulo: 'Mecate',
        quees: 'La medida de tierra de la milpa: un cuadro de 20 × 20 metros, o sea 400 m².',
        porque: 'Tu parcela se reparte por mecates: en cada uno dices qué siembras, y con eso se '
            + 'calcula el agua de cada parte.',
        ejemplo: 'Una hectárea son 25 mecates.',
    },
    kc: {
        titulo: 'Kc (coeficiente de cultivo)',
        quees: 'Cuánta agua gasta tu cultivo comparado con un pasto de referencia bien regado, '
            + 'según la etapa en que va (chico, en desarrollo, en flor, por cosechar).',
        porque: 'Se multiplica por la ET₀, lo que el clima evapora ese día: ETc = Kc × ET₀. Eso es '
            + 'el agua que pierde tu cultivo al día; de ahí sale cuánta reponer, y con ella el '
            + 'tamaño de la bomba y de los paneles.',
        ejemplo: 'Por eso importa qué siembras en cada mecate: cada cultivo trae su Kc.',
    },
    et0: {
        titulo: 'ET₀ (evapotranspiración de referencia)',
        quees: 'El agua que el clima evapora en un día, medida sobre un pasto de referencia.',
        porque: 'Multiplicada por el Kc de tu cultivo da el agua que pierde tu cultivo al día '
            + '(ETc = Kc × ET₀). Sale del clima de tu zona, no se pregunta.',
    },
    separacion_goteros: {
        titulo: 'Separación entre goteros',
        quees: 'Cada cuánto trae un gotero la manguera de goteo (cinta).',
        porque: 'Con ella sale cuánta agua da cada metro de cinta (un gotero de 1 L/h ÷ la '
            + 'separación) y, con eso, en cuántos turnos se riega la parcela.',
    },
    separacion_cintas: {
        titulo: 'Separación entre cintas',
        quees: 'La distancia de una cinta de goteo a la siguiente.',
        porque: 'Con ella salen los metros de cinta que hay que comprar y qué parte del suelo se moja. '
            + 'Si no la sabes, sale de tu tierra: en arenosa el agua casi no se abre a los lados y las '
            + 'cintas van más juntas; en barrosa pueden ir más separadas, sin pasar de las hileras de tu cultivo.',
    },
    tuberia: {
        titulo: 'Tubería',
        quees: 'El tubo (PVC) que lleva el agua del pozo hasta la orilla de cada bloque de mecates sembrados.',
        porque: 'No es la manguera: la tubería va FUERA de los mecates, la manguera dentro. Se '
            + 'cotizan por separado y la tubería, más larga, pierde más presión.',
    },
    manguera: {
        titulo: 'Manguera de riego',
        quees: 'Dentro de los mecates el agua va por manguera: la cinta de goteo, la manguera que '
            + 'une los aspersores y el tramo que corre entre mecates del mismo bloque.',
        porque: 'No es la tubería: la manguera es lo que riega, dentro de lo sembrado. Se cotizan por separado.',
    },
    temporada: {
        titulo: 'Temporada de siembra',
        quees: 'La época del año en que siembras: por ejemplo con las primeras lluvias, en secas con '
            + 'riego, o en cualquier época.',
        porque: 'Tu cultivo no bebe igual todo su ciclo (su Kc): recién sembrado pide poco y crecido, lo '
            + 'más. Sabiendo tu temporada, el cálculo prueba cada semana de siembra dentro de ella y se '
            + 'queda con la que más agua pide; así el mes más exigente cae cuando de verdad tienes '
            + 'cultivo, y si ese mes llueve, el sistema sale más chico.',
        ejemplo: 'Con «No sé / todo el año» se supone el cultivo ya crecido en el mes más seco: el '
            + 'sistema más grande y el más seguro. Si eliges una temporada y luego siembras fuera de '
            + 'ella, el sistema puede quedarse corto.',
    },
    tu_terreno: {
        titulo: 'Tu terreno',
        quees: 'Lo que dicen los mapas de tu zona: cómo es la tierra, si hay pendiente, agua cerca, '
            + 'qué tan hondo está el agua en el pozo y si hay construcciones junto a tu parcela.',
        porque: 'Sirve para decidir con más información: dónde poner el pozo y el equipo, y cómo regar '
            + 'según tu tierra. Son datos aproximados (a unos 250 m, con varios puntos de margen), '
            + 'así que orientan, no sustituyen lo que ves en tu propio terreno. Salvo la tierra '
            + 'automática, no cambian el cálculo.',
        ejemplo: 'Con mucha arcilla el agua entra despacio y se encharca: conviene regar más despacio '
            + 'y con pausas. Con mucha arena se va rápido: conviene regar más seguido y con menos '
            + 'agua cada vez.',
    },
    tierra_automatica: {
        titulo: 'Tierra automática',
        quees: 'Si no eliges la tierra de tu parcela, uso la que estima el mapa de suelos de tu zona '
            + '(cuánta arcilla y arena hay), la del catálogo que más se le parece.',
        porque: 'Con goteo, el ancho que moja cada manguera depende de la tierra, y de eso sale cuánta '
            + 'agua y cuánta cinta hace falta. Con la automática no tienes que adivinar; y si conoces '
            + 'tu tierra, elige la tuya y manda esa.',
        ejemplo: 'El mapa no ve piedra ni laja: si tu tierra es delgada sobre laja, elige '
            + '«Arenoso o muy pedregoso».',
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
