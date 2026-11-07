# Migración del rediseño: tareas

## Fase 1: cimientos

- [ ] **1. Carga diferida de páginas** (S): `MainTabs` y `App` cargan las páginas con `lazy`.
  - Acepta: el login no descarga `maplibre-gl` ni `three`, y el trozo inicial baja mucho de 5,156 kB.
  - Verifica: `vite build`, comparando tamaños; el login, el mapa y el perfil abren en 5174.
- [ ] **2. Tailwind v4 + alias `@` + tokens selva** (S): sin preflight; los tokens solo aplican donde se usan.
  - Acepta: las pantallas viejas se ven igual (capturas antes y después) y el CSS no crece más allá de las clases usadas.

### Punto de control: build limpio, capturas iguales, revisión del usuario

## Fase 2: acceso y armazón

- [ ] **3. Acceso real** (M): `Acceso` de la previa (entrar, crear cuenta, invitado y carga al entrar) con `useAuth` real. Se borran `AccesoShell`, `LoginPage.css` y `RegistroPage.css` viejos.
- [ ] **4. Armazón** (M): barra lateral sobre el suelo + hoja flotante (1480 px) + Preferencias que empuja; en el teléfono, cajón y dock. Reemplaza `Dock` y el cromo de `AppLayout`.
- [ ] **5. Perfil** (M): `ProfilePage` con la cabecera y las pestañas de la previa, con datos reales.

### Punto de control: entrar, navegar, perfil y salir con cuenta real y con invitado

## Fase 3: mapa

- [ ] **6. Cromo del mapa** (M): franja, buscador y coordenadas con piezas nuevas; `MapView` intacto.
- [ ] **7. Capas** (M): `FiltroCapasMenu` y `CapasDatosHoja` con las piezas nuevas.
- [ ] **8. Popovers de los raster** (S): `LeyendaRaster` y el popover para marcar.
- [ ] **9. Trazado** (M): `TrazadoPanel` y los pasos de nueva parcela.

### Punto de control: trazar una parcela de punta a punta en escritorio y teléfono
