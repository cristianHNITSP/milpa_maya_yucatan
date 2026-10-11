/**
 * La mano (en el teléfono) o el cursor (con ratón) que ENSEÑA un gesto en
 * vivo: tocar, arrastrar, acercar o señalar. La usan el tutorial del trazo
 * (TutorialTrazo.jsx) y la guía del asistente (GuiaAsistente.jsx).
 *
 * `objetivo()` se llama en cada cuadro y dice dónde y qué:
 * `{ punto: { x, y }, gesto }` en coordenadas de la pantalla, o `null` (se
 * esconde). La posición se escribe en `transform`; el gesto, en
 * `data-gesto` (ManoGuia.css lo anima). Ninguna librería anima gestos: por
 * eso es nuestra.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { esTactil } from '../utils/manoGuia';
import './ManoGuia.css';

export default function ManoGuia({ objetivo }) {
    const [tactil] = useState(esTactil);
    const manoRef = useRef(null);
    const objetivoRef = useRef(objetivo);
    useLayoutEffect(() => { objetivoRef.current = objetivo; });

    useEffect(() => {
        const mano = manoRef.current;
        if (!mano) return undefined;
        let raf = 0;
        // Un objetivo que se pierde un instante (la pieza re-renderizándose)
        // no apaga la mano: se escondía y volvía, parpadeando (reportado).
        let vistoEn = 0;
        const vuelta = (t) => {
            const o = objetivoRef.current?.(t);
            mano.dataset.gesto = o?.gesto ?? 'tocar';
            if (o?.punto) vistoEn = t;
            mano.style.opacity = o?.punto || t - vistoEn < 350 ? '1' : '0';
            if (o?.punto) {
                mano.style.transform = `translate3d(${Math.round(o.punto.x)}px, ${Math.round(o.punto.y)}px, 0)`;
                // La burbuja (driver.js) no puede tapar lo que la mano
                // señala: si lo tapa, se va a la otra mitad de la pantalla
                // (tapaba la opción del riego; medido).
                const pop = document.querySelector('.driver-popover');
                const r = pop?.getBoundingClientRect();
                const holgura = 28;
                // (Señalando un botón DE la burbuja, nada que apartar: se
                // movía cada cuadro de arriba abajo, parpadeando.)
                if (!o.enBurbuja && r?.width && o.punto.x > r.left - holgura && o.punto.x < r.right + holgura
                    && o.punto.y > r.top - holgura && o.punto.y < r.bottom + holgura) {
                    const abajo = o.punto.y < window.innerHeight / 2;
                    pop.classList.toggle('tutorial-pop--abajo', abajo);
                    pop.classList.toggle('tutorial-pop--arriba', !abajo);
                }
            }
            raf = requestAnimationFrame(vuelta);
        };
        raf = requestAnimationFrame(vuelta);
        return () => cancelAnimationFrame(raf);
    }, []);

    return createPortal(
        <div ref={manoRef} className={`mano-guia mano-guia--${tactil ? 'mano' : 'raton'}`} aria-hidden="true">
            <div className="mano-guia__onda" />
            <div className="mano-guia__mueve">
                {tactil ? (
                    // Una mano que señala con el índice; la punta del dedo
                    // queda justo en el punto.
                    <svg className="mano-guia__dibujo" viewBox="0 0 40 52" width="40" height="52">
                        <path d="M14 4.5a3.5 3.5 0 0 1 7 0V22l2-.6V18a3.2 3.2 0 0 1 6.4 0v4.6l1.6-.3a3.1 3.1 0 0 1 6 1.2v12.2c0 8-5.4 13.8-12.6 13.8h-2.8c-4.6 0-7.6-2.2-10-6.2L4.6 33a3.2 3.2 0 0 1 5.2-3.6L14 34z" />
                    </svg>
                ) : (
                    <svg className="mano-guia__dibujo" viewBox="0 0 24 30" width="31" height="39">
                        <path d="M2 2v22l6-5.6 3.8 8.6 4-1.8-3.8-8.4H20z" />
                    </svg>
                )}
                {/* Acercar: dos dedos que se abren (o la rueda del ratón). */}
                <span className="mano-guia__dedo mano-guia__dedo--a" />
                <span className="mano-guia__dedo mano-guia__dedo--b" />
            </div>
        </div>,
        document.body,
    );
}
