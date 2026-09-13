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

import { suscribir } from '../utils/hubSocket';

// Cuánto se espera el aviso final antes de darlo por perdido. La tarea lo
// publica SIEMPRE, también cuando revienta (ver `_terminar_busqueda` en
// app/tasks.py), así que esto solo cubre que el worker muera de golpe o que
// el socket esté caído. Sin este tope el botón se quedaría en "Buscando…"
// para siempre, que es peor que decir que no se sabe.
//
// TIENE que ser mayor que el límite duro de la tarea
// (`SEGUNDOS_BUSQUEDA_TIENDAS_DURO`, 270 s): el servidor sabe POR QUÉ paró
// y lo dice con esas palabras ("tardó más de 4 minutos y se detuvo"),
// mientras que este plantón solo sabe que no llegó nada. Si se cruzaran,
// ganaría siempre el mensaje que menos explica.
const ESPERA_MAXIMA_MS = 6 * 60 * 1000;

export default function useBusquedaTiendas() {
    // `{clave: {progreso, diagnostico, error}}`. Un mapa y no un solo id:
    // se pueden lanzar dos búsquedas y hay que poder ver las dos.
    const [estados, setEstados] = useState({});
    const [enCurso, setEnCurso] = useState(() => new Set());

    // Las búsquedas vivas, con la función que las resuelve cuando llega su
    // aviso final. Un ref y no estado: el suscriptor se registra UNA vez y
    // no debe rehacerse a cada cambio, o se perdería el aviso justo en el
    // hueco entre desuscribirse y volver a suscribirse.
    const vivas = useRef(new Map());

    const cerrar = useCallback((clave) => {
        const viva = vivas.current.get(clave);
        if (viva?.temporizador) clearTimeout(viva.temporizador);
        vivas.current.delete(clave);
        setEnCurso((s) => {
            const siguiente = new Set(s);
            siguiente.delete(clave);
            return siguiente;
        });
    }, []);

    useEffect(() => {
        const soltarProgreso = suscribir('BUSQUEDA_TIENDAS_PROGRESO', (ev) => {
            // Un aviso de una búsqueda que ya terminó puede cruzarse con el
            // final: llegan por caminos distintos y no hay orden garantizado.
            if (!ev?.clave || !vivas.current.has(ev.clave)) return;
            setEstados((p) => ({
                ...p,
                [ev.clave]: {
                    ...(p[ev.clave] || {}),
                    progreso: { progreso: ev.progreso, paso: ev.paso },
                },
            }));
        });

        const soltarListo = suscribir('BUSQUEDA_TIENDAS_LISTA', (ev) => {
            if (!ev?.clave) return;
            const viva = vivas.current.get(ev.clave);
            setEstados((p) => ({
                ...p,
                [ev.clave]: ev.error
                    ? { error: ev.error }
                    : { diagnostico: ev.diagnostico ?? null },
            }));
            cerrar(ev.clave);
            viva?.resolver?.(ev);
        });

        return () => { soltarProgreso?.(); soltarListo?.(); };
    }, [cerrar]);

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
    const buscar = useCallback(async (clave, peticion) => {
        if (vivas.current.has(clave)) return null;

        let resolver;
        const terminado = new Promise((r) => { resolver = r; });
        const temporizador = setTimeout(() => {
            setEstados((p) => ({
                ...p,
                [clave]: {
                    error: 'La búsqueda no contestó. Puede que siga corriendo: '
                        + 'vuelve a entrar en un momento antes de repetirla.',
                },
            }));
            cerrar(clave);
            resolver(null);
        }, ESPERA_MAXIMA_MS);

        vivas.current.set(clave, { resolver, temporizador });
        setEnCurso((s) => new Set(s).add(clave));
        setEstados((p) => ({
            ...p,
            // Se limpia lo de la vez anterior y se arranca con un paso
            // propio: sin esto, el primer segundo enseña el resultado viejo,
            // que es peor que no enseñar nada.
            [clave]: { progreso: { progreso: 0, paso: 'Encolando la búsqueda' } },
        }));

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
            setEstados((p) => ({
                ...p,
                [clave]: {
                    error: err?.mensaje || err?.message
                        || 'No se pudo buscar más tiendas.',
                },
            }));
            cerrar(clave);
            throw err;
        }
    }, [cerrar]);

    /** Cerrar el mini-estado de una fila sin tocar las demás. */
    const limpiar = useCallback((clave) => setEstados((p) => {
        const siguiente = { ...p };
        delete siguiente[clave];
        return siguiente;
    }), []);

    return {
        estados,
        buscando: (clave) => enCurso.has(clave),
        estadoDe: (clave) => estados[clave] || null,
        buscar,
        limpiar,
    };
}
