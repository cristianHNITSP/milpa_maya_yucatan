/**
 * Menú contextual flotante: lo que sale al MANTENER PRESIONADO algo (un
 * mecate, el pozo, un cultivo de la paleta, una zona). Es el menú
 * contextual de iOS/Android: nace junto al dedo, encima de lo tocado para
 * que el dedo no lo tape, y se cierra tocando fuera.
 * Pedido: "casi nada de menús… acciones al dejar presionado".
 *
 *     const menu = useMenuAcciones();   // hooks/useMenuAcciones.js
 *     menu.abrir({ x, y }, { titulo, subtitulo, fichas, acciones });
 *     menu.abrir(elemento, {...});        // anclado a un control
 *     return <>{...}{menu.elemento}</>;
 *
 * `fichas`: elegir uno entre varios (cultivos), en una fila de pastillas.
 * `cuerpo`: contenido propio (o `(cerrar) => contenido`), entre el título y
 * las fichas — la brújula del equipo, por ejemplo.
 * `acciones`: renglones `{ texto, icono, peligro, alElegir, submenu }`; con
 * `submenu` (otro contenido igual) el menú se cambia por él en el sitio,
 * con un renglón para volver, como los submenús de iOS.
 *
 * No es `useIonPopover`: ese monta el contenido DESPUÉS de presentar, Ionic
 * lo mide con 0 de alto y lo coloca mal (ver FiltroCapasMenu.jsx), y no
 * deja abrir otro mientras el anterior se va (el submenú no salía).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IonIcon } from '@ionic/react';
import { chevronBack, chevronForward } from 'ionicons/icons';
import './MenuAcciones.css';

const MARGEN = 12;
const HUECO = 10;

function MenuAcciones({ caja, contenido, pila, alCerrar, saliendo = false, onCambiar, onCerrar, onFin }) {
    const ref = useRef(null);
    const { titulo, subtitulo, cuerpo = null, fichas = [], acciones = [] } = contenido;

    // Se coloca ANTES de pintar (sin parpadeo en otro sitio): encima de lo
    // tocado si cabe, si no debajo, y siempre dentro de la pantalla. Un
    // submenú NO elige de nuevo: se queda del mismo lado y con el mismo
    // filo pegado al dedo (crece hacia fuera), sin saltar de sitio.
    const lado = useRef(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const cx = caja.left + caja.width / 2;
        const left = Math.min(Math.max(MARGEN, cx - w / 2), window.innerWidth - w - MARGEN);
        if (!lado.current) lado.current = caja.top - h - HUECO >= MARGEN ? 'arriba' : 'abajo';
        let top = lado.current === 'arriba' ? caja.top - h - HUECO : caja.top + caja.height + HUECO;
        top = Math.min(Math.max(MARGEN, top), window.innerHeight - h - MARGEN);
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
        // Crece desde el dedo: el origen de la escala es el punto tocado.
        el.style.transformOrigin = `${cx - left}px ${top < caja.top ? h : 0}px`;
        el.classList.add('menu-acciones--listo');
        el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    }, [caja, contenido]);

    useEffect(() => {
        const alTeclear = (ev) => {
            // Solo cierra ESTE menú: sin cortar la propagación, Ionic también
            // lo recibía y cerraba el modal de debajo (medido).
            if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); onCerrar(); return; }
            if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
            const botones = [...(ref.current?.querySelectorAll('button:not(:disabled)') ?? [])];
            if (!botones.length) return;
            ev.preventDefault();
            const i = botones.indexOf(document.activeElement);
            const j = ev.key === 'ArrowDown' ? (i + 1) % botones.length : (i - 1 + botones.length) % botones.length;
            botones[j].focus();
        };
        window.addEventListener('keydown', alTeclear, true);
        return () => window.removeEventListener('keydown', alTeclear, true);
    }, [onCerrar]);
    // La salida dura lo que su animación; si no la hay (reducir movimiento),
    // se va en el acto. Con tope por si `animationend` no llega.
    useEffect(() => {
        if (!saliendo) return undefined;
        const el = ref.current;
        const anima = el && getComputedStyle(el).animationName !== 'none';
        if (!anima) { onFin(); return undefined; }
        const t = setTimeout(onFin, 260);
        el.addEventListener('animationend', onFin, { once: true });
        return () => { clearTimeout(t); el.removeEventListener('animationend', onFin); };
    }, [saliendo, onFin]);
    // Al cerrarse, el foco vuelve a lo que lo abrió (teclado y lectores).
    useEffect(() => () => {
        caja.el?.focus?.({ preventScroll: true });
        alCerrar?.();
    }, [caja, alCerrar]);

    // Solo cuenta un toque que EMPEZÓ aquí (en el fondo o en el menú). El
    // dedo del "mantener presionado" bajó sobre el mapa o el control, y al
    // levantarlo el navegador manda un clic que cae sobre el menú recién
    // abierto: en iOS Safari llega aunque haya cancelado el puntero
    // (`pointercancel`), así que tragárselo al soltar no bastaba y el menú se
    // cerraba solo (reportado). El clic de teclado (`detail` 0) sí vale.
    const bajoAqui = useRef(false);
    const valido = (ev) => bajoAqui.current || ev.detail === 0;
    const elegir = (fn) => (ev) => { if (!valido(ev)) return; onCerrar(); fn?.(); };

    return createPortal(
        <div
            className={`menu-acciones__fondo${saliendo ? ' menu-acciones__fondo--sale' : ''}`}
            onPointerDown={() => { bajoAqui.current = true; }}
            onClick={(ev) => { if (valido(ev)) onCerrar(); }}
            onContextMenu={(ev) => { ev.preventDefault(); onCerrar(); }}
        >
            <div
                ref={ref}
                className={`menu-acciones${saliendo ? ' menu-acciones--sale' : ''}`}
                role="menu"
                aria-label={titulo}
                onClick={(ev) => ev.stopPropagation()}
                onContextMenu={(ev) => ev.preventDefault()}
            >
                <div key={pila.length} className="menu-acciones__contenido">
                {pila.length > 0 && (
                    <button type="button" role="menuitem" className="menu-acciones__fila menu-acciones__fila--volver" onClick={(ev) => { if (valido(ev)) onCambiar(null); }}>
                        <IonIcon icon={chevronBack} aria-hidden="true" />
                        <span>{pila[pila.length - 1].titulo ?? 'Volver'}</span>
                    </button>
                )}
                {(titulo || subtitulo) && (
                    <div className="menu-acciones__cabeza">
                        {titulo && <span className="menu-acciones__titulo">{titulo}</span>}
                        {subtitulo && <span className="menu-acciones__subtitulo">{subtitulo}</span>}
                    </div>
                )}
                {/* Contenido propio (la brújula del equipo): recibe `cerrar`. */}
                {cuerpo && <div className="menu-acciones__cuerpo">{typeof cuerpo === 'function' ? cuerpo(onCerrar) : cuerpo}</div>}
                {fichas.length > 0 && (
                    <div className="menu-acciones__fichas" role="group" aria-label={titulo}>
                        {fichas.map((f) => (
                            <button
                                key={f.clave}
                                type="button"
                                role="menuitemradio"
                                aria-checked={Boolean(f.activa)}
                                className={`menu-acciones__ficha${f.activa ? ' menu-acciones__ficha--activa' : ''}`}
                                onClick={elegir(f.alElegir)}
                            >
                                {f.icono}
                                <span>{f.etiqueta}</span>
                            </button>
                        ))}
                    </div>
                )}
                {acciones.map((a) => (
                    <button
                        key={a.texto}
                        type="button"
                        role="menuitem"
                        disabled={a.desactivada}
                        aria-haspopup={a.submenu ? 'menu' : undefined}
                        className={`menu-acciones__fila${a.peligro ? ' menu-acciones__fila--peligro' : ''}`}
                        onClick={a.submenu ? (ev) => { if (valido(ev)) onCambiar(a.submenu); } : elegir(a.alElegir)}
                    >
                        {a.icono && <IonIcon icon={a.icono} aria-hidden="true" />}
                        <span>{a.texto}</span>
                        {a.submenu && <IonIcon className="menu-acciones__mas" icon={chevronForward} aria-hidden="true" />}
                    </button>
                ))}
                </div>
            </div>
        </div>,
        document.body,
    );
}

export default MenuAcciones;
