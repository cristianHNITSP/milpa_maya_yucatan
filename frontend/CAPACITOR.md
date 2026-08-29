# La app nativa (iOS y Android)

La app es la MISMA web dentro de un WebView. Lo único que cambia es que ahí
sí hay plugins nativos: sistema de archivos, red y **ubicación**.

## Lo que ya está hecho

- `capacitor.config.json` — `webDir: "dist"`, que es lo que produce `vite build`.
- `android/` e `ios/` creados, con los plugins registrados.
- Los permisos de ubicación declarados en las dos plataformas (ver abajo).

## Compilar

```bash
npm run build          # PRIMERO. `cap sync` copia `dist/`, no lo genera.
npx cap sync           # copia la web y actualiza los plugins nativos
npx cap open android   # abre Android Studio
npx cap open ios       # abre Xcode — solo en macOS
```

El orden importa y es el error más desconcertante que se puede cometer aquí:
`cap sync` **copia** `dist/`, no lo construye. Sincronizar sin construir antes
lleva al teléfono la versión anterior del código, y la app se comporta como
una versión que ya no existe en el repositorio.

## Desarrollo con recarga en caliente

Sin esto hay que reconstruir y sincronizar para ver cada cambio. Con el
servidor de Vite, el teléfono carga lo mismo que el navegador:

1. `npm run dev -- --host` (el `--host` es lo que lo expone a la red local).
2. Añadir a `capacitor.config.json`, **solo mientras se desarrolla**:

```json
"server": { "url": "http://TU_IP_LOCAL:5173", "cleartext": true }
```

3. `npx cap sync` y volver a lanzar la app.

`cleartext` hace falta porque en desarrollo es `http://` y Android bloquea el
tráfico sin cifrar desde Android 9. **Quitar ese bloque antes de compilar una
versión de release**: publicar con él deja la app cargando desde una IP de la
red local de alguien, que en producción no existe.

## Ubicación

El código vive en `src/utils/permisoUbicacion.js` y unifica las tres
plataformas. Lo declarado en cada una:

| | dónde | qué |
|---|---|---|
| Android | `android/app/src/main/AndroidManifest.xml` | `ACCESS_COARSE_LOCATION` y `ACCESS_FINE_LOCATION` |
| iOS | `ios/App/App/Info.plist` | `NSLocationWhenInUseUsageDescription` |
| Navegador | nada | `navigator.geolocation`, el diálogo lo abre el propio navegador |

**Sin estas declaraciones, `requestPermissions()` no abre ningún diálogo:**
devuelve `denied` sin decir por qué, con el código JavaScript perfectamente
correcto. Es el fallo que más tiempo cuesta de esta parte.

Dos cosas que se decidieron y conviene no deshacer sin querer:

- **Las dos de Android, no solo la precisa.** Desde Android 12 el diálogo
  ofrece un conmutador "precisa / aproximada". Si el usuario elige aproximada
  y `COARSE` no está declarado, la petición se deniega entera. Para centrar un
  mapa la aproximada sobra.
- **Solo "mientras se usa", nunca en segundo plano.** La app únicamente
  necesita saber dónde estás mientras la estás usando. Pedir de más es lo que
  hace que la gente diga que no — y ese "no" es caro: en las dos plataformas
  el segundo rechazo equivale a "no volver a preguntar", y a partir de ahí el
  único camino son los ajustes del sistema.

## Qué se sube al repositorio

`android/` e `ios/` **sí** van a git: son fuente, no artefactos. Lo que se
genera al compilar ya está cubierto por los `.gitignore` que Capacitor pone
dentro de cada carpeta (`android/app/build`, `ios/App/Pods`, `DerivedData`…).
