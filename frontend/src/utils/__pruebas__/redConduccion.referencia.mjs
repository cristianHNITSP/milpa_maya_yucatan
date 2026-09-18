// REFERENCIA: el algoritmo de utils/redConduccion.js ANTES de optimizarlo (un
// Dijkstra por mecate pendiente en cada paso de Prim). Lento pero es la
// especificación: __pruebas__/red_conduccion.check.mjs exige que el
// optimizado dé exactamente lo mismo. No se usa en la app.
import { metrosPorGradoLat, metrosPorGradoLng } from '../mecates.js';
// Las piezas de la retícula (nodos cada 5 m, eje, L, alineado) son las MISMAS:
// lo que esta referencia fija es el Prim, no la retícula.
import { puntosDelLado, ejeDeRejilla, alineadoCon, arranqueEnL } from '../redConduccion.js';

/**
 * La RED de tubería: de la bomba a todos los bloques sembrados.
 *
 * ── GEMELO de `trazado.py::ruta_de_conduccion` ──────────────────────────
 *
 * Esto es una SEGUNDA implementación del mismo cálculo, a propósito y por
 * decisión explícita: el paso 4 tiene que dibujar la red mientras se
 * arrastra el pozo, y esperar al servidor en cada movimiento no da esa
 * respuesta. El backend sigue siendo quien VALIDA y guarda.
 *
 * Que existan dos implementaciones del mismo número es un riesgo conocido
 * en este proyecto —el Kc ponderado, la rejilla de mecates y `comparacion`
 * se separaron así, y `comparacion` estuvo roto meses sin que nadie lo
 * notara—, de modo que este archivo se escribe con una regla: **cualquier
 * cambio aquí se hace también en `trazado.py::ruta_de_conduccion`, y al
 * revés.** Los dos siguen los mismos tres pasos, en el mismo orden y con
 * los mismos criterios:
 *
 *   1. Retícula de ORILLAS de mecate (esquinas y puntos medios de cada
 *      lado). Ir por ahí es lo que evita partir la siembra: son las calles
 *      entre cuadros, donde de verdad se abre una zanja.
 *   2. Se engancha cada BLOQUE sembrado (celdas que se tocan = un bloque)
 *      al ramal ya tendido más cercano, no a la bomba — así la red se
 *      ramifica como una instalación real en vez de volver al origen por
 *      cada destino. Prim sobre caminos mínimos.
 *   3. Se TENSA la cuerda: cada tramo se endereza hasta donde se pueda ir
 *      en recta sin cruzar siembra. La recta aparece donde sobra sitio y
 *      el quiebro solo donde hace falta.
 */

// Los nodos se cuantizan a ~1 cm: dos mecates vecinos comparten esquina,
// pero sus coordenadas salen de cálculos distintos y difieren en el último
// bit. Sin esto la retícula queda desconectada —cada celda una isla— y no
// hay camino que encontrar. Mismo valor que el backend.
const ESCALA = 1e7;

const clave = (x, y) => `${Math.round(x * ESCALA)},${Math.round(y * ESCALA)}`;
const desdeClave = (k) => k.split(',').map((n) => Number(n) / ESCALA);

