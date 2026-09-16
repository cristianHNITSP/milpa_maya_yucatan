// Almacén de idb-keyval que CONVIVE con otros en la misma base de IndexedDB.
//
// `createStore(base, almacen)` de idb-keyval solo crea el almacén al abrir la
// base por PRIMERA vez (onupgradeneeded de la versión 1). Con dos almacenes en
// la misma base —relieveOffline.js tenía 'municipios-descargados' y
// 'progreso-descargas' en 'simdes-relieve'— el que se abre segundo no existe
// nunca, y cada operación sobre él revienta con "NotFoundError: One of the
// specified object stores was not found" (visto al descargar los negocios).
// Según cuál se abriera primero en cada navegador, fallaban los metadatos de
// las descargas o el progreso para reanudarlas.
//
// Aquí, si al abrir falta el almacén, se sube la versión de la base y se crea,
// sin tocar lo que ya había. Las demás conexiones abiertas se cierran solas al
// recibir `versionchange` y se reabren en la siguiente operación.
// Devuelve lo mismo que `createStore`: se usa con get/set/del/keys de idb-keyval.

export function almacenCompartido(nombreBase, nombreAlmacen) {
    let dbp;
    const abrir = (version) => new Promise((resolve, reject) => {
        const peticion = version ? indexedDB.open(nombreBase, version) : indexedDB.open(nombreBase);
        peticion.onupgradeneeded = () => {
            const db = peticion.result;
            if (!db.objectStoreNames.contains(nombreAlmacen)) db.createObjectStore(nombreAlmacen);
        };
        peticion.onsuccess = () => resolve(peticion.result);
        peticion.onerror = () => reject(peticion.error);
    });
    const conectar = async () => {
        let db = await abrir();
        if (!db.objectStoreNames.contains(nombreAlmacen)) {
            const version = db.version + 1;
            db.close();
            db = await abrir(version);
        }
        const soltar = () => { db.close(); dbp = undefined; };
        db.onversionchange = soltar;
        db.onclose = () => { dbp = undefined; };
        return db;
    };
    return (modo, callback) => {
        dbp ??= conectar().catch((err) => { dbp = undefined; throw err; });
        return dbp.then((db) => callback(db.transaction(nombreAlmacen, modo).objectStore(nombreAlmacen)));
    };
}
