import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// https://vite.dev/config/
// Desde la red local (el teléfono, otra laptop), la app se abre por la entrada
// HTTPS de desarrollo (:5443, simdes-edge, backend/nginx/nginx.dev.conf) y no
// por Vite a pelo (:5174). Log del usuario entrando por http://<ip>:5174:
//   · HTTP/1.1 → 6 conexiones por origen para decenas de rangos de PMTiles a
//     la vez, y cada uno pasando por Flask: red p50 194 ms, máx 729 ms, y los
//     workers de árboles esperando turno ("ms datos" ≈ 600 ms por chunk).
//     Medido con 60 rangos en paralelo: :5174 p50 105 ms, :5443 p50 15 ms.
//   · Página SIN HTTPS → el navegador oculta `deviceMemory` y la geolocalización
//     ("memoria n/d", "Geolocation support is not available"), así que la gama
//     del aparato se decidía a ciegas.
// `localhost` se queda como está (herramientas locales), y lo que ya viene del
// edge trae `X-Forwarded-Proto: https`, así que no hay bucle.
const aLaEntradaHttps = {
  name: 'simdes-red-local-a-https',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const host = (req.headers.host || '').replace(/:\d+$/, '');
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
      const html = req.method === 'GET' && (req.headers.accept || '').includes('text/html');
      if (local || !html || req.headers['x-forwarded-proto'] === 'https') return next();
      res.statusCode = 302;
      res.setHeader('Location', `https://${host}:5443${req.url}`);
      res.end();
    });
  },
};

