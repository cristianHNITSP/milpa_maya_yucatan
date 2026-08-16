import { isPlatform } from '@ionic/react';

// `export { x } from '...'` re-exporta SIN traer el símbolo al ámbito del
// módulo: con esa forma, las funciones de abajo llamaban a un `isPlatform`
// inexistente y habrían reventado en el primer uso (5 errores `no-undef` de
// ESLint). Por eso se importa y se re-exporta por separado.
export { isPlatform };

export const isIOS = () => isPlatform('ios');
export const isAndroid = () => isPlatform('android');
export const isDesktop = () => isPlatform('desktop');
export const isMobile = () => isPlatform('ios') || isPlatform('android');

/**
 * Modo de UI activo (la piel: 'ios' | 'md'), NO el dispositivo.
 *
 * Ojo con la diferencia: `isIOS()` pregunta por el aparato, y en un navegador
 * de escritorio es `false` aunque MODO_UI valga 'ios'. Esto pregunta por la
 * PIEL, que es lo que decide la forma de un componente (§14 del sistema de
 * diseño). Para elegir entre un IonAlert nativo y una hoja propia hay que
 * mirar esto, no el aparato.
 *
 * Se lee la clase que Ionic escribe en <html>, que es exactamente el mismo
 * gancho que usa todo el CSS de modo (`html.ios` / `html.md`), así que JS y
 * CSS no se pueden desincronizar. Ionic lee el modo UNA sola vez en
 * `setupIonicReact` (§14.1) y ya no cambia, por eso puede evaluarse al vuelo
 * sin estado ni suscripción.
 */
export const esModoIOS = () => document.documentElement.classList.contains('ios');
