import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiCliente';
import { vaciarLecturasCompartidas } from '../utils/peticionCompartida';
import { suscribir, iniciarHub, RECONECTADO } from '../utils/hubSocket';
import { useAuth } from '../context/AuthContext';

/**
 * Documentos listos que su dueño todavía no ha visto.
 *
 * ── Dónde vive la marca de leído ────────────────────────────────────────────
 * En la BASE (`reportes.reporte.leido_en`), no en el navegador. La primera
 * versión de esto guardaba los avisos en `localStorage` y estaba mal en tres
 * cosas que se notan en cuanto se usa:
 *
 *   · Crecía sin control y había que ponerle un tope inventado.
 *   · Un reporte terminado con la app CERRADA no dejaba aviso: el evento del
 *     socket es efímero y no había quien lo recogiera. Al volver a entrar, la
 *     propuesta estaba lista y nadie te lo decía. Y eso es justo lo contrario
 *     de lo que se pedía.
 *   · La marca no viajaba: leído en el teléfono seguía sin leer en el
 *     ordenador, y limpiar los datos del navegador lo resucitaba todo.
 *
 * Con la columna, "sin leer" es una consulta. Al abrir la app se pregunta y ya
 * está: no hay nada que sincronizar ni que recordar de una sesión a otra.
 *
 * ── El socket es una COMODIDAD, no un requisito ─────────────────────────────
 * Sin él, el aviso aparece igual: al entrar y cada vez que se abre el panel.
 * Con él, aparece en el momento en que el documento termina, sin refrescar.
 * Si el socket no está o se cae, no se pierde nada — que es la diferencia
 * entre usarlo como aviso y usarlo como fuente del dato.
 */
// Quiénes están pintando este dato ahora mismo. La cabecera y el panel de
// avisos llaman al hook por separado, así que son DOS instancias con su propio
// estado: sin esto, marcar como leídos desde el panel dejaba la campana en 2
// hasta la siguiente recarga (medido). No es un estado global, es un aviso de
// "vuelve a preguntar" — mismo patrón pub-sub que el resto de la app.
const suscritos = new Set();
const avisarATodos = () => suscritos.forEach((cb) => cb());

// ── "Vuelve a mirar si hay avisos" ──────────────────────────────────────────
//
// El hook vive en cada componente que lo usa —la campana está en una pantalla
// y el botón de generar en otra—, así que pedir un documento no hacía que la
// campana se enterara: su conteo seguía como estaba hasta el siguiente
// refresco. Con esto, quien provoca el cambio avisa y todas las instancias
// vuelven a preguntar.
//
// Un aviso y no un estado compartido: lo que hay que compartir no es el dato
// —cada instancia ya sabe pedirlo— sino el MOMENTO de volver a pedirlo.
const oyentesRefresco = new Set();

export function recargarAvisosReportes() {
    oyentesRefresco.forEach((cb) => cb());
}

