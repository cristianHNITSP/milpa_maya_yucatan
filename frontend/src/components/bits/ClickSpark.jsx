/**
 * Chispas al tocar. Adaptado de React Bits (ClickSpark).
 *
 * El original envuelve un trozo de la interfaz en un <div> con su propio
 * <canvas> y tiene un `requestAnimationFrame` corriendo SIEMPRE, haya
 * chispas o no. Aquí:
 *   · UN solo lienzo para toda la app (se monta una vez, en MainTabs), fijo
 *     y sin recibir clics, encima de todo — también de modales.
 *   · Por delegación: echa chispas lo que lleve `data-chispa`, sin
 *     envolver nada ni cambiar el árbol de ningún componente.
 *   · El bucle de dibujo solo corre mientras hay chispas vivas.
 *   · Color del token `--ion-color-primary` DEL ELEMENTO tocado (sigue al
 *     tema y a lo que el propio botón redefina), nítido en pantallas de
 *     alta densidad.
 *   · Nada con reducir movimiento ni en gama baja (utils/movimiento.js).
 *
 * `lanzarChispa(x, y, el, token)` (bits/chispa.js) sirve para lo que no es un clic (p. ej. al
 * completar un HoldButton).
 */
import { useEffect, useRef } from 'react';
import { animacionesActivas, colorDeToken } from '../../utils/movimiento';
import { registrarChispa } from './chispa';
import './bits.css';

const CUANTAS = 8;
const RADIO = 18;
const LARGO = 10;
const DURA = 400;


export default function ClickSpark() {
    const ref = useRef(null);

    useEffect(() => {
        const lienzo = ref.current;
        const ctx = lienzo.getContext('2d');
        const chispas = [];
        let raf = 0;

        // El lienzo se mide por SU PROPIA CAJA, no por `innerWidth/innerHeight`.
        // En Safari de iOS `100vh` (lo que mide el elemento, ver bits.css) es
        // el viewport GRANDE —sin las barras del navegador— mientras que
        // `innerHeight` es el visible, más bajo: el mapa de bits salía más
        // corto que la caja, el navegador lo estiraba y la chispa aparecía
        // desplazada hacia abajo respecto del dedo (reportado: "la partícula
        // sale en otro lugar, solo en touch").
        let caja = { width: 0, height: 0 };
        const medir = () => {
            const dpr = window.devicePixelRatio || 1;
            const r = lienzo.getBoundingClientRect();
            caja = { width: r.width, height: r.height };
            lienzo.width = Math.round(r.width * dpr);
            lienzo.height = Math.round(r.height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        medir();

        const dibujar = (t) => {
            ctx.clearRect(0, 0, caja.width, caja.height);
            for (let i = chispas.length - 1; i >= 0; i--) {
                const c = chispas[i];
                const p = (t - c.inicio) / DURA;
                if (p >= 1) { chispas.splice(i, 1); continue; }
                const e = p * (2 - p);
                const d = e * RADIO;
                const l = LARGO * (1 - e);
                ctx.strokeStyle = c.color;
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(c.x + d * Math.cos(c.angulo), c.y + d * Math.sin(c.angulo));
                ctx.lineTo(c.x + (d + l) * Math.cos(c.angulo), c.y + (d + l) * Math.sin(c.angulo));
                ctx.stroke();
            }
            raf = chispas.length ? requestAnimationFrame(dibujar) : 0;
        };

        const lanzar = (x, y, el, token = '--ion-color-primary') => {
            if (!animacionesActivas()) return;
            // Por si acaso: sin caja medida no hay nada que pintar.
            if (!caja.width || !caja.height) medir();
            const color = colorDeToken(el ?? document.body, token);
            const inicio = performance.now();
            // `x, y` son de la VENTANA; el lienzo no siempre empieza en su
            // esquina: vive dentro de la pantalla, y con el panel de
            // Preferencias abierto esa pantalla está empujada a la derecha.
            // Sin esto la chispa salía corrida exactamente el ancho del panel
            // (reportado: "se abre a una distancia que no tiene nada que ver
            // con donde presioné"). Se mide en cada chispa: el empuje cambia
            // sin que el lienzo cambie de tamaño.
            const o = lienzo.getBoundingClientRect();
            for (let i = 0; i < CUANTAS; i++) {
                chispas.push({ x: x - o.left, y: y - o.top, angulo: (2 * Math.PI * i) / CUANTAS, inicio, color });
            }
            if (!raf) raf = requestAnimationFrame(dibujar);
        };

        registrarChispa(lanzar);

        // Clic real (no el de teclado, que llega con coordenadas 0,0).
        const alClic = (e) => {
            if (e.detail === 0) return;
            const el = e.target.closest?.('[data-chispa]');
            if (!el || el.disabled) return;
            // Un click sintético (`el.click()`, como el del Dock al soltar
            // tras mantener pulsado, o Enter/espacio) llega sin
            // coordenadas: la chispa salía en la esquina de la pantalla
            // (reportado: "no es preciso en touch"). Sin punto real, el
            // centro del botón.
            const sintetico = e.detail === 0 || (e.clientX === 0 && e.clientY === 0);
            if (sintetico) {
                const r = el.getBoundingClientRect();
                lanzar(r.left + r.width / 2, r.top + r.height / 2, el);
            } else {
                lanzar(e.clientX, e.clientY, el);
            }
        };
        document.addEventListener('click', alClic, true);
        // Y con un observador: al montar, el lienzo puede medir 0×0 (la
        // página todavía no se ha enseñado) y entonces no se dibujaría nada.
        // Así se mide en cuanto tiene caja, y otra vez si cambia.
        const ro = new ResizeObserver(medir);
        ro.observe(lienzo);
        window.addEventListener('resize', medir);
        // Las barras de Safari aparecen y desaparecen sin disparar `resize`:
        // el viewport visual sí avisa.
        window.visualViewport?.addEventListener('resize', medir);
        window.addEventListener('orientationchange', medir);
        return () => {
            registrarChispa(null);
            cancelAnimationFrame(raf);
            document.removeEventListener('click', alClic, true);
            ro.disconnect();
            window.removeEventListener('resize', medir);
            window.visualViewport?.removeEventListener('resize', medir);
            window.removeEventListener('orientationchange', medir);
        };
    }, []);

    return <canvas ref={ref} className="bits-chispas" aria-hidden="true" />;
}
