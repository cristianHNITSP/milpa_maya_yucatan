// CRUD del catálogo (bombas/paneles/controladores/tuberías) — panel de administración
// (AdminResumenPage.jsx). Ciclo de vida idéntico al de Usuario/Parcela/
// Proyecto en el backend (soft delete + restaurar + eliminado permanente,
// ver backend/app/catalogo/routes.py): mismo fetch con la URL cambiada por
// `recurso`, no hay lógica distinta por modelo — de ahí un solo helper
// parametrizado en vez de 18 funciones sueltas.
import { apiFetch } from './apiCliente';

// clave interna -> cómo hablar con el backend de ese recurso.
//
//   base   ruta del blueprint. Los EQUIPOS viven en /api/catalogo; los
//          catálogos agronómicos (cultivo y método de riego) en
//          /api/parcelas, porque son de ese dominio y ya se servían de
//          ahí para el trazado de la parcela.
//   campo  nombre del arreglo dentro de la respuesta.
//   ciclo  si tiene el ciclo de baja completo (papelera, restaurar,
//          permanente). Ahora lo tienen los cinco.
//   versiones si el recurso archiva cada edición en catalogo.version_producto
//          y se puede volver a una anterior. Solo el EQUIPO: la tabla tiene un
//          CheckConstraint que solo admite bomba/panel_solar/controlador/tuberia
//          (catalogo/models.py::VersionProducto). Los agronómicos dejan rastro
//          en Auditoría, que es otra cosa: un registro de quién cambió qué, no
//          un estado al que se pueda volver.
//   activo si además se puede DESACTIVAR sin eliminar. Solo los
//          agronómicos: un cultivo retirado sigue a la vista de quien
//          administra, y las parcelas que ya lo usan lo conservan.
//          Implica pedir `?todos=1` en administración, porque sin ese
//          parámetro el backend devuelve solo los activos (lo mismo que
//          consume el pintor de mecates).
//
// El borrado definitivo de un cultivo o un método NO es libre: las llaves
// foráneas de parcelas.parcela son NO ACTION, así que el backend cuenta las
// referencias y responde 409 si algo lo usa (parcelas/routes.py::_permanente).
// La UI enseña ese mensaje tal cual — "3 parcelas lo usan" dice qué hacer;
// "no se pudo eliminar" no.
const RECURSOS = {
    bombas: { base: '/api/catalogo', campo: 'bombas', ciclo: true, activo: false, versiones: true },
    paneles: { base: '/api/catalogo', campo: 'paneles', ciclo: true, activo: false, versiones: true },
    controladores: { base: '/api/catalogo', campo: 'controladores', ciclo: true, activo: false, versiones: true },
    // La tubería entró al catálogo después que las demás, cuando se vio que
    // el motor calculaba fricción sobre una conducción que no se podía
    // comprar: sin marca, sin precio y sin proveedor. Mismo ciclo completo.
    tuberias: { base: '/api/catalogo', campo: 'tuberias', ciclo: true, activo: false, versiones: true },
    cultivos: { base: '/api/parcelas', campo: 'cultivos', ciclo: true, activo: true, versiones: false },
    'metodos-riego': { base: '/api/parcelas', campo: 'metodos_riego', ciclo: true, activo: true, versiones: false },
    // Los parámetros de ingeniería SÍ tienen alta y baja (ver
    // backend/app/calculos/routes.py::crear_parametro/eliminar_parametro),
    // pero sin papelera: no hay `deleted_at` en la tabla. `ciclo: false` es
    // literal — no hay vista de "Eliminados" a la que ir, porque el borrado
    // ya es el final. Ni `activo` (no se retira sin eliminar) ni `versiones`
    // (no hay enlaces de compra que archivar).
    parametros: { base: '/api/calculos', campo: 'parametros', ciclo: false, activo: false, versiones: false },
};

/** ¿Este recurso tiene vista de eliminados? Lo consulta la UI para no
 *  ofrecer un botón que el backend va a rechazar. */
