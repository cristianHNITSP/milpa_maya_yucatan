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
import { modeloRecinto } from './equipoMallas';
import { estiloVisual, onCambioEstiloVisual } from './estiloVisual';
import { modeloDePieza, discoMojado, goteros, chorros, barridoMojado, soltarModelo, ajustarAlZoom, soltarTexturasEquipo, aspersores as loteAspersores, VUELO_S, GIRO_RAD_S } from './equipoModelos3d';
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
        // Qué grupos se ven (el filtro del hub, ver MapView.jsx). Ausente =
        // visible: el filtro solo APAGA lo que se le pide.
        this._visibles = {};
        // Pausa por lluvia: 1 = regando, 0 = parado. `_encendido` sigue a
        // la meta poco a poco (el chorro pierde presión, la bomba frena).
        this._encendido = 1;
        this._metaEncendido = 1;
        this._tEncendido = null;
    }

    /** Lo que llueve sobre el equipo (0..1, del cielo: utils/cieloCapa.js::
     *  lluviaEn). Con lluvia de verdad, el riego se pone en PAUSA —como un
     *  controlador con sensor de lluvia— y vuelve al escampar. */
    fijarLluvia(lluvia) {
        // Histéresis: ni se apaga con una llovizna que va y viene, ni vuelve
        // a arrancar a media lluvia.
        const meta = this._metaEncendido === 1 ? (lluvia > 0.2 ? 0 : 1) : (lluvia < 0.08 ? 1 : 0);
        if (meta === this._metaEncendido) return;
        this._metaEncendido = meta;
        this.map?.triggerRepaint();
    }

    /** Dónde está el equipo (lng, lat), o null sin trazado. */
    centro() {
        return this._origen ? this._origen.toLngLat() : null;
    }

    /** `{ tuberia, cable, cinta, equipo, aspersores, goteros }` en `false`
     *  para ocultar ese grupo. */
    setVisibles(visibles) {
        // Sin cambio, nada: MapView lo reaplica en cada `styledata`, y un
        // repintado por evento de estilo era un bucle de cuadros de más.
        const nuevo = visibles ?? {};
        if (JSON.stringify(nuevo) === JSON.stringify(this._visibles)) return;
        this._visibles = nuevo;
        this.map?.triggerRepaint();
    }

    _grupoDe(obj) {
        const t = obj.userData?.tipo;
        if (t === 'aspersor' || t === 'disco' || t === 'chorro' || t === 'barrido') return 'aspersores';
        if (t === 'gotero') return 'goteros';
        if (t === 'recinto') return 'recinto';
        return 'equipo';
    }

    /**
     * La pieza 3D que hay bajo un punto de la PANTALLA (px CSS), o null.
     *
     * El globo que nombra cada pieza preguntaba a las capas planas de
     * MapLibre (`queryRenderedFeatures`), que con relieve están a opacidad 0
     * y NO coinciden con lo que se ve: el modelo sube desde su punto en el
     * suelo, crece hasta su mínimo en píxeles y el aspersor asoma sobre el
     * dosel; el icono plano, invisible, se queda en el suelo y encima puede
     * no estar colocado (colisión de símbolos). De ahí "a veces sale y a
     * veces no". Aquí se pregunta a LO QUE SE DIBUJA: la caja de cada modelo
     * proyectada con la misma cámara del último cuadro. Gana la más cercana.
     */
    piezaEn(punto, holguraPx = 4) {
        if (!this._piezas3d?.length || !this.camera || !this.map) return null;
        const lienzo = this.map.getCanvas();
        const w = lienzo.clientWidth || 1;
        const h = lienzo.clientHeight || 1;
        const pm = this.camera.projectionMatrix;
        const caja = new THREE.Box3();
        const v = new THREE.Vector4();
        let mejor = null;
        // Cada pieza con su caja; el lote de aspersores, una por aspersor.
        const candidatos = [];
        for (const obj of this._piezas3d) {
            if (!obj.visible) continue;
            if (obj.userData?.lote) {
                obj.userData.lote.forEach((a, i) => candidatos.push({ props: a.props, lngLat: a.lngLat, caja: (c) => obj.userData.cajaDe(i, c) }));
                continue;
            }
            if (!obj.userData?.props) continue;
            candidatos.push({ props: obj.userData.props, lngLat: obj.userData.lngLat, caja: (c) => { obj.updateMatrixWorld(true); return c.setFromObject(obj); } });
        }
        for (const { props, lngLat, caja: cajaDe } of candidatos) {
            cajaDe(caja);
            if (caja.isEmpty()) continue;
            let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; let wMin = Infinity;
            let delante = true;
            for (let i = 0; i < 8; i++) {
                v.set(i & 1 ? caja.max.x : caja.min.x, i & 2 ? caja.max.y : caja.min.y,
                      i & 4 ? caja.max.z : caja.min.z, 1).applyMatrix4(pm);
                if (v.w <= 0) { delante = false; break; }
                const sx = ((v.x / v.w + 1) / 2) * w;
                const sy = ((1 - v.y / v.w) / 2) * h;
                x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
                y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
                wMin = Math.min(wMin, v.w);
            }
            if (!delante) continue;
            if (punto.x < x0 - holguraPx || punto.x > x1 + holguraPx
                || punto.y < y0 - holguraPx || punto.y > y1 + holguraPx) continue;
            // Gana la pieza a cuyo CENTRO se apunta, medido en su propio
            // tamaño, y no la más cercana a la cámara: los carteles de la
            // bomba y el controlador se solapan en pantalla con sus bordes
            // transparentes, y apuntando a la bomba salía "Controlador"
            // (medido en el arnés). A igualdad, la de delante.
            const cx = (x0 + x1) / 2;
            const cy = (y0 + y1) / 2;
            const medio = Math.max(8, Math.hypot(x1 - x0, y1 - y0) / 2);
            const d = Math.hypot(punto.x - cx, punto.y - cy) / medio;
            if (!mejor || d < mejor.d - 0.05 || (Math.abs(d - mejor.d) <= 0.05 && wMin < mejor.w)) {
                mejor = { d, w: wMin, props, lngLat };
            }
        }
        return mejor ? { props: mejor.props, lngLat: mejor.lngLat } : null;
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
        // Cambiar el estilo visual (utils/estiloVisual.js) rehace las piezas
        // con el acabado nuevo. La primera llamada es la de alta: no cambia nada.
        let primera = true;
        this._quitarEstilo = onCambioEstiloVisual(() => {
            if (primera) { primera = false; return; }
            if (this._datos) { this._firma = null; this.actualizar(this._datos); }
        });
    }

    onRemove() {
        this._quitarEstilo?.();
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
        // Cielo arriba y suelo cálido abajo en vez de una ambiente pareja: es
        // lo que da a los modelos del equipo (utils/equipoMallas.js) el
        // modelado suave de un juego — la parte de arriba clara, los bajos
        // con el rebote ocre del terreno —, en lugar de caras planas.
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
        this.scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x9c8a62, 0.75));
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
        this._chorros = null;
        this._cabezal = null;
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
        const firma = datos ? JSON.stringify([lineas, datos.equipo, datos.emisores?.features?.length, estiloVisual()]) : '';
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
        this._cabezal = null;
        const piezas = piezasDelTrazado(datos?.equipo, datos?.emisores);
        // El recinto del equipo en 3D: losa y cerca sobre el polígono que ya
        // manda el backend (`zona_equipo`, calculos/trazado.py). Era solo una
        // mancha terracota plana con borde discontinuo.
        for (const f of datos?.equipo?.features ?? []) {
            if (f?.properties?.tipo !== 'zona_equipo' || f.geometry?.type !== 'Polygon') continue;
            const anillo = f.geometry.coordinates[0].slice(0, -1).map(local);
            const recinto = modeloRecinto(anillo, estiloVisual());
            recinto.userData.tipo = 'recinto';
            recinto.traverse((o) => { o.frustumCulled = false; });
            this.scene.add(recinto);
            this._piezas3d.push(recinto);
        }
        // Hacia dónde mira el arreglo: su FRENTE (el borde bajo, por donde
        // salen los cables) apunta al pozo, que es la dirección en la que
        // el backend tendió el circuito (`_direccion_hacia_fuera`). Fijo en
        // el terreno: al rodearlo se ve el canto y la espalda.
        const bomba = piezas.find((p) => p.tipo === 'bomba');
        const bombaXZ = bomba ? local(bomba.lngLat) : null;
        const aspersores = [];
        for (const pieza of piezas) {
            const [x, z] = local(pieza.lngLat);
            // ── El aspersor va SOBRE el cultivo, no dentro ──────────────
            //
            // Reportado: "dimensioné con aspersores y simplemente no salen
            // en el mapa". Salían — a 0.85 m del suelo, dentro de un maíz
            // de 2.2 m dibujado en 3D, con su disco de riego a ras de
            // tierra bajo las matas. Como en el campo: la cabeza asoma por
            // encima del dosel (su dibujo ya trae el vástago; el tubo 3D que
            // lo sostenía se quitó por inútil), y lo que moja cae sobre el
            // dosel. La altura sale del perfil del cultivo que riega
            // (cultivosSurcos.js, el mismo que dibuja las matas).
            const altoCultivo = pieza.tipo === 'aspersor'
                ? (perfilDeCultivo(pieza.cultivo || '').alto || 0) : 0;
            // Las matas varían hasta +14 % sobre el perfil (cultivosSurcos):
            // la cabeza pasa a la más alta, con medio metro de aire.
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
                // La franja que se está mojando ahora, girando con el chorro.
                // Mismo índice que el chorro (solo los que mojan, ver `chorros`).
                const fase = (aspersores.filter((a) => a.radio > 0).length * 2.399963) % (Math.PI * 2);
                const barrido = barridoMojado(pieza.radio, fase);
                barrido.position.set(x, altoCultivo + 0.07, z);
                barrido.traverse((o) => { o.renderOrder = -1; o.frustumCulled = false; });
                this.scene.add(barrido);
                this._piezas3d.push(barrido);
            }
            // Los aspersores van todos juntos en un lote instanciado (abajo,
            // equipoModelos3d.js::aspersores). Su `fase` es la del chorro y la
            // del barrido: la boquilla apunta a donde va el agua.
            if (pieza.tipo === 'aspersor') {
                aspersores.push({
                    x, z, y: yBase, yDosel: altoCultivo, radio: pieza.radio || 0,
                    fase: pieza.radio ? ((aspersores.filter((a) => a.radio > 0).length * 2.399963) % (Math.PI * 2)) : 0,
                    ySuelo: altoCultivo + 0.1,
                    props: pieza.props ?? { tipo: pieza.tipo, etiqueta: pieza.etiqueta },
                    lngLat: pieza.lngLat,
                });
                continue;
            }
            const modelo = modeloDePieza(pieza, estiloVisual());
            if (!modelo) continue;
            modelo.position.set(x, yBase, z);
            if (modelo.userData.fijo && bombaXZ) {
                // Girar +Z local (el frente) hacia el pozo.
                modelo.rotation.y = Math.atan2(bombaXZ[0] - x, bombaXZ[1] - z);
            }
            modelo.frustumCulled = false;
            // Para el globo: qué es (el rasgo del backend) y dónde está.
            modelo.userData.props = pieza.props ?? { tipo: pieza.tipo, etiqueta: pieza.etiqueta };
            modelo.userData.lngLat = pieza.lngLat;
            this.scene.add(modelo);
            this._piezas3d.push(modelo);
        }
        const lote = loteAspersores(aspersores, estiloVisual());
        this._cabezal = lote;
        if (lote) {
            this.scene.add(lote);
            this._piezas3d.push(lote);
        }
        // El agua sale de la punta de la boquilla (su altura la sabe el modelo).
        const agua = chorros(aspersores.map((a) => ({ ...a, yCabeza: a.y + (lote?.userData.altoCabezalM ?? 0.4) })));
        if (agua) {
            agua.renderOrder = 50;
            this.scene.add(agua);
            this._piezas3d.push(agua);
            this._chorros = agua;
        } else {
            this._chorros = null;
        }
        // Los goteros de las cintas, como geometría — un símbolo de MapLibre
        // no prueba profundidad y salía encima de los árboles que lo tapan.
        // Con la separación REAL del backend (`separacion_goteros_m`).
        const sep = datos?.emisores?.features?.find((f) => f?.properties?.separacion_goteros_m > 0)
            ?.properties.separacion_goteros_m;
        const puntos = goterosAlineados(datos?.emisores, { separacionM: sep });
        if (puntos.features.length) {
            const xz = puntos.features.map((f) => local(f.geometry.coordinates));
            const malla = goteros(xz, ESTILOS_RIEGO.cinta.altura, sep || 0.3, estiloVisual());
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
        const vis = this._visibles;
        const claveVisible = { cinta: 'cinta', tuberia: 'tuberia', tuberiaSupuesta: 'tuberia', cable: 'cable' };
        for (const m of this._mallas) {
            m.visible = (m.userData.clave !== 'cinta' || zoom >= 18)
                && vis[claveVisible[m.userData.clave]] !== false;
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
        // Qué grupos de piezas se ven (filtro del hub).
        for (const obj of this._piezas3d ?? []) obj.visible = vis[this._grupoDe(obj)] !== false;

        // ── El agua, en movimiento ──────────────────────────────────────
        //
        // Con `prefers-reduced-motion` o la pestaña oculta el reloj se queda
        // quieto (los chorros se ven, no se mueven). El RITMO no lo pone esta
        // capa: tenía su propio temporizador a 24 cuadros por segundo que
        // redibujaba el mapa entero sin parar, también en reposo (medido, ver
        // el latido de MapView.jsx). Ahora avanza con ese latido, que se para
        // cuando nadie toca el mapa.
        //
        // Lo que se mueve en los MODELOS (ventilador de la bomba, LED del
        // controlador, anillo holográfico de Endfield): mismo reloj y misma
        // regla — sin latido no hay cuadros, y sin cuadros no gasta.
        // Pausa por lluvia (ver `fijarLluvia`): ~1.5 s de apagado o de
        // arranque. Mientras cambia pide cuadros aunque nadie toque el mapa
        // (si no, con el mapa quieto el agua se cortaba de golpe al mover).
        {
            const ahora = performance.now();
            const dt = this._tEncendido === null ? 0 : Math.min(0.1, (ahora - this._tEncendido) / 1000);
            this._tEncendido = ahora;
            const antes = this._encendido;
            const paso = dt / 1.5;
            this._encendido = this._metaEncendido > antes ? Math.min(1, antes + paso) : Math.max(0, antes - paso);
            if (this._encendido !== this._metaEncendido) this.map?.triggerRepaint();
            else this._tEncendido = null;
        }
        const encendido = this._encendido;
        {
            const quietoModelos = document.hidden
                || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            const tModelos = quietoModelos ? 0 : performance.now() / 1000;
            for (const obj of this._piezas3d ?? []) obj.userData.animar?.(tModelos, encendido);
        }
        if (this._chorros) {
            const quieto = document.hidden
                || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            const t = quieto ? 0.6 : performance.now() / 1000;
            const u = this._chorros.material.uniforms;
            u.uTiempo.value = t;
            u.uCaudal.value = encendido;
            this._chorros.visible = this._chorros.visible && encendido > 0.001;
            u.uPx.value = Math.max(3, Math.min(7, (zoom - 14) * 1.2)) * razon;
            // Todos los aspersores crecen igual (mismo ancho y mismo mínimo en
            // píxeles), así que basta con mirar uno.
            const c = this._cabezal;
            u.uAlza.value = c ? (c.userData.altoCabezalM ?? 0) * ((c.userData.escala?.() ?? c.scale.y) - 1) : 0;
            for (const obj of this._piezas3d) {
                if (obj.userData.tipo !== 'barrido') continue;
                // Sin agua no hay franja que se moje "ahora".
                obj.traverse((m) => {
                    if (!m.material) return;
                    m.material.userData.opacidad ??= m.material.opacity;
                    m.material.opacity = m.material.userData.opacidad * encendido;
                });
                obj.visible = obj.visible && encendido > 0.001;
                // Mismo ángulo que las gotas que están cayendo AHORA (salieron
                // hace un vuelo): ver `VERT_CHORRO`. El sector, en el plano
                // XZ tumbado, avanza al revés que el ángulo del shader.
                obj.rotation.y = -((t - VUELO_S) * GIRO_RAD_S + obj.userData.fase);
            }
        }
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
    }
}
