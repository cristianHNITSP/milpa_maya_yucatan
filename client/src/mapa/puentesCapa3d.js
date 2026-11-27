// Puentes de Yucatán como estructura 3D (Three.js) en Ciudad 3D.
//
// Sustituye a la losa `fill-extrusion` que había: una caja plana a `layer`
// × 5 m, sin pilas, trabes, rampas ni puentes peatonales. El dato lo arma
// backend/scripts/puentes3d.py (tipo, rasante, pilas, rampas) y la malla
// utils/puentesGeometria.js; esta capa solo decide QUÉ puentes hay a la
// vista, con qué detalle, y los pinta.
//
// Hereda el enganche con la cámara de MapLibre de la capa de infraestructura
// a la que reemplaza (origen local en metros, `defaultProjectionData`, Y de
// la escala negada) y la misma ley de achatado por inclinación que árboles y
// edificios (PITCH_SIN_VOLUMEN/PITCH_VOLUMEN_PLENO): en picado el puente se
// acuesta hacia el suelo igual que todo lo demás.
import { rendererDe, soltarRenderer } from './rendererCompartido.js';
import { dibujarABaja, enMovimiento, precompilarABaja } from './dibujoABaja.js';
import { precalentada } from './precalentar.js';
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
// Misma curva de achatado que árboles y edificios del mapa viejo (data/arbolesAjustes.js).
const PITCH_SIN_VOLUMEN = 10;
const PITCH_VOLUMEN_PLENO = 30;
import { construirPuente } from './puentesGeometria';
import { SOL, vestir, ojoDe } from './estilo3d.js';
// Sin estilo (contexto WebGL perdido) el mapa no se puede tocar.
const mapaVivo = (map) => Boolean(map && map.style);

export const FUENTE_PUENTES = 'puentes3d';
const CAPA_VECT = 'puentes3d';
/** Por debajo, el puente es la calle plana de 'ciudad3d-calles-puente-plano'. */
export const ZOOM_PUENTES_3D = 14;
// Trabes en I, celosía completa y columnas redondas solo de cerca: a z14 un
// puente del Periférico mide unos 20 px y la sección no se distingue.
const ZOOM_DETALLE = 16;
const RADIO_DETALLE_M = 1500;
// Mallas guardadas (CPU + GPU). Mérida entera a z14 son ~60 estructuras.
const TOPE_MALLAS = 160;
// Desde arriba, plano del todo (casi: con 0 la matriz de normales no se invierte).
const ACHATADO_MIN = 0.01;
// Mallas nuevas por tanda, en ms: al alejar entran decenas de estructuras y
// construirlas todas de una vez congelaba el cuadro. Las que no caben se
// hacen en la tanda siguiente, las más cercanas al centro primero.
const PRESUPUESTO_MS = 6;

const hexARgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const escalar = (rgb, f) => rgb.map((v) => Math.min(1, v * f));

export class CapaPuentes3D {
    /** `colores`: { concreto, peatonal, madera, rodamiento } en hex (tokens del tema). */
    constructor(colores) {
        this.id = 'ciudad3d-puentes-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._visible = false;
        this._volumen = 1;
        this._volumenDestino = 1;
        this._mallas = new Map(); // "id|A|B" -> { mesh, mc }
        this._fijarPaleta(colores);
    }

    /** Otros colores (tema industrial, utils/temaIndustrial.js): las mallas
     *  llevan el color horneado, así que se tiran y se rehacen. */
    recolorear(colores) {
        this._fijarPaleta(colores);
        for (const { mesh } of this._mallas.values()) mesh.geometry.dispose();
        this._mallas.clear();
        this._root?.clear();
        this._repoblar?.();
    }

    _fijarPaleta(colores) {
        const concreto = hexARgb(colores.concreto);
        const peatonal = hexARgb(colores.peatonal);
        this._paleta = {
            concreto,
            trabe: escalar(concreto, 0.86),
            muro: escalar(concreto, 1.05),
            parapeto: escalar(concreto, 1.12),
            balasto: escalar(concreto, 0.7),
            rodamiento: hexARgb(colores.rodamiento),
            peatonal,
            piso: escalar(peatonal, 0.8),
            madera: hexARgb(colores.madera),
        };
    }

