// Lluvia decorativa sobre el mapa, en base a la precipitación climatológica
// del sitio (mm/mes, ver utils/interpolacion en el backend y
// pages/data/mecates.data.js del lado del frontend). Mismo patrón de capa
// custom de Three.js que arbolesCapa3d.js/trazadoCapa3d.js — MISMOS trucos
// ya pagados (origen local en metros, matriz de cámara con
// defaultProjectionData.mainMatrix, frustumCulled = false) porque son del
// enganche con MapLibre, no de qué se dibuja.
//
// ── Ondas en el suelo, NO gotas cayendo ──────────────────────────────────
//
// La primera versión dibujaba gotas como rayitas cayendo en línea recta —
// razonable en un juego con cámara al ras del suelo, pero esta es una
// cámara AÉREA (top-down en las miniaturas, muy inclinada pero desde arriba
// en el mapa principal). Reportado con capturas: "se ve muy mal... rara,
// fea", y de fondo el motivo es físico, no de gusto — desde arriba, una
// gota cayendo hacia la cámara casi no tiene componente de movimiento en
// PANTALLA (toda su velocidad es hacia el lente, no a los lados), así que
// se lee como puntitos temblando, no como lluvia.
//
// Es exactamente el problema que ya resolvió toda cámara aérea/top-down de
// verdad, de las estrategias clásicas a GTA Chinatown Wars: no se dibuja la
// gota en el aire, se dibuja el IMPACTO en el suelo — un anillo que nace
// chico, crece y se desvanece. Esa expansión SÍ se lee desde cualquier
// ángulo, incluido directamente desde arriba, porque el movimiento que
// importa (crecer) pasa en el plano de la pantalla, no perpendicular a ella.
//
// ── Por qué "misma instancia" para la geometría ─────────────────────────────
//
// Esta capa vive en potencialmente MUCHOS mapas a la vez: el mini-mapa de
// cada tarjeta de Mis Parcelas (MecateCard.jsx), el de MecateDetalleModal.jsx.
// Cada uno necesita su PROPIO InstancedMesh —las posiciones de las ondas de
// una parcela no tienen nada que ver con las de otra— pero la GEOMETRÍA (el
// anillo) es idéntica en todos los casos: no hay motivo para que cada
// tarjeta reserve su propio buffer de vértices en la GPU para redibujar el
// mismo anillo. `recursosCompartidos()` la construye UNA sola vez, la
// primera vez que hace falta, y todas las instancias de CapaLluvia3D la
// reutilizan por referencia.
import * as THREE from 'three';
import { MercatorCoordinate } from 'maplibre-gl';

// ── Recursos compartidos (una sola vez, sin importar cuántos mini-mapas) ────
let _geometriaCompartida = null;
function recursosCompartidos() {
    if (!_geometriaCompartida) {
        // Anillo fino, no un disco relleno — una salpicadura de lluvia en el
        // suelo es un borde que se expande, no una mancha sólida. Rotado
        // -90° en X UNA sola vez aquí (no por instancia): RingGeometry nace
        // parada en el plano XY, y este mundo local usa Y como "arriba" y
        // XZ como el plano del suelo (mismo convenio que árboles/trazado).
        _geometriaCompartida = new THREE.RingGeometry(0.72, 1, 16).rotateX(-Math.PI / 2);
    }
    return _geometriaCompartida;
}

const MAX_ONDAS = 130; // techo por instancia — más chicas necesitan más cantidad para leerse como lluvia, no como iconos sueltos

// ── Calibrado en PÍXELES de pantalla, no en metros del mundo ────────────────
//
// Estos mini-mapas viven a zoom 11-13 (ciudad/región, ver MecateCard.jsx y
// MecateDetalleModal.jsx). Un anillo de tamaño realista —del orden de un
// metro— es sub-píxel a ese zoom: se dibuja bien, pero es literalmente
// invisible. Lo que importa aquí es que SE VEA, no que respete la escala
// real del mundo —es un adorno, no un dato geoespacial—, así que el radio
// máximo de cada onda se calcula en `_actualizarGeometria` a partir de
// cuántos metros representa UN PÍXEL en ESTE mapa concreto (depende del
// zoom Y de la latitud).
// Verificado en vivo con 11px de radio y un anillo grueso: sobre un mapa de
// Yucatán, círculos azules de ese tamaño se leen como CENOTES, no como
// lluvia ("parecen ojos de agua" — reportado, y tienen razón: son un
// elemento real y reconocible de este mapa en concreto, no un accidente de
// forma). Bajado a algo mucho más chico y numeroso —no formas individuales,
// una TEXTURA— y más rápido, para que lea como salpicadura, no como iconos.
const RADIO_ONDA_MAX_PX = 4;
const DURACION_ONDA_MS_MIN = 280;
const DURACION_ONDA_MS_MAX = 620;

