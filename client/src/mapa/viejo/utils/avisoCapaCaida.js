// Un aviso VISIBLE, una sola vez por capa y por visita al mapa, cuando un
// archivo PMTiles (calles/agua/humedal/océano/rótulos/POI/edificios) no
// responde. Antes el único rastro era la consola —"Error: Bad response code:
// 404" repetido una vez por cada tesela que MapLibre pedía— y nada en la
// pantalla decía que algo había fallado. Reportado tal cual: "en vez de
// insistir, mandar avisos de que hubo un error [...] y dejar de intentar
// conectarse".
//
// "Dejar de insistir" ya lo hace la propia librería `pmtiles`: cachea la
// promesa del ENCABEZADO del archivo (SharedPromiseCache.getHeader, incluso
// si rechaza), así que un archivo que no existe solo dispara UNA petición de
// red por sesión de esta pestaña, no una por tesela — lo que faltaba era que
// esa única falla se viera. Este módulo no reintenta ni cambia esa lógica:
// solo escucha el resultado y lo convierte en un aviso, una vez.
import { avisoInfo } from './avisos';
import { crearRegistroCapas, esFaltaDefinitiva } from './capasCaidas';

export { esFaltaDefinitiva };

// La lógica (qué falta, qué solo parpadeó, qué tumba Ciudad 3D) vive en
// utils/capasCaidas.js, puro y con su prueba. Aquí solo el aviso.
const registro = crearRegistroCapas();
const oyentes = new Set();

/**
 * Se dispara con el nombre de la capa (ya traducido, "Calles", "Edificios"…)
 * SOLO la primera vez que esa capa concreta falla en esta visita al mapa —
 * MapPage.jsx lo usa para decidir si conviene caer a otra base del mapa, sin
 * que este módulo sepa nada de bases ni de MapLibre.
 */
export function onCapaCaida(cb) {
    oyentes.add(cb);
    return () => oyentes.delete(cb);
}

/**
 * Llamar con la URL (o clave) del archivo que falló y el ERROR: solo un 4xx
 * cuenta como capa caída (ver `esFaltaDefinitiva`); lo demás se anota como
 * transitorio y no avisa. Deduplica por nombre de capa —siete archivos
 * caídos a la vez son un solo problema para quien mira la pantalla.
 */
export function avisarCapaCaida(urlOClave, err = null) {
    const nombre = registro.registrar(urlOClave, err);
    if (!nombre) return;
    avisoInfo(`"${nombre}" no está disponible ahora mismo. El resto del mapa sigue funcionando.`);
    oyentes.forEach((cb) => cb(nombre));
}

/** Si esta capa concreta (ya con nombre traducido) falló en esta visita. */
export const capaEstaCaida = (nombre) => registro.estaCaida(nombre);

/**
 * Si a la base "Ciudad 3D" le falta lo ESENCIAL (edificios o calles) — para
 * deshabilitar la opción en vez de dejarla elegible y rota. Reportado:
 * "invalida las opciones que no pueden entrar, déjalas disabled [...] y que
 * no se puedan forzar mediante herramientas dev".
 */
export const ciudad3DEstaCaida = () => registro.ciudad3DCaida();

/** Si el dato de vegetación (dosel) falló — deshabilita los estilos que lo necesitan. */
export const doselEstaCaido = () => registro.doselCaido();

/** Cuántos fallos transitorios lleva cada capa en esta visita (para el pulso). */
export const fallosTransitorios = () => registro.transitorios();

// Se reinicia al entrar al mapa (MapPage.jsx): si el usuario sale y vuelve —o el
// servidor se recupera entre una visita y otra— merece volver a intentarse
// y, si vuelve a fallar, volver a avisarse.
export function reiniciarAvisosCapaCaida() {
    registro.reiniciar();
}
