/**
 * Un desplegable de una opción. Adaptado de React Bits (GlideSelect) y
 * con la API de `IonSelect`, al que sustituye en toda la app (decidido con
 * el usuario: de Ionic queda el armazón; los controles son de React Bits).
 *
 *     <GlideSelect label="Mes" labelPlacement="stacked" value={v}
 *                  onIonChange={(e) => set(e.detail.value)}>
 *         <Opcion value={1}>Enero</Opcion>
 *     </GlideSelect>
 *
 * Lo que conserva: la pastilla que se DESLIZA entre opciones (no salta),
 * el menú que aparece con escala desde el disparador, recorrer las opciones
 * con el dedo y soltar para elegir, teclado completo (flechas, Inicio/Fin,
 * letra para saltar, Esc) y la etiqueta que se funde al cambiar.
 *
 * Lo que cambia:
 *   · El menú va en una capa POR ENCIMA de todo (portal al <body>, fijo
 *     junto al disparador). Dentro de un `ion-list` o de un modal, un menú
 *     absoluto quedaba recortado: Ionic les pone `overflow`/`contain`.
 *     Se recoloca al desplazar y se cierra al tocar fuera.
 *   · Rótulo como el de `IonSelect`: `label` a la izquierda (`start`) o
 *     encima (`stacked`); sin `label`, `aria-label`.
 *   · Colores por tokens; iconos de Ionic en vez de @hugeicons.
 *   · `onIonChange({ detail: { value } })`, como Ionic.
 *   · Con reducir movimiento: sin escala ni deslizamiento (solo opacidad).
 */
import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IonIcon } from '@ionic/react';
import { checkmark, chevronDown } from 'ionicons/icons';
import './GlideSelect.css';

const FILA = 36;
const HUECO = 1;
const PAD = 4;
const SEPARACION = 6;
const PASO = FILA + HUECO;

/** Una opción: solo lleva datos; la pinta GlideSelect. */
export function Opcion() {
    return null;
}

const textoDe = (nodo) => {
    if (nodo == null || typeof nodo === 'boolean') return '';
    if (typeof nodo === 'string' || typeof nodo === 'number') return String(nodo);
    if (Array.isArray(nodo)) return nodo.map(textoDe).join('');
    if (isValidElement(nodo)) return textoDe(nodo.props.children);
    return '';
};

