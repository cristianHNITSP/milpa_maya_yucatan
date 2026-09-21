import { useSyncExternalStore } from 'react';

// Preferencias generales (idioma, notificaciones), UNA sola fuente para
// quien las lea: Preferencias las cambia y el panel de Avisos las muestra y
// también las cambia (su BellToggle). Antes vivían en el estado local de
// PreferenciasMenu y cualquier otro sitio habría tenido su propia copia
// desincronizada.
const CLAVE = 'prefs-general';
const DEFECTO = { idioma: 'es-MX', notif: true };

const leer = () => {
    try {
        return { ...DEFECTO, ...(JSON.parse(localStorage.getItem(CLAVE)) || {}) };
    } catch {
        return { ...DEFECTO };
    }
};

let actual = leer();
const oyentes = new Set();

export function cambiarPreferenciasGenerales(cambio) {
    actual = { ...actual, ...(typeof cambio === 'function' ? cambio(actual) : cambio) };
    try {
        localStorage.setItem(CLAVE, JSON.stringify(actual));
    } catch {
        // Sin almacenamiento (modo privado): vale para esta sesión.
    }
    oyentes.forEach((cb) => cb());
}

const suscribir = (cb) => {
    oyentes.add(cb);
    // Otra pestaña cambió la preferencia.
    const alGuardar = (e) => { if (e.key === CLAVE) { actual = leer(); cb(); } };
    window.addEventListener('storage', alGuardar);
    return () => { oyentes.delete(cb); window.removeEventListener('storage', alGuardar); };
};

export default function usePreferenciasGenerales() {
    const general = useSyncExternalStore(suscribir, () => actual);
    return [general, cambiarPreferenciasGenerales];
}
