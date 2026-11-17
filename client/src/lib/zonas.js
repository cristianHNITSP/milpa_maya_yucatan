import { apiFetch } from '@/lib/apiCliente'
import { metrosPorGradoLat, metrosPorGradoLng } from '@/mapa/mecates'
import { Monticulo } from '@/mapa/redConduccion'

/**
 * Zonas de riego («Anexar otra infraestructura»): un pozo, su bomba y sus paneles MÁS en la misma
 * parcela. La Zona 1 es la parcela misma (sus columnas de siempre); de la 2 en adelante viven en
 * /api/gis/parcelas/<id>/zonas (backend/app/gis/routes.py). Aquí, lo que no es pantalla:
 *   asignarZonas: COPIA de frontend/src/utils/asignarZonas.js (gemelo de trazado.py::asignar_zonas)
 *   planZonas:    COPIA de frontend/src/utils/planZonas.js
 *   sincronizarZonas: lo que hacía MapPage.jsx::_sincronizarZonasExtra al guardar.
 */

/**
 * A qué zona pertenece cada mecate, por cercanía SOBRE LA RETÍCULA (no en
 * línea recta) al pozo de cada zona.
 *
 * ── GEMELO de `trazado.py::asignar_zonas` ───────────────────────────────
 *
 * Mismo criterio que `redConduccion.js`/`ruta_de_conduccion`: SEGUNDA
 * implementación a propósito, para la vista previa en vivo del paso 4
 * mientras se arrastra un pozo. El backend sigue siendo quien VALIDA y
 * guarda (`reasignarZonas`, `utils/zonas.js`). Cualquier cambio aquí se
 * hace también en `trazado.py::asignar_zonas`, y al revés.
 *
 * Es un Voronoi de grafo: Dijkstra de una sola pasada, sembrado con TODOS
 * los pozos a la vez, donde cada nodo se queda con la etiqueta de quien lo
 * alcanzó primero. Las celdas `zonaFijada` se RESPETAN tal cual — el
 * agricultor las reasignó a mano — y ni siquiera entran a la cuenta.
 *
 * `celdas`: `{clave, esquinas, zonaNumero, zonaFijada}[]` — TODAS las
 * celdas de la parcela, no solo las sembradas (un mecate sin usar también
 * pertenece a una zona).
 * `zonas`: `{numero, puntoEquipo: [lng, lat]}[]` — solo las que ya tienen
 * pozo marcado.
 *
 * Con UN solo pozo, todos los mecates son suyos: es la única bomba que
 * puede regarlos (incluye el caso de la zona 1 sin pozo y la 2 con pozo).
 * Sin NINGÚN pozo no hay nada que decidir.
 *
 * Devuelve `{claveCelda: zonaNumero}` — SOLO las celdas que cambian de zona
 * respecto de lo que ya traían.
 */
