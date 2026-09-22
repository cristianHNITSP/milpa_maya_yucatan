import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiCliente';
import { vaciarLecturasCompartidas } from '../utils/peticionCompartida';
import { suscribir, iniciarHub, RECONECTADO } from '../utils/hubSocket';
import { useAuth } from '../context/AuthContext';

/**
 * Parcelas dimensionadas que su dueño todavía no ha visto.
 *
 * Hermano de `useAvisosReportes` y con el mismo reparto, porque la lección ya
 * estaba aprendida y no había por qué volver a aprenderla:
 *
 *   · la marca de visto vive en la BASE (`proyecto_dimensionamiento.visto_en`)
 *     y no en `localStorage`. Un proyecto guardado con la app cerrada tiene
 *     que seguir avisando al volver, y leerlo en el teléfono tiene que contar
 *     en el ordenador;
 *   · el socket es una COMODIDAD, no un requisito: sin él el aviso aparece
 *     igual al entrar y al abrir el panel. Con él aparece en el momento.
 *
 * ── Por qué un hook aparte y no ampliar el de reportes ─────────────────────
 * Son dos cosas distintas con dos ciclos distintos: el proyecto se guarda de
 * golpe y el documento tarda. Meterlos en el mismo estado obligaría a que el
 * aviso del proyecto esperara al documento para aparecer — y lo que se quiere
 * es justo lo contrario: decir «ya quedó» de inmediato y que el documento
 * llegue después, sin que nadie se quede mirando una pantalla quieta.
 *
 * El estado del documento SÍ viaja aquí (`proyecto.documento`), pegado a cada
 * proyecto: sin eso la pantalla tendría que pedir los reportes aparte solo
 * para saber si enseñar «Ver documento» o «Generando…».
 */
const suscritos = new Set();
const avisarATodos = () => suscritos.forEach((cb) => cb());

export function useAvisosProyectos() {
    const { sesion } = useAuth();
    const hayCuenta = sesion?.tipo === 'usuario';
    const [datos, setDatos] = useState({ sinVer: 0, proyectos: [] });

    // Devuelve el arreglo recién traído (mismo patrón que `cargarLista` de
    // useAvisosReportes.js): quien llama y necesita el dato FRESCO ya, no el
    // que quedó en el cierre de antes del `await`, lo puede leer del
    // resultado en vez de leer `datos.proyectos` justo después de llamar.
    const refrescar = useCallback(() => {
        if (!hayCuenta) return Promise.resolve([]);
        // La ráfaga de ocho peticiones idénticas que se veía en los
        // registros del backend (este hook vive en TRES sitios y un solo
        // aviso del hub los despierta a todos) la colapsa `apiFetch`, que
        // deduplica CUALQUIER GET en vuelo. Ver utils/peticionCompartida.js.
        return apiFetch('/api/calculos/proyectos/sin-ver')
            .then(({ sin_ver: n, proyectos }) => {
                const lista = proyectos || [];
                setDatos({ sinVer: n ?? 0, proyectos: lista });
                return lista;
            })
            .catch(() => {
                // sin conteo, la campana simplemente no marca
                return [];
            });
    }, [hayCuenta]);

    /** Marca los que se acaban de enseñar — por id, no «todos»: entre pedir
     *  la lista y marcarla pudo entrar otro. */
    const marcarVistos = useCallback(async (ids) => {
        if (!hayCuenta || !ids?.length) return;
        try {
            await apiFetch('/api/calculos/proyectos/marcar-vistos', {
                method: 'POST',
                body: JSON.stringify({ proyecto_ids: ids }),
            });
            // Se QUEDAN en la lista, marcados como vistos: el panel los enseña
            // apagados, como los reportes leídos (el servidor también devuelve
            // los vistos de la última semana).
            setDatos((p) => ({
                sinVer: Math.max(0, p.sinVer - ids.length),
                proyectos: p.proyectos.map((x) => (ids.includes(x.proyecto_id) ? { ...x, visto: true } : x)),
            }));
            avisarATodos();
        } catch { /* recuperable solo: al volver a entrar se vuelve a pedir */ }
    }, [hayCuenta]);

    useEffect(() => {
        if (!hayCuenta) return undefined;
        refrescar();
        iniciarHub();
        // Cuatro momentos: al montar (lo que pasó mientras no estabas), al
        // guardar un proyecto, al terminar su documento —que cambia el estado
        // del aviso de «generando» a «listo»— y al reconectar.
        const sueltas = [
            // Los dos vacían antes de refrescar: el cambio ocurrió en el
            // SERVIDOR y no por una escritura de este navegador, así que
            // `apiFetch` no lo sabe y serviría lo traído hace un instante.
            suscribir('PROYECTO_GUARDADO', () => { vaciarLecturasCompartidas(); refrescar(); }),
            suscribir('REPORTE_LISTO', () => { vaciarLecturasCompartidas(); refrescar(); }),
            // El progreso del documento, mientras se genera. Sin esto la
            // barra solo se movería al terminar, que es cuando ya no sirve:
            // lo que hace llevadera una espera es verla avanzar.
            //
            // Se aplica el dato DEL EVENTO, sin volver a preguntar: el aviso
            // ya trae el porcentaje y el paso. Recargando la lista entera
            // eran ocho peticiones por documento para pintar una barra cuyo
            // valor venía en el mensaje.
            suscribir('REPORTE_PROGRESO', (ev) => {
                if (!ev?.proyecto_id) { refrescar(); return; }
                setDatos((p) => ({
                    ...p,
                    proyectos: p.proyectos.map((x) => (x.proyecto_id === ev.proyecto_id
                        ? {
                            ...x,
                            documento: {
                                ...(x.documento ?? {}),
                                id: ev.reporte_id ?? x.documento?.id,
                                estado: 'generando',
                                progreso: ev.progreso,
                                paso: ev.paso,
                            },
                        }
                        : x)),
                }));
            }),
            suscribir(RECONECTADO, refrescar),
        ];
        suscritos.add(refrescar);
        return () => {
            sueltas.forEach((f) => f?.());
            suscritos.delete(refrescar);
        };
    }, [hayCuenta, refrescar]);

    return { sinVer: datos.sinVer, proyectos: datos.proyectos,
             refrescar, marcarVistos };
}
