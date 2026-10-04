// La capa de uso de suelo (ESA WorldCover 10 m) estaba ESCRITA Y SIN
// CONECTAR: `utils/usoSuelo.js` completo, `31_usosuelo.pmtiles` generado
// (37 MB, z6-14), y ni un solo importador. Con tres cosas que la habrían
// hecho reventar el día que alguien la enganchara:
//
//   1. `registrarProtocoloUsoSuelo(maplibregl)` recibía maplibregl por
//      parámetro, el único de los seis protocolos del proyecto que lo hacía.
//      Llamarlo como se llama a los demás —sin argumento— era un TypeError
//      al arrancar el mapa.
//   2. Sin `minzoom`/`maxzoom` en el `addSource`, MapLibre sobrezooma por
//      encima de z14 y pide teselas que el protocolo solo puede contestar con
//      un PNG transparente.
//   3. `avisarCapaCaida('31_usosuelo.pmtiles')` resolvía a "una capa del mapa"
//      porque faltaba la clave en NOMBRES_CAPA.
//
// Y faltaba la ruta Flask: nginx sirve el archivo en producción con su regex
// genérica, pero en desarrollo daba 404.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const leer = (rel) => readFileSync(join(raiz, rel), 'utf8');

const usoSuelo = leer('utils/usoSuelo.js');
// La tabla de clases y el tinte viven en el módulo puro que usa el worker.
const tintes = leer('utils/tintesRaster.js');
const mapView = leer('components/MapView.jsx');
// NOMBRES_CAPA vive ahora en el módulo PURO (capasCaidas.js); avisoCapaCaida.js
// es solo el envoltorio con el toast.
const aviso = leer('utils/capasCaidas.js');
const leyenda = leer('components/LeyendaVegetacion.jsx');
const rutas = leer('../../backend/app/relieve/routes.py');

// ── 1. Las clases: qué se pinta y qué NO ───────────────────────────────
//
// Lo importante de esta tabla no es lo que pinta, es lo que deja en `null`.
// Cada `null` es una restricción que ya se pidió explícitamente, y pintarla
// sería una regresión visible.
{
    // Se extrae del fuente en vez de importar el módulo: `utils/usoSuelo.js`
    // arranca `new PMTiles(...)` y `maplibre-gl` a nivel de módulo, que no
    // existen en Node. Es el mismo motivo por el que todas las pruebas de
    // esta carpeta espejan en vez de importar.
    const bloque = tintes.match(/CLASES_USO_SUELO = \{([\s\S]*?)\n\};/)[1];
    const clases = {};
    for (const m of bloque.matchAll(/(\d+):\s*\{\s*nombre:\s*'([^']+)',\s*color:\s*(null|\[[\d,\s]+\])\s*\}/g)) {
        clases[Number(m[1])] = { nombre: m[2], color: m[3] === 'null' ? null : JSON.parse(m[3]) };
    }
    assert(Object.keys(clases).length === 11,
        `WorldCover v200 tiene 11 clases y se leyeron ${Object.keys(clases).length}`);

    // Las que NO se pintan, y por qué. Si alguna deja de ser null, esta
    // prueba lo dice por su nombre.
    const nuncaSePinta = {
        10: 'Tree cover — ya lo pinta la capa de dosel, con su relieve y su sombreado',
        50: 'Built-up — restricción explícita: carreteras, banquetas y techos NO se tocan',
        70: 'Nieve/hielo — no existe en Yucatán',
        80: 'Agua — tiene su propia capa vectorial (31_agua.pmtiles), mejor dato que un ráster de 10 m',
        90: 'Humedal — ídem (31_humedal.pmtiles)',
        95: 'Manglar — ídem',
        100: 'Musgo/liquen — no existe en Yucatán',
    };
    for (const [codigo, porque] of Object.entries(nuncaSePinta)) {
        assert(clases[codigo].color === null,
            `la clase ${codigo} (${clases[codigo].nombre}) NO puede pintarse: ${porque}`);
    }
    const pintadas = Object.entries(clases).filter(([, c]) => c.color);
    assert(pintadas.length === 4,
        `deben pintarse exactamente 4 clases (Matorral, Pastizal, Agrícola, Suelo desnudo) y se pintan ${pintadas.length}`);
    console.log(`OK: se pintan ${pintadas.map(([, c]) => c.nombre).join(', ')}; las otras 7 en null, cada una por su motivo (el dosel las pinta, o tienen capa vectorial propia, o son los edificios que no se tocan)`);

    // ── Y ninguna choca con el beige de edificios/ciudad ───────────────
    //
    // Ya costó una ronda que la banda baja del dosel chocara justo contra
    // ellos. Los tonos tienen que caer del lado verde/oliva, no del cálido.
    const EDIFICIOS = [0xd9, 0xd2, 0xbf];
    const FONDO_CIUDAD = [0xec, 0xe6, 0xd8];
    for (const [codigo, c] of pintadas) {
        for (const [nombre, ref] of [['edificios', EDIFICIOS], ['fondo de ciudad', FONDO_CIUDAD]]) {
            const dist = Math.hypot(...c.color.map((v, i) => v - ref[i]));
            assert(dist > 30,
                `${c.nombre} (${codigo}) está a ${dist.toFixed(0)} del ${nombre}: se leería como una manzana urbana`);
        }
        // Familia oliva/caqui, no gris urbano: el AZUL tiene que ser el canal
        // más bajo. (No se exige que el verde sea el más alto: el agrícola de
        // WorldCover es un caqui amarillento legítimo, con el rojo un punto
        // por encima del verde, y eso sigue siendo tierra de cultivo, no una
        // manzana.)
        const [r, g, b] = c.color;
        assert(b < r && b < g,
            `${c.nombre} debe ser de la familia oliva/caqui, con el azul por debajo (r${r} g${g} b${b}) — con el azul arriba se lee como gris urbano`);
        // Y más oscuro que el beige de edificios: un lavado sobre el suelo no
        // puede ser más claro que lo que hay construido encima.
        const luz = ([rr, gg, bb]) => 0.299 * rr + 0.587 * gg + 0.114 * bb;
        assert(luz(c.color) < luz(EDIFICIOS),
            `${c.nombre} (luz ${luz(c.color).toFixed(0)}) no puede ser más claro que los edificios (${luz(EDIFICIOS).toFixed(0)})`);
    }
    console.log('OK: los cuatro tonos son oliva/caqui (azul el canal más bajo), más oscuros que los edificios, y ninguno se acerca al beige de edificios ni al fondo de ciudad');
}

