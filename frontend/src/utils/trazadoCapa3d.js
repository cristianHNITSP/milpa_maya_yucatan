// Contorno de la parcela trazada, dibujado en 3D SOBRE el relieve.
//
// ── Por qué no basta una capa `line` de MapLibre ────────────────────────────
//
// Una capa `line` con terreno activo se "plancha" (drape): MapLibre la pinta
// dentro de la textura del terreno, así que el trazo queda literalmente pegado
// al suelo. Eso tiene dos consecuencias, las dos reportadas con capturas:
//
//   · El relieve SE LO COME. Un tramo que cae en la cara trasera de una loma
//     deja de verse, porque desde la cámara esa parte del suelo no es visible.
//     El usuario ve vértices sueltos y lados que faltan, y parece un fallo de
//     dibujo aunque geométricamente sea correcto.
//   · Los árboles 3D lo tapan, por el mismo motivo: son objetos con volumen
//     delante de una textura del suelo.
//
// MapLibre 5.24 no ofrece salida nativa: no existe `line-z-offset` ni base de
// extrusión relativa al terreno (comprobado sobre el paquete instalado). Así
// que el contorno se dibuja como geometría 3D propia, igual que las copas
// (arbolesCapa3d.js), con dos decisiones deliberadas:
//
//   · SIGUE EL RELIEVE. Cada lado se parte en tramos cortos y se consulta la
//     elevación del terreno en cada nudo, así el cordón se amolda a la
//     curvatura en vez de cortar en línea recta por el aire.
//   · SIEMPRE VISIBLE. Se dibuja sin prueba de profundidad (`depthTest:
//     false`), de modo que ni el terreno ni los árboles pueden ocultarlo. Es
//     una decisión de USABILIDAD, no de realismo: mientras marcas una parcela,
//     lo que estás marcando no puede desaparecer detrás de una loma.
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { segmentosRejilla } from './rejillaMecates';
import {
    PASO_M, MAX_NUDOS, GROSOR_PX, GROSOR_REJILLA_PX, ALZADO_M,
    SALTO_ANIMABLE_M, K_REJILLA_GESTO, DURACION_ELEVACION_MS,
    distanciaAprox,
} from './trazadoComun';

// Separación entre nudos al partir un lado, en metros. 6 m es bastante más
// fino que el relieve yucateco (~200 m de desnivel en todo el estado repartidos
// en decenas de kilómetros), así que el cordón se pega al suelo sin que se
// noten los tramos rectos.
// (`PASO_M`, importada de trazadoComun.js.)

// Techo de nudos por lado. Sin él, un lado de 10 km —que se puede trazar de un
// toque estando alejado— pediría 1600 consultas de elevación y otras tantas
// secciones de tubo.
// (`MAX_NUDOS`, importada de trazadoComun.js.)

// ── Grosor en PÍXELES, no en metros ─────────────────────────────────────────
//
// El tubo se construye en metros, así que un radio fijo es grosor de MUNDO: al
// acercarse, el cordón crecía hasta ser una banda que tapaba media parcela
// (reportado con captura), y al alejarse se volvía un pelo. Lo que se quiere es
// lo que hace cualquier línea de mapa: el MISMO grosor en pantalla a cualquier
// zoom.
//
// Así que el radio se recalcula a partir de los metros que mide un pixel al
// zoom actual, y las mallas se rehacen cuando el zoom cambia lo suficiente. Las
// elevaciones NO se vuelven a consultar en ese caso: se guardan al trazar y se
// reutilizan, que es la parte cara.
// (`GROSOR_PX`/`GROSOR_REJILLA_PX`, importadas de trazadoComun.js.)

// Cuánto tiene que cambiar el zoom para rehacer las mallas. Bastante fino para
// que no se note el escalón, bastante grueso para no reconstruir en cada cuadro
// de un pellizco de zoom.
const SALTO_ZOOM = 0.12;

// Metros que mide un pixel de pantalla, a este zoom y latitud. Es la fórmula
// estándar de Web Mercator con teselas de 512.
const metrosPorPixel = (zoom, lat) =>
    (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, zoom));

// Cuánto se levanta del suelo. Lo justo para que no pelee con la superficie en
// las pendientes fuertes; como no hay prueba de profundidad, no hace falta más.
// (`ALZADO_M`, importada de trazadoComun.js.)

// Hasta cuánto cambio de altura (metros ya exagerados) se ANIMA la transición
// en vez de saltar. Ver el porqué completo junto a `_animarElevacion`, en
// corto: animar sirve para el afinado fino —el DEM gana resolución al acercar
// el zoom y la cota se corrige unos pocos metros—, no para un cambio de estado
// del propio terreno.
// (`SALTO_ANIMABLE_M`, importada de trazadoComun.js.)

