/**
 * SIMDES — Configuración Global
 */
const CONFIG = {
    // URL base de la API. Se ajusta automáticamente si estamos en desarrollo local o en producción (GitHub Pages)
    API_URL: (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        ? 'http://localhost:5000'
        : 'https://milpa-maya-backend-production.up.railway.app', // URL de producción (ejemplo, ajustar según corresponda)
    
    VERSION: '1.2.5-stable',
    
    // Configuración de reintentos y timeouts
    FETCH_TIMEOUT: 15000, // 15 segundos
};

// Congelar el objeto para evitar modificaciones accidentales
Object.freeze(CONFIG);
