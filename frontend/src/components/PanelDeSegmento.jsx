import { useEffect, useRef } from 'react';
import { menuController } from '@ionic/core/components';
import { useDireccionSegmento } from '../utils/direccionSegmento';

// Deslizar de lado sobre el contenido cambia de pestaña (pedido: "deslizar
// para movernos entre las secciones"). Lo que ya usa el dedo de lado manda:
// filas que se deslizan (A la papelera), tiras, gráficas, campos.
const PROPIOS = '.swipe-row, .rubber-segment, .rubber-segment-desliza, .carrusel, .filtro-pildoras, .jelly-radio, '
    + 'input, textarea, ion-range, canvas, .maplibregl-map, .op-grafica, .op-barras, .op-ranking, .dispersion-caja, '
    + '.glide-select__menu, .slide-commit, .scrub-field, .sling-button, .hold-button';
const MIN_PX = 60;
const MAX_MS = 700;

/**
 * El contenido de una pestaña, y SOLO él.
 *
 * ── Qué se mueve al cambiar de pestaña ──────────────────────────────────
 *
 * Lo que cambia. Ni los indicadores de arriba, ni la propia barra de
 * pestañas: esos siguen ahí, dicen lo mismo y verlos deslizarse hace pensar
 * que se ha ido la pantalla entera. Se reportó tal cual — "se mueve todo
 * cuando realmente solo debería moverse el contenido de la tab".
 *
 * ── Y por qué es TAMBIÉN el contenedor de columnas ──────────────────────
 *
 * Porque si no, no funciona ninguna de las dos cosas. El reparto en dos
 * columnas se decide con `:has(> ion-list:nth-of-type(3))`, que cuenta listas
 * HIJAS DIRECTAS: un `<div>` metido en medio solo para animar las esconde del
 * selector y la pantalla se cae a una columna. Poniendo aquí la clase de
 * columnas, este bloque es a la vez lo que se anima y lo que se reparte, y
 * las listas vuelven a ser hijas directas de quien las cuenta.
 *
 * `.pagina-columnas` anidado no estorba al de fuera: el de fuera solo tiene a
 * este div y a las piezas que cruzan el ancho, así que nunca llega a las tres
 * listas que pide el selector para partirse.
 *
 * La `key` remonta el bloque, que es lo que hace que la animación vuelva a
 * dispararse en cada cambio.
 */
const PanelDeSegmento = ({ valor, orden, onCambiar, children }) => {
    const clase = useDireccionSegmento(valor, orden);
    const ref = useRef(null);
    const vivo = useRef({ valor, orden, onCambiar });
    useEffect(() => { vivo.current = { valor, orden, onCambiar }; });
    useEffect(() => {
        const el = ref.current;
        if (!el || !onCambiar) return undefined;
        let inicio = null;
        const alEmpezar = (e) => {
            const t = e.touches[0];
            inicio = e.touches.length === 1 && !e.target.closest?.(PROPIOS)
                ? { x: t.clientX, y: t.clientY, t: performance.now() } : null;
        };
        const alSoltar = (e) => {
            if (!inicio) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - inicio.x;
            const dy = t.clientY - inicio.y;
            const rapido = performance.now() - inicio.t < MAX_MS;
            inicio = null;
            if (!rapido || Math.abs(dx) < MIN_PX || Math.abs(dx) < 1.6 * Math.abs(dy)) return;
            const { valor: v, orden: o, onCambiar: cambiar } = vivo.current;
            const i = o.indexOf(v) + (dx < 0 ? 1 : -1);
            if (i >= 0 && i < o.length) cambiar(o[i]);
            // En la primera pestaña, hacia la derecha: Preferencias, como en
            // el resto de la app (este contenido le quita ese gesto a Ionic).
            else if (i < 0) menuController.open('preferencias');
        };
        el.addEventListener('touchstart', alEmpezar, { passive: true });
        el.addEventListener('touchend', alSoltar, { passive: true });
        return () => {
            el.removeEventListener('touchstart', alEmpezar);
            el.removeEventListener('touchend', alSoltar);
        };
    }, [valor, onCambiar]);
    // Cambiar de pestaña no mueve la pantalla: de eso se encarga el ancla de
    // cada contenedor (utils/anclaScroll.js), para toda la app.
    return (
        // `data-gesto-propio`: deslizar aquí es cambiar de pestaña, no abrir
        // Preferencias (PreferenciasMenu.jsx).
        <div key={valor} ref={ref} data-gesto-propio={onCambiar ? '' : undefined}
             className={`pagina-columnas panel-segmento${clase ? ` ${clase}` : ''}`}>
            {children}
        </div>
    );
};

export default PanelDeSegmento;
