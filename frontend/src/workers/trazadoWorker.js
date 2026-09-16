// Worker del trazado de tubería del paso 4 (utils/planTuberia.js): reparto por
// zonas y red de conducción, fuera del hilo principal. Una petición a la vez;
// el cliente (utils/trazadoEnSegundoPlano.js) solo manda la más reciente.
import { planTuberia } from '../utils/planTuberia';

self.onmessage = (e) => {
    const { id, datos } = e.data;
    const t0 = performance.now();
    try {
        const resultado = planTuberia(datos);
        self.postMessage({ id, ok: true, resultado, ms: performance.now() - t0 });
    } catch (err) {
        self.postMessage({ id, ok: false, error: err?.message ?? String(err) });
    }
};