export default defineConfig(() => ({
  plugins: [react(), tailwindcss(), aLaEntradaHttps],
  // `@/…` = src/…, el alias que usan las piezas devl/coss al copiarlas.
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // (Nada de config de build aquí para quitar console.log de producción:
  // se probaron `build.terserOptions` y `esbuild.drop`, y esta versión de
  // Vite minifica con `oxc` por defecto — ninguna de las dos opciones se
  // aplicó, comprobado grepeando el bundle construido antes y después de
  // cada intento. Se resolvió del lado correcto en su lugar: apagando las
  // trazas EN ORIGEN según el entorno — ver utils/perfLog.js, que ahora
  // parte de `!import.meta.env.PROD` en vez de "encendidas siempre".)
  server: {
    // Escuchar en TODAS las interfaces, no solo en localhost, para poder abrir
    // la app desde el teléfono en la misma red wifi. Sin esto, Vite se ata a
    // 127.0.0.1 y desde el móvil la conexión se rechaza sin más explicación.
    //
    // `true` equivale a 0.0.0.0 y hace que Vite imprima también la URL de red
    // al arrancar ("Network: http://192.168.x.x:5173"), que es la que hay que
    // teclear en el teléfono.
    //
    // OJO en redes que no sean de casa: esto deja el servidor de desarrollo
    // accesible para cualquiera en la misma red. Para desarrollar a solas,
    // basta con arrancar sin esta opción (`npm run dev -- --host localhost`).
    host: true,
    // Puerto de siempre. Importa que sea ESTABLE porque el firewall (ufw, con
    // política de entrada DROP) solo deja pasar los puertos permitidos uno a
    // uno: si Vite cambia de puerto, el teléfono deja de conectar y el síntoma
    // es una pantalla en blanco sin ningún mensaje que lo explique.
    port: 5173,

    // ── Proxy del API: que el navegador vea UN SOLO origen ────────────────────
    // Sin esto, la app se sirve desde Vite (p. ej. :5174) y el API vive en
    // :5000, así que el navegador ve dos sitios distintos. Con
    // `JWT_COOKIE_SAMESITE = "Lax"` (backend/config.py, el valor de desarrollo)
    // eso significa que las cookies de sesión se RECHAZAN — literalmente:
    //
    //   Cookie "access_token_cookie" has been rejected because it is in a
    //   cross-site context and its "SameSite" is "Lax" or "Strict".
    //
    // Y era peor de lo que parecía porque dependía de cómo escribieras la URL:
    // entrando por `http://localhost:5174` coincidía con el `localhost:5000` del
    // API y funcionaba; entrando por `http://127.0.0.1:5174` ya no, porque para
    // las cookies `127.0.0.1` y `localhost` son sitios DISTINTOS aunque sean la
    // misma máquina. Dos URLs de la misma app, una entra y la otra no.
    //
    // Con el proxy, el navegador solo habla con el origen de Vite y es Vite
    // quien reenvía `/api` al backend. Un origen, cero cross-site, y da igual
    // por dónde entres — incluida la IP de la red local desde el teléfono, que
    // es el caso que antes no había forma de hacer funcionar (allí
    // `localhost:5000` es el propio teléfono, no esta máquina).
    proxy: {
      // ── Las teselas de elevación, por aquí ──────────────────────────────
      //
      // `elevation-tiles-prod.s3.amazonaws.com` responde 200 pero NO manda
      // `Access-Control-Allow-Origin` —comprobado con y sin cabecera
      // `Origin`—, y `relieveHybrid.js` las lee con `fetch` para mezclarlas,
      // que sí exige CORS. Resultado: el navegador bloquea cada tesela, el
      // modelo de elevación no llega nunca y el mapa se queda en "Cargando
      // terreno… 0%" con el pan y el zoom desactivados, porque no se
      // desbloquea hasta que el terreno responde.
      //
      // Reenviándolas por Vite, el navegador solo habla con su propio origen
      // y la cuestión desaparece. Es el mismo remedio que ya se usa con
      // `/api` y por el mismo motivo.
      //
      // El destino sale del entorno como todo lo demás: `VITE_TESELAS_RELIEVE`
      // apunta a esta ruta y `VITE_RELIEVE_TARGET` dice de dónde traerlas de
      // verdad, para poder cambiar de proveedor sin tocar código.
      '/teselas/relieve': {
        target: process.env.VITE_RELIEVE_TARGET
          || 'https://elevation-tiles-prod.s3.amazonaws.com',
        changeOrigin: true,
        rewrite: (ruta) => ruta.replace(/^\/teselas\/relieve/, '/terrarium'),
      },
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:5000',
        changeOrigin: true,
      },
      // El panel interno de Flask (Flask-Admin). Sin esta entrada, Vite
      // devolvía su index.html para /interno y el navegador se quedaba en
      // la app mostrando una pantalla en blanco con la URL cambiada — daba
      // toda la impresión de funcionar. En producción lo enruta Nginx.
      '/interno': {
        target: process.env.VITE_API_TARGET || 'http://localhost:5000',
        // `changeOrigin: false` — al revés que /api, y no es un descuido.
        // Flask-Admin arma sus enlaces con `url_for`, que usa el Host de la
        // petición. Con `changeOrigin: true` ese Host pasaba a ser el del
        // contenedor (`simdes-api:5000`), así que el logo del panel llevaba
        // a http://simdes-api:5000/interno/ — un nombre que solo resuelve
        // dentro de Docker: el navegador respondía "servidor no
        // encontrado". A /api no le afecta porque devuelve JSON, sin URLs
        // absolutas dentro.
        changeOrigin: false,
      },
      // El socket de avisos en vivo, por el MISMO origen que el resto. Así la
      // cookie de sesión viaja sola en el handshake (el hub la exige) y el
      // `Origin` que llega es el de Vite, que es el que CORS_ORIGINS permite.
      // Apuntar el navegador directo al hub rompería las dos cosas a la vez.
      '/ws': {
        target: process.env.VITE_HUB_TARGET || 'ws://localhost:8765',
        ws: true,          // sin esto Vite reenvía el GET sin hacer el upgrade
        changeOrigin: false, // conservar Origin: es la defensa anti-CSWSH del hub
      },
    },
    // SIN `strictPort` a propósito: si algo ocupa el 5173, es preferible que
    // Vite arranque en el siguiente libre a que `npm run dev` falle en seco.
    // Cuando eso pase, la URL buena es la que imprime en la línea "Network:", y
    // habrá que permitir ese puerto en ufw.
    //
    // Ojo con quién suele robar el 5173 en esta máquina: el contenedor
    // `rsboapp-frontend-dev`, de OTRO proyecto, que publica 0.0.0.0:5173. Si
    // Vite vuelve a caer al 5174, es eso — se libera con
    // `docker stop rsboapp-frontend-dev` y se recupera con `docker start`.
    //
    // Y no hace falta fijarlo: el CORS del backend acepta CUALQUIER puerto de
    // una IP privada (ver backend/app/__init__.py), así que el puerto que
    // elija Vite da igual. La URL buena es la que imprime al arrancar, en la
    // línea "Network:".
  },
}))
