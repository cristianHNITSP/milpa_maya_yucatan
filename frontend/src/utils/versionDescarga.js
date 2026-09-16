// ¿El servidor tiene una versión nueva de un archivo descargado? Con los
// validadores HTTP guardados al descargar (ver comprobarActualizaciones en
// utils/relieveOffline.js). Aparte para poder probarlo sin Capacitor.

/** ¿Dos ETags nombran archivos distintos? Sin el prefijo débil `W/`: nginx
 *  con `gzip on` debilita el ETag de las respuestas que comprime (los .json
 *  lo están), así que el HEAD de la comprobación y el GET de la descarga
 *  pueden traer `W/"x"` y `"x"` para el MISMO archivo. Sin normalizar, eso era
 *  un aviso de "actualización" falso, o una descarga reanudable tirada. */
export function etagDistinto(a, b) {
    if (!a || !b) return false;
    const limpio = (e) => e.replace(/^W\//, '');
    return limpio(a) !== limpio(b);
}

/** ¿El archivo del servidor es distinto del guardado? */
export function versionCambio(meta, cabeceras) {
    const etag = cabeceras.etag ?? null;
    if (meta.etag && etag) return etagDistinto(meta.etag, etag);
    const modificado = Date.parse(cabeceras.modificado ?? '');
    const referencia = Date.parse(meta.modificado ?? meta.descargadoEn ?? '');
    return Number.isFinite(modificado) && Number.isFinite(referencia) && modificado > referencia;
}