export const tieneCicloDeBaja = (recurso) => Boolean(RECURSOS[recurso]?.ciclo);

/** ¿Se pueden crear filas nuevas desde la pantalla? Los cinco recursos ya
 *  pueden — parámetros incluido, para escenarios/claves que la migración
 *  todavía no sembró. */
export const sePuedeCrear = () => true;

/** ¿Se puede retirar sin eliminar? Solo los catálogos agronómicos. */
export const sePuedeDesactivar = (recurso) => Boolean(RECURSOS[recurso]?.activo);

/** ¿Guarda versiones a las que se pueda volver? Solo el equipo. Se consulta
 *  para no enseñar un botón "Historial" que responde 404. */
export const tieneHistorialDeVersiones = (recurso) => Boolean(RECURSOS[recurso]?.versiones);

const rutaDe = (recurso) => RECURSOS[recurso]?.base ?? '/api/catalogo';

export async function listarCatalogo(
    recurso, { eliminados = false, pagina = null, todos = false, material = '' } = {},
) {
    const params = new URLSearchParams();
    if (eliminados) params.set('eliminados', '1');
    // `pagina` se manda SOLO si se pide: sin él el backend devuelve la lista
    // entera, que es lo que necesitan el pintor de mecates (todos los
    // cultivos) y el motor de selección (todo el catálogo de equipos).
    if (pagina != null) params.set('pagina', String(pagina));
    // Los catálogos agronómicos esconden los retirados por defecto; la
    // pantalla de administración los pide para poder reactivarlos.
    if (todos) params.set('todos', '1');
    // Los parámetros se listan PLANOS para editarlos: una fila por
    // parámetro y escenario, cada una con su id. El agrupado que devuelve
    // por omisión ese endpoint es para leer, y no tiene id por fila.
    if (recurso === 'parametros') params.set('plano', '1');
    // Solo lo usa 'tuberias' (ver RECURSOS_CATALOGO.tuberias.filtroMaterial
    // en pages/data/catalogoCampos.data.js) — server-side, no recortado en
    // memoria, mismo criterio que el filtro de tipo de Candidatos.
    if (material) params.set('material', material);
    const q = params.toString();
    const data = await apiFetch(`${rutaDe(recurso)}/${recurso}${q ? `?${q}` : ''}`);
    return { items: data[RECURSOS[recurso]?.campo] ?? [], meta: data.meta ?? null };
}

export async function crearItemCatalogo(recurso, datos) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}`, {
        method: 'POST',
        body: JSON.stringify(datos),
    });
}

export async function actualizarItemCatalogo(recurso, id, datos) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(datos),
    });
}

export async function eliminarItemCatalogo(recurso, id) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}`, { method: 'DELETE' });
}

// Baja de VARIOS de una vez — una sola petición, no una por fila. El
// backend corre la misma regla de `eliminarItemCatalogo` fila por fila (ver
// `_dar_de_baja_producto`/`_a_papelera` en el backend) y devuelve qué salió
// bien y qué no: un id que no existe o una referencia que lo bloquea no
// tumba a los demás. Ver `utils/accionMasiva.js::avisarResultadoMasivo`.
export async function eliminarVariosCatalogo(recurso, ids) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/eliminar-varios`, {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

export async function restaurarItemCatalogo(recurso, id) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}/restaurar`, { method: 'POST' });
}

export async function restaurarVariosCatalogo(recurso, ids) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/restaurar-varios`, {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

export async function eliminarItemCatalogoPermanente(recurso, id) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}/permanente`, { method: 'DELETE' });
}

export async function eliminarVariosCatalogoPermanente(recurso, ids) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/eliminar-varios/permanente`, {
        method: 'POST',
        body: JSON.stringify({ ids }),
    });
}

// ── Enlaces de compra (varios por producto) ────────────────────────────────
//
// Rutas anidadas bajo el producto: un enlace no existe por su cuenta,
// siempre es "dónde comprar ESTE producto". Ver
// backend/app/catalogo/routes.py.

export async function listarEnlaces(recurso, productoId, { eliminados = false } = {}) {
    const q = eliminados ? '?eliminados=1' : '';
    const { enlaces } = await apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces${q}`);
    return enlaces;
}

