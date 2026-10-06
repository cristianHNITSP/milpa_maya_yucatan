// Parcelas que el usuario traza en el mapa — antes vivían SOLO en
// localStorage (mock, sin backend conectado); ahora hablan con la API real
// (POST/GET/PATCH /api/gis/parcelas). Mismo patrón pub-sub que
// utils/doselEstilo.js: `obtenerX`/`onCambioX`, con `cb` llamado de
// entrada con el valor actual — eso NO cambió, así que MiParcelasPage.jsx
// no necesita saber que la fuente cambió de sitio.
//
// `normalizar()` traduce el snake_case de `Parcela.to_dict()` (backend) a
// los nombres que YA leen Mecates.jsx/MecateCard.jsx/MecateDetalleModal.jsx
// — esos componentes son la parte "ya terminada" del frontend (pedido
// explícito), así que se adapta el dato que llega, no esas pantallas.

import { apiFetch } from './apiCliente';
import { conTiempoMinimo } from './tiempoMinimo';
import { resultadoAPropuesta } from './dimensionamiento';
import { trazadoPrevioDe } from './trazadoVisible';

const ESTADO_LABEL = {
    borrador: 'Borrador',
    evaluacion: 'Revisión',
    // 'activo' se resuelve aparte, más abajo ('Calculado'/'Recalculado' —
    // ver `fueRecalculado`): "Dimensionado" confundía con "Dimensionar" =
    // volver a trazar el terreno, que es una acción DISTINTA a calcular
    // (ver el comentario largo en MecateDetalleModal.jsx). Reportado tal
    // cual: "cuando se haga eso debería decir dimensionado debería decir
    // calculado".
    inactivo: 'Inactivo',
};

// Medio segundo de margen entre `creado_en` y `actualizado_en` del
// proyecto para contar como "recalculado de verdad" y no como el mismo
// guardado inicial con un redondeo de reloj distinto entre las dos
// columnas (las dos las pone la base con el mismo `default`, pero no hay
// garantía de que caigan en el mismo microsegundo exacto).
const MARGEN_RECALCULO_MS = 1500;

