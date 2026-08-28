/**
 * Con qué cara arranca la pantalla de acceso: login o registro.
 *
 * ── Por qué hace falta ──────────────────────────────────────────────────────
 * Acceso y registro NO son rutas: se alternan con estado local dentro de
 * `App.jsx`, porque sin sesión no hay router montado (ver el comentario allí).
 * Eso está bien mientras la decisión se tome ahí mismo, y deja de estarlo en
 * cuanto alguien tiene que pedirla desde fuera.
 *
 * El caso concreto: el aviso de "crea una cuenta" que ve un invitado. Sale del
 * panel de avisos, que vive dentro de la app, y tiene que acabar en el
 * FORMULARIO DE REGISTRO. Salir del modo invitado devuelve a la pantalla de
 * acceso, pero por su lado de login: el aviso propone crear una cuenta y te
 * deja delante de un formulario para entrar con una que no tienes.
 *
 * ── Por qué un AVISO y no una bandera que se lee al montar ─────────────────
 * La primera versión guardaba un booleano y `App` lo leía en su `useState`
 * inicial. No funcionaba, y el motivo es fácil de pasar por alto: `App` NO se
 * vuelve a montar al salir del modo invitado. Sigue montado y solo cambia lo
 * que pinta —el router por la pantalla de acceso—, así que ese inicializador
 * había corrido mucho antes, cuando la app arrancó, y no volvía a mirar.
 *
 * Como aviso sí llega: `App` está suscrito y se entera en el momento. Es
 * además lo que la regla de efectos de React pide —suscribirse a algo externo—
 * en lugar de corregir estado desde un efecto.
 *
 * En memoria y no en `localStorage` a propósito: la intención muere con la
 * pestaña, igual que el gesto que la creó. Y no queda guardada, así que quien
 * cierre sesión normalmente días después no aterriza en el registro sin
 * haberlo pedido.
 */

const oyentes = new Set();

/** Pide que la pantalla de acceso se abra en el formulario de registro. */
export function pedirRegistro() {
    oyentes.forEach((cb) => cb());
}

/** Avisa cuando alguien pide el registro. Devuelve cómo desuscribirse. */
export function onPedidoRegistro(cb) {
    oyentes.add(cb);
    return () => oyentes.delete(cb);
}