/** ¿Se cruzan los segmentos AB y CD? (sin contar tocarse en un extremo) */
const seCruzan = (a, b, c, d) => {
    const lado = (p, q, r) => Math.sign(
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    const l1 = lado(a, b, c);
    const l2 = lado(a, b, d);
    const l3 = lado(c, d, a);
    const l4 = lado(c, d, b);
    return l1 !== 0 && l2 !== 0 && l3 !== 0 && l4 !== 0
        && l1 !== l2 && l3 !== l4;
};

/**
 * La red, o `null` si no hay pozo, trazo o siembra a la que llegar.
 *
 * `celdas` son las HOJAS reales de la parcela (`{clave, esquinas}`) tal
 * como las calcula `celdasMecate` + `microceldasBorde` + `hojasVisibles`, y
 * `sembradas` el conjunto de claves con cultivo. Se reciben ya resueltas en
 * vez de recalcularlas aquí: quien llama ya las tiene para pintar los
 * mecates, y rehacerlas sería una tercera versión de la misma rejilla.
 *
 * Devuelve `{tramos, longitudM, bloques, codos}`.
 */
export function redDeConduccion({ celdas, sembradas, pozo, entrada }) {
    if (!Array.isArray(celdas) || !celdas.length || !pozo) return null;
    const conCultivo = celdas.filter((c) => sembradas.has(c.clave));
    if (!conCultivo.length) return null;

    const latP = pozo[1];
    const mLat = metrosPorGradoLat(latP);
    const mLng = metrosPorGradoLng(latP);
    const metros = (a, b) => Math.hypot((b[0] - a[0]) * mLng, (b[1] - a[1]) * mLat);
    // Rumbo de la rejilla: la tubería va en escuadra con él.
    const eje = ejeDeRejilla(celdas, mLng, mLat);

    // ── 1. La retícula, con los puntos medios de cada lado ───────────────
    // Sin el punto medio la red solo puede entrar y salir por las ESQUINAS,
    // y da rodeos para alcanzar un vértice teniendo el mecate enfrente.
    const grafo = new Map();
    const une = (ka, kb, d) => {
        if (!grafo.has(ka)) grafo.set(ka, []);
        if (!grafo.has(kb)) grafo.set(kb, []);
        grafo.get(ka).push([kb, d]);
        grafo.get(kb).push([ka, d]);
    };
    const nodosDe = new Map(); // clave de celda -> Set de nodos
    for (const celda of celdas) {
        const anillo = [...celda.esquinas, celda.esquinas[0]];
        const suyos = new Set();
        for (let i = 0; i < anillo.length - 1; i++) {
            const pts = puntosDelLado(anillo[i], anillo[i + 1], metros(anillo[i], anillo[i + 1]));
            for (let k = 0; k < pts.length - 1; k++) {
                const ka = clave(pts[k][0], pts[k][1]);
                const kb = clave(pts[k + 1][0], pts[k + 1][1]);
                if (ka !== kb) une(ka, kb, metros(pts[k], pts[k + 1]));
                suyos.add(ka).add(kb);
            }
        }
        nodosDe.set(celda.clave, suyos);
    }
    if (!grafo.size) return null;

    // ── 2. Bloques: celdas sembradas que se tocan son UNA sola cosa ──────
    // Cada bloque lleva sus NODOS (para buscar camino) y sus CELDAS (para
    // poder decir en pantalla "Bloque 2" sobre los mecates que lo forman, y
    // guardarlo con la parcela).
    const bloques = [];
    for (const celda of conCultivo) {
        const suyos = nodosDe.get(celda.clave);
        const tocan = bloques.filter((b) => [...suyos].some((n) => b.nodos.has(n)));
        const fundido = { nodos: new Set(suyos), celdas: [celda.clave] };
        for (const b of tocan) {
            for (const n of b.nodos) fundido.nodos.add(n);
            fundido.celdas.push(...b.celdas);
            bloques.splice(bloques.indexOf(b), 1);
        }
        bloques.push(fundido);
    }

    // ── Dónde engancha la red ────────────────────────────────────────────
    // Con la bomba fuera del trazo se llega primero al perímetro (`entrada`)
    // y de ahí se busca el nodo: así el tramo a campo abierto y el que va
    // por las orillas se miden cada uno como lo que son.

    const caminoMasCorto = (origenes, destinos) => {
        const dist = new Map();
        const previo = new Map();
        const cola = [];
        for (const o of origenes) { dist.set(o, 0); cola.push([0, o]); }
        while (cola.length) {
            cola.sort((a, b) => a[0] - b[0]);
            const [d, actual] = cola.shift();
            if (d > (dist.get(actual) ?? Infinity)) continue;
            if (destinos.has(actual)) {
                const ruta = [actual];
                while (previo.has(ruta[ruta.length - 1])) ruta.push(previo.get(ruta[ruta.length - 1]));
                return { ruta: ruta.reverse(), d };
            }
            for (const [vecino, peso] of grafo.get(actual) ?? []) {
                const nd = d + peso;
                if (nd < (dist.get(vecino) ?? Infinity)) {
                    dist.set(vecino, nd);
                    previo.set(vecino, actual);
                    cola.push([nd, vecino]);
                }
            }
        }
        return null;
    };

    // ── 3. Tensar la cuerda ──────────────────────────────────────────────
    const ladosSembrados = [];
    for (const celda of conCultivo) {
        const anillo = [...celda.esquinas, celda.esquinas[0]];
        for (let i = 0; i < anillo.length - 1; i++) ladosSembrados.push([anillo[i], anillo[i + 1]]);
    }
    const cruzaSiembra = (a, b) => ladosSembrados.some(([c, d]) => seCruzan(a, b, c, d));

    const enderezar = (puntos) => {
        if (puntos.length < 3) return puntos;
        const salida = [puntos[0]];
        let i = 0;
        while (i < puntos.length - 1) {
            let salto = puntos.length - 1;
            while (salto > i + 1 && (cruzaSiembra(puntos[i], puntos[salto])
                || !alineadoCon(eje, (puntos[salto][0] - puntos[i][0]) * mLng,
                    (puntos[salto][1] - puntos[i][1]) * mLat))) salto -= 1;
            salida.push(puntos[salto]);
            i = salto;
        }
        return salida;
    };

    // ── Prim: cada bloque se cuelga del ramal ya tendido más cercano ─────
    // Del pozo a la retícula: en L alineada con los mecates si se puede
    // (ver `arranqueEnL`); si no, como siempre, al nodo más cercano a la
    // entrada.
    const enL = arranqueEnL({
        pozo, claves: grafo.keys(), desdeClave, eje, mLng, mLat, cruza: cruzaSiembra,
    });
    let raiz = enL?.raiz ?? null;
    if (!raiz) {
        const ancla = entrada ?? pozo;
        let mejorD = Infinity;
        for (const k of grafo.keys()) {
            const d = metros(desdeClave(k), ancla);
            if (d < mejorD) { mejorD = d; raiz = k; }
        }
        if (!raiz) return null;
    }
    const tendido = new Set([raiz]);
    const tramos = [];
    // Metadatos en paralelo a `tramos`, mismo índice: a qué bloque alimenta
    // cada ramal y cuánto mide. Van aparte y no dentro de `tramos` porque
    // eso es geometría pura y es lo que viaja al backend a validarse.
    const ramales = [];
    // Qué número le toca a cada mecate sembrado. NO es arbitrario: se
    // numera por el ORDEN EN QUE EL AGUA LLEGA, que es como se recorre una
    // instalación al ponerla en marcha o al buscar una fuga. Los mecates
    // pegados entre sí comparten número porque son un solo bloque de riego.
    const bloqueDeCelda = {};
    // Mancha (objeto de `bloques`) -> su número. Aparte de `bloqueDeCelda`
    // porque varios mecates comparten mancha y hay que darles el MISMO.
    const numeroDeMancha = new Map();
    // ── A CADA MECATE, no al borde del bloque ────────────────────────────
    //
    // Los destinos son las CELDAS sembradas una por una, no las manchas
    // fundidas. Antes se enganchaba la mancha entera y se daba por hecho el
    // trabajo al TOCARLA: con la siembra continua —que es el caso normal—
    // salía un solo destino, la tubería llegaba a la orilla y ahí acababa.
    // Nunca se veía un ramal ir de un mecate a otro porque nunca hacía
    // falta, y los metros salían cortísimos (47 m para una parcela entera).
    //
    // Físicamente eso no riega nada: tocar la esquina de la siembra no lleva
    // agua a los mecates del fondo. Hace falta la línea de distribución, y
    // es la que se traza ahora.
    //
    // Prim hace el resto solo: cada mecate se cuelga de lo MÁS CERCANO que
    // ya esté tendido, que casi siempre es el mecate de al lado y no la
    // bomba. De ahí salen los ramales de mecate a mecate.
    //
    // Los bloques (`bloqueDeCelda`) siguen existiendo, pero ya solo para
    // NOMBRAR grupos en pantalla, no para decidir por dónde va el tubo.
    const pendientes = conCultivo.map((c) => ({
        nodos: nodosDe.get(c.clave), celdas: [c.clave],
    }));
    while (pendientes.length) {
        let mejor = null;
        for (let i = 0; i < pendientes.length; i++) {
            const r = caminoMasCorto(tendido, pendientes[i].nodos);
            if (r && (!mejor || r.d < mejor.d)) mejor = { ...r, i };
        }
        if (!mejor) break; // mecates inalcanzables: se dejan fuera
        const celdaDestino = pendientes.splice(mejor.i, 1)[0];
        // Qué número le toca: el de su MANCHA (mecates que se tocan), no uno
        // por mecate. Se numeran por orden de llegada del agua, que es como
        // se recorre una instalación al ponerla en marcha.
        const suClave = celdaDestino.celdas[0];
        const mancha = bloques.find((b) => b.celdas.includes(suClave));
        let numero = mancha ? numeroDeMancha.get(mancha) : undefined;
        if (numero === undefined) {
            numero = numeroDeMancha.size + 1;
            if (mancha) numeroDeMancha.set(mancha, numero);
        }
        for (const clv of celdaDestino.celdas) bloqueDeCelda[clv] = numero;
        if (mejor.ruta.length >= 2) {
            const recto = enderezar(mejor.ruta.map(desdeClave));
            tramos.push(recto);
            // Al `tendido` solo lo que SOBREVIVE a enderezar, no toda la
            // ruta de Dijkstra: si no, el siguiente ramal puede engancharse
            // en un vértice que acabamos de tirar del dibujo y sale un
            // tramo suelto, flotando en medio de un cuadrante (reportado
            // con captura). Lo que se dibuja tiene que ser conexo, porque
            // es lo que se va a zanjar. Mismo arreglo que en el gemelo
            // `trazado.py::ruta_de_conduccion`.
            for (const p of recto) tendido.add(clave(p[0], p[1]));
            let d = 0;
            for (let i = 0; i < recto.length - 1; i++) d += metros(recto[i], recto[i + 1]);
            // El sentido del agua es el de los puntos: Dijkstra devuelve el
            // camino desde lo ya tendido HACIA el bloque, así que dibujar
            // las flechas siguiendo el orden de vértices ya apunta bien.
            ramales.push({ bloque: numero, longitud_m: Math.round(d * 10) / 10 });
        } else {
            for (const n of mejor.ruta) tendido.add(n);
        }
    }

    // El arranque: de la bomba (y del punto de entrada, si venía de fuera)
    // hasta donde engancha con la retícula.
    const arranque = enL
        ? [pozo, ...(enL.esquina ? [enL.esquina] : []), desdeClave(raiz)]
        : [pozo, ...(entrada ? [entrada] : []), desdeClave(raiz)];
    const limpio = [arranque[0]];
    for (const p of arranque.slice(1)) {
        if (metros(limpio[limpio.length - 1], p) > 0.05) limpio.push(p);
    }
    if (limpio.length >= 2) {
        tramos.unshift(limpio);
        let d = 0;
        for (let i = 0; i < limpio.length - 1; i++) d += metros(limpio[i], limpio[i + 1]);
        // `bloque: null` — este tramo no alimenta un bloque, trae el agua
        // del pozo hasta la parcela. Se rotula "desde el pozo".
        ramales.unshift({ bloque: null, longitud_m: Math.round(d * 10) / 10 });
    }
    if (!tramos.length) return null;

    // El largo sale de la geometría FINAL, ya enderezada — no de lo que
    // devolvió Dijkstra: tensar acorta, y cobrar lo de antes serían metros
    // de tubería que no se tienden.
    let longitudM = 0;
    let codos = 0;
    for (const tramo of tramos) {
        for (let i = 0; i < tramo.length - 1; i++) longitudM += metros(tramo[i], tramo[i + 1]);
        // Cada vértice interno de un tramo es un cambio de dirección, o sea
        // un codo que hay que comprar. De aquí salen los accesorios cuando
        // el pozo está marcado, en vez del preset (ver AccesoriosPresetPanel).
        codos += Math.max(0, tramo.length - 2);
    }
    return {
        tramos,
        ramales,
        bloqueDeCelda,
        longitudM: Math.round(longitudM * 10) / 10,
        // Los que de verdad se alcanzaron. `bloques` ya está vacío aquí
        // (Prim lo consume), así que se cuenta sobre lo numerado: un bloque
        // inalcanzable por la retícula no se dibuja y no debe contarse.
        bloques: new Set(Object.values(bloqueDeCelda)).size,
        codos,
    };
}
