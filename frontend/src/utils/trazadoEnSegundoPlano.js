// Cliente del worker de trazado (workers/trazadoWorker.js).
//
// ── "El último gana" ────────────────────────────────────────────────────
// Arrastrando el pozo llegan decenas de posiciones por segundo. Encolarlas
// todas haría que la tubería dibujada fuera cada vez más atrás del dedo. Se
// calcula UNA a la vez; si mientras tanto llegan más, solo se guarda la
// última, y es la que se manda al terminar. Las intermedias se descartan.
//
// Sin workers (entorno sin `Worker`, o el worker no pudo arrancar) se calcula
// en el hilo principal, con el mismo resultado.
import { planTuberia } from './planTuberia';
import { perfEvento } from './perfLog';

let worker = null;
let sinWorker = typeof Worker === 'undefined';
// Global y no por canal: varios componentes comparten el mismo worker y cada
// uno debe reconocer SOLO sus respuestas.
let idSig = 0;

function obtenerWorker() {
    if (worker || sinWorker) return worker;
    try {
        worker = new Worker(new URL('../workers/trazadoWorker.js', import.meta.url), { type: 'module' });
    } catch {
        sinWorker = true;
    }
    return worker;
}

/**
 * Crea un canal de trazado para un componente. `pedir(datos)` devuelve una
 * promesa con `{zonaDeCelda, conduccion}` de ESOS datos, o se rechaza con
 * `{descartado: true}` si otra petición más nueva la reemplazó antes de
 * empezar. `cerrar()` descarta lo pendiente.
 */
export function crearCanalTrazado() {
    let enCurso = null;       // { id, resolver, rechazar }
    let pendiente = null;     // { datos, resolver, rechazar }
    let cerrado = false;
    let escuchando = null;

    function lanzar({ datos, resolver, rechazar }) {
        const w = obtenerWorker();
        if (!w) {
            const t0 = performance.now();
            try { resolver(planTuberia(datos)); } catch (err) { rechazar(err); }
            perfEvento('trazado', performance.now() - t0, { 'hilo principal': true });
            return;
        }
        const id = ++idSig;
        enCurso = { id, resolver, rechazar };
        if (escuchando !== w) { w.addEventListener('message', alResponder); escuchando = w; }
        w.postMessage({ id, datos });
    }

    function lanzarPendiente() {
        if (cerrado || !pendiente) return;
        const p = pendiente;
        pendiente = null;
        lanzar(p);
    }

    function alResponder(e) {
        const { id, ok, resultado, error, ms } = e.data;
        if (!enCurso || enCurso.id !== id) return;
        const { resolver, rechazar } = enCurso;
        enCurso = null;
        perfEvento('trazado', ms ?? null, { worker: true });
        if (ok) resolver(resultado); else rechazar(new Error(error));
        lanzarPendiente();
    }




    return {
        pedir(datos) {
            return new Promise((resolver, rechazar) => {
                if (cerrado) { rechazar({ descartado: true }); return; }
                if (pendiente) pendiente.rechazar({ descartado: true });
                pendiente = { datos, resolver, rechazar };
                if (!enCurso) lanzarPendiente();
            });
        },
        cerrar() {
            cerrado = true;
            pendiente?.rechazar({ descartado: true });
            pendiente = null;
            // La que está en curso TAMBIÉN se descarta: dejarla sin resolver
            // colgaba a quien la esperaba (el aviso de espera se quedaba
            // girando para siempre tras guardar la parcela, reportado).
            enCurso?.rechazar({ descartado: true });
            enCurso = null;
            escuchando?.removeEventListener('message', alResponder);
            escuchando = null;
        },
    };
}