export async function crearEnlace(recurso, productoId, datos) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces`, {
        method: 'POST',
        body: JSON.stringify(datos),
    });
}

export async function actualizarEnlace(recurso, productoId, enlaceId, datos) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/${enlaceId}`, {
        method: 'PATCH',
        body: JSON.stringify(datos),
    });
}

// Baja REVERSIBLE. Antes esto borraba la fila de la base en el acto y así se
// perdió un enlace real, con su descuento, sin que hubiera dónde ir a
// buscarlo. Ahora pasa por "Eliminados", como el resto del sistema.
export async function eliminarEnlace(recurso, productoId, enlaceId) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/${enlaceId}`, {
        method: 'DELETE',
    });
}

export async function restaurarEnlace(recurso, productoId, enlaceId) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/${enlaceId}/restaurar`, {
        method: 'POST',
    });
}

// Irreversible, y el backend exige que ya esté dado de baja: no se puede
// llegar aquí sin pasar por el paso de arriba.
export async function eliminarEnlacePermanente(recurso, productoId, enlaceId) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/${enlaceId}/permanente`, {
        method: 'DELETE',
    });
}

/** Precios y descuentos que ha tenido el producto, incluidos los de enlaces
 *  ya borrados. */
export async function historialEnlaces(recurso, productoId) {
    const { historial } = await apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/historial`);
    return historial;
}

/** Versiones archivadas de un producto, más reciente primero.
 *  La maquinaria existía desde hace tiempo pero ningún CRUD la llamaba: se
 *  editaba una bomba y no quedaba nada a lo que volver. */
export async function listarVersiones(recurso, productoId) {
    const { versiones } = await apiFetch(`/api/catalogo/${recurso}/${productoId}/versiones`);
    return versiones;
}

/** Devuelve el producto al estado de esa versión. Archiva antes el estado
 *  actual, así que restaurar por error tampoco es definitivo. */
export async function restaurarVersion(recurso, productoId, version) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/versiones/${version}/restaurar`, {
        method: 'POST',
    });
}

// ── Candidatos (descubrir_productos_candidatos, app/tasks.py) ──────────────
//
// Lo que la búsqueda en la web abierta encontró — NUNCA llega al catálogo
// real por su cuenta, queda 'pendiente' hasta que un técnico o admin lo
// revise aquí. Ver backend/app/catalogo/models.py::ProductoCandidato y
// backend/app/catalogo/routes.py (sección "Candidatos").

/** `estado` por defecto 'pendiente' — es lo único que de verdad hace falta
 *  revisar; 'aprobado'/'descartado' quedan disponibles para auditar qué se
 *  decidió antes. */
export async function listarCandidatos({
    estado = 'pendiente', tipoProducto = null, enPeninsula = false, completo = false,
    masDeUnaTienda = false, desde = null, pagina = 1, porPagina = null,
} = {}) {
    const params = new URLSearchParams({ estado, pagina });
    // `porPagina`: cuántas filas traer. Para el TOTAL de la insignia basta
    // con `meta`, así que se pide UNA fila en vez de las diez completas.
    if (porPagina) params.set('por_pagina', String(porPagina));
    if (tipoProducto) params.set('tipo_producto', tipoProducto);
    // Solo los encontrados a partir de un momento (ISO 8601): "los de ESTA
    // búsqueda", ver `pedirSeccionAdmin` en utils/busquedasEnCurso.js.
    if (desde) params.set('desde', desde);
    if (enPeninsula) params.set('en_peninsula', '1');
    // Filtrado en el SERVIDOR, no recortando en memoria lo que ya se
    // había cargado — con paginado de 10 en 10, filtrar del lado del
    // cliente solo ve los diez de la página actual. Reportado tal cual:
    // "el filtrado es a nivel frontend y no backend [...] páginas de 10
    // en 10 los resultados filtrados".
    if (completo) params.set('completo', '1');
    if (masDeUnaTienda) params.set('mas_de_una_tienda', '1');
    const { candidatos, meta } = await apiFetch(`/api/catalogo/candidatos?${params}`);
    return { candidatos, meta };
}

/**
 * Completa un candidato PENDIENTE a mano —un enlace que el técnico
 * encontró y el bot no, o corregir marca/modelo/precio— sin aprobarlo ni
 * descartarlo. `cambios` es lo que de verdad cambió, no el candidato
 * entero (PATCH real). Reportado: "los candidatos no pueden modificarse
 * ahí mismo [...] se guarda y ya luego se pasa para aprobarlos".
 */
export async function editarCandidato(id, cambios) {
    return apiFetch(`/api/catalogo/candidatos/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(cambios),
    });
}

