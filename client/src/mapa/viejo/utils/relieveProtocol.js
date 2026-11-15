// SIMDES (client): el mapa viejo registraba aquí OTRO protocolo `pmtiles` al importarse (para sus
// archivos sin conexión y sus avisos), y habría pisado el de este mapa (motor.js, con metadata).
// Aquí no hay archivos locales: lo que piden los árboles existe, pero vacío.
export const fuentePmtilesRemota = (url) => `pmtiles://${url}`
export const fuentePmtilesLocal = (clave) => `pmtiles://${clave}`
/** Avisa de archivos locales: aquí no hay ninguno. */
export function onPmtilesLocal() { return () => {} }
export function registrarPmtilesLocal() { return null }
export function quitarPmtilesLocal() {}
