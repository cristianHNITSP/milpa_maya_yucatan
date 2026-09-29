// ¿El puntero principal es un RATÓN (o un trackpad)? Decide qué gestos
// tienen sentido: deslizar una fila o un control es de pantalla táctil; con
// ratón, arrastrar para descubrir una acción no se le ocurre a nadie
// (reportado: "en desktop no es común usar ese tipo de gesto"). Un portátil
// con pantalla táctil cuenta como ratón: es su puntero principal.
export const punteroFino = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
