// ¿Hay un tutorial guiado en curso (components/TutorialTrazo.jsx)? Mientras
// lo hay, los demás asistentes se callan: el foquito del trazo y del mapa
// (GotaAyuda) y la ayuda del asistente (AyudaPaso). Un solo aviso a la vez
// (pedido: "coordínalo con los demás asistentes").
import { useSyncExternalStore } from 'react';

let activo = false;
const suscritos = new Set();

export function fijarTutorialActivo(v) {
    if (activo === v) return;
    activo = v;
    // Para el CSS: p. ej. el sitio de la bombilla en la columna del mapa se
    // quita del todo (vacío dejaba un hueco; GotaAyuda.css).
    document.body.classList.toggle('tutorial-guiado', v);
    suscritos.forEach((f) => f());
}

const suscribir = (f) => { suscritos.add(f); return () => suscritos.delete(f); };

export const useTutorialActivo = () => useSyncExternalStore(suscribir, () => activo);

// Qué toques sobre el mapa valen en el paso del tutorial que corre: driver.js
// deja libre TODO el mapa cuando lo resalta entero, y se podían poner
// esquinas antes de tocar «Empezar» (reportado). MapPage lo consulta al
// recibir un toque en modo trazo.
//   null       sin tutorial: todo vale
//   'nada'     ningún toque pone ni cierra nada
//   'esquinas' poner esquinas
//   'cerrar'   solo cerrar tocando la primera esquina
//   'colocar'  solo colocar la parcela del tamaño elegido
let toques = null;
export const fijarToquesTutorial = (v) => { toques = v; };
export const toquesTutorial = () => toques;

// Deshacer / rehacer durante el tutorial: lo decide el paso (`regla()` →
// true si este deshacer vale). Sin esto, deshacer de más (con prisa) rompía
// el paso, y pasado el «limpiar» recuperaba el trazo viejo (reportado).
// Rehacer, solo sin regla (sin tutorial o en el paso libre).
let reglaDeshacer = null;
export const fijarDeshacerTutorial = (regla) => { reglaDeshacer = regla; };
export const deshacerPermitido = () => !reglaDeshacer || reglaDeshacer();
export const rehacerPermitido = () => !reglaDeshacer;

// Visto una vez (terminado o saltado): ya no arranca solo.
const CLAVE_VISTO = 'simdes:tutorial-trazo-visto';
export function tutorialTrazoVisto() {
    try { return localStorage.getItem(CLAVE_VISTO) === '1'; } catch { return false; }
}
export function marcarTutorialTrazoVisto() {
    try { localStorage.setItem(CLAVE_VISTO, '1'); } catch { /* sin almacenamiento */ }
}

// La bienvenida de la primera vez (components/Bienvenida.jsx).
const CLAVE_BIENVENIDA = 'simdes:bienvenida-vista';
export function bienvenidaVista() {
    try { return localStorage.getItem(CLAVE_BIENVENIDA) === '1'; } catch { return true; }
}
export function marcarBienvenidaVista() {
    try { localStorage.setItem(CLAVE_BIENVENIDA, '1'); } catch { /* sin almacenamiento */ }
}

// La guía del DETALLE de una parcela (components/GuiaDetalle.jsx): en qué
// paso va, por parcela. Se guarda para RETOMARLA si se cierra el detalle
// (pedido: "si se cierra, poder continuar"). La pide la felicitación del
// asistente al ir a calcular; también se empieza con la mano del detalle.
const CLAVE_DETALLE = 'simdes:guia-detalle';
const leerDetalle = () => {
    try { return JSON.parse(localStorage.getItem(CLAVE_DETALLE) ?? 'null'); } catch { return null; }
};
/** Pide la guía del detalle de la parcela `id` (la próxima vez que se abra). */
export function pedirGuiaDetalle(id, paso = 0) {
    try { localStorage.setItem(CLAVE_DETALLE, JSON.stringify({ id: Number(id), paso })); } catch { /* sin almacenamiento */ }
}
/** El paso en que va la guía de esa parcela, o null si no hay guía pendiente. */
export function guiaDetallePendiente(id) {
    const g = leerDetalle();
    return g && g.id === Number(id) ? g.paso : null;
}
export function terminarGuiaDetalle() {
    try { localStorage.removeItem(CLAVE_DETALLE); } catch { /* sin almacenamiento */ }
}
