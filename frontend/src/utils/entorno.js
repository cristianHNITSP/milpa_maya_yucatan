/**
 * Configuración de entorno del frontend — punto ÚNICO.
 *
 * Antes cada módulo leía `import.meta.env` por su cuenta, o directamente traía
 * la URL del servicio escrita a mano en medio del código: el buscador de
 * lugares, el geocodificador inverso, las teselas de satélite, las de relieve,
 * el servidor de glifos. Eso tiene tres problemas, y los tres se pagan tarde:
 *
 *   1. No se puede cambiar sin recompilar. Si mañana el proyecto se auto-hospeda
 *      un servidor de teselas, hay que buscar la URL por seis archivos.
 *   2. No se puede saber qué necesita la app para arrancar. No hay una lista.
 *   3. Falla EN SILENCIO. Una variable ausente daba `undefined` metido en una
 *      plantilla de texto, así que se pedía `https://undefined/...` y lo que se
 *      veía era un mapa en blanco, no un error.
 *
 * ── Fail fast ───────────────────────────────────────────────────────────────
 * Lo que este módulo hace distinto: si falta algo REQUERIDO, la app no arranca.
 * Lanza en cuanto se importa, con la lista completa de lo que falta y dónde
 * ponerlo. Es el mismo criterio que el `requiredEnv` del backend y el de RSBO
 * (los `config/index.js` de cada servicio): más vale un error ruidoso en el arranque
 * que una pantalla a medias que nadie sabe explicar.
 *
 * ── Qué es "requerido" y qué no ─────────────────────────────────────────────
 * Requerido = sin esto la app no funciona, punto. Opcional = degrada una
 * función pero el resto sigue en pie (el token de Cesium, por ejemplo: sin él
 * el mapa 3D pierde el relieve, pero el mapa sigue).
 *
 * Los valores por defecto SOLO existen para servicios públicos y gratuitos que
 * no requieren cuenta. Nada con credencial tiene valor por defecto: eso sería
 * hornear un secreto en el código.
 */

/** Cada entrada declara de dónde sale, si hace falta y qué pasa si no está. */
const DEFINICION = {
    // ── API propia ──────────────────────────────────────────────────────────
    // Vacía = mismo origen (el proxy de Vite en dev, Nginx en producción). Por
    // eso NO es requerida: la ausencia es un valor válido y significativo.
    API_BASE: { env: 'VITE_API_BASE_URL', defecto: '' },

    // ── Mapa base ───────────────────────────────────────────────────────────
    TESELAS_SATELITE: {
        env: 'VITE_TESELAS_SATELITE',
        defecto: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile',
    },
    TESELAS_ROTULOS: {
        env: 'VITE_TESELAS_ROTULOS',
        defecto: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile',
    },
    TESELAS_TOPO: {
        env: 'VITE_TESELAS_TOPO',
        defecto: 'https://{s}.tile.opentopomap.org',
    },
    TESELAS_RELIEVE: {
        env: 'VITE_TESELAS_RELIEVE',
        // Por el PROXY, no directo al bucket.
        //
        // `elevation-tiles-prod.s3.amazonaws.com` responde 200 pero no manda
        // `Access-Control-Allow-Origin` —comprobado con y sin cabecera
        // `Origin`—, y `relieveHybrid.js` lee estas teselas con `fetch` para
        // mezclarlas, que sí exige CORS. Apuntando ahí directamente el
        // navegador bloquea cada una, el modelo de elevación no llega nunca y
        // el mapa se queda en "Cargando terreno… 0%" sin poder tocarlo.
        //
        // El defecto es la ruta del proxy y no la URL de verdad porque los
        // `.env` están en `.gitignore`: quien clona el repositorio no recibe
        // ninguno, así que lo que valga por omisión es lo único que va a
        // tener. El destino real lo pone `VITE_RELIEVE_TARGET` en
        // vite.config.js, y cambiar de proveedor sigue siendo cambiar una
        // variable.
        defecto: '/teselas/relieve',
    },
    // Cobertura terrestre GLOBAL (Impact Observatory, Microsoft y Esri;
    // Sentinel-2, 10 m) para lo que queda fuera del archivo propio de
    // Yucatán (utils/coberturaGlobal.js). Sin clave y con CORS abierto
    // (comprobado). El de ESA (Terrascope) cortaba la conexión.
    COBERTURA_GLOBAL: {
        env: 'VITE_COBERTURA_GLOBAL',
        defecto: 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer',
    },
    GLIFOS: {
        env: 'VITE_GLIFOS',
        defecto: 'https://tiles.openfreemap.org/fonts',
    },

    // ── Geocodificación ─────────────────────────────────────────────────────
    BUSCADOR_LUGARES: { env: 'VITE_BUSCADOR_LUGARES', defecto: 'https://photon.komoot.io/api/' },
    GEOCODIFICADOR_INVERSO: {
        env: 'VITE_GEOCODIFICADOR_INVERSO',
        defecto: 'https://nominatim.openstreetmap.org/reverse',
    },

    // ── Credenciales de terceros ────────────────────────────────────────────
    //
    // NINGUNA, y conviene dejarlo escrito porque aquí hubo dos que no lo
    // parecían: `CESIUM_ION_TOKEN` ("el relieve 3D del mapa") y
    // `GOOGLE_MAPS_API_KEY` ("la vista Foto 3D"). Las dos estaban declaradas
    // y NINGUNA se leía en ninguna parte del código — restos de una
    // exploración anterior.
    //
    // El daño no era el código muerto sino lo que ANUNCIABAN: al arrancar, la
    // consola avisaba «Sin VITE_GOOGLE_MAPS_API_KEY: no funcionará la vista
    // "Foto 3D"», y eso hacía creer que el 3D dependía de Google. No depende
    // de nadie: el relieve son PMTiles propios servidos por /api/relieve, la
    // vegetación es Three.js sobre ese mismo terreno y la foto es la capa
    // raster de la base elegida. Todo local.
    //
    // Si algún día entra una credencial de verdad, va aquí y SIN valor por
    // defecto: una clave escrita en el código es una clave filtrada.
};

