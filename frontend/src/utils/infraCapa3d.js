// Infraestructura vertical (antenas, torres de agua, silos, tanques) como
// geometría 3D procedural — NO un `fill-extrusion` (una caja gris no se
// parece a una antena). El dato de Overture es solo un punto + una clase
// (backend/scripts/infraestructura_overture.py); aquí se le pone encima una
// silueta reconocible construida con primitivas de Three.js, igual que los
// árboles (utils/arbolesCapa3d.js) son geometría y no un campo de alturas.
// Reportado: "la antena 3d... no son los modelos exactos, se ve muy
// maqueta" → un modelo genérico bien hecho lee mejor que un bloque.
//
// Mismo enganche con MapLibre ya pagado en arbolesCapa3d.js/lluviaCapa3d.js
// (origen local en metros, `options.defaultProjectionData.mainMatrix`,
// `frustumCulled = false`, la Y de la escala NEGADA) — se copia tal cual
// porque es del acople con la cámara de MapLibre, no de qué se dibuja.
//
// "Leyes del motor": en picado (pitch bajo, vista de pájaro) el volumen se
// ACHATA hacia el suelo hacia `ACHATADO_MIN` de su alto, con la MISMA
// fórmula y constantes que usan árboles y edificios
// (PITCH_SIN_VOLUMEN/PITCH_VOLUMEN_PLENO, data/arbolesAjustes.js) — así una
// antena de pie se "acuesta" a 2D cuando miras desde arriba, igual que todo
// lo demás de la escena.
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { PITCH_SIN_VOLUMEN, PITCH_VOLUMEN_PLENO } from '../data/arbolesAjustes';

const FUENTE = 'ciudad3d-infraestructura-fuente';
const CAPA_VECT = 'infraestructura';

// Alto real aproximado por clase (m) — respaldo cuando el dato no trae
// `height`. Mismos valores que tenía el `fill-extrusion` que esto sustituye.
const ALTO_M = {
    water_tower: 12, silo: 11, storage_tank: 6, communication_tower: 30,
};
const ALTO_DEFECTO = 10;

// Ninguna infraestructura vertical se modela en 3D — pedido explícito:
// "solo deja puentes, lo demás pura insignia" (los puentes tienen su
// propia capa aparte, `ciudad3d-puentes-volumen` en MapView.jsx, y no
// pasan por aquí). Antena, torre de agua, silo y tanque se quedan con su
// ícono (utils/poiIconos.js, `GRUPOS_INFRAESTRUCTURA`), que ya se dibuja
// aparte y no depende de esta capa — así que este conjunto vacío deja la
// capa entera sin nada que construir, a propósito.
const CLASES_CON_MODELO_3D = new Set();

// Ancho aproximado por clase (m) — la geometría unitaria es ~1 m de ancho,
// así que este número ES el ancho final. Sin él, escalar XZ por el ALTO
// dejaba una antena de 30 m tan ancha como alta.
const ANCHO_M = {
    water_tower: 10, silo: 6, storage_tank: 9, communication_tower: 8,
};
const ANCHO_DEFECTO = 7;

// En vista de pájaro el volumen no desaparece del todo: queda esta fracción
// de su alto pegada al suelo (mismo criterio que VOLUMEN_ALTURA_MIN de los
// árboles, arbolesCapa3d.js).
const ACHATADO_MIN = 0.22;

/** [lng,lat] del centroide del anillo exterior — Point, Polygon o
 *  MultiPolygon. `[undefined]` si la geometría no sirve. */
function centroide(geom) {
    if (!geom) return [undefined];
    if (geom.type === 'Point') return geom.coordinates;
    const anillo = geom.type === 'Polygon' ? geom.coordinates[0]
        : geom.type === 'MultiPolygon' ? geom.coordinates[0]?.[0]
            : null;
    if (!anillo || !anillo.length) return [undefined];
    let sx = 0; let sy = 0;
    for (const [x, y] of anillo) { sx += x; sy += y; }
    return [sx / anillo.length, sy / anillo.length];
}

