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
import { geometriaCopa, geometriaTronco } from './arbolesBrocoli';

// Varias formas de copa distintas: con una sola, todos los árboles serían
// el mismo objeto girado y el ojo lo detecta enseguida como repetición.
// Cinco variantes + giro y tamaño por instancia dan variedad de sobra.
const VARIANTES = 5;
// El total posible es 2000 árboles (MAX_CHUNKS * MAX_POR_CHUNK en
// arbolesDatos.js), o sea 400 por variante en promedio. Pero la variante se
// elige con un hash de la posición, así que el reparto NO es exacto: alguna
// se pasa del promedio. Con el cupo justo en 400, los que sobraran se
// descartarían en silencio — árboles que desaparecen sin motivo aparente,
// justo la clase de fallo que se estaba corrigiendo. De ahí el 20% de
// holgura.
//
// Con 320 caras por copa son ~640k triángulos en 6 draw calls gracias al
// instanciado: pesado pero razonable para una GPU móvil moderna. Si hubiera
// que aligerar, lo primero es bajar MAX_CHUNKS (menos alcance) antes que la
// subdivisión de la copa (menos detalle justo donde el usuario mira).
const MAX_POR_VARIANTE = 480;

export class CapaArboles3D {
    constructor() {
        this.id = 'arboles-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._ultimosPuntos = [];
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
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this._mallas?.forEach((m) => m.geometry.dispose());
        this._tronco?.geometry.dispose();
    }

    // Todo lo que depende del contexto WebGL, aparte para poder repetirlo
    // tal cual cuando el contexto se recupera (ver onAdd).
    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();

        // Luz direccional dominante desde el NO, igual criterio que el
        // hillshade del terreno ('hillshade-illumination-anchor': 'map', ver
        // MapView.jsx): si los árboles se iluminaran desde otro lado que el
        // suelo, el ojo lo nota enseguida. El relleno opuesto evita que la
        // cara en sombra se vaya a negro y se pierdan los lóbulos.
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.68));
        const clave = new THREE.DirectionalLight(0xfff6e0, 1.05);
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
        const material = new THREE.MeshLambertMaterial({ vertexColors: true });
        this._material = material;

        this._mallas = [];
        for (let v = 0; v < VARIANTES; v++) {
            const malla = new THREE.InstancedMesh(geometriaCopa(v * 7.3 + 1), material, MAX_POR_VARIANTE);
            malla.count = 0;
            malla.frustumCulled = false; // ver comentario de cabecera
            this._mallas.push(malla);
            this.scene.add(malla);
        }
        this._tronco = new THREE.InstancedMesh(geometriaTronco(), material, VARIANTES * MAX_POR_VARIANTE);
        this._tronco.count = 0;
        this._tronco.frustumCulled = false;
        this.scene.add(this._tronco);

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
    actualizarArboles(puntos) {
        this._ultimosPuntos = puntos;
        if (!this._mallas) return;

        if (!puntos.length) {
            this._mallas.forEach((malla) => { malla.count = 0; });
            this._tronco.count = 0;
            this.map?.triggerRepaint();
            return;
        }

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
        let sumaLng = 0, sumaLat = 0;
        for (const p of puntos) { sumaLng += p.lng; sumaLat += p.lat; }
        const lngO = sumaLng / puntos.length, latO = sumaLat / puntos.length;
        const origen = MercatorCoordinate.fromLngLat({ lng: lngO, lat: latO }, 0);
        const escala = origen.meterInMercatorCoordinateUnits();
        this._origen = origen;
        this._escala = escala;

        const cuenta = new Array(VARIANTES).fill(0);
        let nTronco = 0;
        const m = new THREE.Matrix4();
        const tmp = new THREE.Matrix4();
        const color = new THREE.Color();

        for (let i = 0; i < puntos.length; i++) {
            const { lng, lat, suelo, radio, alto } = puntos[i];

            // Variante y giro derivados de la POSICIÓN, no del índice en el
            // array: con el índice, al volver a muestrear (un zoom, un
            // desplazamiento) el mismo árbol físico caía en otra posición de
            // la lista y cambiaba de forma y de orientación a la vista —
            // "aparecen de una forma, hago zoom y vuelven con otra"
            // (reportado). Por posición, cada árbol conserva su identidad.
            const semilla = azarPos(lng, lat);
            const v = Math.min(VARIANTES - 1, Math.floor(semilla * VARIANTES));
            if (cuenta[v] >= MAX_POR_VARIANTE) continue;

            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            // Metros respecto al origen. La Y de Mercator crece hacia el SUR,
            // y el giro de ejes de render() ya lo tiene en cuenta.
            const ex = (mc.x - origen.x) / escala;
            const ez = (mc.y - origen.y) / escala;

            const giro = azarPos(lat, lng) * Math.PI * 2;
            // Centro de copa al 62% de la altura: con la copa achatada
            // (0.82 en arbolesBrocoli.js) su cima cae justo en `alto` y su
            // base baja hasta ~el 28%, así que el tronco solo asoma en el
            // tercio inferior. Antes quedaba el centro mucho más arriba y se
            // veía un palo largo con una bolita encima, nada parecido a un
            // árbol de hoja ancha.
            const alturaCopa = alto * 0.62;

            m.makeTranslation(ex, suelo + alturaCopa, ez)
                .multiply(tmp.makeRotationY(giro))
                .multiply(tmp.makeScale(radio, radio * 1.05, radio));
            this._mallas[v].setMatrixAt(cuenta[v], m);

            // Variación de tono por árbol. instanceColor MULTIPLICA al color
            // de vértice en el shader, así que ronda 1.0: por debajo oscurece
            // y por encima aclara, manteniendo la profundidad horneada.
            const t = azarPos(lng + 7.1, lat - 3.3);
            color.setRGB(0.86 + t * 0.26, 0.90 + t * 0.20, 0.80 + t * 0.22);
            this._mallas[v].setColorAt(cuenta[v], color);
            cuenta[v]++;

            // El tronco llega hasta el centro de la copa: el tramo de arriba
            // queda oculto dentro de ella, y así nunca se ve un hueco entre
            // tronco y follaje al mirar desde abajo.
            const alturaTronco = Math.max(0.5, alturaCopa);
            m.makeTranslation(ex, suelo + alturaTronco / 2, ez)
                .multiply(tmp.makeScale(radio * 0.9, alturaTronco, radio * 0.9));
            this._tronco.setMatrixAt(nTronco, m);
            this._tronco.setColorAt(nTronco, color.setRGB(1, 1, 1));
            nTronco++;
        }

        for (let v = 0; v < VARIANTES; v++) {
            this._mallas[v].count = cuenta[v];
            this._mallas[v].instanceMatrix.needsUpdate = true;
            if (this._mallas[v].instanceColor) this._mallas[v].instanceColor.needsUpdate = true;
        }
        this._tronco.count = nTronco;
        this._tronco.instanceMatrix.needsUpdate = true;
        if (this._tronco.instanceColor) this._tronco.instanceColor.needsUpdate = true;

        this.map?.triggerRepaint();
    }

    render(gl, options) {
        if (!this.renderer || !this._origen) return;
        // La conversión de METROS LOCALES a Mercator se hace AQUÍ, una sola
        // vez por cuadro y en doble precisión, en vez de repetirla dentro de
        // cada matriz de instancia (que es float32 y no tiene rango para
        // ello — ver el comentario de actualizarArboles):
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
    }
}

// Aleatorio determinístico a partir de la posición geográfica: el mismo
// árbol saca siempre el mismo número aunque cambie su lugar en el array.
function azarPos(a, b) {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