// mm/mes típico de Yucatán en temporada: de ~40 (seca) a ~200 (lluviosa).
// Fuera de ese rango se acota, no se extrapola.
const MM_SECO = 20;
const MM_LLUVIOSO = 200;

// ── Permanente vs. por chubascos ─────────────────────────────────────────
//
// Pedido explícito mientras se prueba: que llueva SIEMPRE en vez de por
// episodios espaciados, para no tener que esperar a que le toque el turno
// a cada parcela. Un solo interruptor — cámbialo aquí y ya, sin tocar nada
// más. `true` = permanente (arranca de una y no se apaga solo);
// `false` = la versión de siempre, por chubascos agendados (ver
// `_programarProximoEpisodio`/`_iniciarEpisodio` más abajo). En los dos
// casos la preferencia global (utils/lluviaEstilo.js) sigue mandando: si se
// apaga desde ahí, deja de llover pase lo que pase aquí.
const MODO_PERMANENTE = true;

/** Curva de una onda a lo largo de su vida (t: 0..1): crece rápido —el golpe
 * de la gota— y se desvanece más despacio —la onda que se abre y se pierde.
 * Todo por ESCALA, no por opacidad: el material es uno solo por instancia de
 * capa (todas las ondas comparten opacidad), así que la única forma de que
 * cada onda tenga su propio "apagado" es encogerla hasta 0, no aclararla. */
function factorOnda(t) {
    if (t < 0.25) return Math.sin((t / 0.25) * (Math.PI / 2)); // 0→1 rápido, ease-out
    const caida = (t - 0.25) / 0.75;
    return 1 - caida * caida; // 1→0 despacio, ease-in
}

export class CapaLluvia3D {
    constructor() {
        this.id = 'lluvia-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
        this._mm = 0; // precipitación de este mapa (prop `precipitacionMm`)
        this._activo = false; // preferencia global (ver utils/lluviaEstilo.js)
        this._enEpisodio = false;
        this._factor = 0; // 0 = invisible, 1 = visible — mismo patrón que arbolesCapa3d
        this._episodioId = null;
        this._finId = null;
        this._fadeId = null;
        this._rafId = null;
        this._ondas = [];
    }

    onAdd(map, gl) {
        console.log('[perf][lluvia] onAdd');
        this.map = map;
        this._gl = gl;
        this._construir(gl);

        // El mapa principal SÍ se mueve (a diferencia de los mini-mapas,
        // `interactive: false`) — sin esto, el parche de ondas se quedaba
        // anclado al punto donde se montó la capa, y en cuanto el usuario
        // paneaba o hacía zoom a otra parte, la lluvia se quedaba atrás:
        // "cuando me acerco a un lugar no llueve" (reportado). En un
        // mini-mapa `moveend` sencillamente nunca dispara, así que este
        // listener no cuesta nada ahí.
        this._alMoverse = () => this._actualizarGeometria();
        map.on('moveend', this._alMoverse);

        // Mismo motivo que arbolesCapa3d.js: MapLibre recupera SUS recursos
        // solo tras un "WebGL context was lost", pero una capa custom es
        // responsabilidad de quien la escribe. Sin esto, una vez perdido el
        // contexto esta capa se quedaba apuntando a objetos muertos para
        // siempre. OJO: MapLibre en realidad va MÁS allá y ELIMINA la capa
        // entera al perder el contexto ("cannot be restored... re-add it
        // manually" — verificado en consola), así que el arreglo de fondo
        // vive en MapView.jsx (`map.on('webglcontextrestored', ...)`, que
        // vuelve a crear y agregar la capa). Esto de aquí solo cubre el caso
        // en que MapLibre SÍ deje la capa viva y solo pierda sus recursos de
        // GL —no hace daño tenerlo igual.
        const canvas = map.getCanvas();
        this._onLost = (e) => { console.log('[perf][lluvia] webglcontextlost'); e.preventDefault(); };
        this._onRestored = () => {
            console.log(`[perf][lluvia] webglcontextrestored activo=${this._activo} enEpisodio=${this._enEpisodio} factor=${this._factor.toFixed(2)} ondas=${this._ondas.length}`);
            this._construir(this._gl);
            this._material.opacity = this._factor * 0.95;
            if (!this._activo) { console.log('[perf][lluvia] restaurado: preferencia apagada, no se reanuda'); return; }
            if (this._enEpisodio || this._factor > 0) {
                this._mesh.count = this._ondas.length;
                console.log(`[perf][lluvia] restaurado: reanudando bucle, meshCount=${this._mesh.count}`);
                this._bucleOndas();
            } else if (!this._episodioId) {
                console.log('[perf][lluvia] restaurado: no había episodio en curso, se agenda uno nuevo');
                this._programarProximoEpisodio();
            }
        };
        canvas.addEventListener('webglcontextlost', this._onLost, false);
        canvas.addEventListener('webglcontextrestored', this._onRestored, false);
    }

