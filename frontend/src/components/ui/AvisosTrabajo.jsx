import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toaster } from 'sileo';
import '../../theme/sileo-simdes.css';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { onCambioMapaPrincipal } from '../../utils/mapaAbierto';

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
 * ── Dónde salen, y por qué ──────────────────────────────────────────────
 *
 * Pedido explícito: "los toast de Sileo en el map view siempre saldrán abajo,
 * y en el resto de la app saldrán arriba".
 *
 * Y tiene su lógica más allá del gusto: con un mapa a pantalla completa, la
 * mitad de ARRIBA es donde está lo que se mira (la parcela, los chips de
 * coordenadas, el buscador, "Marcar parcela") y abajo solo hay terreno; en
 * una pantalla de formularios o listas es al revés —abajo están los botones
 * de acción y el teclado—, y un aviso encima del botón que acabas de pulsar
 * tapa justo lo que confirma.
 *
 * Y "el map view" es el mapa GRANDE (MapPage), no cualquier mapa: un modal
 * con un mapa dentro tiene sus botones abajo, y un aviso ahí tapa justo lo
 * que hay que pulsar. Reportado: "en modales donde haya el mapa se abre
 * abajo entorpeciendo mis botones; hay secciones donde llamo mapas pero no
 * es el mapa grande". Por eso la señal es `onCambioMapaPrincipal`
 * (utils/mapaAbierto.js), que mira QUIÉN se registró y no si hay alguno.
 *
 * Ojo con el caso mixto: el detalle de una parcela abierto ENCIMA del mapa
 * grande. Ahí MapPage sigue registrado, así que "¿está el mapa grande?" no
 * bastaba — el aviso salía abajo tapando "Guardar la propuesta". Por eso la
 * condición es que el mapa grande sea lo ÚNICO registrado.
 *
 * Lo demás es del sistema de diseño (docs/SISTEMA-DE-DISENO-REFERENCIA.md),
 * tema en `theme/sileo-simdes.css`: colores por tokens (claro, oscuro, alto
 * contraste y las dos paletas), movimiento solo con escala y opacidad —sus
 * `translateY` de entrada y salida quedan anulados (§11, cero `translate`)—
 * y sin el filtro *gooey* de fábrica (§1.8, la app no usa liquid glass).
 */
export default function AvisosTrabajo() {
    const { isDesktop } = useBreakpoint();
    const [enMapa, setEnMapa] = useState(false);
    useEffect(() => onCambioMapaPrincipal(setEnMapa), []);

    // ── Las esquinas, las del kit ───────────────────────────────────────
    // Radio 14, el de las losetas, el HUD del mapa y los modales (bits/,
    // theme/overlays-bits.css), igual en todas las pieles. Antes eran 8 en
    // Material y 16 en iOS: con el resto de la app ya unificado, un aviso
    // con otro radio se leía como pegado de otra aplicación.
    const roundness = 14;

    const posicion = enMapa ? 'bottom-center' : 'top-center';
    // Arriba, la cabecera de la app más el área segura del notch.
    // Abajo, por encima del Dock del teléfono: `--hueco-dock` ya cuenta su
    // alto y el área segura (theme/desktop-nav.css); en escritorio vale 0.
    const offset = enMapa
        ? { bottom: isDesktop ? 24 : 'calc(var(--hueco-dock, 0px) + 12px)' }
        : { top: isDesktop ? 24 : 'calc(var(--ion-safe-area-top, 0px) + 8px)' };
    return createPortal(
        <Toaster position={posicion} offset={offset} options={{ roundness }} />,
        document.body,
    );
}
