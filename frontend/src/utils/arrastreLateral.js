/**
 * Deslizar de lado con el dedo, en TODA la app.
 *
 * ── El problema ─────────────────────────────────────────────────────────
 * Una tira que no cabe —las pestañas de Administración, una fila de
 * pastillas, una tabla de comparación, la barra de coordenadas del mapa—
 * vive dentro de una página que se desplaza en vertical. Con los dos ejes
 * disponibles, el navegador decide al empezar el gesto y, si el dedo sale
 * mínimamente torcido, se queda con el VERTICAL: la tira no se mueve y el
 * intento se siente muerto. Reportado tal cual: "me deja hacer scroll
 * vertical y horizontal y gana el vertical".
 *
 * ── Lo que hace ─────────────────────────────────────────────────────────
 * Un solo oyente para toda la app —no uno por componente, que dejaría
 * fuera al siguiente que se escriba—: al tocar busca la caja que de verdad
 * se desplaza de lado bajo el dedo; mira los primeros píxeles y, en cuanto
 * el movimiento es más horizontal que vertical, toma el gesto
 * (`preventDefault`, por eso el oyente no es pasivo) y mueve la tira. Si es
 * más vertical, no toca nada y la página se desplaza como siempre. Al
 * soltar, la tira sigue un poco por inercia, como el desplazamiento nativo.
 *
 * Lo que NO toca: lo que ya tiene su propio gesto (el mapa, un lienzo, una
 * fila que se desliza para descubrir acciones, un control de arrastre) y lo
 * marcado con `data-sin-arrastre`.
 *
 * ── Y lo que NO le quita al navegador ───────────────────────────────────
 * Si el propio navegador ya está desplazando la tira (lo hace cuando el
 * gesto le salió claramente horizontal), este gestor se APARTA en el acto:
 * el desplazamiento nativo va en el compositor, con su inercia y su rebote,
 * y siempre se siente mejor que moverlo a mano. Dos motores empujando la
 * misma caja es justo lo que se siente "raro" o al doble de velocidad en
 * iOS. Aquí solo se toma el gesto cuando el navegador lo dejó pasar.
 */
const UMBRAL = 6;      // px antes de decidir el eje
const VENTAJA = 1.2;   // cuánto más horizontal que vertical hace falta
const ROCE = 0.94;     // cuánto frena la inercia en cada cuadro
const CORTE = 0.2;     // px/cuadro a los que se para
const AJENOS = '.maplibregl-map, canvas, .swipe-row__acciones, .wake-slider, .scrub-field, '
    + '.slide-commit, .sling-button, ion-range, input[type="range"], [data-sin-arrastre]';

let puesto = false;

/** La caja que se desplaza de lado bajo este punto, si la hay. */
function cajaLateral(desde) {
    for (let n = desde; n && n !== document.body; n = n.parentElement) {
        if (n.nodeType !== 1) continue;
        if (n.scrollWidth > n.clientWidth + 1) {
            const ox = getComputedStyle(n).overflowX;
            if (ox === 'auto' || ox === 'scroll') return n;
        }
    }
    return null;
}

export function vigilarArrastreLateral() {
    if (puesto || typeof document === 'undefined') return;
    puesto = true;

    let gesto = null;
    let inercia = 0;

    const alTocar = (e) => {
        if (e.touches.length !== 1) { gesto = null; return; }
        const t = e.touches[0];
        if (t.target?.closest?.(AJENOS)) { gesto = null; return; }
        const caja = cajaLateral(t.target);
        if (!caja) { gesto = null; return; }
        cancelAnimationFrame(inercia);
        gesto = { caja, x: t.clientX, y: t.clientY, izq: caja.scrollLeft, previo: caja.scrollLeft, eje: null, ultimoX: t.clientX, v: 0, t: e.timeStamp };
    };

    const alMover = (e) => {
        if (!gesto || e.touches.length !== 1) return;
        const t = e.touches[0];
        const dx = t.clientX - gesto.x;
        const dy = t.clientY - gesto.y;
        if (!gesto.eje) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < UMBRAL) return;
            gesto.eje = Math.abs(dx) > Math.abs(dy) * VENTAJA ? 'h' : 'v';
            // Vertical: se suelta el gesto y manda la página.
            if (gesto.eje === 'v') { gesto = null; return; }
        }
        // El navegador ya la está moviendo él: fuera de en medio.
        if (gesto.caja.scrollLeft !== gesto.previo) { gesto = null; return; }
        if (e.cancelable) e.preventDefault();
        const dt = Math.max(1, e.timeStamp - gesto.t);
        gesto.v = (t.clientX - gesto.ultimoX) / dt;
        gesto.ultimoX = t.clientX;
        gesto.t = e.timeStamp;
        gesto.caja.scrollLeft = gesto.izq - dx;
        gesto.previo = gesto.caja.scrollLeft;
    };

    const alSoltar = () => {
        if (!gesto || gesto.eje !== 'h') { gesto = null; return; }
        const caja = gesto.caja;
        let v = gesto.v * 16; // px por cuadro
        gesto = null;
        const seguir = () => {
            v *= ROCE;
            if (Math.abs(v) < CORTE) return;
            caja.scrollLeft -= v;
            inercia = requestAnimationFrame(seguir);
        };
        inercia = requestAnimationFrame(seguir);
    };

    document.addEventListener('touchstart', alTocar, { capture: true, passive: true });
    document.addEventListener('touchmove', alMover, { capture: true, passive: false });
    document.addEventListener('touchend', alSoltar, { capture: true, passive: true });
    document.addEventListener('touchcancel', alSoltar, { capture: true, passive: true });
}

export default vigilarArrastreLateral;
