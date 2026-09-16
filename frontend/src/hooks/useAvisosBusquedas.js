import { useEffect, useState } from 'react';

import {
    busquedasTerminadas, busquedasVivas, filtroDe, olvidarBusqueda, onCambioBusquedas,
    pedirSeccionAdmin,
} from '../utils/busquedasEnCurso';

/**
 * Las búsquedas del bot, para la campana.
 *
 * ── Por qué en la campana y no solo en Catálogo ─────────────────────────
 *
 * Una búsqueda de categoría tarda minutos (el presupuesto del servidor son
 * 7) y el usuario no se queda mirando: cambia de sección. Hasta ahora eso
 * era perder el hilo — el progreso vivía en el componente y se iba con él,
 * y lo único que quedaba era un toast al final, que se desvanece en tres
 * segundos y solo se ve si estabas ahí.
 *
 * Pedido: "los toast manda a avisos, o sea el panel, no a la sección" y
 * "si me salgo de la sección debe mandarlo a notificación para que siga
 * mandando elementos y notificando su estado; luego al terminar debe dejar
 * redirigir a la correspondiente sección".
 *
 * Así que el trabajo del bot se cuenta donde se cuentan los demás trabajos
 * largos (documentos, descargas): en el panel de la campana, con su
 * progreso en vivo y, al terminar, el botón que lleva a donde quedó el
 * resultado.
 */
export function useAvisosBusquedas() {
    const [, setTabla] = useState(null);
    useEffect(() => onCambioBusquedas(setTabla), []);

    const vivas = busquedasVivas();
    const terminadas = busquedasTerminadas();

    return {
        vivas,
        terminadas,
        // Cuentan para el número de la campana SOLO las que están
        // trabajando y las que terminaron y nadie ha visto: una búsqueda
        // en curso es justo lo que el usuario quiere poder consultar sin
        // volver a la sección.
        pendientes: vivas.length + terminadas.length,
        descartar: olvidarBusqueda,
        /** Deja pedida la sección y devuelve la ruta a la que navegar. */
        irA: (busqueda) => {
            // Con el filtro de ESA búsqueda (categoría y desde cuándo), para
            // no aterrizar en la cola entera. Ver `filtroDe`.
            pedirSeccionAdmin(busqueda?.destino || 'candidatos', filtroDe(busqueda));
            olvidarBusqueda(busqueda.clave);
            return '/admin';
        },
    };
}
