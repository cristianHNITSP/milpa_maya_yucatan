import { ponerAviso, quitarAviso } from './avisosTienda';

let idEspera = 0;

/**
 * Aviso de ESPERA ligado a quien lo usa (lo pinta components/ui/AvisosTrabajo.jsx,
 * con el logo llenándose).
 *
 * `empezar()` arranca la cuenta: si en `esperaMs` no se llamó a `terminar()`,
 * aparece "cargando". `terminar()` y `cerrar()` lo quitan. Sin avisos de
 * éxito ni de error: el resultado ya se ve en pantalla, y una petición
 * REEMPLAZADA por otra más nueva no es un fallo. La primera versión
 * encadenaba cada petición a una promesa de aviso: las reemplazadas salían como
 * error y, si el componente se desmontaba a medias, el "cargando" se quedaba
 * para siempre (reportado con captura, tras guardar la parcela).
 */
export function crearAvisoDeEspera({ cargando, esperaMs = 1200 }) {
    let temporizador = 0;
    let id = null;
    const quitar = () => {
        clearTimeout(temporizador);
        temporizador = 0;
        if (id) { quitarAviso(id); id = null; }
    };
    return {
        empezar() {
            if (temporizador || id) return;
            temporizador = setTimeout(() => {
                temporizador = 0;
                id = `espera-${++idEspera}`;
                // Sin ×: se va sola cuando termina lo que se espera.
                ponerAviso({ id, estado: 'cargando', texto: cargando, duracion: null });
            }, esperaMs);
        },
        terminar: quitar,
        cerrar: quitar,
    };
}
