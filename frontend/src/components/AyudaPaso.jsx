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
import { motion } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { bulbOutline, closeOutline } from 'ionicons/icons';
import { animacionesActivas } from '../utils/movimiento';
import { useTutorialActivo } from '../utils/tutorialGuiado';
import Mascota from './Mascota';
import { animoDe } from '../utils/mascota';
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
    // Y a la ALTURA de la columna de controles del mapa (acercar, alejar,
    // brújula): cada paso la deja con su propio aire sobre la pila, y con un
    // margen fijo la ayuda quedaba 14 px más abajo en "Qué siembras" y "Cómo
    // riegas" (medido; reportado: "las recomendaciones están ligeramente más
    // abajo que el hub"). Su borde de abajo manda; 12 px = el 0.75rem del CSS.
    const hubs = [...modal.querySelectorAll('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group')]
        .map((g) => g.getBoundingClientRect()).filter((r) => r.height > 0);
    if (hubs.length) alto = Math.max(alto, tope - Math.max(...hubs.map((r) => r.bottom)) - 12);
    raiz.style.setProperty('--ayuda-elevar', `${Math.max(0, Math.ceil(alto))}px`);
}

const conRaton = () => typeof window !== 'undefined'
    && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

// `onGuia`: retomar la guía con la mano (GuiaAsistente) aunque se haya
// saltado; un enlace más en la tarjeta (pedido: "si doy Saltar no hay forma
// de reanudarla").
export default function AyudaPaso({ modo, clave, texto, falta = null, consejo = null, sinPie = false, titulo = null, enlace = null, onGuia = null }) {
    // Cerrada = esta clave ya se cerró (se guarda CUÁL, así una nueva vuelve
    // a salir abierta sin un efecto). `aMano`: abierta desde la bombilla.
    const [cerradaPara, setCerradaPara] = useState(null);
    const [aMano, setAMano] = useState(false);
    const [colocada, setColocada] = useState(false);
    // Con el tutorial guiado en curso, se calla (un solo aviso a la vez).
    const enTutorial = useTutorialActivo();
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
        // Recortada a la bombilla, solo ocupa la bombilla.
        const raiz = raizRef.current;
        const alto = raiz?.querySelector('.ayuda-paso__tarjeta--abierta')
            ? raiz.firstElementChild.offsetHeight
            : (raiz?.querySelector('.ayuda-paso__bombilla')?.offsetHeight ?? 0);
        modal?.style.setProperty('--ayuda-alto', `${alto}px`);
        if (!escritorio) { elevarSobreHerramientas(raiz); return; }
        const pie = anclaRef.current?.parentElement;
        if (!pie || !raiz) return;
        const arriba = pie.getBoundingClientRect().top;
        raiz.style.setProperty('--ayuda-sobre-pie', `${Math.max(0, Math.ceil(window.innerHeight - arriba))}px`);
        // Justo ENCIMA de su modal y no de todo: con un z-index fijo alto
        // quedaba por encima de las alertas que el modal abre ("¿Ya
        // terminaste de elegir el riego?", reportado). Ionic numera cada
        // overlay al abrirlo, así que una alerta posterior la tapa.
        const z = Number(getComputedStyle(pie.closest('ion-modal') ?? document.body).zIndex);
        raiz.style.zIndex = Number.isFinite(z) ? String(z + 1) : '';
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
    // ── El aviso de escritorio sale YA en su sitio ──────────────────────
    // El pie del modal entra con su animación, y medirlo en el primer
    // cuadro ponía el aviso encima del botón; un momento después saltaba a
    // su sitio (reportado: "primero sale y luego se posiciona"). Se vuelve a
    // medir cada cuadro hasta que la medida se queda quieta, y hasta
    // entonces no se ve.
    // Si nace sin nada que decir, no hay aviso que medir: se mide al aparecer.
    const hayAlgo = Boolean(consejo || (modo && texto));
    useLayoutEffect(() => {
        if (!escritorio || !hayAlgo) return undefined;
        let raf = 0;
        let antes = null;
        let quietos = 0;
        const t0 = performance.now();
        const vuelta = () => {
            const raiz = raizRef.current;
            if (!raiz) return;
            colocar();
            const ahora = raiz.style.getPropertyValue('--ayuda-sobre-pie');
            quietos = ahora === antes ? quietos + 1 : 0;
            antes = ahora;
            if (quietos >= 4 || performance.now() - t0 > 1500) { setColocada(true); return; }
            raf = requestAnimationFrame(vuelta);
        };
        raf = requestAnimationFrame(vuelta);
        return () => cancelAnimationFrame(raf);
    }, [escritorio, colocar, hayAlgo]);
    const conAviso = modo && texto && cerradaPara !== clave;
    const abierta = conAviso || (aMano && consejo);
    // Minimizada enseña (recortado) el consejo: lo que abre la bombilla.
    const verModo = conAviso ? modo : 'consejo';
    const verTexto = conAviso ? texto : consejo;
    if (enTutorial || (!consejo && !conAviso)) return null;

    const cerrar = () => { setCerradaPara(clave); setAMano(false); };

    // ── Una sola tarjeta, que se RECORTA hasta la bombilla ──────────────
    // Como la pista de arriba del mapa (PistaFlotante): minimizada es la
    // misma tarjeta recortada (clip-path) al cuadro de su bombilla, y se
    // revela desde ahí. Antes eran dos piezas que se cambiaban una por otra
    // y la bombilla "no se abría ni se contraía" (reportado). Minimizada lleva
    // ya el consejo, que es lo que abre: el texto no se re-acomoda.
    const contenido = (
        <div ref={raizRef} className={`ayuda-paso${escritorio ? ' ayuda-paso--toast' : sinPie ? ' ayuda-paso--sin-pie' : ''}${colocada ? ' ayuda-paso--colocada' : ''}`} role="region" aria-label="Ayuda del paso">
            <div className="ayuda-paso__sombra">
                <motion.div
                    className={`ayuda-paso__tarjeta ayuda-paso__tarjeta--${verModo}${abierta ? ' ayuda-paso__tarjeta--abierta' : ''}${animar ? '' : ' ayuda-paso__tarjeta--quieta'}`}
                    initial={animar ? { opacity: 0, scale: 0.94, filter: 'blur(4px)' } : false}
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    // En el teléfono se cierra también deslizándola hacia
                    // abajo, como una hoja.
                    drag={abierta && !escritorio && animar ? 'y' : false}
                    dragConstraints={{ top: 0, bottom: 0 }}
                    dragElastic={{ top: 0, bottom: 0.7 }}
                    onDragEnd={(_, info) => { if (info.offset.y > 48 || info.velocity.y > 500) cerrar(); }}
                >
                    {/* La mascota, con la cara del momento (preocupada si te
                        atoraste, feliz si terminaste, pensativa al aconsejar). */}
                    <span className={`ayuda-paso__icono ayuda-paso__icono--${verModo} ayuda-paso__icono--mascota`} aria-hidden="true" inert={!abierta || undefined}>
                        <Mascota animo={animoDe(verModo)} tam={34} />
                    </span>
                    {/* `key`: un mensaje nuevo entra con un fundido corto. */}
                    <div key={`${verModo}-${clave}`} className="ayuda-paso__cuerpo" role="status" aria-live="polite" inert={!abierta || undefined}>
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
                        {onGuia && (
                            <button type="button" className="ayuda-paso__enlace" onClick={() => { cerrar(); onGuia(); }}>
                                Guíame paso a paso
                            </button>
                        )}
                        <p className="ayuda-paso__como">
                            {escritorio ? 'Toca × para cerrarla; la bombilla la vuelve a abrir.'
                                : 'Desliza hacia abajo o toca × para cerrarla.'}
                        </p>
                    </div>
                    <button type="button" className="ayuda-paso__cerrar" aria-label="Cerrar la ayuda" onClick={cerrar} inert={!abierta || undefined}>
                        <IonIcon icon={closeOutline} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        className="ayuda-paso__bombilla"
                        aria-label="¿Necesitas ayuda? Ver el consejo de este paso"
                        inert={abierta || undefined}
                        onClick={() => setAMano(true)}
                    >
                        <IonIcon icon={bulbOutline} aria-hidden="true" />
                    </button>
                </motion.div>
            </div>
        </div>
    );
    // En escritorio, fuera del modal: un aviso en la esquina de la pantalla.
    return escritorio
        ? <><span ref={anclaRef} hidden />{createPortal(contenido, document.body)}</>
        : contenido;
}
