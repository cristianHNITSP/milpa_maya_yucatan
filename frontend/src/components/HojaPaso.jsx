/**
 * Lo que un paso del asistente tiene "de más" (guía, ajustes, el riego, la
 * distancia al pozo), en táctil: una HOJA nativa que sube desde abajo con su
 * tirador, y no un panel flotando sobre el mapa. Pedido: "prefiero que sean
 * modales que se abren en vez de paneles flotantes" — los flotantes se
 * descolocaban (columnas que desbordaban, filas que se tapaban).
 *
 *     <BarraHoja titulo="Riego" resumen="Elige cómo riegas" onClick={abrir} />
 *     <HojaPaso abierta={abierta} onCerrar={cerrar} titulo="Cómo riegas">…</HojaPaso>
 *
 * Mide lo que mide su contenido (con tope) y deja el mapa a la vista y
 * tocable, sin velo: lo que se elige se ve aplicarse encima.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { IonIcon, IonModal } from '@ionic/react';
import { chevronUp } from 'ionicons/icons';
import { animacionesActivas } from '../utils/movimiento';
import Cabecera from './bits/Cabecera';
import Boton from './bits/Boton';
import './HojaPaso.css';

// ── El alto de la hoja, sin saltos ──────────────────────────────────────
// La hoja mide lo que su contenido, y el contenido cambia con lo que se
// elige (sale "Así queda", se va un aviso, aparece una sección): la hoja
// saltaba de tamaño de golpe y se leía como un parpadeo (reportado: "cambia
// tan bruscamente de tamaño que me resulta incómodo"). Aquí se mide lo de
// dentro y el alto va hacia la medida nueva con un resorte.
//
// `ancho`: también el ancho (la lectura del mapa en escritorio, que es un
// renglón de `max-content`: "Buscando…" → el nombre del lugar la estiraba de
// golpe). Lo de dentro debe medir su ancho propio (`width: max-content`), no
// el del contenedor. `ancho === false` lo devuelve a `auto`.
export function AltoSuave({ children, className = 'hoja-paso__alto', ancho }) {
    const dentroRef = useRef(null);
    // `n`: cuántas medidas van. La PRIMERA se fija sin animar: deja el alto
    // escrito en píxeles; sin eso, al encoger el resorte arrancaba de "auto"
    // —que ya era el alto nuevo— y la hoja saltaba igual (medido).
    const [medida, setMedida] = useState({ alto: null, ancho: null, n: 0 });
    useLayoutEffect(() => {
        const el = dentroRef.current;
        if (!el) return undefined;
        const medir = () => setMedida((m) => (m.alto === el.offsetHeight && m.ancho === el.offsetWidth
            ? m : { alto: el.offsetHeight, ancho: el.offsetWidth, n: m.n + 1 }));
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const animar = animacionesActivas();
    return (
        <motion.div
            className={className}
            initial={false}
            animate={medida.alto == null ? undefined : {
                height: medida.alto,
                ...(ancho ? { width: medida.ancho } : ancho === false ? { width: 'auto' } : null),
            }}
            transition={animar && medida.n > 1 ? { type: 'spring', stiffness: 380, damping: 38 } : { duration: 0 }}
        >
            {/* `flow-root`: contiene los márgenes de lo de dentro. Sin él,
                el margen de arriba del primer hijo (y el de abajo del último)
                se salían de la caja medida y el final quedaba recortado
                (las frases del diagrama del sistema; medido). */}
            <div ref={dentroRef} style={{ display: 'flow-root' }}>{children}</div>
        </motion.div>
    );
}

// `bloqueaFondo`: con velo (lo de detrás no se toca y tocarlo cierra la
// hoja). Para las que NO se trabajan junto al mapa: con «Tamaño» abierto se
// seguían marcando esquinas detrás (reportado).
export function HojaPaso({ abierta, onCerrar, titulo, children, bloqueaFondo = false }) {
    // Altura AUTOMÁTICA (el patrón de "auto height sheet" de Ionic: un solo
    // punto de parada en 1 y `--height: auto`): mide lo que mide su contenido,
    // con tope en HojaPaso.css. Con puntos fijos (0.55) unas se quedaban
    // cortas y había que subirlas a mano (reportado).
    return (
        <IonModal
            isOpen={abierta}
            onDidDismiss={onCerrar}
            className="hoja-paso"
            breakpoints={[0, 1]}
            initialBreakpoint={1}
            // Sin velo: el mapa de detrás se sigue viendo y tocando (salvo
            // `bloqueaFondo`).
            backdropBreakpoint={bloqueaFondo ? 0 : 1}
            expandToScroll={false}
            handle
        >
            <div className="hoja-paso__pagina">
                <Cabecera variante="hoja" titulo={titulo}
                    fin={<Boton variante="claro" onClick={onCerrar}>Listo</Boton>} />
                <div className="hoja-paso__contenido"><AltoSuave>{children}</AltoSuave></div>
            </div>
        </IonModal>
    );
}

// La hoja MINIMIZADA: una barra al pie con lo que falta o lo elegido. Tocarla
// abre la hoja (con su animación nativa).
export function BarraHoja({ icono, titulo, resumen, tono = 'normal', onClick }) {
    return (
        <button type="button" className={`barra-hoja barra-hoja--${tono}`} onClick={onClick} aria-haspopup="dialog">
            {icono && <IonIcon className="barra-hoja__icono" icon={icono} aria-hidden="true" />}
            <span className="barra-hoja__textos">
                <span className="barra-hoja__titulo">{titulo}</span>
                {resumen && <span className="barra-hoja__resumen">{resumen}</span>}
            </span>
            <IonIcon className="barra-hoja__abrir" icon={chevronUp} aria-hidden="true" />
        </button>
    );
}

export default HojaPaso;
