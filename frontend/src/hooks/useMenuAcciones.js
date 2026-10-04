/**
 * Abre el menú contextual de bits/MenuAcciones.jsx (ver allí el uso):
 * `abrir(ancla, contenido)`, `cerrar()`, y `elemento` para montarlo.
 */
import { createElement, useCallback, useState } from 'react';
import MenuAcciones from '../components/bits/MenuAcciones';

const cajaDe = (ancla) => {
    if (ancla instanceof Element) {
        const r = ancla.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height, el: ancla };
    }
    return { left: ancla.x, top: ancla.y, width: 0, height: 0, el: null };
};

export function useMenuAcciones() {
    const [estado, setEstado] = useState(null);
    // `alCerrar`: lo que hay que deshacer al irse el menú (soltar el
    // mecate que se resaltó mientras estaba abierto).
    const abrir = useCallback((ancla, contenido, alCerrar = null) => {
        // `id`: cada apertura es un menú NUEVO (con su entrada), también
        // cuando uno abre otro en el mismo sitio (riego → goteros).
        setEstado({ id: Date.now() + Math.random(), caja: cajaDe(ancla), contenido, pila: [], alCerrar });
    }, []);
    // Cerrar = SALIR con su animación (MenuAcciones.css); al terminar,
    // `quitar` lo desmonta. Lo que se eligió ya corrió: no espera.
    const cerrar = useCallback(() => setEstado((e) => (e && !e.saliendo ? { ...e, saliendo: true } : e)), []);
    const quitar = useCallback(() => setEstado(null), []);
    // `null` = volver al menú anterior.
    const cambiar = useCallback((contenido) => {
        setEstado((e) => {
            if (!e) return e;
            if (e.saliendo) return e;
            if (contenido) return { ...e, contenido, pila: [...e.pila, e.contenido] };
            const pila = e.pila.slice(0, -1);
            return { ...e, contenido: e.pila[e.pila.length - 1], pila };
        });
    }, []);
    const elemento = estado && createElement(MenuAcciones, { key: estado.id, ...estado, onCambiar: cambiar, onCerrar: cerrar, onFin: quitar });
    return { abrir, cerrar, abierto: Boolean(estado), elemento };
}

export default useMenuAcciones;
