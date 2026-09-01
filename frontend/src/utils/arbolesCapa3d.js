// Árboles 3D como geometría real (no un campo de alturas). Es el ÚNICO
// camino para que la copa vuele sobre el tronco: el terreno de MapLibre
// guarda una sola altura por punto, así que ahí una copa que sobresale del
// tronco es representable — por eso la fusión al DEM (utils/dosel.js +
// relieveVegetacion.js, que se conserva y sigue siendo la opción por
// defecto) llega como mucho a bultos apoyados en el suelo.
//
// Patrón de posicionamiento: el del ejemplo oficial de MapLibre
// (test/examples/add-a-3d-model-using-threejs.html), al pie de la letra,
// porque cada desviación costó un bug real en intentos anteriores:
//
//   · `options.defaultProjectionData.mainMatrix` — NO
//     `modelViewProjectionMatrix`, que da metros Web Mercator crudos (valores
//     en millones) y manda la geometría a la nada.
//   · Escala Y NEGADA: Three.js es Y-arriba y Mercator tiene la Y hacia
//     abajo; sin el signo, todo queda espejado.
//   · Matriz por INSTANCIA multiplicada a mano (no `.position`/`.scale` del
//     objeto): con esta cámara el compositor automático de Three.js no
//     produce el mismo resultado, ya se probó.
//   · `frustumCulled = false`: la cámara aquí no tiene view matrix real, así
//     que el culling automático descarta la malla entera y no se ve NADA.
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { TOPE_ARBOLES } from './arbolesDatos';
import { geometriaCopa, geometriaTronco, geometriaSombra, BASE_COPA } from './arbolesCopa';
import { perf } from './perfLog';

