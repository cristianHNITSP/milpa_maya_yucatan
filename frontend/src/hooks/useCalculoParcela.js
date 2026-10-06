import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    calcularParcela, claveDeDetalle, descartarPrecalculo, escenarioDe, leerPrecalculo,
    pedirDetalleZona, precalculoManda, resumenGuardado, zonaValida,
} from '../utils/calculoZonas';
import { recargarParcelasTrazadas } from '../utils/parcelasGuardadas';

/**
 * El cálculo de la parcela que se está mirando: lo guardado o el precálculo
 * sin guardar, por zonas, con el detalle de cada zona pedido al abrirla.
 *
 * ── Por qué un hook y no estado suelto en el modal ──────────────────────
 *
 * El modal vivía con TRES fuentes para lo mismo —`resultadoCrudo` (la
 * simulación de la parcela entera), `datosZonas` (cada zona recalculada al
 * vuelo en cada apertura) y `parcela.propuesta` (lo guardado)— y decidía en
 * cada render cuál ganaba. De ahí salían la pestaña "Total" de una bomba que
 * no existe, las zonas que se recalculaban solas, y el cálculo sin guardar
 * que se perdía al cerrar. Aquí hay UNA: `resumen`, con `origen`
 * 'precalculo' o 'guardado', y el mismo formato para las dos.
 */
