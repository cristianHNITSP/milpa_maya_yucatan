import { useMemo, useState } from 'react';

// Diez, el mismo número que el servidor
// (backend/app/common/paginacion.py::POR_PAGINA). Está repetido a propósito
// y no importado: son dos procesos distintos y no comparten módulo. Si
// cambia allá, cambia aquí.
export const POR_PAGINA = 10;

/**
 * Pagina una lista QUE YA ESTÁ EN MEMORIA, con la misma forma de `meta` que
 * devuelve el backend, para que `<Paginador>` sea el mismo componente.
 *
 * ── Por qué en el cliente y no en el servidor ───────────────────────────
 *
 * Parcelas y proyectos no los pide solo su lista: el MAPA los necesita
 * enteros para dibujarlos, y el resumen calcula sus indicadores sobre el
 * total (superficie, potencia, cuántos por estado). Paginar esa descarga
 * dejaría el mapa con diez parcelas y los KPI contando diez de cuarenta,
 * sin que nada lo dijera.
 *
 * Así que se descarga todo una vez —que ya se hacía— y lo que se trocea es
 * la VISTA. Para listas de este tamaño la diferencia es nula, y el usuario
 * ve exactamente el mismo comportamiento: de diez en diez.
 *
 * Las listas cuyo único consumidor ES su pantalla (catálogo, usuarios,
 * auditoría, historial) sí se paginan en el servidor.
 */
// El nombre empieza por `use` porque ES un hook: el linter lo exige
// (react-hooks/rules-of-hooks) y el resto del proyecto ya sigue esa mezcla
// —`usePrimerosPasos`, `useBreakpoint`—: prefijo en inglés porque es una
// convención de React, y el resto del nombre en español como todo lo demás.
export function usePaginaLocal(lista, porPagina = POR_PAGINA) {
    const [pagina, setPagina] = useState(1);
    const total = lista?.length ?? 0;

    return useMemo(() => {
        const paginas = Math.max(1, Math.ceil(total / porPagina));
        // Una página que se quedó fuera de rango —porque se borraron
        // elementos— cae a la última con contenido en vez de enseñar una
        // lista vacía sin explicación.
        const actual = Math.min(pagina, paginas);
        const desde = (actual - 1) * porPagina;
        return {
            items: (lista ?? []).slice(desde, desde + porPagina),
            meta: { total, pagina: actual, paginas, por_pagina: porPagina, paginado: true },
            irAPagina: setPagina,
        };
    }, [lista, total, pagina, porPagina]);
}
