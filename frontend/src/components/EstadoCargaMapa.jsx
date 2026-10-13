import { useEffect, useRef, useState } from 'react';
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
    // ── Sin pisar a nadie ────────────────────────────────────────────────
    // Tumbado (o con letra grande) caía encima de las leyendas: "no detecta
    // su contexto, chocan entre sí" (reportado). Mientras se ve, si su sitio
    // de siempre cruza una leyenda, una tarjeta del mapa o el panel de
    // trazado, SUBE justo por encima de lo que tapa; cuando eso se va,
    // vuelve. Si ni así hay sitio, se esconde: es información de fondo.
    const ref = useRef(null);
    const visible = Boolean(carga);
    useEffect(() => {
        const el = ref.current;
        if (!visible || !el) return undefined;
        const OBSTACULOS = '.leyenda-veg, .leyenda-raster, [data-tarjeta-hud], .trazado-panel, .map-parcela-vista';
        const cruza = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const colocar = () => {
            el.style.removeProperty('bottom');
            el.style.removeProperty('visibility');
            const base = parseFloat(getComputedStyle(el).bottom) || 0;
            let r = el.getBoundingClientRect();
            const otros = [...document.querySelectorAll(OBSTACULOS)]
                .filter((o) => o !== el && !el.contains(o) && o.offsetWidth && !o.hidden)
                .map((o) => o.getBoundingClientRect());
            let sube = 0;
            for (let i = 0; i < 4; i++) {
                const tapa = otros.filter((o) => cruza(r, o));
                if (!tapa.length) break;
                const techo = Math.min(...tapa.map((o) => o.top));
                sube += r.bottom - techo + 8;
                r = { left: r.left, right: r.right, top: r.top - (r.bottom - techo + 8), bottom: techo - 8 };
            }
            if (!sube) return;
            if (r.top < (el.offsetParent?.getBoundingClientRect().top ?? 0) + 8) el.style.visibility = 'hidden';
            else el.style.bottom = `${base + sube}px`;
        };
        colocar();
        const reloj = setInterval(colocar, 300);
        window.addEventListener('resize', colocar);
        return () => { clearInterval(reloj); window.removeEventListener('resize', colocar); };
    }, [visible]);
    if (!carga) return null;
    return (
        // `aria-live="polite"`: se anuncia sin interrumpir lo que se esté
        // leyendo — es información de fondo, no algo que atender (§12).
        // `pointer-events: none` en el CSS: nunca se come un gesto del mapa.
        <div ref={ref} className="carga-mapa" role="status" aria-live="polite">
            <span className="carga-mapa__aro" aria-hidden="true" />
            <span className="carga-mapa__texto">{carga.texto}</span>
            {/* Fuera del texto: cuando no cabe, el «…» se lo comía y no se
                sabía cuántas cosas más se estaban trayendo (reportado). */}
            {carga.cuantos > 1 && (
                <span className="carga-mapa__mas">+{carga.cuantos - 1}</span>
            )}
        </div>
    );
}
