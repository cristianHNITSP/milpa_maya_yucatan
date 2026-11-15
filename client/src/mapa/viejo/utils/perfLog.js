// El registro de rendimiento del mapa viejo no viaja aquí: las capas copiadas lo llaman y no hace
// nada (mismas firmas; lo que devuelve algo devuelve lo neutro).
export const PERF_ACTIVO = false
export const PERF_NIVEL = 0
export const configurarPerf = () => {}
export const anotarBytes = (promesa) => promesa
export const medirCache = (mapa) => `${mapa?.size ?? 0}`
export const perf = () => {}
export const perfClave = () => {}
export const perfEvento = () => {}
export const exportarAcumulado = () => null
export const fundirAcumulado = () => {}
export const observarRed = () => {}
