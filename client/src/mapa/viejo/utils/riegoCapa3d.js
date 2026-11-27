// Tuberías, cintas de goteo y cableado del riego, en 3D.
//
// Reportado: "con esto nuevo que metiste se pierden las tuberías, y los árboles
// según el ángulo tapan la tubería o viceversa". Iban como capas `line` de
// MapLibre: planas y SIN profundidad, dibujadas antes que todo lo 3D. Los
// cultivos a escala (utils/cultivosCapa3d.js) se levantan encima y las tapaban
// enteras; los árboles, según la cámara, a veces sí y a veces no.
//
// Ahora van como TUBOS 3D instanciados (tubosRiego.js): opacos, con su profundidad y con el agua
// corriendo. La pasada «rayos X» (lo tapado, atenuado, con depthFunc >) se quitó: pintaba las
// cintas ENCIMA de las copas (reportado con capturas).
//
// Mismo esquema que el resto de capas Three.js: origen local, matriz de
// MapLibre en cada cuadro, recursos recreados al restaurar el contexto.
import { rendererDe, soltarRenderer, proyectarCamara } from '../../rendererCompartido.js';
import { dibujarABaja, enMovimiento, precompilarABaja } from '../../dibujoABaja.js';
import { precalentada } from '../../precalentar.js';
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';
import { perfEvento } from './perfLog';
import { lineasDeRiego } from './riegoLineas';
import { tubosDe, TUBOS } from './tubosRiego';
import { piezasDelTrazado } from './equipoPiezas';
import { modeloRecinto } from './equipoMallas';
import { estiloVisual, onCambioEstiloVisual } from './estiloVisual';
import { modeloDePieza, discosMojados, goteros, chorros, marcasAspersor, barridosMojados, girarBarridos, soltarModelo, ajustarAlZoom, soltarTexturasEquipo, aspersores as loteAspersores, VUELO_S, GIRO_RAD_S } from './equipoModelos3d';
import { goterosAlineados } from './goterosAlineados';
import { GOTEROS_MAX } from './capacidadDispositivo';
import { gobierno } from '../../gobernador.js';
import { perfilDeCultivo } from './cultivosSurcos';
import { lucesDeEscena, ojoDe, resorte, estirar, aplaston, DURACION_RESORTE_S } from '../../estilo3d.js';
import { pedirLatido, ambienteDelCuadro } from '../../latidoAmbiente.js';

// Lo que sigue sin tarjeta en el estilo «Ilustrado» (recinto, goteros) usa el acabado natural.

// Lo transparente que no escribe profundidad (agua, discos mojados, manchas, marcas) va en la capa 1
// de three: al moverse NO entra al búfer a baja resolución (mapa/dibujoABaja.js lo pegaría con
// depthFunc ALWAYS, encima de árboles y edificios: «al moverme se ponen todas las capas raras»), se
// pinta después, a resolución completa y contra la profundidad ya escrita.
const CAPA_TRANSPARENTE = 1;
const _centro = new THREE.Vector3();
const MOV_REDUCIDO = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;

// El agua SIEMPRE corre mientras haya aspersores en pantalla y de cerca (pedido: «que siempre esté
// prendido, a menos que llueva»). Cada latido repinta el mapa ENTERO, así que el ritmo baja en reposo:
//  - hasta AGUA_EN_REPOSO_MS tras mover el mapa, a 30 cuadros por segundo;
//  - luego a AGUA_CPS_REPOSO (se ve correr igual, a ~40 % del costo), sin apagarse nunca por reposo.
// Se apaga, con rampa, por lluvia o con el interruptor «Riego» de la ficha (`fijarEncendido`); y se
// queda quieta con la pestaña oculta o movimiento reducido.
const AGUA_EN_REPOSO_MS = 4000;
const ZOOM_MIN_CHORROS = 17.3;
const AGUA_CPS_REPOSO = 12;
// Cuadros por segundo del agua según la distancia (pedido: «de lejos pueden ir a pocos fps»): de lejos
// el chorro mide unos píxeles y 8 cps se ven igual de vivos; solo de cerca vale la pena más.
// × ritmo del gobernador (gobernador.js): con el equipo ahogado, el agua late más despacio (menos cálculo).
// Nunca 0 por estar quieto ni por el equipo (pedido: «siempre deben estar activos a menos que los apague»): si el
// equipo se ahoga, el gobernador solo los anima más despacio (`ritmo`).
const aguaCps = (zoom, reciente) => (zoom >= 19 ? (reciente ? 30 : 15) : zoom >= 18 ? AGUA_CPS_REPOSO : 8) * gobierno.ritmo;

