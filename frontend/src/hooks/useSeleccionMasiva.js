import { useCallback, useState } from 'react';

/**
 * Selección múltiple para una lista con casillas — la pieza que comparten
 * todas las pantallas de CRUD con papelera (usuarios, catálogo, parcelas):
 * marcar varias filas, ver cuántas van marcadas y vaciar la marca al
 * confirmar o al cambiar de lista.
 *
 * `resetKey` es lo que identifica "esta lista": la página, la pestaña, el
 * filtro de activos/eliminados… Cuando cambia, la selección se vacía sola.
 * Sin esto, paginar o cambiar de recurso deja marcado un id que ya no está a
 * la vista — se seguiría "eliminando" algo que la persona ni ve en pantalla.
 */
export default function useSeleccionMasiva(resetKey) {
    const [seleccion, setSeleccion] = useState(() => new Set());
    // Vaciar al cambiar de lista se decide EN EL RENDER, no en un efecto: es
    // el mismo patrón que React recomienda para "reiniciar un estado cuando
    // cambia una prop" (react.dev/learn/you-might-not-need-an-effect). Un
    // efecto que llama a setState sin condición dispara un render en cascada
    // — aquí basta comparar contra la última llave vista.
    const [llavePrevia, setLlavePrevia] = useState(resetKey);
    if (llavePrevia !== resetKey) {
        setLlavePrevia(resetKey);
        setSeleccion(new Set());
    }

    const alternar = useCallback((id) => setSeleccion((prev) => {
        const siguiente = new Set(prev);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
    }), []);

    // Marca todos los `ids` de golpe, o los desmarca si ya estaban todos
    // marcados — el mismo comportamiento de "seleccionar todo" de cualquier
    // lista con casillas.
    const alternarTodos = useCallback((ids) => setSeleccion((prev) => {
        const todosMarcados = ids.length > 0 && ids.every((id) => prev.has(id));
        return todosMarcados ? new Set() : new Set(ids);
    }), []);

    const limpiar = useCallback(() => setSeleccion(new Set()), []);

    return {
        seleccion,
        cantidad: seleccion.size,
        estaMarcado: (id) => seleccion.has(id),
        alternar,
        alternarTodos,
        limpiar,
    };
}
