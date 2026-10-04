// La data de las guías de Agronomía, pedida UNA vez y compartida entre la
// guía y la vista previa de cada panel de edición (hay un panel por fila:
// sin esto serían decenas de peticiones iguales). Se olvida al guardar un
// parámetro, para que lo siguiente que se lea ya sea lo nuevo.
import { apiFetch } from '../../utils/apiCliente';

let guia = null;

export function pedirGuiaParametros() {
    guia ??= apiFetch('/api/calculos/parametros').catch((e) => { guia = null; throw e; });
    return guia;
}

export function olvidarGuiaParametros() {
    guia = null;
}

/** "Así cambiaría tu parcela": el backend la calcula con y sin el valor
 *  nuevo, sin guardar nada (POST /api/calculos/parametros/simular). */
export function simularParametro({ clave, escenario, valor }) {
    return apiFetch('/api/calculos/parametros/simular', {
        method: 'POST',
        body: JSON.stringify({ clave, escenario, valor }),
    });
}