export class CapaRiego3D {
    /** `encendido`: el interruptor «Riego» de la ficha (Preferencias del aparato, `mapaRiego`). */
    constructor({ encendido = true } = {}) {
        this.id = 'riego-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._datos = null;
        this._piezas3d = [];
        this._firma = null;
        // El ojo de la cámara en coordenadas de la escena, reutilizado en cada cuadro.
        this._ojo = new THREE.Vector3();
        // Qué grupos se ven (el filtro del hub, ver MapView.jsx). Ausente =
        // visible: el filtro solo APAGA lo que se le pide.
        this._visibles = {};
        // Pausa por lluvia: 1 = regando, 0 = parado. `_encendido` sigue a
        // la meta poco a poco (el chorro pierde presión, la bomba frena).
        // Apagado desde la ficha: arranca ya apagado (sin rampa al cargar).
        this._apagado = !encendido;
        this._encendido = encendido ? 1 : 0;
        this._metaEncendido = this._encendido;
        this._tEncendido = null;
    }

    /** El interruptor «Riego» de la ficha: apaga o enciende el agua de TODAS las parcelas, con rampa. */
    fijarEncendido(si) {
        if (!si === this._apagado) return;
        this._apagado = !si;
        this._ponerMeta();
    }

    /** Lo que llueve sobre el equipo (0..1, del cielo: utils/cieloCapa.js::
     *  lluviaEn). Con lluvia de verdad, el riego se pone en PAUSA —como un
     *  controlador con sensor de lluvia— y vuelve al escampar. */
    fijarLluvia(lluvia) {
        // Histéresis: ni se apaga con una llovizna que va y viene, ni vuelve
        // a arrancar a media lluvia.
        const porLluvia = this._porLluvia ? lluvia >= 0.08 : lluvia > 0.2;
        if (porLluvia === Boolean(this._porLluvia)) return;
        this._porLluvia = porLluvia;
        this._ponerMeta();
    }