// Con la rejilla visible EN GESTO (`mostrarRejillaEnGesto`), cada cuántas
// llamadas a `actualizar()` se reconstruye de verdad (ver el comentario junto
// a `_contadorRejillaGesto` en el constructor). Mismo valor que
// `K_VALIDACION_COMPLETA` en MapPage.jsx, mismo motivo: 1 de cada 3 alcanza
// para que no se note el escalón y para no competir por el presupuesto de
// cuadro con el contorno y los vértices.
// (`K_REJILLA_GESTO`, importada de trazadoComun.js.)

// ── ¿La rejilla también se apaga durante el pan/zoom/giro de CÁMARA? ────────
//
// Pedido explícito: apagarla ahí "no debe" pasar — solo tiene sentido
// mientras se arrastra el TRAZO (Mover/Rotar, `_ocultarRejilla`), no
// mientras solo se mueve la cámara para mirar. En `false` desde ahora.
//
// Se deja el interruptor aquí, y NO se borra `_enMovimiento` ni sus
// listeners de `movestart`/`moveend` (`onAdd()`, más abajo): siguen
// llevando la cuenta exacta de si hay un pan/zoom/giro en curso, solo que
// `render()` ya no la consulta. El porqué de que existiera sigue siendo
// real —en una parcela de cientos de mecates, redibujar la rejilla entera
// en cada fotograma de un gesto de cámara puede pesar lo suficiente para
// perder cuadros (ver el comentario grande en `onAdd()`)— así que si algún
// día se reporta que mover la cámara en una parcela grande se siente
// pesado, la solución ya está escrita: cambiar esto a `true` la vuelve a
// activar sin tocar nada más.
const OCULTAR_REJILLA_EN_MOVIMIENTO_CAMARA = false;

/**
 * El mayor cambio de altura entre dos muestreos con la MISMA estructura de
 * nudos. Se mira solo el contorno: la rejilla se apoya en el mismo suelo, así
 * que mide lo mismo y recorrerla sería trabajo de más.
 */
function saltoDeAltura(desde, hasta) {
    if (!desde) return Infinity;
    let max = 0;
    for (let i = 0; i < hasta.length; i++) {
        for (let j = 0; j < hasta[i].length; j++) {
            const d = Math.abs(hasta[i][j].y - desde[i][j].y);
            if (d > max) max = d;
        }
    }
    return max;
}

export class CapaTrazado3D {
    constructor() {
        this.id = 'trazado-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._datos = null;
        // Puntos EN PANTALLA ahora mismo, en metros locales — puede ser el
        // valor final o un fotograma intermedio de la transición de altura
        // (ver _animarElevacion). Se conservan para poder rehacer las mallas
        // al cambiar el zoom sin volver a consultar el terreno.
        this._lados = [];
        this._rejilla = [];
        // El OBJETIVO real de la última llamada a actualizar() — separado de
        // `_lados`/`_rejilla` porque esos pueden estar a medio animar. Sirve
        // para comparar contra la próxima llamada: mismos vértices, otra
        // altura (terreno activado/desactivado) es la señal de que hay que
        // animar la transición, no saltar de golpe.
        this._ladosObjetivo = null;
        this._rejillaObjetivo = null;
        this._animId = null;
        this._zoomMallas = null;
        // Verdadero mientras `datos.enGesto` (Mover/Rotar arrastrando, ver
        // MapPage.jsx/MapView.jsx) o `_enMovimiento` (cámara, ver
        // _onMoveStart/_onMoveEnd) piden ocultar la rejilla. Se consulta en
        // render(), no se recalcula ahí — ver `actualizar()`.
        this._ocultarRejilla = false;
        // `mostrarRejillaEnGesto` (ver actualizar()) deja la rejilla VISIBLE
        // durante Mover/Rotar en vez de ocultarla — pedido explícito porque
        // antes "ni siquiera puedo verla" mientras arrastraba. Pero volver a
        // MUESTREAR su elevación (`_muestrear`: una consulta de terreno por
        // cada nudo de cada tramo — cientos en una parcela grande) en CADA
        // fotograma del arrastre es lo caro de verdad — NO la geometría
        // (`_tubos`) que sale de ese muestreo, que sí es barata: un primer
        // intento throttleaba solo `_tubos` y no cambió nada, justo porque
        // el muestreo seguía corriendo entero cada fotograma por su cuenta
        // (ver el bloque de `rejillaLista` en `actualizar()`). Con un
        // arrastre rápido eso compite por el mismo presupuesto de cuadro que
        // el contorno y los círculos de vértice (fuente 2D `dibujo`, ver
        // MapView.jsx) — todos se actualizan en el mismo tick de React/rAF,
        // así que si el muestreo tarda, los demás esperan detrás y se ven
        // "con delay" aunque su propio trabajo sea barato. Reportado tal
        // cual: "todo se mueve fluido menos los vértices... con la malla" al
        // mover rápido.
        //
        // Con la rejilla visible en gesto, se muestrea Y se reconstruye
        // (`_tubos`) solo 1 de cada `K_REJILLA_GESTO` llamadas — el contorno
        // (`_malla`, siempre barato) se sigue muestreando y rehaciendo en
        // TODAS, así que el borde no pierde fluidez. Mismo número que
        // `K_VALIDACION_COMPLETA` en MapPage.jsx, por consistencia: ya es el
        // ritmo que se decidió como "suficiente para que no se note, poco
        // para que no pese".
        this._contadorRejillaGesto = 0;
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);

