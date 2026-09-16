// Lectura de un .pmtiles DESCARGADO, contada.
//
// Lo que se lee del disco no pasa por la red, así que el observador de red de
// utils/perfLog.js no lo ve. Sin esto no había forma de saber, en el log, si
// una capa sin conexión estaba leyendo de verdad su archivo o si se había
// quedado sin datos. Cada lectura va a la categoría `disco`, por archivo (el
// nombre del File es su clave: `estado/dosel`, `estado/negocios`...), con los
// bytes exactos del rango leído — directorios incluidos.
import { FileSource } from 'pmtiles';
import { perfEvento, PERF_ACTIVO } from './perfLog';

export class FuenteLocalContada extends FileSource {
    async getBytes(offset, length) {
        if (!PERF_ACTIVO) return super.getBytes(offset, length);
        const t0 = performance.now();
        const r = await super.getBytes(offset, length);
        const nombre = this.file.name;
        perfEvento('disco', performance.now() - t0, { [nombre]: true, [`${nombre} bytes`]: r.data.byteLength });
        return r;
    }
}