export function asignarZonas({ celdas, zonas }) {
    const conPozo = (zonas ?? []).filter((z) => z.puntoEquipo);
    if (!conPozo.length || !Array.isArray(celdas) || !celdas.length) return {};

    if (conPozo.length === 1) {
        const unica = conPozo[0].numero;
        const solo = {};
        for (const celda of celdas) {
            if (!celda.zonaFijada && celda.zonaNumero !== unica) solo[celda.clave] = unica;
        }
        return solo;
    }

    const latP = conPozo[0].puntoEquipo[1];
    const mLat = metrosPorGradoLat(latP);
    const mLng = metrosPorGradoLng(latP);
    const metros = (a, b) => Math.hypot((b[0] - a[0]) * mLng, (b[1] - a[1]) * mLat);

    const ESCALA = 1e7;
    const clave = (x, y) => `${Math.round(x * ESCALA)},${Math.round(y * ESCALA)}`;
    const desdeClave = (k) => k.split(',').map((n) => Number(n) / ESCALA);

    // Misma retícula de orillas que `redDeConduccion`, sobre TODAS las
    // celdas no fijadas — una fijada ni aporta nodos ni se puede alcanzar.
    const grafo = new Map();
    const une = (ka, kb, d) => {
        if (!grafo.has(ka)) grafo.set(ka, []);
        if (!grafo.has(kb)) grafo.set(kb, []);
        grafo.get(ka).push([kb, d]);
        grafo.get(kb).push([ka, d]);
    };
    const nodosDe = new Map();
    for (const celda of celdas) {
        if (celda.zonaFijada) continue;
        const anillo = [...celda.esquinas, celda.esquinas[0]];
        const suyos = new Set();
        for (let i = 0; i < anillo.length - 1; i++) {
            const a = anillo[i];
            const b = anillo[i + 1];
            const medio = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const ka = clave(a[0], a[1]);
            const km = clave(medio[0], medio[1]);
            const kb = clave(b[0], b[1]);
            if (ka !== km) une(ka, km, metros(a, medio));
            if (km !== kb) une(km, kb, metros(medio, b));
            suyos.add(ka).add(km).add(kb);
        }
        nodosDe.set(celda.clave, suyos);
    }
    if (!grafo.size || !nodosDe.size) return {};

    // Voronoi de grafo: una sola cola, sembrada con TODOS los pozos.
    const visto = new Map();
    // Montículo y no una lista reordenada con `sort` en cada extracción (la
    // lista crece con cada vecino: cuadrático en parcelas grandes). Mismo
    // orden de salida: prioridad y, a igualdad, orden de entrada.
    const cola = new Monticulo();
    // Una raíz DISTINTA por zona: con dos pozos que caen sobre el mismo
    // nodo más cercano, las dos semillas entraban iguales y la segunda se
    // descartaba entera, dejando esa zona sin ninguna celda (ver la misma
    // nota en `trazado.py::asignar_zonas`).
    const tomados = new Set();
    const pozos = new Map();
    for (const z of conPozo) {
        pozos.set(z.numero, z.puntoEquipo);
        let raiz = null;
        let mejorD = Infinity;
        for (const k of grafo.keys()) {
            if (tomados.has(k)) continue;
            const d = metros(desdeClave(k), z.puntoEquipo);
            if (d < mejorD) { mejorD = d; raiz = k; }
        }
        if (raiz) { tomados.add(raiz); cola.push(0, [raiz, z.numero]); }
    }
    while (cola.size) {
        const [d, , [actual, zona]] = cola.pop();
        if (visto.has(actual)) continue;
        visto.set(actual, zona);
        for (const [vecino, peso] of grafo.get(actual) ?? []) {
            if (!visto.has(vecino)) cola.push(d + peso, [vecino, zona]);
        }
    }

    // Voto por mayoría entre los nodos de cada celda — casi siempre
    // coinciden todos; cuando no, gana la zona que alcanzó más primero.
    const cambios = {};
    for (const celda of celdas) {
        if (celda.zonaFijada) continue;
        const nodos = nodosDe.get(celda.clave);
        if (!nodos) continue;
        const conteo = new Map();
        for (const n of nodos) {
            const z = visto.get(n);
            if (z !== undefined) conteo.set(z, (conteo.get(z) ?? 0) + 1);
        }
        let ganadora = null;
        if (!conteo.size) {
            // Celda inalcanzable por la retícula (el grafo puede quedar en
            // trozos si dos mecates no comparten vértices exactos): el pozo
            // más cercano en línea recta. Mejor aproximado que quedarse
            // callado con la zona vieja. Misma nota en el gemelo Python.
            const centro = desdeClave(nodos.values().next().value);
            let mejorD = Infinity;
            for (const [numero, pozo] of pozos) {
                const d = metros(centro, pozo);
                if (d < mejorD) { mejorD = d; ganadora = numero; }
            }
        } else {
            let mejor = -1;
            for (const [z, c] of conteo) {
                if (c > mejor) { mejor = c; ganadora = z; }
            }
        }
        if (ganadora !== null && ganadora !== celda.zonaNumero) cambios[celda.clave] = ganadora;
    }

    // Ninguna bomba se queda sin nada que regar: con dos pozos casi en el
    // mismo punto, el frente de onda de uno gana el voto en TODAS las
    // celdas y la otra zona sale vacía — una bomba comprada que no riega
    // nada. Toda zona con pozo se lleva al menos el mecate más cercano al
    // suyo, y solo se le quita a una que quede con más de uno. Misma nota y
    // mismo criterio en `trazado.py::asignar_zonas`.
    if (pozos.size > 1) {
        const libres = celdas.filter((c) => !c.zonaFijada && nodosDe.get(c.clave));
        const final = new Map(libres.map((c) => [c.clave, cambios[c.clave] ?? c.zonaNumero]));
        const previa = new Map(libres.map((c) => [c.clave, c.zonaNumero]));
        const centroDe = new Map(
            libres.map((c) => [c.clave, desdeClave(nodosDe.get(c.clave).values().next().value)]));
        const cuantas = new Map();
        for (const z of final.values()) cuantas.set(z, (cuantas.get(z) ?? 0) + 1);
        for (const numero of [...pozos.keys()].sort((a, b) => a - b)) {
            if (cuantas.get(numero)) continue;
            const candidatas = [...final.keys()]
                .filter((c) => (cuantas.get(final.get(c)) ?? 0) > 1)
                .sort((a, b) => metros(centroDe.get(a), pozos.get(numero))
                    - metros(centroDe.get(b), pozos.get(numero)));
            if (!candidatas.length) continue;
            const elegida = candidatas[0];
            cuantas.set(final.get(elegida), cuantas.get(final.get(elegida)) - 1);
            final.set(elegida, numero);
            cuantas.set(numero, 1);
            if (previa.get(elegida) !== numero) cambios[elegida] = numero;
            else delete cambios[elegida];
        }
    }
    return cambios;
}