function normalizar(p) {
    // El proyecto dimensionado, si lo hay.
    //
    // Esto se quedó SIN HACER y era el defecto: la tarjeta decía "Falta
    // dimensionar" en parcelas con su proyecto calculado y guardado,
    // mientras el chip de al lado decía "Dimensionado". Dos cosas
    // contradictorias en el mismo recuadro, y ninguna de las dos
    // consultaba al proyecto — el chip salía de `estado_parcela` y el
    // texto de que esta clave nunca llegaba.
    //
    // `null` = no se ha dimensionado nunca. Se distingue de `obsoleto`,
    // que es "se dimensionó y dejó de valer porque cambió el trazo":
    // uno pide hacerlo, el otro rehacerlo, y no es lo mismo.
    // ── El resultado COMPLETO del escenario guardado ────────────────────
    //
    // De aquí salen los equipos que cumplen, los metros de material y la
    // memoria de cálculo. Sin esto, una parcela ya dimensionada se abría
    // diciendo que NINGÚN elemento cumplía y sin decir cuántos metros de
    // tubería hacen falta: la lista mandaba solo cuatro cifras sueltas
    // (costo, potencia, déficit, CDT) y el modal esperaba el resultado
    // entero. Parecía que el catálogo no alcanzaba; en realidad no se le
    // estaba preguntando.
    //
    // El dato ya viajaba en la respuesta (`escenarios_calculados`) y se
    // guardaba sin usarse. Se transforma con la MISMA función que el
    // cálculo recién hecho, para que una parcela guardada y una recién
    // calculada se lean igual.
    const escenarios = p.propuesta?.escenarios_calculados || {};
    const clavePropia = p.propuesta?.escenario || 'neutro';
    // Los proyectos guardados antes de que se garantizara el escenario
    // PROPIO solo tienen el alterno. Enseñar el que hay —diciéndolo— es
    // mejor que dejar la pantalla afirmando que nada del catálogo cumple:
    // son equipos verdaderos, calculados con otros supuestos. Mismo
    // criterio que `vistaDeProyecto` unas líneas más abajo.
    const claveUsada = escenarios[clavePropia]
        ? clavePropia
        : Object.keys(escenarios)[0];
    const guardado = escenarios[claveUsada];
    const completa = guardado ? resultadoAPropuesta(guardado) : null;

    const propuesta = p.propuesta ? {
        ...(completa || {}),
        // De qué escenario salieron los equipos y los materiales de
        // arriba, y si NO es el del proyecto. Quien pinte tiene que poder
        // decirlo en vez de dar a entender que son los suyos.
        escenarioDelDetalle: claveUsada ?? null,
        detalleEsDeOtroEscenario: Boolean(claveUsada && claveUsada !== clavePropia),
        proyectoId: p.propuesta.proyecto_id,
        estado: p.propuesta.estado,
        obsoleta: p.propuesta.estado === 'obsoleto',
        // POR QUÉ dejó de valer. El backend manda `estado: 'obsoleto'` en
        // los dos casos —para quien mira es una sola cosa— pero el aviso
        // tiene que poder decir cuál fue: cambió el TRAZO (el estado quedó
        // guardado así en la base) o cambió algo de la INSTALACIÓN o del
        // reparto (pozo, orientación, tubería, zonas, cultivos), que se
        // detecta comparando huellas al leer. Ver `firma_entradas` y
        // `entradas_cambiaron` en backend/app/calculos/models.py.
        entradasCambiaron: Boolean(p.propuesta.entradas_cambiaron),
        costoMxn: p.propuesta.costo_total_mxn,
        // `numPaneles` se fue con el equipo elegido: cuántos módulos son
        // depende de cuál se compre. La potencia es el dato firme.
        potenciaFvKwp: p.propuesta.potencia_fv_kwp,
        deficitM3Dia: p.propuesta.deficit_m3_dia,
        cdtM: p.propuesta.cdt_m,
        actualizadoEn: p.propuesta.actualizado_en,
        // Cuándo se creó la fila (primer cálculo guardado) — junto con
        // `actualizadoEn` es lo que dice si hubo un RECÁLCULO después: ver
        // `fueRecalculado` abajo.
        creadoEn: p.propuesta.creado_en,
        // Con qué supuestos quedaron las columnas de arriba (siempre
        // 'neutro' en la práctica) y qué otros escenarios completos hay
        // guardados junto a él — ver `vistaDeProyecto` en este mismo
        // archivo, que es quien elige cuál de los dos enseñar según la
        // preferencia global (context/EscenarioContext.jsx).
        escenario: p.propuesta.escenario,
        escenariosCalculados: p.propuesta.escenarios_calculados,
        // Si el proyecto tiene con qué armar la memoria de cálculo. La
        // memoria ENTERA no viaja en este listado (son kB por fila); el
        // modal la pide al abrir la pestaña. Sin este booleano no se podía
        // distinguir "no hay" de "no te la mandé", y una propuesta recién
        // calculada avisaba de que se había hecho antes de que el sistema
        // guardara el detalle.
        memoriaDisponible: Boolean(p.propuesta.memoria_disponible),
        // Guardado con una versión del motor más vieja: puede no traer
        // el escenario extra aunque se pida verlo.
        desactualizado: Boolean(p.propuesta.desactualizado),
        // Se guardaba (`campos_de_resultado`, backend) pero no viajaba
        // hasta aquí — MecateDetalleModal.jsx leía `p.longitudConduccionM`
        // y para un proyecto YA GUARDADO (a diferencia de uno recién
        // calculado en la misma sesión) siempre daba `undefined`.
        // Reportado tal cual: "Tubería al pozo: Sin dato" con el pozo
        // ya marcado. `metros_comprados` es la longitud REDONDEADA a
        // tramo comercial (no el metro exacto de la geometría), que es
        // justo lo que esa pantalla necesita mostrar: lo que se compra.
        longitudConduccionM: p.propuesta.materiales?.conduccion?.metros ?? null,
        origenLongitudConduccion: p.propuesta.materiales?.conduccion?.origen ?? null,
        // Mismo hueco: "HSP promedio" y "Lo que la bomba tiene que dar"
        // salían en blanco para cualquier parcela ya guardada (no solo
        // recién calculada) porque el dato nunca llegaba hasta aquí,
        // aunque sí estaba guardado.
        hsp: p.propuesta.hsp_promedio ?? null,
        precipitacionMm: p.propuesta.precipitacion_mm_promedio ?? null,
        requisitos: p.propuesta.requisitos ?? null,
        // De dónde salió cada precio, congelado el día del cálculo — sin
        // esto, "Ver los equipos que cumplen" (la lista de tiendas de
        // referencia) desaparecía al cerrar el detalle y volver a abrirlo:
        // `referenciasCongeladas` en MecateDetalleModal.jsx SÍ la lee de
        // aquí como respaldo cuando no hay un cálculo recién hecho en esta
        // sesión, pero la clave nunca llegaba a sobrevivir hasta este
        // objeto. Reportado tal cual: "esta lista ya cuando recalculo y
        // todo y cierro y vuelvo a abrir... esto debería seguir con
        // vida... tengo entendido que guardamos los datos en la base de
        // datos".
        preciosReferencia: p.propuesta.precios_referencia ?? null,
        costoTipicoMxn: p.propuesta.costo_tipico?.total_mxn ?? null,
        // Varias zonas: el proyecto es la suma de N sistemas, no uno.
        multizona: Boolean(p.propuesta.multizona),
    } : null;

    // "Recalculado" en vez de "Calculado": la fila del proyecto se
    // REEMPLAZA en cada guardado (ver el comentario en calculos/routes.py,
    // "Redimensionar REEMPLAZA el proyecto existente... no un historial de
    // cada recálculo"), así que no hay un historial que contar — pero SÍ
    // se actualiza `updated_at` en cada guardado posterior al primero, y
    // ese primero es el único que deja `created_at` y `updated_at`
    // pegados. Sin fecha de ninguno de los dos lados (proyecto sin
    // guardar todavía) no hay nada que decidir.
    const fueRecalculado = Boolean(
        propuesta?.creadoEn && propuesta?.actualizadoEn
        && new Date(propuesta.actualizadoEn) - new Date(propuesta.creadoEn) > MARGEN_RECALCULO_MS,
    );

    return {
        ...p,
        // MecateCard hace `parcela.id.split('-')[1]` para el badge — el id
        // del backend es numérico, no un string "TRZ-XXXX" como el mock.
        id: `PRC-${p.id}`,
        areaM2: p.area_m2,
        coords: p.centroide,
        cultivo: p.cultivo ?? 'Sin asignar',
        // OJO: `cicloRiego` aquí es la TÉCNICA de riego (Goteo/Aspersión/...)
        // como la mostraba el mock — nombre igual, dato distinto de
        // `Parcela.ciclo_riego` en el backend (temporal/continuo). Se llena
        // con `metodo_riego` (la técnica real) para no tocar
        // MecateDetalleModal.jsx.
        cicloRiego: p.metodo_riego ?? null,
        estadoProyecto: p.estado_parcela === 'activo'
            ? (fueRecalculado ? 'Recalculado' : 'Calculado')
            : (ESTADO_LABEL[p.estado_parcela] ?? 'Borrador'),
        propuesta,
        // Un cálculo hecho y SIN GUARDAR que sigue valiendo (el backend lo
        // conserva). La tarjeta lo dice para que no parezca que se perdió.
        precalculoEn: p.precalculo_en ?? null,
        // Sus cifras, para que la tarjeta no diga "Falta calcular" de una
        // parcela ya calculada (el caso permanente del invitado, que no
        // puede guardar).
        precalculo: p.precalculo ? {
            calculadoEn: p.precalculo.calculado_en ?? null,
            costoMxn: p.precalculo.costo_total_mxn ?? null,
            potenciaFvKwp: p.precalculo.potencia_fv_kwp ?? null,
            deficitM3Dia: p.precalculo.deficit_m3_dia ?? null,
        } : null,
        // El dibujo del sistema MÁS NUEVO: el cálculo sin guardar si lo hay
        // (guardar lo descarta, así que si existe es posterior), si no el
        // guardado. Es el que enseñan el mapa grande y la miniatura; el
        // detalle sigue leyendo `trazado` como "lo guardado".
        trazadoVigente: p.precalculo?.trazado ?? p.trazado ?? null,
        // Sin cálculo, lo marcado en el trazado (pozo y tubería): el mapa
        // grande lo enseña igual que el detalle.
        trazadoPrevio: trazadoPrevioDe(p.punto_equipo ?? null, p.red_conduccion ?? null, p.zonas ?? null),
    };
}

