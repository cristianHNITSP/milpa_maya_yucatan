/**
 * Las listas de la app. Adaptado de React Bits (AnimatedList) + SwipeRow.
 *
 *     <Lista etiqueta="Documentos">
 *         <Fila icono={documentTextOutline} titulo="Propuesta" detalle="ayer, 141 KB"
 *               onClick={descargar} fin={<Boton…/>}
 *               acciones={[{ id: 'eliminar', label: 'Eliminar', icon: trashOutline, color: 'danger', onSelect }]} />
 *     </Lista>
 *
 * Del AnimatedList se conserva: cada fila ENTRA con escala al verse, la
 * fila bajo el cursor (o con el foco) se resalta, y las flechas recorren la
 * lista. Cambios: el teclado solo con el foco DENTRO de la lista (el
 * original escuchaba toda la ventana y se comía el Tab de la app), la
 * entrada solo la primera vez (no cada vez que se desplaza), tokens, y sin
 * scroll propio salvo que se pida `alto` (entonces con sus degradados).
 *
 * Una `Fila` con `acciones` es una SwipeRow EN PANTALLA TÁCTIL: se desliza
 * para descubrirlas y, deslizada del todo, hace la primera (la de papelera,
 * casi siempre). Con ratón no se desliza: sus controles ya están a la vista.
 */
import { Children, isValidElement, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import SwipeRow from './SwipeRow';
import { animacionesActivas } from '../../utils/movimiento';
import { punteroFino } from '../../utils/puntero';
import './Lista.css';

function Entrada({ children, indice, elegida, onEncima }) {
    const [anim] = useState(animacionesActivas);
    return (
        <motion.li
            className={`lista__item${elegida ? ' lista__item--elegida' : ''}`}
            data-indice={indice}
            onPointerEnter={onEncima}
            onFocusCapture={onEncima}
            initial={anim ? { scale: 0.92, opacity: 0 } : false}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1], delay: Math.min(indice, 8) * 0.03 }}
        >
            {children}
        </motion.li>
    );
}

export default function Lista({ children, etiqueta, className = '', alto, vacia = null }) {
    const [elegida, setElegida] = useState(-1);
    const [bordes, setBordes] = useState({ arriba: 0, abajo: 1 });
    const ref = useRef(null);
    const filas = Children.toArray(children).filter(isValidElement);

    // Flechas: del foco actual a la fila siguiente/anterior (su primer
    // elemento enfocable).
    const alTeclado = (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const items = [...(ref.current?.querySelectorAll(':scope > .lista__item') ?? [])];
        const actual = items.findIndex((li) => li.contains(document.activeElement));
        if (actual < 0) return;
        const sig = e.key === 'ArrowDown' ? Math.min(actual + 1, items.length - 1) : Math.max(actual - 1, 0);
        const destino = items[sig]?.querySelector('button, [href], [tabindex]:not([tabindex="-1"])');
        if (destino) {
            e.preventDefault();
            destino.focus();
            destino.scrollIntoView({ block: 'nearest' });
        }
    };
    const alDesplazar = (e) => {
        const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
        setBordes({
            arriba: Math.min(scrollTop / 50, 1),
            abajo: scrollHeight <= clientHeight ? 0 : Math.min((scrollHeight - scrollTop - clientHeight) / 50, 1),
        });
    };

    if (filas.length === 0 && vacia) return vacia;
    return (
        <div className={`lista ${alto ? 'lista--con-alto' : ''} ${className}`.trim()}>
            <ul
                ref={ref}
                className="lista__filas"
                aria-label={etiqueta}
                style={alto ? { maxHeight: alto } : undefined}
                onScroll={alto ? alDesplazar : undefined}
                onKeyDown={alTeclado}
                onPointerLeave={() => setElegida(-1)}
            >
                {filas.map((f, i) => (
                    <Entrada key={f.key ?? i} indice={i} elegida={elegida === i} onEncima={() => setElegida(i)}>
                        {f}
                    </Entrada>
                ))}
            </ul>
            {alto && (
                <>
                    <span className="lista__degradado lista__degradado--arriba" style={{ opacity: bordes.arriba }} aria-hidden="true" />
                    <span className="lista__degradado lista__degradado--abajo" style={{ opacity: bordes.abajo }} aria-hidden="true" />
                </>
            )}
        </div>
    );
}

/**
 * Una fila. `icono` + `color` (de la paleta) en un círculo tintado, `titulo`,
 * `detalle` (segunda línea), `meta` (a la derecha del título), `fin`
 * (controles al final), `inicio` (una casilla, antes del icono).
 * `onClick` hace la fila entera pulsable. `acciones` → SwipeRow.
 */
export function Fila({
    icono, color = 'primary', titulo, detalle, meta, inicio, fin, onClick, acciones,
    etiqueta, desactivada = false, className = '', children,
}) {
    const [conRaton] = useState(punteroFino);
    const cuerpo = (
        <div className={`fila ${onClick ? 'fila--pulsable' : ''} ${className}`.trim()}>
            {inicio && <span className="fila__inicio" onClick={(e) => e.stopPropagation()}>{inicio}</span>}
            {onClick ? (
                <button type="button" className="fila__principal" onClick={onClick} disabled={desactivada} aria-label={etiqueta}>
                    <Contenido icono={icono} color={color} titulo={titulo} detalle={detalle} meta={meta}>{children}</Contenido>
                </button>
            ) : (
                <div className="fila__principal">
                    <Contenido icono={icono} color={color} titulo={titulo} detalle={detalle} meta={meta}>{children}</Contenido>
                </div>
            )}
            {fin && <span className="fila__fin" onClick={(e) => e.stopPropagation()}>{fin}</span>}
        </div>
    );
    // Con RATÓN, sin deslizar: arrastrar una fila para descubrir sus acciones
    // es un gesto de pantalla táctil (reportado: "en desktop no es común").
    // Las filas ya llevan sus controles a la vista (`fin`, `onClick`).
    if (!acciones?.length || conRaton) return <div className="fila-caja">{cuerpo}</div>;
    return (
        <SwipeRow actions={acciones} label={etiqueta ?? (typeof titulo === 'string' ? titulo : 'Fila')} disabled={desactivada} height={60}>
            {cuerpo}
        </SwipeRow>
    );
}

function Contenido({ icono, color, titulo, detalle, meta, children }) {
    return (
        <>
            {icono && (
                <span className="fila__icono" style={{ '--fila-c': `var(--ion-color-${color})` }} aria-hidden="true">
                    <IonIcon icon={icono} />
                </span>
            )}
            <span className="fila__texto">
                {titulo != null && (
                    <span className="fila__titulo">
                        <span className="fila__titulo-texto">{titulo}</span>
                        {meta != null && <span className="fila__meta">{meta}</span>}
                    </span>
                )}
                {detalle != null && <span className="fila__detalle">{detalle}</span>}
                {children}
            </span>
        </>
    );
}

/** El título de una lista, con su cuenta y sus acciones a la derecha. */
export function CabeceraLista({ titulo, cuenta, children, id }) {
    return (
        <div className="lista-cabecera">
            <h2 className="lista-cabecera__titulo" id={id}>
                {titulo}
                {cuenta != null && <span className="lista-cabecera__cuenta mono">{cuenta}</span>}
            </h2>
            {children && <div className="lista-cabecera__acciones">{children}</div>}
        </div>
    );
}
