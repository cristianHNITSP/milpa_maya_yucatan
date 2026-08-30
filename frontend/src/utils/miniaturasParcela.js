/**
 * Una sola instancia de mapa para TODAS las vistas previas.
 *
 * ── El problema ─────────────────────────────────────────────────────────
 *
 * Cada tarjeta de Mis Parcelas montaba su propio <MapView>, y un MapView es
 * un contexto WebGL entero. El navegador aguanta unos pocos —del orden de 8
 * a 16, sin API para consultarlo— y pasado el tope no falla: mata los más
 * viejos. De ahí los "WebGL context was lost" en cadena.
 *
 * Montar solo los visibles lo alivia, pero no lo arregla: sigue habiendo un
 * contexto por tarjeta a la vista, y cada uno vuelve a bajar el terreno, a
 * compilar sus shaders y a sembrar sus árboles para enseñar un recuadro de
 * 160 px que nadie va a mover.
 *
 * ── La forma ────────────────────────────────────────────────────────────
 *
 * UN mapa, fuera de pantalla, que se va reconfigurando parcela por parcela
 * y del que se captura el lienzo. Las tarjetas enseñan una <img>. Con eso:
 *
 *   · un contexto WebGL en total, no uno por tarjeta;
 *   · la miniatura puede llevar terreno, vegetación y rejilla —lo que en un
 *     mapa por tarjeta era impensable— porque ese coste se paga UNA vez y
 *     se reparte entre todas;
 *   · y una vez capturada es una imagen: no se recalcula al desplazar la
 *     lista, ni al volver a la pestaña, ni al reabrir la app.
 *
 * ── Por qué una cola y no todas a la vez ────────────────────────────────
 *
 * Solo hay un mapa: las peticiones tienen que turnarse. La cola es lo que
 * convierte "diez tarjetas pidiendo a la vez" en diez encuadres seguidos
 * sobre la misma instancia, en el orden en que se pidieron.
 */

import { webglDisponible } from './webglDisponible';
import { preferenciasMapa } from './preferenciasMapa';
import { obtenerEstiloDosel } from './doselEstilo';

// ── Caché ───────────────────────────────────────────────────────────────
// Por FIRMA, no por id: si cambia el reparto de mecates o el trazado del
// riego, la miniatura vieja ya no representa la parcela y hay que rehacerla.
const cache = new Map();
const enCurso = new Map();
const cola = [];
let atender = null;

/** Qué hace única a esta miniatura. Si algo de esto cambia, se recaptura. */
export function firmaDeParcela(parcela) {
    const celdas = parcela?.celdas
        ? Object.entries(parcela.celdas)
            .map(([k, v]) => `${k}:${v?.cultivo_id ?? v}`).sort().join(',')
        : '';
    // ── La CONFIGURACIÓN del mapa forma parte de la firma ────────────────
    //
    // Faltaba, y por eso la vista previa no seguía al mapa principal: al
    // cambiar de capa base o apagar el relieve, la firma seguía siendo la
    // misma, el caché devolvía la imagen vieja y la tarjeta se quedaba
    // enseñando la configuración anterior. El detalle sí cambiaba porque ese
    // dibuja en vivo, sin caché — de ahí que uno obedeciera y el otro no.
    //
    // Con la configuración dentro, cambiarla es una miniatura distinta: se
    // vuelve a capturar sola, sin que nadie tenga que acordarse de vaciar
    // nada.
    const prefs = preferenciasMapa();
    const vista = [prefs.baseLayer, prefs.relieve ? 'r' : '-',
                   obtenerEstiloDosel()].join(';');
    return [
        parcela?.id,
        JSON.stringify(parcela?.vertices ?? null),
        celdas,
        parcela?.trazado ? 'T' : '-',
        vista,
    ].join('|');
}

/**
 * La miniatura de una parcela, como data URL. Se resuelve cuando la fábrica
 * la haya capturado; si no hay fábrica montada, queda pendiente hasta que la
 * haya (la lista de Mis Parcelas monta una).
 */
export function miniaturaDe(parcela) {
    // Sin WebGL no va a haber miniatura nunca: se contesta que no la hay en
    // vez de encolar una petición que nadie va a atender. Sin esto las
    // tarjetas se quedaban con su recuadro en gris esperando para siempre —
    // y esperando por algo que este navegador no puede hacer.
    if (!webglDisponible()) return Promise.resolve(null);

    const firma = firmaDeParcela(parcela);
    if (cache.has(firma)) return Promise.resolve(cache.get(firma));
    if (enCurso.has(firma)) return enCurso.get(firma);

    const promesa = new Promise((resolve) => {
        cola.push({ parcela, firma, resolve });
        atender?.();
    });
    enCurso.set(firma, promesa);
    return promesa;
}

// ── Pausa ───────────────────────────────────────────────────────────────
// Mientras el detalle de una parcela está abierto, su mapa es EL mapa: la
// fábrica se detiene para que no haya dos instancias de MapLibre —dos
// contextos WebGL— compitiendo por la GPU en la misma pantalla. La cola no
// se pierde: se reanuda al cerrar el detalle y sigue por donde iba.
let pausada = false;
const oyentesPausa = new Set();

export function pausarFabrica() { pausada = true; }

export function reanudarFabrica() {
    pausada = false;
    // Al reanudar puede haber encargos esperando desde antes de la pausa.
    for (const fn of oyentesPausa) fn();
}

export const fabricaPausada = () => pausada;

/** La fábrica se registra al montarse y consume la cola. */
export function registrarFabrica(fn) {
    oyentesPausa.add(fn);
    atender = fn;
    if (cola.length && !pausada) fn();
    return () => {
        oyentesPausa.delete(fn);
        if (atender === fn) atender = null;
    };
}

/** El siguiente encargo, o `null`. Lo llama la fábrica.
 *  Devuelve `null` en pausa SIN vaciar la cola: los encargos siguen ahí. */
export const siguienteEncargo = () => (pausada ? null : (cola.shift() ?? null));

/** La fábrica entrega una miniatura terminada. */
export function entregar(firma, dataUrl) {
    // `null` también se guarda: significa "se intentó y no salió". Sin esto,
    // una parcela cuya captura falla se volvería a encolar cada vez que su
    // tarjeta aparece en pantalla, y la cola no se vaciaría nunca.
    cache.set(firma, dataUrl);
    enCurso.delete(firma);
}

/** Cuántos encargos quedan — para que la lista pueda decir "preparando". */
export const pendientes = () => cola.length;
