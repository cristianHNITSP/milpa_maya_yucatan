// Las piezas flotantes del mapa que pueden PISARSE: la tarjeta del punto
// (CoordinateChips), la de consejos (GotaAyuda), las leyendas (vegetación y
// capas) y el panel del botón de tres rayas (utils/hubDesborde.js).
//
// La regla (pedido: "pueden estar abiertas a la vez siempre que no se
// encimen; si se enciman, gana la más reciente y se cierra la más antigua",
// en vertical, tumbado y con cualquier letra):
//
//   · Al ABRIRSE una (`abrirTarjetaHud`), las que ya estaban y la pisan
//     ceden: reciben el evento `ceder` y cada una se cierra o se minimiza
//     con su animación.
//   · Y se VIGILA: si el sitio cambia sin que nadie abra nada (girar el
//     teléfono, las barras del navegador, la letra, una tarjeta que crece),
//     y dos que convivían ahora se pisan, cede la más antigua.
//   · Lo que se abre SOLO (un consejo que sale por su cuenta) nunca le
//     quita el sitio a lo que abrió la persona: si no cabe, cede él. Un
//     consejo automático cerraba las coordenadas que acababas de abrir
//     (medido).
//
// Se compara la caja de MAQUETACIÓN (sin transformaciones), en las dos
// direcciones: al abrirse están a medio crecer y su caja en pantalla aún no
// es la suya.
const vivas = new Set();
const HOLGURA = 2;

function caja(el) {
    let x = 0;
    let y = 0;
    for (let n = el; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return { l: x, t: y, r: x + el.offsetWidth, b: y + el.offsetHeight };
}
const chocan = (a, b) => a.l < b.r - HOLGURA && b.l < a.r - HOLGURA && a.t < b.b - HOLGURA && b.t < a.b - HOLGURA;
const aLaVista = (el) => el.isConnected && el.offsetWidth > 0 && el.offsetHeight > 0 && !el.hasAttribute('data-cediendo');

function ceder(el) {
    vivas.delete(el);
    el.setAttribute('data-cediendo', '');
    el.dispatchEvent(new CustomEvent('ceder'));
}

// La más reciente gana: cada una contra las más antiguas que ella. Primero
// lo que abrió la persona (de la más reciente a la más antigua), después lo
// automático.
function resolver() {
    const lista = [...vivas].filter((el) => {
        if (!el.isConnected) { vivas.delete(el); return false; }
        return aLaVista(el);
    }).sort((a, b) => (Number(a.hasAttribute('data-automatica')) - Number(b.hasAttribute('data-automatica')))
        || (Number(b.dataset.abiertaEn) - Number(a.dataset.abiertaEn)));
    const cajas = lista.map(caja);
    const fuera = new Set();
    for (let i = 0; i < lista.length; i++) {
        if (fuera.has(i)) continue;
        for (let j = i + 1; j < lista.length; j++) {
            if (!fuera.has(j) && chocan(cajas[i], cajas[j])) fuera.add(j);
        }
    }
    for (const j of fuera) ceder(lista[j]);
}

let cuadro = 0;
const pedir = () => { cancelAnimationFrame(cuadro); cuadro = requestAnimationFrame(resolver); };
const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(pedir) : null;
if (typeof window !== 'undefined') {
    window.addEventListener('resize', pedir);
    window.addEventListener('orientationchange', pedir);
}

/** `el` se acaba de abrir (o volvió a abrirse): gana a las que pisa — salvo
 *  que se haya abierto sola (`automatica`): entonces cede ella si pisa a
 *  alguna que abrió la persona. */
export function abrirTarjetaHud(el, { automatica = false } = {}) {
    if (!el) return;
    el.toggleAttribute('data-automatica', automatica);
    el.dataset.abiertaEn = String(performance.now());
    el.removeAttribute('data-cediendo');
    vivas.add(el);
    ro?.observe(el);
    resolver();
}