/**
 * La `propuesta` normalizada de arriba, leída con la vista de escenario que
 * toque — 'neutro' son sus campos primarios de siempre (los únicos que el
 * backend persiste completos); cualquier otra clave se busca en
 * `escenariosCalculados`, que solo trae un resultado completo del motor
 * (`ingenieria`/`hidraulica`/`propuesta`, forma de `dimensionar_proyecto()`)
 * — genérico por clave, no un `if 'estudio'` fijo, para que una vista nueva
 * sea agregar el nombre, no tocar esta función.
 *
 * Si esa vista NO está disponible (proyecto guardado antes de que existiera
 * el campo, o guardado sin pedir ese escenario), NO devuelve `null`:
 * devuelve las cifras del escenario que sí está guardado, marcadas con
 * `esRespaldo` y `escenarioReal` para que quien pinte lo diga.
 *
 * Antes devolvía `null` y la tarjeta enseñaba "Sin dato", "no sale" y "Sin
 * costo estimado" en una parcela YA DIMENSIONADA, con sus números
 * calculados y guardados. Se hacía por prudencia —"no inventar un
 * número"—, y el razonamiento estaba al revés: enseñar la cifra prudente
 * DICIENDO que es la prudente no inventa nada, y esconderla hace creer que
 * el cálculo falló o se perdió. Reportado tal cual: "le di recalcular y no
 * estoy seguro de si se recalculó".
 */
export function vistaDeProyecto(propuesta, escenarioPreferido) {
    if (!propuesta) return null;
    if (!escenarioPreferido || escenarioPreferido === 'neutro' || escenarioPreferido === propuesta.escenario) {
        return {
            costoMxn: propuesta.costoMxn,
            potenciaFvKwp: propuesta.potenciaFvKwp,
            deficitM3Dia: propuesta.deficitM3Dia,
            cdtM: propuesta.cdtM,
        };
    }
    const datos = propuesta.escenariosCalculados?.[escenarioPreferido];
    if (!datos) {
        return {
            costoMxn: propuesta.costoMxn,
            potenciaFvKwp: propuesta.potenciaFvKwp,
            deficitM3Dia: propuesta.deficitM3Dia,
            cdtM: propuesta.cdtM,
            // Lo que se está enseñando NO es lo que se pidió. Quien pinte
            // tiene que decirlo: son cifras verdaderas, de otro escenario.
            esRespaldo: true,
            escenarioReal: propuesta.escenario ?? 'neutro',
        };
    }
    return {
        costoMxn: datos.propuesta?.costo_total_mxn ?? null,
        potenciaFvKwp: datos.ingenieria?.potencia_fv_kwp ?? null,
        deficitM3Dia: datos.ingenieria?.demanda_max_m3_dia ?? null,
        cdtM: datos.hidraulica?.cdt_calculada_m ?? null,
    };
}