const leer = (clave) => {
    const { env, defecto } = DEFINICION[clave];
    const valor = import.meta.env[env];
    return valor === undefined || valor === '' ? defecto : valor;
};

/**
 * Variables sin las que la app NO puede arrancar.
 *
 * Hoy la lista está vacía y eso es correcto, no un descuido: todo lo que la app
 * necesita para funcionar tiene o un valor por defecto público, o un significado
 * válido cuando está vacío (`API_BASE` vacía = mismo origen).
 *
 * Existe igual, con su comprobación puesta, porque el día que se añada algo
 * imprescindible —una clave de un proveedor de pago, el dominio de un servidor
 * propio— basta con nombrarlo aquí para que la app se niegue a arrancar sin él,
 * en vez de descubrirlo por una pantalla en blanco.
 */
const REQUERIDAS = [];

const faltantes = REQUERIDAS.filter((clave) => !leer(clave));
if (faltantes.length > 0) {
    const detalle = faltantes.map((c) => `  - ${DEFINICION[c].env}`).join('\n');
    throw new Error(
        `[ENTORNO] Faltan variables obligatorias:\n${detalle}\n\n`
        + 'Ponlas en frontend/.env (hay una plantilla en frontend/.env.example) '
        + 'y reinicia el servidor de desarrollo.',
    );
}

/**
 * Avisa de lo OPCIONAL que falta. No detiene nada — por definición la app
 * funciona sin ello— pero deja dicho en la consola qué función queda mermada,
 * que es justo lo que antes había que adivinar.
 *
 * Solo en desarrollo: en producción un aviso en consola no lo lee nadie y sí lo
 * lee cualquiera que abra las herramientas.
 */
if (import.meta.env.DEV) {
    for (const [clave, def] of Object.entries(DEFINICION)) {
        if (def.degrada && !leer(clave)) {
            console.warn(`[ENTORNO] Sin ${def.env}: no funcionará ${def.degrada}.`);
        }
    }
}

export const ENTORNO = Object.fromEntries(
    Object.keys(DEFINICION).map((clave) => [clave, leer(clave)]),
);

export default ENTORNO;
