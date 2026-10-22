// Zonas de riego: un pozo/bomba MÁS en la misma parcela ("Anexar otra
// infraestructura", paso 4 del asistente). La Zona 1 sigue siendo las
// columnas de siempre en `parcela` (`guardarParcelaTrazada`/
// `actualizarParcelaTrazada`, utils/parcelasGuardadas.js) — estas cuatro
// funciones son SOLO para la Zona 2 en adelante, gemelas de los cuatro
// endpoints en backend/app/gis/routes.py.
import { apiFetch } from './apiCliente';

/** Anexa una zona nueva. `puntoEquipo` es opcional — se puede crear vacía
 *  y marcar el pozo después, igual que la 1. Devuelve la parcela completa
 *  (con `zonas`, todas, la 1 incluida). */
export async function crearZona(parcelaId, puntoEquipo = null) {
    const { parcela } = await apiFetch(`/api/gis/parcelas/${parcelaId}/zonas`, {
        method: 'POST',
        body: JSON.stringify({ punto_equipo: puntoEquipo }),
    });
    return parcela;
}

/** Mueve el pozo, fija la orientación, elige la forma de regar por
 *  aspersión (`aspersionAlta`) o guarda la tubería trazada de una zona (2
 *  en adelante — la 1 se edita con `actualizarParcelaTrazada`).
 *  `redConduccion: null` con `redBorrada: true` es "el agricultor la
 *  borró a mano, no se vuelve a trazar sola". */
export async function actualizarZona(parcelaId, numero, {
    puntoEquipo, orientacion, redConduccion, redBorrada, aspersionAlta, aspersionPesada, pozoExistente,
} = {}) {
    const body = {};
    if (aspersionAlta !== undefined) body.aspersion_alta = aspersionAlta;
    if (aspersionPesada !== undefined) body.aspersion_pesada = aspersionPesada;
    if (puntoEquipo !== undefined) body.punto_equipo = puntoEquipo;
    if (orientacion !== undefined) body.orientacion_equipo_grados = orientacion;
    if (pozoExistente !== undefined) body.pozo_existente = pozoExistente;
    if (redConduccion !== undefined) {
        body.red_conduccion = redConduccion;
        if (redConduccion === null && redBorrada) body.red_borrada = true;
    }
    const { parcela } = await apiFetch(`/api/gis/parcelas/${parcelaId}/zonas/${numero}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
    });
    return parcela;
}

/** Quita una zona — sus mecates vuelven a la Zona 1. */
export async function eliminarZona(parcelaId, numero) {
    const { parcela } = await apiFetch(`/api/gis/parcelas/${parcelaId}/zonas/${numero}`, {
        method: 'DELETE',
    });
    return parcela;
}

/** El dimensionamiento de CADA zona por separado (la 1 incluida) más el
 *  agregado — para las pestañas "Total | Zona 1 | Zona 2…" de "Ver
 *  detalles" (MecateDetalleModal.jsx). `detalle=1` para traer el
 *  `resultado` crudo de cada zona: sin él, `resultadoAPropuesta` (ver
 *  utils/dimensionamiento.js) no tiene con qué armar la vista completa.
 *  Devuelve `{zonas: [...], agregado: {...}}`. */
export async function dimensionarPorZona(parcelaId) {
    return apiFetch(`/api/calculos/parcelas/${parcelaId}/zonas/dimensionar?detalle=1`);
}

/** Reparte los mecates entre las zonas por cercanía a la tubería —
 *  "automático por cercanía, con ajuste manual" (lo pedido). `fijar` es
 *  un array de `clave_celda` a marcar como reasignadas A MANO justo antes
 *  de repartir (esas no se tocan ni ahora ni en el próximo reparto). */
export async function reasignarZonas(parcelaId, fijar = []) {
    const datos = await apiFetch(`/api/gis/parcelas/${parcelaId}/zonas/reasignar`, {
        method: 'POST',
        body: JSON.stringify({ fijar }),
    });
    return datos; // { parcela, cambios }
}