let parcelas = [];
let cargando = true;
// Cuántas llamadas NO silenciosas están en vuelo a la vez. Sin esto, dos
// llamadas reales solapadas (p. ej. el efecto de "entrar a la pestaña" y un
// clic en "Actualizar" un instante después) apagan `cargando` en cuanto
// termina la PRIMERA, aunque la segunda siga en curso — el botón/barra de
// carga se corta antes de tiempo. Mismo bug y mismo arreglo que ya se hizo
// en NotificacionesPage.jsx.
let enVuelo = 0;
const oyentes = new Set();

const avisar = () => oyentes.forEach((cb) => cb(parcelas, cargando));

export const obtenerParcelasTrazadas = () => parcelas;
export const parcelasTrazadasCargando = () => cargando;

export function onCambioParcelasTrazadas(cb) {
    oyentes.add(cb);
    cb(parcelas, cargando);
    return () => oyentes.delete(cb);
}

/** Trae la lista real del backend — se llama al entrar a Mis Parcelas
 * (MiParcelasPage.jsx) y de nuevo tras guardar/borrar, para no llevar
 * cache propia desincronizada del servidor.
 *
 * `silencioso`: no enciende el `cargando` global mientras trae la lista.
 * MiParcelasPage.jsx voltea TODA su lista (tarjetas, y con ellas cualquier
 * `MecateDetalleModal` abierto dentro de una tarjeta) a un esqueleto
 * mientras `cargando` es cierto — perfecto para la carga de verdad al
 * entrar, pero un desastre para un guardado suelto DESDE DENTRO del
 * detalle de una parcela que ya se está mirando: cada edición (mover el
 * equipo, cambiar un método de riego, lo que sea) volvía a poner
 * `cargando`, la lista entera se sustituía por el esqueleto, el modal
 * (hijo de una tarjeta que acababa de desmontarse) se cerraba de golpe, y
 * al terminar la carga todo volvía a aparecer — el modal incluido, como si
 * se hubiera vuelto a abrir solo. Reportado tal cual: "por cada cosa que
 * guardo... a cada rato se cierra o se abre y cierra". Silencioso trae el
 * dato igual de fresco (`parcelas`/`avisar()` corren igual al final) pero
 * sin pasar por ese apagón intermedio.
 */
export async function recargarParcelasTrazadas(silencioso = false) {
    if (!silencioso) {
        enVuelo += 1;
        cargando = true;
        avisar();
    }
    try {
        // Piso de medio segundo SOLO en la llamada real (no en la
        // silenciosa, que no enciende ningún indicador que valga la pena
        // alargar): en local el backend responde casi al instante, así que
        // sin esto `cargando` se prendía y apagaba tan rápido que no daba
        // tiempo de VER ningún aviso (spinner, barra de progreso) —
        // reportado tal cual: "no sé si realmente se actualizó, está un
        // poco al aire". Mismo remedio que ya se usó en
        // NotificacionesPage.jsx — ver utils/tiempoMinimo.js.
        const peticion = apiFetch('/api/gis/parcelas');
        const { parcelas: lista } = await (silencioso ? peticion : conTiempoMinimo(peticion));
        parcelas = lista.map(normalizar);
    } catch {
        // Sin sesión (invitado) o sin red: se deja la lista vacía — la
        // pantalla ya tiene su propio aviso de "necesitas una cuenta" para
        // el caso de invitado (ver MiParcelasPage.jsx). En silencioso NO se
        // vacía: es una revalidación de fondo, y un hipo de red no debe
        // borrarle a alguien la parcela que tiene abierta delante.
        if (!silencioso) parcelas = [];
    }
    // Solo se apaga cuando ya no queda NINGUNA llamada real en vuelo — si
    // no, la que termina primero le pisa el `cargando` a la que sigue en
    // curso (ver `enVuelo` arriba).
    if (!silencioso) {
        enVuelo = Math.max(0, enVuelo - 1);
        if (enVuelo === 0) cargando = false;
    }
    avisar();
}

/**
 * Página de parcelas, pedida y buscada EN EL SERVIDOR — aparte de
 * `obtenerParcelasTrazadas`/`recargarParcelasTrazadas` (que traen la lista
 * COMPLETA y alimentan la caché compartida que usan Mi Resumen y demás
 * pantallas para sus totales, esas sí necesitan verla entera).
 *
 * Antes MiParcelasPage.jsx pedía la lista completa una sola vez y su
 * buscador filtraba en el navegador sobre lo ya descargado — funcionaba,
 * pero cada parcela trae su trazado, celdas y propuesta completa (precios,
 * materiales…), así que "descargar las 6 del tope del piloto para enseñar
 * 3" era peso de sobra. Aquí se pide solo la página visible, y `q` filtra
 * en la base de datos, no después de traer todo. Ver `?q=` en
 * app/gis/routes.py::listar_parcelas.
 *
 * Devuelve `{ parcelas, meta }` — `meta` es la misma forma que ya usa
 * `Paginador`/`paginarLocal.js` en el resto de la app (`total`, `pagina`,
 * `por_pagina`, `paginas`).
 */
