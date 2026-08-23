import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
})
