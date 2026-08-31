import { hayRelieveEn } from './relieveHybrid';

/**
 * ¿Qué hay bajo este punto del mapa? Agua, humedal o tierra firme.
 *
 * ── Por qué existe: la elevación no servía para esto ─────────────────────────
 *
 * La regla era `elevación <= 0 → es agua`, y estaba rota de raíz por cómo se
 * genera el propio DEM. `backend/scripts/inegi_cem.py` recorta el CEM de INEGI
 * con `-dstnodata 0`: TODO lo que queda fuera de la cobertura real vale cero
 * metros. O sea que el mismo número significa dos cosas incompatibles —"esto
 * está al nivel del mar" y "de esto no tengo dato"— y la regla no podía
 * distinguirlas.
 *
 * Se reportó como tres síntomas que resultaron ser el mismo:
 *
 *   · Con el mapa alejado, CUALQUIER toque decía "es agua". Las fuentes de
 *     relieve empiezan en z10 (ver `ZOOM_DEM`) y el mapa abre en z8: sin
 *     teselas, la consulta caía en el relleno de ceros.
 *   · En el manglar unas veces dejaba marcar y otras no. El manglar está entre
 *     0 y 2 m, así que lo decidía el ruido del DEM, no el terreno.
 *   · Zonas de manglar evidentes en la foto no se bloqueaban en absoluto.
 *
 * ── Lo que se usa en su lugar ────────────────────────────────────────────────
 *
 * Los polígonos que el mapa YA tiene: océano, agua de OSM y humedal de ESA
 * WorldCover. Es dato vectorial trazado, no una lectura de altura, así que dice
 * lo mismo a z8 que a z18 y no depende de que el relieve haya cargado.
 *
 * Se consultan a través de las capas invisibles `consulta-*` que MapView
 * declara siempre (ver la nota larga junto a ellas): sin eso, en la base
 * Satélite esos polígonos ni se descargaban.
 *
 * La elevación queda como RESPALDO y con dos condiciones que antes no tenía:
 * solo donde de verdad hay relieve (`hayRelieveEn`) y solo si es estrictamente
 * NEGATIVA. Cero ya no cuenta como agua, porque cero es justo el valor con el
 * que se rellena lo que no se midió.
 *
 * ── Ante la duda, se deja marcar ─────────────────────────────────────────────
 *
 * Si las teselas de consulta aún no llegaron, esto responde 'tierra'. Es el
 * fallo menos malo: el usuario está viendo la foto satelital y sabe si eso es
 * agua, mientras que bloquear de más es exactamente el problema que se
 * reportó — gente sin poder marcar su parcela sin explicación.
 */

/** Capas invisibles que MapView declara solo para poder preguntarles. */
export const CAPAS_CONSULTA = ['consulta-oceano', 'consulta-agua', 'consulta-humedal'];

/**
 * Clasificación de un punto.
 *
 * `tipo`:
 *   'tierra'   — se puede marcar.
 *   'oceano'   — mar abierto.
 *   'agua'     — laguna, cenote, río: agua abierta continental.
 *   'manglar'  — humedal arbolado.
 *   'cienaga'  — humedal herbáceo, marisma, tular.
 *
 * `origen` dice de dónde salió la respuesta ('poligono' | 'elevacion' |
 * 'sin-dato'). No es decorativo: permite que quien llame distinga "sé que es
 * agua" de "no pude comprobarlo", y es lo que hace depurable esta regla.
 */
export function clasificarPunto(map, lngLat, elevacion, puntoPantalla = null) {
    const porPoligono = consultarPoligonos(map, lngLat, puntoPantalla);

    // Los polígonos SÍ contestaron: mandan ellos, diga lo que diga el DEM.
    if (porPoligono !== null) {
        return { tipo: porPoligono, origen: 'poligono' };
    }

    // No se pudo preguntar (teselas aún sin cargar, estilo a medio cambiar).
    // Respaldo: estrictamente negativa y solo donde hay relieve — ver arriba.
    const zoom = map.getZoom();
    if (hayRelieveEn(zoom) && typeof elevacion === 'number' && elevacion < 0) {
        return { tipo: 'agua', origen: 'elevacion' };
    }

    return { tipo: 'tierra', origen: 'sin-dato' };
}

