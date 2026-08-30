// Cómo se compara lo que alguien escribe en un buscador — SIMDES.
//
// Sin acentos y sin mayúsculas. Nadie escribe "Maíz" con tilde ni "Tekax" con
// mayúscula en un campo de búsqueda, y que "maiz" no encuentre nada se lee
// como que no hay parcelas de maíz — no como que faltó un acento.
//
// `NFD` separa cada letra de su tilde y el rango de marcas diacríticas las
// borra: vale para todo el español, no solo para las cinco vocales.
export const normalizarBusqueda = (texto) => String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
