// CRUD del catálogo (bombas/paneles/controladores) — panel de administración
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
//   ciclo  si tiene el ciclo de baja completo (soft delete, restaurar,
//          permanente). Cultivo y método de riego NO: se desactivan con
//          `activo`. Borrar un cultivo dejaría parcelas de gente real
//          apuntando a un id que ya no existe.
const RECURSOS = {
    bombas: { base: '/api/catalogo', campo: 'bombas', ciclo: true },
    paneles: { base: '/api/catalogo', campo: 'paneles', ciclo: true },
    controladores: { base: '/api/catalogo', campo: 'controladores', ciclo: true },
    cultivos: { base: '/api/parcelas', campo: 'cultivos', ciclo: false },
    'metodos-riego': { base: '/api/parcelas', campo: 'metodos_riego', ciclo: false },
};

/** ¿Este recurso tiene vista de eliminados? Lo consulta la UI para no
 *  ofrecer un botón que el backend va a rechazar. */
export const tieneCicloDeBaja = (recurso) => Boolean(RECURSOS[recurso]?.ciclo);

const rutaDe = (recurso) => RECURSOS[recurso]?.base ?? '/api/catalogo';

export async function listarCatalogo(recurso, { eliminados = false } = {}) {
    const query = eliminados ? '?eliminados=1' : '';
    const data = await apiFetch(`${rutaDe(recurso)}/${recurso}${query}`);
    return data[RECURSOS[recurso]?.campo];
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

export async function restaurarItemCatalogo(recurso, id) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}/restaurar`, { method: 'POST' });
}

export async function eliminarItemCatalogoPermanente(recurso, id) {
    return apiFetch(`${rutaDe(recurso)}/${recurso}/${id}/permanente`, { method: 'DELETE' });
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
