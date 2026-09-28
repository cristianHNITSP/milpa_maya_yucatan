import { createPortal } from 'react-dom';
import { Toaster } from 'sileo';
import '../../theme/sileo-simdes.css';
import { useBreakpoint } from '../../hooks/useBreakpoint';

/**
 * TODOS los avisos de la app (Sileo): los de resultado de `utils/avisos.js`
 * (`avisoOk`/`avisoError`/`avisoInfo`/`presentarAviso`) y los de espera de
 * `utils/avisosTrabajo.js`.
 *
 * En un PORTAL a `body`, fuera de `ion-app`: los modales de Ionic se montan
 * dentro de `ion-app` con z-index 20000+, y un aviso en el mismo árbol quedaba
 * por DEBAJO de ellos (reportado: "sale pero no se pone encima de los
 * modales"). Desde `body`, por encima de todo.
 *
 * ── Dónde salen: SIEMPRE arriba ──────────────────────────────────────────
 *
 * Arriba en toda la app, también sobre el mapa grande. Antes salían abajo en
 * el mapa y arriba en lo demás, decidido por contexto al crearse y recolocado
 * al abrirse o cerrarse un modal; el cambio de lado según la pantalla se leía
 * como inconsistente. Pedido explícito: "todos los toast en el top, nada de
 * abajo según el contexto".
 *
 * Lo demás es del sistema de diseño (docs/SISTEMA-DE-DISENO-REFERENCIA.md),
 * tema en `theme/sileo-simdes.css`: colores por tokens (claro, oscuro, alto
 * contraste y las dos paletas), movimiento solo con escala y opacidad —sus
 * `translateY` de entrada y salida quedan anulados (§11, cero `translate`)—
 * y sin el filtro *gooey* de fábrica (§1.8, la app no usa liquid glass).
 */
export default function AvisosTrabajo() {
    const { isDesktop } = useBreakpoint();

    // ── Las esquinas, las del kit ───────────────────────────────────────
    // Radio 14, el de las losetas, el HUD del mapa y los modales (bits/,
    // theme/overlays-bits.css), igual en todas las pieles. Antes eran 8 en
    // Material y 16 en iOS: con el resto de la app ya unificado, un aviso
    // con otro radio se leía como pegado de otra aplicación.
    const roundness = 14;

    // Debajo del área segura del notch en el teléfono.
    const offset = { top: isDesktop ? 24 : 'calc(var(--ion-safe-area-top, 0px) + 8px)' };
    return createPortal(
        <Toaster position="top-center" offset={offset} options={{ roundness }} />,
        document.body,
    );
}
