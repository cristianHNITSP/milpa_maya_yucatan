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
import { analizarRejilla, conversorRejilla } from './rejillaShader';
import { MECATE_LADO_M } from './mecates';
import { perfEvento } from './perfLog';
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
// Así que el radio sale de los metros que mide un pixel al zoom actual, en
// cada cuadro, por uniform (ver `uRadio` en _construir).
// (`GROSOR_PX`/`GROSOR_REJILLA_PX`, importadas de trazadoComun.js.)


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

// ── Superficie de la parcela: relleno, cuadrícula y vértices ───────────────
//
// Iban en la fuente GeoJSON 'dibujo' de MapLibre, que se recorta en su worker:
// al mover el trazo el contorno (esta capa) y los rótulos (DOM) iban al día y
// el área y los círculos de vértice llegaban varios cuadros tarde (reportado
// con capturas: el área y los vértices se quedaban atrás). Aquí se dibujan en
// el MISMO cuadro que el contorno.
//
// La CUADRÍCULA base de 20 m no es geometría: la calcula el shader en cada
// píxel del polígono (distancia a la línea más cercana en coordenadas de la
// rejilla, con `fwidth` para un grosor fijo en pantalla y borde suave, como la
// rejilla de construcción de un juego). Se desvanece cuando las celdas miden
// pocos píxeles, para no hacer muaré de lejos.
const VERT_SUPERFICIE = /* glsl */ `
attribute vec2 aRejilla;
varying vec2 vRejilla;
void main() {
    vRejilla = aRejilla;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG_CUADRICULA = /* glsl */ `
