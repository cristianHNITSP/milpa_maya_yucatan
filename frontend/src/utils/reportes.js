// Documento de propuesta (PDF): pedirlo, listarlo y descargarlo.
import { ENTORNO } from './entorno';
import { apiFetch } from './apiCliente';

const API_BASE = ENTORNO.API_BASE;

/** Encola la generación. Devuelve enseguida: el PDF tarda unos segundos y
 *  el aviso de que está listo llega por el hub (REPORTE_LISTO). */
export function solicitarReporte(proyectoId, tipo = 'propuesta') {
  return apiFetch(`/api/reportes/proyectos/${proyectoId}`, {
    method: 'POST',
    body: JSON.stringify({ tipo }),
  });
}

/** Documentos visibles para la sesión. `proyectoId` acota a uno. */
export function listarReportes(proyectoId = null) {
  const q = proyectoId ? `?proyecto_id=${proyectoId}` : '';
  return apiFetch(`/api/reportes${q}`);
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
