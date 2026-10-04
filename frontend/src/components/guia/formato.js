// Cómo se escribe un número de la guía para una persona. Las fracciones del
// motor (0.5) se leen mejor como porcentaje (50 %); "m2" es "m²".
const UNIDADES = { m2: 'm²', fraccion: '%', 'fracción': '%' };

export const esFraccion = (unidad) => unidad === 'fracción' || unidad === 'fraccion';

export const n = (v, d = 2) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d });

/** El valor tal como se lee: 0.5 en fracción → "50 %"; 24 m → "24 m". */
export function valorLegible(v, unidad) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return 'Sin dato';
    if (esFraccion(unidad)) return `${n(Number(v) * 100, 1)} %`;
    const u = UNIDADES[unidad] ?? unidad;
    return u ? `${n(v)} ${u}` : n(v);
}

// Qué le falta a un cultivo para tener curva de Kc, y qué hace entonces el
// motor (ver `Cultivo.curva_kc()` en el backend).
const NOMBRE_FALTA = {
    kc_medio: 'el Kc medio', dias_inicial: 'la etapa inicial', dias_desarrollo: 'la de desarrollo',
    dias_media: 'la media', dias_final: 'la final',
};

export function textoFaltaKc(curva) {
    if (!curva?.falta?.length) return null;
    const que = curva.falta.map((k) => NOMBRE_FALTA[k] ?? k).join(', ');
    return curva.kc_plano != null
        ? `Sin curva: falta ${que}. El cálculo usa Kc ${n(curva.kc_plano)} los doce meses.`
        : `Sin Kc: falta ${que}. Este cultivo no se puede dimensionar.`;
}

// Las pérdidas del panel, en el orden en que se le restan al sol: el de
// `parametros.py::eficiencia_panel`.
export const PERDIDAS_PANEL = ['perdida_temperatura', 'perdida_espectral', 'perdida_suciedad',
    'perdida_ohmica', 'perdida_controlador'];

/**
 * La curva de Kc de lo que se está ESCRIBIENDO en el formulario de un
 * cultivo, para compararla con la guardada antes de guardar. Mismos
 * vértices y misma regla que `Cultivo.curva_kc()` del backend (Kc inicial y
 * final caen al medio si faltan; sin las cuatro duraciones, Kc plano), que
 * es la definición de la curva de FAO-56 que evalúa `engine.kc_del_dia`.
 */
export function curvaDeFormulario(f) {
    const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    const km = num(f.kc_medio);
    if (!km) return { puntos: null, falta: ['kc_medio'], kc_plano: null };
    const ki = num(f.kc_inicial) || km;
    const kf = num(f.kc_final) || km;
    const claves = ['dias_inicial', 'dias_desarrollo', 'dias_media', 'dias_final'];
    const falta = claves.filter((k) => !num(f[k]));
    if (falta.length) return { puntos: null, falta, kc_plano: km };
    const [di, dd, dm, df] = claves.map((k) => Math.round(num(f[k])));
    return {
        puntos: [[0, ki], [di, ki], [di + dd, km], [di + dd + dm, km], [di + dd + dm + df, kf]],
        falta: [], kc_plano: null, etapas: [di, dd, dm, df],
    };
}
