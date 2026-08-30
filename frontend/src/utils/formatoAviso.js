// Cómo se dicen las fechas y los tamaños en los avisos — SIMDES.
//
// Un documento que dice "29/08/2026 23:23:10" obliga a leer y comparar con
// el reloj para saber si es el de hace un rato o el de la semana pasada.
// "Hoy, 23:23" no: se entiende sin pensar. Solo cuando pasa de ayer hace
// falta la fecha, y entonces se da corta.

const DOS = (n) => String(n).padStart(2, '0');

const mismoDia = (a, b) => a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();

/** "Hoy, 23:23" · "Ayer, 09:04" · "12 ago, 17:40". `null` si no hay fecha. */
export function cuando(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;

    const hora = `${DOS(d.getHours())}:${DOS(d.getMinutes())}`;
    const hoy = new Date();
    if (mismoDia(d, hoy)) return `Hoy, ${hora}`;

    const ayer = new Date(hoy);
    ayer.setDate(ayer.getDate() - 1);
    if (mismoDia(d, ayer)) return `Ayer, ${hora}`;

    const dia = d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
    return `${dia}, ${hora}`;
}

/** "57 KB" · "1.2 MB". `null` si no se sabe el tamaño. */
export function peso(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return null;
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${Math.round(kb)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
}
