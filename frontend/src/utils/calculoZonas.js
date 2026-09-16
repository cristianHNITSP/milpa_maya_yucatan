// El cálculo de una parcela es el de sus ZONAS (1..N). Gemelo de
// backend/app/calculos/por_zona.py y de sus endpoints:
//
//   POST   /api/calculos/parcelas/<id>/calculo                 calcula y deja el precálculo
//   GET    /api/calculos/parcelas/<id>/calculo                 el precálculo, si sigue valiendo
//   DELETE /api/calculos/parcelas/<id>/calculo                 lo descarta
//   GET    /api/calculos/parcelas/<id>/calculo/zonas/<n>       detalle de una zona (precálculo)
//   GET    /api/calculos/proyectos/<id>/zonas                  resumen de lo guardado
//   GET    /api/calculos/proyectos/<id>/zonas/<n>              detalle de una zona (guardado)
//   GET    /api/calculos/parcelas/<id>/calculo/horario         cuándo regar, todas las zonas (precálculo)
//   GET    /api/calculos/proyectos/<id>/horario                cuándo regar, todas las zonas (guardado)
//
// El RESUMEN (pestañas, trazado del mapa, lista de compra) llega entero; el
// DETALLE de cada zona (resultado, memoria, horario) solo cuando se abre su
// pestaña, y se recuerda mientras no cambie el cálculo del que salió.
import { apiFetch } from './apiCliente';

export async function calcularParcela(parcelaId) {
    return apiFetch(`/api/calculos/parcelas/${parcelaId}/calculo`, { method: 'POST' });
}

export async function leerPrecalculo(parcelaId) {
    const { precalculo } = await apiFetch(`/api/calculos/parcelas/${parcelaId}/calculo`);
    return precalculo ?? null;
}

export function descartarPrecalculo(parcelaId) {
    return apiFetch(`/api/calculos/parcelas/${parcelaId}/calculo`, { method: 'DELETE' });
}

export function resumenGuardado(proyectoId) {
    return apiFetch(`/api/calculos/proyectos/${proyectoId}/zonas`);
}

/** De qué cálculo es un detalle: no se puede reutilizar el de otro. */
export function claveDeDetalle(resumen, numero, escenario) {
    if (!resumen) return null;
    const version = resumen.origen === 'guardado'
        ? `g${resumen.proyecto_id}@${resumen.calculado_en}`
        : `p${resumen.parcela_id}@${resumen.firma}@${resumen.calculado_en}`;
    return `${version}|${numero}|${escenario}`;
}

export function pedirDetalleZona(resumen, numero, escenario) {
    const q = `?escenario=${encodeURIComponent(escenario)}`;
    return resumen.origen === 'guardado'
        ? apiFetch(`/api/calculos/proyectos/${resumen.proyecto_id}/zonas/${numero}${q}`)
        : apiFetch(`/api/calculos/parcelas/${resumen.parcela_id}/calculo/zonas/${numero}${q}`);
}

/** Cuándo regar de TODAS las zonas y el sol compartido de la parcela. */
export function pedirHorario(resumen, escenario) {
    const q = `?escenario=${encodeURIComponent(escenario)}`;
    return resumen.origen === 'guardado'
        ? apiFetch(`/api/calculos/proyectos/${resumen.proyecto_id}/horario${q}`)
        : apiFetch(`/api/calculos/parcelas/${resumen.parcela_id}/calculo/horario${q}`);
}

/** Las zonas que sí tienen cálculo. */
export function zonasConDatos(resumen) {
    return (resumen?.zonas ?? []).filter((z) => Object.keys(z.escenarios ?? {}).length > 0);
}

/** La zona que se enseña: la pedida si existe y tiene datos; si no, la
 *  primera con datos; si no hay ninguna, la primera a secas. */
export function zonaValida(resumen, pedida) {
    const zonas = resumen?.zonas ?? [];
    if (!zonas.length) return null;
    const conDatos = zonasConDatos(resumen);
    if (zonas.some((z) => z.numero === pedida)) return pedida;
    return (conDatos[0] ?? zonas[0]).numero;
}

/** El escenario que se enseña de una zona: el pedido o el que haya. */
export function escenarioDe(zona, pedido) {
    const disponibles = Object.keys(zona?.escenarios ?? {});
    if (disponibles.includes(pedido)) return pedido;
    return disponibles.includes('neutro') ? 'neutro' : (disponibles[0] ?? null);
}

/**
 * El dibujo del mapa. Con una zona, el suyo tal cual. Con varias, TODAS a
 * la vez: el equipo de cada pozo con "(zona N)" en su nombre, y los
 * emisores de cada una — así el mapa enseña las N bombas aunque la
 * pestaña abierta sea una. Los rótulos de cultivo no llevan sufijo: el
 * backend ya los manda por zona y el nombre del cultivo es el que el
 * agricultor conoce.
 */
export function trazadoDelResumen(resumen, escenario) {
    const zonas = resumen?.zonas ?? [];
    const conTrazado = zonas
        .map((z) => ({
            numero: z.numero,
            // El del escenario elegido; si esa zona no lo trae, el que haya.
            // Una zona sin su dibujo desaparecería del mapa entero.
            t: z.trazado?.[escenarioDe(z, escenario)]
                ?? z.trazado?.neutro ?? Object.values(z.trazado ?? {}).find(Boolean),
        }))
        .filter((z) => z.t);
    if (!conTrazado.length) return null;
    if (zonas.length === 1) return conTrazado[0].t;
    const equipo = [];
    const emisores = [];
    for (const { numero, t } of conTrazado) {
        for (const f of t.equipo?.features ?? []) {
            const etiqueta = f.properties?.etiqueta;
            equipo.push(etiqueta && f.properties?.tipo !== 'cultivo'
                ? { ...f, properties: { ...f.properties, etiqueta: `${etiqueta} (zona ${numero})` } }
                : f);
        }
        emisores.push(...(t.emisores?.features ?? []));
    }
    return {
        equipo: { type: 'FeatureCollection', features: equipo },
        emisores: { type: 'FeatureCollection', features: emisores },
    };
}

/** ¿El precálculo es más nuevo que lo guardado? Entonces manda él. */
export function precalculoManda(precalculo, propuestaGuardada) {
    if (!precalculo) return false;
    if (!propuestaGuardada || propuestaGuardada.obsoleta) return true;
    const guardadoEn = Date.parse(propuestaGuardada.actualizadoEn ?? '');
    const calculadoEn = Date.parse(precalculo.calculado_en ?? '');
    if (Number.isNaN(guardadoEn)) return true;
    return !Number.isNaN(calculadoEn) && calculadoEn > guardadoEn;
}