/**
 * DELTA: refresca solo las parcelas `ids` (numéricos, los de la API) en la
 * lista, en vez de volver a pedirla entera. Tras guardar, cambiar o restaurar
 * UNA parcela se traía la lista completa —cada parcela con su trazado de riego
 * y su propuesta, ~11 KB por parcela— para cambiar una fila. `quitar` las saca
 * sin preguntar (se acaban de borrar). Si el delta falla, la lista completa:
 * nunca queda una lista a medio actualizar.
 */
export async function refrescarParcelas(ids, { quitar = false } = {}) {
    const claves = new Set(ids.map((id) => `PRC-${id}`));
    if (!claves.size) return;
    if (quitar) {
        parcelas = parcelas.filter((p) => !claves.has(p.id));
        avisar();
        return;
    }
    try {
        const { parcelas: frescas } = await apiFetch(`/api/gis/parcelas?ids=${ids.join(',')}`);
        const porId = new Map(frescas.map(normalizar).map((p) => [p.id, p]));
        const nuevas = [...porId.values()].filter((p) => !parcelas.some((q) => q.id === p.id));
        // Las que ya no vuelven (otra pestaña las borró): fuera.
        parcelas = [...nuevas, ...parcelas
            .filter((p) => !claves.has(p.id) || porId.has(p.id))
            .map((p) => porId.get(p.id) ?? p)];
        // Mismo orden que la lista del backend (la más reciente primero).
        parcelas.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
        avisar();
    } catch {
        await recargarParcelasTrazadas(true);
    }
}

export async function listarParcelasPaginado({ pagina = 1, porPagina = 3, q = '' } = {}) {
    const params = new URLSearchParams({ pagina: String(pagina), por_pagina: String(porPagina) });
    if (q) params.set('q', q);
    const { parcelas: lista, meta } = await apiFetch(`/api/gis/parcelas?${params}`);
    return { parcelas: lista.map(normalizar), meta };
}

/** Guarda una parcela nueva (POST) y refresca la lista. */
export async function guardarParcelaTrazada(datos) {
    const { parcela } = await apiFetch('/api/gis/parcelas', {
        method: 'POST',
        body: JSON.stringify(datos),
    });
    await refrescarParcelas([parcela.id]);
    return parcela;
}

/** Actualiza una parcela existente (reparto de cultivo, método de riego,
 * estado, nombre) y refresca la lista.
 *
 * Recarga SILENCIOSA a propósito: esta es la función que llama
 * MecateDetalleModal.jsx en cada guardado de campo suelto (mover el
 * equipo, la tubería, el estado…) mientras el detalle sigue abierto — ver
 * el porqué largo junto a `recargarParcelasTrazadas`. */