        // Igual que en arbolesCapa3d.js: una capa custom es responsable de sus
        // propios recursos si se pierde el contexto WebGL.
        const canvas = map.getCanvas();
        this._onLost = (e) => e.preventDefault();
        this._onRestored = () => {
            this._construir(this._gl);
            if (this._datos) this.actualizar(this._datos);
        };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);

        // ── Oculta la REJILLA durante el gesto, no el contorno ──────────────
        //
        // En una parcela grande (cientos de mecates, cientos de tramos de
        // rejilla) redibujar la rejilla puede pesar lo suficiente para que
        // el navegador pierda cuadros DURANTE un pan/zoom/giro. El
        // contorno (4-20 lados, siempre pocos) no pesa nada en comparación
        // — igual de barato que los números de vértice (maplibregl.Marker,
        // DOM, atados directo al 'move' nativo del mapa), que se siguen
        // moviendo al instante.
        //
        // Por eso solo la rejilla se oculta mientras dura el gesto (ver
        // `_mallaRejilla.visible` en `render()`): el contorno se sigue
        // dibujando y sigue en sincronía con los marcadores de vértice en
        // todo momento. Ocultar TODA la capa —contorno incluido— fue un
        // error de una vuelta anterior: además de esconder de más (los
        // lados y vértices desaparecían con cada zoom/giro de cámara, no
        // solo la rejilla), reportado con capturas.
        this._enMovimiento = false;
        this._onMoveStart = () => { this._enMovimiento = true; this.map?.triggerRepaint(); };
        this._onMoveEnd = () => { this._enMovimiento = false; this.map?.triggerRepaint(); };
        map.on('movestart', this._onMoveStart);
        map.on('moveend', this._onMoveEnd);
    }

    onRemove() {
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this.map?.off('zoom', this._onZoom);
        this.map?.off('movestart', this._onMoveStart);
        this.map?.off('moveend', this._onMoveEnd);
        cancelAnimationFrame(this._animId);
        this._limpiarMallas();
        this._material?.dispose();
        this._materialRejilla?.dispose();
        this.renderer?.dispose();
    }

    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();

        // BASIC y no Lambert: el cordón no es un objeto del paisaje que deba
        // recibir luz, es una marca de interfaz dibujada encima. Con material
        // iluminado, la cara en sombra se apagaba justo en las pendientes, que
        // es donde más falta hace verlo.
        //
        // Sin prueba de profundidad: es lo que impide que el relieve o un árbol
        // se lo coman. Ver la cabecera del módulo.
        this._material = new THREE.MeshBasicMaterial({
            // Mismo azul que --map-dibujo (theme/variables.css) — este es
            // solo el color del primer fotograma, antes de que llegue el
            // primer `actualizar()` con el de verdad; que coincida evita
            // un parpadeo del ámbar viejo al ámbar-ya-no-ámbar nuevo.
            color: 0x2c7da0,
            depthTest: false,
            depthWrite: false,
        });

        // ── Rejilla de mecates: blanca con transparencia ────────────────────
        //
        // Se pidió "blanca o negra según el fondo". Se optó por BLANCA
        // translúcida y no por elegir el color analizando la foto: el fondo de
        // una misma parcela ya cambia dentro de sí (copa oscura, milpa clara,
        // camino), así que un único color elegido por promedio fallaría en
        // media parcela, y decidirlo por tramo pediría muestrear la imagen
        // satelital pixel a pixel en cada redibujo.
        //
        // El blanco funciona sobre los dos extremos porque va SOBRE el relleno
        // ámbar de la parcela, que ya es un fondo intermedio y conocido — no
        // sobre la foto desnuda. Y al ser translúcido deja leer lo que hay
        // debajo, que es el motivo de mirar el mapa.
        this._materialRejilla = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.55,
            depthTest: false,
            depthWrite: false,
        });

        this.renderer = new THREE.WebGLRenderer({
            canvas: this.map.getCanvas(),
            context: gl,
            antialias: true,
        });
        this.renderer.autoClear = false;

        this._malla = null;
        this._mallaRejilla = null;

        // Rehacer las mallas al cambiar el zoom, para que el grosor se
        // mantenga constante en pantalla. Solo reconstruye geometría: las
        // elevaciones ya están muestreadas y no se vuelven a pedir.
        this._onZoom = () => {
            if (!this._lados.length) return;
            const z = this.map.getZoom();
            if (this._zoomMallas != null && Math.abs(z - this._zoomMallas) < SALTO_ZOOM) return;
            this._reconstruirMallas();
        };
        this.map.on('zoom', this._onZoom);
    }

    _limpiarMallas(claves = ['_malla', '_mallaRejilla']) {
        for (const clave of claves) {
            const m = this[clave];
            if (!m) continue;
            this.scene.remove(m);
            m.geometry.dispose();
            this[clave] = null;
        }
    }

    /**
     * @param {{ vertices: Array<[number, number]>, cerrado: boolean, color: number }} datos
     * @returns {boolean} false si el terreno de la zona aún no había cargado y
     *          no se pudo colocar el cordón; quien llama debe reintentar.
     */
    actualizar(datos) {
        this._datos = datos;
        if (!this.scene) return true;

        const { vertices, cerrado, color, rejilla, angulo = 0, enGesto = false, mostrarRejillaEnGesto = false } = datos;
        // Con la rejilla visible EN GESTO (Mover/Rotar arrastrando y
        // `mostrarRejillaEnGesto`), tanto el MUESTREO de elevación de la
        // rejilla (abajo, cientos de consultas por fotograma en una parcela
        // grande) como la reconstrucción de su geometría (`_reconstruirMallas`)
        // son caros — y es el muestreo el que de verdad pesa, no la
        // geometría. Los dos se saltan juntos 2 de cada `K_REJILLA_GESTO`
        // fotogramas, reusando el último objetivo (`_rejillaObjetivo`) tal
        // cual: se queda un poco atrás en vez de tironear el fotograma
        // entero. Mismo número que `K_VALIDACION_COMPLETA` en MapPage.jsx.
        const mostrarRejillaEnGestoAhora = enGesto && mostrarRejillaEnGesto;
        let saltarRejillaGesto = false;
        if (mostrarRejillaEnGestoAhora) {
            this._contadorRejillaGesto += 1;
            saltarRejillaGesto = this._contadorRejillaGesto % K_REJILLA_GESTO !== 0;
        } else {
            this._contadorRejillaGesto = 0;
        }
        // Leído por `_reconstruirMallas()`.
        this._saltarRejillaGesto = saltarRejillaGesto;
        // Mover/Rotar EL TRAZO cambian la POSICIÓN del contorno; la rejilla
        // solo los sigue rígida, así que ocultarla y posponer su rebuild
        // hasta soltar no pierde nada que el usuario necesite ver EN VIVO.
        // "Ajustar rejilla" es distinto: el ÁNGULO de la rejilla es lo único
        // que cambia y es justo lo que el usuario está mirando para saber
        // cuándo soltar — ocultarla ahí deja el gesto literalmente a
        // ciegas (reportado: "ni siquiera puedo verla"). `mostrarRejillaEnGesto`
        // es cómo quien llama (MapView.jsx) distingue un caso del otro.
        this._ocultarRejilla = enGesto && !mostrarRejillaEnGesto;
        // Se arma en variables LOCALES, no directo en `this._lados`/
        // `this._rejilla` — esos representan lo que hay EN PANTALLA ahora
        // mismo (puede ser un fotograma a medio animar, ver
        // _animarElevacion) y hace falta comparar el objetivo nuevo contra
        // el objetivo ANTERIOR (this._ladosObjetivo), no contra un estado
        // que ya podría estar de por medio en una transición.
        const ladosNuevos = [];
        const rejillaNueva = [];

        if (!vertices || vertices.length < 2) {
            cancelAnimationFrame(this._animId);
            this._animId = null;
            this._ladosObjetivo = null;
            this._rejillaObjetivo = null;
            this._lados = [];
            this._rejilla = [];
            this._limpiarMallas();
            this.map?.triggerRepaint();
            return true;
        }

        this._material.color.setHex(color);

        // Origen local en el centro, por el mismo motivo que en la capa de
        // árboles: en Mercator las coordenadas son ~1e-1 con la precisión
        // metida en los últimos decimales, y float32 no llega. Trabajando en
        // METROS relativos al centro, los números son de orden cien.
        let sLng = 0, sLat = 0;
        for (const [lng, lat] of vertices) { sLng += lng; sLat += lat; }
        const lngO = sLng / vertices.length, latO = sLat / vertices.length;
        const origen = MercatorCoordinate.fromLngLat({ lng: lngO, lat: latO }, 0);
        this._origen = origen;
        this._escala = origen.meterInMercatorCoordinateUnits();
        this._latRef = latO;

        // Lados del contorno. El de cierre SOLO si el usuario cerró: la unión
        // es punto a punto y no se supone ninguna diagonal (ver MapView.jsx).
        const lados = [];
        for (let i = 0; i < vertices.length - 1; i++) lados.push([vertices[i], vertices[i + 1]]);
        if (cerrado) lados.push([vertices[vertices.length - 1], vertices[0]]);

        let faltaTerreno = false;
        for (const [a, b] of lados) {
            const r = this._muestrear(a, b);
            faltaTerreno = faltaTerreno || r.falta;
            ladosNuevos.push(r.puntos);
        }

        // La rejilla de mecates solo tiene sentido con la parcela CERRADA: es
        // el reparto de una superficie, y mientras se traza todavía no hay
        // superficie que repartir.
        //
        // ── La rejilla se RECIBE, no se recalcula ───────────────────────────
        //
        // Antes esta capa llamaba a `segmentosRejilla(vertices)` por su cuenta,
        // y ahí estaba el fallo: esa función solo conoce la malla base de
        // 20×20. Los mecates PARTIDOS (los micromecates del borde y los que el
        // usuario corta con "Partir en 4") no están en ella, así que sus
        // divisiones no podían dibujarse nunca — se partía un mecate y en el
        // mapa no cambiaba nada.
        //
        // El pintor ya calcula la rejilla completa, subdivisiones incluidas
        // (PintorMecates.jsx), y la manda por la prop `rejilla`. Recibirla
        // evita además que dos sitios calculen la misma malla con anclas
        // distintas, que es como se desalineó la rejilla en su día.
        //
        // El respaldo a `segmentosRejilla` se queda para quien use la capa sin
        // pasar rejilla (el mapa grande al trazar, donde aún no hay reparto)
        // — con el MISMO `angulo` que "Rotar el trazo" (MapPage.jsx) ya
        // aplicó al contorno, o la vista previa dejaría de coincidir con
        // él en cuanto se rota.
        //
        // MIENTRAS SE ARRASTRA Y ADEMÁS ESTÁ OCULTA (Mover/Rotar EL TRAZO):
        // se salta este muestreo — es el caro, cientos de consultas de
        // elevación por fotograma para una parcela grande — y se conserva
        // el último objetivo tal cual. No importa que quede desactualizado:
        // `_ocultarRejilla` (arriba) hace que `render()` no la dibuje
        // mientras tanto, y en cuanto el arrastre termina esta función se
        // vuelve a llamar con `enGesto: false` y aquí se recalcula de una
        // vez, ya en su posición final.
        //
        // Si en cambio SÍ se está mostrando en vivo (`mostrarRejillaEnGesto`
        // — Mover/Rotar el trazo o "Ajustar rejilla"), se muestrea de
        // verdad solo 1 de cada `K_REJILLA_GESTO` fotogramas
        // (`saltarRejillaGesto`, calculado arriba) — el resto reutiliza el
        // último objetivo, igual que la rama de `_ocultarRejilla`. Antes
        // este muestreo corría SIEMPRE mientras se mostraba en vivo, sin
        // atajo — y es la causa real de que "Moviendo"/"Rotar" con la
        // rejilla visible se sintiera con retraso al arrastrar rápido
        // (reportado con captura): no era la geometría de los tubos —eso ya
        // se corrigió antes y no bastó—, era ESTA consulta de elevación
        // repetida cientos de veces por fotograma la que competía por el
        // presupuesto de cuadro con los vértices y el resto del gesto.
        let rejillaLista;
        if ((this._ocultarRejilla || saltarRejillaGesto) && this._rejillaObjetivo) {
            rejillaLista = this._rejillaObjetivo;
        } else if (cerrado && vertices.length >= 3) {
            for (const [a, b] of (rejilla ?? segmentosRejilla(vertices, undefined, angulo))) {
                const r = this._muestrear(a, b);
                faltaTerreno = faltaTerreno || r.falta;
                rejillaNueva.push(r.puntos);
            }
            rejillaLista = rejillaNueva;
        } else {
            rejillaLista = rejillaNueva; // vacía: sin cerrar no hay rejilla que dibujar
        }

        // ── ¿Salta o anima la transición? ────────────────────────────────
        //
        // Bug real reportado con capturas: apagar el terreno (botón nativo
        // de MapLibre, `maplibregl.TerrainControl`) dejaba el cordón
        // SUSPENDIDO en el aire, a la altura vieja — nada volvía a llamar a
        // `actualizar()` para remuestrear con el terreno ya apagado (mismo
        // vacío que ya se corrigió para los árboles: MapLibre no avisa por
        // React de un cambio en un control nativo). Ahora MapView.jsx
        // escucha el evento 'terrain' y vuelve a llamar aquí — pero un
        // salto instantáneo de "flotando" a "en el suelo" se sentía brusco
        // (pedido explícito: "no hay animación de transición y
        // actualización"). Con la MISMA estructura de nudos que la llamada
        // anterior (mismos vértices, solo cambió la altura) se anima la
        // diferencia en vez de saltar — ver _animarElevacion.
        //
        // Si la estructura NO coincide (se agregó/quitó un vértice, se
        // cerró el polígono, cambió la rejilla) no hay "de dónde" animar
        // nudo a nudo: se salta directo, como siempre.
        const ladosAnteriores = this._ladosObjetivo;
        const rejillaAnterior = this._rejillaObjetivo;
        this._ladosObjetivo = ladosNuevos;
        this._rejillaObjetivo = rejillaLista;

        const mismaEstructura = !!ladosAnteriores
            && ladosAnteriores.length === ladosNuevos.length
            && ladosAnteriores.every((lado, i) => lado.length === ladosNuevos[i].length)
            && (rejillaAnterior?.length ?? 0) === rejillaLista.length
            && (rejillaAnterior ?? []).every((r, i) => r.length === rejillaLista[i].length);

        // "Mover"/"Rotar el trazo" (MapPage.jsx) mandan la MISMA estructura
        // en cada fotograma del arrastre — mismo número de vértices, solo
        // que TRASLADADOS o GIRADOS. Antes esto se distinguía comparando el
        // ORIGEN (centro) contra la llamada anterior, pero un giro
        // alrededor de su propio centro deja el centro matemáticamente
        // INVARIANTE — así que durante "Rotar" ese chequeo daba "no se
        // movió" en todos los fotogramas, tomaba el camino animado de abajo
        // (pensado solo para "cambió la ALTURA, no la posición": ver
        // _animarElevacion) y el bucle de rAF de 500 ms que dispara, con
        // cada fotograma del arrastre cancelando al anterior a medias, es
        // justo el "desaparece y espera" reportado.
        //
        // Ahora `enGesto` (arriba, ver MapView.jsx) es una señal EXPLÍCITA
        // del propio gesto de arrastre — no algo que haya que inferir
        // comparando geometría — así que basta con excluirlo aquí: nunca
        // animar mientras se está arrastrando, sea traslación o giro.
        //
        // ── Y solo si el salto de altura es CHICO ────────────────────────
        //
        // Animar se pensó para el afinado fino: al acercar el zoom llegan
        // teselas de DEM más finas y la cota se corrige unos metros, que sin
        // transición se ve como un tirón. Pero el MISMO camino se tomaba al
        // prender o apagar el relieve, y ahí el cambio no es de metros: en
        // relieve de verdad (la sierra de Campeche, Quintana Roo) son
        // decenas o cientos de golpe. Medio segundo animando ESO es el trazo
        // cayendo del cielo, o saliendo de debajo de la tierra —reportado
        // tal cual: "no se deforma en tiempo real [...] es incómodo y
        // raro"—, porque el suelo ya cambió de sitio en el acto y la malla
        // se queda viajando por su cuenta, despegada de él.
        //
        // Con un cambio grande, pegarse al suelo ES la transición: el
        // relieve que se está levantando (o aplanando) bajo la malla es lo
        // que se ve moverse, y la malla encima, siempre en su sitio.
        const animable = mismaEstructura && !enGesto
            && saltoDeAltura(ladosAnteriores, ladosNuevos) <= SALTO_ANIMABLE_M;
        if (animable) {
            this._animarElevacion(ladosAnteriores, rejillaAnterior, ladosNuevos, rejillaLista);
        } else {
            cancelAnimationFrame(this._animId);
            this._animId = null;
            this._lados = ladosNuevos;
            this._rejilla = rejillaLista;
            this._reconstruirMallas();
        }
        // `faltaTerreno` distingue "todavía no cargó" de "no hay terreno que
        // cargar". `queryTerrainElevation` devuelve `null` en los dos casos
        // por igual, y antes se trataban como el mismo: quien llama
        // (MapView.jsx) reintenta cada 400 ms mientras `listo` sea `false`.
        // Con el terreno APAGADO por el botón nativo (`map.getTerrain()`
        // vuelve `null`) esa condición nunca se resuelve sola — cada
        // elevación sigue faltando en TODOS los muestreos, para siempre—,
        // así que el reintento no paraba nunca: cada 400 ms se volvía a
        // llamar `actualizar()`, que —con la MISMA estructura de nudos—
        // entraba por `_animarElevacion` de arriba y relanzaba la animación
        // de "subir del suelo" una y otra vez sin que nada hubiera cambiado
        // en realidad. Eso es el parpadeo/glitch reportado con el terreno
        // apagado. Sin terreno activo, la altura 0 (`suelo ?? 0` en
        // `_muestrear`) YA es la respuesta final, no un valor a medias
        // mientras se espera algo que nunca va a llegar — así que se cuenta
        // como lista.
        return this.map.getTerrain() ? !faltaTerreno : true;
    }

    /**
     * Anima la altura (solo la Y de cada nudo — X/Z no cambian si los
     * vértices son los mismos) de `desde` hacia `hasta`, con el mismo
     * criterio de suavizado que ya usa arbolesCapa3d.js (ease-out cúbico,
     * ~0.5s — el rango 0.45-0.6s de una entrada suave, ver
     * docs/LIQUID_GLASS_ANIMATIONS-REFERENCIA.md §1.4, adaptado aquí a una
     * transición de posición 3D en vez de una del DOM: no hay blur/escala
     * CSS que animar sobre un cordón dibujado en WebGL, pero el FEEL —suave,
     * sin salto, se asienta— es el mismo espíritu).
     */
    _animarElevacion(ladosDesde, rejillaDesde, ladosHasta, rejillaHasta) {
        cancelAnimationFrame(this._animId);
        const t0 = performance.now();
        const DURACION_MS = DURACION_ELEVACION_MS;
        const paso = () => {
            const t = Math.min(1, (performance.now() - t0) / DURACION_MS);
            const e = 1 - (1 - t) ** 3; // ease-out cúbico: arranca rápido, se asienta suave
            this._lados = ladosHasta.map((lado, i) => lado.map((p, j) => {
                const y0 = ladosDesde[i][j].y;
                return new THREE.Vector3(p.x, y0 + (p.y - y0) * e, p.z);
            }));
            this._rejilla = rejillaHasta.map((r, i) => r.map((p, j) => {
                const y0 = rejillaDesde[i][j].y;
                return new THREE.Vector3(p.x, y0 + (p.y - y0) * e, p.z);
            }));
            this._reconstruirMallas();
            if (t < 1) {
                this._animId = requestAnimationFrame(paso);
            } else {
                // Al terminar, las referencias EXACTAS de destino — no una
                // copia interpolada con e=1 que por redondeo de float32
                // podría quedar a un pelo del valor real.
                this._lados = ladosHasta;
                this._rejilla = rejillaHasta;
                this._reconstruirMallas();
                this._animId = null;
            }
        };
        this._animId = requestAnimationFrame(paso);
    }

    /** Parte un lado en nudos y le pega la elevación del terreno a cada uno. */
    _muestrear(a, b) {
        const metros = distanciaAprox(a, b);
        const nudos = Math.max(2, Math.min(MAX_NUDOS, Math.ceil(metros / PASO_M) + 1));
        const puntos = [];
        let falta = false;

        for (let i = 0; i < nudos; i++) {
            const t = i / (nudos - 1);
            const lng = a[0] + (b[0] - a[0]) * t;
            const lat = a[1] + (b[1] - a[1]) * t;
            // Elevación EXAGERADA: es la del terreno que se está pintando, no
            // la real. Con la real, el cordón quedaría hundido en proporción a
            // la exageración del relieve.
            const suelo = this.map.queryTerrainElevation({ lng, lat }, { exaggerated: true });
            if (suelo == null) falta = true;

            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            // Metros respecto al origen. La Y de Mercator crece hacia el SUR y
            // NO se niega aquí: el giro de ejes de render() ya lo tiene en
            // cuenta. Es la misma convención que arbolesCapa3d.js — negarla
            // espejaba el trazo y el cordón salía desplazado de los vértices.
            puntos.push(new THREE.Vector3(
                (mc.x - this._origen.x) / this._escala,
                (suelo ?? 0) + ALZADO_M,
                (mc.y - this._origen.y) / this._escala,
            ));
        }
        return { puntos, falta };
    }

    /**
     * Rehace los tubos con el grosor que toca al zoom actual.
     *
     * Mientras `_ocultarRejilla` está encendido (arrastre de Mover/Rotar en
     * curso, ver `enGesto` en `actualizar()`) se salta POR COMPLETO la
     * rejilla — ni se limpia ni se reconstruye, se deja la malla vieja tal
     * cual en la escena, oculta por `render()`. Reconstruir geometría que
     * no se va a dibujar ese fotograma sería trabajo tirado; el contorno
     * (`_malla`, siempre barato) sí se rehace, para seguir el arrastre en
     * vivo.
     */
    _reconstruirMallas() {
        // `this._saltarRejillaGesto` ya lo decidió `actualizar()` (throttle
        // de 1 de cada `K_REJILLA_GESTO` fotogramas mientras la rejilla se
        // muestra en vivo en gesto) — el muestreo de elevación de ESE mismo
        // fotograma ya se saltó ahí también, así que `this._rejilla` puede
        // venir sin cambios reales. Reconstruir sus tubos igual sería
        // trabajo tirado, así que se salta aquí también: la malla vieja se
        // queda tal cual (no se limpia, no se toca) en vez de tironear el
        // frame entero.
        const saltarRejilla = this._saltarRejillaGesto;

        const claves = (this._ocultarRejilla || saltarRejilla) ? ['_malla'] : ['_malla', '_mallaRejilla'];
        this._limpiarMallas(claves);
        if (!this._lados.length) { this.map?.triggerRepaint(); return; }

        const zoom = this.map.getZoom();
        this._zoomMallas = zoom;
        const mpp = metrosPorPixel(zoom, this._latRef);

        this._malla = this._tubos(this._lados, (GROSOR_PX / 2) * mpp, this._material, 999);
        if (!this._ocultarRejilla && !saltarRejilla) {
            this._mallaRejilla = this._tubos(
                this._rejilla,
                (GROSOR_REJILLA_PX / 2) * mpp,
                this._materialRejilla,
                // Por DEBAJO del contorno: donde una línea de rejilla cae sobre
                // el borde de la parcela, manda el contorno.
                998,
            );
        }

        this.map?.triggerRepaint();
    }

    _tubos(grupos, radio, material, orden) {
        if (!grupos.length) return null;
        const geos = [];
        for (const puntos of grupos) {
            if (puntos.length < 2) continue;
            // `curveType: 'catmullrom'` con tensión 0 pasa por los puntos sin
            // redondear las esquinas: las esquinas SON el dato, son las que el
            // usuario marcó.
            const curva = new THREE.CatmullRomCurve3(puntos, false, 'catmullrom', 0);
            geos.push(new THREE.TubeGeometry(curva, puntos.length - 1, radio, 6, false));
        }
        if (!geos.length) return null;

        const geo = fusionar(geos);
        for (const g of geos) g.dispose();
        const malla = new THREE.Mesh(geo, material);
        malla.renderOrder = orden;
        malla.frustumCulled = false;
        this.scene.add(malla);
        return malla;
    }

    render(gl, options) {
        if (!this.renderer || !this._origen || !this._malla) return;
        // Solo la rejilla se apaga mientras dura un gesto — es la parte
        // cara. El contorno (`_malla`) se sigue dibujando siempre, para no
        // competir por el presupuesto de cuadro sin perder de vista lo que
        // el usuario delimitó, que es justo lo que no debe desaparecer.
        //
        // Dos fuentes posibles de "hay un gesto en curso": `_enMovimiento`
        // es la CÁMARA (pan/zoom/giro — ver `_onMoveStart`/`_onMoveEnd` en
        // onAdd()) y `_ocultarRejilla` es Mover/Rotar EL TRAZO (ver
        // `enGesto` en actualizar()). Pedido explícito: la cámara YA NO
        // debe ocultarla —ver `OCULTAR_REJILLA_EN_MOVIMIENTO_CAMARA`,
        // arriba, para el porqué y cómo revertirlo—; arrastrar el trazo sí
        // sigue haciéndolo.
        if (this._mallaRejilla) {
            this._mallaRejilla.visible = !this._ocultarRejilla
                && !(OCULTAR_REJILLA_EN_MOVIMIENTO_CAMARA && this._enMovimiento);
        }
        const esc = this._escala;
        this.camera.projectionMatrix = new THREE.Matrix4()
            .fromArray(options.defaultProjectionData.mainMatrix)
            .multiply(new THREE.Matrix4().makeTranslation(this._origen.x, this._origen.y, this._origen.z))
            .multiply(new THREE.Matrix4().makeScale(esc, -esc, esc))
            .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
    }
}