/**
 * Qué hacer con las zonas extra de una parcela al guardar: cuáles crear,
 * cuáles actualizar y cuáles borrar.
 *
 * ── El defecto que arregla ──────────────────────────────────────────────
 *
 * `MapPage.jsx::_crearZonasExtra` hacía POST a `/zonas` por CADA entrada de
 * `datos.zonas_extra`, siempre. Al editar una parcela, `NuevaParcelaModal`
 * rellena `zonasExtra` con las zonas que YA existen en la base
 * (`parcelaExistente.zonas`, ver su efecto de hidratación), así que guardar
 * sin tocar nada volvía a crearlas — y `crear_zona` numera con
 * `max(numero) + 1` (backend/app/gis/routes.py), así que cada guardado
 * añadía copias con números nuevos:
 *
 *     zonas 1,2        → guardar → 1,2,3        (3 = copia de 2)
 *     zonas 1,2,3      → guardar → 1,2,3,4,5
 *     zonas 1,2,3,4,5  → guardar → 1,…,9
 *
 * Se duplica en cada guardado. Reportado tal cual: "se crea como zona nueva
 * y si trato de editar se va achocando hasta crear infinitas zonas nuevas".
 *
 * Y el segundo defecto de la misma función: el PATCH de después solo
 * mandaba `orientacion` y `redConduccion`, nunca `puntoEquipo` — mover el
 * pozo de una zona extra no se guardaba jamás. Aquí el pozo va en los
 * campos como los otros dos.
 *
 * ── Por qué una función pura y aparte ───────────────────────────────────
 *
 * Es el reparto de tres llamadas de red distintas sobre una lista; el error
 * era de LÓGICA, no de red. Así se puede fijar en una prueba de Node
 * (`__pruebas__/plan_zonas.check.mjs`) sin levantar ni backend ni navegador.
 *
 * @param {Array<{numero:number}>} deseadas  las zonas extra que el usuario
 *        quiere que existan al terminar (lo que trae `datos.zonas_extra`).
 * @param {Array<number>} existentes  los `numero` de las zonas extra que la
 *        parcela YA tiene en la base (sin la 1, que no es una zona extra).
 * @returns {{crear: Array, actualizar: Array, borrar: Array<number>}}
 */