export async function descartarCandidato(id, nota = '') {
    return apiFetch(`/api/catalogo/candidatos/${id}/descartar`, {
        method: 'POST',
        body: JSON.stringify({ nota }),
    });
}

/** Descarte de VARIOS candidatos de una sola vez — misma mecánica que
 *  `eliminarVariosCatalogo`: una petición, el backend corre la baja fila
 *  por fila y dice cuáles sí y cuáles no. Ver `utils/accionMasiva.js`. */
export async function descartarVariosCandidatos(ids, nota = '') {
    return apiFetch('/api/catalogo/candidatos/descartar-varios', {
        method: 'POST',
        body: JSON.stringify({ ids, nota }),
    });
}

/**
 * "Buscar más tiendas" A DEMANDA para ESTE candidato puntual — no esperar
 * a que el barrido mensual lo vuelva a encontrar por casualidad.
 * Reportado tal cual: "no insiste en buscar más links de un mismo
 * producto". Es una búsqueda real (segundos, no instantánea) — devuelve
 * cuántas fuentes nuevas encontró.
 */
export async function buscarMasTiendasCandidato(id) {
    return apiFetch(`/api/catalogo/candidatos/${id}/buscar-mas-tiendas`, { method: 'POST' });
}

/**
 * Mismo botón, para un producto YA aprobado del catálogo real — busca
 * más tiendas en la web abierta (no solo la lista fija de `tiendas.py`) y
 * los hallazgos entran como candidatos nuevos para revisión, ligados a
 * este producto. `recurso` en plural ('bombas'/'paneles'/'controladores'/
 * 'tuberias'), mismo que el resto de esta API.
 */
export async function buscarMasTiendasProducto(recurso, id) {
    return apiFetch(`/api/catalogo/${recurso}/${id}/buscar-mas-tiendas`, { method: 'POST' });
}

/**
 * Descubre candidatos NUEVOS de UNA sola categoría — el botón "Buscar" de
 * cada categoría en la pestaña Catálogo. `tipoProducto` es el singular del
 * backend ('bomba'/'panel_solar'/'controlador'/'tuberia', ver
 * RECURSOS_CATALOGO[recurso].tipoProducto en pages/data/catalogoCampos.data.js),
 * no el `recurso` plural de la URL — esta ruta vive bajo /candidatos, no
 * bajo el recurso, porque lo que encuentra son CANDIDATOS, no productos
 * del catálogo real. Reportado tal cual: "en cada categoría anexa un
 * botón que diga solo buscar para esa categoría... esto sí lo anexa a
 * candidatos".
 */
export async function buscarCandidatosDeCategoria(tipoProducto) {
    return apiFetch(`/api/catalogo/candidatos/buscar-categoria/${tipoProducto}`, { method: 'POST' });
}

/**
 * Hallazgos de "Buscar más tiendas" de ESTE producto, pendientes de
 * revisión — para EnlacesProducto.jsx. Reportado: "no quiero que se vaya
 * a candidato, candidato es otra cosa" — antes la única forma de
 * revisarlos era ir a la pestaña Candidatos y encontrarlos entre los
 * productos NUEVOS de verdad, que es un flujo sin relación con este.
 */
