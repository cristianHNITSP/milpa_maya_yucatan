import { alertController } from '@ionic/core/components';

/**
 * "Tienes cambios sin guardar: ¿descartar o seguir editando?"
 *
 * ── Por qué una función y no un hook ────────────────────────────────────────
 * Se llama desde manejadores de evento y desde promesas (`canDismiss` de un
 * modal, el botón de cerrar de un panel), no desde el cuerpo de un componente.
 * Con `useIonAlert` habría que pasarlo por props hasta cada sitio que cierre
 * algo; con el controlador de Ionic se llama donde haga falta y sigue siendo
 * el MISMO componente de alerta que usa el resto de la app.
 *
 * Nada de `window.confirm`: ese diálogo lo dibuja el navegador, no se le puede
 * dar estilo, no respeta el tema ni la escala de texto, y en iOS aparece
 * pegado al borde superior con la tipografía del sistema. Es exactamente lo
 * que el sistema de diseño manda evitar (§1.5: si existe el componente nativo
 * de Ionic, se usa ese).
 *
 * ── Cómo se lee la respuesta ────────────────────────────────────────────────
 * Devuelve `true` si se puede salir. Cerrar la alerta por fuera —tecla Escape,
 * toque en el fondo— cuenta como NO: quien no ha elegido no ha aceptado perder
 * su trabajo. Esa es la razón de mirar el `role` en vez de confiar en que
 * siempre se pulse un botón.
 */
export async function confirmarDescarte({
    titulo = 'Tienes cambios sin guardar',
    mensaje = 'Si sales ahora se perderán. ¿Qué prefieres?',
    textoSalir = 'Descartar cambios',
} = {}) {
    const alerta = await alertController.create({
        header: titulo,
        message: mensaje,
        // "Seguir editando" primero y como opción de cancelar: es la salida
        // segura, y en un diálogo destructivo la segura va donde el pulgar
        // llega por descuido.
        buttons: [
            { text: 'Seguir editando', role: 'cancel' },
            { text: textoSalir, role: 'destructive' },
        ],
        backdropDismiss: true,
    });
    await alerta.present();
    const { role } = await alerta.onDidDismiss();
    return role === 'destructive';
}
