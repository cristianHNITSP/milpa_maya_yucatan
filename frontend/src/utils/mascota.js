// La mascota de SIMDES: la HOJA del logo (Ionicons `leaf-outline`, el mismo
// glifo de favicon.svg y de «Acerca de») con carita. Acompaña los avisos y
// la ayuda con una expresión según cómo va la cosa (pedido: "una carita
// dentro de una hoja con expresiones: triste, preocupado, feliz… según las
// circunstancias del proyecto y cómo va recomendando").
//
// Como TEXTO SVG y no como componente: la usan también las burbujas de
// driver.js, que se arman con DOM a mano (ver `conMascota` en manoGuia.js).
// El componente React (components/Mascota.jsx) envuelve esto mismo.
// Colores por variables (`--mascota-*`, Mascota.css): sigue al tema.

/** Las expresiones posibles. */
export const ANIMOS = ['feliz', 'contento', 'pensativo', 'preocupado', 'triste', 'sorprendido', 'saludo'];

// Boca, cejas y ojos de cada una (coordenadas del viewBox 0 0 64 64; la
// cara va centrada en la hoja, hacia (30, 34)).
const CARAS = {
    feliz: { boca: 'M24 38 Q30 45 36 38', mejillas: true },
    contento: { boca: 'M25 39 Q30 42.5 35 39' },
    saludo: { boca: 'M24 38 Q30 45 36 38', mejillas: true, guino: true },
    pensativo: { boca: 'M26 40 H33', ojosArriba: true, cejas: 'M22 27 L27 26 M33 25.5 L38 27' },
    preocupado: { boca: 'M24.5 41 q2.75 -2.4 5.5 0 t5.5 0', cejas: 'M22 28 L27 26 M33 26 L38 28' },
    triste: { boca: 'M24 42 Q30 36.5 36 42', cejas: 'M22 28.5 L27 26.5 M33 26.5 L38 28.5', lagrima: true },
    sorprendido: { boca: null, bocaO: true, cejas: 'M22 25.5 Q24.5 24 27 25.5 M33 25.5 Q35.5 24 38 25.5' },
};

// Cuánto dura cada movimiento (ms): la respiración de siempre y el gesto de
// cada ánimo (sin gesto: solo respira). Aquí y no en el CSS porque con ellas
// se calcula la FASE (abajo).
const DURACION = { base: 3200, feliz: 1600, saludo: 1600, preocupado: 2400, triste: 3400, pensativo: 3600 };

// Los movimientos van con el RELOJ DE LA PÁGINA (retraso negativo = ya va
// por ahí): cada vez que la mascota se vuelve a crear —cambia de cara, sale
// una burbuja nueva de la guía, otro consejo, o React rehace el SVG— sigue
// donde iba en vez de empezar de cero (reportado: "al pasar el mouse o al
// transformarse, la animación muere y se reinicia").
const fase = (ms) => `animation-duration:${ms}ms;animation-delay:-${Math.round(performance.now() % ms)}ms`;

/** El SVG (texto) de la mascota con esa expresión. */
export function mascotaSVG(animo = 'contento') {
    const c = CARAS[animo] ?? CARAS.contento;
    const ojoY = c.ojosArriba ? 30.5 : 32;
    const dy = c.ojosArriba ? -0.8 : 0.4;
    // Ojos: blanco con su pupila (sobre el verde, una tinta oscura no se
    // leía). El guiño, un arco.
    const ojo = (x) => `<ellipse cx="${x}" cy="${ojoY}" rx="2.6" ry="3.1" class="mascota__blanco"/>`
        + `<circle cx="${x + 0.3}" cy="${ojoY + dy}" r="1.5" class="mascota__ojo"/>`;
    const ojos = c.guino ? `${ojo(24.5)}<path d="M33 ${ojoY} q2.5 -2.4 5 0" class="mascota__trazo"/>` : ojo(24.5) + ojo(35.5);
    const cara = ojos
        + (c.cejas ? `<path d="${c.cejas}" class="mascota__trazo"/>` : '')
        + (c.mejillas ? '<circle cx="20" cy="37" r="2.4" class="mascota__mejilla"/><circle cx="40" cy="37" r="2.4" class="mascota__mejilla"/>' : '')
        + (c.boca ? `<path d="${c.boca}" class="mascota__trazo"/>` : '')
        + (c.bocaO ? '<ellipse cx="30" cy="40" rx="2.6" ry="3.2" class="mascota__boca-o"/>' : '')
        + (c.lagrima ? '<path d="M38.5 35 q-1.6 2.6 0 3.6 q1.6 -1 0 -3.6Z" class="mascota__lagrima"/>' : '');
    // La respiración en el SVG y el gesto del ánimo en el cuerpo (un <g>):
    // al cambiar de cara la respiración no se corta.
    const gesto = DURACION[animo] ? ` style="${fase(DURACION[animo])}"` : '';
    return `<svg class="mascota mascota--${animo}" style="${fase(DURACION.base)}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">`
        + `<g class="mascota__cuerpo"${gesto}>`
        // La hoja (leaf-outline de Ionicons, el del logo), rellena; la vena,
        // solo su arranque (atravesaba la cara).
        + '<g transform="translate(4,4) scale(0.1094)">'
        + '<path class="mascota__hoja" d="M321.89 171.42C233 114 141 155.22 56 65.22c-19.8-21-8.3 235.5 98.1 332.7 77.79 71 197.9 63.08 238.4-5.92s18.28-163.17-70.61-220.58"/>'
        + '<path class="mascota__vena" d="M380 345c30 20 55 40 85 55"/>'
        + '</g>'
        // La cara, más grande y en el cuerpo de la hoja.
        + `<g transform="translate(-14.5 -10) scale(1.38)">${cara}</g>`
        + '</g></svg>';
}

/** Qué cara pone ante un estado de aviso o de ayuda. */
export const animoDe = (estado) => ({
    success: 'feliz', ok: 'feliz', listo: 'feliz',
    error: 'triste', danger: 'triste',
    warning: 'preocupado', trabado: 'preocupado',
    info: 'pensativo', consejo: 'pensativo', cargando: 'pensativo',
})[estado] ?? 'contento';
