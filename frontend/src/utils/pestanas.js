/**
 * Las pestañas de la app, en un solo sitio: las pinta el Dock (MainTabs) y
 * las mira la cabecera del teléfono (AppHeader) para saber si "Mi perfil"
 * va en el Dock o en la cabecera.
 */
import {
    map, mapOutline,
    leaf, leafOutline,
    speedometer, speedometerOutline,
    statsChart, statsChartOutline,
    person, personOutline,
} from 'ionicons/icons';

// Cada tab con su icono relleno (activo) y outline (inactivo).
//
// ── Orden e íconos, revisados ────────────────────────────────────────────
//
// Antes: Mapa, Mi Resumen, Mis Parcelas, Dashboard, Perfil — con Mi Resumen
// llevando el ícono de gráfica de barras (`statsChart`) y el Dashboard de
// administración uno de cuadrícula (`grid`), al revés de lo que cada uno
// ES: el Dashboard de admin (AdminResumenPage.jsx) es el que está lleno de
// gráficas —dona, barras, dispersión—, y Mi Resumen es un tablero de
// MÉTRICAS propias (parcelas, hectáreas, kWp, inversión), no una lista de
// categorías. Reportado tal cual: "los íconos no son los correctos para
// representar cada sección".
//
// Orden nuevo, por flujo de trabajo: se traza en el MAPA, se administra en
// MIS PARCELAS, se revisa el resultado en MI RESUMEN — "hacer" antes que
// "revisar". Dashboard (solo admin) y Perfil se quedan al final, que es
// donde ya estaban y donde tiene sentido lo que no es tarea del día a día.
//
// Solo esto: el orden del arreglo y el ícono de cada fila. El Dock
// (bits/Dock.jsx) pinta estos mismos botones en este mismo orden.
export const TABS = [
    { tab: 'map',       href: '/map',       label: 'Mapa',         on: map,         off: mapOutline },
    { tab: 'Parcelas',  href: '/Parcelas',  label: 'Mis Parcelas', on: leaf,        off: leafOutline },
    { tab: 'miresumen', href: '/miresumen', label: 'Mi Resumen',   on: speedometer, off: speedometerOutline },
    // `soloAdmin`: se oculta a quien no tiene permiso (invitado o rol sin
    // acceso). Una pestaña que siempre lleva a un cartel de "no puedes" es
    // peor que no tenerla.
    { tab: 'admin',     href: '/admin',     label: 'Dashboard',    on: statsChart,  off: statsChartOutline, soloAdmin: true },
    { tab: 'perfil',    href: '/perfil',    label: 'Mi perfil',    on: person,      off: personOutline },
];

export const esActivo = (pathname, href) => pathname.toLowerCase() === href.toLowerCase();

/** Las que ve este usuario (Dashboard solo con permiso). */
export const pestanasVisibles = (puedeAdministrar) => TABS.filter((t) => !t.soloAdmin || puedeAdministrar);

/**
 * ¿"Mi perfil" sale del Dock del teléfono a la cabecera? El «+» va SIEMPRE
 * al centro, con los destinos repartidos por igual a cada lado (reportado:
 * con 6 botones el Dock quedaba asimétrico). Con un número impar de
 * pestañas no se puede, así que Mi perfil —la menos de uso diario— pasa a la
 * cabecera como avatar, junto a la campana y el menú: igual que en la
 * barra lateral de escritorio va al pie con Avisos y Preferencias.
 */
export const perfilEnCabeceraMovil = (puedeAdministrar) => pestanasVisibles(puedeAdministrar).length % 2 === 1;
