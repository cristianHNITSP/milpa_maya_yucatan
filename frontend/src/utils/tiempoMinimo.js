// Cuánto debe durar un estado de "cargando" como MÍNIMO, aunque el servidor
// responda antes.
//
// Nace de un caso concreto, confirmado con logs (no a ciegas): el botón
// "Actualizar" de Notificaciones (panel y página) SÍ hacía la petición y SÍ
// encendía/apagaba su estado de carga correctamente, pero el único feedback
// visible ahí es la animación de giro del ícono (`.lq-spin`,
// theme/liquid-glass.css) — 0.9s por vuelta, y bajo
// `prefers-reduced-motion: reduce` queda `animation: none`, así que con el
// sistema en "reducir movimiento" el ícono no gira NUNCA, y aunque no esté
// activo, una vuelta que dura menos que la animación se ve como un tirón,
// no como "está cargando". Reportado tal cual: "intenta ejecutar una
// animación pero se corta, no alcanza nada". Otras pantallas no lo sufren
// porque su feedback es un ESQUELETO estático (bloques grises visibles
// igual, con o sin animación) — no dependen solo de un giro para decir
// "esto está pasando".
//
// `Promise.all` con un `setTimeout` no retrasa la petición en sí — el dato
// real llega exactamente cuando llegó — solo retrasa CUÁNDO se entera quien
// espera esta promesa combinada, para que el estado de carga tenga tiempo
// de pintarse.
export function conTiempoMinimo(promesa, ms = 500) {
    return Promise.all([promesa, new Promise((resolver) => setTimeout(resolver, ms))])
        .then(([valor]) => valor);
}
