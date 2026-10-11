import { apiFetch } from './apiCliente';

/** Cuándo se siembra: ventanas de fechas del catálogo (backend:
 *  `TemporadaSiembra`). Sin elegir ninguna, el cálculo usa el peor caso
 *  (todo el año). Cacheado como `texturasSuelo.js`. */
let cache = null;

export async function temporadasSiembra() {
    if (cache) return cache;
    const { temporadas } = await apiFetch('/api/parcelas/temporadas-siembra');
    cache = temporadas ?? [];
    return cache;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** 4 → «abril». */
export const nombreMes = (n) => MESES[n - 1] ?? '';

/** «05-15» → «15 de mayo». */
export function textoFecha(mmdd) {
    const [m, d] = String(mmdd ?? '').split('-').map(Number);
    return m && d ? `${d} de ${MESES[m - 1]}` : '';
}
