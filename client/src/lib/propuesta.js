/**
 * Cómo la app de SIMDES lee el resultado del motor: COPIA LITERAL de las
 * funciones puras de frontend/src/utils/dimensionamiento.js (resultadoAPropuesta,
 * materialesDe, goteroElegido, riegoDeZona, CATEGORIAS, resumenClimaticoDe), para
 * que este cliente diga exactamente lo mismo que la app real del mismo cálculo.
 * Si cambian allá, se copian otra vez; aquí no se reinterpreta nada.
 */
export function resultadoAPropuesta(resultado) {
    const { ingenieria, propuesta, hidraulica, comparacion, supuestos, agronomia } = resultado;
    const requisitos = propuesta?.requisitos ?? {};
    const costo = propuesta?.costo_estimado ?? null;
    // El mismo costo a precio NORMAL, no al de la tienda más barata de cada
    // producto. Van los dos porque el primero solo es un piso: enseñado
    // solo, se lee como lo que cuesta el sistema. Ver `estimar_costo` en
    // selector.py y `precio_tipico_mxn` en catalogo/models.py.
    const costoTipico = propuesta?.costo_tipico ?? null;
    // HSP y lluvia promedio del año, del desglose mensual del propio
    // resultado. No viajaban: la pantalla leía `p.hsp` y
    // `p.precipitacionMm` de una propuesta que nunca los traía, así que
    // cada zona decía "Sin dato disponible" con el dato ahí mismo.
    const { hsp, precipitacionMm } = resumenClimaticoDe(resultado);
    return {
        deficitM3Dia: ingenieria?.demanda_max_m3_dia ?? 0,
        cdtM: hidraulica?.cdt_calculada_m ?? 0,
        hsp,
        precipitacionMm,
        // A cuánto trabaja la bomba y cuántas horas. Con aspersión el caudal
        // puede venir del aspersor (`origen_caudal_diseno: 'aspersor'`): la
        // bomba no puede dar menos de lo que pide uno, y termina antes que
        // las horas de sol.
        caudalM3h: hidraulica?.caudal_diseno_m3h ?? null,
        caudalLpm: hidraulica?.caudal_diseno_lpm ?? null,
        origenCaudal: hidraulica?.origen_caudal_diseno ?? null,
        horasBombeo: hidraulica?.horas_bombeo_dia ?? null,
        mesCritico: agronomia?.mes_critico?.mes ?? null,
        // Con qué temporada de siembra se calculó y qué fecha de ella salió
        // la peor (`brain`). null = todo el año, el peor caso.
        temporadaSiembra: agronomia?.temporada_siembra ?? null,
        presionRiegoM: hidraulica?.presion_riego_m ?? null,
        // Emisor + filtrado + distribución — de qué se compone
        // `presionRiegoM`. `null` cuando al método le falta alguno de los
        // tres en la base (no se inventa un reparto a medias).
        desglosePresion: hidraulica?.desglose_presion ?? null,
        potenciaFvKwp: ingenieria?.potencia_fv_kwp ?? 0,
        // ── Aquí había `numPaneles` y `bomba` ────────────────────────────
        //
        // Los dos decían un equipo concreto, y el sistema ya no elige
        // ninguno. `numPaneles` además no existe como número: con módulos
        // de 550 W hacen falta menos piezas que con los de 250 W, así que
        // la cifra sólo tenía sentido junto a un panel elegido. Lo que se
        // fija es la potencia; las piezas van dentro de cada panel de la
        // lista. Ver backend/app/calculos/selector.py.
        requisitos,
        // Qué faltó y por qué. Vacío cuando la propuesta está completa.
        avisos: propuesta?.avisos ?? [],
        // Con qué supuestos se calculó, y qué saldría con los otros.
        escenario: supuestos?.escenario ?? null,
        escenarioAlterno: comparacion?.escenario ?? null,
        potenciaAlternaKwp: comparacion?.potencia_fv_kwp ?? null,
        costoAlternoMxn: comparacion?.costo_estimado?.total_mxn ?? null,
        origenProfundidad: hidraulica?.origen_profundidad ?? null,
        longitudConduccionM: hidraulica?.longitud_conduccion_m ?? null,
        // 'marcado' (de tu trazo, con el pozo marcado en el mapa),
        // 'medido' (lo capturaste a mano) o 'respaldo' (ninguno de los
        // dos, se usó el valor fijo de siempre).
        origenLongitudConduccion: hidraulica?.origen_longitud_conduccion ?? null,
        // Lo que sigue por MANGUERA dentro de los mecates: la tubería de
        // arriba solo llega a la orilla de cada bloque (trazado.partir_red).
        mangueraRedM: resultado?.propuesta?.laterales?.metros_manguera_red ?? null,
        // Qué parte de la superficie moja el goteo, y si eso se MIDIÓ o se
        // estimó del tipo de suelo. El backend lo calculaba desde hace
        // tiempo y no lo publicaba nadie: es el dato que más mueve el agua
        // y el único cuyo origen no llegaba a ninguna pantalla.
        // Cuánto se puede creer el número de agua, derivado del origen de
        // lo que entró en él. NO corrige nada: va al lado. Ver
        // backend/app/calculos/incertidumbre.py.
        bandaDemanda: agronomia?.banda_demanda ?? null,
        // El cálculo paso a paso. Viene ARMADO del backend
        // (app/calculos/memoria.py), el mismo módulo que alimenta el anexo
        // del PDF: si esta pantalla lo reconstruyera, el papel y la app
        // acabarían diciendo cosas distintas del mismo cálculo.
        memoria: resultado?.memoria ?? null,
        fraccionMojada: supuestos?.fraccion_mojada ?? null,
        origenFraccionMojada: supuestos?.origen_fraccion_mojada ?? null,
        // La MEDIANA del sistema completo, con su rango y el desglose por
        // categoría. Ver backend/app/calculos/estimacion.py para por qué no
        // es un promedio.
        costo,
        costoMxn: costo?.total_mxn ?? 0,
        costoTipico,
        costoTipicoMxn: costoTipico?.total_mxn ?? null,
        // Las SIETE categorías con todo lo que cumple. Eran tres: las otras
        // cuatro (tubería, aspersores, goteo, estructura) entraban en el
        // costo pero morían en el backend, así que la pantalla enseñaba un
        // total con cuatro renglones que no se podían ver.
        cumplen: propuesta?.cumplen ?? {},
        // CUÁNTO de cada cosa. La lista dice QUÉ productos sirven, y eso no
        // basta: "Tubería, 4 productos" no responde a "¿cuántos metros de
        // zanja tengo que abrir?". Estos números salen del cálculo, no del
        // catálogo, y no dependen de qué producto se compre.
        materiales: materialesDe(resultado),
    };
}

