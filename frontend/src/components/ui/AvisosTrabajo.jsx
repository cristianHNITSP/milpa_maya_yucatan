import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, animate, motion, useMotionValue } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { closeOutline, informationCircleOutline, warningOutline } from 'ionicons/icons';
import Boton from '../bits/Boton';
import StatusMark from '../bits/StatusMark';
import LatticeLoader from '../bits/LatticeLoader';
import { suscribirAvisos, avisosActuales } from '../../utils/avisosTienda';
import { animacionesActivas } from '../../utils/movimiento';
import '../../theme/avisos-flotantes.css';

/**
 * TODOS los avisos de la app: los de resultado de `utils/avisos.js`
 * (`avisoOk`/`avisoError`/`avisoInfo`/`presentarAviso`) y los de espera de
 * `utils/avisosTrabajo.js`.
 *
 * ── Una tarjeta de la app, no una píldora ajena ──────────────────────────
 *
 * Eran de Sileo: una píldora con "cuello" (forma de pestaña de carpeta),
 * texto centrado bajo un título genérico y la acción a todo lo ancho. Nada
 * de eso existe en el resto de la app, y se notaba (reportado: "no están
 * bien integrados, no me terminan de convencer"). Ahora es la misma pieza que
 * las tarjetas, el globo del mapa y las hojas: superficie mate, filo claro,
 * radio 14, sombra corta. El tipo lo dice el chip del icono —los tintes de
 * siempre—, el mensaje va alineado como cualquier renglón, y la acción es un
 * botón chico del kit al lado de la ×.
 *
 * Hecho con las piezas de la app (React Bits + Ionic, pedido): `Boton`,
 * `StatusMark` (la palomita o la cruz se trazan al aparecer), `LatticeLoader`
 * (el logo llenándose en las esperas) e `IonIcon`.
 *
 * Arriba en toda la app (pedido: "todos los toast en el top"), bajo el área
 * segura del teléfono. En un PORTAL a `body`, fuera de `ion-app`: así quedan
 * por encima de los modales de Ionic (20000+).
 */
export default function AvisosTrabajo() {
    const avisos = useSyncExternalStore(suscribirAvisos, avisosActuales);
    return createPortal(
        <div className="avisos-flotantes" aria-live="polite">
            <AnimatePresence initial={false}>
                {avisos.map((a) => <Aviso key={a.id} aviso={a} />)}
            </AnimatePresence>
        </div>,
        document.body,
    );
}

const ICONO = { warning: warningOutline, info: informationCircleOutline };

function Aviso({ aviso }) {
    const { estado, titulo, texto, accion, duracion, alCerrar } = aviso;
    const [anim] = useState(animacionesActivas);
    // La marca se monta "en curso" y pasa a su estado en el cuadro siguiente:
    // así el aro se cierra y la palomita o la cruz se TRAZAN al aparecer.
    const [marca, setMarca] = useState('running');
    useEffect(() => {
        if (estado !== 'success' && estado !== 'error') return undefined;
        const r = requestAnimationFrame(() => setMarca(estado === 'success' ? 'done' : 'failed'));
        return () => cancelAnimationFrame(r);
    }, [estado]);

    // ── El tiempo, con pausa ─────────────────────────────────────────────
    // Con el puntero encima (o arrastrándolo) no caduca: hay algo que leer o
    // un "Deshacer" a medio decidir. Al salir, sigue donde iba.
    const [pausado, setPausado] = useState(false);
    const restante = useRef(duracion);
    const tarjeta = useRef(null);
    const y = useMotionValue(0);
    useEffect(() => {
        if (!duracion || pausado || !alCerrar) return undefined;
        const inicio = performance.now();
        const t = setTimeout(alCerrar, restante.current);
        return () => {
            clearTimeout(t);
            restante.current = Math.max(0, restante.current - (performance.now() - inicio));
        };
    }, [duracion, pausado, alCerrar]);

    const icono = estado === 'cargando'
        ? <LatticeLoader soloGlifo cellSize={4} color="var(--aviso-tono)" />
        : estado === 'success' || estado === 'error'
            ? <StatusMark status={marca} size={20} label={null} color="var(--aviso-tono)" doneColor="var(--aviso-tono)" errorColor="var(--aviso-tono)" fillOpacity={0} />
            : <IonIcon icon={ICONO[estado] ?? informationCircleOutline} aria-hidden="true" />;

    const quieto = anim ? undefined : false;
    return (
        <motion.div
            layout={false}
            className={`aviso-flotante aviso-flotante--${estado}`}
            role={estado === 'error' ? 'alert' : 'status'}
            initial={quieto ?? { opacity: 0, scale: 0.94, filter: 'blur(6px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={quieto ?? { opacity: 0, scale: 0.96, filter: 'blur(4px)', transition: { duration: 0.16 } }}
            transition={{ type: 'spring', duration: 0.38, bounce: 0.12 }}
            // Deslizar HACIA ARRIBA lo descarta, como las notificaciones del
            // teléfono (pedido: "para cerrarlos es hacia arriba"). Hacia abajo
            // apenas cede y vuelve; de lado no se mueve. `translate` aquí es
            // gesto: excepción de §1.4.
            ref={tarjeta}
            style={{ y }}
            drag={alCerrar ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 1, bottom: 0.12 }}
            onDragStart={() => setPausado(true)}
            onDragEnd={(_, info) => {
                if (info.offset.y > -36 && info.velocity.y > -350) { setPausado(false); return; }
                // Sale por arriba con el impulso del dedo; al terminar, fuera.
                const fuera = -((tarjeta.current?.getBoundingClientRect().bottom ?? 120) + 16);
                animate(y, fuera, { type: 'tween', ease: 'easeOut', duration: 0.18 }).then(alCerrar);
            }}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPausado(true); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPausado(false); }}
        >
            <span className="aviso-flotante__icono" aria-hidden="true">{icono}</span>
            <span className="aviso-flotante__textos">
                {titulo && <strong className="aviso-flotante__titulo">{titulo}</strong>}
                <span className={titulo ? 'aviso-flotante__detalle' : 'aviso-flotante__mensaje'}>{texto}</span>
            </span>
            {accion && (
                <Boton tam="sm" variante="secundario" className="aviso-flotante__accion" onClick={accion.alPulsar}>
                    {accion.texto}
                </Boton>
            )}
            {alCerrar && (
                <button type="button" className="aviso-flotante__cerrar" onClick={alCerrar} aria-label="Cerrar aviso">
                    <IonIcon icon={closeOutline} aria-hidden="true" />
                </button>
            )}
            {/* Cuánto queda para decidir (solo si hay acción: un "Deshacer"
                que se acaba sin avisar es una trampa). Se pausa con él. */}
            {accion && duracion && (
                <span
                    className={`aviso-flotante__tiempo${pausado ? ' aviso-flotante__tiempo--pausado' : ''}`}
                    style={{ animationDuration: `${duracion}ms` }}
                    aria-hidden="true"
                />
            )}
        </motion.div>
    );
}
