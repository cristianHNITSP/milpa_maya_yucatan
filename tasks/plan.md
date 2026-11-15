# Plan: rediseño devl dentro de frontend/

## Qué

Pasar el rediseño de la previa (`client`) a la app real, **pantalla por pantalla, dentro de `frontend/`** (decisión del usuario, 2026-11-07). El 5174 sigue vivo todo el tiempo. Lo viejo se borra cuando su reemplazo ya funciona, y queda en el historial de git.

**Regla del usuario:** solo entra un cambio que haga la app más rápida o que gaste menos. Cada tarea mide un antes y un después.

## Línea base (2026-11-07, `vite build`)

- JS: **un solo trozo de 5,156 kB (1,430 kB gzip)**. El login ya descarga MapLibre, three, tsparticles y todas las páginas.
- CSS: 523 kB (91 kB gzip), todo global.

## Decisiones

- **Lógica intacta.** `AuthContext`, `apiCliente`, `MapView` y los `utils/` del mapa no se reescriben: solo cambia lo que se ve.
- **Ionic solo para detectar el aparato y para las hojas (sheets)**, como pidió el usuario desde el principio. El enrutador de Ionic (`IonReactRouter`, `IonTabs`, `IonRouterOutlet`, `useIonViewWillEnter`) es TEMPORAL: sigue mientras se migran las pantallas y se reemplaza en su propia tarea (ver `tasks/todo.md`). Las piezas visuales de Ionic se cambian por las de devl/coss conforme se migra cada pantalla.
- **Tailwind v4 sin preflight.** No toca las pantallas viejas: solo genera las clases que se usan.
- **Piezas devl/coss/bklit copiadas a `src/components/{devl,coss,charts}`.** Se traen solo las que usa cada pantalla migrada, nunca todo el catálogo.
- **Carga diferida por pantalla** (`lazy`): el login no descarga el mapa.

## Tareas

Ver `tasks/todo.md`.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| El CSS global viejo (`index.css`, `theme/*.css`) pisa a las piezas nuevas | Probar cada pantalla nueva con capturas; si choca, acotar la regla vieja a su pantalla en vez de subir la especificidad de la nueva |
| Las páginas diferidas rompen las transiciones de `IonRouterOutlet` | `Suspense` dentro de cada `Route` con un `IonPage` de esqueleto |
| Capacitor (Android/iOS) | La compilación web es la misma. Probar en el teléfono por :5443 antes de dar por buena cada pantalla |