/** Las cantidades del sistema, en las unidades en que se compran.
 *
 * Cada renglón dice cuánto hace falta y de dónde sale ese número, porque una
 * cifra sin su porqué no se puede comprobar ni discutir: "9 aspersores" es un
 * dato, "9 aspersores, uno cada 13.8 m para que los chorros se encimen" es
 * algo que el agricultor puede contrastar con su terreno.
 *
 * Sale de `conduccion`, `distribucion` y `estructura`, que el backend ya
 * mandaba y aquí se tiraban: no había ni una referencia a los tres en toda la
 * pantalla, así que el total sumaba renglones que no se podían ver.
 */
/** "un gotero cada 50 cm (lo elegiste: «Goteros muy separados»)", o el
 *  supuesto cuando no se eligió. Lo que el agricultor contestó al trazar
 *  tiene que verse en lo que se le propone (reportado: "no dice mira,
 *  seleccionaste esto"). */
export function goteroElegido(parte) {
    const sep = Number(parte?.separacion_goteros_m);
    if (!(sep > 0)) return 'sin separación de goteros elegida: se supone uno cada 30 cm, la más común';
    const cual = parte.nombre_separacion_goteros ? ` (lo elegiste: «${parte.nombre_separacion_goteros}»)`
        : parte.origen_separacion_goteros === 'medida' ? ' (medido)' : '';
    return `un gotero cada ${Math.round(sep * 100)} cm${cual}`;
}

