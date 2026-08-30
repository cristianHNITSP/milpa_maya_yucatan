// Los elementos de una lista entran de uno en uno — SIMDES.
//
// `lq-stagger` (theme/liquid-glass.css) hace esto con `:nth-child`, pero solo
// sirve cuando los elementos son hijos DIRECTOS del contenedor con la clase.
// En una `IonList` de verdad no lo son: entre medias hay cabeceras, avisos de
// lista vacía y separadores, así que el `:nth-child` cuenta lo que no debe y
// el escalonado sale desordenado o no sale.
//
// Aquí el retraso se calcula desde el índice del propio `map`, que es el que
// sabe cuál es el primero, el segundo y el tercero de VERDAD.
//
// Los mismos 45 ms y el mismo tope de la hoja de estilos: pasado un punto, el
// retardo no se acumula. Una lista de cuarenta filas con retardo creciente
// tardaría dos segundos en acabar de aparecer, y para entonces ya nadie está
// mirando la animación — está esperando.
const PASO_MS = 45;
const TOPE_MS = 450;

/** El `style` de entrada de la fila `i`. Se pone junto a `className="lq-enter"`. */
export const retrasoEntrada = (i) => ({
    animationDelay: `${Math.min(i * PASO_MS, TOPE_MS)}ms`,
});
