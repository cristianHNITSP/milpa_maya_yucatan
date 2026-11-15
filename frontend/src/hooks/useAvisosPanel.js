import { useEffect, useState } from 'react';
import { conTiempoMinimo } from '../utils/tiempoMinimo';
import { usePrimerosPasos } from './usePrimerosPasos';
import { useAvisosProyectos } from './useAvisosProyectos';
import { useAvisosReportes } from './useAvisosReportes';
import { useAvisosDescargas } from './useAvisosDescargas';
import { useAvisosBusquedas } from './useAvisosBusquedas';

/**
 * Lo que enseña el panel de avisos (la campana), con la lógica que antes vivía
 * dentro de NotificacionesModal.jsx y sin cambiarla.
 *
 * ── Qué se enseña queda fijo; los DATOS de cada uno siguen en vivo ────────
 * `marcarLeidos`/`marcarVistos` avisan al servidor de que algo ya se vio, pero
 * eso no debe cambiar lo que el usuario tiene delante con el panel abierto: la
 * insignia "Nuevo" se apagaba y las tarjetas desaparecían (reportado: "de la
 * nada... todo me dice que es nuevo y luego ya no"). Se congela la LISTA y si
 * cuenta como "Nuevo" (`idsProyectos`, `idsReportes`, `leidoCongelado`,
 * `vistoCongelado`); el resto de cada tarjeta (progreso, paso, si terminó)
 * sigue viniendo de los hooks en vivo, porque ESO sí cambia por razones reales
 * (un reporte con progreso por socket no se puede quedar en el 0 % de cuando se
 * abrió: "algunas notificaciones se quedan congeladas").
 *
 * Todo se asienta ANTES de pintar (`listo`): un solo spinner y nada que se
 * actualice a la vista (pedido explícito).
 */
export default function useAvisosPanel(abierto) {
    const { pasos, cargando } = usePrimerosPasos();
    const { reportes, cargarLista, marcarLeidos } = useAvisosReportes();
    const { proyectos, refrescar: refrescarProyectos, marcarVistos } = useAvisosProyectos();
    const { desactualizados, enCurso: descargasEnCurso, actualizar: actualizarDescarga } = useAvisosDescargas();
    const busquedas = useAvisosBusquedas();
    // El botón "Actualizar" necesita su propia señal (`cargando` solo cubre la
    // primera carga de "Primeros pasos").
    const [refrescando, setRefrescando] = useState(false);

    const [idsProyectos, setIdsProyectos] = useState(null); // null = aún no se abrió
    const [idsReportes, setIdsReportes] = useState(null);
    const [leidoCongelado, setLeidoCongelado] = useState({}); // id → leído, al abrir
    const [vistoCongelado, setVistoCongelado] = useState({}); // id → visto, al abrir
    const [cacheProyectos, setCacheProyectos] = useState({});
    useEffect(() => {
        setCacheProyectos((prev) => {
            let cambio = false;
            const siguiente = { ...prev };
            for (const p of proyectos) {
                if (siguiente[p.proyecto_id] !== p) { siguiente[p.proyecto_id] = p; cambio = true; }
            }
            return cambio ? siguiente : prev;
        });
    }, [proyectos]);

    const listo = idsProyectos !== null && idsReportes !== null;

    useEffect(() => {
        if (!abierto) {
            setIdsProyectos(null);
            setIdsReportes(null);
            return undefined;
        }
        let vivo = true;
        setIdsProyectos(proyectos.map((p) => p.proyecto_id));
        setVistoCongelado(Object.fromEntries(proyectos.map((p) => [p.proyecto_id, Boolean(p.visto)])));
        cargarLista().then((traidos) => {
            if (!vivo) return;
            setLeidoCongelado(Object.fromEntries(traidos.map((r) => [r.id, r.leido])));
            setIdsReportes(traidos.map((r) => r.id));
        });
        return () => { vivo = false; };
        // Solo al abrir/cerrar: los hooks en vivo cambian por razones ajenas.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [abierto]);

    const proyectosVisibles = (idsProyectos ?? [])
        .map((id) => cacheProyectos[id])
        .filter(Boolean)
        .map((p) => {
            const vivo = reportes.find((r) => r.proyecto_id === p.proyecto_id);
            return vivo && vivo !== p.documento ? { ...p, documento: vivo } : p;
        });
    const reportesVisibles = (idsReportes ?? [])
        .map((id) => {
            const r = reportes.find((x) => x.id === id);
            if (!r) return null;
            const leido = id in leidoCongelado ? leidoCongelado[id] : r.leido;
            return leido === r.leido ? r : { ...r, leido };
        })
        .filter(Boolean);

    const recargarYCongelar = () => {
        cargarLista().then((traidos) => {
            setLeidoCongelado(Object.fromEntries(traidos.map((r) => [r.id, r.leido])));
            setIdsReportes(traidos.map((r) => r.id));
        });
    };

    const alActualizar = () => {
        if (refrescando) return;
        setRefrescando(true);
        Promise.all([
            conTiempoMinimo(cargarLista()).then((traidos) => {
                setLeidoCongelado(Object.fromEntries(traidos.map((r) => [r.id, r.leido])));
                setIdsReportes(traidos.map((r) => r.id));
            }),
            conTiempoMinimo(refrescarProyectos()).then((traidos) => {
                setIdsProyectos(traidos.map((p) => p.proyecto_id));
            }),
        ]).finally(() => setRefrescando(false));
    };

    // Ya vistos: se avisa al servidor un momento después de abrir, no antes.
    useEffect(() => {
        if (!abierto || !listo) return undefined;
        const t = setTimeout(() => {
            marcarLeidos();
            marcarVistos(idsProyectos.filter((id) => !vistoCongelado[id]));
        }, 1200);
        return () => clearTimeout(t);
    }, [abierto, listo, marcarLeidos, marcarVistos, idsProyectos, vistoCongelado]);

    const total = proyectosVisibles.length + reportesVisibles.length
        + desactualizados.length + busquedas.vivas.length + busquedas.terminadas.length;

    return {
        pasos, cargando, listo, refrescando, alActualizar, recargarYCongelar, total,
        proyectosVisibles, reportesVisibles, vistoCongelado,
        desactualizados, descargasEnCurso, actualizarDescarga, busquedas,
    };
}
