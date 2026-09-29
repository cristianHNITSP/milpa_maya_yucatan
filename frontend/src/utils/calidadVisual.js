// Calidad visual del mapa 3D. Mismo patrón pub-sub que utils/doselEstilo.js:
// MapView y PreferenciasMenu se suscriben directo, sin Context ni props.
//
// ── Qué es cada modo ────────────────────────────────────────────────────────
//
//   · 'plano'     → el sombreado por defecto. El cielo SÍ va (ver
//                   aplicarCalidad en MapView.jsx: sin él se veía blanco). Es la línea base
//                   conocida, no una degradación inventada: si el modo rico
//                   se ve mal o va lento en algún equipo, aquí se vuelve a
//                   terreno firme.
//   · 'detallado' → cielo atmosférico, niebla al horizonte y sombreado con
//                   relieve de verdad. Todo son propiedades de PINTADO: no
//                   descarga un solo tile más, así que alternar es instantáneo.
//   · 'auto'      → decide por capacidad del equipo (por defecto).
//
// Lo que NO controla: el relieve 3D y la cámara inclinada, que se mantienen en
// los dos modos. Y los árboles, que tienen su propio selector de vegetación.
import { CAPACIDAD_GPU } from './capacidadDispositivo';
import { isMobile } from './platform';

const STORAGE_KEY = 'calidad-visual';

export const CALIDADES = [
    {
        valor: 'auto',
        label: 'Automática',
        detalle: 'Elige según la potencia de tu equipo. Es lo recomendado.',
    },
    {
        valor: 'detallado',
        label: 'Detallada',
        detalle: 'Cielo, niebla y sombras del relieve. Se ve mejor; pide más del equipo.',
    },
    {
        valor: 'plano',
        label: 'Ligera',
        detalle: 'Sin sombras del relieve. Menos vistosa, pero va fluida en cualquier equipo.',
    },
];

/**
 * ¿El equipo aguanta el modo detallado?
 *
 * Heurística deliberadamente conservadora: en caso de duda, `plano`. Vale más
 * que alguien con un equipo potente tenga que subirlo a mano que dejar el mapa
 * a tirones en un teléfono de campo, que es el escenario real de esta app.
 *
 * `deviceMemory` y `hardwareConcurrency` no existen en todos los navegadores
 * (Safari no expone `deviceMemory`); cuando faltan se asume gama media y manda
 * el criterio de móvil/escritorio.
 */
export function equipoSoportaDetallado() {
    if (typeof navigator === 'undefined') return false;
    // La capacidad de DIBUJO de utils/capacidadDispositivo.js, que es la que
    // pesa aquí: cielo, niebla y sombras son trabajo de GPU. Había una regla
    // propia (hilos ≥ 6 y memoria ≥ 4 en móvil) que decía otra cosa que el
    // resto del motor sobre el mismo aparato, y no miraba la GPU: una
    // portátil pintando con la Intel UHD salía 'detallado' y a tirones.
    // En móvil el listón sube: el terreno 3D, el dosel y los árboles ya van
    // justos en la GPU de un teléfono sin añadirle cielo y niebla.
    return CAPACIDAD_GPU >= (isMobile() ? 0.6 : 0.45);
}

function leerGuardado() {
    const guardado = localStorage.getItem(STORAGE_KEY);
    return CALIDADES.some((c) => c.valor === guardado) ? guardado : 'auto';
}

let calidad = leerGuardado();
const oyentes = new Set();

export function obtenerCalidadVisual() {
    return calidad;
}

/**
 * La calidad ya resuelta: nunca devuelve 'auto'. Es lo que debe consultar
 * quien vaya a dibujar; `obtenerCalidadVisual()` es para la UI del ajuste.
 */
export function calidadEfectiva() {
    if (calidad === 'auto') return equipoSoportaDetallado() ? 'detallado' : 'plano';
    return calidad;
}

export const esDetallado = () => calidadEfectiva() === 'detallado';

export function establecerCalidadVisual(valor) {
    if (valor === calidad || !CALIDADES.some((c) => c.valor === valor)) return;
    calidad = valor;
    localStorage.setItem(STORAGE_KEY, valor);
    oyentes.forEach((cb) => cb(calidadEfectiva()));
}

// Igual que onCambioEstiloDosel: `cb` se llama de entrada con el valor actual,
// y recibe SIEMPRE la calidad ya resuelta ('detallado' | 'plano') — quien
// dibuja no debería tener que resolver 'auto' por su cuenta.
export function onCambioCalidadVisual(cb) {
    oyentes.add(cb);
    cb(calidadEfectiva());
    return () => oyentes.delete(cb);
}
