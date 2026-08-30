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
    const { metodosRiego } = obtenerCatalogos();
    const metodo = metodosRiego.find((m) => m.id === parcela.metodo_riego_id);
    return metodo?.clave ?? 'goteo';
}

/** Si la parcela tiene lo mínimo para poder dimensionarse (superficie y
 * alguna forma de ubicarla climáticamente). */
export function puedeDimensionar(parcela) {
    return (
        (parcela.area_m2 || 0) > 0
        && (parcela.municipio_id != null || Array.isArray(parcela.centroide))
    );
}

/** Simulación al vuelo — no persiste nada (ver docstring de la ruta en el
 * backend). Puede llamarse tantas veces como se quiera. */
export async function dimensionarParcela(parcela) {
    const params = new URLSearchParams({ tipo_riego: tipoRiegoDe(parcela) });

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
 * `dimensionarParcela`) como ProyectoDimensionamiento de esta parcela. */
export function guardarProyecto(parcelaId, resultado, nombreProyecto) {
    const body = { parcela_id: parcelaId, resultado };
    if (nombreProyecto) body.nombre_proyecto = nombreProyecto;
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
    const { ingenieria, seleccion, hidraulica, comparacion, supuestos } = resultado;
    const bomba = seleccion?.bomba;
    // Cuántos paneles pediría el OTRO juego de supuestos. La diferencia
    // entre ser prudente y ser optimista con la lluvia útil y la suciedad
    // vale un panel de cinco en el caso de Valladolid, y un número solo la
    // esconde. Se calcula con la potencia del mismo panel elegido, para que
    // los dos números sean comparables.
    const potenciaPanelKw = (seleccion?.panel?.potencia_w ?? 0) / 1000;
    const panelesAlternos = (comparacion && potenciaPanelKw > 0)
        ? Math.ceil(comparacion.potencia_fv_kwp / potenciaPanelKw)
        : null;
    return {
        deficitM3Dia: ingenieria?.demanda_max_m3_dia ?? 0,
        cdtM: hidraulica?.cdt_calculada_m ?? 0,
        potenciaFvKwp: ingenieria?.potencia_fv_kwp ?? 0,
        // null, NO cero: cuando el arreglo no cierra (una parcela que pide
        // más módulos que el tope) un 0 se lee como "no necesita paneles".
        // El porqué viene en `avisos`.
        numPaneles: seleccion?.num_paneles ?? null,
        // Qué faltó y por qué. Vacío cuando la propuesta está completa.
        avisos: seleccion?.avisos ?? [],
        // Con qué supuestos se calculó, y qué saldría con los otros.
        escenario: supuestos?.escenario ?? null,
        escenarioAlterno: comparacion?.escenario ?? null,
        potenciaAlternaKwp: comparacion?.potencia_fv_kwp ?? null,
        panelesAlternos,
        origenProfundidad: hidraulica?.origen_profundidad ?? null,
        bomba: bomba ? `${bomba.marca} ${bomba.modelo}` : 'Sin bomba disponible en catálogo',
        costoMxn: seleccion?.costo_total_mxn ?? 0,
        // Los tres componentes tal como los devuelve el catálogo, con sus
        // `enlaces` de compra dentro — para poder decirle al agricultor
        // DÓNDE conseguir cada pieza, no solo cuánto cuesta el conjunto.
        // Antes esta información llegaba del backend y se tiraba aquí.
        componentes: [
            bomba && { etiqueta: 'Bomba', recurso: 'bombas', producto: bomba },
            seleccion?.panel && {
                etiqueta: seleccion.num_paneles > 1
                    ? `Paneles (${seleccion.num_paneles})`
                    : 'Panel solar',
                recurso: 'paneles',
                producto: seleccion.panel,
                cantidad: seleccion.num_paneles,
            },
            seleccion?.controlador && {
                etiqueta: 'Controlador', recurso: 'controladores', producto: seleccion.controlador,
            },
        ].filter(Boolean),
        // TODO lo que cumple con el cálculo, no una recomendación única.
        // El sistema no debe señalar un equipo concreto como "el que hay
        // que comprar" —eso es recomendar comercialmente el producto de
        // un tercero—; lo que el cálculo respalda es "estos cumplen con lo
        // que necesita tu parcela". Ver
        // backend/app/calculos/selector.py::bombas_compatibles.
        opciones: seleccion?.opciones ?? { bombas: [], paneles: [], controladores: [] },
    };
}

/** Elimina (soft delete, recuperable) un proyecto guardado. */
export function eliminarProyecto(proyectoId) {
    return apiFetch(`/api/calculos/proyectos/${proyectoId}`, { method: 'DELETE' });
}

/** Lista de proyectos eliminados (misma consulta que la normal, invertida)
 * — para la vista "Eliminados" de MiResumenPage.jsx. */
export async function obtenerProyectosEliminados() {
    const { proyectos } = await apiFetch('/api/calculos/proyectos?eliminados=1');
    return proyectos;
}

export function restaurarProyecto(proyectoId) {
    return apiFetch(`/api/calculos/proyectos/${proyectoId}/restaurar`, { method: 'POST' });
}

export function restaurarProyectosVarios(ids) {
    return apiFetch('/api/calculos/proyectos/restaurar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

export function eliminarProyectoPermanente(proyectoId) {
    return apiFetch(`/api/calculos/proyectos/${proyectoId}/permanente`, { method: 'DELETE' });
}

/** Igual que `eliminarProyecto`, pero VARIOS de una vez — una sola
 * petición, no una por proyecto marcado (ver `utils/accionMasiva.js`). */
export function eliminarProyectosVarios(ids) {
    return apiFetch('/api/calculos/proyectos/eliminar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

export function eliminarProyectosPermanenteVarios(ids) {
    return apiFetch('/api/calculos/proyectos/eliminar-varios/permanente', {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

/** HSP y precipitación promedio del año simulado — mismos campos que antes
 * vivían sueltos en el mock de la parcela, aquí derivados del desglose
 * mensual real que ya trae el resultado. */
export function resumenClimaticoDe(resultado) {
    const desglose = resultado?.agronomia?.desglose_mensual ?? [];
    if (!desglose.length) return { hsp: null, precipitacionMm: null };
    const hsp = desglose.reduce((s, r) => s + (r.hsp ?? 0), 0) / desglose.length;
    const precipitacionMm = desglose.reduce((s, r) => s + (r.precipitacion_mm ?? 0), 0) / desglose.length;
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