// ── 2. El protocolo se registra como los otros cinco ───────────────────
{
    assert(/^import maplibregl from 'maplibre-gl';$/m.test(usoSuelo),
        'usoSuelo.js debe IMPORTAR maplibregl, como dosel.js y los demás');
    assert(/export function registrarProtocoloUsoSuelo\(\)/.test(usoSuelo),
        'registrarProtocoloUsoSuelo no puede recibir maplibregl por parámetro (era el único de los seis que lo hacía)');
    assert(/^registrarProtocoloUsoSuelo\(\);$/m.test(mapView),
        'MapView.jsx debe registrar el protocolo a nivel de módulo, junto a los otros');
    console.log('OK: el protocolo se importa y se registra igual que los otros cinco — llamarlo sin argumento ya no revienta');
}

// ── 3. La fuente declara el rango REAL del archivo ─────────────────────
{
    const zMax = Number(usoSuelo.match(/ZOOM_MAX_USO_SUELO = (\d+)/)[1]);
    const zMin = Number(usoSuelo.match(/ZOOM_MIN_USO_SUELO = (\d+)/)[1]);
    assert(zMax === 14 && zMin === 6,
        `el archivo es z6-14 (--zoom 6..14 en uso_suelo.py) y se declara z${zMin}-${zMax}`);
    const fuente = mapView.match(/usosuelo: \{[\s\S]*?\n {12}\},/)[0];
    assert(/minzoom: ZOOM_MIN_USO_SUELO/.test(fuente) && /maxzoom: ZOOM_MAX_USO_SUELO/.test(fuente),
        'el addSource debe declarar minzoom/maxzoom desde las constantes del módulo, no con números a mano');
    console.log(`OK: la fuente declara z${zMin}-${zMax} desde las constantes del módulo — sin eso, MapLibre pide teselas por encima de z${zMax} que solo pueden contestarse con un PNG transparente`);
}

