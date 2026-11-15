// SIMDES (client): sin Ionic. Lo mismo que decía `isPlatform` de @ionic/react, leído del navegador.
const ua = navigator.userAgent
const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const android = /Android/.test(ua)
const PLATAFORMAS = { ios, android, mobile: ios || android, desktop: !(ios || android), hybrid: false, capacitor: false, pwa: false }
export const isPlatform = (p) => PLATAFORMAS[p] ?? false
export const isIOS = () => ios
export const isAndroid = () => android
export const isDesktop = () => !(ios || android)
export const isMobile = () => ios || android
export const esModoIOS = () => ios
