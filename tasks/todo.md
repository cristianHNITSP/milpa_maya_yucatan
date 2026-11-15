# Migración del rediseño: tareas

## Fase 1: cimientos

- [x] **1. Carga diferida de páginas** (S): `MainTabs` y `App` cargan las páginas con `lazy`.
  - Acepta: el login no descarga `maplibre-gl` ni `three`, y el trozo inicial baja mucho de 5,156 kB.
  - Verifica: `vite build`, comparando tamaños; el login, el mapa y el perfil abren en 5174.
- [x] **2. Tailwind v4 + alias `@` + tokens selva** (S): sin preflight; los tokens solo aplican donde se usan.
  - Acepta: las pantallas viejas se ven igual (capturas antes y después) y el CSS no crece más allá de las clases usadas.

### Punto de control: build limpio, capturas iguales, revisión del usuario

## Fase 2: acceso y armazón

- [x] **3. Acceso real** (M): `Acceso` de la previa (entrar, crear cuenta, invitado y carga al entrar) con `useAuth` real. Se borran `AccesoShell`, `LoginPage.css` y `RegistroPage.css` viejos.
- [ ] **4. Armazón** (L, en cortes): barra lateral sobre el suelo + hoja flotante (1480 px) + Preferencias que empuja; en el teléfono, cajón y dock. Reemplaza `Dock` y el cromo de `AppLayout`.
  - [x] **4a. Escritorio**: `simdes/Armazon.jsx` (BarraLateral + Hoja), `Barra`, `CabeceraHoja` (ruta, avisos, tema en un botón con gota, Nueva parcela) con las pestañas, la cuenta y los avisos reales.
  - [x] **4b. Preferencias**: el panel nuevo (junto a la barra, empujando la hoja) con los ajustes reales de `PreferenciasMenu` (paleta, texto, accesibilidad, voz, descargas…). En escritorio ya es el panel nuevo (`simdes/PanelPreferencias.jsx`); el `ion-menu` viejo queda solo para el teléfono hasta 4c.
  - [x] **4c. Teléfono**: título que se encoge, magnify-dock y cajón de cuenta; reemplaza `Dock` y `AppHeader`.
  - [x] **4d. Avisos**: la campana como centro de avisos (`NotificationCentre`) con los datos reales en lugar del modal.
  - [x] **4e. Enrutador sin Ionic**: quitar `IonReactRouter`, `IonTabs`, `IonRouterOutlet` y `useIonRouter` (9 archivos), y pasar `useIonViewWillEnter/WillLeave` a react-router + páginas vivas. **Hecho con páginas ocultas (`hidden`), NO con `<Activity>`**: `<Activity>` desmonta los efectos de la página oculta y el mapa se crea/destruye en efectos, así que se recrearía en cada cambio de pestaña. Ver `utils/enrutador.jsx`. Ionic queda solo para detectar el aparato y para las hojas.
    - Acepta: el mapa sigue vivo al volver de otra pestaña sin recargarse, las páginas ocultas no corren efectos, la memoria baja con las pestañas abiertas y el JS de Ionic baja.
- [ ] **5. Perfil** (M): `ProfilePage` con la cabecera y las pestañas de la previa, con datos reales.

### Punto de control: entrar, navegar, perfil y salir con cuenta real y con invitado

## Fase 3: mapa

- [ ] **6. Cromo del mapa** (M): franja, buscador y coordenadas con piezas nuevas; `MapView` intacto.
- [ ] **7. Capas** (M): `FiltroCapasMenu` y `CapasDatosHoja` con las piezas nuevas.
- [ ] **8. Popovers de los raster** (S): `LeyendaRaster` y el popover para marcar.
- [ ] **9. Trazado** (M): `TrazadoPanel` y los pasos de nueva parcela.

### Punto de control: trazar una parcela de punta a punta en escritorio y teléfono