export default function useCalculoParcela({ parcela, isOpen, escenario }) {
    const parcelaId = parcela ? Number(String(parcela.id).split('-').pop()) || null : null;
    const propuesta = parcela?.propuesta ?? null;
    const proyectoId = propuesta?.proyectoId ?? null;
    const guardadoEn = propuesta?.actualizadoEn ?? null;
    const obsoleta = Boolean(propuesta?.obsoleta);
    const entradasEn = parcela?.updated_at ?? null;

    const [resumen, setResumen] = useState(null);
    const [cargando, setCargando] = useState(false);
    const [calculando, setCalculando] = useState(false);
    const [error, setError] = useState(null);
    const [zonaPedida, setZonaPedida] = useState(null);
    const [detalles, setDetalles] = useState({});
    const [recarga, setRecarga] = useState(0);
    // De qué pregunta es el `resumen` que hay: hasta que llega el de ESTA,
    // no se sabe si hay cálculo, y el detalle no debe afirmar nada ("todo
    // listo para calcular" de una parcela ya calculada, reportado).
    const claveCarga = `${parcelaId}|${proyectoId}|${guardadoEn}|${obsoleta}|${entradasEn}|${recarga}`;
    const [cargadoPara, setCargadoPara] = useState(null);

    // ── Qué hay que enseñar al abrir ────────────────────────────────────
    //
    // Las dos fuentes a la vez y manda la más nueva: un precálculo hecho
    // DESPUÉS de guardar es lo último que el usuario vio, y es lo que tiene
    // que volver a encontrar al abrir — "no se guarda un estado de
    // precalculado sin guardar", reportado tal cual. Se vuelve a preguntar
    // cuando cambian las entradas de la parcela (el precálculo puede haber
    // dejado de valer) o lo guardado.
    useEffect(() => {
        if (!isOpen || !parcelaId) return undefined;
        let vivo = true;
        Promise.resolve().then(() => { if (vivo) setCargando(true); });
        Promise.all([
            leerPrecalculo(parcelaId).catch(() => null),
            proyectoId ? resumenGuardado(proyectoId).catch(() => null) : Promise.resolve(null),
        ]).then(([pre, guardado]) => {
            if (!vivo) return;
            const manda = precalculoManda(pre, { actualizadoEn: guardadoEn, obsoleta });
            // ── Lo guardado que DEJÓ DE VALER no se enseña ──────────────
            //
            // `precalculoManda` devuelve `false` cuando no hay precálculo
            // (`if (!precalculo) return false`), así que sin él se caía a
            // `guardado` — incluso obsoleto. Resultado: mover el pozo y
            // abrir el detalle enseñaba la bomba, el CDT, los equipos y el
            // costo calculados con el pozo en otro sitio, presentados como
            // la propuesta de la parcela.
            //
            // Pedido explícito: "al momento de editar los pozos los
            // cálculos anteriores se invalidan y ya no deben mostrarse,
            // hasta que ya nuevamente calcule". Sin resumen, el modal cae
            // solo en su camino de "falta calcular", que es el correcto.
            const utilGuardado = obsoleta ? null : guardado;
            setResumen(manda ? pre : (utilGuardado ?? pre ?? null));
            setCargando(false);
            setCargadoPara(claveCarga);
        });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `claveCarga` resume estas
    }, [isOpen, parcelaId, proyectoId, guardadoEn, obsoleta, entradasEn, recarga]);

    const zonaVista = zonaValida(resumen, zonaPedida);
    const zona = (resumen?.zonas ?? []).find((z) => z.numero === zonaVista) ?? null;
    const escenarioZona = escenarioDe(zona, escenario);
    const clave = zona && escenarioZona ? claveDeDetalle(resumen, zonaVista, escenarioZona) : null;
    const detalle = clave ? detalles[clave] ?? null : null;

    // ── El detalle de la zona abierta, perezoso y recordado ─────────────
    const [reintentos, setReintentos] = useState(0);
    useEffect(() => {
        if (!clave || detalles[clave]?.estado === 'listo' || detalles[clave]?.estado === 'cargando') {
            return undefined;
        }
        let vivo = true;
        Promise.resolve().then(() => {
            if (!vivo) return;
            setDetalles((d) => ({ ...d, [clave]: { estado: 'cargando' } }));
        });
        pedirDetalleZona(resumen, zonaVista, escenarioZona)
            .then((datos) => {
                if (!vivo) return;
                setDetalles((d) => ({ ...d, [clave]: { estado: 'listo', datos } }));
            })
            .catch((err) => {
                if (!vivo) return;
                if (err?.status === 409) {
                    // El precálculo dejó de valer mientras se miraba: se
                    // vuelve a preguntar qué hay, en vez de enseñar un error.
                    setResumen(null);
                    setRecarga((n) => n + 1);
                    return;
                }
                setDetalles((d) => ({
                    ...d,
                    [clave]: { estado: 'error', error: err?.data?.error || err?.message || 'No se pudo traer la zona.' },
                }));
            });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clave, reintentos]);

    const calcular = useCallback(async () => {
        if (!parcelaId) return null;
        setError(null);
        setCalculando(true);
        try {
            const nuevo = await calcularParcela(parcelaId);
            setResumen(nuevo);
            // La lista se entera en silencio: la tarjeta tiene que poder
            // decir "tienes un cálculo sin guardar" al cerrar el detalle.
            recargarParcelasTrazadas(true);
            return nuevo;
        } catch (err) {
            setError(err?.data?.error || err?.message || 'No se pudo calcular.');
            throw err;
        } finally {
            setCalculando(false);
        }
    }, [parcelaId]);

    const recargar = useCallback(() => setRecarga((n) => n + 1), []);
    const descartar = useCallback(async () => {
        if (!parcelaId) return;
        await descartarPrecalculo(parcelaId);
        setResumen(null);
        recargarParcelasTrazadas(true);
        setRecarga((n) => n + 1);
    }, [parcelaId]);
    const reintentarDetalle = useCallback(() => {
        if (!clave) return;
        setDetalles((d) => {
            const sin = { ...d };
            delete sin[clave];
            return sin;
        });
        setReintentos((n) => n + 1);
    }, [clave]);

    return useMemo(() => ({
        resumen,
        origen: resumen?.origen ?? null,
        cargando,
        // Ya se sabe qué hay (cálculo o nada) para lo que se está mirando.
        listo: cargadoPara === claveCarga,
        calculando,
        error,
        zonas: resumen?.zonas ?? [],
        zonaVista,
        setZonaVista: setZonaPedida,
        zona,
        escenarioZona,
        detalle,
        calcular,
        recargar,
        descartar,
        reintentarDetalle,
    }), [resumen, cargando, cargadoPara, claveCarga, calculando, error, zonaVista, zona, escenarioZona, detalle,
        calcular, recargar, descartar, reintentarDetalle]);
}
