/**
 * Tarjetas que se pasan de lado, con un giro 3D al salir. Adaptado de React
 * Bits (Carousel). Para contenido que se lee de uno en uno y no hace falta
 * ver junto: los consejos de riego (HorarioRiego).
 *
 *     <Carousel etiqueta="Consejos" items={[{ id, title, description, icon }]} />
 *
 * Frente al original: el ANCHO lo da su contenedor (el original, 300 px
 * fijos); tokens en vez de hex; iconos de Ionic (sin react-icons); rótulos
 * en español; flechas del teclado; los toques no suben al documento (el
 * gesto del menú lateral de Ionic se los llevaba); con reducir movimiento o
 * gama baja, sin giro ni resorte. `loop` y `autoplay` como el original.
 *
 * Añadidos: `flechas` (‹ › y "2 de 5" para recorrerlas sin arrastrar),
 * `onCambio(i)` (cuál está a la vista: los consejos del mapa resaltan el botón
 * del que habla cada uno), `inicial` (en cuál empieza) y `relleno` (0 para
 * meterlo sin marco dentro de otra tarjeta, con `className="carrusel--plano"`).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useMotionValue, useTransform } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { animacionesActivas } from '../../utils/movimiento';
import './Carousel.css';

const DRAG_BUFFER = 0;
const VELOCITY_THRESHOLD = 500;
const GAP = 16;
const PAD = 16;
const SPRING = { type: 'spring', stiffness: 300, damping: 30 };

function Tarjeta({ item, index, ancho, paso, x, transition, giro }) {
    const range = [-(index + 1) * paso, -index * paso, -(index - 1) * paso];
    const rotateY = useTransform(x, range, giro ? [90, 0, -90] : [0, 0, 0], { clamp: false });
    return (
        <motion.div className="carrusel__item" style={{ width: ancho, rotateY }} transition={transition}>
            {item.icon && (
                <span className="carrusel__icono" aria-hidden="true">
                    <IonIcon icon={item.icon} />
                </span>
            )}
            <div className="carrusel__contenido">
                {item.title && <p className="carrusel__titulo">{item.title}</p>}
                <p className="carrusel__texto">{item.description}</p>
            </div>
        </motion.div>
    );
}

export default function Carousel({
    items = [],
    etiqueta = 'Tarjetas',
    autoplay = false,
    autoplayDelay = 3000,
    pauseOnHover = false,
    loop = false,
    className = '',
    flechas = false,
    onCambio,
    inicial = 0,
    relleno = PAD,
    // El alto del carrusel es el de la tarjeta A LA VISTA (no el de la más
    // alta): sin hueco bajo un texto corto. Va animado (CSS).
    altoActivo = false,
}) {
    const [anim] = useState(animacionesActivas);
    const cajaRef = useRef(null);
    const [anchoCaja, setAnchoCaja] = useState(0);
    useLayoutEffect(() => {
        const el = cajaRef.current;
        if (!el) return undefined;
        const medir = () => setAnchoCaja(el.clientWidth);
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const ancho = Math.max(0, anchoCaja - relleno * 2);
    const paso = ancho + GAP;

    const lista = useMemo(() => {
        if (!loop || items.length === 0) return items;
        return [items[items.length - 1], ...items, items[0]];
    }, [items, loop]);

    const inicio = (loop ? 1 : 0) + Math.max(0, Math.min(inicial, items.length - 1));
    const [pos, setPos] = useState(inicio);
    const x = useMotionValue(0);
    const [encima, setEncima] = useState(false);
    const [saltando, setSaltando] = useState(false);
    const [animando, setAnimando] = useState(false);

    // Otra lista (u otro modo): de vuelta al principio. Ajustado al pintar,
    // no en un efecto.
    const [firma, setFirma] = useState(`${items.length}|${loop}`);
    if (firma !== `${items.length}|${loop}`) {
        setFirma(`${items.length}|${loop}`);
        setPos(inicio);
    }
    const posSegura = loop ? pos : Math.min(pos, Math.max(0, lista.length - 1));

    useEffect(() => {
        if (!autoplay || lista.length <= 1 || (pauseOnHover && encima)) return undefined;
        const t = setInterval(() => setPos((p) => Math.min(p + 1, lista.length - 1)), autoplayDelay);
        return () => clearInterval(t);
    }, [autoplay, autoplayDelay, encima, pauseOnHover, lista.length]);

    // Los toques son del carrusel (ver la cabecera).
    useEffect(() => {
        const el = cajaRef.current;
        const cortar = (e) => e.stopPropagation();
        el.addEventListener('touchstart', cortar, { passive: true });
        el.addEventListener('touchmove', cortar, { passive: true });
        return () => {
            el.removeEventListener('touchstart', cortar);
            el.removeEventListener('touchmove', cortar);
        };
    }, []);

    const transicion = saltando || !anim ? { duration: 0 } : SPRING;

    const alTerminar = () => {
        if (!loop || lista.length <= 1) { setAnimando(false); return; }
        const ultimo = lista.length - 1;
        if (posSegura === ultimo || posSegura === 0) {
            const destino = posSegura === ultimo ? 1 : items.length;
            setSaltando(true);
            setPos(destino);
            x.set(-destino * paso);
            requestAnimationFrame(() => { setSaltando(false); setAnimando(false); });
            return;
        }
        setAnimando(false);
    };

    const alSoltar = (_, info) => {
        const { offset, velocity } = info;
        const dir = offset.x < -DRAG_BUFFER || velocity.x < -VELOCITY_THRESHOLD ? 1
            : offset.x > DRAG_BUFFER || velocity.x > VELOCITY_THRESHOLD ? -1 : 0;
        if (dir === 0) return;
        setPos((p) => Math.max(0, Math.min(p + dir, lista.length - 1)));
    };

    const activa = items.length === 0 ? 0
        : loop ? (posSegura - 1 + items.length) % items.length : Math.min(posSegura, items.length - 1);
    const ir = (i) => setPos(loop ? i + 1 : i);
    const ventanaRef = useRef(null);
    useLayoutEffect(() => {
        const ventana = ventanaRef.current;
        if (!altoActivo || !ventana) return;
        const tarjeta = ventana.querySelectorAll('.carrusel__item')[posSegura];
        if (tarjeta) ventana.style.height = `${tarjeta.offsetHeight}px`;
    });
    const cambioRef = useRef(onCambio);
    useEffect(() => { cambioRef.current = onCambio; });
    useEffect(() => { cambioRef.current?.(activa); }, [activa]);
    const alTeclado = (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); ir(Math.min(activa + 1, items.length - 1)); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); ir(Math.max(activa - 1, 0)); }
    };

    return (
        <div
            ref={cajaRef}
            className={`carrusel ${className}`.trim()}
            role="region"
            aria-roledescription="carrusel"
            aria-label={etiqueta}
            tabIndex={0}
            onKeyDown={alTeclado}
            onMouseEnter={pauseOnHover ? () => setEncima(true) : undefined}
            onMouseLeave={pauseOnHover ? () => setEncima(false) : undefined}
        >
            {ancho > 0 && (
                <div ref={ventanaRef} className={altoActivo ? 'carrusel__ventana' : undefined}>
                <motion.div
                    className="carrusel__pista"
                    drag={animando ? false : 'x'}
                    {...(loop ? {} : { dragConstraints: { left: -paso * Math.max(lista.length - 1, 0), right: 0 } })}
                    style={{
                        width: ancho,
                        gap: `${GAP}px`,
                        perspective: 1000,
                        perspectiveOrigin: `${posSegura * paso + ancho / 2}px 50%`,
                        x,
                    }}
                    onDragEnd={alSoltar}
                    animate={{ x: -(posSegura * paso) }}
                    transition={transicion}
                    onAnimationStart={() => setAnimando(true)}
                    onAnimationComplete={alTerminar}
                >
                    {lista.map((item, i) => (
                        <Tarjeta
                            key={`${item?.id ?? i}-${i}`}
                            item={item}
                            index={i}
                            ancho={ancho}
                            paso={paso}
                            x={x}
                            transition={transicion}
                            giro={anim}
                        />
                    ))}
                </motion.div>
                </div>
            )}
            {items.length > 1 && (
                <div className={`carrusel__puntos${flechas ? ' carrusel__puntos--flechas' : ''}`}>
                    {flechas && (
                        <button type="button" className="carrusel__flecha" aria-label="Anterior"
                                disabled={!loop && activa === 0}
                                onClick={() => ir(loop ? (activa - 1 + items.length) % items.length : Math.max(activa - 1, 0))}>
                            <IonIcon icon={chevronBackOutline} aria-hidden="true" />
                        </button>
                    )}
                    {items.map((_, i) => (
                        <motion.button
                            type="button"
                            key={i}
                            className="carrusel__punto"
                            data-on={activa === i ? '' : undefined}
                            aria-label={`Ir a la tarjeta ${i + 1} de ${items.length}`}
                            aria-current={activa === i}
                            animate={{ scale: activa === i ? 1.2 : 1 }}
                            onClick={() => ir(i)}
                            transition={{ duration: anim ? 0.15 : 0 }}
                        />
                    ))}
                    {flechas && (
                        <>
                            <button type="button" className="carrusel__flecha" aria-label="Siguiente"
                                    disabled={!loop && activa === items.length - 1}
                                    onClick={() => ir(loop ? (activa + 1) % items.length : Math.min(activa + 1, items.length - 1))}>
                                <IonIcon icon={chevronForwardOutline} aria-hidden="true" />
                            </button>
                            <span className="carrusel__cuenta mono" aria-live="polite">{`${activa + 1} de ${items.length}`}</span>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