export async function candidatosPendientesDeProducto(recurso, id) {
    const { candidatos } = await apiFetch(`/api/catalogo/${recurso}/${id}/candidatos-pendientes`);
    return candidatos;
}

/**
 * Historial de eventos de un candidato, paginado de 10 en 10 por
 * defecto — cuándo se marcó vivo/muerto, se agregó una fuente, se
 * detectó un descuento, se editó a mano, etc. Reportado tal cual:
 * "estaría cool tenerlos y organizarlo, nuevamente paginado de 10 en 10
 * para estas actualizaciones con fecha".
 */
export async function historialCandidato(id, pagina = 1) {
    return apiFetch(`/api/catalogo/candidatos/${id}/historial?pagina=${pagina}`);
}

// ── Enlaces de un candidato (fuentes_adicionales) ───────────────────────────
//
// Mismo ciclo reversible que las tiendas del catálogo real (ver
// `eliminarEnlace`/`restaurarEnlace`/`eliminarEnlacePermanente` más arriba),
// pero sobre la lista JSONB del candidato — no hay una tabla EnlaceProducto
// mientras el candidato no se aprueba. El enlace de ORIGEN (el que trajo la
// búsqueda automática, en `candidato.url`) no pasa por aquí: es la identidad
// del candidato, no una fuente de la lista.

export async function eliminarFuenteCandidato(candidatoId, fuenteId) {
    return apiFetch(`/api/catalogo/candidatos/${candidatoId}/enlaces/${fuenteId}/eliminar`, {
        method: 'POST',
    });
}

export async function restaurarFuenteCandidato(candidatoId, fuenteId) {
    return apiFetch(`/api/catalogo/candidatos/${candidatoId}/enlaces/${fuenteId}/restaurar`, {
        method: 'POST',
    });
}

export async function eliminarFuenteCandidatoPermanente(candidatoId, fuenteId) {
    return apiFetch(`/api/catalogo/candidatos/${candidatoId}/enlaces/${fuenteId}/permanente`, {
        method: 'DELETE',
    });
}

/**
 * `modo: 'nuevo'` — `datos` son los campos de alta (mismos que
 * `crearItemCatalogo`, prellenados desde el candidato en la pantalla).
 * `modo: 'actualizar_ficha'` — `campos` son SOLO los que el técnico decidió
 * aplicar sobre `productoId` (o `candidato.producto_relacionado_id` si no
 * se manda) — nunca "todo lo detectado" a ciegas.
 */
export async function aprobarCandidato(id, { modo, datos, campos, productoId, nota } = {}) {
    return apiFetch(`/api/catalogo/candidatos/${id}/aprobar`, {
        method: 'POST',
        body: JSON.stringify({
            modo, datos, campos,
            producto_id: productoId,
            nota,
        }),
    });
}

/**
 * La tabla comparativa: varios candidatos del MISMO producto, revisados
 * JUNTOS. Tres decisiones separadas en una sola llamada — ver el docstring
 * grande de `comparar_y_aprobar_candidatos` en catalogo/routes.py para el
 * porqué completo:
 *
 *   `campos`    — valores finales a aplicar al producto (ya elegidos
 *                 columna por columna en la tabla, no "todo lo del
 *                 candidato X").
 *   `aprobar`   — ids de candidato que se agregan como tienda real.
 *   `descartar` — ids de candidato revisados que NO se agregan como
 *                 tienda (pero salen de "Por revisar" igual).
 */
export async function compararYAprobarCandidatos(tipoProducto, productoId, { campos, aprobar, descartar } = {}) {
    return apiFetch('/api/catalogo/candidatos/comparar-y-aprobar', {
        method: 'POST',
        body: JSON.stringify({
            tipo_producto: tipoProducto,
            producto_id: productoId,
            campos,
            aprobar,
            descartar,
        }),
    });
}
