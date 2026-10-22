// Dimensionar (simular el sistema de riego solar) y guardar (persistirlo)
// son DOS acciones distintas — pedido explícito. `dimensionarParcela` solo
// llama a GET /api/calculos/dimensionar (el propio backend lo documenta
// como "simulación sin persistencia": se puede recalcular cuantas veces
// haga falta, no cambia nada en la BD). `guardarProyecto` es la acción
// aparte que sí escribe: crea el ProyectoDimensionamiento vinculado a la
// parcela y el usuario.
//
// Kc (factor de cultivo) y método de riego YA están en el frontend —
// vienen de utils/catalogos.js (GET /api/parcelas/cultivos,
// /metodos-riego) — así que no hace falta pedirle nada nuevo al backend
// para armar la simulación: se arma aquí, con lo que ya se tiene cargado.

import { apiFetch } from './apiCliente';
import { obtenerCatalogos } from './catalogos';

// Kc de respaldo (FAO-56, fase media típica de hortaliza) para el caso
// límite de una parcela cuyos mecates están todos "sin usar" — sin esto no
// habría ningún Kc con el que correr el cálculo.
function tipoRiegoDe(parcela) {
    // Se manda la CLAVE REAL del método, tal cual está en la base.
    //
    // Aquí había una tabla de equivalencias que convertía microaspersión en
    // aspersión y manual en goteo, porque el motor solo tenía eficiencia
    // para esos dos. Era una mentira silenciosa: se elegía microaspersión y
    // se dimensionaba como aspersión, con otro aprovechamiento y otra
    // presión, sin que nada lo dijera.
    //
    // Ya no hace falta: el motor lee `parcelas.metodo_riego` (aprovechamiento
    // y presion_m), así que soporta los cuatro y cualquiera que se dé de
    // alta después funciona sin tocar este archivo.
    // ── Sin método elegido no se manda ninguno ───────────────────────────
    //
    // Aquí había `?? 'goteo'`. Ese respaldo hacía que una parcela sin método
    // se calculara como goteo, y encima IMPEDÍA que el backend se diera
    // cuenta: le llegaba un `tipo_riego` explícito, así que su propia
    // comprobación no tenía nada que ver. La respuesta salía completa, con
    // otra presión y otro aprovechamiento — la de un sistema que el usuario
    // no eligió.
    //
    // Devolviendo `null` el parámetro se omite (ver `dimensionarParcela`) y
    // manda el backend: sobre una parcela real contesta 400 diciendo qué
    // falta, y en una simulación suelta aplica su `default: goteo`
    // documentado. Un dato que el usuario no dio no se inventa en el camino.
    // Del REPARTO, que es donde vive el método: lo trae cada mecate por su
    // cultivo. `parcela.metodo_riego_id` ya no existe (una parcela es
    // geometría y no siembra nada). Con varios métodos gana el que pide
    // más presión, mismo criterio que el backend (`_metodo_de` en
    // desde_parcela.py y `ficha_mayor_presion` en brain.py): la bomba es
    // una sola y tiene que poder con el turno más exigente.
    const { metodosRiego } = obtenerCatalogos();
    const claves = (parcela.reparto ?? [])
        .map((c) => c.metodo_riego)
        .filter(Boolean);
    if (claves.length === 0) return null;
    const presionDe = (clave) => metodosRiego
        .find((m) => m.clave === clave)?.presion_m ?? 0;
    return claves.reduce((a, b) => (presionDe(b) > presionDe(a) ? b : a));
}

/** Si la parcela tiene lo mínimo para poder dimensionarse (superficie y
 * alguna forma de ubicarla climáticamente). */
export function puedeDimensionar(parcela) {
    return (
        (parcela.area_m2 || 0) > 0
        && (parcela.municipio_id != null || Array.isArray(parcela.centroide))
    );
}