export default function GlideSelect({
    children, value, onIonChange, placeholder = 'Elige…', disabled = false,
    label, labelPlacement = 'start', 'aria-label': ariaLabel, className = '',
}) {
    const opciones = Children.toArray(children)
        .filter(isValidElement)
        .map((c) => ({ value: c.props.value, etiqueta: c.props.children, disabled: !!c.props.disabled, texto: textoDe(c.props.children) }));
    const elegida = opciones.findIndex((o) => o.value === value);
    const [fase, setFase] = useState('cerrado'); // cerrado | abierto | cerrando
    const [activa, setActiva] = useState(null);
    const [pos, setPos] = useState(null);
    const raizRef = useRef(null);
    const botonRef = useRef(null);
    const menuRef = useRef(null);
    const pildoraRef = useRef(null);
    const salto = useRef(false);
    const reloj = useRef(0);
    const arrastre = useRef(null);
    const atendido = useRef(false);
    // El dedo que abrió el menú desde el disparador y sigue abajo: con él se
    // recorre la lista sin levantar (ver `onPointerDown` del disparador).
    const desdeElDisparador = useRef(null);
    const recienAbierto = useRef(false);
    const id = useId();

    // Dónde va el menú: debajo del disparador, o encima si no cabe. El ANCHO
    // lo da su contenido (mínimo el del disparador, máximo la pantalla): con
    // un ancho fijo, las opciones largas se salían del menú. Se ancla por el
    // lado en que cabe: pegado a la izquierda del disparador, o a su derecha
    // si el disparador está cerca del borde derecho.
    const colocar = () => {
        const b = botonRef.current?.getBoundingClientRect();
        if (!b) return;
        const alto = Math.min(opciones.length * PASO + PAD * 2, window.innerHeight * 0.6);
        const abajo = b.bottom + SEPARACION + alto <= window.innerHeight - 8;
        const maximo = window.innerWidth - 16;
        const aLaDerecha = b.left + Math.min(maximo, 280) > window.innerWidth - 8;
        setPos({
            minimo: Math.min(b.width, maximo),
            maximo,
            ...(aLaDerecha
                ? { der: Math.max(8, window.innerWidth - b.right) }
                : { izq: Math.max(8, b.left) }),
            arriba: abajo ? b.bottom + SEPARACION : Math.max(8, b.top - SEPARACION - alto),
            alto,
            lado: abajo ? 'abajo' : 'arriba',
        });
    };

    const abrir = (conTeclado) => {
        if (disabled || opciones.length === 0) return;
        clearTimeout(reloj.current);
        salto.current = true;
        colocar();
        setActiva(elegida >= 0 ? elegida : conTeclado ? 0 : null);
        setFase('abierto');
    };
    const cerrar = (inmediato) => {
        setActiva(null);
        clearTimeout(reloj.current);
        if (inmediato || !menuRef.current) { setFase('cerrado'); return; }
        menuRef.current.dataset.estado = 'cerrado';
        setFase('cerrando');
        reloj.current = setTimeout(() => setFase('cerrado'), 140);
    };
    const elegir = (i) => {
        const o = opciones[i];
        if (!o || o.disabled) { cerrar(true); return; }
        if (o.value !== value) {
            onIonChange?.({ detail: { value: o.value }, target: { value: o.value } });
            if (raizRef.current) raizRef.current.dataset.cambio = '';
        }
        cerrar(true);
        botonRef.current?.focus({ preventScroll: true });
    };

    // Al abrir: el menú entra con escala (el CSS lo anima de "cerrado" a
    // "abierto") y la pastilla aparece YA sobre la elegida, sin deslizarse.
    useLayoutEffect(() => {
        if (fase !== 'abierto' || !menuRef.current) return;
        const m = menuRef.current;
        m.dataset.estado = 'cerrado';
        void m.offsetHeight;
        m.dataset.estado = 'abierto';
        const p = pildoraRef.current;
        if (p) {
            p.style.transition = 'none';
            p.style.transform = `translateY(${Math.max(0, elegida) * PASO}px)`;
            p.style.opacity = '0';
            void p.offsetHeight;
            p.style.transition = '';
        }
        // La elegida a la vista si la lista desplaza.
        if (elegida > 0) m.scrollTop = Math.max(0, elegida * PASO - m.clientHeight / 2);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fase]);

    // La pastilla sigue a la activa: se desliza entre filas (la gracia del
    // componente) salvo el primer salto al abrir.
    useLayoutEffect(() => {
        const p = pildoraRef.current;
        if (!p || fase !== 'abierto') return;
        if (activa === null) { p.style.opacity = '0'; return; }
        const saltar = salto.current || p.style.opacity !== '1';
        p.style.transitionDuration = saltar ? '0ms, 150ms' : '';
        p.style.transform = `translateY(${activa * PASO}px)`;
        p.style.opacity = '1';
        salto.current = false;
    }, [activa, fase]);

    // Fuera: tocar en otro sitio cierra; desplazar la pantalla lo recoloca.
    useEffect(() => {
        if (fase === 'cerrado') return undefined;
        const fuera = (e) => {
            if (raizRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
            cerrar(false);
        };
        // Desplazar la pantalla CIERRA el menú, no lo persigue. Iba
        // recolocándose, y bastaba con que el disparador se saliera de la
        // vista para dejar una lista flotando sola en mitad de la pantalla
        // (reportado con captura). Es lo que hace un `<select>` nativo.
        // El desplazamiento de la PROPIA lista no cuenta.
        let raf = 0;
        const seguir = (e) => {
            if (menuRef.current?.contains(e.target)) return;
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => {
                const b = botonRef.current?.getBoundingClientRect();
                // Fuera de la vista (o casi): se cierra. Si sigue a la vista,
                // se recoloca — un desplazamiento corto no debería cerrar un
                // menú que el usuario acaba de abrir.
                const fuera = !b || b.bottom < 8 || b.top > window.innerHeight - 8;
                if (fuera) cerrar(true); else colocar();
            });
        };
        document.addEventListener('pointerdown', fuera, true);
        window.addEventListener('scroll', seguir, true);
        window.addEventListener('resize', seguir);
        // El contenido de Ionic se desplaza en su propio `.inner-scroll`
        // (shadow DOM): su `scroll` no llega a `window` ni burbujea hasta
        // aquí sin la fase de captura de arriba en ALGUNOS navegadores, así
        // que además se escucha en la caja concreta.
        const caja = botonRef.current?.closest('ion-content')?.shadowRoot?.querySelector('.inner-scroll');
        caja?.addEventListener('scroll', seguir, { passive: true });
        return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('pointerdown', fuera, true);
            window.removeEventListener('scroll', seguir, true);
            window.removeEventListener('resize', seguir);
            caja?.removeEventListener('scroll', seguir);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fase]);
    useEffect(() => () => clearTimeout(reloj.current), []);

    // ── Mantener y deslizar, con el DEDO ────────────────────────────────────
    // El gesto del escritorio (bajar, recorrer, soltar) llevado al táctil, que
    // es como se comportan los menús nativos de iOS. Con eventos `touch` y no
    // de puntero: iOS cancela el puntero en cuanto sospecha que el gesto es un
    // desplazamiento, y el arrastre se moría a medias.
    //
    // Criterio: solo se arma si la lista CABE ENTERA. Si hay que desplazarla,
    // arrastrar significa moverla —lo que espera cualquiera— y elegir se hace
    // con un segundo toque. Eso lo decide `desdeElDisparador.tactil`, que se
    // apaga aquí mismo al abrir si el menú no cabe.
    useEffect(() => {
        if (fase !== 'abierto') return undefined;
        const d = desdeElDisparador.current;
        if (!d?.tactil) return undefined;
        // El que se desplaza es el MENÚ (`overflow-y: auto` vive ahí, no en la
        // lista de dentro): preguntárselo a la lista daba siempre "cabe", el
        // arrastre seguía armado y su `preventDefault` dejaba las opciones de
        // abajo fuera de alcance — el "no me deja desplazar la opción".
        const caja = menuRef.current;
        if (caja && caja.scrollHeight > caja.clientHeight + 1) {
            desdeElDisparador.current = null;
            return undefined;
        }
        const filaEnPunto = (x, y) => {
            const fila = document.elementFromPoint(x, y)?.closest('[data-indice]');
            return fila && menuRef.current?.contains(fila) ? Number(fila.dataset.indice) : null;
        };
        const alMover = (e) => {
            const g = desdeElDisparador.current;
            if (!g || e.touches.length !== 1) return;
            const t = e.touches[0];
            if (!g.movido && Math.hypot(t.clientX - g.x, t.clientY - g.y) < 8) return;
            g.movido = true;
            // El gesto es nuestro: sin esto la página se desplaza debajo y la
            // lista se va del dedo.
            if (e.cancelable) e.preventDefault();
            const i = filaEnPunto(t.clientX, t.clientY);
            setActiva((prev) => (prev === i ? prev : i));
        };
        const alSoltar = (e) => {
            const g = desdeElDisparador.current;
            desdeElDisparador.current = null;
            if (!g?.movido) return;
            const t = e.changedTouches?.[0];
            const i = t ? filaEnPunto(t.clientX, t.clientY) : null;
            if (i !== null) elegir(i); else setActiva(null);
        };
        document.addEventListener('touchmove', alMover, { passive: false });
        document.addEventListener('touchend', alSoltar, { passive: true });
        document.addEventListener('touchcancel', alSoltar, { passive: true });
        return () => {
            document.removeEventListener('touchmove', alMover);
            document.removeEventListener('touchend', alSoltar);
            document.removeEventListener('touchcancel', alSoltar);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fase]);

    const siguiente = (desde, dir) => {
        const n = opciones.length;
        for (let k = 1; k <= n; k++) {
            const i = (desde + dir * k + n * 2) % n;
            if (!opciones[i].disabled) return i;
        }
        return desde;
    };
    const alTeclado = (e) => {
        const k = e.key;
        if (fase !== 'abierto') {
            if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(k)) { e.preventDefault(); abrir(true); }
            return;
        }
        const actual = activa ?? Math.max(0, elegida);
        const ir = (i) => { e.preventDefault(); salto.current = false; setActiva(i); };
        if (k === 'ArrowDown') ir(siguiente(actual, 1));
        else if (k === 'ArrowUp') ir(siguiente(actual, -1));
        else if (k === 'Home') ir(siguiente(-1, 1));
        else if (k === 'End') ir(siguiente(opciones.length, -1));
        else if (k === 'Enter' || k === ' ') { e.preventDefault(); elegir(actual); }
        else if (k === 'Escape' || k === 'Tab') { if (k === 'Escape') e.preventDefault(); cerrar(true); }
        else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
            const c = k.toLowerCase();
            for (let d = 1; d <= opciones.length; d++) {
                const i = (actual + d) % opciones.length;
                if (opciones[i].texto.toLowerCase().startsWith(c)) { ir(i); break; }
            }
        }
    };

    // ── Elegir ────────────────────────────────────────────────────────────
    // Con RATÓN, la gracia del original: bajar, recorrer y soltar elige.
    // Con el DEDO, solo un toque de verdad: bajar y soltar casi en el mismo
    // sitio. Recorrer con el dedo DESPLAZA la lista (y el navegador cancela el
    // puntero) — antes bastaba con pasar por encima para elegir (reportado:
    // "solo por pasar tantito se activa, no necesito presionarlos").
    // Recibe el punto de referencia (`a`), no lo relee de `arrastre.current`:
    // `alSoltar` lo pone en `null` ANTES de calcular la fila (para que un
    // segundo puntero no reuse el arrastre a medio soltar), y si esta función
    // volviera a leer la ref ya no encontraría nada — el click con ratón
    // jamás elegía nada, aunque el menú se abriera bien (reportado: "no me
    // deja seleccionar nada... falla en touch y mouse").
    const filaEn = (a, y) => {
        if (!a) return null;
        const i = Math.floor((y - a.arriba - PAD) / PASO);
        return i >= 0 && i < opciones.length ? i : null;
    };
    const alBajar = (e) => {
        if (arrastre.current) return;
        const tactil = e.pointerType !== 'mouse';
        if (!tactil) {
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
        }
        const nuevo = {
            id: e.pointerId, tactil, x: e.clientX, y: e.clientY,
            arriba: e.currentTarget.getBoundingClientRect().top,
        };
        arrastre.current = nuevo;
        if (!tactil) setActiva(filaEn(nuevo, e.clientY));
    };
    const alMover = (e) => {
        const a = arrastre.current;
        if (!a || a.id !== e.pointerId) return;
        if (a.tactil) {
            // Se movió: es un desplazamiento, no un toque.
            if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > 8) arrastre.current = null;
            return;
        }
        const i = filaEn(a, e.clientY);
        if (i !== activa) setActiva(i);
    };
    const alSoltar = (e) => {
        const a = arrastre.current;
        if (!a || a.id !== e.pointerId) return;
        arrastre.current = null;
        if (e.type !== 'pointerup') return;
        if (a.tactil) {
            const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-indice]');
            if (fila && menuRef.current?.contains(fila)) elegir(Number(fila.dataset.indice));
            return;
        }
        const i = filaEn(a, e.clientY);
        if (i !== null) elegir(i);
    };
    const alPasar = (e) => {
        if (e.pointerType !== 'mouse' || arrastre.current) return;
        const fila = e.target.closest('[data-indice]');
        if (fila) setActiva(Number(fila.dataset.indice));
    };

    const vacia = elegida < 0;
    return (
        <div
            ref={raizRef}
            className={`glide-select glide-select--${label ? labelPlacement : 'solo'} ${className}`.trim()}
            data-desactivado={disabled ? '' : undefined}
            onAnimationEnd={(e) => { if (e.animationName === 'gs-cambio' && raizRef.current) delete raizRef.current.dataset.cambio; }}
        >
            {label && <label className="glide-select__rotulo" htmlFor={`${id}-b`}>{label}</label>}
            <button
                id={`${id}-b`}
                ref={botonRef}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={fase === 'abierto'}
                aria-controls={`${id}-l`}
                aria-activedescendant={fase === 'abierto' && activa !== null ? `${id}-${activa}` : undefined}
                aria-label={label ? undefined : ariaLabel}
                disabled={disabled}
                className="glide-select__disparador"
                // Ratón: abre al BAJAR (para poder bajar-recorrer-soltar). Dedo:
                // al TOCAR (click), o un desplazamiento que empiece encima del
                // disparador lo abría sin querer.
                //
                // El click NO se descarta mirando su `pointerType`: en iOS
                // Safari el click que sigue a un toque llega con
                // `pointerType: "mouse"`, así que el toque se ignoraba en
                // `pointerdown` (por ser táctil) Y en `click` (por decir
                // ratón) y el select no abría nunca (reportado: "los select
                // están rotos en touch"). Lo que se recuerda es si ESTE gesto
                // ya se atendió al bajar; si no, lo atiende el click.
                onPointerDown={(e) => {
                    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
                    if (e.pointerType === 'mouse') {
                        e.currentTarget.focus({ preventScroll: true });
                        atendido.current = true;
                        // Si el click no llega (se soltó fuera), que no se coma el siguiente.
                        setTimeout(() => { atendido.current = false; }, 300);
                        if (fase === 'abierto') { cerrar(false); return; }
                        abrir(false);
                        // Con el botón ABAJO se puede recorrer la lista y soltar
                        // sobre la opción — el gesto del original de React Bits,
                        // que hasta ahora solo estaba documentado: `alBajar` vive
                        // en la lista y nunca llegaba a armarse porque el
                        // `pointerdown` había ocurrido aquí, en el disparador.
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
                        desdeElDisparador.current = { id: e.pointerId, x: e.clientX, y: e.clientY, movido: false };
                        return;
                    }
                    // ── Dedo: mantener y deslizar, igual que con el ratón ────
                    // Antes el dedo SOLO abría al soltar (click) y había que
                    // dar un segundo toque en la opción; mantener pulsado y
                    // arrastrar no hacía nada (reportado: "en touch no me
                    // deja mantener presionado y deslizar como si fuera un
                    // hover"). Ahora el mismo gesto vale para los dos: se abre
                    // al bajar y ESTE dedo ya puede recorrer la lista.
                    // Si se suelta sin moverse, el menú se queda abierto y se
                    // elige con un segundo toque, como siempre.
                    if (fase === 'abierto') return;
                    abrir(false);
                    recienAbierto.current = true;
                    setTimeout(() => { recienAbierto.current = false; }, 400);
                    // El seguimiento del dedo va con eventos TÁCTILES y no con
                    // los de puntero: en iOS, en cuanto el navegador cree que
                    // el gesto es un desplazamiento, cancela el puntero y el
                    // arrastre se pierde a medias (reportado: "primero trata
                    // de hacer scroll y no responde casi nunca"). Con
                    // `touchmove` no pasivo se le quita el gesto en cuanto se
                    // ve que el dedo va a la lista, y el menú responde igual
                    // que el "hover" del escritorio. Se arma en
                    // `seguirConElDedo` (efecto de abajo).
                    desdeElDisparador.current = { id: e.pointerId, x: e.clientX, y: e.clientY, movido: false, tactil: true };
                }}
                onPointerMove={(e) => {
                    // Solo el ratón: el dedo va por `seguirConElDedo`.
                    const d = desdeElDisparador.current;
                    if (!d || d.tactil || d.id !== e.pointerId) return;
                    if (!d.movido && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
                    d.movido = true;
                    const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-indice]');
                    const i = fila && menuRef.current?.contains(fila) ? Number(fila.dataset.indice) : null;
                    if (i !== activa) setActiva(i);
                }}
                onPointerUp={(e) => {
                    const d = desdeElDisparador.current;
                    if (!d || d.tactil || d.id !== e.pointerId) return;
                    desdeElDisparador.current = null;
                    // Se movió: elige lo que haya debajo del puntero (y si
                    // salió del menú, no elige nada pero lo deja abierto).
                    if (!d.movido) return;
                    const fila = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-indice]');
                    if (fila && menuRef.current?.contains(fila)) elegir(Number(fila.dataset.indice));
                    else setActiva(null);
                }}
                onPointerCancel={() => { if (!desdeElDisparador.current?.tactil) desdeElDisparador.current = null; }}
                onClick={(e) => {
                    if (atendido.current) { atendido.current = false; return; }
                    if (disabled || e.detail === 0) return;
                    // En táctil el menú ya lo abrió `pointerdown`; este click
                    // es el final de ESE mismo toque y no debe cerrarlo.
                    if (recienAbierto.current) { recienAbierto.current = false; return; }
                    if (fase === 'abierto') cerrar(false); else abrir(false);
                }}
                onKeyDown={alTeclado}
            >
                <span className="glide-select__valor" key={String(value)} data-vacio={vacia ? '' : undefined}>
                    {vacia ? placeholder : opciones[elegida].etiqueta}
                </span>
                <IonIcon icon={chevronDown} className="glide-select__flecha" aria-hidden="true" />
            </button>
            {fase !== 'cerrado' && !disabled && pos && createPortal(
                <div
                    ref={menuRef}
                    className="glide-select__menu"
                    data-estado="abierto"
                    data-lado={pos.lado}
                    style={{
                        left: pos.izq, right: pos.der, top: pos.arriba,
                        minWidth: pos.minimo, maxWidth: pos.maximo, maxHeight: pos.alto,
                    }}
                >
                    <div
                        id={`${id}-l`}
                        role="listbox"
                        aria-label={label || ariaLabel}
                        className="glide-select__lista"
                        data-vivo={activa !== null ? '' : undefined}
                        onPointerOver={alPasar}
                        onPointerDown={alBajar}
                        onPointerMove={alMover}
                        onPointerUp={alSoltar}
                        onPointerCancel={alSoltar}
                        onLostPointerCapture={alSoltar}
                    >
                        <span ref={pildoraRef} className="glide-select__pildora" aria-hidden="true" />
                        {opciones.map((o, i) => (
                            <div
                                key={String(o.value)}
                                id={`${id}-${i}`}
                                role="option"
                                aria-selected={i === elegida}
                                aria-disabled={o.disabled || undefined}
                                data-indice={i}
                                className="glide-select__opcion"
                            >
                                <span className="glide-select__nombre">{o.etiqueta}</span>
                                <IonIcon icon={checkmark} className="glide-select__marca" data-on={i === elegida ? '' : undefined} aria-hidden="true" />
                            </div>
                        ))}
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
}
