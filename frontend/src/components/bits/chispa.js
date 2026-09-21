// El puente entre quien quiere chispas sin un clic (HoldButton al
// completarse) y el único lienzo que las pinta (ClickSpark, montado en
// MainTabs). Archivo aparte porque un .jsx que exporta algo más que
// componentes rompe la recarga en caliente de Vite.
let lanzar = null;

export const registrarChispa = (fn) => { lanzar = fn; };

/** Chispas en (x, y), del color de `token` leído en `el`. */
export function lanzarChispa(x, y, el, token) {
    lanzar?.(x, y, el, token);
}