/** Lo que le falta a la parcela para que el resultado SIGNIFIQUE algo, con
 * el sitio exacto donde se arregla. Lista vacía = no falta nada.
 *
 * ── Por qué esto no lo cubría `puedeDimensionar` ─────────────────────────
 *
 * Esa función mira si el cálculo puede CORRER (hay superficie y hay dónde
 * pedir el clima). Estos dos datos son distintos: sin ellos el cálculo
 * corre igual, pero contesta sobre una parcela que no es la del usuario, y
 * lo hace en silencio. Pasa siempre con un borrador recién trazado, que
 * nace sin cultivo y sin método — reportado tal cual.
 *
 *   · Sin cultivo, `reparto_por_cultivo` devuelve vacío y el motor se cae
 *     al `cultivo_id` de la parcela entera (backend, desde_parcela.py::
 *     kc_ponderado); si tampoco lo hay, se queda sin Kc, que es lo que
 *     traduce el clima a litros. No es un detalle fino: es el cálculo.
 *   · Sin método de riego, `tipoRiegoDe` (aquí arriba) devuelve 'goteo'
 *     como respaldo. Ese respaldo existe para que la petición no reviente,
 *     no para decidir por el usuario: goteo y aspersión no comparten ni
 *     aprovechamiento ni presión, así que la propuesta sale distinta —
 *     otra bomba, otros paneles— sin que nada lo diga.
 *
 * Se devuelve el DÓNDE junto al qué a propósito: decir "faltan datos" y
 * dejar al usuario buscarlos es la mitad del aviso. Los dos se arreglan en
 * "Editar la parcela", que es el asistente de cuatro pasos de
 * NuevaParcelaModal.jsx — de ahí salen los nombres de los pasos.
 */
