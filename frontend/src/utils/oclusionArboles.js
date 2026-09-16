// Qué cosas del suelo quedan TAPADAS por una copa, desde donde está la cámara.
//
// ── El problema, y por qué no lo arregla la profundidad ──────────────────
//
// Reportado dos veces: "hay problemas de perspectiva por las capas; ciertos
// objetos, por estar detrás, no tapan árboles, o los árboles no los tapan
// según el contexto".
//
// La primera vez se arreglaron las TUBERÍAS, moviéndolas a una capa propia de
// Three.js que sí se prueba contra la profundidad que escriben árboles y
// cultivos (utils/riegoCapa3d.js: pasada visible + pasada de rayos X). Lo que
// quedó fuera son los ICONOS —la bomba, el controlador, los paneles, los
// aspersores—, y con ellos el síntoma: en las capturas del arnés, a cámara
// rasante, un aspersor de la fila del fondo se pinta ENTERO encima del árbol
// que tiene delante.
//
// Y no es un orden mal puesto: MapLibre dibuja las capas `symbol` con la
// prueba de profundidad DESACTIVADA (`painter.getDepthModeForSublayer`
// devuelve `DepthMode.disabled` en cuanto la capa pasa del corte de la pasada
// opaca, que es el caso de todo lo que esta app añade encima). O sea que un
// icono NO PUEDE quedar tapado por geometría 3D, se ponga donde se ponga en
// la pila. Por eso "según el contexto": lo que está delante cambia al girar
// la cámara, pero el orden de dibujo no cambia nunca.
//
// ── Lo que se hace ──────────────────────────────────────────────────────
//
// Se calcula en la CPU qué iconos tienen una copa entre ellos y el ojo, y
// esos se pintan atenuados — el MISMO lenguaje que ya usan las tuberías para
// lo tapado (rayos X), en vez de inventar uno nuevo. Se sigue viendo dónde
// está la bomba sin mentir sobre qué está delante.
//
// Se trabaja en METROS LOCALES (el sistema de la capa de árboles: X al este,
// Y arriba, Z al sur), que es donde ya están la copa de cada árbol y el ojo
// de la cámara; proyectar a pantalla costaría una llamada a `map.project` por
// árbol y por cuadro.

/** Fracción de la altura del árbol a la que se centra la copa. */
const ALTURA_COPA = 0.72;
/** La copa es más ancha que alta y no llega hasta el suelo: una esfera del
 *  radio completo taparía de más. Se usa algo menos, que es lo que de verdad
 *  oculta. */
const ENCOGER_COPA = 0.85;

/**
 * ¿Cuáles de `puntos` quedan detrás de una copa, visto desde `ojo`?
 *
 * @param {{x:number,y:number,z:number}} ojo  la cámara, en metros locales
 * @param {Array<{x:number,y:number,z:number}>} puntos  lo que se quiere saber
 * @param {{n:number, x:Float32Array, z:Float32Array, radio:Float32Array, alto:Float32Array}} copas
 * @returns {boolean[]} uno por punto, en el mismo orden
 */
export function tapadosPorCopas(ojo, puntos, copas) {
    const fuera = puntos.map(() => false);
    if (!copas || !copas.n) return fuera;
    for (let i = 0; i < puntos.length; i++) {
        const p = puntos[i];
        // Vector ojo → punto. Lo que tape tiene que estar EN MEDIO, no detrás
        // del punto ni a espaldas de la cámara.
        const dx = p.x - ojo.x, dy = p.y - ojo.y, dz = p.z - ojo.z;
        const largo2 = dx * dx + dy * dy + dz * dz;
        if (largo2 < 1e-6) continue;
        for (let k = 0; k < copas.n; k++) {
            const r = copas.radio[k] * ENCOGER_COPA;
            if (r <= 0) continue;
            const cx = copas.x[k], cy = copas.alto[k] * ALTURA_COPA, cz = copas.z[k];
            const ex = cx - ojo.x, ey = cy - ojo.y, ez = cz - ojo.z;
            // Dónde cae la copa a lo largo del rayo, en fracción del trayecto.
            const t = (ex * dx + ey * dy + ez * dz) / largo2;
            if (t <= 0 || t >= 1) continue;
            // Distancia de la copa al rayo.
            const qx = ex - dx * t, qy = ey - dy * t, qz = ez - dz * t;
            if (qx * qx + qy * qy + qz * qz <= r * r) { fuera[i] = true; break; }
        }
    }
    return fuera;
}

/**
 * Columnas de copas a partir de los puntos de árbol de la capa. Se pasa a
 * columnas (y no se recorren los objetos) porque esto se recorre una vez por
 * icono: con 600 árboles y 30 iconos son 18 000 vueltas, y en columnas es
 * aritmética sobre `Float32Array` sin tocar una propiedad de objeto.
 *
 * `aMetros(punto)` convierte a metros locales — lo sabe hacer la capa, que es
 * la que tiene el origen y la escala.
 */
export function copasDePuntos(puntos, aMetros) {
    const n = puntos.length;
    const c = {
        n, x: new Float32Array(n), z: new Float32Array(n),
        radio: new Float32Array(n), alto: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) {
        const p = puntos[i];
        const [x, z] = aMetros(p);
        c.x[i] = x; c.z[i] = z;
        c.radio[i] = p.radio ?? 0;
        c.alto[i] = p.alto ?? 0;
    }
    return c;
}
