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

import { useEffect, useRef, useState } from 'react';

/**
 * La clase de entrada que le toca al panel del segmento `valor`.
 *
 * `orden` es la lista de valores en el orden en que se ven en pantalla — el
 * mismo array que pinta los botones, para que no puedan discrepar.
 *
 * Devuelve `'seg-entra-der'`, `'seg-entra-izq'` o `''` (el primer render, que
 * no viene de ninguna parte y no debe animarse: la pantalla ya está entrando
 * entera).
 */
export function useDireccionSegmento(valor, orden) {
    const anterior = useRef(valor);
    const [clase, setClase] = useState('');

    useEffect(() => {
        const antes = anterior.current;
        anterior.current = valor;
        if (antes === valor) return;

        const i = orden.indexOf(valor);
        const j = orden.indexOf(antes);
        // Un valor que no está en la lista no dice nada del sentido.
        if (i < 0 || j < 0) { setClase(''); return; }
        setClase(i > j ? 'seg-entra-der' : 'seg-entra-izq');
    }, [valor, orden]);

    return clase;
}