export function datosFaltantes(parcela) {
    if (!parcela) return [];
    const faltan = [];

    // `reparto` viene del backend ya filtrado a mecates CON cultivo
    // (reparto.py::reparto_por_cultivo excluye los `cultivo_id IS NULL`),
    // así que una lista no vacía ya significa "hay algo sembrado" — no hay
    // que volver a filtrar aquí.
    const hayCultivo = (parcela.reparto?.length ?? 0) > 0 || parcela.cultivo_id != null;
    if (!hayCultivo) {
        faltan.push({
            clave: 'cultivo',
            que: 'Falta decir qué siembras',
            donde: 'Editar la parcela → paso 2, «Qué siembras»',
            porque: 'El cultivo es de donde sale el Kc, y el Kc es lo que '
                + 'convierte el clima en litros de agua.',
        });
    }

    // El método es del MECATE, no de la parcela: una parcela es geometría
    // y no siembra nada, así que CADA cultivo pintado tiene que traer el
    // suyo. Es lo mismo que exige el backend antes de dimensionar
    // (`brain.py`: "Falta el método de riego de: ...").
    //
    // Antes bastaba con que la parcela tuviera uno (`metodo_riego_id`, que
    // escribe el atajo de "regar todos igual"). Con esa columna puesta y
    // un cultivo sin método, esta lista decía que no faltaba nada, el
    // usuario tocaba Calcular y el backend respondía con un error mucho
    // menos claro — justo lo que esta comprobación existe para evitar.
    const cultivosPintados = parcela.reparto ?? [];
    const sinMetodo = cultivosPintados.filter((c) => c.metodo_riego_id == null);
    const faltaMetodo = cultivosPintados.length > 0
        ? sinMetodo.length > 0
        // Sin mecates pintados todavía no hay a quién asignarle nada; ahí
        // lo que falta es el cultivo, y ya se dijo arriba. No hay adónde
        // caer: la parcela no tiene método propio.
        : false;
    if (faltaMetodo) {
        faltan.push({
            clave: 'metodo_riego',
            que: sinMetodo.length > 0
                ? `Falta el método de riego de: ${sinMetodo.map((c) => c.nombre).join(', ')}`
                : 'Falta el método de riego',
            donde: 'Editar la parcela → paso 3, «Cómo riegas»',
            porque: 'De él salen el aprovechamiento del agua y la presión que '
                + 'hay que vencer, y cada cultivo puede regarse distinto.',
        });
    }

    // Mismo criterio que el backend en `desde_parcela.py::contexto`: con
    // el pozo marcado en el mapa (`punto_equipo`) la distancia real se mide
    // sola; sin él, basta con haberla escrito a mano en «Distancia al pozo»
    // (`longitud_tuberia_m`). Falta solo si NINGUNA de las dos existe —
    // antes, en ese caso, `/dimensionar` no avisaba nada y calculaba en
    // silencio con el respaldo fijo de 24 m.
    const hayDistanciaTuberia = parcela.punto_equipo != null
        || parcela.longitud_tuberia_m != null;
    if (!hayDistanciaTuberia) {
        faltan.push({
            clave: 'punto_equipo',
            que: 'Falta saber qué tan lejos está tu pozo',
            // El rótulo de ese control es «Distancia al pozo» cuando no
            // hay red dibujada, que es exactamente este caso (aquí falta
            // el pozo). Decía «Tubería al pozo», un nombre que ya no
            // existe en pantalla — ver `rotuloTuberia` en
            // MecateDetalleModal.jsx.
            donde: 'Aquí mismo, en el selector de «Distancia al pozo», o '
                + 'marcándolo en el paso «Marca tu pozo» del trazado',
            porque: 'Entre más lejos el pozo, más presión pierde el agua en '
                + 'el camino, y eso puede pedir una bomba más grande.',
        });
    }

    // ── Sin tendido dibujado, ¿cómo va la tubería? ─────────────────────
    //
    // Con el pozo marcado en el paso 4 las vueltas y válvulas se CUENTAN
    // del dibujo (`accesorios_de_red` en trazado.py) y no hay nada que
    // preguntar. Sin él, el motor caía a un supuesto fijo de una Te que
    // casi siempre se queda corto — y dejaba calcular igual. Reportado tal
    // cual: "me deja calcular sin previamente haber asignado accesorios".
    // Mismo criterio que la distancia de arriba: sin el dato, no se calcula
    // con uno inventado.
    const hayAccesorios = parcela.accesorios_preset_id != null
        || Object.keys(parcela.accesorios ?? {}).length > 0;
    if (!parcela.red_conduccion && !hayAccesorios) {
        faltan.push({
            clave: 'accesorios',
            que: 'Falta decir cómo va la tubería del pozo a la parcela',
            donde: 'Aquí mismo, en «Accesorios de la tubería», y luego Guardar',
            porque: 'Cada vuelta o válvula frena el agua, y eso cambia '
                + 'cuánta potencia necesita la bomba.',
        });
    }

    // ── Goteo: sin saber cómo es la tierra, el riego no está dimensionado ──
    //
    // El goteo NO moja toda la parcela: moja una franja a lo largo de cada
    // manguera, y de qué tan abierta sea esa franja depende cuánta agua
    // hace falta de verdad. Esa apertura la fija la TEXTURA del suelo (un
    // arenoso no reparte igual que un barroso), y sin elegirla el motor
    // cae a un supuesto — que es exactamente lo que este listado existe
    // para no dejar pasar en silencio.
    //
    // Reportado tal cual: "a pesar de que no llené nada me dejó calcular,
    // y no tiene sentido". Es el mismo hueco que ya tenían el cultivo y el
    // método de riego antes de entrar aquí: el cálculo CORRE, pero contesta
    // sobre supuestos que nadie eligió.
    //
    // Solo se exige con goteo entre los métodos en uso: en aspersión el
    // mojado es total y la textura no cambia el reparto.
    // `metodo_riego` es la CLAVE ('goteo'/'aspersion'), no el id — misma
    // forma que ya lee `tipoRiegoDe` unas líneas más arriba.
    const hayGoteo = (parcela.reparto ?? []).some((c) => c.metodo_riego === 'goteo');
    const midioMojado = parcela.ancho_mojado_m != null;
    // Sin elegir, el cálculo usa la que estima el mapa de suelos (`textura_efectiva`).
    if (hayGoteo && parcela.textura_suelo_id == null && !parcela.textura_efectiva && !midioMojado) {
        faltan.push({
            clave: 'textura_suelo',
            que: 'Falta decir cómo es tu tierra',
            donde: 'Aquí mismo, en «Cuánto moja el goteo»',
            porque: 'El goteo moja una franja a lo largo de cada manguera, y '
                + 'de la tierra depende qué tan ancha sale. De ahí sale cuánta '
                + 'agua hace falta de verdad.',
        });
    }

    return faltan;
}

/** Simulación al vuelo — no persiste nada (ver docstring de la ruta en el
 * backend). Puede llamarse tantas veces como se quiera. */
