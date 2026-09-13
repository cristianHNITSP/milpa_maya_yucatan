// Parcelas del usuario con su PROPUESTA de dimensionamiento (mock, sin API).
// Alineado con el backend: Parcela + ProyectoDimensionamiento + climatología.
// El propósito es dimensionar/proponer un sistema de riego solar, NO monitorear.
//
// `coords` [lng, lat] dentro de Yucatán (para el mini-mapa).
// `hsp` = horas sol pico promedio del municipio (climatología).
// `mantenimientoDias` = limpieza sugerida estimada por clima (recomendación).
// `precipitacionMm` = precipitación promedio de temporada de lluvias
// (mm/mes, climatología NASA PRECTOTCORR — el backend YA la calcula en
// app/gis/interpolacion.py::interpolar_precipitacion y la usa para el
// déficit hídrico del riego, pero no se le enseñaba al usuario). Pedido
// explícito: que el agricultor vea cuánto llueve en su zona al dimensionar,
// no solo el número que sale de ahí (el déficit).

// El array `parcelas` de ejemplo vivía aquí y ya no: las parcelas salen del
// backend (utils/parcelasGuardadas.js → /api/gis/parcelas). Este archivo se
// queda solo con el mapeo de estado→color, que es configuración de la UI y
// no un dato.
// 'Calculado' y 'Recalculado' son el MISMO estado de fondo (`activo` en
// `Parcela.estado_parcela`) — la diferencia es solo de palabra, según si
// el proyecto se guardó una vez o más de una (ver
// parcelasGuardadas.js::normalizar). "Dimensionado" confundía con
// "dimensionar" = volver a trazar el terreno (ver el comentario largo en
// MecateDetalleModal.jsx: "DIMENSIONAR y CALCULAR son cosas distintas").
export const estadoProyectoColor = {
    Calculado: 'success',
    Recalculado: 'success',
    Revisión: 'warning',
    Borrador: 'medium',
};
