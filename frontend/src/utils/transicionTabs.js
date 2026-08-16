import { createAnimation } from '@ionic/react';

// Desplazamiento lateral de la página entrante/saliente, en px. Corto a
// propósito: es un acento que dice "hacia dónde", no un carrusel.
const DESPL = 28;

/**
 * Transición direccional entre pestañas.
 *
 * `IonTabs` NO anima entre pestañas por defecto (verificado en navegador: ni un
 * `transitionstart`, ni un solo `transform` durante el cambio) — es el
 * comportamiento nativo de iOS, donde cambiar de pestaña es instantáneo. Por eso
 * pasarle `'forward'`/`'back'` al router no producía nada visible: no había
 * transición que orientar. Esta es la animación propia que sí la orienta.
 *
 * ⚠️ EXCEPCIÓN EXPLÍCITA A §1.4 del sistema de diseño, que prohíbe
 * `transform: translate*` en toda la app. Aquí se usa a propósito: una
 * transición de PÁGINA tiene que decir de qué lado viene el contenido, y eso no
 * se comunica con escala ni con opacidad. La prohibición sigue vigente para
 * todo lo demás — hover, focus, elevación de cards, entradas liquid glass.
 * Ver §14.6.
 *
 * @param {HTMLElement} _baseEl  el outlet; no se usa, la animación va en las páginas
 * @param {{ enteringEl: HTMLElement, leavingEl: HTMLElement, direction: string }} opts
 */
export const deslizarEntrePestanas = (_baseEl, opts) => {
    const { enteringEl, leavingEl, direction } = opts ?? {};

    // 'back' = la pestaña destino está a la IZQUIERDA de la actual, así que el
    // contenido entra desde ese lado. Cualquier otra cosa se trata como avance.
    const signo = direction === 'back' ? -1 : 1;

    const raiz = createAnimation()
        .duration(240)
        .easing('cubic-bezier(0.22, 0.61, 0.36, 1)');

    if (enteringEl) {
        raiz.addAnimation(
            createAnimation()
                .addElement(enteringEl)
                .beforeStyles({ 'will-change': 'transform, opacity' })
                .afterClearStyles(['transform', 'opacity', 'will-change'])
                .fromTo('transform', `translateX(${signo * DESPL}px)`, 'translateX(0)')
                .fromTo('opacity', 0, 1),
        );
    }

    if (leavingEl) {
        raiz.addAnimation(
            createAnimation()
                .addElement(leavingEl)
                .beforeStyles({ 'will-change': 'transform, opacity' })
                .afterClearStyles(['transform', 'opacity', 'will-change'])
                // La saliente se va hacia el lado CONTRARIO: las dos se mueven
                // en el mismo sentido, como una tira que se desplaza.
                .fromTo('transform', 'translateX(0)', `translateX(${-signo * DESPL}px)`)
                .fromTo('opacity', 1, 0),
        );
    }

    return raiz;
};

/**
 * Versión plana para "Reducir movimiento" (Accesibilidad) y para el
 * `prefers-reduced-motion` del sistema: sin desplazamiento, solo un cruce de
 * opacidad corto. Se sigue viendo un cambio, pero nada se mueve.
 */
export const cruzarEntrePestanas = (_baseEl, opts) => {
    const { enteringEl, leavingEl } = opts ?? {};
    const raiz = createAnimation().duration(120).easing('ease');

    if (enteringEl) {
        raiz.addAnimation(
            createAnimation().addElement(enteringEl)
                .afterClearStyles(['opacity'])
                .fromTo('opacity', 0, 1),
        );
    }
    if (leavingEl) {
        raiz.addAnimation(
            createAnimation().addElement(leavingEl)
                .afterClearStyles(['opacity'])
                .fromTo('opacity', 1, 0),
        );
    }
    return raiz;
};
