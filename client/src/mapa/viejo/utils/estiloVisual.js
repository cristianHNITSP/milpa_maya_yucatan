// Estilo visual del equipo y la parcela en el mapa: 'natural' (el de
// siempre, refinado) o 'endfield' (tema especial pedido por el usuario: el
// lenguaje de Arknights: Endfield — "ciencia ficción industrial", cuerpos gris
// claro, acentos amarillo ácido, franjas de peligro, cian holográfico,
// sombreado por bandas y contorno negro).
//
// Preferencia del navegador, como el estilo del dosel (doselEstilo.js): no
// es un dato de la parcela.
const CLAVE = 'simdes.estilo-visual';

export const ESTILOS_VISUALES = [
    { valor: 'natural', label: 'Natural', detalle: 'Equipo y cultivo con su aspecto real.' },
    // El valor sigue siendo 'endfield' (preferencias guardadas); el NOMBRE
    // es «Tema industrial» (pedido). Con él se viste el mapa ENTERO, no
    // solo el equipo: ver utils/temaIndustrial.js.
    // «Ilustrado» (mapa/ilustrado/) se DESACTIVÓ a pedido (2026-11-19): no se ofrece, no se importa y un
    // 'ilustrado' guardado se lee como 'natural' (no está en esta lista). Su código quedó fuera del bundle.
    { valor: 'endfield', label: 'Industrial', detalle: 'Tema industrial, inspirado en Arknights: Endfield: el mapa entero en curvas de nivel, retícula y acentos amarillos; el equipo en módulos industriales.' },
];

function leer() {
    try {
        const v = localStorage.getItem(CLAVE);
        return ESTILOS_VISUALES.some((e) => e.valor === v) ? v : 'natural';
    } catch {
        return 'natural';
    }
}

let actual = leer();
const oyentes = new Set();

export const estiloVisual = () => actual;

export function establecerEstiloVisual(valor) {
    if (valor === actual || !ESTILOS_VISUALES.some((e) => e.valor === valor)) return;
    actual = valor;
    try { localStorage.setItem(CLAVE, valor); } catch { /* sin almacenamiento: vale esta sesión */ }
    oyentes.forEach((cb) => cb(actual));
}

/** Como el resto de preferencias: `cb` se llama de entrada con el valor. */
export function onCambioEstiloVisual(cb) {
    oyentes.add(cb);
    cb(actual);
    return () => oyentes.delete(cb);
}
