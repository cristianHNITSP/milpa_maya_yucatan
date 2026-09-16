// Una sola petición para todos los que preguntan lo mismo a la vez.
//
// ── El chaparrón, medido ────────────────────────────────────────────────
//
// En los registros del backend, `/api/calculos/proyectos/sin-ver` aparecía
// OCHO veces dentro del mismo segundo, y 452 veces en doce horas:
//
//     10:15:34 "GET /api/calculos/proyectos/sin-ver HTTP/1.1" 200 38   ×8
//
// No es un bucle: son varias copias del mismo hook preguntando a la vez.
// `useAvisosProyectos` y `useAvisosReportes` se usan en tres sitios
// (AppHeader, MainTabs, NotificacionesModal) y Ionic mantiene VIVAS las
// páginas ya visitadas en su router outlet, así que hay una cabecera por
// pestaña visitada — cada una con su propia instancia del hook, su propia
// suscripción al hub y su propio `refrescar`. Un solo `REPORTE_LISTO` los
// despierta a todos y salen ocho peticiones idénticas, ocho respuestas que
// decodificar y ocho `setState` en el hilo principal. En modo desarrollo,
// además, StrictMode monta cada efecto dos veces.
//
// La solución NO es quitar mount points (cada uno necesita el dato) ni
// levantar un contexto global (el estado ya es correcto: lo que sobra es el
// viaje). Lo que sobra se quita aquí, en el único sitio por el que pasan
// todos: si ya hay una petición EN VUELO con la misma clave, se devuelve
// ESA promesa; y si acaba de responder, se reusa su resultado un instante.
//
// Reusar la promesa en vuelo es lo que de verdad importa: colapsa la ráfaga
// entera en una petición. La ventana de frescura es solo para los avisos que
// llegan en cascada (el hub manda `REPORTE_PROGRESO` ocho veces por
// documento).
const enVuelo = new Map();   // clave → promesa
const reciente = new Map();  // clave → { valor, cuando }
// Sube con cada escritura. Una lectura que SALIÓ antes de la escritura trae
// el estado de ANTES: puede resolverse igual (quien la pidió ya la espera),
// pero no debe quedarse guardada, o la siguiente lectura serviría lo viejo.
// Sin esto había una carrera estrecha y real: pedir, escribir mientras vuela,
// y releer dentro de la ventana de frescura.
let generacion = 0;

/** Cuánto vale un resultado ya traído antes de volver a pedirlo. */
export const FRESCO_MS = 400;

/**
 * @param {string} clave  identifica la petición (la URL, normalmente)
 * @param {() => Promise<any>} hacer  cómo pedirla si toca de verdad
 * @param {number} frescoMs  0 para no reusar resultados, solo colapsar la ráfaga
 */
export function compartida(clave, hacer, frescoMs = FRESCO_MS) {
    const yaEsta = enVuelo.get(clave);
    if (yaEsta) return yaEsta;
    const guardado = reciente.get(clave);
    if (guardado && frescoMs > 0 && Date.now() - guardado.cuando < frescoMs) {
        return Promise.resolve(guardado.valor);
    }
    const nacio = generacion;
    const p = hacer().then(
        (valor) => {
            // Solo se guarda si NADIE escribió mientras esto volaba.
            if (nacio === generacion) reciente.set(clave, { valor, cuando: Date.now() });
            enVuelo.delete(clave);
            return valor;
        },
        (err) => {
            // Un fallo NO se guarda: el siguiente que pregunte tiene que
            // volver a intentarlo de verdad, no heredar el error.
            enVuelo.delete(clave);
            throw err;
        },
    );
    enVuelo.set(clave, p);
    return p;
}

/**
 * "Lo que había ya no vale". Se llama en dos momentos:
 *
 *   · automáticamente, en cualquier escritura (`apiFetch` con method distinto
 *     de GET): una orden puede cambiar lo que respondería cualquier lectura,
 *     así que guardar y releer tiene que traer lo nuevo, no lo de antes;
 *   · a mano, cuando el cambio lo provoca OTRO (un aviso del hub diciendo
 *     que un documento terminó): ahí no hubo escritura desde este navegador
 *     y nadie más va a invalidar.
 *
 * Solo tira lo GUARDADO, no lo que está en vuelo: esa promesa ya tiene quien
 * la espera y cancelarla les dejaría sin respuesta.
 */
export function vaciarLecturasCompartidas() {
    reciente.clear();
    generacion += 1;
}

/** Solo para las pruebas. */
export function _vaciarCompartidas() {
    enVuelo.clear();
    reciente.clear();
    generacion += 1;
}