export function planZonas(deseadas, existentes = []) {
    // La 1 nunca es una zona extra: son las columnas de la parcela misma y
    // se guardan con el PATCH normal. Si se colara aquí, el backend
    // devolvería 400 ("La Zona 1 se edita con PATCH /parcelas/<id>").
    const enBase = new Set((existentes ?? []).filter((n) => n >= 2));
    const conservadas = new Set();
    const crear = [];
    const actualizar = [];

    for (const z of deseadas ?? []) {
        if (z == null) continue;
        if (z.numero >= 2 && enBase.has(z.numero)) {
            conservadas.add(z.numero);
            actualizar.push(z);
        } else {
            crear.push(z);
        }
    }

    // Lo que estaba en la base y ya no se quiere. Sin esto, "quitar zona"
    // en el asistente (`quitarZonaActiva`) solo la borraba de la pantalla:
    // al reabrir la parcela seguía ahí.
    const borrar = [...enBase].filter((n) => !conservadas.has(n)).sort((a, b) => a - b);

    return { crear, actualizar, borrar };
}

/**
 * Deja en el servidor las zonas extra como quedaron en el asistente: borra las que se quitaron,
 * actualiza las que ya existían, crea las nuevas y al final reparte los mecates por cercanía sobre
 * la tubería (POST /zonas/reasignar), respetando los que se movieron a mano (`fijar`).
 *
 * `extras`: [{numero, pozo, orientacion, red?}] (`red` solo si cambió lo quitado de la tubería:
 * objeto, o null para que el servidor la vuelva a trazar). `existentes`: los números que la parcela
 * YA tiene en la base. `manual`: {clave: numeroLocal}. Los números locales pueden no coincidir con
 * los que da el servidor (numera con max + 1), así que los mecates fijados se mandan ya traducidos.
 * Devuelve true si todo quedó; false si algo falló (la parcela ya está guardada).
 */
export async function sincronizarZonas(parcelaId, extras, existentes = [], manual = {}) {
  const base = `/api/gis/parcelas/${parcelaId}/zonas`
  const { crear, actualizar, borrar } = planZonas(extras, existentes)
  const real = {} // numero local → numero en la base
  try {
    for (const n of borrar) await apiFetch(`${base}/${n}`, { method: 'DELETE' })
    for (const z of actualizar) {
      real[z.numero] = z.numero
      await apiFetch(`${base}/${z.numero}`, { method: 'PATCH', body: JSON.stringify({ punto_equipo: z.pozo ?? null, orientacion_equipo_grados: z.orientacion ?? null, ...(z.red !== undefined ? { red_conduccion: z.red } : {}) }) })
    }
    for (const z of [...crear].sort((a, b) => a.numero - b.numero)) {
      // El rumbo va CON el pozo: el servidor valida la zona del equipo con los dos (gis/recinto_equipo.py).
      const r = await apiFetch(base, { method: 'POST', body: JSON.stringify({ punto_equipo: z.pozo ?? null, orientacion_equipo_grados: z.orientacion ?? null }) })
      const n = r?.parcela?.zonas?.at(-1)?.numero
      if (!n) continue
      real[z.numero] = n
      if (z.red) await apiFetch(`${base}/${n}`, { method: 'PATCH', body: JSON.stringify({ red_conduccion: z.red }) })
    }
  } catch { return false }
  const fijar = Object.entries(manual).map(([clave, n]) => ({ clave, zona_numero: n === 1 ? 1 : real[n] })).filter((f) => f.zona_numero)
  // El reparto automático es una comodidad: si falla, las zonas y sus pozos ya quedaron.
  // Devuelve la parcela COMO QUEDÓ (con todas sus zonas y el reparto): el resumen del asistente la enseña.
  try {
    const r = await apiFetch(`${base}/reasignar`, { method: 'POST', body: JSON.stringify(fijar.length ? { fijar } : {}) })
    return r?.parcela ?? true
  } catch { return true /* se reparte al volver a guardar */ }
}
