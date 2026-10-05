// Catálogos de cultivo y método de riego — antes hardcodeados en el
// frontend (utils/cultivos.js, RIEGOS en NuevaParcelaModal.jsx), ahora
// vienen del backend (GET /api/parcelas/cultivos, /metodos-riego).
//
// Mismo patrón pub-sub que utils/doselEstilo.js — pero poblado por `fetch`
// en vez de a mano, así que hay un tercer estado además del valor: `cargando`
// (true hasta que la primera petición resuelve, éxito o no). Los chips que
// pintan estos catálogos (PintorMecates.jsx, el selector de riego en
// NuevaParcelaModal.jsx) lo usan para mostrar un skeleton mientras tanto.

import { apiFetch } from './apiCliente';

let cultivos = [];
let metodosRiego = [];
// Métodos que el cálculo sabe usar y hoy están apagados o en la papelera
// (`no_disponibles` de /metodos-riego): para decirlo, no para ofrecerlos.
let metodosNoDisponibles = [];
let cargando = true;
const oyentes = new Set();

const avisar = () => {
    const estado = { cultivos, metodosRiego, cargando };
    oyentes.forEach((cb) => cb(estado));
};

export function obtenerCatalogos() {
    return { cultivos, metodosRiego, metodosNoDisponibles, cargando };
}

export function onCambioCatalogos(cb) {
    oyentes.add(cb);
    cb(obtenerCatalogos());
    return () => oyentes.delete(cb);
}

let cargaIniciada = false;

/**
 * Pide los dos catálogos en paralelo. Se llama UNA vez al arrancar la app
 * (ver AuthContext.jsx) — llamadas de más no repiten la petición, solo
 * devuelven la misma promesa/estado en curso.
 *
 * Sin sesión (invitado trazando una parcela) igual funciona: los endpoints
 * no piden auth a propósito (ver backend/app/parcelas/routes.py).
 */
export async function cargarCatalogos() {
    if (cargaIniciada) return;
    cargaIniciada = true;
    try {
        const [rCultivos, rRiego] = await Promise.all([
            apiFetch('/api/parcelas/cultivos'),
            apiFetch('/api/parcelas/metodos-riego'),
        ]);
        // `kc` (no `kc_medio`) para no tocar los consumidores existentes
        // (utils/cultivos.js ya asumía un solo Kc, el de fase media — ver
        // el comentario grande de ese archivo sobre por qué).
        cultivos = (rCultivos.cultivos ?? []).map((c) => ({ ...c, kc: c.kc_medio }));
        metodosRiego = rRiego.metodos_riego ?? [];
        metodosNoDisponibles = rRiego.no_disponibles ?? [];
    } catch {
        // Sin red o el backend no respondió: se deja vacío en vez de
        // trabar la pantalla — el pintor mostrará "sin cultivos" en vez de
        // un skeleton eterno, y el selector de riego, sin opciones. Mejor
        // que dejar al usuario sin poder ni abrir el paso.
        cultivos = [];
        metodosRiego = [];
    }
    cargando = false;
    avisar();
}
