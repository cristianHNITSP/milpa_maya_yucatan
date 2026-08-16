// Descarga sin conexión de las 6 capas de datos GIS (irradiación,
// precipitación, ET0, evaporación, nivel freático, aptitud). Son estatales
// (una sola grilla sobre todo Yucatán, ver gisRasterDatos.js), así que se
// guardan como UN paquete compartido, no uno por municipio — ver
// components/DescargasRelieveModal.jsx, donde vive junto al relieve por
// municipio.
//
// "Descargar" es, literalmente, llamar obtenerCapaRaster() una vez por
// dimensión mientras hay red: esa función YA guarda cada resultado exitoso
// vía Filesystem de Capacitor como efecto de paso (gisRasterDatos.js, mismo
// mecanismo que utils/relieveOffline.js) — este archivo no duplica esa
// lógica, solo orquesta las 6 llamadas y expone el estado (¿está
// descargado? ¿cuánto pesa? bórralo) para la UI.
import { DIMENSIONES_RASTER, obtenerCapaRaster, clavesDelMesActual, leerCapaOffline, listarClavesOffline, borrarCapaOffline } from './gisRasterDatos';

/** onProgreso(fracción 0..1) — opcional, para una barra de progreso en la UI. */
export async function descargarCapasOffline(onProgreso) {
    let hechas = 0;
    for (const dim of DIMENSIONES_RASTER) {
        const r = await obtenerCapaRaster(dim.id);
        if (!r) throw new Error(`No se pudo descargar "${dim.label}". Revisa tu conexión.`);
        hechas++;
        onProgreso?.(hechas / DIMENSIONES_RASTER.length);
    }
}

/** true solo si las 6 dimensiones del MES ACTUAL están guardadas localmente. */
export async function estanDescargadasCapas() {
    const claves = clavesDelMesActual();
    const valores = await Promise.all(claves.map((k) => leerCapaOffline(k)));
    return valores.every(Boolean);
}

/** Tamaño aproximado del paquete guardado, en bytes (JSON, no hay compresión que medir). */
export async function tamanoCapasOffline() {
    const todasLasClaves = await listarClavesOffline();
    const valores = await Promise.all(todasLasClaves.map((k) => leerCapaOffline(k)));
    return valores.reduce((acc, v) => acc + (v ? new Blob([JSON.stringify(v)]).size : 0), 0);
}

/** Borra TODO lo guardado (de cualquier mes, no solo el actual — evita ir acumulando meses viejos). */
export async function eliminarCapasOffline() {
    const todasLasClaves = await listarClavesOffline();
    await Promise.all(todasLasClaves.map((k) => borrarCapaOffline(k)));
}
