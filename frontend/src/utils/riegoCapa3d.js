// Tuberías, cintas de goteo y cableado del riego, en 3D.
//
// Reportado: "con esto nuevo que metiste se pierden las tuberías, y los árboles
// según el ángulo tapan la tubería o viceversa". Iban como capas `line` de
// MapLibre: planas y SIN profundidad, dibujadas antes que todo lo 3D. Los
// cultivos a escala (utils/cultivosCapa3d.js) se levantan encima y las tapaban
// enteras; los árboles, según la cámara, a veces sí y a veces no.
//
// Aquí van como cintas con ancho fijo en PANTALLA (como una `line`) pero
// colocadas en el espacio, y en dos pasadas contra la profundidad que ya
// escribieron árboles, cultivos y edificios:
//   · VISIBLE  (depthFunc ≤): lo que nada tapa, opaco y con su halo claro.
//   · RAYOS X  (depthFunc >): lo tapado, atenuado. Se sigue viendo por dónde
//     va la zanja sin mentir sobre qué está delante — el recurso de los juegos
//     de construcción para las conducciones bajo el terreno.
//
// Mismo esquema que el resto de capas Three.js: origen local, matriz de
// MapLibre en cada cuadro, recursos recreados al restaurar el contexto.
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { perfEvento } from './perfLog';
import { vectoresDeCamara } from './arbolesImpostores';
import { ESTILOS_RIEGO, HALO_RIEGO, lineasDeRiego } from './riegoLineas';
import { piezasDelTrazado } from './equipoPiezas';
import { modeloDePieza, discoMojado, goteros, vastago, soltarModelo, ajustarAlZoom, soltarTexturasEquipo } from './equipoModelos3d';
import { goterosAlineados } from './goterosAlineados';
import { perfilDeCultivo } from './cultivosSurcos';