export async function dimensionarParcela(parcela) {
    const params = new URLSearchParams();
    // Solo si la parcela lo tiene de verdad — ver `tipoRiegoDe`. Omitirlo es
    // lo que deja al backend distinguir "no lo eligió" de "eligió goteo".
    const tipoRiego = tipoRiegoDe(parcela);
    if (tipoRiego) params.set('tipo_riego', tipoRiego);

    // ── Ni `kc` ni `area_ha` cuando hay parcela_id ──────────────────────
    //
    // Aquí se ponderaba el Kc por mecate y se mandaba junto con el área
    // del trazo, y como el backend hace ganar a lo explícito, esos dos
    // números decidían el cálculo. Eran una SEGUNDA agregación sobre los
    // mismos datos, y divergía de la del servidor en dos cosas que
    // importan:
    //
    //   · el área era la del TRAZO, no la de los mecates pintados, así
    //     que el barbecho pedía agua — medido, 8 paneles contra 6 en una
    //     parcela con 25 % sin sembrar;
    //   · el Kc promediado se calculaba ANTES del balance, y el clamp
    //     `max(0, ETc − Pe)` no es lineal, así que en los meses de lluvia
    //     daba menos de lo que da sumar cultivo por cultivo.
    //
    // El backend ya lee el reparto de `parcelas.parcela_celda` y resuelve
    // las dos cosas. Mandarle nuestra versión era pisarle el dato bueno
    // con uno peor.
    const idNumerico = Number(String(parcela.id ?? '').split('-').pop());
    const hayParcela = Number.isFinite(idNumerico) && idNumerico > 0;
    if (hayParcela) {
        params.set('parcela_id', idNumerico);
    } else {
        // Sin parcela guardada no hay reparto que leer: es una simulación
        // suelta y el área del trazo es lo único que hay.
        params.set('area_ha', ((parcela.area_m2 || 0) / 10_000).toFixed(4));
    }

    if (parcela.municipio_id != null) {
        params.set('municipio_id', parcela.municipio_id);
    } else {
        const [lng, lat] = parcela.centroide;
        params.set('lng', lng);
        params.set('lat', lat);
    }

    const { simulacion, comparacion, escenarios } = await apiFetch(
        `/api/calculos/dimensionar?${params}`,
    );
    // El contraste con el otro juego de supuestos viaja pegado al
    // resultado: la diferencia entre ser prudente y ser optimista vale un
    // panel de cinco, y esconderla detrás de un número solo es esconder la
    // incertidumbre en vez de nombrarla.
    //
    // `escenarios` trae los DOS completos, no solo la comparación. El
    // backend ya los devolvía y el frontend se quedaba con uno, así que
    // alternar obligaba a pedir de nuevo lo que ya estaba en la mano.
    return {
        ...simulacion,
        ...(comparacion ? { comparacion } : {}),
        escenarios: escenarios ?? null,
    };
}

/** Persiste un resultado ya calculado (el objeto que devuelve
 * `dimensionarParcela`) como ProyectoDimensionamiento de esta parcela.
 *
 * `generarReportes`: qué documentos pedir — lista de claves de escenario
 * ('neutro', 'estudio', o las dos). `undefined`/vacío se omite del body y
 * el backend cae a su propio default (`["neutro"]`), así que no pedirlo
 * explícitamente sigue guardando exactamente lo de siempre. El escenario
 * 'neutro' en sí SIEMPRE se calcula y persiste, se pida o no aquí — esto
 * solo decide para cuáles se genera PDF. */
