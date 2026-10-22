/**
 * «Guía»: lo que queda de una guía OCULTA (botón «Ocultar» de la burbuja).
 * Tocarla la vuelve a mostrar. Llama la atención para que se sepa a dónde se
 * fue (pedido: "que aun oculta llame la atención, por si el usuario no vio
 * dónde se fue"): entra VOLANDO desde donde estaba la burbuja, dice
 * «¡Aquí estoy!» y cada tanto da un saltito.
 *
 * `ranura`: dónde montarla (la fila de botones del mapa del asistente); sin
 * ella, fija arriba a la derecha. `arriba`: pegada al borde de arriba (el tutorial
 * del trazo, donde no hay cabecera de modal debajo de la que librarse). `desde`: el centro de la burbuja al ocultarse.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Mascota from './Mascota';
import { animacionesActivas } from '../utils/movimiento';

// El globo «¡Aquí estoy!» se queda hasta que se toque la pantalla (tope 15 s).
// Se iba solo a los 4.5 s y parecía que lo borraba la captura de pantalla
// (reportado).
const GLOBO_TOPE_MS = 15000;

export default function PastillaGuia({ ranura = null, desde = null, arriba = false, onMostrar }) {
    const ref = useRef(null);
    const [globo, setGlobo] = useState(true);
    const [saliendo, setSaliendo] = useState(false);
    useEffect(() => {
        if (!globo || saliendo) return undefined;
        const irse = () => (animacionesActivas() ? setSaliendo(true) : setGlobo(false));
        // El toque que trae de vuelta la guía también cuenta: después del
        // primer cuadro, para no recoger el que la ocultó.
        const r = setTimeout(() => window.addEventListener('pointerdown', irse, { capture: true, once: true }), 400);
        const tope = setTimeout(irse, GLOBO_TOPE_MS);
        return () => { clearTimeout(r); clearTimeout(tope); window.removeEventListener('pointerdown', irse, { capture: true }); };
    }, [globo, saliendo]);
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
            className={`tutorial-ver-guia${enFila ? '' : ranura ? ' tutorial-ver-guia--suelta' : ' tutorial-ver-guia--fija'}${arriba && !ranura ? ' tutorial-ver-guia--arriba' : ''}`}
            aria-label="Ver la guía"
            title="Ver la guía"
            onClick={onMostrar}
        >
            <Mascota animo="saludo" tam={26} />
            Guía
            {globo && (
                <span className={`tutorial-ver-guia__globo${saliendo ? ' tutorial-ver-guia__globo--sale' : ''}`}
                      onAnimationEnd={() => { if (saliendo) setGlobo(false); }}>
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