const VERT = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec2 aEsquina;   // (extremo 0|1, lado -1|+1)
attribute float aDist;     // metros a lo largo del trazo, para el discontinuo
uniform vec2 uViewport;
uniform float uAncho;      // px de pantalla (lienzo)
varying float vDist;
void main() {
    vec4 ca = projectionMatrix * modelViewMatrix * vec4(aA, 1.0);
    vec4 cb = projectionMatrix * modelViewMatrix * vec4(aB, 1.0);
    // Un extremo detrás de la cámara: el tramo no se dibuja.
    if (ca.w <= 0.0 || cb.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 sa = ca.xy / ca.w * uViewport;
    vec2 sb = cb.xy / cb.w * uViewport;
    vec2 dir = normalize(sb - sa + vec2(1e-6));
    vec2 n = vec2(-dir.y, dir.x);
    vec4 cp = aEsquina.x < 0.5 ? ca : cb;
    // Media anchura hacia el lado y hacia fuera por los extremos: los tramos
    // vecinos se solapan y el codo no queda abierto.
    vec2 desvio = (n * aEsquina.y + dir * (aEsquina.x * 2.0 - 1.0)) * uAncho / uViewport;
    gl_Position = vec4(cp.xy + desvio * cp.w, cp.z, cp.w);
    vDist = aDist;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacidad;
uniform vec2 uGuion;       // (largo del trazo, periodo) en metros; periodo 0 = continuo
varying float vDist;
void main() {
    if (uGuion.y > 0.0 && mod(vDist, uGuion.y) > uGuion.x) discard;
    gl_FragColor = vec4(uColor, uOpacidad);
}`;

/** Geometría de cintas con ancho de pantalla para un conjunto de líneas. */
function geometriaLineas(lineas, altura, local) {
    let tramos = 0;
    for (const l of lineas) tramos += l.length - 1;
    const aA = new Float32Array(tramos * 4 * 3);
    const aB = new Float32Array(tramos * 4 * 3);
    const esquina = new Float32Array(tramos * 4 * 2);
    const dist = new Float32Array(tramos * 4);
    const indices = new Uint32Array(tramos * 6);
    let t = 0;
    for (const l of lineas) {
        let acumulado = 0;
        let previo = local(l[0]);
        for (let i = 1; i < l.length; i++) {
            const actual = local(l[i]);
            const largo = Math.hypot(actual[0] - previo[0], actual[1] - previo[1]);
            const esquinas = [[0, -1], [0, 1], [1, 1], [1, -1]];
            for (let k = 0; k < 4; k++) {
                const v = t * 4 + k;
                aA.set([previo[0], altura, previo[1]], v * 3);
                aB.set([actual[0], altura, actual[1]], v * 3);
                esquina.set(esquinas[k], v * 2);
                dist[v] = esquinas[k][0] ? acumulado + largo : acumulado;
            }
            const b = t * 4;
            indices.set([b, b + 1, b + 2, b, b + 2, b + 3], t * 6);
            acumulado += largo;
            previo = actual;
            t++;
        }
    }
    const geo = new THREE.BufferGeometry();
    // `position` solo para que Three sepa cuántos vértices hay.
    geo.setAttribute('position', new THREE.BufferAttribute(aA, 3));
    geo.setAttribute('aA', new THREE.BufferAttribute(aA, 3));
    geo.setAttribute('aB', new THREE.BufferAttribute(aB, 3));
    geo.setAttribute('aEsquina', new THREE.BufferAttribute(esquina, 2));
    geo.setAttribute('aDist', new THREE.BufferAttribute(dist, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
}

export class CapaRiego3D {
    constructor() {
        this.id = 'riego-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._datos = null;
        this._mallas = [];
        this._piezas3d = [];
        this._firma = null;
        // Reutilizados en cada cuadro por `vectoresDeCamara`: crear tres
        // vectores por cuadro es basura que recoger sesenta veces por segundo.
        this._dcha = new THREE.Vector3();
        this._arriba = new THREE.Vector3();
        this._ojo = new THREE.Vector3();
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);
        const canvas = map.getCanvas();
        this._onLost = (e) => e.preventDefault();
        this._onRestored = () => { this._construir(this._gl); this._firma = null; this.actualizar(this._datos); };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
        if (this._datos) { this._firma = null; this.actualizar(this._datos); }
    }

    onRemove() {
        // Las texturas de los carteles se comparten entre piezas y sobreviven
        // a un `_soltar()`; al quitar la capa sí se van.
        soltarTexturasEquipo();
        const canvas = this.map?.getCanvas();
        canvas?.removeEventListener('webglcontextlost', this._onLost);
        canvas?.removeEventListener('webglcontextrestored', this._onRestored);
        this._soltar();
        this.renderer?.dispose();
    }

    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        // Luz para los modelos del equipo (las cintas y tuberías son
        // `ShaderMaterial` y no la usan). Misma receta que cultivosCapa3d:
        // una clave cálida en diagonal, un relleno frío por el otro lado y
        // ambiente para que ninguna cara quede negra del todo.
        // Luz solo para la ESTRUCTURA, que es geometría (Lambert): es lo que
        // hace que su canto, sus patas y su espalda se lean al rodearla. Los
        // carteles (bomba, controlador, aspersor) son `MeshBasic` y la
        // ignoran: su dibujo ya trae la luz horneada. Ambiente alto para
        // que la cara de los módulos conserve el azul del sprite.
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const sol = new THREE.DirectionalLight(0xfff4e0, 0.9);
        sol.position.set(-0.4, 0.8, 0.45).normalize();
        this.scene.add(sol);
        this.renderer = new THREE.WebGLRenderer({ canvas: this.map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
        this._mallas = [];
    }

    _soltar() {
        for (const m of this._mallas) {
            this.scene?.remove(m);
            m.geometry.dispose();
            m.material.dispose();
        }
        this._mallas = [];
        for (const g of this._piezas3d ?? []) {
            this.scene?.remove(g);
            soltarModelo(g);
        }
        this._piezas3d = [];
    }

    _material(color, ancho, opacidad, guion, rayosX) {
        return new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: FRAG,
            uniforms: {
                uViewport: { value: new THREE.Vector2(1, 1) },
                uAncho: { value: ancho },
                uColor: { value: new THREE.Color(color) },
                uOpacidad: { value: opacidad },
                uGuion: { value: new THREE.Vector2(guion[0], guion[1]) },
            },
            transparent: true,
            depthWrite: false,
            depthTest: true,
            depthFunc: rayosX ? THREE.GreaterDepth : THREE.LessEqualDepth,
            side: THREE.DoubleSide,
        });
    }

    /** `{ emisores, equipo }` del trazado de riego, o null para vaciar. */
    actualizar(datos) {
        this._datos = datos;
        if (!this.scene) return;
        const lineas = datos ? lineasDeRiego(datos.emisores, datos.equipo) : null;
        const firma = datos ? JSON.stringify([lineas, datos.equipo, datos.emisores?.features?.length]) : '';
        if (firma === this._firma) return;
        this._firma = firma;
        const t0 = performance.now();
        this._soltar();
        // El origen local: el primer punto que haya, sea de una línea o de una
        // pieza. Antes solo miraba las líneas y un trazado sin conducciones
        // —una parcela recién marcada, con su pozo y nada más— se quedaba sin
        // origen y por tanto sin dibujar ninguna pieza.
        const primera = (lineas && Object.values(lineas).find((ls) => ls.length)?.[0]?.[0])
            ?? piezasDelTrazado(datos?.equipo, datos?.emisores)[0]?.lngLat;
        if (!primera) { this.map?.triggerRepaint(); return; }
        const o = MercatorCoordinate.fromLngLat({ lng: primera[0], lat: primera[1] }, 0);
        this._origen = o;
        this._escala = o.meterInMercatorCoordinateUnits();
        const local = ([lng, lat]) => {
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            return [(mc.x - o.x) / this._escala, (mc.y - o.y) / this._escala];
        };
        let tramos = 0;
        // Orden de dibujo: cintas debajo, tubería, cables encima; en cada una,
        // rayos X, halo y trazo.
        ['cinta', 'tuberia', 'tuberiaSupuesta', 'cable'].forEach((clave, capa) => {
            if (!lineas[clave].length) return;
            const e = ESTILOS_RIEGO[clave];
            const geo = geometriaLineas(lineas[clave], e.altura, local);
            tramos += geo.index.count / 6;
            const pasadas = [
                [e.color, e.ancho, 0.38, e.guion, true],
                [HALO_RIEGO, e.halo, 0.85, [0, 0], false],
                [e.color, e.ancho, 1, e.guion, false],
            ];
            pasadas.forEach(([color, ancho, opacidad, guion, rayosX], k) => {
                const malla = new THREE.Mesh(geo, this._material(color, ancho, opacidad, guion, rayosX));
                malla.frustumCulled = false;
                malla.renderOrder = capa * 3 + k;
                malla.userData = { anchoCss: ancho, clave };
                this.scene.add(malla);
                this._mallas.push(malla);
            });
        });
        this._construirPiezas(datos, local);
        perfEvento('riego3d', performance.now() - t0, { tramos, piezas: this._piezas3d.length });
        this.map?.triggerRepaint();
    }

    /**
     * Las piezas del equipo y los aspersores, como modelos 3D a escala.
     *
     * Ver utils/equipoModelos3d.js para el porqué: iban como sprites con
     * tamaño de PANTALLA, y de ahí salían la bomba inmensa al acercarse, el
     * "se hace grande y luego se acopla solo" (el maquetado de la tesela
     * llegando tarde) y unos paneles que no cubrían su área. Como geometría
     * en metros, los tres dejan de existir — y la cámara les puede dar la
     * vuelta, que es lo que se pidió.
     */
    _construirPiezas(datos, local) {
        this._piezas3d = [];
        const piezas = piezasDelTrazado(datos?.equipo, datos?.emisores);
        // Hacia dónde mira el arreglo: su FRENTE (el borde bajo, por donde
        // salen los cables) apunta al pozo, que es la dirección en la que
        // el backend tendió el circuito (`_direccion_hacia_fuera`). Fijo en
        // el terreno: al rodearlo se ve el canto y la espalda.
        const bomba = piezas.find((p) => p.tipo === 'bomba');
        const bombaXZ = bomba ? local(bomba.lngLat) : null;
        for (const pieza of piezas) {
            const [x, z] = local(pieza.lngLat);
            // ── El aspersor va SOBRE el cultivo, no dentro ──────────────
            //
            // Reportado: "dimensioné con aspersores y simplemente no salen
            // en el mapa". Salían — a 0.85 m del suelo, dentro de un maíz
            // de 2.2 m dibujado en 3D, con su disco de riego a ras de
            // tierra bajo las matas. Como en el campo: el aspersor se monta
            // en un vástago que asoma por encima del dosel, y lo que moja
            // cae sobre el dosel. La altura sale del perfil del cultivo que
            // riega (cultivosSurcos.js, el mismo que dibuja las matas).
            const altoCultivo = pieza.tipo === 'aspersor'
                ? (perfilDeCultivo(pieza.cultivo || '').alto || 0) : 0;
            // Las matas varían hasta +14 % sobre el perfil (cultivosSurcos):
            // el vástago pasa a la más alta, y medio metro más.
            const yBase = pieza.tipo === 'aspersor' ? altoCultivo * 1.15 + 0.5 : 0;
            // Lo que moja, PRIMERO: va tumbado y sin escribir profundidad,
            // así que tiene que dibujarse antes que la pieza.
            if (pieza.tipo === 'aspersor' && pieza.radio) {
                const disco = discoMojado(pieza.radio);
                disco.position.set(x, altoCultivo + disco.position.y, z);
                disco.traverse((o) => { o.renderOrder = -1; o.frustumCulled = false; });
                disco.frustumCulled = false;
                this.scene.add(disco);
                this._piezas3d.push(disco);
            }
            if (yBase > 0) {
                const tubo = vastago(yBase);
                tubo.position.set(x, tubo.position.y, z);
                tubo.frustumCulled = false;
                this.scene.add(tubo);
                this._piezas3d.push(tubo);
            }
            const modelo = modeloDePieza(pieza);
            if (!modelo) continue;
            modelo.position.set(x, yBase, z);
            if (modelo.userData.fijo && bombaXZ) {
                // Girar +Z local (el frente) hacia el pozo.
                modelo.rotation.y = Math.atan2(bombaXZ[0] - x, bombaXZ[1] - z);
            }
            modelo.frustumCulled = false;
            this.scene.add(modelo);
            this._piezas3d.push(modelo);
        }
        // Los goteros de las cintas, como geometría — un símbolo de MapLibre
        // no prueba profundidad y salía encima de los árboles que lo tapan.
        // Con la separación REAL del backend (`separacion_goteros_m`).
        const sep = datos?.emisores?.features?.find((f) => f?.properties?.separacion_goteros_m > 0)
            ?.properties.separacion_goteros_m;
        const puntos = goterosAlineados(datos?.emisores, { separacionM: sep });
        if (puntos.features.length) {
            const xz = puntos.features.map((f) => local(f.geometry.coordinates));
            const malla = goteros(xz, ESTILOS_RIEGO.cinta.altura);
            if (malla) {
                malla.frustumCulled = false;
                this.scene.add(malla);
                this._piezas3d.push(malla);
            }
        }
    }

    render(gl, options) {
        if ((!this._mallas.length && !this._piezas3d?.length) || !this.renderer || !this._origen) return;
        // ── PRIMERO se aplanan los árboles, LUEGO aparece esto ──────────
        //
        // Reportado: "parpadea mucho; que primero aplane y luego cargue lo
        // demás". Al elegirse una parcela, su geometría llegaba en el mismo
        // cuadro en que los árboles EMPEZABAN a aplanarse (340 ms de rampa):
        // durante ese tramo se veía debajo del bosque y luego "saltaba"
        // arriba. Mientras la capa de árboles siga en su rampa, esta no se
        // dibuja; en cuanto termina, aparece de una sobre el suelo ya limpio.
        if (this.map.getLayer('arboles-3d')?.implementation?._animandoAplastado?.()) {
            this.map.triggerRepaint();
            return;
        }
        const zoom = this.map.getZoom();
        const razon = this.map.getPixelRatio?.() ?? 1;
        const vw = gl.drawingBufferWidth, vh = gl.drawingBufferHeight;
        // Mismo crecimiento con el zoom que tenían las capas `line`
        // (interpolación 14 → 19) y las cintas solo desde z18.
        const escalaZoom = Math.max(0.4, Math.min(1, 0.4 + ((zoom - 14) / 5) * 0.6));
        for (const m of this._mallas) {
            m.visible = m.userData.clave !== 'cinta' || zoom >= 18;
            m.material.uniforms.uViewport.value.set(vw / 2, vh / 2);
            m.material.uniforms.uAncho.value = (m.userData.anchoCss * escalaZoom * razon) / 2;
        }
        const esc = this._escala;
        this.camera.projectionMatrix = new THREE.Matrix4()
            .fromArray(options.defaultProjectionData.mainMatrix)
            .multiply(new THREE.Matrix4().makeTranslation(this._origen.x, this._origen.y, this._origen.z))
            .multiply(new THREE.Matrix4().makeScale(esc, -esc, esc))
            .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        // Cada cuadro: los carteles encaran a la cámara (en los dos ejes)
        // y todo respeta su MÍNIMO en píxeles — continuo con el
        // zoom, sin esperar a que MapLibre maquete nada. Ver
        // utils/equipoModelos3d.js::ajustarAlZoom.
        if (this._piezas3d?.length) {
            vectoresDeCamara(this.camera.projectionMatrix.elements, this._dcha, this._arriba, this._ojo);
            const lat = this.map.getCenter().lat;
            // Metros por píxel CSS, no por píxel del lienzo: `MIN_PX` es un
            // tamaño que se toca con el dedo, y un dedo mide lo mismo en
            // cualquier pantalla. Dividido por `razon` (píxeles físicos), en
            // un teléfono con DPR 3 los 42 px quedaban en 14 px de pantalla
            // — "la bomba y el controlador se ven demasiado pequeños en
            // móviles", reportado.
            const mPorPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
            ajustarAlZoom(this._piezas3d, this._ojo, mPorPx, this._dcha, this._arriba);
        }
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
    }
}
