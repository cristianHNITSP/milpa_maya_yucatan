import { createElement } from 'react';
import { sileo } from 'sileo';
import { mostrarAvisoSileo } from './mapaAbierto';

let idEspera = 0;

/**
 * Aviso de ESPERA ligado a quien lo usa (components/ui/AvisosTrabajo.jsx
 * pinta Sileo con la piel del sistema de diseño).
 *
 * `empezar()` arranca la cuenta: si en `esperaMs` no se llamó a `terminar()`,
 * aparece "cargando". `terminar()` y `cerrar()` lo quitan. Sin avisos de
 * éxito ni de error: el resultado ya se ve en pantalla, y una petición
 * REEMPLAZADA por otra más nueva no es un fallo. La primera versión
 * encadenaba cada petición a `sileo.promise`: las reemplazadas salían como
 * error y, si el componente se desmontaba a medias, el "cargando" se quedaba
 * para siempre (reportado con captura, tras guardar la parcela).
 */
export function crearAvisoDeEspera({ cargando, esperaMs = 1200 }) {
    let temporizador = 0;
    let id = null;
    const quitar = () => {
        clearTimeout(temporizador);
        temporizador = 0;
        if (id) { sileo.dismiss(id); id = null; }
    };
    return {
        empezar() {
            if (temporizador || id) return;
            temporizador = setTimeout(() => {
                temporizador = 0;
                // Con id y `data-aviso-id` propios, como los de avisos.js:
                // así se recoloca si se abre o cierra un modal mientras espera.
                const propio = `espera-${++idEspera}`;
                id = mostrarAvisoSileo({
                    id: propio,
                    type: 'loading',
                    title: createElement('span', { 'data-aviso-id': propio }, cargando),
                    duration: null,
                });
            }, esperaMs);
        },
        terminar: quitar,
        cerrar: quitar,
    };
}
