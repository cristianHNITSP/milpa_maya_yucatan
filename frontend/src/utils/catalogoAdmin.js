// CRUD del catálogo (bombas/paneles/controladores) — panel de administración
// (AdminResumenPage.jsx). Ciclo de vida idéntico al de Usuario/Parcela/
// Proyecto en el backend (soft delete + restaurar + eliminado permanente,
// ver backend/app/catalogo/routes.py): mismo fetch con la URL cambiada por
// `recurso`, no hay lógica distinta por modelo — de ahí un solo helper
// parametrizado en vez de 18 funciones sueltas.
import { apiFetch } from './apiCliente';

// clave interna (usada en la URL /api/catalogo/<recurso>) -> nombre del
// campo que trae la respuesta del backend ({bombas:[...]}, {paneles:[...]},
// {controladores:[...]}).
const CAMPO_LISTA = {
    bombas: 'bombas',
    paneles: 'paneles',
    controladores: 'controladores',
};

export async function listarCatalogo(recurso, { eliminados = false } = {}) {
    const query = eliminados ? '?eliminados=1' : '';
    const data = await apiFetch(`/api/catalogo/${recurso}${query}`);
    return data[CAMPO_LISTA[recurso]];
}

export async function crearItemCatalogo(recurso, datos) {
    return apiFetch(`/api/catalogo/${recurso}`, {
        method: 'POST',
        body: JSON.stringify(datos),
    });
}

export async function actualizarItemCatalogo(recurso, id, datos) {
    return apiFetch(`/api/catalogo/${recurso}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(datos),
    });
}

export async function eliminarItemCatalogo(recurso, id) {
    return apiFetch(`/api/catalogo/${recurso}/${id}`, { method: 'DELETE' });
}

export async function restaurarItemCatalogo(recurso, id) {
    return apiFetch(`/api/catalogo/${recurso}/${id}/restaurar`, { method: 'POST' });
}

export async function eliminarItemCatalogoPermanente(recurso, id) {
    return apiFetch(`/api/catalogo/${recurso}/${id}/permanente`, { method: 'DELETE' });
}

// ── Enlaces de compra (varios por producto) ────────────────────────────────
//
// Rutas anidadas bajo el producto: un enlace no existe por su cuenta,
// siempre es "dónde comprar ESTE producto". Ver
// backend/app/catalogo/routes.py.

export async function listarEnlaces(recurso, productoId) {
    const { enlaces } = await apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces`);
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

export async function eliminarEnlace(recurso, productoId, enlaceId) {
    return apiFetch(`/api/catalogo/${recurso}/${productoId}/enlaces/${enlaceId}`, {
        method: 'DELETE',
    });
}
