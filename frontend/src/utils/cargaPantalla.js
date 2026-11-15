import { useSyncExternalStore } from 'react';

// ¿Alguna pantalla está recargando? Cada AppLayout (`loading`) se apunta con su
// id y el armazón pinta UNA barra de progreso en su cabecera. Con un solo
// booleano, una pantalla oculta que termina apagaba la barra de la visible.
const cargando = new Set();
const oyentes = new Set();
const avisar = () => oyentes.forEach((cb) => cb());

export function marcarCarga(id, activo) {
    if (activo === cargando.has(id)) return;
    if (activo) cargando.add(id); else cargando.delete(id);
    avisar();
}

export const useCargandoPantalla = () => useSyncExternalStore(
    (cb) => { oyentes.add(cb); return () => oyentes.delete(cb); },
    () => cargando.size > 0,
);

// La lupa de la cabecera del teléfono: solo el mapa tiene algo que buscar
// (AppLayout `onSearch`). La pantalla registra su manejador; el armazón decide
// si lo muestra (solo en /map, porque las pantallas ocultas siguen montadas).
let buscar = null;
export function registrarBusqueda(fn) {
    const habia = buscar !== null;
    buscar = fn;
    if (!habia) avisar();
    return () => { if (buscar === fn) { buscar = null; avisar(); } };
}
export const ejecutarBusqueda = () => buscar?.();
export const useHayBusqueda = () => useSyncExternalStore(
    (cb) => { oyentes.add(cb); return () => oyentes.delete(cb); },
    () => buscar !== null,
);
