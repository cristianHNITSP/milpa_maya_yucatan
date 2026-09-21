/**
 * ¿Se anima? Una sola respuesta para los componentes de React Bits
 * (`components/bits/`).
 *
 * Cada componente de React Bits trae su propia animación y ninguno mira las
 * preferencias del usuario ni el equipo. Sin un criterio común, "reducir
 * movimiento" apagaría unos y otros no, y un Android de gama baja pagaría
 * los mismos efectos que un teléfono nuevo. Decidido con el usuario: con
 * reducir movimiento o en gama baja, las animaciones se apagan.
 *
 * Tres señales:
 *   · `prefers-reduced-motion` del sistema, consultado EN CADA USO: se puede
 *     cambiar con la app abierta.
 *   · `.ax-reduce-motion` en el <body>: el interruptor propio de
 *     Accesibilidad (context/AccessibilityContext.jsx), el mismo que ya
 *     apaga `lq-enter`/`lq-stagger` en theme/accessibility.css.
 *   · `CAPACIDAD` (utils/capacidadDispositivo.js): 0 = gama baja, 1 = alta.
 */
import { CAPACIDAD } from './capacidadDispositivo';

// ~3 hilos o ~3.5 GB de RAM (ver la escala de `CAPACIDAD`): el Android viejo
// con el que entra el agricultor, que ya tiene bastante con el mapa.
export const GAMA_BAJA = CAPACIDAD < 0.25;

/** ¿El usuario pidió menos movimiento, en el sistema o en la app? */
export function menosMovimiento() {
    if (typeof window === 'undefined') return true;
    return (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
        || document.body?.classList.contains('ax-reduce-motion');
}

/** ¿Se anima? No con menos movimiento ni en gama baja. */
export const animacionesActivas = () => !menosMovimiento() && !GAMA_BAJA;
/**
 * Un token CSS resuelto a color, para lo que se pinta en <canvas> o se
 * interpola en JS: ni el canvas ni una `rgba()` armada a mano entienden
 * `var(--…)`. Se lee del elemento que se pasa, así hereda el tema
 * (claro/oscuro/alto contraste) del sitio donde está.
 */
export function colorDeToken(el, token, respaldo = 'currentColor') {
    if (!el) return respaldo;
    const v = getComputedStyle(el).getPropertyValue(token).trim();
    return v || respaldo;
}
