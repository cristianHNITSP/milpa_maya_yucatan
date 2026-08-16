// Opciones de tema, en un módulo aparte (sin componentes) para no romper el
// fast-refresh de ThemeContext (react-refresh/only-export-components).

export const MODOS = ['sistema', 'claro', 'oscuro'];

// Paletas ("theme packs"): un juego completo de tokens, distinto del modo
// claro/oscuro. Ver §15 del sistema de diseño.
//   - default : CICY, mate, con variante clara y oscura.
//   - deep    : "SIMDES DEEP" (Yucatán Milpa), dark-native (solo oscuro).
export const PALETAS = [
    { valor: 'default', label: 'SIMDES Default', darkNative: false },
    { valor: 'deep', label: 'SIMDES Deep', darkNative: true },
];

export const esPaleta = (v) => PALETAS.some((p) => p.valor === v);
export const esDarkNative = (v) => PALETAS.find((p) => p.valor === v)?.darkNative;
