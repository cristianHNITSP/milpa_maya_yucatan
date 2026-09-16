// Calidad visual del mapa 3D. Mismo patrón pub-sub que utils/doselEstilo.js:
// MapView y PreferenciasMenu se suscriben directo, sin Context ni props.
//
// ── Qué es cada modo ────────────────────────────────────────────────────────
//
//   · 'plano'     → EXACTAMENTE lo que había antes de esto: sin cielo, sin
//                   niebla y con el sombreado por defecto. Es la línea base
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
import { NUCLEOS } from './capacidadDispositivo';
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
        detalle: 'Sin cielo ni sombras. Menos vistosa, pero va fluida en cualquier equipo.',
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

    // Núcleos de capacidadDispositivo.js: cuando el navegador informa 4 o
    // menos —WebKit en iOS, y los escudos antihuella de Brave o Firefox en
    // cualquier sistema— el número se estima MIDIENDO, normalizado por motor.
    // Con el valor topado un iPhone 13 caía siempre en 'plano' —sin cielo ni
    // niebla, sombreado plano—, y la vegetación se veía saturada frente a la
    // laptop emulando el mismo teléfono (8 hilos), que sí iba en 'detallado'
    // (reportado con capturas, en Safari y en Brave).
    // Memoria desconocida (Safari, Firefox) NO es poca: manda el otro dato.
    const nucleos = NUCLEOS;
    const memoria = navigator.deviceMemory ?? null;

    // En móvil el listón sube: la GPU integrada de un teléfono con el terreno
    // 3D, el dosel y los árboles ya va justa sin añadirle cielo y niebla.
    if (isMobile()) return nucleos >= 6 && (memoria == null || memoria >= 4);

    return nucleos >= 4 && (memoria == null || memoria >= 4);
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
