// Iconos de cultivo — SIMDES.
//
// Eran emojis (🌽 🎃 🫘 🌱). Un emoji lo dibuja el SISTEMA: en Android sale
// una calabaza, en Windows otra, en un Linux sin fuente de color un cuadro
// vacío, y el frijol (🫘) ni siquiera existe en sistemas de antes de 2022.
// La misma parcela se veía distinta en cada aparato. Estos son dibujos
// propios, en SVG, con la paleta mate de la app: iguales en todas partes.
//
// El catálogo (`parcelas.cultivo`) no trae icono —solo nombre, color y Kc—,
// así que se elige por palabra clave del nombre, como antes. Un cultivo que
// no encaje con ninguna cae al brote genérico: no hay "sin icono".
//
// Rejilla de 24×24, trazo de 0.8, sombra de color propia en cada figura.

const DIBUJOS = {
    maiz:
        '<path d="M12 2.5c2.9 0 4.6 3.6 4.6 8.3S14.9 20 12 20s-4.6-4.5-4.6-9.2S9.1 2.5 12 2.5z" fill="#E9B949" stroke="#A97A17" stroke-width=".8"/>'
        + '<path d="M9.2 6.8h5.6M8.6 9.8h6.8M8.6 12.8h6.8M9.2 15.8h5.6M12 3.2v16" fill="none" stroke="#C48E1F" stroke-width=".7"/>'
        + '<path d="M12 21.6C8 21 5.3 17 5 11.5c2.3 2 4 4.9 5 8.2z" fill="#6C9A48" stroke="#4F7433" stroke-width=".8" stroke-linejoin="round"/>'
        + '<path d="M12 21.6c4-.6 6.7-4.6 7-10.1-2.3 2-4 4.9-5 8.2z" fill="#7DA652" stroke="#4F7433" stroke-width=".8" stroke-linejoin="round"/>',
    calabaza:
        '<path d="M12 7.2c-1.2-.8-3.1-.9-4.6 0C4.8 8.6 3.6 11.3 3.8 14c.3 3.6 2.9 6 5.6 6 1 0 1.8-.3 2.6-.8.8.5 1.6.8 2.6.8 2.7 0 5.3-2.4 5.6-6 .2-2.7-1-5.4-3.6-6.8-1.5-.9-3.4-.8-4.6 0z" fill="#E0822E" stroke="#A4561A" stroke-width=".8"/>'
        + '<path d="M12 7.4v11.8M8.3 8.2c-1.6 2.9-1.6 8.3.6 11.4M15.7 8.2c1.6 2.9 1.6 8.3-.6 11.4" fill="none" stroke="#B9621E" stroke-width=".8"/>'
        + '<path d="M11.3 7.4c-.2-2 .3-3.6 1.8-4.6l.9.9c-1 .8-1.3 2.1-1.2 3.7z" fill="#5E7F3A"/>'
        + '<path d="M13.6 4.4c1.6-.9 3.5-.6 4.5.8-1.6.9-3.4.7-4.5-.8z" fill="#7DA652"/>',
    frijol:
        '<path d="M6.2 5.5c2.6-1.6 6-.4 6.6 2.4.4 1.8-.8 2.8-.3 4.4.6 2-.5 4.3-3 4.8-3 .6-5.8-2-6.2-5.3-.3-2.6.7-5 2.9-6.3z" fill="#8E3B2E" stroke="#5E2219" stroke-width=".8"/>'
        + '<path d="M13.4 10.2c2.4-1.5 5.8-.6 6.7 2.1.6 1.7-.5 2.8 0 4.3.6 1.9-.4 4-2.8 4.6-2.9.7-5.8-1.6-6.3-4.7-.4-2.4.4-5 2.4-6.3z" fill="#A8483A" stroke="#5E2219" stroke-width=".8"/>'
        + '<path d="M6 8.2c.8-1 2-1.4 3.1-1.2M13.2 12.6c.8-.9 2-1.2 3-1" fill="none" stroke="#FFF" stroke-opacity=".55" stroke-width=".9" stroke-linecap="round"/>'
        + '<path d="M9.5 11.4c.6.4 1.1.3 1.5-.2M16.7 16c.6.4 1.1.3 1.5-.2" fill="none" stroke="#F1E3D3" stroke-width=".9" stroke-linecap="round"/>',
    chile:
        '<path d="M12 7.5c3.6 0 5.6 2.4 5.3 5.8-.2 2.6-1.8 4.3-3.2 5.8-.9 1-1.5 2.1-2.1 2.4-.6-.3-1.2-1.4-2.1-2.4-1.4-1.5-3-3.2-3.2-5.8C6.4 9.9 8.4 7.5 12 7.5z" fill="#E4632A" stroke="#A33C1F" stroke-width=".8"/>'
        + '<path d="M12 8v12.8M9.2 8.8c-.9 3-.5 6.5 1.3 9.3M14.8 8.8c.9 3 .5 6.5-1.3 9.3" fill="none" stroke="#C44F20" stroke-width=".7"/>'
        + '<path d="M8.6 8.3c1-1.3 2.2-1.7 3.4-1.7s2.4.4 3.4 1.7c-1 .5-2.2.7-3.4.7s-2.4-.2-3.4-.7z" fill="#5E7F3A"/>'
        + '<path d="M12 6.8c0-1.6.6-3 1.9-3.9" fill="none" stroke="#5E7F3A" stroke-width="1.3" stroke-linecap="round"/>'
        + '<path d="M9.6 11c.2-.9.7-1.5 1.3-1.8" fill="none" stroke="#FFF" stroke-opacity=".5" stroke-width=".9" stroke-linecap="round"/>',
    frutales:
        '<path d="M11 14h2v7h-2z" fill="#7A5433"/>'
        + '<path d="M12 3c3 0 5 2 5.2 4.4 1.8.6 2.9 2.2 2.8 4.1-.2 2.4-2.2 4.1-4.6 4H8.6C6.2 15.6 4.2 13.9 4 11.5c-.1-1.9 1-3.5 2.8-4.1C7 5 9 3 12 3z" fill="#6C9A48" stroke="#4F7433" stroke-width=".8"/>'
        + '<g fill="#E9A13B" stroke="#B8741F" stroke-width=".5"><circle cx="9" cy="9.5" r="1.3"/><circle cx="14.8" cy="8" r="1.3"/><circle cx="15.8" cy="12.6" r="1.3"/><circle cx="10.4" cy="13" r="1.3"/></g>',
    hortalizas:
        '<path d="M12 7c4.3 0 7.3 2.8 7.3 6.4S16.3 20.5 12 20.5 4.7 17 4.7 13.4 7.7 7 12 7z" fill="#D2483A" stroke="#932C22" stroke-width=".8"/>'
        + '<path d="M12 7.6 10 5.8l-.3 2.4-2.4.2 1.9 1.4 2.8-.9 2.8.9 1.9-1.4-2.4-.2-.3-2.4z" fill="#5E7F3A"/>'
        + '<path d="M12 7.4V4" fill="none" stroke="#5E7F3A" stroke-width="1.2" stroke-linecap="round"/>'
        + '<path d="M7.8 12c.4-1.4 1.4-2.4 2.6-2.8" fill="none" stroke="#FFF" stroke-opacity=".5" stroke-width="1" stroke-linecap="round"/>',
    pastizal:
        '<path d="M4 20.5c1.2-4 1.6-8 1-12.5 2 3.4 2.8 7.8 2.6 12.5zM8.6 20.5c.2-5.6 1.4-10.3 3.8-14.5.4 5-.4 9.8-1.8 14.5zM12.4 20.5c1-4.2 3-7.6 6-10.2-.8 3.7-2.4 7.2-4.2 10.2zM16.2 20.5c1.2-2.8 2.8-4.9 4.4-6.2-.3 2.4-1.2 4.4-2.4 6.2z" fill="#7DA652" stroke="#4F7433" stroke-width=".8" stroke-linejoin="round"/>'
        + '<path d="M3 20.6h18" fill="none" stroke="#8A6B45" stroke-width="1.2" stroke-linecap="round"/>',
    brote:
        '<path d="M12 21v-8" fill="none" stroke="#4F7433" stroke-width="1.4" stroke-linecap="round"/>'
        + '<path d="M12 13.5C11.8 9.8 9.2 7.3 5 7.4c.2 3.8 2.9 6.2 7 6.1z" fill="#7DA652" stroke="#4F7433" stroke-width=".8"/>'
        + '<path d="M12 11.6c.3-3.4 2.7-5.8 6.6-5.8-.1 3.5-2.6 5.8-6.6 5.8z" fill="#6C9A48" stroke="#4F7433" stroke-width=".8"/>'
        + '<path d="M8.5 21h7" fill="none" stroke="#8A6B45" stroke-width="1.2" stroke-linecap="round"/>',
};

