// La VOZ de Hojita: lee en voz alta las burbujas de las guías (bienvenida,
// trazo, asistente). Sin grabaciones ni servicios de pago: la voz que ya trae
// el aparato (Web Speech API), con easy-speech para las trampas de cada
// navegador (voces que cargan tarde, Chrome que corta textos largos…).
//
// Se elige la MEJOR voz en español que haya: primero de México, luego las
// "naturales"/neuronales (Edge trae gratis «Microsoft Dalia (Natural)»),
// femeninas, y habla un poco más lento y suave (pedido: "agradable y
// tranquila, que no sea molesta").
//
// Robusta: una sola frase a la vez (cada burbuja nueva corta la anterior);
// se calla cuando su burbuja desaparece (la guía se pausa por un menú, se
// oculta, se cierra) o la pestaña se va; no repite la misma burbuja si la
// guía la vuelve a pintar; y si el navegador aún no deja hablar (nadie ha
// tocado la página), espera al primer toque. Se apaga y se prende desde la
// propia burbuja (el altavoz de su cabecera) y se recuerda.
import EasySpeech from 'easy-speech';
import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

const CLAVE = 'simdes:voz-hojita';
// No repetir la misma burbuja si se vuelve a pintar en este rato.
const NO_REPETIR_MS = 8000;
// Ritmo de conversación natural (a 0.95 se oía lenta; pedido: "un poquito
// más rápido, a velocidad humana").
const RITMO = 1.05;
const TONO = 1.08;

let activa = (() => {
    try { return localStorage.getItem(CLAVE) !== 'no'; } catch { return true; }
})();
const oyentes = new Set();
let lista = null;
let voz = null;
let actual = null;
let ultimo = { texto: '', en: 0 };
let pendiente = null;
// En la app instalada (Capacitor) habla la voz del SISTEMA del teléfono, que
// no pide toque: Hojita arranca sola al abrirse la guía (pedido: "que al
// iniciar se haga, sin que el usuario interactúe"). En el navegador eso es
// imposible —ninguno deja sonar voz sin un toque— y se espera al primero.
const NATIVO = Capacitor.isNativePlatform();
// Quién espera saber si hay una frase esperando el primer toque (la burbuja
// pinta «Toca para escucharme»).
const esperas = new Set();
function fijarPendiente(p) {
    const antes = Boolean(pendiente);
    pendiente = p;
    if (antes !== Boolean(p)) esperas.forEach((f) => f(Boolean(p)));
}

// Cuánto vale una voz para Hojita (más es mejor).
function puntos(v) {
    const lang = (v.lang || '').toLowerCase();
    const nombre = v.name || '';
    let p = 0;
    if (lang === 'es-mx') p += 30;
    else if (lang === 'es-us' || lang === 'es-419') p += 20;
    else if (lang.startsWith('es')) p += 5;
    if (/natural|neural|online|enhanced|premium|mejorad/i.test(nombre)) p += 40;
    if (/dalia|paulina|sabina|m[oó]nica|helena|paloma|elvira|marisol|google/i.test(nombre)) p += 10;
    if (/jorge|diego|juan|pablo|jos[eé]|carlos|ra[uú]l|enrique|alonso/i.test(nombre)) p -= 15;
    return p;
}

let iniciada = false;
function preparar() {
    if (lista) return lista;
    const hay = typeof window !== 'undefined' && EasySpeech.detect().speechSynthesis;
    if (!hay) return (lista = Promise.resolve(false));
    // `init` UNA vez; las voces se vuelven a mirar cada intento (en algunos
    // navegadores llegan tarde). Un fallo NO se queda guardado: la próxima
    // burbuja lo vuelve a intentar (antes, si las voces tardaban, Hojita se
    // quedaba muda toda la sesión; reportado: "no siempre inicia la voz").
    const arranque = iniciada ? Promise.resolve() : EasySpeech.init({ maxTimeout: 5000, interval: 250, quiet: true })
        .then(() => { iniciada = true; });
    lista = arranque
        .then(() => {
            const todas = EasySpeech.voices().length ? EasySpeech.voices() : (window.speechSynthesis?.getVoices?.() ?? []);
            const espanol = todas.filter((v) => (v.lang || '').toLowerCase().startsWith('es'));
            voz = espanol.sort((a, b) => puntos(b) - puntos(a))[0] ?? null;
            if (!voz) lista = null;
            return Boolean(voz);
        })
        .catch(() => { lista = null; return false; });
    return lista;
}

