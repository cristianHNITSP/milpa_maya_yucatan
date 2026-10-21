// ¿Los consejos de Hojita se abren SOLOS (al quedarse quieto, al atorarse)?
// Apagado desde Preferencias: solo salen al tocar el foco (pedido: "para
// evitar que los consejos se abran a cada rato"). Se recuerda.
const CLAVE = 'simdes:consejos-solos';
let activos = (() => {
    try { return localStorage.getItem(CLAVE) !== 'no'; } catch { return true; }
})();
const oyentes = new Set();

export const consejosSolos = () => activos;

export function fijarConsejosSolos(si) {
    activos = si;
    try { localStorage.setItem(CLAVE, si ? 'si' : 'no'); } catch { /* sin almacenamiento */ }
    oyentes.forEach((f) => f(si));
}

/** Avisa cuando cambia. Devuelve cómo darse de baja. */
export function alCambiarConsejosSolos(f) {
    oyentes.add(f);
    return () => oyentes.delete(f);
}
