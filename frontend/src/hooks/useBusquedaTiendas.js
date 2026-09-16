/**
 * La mecánica de "Buscar más tiendas", compartida por las dos pestañas.
 *
 * Catálogo (AdminResumenPage) y Candidatos (CandidatosPanel) tienen el
 * mismo botón y por dentro llaman a la MISMA búsqueda del servidor. Cada
 * pantalla tenía su propio `Set` de "estoy buscando" y su propio toast, y
 * al añadir el paso a paso habrían acabado con dos versiones que se
 * separan a la primera corrección. Aquí vive una.
 *
 * ── El resultado NO viene en la respuesta ───────────────────────────────
 *
 * La búsqueda corre en el worker (app/tasks.py) porque tarda segundos y
 * dentro de la petición ocupaba un worker de gunicorn todo ese rato. La
 * llamada contesta 202 —"encolada"— y lo que importa llega después por el
 * bus de eventos:
 *
 *   BUSQUEDA_TIENDAS_PROGRESO   por dónde va, varias veces
 *   BUSQUEDA_TIENDAS_LISTA      el recuento final, una vez
 *
 * Así que `buscar` no termina cuando contesta el servidor: termina cuando
 * llega el aviso final. Quien llama recibe ese resultado y decide si además
 * recarga su lista.
 *
 * El progreso se PISA con el resultado al terminar: dejar la barra al 100 %
 * junto al recuento hace pensar que sigue trabajando.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
    anotarBusqueda, darPorPerdida, obtenerBusquedas, olvidarBusqueda,
    onCambioBusquedas,
} from '../utils/busquedasEnCurso';

// Sin plantón propio: vive en utils/busquedasEnCurso.js (`vigilar`), que
// sigue contando con esta pantalla desmontada y desde la ÚLTIMA señal, no
// desde el arranque. El de aquí (6 min desde el arranque, cancelado al
// desmontar) fue justo lo que dejó la barra en 90 % cuando el worker se
// reinició a mitad: el usuario había cambiado de sección.

export default function useBusquedaTiendas() {
    // ── El estado NO vive aquí ──────────────────────────────────────────
    //
    // Vivía: `estados` y `enCurso` eran `useState` de este hook, y las
    // búsquedas vivas un `useRef`. Con eso, salir de la sección
    // desmontaba el componente, se iban las suscripciones y el mapa de
    // vivas, y los avisos que el worker seguía publicando caían al vacío
    // — al volver, la pantalla no sabía que había una búsqueda en curso y
    // el candado del servidor seguía tomado. Reportado: "si cambio de
    // sección el worker de Celery muere buscando" (no muere: la pantalla
    // deja de escuchar) y "se quedó bucleado".
    //
    // Ahora la fuente es `utils/busquedasEnCurso.js`, que vive en el
    // MÓDULO y escucha el bus una sola vez. Este hook solo se asoma: la
    // API que ven las dos pantallas (`buscando`, `estadoDe`, `buscar`,
    // `limpiar`) no cambia.
    const [tabla, setTabla] = useState(obtenerBusquedas);
    useEffect(() => onCambioBusquedas(setTabla), []);

    // Las promesas que esperan el final, SOLO de las búsquedas lanzadas
    // desde esta pantalla: quien pulsó el botón quiere `await`. Las de
    // otras pantallas se ven igual (vienen del módulo) pero no hay a quién
    // resolverle.
    const vivas = useRef(new Map());

    const cerrar = useCallback((clave) => { vivas.current.delete(clave); }, []);

    // El final de una búsqueda propia resuelve su promesa. Se mira la
    // TABLA en vez de suscribirse al bus otra vez: así no hay dos fuentes
    // que puedan discrepar.
    useEffect(() => {
        for (const [clave, viva] of vivas.current.entries()) {
            const b = tabla[clave];
            if (b && b.terminadaEn) {
                cerrar(clave);
                viva.resolver?.(b);
            }
        }
    }, [tabla, cerrar]);

    // Al desmontar NO se cancela nada ni se limpia el módulo: la búsqueda
    // sigue, el panel de avisos la sigue enseñando y el aviso final lo da
    // el módulo. Solo se sueltan las promesas propias, que ya no tienen a
    // quién contestar.
    useEffect(() => () => { vivas.current.clear(); }, []);

    // La forma que las dos pantallas ya consumen: `{progreso: {...}}`
    // mientras trabaja, `{diagnostico}` o `{error}` al terminar.
    const estados = {};
    for (const b of Object.values(tabla)) {
        estados[b.clave] = b.terminadaEn
            ? (b.error ? { error: b.error } : { diagnostico: b.diagnostico ?? null })
            : { progreso: { progreso: b.progreso ?? 0, paso: b.paso ?? '' } };
    }

    /**
     * Lanza la búsqueda y espera a su aviso final.
     *
     * `clave` tiene que coincidir con la que publica el servidor
     * (`<recurso>:<id>` para el catálogo, `candidato:<id>` para
     * candidatos): es lo que empareja cada aviso con su fila. El servidor
     * la devuelve también en el 202, así que si alguna vez dejaran de
     * coincidir se ve aquí en vez de en silencio.
     *
     * `peticion` es la llamada concreta, que cada pantalla ya tiene.
     * Devuelve el payload del aviso final.
     */
    const buscar = useCallback(async (clave, peticion, etiquetas = {}) => {
        if (vivas.current.has(clave)) return null;
        // Y tampoco si la lanzó OTRA pantalla y sigue viva: el candado del
        // servidor contestaría 409 y el usuario vería un error donde en
        // realidad hay trabajo en curso.
        const yaViva = obtenerBusquedas()[clave];
        if (yaViva && !yaViva.terminadaEn) return null;

        let resolver;
        const terminado = new Promise((r) => { resolver = r; });
        vivas.current.set(clave, { resolver });
        // Al módulo: de aquí lo leen esta pantalla Y el panel de avisos.
        anotarBusqueda(clave, etiquetas);

        try {
            const respuesta = await peticion();
            if (respuesta?.clave && respuesta.clave !== clave) {
                // La pantalla y el servidor no están de acuerdo en cómo se
                // llama esta búsqueda, así que ningún aviso va a llegar.
                // Mejor decirlo que dejar la barra girando.
                throw new Error(
                    `El servidor identificó la búsqueda como "${respuesta.clave}".`);
            }
            // Encolada. Lo que importa llega por el bus, no por aquí.
            return await terminado;
        } catch (err) {
            // Sin anunciar: se relanza y la pantalla lo dice con su propio
            // texto de respaldo (ver `darPorPerdida`).
            darPorPerdida(clave, err?.mensaje || err?.message
                || 'No se pudo buscar más tiendas.', { anunciar: false });
            cerrar(clave);
            throw err;
        }
    }, [cerrar]);

    /** Cerrar el mini-estado de una fila sin tocar las demás. */
    const limpiar = useCallback((clave) => olvidarBusqueda(clave), []);

    return {
        estados,
        buscando: (clave) => Boolean(tabla[clave] && !tabla[clave].terminadaEn),
        estadoDe: (clave) => estados[clave] || null,
        buscar,
        limpiar,
    };
}
