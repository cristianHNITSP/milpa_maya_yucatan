// De qué lado entra el contenido al cambiar de pestaña — SIMDES.
//
// Un segmento es una fila: las pestañas están A LA IZQUIERDA y A LA DERECHA
// unas de otras, y eso es información. Si el contenido siempre entra igual,
// se pierde: el usuario no sabe si avanzó o retrocedió, y dos pestañas
// contiguas se sienten tan lejos como la primera y la última.
//
// Yendo hacia la derecha, lo nuevo entra por la derecha —como si empujara a
// lo anterior fuera—; hacia la izquierda, al revés. Es el mismo gesto que
// hace la navegación de la aplicación al entrar y salir de una pantalla.

import { useState } from 'react';

/**
 * La clase de entrada que le toca al panel del segmento `valor`.
 *
 * `orden` es la lista de valores en el orden en que se ven en pantalla — el
 * mismo array que pinta los botones, para que no puedan discrepar.
 *
 * Devuelve `'seg-entra-der'`, `'seg-entra-izq'` o `''` (el primer render, que
 * no viene de ninguna parte y no debe animarse: la pantalla ya está entrando
 * entera).
 *
 * ── Por qué se calcula EN el render y no en un `useEffect` ──────────────
 *
 * `PanelDeSegmento.jsx` REMONTA su `<div>` (le pone `key={valor}`) para que
 * la animación se reinicie en cada cambio. Un `useEffect` corre DESPUÉS de
 * que ese `<div>` nuevo ya se pintó — así que el primer fotograma del panel
 * recién montado salía con la clase de la transición ANTERIOR (o con
 * ninguna, la primera vez), sin animación de entrada; recién en el
 * fotograma siguiente, cuando el efecto por fin corría, se le añadía la
 * clase correcta — y como `animation: ... both` aplica su estado `from`
 * (opacity:0, desplazado) en cuanto la clase se añade, el contenido que ya
 * se había pintado en su sitio SALTABA de golpe a la posición de partida
 * para recién ahí animarse de vuelta. Tres posiciones visibles en vez de
 * una sola animación fluida — reportado tal cual: "los encabezados
 * parpadean de posición, empiezan en una, terminan en otra, y el
 * intermedio también".
 *
 * Calculándolo aquí, en el CUERPO del render, el valor ya está listo en la
 * MISMA pasada en que `valor` cambia, que es la misma pasada en que el
 * `<div>` nuevo se crea. Su primer pintado ya lleva la clase correcta desde
 * el primer fotograma.
 *
 * `setState` DENTRO del cuerpo del render (no en un efecto) es el patrón
 * oficial de React para esto — "Adjusting state when a prop changes" en la
 * documentación—: llamarlo así, condicionado a que el valor haya cambiado,
 * hace que React reinicie el render ahí mismo con el estado nuevo ANTES de
 * pintar, sin el fotograma de más que sí tiene un `useEffect`. No sirve un
 * ref para esto: la regla `react-hooks/refs` del proyecto prohíbe leer o
 * escribir refs durante el render (rompe con el Compilador de React), así
 * que el valor "recordado" tiene que ser estado, no un ref.
 */
export function useDireccionSegmento(valor, orden) {
    const [antes, setAntes] = useState(valor);
    const [clase, setClase] = useState('');

    if (antes !== valor) {
        const i = orden.indexOf(valor);
        const j = orden.indexOf(antes);
        setAntes(valor);
        // Un valor que no está en la lista no dice nada del sentido.
        setClase((i < 0 || j < 0) ? '' : (i > j ? 'seg-entra-der' : 'seg-entra-izq'));
    }

    return clase;
}
