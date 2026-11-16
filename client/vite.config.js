import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// Un solo origen para el navegador: Vite reenvía /api (y el panel de Flask,
// /interno) al backend. Sin esto la app y el API serían dos sitios distintos y
// las cookies de sesión (SameSite=Lax) se rechazarían como cross-site. Dentro
// de Docker el destino es `simdes-api` (VITE_API_TARGET, ver el override del
// compose); a pelo, localhost:5000.
const API = process.env.VITE_API_TARGET || 'http://localhost:5000'
// El hub de avisos en vivo (WebSocket). `changeOrigin: false` a propósito: el hub
// comprueba el Origin (defensa anti-CSWSH) y la cookie de sesión viaja en el handshake.
const HUB = process.env.VITE_HUB_TARGET || 'ws://localhost:8765'

export default defineConfig({
  // El commit con el que se construyó (lo pone el Dockerfile); en desarrollo, vacío.
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || '') },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5181,
    host: true,
    proxy: {
      // El relieve (AWS Terrain Tiles) por el mismo origen: el bucket no manda CORS.
      '/teselas/relieve': { target: process.env.VITE_RELIEVE_TARGET || 'https://elevation-tiles-prod.s3.amazonaws.com', changeOrigin: true, rewrite: (r) => r.replace(/^\/teselas\/relieve/, '/terrarium') },
      '/api': { target: API, changeOrigin: true },
      '/interno': { target: API, changeOrigin: true },
      '/ws': { target: HUB, ws: true, changeOrigin: false },
    },
  },
})
