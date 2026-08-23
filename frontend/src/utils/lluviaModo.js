// Qué SISTEMA de lluvia se dibuja cuando la preferencia general está
// activa (ver utils/lluviaEstilo.js, el interruptor de encendido/apagado).
// Mismo patrón pub-sub que el resto de preferencias de mapa.
//
// Hay DOS sistemas, cada uno resolviendo algo distinto:
//   · '3d'       → ondas sobre el terreno real (utils/lluviaCapa3d.js),
//                  Three.js dentro del mundo del mapa. Da el detalle de
//                  "está lloviendo AQUÍ, sobre este punto" — pero vive DEL
//                  zoom y la cámara, y tras varias rondas de arreglos
//                  seguía dando problemas de consistencia (reportado con
//                  captura: "se hacen grande a la distancia"). Se deja
//                  disponible para quien quiera compararlo, pero YA NO es
//                  el default.
//   · 'pantalla' → partículas en superposición 2D (LluviaOverlay.jsx,
//                  tsParticles), ajenas a la cámara y el terreno — por
//                  construcción NO puede tener ese problema, así que es el
//                  valor por defecto ahora: pedido explícito, "debe verse
//                  mega profesional y terminado... si no funciona debe
//                  funcionar al 100%", y esta es la mitad que sí lo hace de
//                  forma confiable en cualquier zoom/ángulo.
//   · 'ambas'    → las dos a la vez, para quien quiera ver el detalle
//                  extra del suelo a pesar de su inconsistencia.
//
// Existe para poder COMPARAR los sistemas en vivo sin tener que tocar
// código cada vez.
const STORAGE_KEY = 'lluvia-modo';
export const MODOS_LLUVIA = ['pantalla', 'ambas', '3d'];

function leerGuardado() {
    const g = localStorage.getItem(STORAGE_KEY);
    return MODOS_LLUVIA.includes(g) ? g : 'pantalla';
}

let modo = leerGuardado();
const oyentes = new Set();

export function obtenerLluviaModo() {
    return modo;
}

export function establecerLluviaModo(valor) {
    if (!MODOS_LLUVIA.includes(valor) || valor === modo) return;
    modo = valor;
    localStorage.setItem(STORAGE_KEY, modo);
    oyentes.forEach((cb) => cb(modo));
}

export function onCambioLluviaModo(cb) {
    oyentes.add(cb);
    cb(modo);
    return () => oyentes.delete(cb);
}
