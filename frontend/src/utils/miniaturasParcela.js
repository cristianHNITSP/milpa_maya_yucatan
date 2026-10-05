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

import { get, set, keys, delMany, createStore } from 'idb-keyval';
import { webglDisponible } from './webglDisponible';
import { preferenciasMapa, doselEfectivo } from './preferenciasMapa';
import { obtenerEstiloDosel } from './doselEstilo';

// ── Caché ───────────────────────────────────────────────────────────────
// Por FIRMA, no por id: si cambia el reparto de mecates o el trazado del
// riego, la miniatura vieja ya no representa la parcela y hay que rehacerla.
//
// EN MEMORIA (`cache`) y en IndexedDB (`miniaturaStore`), a propósito las
// dos: la de memoria resuelve instantáneo mientras dura la pestaña; la de
// disco es lo que hace que una miniatura no se vuelva a pagar —mapa,
// terreno, vegetación, todo el costo de esta sesión— la PRÓXIMA vez que se
// abra la app. Antes solo existía la de memoria: cerrar la pestaña o
// recargar bastaba para perderla entera, y "Mis Parcelas" volvía a montar
// el mapa único y a encolar TODAS las miniaturas otra vez, cada vez.
//
// Mismo patrón que `relieveOffline.js` (`createStore` con nombre propio,
// no el store por defecto de idb-keyval) para no compartir base de datos
// con las descargas de relieve — son cosas distintas que conviene poder
// vaciar por separado.
const miniaturaStore = createStore('simdes-miniaturas', 'por-firma');

// Versión de CÓMO se dibuja la miniatura. Subirla cuando cambie lo que sale en
// la foto sin que cambie la parcela: las guardadas en disco se tiran y se
// vuelven a capturar.
// 2: los árboles se aplastan bajo la malla con riego o celdas, y la captura
// espera a que termine la animación (antes salían de pie encima del goteo).
// 3: solo se guardan capturas COMPLETAS (ver `entregar`); las de antes
// pueden ser fotos a medias o fallos guardados para siempre.
const VERSION_DIBUJO = 3;
let limpiezaHecha = false;
function limpiarVersionesViejas() {
    if (limpiezaHecha) return;
    limpiezaHecha = true;
    keys(miniaturaStore)
        .then((ks) => delMany(ks.filter((k) => !String(k).startsWith(`d${VERSION_DIBUJO}|`)), miniaturaStore))
        .catch(() => {});
}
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
    // `dosel` entra también: es una preferencia nueva y compartida, y sin
    // ella apagar la vegetación dejaba las miniaturas con árboles hasta
    // recargar — el mismo defecto que ya tuvo el trazado.
    const vista = [prefs.baseLayer,
                   doselEfectivo(prefs) ? 'v' : '-',
                   obtenerEstiloDosel()].join(';');
    return [
        `d${VERSION_DIBUJO}`,
        parcela?.id,
        JSON.stringify(parcela?.vertices ?? null),
        celdas,
        // La rejilla también se dibuja (ángulo, mecates expandidos): girarla
        // o expandir dejaba la foto de la etapa anterior.
        JSON.stringify(parcela?.rejilla_meta ?? null),
        // ── CUÁL trazado, no solo SI hay uno ────────────────────────────
        //
        // Aquí ponía `parcela?.trazado ? 'T' : '-'`, y con eso la firma solo
        // distinguía "sin dimensionar" de "dimensionado". La primera vez
        // funcionaba —pasaba de '-' a 'T' y la miniatura se rehacía—, pero
        // CUALQUIER recálculo posterior dejaba la firma idéntica: el caché
        // devolvía la imagen vieja y la tarjeta seguía enseñando el sistema
        // anterior. Solo se arreglaba recargando la página, porque eso vacía
        // el caché entero. Reportado tal cual: "guardo, cierro el modal y la
        // preview se queda con un modelo que no es".
        //
        // `actualizado_en` del proyecto cambia en cada guardado, así que es
        // la marca natural. Se acompaña de cuántas piezas y emisores trae el
        // dibujo, para que un trazado distinto con la misma marca de tiempo
        // —dos guardados en el mismo segundo— tampoco se confunda.
        // `trazadoVigente` y no `trazado`: la miniatura enseña el cálculo
        // más nuevo (el sin guardar, si lo hay), y su fecha manda.
        parcela?.trazadoVigente
            ? ['T',
               parcela?.precalculo?.calculadoEn ?? parcela?.propuesta?.actualizadoEn ?? '',
               parcela.trazadoVigente.equipo?.features?.length ?? 0,
               parcela.trazadoVigente.emisores?.features?.length ?? 0].join(':')
            : '-',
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

    limpiarVersionesViejas();
    const firma = firmaDeParcela(parcela);
    if (cache.has(firma)) return Promise.resolve(cache.get(firma));
    if (enCurso.has(firma)) return enCurso.get(firma);

    const promesa = (async () => {
        // Antes de encolar una captura real —cara: es el único mapa de la
        // fábrica, con terreno y vegetación, turnándose entre encargos—
        // preguntar si esta FIRMA exacta ya se guardó en una sesión
        // anterior. `undefined` es "nunca se guardó"; `null` es "se guardó
        // que la captura falló", y en los dos casos entrar aquí es
        // correcto: solo el primero re-encola, el segundo respeta el "no
        // reintentar sin que algo haya cambiado" que ya tenía la caché en
        // memoria.
        // Un `null` guardado por versiones anteriores ya no cuenta: solo se
        // guardan capturas completas (ver `entregar`), así que se reintenta.
        const guardada = await get(firma, miniaturaStore).catch(() => undefined);
        if (guardada) {
            cache.set(firma, guardada);
            enCurso.delete(firma);
            return guardada;
        }
        return new Promise((resolve) => {
            cola.push({ parcela, firma, resolve });
            atender?.();
        });
    })();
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
export function entregar(firma, dataUrl, completa = true) {
    // `null` también se guarda EN MEMORIA: significa "se intentó y no salió".
    // Sin esto, una parcela cuya captura falla se volvería a encolar cada vez
    // que su tarjeta aparece en pantalla, y la cola no se vaciaría nunca.
    cache.set(firma, dataUrl);
    enCurso.delete(firma);
    // A disco, en segundo plano — no bloquea a quien ya está esperando esta
    // miniatura (`enCurso` ya se resolvió arriba). Si falla (cupo de
    // almacenamiento, modo privado), la miniatura sigue funcionando esta
    // sesión igual: solo se pierde la persistencia entre sesiones, no la
    // miniatura en sí.
    // Solo lo COMPLETO: una foto a medias o un fallo guardados en disco no se
    // volvían a intentar nunca (`miniaturaDe` da por buena cualquier entrada).
    if (completa && dataUrl) set(firma, dataUrl, miniaturaStore).catch(() => {});
}

/** Cuántos encargos quedan — para que la lista pueda decir "preparando". */
export const pendientes = () => cola.length;
