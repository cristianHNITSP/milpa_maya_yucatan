/**
 * «Guía»: lo que queda de una guía OCULTA (botón «Ocultar» de la burbuja).
 * Tocarla la vuelve a mostrar. Llama la atención para que se sepa a dónde se
 * fue (pedido: "que aun oculta llame la atención, por si el usuario no vio
 * dónde se fue"): entra VOLANDO desde donde estaba la burbuja, dice
 * «¡Aquí estoy!» y cada tanto da un saltito.
 *
 * `ranura`: dónde montarla (la fila de botones del mapa del asistente); sin
 * ella, fija arriba a la derecha. `desde`: el centro de la burbuja al ocultarse.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Mascota from './Mascota';
import { animacionesActivas } from '../utils/movimiento';

export default function PastillaGuia({ ranura = null, desde = null, onMostrar }) {
    const ref = useRef(null);
    const [globo, setGlobo] = useState(true);
    // El vuelo: de la burbuja a su sitio, encogiéndose.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !desde || !animacionesActivas()) return;
        const r = el.getBoundingClientRect();
        const dx = desde.x - (r.left + r.width / 2);
        const dy = desde.y - (r.top + r.height / 2);
        el.animate(
            [{ translate: `${dx}px ${dy}px`, scale: '2.4', opacity: 0.3 }, { translate: '0px 0px', scale: '1', opacity: 1 }],
            { duration: 560, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.15)' },
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al aparecer
    }, []);
    const enFila = ranura?.classList.contains('pintor__controles-capa');
    const boton = (
        <button
            ref={ref}
            type="button"
            className={`tutorial-ver-guia${enFila ? '' : ranura ? ' tutorial-ver-guia--suelta' : ' tutorial-ver-guia--fija'}`}
            aria-label="Ver la guía"
            title="Ver la guía"
            onClick={onMostrar}
        >
            <Mascota animo="saludo" tam={26} />
            Guía
            {globo && (
                <span className="tutorial-ver-guia__globo" onAnimationEnd={() => setGlobo(false)}>
                    ¡Aquí estoy! Tócame para volver
                </span>
            )}
        </button>
    );
    // Sin ranura, en el BODY (como las burbujas de la guía): dentro de la
    // página quedaba DEBAJO de las hojas de Ionic (su velo la tapaba y no se
    // podía tocar con «Tamaño» abierto).
    return createPortal(boton, ranura ?? document.body);
}
