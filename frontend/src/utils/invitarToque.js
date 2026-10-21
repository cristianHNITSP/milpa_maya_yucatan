// Que se NOTE qué se puede tocar en el mapa (pedido: "a los popovers del mapa
// que indiquen presionarlos como lo hace el botón de marcar parcela", "algo
// seguro y secundario"). Cuando una pieza tocable APARECE —la etiqueta de un
// punto, la leyenda minimizada, la pastilla de coordenadas, el botón de tres
// rayas— da un anillo suave (theme/accessibility.css, `.invita-toque`). Como
// mucho TOPE veces por tipo y sesión: que enseñe, no que moleste.
const PIEZAS = {
    punto: '.valor-capa__elegir',
    leyenda: '.leyenda-veg--plegada, .leyenda-raster--plegada',
    coordenadas: '.hud-lectura-mini',
    mas: '.hub-mas__boton',
    pista: '.map-hud-arriba .pista',
};
const TOPE = 3;
const DURA_MS = 3700;
const CLAVE = 'simdes:invita-toque';

function cuenta() {
    try { return JSON.parse(sessionStorage.getItem(CLAVE)) ?? {}; } catch { return {}; }
}

function invitar(el, tipo) {
    if (el.dataset.invitado || !el.offsetWidth) return;
    const c = cuenta();
    if ((c[tipo] ?? 0) >= TOPE) return;
    c[tipo] = (c[tipo] ?? 0) + 1;
    try { sessionStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* sin almacenamiento */ }
    el.dataset.invitado = '1';
    el.classList.add('invita-toque');
    setTimeout(() => el.classList.remove('invita-toque'), DURA_MS);
}

let puesto = false;
/** Arranca. Idempotente. */
export function vigilarInvitaciones() {
    if (puesto || typeof document === 'undefined') return;
    puesto = true;
    const revisar = (raiz) => {
        for (const [tipo, sel] of Object.entries(PIEZAS)) {
            if (raiz.matches?.(sel)) invitar(raiz, tipo);
            raiz.querySelectorAll?.(sel).forEach((el) => invitar(el, tipo));
        }
    };
    new MutationObserver((rs) => {
        for (const r of rs) for (const n of r.addedNodes) if (n.nodeType === 1) {
            // Un cuadro después: ya tiene tamaño (recién insertada mide 0).
            requestAnimationFrame(() => revisar(n));
        }
    }).observe(document.body, { childList: true, subtree: true });
}
