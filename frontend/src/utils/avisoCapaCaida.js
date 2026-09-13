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

const NOMBRES_CAPA = {
    calles: 'Calles',
    puentes3d: 'Puentes',
    agua: 'Agua',
    humedal: 'Humedales',
    oceano: 'Mar abierto',
    rotulos: 'Rótulos',
    poi: 'Puntos de interés',
    edificios: 'Edificios',
    dosel: 'Vegetación',
    usosuelo: 'Uso de suelo',
    historicos: 'Zonas arqueológicas',
    infraestructura: 'Infraestructura',
};

function nombreDeArchivo(url) {
    const m = url.match(/([a-z0-9]+)\.pmtiles/i);
    const clave = m?.[1]?.replace(/^\d+_/, '');
    return NOMBRES_CAPA[clave] ?? 'una capa del mapa';
}

// Las capas de las que depende visualmente la base "Ciudad 3D" (ver los
// `visibility: vis(BASE_LAYERS.CIUDAD3D)` en MapView.jsx) — si CUALQUIERA de
// estas cayó, esa base entera queda incompleta, no solo un detalle suelto.
const CAPAS_DE_CIUDAD3D = ['Calles', 'Agua', 'Humedales', 'Mar abierto', 'Rótulos', 'Puntos de interés', 'Edificios'];

const avisadas = new Set();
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
 * Llamar con la URL (o clave) del archivo que falló. Deduplica por nombre de
 * capa —siete archivos caídos a la vez son un solo problema para quien mira
 * la pantalla ("no cargó la Ciudad 3D"), no siete avisos apilados.
 */
export function avisarCapaCaida(urlOClave) {
    const nombre = nombreDeArchivo(urlOClave);
    if (avisadas.has(nombre)) return;
    avisadas.add(nombre);
    avisoInfo(`"${nombre}" no está disponible ahora mismo. El resto del mapa sigue funcionando.`);
    oyentes.forEach((cb) => cb(nombre));
}

/** Si esta capa concreta (ya con nombre traducido) falló en esta visita. */
export function capaEstaCaida(nombre) {
    return avisadas.has(nombre);
}

/**
 * Si la base "Ciudad 3D" tiene algún dato roto — para deshabilitar la
 * opción en vez de dejarla elegible y rota. Reportado: "invalida las
 * opciones que no pueden entrar, déjalas disabled [...] y que no se puedan
 * forzar mediante herramientas dev".
 */
export function ciudad3DEstaCaida() {
    return CAPAS_DE_CIUDAD3D.some((n) => avisadas.has(n));
}

/** Si el dato de vegetación (dosel) falló — deshabilita los estilos que lo necesitan. */
export function doselEstaCaido() {
    return avisadas.has('Vegetación');
}

// Se reinicia junto con el resto del progreso de carga (ver
// utils/progresoCarga.js): si el usuario sale del mapa y vuelve —o el
// servidor se recupera entre una visita y otra— merece volver a intentarse
// y, si vuelve a fallar, volver a avisarse.
export function reiniciarAvisosCapaCaida() {
    avisadas.clear();
}