export function useAvisosReportes() {
    const { sesion } = useAuth();
    // El invitado SIN sesión contra el backend (la marca optimista, sin
    // cookie) no tiene nada que pedir: pedirle el conteo y abrirle el socket
    // daba veinte 401 y un bucle de reconexión (medido). Por eso la puerta
    // mira `puedeDimensionar`, que solo es cierto con la sesión establecida.
    // Cuenta O invitado con sesión: el invitado genera su documento
    // (`solo_documento`) y el backend se lo lista y le manda su
    // REPORTE_LISTO — pero este hook lo dejaba fuera y la campana no le
    // enseñaba nada ni contaba el pendiente; solo la ruta /notificaciones lo
    // veía. Reportado con captura: "no sale en avisos ni en la campanita".
    // `puedeDimensionar` es la sesión de invitado de verdad (contra el
    // backend), no la marca optimista sin cookie.
    const hayCuenta = sesion?.tipo === 'usuario' || (sesion?.tipo === 'invitado' && sesion?.puedeDimensionar === true);
    const [datos, setDatos] = useState({ sinLeer: 0, reportes: [] });

    const refrescar = useCallback(() => {
        if (!hayCuenta) return;
        // Solo el CONTEO en la carga normal: la campana está en todas las
        // pantallas y el listado en una. Pedir reportes paginados para pintar
        // un número sería traer de más en cada pantalla de la app.
        // Tres copias vivas del hook y un aviso del hub que las despierta
        // todas: la ráfaga la colapsa `apiFetch` (ver
        // utils/peticionCompartida.js y el chaparrón que lo motivó).
        apiFetch('/api/reportes/sin-leer')
            .then(({ sin_leer: n }) => setDatos((p) => ({ ...p, sinLeer: n ?? 0 })))
            .catch(() => { /* sin conteo, la campana simplemente no marca */ });
    }, [hayCuenta]);

    // Cuando alguien pide un documento en otra pantalla.
    useEffect(() => {
        if (!hayCuenta) return undefined;
        oyentesRefresco.add(refrescar);
        return () => oyentesRefresco.delete(refrescar);
    }, [hayCuenta, refrescar]);

    /** La lista completa. Se pide al abrir el panel, no antes.
     *
     * Devuelve el arreglo recién traído (no solo lo deja en `datos`): quien
     * llama justo después de un `await cargarLista()` sigue viendo, en su
     * propio cierre, el `reportes` de ANTES de esta llamada —`setDatos` es
     * asíncrono, el re-render con el valor nuevo todavía no pasó—. El panel
     * de avisos lo necesita para congelar una foto de la lista tal como
     * llegó, sin depender de una relectura tardía. */
    const cargarLista = useCallback(async () => {
        if (!hayCuenta) return [];
        try {
            const { reportes } = await apiFetch('/api/reportes');
            setDatos((p) => ({ ...p, reportes: reportes || [] }));
            return reportes || [];
        } catch {
            setDatos((p) => ({ ...p, reportes: [] }));
            return [];
        }
    }, [hayCuenta]);

    const marcarLeidos = useCallback(async () => {
        if (!hayCuenta) return;
        try {
            await apiFetch('/api/reportes/leidos', { method: 'POST' });
            setDatos((p) => ({
                sinLeer: 0,
                reportes: p.reportes.map((r) => (r.leido ? r : { ...r, leido: true })),
            }));
            // Que la campana se entere, que es otra instancia del hook.
            avisarATodos();
        } catch { /* si falla, seguirá marcando: es recuperable solo */ }
    }, [hayCuenta]);

    useEffect(() => {
        if (!hayCuenta) return undefined;
        refrescar();
        iniciarHub();
        // Tres momentos, y cada uno tapa el hueco del anterior: al montar (lo
        // que pasó mientras no estabas), con el aviso en vivo (lo que pasa
        // ahora) y al reconectar el socket (lo que pasó durante el corte).
        const soltarAviso = suscribir('REPORTE_LISTO', () => {
            // El documento cambió de estado en el SERVIDOR, sin que este
            // navegador escribiera nada: `apiFetch` no puede saberlo y
            // serviría lo traído hace un instante.
            vaciarLecturasCompartidas();
            refrescar();
            // El listado también: un documento que pasa a listo cambia de
            // "preparando" a descargable, y el que lo esté mirando tiene que
            // verlo cambiar sin cerrar y volver a abrir.
            cargarLista();
        });

        // ── El progreso, en vivo y SIN volver a preguntar ────────────────
        //
        // El servidor ya publicaba `REPORTE_PROGRESO` con el porcentaje y el
        // paso dentro del propio evento; este hook solo escuchaba
        // `REPORTE_LISTO`, así que la lista de documentos se quedaba clavada
        // en lo que hubiera al abrir el panel y la barra no se movía.
        //
        // Se aplica el dato DEL EVENTO en vez de recargar la lista: son ocho
        // avisos por documento, y ocho peticiones para pintar una barra que
        // ya viene rellena en el mensaje es trabajo de más — el servidor
        // manda el estado y el cliente lo refleja.
        const soltarProgreso = suscribir('REPORTE_PROGRESO', (ev) => {
            if (!ev?.reporte_id) return;
            setDatos((p) => ({
                ...p,
                reportes: p.reportes.map((r) => (r.id === ev.reporte_id
                    ? { ...r, progreso: ev.progreso, paso: ev.paso, estado: 'generando' }
                    : r)),
            }));
        });

        const soltarRe = suscribir(RECONECTADO, refrescar);
        suscritos.add(refrescar);
        return () => {
            soltarAviso?.(); soltarProgreso?.(); soltarRe?.();
            suscritos.delete(refrescar);
        };
    }, [hayCuenta, refrescar, cargarLista]);

    return { sinLeer: datos.sinLeer, reportes: datos.reportes, cargarLista, marcarLeidos };
}
