import {
    logInOutline, logOutOutline, personAddOutline, keyOutline, phonePortraitOutline,
    peopleOutline, cubeOutline, mapOutline, flashOutline, documentTextOutline,
    addCircleOutline, createOutline, trashOutline, refreshOutline, alertCircleOutline,
    lockClosedOutline, downloadOutline, timeOutline,
} from 'ionicons/icons';

/**
 * Traduce el registro de auditoría a algo que se pueda leer.
 *
 * ── El problema ─────────────────────────────────────────────────────────────
 * La tabla guarda códigos: `LOGIN_OK`, `CATALOGO_BOMBA_BAJA_PERMANENTE`. Son
 * perfectos para consultar y para que no cambien de nombre, y son ilegibles en
 * pantalla. La lista mostraba el código tal cual, con TODO junto: 44 acciones
 * distintas —desde entrar a la app hasta borrar un usuario para siempre— en una
 * sola corrida, sin manera de distinguir lo rutinario de lo grave ni de acotar
 * a lo que se está buscando.
 *
 * ── Por qué se DERIVA en vez de enumerar ────────────────────────────────────
 * Son 44 códigos y crecen cada vez que se audita algo nuevo. Una tabla escrita
 * a mano con las 44 entradas se queda desactualizada al primer añadido, y lo
 * que se ve entonces es el código en crudo otra vez.
 *
 * El vocabulario ya es regular —`ÁMBITO_COSA_VERBO`— así que se lee esa
 * estructura: el prefijo da el ámbito y el sufijo el verbo. Una acción nueva
 * que siga la convención sale bien sin tocar este archivo. Las que no encajan
 * (las de sesión, que no tienen esa forma) van en la tabla de excepciones de
 * abajo, que es corta a propósito.
 *
 * ── Los tonos ───────────────────────────────────────────────────────────────
 * No son decoración: dicen qué mirar primero. Un `LOGIN_FAIL` entre doscientos
 * `LOGIN_OK` es lo único que importa de esa pantalla, y en una lista toda del
 * mismo color no se encuentra.
 */

/** Ámbitos, en el orden en que se ofrecen para filtrar. */
export const AMBITOS = [
    { clave: 'todo', label: 'Todo', icono: timeOutline },
    { clave: 'sesion', label: 'Sesión', icono: logInOutline },
    { clave: 'usuarios', label: 'Usuarios', icono: peopleOutline },
    { clave: 'catalogo', label: 'Catálogo', icono: cubeOutline },
    { clave: 'parcelas', label: 'Parcelas', icono: mapOutline },
    { clave: 'proyectos', label: 'Proyectos', icono: flashOutline },
    { clave: 'reportes', label: 'Reportes', icono: documentTextOutline },
];

// Acciones que NO siguen el patrón `ÁMBITO_COSA_VERBO`: las de sesión, que son
// eventos, no operaciones sobre un registro.
const EXCEPCIONES = {
    LOGIN_OK: { texto: 'Inició sesión', ambito: 'sesion', tono: 'neutro', icono: logInOutline },
    LOGIN_FAIL: { texto: 'Intento de acceso fallido', ambito: 'sesion', tono: 'aviso', icono: alertCircleOutline },
    LOGIN_LOCK: { texto: 'Cuenta bloqueada por intentos fallidos', ambito: 'sesion', tono: 'grave', icono: lockClosedOutline },
    LOGOUT: { texto: 'Cerró sesión', ambito: 'sesion', tono: 'neutro', icono: logOutOutline },
    REGISTER: { texto: 'Creó su cuenta', ambito: 'sesion', tono: 'alta', icono: personAddOutline },
    CAMBIO_PASSWORD: { texto: 'Cambió su contraseña', ambito: 'sesion', tono: 'aviso', icono: keyOutline },
    CERRAR_OTRAS_SESIONES: { texto: 'Cerró sus otras sesiones', ambito: 'sesion', tono: 'aviso', icono: phonePortraitOutline },
    REPORTE_SOLICITADO: { texto: 'Pidió un reporte', ambito: 'reportes', tono: 'neutro', icono: documentTextOutline },
    REPORTE_DESCARGADO: { texto: 'Descargó un reporte', ambito: 'reportes', tono: 'neutro', icono: downloadOutline },
    // Sesiones sin cuenta (auth/routes.py::sesion_invitado / resumir_invitado).
    // Sin estas entradas salían como código crudo en "Actividad reciente".
    SESION_INVITADO: { texto: 'Entró sin cuenta', ambito: 'sesion', tono: 'neutro', icono: logInOutline },
    SESION_INVITADO_RESUME: { texto: 'Volvió a su sesión sin cuenta', ambito: 'sesion', tono: 'neutro', icono: logInOutline },
    CATALOGO_VERSION_RESTAURAR: { texto: 'Restauró una versión del catálogo', ambito: 'catalogo', tono: 'aviso', icono: refreshOutline },
};

// Prefijo → ámbito. El orden importa: `CATALOGO_VERSION` cae en catálogo.
const AMBITO_POR_PREFIJO = [
    ['ADMIN_', 'usuarios'],
    ['CATALOGO_', 'catalogo'],
    ['PARCELA_', 'parcelas'],
    ['PROYECTO_', 'proyectos'],
    ['REPORTE_', 'reportes'],
];

