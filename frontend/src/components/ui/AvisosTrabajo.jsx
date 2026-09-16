import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toaster } from 'sileo';
import '../../theme/sileo-simdes.css';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { onCambioMapaPrincipal } from '../../utils/mapaAbierto';
import { esModoIOS } from '../../utils/platform';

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

    // ── Las esquinas, las de la app ─────────────────────────────────────
    //
    // Reportado: "siento que los toasts no concuerdan con la app; en Android y
    // escritorio sus puntas deben ser más puntiagudas".
    //
    // Y es literal: Sileo dibuja la píldora con 16 px de radio sobre 40 px de
    // alto, o sea casi una cápsula. La escala de la app es
    // `--radius-sm: 8px` / `--radius-md: 12px` / `--radius-lg: 16px`
    // (theme/variables.css), y en la piel Material las tarjetas y los
    // controles del mapa viven en 8. Un aviso con el doble de radio que todo
    // lo que tiene al lado se lee como pegado de otra aplicación.
    //
    // iOS se queda en 16: ahí los avisos del sistema SON cápsulas, y §14 dice
    // que cada piel siga a la suya. Se mira la PIEL (`esModoIOS`), que es el
    // mismo gancho que usa el CSS (`html.ios`/`html.md`), así que un
    // escritorio con piel Material entra por la rama de 8 — que es justo lo
    // que se pidió.
    const roundness = esModoIOS() ? 16 : 8;

    const posicion = enMapa ? 'bottom-center' : 'top-center';
    // Abajo en escritorio no hay barra de pestañas que librar; en móvil sí.
    // Arriba, la cabecera de la app más el área segura del notch.
    const offset = enMapa
        ? { bottom: isDesktop ? 24 : 'calc(var(--ion-safe-area-bottom, 0px) + 72px)' }
        : { top: isDesktop ? 24 : 'calc(var(--ion-safe-area-top, 0px) + 8px)' };
    return createPortal(
        <Toaster position={posicion} offset={offset} options={{ roundness }} />,
        document.body,
    );
}