function materialesDe(resultado) {
    const cond = resultado?.conduccion ?? null;
    const dist = resultado?.distribucion ?? null;
    const estr = resultado?.estructura ?? null;
    const filas = [];

    if (cond?.metros_comprados) {
        filas.push({
            clave: 'conduccion',
            que: 'Tubería (del pozo a la orilla de cada bloque)',
            cuanto: `${cond.metros_comprados} m`,
            metros: Number(cond.metros_comprados) || null,
            porque: (cond.diametro_interior_mm
                ? `${cond.tramos} tramos de ${Math.round(cond.diametro_interior_mm)} mm `
                  + 'para que el agua no vaya demasiado rápido'
                : `${cond.tramos} tramos`)
                + '. Solo lo que cruza tierra sin sembrar: dentro de los mecates el agua sigue por manguera',
        });
    }

    // La distribución llega en tres formas: goteo, aspersión, o las dos
    // (`partes`) cuando la parcela se riega mezclada. Se recorren todas.
    const partes = dist?.partes ?? (dist?.metodo ? { [dist.metodo]: dist } : {});
    for (const [metodo, parte] of Object.entries(partes)) {
        if (!parte) continue;
        if (metodo === 'aspersion' && parte.no_caben?.length) {
            filas.push({
                clave: 'aspersores-no-caben',
                que: 'Aspersores que esta bomba no alimenta',
                cuanto: `${parte.no_caben.length}`,
                porque: parte.no_caben
                    .map((a) => `${a.marca ?? ''} ${a.modelo ?? ''} pide ${a.caudal_lph} L/h`.trim())
                    .join(', ')
                    + '. Piden más agua de la que da la bomba, así que no cumplen',
            });
        }
        if (metodo === 'aspersion' && parte.piezas) {
            filas.push({
                clave: 'aspersores',
                que: 'Aspersores',
                cuanto: `${parte.piezas} piezas`,
                // El marco es la mediana de lo que pide cada aspersor que
                // cumple, no una medida tomada: cada uno lo fija con su
                // alcance. Cuando los que cumplen no coinciden se dice el
                // rango, para no leerse como una cifra exacta.
                // Un decimal en el rango: dar centímetros en una cifra que
                // se está declarando aproximada sería fingir precisión otra vez.
                porque: (parte.marco_min_m && parte.marco_max_m
                    ? `uno cada ${parte.marco_m} m en cuadro aproximadamente, `
                      + `de ${parte.marco_min_m.toFixed(1)} a `
                      + `${parte.marco_max_m.toFixed(1)} m según `
                      + 'el aspersor que se monte. Se enciman a propósito, para '
                      + 'que no queden zonas secas'
                    : `uno cada ${parte.marco_m} m en cuadro, para que los `
                      + 'chorros se encimen y no queden zonas secas'),
            });
        }
        if (metodo === 'goteo' && parte.metros_necesarios) {
            filas.push({
                clave: 'goteo',
                que: 'Cinta de goteo',
                cuanto: `${Math.round(parte.metros_necesarios)} m`,
                metros: Number(parte.metros_necesarios) || null,
                porque: `una línea cada ${parte.separacion_cintas_m} m sobre lo sembrado, `
                    + goteroElegido(parte),
            });
        }
        if (parte.sectores > 1) {
            filas.push({
                clave: `sectores-${metodo}`,
                que: 'Turnos de riego',
                cuanto: `${parte.sectores} turnos`,
                porque: (metodo === 'aspersion' && parte.aspersores_por_turno
                    ? `${parte.aspersores_por_turno} aspersor${parte.aspersores_por_turno === 1 ? '' : 'es'} `
                      + 'abiertos a la vez: la bomba no da para abrir todo junto, así que se riega por partes'
                    : 'la bomba no da para abrir todo a la vez, así que se riega por partes'),
            });
        }
    }

    // ── La MANGUERA dentro de los mecates ───────────────────────────────
    // Los laterales de aspersión (una línea por fila hasta la red) y el
    // tramo de la red que corre entre mecates del mismo bloque: dentro de la
    // siembra el agua va por manguera, no por la tubería de conducción
    // (`trazado.partir_red` en el backend). Un solo renglón, con su desglose.
    const tendido = resultado?.propuesta?.laterales;
    if (tendido?.metros_necesarios) {
        const aspM = tendido.metros_laterales_aspersion ?? (tendido.filas ? tendido.metros_necesarios : 0);
        const redM = tendido.metros_manguera_red ?? 0;
        const partesTexto = [
            aspM > 0 && `${Math.round(aspM)} m de laterales, una línea por fila de aspersores`
                + (tendido.filas ? ` (${tendido.filas} filas)` : '') + ' hasta la red',
            redM > 0 && `${Math.round(redM)} m entre mecates del mismo bloque, repartiendo el agua`,
        ].filter(Boolean);
        filas.push({
            clave: 'laterales',
            que: 'Manguera dentro de los mecates',
            cuanto: `${Math.round(tendido.metros_necesarios)} m`,
            metros: Number(tendido.metros_necesarios) || null,
            porque: (partesTexto.join('; ') || 'lo que reparte el agua dentro de la siembra')
                + (tendido.diametro_nominal_pulg
                    ? `. De ${tendido.diametro_nominal_pulg}" por el agua que lleva a la entrada `
                      + '(en campo se puede reducir hacia el final)'
                    : ''),
        });
    }

    if (estr?.metros_necesarios) {
        filas.push({
            clave: 'estructura',
            que: 'Riel para los paneles',
            cuanto: `${estr.metros_necesarios} m`,
            porque: `${estr.rieles_por_fila} rieles por fila a lo ancho de cada `
                    + 'panel. Varía algo según el módulo que se monte',
        });
    }
    return filas;
}