// Distancia aproximada en metros. Aproximada BASTA: solo decide en cuántos
// tramos se parte el lado, no la geometría. El área de verdad la calcula
// utils/mecates.js con los coeficientes WGS84.
// (`distanciaAprox`, importada de trazadoComun.js.)

// Fusión manual de geometrías: three/examples no está entre las dependencias
// del proyecto (solo el paquete `three`), así que traerse BufferGeometryUtils
// por una concatenación de atributos no compensa. Todas las geometrías vienen
// de TubeGeometry, así que comparten exactamente los mismos atributos.
function fusionar(geos) {
    if (geos.length === 1) return geos[0].clone();

    let totalVerts = 0, totalIdx = 0;
    for (const g of geos) {
        totalVerts += g.attributes.position.count;
        totalIdx += g.index.count;
    }

    const pos = new Float32Array(totalVerts * 3);
    const nor = new Float32Array(totalVerts * 3);
    const idx = new Uint32Array(totalIdx);

    let vOff = 0, iOff = 0;
    for (const g of geos) {
        pos.set(g.attributes.position.array, vOff * 3);
        nor.set(g.attributes.normal.array, vOff * 3);
        const gi = g.index.array;
        for (let i = 0; i < gi.length; i++) idx[iOff + i] = gi[i] + vOff;
        vOff += g.attributes.position.count;
        iOff += gi.length;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    return geo;
}