// ── Árboles LEJANOS: sprite 2D de cara a la cámara, no geometría 3D real ────
// Pedido explícito, acotado por el propio usuario a lo que de verdad importa:
// "cuando alejo mucho la cámara o están mega al borde de la pantalla, no me
// importa que se vean 2D porque no podemos diferenciarlos — pero debe seguir
// a la cámara tipo videojuego". Es el "impostor" clásico de LOD de un motor
// de videojuego: de lejos, una silueta plana cuesta una fracción de la
// geometría real (una sola cara en vez de los lóbulos de geometriaCopa()) y
// a esa distancia en pantalla no se nota la diferencia — utils/arbolesDatos.js
// decide QUÉ chunks son "lejanos" (FRACCION_LEJANO, por rango de distancia,
// no un umbral de zoom fijo); aquí solo se dibujan.
//
// ── El billboard: cilíndrico (solo gira en Y), no esférico ──────────────────
// Un árbol es un objeto VERTICAL — un billboard esférico (que también
// compensara el pitch) lo haría "acostarse" hacia la cámara al inclinar la
// vista, que se ve mal para algo que se sabe que está de pie. El giro solo
// en Y (billboard cilíndrico) es la técnica estándar para follaje/árboles en
// motores de videojuego, y es exactamente lo que pidió: sigue el GIRO de la
// cámara (bearing), no su inclinación (pitch).
//
// La fórmula (verificada con álgebra, dos casos de control — no "al aire"):
// con el plano por defecto de Three.js mirando hacia +Z local, y el sistema
// local de este archivo (+X=este, +Z=sur, ver `ex`/`ez` en
// _reconstruirInstancias), un giro de Y = -bearing (en radianes) mantiene el
// sprite de cara a la cámara para cualquier bearing:
//   · bearing=0° (norte arriba, cámara al sur mirando al norte): el sprite
//     debe mirar al SUR (hacia la cámara) — que es +Z, el frente por
//     defecto del plano SIN rotar. giro=0 encaja.
//   · bearing=90° (este arriba): la cámara pasa a estar al OESTE del punto
//     mirando al este. giro=-90° rota el frente del plano de +Z(sur) a
//     -X(oeste) — que es justamente hacia donde quedó la cámara.
// Se recalcula en CADA cuadro (render(), no en cada remuestreo) para que
// gire en tiempo real mientras se arrastra la cámara, no a saltos.
const LADO_TEXTURA_SPRITE = 64;
function crearTexturaSprite() {
    const c = document.createElement('canvas');
    c.width = LADO_TEXTURA_SPRITE;
    c.height = LADO_TEXTURA_SPRITE;
    const ctx = c.getContext('2d');
    // Tres lóbulos superpuestos en blanco — misma idea de "masa irregular"
    // que geometriaCopa() (arbolesCopa.js), aplanada a una silueta 2D. Se
    // pinta en BLANCO a propósito: el material lleva `vertexColors: true`
    // (igual que copas/troncos reales) y el tono verde de cada instancia lo
    // pone `instanceColor` — la MISMA variación de tono que ya tienen los
    // árboles cercanos, para que el reemplazo sprite↔3D no dé un salto de
    // color al cruzar el umbral.
    const lobulos = [
        { x: 0.5, y: 0.42, r: 0.34 },
        { x: 0.31, y: 0.56, r: 0.27 },
        { x: 0.69, y: 0.56, r: 0.27 },
    ];
    ctx.fillStyle = '#ffffff';
    for (const l of lobulos) {
        ctx.beginPath();
        ctx.arc(l.x * LADO_TEXTURA_SPRITE, l.y * LADO_TEXTURA_SPRITE, l.r * LADO_TEXTURA_SPRITE, 0, Math.PI * 2);
        ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

// Varias formas de copa distintas: con una sola, todos los árboles serían
// el mismo objeto girado y el ojo lo detecta enseguida como repetición.
// Cinco variantes + giro y tamaño por instancia dan variedad de sobra.
const VARIANTES = 5;
// Reserva en GPU. Se dimensiona con TOPE_ARBOLES (arbolesDatos.js), que es el
// techo del presupuesto dinámico —el que se adapta a equipo y tamaño de
// ventana—, NO con el presupuesto de este momento: la reserva se hace una vez
// al construir la capa y el presupuesto cambia si el usuario redimensiona la
// ventana o gira el dispositivo.
//
// La variante se elige con un hash de la posición, así que el reparto entre
// las cinco NO es exacto: alguna se pasa del promedio. Con el cupo justo, los
// que sobraran se descartarían en silencio — árboles que desaparecen sin
// motivo aparente, justo la clase de fallo que se estaba corrigiendo. De ahí
// el 25% de holgura.
//
// Instanciado: son 13 draw calls pase lo que pase (5 copa + 5 copa de baja
// resolución para la franja `medio` + tronco + sombra + sprites — ver
// `_mallasMedio` más abajo), no crecen con el tope; lo que crece es la
// memoria de matrices. La subdivisión SÍ se bajó, pero solo donde no se
// mira fijo: la franja `medio` (arbolesDatos.js) queda entre el primer
// plano —que conserva el detalle completo— y el sprite lejano, así que el
// criterio de este comentario ("no tocar la subdivisión, es donde se mira")
// se mantiene intacto para lo cercano.
const MAX_POR_VARIANTE = Math.ceil((TOPE_ARBOLES / VARIANTES) * 1.25);

// Ensanchado de la copa por densidad local (ver arbolesDatos.js). Vive en una
// función porque lo usan DOS sitios —la copa y su sombra— y si se
// desincronizaran la sombra dejaría de coincidir con el árbol.
const anchoDensidadPrevio = (densidad) => 1 + densidad * 0.55;

// A partir de esta densidad local el grupo se dibuja como MASA de selva: sin
// tronco y con la copa apoyada en el suelo. Vive en una constante porque los
// dos efectos tienen que dispararse a la vez — si se separaran, habría copas
// sin tronco a media altura, o sea copas flotando.
const UMBRAL_MASA = 0.6;

// ── Sombras agrupadas bajo dosel cerrado ────────────────────────────────────
//
// Cada árbol llevaba SU disco de sombra. Con 1258 árboles en la vista eso son
// 1258 discos translúcidos, y medido sobre un reparto realista (separación
// 7 m) el 86 % del suelo queda cubierto con 2.3 discos por píxel.
//
// Cuesta dos veces:
//
//   · En la GPU, porque son transparentes con `depthWrite: false`: cada capa
//     es una mezcla más por píxel, y ahí no ayuda que sea una sola llamada de
//     dibujo.
//   · En la IMAGEN, y esto es lo que se ve: con opacidad 0.3 apiladas 2.3
//     veces, el suelo no queda al 30 % de oscuro sino al 55 %. Un grupo denso
//     se convierte en un manchón negro en vez de una sombra.
//
// Bajo dosel cerrado la solución es la misma que el archivo ya aplica al
// tronco unas líneas más abajo: si las copas se TOCAN y forman una masa, no
// hay árboles sueltos que sombrear, hay una masa que proyecta UNA sombra. Se
// agrupan por celda y se dibuja el círculo que envuelve a sus miembros.
//
// Sólo por encima de `UMBRAL_MASA`, y es el punto importante: donde los
// árboles se distinguen de uno en uno, un círculo que los envuelva pintaría
// sombra en los huecos donde de verdad da el sol. Con el mismo umbral que ya
// decide "aquí no se dibuja tronco" los dos efectos se disparan a la vez, que
// es exactamente el argumento que ya justifica la constante.
//
// La celda, en metros. Medido sobre un reparto realista (1258 árboles, 7 m de
// separación, manchas de selva y claros), barriendo el tamaño:
//
//     celda   discos   capas/px   oscuridad real
//      --      1258      3.42        71 %
//      11 m     989      3.13        67 %
//      22 m     849      3.07        67 %
//      40 m     808      2.94        65 %
//
// A partir de ~20 m deja de mejorar: lo que queda son los árboles de fuera de
// la masa, que siguen con su disco propio y son mayoría. 20 m es donde la
// curva se aplana, y es ~3 veces la separación típica: caen tres o cuatro
// árboles por celda, bastante para que el grupo tenga sentido y poco para que
// el círculo envolvente se despegue de las copas que hay debajo.
//
// Conviene decir lo que esto NO es: no es la mitad del coste de la capa. Un
// tercio menos de discos con un material sin iluminar ni textura es una mejora
// modesta en la GPU. Lo que sí arregla del todo es el apilado —el manchón
// negro donde se juntan varios— y eso se ve.
const CELDA_SOMBRA_M = 20;

// Cuánto se hunde la base del tronco bajo el punto de terreno muestreado
// (ver el comentario junto a su uso, dentro de actualizarArboles). 1.5 m
// cubre la pendiente local típica del terreno yucateco entre dos vértices de
// la malla; no se nota desde arriba porque el tramo de más queda bajo tierra.
const HUNDIMIENTO_TRONCO_M = 1.5;

// ── Aparición de árboles NUEVOS, no redibujo del bosque entero ─────────────
//
// Se probaron dos enfoques y los dos fallaron por exceso:
//   1) Fundido de opacidad sobre TODO el material en cada cambio de chunk o
//      de nivel de detalle (parpadeo): "se actualiza absolutamente todo el
//      mapa de golpe".
//   2) Disolución cruzada con dos escenas completas (una entrando, una
//      saliendo): mejor, pero seguía animando el bosque COMPLETO en cada
//      cambio, y con la histéresis de zoom era tan seguido que se sentía
//      igual de agresivo, además de doblar el trabajo de la GPU.
//
// El fallo de fondo en los dos: tratar cada remuestreo como "todo el
// contenido cambió" cuando en realidad la enorme mayoría de los puntos son
// LOS MISMOS árboles de la vez anterior (mismo chunk, sin cambio de nivel de
// detalle) — solo un puñado, los del borde recién revelado por el paneo o el
// zoom, son de verdad nuevos. Un motor de videojuego no reconstruye el mundo
// entero cuando entra un chunk: solo instancia lo nuevo.
//
// Aquí se hace lo mismo: cada punto se identifica por su POSICIÓN (mismo
// criterio que la variante/giro más abajo — la rejilla de muestreo es
// determinística, así que el mismo árbol físico cae siempre en la misma
// posición mientras no cambie el nivel de detalle). Un punto cuya posición
// NO estaba en la tanda anterior es "nuevo": crece desde escala 0 hasta su
// tamaño real en `DURACION_CRECER` ms. Uno que ya estaba se escribe en su
// tamaño final de una — nada que animar, nada que se note.
//
// Cuando SÍ cambia el nivel de detalle (chunkZoomPara, ver arbolesDatos.js)
// el muestreo entero es otro y prácticamente todos los puntos "nacen" a la
// vez — el mismo mecanismo cubre ese caso sin rama aparte, y con la
// histéresis de ese archivo (1.1 de zoom) ya no pasa a cada rato.
// 220 → 450: reportado que no se notaba — a 220ms, con decenas de árboles
// naciendo de golpe en un pan grande, la ventana era tan corta que se leía
// como un simple "aparecer", no como un crecimiento. 450ms sigue siendo
// rápido (no estorba mientras se navega) pero ya se alcanza a VER la copa
// abrirse.
const DURACION_CRECER = 450;
// Simétrico a DURACION_CRECER — pedido explícito ("animación de entrada Y
// salida"). Antes un árbol que salía de la vista (chunk que ya no entra en
// el presupuesto, zoom que cambia de nivel de detalle) se borraba de un
// tirón; ahora se encoge igual de suave que como creció.
const DURACION_MORIR = 450;

/** Clave estable de un punto por su posición geográfica — el mismo árbol
 * físico da la misma clave mientras la rejilla de muestreo no cambie.
 *
 * Lleva además la REPRESENTACIÓN (`L`ejos=sprite 2D, `M`edio=geometría 3D de
 * baja resolución, `C`erca=geometría 3D completa — ver `p.lejano`/`p.medio`
 * en utils/arbolesDatos.js) a propósito: cuando un árbol cruza un umbral de
 * distancia y cambia de representación, esto hace que cuente como "otro"
 * punto para `actualizarArboles` — la representación VIEJA cae sola en
 * `_muriendo` (se encoge) y la NUEVA en `_nacidos` (crece) sin ningún código
 * aparte para el reemplazo. Es la misma máquina de entrada/salida de
 * siempre, solo que aquí las mitades quedan encadenadas en el mismo
 * instante — pedido explícito: "que reemplace por uno real cuando nos
 * aproximamos y que tenga la animación" (mismo criterio se extendió al
 * escalón M↔C: un cambio de malla —80 caras↔320 caras— también merece la
 * transición suave, no un salto). */
const clavePunto = (p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}#${p.lejano ? 'L' : (p.medio ? 'M' : 'C')}`;

// ── Aplastado del área que se está marcando ─────────────────────────────────
// Cuánto se achata un árbol que cae dentro de la parcela en curso, y cuánto se
// ensancha al hacerlo. No desaparece: se APLASTA, como el césped de un
// videojuego cuando algo pasa por encima. Que quede una mancha baja y no un
// hueco es lo que mantiene la sensación de que el terreno sigue teniendo
// vegetación, solo que apartada.
//
// Dos correcciones sobre los primeros valores (0.16 de alto, 1.22 de ancho),
// las dos reportadas mirando el reparto en el mapa:
//
//   · 16% de la altura seguía siendo un arbusto, y el relleno de los mecates
//     va a ras de suelo: la copa aplastada le pasaba por delante y tapaba
//     justo lo que hay que ver. A 4% queda una mancha de vegetación
//     reconocible sin estorbar al color del cultivo.
//
//   · Ensanchar al aplastarse es lo natural en un césped pisado, pero aquí
//     el aplastado se decide por el CENTRO del árbol: uno cuyo centro cae
//     justo dentro del borde se aplasta entero, y con 1.22 su copa se
//     derramaba varios metros FUERA del perímetro. Se veía como manchas
//     aplastadas lejos de la parcela, sin ninguna razón visible. Sin
//     ensanchar, la mancha no ocupa más suelo del que ya ocupaba el árbol.
const APLASTADO_ALTO = 0.04;   // 4% de su altura: a ras del suelo
const APLASTADO_ANCHO = 1.0;   // NO se ensancha — ver arriba
const DURACION_APLASTAR = 340; // ms

/**
 * ¿Cae el punto dentro del anillo? Lanzamiento de rayo con regla par-impar.
 *
 * Escrito aquí y no importado porque `rejillaMecates.js` resuelve lo suyo con
 * un barrido de líneas y no expone una prueba de punto suelto. Son diez líneas
 * y evitan que este módulo, que corre dentro del bucle de render, dependa de
 * otro que carga geometría de mecates que aquí no hace falta.
 */
function dentroDelAnillo(lng, lat, anillo) {
    let dentro = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
        const [xi, yi] = anillo[i];
        const [xj, yj] = anillo[j];
        // `(yi > lat) !== (yj > lat)`: el lado cruza la horizontal del punto.
        if ((yi > lat) !== (yj > lat)
            && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
            dentro = !dentro;
        }
    }
    return dentro;
}

export class CapaArboles3D {
    constructor() {
        this.id = 'arboles-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._ultimosPuntos = [];
        // Claves de la última tanda ESCRITA (para detectar cuáles son
        // nuevas en la siguiente) y el reloj de nacimiento de las que aún
        // están creciendo — ver DURACION_CRECER arriba.
        this._clavesAnteriores = new Set();
        this._nacidos = new Map();
        // Últimos puntos VIVOS completos (no solo sus claves) — hace falta
        // el punto entero (suelo/radio/alto/densidad), no solo la clave,
        // para poder seguir dibujando un árbol que ya no está en la tanda
        // nueva mientras se encoge. `_muriendo`: clave → {t0, punto}.
        this._puntosAnteriores = [];
        this._muriendo = new Map();
        // Aplastado: el anillo activo, cuándo empezó la transición y hacia
        // dónde va. El caché evita repetir la prueba de punto en polígono en
        // cada cuadro: los árboles no se mueven, así que su respuesta solo
        // cambia cuando cambia el anillo.
        this._anilloAplastar = null;
        this._tAplastar = 0;
        this._aplastando = false;
        this._dentroCache = new Map();
        this._firmaAplastar = null;
        this._creciendoId = null;
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);

        // MapLibre re-crea SUS recursos al recuperar el contexto, pero una
        // capa custom es responsabilidad de quien la escribe (lo dice el
        // contrato de CustomLayerInterface). Sin esto, tras un
        // "WebGL context was lost" (pasó en pruebas reales) la capa se queda
        // apuntando a un contexto muerto: no truena, pero no vuelve a dibujar.
        const canvas = map.getCanvas();
        this._onLost = (e) => e.preventDefault();
        this._onRestored = () => {
            this._construir(this._gl);
            this.actualizarArboles(this._ultimosPuntos);
        };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
    }

    onRemove() {
        cancelAnimationFrame(this._creciendoId);
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this._mallas?.forEach((m) => m.geometry.dispose());
        this._mallasMedio?.forEach((m) => m.geometry.dispose());
        this._tronco?.geometry.dispose();
        this._sombra?.geometry.dispose();
        this._material?.dispose();
        this._sombraMat?.dispose();
        this._sprites?.geometry.dispose();
        this._spriteMat?.dispose();
        this._spriteTex?.dispose();
    }

    // Todo lo que depende del contexto WebGL, aparte para poder repetirlo
    // tal cual cuando el contexto se recupera (ver onAdd).
    _construir(gl) {
        this._clavesAnteriores = new Set();
        this._nacidos.clear();
        this._puntosAnteriores = [];
        this._muriendo.clear();

        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();

        // Luz direccional dominante desde el NO, igual criterio que el
        // hillshade del terreno ('hillshade-illumination-anchor': 'map', ver
        // MapView.jsx): si los árboles se iluminaran desde otro lado que el
        // suelo, el ojo lo nota enseguida. El relleno opuesto evita que la
        // cara en sombra se vaya a negro y se pierdan los lóbulos.
        // Ambiente BAJO a propósito. Estaba en 0.68, que es luz plana: ilumina
        // todas las caras por igual sin importar su orientación, así que las
        // copas salían de un verde uniforme y no se distinguían del suelo
        // (reportado). Con 0.32 y la clave más fuerte, cada lóbulo tiene cara
        // al sol y cara en sombra, que es de donde sale el volumen. El brillo
        // total apenas cambia: lo que cambia es el REPARTO.
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.32));
        const clave = new THREE.DirectionalLight(0xfff6e0, 1.55);
        clave.position.set(-0.55, -0.55, 0.63).normalize();
        this.scene.add(clave);
        const relleno = new THREE.DirectionalLight(0xcfe0ff, 0.35);
        relleno.position.set(0.5, 0.6, 0.35).normalize();
        this.scene.add(relleno);

        // SIN flatShading a propósito, aunque el look buscado sea facetado:
        // la geometría no tiene índices, así que computeVertexNormals() ya
        // le da a los 3 vértices de cada cara la MISMA normal (la de la
        // cara) — el resultado es idéntico al facetado, pero usando el
        // atributo de normales en vez de derivadas de pantalla.
        //
        // Importa porque `flatShading: true` calcula la normal con dFdx/dFdy
        // en el fragment shader, y una cara vista casi de canto tiene
        // derivadas ~0: la normal sale degenerada y el triángulo se pinta
        // NEGRO (bug real, se vio como parches negros sobre las copas).
        //
        // Opaco, SIN fundido de opacidad: la aparición de un árbol nuevo se
        // anima por ESCALA (ver DURACION_CRECER arriba), no por transparencia
        // del material — no hace falta `transparent`/animar `opacity` aquí.
        const material = new THREE.MeshLambertMaterial({ vertexColors: true });
        this._material = material;

        this._mallas = [];
        // Segundo juego de mallas, MISMAS 5 variantes/semillas (mismo giro y
        // tono por posición, ver `semilla`/`v` en _reconstruirInstancias),
        // pero con `subdivision=0`: 80 caras por copa en vez de 320 — ver
        // geometriaCopa() (arbolesCopa.js), que ya traía este parámetro
        // diseñado y sin usar. Para los árboles de la franja `medio` (ver
        // FRACCION_MEDIO, arbolesDatos.js): ni al frente (ahí sigue
        // dibujándose el detalle completo, `_mallas`) ni tan lejos como para
        // pasar a sprite — geometría 3D real, más barata. La silueta
        // sostiene con menos caras porque sale de los LÓBULOS, no de la
        // rugosidad (ver el comentario grande de geometriaCopa).
        this._mallasMedio = [];
        for (let v = 0; v < VARIANTES; v++) {
            const malla = new THREE.InstancedMesh(geometriaCopa(v * 7.3 + 1), material, MAX_POR_VARIANTE);
            malla.count = 0;
            malla.frustumCulled = false; // ver comentario de cabecera
            this._mallas.push(malla);
            this.scene.add(malla);

            const mallaMedio = new THREE.InstancedMesh(geometriaCopa(v * 7.3 + 1, 0), material, MAX_POR_VARIANTE);
            mallaMedio.count = 0;
            mallaMedio.frustumCulled = false;
            this._mallasMedio.push(mallaMedio);
            this.scene.add(mallaMedio);
        }
        this._tronco = new THREE.InstancedMesh(geometriaTronco(), material, VARIANTES * MAX_POR_VARIANTE);
        this._tronco.count = 0;
        this._tronco.frustumCulled = false;
        this.scene.add(this._tronco);

        // Sombras en el suelo. Material propio y BASIC (sin iluminar): una
        // sombra no recibe luz, y con Lambert se aclaraba por el lado del sol,
        // que es justo lo contrario de lo que hace una sombra.
        //
        // `depthWrite: false` + `renderOrder: -1`: se dibuja antes que copas y
        // troncos y no escribe profundidad, así nunca recorta al árbol que
        // tiene encima ni a la sombra vecina con la que se solapa.
        //
        // Esta sí es `transparent` con opacidad fija 0.3 — no anima, es
        // simplemente cómo se ve una sombra suave siempre.
        this._sombraMat = new THREE.MeshBasicMaterial({
            color: 0x1a2413,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
        });
        this._sombra = new THREE.InstancedMesh(geometriaSombra(), this._sombraMat, VARIANTES * MAX_POR_VARIANTE);
        this._sombra.count = 0;
        this._sombra.frustumCulled = false;
        this._sombra.renderOrder = -1;
        this.scene.add(this._sombra);

        // Árboles lejanos como sprite 2D — ver el comentario grande de
        // cabecera (billboard cilíndrico, gira con `render()` cada cuadro).
        // Un solo plano compartido por TODAS las instancias (igual criterio
        // que geometriaCopa/geometriaSombra: una malla, muchas matrices).
        // `depthWrite: false` para que dos sprites solapados (típico de
        // lejos, donde caen más juntos en pantalla) no se recorten entre sí
        // por su transparencia — mismo motivo que ya usa `_sombraMat`.
        this._spriteTex = crearTexturaSprite();
        this._spriteMat = new THREE.MeshBasicMaterial({
            map: this._spriteTex,
            transparent: true,
            vertexColors: true,
            depthWrite: false,
            side: THREE.DoubleSide, // por si el bearing lo deja de canto un instante entre cuadros
        });
        this._sprites = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this._spriteMat, TOPE_ARBOLES);
        this._sprites.count = 0;
        this._sprites.frustumCulled = false;
        this.scene.add(this._sprites);
        // Datos por instancia para reconstruir la matriz de cada sprite EN
        // CADA CUADRO (no aquí) — ver render(): solo la rotación cambia
        // cuadro a cuadro (bearing), así que separar "qué hay y qué tamaño
        // tiene" (esto, decidido una vez por remuestreo/animación) de "hacia
        // dónde mira" (cada cuadro) evita rehacer todo el bosque lejano 60
        // veces por segundo por solo un giro de cámara.
        this._spriteDatos = [];

        // Matrices reusadas para no reservar memoria nueva 60 veces por
        // segundo solo por el billboard de los sprites — ver render().
        this._mSprite = new THREE.Matrix4();
        this._mSpriteRot = new THREE.Matrix4();
        this._mSpriteScale = new THREE.Matrix4();

        this.renderer = new THREE.WebGLRenderer({ canvas: this.map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
    }

    /**
     * puntos: [{ lng, lat, suelo, radio, alto }]
     *   suelo = metros s.n.m. del terreno YA exagerado (debe coincidir con lo
     *           que MapLibre dibuja, o el árbol flota o se entierra —
     *           ver utils/arbolesDatos.js).
     *   radio = radio de la copa en metros; alto = altura total del árbol.
     */
    /**
     * Aplasta los árboles que caen dentro de `anillo`; con `null`, los levanta.
     *
     * Es la respuesta al problema de que la vegetación tapa lo que se está
     * marcando: los árboles ESTORBAN al dimensionar y el relleno de los
     * mecates no se ve por debajo. Apagarlos del todo sería lo fácil, pero
     * deja un agujero pelado justo donde hay que entender el terreno; y bajar
     * su opacidad no ayuda, porque el problema es que se interponen en el
     * espacio, no que sean opacos.
     *
     * Se APLASTAN, que es lo que pasa de verdad cuando algo se posa sobre
     * vegetación. Cuesta prácticamente nada: la capa ya anima la escala de
     * cada instancia (los árboles nacen creciendo y mueren encogiéndose), así
     * que esto solo añade un factor más a esa misma multiplicación. Sin
     * shaders y sin una pasada de render extra.
     */
    aplastarDentroDe(anillo) {
        const nuevo = Array.isArray(anillo) && anillo.length >= 3 ? anillo : null;
        // Se compara por CONTENIDO, no por referencia. Quien llama a esto le
        // pasa el array de vértices tal cual, y React entrega uno nuevo en cada
        // render aunque los vértices sean los mismos: comparando referencias,
        // cada render reiniciaba la transición desde cero. El resultado era el
        // reportado — los árboles se redibujaban sin parar y nunca llegaban a
        // aplastarse, porque el reloj volvía al principio antes de avanzar.
        const firma = nuevo ? nuevo.map((v) => `${v[0]},${v[1]}`).join(';') : null;
        if (firma === this._firmaAplastar) return;
        this._firmaAplastar = firma;
        if (nuevo) this._anilloAplastar = nuevo;
        this._aplastando = !!nuevo;
        this._tAplastar = performance.now();
        this._dentroCache.clear();
        this._animarCrecimiento();
    }

    actualizarArboles(puntos) {
        this._ultimosPuntos = puntos;
        if (!this._mallas) return;

        if (!puntos.length) {
            // Sin nada que mostrar: se limpia directo, sin encogimiento —
            // salir del rango de zoom o apagar el dosel ya es de por sí un
            // cambio de contexto evidente (toda la capa desaparece de
            // golpe), a diferencia del caso normal de abajo (un puñado de
            // árboles sale por el borde mientras el resto se queda quieto),
            // que sí es donde vale la pena que se note el encogimiento.
            cancelAnimationFrame(this._creciendoId);
            this._mallas.forEach((malla) => { malla.count = 0; });
            this._mallasMedio.forEach((malla) => { malla.count = 0; });
            this._tronco.count = 0;
            this._sombra.count = 0;
            // `_sprites` faltaba aquí (encontrado al tocar este bloque, no
            // introducido por lo de arriba): sin esto, apagar el dosel o
            // salir del rango de zoom dejaba los últimos sprites lejanos
            // dibujados — `_spriteDatos` tampoco se vacía en esta rama
            // porque `_reconstruirInstancias` (quien lo hace) nunca corre
            // cuando `puntos` viene vacío.
            this._sprites.count = 0;
            this._spriteDatos.length = 0;
            this._clavesAnteriores = new Set();
            this._nacidos.clear();
            this._puntosAnteriores = [];
            this._muriendo.clear();
            this.map?.triggerRepaint();
            return;
        }

        const clavesNuevas = new Set(puntos.map(clavePunto));

        // Cualquier clave que no estuviera ya en la tanda anterior NI ya
        // creciendo (una ráfaga de remuestreos puede tocar el mismo punto
        // nuevo varias veces mientras aún está en su ventana de aparición)
        // es un árbol de verdad nuevo: arranca su reloj de crecimiento.
        let hayNuevos = false;
        for (const p of puntos) {
            const clave = clavePunto(p);
            if (!this._clavesAnteriores.has(clave) && !this._nacidos.has(clave)) {
                this._nacidos.set(clave, performance.now());
                hayNuevos = true;
            }
            // Reapareció (un pan de ida y vuelta rápido) antes de terminar
            // de encogerse del todo: sigue vivo, se cancela su salida.
            this._muriendo.delete(clave);
        }

        // Simétrico al bucle de arriba: cualquier clave que SÍ estaba en la
        // tanda anterior pero ya no está en la nueva, y que no estuviera ya
        // encogiéndose, empieza su reloj de desaparición. Se guarda el
        // PUNTO completo (no solo la clave) porque `_reconstruirInstancias`
        // necesita su `suelo`/`radio`/`alto`/`densidad` para poder seguir
        // dibujándolo mientras se encoge — ya no viene en la tanda nueva de
        // `puntosArbolesEnVista`.
        let haySaliendo = false;
        for (const p of this._puntosAnteriores) {
            const clave = clavePunto(p);
            if (!clavesNuevas.has(clave) && !this._muriendo.has(clave)) {
                this._muriendo.set(clave, { t0: performance.now(), punto: p });
                haySaliendo = true;
            }
        }

        this._clavesAnteriores = clavesNuevas;
        this._puntosAnteriores = puntos;

        this._reconstruirInstancias(puntos);
        if (hayNuevos || haySaliendo || this._nacidos.size > 0 || this._muriendo.size > 0) this._animarCrecimiento();
    }

    /** Cuántos árboles hay colocados AHORA. Lo lee el pulso de diagnóstico
     *  (utils/perfLog.js): junto a los fotogramas dice si la caída de
     *  rendimiento viene de la vegetación o de otra cosa. */
    cuantosArboles() {
        return this._puntosAnteriores?.length ?? 0;
    }

    /** Mientras haya árboles con su reloj de crecimiento, de desaparición o de
     * APLASTADO corriendo, reconstruye en cada cuadro (los que ya terminaron
     * se escriben en su estado final siempre, así que no se nota que se
     * repitan) hasta que no quede ninguno en transición.
     *
     * El aplastado se apunta a este mismo bucle en vez de abrir el suyo: dos
     * `requestAnimationFrame` reconstruyendo las mismas instancias harían el
     * doble de trabajo para pintar exactamente lo mismo. */
    _animarCrecimiento() {
        cancelAnimationFrame(this._creciendoId);
        const paso = () => {
            this._reconstruirInstancias(this._ultimosPuntos);
            this.map?.triggerRepaint();
            const aplastando = this._anilloAplastar
                && performance.now() - this._tAplastar < DURACION_APLASTAR;
            if (this._nacidos.size > 0 || this._muriendo.size > 0 || aplastando) {
                this._creciendoId = requestAnimationFrame(paso);
            }
        };
        this._creciendoId = requestAnimationFrame(paso);
    }

    /** Vuelca `puntosVivos` (más los que aún se están encogiendo tras salir
     * de la vista, ver `_muriendo`) en las mallas de instancias. */
    _reconstruirInstancias(puntosVivos) {
        // Instrumentación de rendimiento, apagada salvo que se pida
        // (`localStorage.simdes_perf = '1'`). Ver utils/perfLog.js.
        const tPerf0 = performance.now();

        // Los que se están yendo se SIGUEN dibujando (encogiéndose) hasta
        // que termine su reloj — por eso entran aquí igual que los vivos,
        // no aparte. `puntosVivos` no cambia ni se reordena en ningún otro
        // lado, así que concatenar es seguro (no hay duplicados: un punto
        // que reaparece se quita de `_muriendo` en `actualizarArboles`).
        const puntos = this._muriendo.size === 0
            ? puntosVivos
            : [...puntosVivos, ...[...this._muriendo.values()].map((m) => m.punto)];

        // ORIGEN LOCAL. Las matrices de instancia de Three.js viven en un
        // Float32Array, y ahí NO caben coordenadas Mercator absolutas: cerca
        // de x≈0.25 el paso mínimo de un float32 es ~1.5e-8, mientras que una
        // copa entera mide ~1.3e-7 en esas unidades. O sea que el árbol
        // completo quedaba descrito con ~9 valores distintos y se veía
        // despedazado, peor cuanto más cerca estuviera la cámara (bug
        // reportado con capturas).
        //
        // Solución: las instancias se guardan en METROS relativos a este
        // origen (números del orden de cientos, exactos en float32) y la
        // conversión a Mercator se hace UNA vez, en la matriz de cámara, en
        // doble precisión (ver render()).
        // SIN puntos no hay origen que calcular: `0 / 0` es NaN, y un NaN
        // aquí llega hasta `MercatorCoordinate.fromLngLat` como
        // "Invalid LngLat object: (NaN, NaN)" y revienta el cuadro. Pasa de
        // verdad —al recuperarse de un contexto WebGL perdido la capa se
        // reconstruye con la lista todavía vacía— y era uno de los errores
        // que salían al conceder la ubicación.
        if (!puntos.length) return;
        let sumaLng = 0, sumaLat = 0;
        for (const p of puntos) { sumaLng += p.lng; sumaLat += p.lat; }
        const lngO = sumaLng / puntos.length, latO = sumaLat / puntos.length;
        // Y un punto con coordenada inválida envenena la media entera.
        if (!Number.isFinite(lngO) || !Number.isFinite(latO)) return;
        const origen = MercatorCoordinate.fromLngLat({ lng: lngO, lat: latO }, 0);
        const escala = origen.meterInMercatorCoordinateUnits();
        this._origen = origen;
        this._escala = escala;

        const cuenta = new Array(VARIANTES).fill(0);
        const cuentaMedio = new Array(VARIANTES).fill(0);
        let nTronco = 0;
        let nSombra = 0;
        // Sombras a agrupar: una entrada por celda, sólo con árboles de masa.
        // Ver `CELDA_SOMBRA_M`. Se acumula durante el bucle y se emite al
        // final, cuando ya se sabe qué árboles se dibujaron de verdad: así
        // nunca queda una sombra de un árbol que acabó descartado.
        const masa = new Map();
        const m = new THREE.Matrix4();
        const tmp = new THREE.Matrix4();
        const color = new THREE.Color();
        const ahora = performance.now();

        // Compensación de densidad al alejarse: de lejos hay menos árboles
        // por chunk (ZOOM_MINIMO_ARBOLES, el cupo baja con la distancia, ver
        // arbolesDatos.js) y la copa se veía pobre/rala — reportado: "la
        // densidad lejos es demasiado pobre". Se agranda la copa un poco al
        // alejarse (hasta 60% en el zoom mínimo) y vuelve al tamaño normal a
        // partir de zoom 17, que es donde ya hay suficientes árboles por sí
        // solos.
        const zoomMapa = this.map?.getZoom() ?? 17;
        const factorZoom = 1 + (17 - Math.min(17, Math.max(14, zoomMapa))) * 0.2;

        // Datos del cuadro anterior descartados — se reconstruyen del todo
        // cada vez que esta función corre (que NO es cada cuadro, ver el
        // comentario de _spriteDatos en _construir).
        this._spriteDatos.length = 0;

        for (let i = 0; i < puntos.length; i++) {
            const punto = puntos[i];
            const { lng, lat, suelo, radio: radioBase, alto, densidad = 0 } = punto;
            const radio = radioBase * factorZoom;

            // Crecimiento/encogimiento — COMÚN a las dos representaciones
            // (sprite lejano y geometría 3D real): 1 si el punto ya estaba
            // (nada que animar), la fracción de su ventana de aparición si
            // es reciente, o ENCOGIÉNDOSE (1→0) si ya salió de la vista y
            // solo sigue dibujándose mientras termina su salida — ver
            // DURACION_CRECER/DURACION_MORIR y el comentario de cabecera.
            // Un punto nunca está en `_nacidos` Y `_muriendo` a la vez
            // (actualizarArboles borra de `_muriendo` a quien reaparece
            // antes de terminar). La CLAVE ya lleva si es sprite o 3D real
            // (ver clavePunto), así que un cambio de representación pasa
            // por aquí exactamente como una salida+entrada cualquiera.
            const clave = clavePunto(punto);
            const tNacimiento = this._nacidos.get(clave);
            const muerte = this._muriendo.get(clave);
            let crecimientoSuave;
            if (tNacimiento != null) {
                const crecimiento = Math.min(1, (ahora - tNacimiento) / DURACION_CRECER);
                if (crecimiento >= 1) this._nacidos.delete(clave);
                // Ease-out cúbico: arranca rápido y se asienta suave, en vez
                // de crecer a velocidad constante y frenar en seco al
                // llegar a 1.
                crecimientoSuave = 1 - (1 - crecimiento) ** 3;
            } else if (muerte != null) {
                const fraccion = Math.min(1, (ahora - muerte.t0) / DURACION_MORIR);
                if (fraccion >= 1) { this._muriendo.delete(clave); continue; } // ya terminó de encogerse — ni se dibuja
                // Ease-in cúbico (empieza en 1, acelera hacia 0): lo
                // contrario del crecimiento, para que la salida se sienta
                // como "colapsa" y no como un desinflado a ritmo constante.
                crecimientoSuave = (1 - fraccion) ** 3;
            } else {
                crecimientoSuave = 1;
            }

            // ── Aplastado ───────────────────────────────────────────────
            // Dos factores separados y no uno: achatar es bajar la altura Y
            // abrirse de ancho. Con un solo factor el árbol se encogería
            // entero, que se lee como "desaparece", no como "algo se posó
            // encima".
            let aplAlto = 1;
            let aplAncho = 1;
            if (this._anilloAplastar) {
                let dentro = this._dentroCache.get(clave);
                if (dentro === undefined) {
                    dentro = dentroDelAnillo(lng, lat, this._anilloAplastar);
                    this._dentroCache.set(clave, dentro);
                }
                if (dentro) {
                    const f = Math.min(1, (ahora - this._tAplastar) / DURACION_APLASTAR);
                    // Ease-out: cede rápido al principio y se asienta, como
                    // algo que se dobla bajo un peso.
                    const s = 1 - (1 - f) ** 3;
                    const desdeA = this._aplastando ? 1 : APLASTADO_ALTO;
                    const hastaA = this._aplastando ? APLASTADO_ALTO : 1;
                    const desdeW = this._aplastando ? 1 : APLASTADO_ANCHO;
                    const hastaW = this._aplastando ? APLASTADO_ANCHO : 1;
                    aplAlto = desdeA + (hastaA - desdeA) * s;
                    aplAncho = desdeW + (hastaW - desdeW) * s;
                    // Terminada la vuelta a la normalidad, se suelta el anillo
                    // para dejar de comprobar nada en los cuadros siguientes.
                    if (f >= 1 && !this._aplastando) this._anilloAplastar = null;
                }
            }

            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            // Metros respecto al origen. La Y de Mercator crece hacia el SUR,
            // y el giro de ejes de render() ya lo tiene en cuenta.
            const ex = (mc.x - origen.x) / escala;
            const ez = (mc.y - origen.y) / escala;

            // ── Árbol LEJANO: sprite 2D, no geometría real ──────────────
            // Solo guarda los DATOS aquí (posición, tamaño, color) — la
            // matriz de cada instancia (que necesita la rotación de
            // billboard, dependiente del bearing de la cámara) se arma en
            // render(), cuadro a cuadro. Mismo tinte por posición que un
            // árbol cercano (ver el bloque de color más abajo), para que no
            // haya un salto de tono al cruzar el umbral 3D↔sprite.
            if (punto.lejano) {
                if (this._spriteDatos.length >= TOPE_ARBOLES) continue; // mismo techo que la reserva de GPU
                const t = azarPos(lng + 7.1, lat - 3.3);
                const alturaSprite = alto * 0.75;
                this._spriteDatos.push({
                    ex, ez,
                    centroY: suelo + (alturaSprite * crecimientoSuave) / 2,
                    ancho: radio * 2 * crecimientoSuave,
                    alto: alturaSprite * crecimientoSuave,
                    r: 0.86 + t * 0.26, g: 0.90 + t * 0.20, b: 0.80 + t * 0.22,
                });
                continue;
            }

            // Variante y giro derivados de la POSICIÓN, no del índice en el
            // array: con el índice, al volver a muestrear (un zoom, un
            // desplazamiento) el mismo árbol físico caía en otra posición de
            // la lista y cambiaba de forma y de orientación a la vista —
            // "aparecen de una forma, hago zoom y vuelven con otra"
            // (reportado). Por posición, cada árbol conserva su identidad.
            const semilla = azarPos(lng, lat);
            const v = Math.min(VARIANTES - 1, Math.floor(semilla * VARIANTES));
            // Franja `medio` (ver FRACCION_MEDIO, arbolesDatos.js): mismas
            // variantes/semillas, pero la malla de baja resolución
            // (`_mallasMedio`, 80 caras) y su propio contador — un árbol
            // nunca ocupa cupo en las dos mallas a la vez.
            const mallasCopa = punto.medio ? this._mallasMedio : this._mallas;
            const cuentaCopa = punto.medio ? cuentaMedio : cuenta;
            if (cuentaCopa[v] >= MAX_POR_VARIANTE) continue;

            const giro = azarPos(lat, lng) * Math.PI * 2;
            // Centro de copa al 62% de la altura.
            //
            // Con la copa achatada de arbolesCopa.js la cima cae en torno a
            // `alto` y la base sobre el 38%: el tronco asoma en el tercio
            // inferior y no queda ni el palo largo con bolita (centro muy
            // alto) ni el matojo enterrado (centro muy bajo).
            //
            // Se probó 0.55 al estrenar la copa de lóbulos y salió mal por el
            // otro lado: junto con el radio sin acotar de arbolesDatos.js, las
            // copas quedaban medio hundidas en el terreno. La proporción la
            // sostienen LAS DOS COSAS —este 0.62 y el techo de radio de allá—,
            // así que no se toca una sin recalcular la otra.
            let alturaCopa = alto * 0.62;

            // Masa de selva: sin tronco, la copa se POSA en el suelo.
            //
            // El umbral de densidad quita el tronco (más abajo) para que un
            // grupo cerrado lea como masa y no como árboles sueltos muy
            // juntos. Pero dejar la copa a la altura normal SIN nada debajo la
            // deja flotando: la densidad se mide en una rejilla 8x8 del chunk,
            // y una celda puede pasar el umbral con tres o cuatro copas que
            // todavía se ven separadas — entonces se ven tres bultos en el
            // aire (el fallo reportado). Si no hay tronco, la copa baja hasta
            // apoyarse en el terreno.
            if (densidad > UMBRAL_MASA) {
                // BASE_COPA es negativo (arbolesCopa.js) y va en unidades
                // locales: se escala igual que la copa para pasarlo a metros.
                alturaCopa = -BASE_COPA * radio * 1.05 * (1 + densidad * 0.18);
            }

            // ── Masa de selva ────────────────────────────────────────────
            // En selva cerrada las copas se TOCAN y forman una masa continua
            // (foto aérea de referencia); solo en el borde se distinguen
            // árboles sueltos. Se consigue ensanchando la copa con la densidad
            // local (arbolesDatos.js): a densidad 1 el radio sube un 55%, lo
            // suficiente para que copas separadas ~7 m (SEPARACION_METROS) se
            // solapen y su silueta se funda.
            //
            // Se ensancha la copa en vez de añadir más árboles a propósito:
            // más instancias cuestan geometría y el resultado se sigue viendo
            // como puntos separados hasta que se tocan. Ensanchar es gratis
            // (es la misma malla escalada) y es lo que de verdad cierra el
            // dosel.
            const anchoDensidad = anchoDensidadPrevio(densidad);
            // Vertical bastante menos: si creciera igual, la selva quedaría
            // como una hilera de globos gigantes en vez de un techo.
            const altoDensidad = 1 + densidad * 0.18;

            // Sombra en el suelo, desplazada hacia donde cae (opuesto a la
            // luz clave, que viene del noroeste). Se levanta 0.35 m sobre el
            // terreno: pegada a 0 el z-fighting con la malla del relieve la
            // hacía parpadear en las pendientes. Crece en sincronía con la
            // copa (mismo factor) para que nunca se vea una sombra sin árbol.
            const rSombra = radio * anchoDensidadPrevio(densidad) * 0.95 * crecimientoSuave * aplAncho;
            if (densidad > UMBRAL_MASA) {
                // Masa de selva: se apunta en su celda y se emitirá UN disco
                // por celda al terminar el bucle. Ver `CELDA_SOMBRA_M`.
                const cx = Math.floor(ex / CELDA_SOMBRA_M);
                const cz = Math.floor(ez / CELDA_SOMBRA_M);
                const clave = `${cx}:${cz}`;
                const celda = masa.get(clave);
                if (celda) celda.push(ex, ez, rSombra, suelo);
                else masa.set(clave, [ex, ez, rSombra, suelo]);
            } else {
                m.makeTranslation(ex + rSombra * 0.22, suelo + 0.35, ez + rSombra * 0.22)
                    .multiply(tmp.makeScale(rSombra, 1, rSombra));
                this._sombra.setMatrixAt(nSombra, m);
                nSombra++;
            }

            // La escala de la copa lleva el factor de crecimiento: un árbol
            // nuevo brota desde el punto de anclaje (la escala se aplica EN
            // LOCAL, después de la traslación) en vez de aparecer de golpe a
            // tamaño completo.
            m.makeTranslation(ex, suelo + alturaCopa * aplAlto, ez)
                .multiply(tmp.makeRotationY(giro))
                .multiply(tmp.makeScale(
                    radio * anchoDensidad * crecimientoSuave * aplAncho,
                    radio * 1.05 * altoDensidad * crecimientoSuave * aplAlto,
                    radio * anchoDensidad * crecimientoSuave * aplAncho,
                ));
            mallasCopa[v].setMatrixAt(cuentaCopa[v], m);

            // Variación de tono por árbol. instanceColor MULTIPLICA al color
            // de vértice en el shader, así que ronda 1.0: por debajo oscurece
            // y por encima aclara, manteniendo la profundidad horneada.
            const t = azarPos(lng + 7.1, lat - 3.3);
            // Además del azar por individuo, la densidad OSCURECE: en selva
            // cerrada las copas se dan sombra unas a otras y el dosel se ve
            // más oscuro que un árbol aislado al sol. Sin esto, una masa
            // continua de copas claras se leía como un campo de brócoli
            // gigante en vez de como selva.
            const sombraDosel = 1 - densidad * 0.22;
            color.setRGB(
                (0.86 + t * 0.26) * sombraDosel,
                (0.90 + t * 0.20) * sombraDosel,
                (0.80 + t * 0.22) * sombraDosel,
            );
            mallasCopa[v].setColorAt(cuentaCopa[v], color);
            cuentaCopa[v]++;

            // En selva cerrada el tronco NO se dibuja: queda tapado por el
            // dosel de todas formas, así que dibujarlo es geometría tirada, y
            // en los pocos huecos que asoma delata que "son árboles sueltos
            // muy juntos" en vez de una masa. El umbral 0.6 deja tronco en
            // acahual y milpa, que es donde sí se ven individuos.
            if (densidad > UMBRAL_MASA) continue;

            // El tronco llega hasta el centro de la copa: el tramo de arriba
            // queda oculto dentro de ella, y así nunca se ve un hueco entre
            // tronco y follaje al mirar desde abajo.
            // 1.15× el centro de copa, no exactamente el centro: la copa nueva
            // (arbolesCopa.js) tiene su base más alta que la anterior, y con el
            // tronco terminando justo en el centro quedaba una rendija de cielo
            // entre tronco y follaje al mirar desde abajo — el árbol parecía
            // levitar. El tramo de más queda oculto dentro de la copa.
            const alturaTronco = Math.max(0.5, alturaCopa * 1.15);

            // ── Empotrado en el terreno, no apoyado sobre él ────────────────
            // `suelo` es la elevación MUESTREADA en un solo punto (el centro
            // del árbol), pero la malla de terreno que MapLibre dibuja de
            // verdad es un triangulado más grueso que ese muestreo: entre dos
            // vértices de la malla la superficie real puede caer por debajo
            // del punto consultado, sobre todo en pendiente. El tronco es un
            // cilindro de base PLANA apoyado justo en `suelo`, así que ese
            // desajuste deja un hueco de cielo bajo la base — el árbol
            // "flota" (reportado con foto).
            //
            // La solución de videojuego: el tronco no se APOYA en el punto de
            // muestreo, lo ATRAVIESA. Se hunde HUNDIMIENTO_TRONCO_M por
            // debajo de `suelo` — de sobra para cualquier pendiente local — y
            // la parte de más queda bajo la malla, invisible. El extremo de
            // ARRIBA no se toca (sigue en `suelo + alturaTronco`, para no
            // desajustar dónde empieza la copa); solo se estira hacia abajo.
            // El tronco se acorta CON la copa. Faltaba, y era lo que se veía
            // mal: la copa bajaba al 16% y el tronco seguía a su altura
            // completa, así que asomaba por encima de una copa aplastada y el
            // conjunto parecía un árbol hundido en el suelo. Reportado como
            // "se ponen bajo tierra".
            //
            // El hundimiento NO se escala: es el trozo que queda por debajo de
            // la malla del terreno para que la base no deje ver cielo en
            // pendiente. Encogerlo con el resto reabriría ese hueco justo
            // cuando el árbol está más bajo y más se nota.
            const alturaTroncoApl = alturaTronco * aplAlto;
            const alturaTroncoTotal = alturaTroncoApl + HUNDIMIENTO_TRONCO_M;
            const centroTronco = suelo + (alturaTroncoApl - HUNDIMIENTO_TRONCO_M) / 2;
            m.makeTranslation(ex, centroTronco, ez)
                .multiply(tmp.makeScale(
                    radio * 0.9 * crecimientoSuave * aplAncho,
                    alturaTroncoTotal,
                    radio * 0.9 * crecimientoSuave * aplAncho,
                ));
            this._tronco.setMatrixAt(nTronco, m);
            this._tronco.setColorAt(nTronco, color.setRGB(1, 1, 1));
            nTronco++;
        }

        // ── Un disco por celda de masa ──────────────────────────────────
        //
        // El radio es el del círculo que ENVUELVE a los árboles de la celda
        // (distancia del centro al más lejano, más su propio radio), no el de
        // la celda: un disco del tamaño de la celda pintaría sombra fuera de
        // donde hay copas, sobre todo en el borde de la mancha.
        //
        // El suelo, el del árbol más BAJO del grupo. La sombra se dibuja sin
        // escribir profundidad, así que lo que decide si se ve es quedar por
        // encima de la malla del terreno; tomando el más alto, en pendiente la
        // sombra flotaría sobre la ladera de abajo.
        for (const datos of masa.values()) {
            let sx = 0;
            let sz = 0;
            let sueloMin = Infinity;
            const n = datos.length / 4;
            for (let i = 0; i < datos.length; i += 4) {
                sx += datos[i];
                sz += datos[i + 1];
                sueloMin = Math.min(sueloMin, datos[i + 3]);
            }
            const cx = sx / n;
            const cz = sz / n;
            let r = 0;
            for (let i = 0; i < datos.length; i += 4) {
                const dx = datos[i] - cx;
                const dz = datos[i + 1] - cz;
                r = Math.max(r, Math.hypot(dx, dz) + datos[i + 2]);
            }
            if (r <= 0) continue;
            m.makeTranslation(cx + r * 0.22, sueloMin + 0.35, cz + r * 0.22)
                .multiply(tmp.makeScale(r, 1, r));
            this._sombra.setMatrixAt(nSombra, m);
            nSombra++;
        }

        for (let v = 0; v < VARIANTES; v++) {
            this._mallas[v].count = cuenta[v];
            this._mallas[v].instanceMatrix.needsUpdate = true;
            if (this._mallas[v].instanceColor) this._mallas[v].instanceColor.needsUpdate = true;

            this._mallasMedio[v].count = cuentaMedio[v];
            this._mallasMedio[v].instanceMatrix.needsUpdate = true;
            if (this._mallasMedio[v].instanceColor) this._mallasMedio[v].instanceColor.needsUpdate = true;
        }
        this._sombra.count = nSombra;
        this._sombra.instanceMatrix.needsUpdate = true;

        this._tronco.count = nTronco;
        this._tronco.instanceMatrix.needsUpdate = true;
        if (this._tronco.instanceColor) this._tronco.instanceColor.needsUpdate = true;

        // Sprites lejanos: solo el COLOR se escribe aquí (no cambia con el
        // bearing) — la matriz de posición/rotación/escala se arma en
        // render(), cuadro a cuadro. `count` sí se fija aquí: no vuelve a
        // cambiar hasta el próximo remuestreo/animación.
        //
        // `setColorAt` crea `instanceColor` la primera vez que se llama (no
        // existe de entrada) — por eso va SIN guardia, a diferencia del
        // `needsUpdate` de después, que si no se llamó ni una vez seguiría
        // siendo `null`.
        this._sprites.count = this._spriteDatos.length;
        for (let i = 0; i < this._spriteDatos.length; i++) {
            const s = this._spriteDatos[i];
            this._sprites.setColorAt(i, color.setRGB(s.r, s.g, s.b));
        }
        if (this._sprites.instanceColor) this._sprites.instanceColor.needsUpdate = true;

        // Traza (perfLog).
        perf(
            `[perf][actualizarArboles] puntos=${puntos.length} instancias=${cuenta.reduce((a, b) => a + b, 0)}` +
            ` medio=${cuentaMedio.reduce((a, b) => a + b, 0)} tronco=${nTronco}` +
            // `sombra` desglosado: cuántos discos se dibujan de verdad y
            // cuántos de ellos son grupos de masa. Si `agrupadas` es alto y
            // `sombra` no baja, la agrupación no está entrando (ver
            // UMBRAL_MASA y CELDA_SOMBRA_M).
            ` sombra=${nSombra} (agrupadas ${masa.size}) sprites=${this._spriteDatos.length}` +
            ` creciendo=${this._nacidos.size} muriendo=${this._muriendo.size}` +
            ` total=${(performance.now() - tPerf0).toFixed(1)}ms`,
        );

        this.map?.triggerRepaint();
    }

    render(gl, options) {
        // Traza (perfLog): log 1 de cada 30 cuadros — a cada frame inundaría la
        // consola y el propio console.log alteraría la medición.
        this._perfFrame = (this._perfFrame ?? 0) + 1;
        const medirEsteFrame = this._perfFrame % 30 === 0;
        const tFrame0 = medirEsteFrame ? performance.now() : 0;

        if (!this.renderer || !this._origen) return;

        // Billboard de los sprites lejanos — CADA CUADRO, no en cada
        // remuestreo, para que giren en tiempo real mientras se arrastra la
        // cámara (pedido explícito: "que siga a la cámara tipo videojuego").
        // Ver el comentario grande de cabecera del archivo para la fórmula
        // (giro = -bearing) y su verificación.
        if (this._spriteDatos.length) {
            this._mSpriteRot.makeRotationY(-THREE.MathUtils.degToRad(this.map.getBearing()));
            for (let i = 0; i < this._spriteDatos.length; i++) {
                const s = this._spriteDatos[i];
                this._mSprite
                    .makeTranslation(s.ex, s.centroY, s.ez)
                    .multiply(this._mSpriteRot)
                    .multiply(this._mSpriteScale.makeScale(s.ancho, s.alto, 1));
                this._sprites.setMatrixAt(i, this._mSprite);
            }
            this._sprites.instanceMatrix.needsUpdate = true;
        }

        // La conversión de METROS LOCALES a Mercator se hace AQUÍ, una sola
        // vez por cuadro y en doble precisión, en vez de repetirla dentro de
        // cada matriz de instancia (que es float32 y no tiene rango para
        // ello — ver el comentario de _reconstruirInstancias):
        //
        //   mapa · T(origen) · S(escala, -escala, escala) · Rx(90°)
        //
        // · Rx(90°) pasa del sistema Y-arriba de Three.js al Z-arriba de
        //   Mercator: (este, arriba, sur) → (este, norte, arriba).
        // · La Y se escala NEGADA porque la Y de Mercator crece hacia el sur.
        const esc = this._escala;
        this.camera.projectionMatrix = new THREE.Matrix4()
            .fromArray(options.defaultProjectionData.mainMatrix)
            .multiply(new THREE.Matrix4().makeTranslation(this._origen.x, this._origen.y, this._origen.z))
            .multiply(new THREE.Matrix4().makeScale(esc, -esc, esc))
            .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);

        // Traza (perfLog).
        if (medirEsteFrame) {
            perf(
                `[perf][render] copas=${this._mallas.reduce((a, m) => a + m.count, 0)}` +
                ` copasMedio=${this._mallasMedio.reduce((a, m) => a + m.count, 0)}` +
                ` troncos=${this._tronco.count} sprites=${this._sprites.count}` +
                ` frame=${(performance.now() - tFrame0).toFixed(2)}ms`,
            );
        }
    }
}

// Aleatorio determinístico a partir de la posición geográfica: el mismo
// árbol saca siempre el mismo número aunque cambie su lugar en el array.
function azarPos(a, b) {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