const REGLAS = [
    [/ma[ií]z|milpa|elote/i, 'maiz'],
    [/calabaza|calabac/i, 'calabaza'],
    [/frijol|fr[ée]jol|ib[ée]s/i, 'frijol'],
    [/chile|habanero|aj[ií]/i, 'chile'],
    [/frutal|c[ií]tric|naranj|lim[oó]n|mango/i, 'frutales'],
    [/hortaliza|tomate|jitomate|verdura/i, 'hortalizas'],
    [/pasto|pastizal|forraje/i, 'pastizal'],
];

/** Qué dibujo le toca a un cultivo por su nombre. `null` sin nombre. */
export function claveIconoCultivo(nombre) {
    if (!nombre || typeof nombre !== 'string') return null;
    return REGLAS.find(([patron]) => patron.test(nombre))?.[1] ?? 'brote';
}

/** El SVG listo para insertar. Los dibujos son constantes de este módulo:
 *  el nombre del cultivo solo elige cuál, nunca entra en el marcado. */
export function svgDeCultivo(nombre, tam = 18) {
    const clave = claveIconoCultivo(nombre);
    if (!clave) return null;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${Number(tam)}" height="${Number(tam)}" aria-hidden="true" focusable="false">${DIBUJOS[clave]}</svg>`;
}
