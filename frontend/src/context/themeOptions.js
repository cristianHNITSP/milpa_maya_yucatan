// Opciones de tema, en un módulo aparte (sin componentes) para no romper el
// fast-refresh de ThemeContext (react-refresh/only-export-components).

export const MODOS = ['sistema', 'claro', 'oscuro'];

// Paletas ("theme packs"): un juego completo de tokens, distinto del modo
// claro/oscuro. Ver §15 del sistema de diseño.
//   - default : CICY, mate, con variante clara y oscura.
//   - deep    : "SIMDES DEEP" (Yucatán Milpa), dark-native (solo oscuro).
//   - selva   : "SIMDES SELVA", los colores de una versión temprana (verde
//               bosque y verde de principal, oliva, oro y acento azul), con
//               modo claro y oscuro.
export const PALETAS = [
    { valor: 'default', label: 'SIMDES Default', darkNative: false, nota: 'Paleta CICY mate, con modo claro y oscuro.' },
    { valor: 'deep', label: 'SIMDES Deep', darkNative: true, nota: 'Azul profundo, oscuro nativo (Yucatán Milpa).' },
    { valor: 'selva', label: 'SIMDES Selva', darkNative: false, nota: 'Verde bosque con oliva y oro, con modo claro y oscuro.' },
];

export const esPaleta = (v) => PALETAS.some((p) => p.valor === v);
export const esDarkNative = (v) => PALETAS.find((p) => p.valor === v)?.darkNative;
