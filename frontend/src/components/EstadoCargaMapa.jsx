import { useEffect, useState } from 'react';
import { onCargaMapa } from '../utils/cargaMapa';
import './EstadoCargaMapa.css';

/**
 * Qué está trayendo el mapa AHORA MISMO, en una línea, abajo a la izquierda.
 *
 * ── Por qué es un div y no un aviso ─────────────────────────────────────
 *
 * Nació como un toast de Sileo y los tres problemas que se reportaron salían
 * todos de eso (ver la cabecera de `utils/cargaMapa.js`): los avisos van en
 * un portal a `body`, así que se colocaban contra la VENTANA —encima del
 * raíl de escritorio, y también sobre el modal de detalle de una parcela,
 * donde esto no pinta nada—, y la píldora de Sileo lleva un filtro SVG
 * *gooey* que se rasteriza en cada cuadro encima del mapa.
 *
 * Aquí es un hermano de las leyendas, dentro del contenedor del mapa
 * (`.mapa-envoltura` en MapPage): se posiciona contra el MAPA, así que el
 * raíl, la cabecera y las barras de pestañas ya están descontados sin
 * calcular nada, y no existe en ninguna pantalla que no lo monte.
 *
 * ── Y por qué no se desmonta solo ───────────────────────────────────────
 *
 * Se devuelve `null` cuando no hay nada que decir, en vez de que MapPage
 * decida si montarlo: la suscripción tiene que estar viva ANTES de que
 * empiece la carga para enterarse de ella.
 */
export default function EstadoCargaMapa() {
    const [carga, setCarga] = useState(null);
    useEffect(() => onCargaMapa(setCarga), []);
    if (!carga) return null;
    return (
        // `aria-live="polite"`: se anuncia sin interrumpir lo que se esté
        // leyendo — es información de fondo, no algo que atender (§12).
        // `pointer-events: none` en el CSS: nunca se come un gesto del mapa.
        <div className="carga-mapa" role="status" aria-live="polite">
            <span className="carga-mapa__aro" aria-hidden="true" />
            <span className="carga-mapa__texto">
                {carga.texto}
                {carga.cuantos > 1 && (
                    <span className="carga-mapa__mas">+{carga.cuantos - 1}</span>
                )}
            </span>
        </div>
    );
}