// ── 4. El orden de capas: el dosel pinta ENCIMA ────────────────────────
//
// La clase 10 (Tree cover) va en `color: null` justo para dejarle el hueco.
// Si el uso de suelo quedara por encima, su lavado taparía el relieve y el
// sombreado de copa del dosel — el mismo bug que ya pasó con el hillshade.
{
    const iUso = mapView.indexOf("id: 'usosuelo',");
    const iDosel = mapView.indexOf("id: 'dosel',");
    assert(iUso > 0 && iDosel > 0, 'las dos capas deben añadirse en buildStyle');
    assert(iUso < iDosel,
        'la capa de uso de suelo debe ir ANTES de la de dosel, para que el dosel pinte encima');
    console.log('OK: usosuelo va antes de dosel en el estilo — el dosel pinta encima, que es para lo que su clase 10 va en null');
}

// ── 5. Un solo interruptor para las dos ────────────────────────────────
//
// Con interruptores separados, apagar la vegetación dejaría el tinte de
// pastizal encendido y sin manera evidente de relacionarlos.
{
    // Uso de suelo y la cobertura global de fuera del estado
    // (utils/coberturaGlobal.js) van en el mismo bucle del interruptor.
    assert(/for \(const id of \['usosuelo', 'cobertura-global'\]\) \{\s*if \(map\.getLayer\(id\)\) map\.setLayoutProperty\(id, 'visibility', doselVisible/.test(mapView)
        && /setLayoutProperty\('dosel', 'visibility', doselVisible/.test(mapView),
    'la capa de uso de suelo (y la global de fuera del estado) debe seguir el mismo interruptor que el dosel');
    // En satélite NUNCA: el interruptor se deriva de la base que el mapa tiene.
    assert(/const doselVisible = Boolean\(mostrarDosel\) && baseLayer !== BASE_LAYERS\.SATELITE;/.test(mapView),
        'doselVisible debe apagarse en satélite dentro del propio mapa');
    assert(!/mostrarDoselRef\.current = mostrarDosel;/.test(mapView), 'la ref de vegetación no puede leer la prop cruda');
    // Orden: el suelo (uso de suelo y dosel) DEBAJO de las calles de Ciudad 3D,
    // y las calles de la topográfica redibujadas ENCIMA de la vegetación.
    const iTunel = mapView.indexOf("id: 'ciudad3d-calles-tunel'");
    const iDoselCapa = mapView.indexOf("id: 'dosel',");
    const iUsoCapa = mapView.indexOf("id: 'usosuelo',");
    const iTopoCalles = mapView.indexOf("id: 'topo-calles'");
    assert(iUsoCapa > 0 && iDoselCapa > 0 && iTunel > iDoselCapa && iTunel > iUsoCapa,
        'uso de suelo y dosel deben ir antes de las calles (no comérselas)');
    assert(iTopoCalles > iDoselCapa, 'las calles de la base topográfica van encima del dosel');
    console.log('OK: en satélite la vegetación se apaga dentro del mapa; uso de suelo y dosel debajo de las calles; calles topográficas redibujadas encima');
    const fuera = mapView.match(/setLayoutProperty\('usosuelo'[^\n]*/g) ?? [];
    assert(fuera.every((l) => l.includes('doselVisible')),
        `toda la visibilidad de usosuelo debe colgar de doselVisible: ${fuera.join(' | ')}`);
    console.log('OK: usosuelo se enciende y apaga con el mismo interruptor que la vegetación, en todos los sitios donde se toca');
}

// ── 6. El aviso de capa caída la sabe nombrar ──────────────────────────
{
    assert(/usosuelo: '/.test(aviso),
        "falta la clave 'usosuelo' en NOMBRES_CAPA: el aviso diría 'una capa del mapa'");
    // Y la clave tiene que coincidir con lo que el módulo pasa, tras quitarle
    // el prefijo numérico como hace `nombreDeArchivo`.
    const pasa = usoSuelo.match(/avisarCapaCaida\('([^']+)'/)[1];
    const clave = pasa.match(/([a-z0-9]+)\.pmtiles/i)[1].replace(/^\d+_/, '');
    assert(new RegExp(`${clave}: '`).test(aviso),
        `usoSuelo.js avisa con '${pasa}' → clave '${clave}', que no está en NOMBRES_CAPA`);
    console.log(`OK: avisa con '${pasa}' y NOMBRES_CAPA tiene la clave '${clave}' — el aviso la nombra en vez de decir "una capa del mapa"`);
}

// ── 7. La ruta Flask que faltaba ───────────────────────────────────────
{
    assert(/_usosuelo\.pmtiles/.test(rutas),
        'backend/app/relieve/routes.py no sirve _usosuelo.pmtiles: 404 en desarrollo');
    // Con la misma guarda que sus cinco hermanas: `clave_edo` viene de la URL
    // y se concatena a un nombre de archivo.
    const ruta = rutas.match(/@relieve_bp\.route\("\/<string:clave_edo>_usosuelo\.pmtiles"\)[\s\S]*?return send_from_directory[^\n]*/)[0];
    assert(/clave_edo\.isalnum\(\)/.test(ruta),
        'la ruta debe validar clave_edo con isalnum() antes de construir el nombre de archivo, como las otras cinco');
    assert(/raise NotFound\(\)/.test(ruta), 'y rechazar con NotFound si no valida');
    console.log('OK: la ruta Flask existe y valida clave_edo con isalnum() antes de tocar el sistema de archivos, igual que sus cinco hermanas');
}

// ── 8. La leyenda sale del MISMO objeto que tiñe el mapa ───────────────
{
    assert(/CLASES_USO_SUELO/.test(leyenda),
        'la leyenda debe derivarse de CLASES_USO_SUELO, no de una lista paralela que pueda quedarse mintiendo');
    assert(/\.filter\(\(c\) => c\.color\)/.test(leyenda),
        'la leyenda solo puede listar las clases que de verdad se pintan');
    console.log('OK: la leyenda se deriva de CLASES_USO_SUELO y filtra por `color` — una clase que deje de pintarse desaparece sola de la leyenda');
}

// ── Se tiene que VER ──────────────────────────────────────────────────
// Reportado: "no veo las zonas de praderas". Contraste CIE76 de cada clase
// pintada (con su alfa) contra el fondo de la base Ciudad 3D y contra el dosel
// bajo de la paleta natural encima de ese fondo. Con la paleta anterior el
// pastizal quedaba en ΔE 9-16.
{
    // Leído del fuente: importar usoSuelo.js arrastra maplibre e Ionic, que no
    // cargan en Node.
    const fuente = tintes;
    const alfa = Number(fuente.match(/ALPHA_USO_SUELO = (\d+)/)[1]);
    const clases = {};
    for (const m of fuente.matchAll(/(\d+): \{ nombre: '([^']+)', color: \[(\d+), (\d+), (\d+)\] \}/g)) {
        clases[m[1]] = { nombre: m[2], color: [Number(m[3]), Number(m[4]), Number(m[5])] };
    }
    const lab = ([r, g, b]) => {
        const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const [R, G, B] = [f(r), f(g), f(b)];
        const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
        const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
        const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
        const h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
        return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
    };
    const dE = (a, b) => { const A = lab(a); const B = lab(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
    const sobre = (c, a, f) => c.map((v, i) => v * a + f[i] * (1 - a));
    const fondo = [236, 230, 216]; // --map-ciudad-fondo
    const doselBajo = sobre([196, 178, 118], 60 / 255, fondo); // paleta natural, < 2 m
    for (const num of [20, 30, 40]) {
        const { nombre, color } = clases[num];
        const pintado = sobre(color, alfa / 255, fondo);
        const a = dE(pintado, fondo); const b = dE(pintado, doselBajo);
        if (!(a >= 25 && b >= 25)) throw new Error(`FALLÓ: ${nombre} a ΔE ${a.toFixed(1)} del fondo y ${b.toFixed(1)} del dosel bajo (mínimo 25)`);
        console.log(`OK: ${nombre} se distingue: ΔE ${a.toFixed(1)} del fondo y ${b.toFixed(1)} del dosel bajo`);
    }
}

console.log('uso_suelo.check.mjs: OK — la capa de praderas conectada, con el dosel pintando encima y los edificios intactos');
