/**
 * Secciones de renglones: el lenguaje de bits/Lista (losetas de superficie
 * elevada, hairlines, tokens) para los paneles de datos del detalle de una
 * parcela y sus formularios. Reemplazan a IonList/IonListHeader/IonItem/
 * IonLabel/IonNote conservando su forma — `slot="start"` y `slot="end"` en
 * los hijos de un Renglon —, así que la estructura de cada panel no cambia
 * al migrarlo; lo que cambia es quién lo dibuja.
 *
 *     <Seccion>
 *         <SeccionTitulo>Cultivos</SeccionTitulo>
 *         <Renglon>
 *             <IonIcon slot="start" icon={leafOutline} />
 *             <Rotulo><h3>Maíz</h3><p>4 mecates</p></Rotulo>
 *             <Nota slot="end">Goteo</Nota>
 *         </Renglon>
 *     </Seccion>
 *
 * Un Renglon con `onClick` es un botón entero (y con `detail`, su flecha).
 * `lines="none"` quita la línea de debajo.
 */
import { useRouter } from '../../utils/enrutador';
import { Children, Fragment, isValidElement, useId, useLayoutEffect, useRef } from 'react';
import { IonIcon } from '@ionic/react';
import { chevronForward } from 'ionicons/icons';
import './Seccion.css';

export function Seccion({ children, className = '', ...resto }) {
    return <section className={`seccion ${className}`.trim()} {...resto}>{children}</section>;
}

export function SeccionTitulo({ children, className = '' }) {
    return <header className={`seccion__titulo ${className}`.trim()}>{children}</header>;
}

/**
 * ¿La parte FINAL bajó a su propia línea? Entonces se alinea con el TEXTO
 * (Seccion.css, `[data-fin-abajo]`) en vez de quedarse pegada a la derecha,
 * y la flecha, si la hay, se queda arriba. CSS no sabe cuándo un elemento
 * flexible salta de línea: se mide. Reportado en pantallas angostas: el
 * correo de "Soporte" y el "Apagadas" de Notificaciones bajaban y se iban
 * al borde derecho, lejos de lo que nombran.
 */
function useFinAbajo(conFin) {
    const ref = useRef(null);
    useLayoutEffect(() => {
        const fila = ref.current;
        if (!fila || !conFin) return undefined;
        const medir = () => {
            const cuerpo = fila.querySelector(':scope > .renglon__cuerpo');
            const fin = fila.querySelector(':scope > .renglon__fin');
            if (!cuerpo || !fin) return;
            const c = cuerpo.getBoundingClientRect();
            const abajo = fin.getBoundingClientRect().top >= c.bottom - 1;
            if (abajo) {
                const sangria = c.left - fila.getBoundingClientRect().left - parseFloat(getComputedStyle(fila).paddingInlineStart || '0');
                fila.style.setProperty('--renglon-sangria', `${Math.max(0, Math.round(sangria))}px`);
            }
            fila.toggleAttribute('data-fin-abajo', abajo);
        };
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(fila);
        return () => ro.disconnect();
    }, [conFin]);
    return ref;
}

export function Renglon({
    children, lines, onClick, button, detail, disabled, className = '', style,
    routerLink, routerDirection = 'forward', ...resto
}) {
    // `routerLink` como en IonItem: navega con el router de Ionic (después
    // del `onClick`, si no lo cancela). Sin esto la prop llegaba al DOM y la
    // fila no llevaba a ningún sitio (la de "Mi cuenta" en Preferencias).
    const router = useRouter();
    const idCuerpo = useId();
    const alTocar = routerLink
        ? (e) => { onClick?.(e); if (!e.defaultPrevented) router.push(routerLink, routerDirection); }
        : onClick;
    const inicio = [];
    const fin = [];
    const cuerpo = [];
    // Un <>…</> con varias acciones `slot="end"` (Catálogo) se abre y se
    // reparte hijo por hijo: sin esto el fragmento entero —sin slot— caía al
    // cuerpo y los botones se apilaban en medio del renglón (reportado:
    // "catálogo se ve extraño").
    const repartir = (c) => {
        if (isValidElement(c) && c.type === Fragment) { Children.forEach(c.props.children, repartir); return; }
        const slot = isValidElement(c) ? c.props.slot : undefined;
        if (slot === 'start') inicio.push(c);
        else if (slot === 'end') fin.push(c);
        else if (c != null && c !== false) cuerpo.push(c);
    };
    Children.forEach(children, repartir);
    const filaRef = useFinAbajo(fin.length > 0);
    const pulsable = Boolean(alTocar || button);
    const clases = [
        'renglon',
        lines === 'none' && 'renglon--sin-linea',
        pulsable && 'renglon--pulsable',
        className,
    ].filter(Boolean).join(' ');
    if (pulsable) {
        // Tocable ENTERO sin meter nada interactivo dentro de un <button>
        // (HTML inválido; React lo señalaba en Usuarios y Candidatos, y el
        // lector de pantalla leía casilla, texto y botones como uno solo):
        // el botón es una capa transparente que cubre la fila POR DEBAJO y
        // toma su nombre del texto (`aria-labelledby`); lo interactivo de
        // los lados o del propio texto (un enlace) va encima (Seccion.css).
        return (
            <div ref={filaRef} className={clases} style={style}>
                <button
                    type="button"
                    className="renglon__boton"
                    onClick={alTocar}
                    disabled={disabled}
                    aria-labelledby={resto['aria-label'] ? undefined : idCuerpo}
                    {...resto}
                />
                {inicio.length > 0 && <span className="renglon__inicio">{inicio}</span>}
                <span className="renglon__cuerpo" id={idCuerpo}>{cuerpo}</span>
                {fin.length > 0 && <span className="renglon__fin">{fin}</span>}
                {detail && <IonIcon className="renglon__flecha" icon={chevronForward} aria-hidden="true" />}
            </div>
        );
    }
    return (
        <div ref={filaRef} className={clases} style={style} {...resto}>
            {inicio.length > 0 && <span className="renglon__inicio">{inicio}</span>}
            <span className="renglon__cuerpo">{cuerpo}</span>
            {fin.length > 0 && <span className="renglon__fin">{fin}</span>}
        </div>
    );
}

