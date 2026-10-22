// Lo que comparten la mano guía (components/ManoGuia.jsx) y quien la mueve.
import { mascotaSVG } from './mascota';
import { animacionesActivas } from './movimiento';
import { narrar, vozActiva, fijarVoz, esperaToque, alCambiarEspera } from './vozHojita';

export const esTactil = () => window.matchMedia?.('(hover: none)').matches ?? false;

/** El centro de un elemento en pantalla (selector, elemento o función). */
export function centroDe(sel) {
    const el = typeof sel === 'function' ? sel() : typeof sel === 'string' ? document.querySelector(sel) : sel;
    const r = el?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

// La configuración de driver.js de los tutoriales guiados (el hueco del foco
// se ajusta en cada paso con `setConfig`).
export const BASE_DRIVER = {
    overlayOpacity: 0.35,
    overlayClickBehavior: 'none',
    allowKeyboardControl: false,
    smoothScroll: false,
    popoverClass: 'tutorial-pop',
    closeBtnLabel: 'Salir del tutorial',
};

// ¿Hay una alerta, menú o aviso de Ionic abierto? La guía se PAUSA mientras
// tanto: su capa queda encima de todo y lo dejaba inerte (el «¿Ya terminaste
// de elegir el riego?» del asistente no se podía contestar; medido). Las
// hojas propias del paso (tamaño, riego) no cuentan: esas se guían.
const AVISOS_IONIC = [
    'ion-alert', 'ion-action-sheet', 'ion-popover', 'ion-loading', 'ion-picker', 'ion-modal.aviso-modal',
    // La explicación de un término (QueEsEsto), abierta desde la guía.
    'ion-modal.que-es-esto-hoja',
    // El buscador de lugares: se usa ENCIMA de la guía (quedaba bajo su capa,
    // opaco y sin poder escribir; reportado).
    'ion-modal.mapa-buscador',
].map((s) => `${s}:not(.overlay-hidden)`).join(', ');
// Y mientras el mapa del asistente carga (su velo «Cargando»): guiar sobre
// algo que aún no está es tocar a ciegas (reportado).
const CARGANDO = '.pintor__cargando, .mapa-lienzo-perdido';
// `menus: false`: el menú de acciones (ion-action-sheet) no pausa: quien lo
// llame lo guía (el tutorial del trazo enseña «Editar → Mover/Rotar»).
export const hayAvisoEncima = ({ menus = true } = {}) => Boolean(document.querySelector(menus ? AVISOS_IONIC : AVISOS_IONIC.replace(/ion-action-sheet:not\(\.overlay-hidden\), /, '')))
    || [...document.querySelectorAll(CARGANDO)].some((e) => e.getBoundingClientRect().width > 0);

// Espera a que la pieza a resaltar se QUEDE QUIETA (misma caja varios cuadros
// seguidos) antes de enfocarla: con las animaciones de entrada de las hojas y
// del asistente, el foco y la burbuja salían a medio camino y luego saltaban
// (reportado: "el énfasis no espera a que todo se estabilice"). Mientras
// espera, la burbuja anterior no se ve (`body.tutorial-esperando`).
// Devuelve con qué cancelar.
// (3 cuadros y tope de 0.8 s: con 5 y 1.5 s, terminar de mover o rotar
// tardaba en reaccionar; reportado.)
//
// `alMoverse`: en vez de ESPERAR, enfoca YA y mientras la pieza se mueve lo
// llama cada cuadro (p. ej. `d.refresh()`): el foco la sigue sin hacer
// esperar a nadie (al terminar de mover o rotar se notaba el retraso;
// reportado dos veces).
export function enfocarCuandoQuieto(obtener, enfocar, { cuadros = 3, tope = 800, alMoverse = null } = {}) {
    if (alMoverse) {
        let raf = 0;
        let antes = null;
        let quietos = 0;
        let hecho = false;
        const t0 = performance.now();
        const vuelta = () => {
            const r = obtener()?.getBoundingClientRect();
            if (r && !hecho) { hecho = true; enfocar(); }
            const caja = r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '-';
            if (hecho && caja !== antes) alMoverse();
            quietos = caja === antes ? quietos + 1 : 0;
            antes = caja;
            if (hecho && (quietos >= cuadros || performance.now() - t0 > tope)) return;
            if (!hecho && performance.now() - t0 > tope) { enfocar(); return; }
            raf = requestAnimationFrame(vuelta);
        };
        raf = requestAnimationFrame(vuelta);
        return () => cancelAnimationFrame(raf);
    }
    document.body.classList.add('tutorial-esperando');
    let raf = 0;
    let antes = null;
    let quietos = 0;
    const t0 = performance.now();
    const vuelta = () => {
        const r = obtener()?.getBoundingClientRect();
        const caja = r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '-';
        quietos = caja === antes ? quietos + 1 : 0;
        antes = caja;
        if (quietos >= cuadros || performance.now() - t0 > tope) {
            enfocar();
            document.body.classList.remove('tutorial-esperando');
            return;
        }
        raf = requestAnimationFrame(vuelta);
    };
    raf = requestAnimationFrame(vuelta);
    return () => { cancelAnimationFrame(raf); document.body.classList.remove('tutorial-esperando'); };
}

// La burbuja nunca más alta que la pantalla: si no cabe (teléfono en
// horizontal), el TEXTO se desplaza dentro y la cabecera y los botones quedan
// a la vista. driver.js la centra con un `top` negativo cuando es más alta
// que la ventana, y se cortaba por arriba (reportado con captura). Se mide lo
// que ocupa todo menos el texto y el CSS le da al texto el resto.
function ajustarAlto(pop) {
    const w = pop?.wrapper;
    if (!w?.isConnected) return;
    w.style.setProperty('--tutorial-resto', `${w.offsetHeight - pop.description.offsetHeight}px`);
}

// Al girar el aparato, iPhone avisa el `resize` ANTES de terminar de
// acomodar la pantalla, y driver.js colocaba la burbuja con las medidas
// viejas (quedaba fuera, cortada). Se vuelve a medir y se le pide a driver.js
// que la recoloque (escucha `resize` de la ventana) cuando ya se asentó.
if (typeof window !== 'undefined') {
    let reloj = [];
    const recolocar = () => {
        reloj.forEach(clearTimeout);
        reloj = [120, 400, 900].map((ms) => setTimeout(() => {
            const w = document.querySelector('.driver-popover.tutorial-pop');
            if (!w) return;
            ajustarAlto({ wrapper: w, description: w.querySelector('.driver-popover-description') });
            window.dispatchEvent(new Event('resize'));
        }, ms));
    };
    window.addEventListener('orientationchange', recolocar);
    window.visualViewport?.addEventListener('resize', recolocar);
}

// Las acciones SECUNDARIAS de la burbuja de driver.js (su `onPopoverRender`):
// «Saltar este paso» (a la siguiente parte) y «Repetir la explicación» (de nuevo,
// limpia). Van en su propio renglón, encima de «Salir de la guía» y del botón
// de avanzar, para que no se confundan (pedido: "súper entendible").
//
// `glosario`: [{ texto, alPulsar }] — «¿Qué es el Kc?»… en su propio renglón,
// encima (abre la explicación de data/explicaciones.js).
//
// `animo`: la mascota (utils/mascota.js) junto al título, con esa cara.
// El altavoz de la burbuja (prendido / silenciado), con el color del texto.
const VOZ_SI = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const VOZ_NO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/></svg>';

// «Toca para escucharme»: mientras el navegador no deja hablar (la guía se
// abrió sola y nadie ha tocado la pantalla), la burbuja lo pide a la vista.
// Cualquier toque sirve; con este botón se entiende que hace falta uno
// (pedido). Se quita solo en cuanto Hojita empieza.
function pedirToque(pop) {
    const w = pop.wrapper;
    w.__bajaEspera?.();
    const pintar = () => {
        if (!w.isConnected) { w.__bajaEspera?.(); return; }
        const quiere = esperaToque() && vozActiva();
        let b = w.querySelector('.tutorial-escuchar');
        if (quiere && !b) {
            b = document.createElement('button');
            b.type = 'button';
            b.className = 'tutorial-escuchar';
            b.innerHTML = `${VOZ_SI}<span>Toca para escucharme</span>`;
            pop.description.before(b);
        } else if (!quiere && b) b.remove();
        else return;
        ajustarAlto(pop);
    };
    w.__bajaEspera = alCambiarEspera(pintar);
    pintar();
}

// `anterior`: volver al paso anterior del asistente. `ocultar`: esconder la
// guía para trabajar sin la burbuja encima (en los pasos libres estorbaba;
// reportado) — quien la llama pone con qué volver a verla.
export function conAcciones({ saltarPaso = null, repetir = null, glosario = [], animo = 'contento', anterior = null, ocultar = null, sugerirOcultar = false, reiniciarTodo = null } = {}) {
    return (pop) => {
        // ── Las cuatro bandas de la burbuja ─────────────────────────────
        //   cabecera   la cara, el título, «Ocultar» y la ×, en UNA fila
        //   contenido  el texto y el glosario
        //   navegación paso anterior / saltar / repetir, separada
        //   pie        «Salir de la guía» y el botón que avanza
        // («Ocultar» y la × iban sueltos encima del título y lo partían;
        // reportado: "no está dividido en header, contenido, … y footer".)
        // Los botones van FUERA del título: driver.js no atiende clics que
        // caen dentro de él.
        let cab = pop.wrapper.querySelector('.tutorial-cabecera');
        if (!cab) {
            cab = document.createElement('div');
            cab.className = 'tutorial-cabecera';
            pop.title.before(cab);
            const cara = document.createElement('span');
            cara.className = 'mascota-caja tutorial-mascota';
            const botones = document.createElement('div');
            botones.className = 'tutorial-cabecera__botones';
            cab.append(cara, pop.title, botones);
        }
        const cara = cab.querySelector('.tutorial-mascota');
        cara.hidden = !animo;
        if (animo) cara.innerHTML = mascotaSVG(animo);
        const botones = cab.querySelector('.tutorial-cabecera__botones');
        // Lo que dice esta burbuja, para la voz de Hojita (utils/vozHojita.js).
        const decir = `${pop.title.textContent}. ${pop.description.textContent}`;
        // La voz, a la vista: el altavoz la prende o la apaga ahí mismo.
        botones.querySelector('.tutorial-voz')?.remove();
        const voz = document.createElement('button');
        voz.type = 'button';
        voz.className = 'tutorial-voz';
        const pintarVoz = () => {
            const si = vozActiva();
            voz.setAttribute('aria-pressed', String(si));
            voz.title = si ? 'Silenciar al asistente' : 'Escuchar al asistente';
            voz.setAttribute('aria-label', voz.title);
            voz.innerHTML = si ? VOZ_SI : VOZ_NO;
        };
        pintarVoz();
        voz.addEventListener('click', () => { fijarVoz(!vozActiva(), decir, pop.wrapper); pintarVoz(); });
        botones.prepend(voz);
        // ↺ Empezar la guía desde el principio (con confirmación). En la
        // cabecera, aparte de «Repetir la explicación», que es solo del paso
        // (pedido: "un botón en el header que reinicie todos los pasos").
        botones.querySelector('.tutorial-reiniciar')?.remove();
        if (reiniciarTodo) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'tutorial-reiniciar';
            b.title = 'Empezar la guía desde el principio';
            b.setAttribute('aria-label', b.title);
            b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';
            b.addEventListener('click', () => confirmarEnBurbuja({
                pregunta: '¿Empezar la guía desde el principio? Lo que ya hiciste se queda.',
                si: 'Empezar de nuevo',
                animo: 'pensativo',
                alConfirmar: reiniciarTodo,
            }));
            botones.prepend(b);
        }
        botones.querySelector('.tutorial-ocultar')?.remove();
        if (ocultar) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `tutorial-ocultar${sugerirOcultar ? ' tutorial-ocultar--sugerido' : ''}`;
            b.textContent = 'Ocultar';
            b.title = 'Ocultar la guía para trabajar; vuelve con «Guía»';
            // Se va con su animación (hacia arriba, achicándose) y LUEGO se
            // oculta: de golpe no se entendía a dónde se había ido.
            b.addEventListener('click', () => {
                // De dónde sale la burbuja: la pastilla «Guía» vuela desde ahí
                // a su sitio (que se vea a dónde se fue; pedido).
                const r = pop.wrapper.getBoundingClientRect();
                const desde = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                pop.wrapper.classList.add('tutorial-pop--saliendo');
                document.querySelector('.driver-overlay')?.classList.add('tutorial-capa--saliendo');
                setTimeout(() => ocultar(desde), animacionesActivas() ? 200 : 0);
            });
            botones.append(b);
        }
        const cerrar = pop.wrapper.querySelector('.driver-popover-close-btn');
        if (cerrar && cerrar.parentElement !== botones) botones.append(cerrar);

        pop.wrapper.querySelector('.tutorial-glosario')?.remove();
        if (glosario.length) {
            const g = document.createElement('div');
            g.className = 'tutorial-glosario';
            for (const { texto, alPulsar } of glosario) {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'tutorial-glosa';
                b.textContent = texto;
                b.addEventListener('click', alPulsar);
                g.appendChild(b);
            }
            pop.description.after(g);
        }
        pop.wrapper.querySelector('.tutorial-acciones')?.remove();
        // Hojita lo dice en voz alta (si su voz está prendida). La burbuja ya
        // se pinta asentada (las guías esperan a que la fase se sostenga), así
        // que no habla de lo que solo pasó un instante.
        narrar(decir, pop.wrapper);
        pedirToque(pop);
        if (saltarPaso || repetir || anterior) {
            const fila = document.createElement('nav');
            fila.className = 'tutorial-acciones';
            fila.setAttribute('aria-label', 'Moverse en la guía');
            const boton = (texto, alPulsar, clase = '') => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = `tutorial-accion${clase}`;
                b.textContent = texto;
                b.addEventListener('click', alPulsar);
                fila.appendChild(b);
            };
            if (anterior) boton('‹ Paso anterior', anterior, ' tutorial-accion--atras');
            if (saltarPaso) boton('Saltar este paso', saltarPaso);
            if (repetir) boton('Repetir la explicación', repetir);
            pop.footer.before(fila);
        }
        // driver.js mide y coloca la burbuja justo después de este render.
        ajustarAlto(pop);
    };
}