    onAdd(map, gl) {
        this.map = map;
        this._construir(gl);
        let rebote = null;
        const pedir = () => { clearTimeout(rebote); rebote = setTimeout(() => this._repoblar(), 120); };
        this._alMoverse = pedir;
        this._alLlegarDatos = (e) => { if (e.sourceId === FUENTE_PUENTES && e.isSourceLoaded) pedir(); };
        this._alQuedarQuieto = () => this._repoblar();
        this._cancelarRebote = () => { clearTimeout(rebote); clearTimeout(this._tanda); };
        map.on('moveend', this._alMoverse);
        map.on('sourcedata', this._alLlegarDatos);
    }

    // Sin manejadores propios de pérdida de contexto: MapLibre quita las capas
    // custom al perderlo (y llama a onRemove) antes de que llegue la
    // restauración, y MapView.jsx vuelve a crear esta capa en
    // 'webglcontextrestored' (`agregarCapasCustom`).
    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        // Sol del NO como el hillshade y relleno frío opuesto, como los
        // árboles, pero con otra intensidad y a propósito: en three r185 el
        // difuso Lambert divide la irradiancia entre π, y con las luces de los
        // árboles la carpeta salía al 48 % de su color — un tablero GRIS que
        // no empalmaba con la calle crema de la que sale ("se corta",
        // reportado con captura). Estas suman ≈ π en la cara de arriba
        // (1.35 + 2.4·0.63 + 0.55·0.6): el tablero queda del color de la calle
        // y los costados en sombra. Aquí Y es arriba y Z el sur.
        // SIMDES (client): el MISMO sol que todo lo 3D (mapa/estilo3d.js, más alto que el de antes),
        // con su fuerza ajustada para que la suma en la cara de arriba siga ≈ π (1.35 + 1.85·0.8 +
        // 0.55·0.6): el tablero sigue del color de la calle. Por eso aquí no va la luz común completa.
        this.scene.add(new THREE.AmbientLight(0xffffff, 1.35));
        const sol = new THREE.DirectionalLight(0xfff6e0, 1.85);
        sol.position.copy(SOL);
        const relleno = new THREE.DirectionalLight(0xcfe0ff, 0.55);
        relleno.position.set(0.5, 0.6, 0.35).normalize();
        this.scene.add(sol, relleno);
        this._root = new THREE.Group();
        this._root.frustumCulled = false;
        this.scene.add(this._root);
        this._material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        // La carpeta, un poco hacia la cámara en profundidad: en picado el
        // puente se achata al 22 % y queda a centímetros de la losa y las
        // trabes, y sin esto el tablero salía moteado (z-fighting).
        this._materialTablero = this._material.clone();
        this._materialTablero.polygonOffset = true;
        // Holgado: con la cámara en picado a z17-18 la resolución de profundidad
        // es de decímetros y -2 no bastaba (seguía moteado en el arnés).
        this._materialTablero.polygonOffsetFactor = -4;
        this._materialTablero.polygonOffsetUnits = -24;
        // El borde de luz común (sin degradado: el tablero debe seguir del color de la calle).
        vestir(this._material, { clave: 'puente' });
        vestir(this._materialTablero, { clave: 'puente-tablero' });
        this.renderer = rendererDe(this.map, gl, this); // uno por mapa, compartido (mapa/rendererCompartido.js)
    }

    _repoblar() {
        clearTimeout(this._tanda);
        const map = this.map;
        // Tras perder el contexto WebGL MapLibre destruye el estilo (`map.style`
        // null) y un rebote pendiente reventaba en `getSource` ("this.style is
        // undefined", log del usuario).
        if (this._quitada || !this._visible || !mapaVivo(map) || !map.getSource(FUENTE_PUENTES)) return;
        if (map.getZoom() < ZOOM_PUENTES_3D) {
            if (this._root.children.length) { this._root.clear(); map.triggerRepaint(); }
            return;
        }
        let feats;
        try {
            feats = map.querySourceFeatures(FUENTE_PUENTES, { sourceLayer: CAPA_VECT });
        } catch { return; }

        const centro = map.getCenter();
        // Con el relieve 3D (cámara inclinada) el suelo no está a 0 m: el origen va a la cota del
        // terreno en el centro (Yucatán es plano, en una vista de calle cambia poco).
        this._origen = MercatorCoordinate.fromLngLat({ lng: centro.lng, lat: centro.lat }, map.terrain ? map.queryTerrainElevation(centro) ?? 0 : 0);
        this._escala = this._origen.meterInMercatorCoordinateUnits();
        const detalleZoom = map.getZoom() >= ZOOM_DETALLE;
        const radioMerc = RADIO_DETALLE_M * this._escala;

        // La misma estructura llega repetida (una por tesela que toca) y
        // recortada: el eje completo viene en la propiedad, basta uno.
        const puentes = new Map();
        for (const f of feats ?? []) {
            const p = f.properties;
            if (p?.id == null || !p.eje || puentes.has(p.id)) continue;
            puentes.set(p.id, p);
        }

        const lista = [];
        for (const [id, props] of puentes) {
            const fin = props.eje.indexOf(';');
            const [lng, lat] = props.eje.slice(0, fin).split(',').map(Number);
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            lista.push({ id, props, mc, d: Math.hypot(mc.x - this._origen.x, mc.y - this._origen.y) });
        }
        lista.sort((a, b) => a.d - b.d);
        this._lista = lista;
        this._detalleZoom = detalleZoom;
        this._radioMerc = radioMerc;
        this._colocar();
    }

    /** Coloca `this._lista` (ya consultada y ordenada por `_repoblar`),
     *  construyendo mallas nuevas dentro del presupuesto. Las tandas siguientes
     *  solo repiten ESTO: volver a consultar las teselas y ordenar costaba 9 ms
     *  por tanda (log del usuario: `puentes × 20, pendientes 19`). */
    _colocar() {
        const map = this.map;
        if (this._quitada || !this._visible || !mapaVivo(map) || !this._lista) return;
        const { _lista: lista, _detalleZoom: detalleZoom, _radioMerc: radioMerc } = this;
        this._root.clear();
        const usadas = new Set();
        const t0 = performance.now();
        let faltan = false;
        for (const { id, props, mc, d } of lista) {
            const alto = detalleZoom && d < radioMerc;
            const clave = `${id}|${alto ? 'A' : 'B'}`;
            let entrada = this._mallas.get(clave);
            if (entrada) {
                this._mallas.delete(clave);
                this._mallas.set(clave, entrada);
                usadas.add(clave);
            } else if (performance.now() - t0 < PRESUPUESTO_MS) {
                entrada = this._crearMalla(props, mc, alto);
                if (!entrada) continue;
                this._mallas.set(clave, entrada);
                usadas.add(clave);
            } else {
                // Sin tiempo en esta tanda: mientras, la del otro detalle si ya
                // existe (mejor un puente simple que un hueco).
                faltan = true;
                const otra = `${id}|${alto ? 'B' : 'A'}`;
                entrada = this._mallas.get(otra);
                if (!entrada) continue;
                usadas.add(otra);
            }
            entrada.mesh.position.set((mc.x - this._origen.x) / this._escala, 0, (mc.y - this._origen.y) / this._escala);
            this._root.add(entrada.mesh);
        }
        for (const [clave, entrada] of this._mallas) {
            if (this._mallas.size <= TOPE_MALLAS) break;
            if (usadas.has(clave)) continue;
            entrada.mesh.geometry.dispose();
            this._mallas.delete(clave);
        }
        if (faltan) this._tanda = setTimeout(() => this._colocar(), 16);
        map.triggerRepaint();
    }

    _crearMalla(props, mc, alto) {
        const escalaAncla = mc.meterInMercatorCoordinateUnits();
        const aLocal = (lng, lat) => {
            const m = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            return [(m.x - mc.x) / escalaAncla, (m.y - mc.y) / escalaAncla];
        };
        const datos = construirPuente(props, aLocal, this._paleta, alto);
        if (!datos) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(datos.posiciones, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(datos.normales, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(datos.colores, 3));
        const verticesTablero = datos.triangulosTablero * 3;
        geo.addGroup(0, verticesTablero, 1);
        geo.addGroup(verticesTablero, datos.posiciones.length / 3 - verticesTablero, 0);
        const mesh = new THREE.Mesh(geo, [this._material, this._materialTablero]);
        mesh.frustumCulled = false; // esta cámara no tiene view matrix real (ver arbolesCapa3d.js)
        return { mesh, mc };
    }

    /** Triángulos a la vista (para el log de rendimiento y las pruebas). */
    triangulos() {
        let n = 0;
        for (const m of this._root?.children ?? []) n += m.geometry.attributes.position.count / 3;
        return n;
    }

    /** Pitch de la cámara → destino de volumen (0..1), misma curva que
     *  árboles/edificios. Anima el achatado con un lerp por rAF. */
    ajustarVolumen(pitch) {
        const destino = Math.min(1, Math.max(0,
            (pitch - PITCH_SIN_VOLUMEN) / (PITCH_VOLUMEN_PLENO - PITCH_SIN_VOLUMEN)));
        if (destino === this._volumenDestino) return;
        this._volumenDestino = destino;
        cancelAnimationFrame(this._volAnim);
        const desde = this._volumen;
        const dur = destino > desde ? 500 : 280;
        const t0 = performance.now();
        const paso = () => {
            const q = Math.min(1, (performance.now() - t0) / dur);
            this._volumen = desde + (destino - desde) * (1 - (1 - q) ** 3);
            this.map?.triggerRepaint();
            if (q < 1) this._volAnim = requestAnimationFrame(paso);
        };
        paso();
    }

    setVisible(v) {
        if (v === this._visible) return;
        this._visible = v;
        if (v) {
            this._repoblar();
            // Al entrar a Ciudad 3D la fuente puede no tener teselas todavía:
            // `sourcedata` cubre su llegada, esto el primer encuadre quieto.
            this.map?.once('idle', this._alQuedarQuieto);
        } else {
            clearTimeout(this._tanda);
            this._root?.clear();
        }
        this.map?.triggerRepaint();
    }

    onRemove() {
        cancelAnimationFrame(this._volAnim);
        this._quitada = true;
        this._cancelarRebote?.();
        this.map?.off('idle', this._alQuedarQuieto);
        this.map?.off('moveend', this._alMoverse);
        this.map?.off('sourcedata', this._alLlegarDatos);
        for (const { mesh } of this._mallas.values()) mesh.geometry.dispose();
        this._mallas.clear();
        this._material?.dispose();
        this._materialTablero?.dispose();
        soltarRenderer(this.renderer, this);
    }

    render(gl, options) {
        if (!this.renderer || !this._origen || !this._visible) return;
        if (this._root.children.length === 0) return;
        if (!precalentada(this.map, this.renderer, this.scene, this.camera)) return;
        // Achatado hacia el suelo en picado: la Y del grupo entero (la base
        // de todo puente está en y = 0, así que baja hacia el suelo).
        this._root.scale.y = ACHATADO_MIN + (1 - ACHATADO_MIN) * this._volumen;
        const esc = this._escala;
        this.camera.projectionMatrix = new THREE.Matrix4()
            .fromArray(options.defaultProjectionData.mainMatrix)
            .multiply(new THREE.Matrix4().makeTranslation(this._origen.x, this._origen.y, this._origen.z))
            .multiply(new THREE.Matrix4().makeScale(esc, -esc, esc))
            .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        ojoDe(this.camera); // para el borde de luz
        // Como árboles, riego y cultivos: al MOVER la cámara se pintan a la escala del gobernador y se pegan con su
        // profundidad (dibujoABaja.js); quietos, nítidos, y se precompila la variante «a baja» de lo nuevo.
        const v = this.map.__velocidadPx ?? 0;
        this._aBaja = enMovimiento.escala < 1 && (this._aBaja ? v > 0.5 : v > 1.5);
        if (this._aBaja) dibujarABaja(this.renderer, gl, enMovimiento.escala, () => this.renderer.render(this.scene, this.camera));
        else {
            this.renderer.resetState();
            this.renderer.render(this.scene, this.camera);
            if (v < 0.3) precompilarABaja(this.renderer, gl, this.scene, this.camera);
        }
    }
}