export function Rotulo({ children, className = '', color, style }) {
    return (
        <div
            className={`renglon__texto ${className}`.trim()}
            style={color ? { ...style, color: `var(--ion-color-${color})` } : style}
        >
            {children}
        </div>
    );
}

export function Nota({ children, className = '', color, style }) {
    return (
        <span
            className={`renglon__nota ${className}`.trim()}
            style={color ? { ...style, color: `var(--ion-color-${color})` } : style}
        >
            {children}
        </span>
    );
}

/**
 * Un campo de texto con su rótulo encima, dentro de un Renglon. Nativo
 * (<input>): teclado, autocompletar y lector de pantalla del sistema.
 * `onIonInput` (cada tecla) y `onIonChange` (al salir del campo) con la
 * forma de IonInput (`e.detail.value`) para migrar sin tocar los
 * manejadores.
 */
export function Campo({ label, value, onIonInput, onIonChange, readOnly, className = '', helperText, error, multilinea = false, autoGrow, ...resto }) {
    // `error`: el mensaje de validación, que además marca el control
    // (`aria-invalid`) y pinta el filo en peligro (Seccion.css). Sustituye a
    // las clases `ion-invalid ion-touched` de IonInput, que sobre un <input>
    // nativo no hacían nada.
    // Con `onIonInput` el campo es controlado; con solo `onIonChange` (o sin
    // nada) va suelto con su valor inicial, que es como se comporta IonInput
    // — controlado sin `onChange` no dejaría escribir. De SOLO LECTURA
    // siempre controlado: nadie escribe en él, así que su valor solo puede
    // venir de fuera, y suelto se quedaba en el del primer render (reportado:
    // Mi perfil detectó "Progreso", lo guardó, y el campo seguía en "Sin
    // municipio").
    const Etiqueta = multilinea ? 'textarea' : 'input';
    // El área de texto mide lo que su contenido TAMBIÉN al aparecer y cuando
    // el valor llega de fuera, no solo al teclear: con sus 3 renglones fijos,
    // la descripción de un parámetro salía cortada a media frase al abrir el
    // panel (reportado: "el panel queda chocho en alto"). Sin nada que medir
    // (panel plegado), no se toca.
    const area = useRef(null);
    const crece = multilinea && autoGrow !== false;
    useLayoutEffect(() => {
        const el = area.current;
        if (!crece || !el || !el.scrollHeight) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [crece, value]);
    const control = (
        <Etiqueta
            ref={multilinea ? area : undefined}
            className={`campo__entrada${multilinea ? ' campo__entrada--multilinea' : ''}`}
            {...(onIonInput || readOnly ? { value: value ?? '' } : { defaultValue: value ?? '' })}
            readOnly={readOnly}
            aria-invalid={error ? 'true' : undefined}
            rows={multilinea ? 3 : undefined}
            onChange={onIonInput ? (e) => onIonInput({ detail: { value: e.target.value }, target: e.target }) : undefined}
            onBlur={onIonChange ? (e) => onIonChange({ detail: { value: e.target.value }, target: e.target }) : undefined}
            onInput={crece ? (e) => { e.currentTarget.style.height = 'auto'; e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`; } : undefined}
            {...resto}
        />
    );
    // Sin rótulo propio, SOLO el control: quien lo usa suele envolverlo en su
    // propio <label> con su etiqueta, y dos <label> anidados son HTML
    // inválido (visto en el formulario del catálogo).
    if (!label && !helperText && !error) return control;
    return (
        <label className={`campo ${className}`.trim()}>
            {label && <span className="campo__rotulo">{label}</span>}
            {control}
            {error
                ? <span className="campo__ayuda campo__ayuda--error" role="alert">{error}</span>
                : helperText && <span className="campo__ayuda">{helperText}</span>}
        </label>
    );
}