const limpiar = (texto) => texto
    .replace(/[«»"“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// Vigila que la frase de verdad EMPIECE. Si el navegador la niega (sin
// permiso del usuario: `not-allowed`) o se la traga en silencio (iPhone no da
// error, simplemente no suena), la frase queda pendiente y se dice en el
// siguiente toque. Antes se perdía para siempre: la primera guía, la que se
// abre sola, salía muda y había que cerrarla y abrirla a mano para oír a
// Hojita (reportado).
const ESPERA_INICIO_MS = 2500;
function vigilar(p) {
    let empezo = false;
    const fallo = () => {
        if (empezo || actual !== p || !activa || (p.burbuja && !p.burbuja.isConnected)) return;
        actual = null;
        ultimo = { texto: '', en: 0 };
        esperarToque(p);
    };
    setTimeout(() => { if (!window.speechSynthesis?.speaking) fallo(); }, ESPERA_INICIO_MS);
    return {
        start: () => { empezo = true; },
        error: (e) => { if (e?.error === 'not-allowed') fallo(); },
    };
}

function hablar(p) {
    preparar().then((ok) => {
        if (!ok || !activa || (p.burbuja && !p.burbuja.isConnected)) return;
        actual = p;
        ultimo = { texto: p.texto, en: performance.now() };
        EasySpeech.speak({ text: p.texto, voice: voz, rate: RITMO, pitch: TONO, volume: 1, ...vigilar(p) })
            .then(() => terminoDe(p)).catch(() => {});
    });
}

// Dentro del toque y SIN esperas: easy-speech habla tras un `setTimeout` y
// las voces cargan por promesa; en iPhone eso ya cae fuera del toque y la
// primera frase no suena. Aquí se habla en el acto (con la voz que ya haya;
// si aún no hay, la del aparato en español). `p` vacío: frase muda que solo
// desbloquea la voz para lo que venga.
function hablarYa(p) {
    const s = window.speechSynthesis;
    if (!s || !window.SpeechSynthesisUtterance) return;
    // Solo desbloquear y ya suena algo: ya está desbloqueada; cortarla
    // dejaría a Hojita a media frase.
    if (!p && (s.speaking || s.pending)) return;
    try {
        // `cancel` justo antes de `speak` hace que Safari se trague la frase:
        // solo si de verdad algo suena.
        if (s.speaking || s.pending) s.cancel();
        const u = new window.SpeechSynthesisUtterance(p ? p.texto : ' ');
        if (p) {
            if (voz) { u.voice = voz; u.lang = voz.lang; } else u.lang = 'es-MX';
            u.rate = RITMO;
            u.pitch = TONO;
            actual = p;
            ultimo = { texto: p.texto, en: performance.now() };
            const { start, error } = vigilar(p);
            u.addEventListener('start', start);
            u.addEventListener('end', () => terminoDe(p));
            u.addEventListener('error', error);
        } else u.volume = 0;
        s.speak(u);
    } catch { /* sin voz en este aparato */ }
}

// Los toques que el navegador cuenta como «el usuario actuó» (estándar HTML:
// con el dedo cuenta al LEVANTARLO —pointerup/touchend—; el pointerdown solo
// con ratón). Antes se esperaba al pointerdown: en el iPhone ese toque aún no
// daba permiso y la frase pendiente se gastaba en balde.
const GESTOS = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'keydown'];
let esperando = false;
function esperarToque(p) {
    fijarPendiente(p);
    if (esperando) return;
    esperando = true;
    GESTOS.forEach((e) => window.addEventListener(e, alToque, true));
}
function alToque() {
    // Este evento todavía no da permiso (un pointerdown con el dedo): el
    // siguiente de la lista sí. Sin `userActivation` (Safari < 16.4) se
    // intenta ya y, si falla, `vigilar` lo vuelve a dejar pendiente.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    esperando = false;
    GESTOS.forEach((e) => window.removeEventListener(e, alToque, true));
    const p = pendiente;
    fijarPendiente(null);
    if (!activa) return;
    hablarYa(p && (!p.burbuja || p.burbuja.isConnected) ? p : null);
    preparar();
}

// La voz del teléfono (app instalada): la mejor en español con los mismos
// puntos que en el navegador; su índice es el que pide el plugin.
let vozNativa = null;
function prepararNativa() {
    vozNativa ??= TextToSpeech.getSupportedVoices()
        .then(({ voices }) => {
            const espanol = voices.map((v, i) => ({ v, i })).filter(({ v }) => (v.lang || '').toLowerCase().startsWith('es'));
            return espanol.sort((a, b) => puntos(b.v) - puntos(a.v))[0]?.i;
        })
        .catch(() => undefined);
    return vozNativa;
}
function hablarNativo(p) {
    actual = p;
    ultimo = { texto: p.texto, en: performance.now() };
    prepararNativa().then((voice) => {
        if (actual !== p || !activa || (p.burbuja && !p.burbuja.isConnected)) return;
        TextToSpeech.stop()
            .catch(() => {})
            .then(() => TextToSpeech.speak({ text: p.texto, lang: 'es-MX', voice, rate: RITMO, pitch: TONO, volume: 1 }))
            .then(() => terminoDe(p))
            .catch(() => {});
    });
}

/** Lee `texto` (una burbuja de la guía). `burbuja`: su elemento; si
 *  desaparece, se calla. */
export function narrar(texto, burbuja = null) {
    const limpio = limpiar(texto ?? '');
    if (!activa || !limpio) return;
    // La MISMA burbuja vuelta a pintar (la guía rehace su foco): sigue la
    // frase que ya va, ahora atada a la burbuja nueva (antes se cortaba al
    // irse la vieja y no se repetía; Hojita se quedaba callada).
    if (limpio === ultimo.texto && performance.now() - ultimo.en < NO_REPETIR_MS) {
        if (actual && actual.texto === limpio) actual.burbuja = burbuja;
        return;
    }
    if (NATIVO) { hablarNativo({ texto: limpio, burbuja }); return; }
    preparar();
    // Nadie ha tocado la página todavía (la guía se abrió sola): el
    // navegador no deja hablar; se dice en el primer toque.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
        esperarToque({ texto: limpio, burbuja });
        return;
    }
    fijarPendiente(null);
    hablar({ texto: limpio, burbuja });
}