    /** Se apaga si llueve o si se apagó desde la ficha. */
    _ponerMeta() {
        const meta = this._porLluvia || this._apagado ? 0 : 1;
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
        if (t === 'aspersor' || t === 'disco' || t === 'chorro' || t === 'barrido' || t === 'marca') return 'aspersores';
        if (t === 'gotero') return 'goteros';
        if (t === 'tubo') return { cinta: 'cinta', cable: 'cable' }[obj.userData.clave] ?? 'tuberia';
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
                obj.userData.lote.forEach((a, i) => candidatos.push({ obj, i, props: a.props, lngLat: a.lngLat, caja: (c) => obj.userData.cajaDe(i, c) }));
                continue;
            }
            if (!obj.userData?.props) continue;
            candidatos.push({ obj, i: -1, props: obj.userData.props, lngLat: obj.userData.lngLat, caja: (c) => { obj.updateMatrixWorld(true); return c.setFromObject(obj); } });
        }
        for (const { obj, i: indice, props, lngLat, caja: cajaDe } of candidatos) {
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
                mejor = { d, w: wMin, props, lngLat, obj, i: indice };
            }
        }
        return mejor ? { props: mejor.props, lngLat: mejor.lngLat, obj: mejor.obj, i: mejor.i } : null;
    }

    /** La pieza que se tocó (lo que devolvió `piezaEn`) da un aplastón y rebota (~0.45 s, el resorte
     *  común: mapa/estilo3d.js). Solo los cuadros de esa animación. */
    rebotar(pieza) {
        if (!pieza?.obj) return;
        this._anim = (this._anim ?? []).filter((a) => !(a.obj === pieza.obj && a.i === pieza.i));
        this._anim.push({ obj: pieza.obj, i: pieza.i ?? -1, tipo: 'toque', t0: null, retraso: 0 });
        this.map?.triggerRepaint();
    }

    /** Aplica las animaciones de resorte de este cuadro; devuelve cómo deshacer las escalas tras pintar. */
    _animarPiezas() {
        if (!this._anim?.length) return null;
        const ahora = performance.now();
        const deshacer = [];
        let lote = null;
        this._anim = this._anim.filter((a) => {
            a.t0 ??= ahora;
            const t = (ahora - a.t0) / 1000 - a.retraso;
            const fin = t >= DURACION_RESORTE_S;
            let [xz, y] = fin ? [1, 1] : a.tipo === 'toque' ? aplaston(t) : estirar(...resorte(t));
            if (a.tipo === 'nacer' && t <= 0) { xz = 1e-3; y = 1e-3; }
            if (a.i >= 0) { a.obj.userData.deformar?.(a.i, xz, y); lote = a.obj; } else if (!fin) {
                deshacer.push([a.obj, a.obj.scale.x, a.obj.scale.y, a.obj.scale.z]);
                a.obj.scale.set(a.obj.scale.x * Math.max(1e-3, xz), a.obj.scale.y * Math.max(1e-3, y), a.obj.scale.z * Math.max(1e-3, xz));
            }
            return !fin;
        });
        lote?.userData.recolocar?.();
        if (this._anim.length) this.map.triggerRepaint();
        return deshacer;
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
        // Última vez que alguien movió el mapa: el agua late a 30 cps hasta AGUA_EN_REPOSO_MS después.
        this._movido = performance.now();
        this._alMover = () => { this._movido = performance.now(); };
        map.on('move', this._alMover);
        // Tocar sin arrastrar tampoco mueve el mapa: despierta el agua dormida (gama baja).
        this._alTocar = () => { this._movido = performance.now(); this.map?.triggerRepaint(); };
        map.on('mousedown', this._alTocar);
        map.on('touchstart', this._alTocar);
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
        pedirLatido(this.map, 'agua', 0);
        this.map?.off('move', this._alMover);
        this.map?.off('mousedown', this._alTocar);
        this.map?.off('touchstart', this._alTocar);
        this._quitarEstilo?.();
        // Las texturas de los carteles se comparten entre piezas y sobreviven
        // a un `_soltar()`; al quitar la capa sí se van.
        soltarTexturasEquipo();
        const canvas = this.map?.getCanvas();
        canvas?.removeEventListener('webglcontextlost', this._onLost);
        canvas?.removeEventListener('webglcontextrestored', this._onRestored);
        this._soltar();
        soltarRenderer(this.renderer, this);
    }

    _construir(gl) {
        this.camera = new THREE.Camera();
        this.camera.layers.enableAll(); // quieta ve las dos capas (ver CAPA_TRANSPARENTE)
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
        // La luz única de todo lo 3D (mapa/estilo3d.js): cielo, suelo y el sol del noroeste.
        for (const luz of lucesDeEscena()) this.scene.add(luz);
        // La luz alumbra en las dos pasadas (three solo junta las luces de las capas que pinta).
        for (const o of this.scene.children) o.layers.enableAll();
        this.renderer = rendererDe(this.map, gl, this); // uno por mapa, compartido (mapa/rendererCompartido.js)
    }

    _soltar() {
        this._forzarCam = true;
        for (const g of this._piezas3d ?? []) {
            this.scene?.remove(g);
            soltarModelo(g);
        }
        this._piezas3d = [];
        this._chorros = null;
        this._marcas = null;
        this._cabezal = null;
        this._barridos = null;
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
        if (!primera) { this._dibujado = false; this.map?.triggerRepaint(); return; }
        const o = MercatorCoordinate.fromLngLat({ lng: primera[0], lat: primera[1] }, 0);
        this._origen = o;
        this._escala = o.meterInMercatorCoordinateUnits();
        const local = ([lng, lat]) => {
            const mc = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
            return [(mc.x - o.x) / this._escala, (mc.y - o.y) / this._escala];
        };
        let tramos = 0;
        for (const clave of ['cinta', 'manguera', 'tuberia', 'tuberiaSupuesta', 'cable']) {
            const g = tubosDe(lineas[clave], local, clave, estiloVisual());
            if (!g) continue;
            for (const l of lineas[clave]) tramos += l.length - 1;
            this.scene.add(g);
            this._piezas3d.push(g);
        }
        this._construirPiezas(datos, local);
        // Lo transparente, a su capa (ver CAPA_TRANSPARENTE).
        this.scene.traverse((x) => {
            const m = x.material;
            if (m && !Array.isArray(m) && m.transparent && !m.depthWrite) x.layers.set(CAPA_TRANSPARENTE);
        });
        this._porCompilar = true; // ver precompilarABaja en render
        // Aparece de golpe solo la PRIMERA vez (ver render): si ya se veía, cambiar de parcelas no
        // la esconde mientras los árboles se aplastan.
        this._esperarAplastado = !this._dibujado;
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
            // Estático y a escala real: three lo descarta solo cuando cae fuera de la vista (con la
            // carga por radio, los recintos de las otras parcelas casi nunca están en pantalla).
            this.scene.add(recinto);
            this._piezas3d.push(recinto);
        }
        // Hacia dónde mira el arreglo: su FRENTE (el borde bajo, por donde
        // salen los cables) apunta al pozo, que es la dirección en la que
        // el backend tendió el circuito (`_direccion_hacia_fuera`). Fijo en
        // el terreno: al rodearlo se ve el canto y la espalda.
        // SIMDES (client): cada arreglo mira a la bomba de SU parcela y SU zona. Antes todos miraban a la
        // PRIMERA bomba de la lista: con dos zonas (o dos parcelas) el de la segunda quedaba de espaldas.
        const bombas = piezas.filter((p) => p.tipo === 'bomba').map((b) => ({ xz: local(b.lngLat), parcela: b.props?.parcela, zona: b.props?.zona_numero ?? 1 }));
        const bombaDe = (pieza, x, z) => {
            const suyas = bombas.filter((b) => b.parcela === pieza.props?.parcela && b.zona === (pieza.props?.zona_numero ?? 1));
            const lista = suyas.length ? suyas : bombas;
            let mejor = null, d = Infinity;
            for (const b of lista) { const e = Math.hypot(b.xz[0] - x, b.xz[1] - z); if (e < d) { d = e; mejor = b.xz; } }
            return mejor;
        };
        const aspersores = [];
        const discos = [];
        const barridos = [];
        // Dónde hay agua que se mueve (lng/lat de cada aspersor): el latido solo corre si alguno cae
        // EN PANTALLA (con la carga por radio hay chorros «visibles» de parcelas fuera de la vista).
        this._puntosAgua = piezas.filter((p) => p.tipo === 'aspersor').map((p) => p.lngLat);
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
            // (Todos juntos, instanciados, al final del bucle: ver
            // equipoModelos3d.js::discosMojados.)
            if (pieza.tipo === 'aspersor' && pieza.radio) {
                // La franja que se está mojando ahora, girando con el chorro.
                // Mismo índice que el chorro (solo los que mojan, ver `chorros`).
                const fase = (aspersores.filter((a) => a.radio > 0).length * 2.399963) % (Math.PI * 2);
                discos.push({ x, y: altoCultivo + 0.05, z, radio: pieza.radio });
                barridos.push({ x, y: altoCultivo + 0.07, z, radio: pieza.radio, fase });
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
            const bombaXZ = modelo.userData.fijo ? bombaDe(pieza, x, z) : null;
            if (bombaXZ) {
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
        const mojado = discosMojados(discos);
        if (mojado) { this.scene.add(mojado); this._piezas3d.push(mojado); }
        this._barridos = barridosMojados(barridos);
        if (this._barridos) { this.scene.add(this._barridos); this._piezas3d.push(this._barridos); }
        const lote = loteAspersores(aspersores, estiloVisual());
        this._cabezal = lote;
        if (lote) {
            this.scene.add(lote);
            this._piezas3d.push(lote);
        }
        // ── Entrada con resorte (mapa/estilo3d.js) ───────────────────────
        // Solo lo NUEVO (otra parcela que entra, un trazado recién calculado): cambiar de tema o volver
        // a armar lo mismo no rebota nada. Cada pieza crece desde el suelo con su aplastar y estirar;
        // los aspersores, en ola. Son pocos objetos: la escala va en su matriz, en la CPU.
        const claves = new Set();
        const previas = this._clavesPiezas ?? new Set();
        const anim = [];
        for (const obj of this._piezas3d) {
            const t = obj.userData?.tipo;
            if (t !== 'bomba' && t !== 'controlador' && t !== 'estructura' && t !== 'recinto') continue;
            const pos = obj.userData.lngLat ?? [obj.position.x, obj.position.z];
            const k = `${t}|${pos.join(',')}`;
            claves.add(k);
            if (!previas.has(k)) anim.push({ obj, i: -1, tipo: 'nacer', t0: null, retraso: anim.length * 0.06 });
        }
        aspersores.forEach((a, i) => {
            const k = `aspersor|${a.lngLat.join(',')}`;
            claves.add(k);
            if (lote && !previas.has(k)) anim.push({ obj: lote, i, tipo: 'nacer', t0: null, retraso: Math.min(0.3, i * 0.025) });
        });
        this._clavesPiezas = claves;
        this._anim = anim;
        // El agua sale de la punta de la boquilla (su altura la sabe el modelo).
        const conCabeza = aspersores.map((a) => ({ ...a, yCabeza: a.y + (lote?.userData.altoCabezalM ?? 0.4) }));
        const agua = chorros(conCabeza, estiloVisual());
        // De lejos, donde el modelo ya no puede crecer más, queda una marca fija en píxeles.
        this._marcas = marcasAspersor(conCabeza);
        if (this._marcas) { this.scene.add(this._marcas); this._piezas3d.push(this._marcas); }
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
        // Un gotero de cada dos reales (el paso de 2 m era del sprite plano: de cerca se veía uno cada
        // siete y no se leía el ritmo de la cinta). Con techo: de cerca son miles de instancias; de
        // lejos se diezman en pantalla (equipoModelos3d.js::ajustarGoteros).
        const puntos = goterosAlineados(datos?.emisores, { separacionM: sep, pasoMinM: Math.max(0.5, (sep || 0.3) * 2), maxPuntos: GOTEROS_MAX });
        if (puntos.features.length) {
            const xz = puntos.features.map((f) => local(f.geometry.coordinates));
            // Hacia dónde corre la cinta en cada gotero (el vecino a una separación): el gotero es una
            // cuenta alargada A LO LARGO de la cinta, no un botón.
            const s0 = puntos.paso?.metros || sep || 0.3; // entre los puntos que se dibujan
            const angulos = xz.map((q, i) => {
                const r = xz[i + 1] && Math.hypot(xz[i + 1][0] - q[0], xz[i + 1][1] - q[1]) < s0 * 4.5 ? xz[i + 1] : xz[i - 1];
                if (!r) return 0;
                const sg = r === xz[i + 1] ? 1 : -1;
                return Math.atan2(-(r[1] - q[1]) * sg, (r[0] - q[0]) * sg);
            });
            const malla = goteros(xz, TUBOS.cinta, s0, estiloVisual(), angulos);
            if (malla) {
                malla.frustumCulled = false;
                this.scene.add(malla);
                this._piezas3d.push(malla);
            }
        }
    }

    render(gl, options) {
        if (!this._piezas3d?.length || !this.renderer || !this._origen) return;
        // ── PRIMERO se aplanan los árboles, LUEGO aparece esto ──────────
        //
        // Reportado: "parpadea mucho; que primero aplane y luego cargue lo
        // demás". Al elegirse una parcela, su geometría llegaba en el mismo
        // cuadro en que los árboles EMPEZABAN a aplanarse (340 ms de rampa):
        // durante ese tramo se veía debajo del bosque y luego "saltaba"
        // arriba. Mientras la capa de árboles siga en su rampa, esta no se
        // dibuja; en cuanto termina, aparece de una sobre el suelo ya limpio.
        // Solo la PRIMERA aparición: con el riego ya a la vista, entrar o salir otra parcela del radio
        // (MapaVivo) no lo esconde 340 ms (se veía como «los aspersores desaparecen»).
        if (this._esperarAplastado && this.map.getLayer('arboles-3d')?.implementation?._animandoAplastado?.()) {
            this.map.triggerRepaint();
            return;
        }
        this._esperarAplastado = false;
        this._dibujado = true;
        const zoom = this.map.getZoom();
        const razon = this.map.getPixelRatio?.() ?? 1;
        const vis = this._visibles;
        const esc = this._escala;
        proyectarCamara(this.camera, options.defaultProjectionData.mainMatrix, this._origen, esc);
        // ¿Cambió la cámara (o el zoom, la razón de píxeles)? Si no, ni ajuste al zoom ni culling ni LOD:
        // 0 trabajo por cuadro, solo lo que anima (el agua).
        const pe = this.camera.projectionMatrix.elements;
        const prev = (this._matPrev ??= new Float64Array(18));
        let camCambio = this._forzarCam !== false || prev[16] !== zoom || prev[17] !== razon;
        for (let k = 0; k < 16 && !camCambio; k++) if (prev[k] !== pe[k]) camCambio = true;
        if (camCambio) { for (let k = 0; k < 16; k++) prev[k] = pe[k]; prev[16] = zoom; prev[17] = razon; this._forzarCam = false; }
        // Cada cuadro: los carteles encaran a la cámara (en los dos ejes)
        // y todo respeta su MÍNIMO en píxeles — continuo con el
        // zoom, sin esperar a que MapLibre maquete nada. Ver
        // utils/equipoModelos3d.js::ajustarAlZoom.
        if (this._piezas3d?.length) {
            // El ojo: la columna z de la inversa de la proyección (sin crear objetos por cuadro).
            // El ojo, también para el borde de luz común (mapa/estilo3d.js); y la inercia del cuadro.
            this._ojo.copy(ojoDe(this.camera));
            ambienteDelCuadro(this.map);
            const lat = this.map.getCenter().lat;
            // Metros por píxel CSS, no por píxel del lienzo: `MIN_PX` es un
            // tamaño que se toca con el dedo, y un dedo mide lo mismo en
            // cualquier pantalla. Dividido por `razon` (píxeles físicos), en
            // un teléfono con DPR 3 los 42 px quedaban en 14 px de pantalla
            // — "la bomba y el controlador se ven demasiado pequeños en
            // móviles", reportado.
            const mPorPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
            if (camCambio) ajustarAlZoom(this._piezas3d, this._ojo, mPorPx, null, null, razon);
            // Tubos: su mínimo en píxeles se corrige en el vértice con su distancia (w de recorte)
            // relativa a la del centro de la vista. Las cintas entran adelgazando de z17.6 a z18.2:
            // más lejos, a ~1 m entre ellas, se fundían en una placa azul.
            const c = this.map.getCenter();
            const mx = (c.lng + 180) / 360;
            const my = (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (c.lat * Math.PI) / 360))) / 360;
            _centro.set((mx - this._origen.x) / esc, 0, (my - this._origen.y) / esc);
            const e = this.camera.projectionMatrix.elements;
            const wc = Math.max(1e-6, e[3] * _centro.x + e[7] * _centro.y + e[11] * _centro.z + e[15]);
            const verCinta = Math.min(1, Math.max(0, (zoom - 17.6) / 0.6));
            if (camCambio) for (const obj of this._piezas3d) {
                // Los goteros, con sus cintas: de lejos no hay cinta y cientos de cuentas sobre nada eran
                // la mayoría de los triángulos del riego.
                if (obj.userData.tipo === 'gotero') { obj.userData.ver = verCinta > 0.5 ? 1 : 0; continue; }
                if (obj.userData.tipo !== 'tubo') continue;
                const ver = obj.userData.clave === 'cinta' ? verCinta : 1;
                obj.userData.ajustar(mPorPx, wc, ver, this._ojo);
                obj.userData.ver = ver;
            }
        }
        // Qué grupos de piezas se ven (filtro del hub).
        for (const obj of this._piezas3d ?? []) obj.visible = vis[this._grupoDe(obj)] !== false && obj.userData.ver !== 0;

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
        const quieto = document.hidden || Boolean(MOV_REDUCIDO?.matches);
        // El aspersor crece hasta su mínimo en píxeles con tope (equipoModelos3d.js); lo que mide en
        // pantalla decide si hace falta su MARCA (un punto fijo en px, de lejos).
        const cab = this._cabezal;
        const escCab = cab ? (cab.userData.escala?.() ?? 1) : 1;
        const alza = cab ? (cab.userData.altoCabezalM ?? 0) * (escCab - 1) : 0;
        const mPorPxCab = (40075016.686 * Math.cos((this.map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** zoom);
        const pxModelo = cab ? (cab.userData.anchoM * escCab) / mPorPxCab : 0;
        {
            const tModelos = quieto ? 0 : performance.now() / 1000;
            for (const obj of this._piezas3d ?? []) obj.userData.animar?.(tModelos, encendido);
            // El lote de aspersores se decide por TROZOS (frustum y píxeles de la cabeza): lo que no se ve
            // no se dibuja ni se gira, y solo se reescriben las matrices de lo que se ve (equipoModelos3d.js).
            this._frustum ??= new THREE.Frustum();
            if (camCambio) this._frustum.setFromProjectionMatrix(this.camera.projectionMatrix);
            const focal = this.map.transform.cameraToCenterDistance || 1;
            for (const obj of this._piezas3d ?? []) if (obj.visible) obj.userData.alVer?.(this._frustum, this._ojo, focal, camCambio);
        }
        if (this._marcas) {
            const u = this._marcas.material.uniforms;
            u.uVer.value = Math.min(1, Math.max(0, (26 - pxModelo) / 12));
            u.uPx.value = 7.5 * razon;
            u.uAlza.value = alza;
            this._marcas.visible = this._marcas.visible && u.uVer.value > 0.01;
        }
        if (this._chorros) {
            const t = quieto ? 0.6 : performance.now() / 1000;
            const u = this._chorros.material.uniforms;
            u.uTiempo.value = t;
            u.uCaudal.value = encendido;
            // De lejos (bajo z17.3: el chorro de 10 m mide ~12 px) el agua no se distingue: quedan el disco y la
            // franja que moja (y ~90 000 triángulos menos).
            this._chorros.visible = this._chorros.visible && encendido > 0.001 && zoom >= ZOOM_MIN_CHORROS;
            // Más ancho de cerca (hasta 3.4 px): con la cola corta, cada gota se lee como lágrima.
            u.uPx.value = Math.max(1.2, Math.min(3.4, (zoom - 15) * 0.65)) * razon;
            u.uViewport.value.set(gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2);
            u.uAlza.value = alza;
            const b = this._barridos;
            if (b) {
                // Sin agua no hay franja que se moje "ahora".
                b.material.opacity = b.userData.opacidad * encendido;
                b.visible = b.visible && encendido > 0.001;
                // Mismo ángulo que las gotas que están cayendo AHORA (salieron
                // hace un vuelo): ver `VERT_CHORRO`. El sector, en el plano
                // XZ tumbado, avanza al revés que el ángulo del shader.
                if (b.visible) girarBarridos(b, (fase) => -((t - VUELO_S) * GIRO_RAD_S + fase));
            }
        }
        // SIMDES (client): LATIDO propio del agua. Sin él solo avanzaba cuando el mapa pintaba por otra
        // cosa (moverlo): «van bien, se detienen de la nada y luego siguen» (reportado). Mientras haya
        // agua encendida, a la vista y de cerca, pide cuadros a 30 por segundo (no más: es el mapa
        // entero el que se repinta). Con lluvia el caudal baja a 0 y el latido se apaga solo; también
        // con la pestaña oculta, movimiento reducido o lejos (z < 16.5, el agua ya no se distingue).
        // Solo con ASPERSORES en pantalla y de cerca: el flujo de la tubería no enciende el latido por
        // sí solo (se mueve cuando el mapa pinta por otra cosa). Antes, con la carga por radio y la
        // tubería, el mapa se repintaba entero a 30 cps estando quieto, árboles incluidos (reportado:
        // «me quedo quieto y se disparan las llamadas de dibujo»). Reposo = 0 cuadros.
        {
            const caja = this.map.getBounds();
            const conAgua = (this._chorros?.visible || this._barridos?.visible)
                && (this._puntosAgua ?? []).some((q) => caja.contains(q));
            // Ritmo según cuánto lleva quieto el mapa (ver AGUA_EN_REPOSO_MS): 30, luego 12 sin fin. Con
            // lluvia o el interruptor apagado la rampa lo lleva a 0 y el latido se apaga solo (0 cuadros).
            const reciente = performance.now() - (this._movido ?? 0) < AGUA_EN_REPOSO_MS;
            // UN latido compartido (mapa/latidoAmbiente.js): se pide por un latido y se vuelve a pedir en
            // cada cuadro mientras haga falta; manda la frecuencia mayor de todo el mapa.
            pedirLatido(this.map, 'agua', encendido > 0.001 && zoom >= 17 && conAgua && !quieto ? aguaCps(zoom, reciente) : 0);
        }
        // SIMDES (client): al MOVER la cámara se pinta pixelado a baja resolución, como los árboles
        // (pedido: «cuando nos movemos, los componentes y los cultivos como tuberías no se pixelean»).
        // Solo lo OPACO (capa 0): lo transparente no escribe profundidad y el pegado lo pondría
        // encima de todo; va después, nítido y contra la profundidad del mapa (CAPA_TRANSPARENTE).
        if (!precalentada(this.map, this.renderer, this.scene, this.camera)) return;
        const deshacer = this._animarPiezas();
        const v = this.map?.__velocidadPx ?? 0;
        this._aBaja = enMovimiento.escala < 1 && (this._aBaja ? v > 0.5 : v > 1.5);
        if (this._aBaja) {
            this.camera.layers.set(0);
            dibujarABaja(this.renderer, gl, enMovimiento.escala, () => this.renderer.render(this.scene, this.camera));
            this.camera.layers.set(CAPA_TRANSPARENTE);
            this.renderer.resetState();
            this.renderer.render(this.scene, this.camera);
            this.camera.layers.enableAll();
        } else {
            this.renderer.resetState();
            this.renderer.render(this.scene, this.camera);
            // Quieta: la variante «a baja» de lo nuevo, para que el primer arrastre no compile.
            // Solo tras rehacer las piezas: recorrer la escena en cada cuadro quieto era trabajo de más.
            if (v < 0.3 && this._porCompilar) { precompilarABaja(this.renderer, gl, this.scene, this.camera); this._porCompilar = enMovimiento.escala >= 1; }
        }
        if (deshacer) for (const [o, x, y, z] of deshacer) o.scale.set(x, y, z);
    }
}
