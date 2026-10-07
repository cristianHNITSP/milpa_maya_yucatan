/**
 * La gota: la bombilla de ayuda que vive en la columna de controles del mapa
 * y se ESTIRA hasta una tarjeta de consejo (y vuelve). La usan el trazo de
 * una parcela (TrazadoPanel) y el mapa grande cuando te quedas sin hacer nada
 * (MapPage).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LayoutGroup, animate, motion, useMotionValue } from 'motion/react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, bulbOutline, checkmarkCircle, closeOutline } from 'ionicons/icons';
import { animacionesActivas } from '../utils/movimiento';
import Carousel from './bits/Carousel';
import { abrirTarjetaHud } from '../utils/tarjetasHud';
import './GotaAyuda.css';

// ── La gota: la bombilla del hub que se ESTIRA en la tarjeta ────────────────
// La bombilla vive arriba de la columna de controles (abajo a la derecha);
// al tocarla —o cuando la ayuda se abre sola— sube y se expande en la
// tarjeta de arriba como una gota, y al cerrarla se compacta y vuelve a su
// sitio (pedido tal cual). Es UN elemento compartido (`layoutId`): motion
// lleva la caja de un sitio al otro con un resorte, y el radio de 12 (el de
// los controles) al de la tarjeta.
//
// Se monta en una ranura propia de la columna de MapLibre (que es DOM, no
// React): un portal. La ranura conserva el hueco mientras la gota está
// arriba, así la columna no salta.
// Lo que el anillo de resaltado se abre por fuera del botón.
const HOLGURA_HALO = 12;

// ¿Hay sitio para que el anillo se abra hacia `lado`? No, si justo ahí está
// el borde de la pantalla u OTRA pieza (no el propio botón ni lo que lo
// contiene); el lienzo del mapa cuenta como libre.
function ladoLibre(el, r, lado) {
    const d = HOLGURA_HALO - 2;
    for (const f of [0.2, 0.5, 0.8]) {
        const x = lado === 'izq' ? r.left - d : lado === 'der' ? r.right + d : r.left + r.width * f;
        const y = lado === 'arriba' ? r.top - d : lado === 'abajo' ? r.bottom + d : r.top + r.height * f;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
        const hay = document.elementFromPoint(x, y);
        if (!hay || hay.classList?.contains('maplibregl-canvas')) continue;
        if (!hay.contains(el) && !el.contains(hay)) return false;
    }
    return true;
}

// Mueve `el` en el DOM (`mover`) y anima el salto desde donde estaba (FLIP):
// se ve viajar, no aparecer de golpe en el otro lado.
function viajar(el, mover) {
    const antes = el.getBoundingClientRect();
    // Sin su animación de entrada (MapView.css): reinsertarlo la repetiría.
    el.style.animation = 'none';
    mover();
    if (!animacionesActivas()) return;
    const despues = el.getBoundingClientRect();
    el.animate(
        [{ transform: `translate(${antes.left - despues.left}px, ${antes.top - despues.top}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 420, easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)' },
    );
}

export default function GotaAyuda({
    mapa, modo, clave, titulo, texto, consejo,
    // Lo que dice al abrirla a mano, y su nombre para el lector.
    tituloConsejo = 'Cómo marcar tu parcela',
    etiqueta = '¿Cómo marco mi parcela? Ver la ayuda',
    // En el mapa grande la tarjeta va DEBAJO de la franja de arriba (no
    // encima de «Marcar parcela», que es justo de lo que suele hablar).
    bajoHud = false,
    // Un selector: ese control BRILLA mientras la tarjeta está abierta (el
    // consejo dice qué tocar y además se ve dónde).
    brilla = null,
    // Varios consejos [{ id, texto, brilla }] en un CARRUSEL con flechas y
    // "2 de 5" (pedido: "son demasiados consejos"); empieza en
    // `inicioCarrusel` y resalta el botón del que está a la vista.
    carrusel = null,
    inicioCarrusel = 0,
}) {
    const [ranura] = useState(() => {
        const div = document.createElement('div');
        div.className = 'maplibregl-ctrl gota-ayuda__ranura';
        return div;
    });
    useLayoutEffect(() => {
        const esquina = mapa?.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
        if (!esquina) return undefined;
        esquina.prepend(ranura);
        return () => ranura.remove();
    }, [mapa, ranura]);
    // Cerrada = este mensaje ya se cerró (se guarda CUÁL: uno nuevo sale
    // abierto otra vez). `aMano`: abierta desde la bombilla.
    const [cerradaPara, setCerradaPara] = useState(null);
    const [aMano, setAMano] = useState(false);
    const conAviso = Boolean(modo) && cerradaPara !== clave;
    const abierta = conAviso || aMano;
    const cerrar = () => { setCerradaPara(clave); setAMano(false); };
    const ver = conAviso ? modo : 'consejo';
    // Cuál consejo del carrusel está a la vista (por aviso: uno nuevo empieza
    // en `inicioCarrusel`).
    const [vistoDe, setVistoDe] = useState({ clave, i: inicioCarrusel });
    const visto = vistoDe.clave === clave ? vistoDe.i : inicioCarrusel;
    const brillaAhora = carrusel ? carrusel[visto % carrusel.length]?.brilla ?? null : brilla;
    // El control del que habla el consejo, RESALTADO con el mismo anillo que
    // "llama" en el asistente (se abre hacia fuera y se apaga; pedido: "me
    // gusta más la de la paleta"). Es un elemento PROPIO encima del botón
    // (sigue su caja cada cuadro), no un estilo en el botón: los botones
    // tienen sus sombras, escalas y paneles que recortan.
    //   · Hacia los lados donde hay otra pieza o el borde de la pantalla, el
    //     anillo NO se abre (se recorta): no se monta sobre el encabezado ni
    //     sobre el botón de al lado (pedido).
    //   · Si el botón no está a la vista (p. ej. el panel del trazo escondido
    //     bajo el asistente), el anillo tampoco: se quedaba un destello
    //     ámbar sobre el «Continuar» del asistente (reportado).
    useEffect(() => {
        if (!abierta || !brillaAhora) return undefined;
        const el = document.querySelector(brillaAhora);
        if (!el) return undefined;
        const halo = document.createElement('div');
        halo.className = 'consejo-halo';
        const anillo = document.createElement('div');
        anillo.className = 'consejo-halo__anillo';
        anillo.style.borderRadius = getComputedStyle(el).borderRadius;
        halo.appendChild(anillo);
        document.body.appendChild(halo);
        let raf = 0;
        let ladosEn = 0;
        const seguir = (t) => {
            const r = el.getBoundingClientRect();
            const visible = r.width > 0 && (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true);
            halo.style.display = visible ? '' : 'none';
            if (visible) {
                halo.style.transform = `translate3d(${Math.round(r.left - HOLGURA_HALO)}px, ${Math.round(r.top - HOLGURA_HALO)}px, 0)`;
                halo.style.width = `${Math.round(r.width + 2 * HOLGURA_HALO)}px`;
                halo.style.height = `${Math.round(r.height + 2 * HOLGURA_HALO)}px`;
                // Los lados libres, cada medio segundo (lecturas de página).
                if (!ladosEn || t - ladosEn > 500) {
                    ladosEn = t || 1;
                    const corte = ['arriba', 'der', 'abajo', 'izq'].map((lado) => (ladoLibre(el, r, lado) ? 0 : HOLGURA_HALO));
                    halo.style.clipPath = `inset(${corte.map((c) => `${c}px`).join(' ')})`;
                }
            }
            raf = requestAnimationFrame(seguir);
        };
        seguir(0);
        // Y el botón mismo VIBRA (un meneo, luego quieto): con solo el anillo,
        // sobre un botón del mismo color se perdía (reportado).
        el.classList.add('consejo-vibra');
        return () => { cancelAnimationFrame(raf); halo.remove(); el.classList.remove('consejo-vibra'); };
    }, [abierta, brillaAhora]);

    // Debajo de la franja (`bajoHud`), la tarjeta HACE SITIO: los controles de
    // las esquinas de arriba del mapa (el buscador) bajan lo que ella mide, y
    // vuelven al cerrarse. Antes quedaban tapados (reportado).
    //
    // Y la columna de controles de la derecha: en un teléfono empieza justo
    // bajo la franja y la tarjeta tapaba sus grupos de arriba ("ubicar mis
    // parcelas", capas…). Los que quedan bajo la tarjeta VIAJAN al otro hub
    // (la esquina de abajo a la izquierda) y vuelven a su sitio exacto al
    // cerrarse; si hay espacio, no se mueve nada (pedido tal cual).
    const tarjetaRef = useRef(null);
    useLayoutEffect(() => {
        const cont = mapa?.getContainer();
        const el = tarjetaRef.current;
        if (!bajoHud || !abierta || !cont || !el) return undefined;
        const derecha = cont.querySelector('.maplibregl-ctrl-bottom-right');
        const izquierda = cont.querySelector('.maplibregl-ctrl-bottom-left');
        const movidos = [];
        const arriba = [...cont.querySelectorAll('.maplibregl-ctrl-top-left, .maplibregl-ctrl-top-right')];
        const reacomodar = () => {
            // Solo baja la esquina de arriba que la tarjeta TAPA de verdad (en
            // escritorio la tarjeta va a la derecha y el buscador, a la
            // izquierda, se movía sin motivo; reportado). Por maquetación, no
            // por su caja en pantalla (a media gota está a medio camino).
            const caja = el.parentElement.getBoundingClientRect();
            const izq = caja.left + el.offsetLeft;
            const der = izq + el.offsetWidth;
            for (const esquina of arriba) {
                const r = esquina.getBoundingClientRect();
                const tapa = r.width > 0 && r.right > izq && r.left < der;
                esquina.style.marginTop = tapa ? `${Math.ceil(el.offsetHeight) + 8}px` : '';
            }
            if (!derecha || !izquierda) return;
            // Dónde TERMINA la tarjeta, por maquetación (no por su caja en
            // pantalla: mientras la gota vuela, su caja está a medio camino).
            const fin = el.parentElement.getBoundingClientRect().top + el.offsetHeight + 8;
            const tapados = [...derecha.children].filter((g) => !g.classList.contains('gota-ayuda__ranura')
                && g.getBoundingClientRect().height > 0 && g.getBoundingClientRect().top < fin);
            if (tapados.length && !movidos.length) {
                // En esa esquina ya hay cosas que no son de MapLibre (el botón
                // de créditos): los que llegan se apilan ENCIMA de ellas, no
                // detrás (medido: quedaba tapado por la «i»).
                const esquina = izquierda.getBoundingClientRect();
                const encima = [...document.querySelectorAll('.map-creditos, .map-fab-stack')]
                    .map((o) => o.getBoundingClientRect())
                    .filter((r) => r.height && r.left < esquina.left + 120 && r.bottom > esquina.bottom - 140)
                    // Sin hueco extra: el que llega ya trae el suyo (el
                    // margen de 10 de cada control), igual que en la columna
                    // de la derecha. Con un +8 encima quedaba el doble.
                    .reduce((m, r) => Math.max(m, esquina.bottom - r.top), 0);
                // SUMADO al margen que ya tiene (el hueco del Dock): sustituirlo
                // la bajaba detrás del Dock (medido).
                const base = parseFloat(getComputedStyle(izquierda).marginBottom) || 0;
                if (encima) izquierda.style.marginBottom = `${Math.ceil(base + encima)}px`;
            }
            for (const g of tapados) {
                movidos.push({ g, siguiente: g.nextSibling });
                viajar(g, () => izquierda.appendChild(g));
            }
        };
        reacomodar();
        const ro = new ResizeObserver(reacomodar);
        ro.observe(el);
        return () => {
            ro.disconnect();
            arriba.forEach((esquina) => { esquina.style.marginTop = ''; });
            // De vuelta, en su sitio exacto (si MapLibre no los movió ya).
            for (const { g, siguiente } of movidos.reverse()) {
                if (g.parentElement !== izquierda) continue;
                viajar(g, () => derecha.insertBefore(g, siguiente?.parentElement === derecha ? siguiente : null));
            }
            izquierda?.style.removeProperty('margin-bottom');
        };
    }, [bajoHud, abierta, mapa]);
    // Si pisa la tarjeta del punto, gana la más reciente (utils/tarjetasHud).
    useLayoutEffect(() => {
        const el = tarjetaRef.current;
        if (!abierta || !el) return undefined;
        abrirTarjetaHud(el);
        const ceder = () => { setCerradaPara(clave); setAMano(false); };
        el.addEventListener('ceder', ceder);
        return () => el.removeEventListener('ceder', ceder);
    }, [abierta, clave]);
    const animar = animacionesActivas();
    // El desplazamiento mientras se desliza para minimizarla.
    const arrastreY = useMotionValue(0);
    useLayoutEffect(() => { if (abierta) arrastreY.jump(0); }, [abierta, arrastreY]);
    // Con algo de rebote: una gota, no una caja que se desliza.
    const resorte = animar ? { type: 'spring', stiffness: 320, damping: 26, mass: 0.9 } : { duration: 0 };
    return (
        <LayoutGroup id="gota-ayuda">
            {createPortal(
                !abierta && (
                    <motion.button
                        type="button"
                        layoutId="gota-ayuda"
                        className="gota-ayuda__bombilla"
                        // El fondo EN LÍNEA: mientras vuela queda bajo el
                        // puntero, y el `:hover`/`:active` de los botones de
                        // MapLibre (más específicos) lo dejaban transparente.
                        style={{ borderRadius: 12, backgroundColor: 'var(--surface-raised)' }}
                        // Sin fundido: la gota es UNA pieza opaca que viaja,
                        // no dos que se cruzan (se veía translúcida).
                        layoutCrossfade={false}
                        transition={resorte}
                        aria-label={etiqueta}
                        onClick={() => setAMano(true)}
                    >
                        {/* `layout`: el icono no se deforma mientras la caja
                            cambia de tamaño. */}
                        <motion.span layout className="gota-ayuda__icono-bombilla">
                            <IonIcon icon={bulbOutline} aria-hidden="true" />
                        </motion.span>
                    </motion.button>
                ),
                ranura,
            )}
            {abierta && (
                <div className={`gota-ayuda${bajoHud ? ' gota-ayuda--bajo-hud' : ''}`}>
                    <motion.div
                        ref={tarjetaRef}
                        data-tarjeta-hud
                        layoutId="gota-ayuda"
                        className={`gota-ayuda__tarjeta gota-ayuda__tarjeta--${ver}`}
                        style={{ borderRadius: 16, y: arrastreY, touchAction: 'none' }}
                        layoutCrossfade={false}
                        transition={resorte}
                        role="status"
                        aria-live="polite"
                        // Deslizarla hacia ARRIBA la minimiza (como la tarjeta
                        // de coordenadas). Solo si el gesto es más vertical
                        // que horizontal: de lado es el carrusel.
                        onPan={(_, info) => {
                            const vertical = Math.abs(info.offset.y) > Math.abs(info.offset.x);
                            arrastreY.set(vertical ? Math.min(0, info.offset.y * 0.6) : 0);
                        }}
                        onPanEnd={(_, info) => {
                            const vertical = Math.abs(info.offset.y) > Math.abs(info.offset.x);
                            if (vertical && (info.offset.y < -36 || info.velocity.y < -400)) { cerrar(); return; }
                            animate(arrastreY, 0, animar ? { type: 'spring', stiffness: 500, damping: 30 } : { duration: 0 });
                        }}
                    >
                        {/* Lo de dentro NO lleva animación de posición
                            (`layout`): con ella, al cambiar de aviso o a media
                            gota, el icono y el texto se veían corridos y
                            deformados (reportado con capturas). Aparece entero
                            con un fundido cuando la gota ya casi llegó, y al
                            cambiar de aviso se cambia entero (`key`). */}
                        <motion.div
                            key={`${ver}-${clave}`}
                            className="gota-ayuda__cuerpo"
                            initial={animar ? { opacity: 0 } : false}
                            animate={{ opacity: 1 }}
                            transition={{ delay: animar ? 0.18 : 0, duration: 0.2 }}
                        >
                            <span className={`gota-ayuda__icono gota-ayuda__icono--${ver}`} aria-hidden="true">
                                <IonIcon icon={ver === 'listo' ? checkmarkCircle : ver === 'trabado' ? alertCircleOutline : bulbOutline} />
                            </span>
                            <div
                                className="gota-ayuda__textos"
                            >
                                <p className="gota-ayuda__titulo">{conAviso ? titulo : tituloConsejo}</p>
                                {carrusel ? (
                                    <Carousel
                                        className="carrusel--plano"
                                        relleno={0}
                                        flechas
                                        loop
                                        etiqueta="Consejos"
                                        inicial={inicioCarrusel % carrusel.length}
                                        altoActivo
                                        onCambio={(i) => setVistoDe({ clave, i })}
                                        items={carrusel.map((c) => ({ id: c.id, description: c.texto }))}
                                    />
                                ) : (
                                    <p className="gota-ayuda__texto">{conAviso ? texto : consejo}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                className="gota-ayuda__cerrar"
                                aria-label="Cerrar la ayuda"
                                onClick={cerrar}
                            >
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </button>
                        </motion.div>
                    </motion.div>
                </div>
            )}
        </LayoutGroup>
    );
}