/** Deja de hablar ya. */
export function callar() {
    fijarPendiente(null);
    actual = null;
    if (NATIVO) { TextToSpeech.stop().catch(() => {}); return; }
    try { EasySpeech.cancel(); } catch { /* sin voz en este aparato */ }
}

/** Calla solo si lo que suena es de esa burbuja (otra que se cierra no
 *  corta a la que sigue hablando). */
export function callarSi(burbuja) {
    if (burbuja && actual?.burbuja === burbuja) callar();
}

export const vozActiva = () => activa;

// ── Cuándo termina de hablar ─────────────────────────────────────────────
// Para lo que espera a que Hojita acabe su frase (el tutorial del trazo
// oculta la burbuja al terminar y enseña los gestos).
const finales = new Set();
function terminoDe(p) {
    if (actual !== p) return;
    actual = null;
    finales.forEach((f) => f(p.texto));
}

/** Avisa `f(texto)` cuando Hojita termina una frase (no si la cortan). */
export function alTerminarDeHablar(f) {
    finales.add(f);
    return () => finales.delete(f);
}

/** ¿Está diciendo algo ahora? */
export const hablando = () => Boolean(actual);

/** La frase que suena deja de depender de su burbuja: sigue aunque la
 *  burbuja se oculte (el usuario tocó «Ocultar» a media frase). */
export function soltarDeBurbuja() {
    if (actual) actual.burbuja = null;
}

/** Prende o apaga la voz (y lo recuerda). Al prender, lee `texto` si viene. */
export function fijarVoz(si, texto = null, burbuja = null) {
    activa = si;
    try { localStorage.setItem(CLAVE, si ? 'si' : 'no'); } catch { /* sin almacenamiento */ }
    if (!si) callar();
    else if (texto) { ultimo = { texto: '', en: 0 }; narrar(texto, burbuja); }
    oyentes.forEach((f) => f(si));
}

/** ¿Hay una frase esperando el primer toque? (el navegador aún no deja
 *  hablar). */
export const esperaToque = () => Boolean(pendiente);

/** Avisa cuando empieza o termina la espera del toque. Devuelve cómo darse
 *  de baja. */
export function alCambiarEspera(f) {
    esperas.add(f);
    return () => esperas.delete(f);
}

/** Avisa cuando la voz se prende o se apaga. Devuelve cómo darse de baja. */
export function alCambiarVoz(f) {
    oyentes.add(f);
    return () => oyentes.delete(f);
}

// Su burbuja se fue (la guía se pausó, se ocultó o terminó): a callar. Las
// burbujas de driver.js cuelgan directo del body. Con un respiro: si en ese
// rato llega la MISMA burbuja repintada, `narrar` la vuelve a atar y no se
// corta.
let revisarIda = 0;
if (typeof window !== 'undefined') {
    new MutationObserver(() => {
        clearTimeout(revisarIda);
        revisarIda = setTimeout(() => {
            if (actual?.burbuja && !actual.burbuja.isConnected) callar();
        }, 150);
    }).observe(document.body, { childList: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) callar(); });
    // iPhone (y algún Android) solo deja hablar si la PRIMERA frase sale
    // dentro de un toque: con el primer toque se dice una frase muda (o la
    // pendiente) y desde ahí ya se puede hablar cuando haga falta.
    if (!NATIVO) esperarToque(null);
}