// Sufijo → verbo y tono. Se prueba de MÁS LARGO a más corto: `BAJA_PERMANENTE`
// tiene que ganarle a `BAJA`, o un borrado irreversible se anunciaría como uno
// normal, que es exactamente la distinción que esta pantalla existe para hacer.
const VERBOS = [
    ['BAJA_PERMANENTE', { verbo: 'Eliminó para siempre', tono: 'grave', icono: trashOutline }],
    ['ALTA_USUARIO', { verbo: 'Dio de alta', tono: 'alta', icono: personAddOutline }],
    ['USUARIO_BAJA', { verbo: 'Eliminó', tono: 'baja', icono: trashOutline }],
    ['USUARIO_RESTAURAR', { verbo: 'Restauró', tono: 'alta', icono: refreshOutline }],
    ['TOGGLE_ACTIVO', { verbo: 'Activó o desactivó', tono: 'aviso', icono: createOutline }],
    ['EDITAR_USUARIO', { verbo: 'Editó', tono: 'aviso', icono: createOutline }],
    ['RESTAURAR', { verbo: 'Restauró', tono: 'alta', icono: refreshOutline }],
    ['CREAR', { verbo: 'Creó', tono: 'alta', icono: addCircleOutline }],
    ['EDITAR', { verbo: 'Editó', tono: 'aviso', icono: createOutline }],
    ['BAJA', { verbo: 'Eliminó', tono: 'baja', icono: trashOutline }],
    ['DESCARTAR', { verbo: 'Descartó', tono: 'baja', icono: trashOutline }],
    ['PURGAR', { verbo: 'Eliminó para siempre', tono: 'grave', icono: trashOutline }],
    ['ELIMINAR', { verbo: 'Eliminó', tono: 'baja', icono: trashOutline }],
];

// Qué cosa. Sale del trozo central del código.
const COSAS = {
    BOMBA: 'una bomba',
    PANEL: 'un panel solar',
    CONTROLADOR: 'un controlador',
    ENLACE: 'una tienda',
    VERSION: 'una versión del catálogo',
    USUARIO: 'un usuario',
    CANDIDATO: 'un candidato',
    CANDIDATO_ENLACE: 'la tienda de un candidato',
    TUBERIA: 'una tubería',
    CULTIVO: 'un cultivo',
    METODO_RIEGO: 'un método de riego',
    PARAMETRO: 'un parámetro',
    PARCELA: 'una parcela',
    PROYECTO: 'un proyecto',
};

/** Descompone un código de auditoría en algo legible. */
export function leerAccion(codigo) {
    const clave = String(codigo || '').toUpperCase();
    if (EXCEPCIONES[clave]) return { ...EXCEPCIONES[clave], codigo: clave };

    const entradaAmbito = AMBITO_POR_PREFIJO.find(([pref]) => clave.startsWith(pref));
    const ambito = entradaAmbito ? entradaAmbito[1] : 'todo';

    const entradaVerbo = VERBOS.find(([suf]) => clave.endsWith(suf) || clave.includes(suf));
    if (!entradaVerbo) {
        // Acción nueva que no sigue la convención: se muestra el código, pero
        // ordenada en su ámbito. Es mejor un código en su sitio que un código
        // suelto, y avisa de que hay que añadirla aquí.
        return { texto: clave, ambito, tono: 'neutro', icono: timeOutline, codigo: clave };
    }
    const { verbo, tono, icono } = entradaVerbo[1];

    // El trozo de en medio: CATALOGO_BOMBA_BAJA → BOMBA.
    const medio = clave
        .replace(/^(ADMIN|CATALOGO|PARCELA|PROYECTO|REPORTE)_/, '')
        .replace(/_(BAJA_PERMANENTE|BAJA|CREAR|EDITAR|RESTAURAR|ALTA|TOGGLE_ACTIVO|DESCARTAR|PURGAR|ELIMINAR)$/, '');
    // Respaldo POR ÁMBITO cuando el trozo central no dice de qué se trata.
    // Hace falta porque no todos los códigos ponen la cosa en medio:
    // `ADMIN_ALTA_USUARIO` la lleva al final y `ADMIN_TOGGLE_ACTIVO` no la lleva.
    // Sin esto salían como "Dio de alta un registro", que es peor que el código
    // en crudo porque además suena a que se sabe de qué habla.
    const cosa = COSAS[medio]
        || {
            usuarios: 'un usuario',
            parcelas: 'una parcela',
            proyectos: 'un proyecto',
            reportes: 'un reporte',
            catalogo: 'un componente',
        }[ambito]
        || 'un registro';

    return { texto: `${verbo} ${cosa}`, ambito, tono, icono, codigo: clave };
}

/** Tono → clase de chip. Los mismos tintes que el resto de la app (§1.2). */
export const TONO_CHIP = {
    alta: 'chip-tint--success',
    aviso: 'chip-tint--warning',
    baja: 'chip-tint--warning',
    grave: 'chip-tint--danger',
    neutro: 'chip-tint--medium',
};
