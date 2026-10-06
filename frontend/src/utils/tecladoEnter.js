/**
 * En pantallas táctiles, Enter en un campo de una sola línea CIERRA el
 * teclado. Reportado: "en móvil al dar Enter no hace nada… se queda con el
 * teclado abierto". En escritorio no se toca: ahí Enter es de cada
 * formulario (enviar, buscar…).
 *
 * Se instala una vez para toda la app (main.jsx). No cancela el Enter: si el
 * campo está en un formulario que lo usa, eso pasa igual y DESPUÉS se suelta
 * el foco. Las áreas de texto se quedan como están (ahí Enter es salto de
 * línea).
 */
const NO_TEXTO = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color']);

export function cerrarTecladoConEnter() {
    if (typeof window === 'undefined') return;
    const tactil = () => window.matchMedia?.('(pointer: coarse)').matches;
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing || !tactil()) return;
        const el = e.target;
        if (!(el instanceof HTMLInputElement) || NO_TEXTO.has(el.type)) return;
        // Después de que el resto de oyentes (Ionic, el formulario) lo vea.
        setTimeout(() => el.blur(), 0);
    }, true);
}