// ── Geometría por clase, construida UNA vez ────────────────────────────────
// Cada una es un Group con la base en Y=0 y ALTO 1 (se escala luego al alto
// real en metros). Pocas primitivas: la silueta, no el detalle.
let _geoms = null;
function geometrias(colorCuerpo) {
    if (_geoms) return _geoms;
    const metal = new THREE.MeshLambertMaterial({ color: new THREE.Color(colorCuerpo) });
    const oscuro = new THREE.MeshLambertMaterial({ color: new THREE.Color(colorCuerpo).multiplyScalar(0.6) });

    // Antena de telefonía: lo que hace que una torre se LEA como celosía y
    // no como un poste es el arriostrado diagonal — sin eso, a distancia de
    // mapa cualquier mástil es una caja. Cuatro montantes finos en las
    // esquinas + tres tramos de cruces en X + plataforma con paneles arriba.
    const antena = new THREE.Group();
    const R = 0.12; // medio ancho de la torre en unidades locales
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const montante = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 1, 5), metal);
        montante.position.set(sx * R * 0.7, 0.5, sz * R * 0.7);
        antena.add(montante);
    }
    for (const y of [0.18, 0.46, 0.74]) {
        for (const lado of [0, 1, 2, 3]) {
            const cruz = new THREE.Mesh(new THREE.BoxGeometry(R * 2.0, 0.012, 0.012), oscuro);
            cruz.position.y = y;
            cruz.rotation.y = (lado * Math.PI) / 2;
            cruz.rotation.z = 0.5;
            const off = lado % 2 ? [0, 0, R * 0.7] : [R * 0.7, 0, 0];
            cruz.position.x = off[0]; cruz.position.z = off[2];
            antena.add(cruz);
            const cruz2 = cruz.clone(); cruz2.rotation.z = -0.5; antena.add(cruz2);
        }
    }
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.6, R * 1.6, 0.03, 3), metal);
    plat.position.y = 0.98; antena.add(plat);
    for (const a of [0, 1, 2]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.02), oscuro);
        panel.position.set(Math.cos(a * 2.1) * R * 1.6, 1.0, Math.sin(a * 2.1) * R * 1.6);
        panel.lookAt(0, 1.0, 0);
        antena.add(panel);
    }
    const latigo = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), oscuro);
    latigo.position.y = 1.12; antena.add(latigo);

    // Torre de agua: pedestal afinado + tanque ancho + techo cónico.
    const torre = new THREE.Group();
    const pie = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.66, 8), metal);
    pie.position.y = 0.33; torre.add(pie);
    const tanque = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.3, 14), metal);
    tanque.position.y = 0.8; torre.add(tanque);
    const techo = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.16, 14), oscuro);
    techo.position.y = 1.03; torre.add(techo);

    // Silo: cilindro alto + media esfera de tapa.
    const silo = new THREE.Group();
    const cuerpo = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.9, 16), metal);
    cuerpo.position.y = 0.45; silo.add(cuerpo);
    const tapa = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), oscuro);
    tapa.position.y = 0.9; silo.add(tapa);

    // Tanque de almacenamiento: cilindro bajo y ancho + tapa plana.
    const tanquePlano = new THREE.Group();
    const td = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.82, 18), metal);
    td.position.y = 0.41; tanquePlano.add(td);
    const tt = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 18), oscuro);
    tt.position.y = 0.84; tanquePlano.add(tt);

    _geoms = {
        communication_tower: antena, water_tower: torre, silo, storage_tank: tanquePlano,
        _default: torre,
    };
    return _geoms;
}

export class CapaInfra3D {
    constructor() {
        this.id = 'ciudad3d-infraestructura-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._visible = false;
        this._volumen = 1;       // 1 = 3D pleno, 0 = achatado
        this._volumenDestino = 1;
        this._puntos = [];
    }

