import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiCliente';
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

    const refrescar = useCallback(() => {
        if (!hayCuenta) return;
        apiFetch('/api/calculos/proyectos/sin-ver')
            .then(({ sin_ver: n, proyectos }) =>
                setDatos({ sinVer: n ?? 0, proyectos: proyectos || [] }))
            .catch(() => { /* sin conteo, la campana simplemente no marca */ });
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
            setDatos((p) => ({
                sinVer: Math.max(0, p.sinVer - ids.length),
                proyectos: p.proyectos.filter((x) => !ids.includes(x.proyecto_id)),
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
            suscribir('PROYECTO_GUARDADO', refrescar),
            suscribir('REPORTE_LISTO', refrescar),
            // El progreso del documento, mientras se genera. Sin esto la
            // barra solo se movería al terminar, que es cuando ya no sirve:
            // lo que hace llevadera una espera es verla avanzar.
            suscribir('REPORTE_PROGRESO', refrescar),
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
