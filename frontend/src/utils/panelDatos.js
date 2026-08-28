// Datos agregados del panel de administración.
//
// Una sola petición trae todo lo que pinta la pantalla (KPIs, cortes,
// tendencias, regresión, auditoría). No es pereza: con un endpoint por
// tarjeta, la pantalla pasaría por estados incoherentes —los KPIs de una
// respuesta y las gráficas de otra— y haría ocho viajes para dibujarse una
// vez.
//
// El socket NO trae estos datos, solo avisa de que cambiaron. Ver
// utils/hubSocket.js para el porqué.
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './apiCliente';
import { iniciarHub, suscribir, RECONECTADO } from './hubSocket';

/**
 * Una página del registro de auditoría, acotada por ámbito.
 *
 * Endpoint propio y no un parámetro más de `obtenerEstadisticas`: pasar de
 * página o cambiar de ámbito solo necesita esta consulta, y colgarlo de la
 * vista grande obligaría al servidor a recalcular los diez agregados del panel
 * en cada clic, y al navegador a repintar todas las gráficas con datos que no
 * cambiaron.
 */
export async function obtenerAuditoria(ambito = 'todo', pagina = 1) {
  const q = new URLSearchParams({ ambito, pagina: String(pagina) });
  return apiFetch(`/api/panel/auditoria?${q}`);
}

/** Trae los agregados. `meses` ajusta la ventana de las tendencias. */
export async function obtenerEstadisticas(meses = 12) {
  return apiFetch(`/api/panel/estadisticas?meses=${meses}`);
}

/**
 * Estadísticas del panel, revalidadas solas.
 *
 * Se recarga en tres momentos, y cada uno cubre un agujero del anterior:
 *   · al montar — la carga normal;
 *   · con PANEL_CAMBIO — alguien tocó algo desde otra sesión;
 *   · al reconectar el socket — durante el corte pudieron perderse avisos,
 *     así que se revalida como si todo hubiera cambiado.
 */
export function useEstadisticasPanel(meses = 12, activo = true) {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  // Guarda si el componente sigue montado. Sin esto, una respuesta que llega
  // después de salir de la pantalla llama a setState sobre algo desmontado.
  const vivo = useRef(true);
  // Evita recargas encimadas: si llegan tres avisos seguidos (pasa al
  // guardar en lote), basta con una recarga.
  const enVuelo = useRef(false);

  const cargar = useCallback(async (silencioso = false) => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    // Recarga silenciosa en las revalidaciones: enseñar el esqueleto cada
    // vez que alguien guarda algo haría parpadear una pantalla que ya tenía
    // datos buenos.
    if (!silencioso) setCargando(true);
    try {
      const respuesta = await obtenerEstadisticas(meses);
      if (!vivo.current) return;
      setDatos(respuesta);
      setError(null);
    } catch (err) {
      if (!vivo.current) return;
      // En una revalidación se conserva lo que ya se mostraba: un fallo de
      // red no debe vaciar la pantalla, solo dejarla desactualizada.
      if (!silencioso) setError(err);
    } finally {
      enVuelo.current = false;
      if (vivo.current) setCargando(false);
    }
  }, [meses]);

  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; };
  }, []);

  useEffect(() => {
    if (!activo) return undefined;
    // Diferida un microtask: `cargar()` enciende `cargando` de forma
    // síncrona y hacerlo dentro del cuerpo del efecto encadena un render
    // extra (react-hooks/set-state-in-effect). Mismo recurso que ya se usa
    // en las demás pantallas de la app.
    Promise.resolve().then(() => cargar());
    iniciarHub();
    const quitarCambio = suscribir('PANEL_CAMBIO', () => cargar(true));
    const quitarReconexion = suscribir(RECONECTADO, () => cargar(true));
    return () => {
      quitarCambio();
      quitarReconexion();
    };
  }, [activo, cargar]);

  return { datos, cargando, error, recargar: cargar };
}
