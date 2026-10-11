import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { closeOutline, informationCircleOutline, warningOutline } from 'ionicons/icons';
import Boton from '../bits/Boton';
import StatusMark from '../bits/StatusMark';
import LatticeLoader from '../bits/LatticeLoader';
import { suscribirAvisos, avisosActuales } from '../../utils/avisosTienda';
import { animacionesActivas } from '../../utils/movimiento';
import '../../theme/avisos-flotantes.css';
import Mascota from '../Mascota';
import { animoDe } from '../../utils/mascota';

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
// Cuánto hay que subirlo para que, al soltar, se vaya (px).
const UMBRAL = 36;
// Lo más que cede hacia abajo (px): una liga, no un arrastre.
const LIGA = 30;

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

    // La mascota con la cara del momento (feliz, triste, preocupada…), y la
    // marca del estado chiquita en su esquina (pedido: "una carita dentro
    // de una hoja con expresiones según las circunstancias").
    const marcaEstado = estado === 'cargando'
        ? <LatticeLoader soloGlifo cellSize={3} color="var(--aviso-tono)" />
        : estado === 'success' || estado === 'error'
            ? <StatusMark status={marca} size={14} label={null} color="var(--aviso-tono)" doneColor="var(--aviso-tono)" errorColor="var(--aviso-tono)" fillOpacity={0} />
            : <IonIcon icon={ICONO[estado] ?? informationCircleOutline} aria-hidden="true" />;
    const icono = (
        <>
            <Mascota animo={animoDe(estado)} tam={34} />
            <span className="aviso-flotante__marca">{marcaEstado}</span>
        </>
    );

    const quieto = anim ? undefined : false;
    // ── El gesto: deslizar HACIA ARRIBA lo descarta ──────────────────────
    // Como las notificaciones del teléfono (pedido: "para cerrarlos es hacia
    // arriba"). Hacia arriba la tarjeta sigue al dedo y se va desvaneciendo;
    // hacia abajo es una liga: cede poco, se estira desde arriba y al soltar
    // vuelve con un rebote. De lado no hace nada. Solo con el dedo (o lápiz):
    // con ratón está la ×. `translate` aquí es gesto: excepción de §1.4.
    //
    // El gesto es de `onPan` y el movimiento lo pone esta función, no el
    // `drag` de motion: con `drag` + `dragConstraints`, al soltar arrancaba su
    // rebote hacia el sitio ANTES que la salida, y la tarjeta bajaba para
    // luego irse (reportado: "regresa para en efecto irse para arriba").
    const gesto = useRef(null);
    const armado = useRef(false);
    const opacidad = useTransform(y, [-110, 0], [0.1, 1]);
    const escalaX = useTransform(y, [-110, 0, 32], [0.94, 1, 0.97]);
    const escalaY = useTransform(y, [-110, 0, 32], [0.94, 1, 1.07]);
    const conGesto = Boolean(alCerrar);
    const armar = (si) => {
        if (si === armado.current) return;
        armado.current = si;
        tarjeta.current?.toggleAttribute('data-armado', si);
        if (si) navigator.vibrate?.(8);
    };
    const alEmpezar = (e) => {
        if (e.pointerType === 'mouse' || gesto.current?.saliendo) { gesto.current = null; return; }
        gesto.current = { base: Math.min(0, y.get()) };
        y.stop();
        setPausado(true);
    };
    const alMover = (_, info) => {
        if (!gesto.current) return;
        const d = gesto.current.base + info.offset.y;
        y.set(d <= 0 ? d : LIGA * (1 - Math.exp(-d / 70)));
        armar(d < -UMBRAL);
    };
    const alSoltar = (_, info) => {
        if (!gesto.current) return;
        const d = gesto.current.base + info.offset.y;
        armar(false);
        if (d < -UMBRAL || info.velocity.y < -350) {
            // Sale por arriba con el impulso del dedo; al llegar, fuera. El
            // destino se mide desde donde ya está: con la posición SIN contar
            // lo subido, cuanto más se subía más abajo quedaba el destino, y
            // la tarjeta volvía antes de irse (era el fallo reportado).
            gesto.current = { saliendo: true };
            const fuera = y.get() - (tarjeta.current?.getBoundingClientRect().bottom ?? 120) - 24;
            animate(y, fuera, { type: 'spring', bounce: 0, duration: 0.32, velocity: Math.min(info.velocity.y, -500) })
                .then(alCerrar);
            return;
        }
        gesto.current = null;
        setPausado(false);
        animate(y, 0, { type: 'spring', bounce: anim ? 0.42 : 0, duration: anim ? 0.6 : 0.2, velocity: info.velocity.y });
    };

    return (
        // El marco entra y sale; la tarjeta de dentro es la del gesto. Así
        // las dos animaciones no se pisan la opacidad ni la escala.
        <motion.div
            layout={false}
            className="aviso-flotante-marco"
            initial={quieto ?? { opacity: 0, scale: 0.94, filter: 'blur(6px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={quieto ?? { opacity: 0, scale: 0.96, filter: 'blur(4px)', transition: { duration: 0.16 } }}
            transition={{ type: 'spring', duration: 0.38, bounce: 0.12 }}
        >
        <motion.div
            ref={tarjeta}
            className={`aviso-flotante aviso-flotante--${estado}`}
            role={estado === 'error' ? 'alert' : 'status'}
            style={{ y, opacity: opacidad, scaleX: escalaX, scaleY: escalaY }}
            onPanStart={conGesto ? alEmpezar : undefined}
            onPan={conGesto ? alMover : undefined}
            onPanEnd={conGesto ? alSoltar : undefined}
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
        </motion.div>
    );
}
