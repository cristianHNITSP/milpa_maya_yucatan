// Documento de propuesta (PDF): pedirlo, listarlo y descargarlo.
import { ENTORNO } from './entorno';
import { apiFetch } from './apiCliente';

const API_BASE = ENTORNO.API_BASE;

/**
 * Encola la generación. Devuelve enseguida: el PDF tarda unos segundos y
 * el aviso de que está listo llega por el hub (REPORTE_LISTO).
 *
 * ── OJO: no siempre encola ──────────────────────────────────────────────
 * Si el proyecto YA tiene un documento vivo (listo o generándose), el
 * backend NO lanza otra tarea: responde 200 con `reutilizado: true` y el
 * estado del que ya hay (ver `solicitar` en backend/app/reportes/routes.py
 * — un documento es el retrato de un dimensionamiento, rehacerlo sin que el
 * proyecto cambie da el mismo PDF).
 *
 * Quien llame TIENE que mirar `reutilizado`: dar por hecho que siempre se
 * encoló deja al usuario esperando un REPORTE_LISTO que nunca va a llegar,
 * con el botón deshabilitado y sin nada que lo explique.
 *
 * `forzar` es lo que sí rehace el PDF pase lo que pase — es lo que quiere
 * decir "Volver a generar".
 */
export function solicitarReporte(proyectoId, { tipo = 'propuesta', forzar = false, zona = null, escenario = 'ambos' } = {}) {
  // `zona`: el documento de UNA zona, aparte del combinado de todas.
  // `escenario`: 'ambos' (los dos supuestos en un documento) o 'neutro'/'estudio'.
  return apiFetch(`/api/reportes/proyectos/${proyectoId}`, {
    method: 'POST',
    body: JSON.stringify({ tipo, forzar, escenario, ...(zona != null ? { zona } : {}) }),
  });
}

/** Documentos visibles para la sesión. `proyectoId` acota a uno;
 *  `eliminados` invierte el filtro (vista de "Eliminados"). */
export function listarReportes(proyectoId = null, { eliminados = false } = {}) {
  const params = new URLSearchParams();
  if (proyectoId) params.set('proyecto_id', proyectoId);
  if (eliminados) params.set('eliminados', '1');
  const q = params.toString();
  return apiFetch(`/api/reportes${q ? `?${q}` : ''}`);
}

// Baja reversible: el ARCHIVO no se borra, así que restaurar devuelve un
// documento que se sigue pudiendo descargar.
export function eliminarReporte(reporteId) {
  return apiFetch(`/api/reportes/${reporteId}`, { method: 'DELETE' });
}

export function restaurarReporte(reporteId) {
  return apiFetch(`/api/reportes/${reporteId}/restaurar`, { method: 'POST' });
}

export function restaurarReportesVarios(ids) {
  return apiFetch('/api/reportes/restaurar-varios', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

// Igual que `eliminarReporte`, pero VARIOS de una vez — una sola petición.
export function eliminarReportesVarios(ids) {
  return apiFetch('/api/reportes/eliminar-varios', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

// Irreversible: borra la fila Y el PDF del servidor. El backend exige que
// ya esté dado de baja.
export function eliminarReportePermanente(reporteId) {
  return apiFetch(`/api/reportes/${reporteId}/permanente`, { method: 'DELETE' });
}

export function eliminarReportesPermanenteVarios(ids) {
  return apiFetch('/api/reportes/eliminar-varios/permanente', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

/**
 * Descarga el PDF.
 *
 * No se usa `apiFetch`: ese siempre interpreta la respuesta como JSON y
 * aquí lo que llega son bytes. Y no basta con un enlace normal al endpoint
 * porque la sesión va en cookies HttpOnly con SameSite=None en producción —
 * una navegación directa desde la app no siempre las lleva. Se pide con
 * `credentials: 'include'`, se convierte en blob y se guarda desde ahí.
 */
export async function descargarReporte(reporteId, nombreSugerido = 'propuesta.pdf') {
  const res = await fetch(`${API_BASE}/api/reportes/${reporteId}/archivo`, {
    credentials: 'include',
  });
  if (!res.ok) {
    let detalle = null;
    try { detalle = await res.json(); } catch { /* el cuerpo puede no ser JSON */ }
    const error = new Error(detalle?.error || 'No se pudo descargar el documento');
    error.status = res.status;
    error.data = detalle;
    throw error;
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = nombreSugerido;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // Se libera SIEMPRE. Un object URL vive hasta que se descarta o hasta
    // que se cierra la pestaña; con varios documentos descargados en una
    // sesión larga, olvidarlo deja cada PDF entero retenido en memoria.
    // El retardo es porque revocarlo en el mismo tick cancela la descarga
    // en algunos navegadores antes de que llegue a empezar.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
