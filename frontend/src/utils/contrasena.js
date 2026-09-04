// Generar una contraseña al dar de alta un usuario — pedido explícito:
// "proporciona la opción de que el sistema genere automáticamente una
// contraseña segura y poder copiarla desde el mismo programa con un botón".

// Sin 0/O ni 1/l/I: una contraseña generada se acaba leyendo y tecleando a
// mano más de una vez (dictarla por teléfono, copiarla a un gestor, anotarla
// para dársela a quien la va a usar), y esos pares se confunden en
// cualquier tipografía. Cambiar un carácter por otro que se le parece no
// resta seguridad real —quedan más de 60 símbolos igual—, y sí evita una
// contraseña que hay que corregir a la segunda vez que se teclea mal.
const CARACTERES = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';

/** Contraseña al azar, criptográficamente segura (`crypto.getRandomValues`,
 *  no `Math.random`). El sesgo de módulo que deja `% CARACTERES.length` es
 *  mínimo (65 no divide 2^32 exacto) y aquí no importa: esto arma una
 *  contraseña para un formulario, no una clave criptográfica en sí misma. */
export function generarContrasenaSegura(longitud = 16) {
    const azar = new Uint32Array(longitud);
    crypto.getRandomValues(azar);
    return Array.from(azar, (n) => CARACTERES[n % CARACTERES.length]).join('');
}
