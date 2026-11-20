// El reloj de la animación ilustrada. Nada corre por pieza: el reloj solo da un
// tiempo (s) que los shaders convierten en cuadro/viento. Se congela con la
// pestaña oculta, con prefers-reduced-motion y, en gama baja, se duerme unos
// segundos después de `despertar()` (0 cuadros en reposo).
export const CUADROS_POR_SEGUNDO = 12;

export function crearReloj({ gama = 'alta', vigilia = 4000 } = {}) {
    const reducido = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    let t = 0, ultimo = null, hasta = 0;
    const vivo = (ahora) => {
        if (typeof document !== 'undefined' && document.hidden) return false;
        if (reducido?.matches) return false;
        return gama === 'baja' ? ahora < hasta : true;
    };
    return {
        /** Llamar al soltar el mapa / tocar: en gama baja anima `vigilia` ms y se duerme. */
        despertar(ms = vigilia) { hasta = performance.now() + ms; },
        /** ¿Hay que pedir otro cuadro? (quien repinta bajo demanda lo consulta) */
        vivo: (ahora = performance.now()) => vivo(ahora),
        /** Segundos de animación, cuantizados a CUADROS_POR_SEGUNDO. */
        tiempo(ahora = performance.now()) {
            if (ultimo !== null && vivo(ahora)) t += Math.min(0.25, (ahora - ultimo) / 1000);
            ultimo = ahora;
            return Math.floor((t % 3600) * CUADROS_POR_SEGUNDO) / CUADROS_POR_SEGUNDO;
        },
    };
}
