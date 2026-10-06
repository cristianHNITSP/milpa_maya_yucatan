/**
 * La ayuda del asistente de parcela: una TARJETA flotante con su bombilla,
 * en escritorio y en el teléfono. Pedido: "como una tarjeta flotante que
 * pregunta ¿estás trabado?, ¿necesitas ayuda?, un poquito persistente", y
 * que al terminar un paso diga "ya terminaste, sigue".
 *
 *   · `trabado`: no avanzas un rato → la recomendación y lo que falta
 *     (obligatorio) para seguir.
 *   · `listo`: acabas de completar el paso → dilo, con el botón para seguir.
 *   · `consejo`: lo que se lee al abrir la bombilla a mano.
 *
 * Persistente: no se va sola. Se cierra con × (o deslizándola hacia abajo
 * en el teléfono) y queda la bombilla, que la vuelve a abrir. Un mensaje
 * NUEVO (otra `clave`) sale abierto otra vez.
 *
 * Sin botón de acción propio: repetía el «Continuar» de abajo. La tarjeta
 * DICE qué tocar (pedido: "que diga presiona continuar de abajo, o la equis,
 * o desliza hacia abajo").
 *
 * En escritorio flota como un aviso (toast) en la esquina de la pantalla,
 * fuera del contenido; en el teléfono, encima de las barras del mapa.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, bulbOutline, checkmarkCircle, closeOutline } from 'ionicons/icons';
import { animacionesActivas } from '../utils/movimiento';
import './AyudaPaso.css';

const TITULO = { trabado: '¿Te atoraste?', listo: '¡Listo, ya completaste este paso!', consejo: 'Consejo de este paso' };

// Lo que flota justo encima del pie en los pasos con mapa a pantalla
// completa (paleta de cultivos, barra del riego, zonas y distancia del
// pozo). La ayuda se pone ENCIMA de eso: sobre ello tapaba la paleta.
const SOBRE_EL_PIE = '.pintor__paleta, .paso-riego, .paso-pozo__sin-marcar, .alta-parcela__abajo';

function elevarSobreHerramientas(raiz) {
    const modal = raiz?.closest('ion-modal');
    if (!modal) return;
    // En el pie, desde su borde de arriba; sin pie (iOS), desde el fondo.
    const pie = raiz.classList.contains('ayuda-paso--sin-pie') ? null : raiz.parentElement;
    const tope = pie ? pie.getBoundingClientRect().top : window.innerHeight;
    let alto = 0;
    for (const el of modal.querySelectorAll(SOBRE_EL_PIE)) {
        const r = el.getBoundingClientRect();
        if (!r.height || getComputedStyle(el).position !== 'fixed') continue;
        alto = Math.max(alto, tope - r.top);
    }
    raiz.style.setProperty('--ayuda-elevar', `${Math.max(0, Math.ceil(alto))}px`);
}

const conRaton = () => typeof window !== 'undefined'
    && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

export default function AyudaPaso({ modo, clave, texto, falta = null, consejo = null, sinPie = false, titulo = null, enlace = null }) {
    // Cerrada = esta clave ya se cerró (se guarda CUÁL, así una nueva vuelve
    // a salir abierta sin un efecto). `aMano`: abierta desde la bombilla.
    const [cerradaPara, setCerradaPara] = useState(null);
    const [aMano, setAMano] = useState(false);
    const raizRef = useRef(null);
    // En escritorio el aviso va en un portal; esta ancla se queda en su sitio
    // (el pie del asistente) para saber dónde empieza el pie y no taparlo.
    const anclaRef = useRef(null);
    const animar = animacionesActivas();
    const escritorio = conRaton();
    // En cada render (cambia el paso, se abre una barra) y al redimensionar.
    const colocar = useCallback(() => {
        // Su alto, para que el contenido del modal deje ese aire al final
        // (`--ayuda-alto`, en el CSS de cada modal) y nada quede debajo.
        const modal = (anclaRef.current ?? raizRef.current)?.closest('ion-modal');
        const alto = raizRef.current?.firstElementChild?.offsetHeight ?? 0;
        modal?.style.setProperty('--ayuda-alto', `${alto}px`);
        if (!escritorio) { elevarSobreHerramientas(raizRef.current); return; }
        const pie = anclaRef.current?.parentElement;
        const raiz = raizRef.current;
        if (!pie || !raiz) return;
        const arriba = pie.getBoundingClientRect().top;
        raiz.style.setProperty('--ayuda-sobre-pie', `${Math.max(0, Math.ceil(window.innerHeight - arriba))}px`);
    }, [escritorio]);
    useLayoutEffect(colocar);
    // Al irse, el modal deja de reservarle sitio.
    useLayoutEffect(() => {
        const modal = (anclaRef.current ?? raizRef.current)?.closest('ion-modal');
        return () => modal?.style.removeProperty('--ayuda-alto');
    }, []);
    useLayoutEffect(() => {
        window.addEventListener('resize', colocar);
        return () => window.removeEventListener('resize', colocar);
    }, [colocar]);
    const conAviso = modo && texto && cerradaPara !== clave;
    const abierta = conAviso || (aMano && consejo);
    const verModo = conAviso ? modo : 'consejo';
    const verTexto = conAviso ? texto : consejo;
    if (!consejo && !conAviso) return null;

    const cerrar = () => { setCerradaPara(clave); setAMano(false); };
    const icono = verModo === 'listo' ? checkmarkCircle : verModo === 'trabado' ? alertCircleOutline : bulbOutline;

    const contenido = (
        <div ref={raizRef} className={`ayuda-paso${escritorio ? ' ayuda-paso--toast' : sinPie ? ' ayuda-paso--sin-pie' : ''}`} role="region" aria-label="Ayuda del paso">
            <AnimatePresence initial={false} mode="wait">
                {abierta ? (
                    <motion.div
                        key={`tarjeta-${verModo}-${clave}`}
                        className={`ayuda-paso__tarjeta ayuda-paso__tarjeta--${verModo}`}
                        initial={animar ? { opacity: 0, scale: 0.94, filter: 'blur(4px)' } : false}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={animar ? { opacity: 0, scale: 0.96 } : undefined}
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        // En el teléfono se cierra también deslizándola hacia
                        // abajo, como una hoja.
                        drag={!escritorio && animar ? 'y' : false}
                        dragConstraints={{ top: 0, bottom: 0 }}
                        dragElastic={{ top: 0, bottom: 0.7 }}
                        onDragEnd={(_, info) => { if (info.offset.y > 48 || info.velocity.y > 500) cerrar(); }}
                        role="status"
                        aria-live="polite"
                    >
                        <span className={`ayuda-paso__icono ayuda-paso__icono--${verModo}`} aria-hidden="true">
                            <IonIcon icon={icono} />
                        </span>
                        <div className="ayuda-paso__cuerpo">
                            <p className="ayuda-paso__titulo">{(conAviso && titulo) || TITULO[verModo]}</p>
                            <p className="ayuda-paso__texto">{verTexto}</p>
                            {conAviso && falta && (
                                <p className="ayuda-paso__falta">
                                    <strong>Te falta:</strong> {falta}
                                </p>
                            )}
                            {/* Un ENLACE, no un botón: lleva a donde está lo
                                pendiente (p. ej. la lista de lo que falta). */}
                            {conAviso && enlace && (
                                <button type="button" className="ayuda-paso__enlace" onClick={enlace.onClick}>
                                    {enlace.texto}
                                </button>
                            )}
                            <p className="ayuda-paso__como">
                                {escritorio ? 'Toca × para cerrarla; la bombilla la vuelve a abrir.'
                                    : 'Desliza hacia abajo o toca × para cerrarla.'}
                            </p>
                        </div>
                        <button type="button" className="ayuda-paso__cerrar" aria-label="Cerrar la ayuda" onClick={cerrar}>
                            <IonIcon icon={closeOutline} aria-hidden="true" />
                        </button>
                    </motion.div>
                ) : (
                    <motion.button
                        key="bombilla"
                        type="button"
                        className="ayuda-paso__bombilla"
                        aria-label="¿Necesitas ayuda? Ver el consejo de este paso"
                        initial={animar ? { opacity: 0, scale: 0.6 } : false}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={animar ? { opacity: 0, scale: 0.6 } : undefined}
                        whileTap={animar ? { scale: 0.92 } : undefined}
                        onClick={() => setAMano(true)}
                    >
                        <IonIcon icon={bulbOutline} aria-hidden="true" />
                    </motion.button>
                )}
            </AnimatePresence>
        </div>
    );
    // En escritorio, fuera del modal: un aviso en la esquina de la pantalla.
    return escritorio
        ? <><span ref={anclaRef} hidden />{createPortal(contenido, document.body)}</>
        : contenido;
}
