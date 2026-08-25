/**
 * Validadores de formulario (§7 del sistema de diseño).
 *
 * Solo dan FORMA (tipos, rangos, obligatoriedad). El servidor sigue siendo la
 * verdad: nada de lo que se valide aquí sustituye la validación del backend.
 *
 * Devuelven el mensaje de error en español, humano, o `null` si el valor es
 * válido — listo para el `errorText` de IonInput.
 */

const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Teléfono de México: 10 dígitos, con o sin espacios/guiones/paréntesis.
const RE_TEL = /^(\+?52\s?)?[\d\s\-()]{10,17}$/;

export const requerido = (valor, campo = 'Este campo') =>
    valor && String(valor).trim() ? null : `${campo} es obligatorio.`;

export const longitudMin = (valor, min, campo = 'Este campo') => {
    if (!valor) return null;
    return String(valor).trim().length >= min
        ? null
        : `${campo} debe tener al menos ${min} caracteres.`;
};

// Tope, no solo mínimo — sin esto un campo como contraseña no tenía ningún
// límite superior de verdad (el backend sí lo exige, ver PASSWORD_MAX en
// auth/schemas.py; sin espejo aquí, el usuario se enteraba recién al
// enviar, con el error crudo del servidor).
export const longitudMax = (valor, max, campo = 'Este campo') => {
    if (!valor) return null;
    return String(valor).length <= max
        ? null
        : `${campo} no puede pasar de ${max} caracteres.`;
};

export const correoValido = (valor) => {
    if (!valor || !String(valor).trim()) return null;
    return RE_CORREO.test(String(valor).trim())
        ? null
        : 'Escribe un correo válido, por ejemplo nombre@dominio.mx';
};

export const telefonoValido = (valor) => {
    if (!valor || !String(valor).trim()) return null;
    const soloDigitos = String(valor).replace(/\D/g, '');
    if (!RE_TEL.test(String(valor).trim()) || soloDigitos.length < 10) {
        return 'El teléfono debe tener 10 dígitos, por ejemplo 999 123 4567.';
    }
    return null;
};

/**
 * Corre un mapa de reglas contra los valores y devuelve solo los campos con
 * error: `{ correo: 'Escribe un correo válido…' }`.
 *
 * @param {object} valores
 * @param {Record<string, (v: any, todos: object) => string|null>} reglas
 */
export const validar = (valores, reglas) =>
    Object.entries(reglas).reduce((errores, [campo, regla]) => {
        const error = regla(valores[campo], valores);
        if (error) errores[campo] = error;
        return errores;
    }, {});

/** Compara dos objetos planos para saber si el formulario está "sucio". */
export const hayCambios = (a, b) =>
    Object.keys({ ...a, ...b }).some((k) => (a?.[k] ?? '') !== (b?.[k] ?? ''));