// Una pregunta de sí/no DENTRO de la burbuja de la guía (sin abrir otra
// ventana encima de la capa de la guía): «¿Salir de la guía?», «¿Empezar de
// nuevo?». Mientras se pregunta, se esconden los botones de la burbuja.
export function confirmarEnBurbuja({ pregunta, si, no = 'Cancelar', peligro = false, alConfirmar, animo = 'preocupado' }) {
    const w = document.querySelector('.driver-popover.tutorial-pop');
    if (!w) { alConfirmar(); return; }
    // Hojita pone cara de preocupada mientras pregunta (y la de antes al
    // cancelar); la pregunta entra con su animación (pedido: "no sale con
    // animación, no hay algo llamativo, la cara no cambia").
    const cara = w.querySelector('.tutorial-mascota');
    const caraAntes = cara?.innerHTML;
    if (cara && !cara.hidden) cara.innerHTML = mascotaSVG(animo);
    w.querySelector('.tutorial-confirmar')?.remove();
    const caja = document.createElement('div');
    caja.className = 'tutorial-confirmar';
    caja.setAttribute('role', 'alertdialog');
    const p = document.createElement('p');
    p.textContent = pregunta;
    const fila = document.createElement('div');
    fila.className = 'tutorial-confirmar__botones';
    const bNo = document.createElement('button');
    bNo.type = 'button';
    bNo.className = 'tutorial-confirmar__no';
    bNo.textContent = no;
    const bSi = document.createElement('button');
    bSi.type = 'button';
    bSi.className = `tutorial-confirmar__si${peligro ? ' tutorial-confirmar__si--peligro' : ''}`;
    bSi.textContent = si;
    const cerrar = () => {
        caja.remove();
        w.classList.remove('tutorial-pop--confirmando');
        if (cara && caraAntes != null) cara.innerHTML = caraAntes;
    };
    bNo.addEventListener('click', cerrar);
    bSi.addEventListener('click', () => { cerrar(); alConfirmar(); });
    fila.append(bNo, bSi);
    caja.append(p, fila);
    (w.querySelector('.driver-popover-footer') ?? w).before(caja);
    w.classList.add('tutorial-pop--confirmando');
    navigator.vibrate?.(12);
    bNo.focus();
}

/** Salir de la guía, con confirmación y en rojo (pedido). */
export const confirmarSalida = (alSalir) => confirmarEnBurbuja({
    pregunta: '¿Salir de la guía? Puedes retomarla cuando quieras con «Guíame paso a paso».',
    si: 'Salir de la guía',
    peligro: true,
    alConfirmar: alSalir,
});

// El texto del botón que termina TODO el tutorial.
export const TEXTO_SALIR = 'Salir de la guía';

// Al cerrar una guía sin terminarla: dónde retomarla (si no, se cerraba sin
// querer y no se sabía por dónde volver; reportado).
export const TEXTO_RETOMAR = 'Puedes retomar la guía cuando quieras con el botón de la mano o con «Guíame paso a paso» en la bombilla.';