/** Las categorías en el orden en que se enseñan, con su nombre.
 *
 * El orden es el del sistema, de la fuente de agua hacia la parcela: bomba,
 * lo que la alimenta, y lo que reparte el agua. No es por importancia ni por
 * precio — cualquiera de esos dos órdenes diría algo sobre los productos, y
 * aquí no se dice nada sobre ninguno.
 */
/**
 * Cómo se riega DENTRO de la zona, en frases: cuántos aspersores y a qué
 * distancia, o cuánta cinta, cada cuánto va una línea y un gotero.
 *
 * Esto vivía solo en "Cuánto hace falta de cada cosa", dentro de la ventana
 * de equipos: en la vista del cálculo no se decía ni cuántos aspersores
 * llevaba la zona ni a qué marco. Devuelve `[{ metodo, texto }]` con
 * `**negritas**` para las cifras.
 */
export function riegoDeZona(resultado) {
    const dist = resultado?.distribucion ?? null;
    const partes = dist?.partes ?? (dist?.metodo ? { [dist.metodo]: dist } : {});
    const n = (v, d = 1) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d });
    const frases = [];
    for (const [metodo, parte] of Object.entries(partes)) {
        if (!parte) continue;
        if (metodo === 'aspersion' && parte.piezas) {
            const rango = parte.marco_min_m && parte.marco_max_m
                && Math.abs(parte.marco_max_m - parte.marco_min_m) >= 0.1
                ? ` (de ${n(parte.marco_min_m)} a ${n(parte.marco_max_m)} m según el aspersor)` : '';
            const alcance = parte.alcance_m ? `, cada uno moja **${n(parte.alcance_m)} m** alrededor` : '';
            const encimado = parte.traslape ? ` y se enciman un ${n(parte.traslape * 100, 0)} % para no dejar secos` : '';
            const turnos = parte.sectores > 1
                ? ` Se riegan en **${parte.sectores} turnos** de **${parte.aspersores_por_turno ?? 1}** a la vez: la bomba no da para abrirlos todos juntos.`
                : ' Se riegan todos a la vez.';
            const falta = parte.caudal_insuficiente
                ? ' Ojo: la bomba no alcanza para abrir ni un aspersor con su caudal.' : '';
            frases.push({
                metodo,
                texto: `**${parte.piezas} aspersores** en cuadro, uno cada **${n(parte.marco_m)} m**${rango}${alcance}${encimado}.${turnos}${falta}`,
            });
        }
        if (metodo === 'goteo' && parte.metros_necesarios) {
            const rollos = parte.rollos ? ` (${parte.rollos} rollo${parte.rollos === 1 ? '' : 's'})` : '';
            const goteros = parte.goteros && parte.separacion_goteros_m
                ? `, con un gotero cada **${n(parte.separacion_goteros_m * 100, 0)} cm** (unos **${n(parte.goteros, 0)} goteros**`
                  + `${parte.nombre_separacion_goteros ? `; lo elegiste: «${parte.nombre_separacion_goteros}»`
                      : parte.origen_separacion_goteros === 'medida' ? '; medido' : ''})`
                : ', sin separación de goteros elegida: se supone uno cada **30 cm**, la más común';
            const caudal = parte.caudal_cinta_lph_m ? ` que dan ${n(parte.caudal_cinta_lph_m, 2)} L/h por metro` : '';
            const turnos = parte.sectores > 1
                ? ` Se riega en **${parte.sectores} sectores**, uno detrás de otro.` : ' Se riega todo a la vez.';
            frases.push({
                metodo,
                texto: `**${n(parte.metros_necesarios, 0)} m de cinta**${rollos}: una línea cada **${n(parte.separacion_cintas_m, 2)} m** sobre lo sembrado${goteros}${caudal}.${turnos}`,
            });
        }
    }
    return frases;
}