export async function actualizarParcelaTrazada(id, datos) {
    const respuesta = await apiFetch(`/api/gis/parcelas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(datos),
    });
    await refrescarParcelas([id]);
    // La parcela con lo que el backend tenga que CONTAR encima. Devolver
    // solo `parcela` perdía `trazo_cambio` y `mecates_perdidos`, que son
    // justo lo que hay que avisar al redimensionar: sin ellos, el
    // agricultor descubre mirando que le faltan mecates. Se conserva
    // `...parcela` en la raíz para no romper a quien ya la leía así.
    return { ...respuesta.parcela, ...respuesta };
}

// ── `conProyecto`: la parcela Y su cálculo, en una sola pasada ──────────
//
// Una parcela y su dimensionamiento son dos filas y dos pantallas, pero
// para quien las usa son una sola cosa. Borrar la parcela dejaba el
// proyecto VIVO y sin terreno que mirar: en la base del piloto había 3
// proyectos así, todavía en la lista de Proyectos y con sus documentos.
//
// Pedido: "una opción para eliminar tanto la parcela como el proyecto
// calculado de una vez en una sola pasada […] mejorar ese flujo que es
// bastante molesto estar cambiando y cambiando entre menús".
//
// El servidor lo hace en UNA transacción (no dos peticiones: un fallo de
// red entre ellas dejaría medio borrado) y devuelve CUÁNTOS cálculos se
// llevó, que es lo que el aviso necesita para no adivinar. Ver
// `_dar_de_baja_parcela` en backend/app/gis/routes.py.
//
// Por omisión `false`: quitar el terreno de la lista y conservar el
// cálculo sigue siendo posible, y es lo que había.

/** Elimina (soft delete, recuperable) una parcela y refresca la lista.
 *  Devuelve `{proyectos}` — cuántos cálculos se fueron con ella. */
export async function borrarParcelaTrazada(id, { conProyecto = false } = {}) {
    const r = await apiFetch(
        `/api/gis/parcelas/${id}${conProyecto ? '?con_proyecto=1' : ''}`,
        { method: 'DELETE' },
    );
    await refrescarParcelas([id], { quitar: true });
    return r ?? {};
}

/** Igual que `borrarParcelaTrazada`, pero VARIAS a la vez en una sola
 * petición — para la selección masiva de MiParcelasPage.jsx. El backend
 * corre la misma regla fila por fila (ver `_dar_de_baja_parcela` en
 * app/gis/routes.py) y devuelve qué salió bien y qué no, en vez de que el
 * cliente llame al endpoint por-id una vez por parcela marcada. */
export async function borrarParcelasTrazadas(ids, { conProyecto = false } = {}) {
    const resultado = await apiFetch('/api/gis/parcelas/eliminar-varios', {
        method: 'POST',
        // La MISMA opción que el endpoint por-id: seleccionar una y
        // seleccionar veinte tienen que hacer lo mismo. Reportado: "tanto
        // si selecciono uno como si selecciono varios".
        body: JSON.stringify({ ids, con_proyecto: conProyecto }),
    });
    await refrescarParcelas(ids, { quitar: true });
    return resultado;
}

/** Lista de parcelas eliminadas (misma consulta que la normal, invertida) —
 * para la vista "Parcelas eliminadas" de MiParcelasPage.jsx. No pasa por
 * `normalizar()`/el estado pub-sub de arriba: es una vista aparte, no la
 * lista principal de la app. */
export async function obtenerParcelasEliminadas() {
    const { parcelas: lista } = await apiFetch('/api/gis/parcelas?eliminados=1');
    return lista.map(normalizar);
}

/** Recupera una parcela. `conProyecto` trae también su cálculo: si el par
 *  se fue junto, vuelve junto — sin ir a Proyectos a rescatar la otra
 *  mitad. Devuelve `{parcela, proyectos}`. */
export async function restaurarParcelaTrazada(id, { conProyecto = false } = {}) {
    const r = await apiFetch(
        `/api/gis/parcelas/${id}/restaurar${conProyecto ? '?con_proyecto=1' : ''}`,
        { method: 'POST' },
    );
    await refrescarParcelas([id]);
    return r ?? {};
}

/** Igual que `restaurarParcelaTrazada`, pero VARIAS a la vez. */
export async function restaurarParcelasTrazadas(ids, { conProyecto = false } = {}) {
    const resultado = await apiFetch('/api/gis/parcelas/restaurar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids, con_proyecto: conProyecto }),
    });
    await refrescarParcelas(ids);
    return resultado;
}

/** Borra del todo. `conProyecto` purga también su cálculo — y eso es lo
 *  que evita el 409 "su proyecto todavía existe", que obligaba a un
 *  recorrido de cuatro pasos por dos pantallas. */
export async function eliminarParcelaTrazadaPermanente(id, { conProyecto = false } = {}) {
    return apiFetch(
        `/api/gis/parcelas/${id}/permanente${conProyecto ? '?con_proyecto=1' : ''}`,
        { method: 'DELETE' },
    ) ?? {};
}

/** Igual que `eliminarParcelaTrazadaPermanente`, pero VARIAS de una vez. */
export async function eliminarParcelasTrazadasPermanente(ids, { conProyecto = false } = {}) {
    return apiFetch('/api/gis/parcelas/eliminar-varios/permanente', {
        method: 'POST',
        body: JSON.stringify({ ids, con_proyecto: conProyecto }),
    });
}

// ── Petición de trazado desde otra pestaña ──────────────────────────────────
//
// "Nueva parcela" vive en Mis Parcelas pero el trazado ocurre en el Mapa, que
// es otra pestaña con su propio componente montado. En vez de pasar estado por
// el router (que obliga a que MapPage lea la ruta y a limpiarla después para
// que no se reactive al volver), se deja una BANDERA que MapPage consume una
// sola vez al entrar.
//
// Se consume, no se lee: si se quedara puesta, volver al Mapa por cualquier
// otro camino arrancaría el modo dibujo sin que nadie lo pidiera.
let dibujoPedido = false;
// Dónde arrancar la cámara. `null` = donde estuviera el mapa.
//
// Va junto a la bandera y no aparte porque es el MISMO viaje: quien pide
// dibujar puede saber dónde está el usuario, y esa es justo la información
// que evita empezar a buscar la parcela desde el estado entero.
let centroPedido = null;

// Quien esté escuchando (MapPage, si ya está montado) atiende el pedido AL
// MOMENTO. Sin esto, pedir "nueva parcela" estando YA en el mapa no hacía
// nada: `router.push('/map')` no cambia de página y `useIonViewWillEnter`
// —que es quien consume la bandera— nunca disparaba (reportado: "el + en el
// mapa principal no se activa").
const oyentesDibujo = new Set();
export const onPedidoDibujo = (cb) => { oyentesDibujo.add(cb); return () => oyentesDibujo.delete(cb); };

export const pedirModoDibujo = (centro = null) => {
    dibujoPedido = true;
    centroPedido = centro;
    oyentesDibujo.forEach((cb) => cb());
};

export function consumirModoDibujo() {
    const pedido = dibujoPedido;
    dibujoPedido = false;
    return pedido;
}

/** El centro que se pidió al entrar en modo dibujo, o `null`. Se consume
 *  igual que la bandera: si se quedara puesto, el siguiente trazado
 *  arrancaría donde estaba el usuario la vez anterior. */
export function consumirCentroDibujo() {
    const centro = centroPedido;
    centroPedido = null;
    return centro;
}

// ── Edición de una parcela ya trazada ───────────────────────────────────────
//
// Mismo mecanismo que el modo dibujo de arriba (bandera de un solo uso que
// MapPage consume al entrar), pero cargando la parcela entera: el trazo
// (`vertices`) ya existe, así que no hay nada que dibujar — MapPage la usa
// para abrir NuevaParcelaModal directo en el paso de reparto, sin pasar por
// "tocar el mapa para marcar el terreno" (eso sigue bloqueado a propósito:
// cambiar el trazo de una parcela ya guardada crea una parcela nueva, ver
// backend/app/gis/routes.py::actualizar_parcela).
let parcelaAEditar = null;
// En qué paso abrir el asistente al editar. `null` = el de siempre (2,
// "Qué siembras"). "Riego por cultivo" del detalle pide el 3 ("Cómo
// riegas"): ahí ya no se edita nada, se viene aquí. Ver `pasoDeEdicion`.
let pasoAlEditar = null;

export const pedirModoEdicion = (parcela, paso = null) => {
    parcelaAEditar = parcela;
    redibujarTrazo = false;
    pasoAlEditar = paso;
};

/** El paso pedido al editar, o `null`. Se lee JUNTO a
 *  `consumirModoEdicion`, igual que `eraRedimensionar`. */
export const pasoDeEdicion = () => pasoAlEditar;

/** Como `pedirModoEdicion`, pero volviendo a marcar las ESQUINAS.
 *
 *  La diferencia no es de pantalla sino de qué se puede cambiar: editar entra
 *  con el trazo puesto y cerrado, y solo deja repartir mecates; redimensionar
 *  entra en blanco para volver a marcar el terreno.
 *
 *  Y tiene consecuencias que la de editar no tiene: las claves de los mecates
 *  se calculan desde `vertices[0]` (utils/rejillaMecates.js), así que mover el
 *  trazo mueve el ancla y el reparto no se puede conservar por clave. El
 *  backend lo resuelve por geometría y devuelve cuántos mecates se perdieron
 *  — ver `actualizar_parcela` en backend/app/gis/routes.py. */
export const pedirModoRedimensionar = (parcela) => {
    parcelaAEditar = parcela;
    redibujarTrazo = true;
};

let redibujarTrazo = false;

/** ¿La edición pedida era un redimensionado? Se lee JUNTO a
 *  `consumirModoEdicion` — no lo consume por su cuenta para que las dos
 *  banderas no puedan quedar desparejadas. */
export const eraRedimensionar = () => redibujarTrazo;

export function consumirModoEdicion() {
    const parcela = parcelaAEditar;
    parcelaAEditar = null;
    // El paso se lee antes (`pasoDeEdicion`) y se limpia aquí, con la
    // parcela: una bandera que sobreviviera abriría en el paso 3 la
    // SIGUIENTE edición, pedida para otra cosa.
    pasoAlEditar = null;
    return parcela;
}

// ── "Mover el pozo y la bomba" ──────────────────────────────────────────────
//
// Mismo mecanismo de bandera de un solo uso que `pedirModoEdicion`, pero
// para entrar DIRECTO al paso 4 ("Marca tu pozo") en vez del paso de
// reparto — pedido desde el menú de tres puntos (MecateCard.jsx), no desde
// el chip suelto del mapa que pedía el aviso ("Mover el pozo y la bomba").
// `numeroZona` es la zona a mover si la parcela tiene más de una (con solo
// la Zona 1, siempre esa).
let parcelaAMoverPozo = null;
let zonaAMover = 1;

export const pedirModoPozo = (parcela, numeroZona = 1) => {
    parcelaAMoverPozo = parcela;
    zonaAMover = numeroZona;
};

export function consumirModoPozo() {
    const parcela = parcelaAMoverPozo;
    const numeroZona = zonaAMover;
    parcelaAMoverPozo = null;
    zonaAMover = 1;
    return parcela ? { parcela, numeroZona } : null;
}

// ── "Enséñame ESTA parcela en el mapa grande" ───────────────────────────────
//
// Mismo mecanismo de bandera de un solo uso que `pedirModoEdicion`, en el
// otro sentido: no para editarla, para MIRARLA.
//
// El mapa grande nunca había sabido nada de las parcelas guardadas: servía
// para trazar una nueva y ahí terminaba. Todo lo calculado —el reparto de
// mecates, la tubería, el pozo, la bomba, los paneles, los emisores— solo
// se veía en el recuadro de "Ver más información", que es pequeño y está
// acotado a la propia parcela.
//
// Pedido tal cual: "el cálculo y la parcela con todos los elementos según
// el usuario también debe verse en el mapa grande, o sea hay que traer data
// extra del mismo para que él vea su parcela en acción en el mapa".
//
// Se manda la parcela ENTERA y no su id: la lista ya la tiene normalizada
// (con `trazado`, `celdas`, `vertices` y `rejilla_meta`), así que el mapa
// no necesita otra petición para pintarla.
let parcelaAVerEnMapa = null;

export const pedirVerEnMapa = (parcela) => { parcelaAVerEnMapa = parcela; };

export function consumirVerEnMapa() {
    const parcela = parcelaAVerEnMapa;
    parcelaAVerEnMapa = null;
    return parcela;
}

// ── "Ábreme el detalle de ESTA parcela al llegar" ───────────────────────────
//
// Mismo mecanismo que `pedirModoEdicion`: una petición de un solo uso que la
// pantalla de destino consume al montarse. En módulo y no en la URL porque no
// es un sitio al que se pueda volver con el botón de atrás — es una acción,
// no una página.
//
// Lo pide Mi Resumen: la pestaña de Proyecto enseña el dimensionamiento pero
// no llevaba a él, así que había que ir a Mis Parcelas, encontrar la parcela
// entre las demás y abrirla a mano para ver lo que se estaba mirando.
let detalleAAbrir = null;

/** `parcelaId` es el numérico del backend, no el `PRC-` de la pantalla. */
export const pedirAbrirDetalle = (parcelaId) => {
    detalleAAbrir = Number(parcelaId) || null;
};

/**
 * El id pendiente de abrir, o `null`. Se BORRA al leerlo: un solo uso.
 *
 * Lo lee la PÁGINA, no cada tarjeta. Recibía el id y contestaba sí o no,
 * porque lo consultaba cada tarjeta al montarse; y ahí estaba el problema:
 * la lista se recarga nada más entrar, las tarjetas se vuelven a crear, y
 * con la petición ya gastada el detalle se cerraba solo. Resolviéndolo una
 * vez en la página, el dato sobrevive a esas recargas.
 */
export const consumirAbrirDetalle = () => {
    const id = detalleAAbrir;
    detalleAAbrir = null;
    return id;
};

// ── Llevar a un proyecto y SEÑALARLO ────────────────────────────────────────
//
// Espejo de `pedirAbrirDetalle`, en el otro sentido: de Mis Parcelas a Mi
// Resumen. Lo pide el aviso de "no se puede borrar del todo porque su proyecto
// todavía existe": decirle a alguien qué le estorba y no llevarle hasta ello
// es media ayuda, y el proyecto puede estar en cualquier página de una lista
// paginada.
//
// En módulo y no en la URL por lo mismo que el otro: no es un sitio al que se
// pueda volver con el botón de atrás, es una acción.
//
// ── Y por qué SEÑALAR y no solo navegar ─────────────────────────────────────
//
// Llegar a una pantalla con veinte renglones y que uno de ellos sea el que
// buscas no sirve de nada si no se sabe cuál. El resaltado dura unos segundos
// y se apaga solo: es una indicación, no un estado.
let proyectoASenalar = null;

/** Deja pedido que Mi Resumen abra la pestaña de proyectos y señale este. */
export const pedirSenalarProyecto = (proyectoId) => {
    proyectoASenalar = Number(proyectoId) || null;
};

/**
 * El proyecto pendiente de señalar, o `null`. Se BORRA al leerlo: un solo uso.
 *
 * Lo lee la PÁGINA al ENTRAR, no cada renglón. La lista se recarga nada más
 * entrar y los renglones se vuelven a crear; con la petición consultada desde
 * cada uno, la marca se perdería en esa recarga — que es exactamente el
 * defecto que ya se corrigió una vez en `consumirAbrirDetalle`.
 *
 * Al ENTRAR y no al MONTAR, y la distinción no es cosmética: Ionic mantiene
 * montadas las páginas de las otras pestañas, así que cada una se monta UNA
 * VEZ por sesión. Leer esto en el inicializador de un `useState` hace que
 * funcione la primera visita y ninguna más — es el bug que tuvo
 * `consumirAbrirDetalle`. Se lee en `useIonViewWillEnter` (MiParcelasPage) o
 * en un efecto sobre la visibilidad de la pestaña (MiResumenPage).
 */
export const consumirSenalarProyecto = () => {
    const id = proyectoASenalar;
    proyectoASenalar = null;
    return id;
};

// ── Abrir la pestaña sin uno en particular que señalar ──────────────────
//
// El aviso de una acción masiva bloqueada puede tener VARIOS proyectos de
// por medio, uno por fila fallida — no hay UNO al que `pedirSenalarProyecto`
// pueda apuntar (ver `utils/accionMasiva.js`). Pero sí hay una pestaña
// correcta a la que llegar: "Proyectos", no el "Resumen" con el que Mi
// Resumen abre siempre. Reportado con captura: el botón llevaba a Mi
// Resumen pero se quedaba en la pestaña de arranque, con la lista de
// proyectos —y lo que bloqueaba— fuera de la vista.
let abrirProyectosPendiente = false;

/** Deja pedido que Mi Resumen abra la pestaña de proyectos, sin señalar
 *  ninguno en particular. */
export const pedirAbrirProyectos = () => {
    abrirProyectosPendiente = true;
};

/** Si hay una apertura de pestaña pendiente. Se BORRA al leerla, mismo
 *  criterio de un solo uso que `consumirSenalarProyecto`. */
export const consumirAbrirProyectos = () => {
    const pedido = abrirProyectosPendiente;
    abrirProyectosPendiente = false;
    return pedido;
};