uniform float uLado;
uniform float uAnchoPx;
uniform vec3 uColor;
uniform float uOpacidad;
varying vec2 vRejilla;
void main() {
    vec2 g = vRejilla / uLado;
    vec2 w = max(fwidth(g), vec2(1e-6));
    vec2 d = abs(fract(g + 0.5) - 0.5) / w;
    float linea = 1.0 - clamp(min(d.x, d.y) - (uAnchoPx * 0.5 - 0.5), 0.0, 1.0);
    float celdaPx = 1.0 / max(w.x, w.y);
    float a = uOpacidad * linea * smoothstep(5.0, 12.0, celdaPx);
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
}`;
const RADIO_VERTICE_PX = 9;
const RADIO_CIERRE_PX = 13;

// Vértices, con todo lo que antes eran cuatro capas de círculos GeoJSON (y
// llegaban tarde al mover el trazo): el punto normal, el recién puesto que
// cuaja con sobrepaso, el ARO que marca el último vértice, y el vértice de
// cierre (más grande, colores invertidos, crece al acercar el puntero).
// Radios en píxeles CSS; `uEsc` los pasa a píxeles del lienzo.
const VERT_VERTICES = /* glsl */ `
attribute float aT0;
attribute float aCierre;
attribute float aUltimo;
uniform float uEsc;
uniform float uReloj;
uniform float uResalteCierre;
varying float vRadio;
varying float vHalo;
varying float vHaloA;
varying float vMedio;
varying float vCierre;
void main() {
    float q = clamp((uReloj - aT0) / 0.32, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - q, 3.0);
    float sobre = 1.0 + 0.12 * sin(3.14159 * min(1.0, q / 0.85));
    float base = mix(${RADIO_VERTICE_PX.toFixed(1)}, ${RADIO_CIERRE_PX.toFixed(1)} + 4.0 * uResalteCierre, aCierre);
    vRadio = base * e * sobre * uEsc;
    // El ÚLTIMO vértice ("Aquí terminé") lleva su aro fijo de 22 px; al
    // ponerlo, el aro crece desde el punto hasta su sitio.
    vHalo = (6.0 + 16.0 * e) * uEsc;
    vHaloA = aUltimo * 0.9 * min(1.0, e * 1.6);
    vMedio = max(vRadio, vHaloA > 0.0 ? vHalo + 2.0 * uEsc : 0.0) + 1.0;
    vCierre = aCierre;
    gl_PointSize = 2.0 * vMedio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG_VERTICES = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCentro;
uniform float uEsc;
varying float vRadio;
varying float vHalo;
varying float vHaloA;
varying float vMedio;
varying float vCierre;
void main() {
    float d = length(gl_PointCoord * 2.0 - 1.0) * vMedio;
    // Punto: normal = centro claro (6) y borde de color (3); cierre = centro
    // de color (9) y borde claro (4). Borde exterior suavizado 1 px.
    float aPunto = 1.0 - smoothstep(vRadio - 1.0, vRadio, d);
    float interior = vRadio * mix(0.667, 0.692, vCierre);
    float enBorde = smoothstep(interior - 0.75, interior + 0.75, d);
    vec3 cPunto = mix(mix(uCentro, uColor, enBorde), mix(uColor, uCentro, enBorde), vCierre);
    // Halo: aro de 2 px que se expande y se apaga.
    float aHalo = vHaloA * (1.0 - smoothstep(0.5 * uEsc, 1.5 * uEsc, abs(d - vHalo)));
    float a = aPunto + aHalo * (1.0 - aPunto);
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(uColor, cPunto, aPunto / max(a, 1e-3)), a);
}`;
const GROSOR_CUADRICULA_PX = 1.6;
// Cuánto sobresale el filo oscuro a cada lado del lindero claro.
const FILO_PX = 1.5;

/** Firma por CONTENIDO de lo que define la malla (sin el color). */
function firmaDatos({ vertices, cerrado, rejilla, angulo = 0, enGesto = false, mostrarRejillaEnGesto = false, relleno = 0, mostrarVertices = true, cerrable = false }) {
    const v = (vertices ?? []).map((p) => `${p[0]},${p[1]}`).join(';');
    const r = (rejilla ?? []).map((seg) => seg.map((p) => `${p[0]},${p[1]}`).join(':')).join('|');
    // `enGesto` ENTRA en la firma: al soltar un Mover/Rotar llega la última
    // posición otra vez pero ya sin gesto, y hay que rehacer lo que el gesto
    // dejó oculto o a medio muestrear. Sin él, esa llamada se tomaba por
    // repetida y la rejilla se quedaba oculta o a medias.
    return `${cerrado ? 1 : 0}#${angulo}#${enGesto ? 1 : 0}${mostrarRejillaEnGesto ? 1 : 0}#${relleno}#${mostrarVertices ? 1 : 0}${cerrable ? 1 : 0}#${v}#${rejilla ? r : 'auto'}`;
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
        // Verdadero mientras `datos.enGesto` (Mover/Rotar arrastrando, ver
        // MapPage.jsx/MapView.jsx) o `_enMovimiento` (cámara, ver
        // _onMoveStart/_onMoveEnd) piden ocultar la rejilla. Se consulta en
        // render(), no se recalcula ahí — ver `actualizar()`.
        this._ocultarRejilla = false;
        // Qué partes apaga el filtro de capas de la parcela (MapView.jsx):
        // `{ linderos, rejilla }`, `false` = oculto. Con relieve la malla de
        // mecates vive AQUÍ (retícula por shader + tubos), no en la capa
        // plana `rejilla-mecates`, así que apagar la capa entera se llevaba
        // el lindero y la malla juntos.
        this._visibles = {};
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
        this.map?.off('movestart', this._onMoveStart);
        this.map?.off('moveend', this._onMoveEnd);
        cancelAnimationFrame(this._animId);
        this._limpiarMallas();
        this._limpiarSuperficie();
        this._material?.dispose();
        this._materialFilo?.dispose();
        this._materialRejilla?.dispose();
        this._materialRelleno?.dispose();
        this._materialCuadricula?.dispose();
        this._materialVertices?.dispose();
        this.renderer?.dispose();
    }

    _construir(gl) {
        // Escena nueva (montaje o contexto restaurado): la próxima
        // `actualizar()` tiene que construir aunque los datos sean los mismos.
        this._firmaDatos = null;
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
            // Mismo claro que --map-dibujo (theme/variables.css) — este es
            // solo el color del primer fotograma, antes de que llegue el
            // primer `actualizar()` con el de verdad; que coincida evita
            // un parpadeo de otro color.
            color: 0xf1f2ec,
            depthTest: false,
            depthWrite: false,
        });
        // El FILO oscuro del lindero (--map-dibujo-filo): el mismo cordón,
        // un poco más grueso y dibujado justo debajo. El núcleo claro se lee
        // sobre dosel y foto oscura; el filo, sobre suelo claro y ciudad.
        this._materialFilo = new THREE.MeshBasicMaterial({
            color: 0x1e2a2e, depthTest: false, depthWrite: false,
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

        // ── El grosor, en el SHADER ─────────────────────────────────────────
        //
        // Los tubos se construían con el radio del zoom de ese momento y se
        // rehacían al cambiar el zoom más de SALTO_ZOOM: durante un pellizco
        // o un `flyTo` el grosor iba a saltos, y cada salto rehacía TODA la
        // malla (TubeGeometry de cada tramo de rejilla) en pleno gesto — la
        // malla se veía ir detrás del mapa. Ahora se construyen con radio 1 y
        // el vértice se desplaza por su normal hasta `uRadio`, que `render()`
        // pone en cada cuadro con el zoom exacto. Sin reconstrucciones por
        // zoom.
        this._uRadio = { value: 1 };
        this._uRadioFilo = { value: 1 };
        this._uRadioRejilla = { value: 1 };
        const conRadio = (material, uniforme) => {
            material.onBeforeCompile = (shader) => {
                shader.uniforms.uRadio = uniforme;
                shader.vertexShader = `uniform float uRadio;\n${shader.vertexShader}`
                    .replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normal * ( uRadio - 1.0 );');
            };
        };
        conRadio(this._material, this._uRadio);
        conRadio(this._materialFilo, this._uRadioFilo);
        conRadio(this._materialRejilla, this._uRadioRejilla);

        // Relleno: CON prueba de profundidad (un árbol o un surco delante lo
        // tapan), sin escribirla.
        this._materialRelleno = new THREE.MeshBasicMaterial({
            color: 0xf1f2ec, transparent: true, opacity: 0.08,
            depthTest: true, depthWrite: false, side: THREE.DoubleSide,
        });
        // Cuadrícula y vértices: marcas de interfaz, siempre visibles.
        this._materialCuadricula = new THREE.ShaderMaterial({
            vertexShader: VERT_SUPERFICIE,
            fragmentShader: FRAG_CUADRICULA,
            uniforms: {
                uLado: { value: MECATE_LADO_M }, uAnchoPx: { value: GROSOR_CUADRICULA_PX },
                uColor: { value: new THREE.Color(0xffffff) }, uOpacidad: { value: 0.55 },
            },
            transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
        });
        this._materialVertices = new THREE.ShaderMaterial({
            vertexShader: VERT_VERTICES,
            fragmentShader: FRAG_VERTICES,
            uniforms: {
                uEsc: { value: 1 }, uReloj: { value: 0 }, uResalteCierre: { value: 0 },
                uColor: { value: new THREE.Color(0xf1f2ec) }, uCentro: { value: new THREE.Color(0x1e2a2e) },
            },
            transparent: true, depthTest: false, depthWrite: false,
        });

        this.renderer = new THREE.WebGLRenderer({
            canvas: this.map.getCanvas(),
            context: gl,
            antialias: true,
        });
        this.renderer.autoClear = false;

        this._malla = null;
        this._mallaRejilla = null;
        this._relleno = null;
        this._cuadricula = null;
        this._vertices = null;
    }

    _limpiarSuperficie() {
        // El relleno y la cuadrícula comparten geometría: se suelta una vez.
        (this._relleno ?? this._cuadricula)?.geometry.dispose();
        for (const clave of ['_relleno', '_cuadricula', '_vertices']) {
            if (!this[clave]) continue;
            this.scene?.remove(this[clave]);
            if (clave === '_vertices') this[clave].geometry.dispose();
            this[clave] = null;
        }
    }

    /**
     * Relleno, cuadrícula por shader y vértices, en el mismo cuadro que el
     * contorno. Barato (unos cuantos triángulos y puntos): se rehace en cada
     * llamada, también durante un gesto.
     */
    _construirSuperficie(vertices, cerrado, analisis, datos) {
        this._limpiarSuperficie();
        const origen = this._origen, esc = this._escala;
        const local = ([lng, lat]) => {
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            return [(mc.x - origen.x) / esc, (mc.y - origen.y) / esc];
        };
        const relleno = datos.relleno ?? 0;
        const conCuadricula = cerrado && vertices.length >= 3 && analisis.reticula;
        if (cerrado && vertices.length >= 3 && (relleno > 0 || conCuadricula)) {
            const loc = vertices.map(local);
            const aR = conversorRejilla(vertices[0], analisis.angulo);
            const tri = THREE.ShapeUtils.triangulateShape(loc.map(([x, z]) => new THREE.Vector2(x, z)), []);
            const pos = new Float32Array(loc.length * 3);
            const rej = new Float32Array(loc.length * 2);
            loc.forEach(([x, z], i) => {
                pos.set([x, ALZADO_M * 0.25, z], i * 3);
                rej.set(aR(vertices[i]), i * 2);
            });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            geo.setAttribute('aRejilla', new THREE.BufferAttribute(rej, 2));
            geo.setIndex(tri.flat());
            if (relleno > 0) {
                this._materialRelleno.color.setHex(datos.color);
                this._materialRelleno.opacity = relleno;
                this._relleno = new THREE.Mesh(geo, this._materialRelleno);
                this._relleno.renderOrder = 996;
                this._relleno.frustumCulled = false;
                this.scene.add(this._relleno);
            }
            if (conCuadricula) {
                this._cuadricula = new THREE.Mesh(geo, this._materialCuadricula);
                this._cuadricula.renderOrder = 998;
                this._cuadricula.frustumCulled = false;
                this.scene.add(this._cuadricula);
            }
            if (!this._relleno && !this._cuadricula) geo.dispose();
        }
        if (datos.mostrarVertices !== false && vertices.length) {
            const ahora = performance.now() / 1000;
            const t0 = this._t0Vertices ?? [];
            // Solo el que se AÑADE aparece animado; mover o rotar no.
            const nuevos = vertices.length > (this._nVerticesPrevios ?? vertices.length) && !datos.enGesto;
            const t0s = vertices.map((_, i) => (nuevos && i === vertices.length - 1 ? ahora : (t0[i] ?? 0)));
            // El primero, cuando tocarlo cierra el trazo.
            const cierre = vertices.map((_, i) => (i === 0 && datos.cerrable && !cerrado ? 1 : 0));
            const ultimo = vertices.map((_, i) => (i === vertices.length - 1 ? 1 : 0));
            this._t0Vertices = t0s;
            this._nVerticesPrevios = vertices.length;
            const pos = new Float32Array(vertices.length * 3);
            vertices.forEach((v, i) => { const [x, z] = local(v); pos.set([x, ALZADO_M, z], i * 3); });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            geo.setAttribute('aT0', new THREE.BufferAttribute(new Float32Array(t0s), 1));
            geo.setAttribute('aCierre', new THREE.BufferAttribute(new Float32Array(cierre), 1));
            geo.setAttribute('aUltimo', new THREE.BufferAttribute(new Float32Array(ultimo), 1));
            this._materialVertices.uniforms.uColor.value.setHex(datos.color);
            this._vertices = new THREE.Points(geo, this._materialVertices);
            this._vertices.renderOrder = 1000;
            this._vertices.frustumCulled = false;
            this.scene.add(this._vertices);
        } else {
            this._nVerticesPrevios = vertices.length;
        }
    }

    /** El vértice de cierre crece al acercar el puntero (lo decide MapView). */
    resaltarCierre(activo) {
        const v = activo ? 1 : 0;
        if (!this._materialVertices || this._materialVertices.uniforms.uResalteCierre.value === v) return;
        this._materialVertices.uniforms.uResalteCierre.value = v;
        this.map?.triggerRepaint();
    }

    /** Color del filo del lindero y del centro de las esquinas. */
    _aplicarFilo(filo) {
        if (filo == null) return;
        this._materialFilo.color.setHex(filo);
        this._materialVertices.uniforms.uCentro.value.setHex(filo);
    }

    _limpiarMallas(claves = ['_malla', '_mallaRejilla']) {
        // El filo COMPARTE la geometría del contorno: se quita de la escena
        // pero su geometría la libera `_malla`, una sola vez.
        if (claves.includes('_malla') && this._mallaFilo) {
            this.scene.remove(this._mallaFilo);
            this._mallaFilo = null;
        }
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

        // ── Los MISMOS datos no rehacen nada ────────────────────────────────
        // Quien llama vuelve a llamar con cada render (y en cada 'zoomend')
        // aunque nada haya cambiado. Sin relieve activo la altura es siempre
        // 0, así que mismos vértices, cierre, rejilla y ángulo es exactamente
        // la misma malla: rehacerla (y antes, animar 500 ms una diferencia de
        // cero) era trabajo en pleno gesto de cámara.
        // La retícula de mecates: blanca, o en Endfield amarilla y más
        // tenue — la casilla de despliegue del Arknights original.
        const endfield = datos?.estilo === 'endfield';
        this._materialCuadricula.uniforms.uColor.value.setHex(endfield ? 0xffe600 : 0xffffff);
        this._materialCuadricula.uniforms.uOpacidad.value = endfield ? 0.42 : 0.55;
        const firma = firmaDatos(datos);
        if (firma === this._firmaDatos && !this.map.getTerrain() && this._ladosObjetivo && !datos.enGesto) {
            this._material.color.setHex(datos.color);
            this._materialRelleno.color.setHex(datos.color);
            this._materialVertices.uniforms.uColor.value.setHex(datos.color);
            this._aplicarFilo(datos.filo);
            this.map?.triggerRepaint();
            return true;
        }
        this._firmaDatos = firma;
        const tPerf0 = performance.now();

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
            // Con UN vértice no hay contorno pero sí el punto.
            if (vertices?.length === 1) {
                this._origen = MercatorCoordinate.fromLngLat({ lng: vertices[0][0], lat: vertices[0][1] }, 0);
                this._escala = this._origen.meterInMercatorCoordinateUnits();
                this._latRef = vertices[0][1];
                this._construirSuperficie(vertices, false, { reticula: false, angulo: 0 }, datos);
            } else {
                this._limpiarSuperficie();
                this._nVerticesPrevios = 0;
            }
            this.map?.triggerRepaint();
            return true;
        }

        this._material.color.setHex(color);
        this._aplicarFilo(datos.filo);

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

        // Qué parte de la rejilla va por shader y qué queda como tubos
        // (subdivisiones, micromecates). Ver utils/rejillaShader.js.
        const analisis = cerrado && vertices.length >= 3
            ? analizarRejilla(vertices, rejilla ?? null, angulo)
            : { angulo, reticula: false, extras: [] };
        this._construirSuperficie(vertices, cerrado, analisis, datos);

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
        // ── La rejilla se RECIBE, y la base va por shader ───────────────────
        //
        // El pintor manda la rejilla completa (subdivisiones y micromecates
        // incluidos). La retícula base de 20 m la dibuja el shader de la
        // superficie (`_construirSuperficie`); aquí solo quedan como tubos los
        // segmentos que no caen en ella (`analisis.extras`, ver
        // utils/rejillaShader.js). Sin rejilla dada (el mapa grande al
        // trazar) no queda ninguno.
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
            for (const [a, b] of analisis.extras) {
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
        const salto = mismaEstructura ? saltoDeAltura(ladosAnteriores, ladosNuevos) : Infinity;
        const animable = mismaEstructura && !enGesto && salto > 0.01 && salto <= SALTO_ANIMABLE_M;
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
        // Traza: cuánto hilo principal se lleva rehacer la malla (entra en la
        // atribución de tirones del pulso, ver perfLog.js::SINCRONAS).
        perfEvento('trazado', performance.now() - tPerf0, { rehechas: true, gesto: Boolean(enGesto) });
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

        // Radio 1: el de verdad lo pone el shader (`uRadio`, ver _construir).
        this._malla = this._tubos(this._lados, 1, this._material, 999);
        if (this._malla) {
            this._mallaFilo = new THREE.Mesh(this._malla.geometry, this._materialFilo);
            // Entre la rejilla (998) y el contorno (999).
            this._mallaFilo.renderOrder = 998.5;
            this._mallaFilo.frustumCulled = false;
            this.scene.add(this._mallaFilo);
        }
        if (!this._ocultarRejilla && !saltarRejilla) {
            this._mallaRejilla = this._tubos(
                this._rejilla,
                1,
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

    /** Ver `_visibles` en el constructor. */
    setVisibles(visibles) {
        // Sin cambio, nada (ver el mismo método en riegoCapa3d.js).
        const nuevo = visibles ?? {};
        if (JSON.stringify(nuevo) === JSON.stringify(this._visibles)) return;
        this._visibles = nuevo;
        this.map?.triggerRepaint();
    }

    render(gl, options) {
        if (!this.renderer || !this._origen || !(this._malla || this._vertices || this._relleno || this._cuadricula)) return;
        const lindero = this._visibles.linderos !== false;
        const malla = this._visibles.rejilla !== false;
        for (const obj of [this._malla, this._mallaFilo, this._relleno, this._vertices]) if (obj) obj.visible = lindero;
        if (this._cuadricula) this._cuadricula.visible = malla;
        const razon = this.map.getPixelRatio?.() ?? 1;
        this._materialCuadricula.uniforms.uAnchoPx.value = GROSOR_CUADRICULA_PX * razon;
        this._materialVertices.uniforms.uEsc.value = razon;
        this._materialVertices.uniforms.uReloj.value = performance.now() / 1000;
        // Mientras un vértice recién puesto crece, hay que seguir pintando.
        if (this._t0Vertices?.some((t) => performance.now() / 1000 - t < 0.34)) this.map.triggerRepaint();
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
            this._mallaRejilla.visible = malla && !this._ocultarRejilla
                && !(OCULTAR_REJILLA_EN_MOVIMIENTO_CAMARA && this._enMovimiento);
        }
        const mpp = metrosPorPixel(this.map.getZoom(), this._latRef);
        this._uRadio.value = (GROSOR_PX / 2) * mpp;
        this._uRadioFilo.value = (GROSOR_PX / 2 + FILO_PX) * mpp;
        this._uRadioRejilla.value = (GROSOR_REJILLA_PX / 2) * mpp;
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