export const CATEGORIAS = [
    ['bombas', 'Bombas'],
    ['controladores', 'Controladores'],
    ['paneles', 'Paneles'],
    ['estructura', 'Estructura de montaje'],
    // La red marcada, del pozo a la orilla de cada bloque. Lo que corre
    // dentro de los mecates (laterales y el tramo entre mecates) es manguera,
    // aparte.
    ['conduccion', 'Tubería (del pozo a la orilla de cada bloque)'],
    ['aspersores', 'Aspersores'],
    ['laterales', 'Manguera dentro de los mecates'],
    ['goteo', 'Cinta de goteo'],
];

export function resumenClimaticoDe(resultado) {
    const desglose = resultado?.agronomia?.desglose_mensual ?? [];
    if (!desglose.length) return { hsp: null, precipitacionMm: null };
    const hsp = desglose.reduce((s, r) => s + (r.hsp ?? 0), 0) / desglose.length;
    // `precipitacion_mm_mes` y no la tasa diaria: esto se enseña como
    // "llueve tanto al mes". El motor razona en mm/día desde que la
    // climatología guarda tasas (ver gis.models.ClimatologiaET0), y manda
    // las dos cifras en el desglose justamente para no tener que elegir.
    const precipitacionMm = desglose.reduce((s, r) => s + (r.precipitacion_mm_mes ?? 0), 0) / desglose.length;
    return { hsp: Math.round(hsp * 10) / 10, precipitacionMm: Math.round(precipitacionMm) };
}

// Lo que el cálculo tiene que decir, en palabras del agricultor (pedido: «muchas advertencias al
// dimensionar; que Hojita las diga, no mensajes que se pierdan»). Sale de lo que ya manda el motor:
// banderas de cada zona, avisos del método de riego, la fracción mojada y los de la propuesta
// (pozo lejos, ninguna bomba alcanza…). Primero lo que impide, luego lo que conviene revisar.
export function avisosDelCalculo(r) {
  const lista = []
  const decir = (nivel, texto) => { if (texto && !lista.some((a) => a.texto === texto)) lista.push({ nivel, texto }) }
  const zonas = r?.zonas ?? []
  for (const z of zonas) {
    const de = zonas.length > 1 ? `En la zona ${z.numero}: ` : ''
    if (z.sin_pozo) decir('alta', `${de}no hay pozo marcado; sin él no sé de dónde sale el agua ni cuánta tubería hace falta.`)
    if (z.incompleta) decir('alta', `${de}faltan datos para calcularla completa.`)
    if (z.mecates_sin_tuberia > 0) decir('alta', `${de}${z.mecates_sin_tuberia === 1 ? 'un mecate se quedó' : `${z.mecates_sin_tuberia} mecates se quedaron`} sin tubería que llegue.`)
    if (z.vacia) decir('media', `${de}no hay nada sembrado.`)
    const res = z.resultado
    for (const a of res?.propuesta?.avisos ?? []) decir('alta', typeof a === 'string' ? a : a?.mensaje)
    for (const a of res?.avisos_metodo ?? []) decir('media', a?.mensaje ?? (a?.codigo === 'metodo_no_sugerido' ? `Riegas ${a.cultivo} con ${a.usa}, pero le conviene más ${a.sugerido}${a.motivo ? `: ${a.motivo}` : ''}.` : null))
    if (res?.aviso_fraccion_mojada) decir('media', `El goteo moja casi toda la tierra (${Math.round(res.aviso_fraccion_mojada.valor * 100)} %): eso es más de aspersión. Revisa qué tan juntas van las mangueras.`)
  }
  return lista.sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'alta' ? -1 : 1))
}

/** El desglose del costo partida por partida (la mediana de cada categoría), como `_costos_por_partida` del API. */
export function costosPorPartida(resultado) {
  const e = resultado?.propuesta?.costo_estimado
  if (!e) return undefined
  return { ...Object.fromEntries((e.categorias ?? []).map((c) => [c.etiqueta, c.mediana_mxn])), total_mxn: e.total_mxn }
}