/**
 * Pregunta a las capas invisibles. Devuelve el tipo, o `null` si no había nada
 * que consultar (capas ausentes o teselas sin cargar todavía).
 */
function consultarPoligonos(map, lngLat, puntoPantalla) {
    // Solo las capas que existan de verdad: `queryRenderedFeatures` lanza si
    // se le nombra una capa que no está en el estilo, y el estilo se
    // reconstruye al cambiar de base.
    const capas = CAPAS_CONSULTA.filter((id) => map.getLayer(id));
    if (capas.length === 0) return null;

    // El punto de PANTALLA del propio evento cuando lo hay, y solo si no,
    // reproyectar. No es lo mismo: este mapa va inclinado 55° y con relieve
    // 3D, y ahí `project(lngLat)` devuelve dónde caería ese punto sobre el
    // plano, no el píxel que el dedo tocó sobre el terreno. Con esa
    // diferencia, cerca de la costa se consultaba un sitio y se marcaba otro.
    const pixel = puntoPantalla ?? map.project(lngLat);

    let rasgos;
    try {
        rasgos = map.queryRenderedFeatures(pixel, { layers: capas });
    } catch {
        // Un estilo a medio cambiar puede hacer fallar la consulta. No es
        // motivo para bloquear al usuario.
        return null;
    }
    if (!rasgos || rasgos.length === 0) {
        // Sin rasgos hay dos situaciones MUY distintas y confundirlas es lo
        // que rompía la regla anterior:
        //
        //   · Las teselas están cargadas y ahí simplemente no hay agua
        //     → es tierra firme, y hay que dejar marcar.
        //   · Las teselas todavía no llegaron
        //     → no sabemos nada; que decida el respaldo.
        //
        // `isSourceLoaded` es lo que las separa. Se pregunta por las fuentes
        // y no por las capas porque es la descarga lo que falta, no el
        // pintado.
        const cargadas = ['ciudad3d-oceano', 'ciudad3d-agua', 'ciudad3d-humedal']
            .every((id) => !map.getSource(id) || map.isSourceLoaded(id));
        return cargadas ? 'tierra' : null;
    }

    // El ORDEN de decisión importa, y no es el orden de dibujo: manda lo más
    // restrictivo. Un manglar costero se solapa con la laguna que lo bordea y
    // con el propio océano; da igual cuál gane, en los tres casos es agua.
    // Lo que sí importa es no llamar "tierra" a algo que aparece en cualquiera
    // de las tres.
    if (rasgos.some((f) => f.layer.id === 'consulta-oceano')) return 'oceano';

    const humedal = rasgos.find((f) => f.layer.id === 'consulta-humedal');
    if (humedal) {
        // `clase` la pone backend/scripts/humedal_worldcover.py: 'manglar' o
        // 'cienaga'.
        return humedal.properties?.clase === 'manglar' ? 'manglar' : 'cienaga';
    }

    const agua = rasgos.find((f) => f.layer.id === 'consulta-agua');
    if (agua) {
        // En la fuente de OSM el humedal viaja DENTRO de la capa de agua,
        // marcado con `natural=wetland` — por eso la capa visible de agua lo
        // filtra fuera. Aquí hay que separarlo igual, o un manglar se
        // anunciaría como laguna.
        if (agua.properties?.natural === 'wetland') {
            return agua.properties?.wetland === 'mangrove' ? 'manglar' : 'cienaga';
        }
        return 'agua';
    }

    // Inalcanzable mientras solo se consulten las tres capas de arriba, pero
    // si algún día se añade una cuarta, lo correcto es NO bloquear por algo
    // que esta función no sabe interpretar.
    return 'tierra';
}

/** ¿Este tipo impide marcar una parcela? Todo lo que no es tierra firme. */
export const impideMarcar = (tipo) => tipo !== 'tierra';
