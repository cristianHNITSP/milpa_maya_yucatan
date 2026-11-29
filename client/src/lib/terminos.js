/** Qué cambió en los Términos y el Aviso de Privacidad, versión por versión (lo que ve quien debe volver a aceptar). */
export const CAMBIOS_TERMINOS = [
  'Nueva sección "Equipos y datos de terceros": los equipos y sus datos se eligen de forma automatizada; los precios y especificaciones son de terceros; cómo reportar un error.',
]

/** ¿Hay que pedir que acepte de nuevo? Solo a quien tiene cuenta: el invitado acepta al entrar. */
export const debeAceptarTerminos = (sesion) => sesion?.tipo === 'usuario' && sesion.terminos?.debe_aceptar === true