    /** Todo lo que depende del contexto WebGL, aparte para poder repetirlo
     * tal cual cuando el contexto se recupera (ver onAdd). NO reprograma un
     * episodio nuevo por su cuenta: si había uno en curso, se pierde con el
     * contexto (aceptable — es un adorno) y el próximo lo agenda solo
     * cuando toque, vía el reloj normal de `_programarProximoEpisodio`. */
    _construir(gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();

        // Material PROPIO (no compartido): cada mapa anima su opacidad para
        // el fundido de entrada/salida del chubasco, y eso sí tiene que ser
        // independiente por instancia. Un material es un objeto liviano —lo
        // caro de verdad es la geometría de arriba, que esta SÍ comparte.
        this._material = new THREE.MeshBasicMaterial({
            color: 0x8fd0ff, // azul claro con más cuerpo — el tono pálido anterior se perdía contra el satélite
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        this._mesh = new THREE.InstancedMesh(recursosCompartidos(), this._material, MAX_ONDAS);
        this._mesh.count = 0;
        this._mesh.frustumCulled = false; // ver cabecera de arbolesCapa3d.js: esta cámara no tiene view matrix real
        this.scene.add(this._mesh);

        this._actualizarGeometria();

        this.renderer = new THREE.WebGLRenderer({ canvas: this.map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
    }

    /** Recalcula origen local, escala de píxel→metro y el radio del parche
     * a partir de la posición/zoom ACTUALES del mapa. Se llama al construir
     * y en cada 'moveend' (ver onAdd) — así el parche persigue la cámara en
     * vez de quedarse anclado a donde se montó la capa. Las ondas en curso
     * se sueltan y se vuelven a repartir dentro del parche nuevo: sus
     * posiciones locales viejas ya no significan nada con un origen distinto. */
    _actualizarGeometria() {
        const map = this.map;
        const centro = map.getCenter();
        this._origen = MercatorCoordinate.fromLngLat({ lng: centro.lng, lat: centro.lat }, 0);
        this._escala = this._origen.meterInMercatorCoordinateUnits();

        // Metros por píxel EN ESTE mapa (depende del zoom Y de la latitud —
        // fórmula estándar de Web Mercator).
        const metrosPorPixel = (156543.03392 * Math.cos((centro.lat * Math.PI) / 180)) / 2 ** map.getZoom();
        this._radioOndaM = RADIO_ONDA_MAX_PX * metrosPorPixel;

        // Radio del parche: se probó calcularlo de `map.getBounds()` (la
        // extensión REAL que la cámara tiene a la vista) para que cubriera
        // la pantalla completa sea cual sea el ángulo — y con la cámara
        // inclinada del mapa principal (pitch 55°) salió mal: el borde
        // SUPERIOR de una vista inclinada roza el horizonte, donde un solo
        // píxel de pantalla representa una franja de terreno de kilómetros,
        // así que `getBounds()` se disparaba a un radio absurdo (verificado
        // con log: 23 km a zoom 11) y las ondas quedaban repartidas por un
        // área tan grande que casi ninguna caía dentro de lo que en verdad
        // se ve en pantalla — justo el bug reportado ("me acerco a un lugar
        // y no llueve").
        //
        // La solución que sí funciona: un radio fijo y conservador, en
        // METROS POR PÍXEL (igual que el tamaño de cada onda arriba) sobre
        // el lado MÁS CHICO del lienzo. `map.getCenter()` —el origen local
        // de arriba— es, por diseño de MapLibre, el punto que queda bajo el
        // centro de la PANTALLA sin importar la inclinación: un disco
        // alrededor de ahí siempre cae cerca del centro visible, en vez de
        // perseguir una extensión "real" que con la perspectiva se dispara.
        // Cubre menos que la pantalla entera con la cámara muy inclinada,
        // pero SIEMPRE se ve, que es lo que de verdad importa en un adorno.
        const lienzo = map.getCanvas();
        this._radioParcheM = metrosPorPixel * Math.min(lienzo.clientWidth, lienzo.clientHeight) * 0.42;

        // Elevación real del suelo en el centro (mismo `queryTerrainElevation`
        // que usan árboles y trazado, ver arbolesDatos.js/trazadoCapa3d.js).
        // SIN esto las ondas se dibujaban en Y=0 —nivel del mar— y con el
        // terreno 3D activo eso queda ENTERRADO bajo la malla del terreno de
        // verdad en cualquier punto tierra adentro (Mérida anda por los
        // 8-10 m s.n.m.): las ondas se veían bien sobre el agua, donde 0 sí
        // es la superficie, y desaparecían por completo en tierra —
        // justo el bug reportado ("me acerco a un lugar y no llueve"). Un
        // solo muestreo en el centro del parche (no uno por onda, que sería
        // caro) alcanza para un adorno: la pendiente local rara vez cambia
        // lo bastante como para que se note. `?? 0` cuando el terreno no
        // está activo (los mini-mapas de Mis Parcelas no llevan `terrain`) o
        // el DEM todavía no cargó — ahí 0 SÍ es el suelo, un mapa plano.
        this._elevacionBaseM = map.queryTerrainElevation({ lng: centro.lng, lat: centro.lat }, { exaggerated: true }) ?? 0;

        // Las ondas que ya existían quedan con coordenadas locales del
        // origen VIEJO — sin repartirlas de nuevo se verían saltar de golpe
        // a un punto sin sentido en cuanto este origen cambie. Se reparten
        // otra vez dentro del parche nuevo, conservando su progreso de vida
        // (`inicio`/`duracion`) para que no se note un parpadeo.
        for (const onda of this._ondas) {
            const angulo = Math.random() * Math.PI * 2;
            const radio = Math.sqrt(Math.random()) * this._radioParcheM;
            onda.x = Math.cos(angulo) * radio;
            onda.z = Math.sin(angulo) * radio;
        }
    }

    onRemove() {
        clearTimeout(this._episodioId);
        clearTimeout(this._finId);
        cancelAnimationFrame(this._fadeId);
        cancelAnimationFrame(this._rafId);
        if (this._alMoverse) this.map?.off('moveend', this._alMoverse);
        const canvas = this.map?.getCanvas();
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', this._onLost);
            canvas.removeEventListener('webglcontextrestored', this._onRestored);
        }
        this._material?.dispose();
        // La geometría NO se libera aquí — es compartida (recursosCompartidos)
        // y la pueden estar usando otras instancias vivas en otros mini-mapas.
    }

    /** Preferencia global de lluvia (ver utils/lluviaEstilo.js) — prender la
     * agenda el primer episodio; apagar corta lo que hubiera en curso. */
    establecerActivo(activo) {
        console.log(`[perf][lluvia] establecerActivo(${activo}) mm=${this._mm} enEpisodio=${this._enEpisodio} factor=${this._factor.toFixed(2)}`);
        if (activo === this._activo) return;
        this._activo = activo;
        if (activo) {
            this._programarProximoEpisodio();
        } else {
            clearTimeout(this._episodioId);
            clearTimeout(this._finId);
            if (this._enEpisodio || this._factor > 0) {
                this._enEpisodio = false;
                this._fundirA(0, () => { this._mesh.count = 0; });
            }
        }
    }

    /** mm/mes de precipitación climatológica de ESTE sitio (parcela.precipitacionMm
     * en MecateCard.jsx/MecateDetalleModal.jsx). Determina qué tan seguido y
     * qué tan largo es cada episodio, y cuántas ondas caen a la vez — no el
     * aspecto de cada una. */
    establecerPrecipitacion(mm) {
        const previo = this._mm;
        this._mm = Math.max(0, mm || 0);
        console.log(`[perf][lluvia] establecerPrecipitacion(${mm}) activo=${this._activo} previo=${previo} nuevo=${this._mm}`);
        // Si pasó de "sin dato/seco" a tener un valor real y la preferencia ya
        // estaba activa, hay que agendar el primer episodio (antes no había
        // nada que programar). Si ya había un episodio agendado, se deja
        // seguir su curso — cambiar la intensidad a medio camino no debería
        // reiniciar la espera desde cero.
        if (this._activo && previo <= 0 && this._mm > 0 && !this._episodioId && !this._enEpisodio) {
            this._programarProximoEpisodio();
        }
    }

    // ── Agenda: SIN contador ni intervalo fijo ──────────────────────────────
    //
    // Cada instancia sortea su PROPIO próximo episodio — no hay un reloj
    // compartido tipo "llueve cada N segundos". El tiempo de espera y la
    // duración salen de la precipitación climatológica del sitio con un
    // margen amplio de azar (±40%), así que dos parcelas con el mismo
    // mm/mes no laten sincronizadas, y una parcela seca simplemente casi
    // nunca agenda nada.
    _programarProximoEpisodio() {
        clearTimeout(this._episodioId);
        if (!this._activo || this._mm <= 0) {
            console.log(`[perf][lluvia] _programarProximoEpisodio: nada que agendar (activo=${this._activo} mm=${this._mm})`);
            return;
        }

        const intensidad = Math.min(1, Math.max(0.08, (this._mm - MM_SECO) / (MM_LLUVIOSO - MM_SECO)));
        console.log(`[perf][lluvia] _programarProximoEpisodio intensidad=${intensidad.toFixed(2)} permanente=${MODO_PERMANENTE}`);

        if (MODO_PERMANENTE) {
            // Sin espera: arranca de una. `_iniciarEpisodio` tampoco agenda
            // su propio cierre en este modo (ver ahí), así que de aquí no
            // se vuelve a llamar sola — solo si se apaga y se vuelve a
            // prender la preferencia (establecerActivo) o si mm pasa de 0 a
            // positivo (establecerPrecipitacion).
            this._iniciarEpisodio(intensidad);
            return;
        }

        // Espera entre chubascos: de ~6s (muy lluvioso) a ~40s (casi seco).
        const esperaBase = 40000 - intensidad * 34000;
        const espera = esperaBase * (0.6 + Math.random() * 0.8);

        this._episodioId = setTimeout(() => this._iniciarEpisodio(intensidad), espera);
    }

    _iniciarEpisodio(intensidad) {
        this._enEpisodio = true;
        this._poblarOndas(intensidad);
        console.log(`[perf][lluvia] _iniciarEpisodio ondas=${this._ondas.length} meshCount=${this._mesh.count} radioParcheM=${this._radioParcheM?.toFixed(1)}`);
        this._fundirA(1);
        this._bucleOndas();

        if (MODO_PERMANENTE) return; // sigue lloviendo hasta que se apague la preferencia — no hay cierre que agendar

        // Duración del chubasco: de ~4s (apenas se nota) a ~12s.
        const duracion = 4000 + intensidad * 8000;
        this._finId = setTimeout(() => {
            this._fundirA(0, () => {
                this._enEpisodio = false;
                this._mesh.count = 0; // ver el comentario de render(): así se salta el trabajo hasta el próximo chubasco
                this._programarProximoEpisodio();
            });
        }, duracion);
    }

    /** Nuevo juego de ondas para este episodio: cuántas (según intensidad),
     * dónde (dispersas en el parche visible) y con qué "reloj de vida" cada
     * una — desfasado al azar entre todas, para que no nazcan ni mueran
     * sincronizadas. */
    _poblarOndas(intensidad) {
        const cuenta = Math.round(MAX_ONDAS * (0.35 + intensidad * 0.65));
        const ahora = performance.now();
        this._ondas = [];
        for (let i = 0; i < cuenta; i++) {
            const angulo = Math.random() * Math.PI * 2;
            const radio = Math.sqrt(Math.random()) * this._radioParcheM; // raíz: reparto uniforme en área, no apretado al centro
            this._ondas.push({
                x: Math.cos(angulo) * radio,
                z: Math.sin(angulo) * radio,
                // Arrancan en un punto ALEATORIO de su propio ciclo de vida
                // (no todas en t=0): si no, las primeras ondas del episodio
                // "nacerían" todas a la vez y se notaría el golpe.
                inicio: ahora - Math.random() * DURACION_ONDA_MS_MAX,
                duracion: DURACION_ONDA_MS_MIN + Math.random() * (DURACION_ONDA_MS_MAX - DURACION_ONDA_MS_MIN),
            });
        }
        this._mesh.count = cuenta;
    }

    _bucleOndas() {
        cancelAnimationFrame(this._rafId);
        const m = new THREE.Matrix4();
        const tmp = new THREE.Matrix4();

        const paso = (ahora) => {
            for (let i = 0; i < this._ondas.length; i++) {
                const o = this._ondas[i];
                let t = (ahora - o.inicio) / o.duracion;
                if (t >= 1) {
                    // Ciclo cumplido: renace en un punto nuevo del parche,
                    // con su propia duración nueva — así cada onda sigue
                    // "lloviendo" indefinidamente mientras dure el episodio,
                    // sin acumular estado ni reiniciar el array entero.
                    const angulo = Math.random() * Math.PI * 2;
                    const radio = Math.sqrt(Math.random()) * this._radioParcheM;
                    o.x = Math.cos(angulo) * radio;
                    o.z = Math.sin(angulo) * radio;
                    o.inicio = ahora;
                    o.duracion = DURACION_ONDA_MS_MIN + Math.random() * (DURACION_ONDA_MS_MAX - DURACION_ONDA_MS_MIN);
                    t = 0;
                }

                const escalaOnda = Math.max(0.001, factorOnda(t)) * this._radioOndaM;
                // Elevación real del suelo (ver _actualizarGeometria) + un
                // pelín encima, mismo motivo que la sombra de los árboles:
                // evita el z-fighting con la malla del terreno.
                m.makeTranslation(o.x, (this._elevacionBaseM ?? 0) + 0.3, o.z)
                    .multiply(tmp.makeScale(escalaOnda, 1, escalaOnda));
                this._mesh.setMatrixAt(i, m);
            }
            this._mesh.instanceMatrix.needsUpdate = true;

            this.map?.triggerRepaint();
            if (this._enEpisodio || this._factor > 0) {
                this._rafId = requestAnimationFrame(paso);
            }
        };
        this._rafId = requestAnimationFrame(paso);
    }

    /** Fundido de entrada/salida del chubasco — mismo mecanismo probado que
     * arbolesCapa3d.js: anima `_factor` desde su valor ACTUAL, así que un
     * apagado a medio fundido de entrada no salta. */
    _fundirA(destino, alTerminar) {
        cancelAnimationFrame(this._fadeId);
        if (this._factor === destino) { alTerminar?.(); return; }
        const DURACION_MS = 500;
        const desde = this._factor;
        const t0 = performance.now();
        const paso = (ahora) => {
            const t = Math.min(1, (ahora - t0) / DURACION_MS);
            this._factor = desde + (destino - desde) * t;
            this._material.opacity = this._factor * 0.95; // nunca opaca del todo, sigue siendo un adorno
            this.map?.triggerRepaint();
            if (t < 1) this._fadeId = requestAnimationFrame(paso);
            else alTerminar?.();
        };
        this._fadeId = requestAnimationFrame(paso);
    }

    render(gl, options) {
        // TEMP PERF: log 1 de cada 60 cuadros — a cada frame inundaría la
        // consola. Sirve para ver si render() se está SALTANDO (mesh vacío)
        // o dibujando de verdad, cuadro a cuadro.
        this._perfFrame = (this._perfFrame ?? 0) + 1;
        if (this._perfFrame % 60 === 0) {
            console.log(`[perf][lluvia] render meshCount=${this._mesh?.count} opacity=${this._material?.opacity?.toFixed(2)} elevacionBaseM=${this._elevacionBaseM?.toFixed(1)}`);
        }

        if (!this.renderer || !this._origen) return;
        // Nada que dibujar: entre chubascos (o si esta parcela nunca tiene
        // precipitación) el mesh se queda en count=0 la enorme mayoría del
        // tiempo. Sin este corte, esta capa hacía un render() de Three.js
        // COMPLETO en cada cuadro para nada — barato de a uno, pero se monta
        // en TODOS los mini-mapas de Mis Parcelas Y en el mapa principal:
        // trabajo de GPU tirado justo en la vista más cargada de toda la
        // app (miles de árboles). Se corta aquí antes de tocar la GPU.
        if (this._mesh.count === 0) return;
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
