// El menú contextual del navegador NO sale al girar la cámara con el botón
// derecho (reportado: "intento girar la cámara y se abre el menú del
// navegador, el gesto se pierde").
//
// MapLibre solo lo evita sobre su lienzo. El menú salía:
//   · empezando el gesto sobre algo de DENTRO del mapa que no es el lienzo
//     (el globo de un gotero, un rótulo, una banderita), y
//   · en Windows, donde el menú sale al SOLTAR, terminándolo encima de lo
//     que haya debajo (la tarjeta de consejos, un aviso, la franja).
// Con el menú abierto el navegador se queda el ratón y el gesto se corta a
// medias (la tarjeta de consejos se quedaba vacía a medio animar).
//
// Se queda el menú en los campos de texto (pegar, corregir).

let gestoDesdeElMapa = false;
let soltadoEn = 0;

const esCampo = (el) => el?.closest?.('input, textarea, [contenteditable="true"]');

export function sinMenuAlGirar() {
    const alBajar = (e) => {
        soltadoEn = 0;
        if (e.button === 0) { gestoDesdeElMapa = false; return; }
        gestoDesdeElMapa = Boolean(e.target?.closest?.('.maplibregl-map'));
    };
    // El gesto sigue "vivo" hasta un momento después de soltar: en Windows
    // el menú llega DESPUÉS del `pointerup` (en Linux, al bajar).
    const alSoltar = (e) => { if (e.button !== 0) soltadoEn = performance.now(); };
    const alMenu = (e) => {
        if (esCampo(e.target)) return;
        const vivo = gestoDesdeElMapa && (!soltadoEn || performance.now() - soltadoEn < 400);
        if (vivo || e.target?.closest?.('.maplibregl-map')) e.preventDefault();
    };
    window.addEventListener('pointerup', alSoltar, true);
    window.addEventListener('pointerdown', alBajar, true);
    window.addEventListener('contextmenu', alMenu, true);
    return () => {
        window.removeEventListener('pointerup', alSoltar, true);
        window.removeEventListener('pointerdown', alBajar, true);
        window.removeEventListener('contextmenu', alMenu, true);
    };
}