export function guardarProyecto(
    parcelaId, resultado, nombreProyecto, generarReportes,
    { soloDocumento = false, detalleTecnico = false, separarPorZona = false, escenarioDocumento = 'ambos' } = {},
) {
    // `resultado` ya no es lo que se guarda: el backend guarda el cálculo
    // por zonas que él mismo hizo (el precálculo vigente, o lo recalcula).
    // Se sigue mandando porque la ruta lo exige como prueba de que se
    // calculó antes de guardar.
    const body = { parcela_id: parcelaId, resultado: resultado ?? { zonas: true } };
    if (nombreProyecto) body.nombre_proyecto = nombreProyecto;
    if (generarReportes?.length) body.generar_reportes = generarReportes;
    // Quien entró sin cuenta puede DESCARGAR su propuesta pero no guardarla
    // (el backend contesta 409 a lo segundo, ver `rechazo_de_invitado`).
    // Con esta bandera pide lo primero: se calcula y se genera el
    // documento, y no le queda un proyecto en ninguna lista suya.
    if (soloDocumento) body.solo_documento = true;
    // El checkbox "Incluir el detalle del cálculo" de MecateDetalleModal.jsx
    // — sin esto, `guardar_proyecto` en el backend siempre pedía el PDF
    // tipo "propuesta" (sin el anexo de fórmulas), sin importar lo que
    // dijera el usuario en el modal.
    if (detalleTecnico) body.detalle_tecnico = true;
    // "Separar por zona" — el documento combinado (todas las zonas juntas)
    // ya sale por defecto en una parcela con varios pozos; esta bandera
    // PIDE ADEMÁS un PDF por cada zona. Sin efecto en una parcela de una
    // sola zona (el backend la ignora ahí).
    if (separarPorZona) body.separar_por_zona = true;
    // Con qué supuestos sale el documento: los dos (por omisión) o uno.
    if (escenarioDocumento && escenarioDocumento !== 'ambos') body.escenario_documento = escenarioDocumento;
    return apiFetch('/api/calculos/proyectos/guardar', {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

/** Traduce la respuesta de /dimensionar a la forma que YA leen
 * MecateCard.jsx/MecateDetalleModal.jsx (antes venía del mock
 * pages/data/mecates.data.js, mismos nombres de campo — se adapta el dato
 * que llega, no esas pantallas). */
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

// ── `conParcela`: el espejo de `conProyecto` en parcelasGuardadas.js ────
//
// El usuario llega por las dos puertas: a veces quiere quitar el terreno
// de Mis Parcelas y a veces quitar el cálculo de Proyectos, y en los dos
// casos lo normal es que se vaya el par. Pedido: "opciones variadas de si
// elimino un proyecto también eliminar su parcela […] que se hagan
// recíprocas así mismo tanto en proyectos como parcelas".
//
// Todas devuelven `{parcelas}` — cuántos terrenos se llevaron — para que
// el aviso diga lo que de verdad pasó. Por omisión `false`: borrar el
// cálculo y conservar el terreno para volver a dimensionarlo es legítimo.

/** Elimina (soft delete, recuperable) un proyecto guardado. */
export function eliminarProyecto(proyectoId, { conParcela = false } = {}) {
    return apiFetch(
        `/api/calculos/proyectos/${proyectoId}${conParcela ? '?con_parcela=1' : ''}`,
        { method: 'DELETE' },
    );
}

/** Lista de proyectos eliminados (misma consulta que la normal, invertida)
 * — para la vista "Eliminados" de MiResumenPage.jsx. */
export async function obtenerProyectosEliminados() {
    const { proyectos } = await apiFetch('/api/calculos/proyectos?eliminados=1');
    return proyectos;
}

/** Recupera un proyecto. `conParcela` trae también su terreno — y eso es
 *  la salida del estado huérfano (proyecto vivo, parcela en la papelera),
 *  sin tener que adivinar en qué pantalla está la otra mitad. */
export function restaurarProyecto(proyectoId, { conParcela = false } = {}) {
    return apiFetch(
        `/api/calculos/proyectos/${proyectoId}/restaurar${conParcela ? '?con_parcela=1' : ''}`,
        { method: 'POST' },
    );
}

export function restaurarProyectosVarios(ids, { conParcela = false } = {}) {
    return apiFetch('/api/calculos/proyectos/restaurar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids, con_parcela: conParcela }),
    });
}

/** Borra del todo. `conParcela` purga también el terreno — exige que ya
 *  esté en la papelera (el servidor contesta 400 si sigue activa: "borrar
 *  el proyecto del todo" no puede llevarse un terreno en uso). */
export function eliminarProyectoPermanente(proyectoId, { conParcela = false } = {}) {
    return apiFetch(
        `/api/calculos/proyectos/${proyectoId}/permanente${conParcela ? '?con_parcela=1' : ''}`,
        { method: 'DELETE' },
    );
}

/** Igual que `eliminarProyecto`, pero VARIOS de una vez — una sola
 * petición, no una por proyecto marcado (ver `utils/accionMasiva.js`). */
export function eliminarProyectosVarios(ids, { conParcela = false } = {}) {
    return apiFetch('/api/calculos/proyectos/eliminar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids, con_parcela: conParcela }),
    });
}

export function eliminarProyectosPermanenteVarios(ids, { conParcela = false } = {}) {
    return apiFetch('/api/calculos/proyectos/eliminar-varios/permanente', {
        method: 'POST',
        body: JSON.stringify({ ids, con_parcela: conParcela }),
    });
}

/** HSP y precipitación promedio del año simulado — mismos campos que antes
 * vivían sueltos en el mock de la parcela, aquí derivados del desglose
 * mensual real que ya trae el resultado. */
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


/** Cuántas parcelas dimensionadas caben y cuántas van.
 *
 *  El número lo da el BACKEND, no `data/limites.js`: la constante local es
 *  para poder escribir el texto sin esperar a la red, pero el conteo real
 *  depende de cuántos proyectos tenga el usuario ahora mismo — y eso puede
 *  haber cambiado desde otro dispositivo. */
export function limiteProyectos() {
    return apiFetch('/api/calculos/proyectos/limite');
}
