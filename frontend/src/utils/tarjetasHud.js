// Las tarjetas de arriba del mapa que pueden PISARSE: en el teléfono, la de
// consejos (GotaAyuda) cae justo encima de la del punto (CoordinateChips).
// Gana la más reciente: al abrirse una, la otra se cierra con su animación
// (pedido: "si chocan, que se cierre la más antigua"). Cada una lleva
// `data-tarjeta-hud` y escucha el evento `ceder`.
//
// Solo se compara lo HORIZONTAL y por maquetación (sin transformaciones):
// las dos viven en la franja de arriba y bajan desde ahí, y al abrirse están
// a medio crecer (la caja en pantalla aún no es la suya). En escritorio una
// va a cada lado y no se tocan.
function franja(el) {
    const izq = (el.offsetParent?.getBoundingClientRect().left ?? 0) + el.offsetLeft;
    return [izq, izq + el.offsetWidth];
}

export function abrirTarjetaHud(el) {
    const [a0, a1] = franja(el);
    for (const otra of document.querySelectorAll('[data-tarjeta-hud]')) {
        if (otra === el || !otra.offsetWidth) continue;
        const [b0, b1] = franja(otra);
        if (a0 < b1 && b0 < a1) otra.dispatchEvent(new CustomEvent('ceder'));
    }
}
