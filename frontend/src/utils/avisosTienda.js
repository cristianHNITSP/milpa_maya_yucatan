// Los avisos en pantalla, como estado: una lista y quien la escucha.
//
// La pintan components/ui/AvisosTrabajo.jsx; la llenan utils/avisos.js
// (resultados) y utils/avisosTrabajo.js (esperas). Sustituye a Sileo: su
// píldora con "cuello" —una pestaña de carpeta— no se parecía a ninguna otra
// pieza de la app, y con el texto centrado y un título genérico encima
// ("Atención", "No se pudo") se leía como pegada de otra aplicación
// (reportado: "no están bien integrados, no me terminan de convencer").
//
// Cada aviso: { id, estado: 'success'|'error'|'warning'|'info'|'cargando',
// titulo?, texto, accion?: { texto, alPulsar }, duracion (ms o null),
// alCerrar? (si falta, no lleva ×) }.

let lista = [];
const oyentes = new Set();
const emitir = () => { for (const f of oyentes) f(); };

export const suscribirAvisos = (f) => { oyentes.add(f); return () => oyentes.delete(f); };
export const avisosActuales = () => lista;

export function ponerAviso(aviso) {
    lista = [...lista.filter((a) => a.id !== aviso.id), aviso];
    emitir();
}

export function quitarAviso(id) {
    if (!lista.some((a) => a.id === id)) return;
    lista = lista.filter((a) => a.id !== id);
    emitir();
}