    onAdd(map, gl) {
        this.map = map;
        this._gl = gl;
        this._construir(gl);
        this._alMoverse = () => { if (this._visible) this._repoblar(); };
        map.on('moveend', this._alMoverse);
        const canvas = map.getCanvas();
        this._onLost = (e) => e.preventDefault();
        this._onRestored = () => { this._construir(this._gl); if (this._visible) this._repoblar(); };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
    }

    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
        const sol = new THREE.DirectionalLight(0xffffff, 0.9);
        sol.position.set(-0.6, 1, -0.3);
        this.scene.add(sol);
        this._root = new THREE.Group();
        this._root.frustumCulled = false; // esta cámara no tiene view matrix real (ver arbolesCapa3d.js)
        this.scene.add(this._root);
        this.renderer = new THREE.WebGLRenderer({ canvas: this.map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
    }

    /** Relee los puntos de infraestructura a la vista y arma un modelo por
     *  cada uno. `querySourceFeatures` puede repetir un punto (partido entre
     *  tiles): se deduplica por coordenada redondeada. Cuenta baja (413 en
     *  toda la península, un puñado por ciudad) — un Mesh por punto, sin
     *  instancing. */
    _repoblar() {
        const map = this.map;
        if (!map.getSource(FUENTE)) return;
        const centro = map.getCenter();
        this._origen = MercatorCoordinate.fromLngLat({ lng: centro.lng, lat: centro.lat }, 0);
        this._escala = this._origen.meterInMercatorCoordinateUnits();

        let feats;
        try {
            feats = map.querySourceFeatures(FUENTE, { sourceLayer: CAPA_VECT });
        } catch { return; }
        if (!feats?.length) { this._root.clear(); return; }

        const vistos = new Set();
        this._root.clear();
        const geoms = geometrias(this._colorCuerpo || '#5b6b73');
        for (const f of feats) {
            // El dato de infraestructura es POLÍGONO (huella real de Overture
            // o un octágono sintético — infraestructura_overture.py), no un
            // punto. Se coloca el modelo en el centroide del anillo exterior.
            const clase = f.properties?.class;
            if (!CLASES_CON_MODELO_3D.has(clase)) continue;

            const [lng, lat] = centroide(f.geometry);
            if (lng === undefined) continue;
            const clave = `${lng.toFixed(6)},${lat.toFixed(6)}`;
            if (vistos.has(clave)) continue;
            vistos.add(clave);

            const base = (geoms[clase] || geoms._default).clone();
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            const ex = (mc.x - this._origen.x) / this._escala;
            const ez = (mc.y - this._origen.y) / this._escala;
            const suelo = map.queryTerrainElevation
                ? (map.queryTerrainElevation({ lng, lat }, { exaggerated: true }) ?? 0)
                : 0;
            const alto = Number(f.properties?.height) || ALTO_M[clase] || ALTO_DEFECTO;
            const ancho = ANCHO_M[clase] || ANCHO_DEFECTO;
            base.position.set(ex, suelo, ez);
            base.scale.set(ancho, alto, ancho);
            base.userData.alto = alto;
            this._root.add(base);
        }
        map.triggerRepaint();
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
            // Al entrar a Ciudad 3D la fuente de vectores puede no haber
            // cargado todavía — `_repoblar` no encontraría nada. `moveend`
            // cubre movimientos posteriores; esto cubre el primer encuadre
            // sin mover.
            this.map?.once('idle', () => { if (this._visible) this._repoblar(); });
        } else {
            this._root?.clear();
        }
        this.map?.triggerRepaint();
    }

    onRemove() {
        cancelAnimationFrame(this._volAnim);
        if (this._alMoverse) this.map?.off('moveend', this._alMoverse);
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this.renderer?.dispose?.();
    }

    render(gl, options) {
        if (!this.renderer || !this._origen || !this._visible) return;
        if (this._root.children.length === 0) return;

        // Achatado hacia el suelo: escala Y del modelo entero hacia
        // ACHATADO_MIN en picado (ver cabecera). XZ intactos.
        const fy = ACHATADO_MIN + (1 - ACHATADO_MIN) * this._volumen;
        for (const m of this._root.children) {
            m.scale.y = m.userData.alto * fy;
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
