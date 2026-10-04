# 🎨 Sistema de Diseño SIMDES — Referencia

> Contrato visual/técnico del frontend (`frontend/`). Cuando se diseñe o rehaga
> **cualquier** página, componente, modal, card o texto de la app, se hace
> **según este documento**. Complementa a `CLAUDE.md` (reglas del repo) y a
> `LIQUID_GLASS_ANIMATIONS-REFERENCIA.md` (animaciones, resumido en §11).
>
> **Regla base:** UI con **componentes nativos de Ionic 8** (`ion-*`) en **React 19**,
> layout con `IonGrid`/flex de Ionic, colores/espaciado con **tokens**
> (`src/theme/variables.css`), animaciones **liquid glass**. Nada hardcodeado.
> **Móvil primero** (Android + iOS vía Capacitor; escritorio como caso adicional).
> Paleta **CICY**: mate y desaturada — sin negros puros, sin saturados, sin blur
> agresivo.
> Se usan 5 niveles Z (13 a 17, clamp(round(zoom),13,17)).
---

## 0. Índice

1. Principios (el "feel" mate) y las 3 plataformas
2. Tokens (la única fuente de color/espaciado) — paleta CICY claro/oscuro
3. Separadores PROHIBIDOS y el sistema de contraste de información
4. Chips, tags e identificadores
5. Paneles y tarjetas (`IonCard`, cabeceras de sección)
6. Botones y estados de carga
7. Formularios (`IonItem` + `IonInput` con label flotante)
8. Responsive / móvil (breakpoints, `IonModal` como sheet, escritorio)
9. Estados: vacío, carga (skeletons), error/offline
10. Mapas (MapLibre dentro del sistema)
11. Animaciones Liquid Glass (contrato resumido)
12. Accesibilidad (`AccessibilityContext`)
13. Checklist antes de dar por buena una pantalla
14. Dos diseños nativos: iOS y Material 3
15. Temas (paletas intercambiables): SIMDES Default y SIMDES Deep
16. Componentes de React Bits (`src/components/bits/`)

---

## 1. Principios (el "feel" mate) y las 3 plataformas

1. **Mate, no brillante.** Superficies desaturadas verde-gris (tokens `--surface-*`),
   texto en `--text-*`, acentos en tints suaves (`--tint-*`). Nunca `#000`, nunca
   colores saturados directos.
2. **El color VIVE en el chip/tag**, no en franjas ni bordes de acento. Estado
   activo = **relleno tintado** o **elevación**, jamás un `border-left` de color.
3. **Jerarquía por tipografía + superficie + espacio**, no por caracteres
   decorativos. El contraste de información se logra con chips, negritas, labels
   muted en mayúsculas, divisores reales (`border` / `IonItemDivider`) y espaciado.
4. **Profundidad sutil, sin movimiento.** Cards con `1px` de borde + `--shadow-xs`,
   que sube a `--shadow-sm` al hover. **La elevación es SOLO por sombra.**
   **`transform: translate*` está PROHIBIDO en toda la app** — en hover, en
   focus **y también en las entradas liquid glass**. Nada de mover el contenedor
   ni lo que lleva dentro (texto, chips, tags, iconos) desplazándolo. El
   movimiento va SOLO en `scale` + `blur` + opacidad; para "crecer desde un
   borde" se usa `transform-origin` en ese borde, no un `translate`. (Los únicos
   `transform` permitidos: el `rotate` del spinner de carga, que es la propia
   señal de estado, el `translateX` de la transición direccional entre
   pestañas —ver §14.6— y la **navegación y los gestos**, ver abajo.)

   **Excepción: navegación y gestos** (decidido con el usuario al migrar a
   React Bits, §16). Se permite `translate` SOLO en:
   - **Navegación**: el Dock (centrarlo, subir su etiqueta) y la transición
     entre pasos de un asistente.
   - **Gestos**: lo que sigue al dedo o representa un desplazamiento físico —
     el pulgar de `SquishSwitch` y de `RubberSegment`, el pomo de
     `SlideCommit`, los extremos de `ElasticSlider` al estirarse, la pastilla
     de `GlideSelect`, el abanico de hojas al abrir un `Folder`.

   Tarjetas, textos, listas, chips e iconos siguen sin `translate`: su
   movimiento es `scale` + `blur` + opacidad (y altura para cerrar el hueco de
   una fila que sale). Con reducir movimiento o en gama baja, nada de esto se
   anima (`utils/movimiento.js`).
5. **Componentes nativos de Ionic, siempre.** Si Ionic tiene el componente, se usa
   ese (`IonCard`, `IonList`, `IonChip`, `IonBadge`, `IonModal`, `IonSkeletonText`,
   `IonSegment`…). CSS propio solo para: posicionamiento de overlays, ajustes de
   tokens y patrones de §3 que Ionic no cubre. **Nada de `<div class="card">`
   reinventando un `IonCard`.**
   **Excepción decidida con el usuario:** los controles y la navegación que
   ahora dan los componentes de React Bits (§16) — `RubberSegment` en lugar de
   `IonSegment`, `SquishSwitch` en lugar de `IonToggle`, `SpringCheck` en lugar
   de `IonCheckbox`, el `Dock` en lugar de `IonTabBar` y del raíl, `Stepper` en
   lugar de `IonProgressBar` en el alta. Ionic sigue siendo el cimiento
   (router, páginas, cabeceras, listas, modales, botones, formularios).
6. **Dos diseños nativos, no uno estirado.** La app mantiene **dos pieles**:
   el diseño **iOS** y el diseño **Material 3**. Cuál se usa lo decide la
   constante `MODO_UI` en `main.jsx` (`'ios'` o `'md'`). **Contrato completo en
   §14 — léelo antes de escribir CSS que dependa del modo.**

   La regla corta: **los tokens son los mismos en ambos modos; lo que cambia es
   la forma** (radio, elevación, densidad, jerarquía). Si vas a escribir una
   regla que solo vale para un modo, va acotada con `html.ios` / `html.md`, y la
   de Material vive en `theme/material.css`.

7. **Animación liquid glass** para entradas (blur→0, escala que respira). Ver §11.

8. **La translucidez se hace con ALFA, no con `backdrop-filter: blur()`.**
   El aspecto de vidrio de iOS se consigue con un fondo semitransparente
   (`color-mix(in srgb, var(--surface-raised) 60%, transparent)` o `rgba()`) más
   un filo interior de medio píxel por `box-shadow: inset`. Eso es composición
   alfa: prácticamente gratis, la hace el compositor sin trabajo extra.

   **`backdrop-filter: blur()` es otra cosa y es caro.** Obliga al navegador a
   (1) sacar una instantánea de todo lo que hay detrás del elemento, (2) pasarle
   un desenfoque gaussiano —multipaso, no una operación por píxel— y (3)
   componer el resultado. Y no se paga una vez: se repite **cada vez que cambia
   el fondo**. Sobre un mapa que se redibuja a 60 fps, eso es 60 desenfoques por
   segundo, por cada elemento que lo lleve.

   El coste va por **área × frecuencia de cambio del fondo**, así que la regla
   práctica es:

   | Situación | Qué usar |
   |---|---|
   | Cualquier superficie sobre el **mapa** (controles, rótulos, paneles, leyendas) | Alfa. **Nunca `blur()`** — el fondo cambia en cada cuadro |
   | Algo que **se mueve o se arrastra** | Alfa. El fondo cambia mientras se mueve |
   | **Muchas instancias** del mismo elemento (un rótulo por vértice) | Alfa. El coste se multiplica por N |
   | Panel quieto sobre contenido quieto, una sola instancia | `blur()` aceptable si de verdad aporta |

   Ojo con la distinción dentro del propio `backdrop-filter`: `brightness()` y
   `saturate()` son operaciones por píxel de una sola pasada, mucho más baratas
   que `blur()`. Siguen obligando a la instantánea del fondo, así que tampoco son
   gratis, pero son la salida cuando hace falta una **lente** de verdad — un
   elemento que no puede pintar fondo propio porque taparía lo que tiene detrás
   (el caso de `.tabpill`: los glifos viven en el shadow DOM de la barra y no hay
   forma de meter la pastilla por debajo).

   Y no confundir con **`filter: blur()` sobre el propio elemento**, que es lo
   que usan las entradas liquid glass (§11): ese desenfoca el elemento, no el
   fondo, dura lo que dura la animación y termina en 0. Ese sí se queda.

   **Antes de escribir un `backdrop-filter: blur()`, prueba primero con alfa.**
   A tamaño de control —una píldora, un chip, un rótulo— la diferencia visual es
   mínima y el coste no se parece.

---

## 2. Tokens (la única fuente de color/espaciado)

**Prohibido hardcodear** colores, radios, sombras o blur. Todo sale de
`src/theme/variables.css`. Si falta un token semántico, **se agrega ahí** (no se
inventa un color en el componente ni en un `style={{}}` inline).

### 2.1 Cómo se cargan (orden importa)

En `main.jsx`, **después** de las paletas de Ionic:

```js
import '@ionic/react/css/palettes/dark.class.css';
import '@ionic/react/css/palettes/high-contrast.class.css';
import '@ionic/react/css/palettes/high-contrast-dark.class.css';

import './theme/variables.css';      // tokens: paleta CICY (§2.4)
import './theme/liquid-glass.css';   // animaciones (§11)
import './theme/info-patterns.css';  // .chain / .id-tag / .panel / .empty (§3, §5)

import './index.css';
import './theme/accessibility.css';
import './theme/desktop-nav.css';
```

- **Modo claro** → `:root`.
- **Modo oscuro** → `.ion-palette-dark` (la clase la alterna `ThemeContext` en
  `<html>`; con modo `sistema` sigue a `prefers-color-scheme`, y persiste en
  localStorage).
- **Alto contraste** → `.ion-palette-high-contrast` (`AccessibilityContext`).

Se usa la variante **`.class`** de las paletas (no `.system`) precisamente para
que el usuario pueda forzar el modo desde Preferencias.

`variables.css` va **después** de las paletas de Ionic para sustituir sus
colores por los de CICY — pero eso, sin más, también pisaría el alto contraste:
ver la regla 1 de §2.4.

### 2.2 Paleta CICY (fuente: `docs/cicy_ionic_palette_light_dark.html`)

Cada color define las **6 variables que Ionic espera**: base, `-rgb`,
`-contrast`, `-contrast-rgb`, `-shade` (12% negro) y `-tint` (10% blanco). Con
eso, `color="primary"` en cualquier `ion-*` ya funciona bien en ambos modos.

| Rol | Claro | Oscuro | Texto encima | Uso en SIMDES |
|---|---|---|---|---|
| `primary` | `#235C74` | `#4E93AC` | blanco / oscuro | marca, acciones principales, agua/pozo |
| `secondary` | `#6A7124` | `#9BA24E` | blanco / oscuro | milpa/cultivo, acentos de contenido |
| `tertiary` | `#4A7C8C` | `#6FA6B7` | blanco / oscuro | clima / datos climatológicos |
| `success` | `#57823B` \* | `#7FAE55` | blanco / oscuro | dimensionamiento viable, propuesta OK |
| `warning` | `#907224` \* | `#D8B24A` | blanco / oscuro | déficit hídrico alto, revisar supuestos |
| `danger` | `#B04A3E` | `#CE6A5C` | blanco / oscuro | error, ubicación inválida, no dimensionable |
| `light` | `#F1F2EC` | `#2A3538` | oscuro / blanco | superficies suaves |
| `medium` | `#737771` \* | `#9AA09A` | blanco / oscuro | texto/íconos secundarios |
| `dark` | `#1E2A2E` | `#E6E9E3` | blanco / oscuro | texto fuerte |

**Colores de dominio** (fases de cultivo). A diferencia de los de marca, estos
son **iguales en ambos modos**: solo se usan como relleno de chip **sobre el
mapa**, cuyo fondo fotográfico no cambia con el tema. Todos con texto blanco.

| Color | Hex | Uso |
|---|---|---|
| `milpa` | `#637F45` \* | cultivo de la parcela |
| `siembra` | `#4D7B9E` \* | fase de siembra |
| `crecimiento` | `#348373` \* | fase de crecimiento |
| `cosecha` | `#927123` \* | fase de cosecha |
| `descanso` | `#74767A` \* | parcela en descanso |

Fondo de app: `#F7F8F2` (claro) / `#131C1E` (oscuro). Texto base: `#121A1C` /
`#E6E9E3`.

> **\* Colores oscurecidos respecto del HTML de CICY** para que el **texto
> blanco alcance AA**. Ver §2.4.1 para el criterio y el detalle:
> `success` `#5E8C3F`→`#57823B` (7%), `medium` `#7C8079`→`#737771` (7%),
> `warning` `#B8922E`→`#907224` (22%), `milpa` (11%), `siembra` (14%),
> `crecimiento` (17%), `cosecha` `#C2972F`→`#927123` (25%), `descanso` (16%).
> **`cosecha` es el que más se mueve**: de dorado a mostaza. Es el precio de
> poner texto blanco sobre un amarillo — si se prefiere conservar el dorado
> original, hay que aceptar texto oscuro encima.

> **`light` y `dark` se invierten en oscuro** (es lo correcto en Ionic: `light`
> siempre significa "superficie suave", `dark` siempre "texto fuerte"). Por eso
> **nunca** se escribe `color="dark"` pensando "negro" — se piensa en el rol.

### 2.3 Familias de tokens propios

| Familia | Ejemplos | Uso |
|---|---|---|
| Superficies | `--surface-solid`, `--surface-raised`, `--surface-overlay`, `--surface-sunken` | fondos de card/panel/chip; `overlay` es el translúcido con profundidad |
| Texto | `--text-strong`, `--text-primary`, `--text-secondary`, `--text-muted`, `--text-subtle` | jerarquía tipográfica |
| Bordes | `--border-light`, `--border`, `--border-strong` | `light` = hairline sutil (divisores internos) |
| Radios | `--radius-sm/md/lg`, `--radius-pill` | pill = 999px (chips/tags) |
| Sombras | `--shadow-xs/sm/md/lg` | elevación mate |
| **Tints** | `--tint-primary` / `--tint-primary-fg` (y secondary/tertiary/success/warning/danger) | **chips e íconos-badge tintados** (fondo suave + fg legible) |
| FX | `--fx-blur` | blur de liquid glass; vale `0` en alto contraste |
| Fuente | `--ion-font-family`, `--font-mono` | mono para coordenadas, folios, valores tabulares |
| Ganchos Ionic | `--ion-background-color`, `--ion-text-color`, `--ion-color-step-*`, `--ion-card-background`, `--ion-item-background`, `--ion-border-color` | lo que consumen los `ion-*` por dentro |

**Patrón de chip tintado** (el más usado para identidad/estado):
```css
background: var(--tint-primary);
color: var(--tint-primary-fg);
border-radius: var(--radius-pill);
```

**Personalizar un componente Ionic = sobrescribir SUS variables**, no pelearse
con selectores internos:

```css
ion-card { --background: var(--surface-solid); }
ion-item { --background: transparent; --border-color: var(--border-light); }
ion-chip { --background: var(--tint-success); --color: var(--tint-success-fg); }
```

Cuando haga falta entrar al shadow DOM, **solo vía `::part()`** (p. ej.
`ion-content::part(scroll)`), nunca con selectores adivinados.

### 2.4 Estructura de `src/theme/variables.css`

El archivo es la fuente canónica; **no se duplica aquí** para que no se
desincronice. Lo que sí es contrato es su estructura, en este orden:

| Bloque | Selector | Qué contiene |
|---|---|---|
| Invariantes | `:root` | radios, `--fx-blur`, tipografías, ganchos `--ion-*-background`. **Sin `:not()`**: deben existir también en alto contraste |
| Marca clara | `:root:not(.ion-palette-high-contrast)` | los 9 colores CICY + dominio, fondo/texto, steps, superficies, texto, bordes, tints, sombras |
| Marca oscura | `.ion-palette-dark:not(.ion-palette-high-contrast)` | lo mismo, en su variante oscura |
| Alto contraste | `.ion-palette-high-contrast` | `--fx-blur: 0`, sombras a `none`, y los tokens propios **derivados** de `var(--ion-*)` que ponga Ionic |
| Registro de dominio | `.ion-color-milpa`, `.ion-color-siembra`, … | mapea cada color de dominio a `--ion-color-base/-contrast/-shade/-tint` |

Tres reglas que **no se pueden romper**:

1. **El `:not(.ion-palette-high-contrast)` es obligatorio en los bloques de
   color.** Las paletas high-contrast de Ionic viven en `.ion-palette-high-contrast`
   (y `.ion-palette-high-contrast.ion-palette-dark`). En modo claro eso tiene la
   **misma especificidad que `:root`**, y como nuestro CSS se importa después,
   sin el `:not()` **nuestros colores pisan el alto contraste y la preferencia
   de accesibilidad deja de hacer nada**. En oscuro el problema no se ve (la
   suya tiene dos clases y gana), lo que lo vuelve un bug fácil de pasar por
   alto.
2. **En alto contraste los tokens propios se derivan, no se inventan.** Ionic ya
   eligió los colores de esa paleta; `--surface-*`, `--text-*` y `--border-*`
   apuntan a `var(--ion-background-color)` / `var(--ion-text-color)`, y los
   `--tint-*-fg` a `var(--ion-color-*)`.
3. **Los `--ion-color-step-0…1000` deben existir** (mezcla fondo → texto, cada
   50). Ionic los usa por dentro para bordes, placeholders y estados
   deshabilitados; si faltan, esos detalles se quedan con los de la paleta por
   defecto y desentonan.

### 2.4.1 Política de contraste (WCAG AA)

Los pares base/contrast se auditan a **4.5:1**. Cuando el color de texto que
propone CICY no llega a AA hay dos salidas; la elección **depende de si el color
se usa solo como relleno o también como texto/icono suelto**:

**A) Oscurecer el base hasta que el blanco pase.** Es la vía por defecto en
**modo claro**: sobre fondo claro, oscurecer el color mejora *las dos* cosas a
la vez (el texto blanco encima y el propio color como icono sobre el fondo).

| Color | Base CICY | Blanco antes | Base usado | Blanco después | Como icono sobre el fondo |
|---|---|---|---|---|---|
| `success` | `#5E8C3F` | 3.96 | `#57823B` | 4.51 | 3.96 → 4.22 |
| `medium` | `#7C8079` | 4.02 | `#737771` | 4.56 | 4.02 → 4.27 |
| `warning` | `#B8922E` | 2.92 | `#907224` | 4.55 | 2.74 → 4.26 |
| `milpa` | `#6F8F4E` | 3.67 | `#637F45` | 4.51 | — (solo relleno) |
| `siembra` | `#5A8FB8` | 3.47 | `#4D7B9E` | 4.52 | — |
| `crecimiento` | `#3F9E8B` | 3.24 | `#348373` | 4.53 | — |
| `cosecha` | `#C2972F` | 2.71 | `#927123` | 4.56 | — |
| `descanso` | `#8A8D91` | 3.33 | `#74767A` | 4.55 | — |

**B) Dejar el color claro y poner texto oscuro encima.** Es la vía en **modo
oscuro** para los colores de marca, porque ahí oscurecer sí tiene contrapartida:

| Color | Modo | `-contrast` CICY | Ratio | `-contrast` usado | Ratio |
|---|---|---|---|---|---|
| `primary` | oscuro | `#fff` | 3.45 | `#121A1C` | 5.12 |
| `danger` | oscuro | `#fff` | 3.60 | `#121A1C` | 4.91 |
| `warning` | oscuro | `#fff` | 2.02 | `#121A1C` | 8.73 |

**Por qué en oscuro no se oscurece el base.** En modo oscuro esos colores no son
solo relleno: también se usan como **texto o icono sobre el fondo oscuro**
(`color="primary"` en un `IonIcon`, `color="warning"` en un KPI). Oscurecer
`#4E93AC` hasta que el blanco pase (`#437E94`) hunde ese otro uso de **5.03 a
3.84**; con `warning` es peor todavía: de **8.57 a 3.84**. Se gana un caso y se
pierde el más común. Además, acento claro + texto oscuro es lo estándar en dark
themes (Material, iOS): un toast azul claro con texto oscuro es correcto, no un
descuido.

**Los colores de dominio son la excepción a todo esto:** son iguales en ambos
modos porque solo viven como relleno de chip sobre el mapa, y ese fondo no
cambia con el tema. Por eso sí se pudieron oscurecer sin contrapartida.

**Regla para añadir un color nuevo:** primero pregúntate si se usará suelto como
texto/icono. Si **solo** es relleno → vía A. Si también es texto sobre el fondo
del tema → vía A en claro, vía B en oscuro.

Los `--tint-*-fg` se calculan oscureciendo el color **hasta alcanzar 4.5:1 sobre
su propio `--tint-*`**, no con un factor fijo: el amarillo necesita mucha más
mezcla que el azul. Al añadir un color hay que recalcularlo, no copiar el de al
lado.

> **Ojo con el blanco fijo.** `'--color': '#fff'` en un chip es el error más
> repetido: en la paleta oscura varios colores son claros (`cosecha` es
> `#DCB65B`) y el texto blanco encima desaparece. Siempre
> `var(--ion-color-<nombre>-contrast)`. El `IonIcon` **no hereda** el `--color`
> del chip: hay que pasárselo aparte.


### 2.5 Colores de dominio (fases de cultivo, etc.)

Los tonos de fase de cultivo (`milpa`, `siembra`, `crecimiento`, `cosecha`,
`descanso`) son **colores de dominio**, no de marca. Viven en `variables.css`
junto al resto, con variante clara y oscura. Reglas:

- Si el dato es un **estado**, se expresa con los roles semánticos
  (`success`/`warning`/`medium`) y su `--tint-*`, no con un color de dominio.
- Si de verdad necesita identidad propia, se declara **como color Ionic
  completo**: las 6 variables (`base`, `-rgb`, `-contrast`, `-contrast-rgb`,
  `-shade`, `-tint`) **más** su clase `.ion-color-<nombre>` que las mapea a
  `--ion-color-base`/`-contrast`/`-shade`/`-tint`.
- **Sin esa clase, `color="milpa"` no hace nada.** Ionic resuelve la prop
  `color` a `.ion-color-<nombre>` y lee esas variables genéricas; un
  `--ion-color-milpa` suelto solo sirve para escribir
  `var(--ion-color-milpa)` a mano, que es justo lo que queremos evitar.
- Al añadir uno nuevo: recalcular su `-contrast` y su `--tint-*-fg` según §2.4.1.
  No copiar los del color de al lado.

---

## 3. Separadores PROHIBIDOS y el sistema de contraste de información

### 3.1 Lo prohibido (regla dura)

**Nunca** usar como separador/decoración de información:

- `—` (guion largo/em-dash), tanto separando ideas dentro de una frase como
  uniendo datos
- `|` (barra) y ` + ` (más suelto)
- Runs decorativos: `----`, `····`, `====`, `~~~~`, `####`, `***`
- Franjas o bordes de color de acento (`border-left` tonado, anillos por estado)
- `—` como placeholder de "sin dato" → usar texto real ("Sin dato", "No calculado")

**Sí se permiten**, y son los dos únicos:

- **El punto** (`.`). Es la primera opción: donde había un guion largo,
  normalmente hay dos frases que se leen mejor separadas. "Sin tiendas
  registradas. Nadie puede saber dónde conseguirlo."
- **La coma** (`,`), para lo que se cuelga de una frase: "en Aquatienda, hasta
  el 1 de septiembre", "Hoy, 12 KB", "Milpa chica, Ticul". Es lo que sustituye
  a casi todos los puntos medios que hubo que quitar.
- **El punto medio** (`·`) queda como **último recurso**, y en la práctica casi
  nunca hace falta. Se usó de más y hubo que barrerlo entero: 24 sitios en el
  frontend y 48 filas en la base. Antes de escribirlo, prueba estas tres, en
  este orden:
    1. **Tipografía.** Peso, caja, color y espacio separan sin ningún carácter.
       "SIMDES · Primeros pasos" pasó a ser el nombre en versalitas con peso y
       la categoría detrás en redonda y más clara: se lee mejor y no hay nada
       que interpretar.
    2. **Puntuación con significado.** Dos puntos para título y asunto
       ("Propuesta: Milpa chica"), paréntesis para la procedencia
       ("Irradiación Solar (NASA POWER)"), flecha para una relación o un antes
       y después ("10.41 ha → 37.41 kWp", `$8,999 → $6,026`).
    3. **Comas**, si sigue siendo una frase.
  Si después de eso todavía hace falta, es que de verdad son datos sueltos del
  mismo rango puestos en fila, y ahí sí.

El guion largo se prohíbe y estos dos no por una razón concreta: `—` no está en
el teclado de nadie, obliga a leer una pausa que el punto ya marca, y como
"sin dato" es un glifo que hay que conocer para entender. El punto y el punto
medio se leen sin aprender nada.

**Excepción:** cuando el signo **es parte del dato real** (coordenadas
`-89.6237`, temperaturas `-2 °C`, signos matemáticos). Ahí el `+`/`-` se conserva.

Para separar/contrastar se usa **formato nativo**: jerarquía tipográfica,
negrita, `IonChip`/`IonBadge`, `IonNote`, `IonItemDivider`, bordes reales,
espaciado y listas nativas.

### 3.2 Cadenas de datos: `chainTokens` / `chainText`

Cuando un dato llega como **una sola cadena** con separadores vagos
(descripción de parcela, resumen de propuesta), se parte en tokens y se pinta
cada uno como chip. El helper vive en `src/utils/textChain.js` (si aún no
existe, se crea ahí — no se duplica la lógica por página):

```js
import { chainTokens, chainText } from '@/utils/textChain';

chainTokens('Maíz · 2.4 ha · Motul | HSP 5.6')
// -> ['Maíz', '2.4 ha', 'Motul', 'HSP 5.6']
chainText('Maíz · 2.4 ha · Motul | HSP 5.6')
// -> 'Maíz, 2.4 ha, Motul, HSP 5.6'
```

- **`chainTokens`** → cuando hay espacio para respirar: cada token se pinta como
  chip (envuelve, no trunca).
- **`chainText`** → cuando el texto vive en **una sola línea con ellipsis**
  (subtítulo de card, `IonNote` truncado): junta con **coma**.

### 3.3 Implementación con Ionic

```jsx
{/* Cadena de datos: cada segmento es un chip suave */}
<div className="chain">
  {chainTokens(parcela.descripcion).map((t) => (
    <IonChip key={t} outline className="chain__seg">
      <IonLabel>{t}</IonLabel>
    </IonChip>
  ))}
</div>

{/* Identificador/folio embebido: label muted + valor mono */}
<span className="id-tag">
  <span className="id-tag__lbl">Propuesta</span>
  <span className="id-tag__val">DIM-2026-00042</span>
</span>
```

| Clase (en `src/theme/info-patterns.css`) | Qué es | Cuándo |
|---|---|---|
| `.chain` | contenedor `inline-flex` con `flex-wrap` y `gap` | envuelve los segmentos |
| `.chain__seg` | chip **suave** (`--surface-overlay` + `--border-light`) | cada dato de una descripción larga |
| `.chain__tag` | chip **secundario** más marcado (pill tintado) | UN dato extra, sin saturar |
| `.id-tag` / `__lbl` / `__val` | label mayúsculas muted + valor **mono** en cápsula | folios de propuesta/parcela embebidos en texto |
| `.meta-tags` | grupo de chips de meta, aparte de la descripción | separar descripción (chain) de etiquetas (ha, municipio…) |

**Criterio chips vs. texto:** nombre corto con **1 dato extra** → texto + un
`.chain__tag`. Descripción **larga (4-6 segmentos)** → todo `.chain__seg`
(el suave; chips marcados saturarían). **Una sola línea truncada** →
`chainText` (coma), nunca chips.

---

## 4. Chips, tags e identificadores

- **`IonChip`** para **datos y clasificaciones**; **`IonBadge`** para **conteos**
  y estados compactos dentro de una cabecera o `IonItem`.
- Semántica de color: `success` = viable/OK · `warning` = revisar/déficit alto ·
  `danger` = error/inviable · `tertiary` = clima · `primary` = marca/acción ·
  `medium` = neutro.
- Los chips de estado usan el **par tintado**, no el color sólido:
  ```jsx
  <IonChip style={{ '--background': 'var(--tint-success)',
                    '--color': 'var(--tint-success-fg)' }}>
  ```
  (o mejor: una clase `.chip--success` en `info-patterns.css`, para no repetir
  estilos inline).
- **`.id-tag`** para **folios/identificadores**: deja explícito "esto es una
  Propuesta / una Parcela", con el valor en `--font-mono`.
- **Coordenadas siempre en mono** (`CoordinateChips`), con `title`/`aria-label`
  para copiar.
- **Un solo punto de color por fila.** No llenar de chips: intercalar chip +
  texto plano + negrita. El color va en el chip; el resto respira.

---

## 5. Paneles y tarjetas

### 5.1 Cabecera de sección

Toda sección de página lleva título + hint + acciones, con `IonText`/`IonNote`
nativos y un divisor real:

```jsx
<div className="panel lq-enter">
  <div className="panel__head">
    <div>
      <h2 className="panel__title">
        <IonIcon icon={leafOutline} aria-hidden="true" />
        Mis parcelas
        <IonBadge color="medium">{parcelas.length}</IonBadge>
      </h2>
      <IonNote className="panel__hint">
        Registra tu parcela para calcular su dimensionamiento.
      </IonNote>
    </div>
    <div className="panel__actions">{/* RefreshButton */}</div>
  </div>
  <div className="panel__body">{/* … */}</div>
</div>
```

- `.panel__head`: `border-bottom: 1px solid var(--border-light)`; en móvil se
  apila (`flex-wrap`).
- Si la sección es una lista de ítems, el cuerpo es un `IonList` (con `inset` en
  escritorio); si son cards, un grid de `IonCard`.

### 5.2 Tarjetas (`IonCard` por ítem)

Toda lista de ítems (parcelas, mecates, propuestas de dimensionamiento) usa la
misma card mate, ajustando **variables de `ion-card`**, no reescribiéndola:

```css
ion-card {
  --background: var(--surface-solid);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-xs);
  transition: box-shadow 0.15s ease;
}
/* Hover = SOLO sombra. NUNCA translate (ver §1.4). */
ion-card:hover { box-shadow: var(--shadow-sm); }
```

- La **lista** entra con `lq-stagger`; cada card puede entrar con `lq-enter`.
- **Avatar de identidad** opcional: círculo `--tint-*` con `IonIcon` a la
  izquierda del título, para dar ancla visual sin franjas de color. Tono
  semántico (success/primary/tertiary).
- Pie de card: acciones separadas por `border-top: 1px solid var(--border-light)`;
  botones `fill="clear"` `size="small"`.
- **Mini-mapa en card:** `MapView` con `interactive={false}` + marcador, altura
  fija, `border-radius: var(--radius-md)` y `overflow: hidden`. Nunca un mapa
  interactivo dentro de una card de lista.

### 5.3 `IonSegment` como toolbar de contenido (grids de KPIs) — **NO TOCAR sin leer esto**

> **Actualización (React Bits, §16):** el segmento de estas pantallas es ahora
> `RubberSegment` (con `pestanas vertical ancho`, pista a ras del borde) y la
> rejilla de KPIs es `RejillaKpi` + `KpiCard`. Lo que sigue explica el `IonSegment` anterior y
> sigue valiendo para el porqué del alto y la alineación del toolbar.

Patrón usado en `MiResumenPage`/`AdminResumenPage` para el segmento que divide
vistas, y su grid de tarjetas KPI justo debajo. Costó varias vueltas encontrar
la causa raíz de cada desalineación — **si alguien "simplifica" esto, se
rompe otra vez**, así que queda documentado el porqué de cada valor.

**a) El `IonSegment` se ve DISTINTO en cada modo (y debe).**

El estilo depende del modo, así que **no va en `style={}` inline**: vive en CSS.
Común y iOS en `index.css`, Material en `theme/material.css`. En el JSX solo
queda el toolbar y el segmento, sin estilos:

```jsx
<IonToolbar>
  <IonSegment value={...} onIonChange={...}>
    <IonSegmentButton value="x"><IonIcon .../><IonLabel>...</IonLabel></IonSegmentButton>
  </IonSegment>
</IonToolbar>
```

La clase `.toolbar-segment` la añade **Ionic sola** a todo `IonToolbar` con un
`IonSegment` dentro.

> **Actualizado:** el sangrado de 16px se quitó. Ver §5.4 — todo va a ras, y
> el segmento no es una excepción: metido 16px mientras el cuerpo va de borde a
> borde, se lee como una columna más y no como la barra que manda sobre la
> página. La tabla de abajo describe lo que había; lo que queda de ella es el
> indicador de activo (píldora en iOS, subrayado en Material), que no cambia.

| | iOS | Material 3 |
|---|---|---|
| Forma | ~~tarjeta flotante, 16px de sangrado~~ a ras, radio `lg` | ~~tarjeta flotante, 16px de sangrado~~ a ras, **sin radio** |
| Activo | **píldora** blanca detrás del botón | **subrayado** de 3px en color de marca |
| Feedback al pulsar | cambio de fondo | **ripple** + el subrayado se desliza |

> **Se probó el Material 3 "auténtico"** (pestañas a sangre, sin margen ni
> radio, borde inferior en vez de tarjeta) — es la convención nativa de
> Android, pero **no integra visualmente** con el resto de la app: todas las
> demás secciones (cards KPI, listas) son tarjetas flotantes con 16px de
> margen. Se prioriza la **consistencia de alineación entre plataformas**
> (mismo truco que iOS: fondo achicado 16px) sobre la convención nativa de
> Material, pero **sin redondear la esquina** — a ojo, cualquier radio
> (incluido `--radius-sm`) se veía "de más" en Android; se confirmó que
> esquina cuadrada es lo que se quería ahí. Mantiene el **subrayado** (no la
> píldora) como indicador de activo, que sí es Material.

```css
/* Común. El min-height fijo aplasta los botones de dos líneas; el slot por
   defecto del toolbar centra en vez de estirar. */
ion-toolbar.toolbar-segment { --min-height: auto; --padding-top: 8px; --padding-bottom: 8px; }
ion-toolbar.toolbar-segment ion-segment { width: 100%; }

/* iOS: tarjeta flotante + píldora blanca. */
html.ios ion-toolbar.toolbar-segment {
  --padding-start: 20px; --padding-end: 20px;
  --ion-toolbar-segment-indicator-color: var(--surface-solid);
  --ion-toolbar-segment-color-checked: var(--text-strong);
}
html.ios ion-toolbar.toolbar-segment::part(background) { left: 16px; right: 16px; border-radius: var(--radius-lg); }

/* Material: mismo achicado 16px que iOS pero SIN redondear (esquina cuadrada,
   confirmado a ojo), + subrayado de marca en vez de píldora. */
html.md ion-toolbar.toolbar-segment {
  --padding-start: 16px; --padding-end: 16px;
  --ion-toolbar-segment-indicator-color: var(--ion-color-primary);
  --ion-toolbar-segment-color-checked: var(--ion-color-primary);
}
html.md ion-toolbar.toolbar-segment::part(background) { left: 16px; right: 16px; border-radius: 0; }
html.md ion-toolbar.toolbar-segment ion-segment-button { --indicator-height: 3px; }
```

Cuatro trampas verificadas:

1. **Nombres largos obligatorios.** `ion-segment-button` en `.in-toolbar` tiene
   un default LOCAL para `--indicator-color`/`--color-checked`, y una
   declaración en el propio elemento gana sobre lo heredado. Por eso hay que
   usar `--ion-toolbar-segment-indicator-color` / `-color-checked`, pensados por
   Ionic para configurarse desde el `IonToolbar` ancestro.
2. **Esas variables significan COSAS DISTINTAS por modo.** En iOS colorean la
   píldora; en Material colorean el **subrayado** y la **capa de estado**. Meter
   los valores de iOS en Material da dos bugs a la vez: el subrayado sale blanco
   sobre blanco (**la animación corre pero es invisible** → "no hay
   transición") y el foco/estado sale gris sucio. Por eso van **acotadas por
   modo**, jamás globales.
3. **La animación y el ripple ya son nativos.** Ionic trae
   `--indicator-transition: transform 250ms cubic-bezier(0.4,0,0.2,1)` y un
   `ion-ripple-effect`. Si el feedback se ve raro, es que algo le pisa el color,
   no que falte una transición.
4. **`scrollable` prohibido** — activa `overflow-x:auto` y los botones dejan de
   repartirse con `flex:1`; con pocos items solo genera bugs de ancho.

**a.1) Feedback de pulsación coherente en Material (el foco que "compite").**

Ionic marca la pestaña activa con **dos cosas a la vez**: un rectángulo de
estado al 12% que cubre todo el botón (`.button-native::after`) **y** el
subrayado. Con puntero el foco persiste tras el clic, así que el activo queda
con rectángulo relleno **Y** subrayado — dos indicadores, dos formas, para un
mismo estado: se leen como animaciones que compiten. Material real usa **uno
solo**: el subrayado marca el activo, el ripple da el press. Se apaga el
rectángulo y el foco de teclado se resuelve con un anillo real (§12):

```css
html.md ion-toolbar.toolbar-segment ion-segment-button {
  --background-hover-opacity: 0.04;  /* roce sutil con puntero */
  --background-focused-opacity: 0;   /* nada de rectángulo: manda el subrayado */
}
html.md ion-toolbar.toolbar-segment ion-segment-button.ion-focused {
  outline: 2px solid var(--ion-color-primary); outline-offset: -2px;
}
```

**a.2) Re-dimensionar los `IonSegmentButton` (`index.css`, ambos modos):**

El `:host` de `ion-segment-button` trae un `min-width` fijo pensado para una
barra de navegación a pantalla completa (**90px en MD, 70px en iOS**). En una
card con 3-5 pestañas eso **desborda en pantallas angostas**: como flex no
puede encoger un ítem con `min-width` fijo, el segmento no se ajusta y el
contenedor recorta/se come el contenido en vez de que el texto trunque con
ellipsis. **Este bug pasa en los dos modos** — al principio solo se arregló
para MD, y a partir de ~375px de ancho el mismo problema reapareció en iOS
porque nunca se le dio el mismo fix.

| Propiedad | MD | iOS | Problema |
|---|---|---|---|
| `min-width` | `90px` | `70px` | 5 pestañas = **450px / 350px mínimo** |
| `text-transform` | `uppercase` | — | ensancha y en español se lee peor (solo MD) |
| `letter-spacing` | `0.06em` | — | más ancho (solo MD) |
| `font-size` | `14px` | `13px` | **px fijo**: se salta la escala de texto (§12) |
| `min-height` + `line-height` | `48px` + `40px` | `28px` + `37px` | barra desproporcionada |

```css
/* min-width:0 es lo que de verdad habilita el ajuste (flex:1 reparte el
   ancho); el resto son ajustes de tamaño para que quepan 5 pestañas cortas. */
html.ios ion-toolbar.toolbar-segment ion-segment-button,
html.md ion-toolbar.toolbar-segment ion-segment-button {
  min-width: 0;
  --padding-start: 4px; --padding-end: 4px;
}
html.md ion-toolbar.toolbar-segment ion-segment-button {
  min-height: 2.75rem;
  font-size: 0.72rem; letter-spacing: 0; line-height: 1.25; text-transform: none;
}
html.ios ion-toolbar.toolbar-segment ion-segment-button {
  min-height: 2.75rem;
  font-size: 0.72rem; line-height: 1.25;
}
html.ios ion-toolbar.toolbar-segment ion-segment-button ion-icon,
html.md ion-toolbar.toolbar-segment ion-segment-button ion-icon { font-size: 1.25rem; }
html.ios ion-toolbar.toolbar-segment ion-segment-button ion-label,
html.md ion-toolbar.toolbar-segment ion-segment-button ion-label {
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
```

**No** se recortan las etiquetas a mano en el `.data.js`: el texto es contenido,
el ancho es presentación.

**a.3) Insignia de "pendientes" en una pestaña — usar `.seg-icono`/`.seg-insignia`, NUNCA un `IonBadge` suelto o colgado de la esquina del icono.**

La tentación natural es un `IonBadge` posicionado absoluto sobre la esquina del
icono (igual que la campana de avisos en `AppHeader.jsx`). **En un
`IonSegmentButton` eso siempre queda recortado**, y no por un solo motivo: toda
la cadena recorta a la vez —

  · `ion-segment-button::part(native)` → `overflow: hidden` + `contain: content`
  · `ion-segment`                      → `contain: paint` en su propio `:host`
  · `ion-toolbar`                      → `contain: content`, y su
    `.toolbar-container` interno ni siquiera expone `part`, así que ESE no se
    alcanza desde fuera **nunca**.

`overflow: visible` solo no arregla nada: `contain` implica `paint`, que
recorta el pintado a la caja pase lo que pase con el overflow. Y aunque se
destapen los dos en los elementos que sí exponen `part`/aceptan selector
externo, el `.toolbar-container` sin `part` sigue comiéndose la insignia por
arriba. Se probó live (capturas: la insignia salía "comida por arriba" o de
plano invisible) antes de encontrar la causa completa — no es un bug de un
solo `overflow` olvidado, es que la campana de avisos y un `IonSegmentButton`
NO comparten la misma cadena de contención.

La solución de verdad no pelea el recorte: **reserva el hueco** para que la
insignia quepa DENTRO de la caja del icono (nunca se sale por arriba) y solo
usa un refuerzo lateral acotado con `:has()` para el pequeño desborde al
costado. Ya está escrita **una sola vez, global**, en `index.css` — no hay que
reinventarla por pestaña:

```css
/* index.css */
.seg-icono {
  position: relative;
  display: inline-flex;
  padding-top: 5px; /* el hueco ES la insignia */
}
.seg-insignia {
  position: absolute;
  top: 0;
  inset-inline-start: 100%;
  transform: translateX(-40%);
  min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: 999px;
  background: var(--ion-color-danger);
  color: var(--ion-color-danger-contrast, #fff);
  font-size: 0.65rem; font-weight: 700; line-height: 16px; text-align: center;
  font-variant-numeric: tabular-nums;
}
/* Refuerzo lateral, acotado a lo que DE VERDAD lleva contador (`:has`) —
   el resto conserva su recorte y con él el confinamiento del ripple. */
ion-toolbar:has(.seg-insignia),
ion-segment:has(.seg-insignia),
ion-segment-button:has(.seg-insignia)::part(native) {
  overflow: visible;
  contain: none;
}
```

Uso en cualquier pestaña con contador (`MiResumenPage.jsx`,
`AdminResumenPage.jsx`):

```jsx
<IonSegmentButton value={s.value}>
  <span className="seg-icono">
    <IonIcon icon={s.icon} />
    {s.insignia > 0 && <span className="seg-insignia">{s.insignia}</span>}
  </span>
  <IonLabel>{s.label}</IonLabel>
</IonSegmentButton>
```

Nada de estilos inline por pestaña: es la MISMA clase en todas partes, y si
algún día la insignia necesita otro tratamiento, se cambia una vez en
`index.css` y todas las pestañas lo heredan.

**b) El grid de tarjetas KPI justo debajo — la matemática del margen:**

```jsx
// grid: 10px + col: 6px = 16px, exactamente el margen de ion-list[inset].
const kpiGridStyle = { paddingTop: 0, paddingBottom: 0, paddingLeft: 10, paddingRight: 10 };
const kpiColStyle = { padding: 6, margin: 0, '--ion-grid-column-padding': '6px' };

<IonGrid style={kpiGridStyle}>
  <IonRow>
    <IonCol size="6" style={kpiColStyle}><KpiCard .../></IonCol>
    ...
```

**Nunca reemplazar por `<IonGrid className="ion-padding-horizontal">`
(16px)** aunque parezca "más simple" o "el patrón estándar de Ionic": el
`IonCol` YA aporta 6px de padding propio (necesario como gutter entre
tarjetas). `16px (grid) + 6px (col) = 22px`, mientras que `ion-list[inset]`
tiene 16px de margen — un desfase de 6px que hace que la card se vea más
metida hacia adentro que la lista de abajo. La combinación correcta es
`10px (grid) + 6px (col) = 16px`, para que el borde blanco de la card
coincida exactamente con el borde blanco de la lista inset siguiente.

`IonCol` **también** trae padding responsivo por breakpoint
(`--ion-grid-column-padding-xs/sm/md/lg/xl`, Ionic lo redefine en `@media`).
El `padding: 6` inline (shorthand, máxima especificidad) lo neutraliza en
cualquier dispositivo/resolución — no usar `className="ion-no-padding"` en su
lugar sin el valor fijo, porque deja el gutter en 0 (cards pegadas).

**c) `IonCard`/`IonCardContent` dentro de esas columnas:**

```jsx
<IonCard className="ion-no-margin" style={{ height: '100%' }}>
  <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
```

`ion-card` trae por defecto (Shadow DOM, `card.ios.css`) `margin-inline-start/
end: 16px; margin-top/bottom: 24px` — `ion-no-margin` ya lo neutraliza
correctamente (confirmado en devtools, sin overrides raros). `ion-card-content`
tiene el mismo problema de padding responsivo por breakpoint que `ion-col`; el
`padding: 14` inline lo fija igual en todos los dispositivos.

**Antes de tocar cualquiera de estos tres bloques**, medir con el inspector
(Reglas → elemento → estilos heredados) en vez de adivinar por CSS teórico:
así se encontraron todas las causas raíz de arriba.

### 5.4 Margen lateral: **TODO A RAS** (global, `index.css`)

Nada lleva margen ni relleno lateral. Listas, rejilla de indicadores y toolbar
del segmento van de borde a borde, **igual en el teléfono y en el monitor**.

```css
ion-list[inset],
ion-list.list-inset.list-inset {
  margin-left: 0 !important;
  margin-right: 0 !important;
}
```

**Por qué cambió.** Antes esto forzaba 16px para cuadrar con el sangrado del
grid de KPIs y del segmento. Convivía con `material.css` §3, que pide lo
contrario —lista a ancho completo—, y las dos se contradecían sin que nadie lo
notara: **ninguna de las dos se aplicaba nunca**. Las dos usaban
`ion-list[inset]`, y Ionic React no refleja la prop `inset` como atributo (el
elemento sale con `class="list-inset"` y sin `inset=""`). Mandaba el valor por
defecto de Ionic, que cambia por plataforma, y de ahí un margen que aparecía y
desaparecía sin que nada del CSS lo explicara.

Al arreglar el selector hubo que elegir entre las dos, y se eligió **a ras**:
es un criterio único, se ve igual en todos los anchos, y no obliga a que tres
componentes distintos se pongan de acuerdo en un número.

**Al escribir un selector para listas inset, usar SIEMPRE
`.list-inset.list-inset`** (la clase repetida sube la especificidad para ganarle
al radio que Ionic define en `.list-ios.list-inset`). El selector de atributo se
deja al lado por si una versión futura sí lo refleja, pero hoy no casa con nada.

**Los valores de la rejilla de indicadores viven en `utils/rejillaKpis.js`**, no
copiados en cada pantalla: estaban por triplicado —Mi Resumen, Administración y
los esqueletos— y un ajuste llegaba a dos sitios y al tercero no.

### 5.5 Listas (`IonList` / `IonItem`)

- Filas de datos: `IonItem` con `lines="full"` dentro, `lines="none"` en la
  última. **El divisor real reemplaza a cualquier separador de texto** (§3).
- Etiqueta a la izquierda (`IonLabel`), valor a la derecha (`IonNote slot="end"`,
  en mono si es numérico).
- Ítem seleccionado/activo: fondo `--tint-primary` + `--tint-primary-fg` vía
  `--background`/`--color`; **jamás** un `border-left` de acento.
- Agrupaciones: `IonItemDivider` (sticky) con el label en mayúsculas y
  `--background: var(--surface-sunken)`.

---

## 6. Botones y estados de carga

**Regla dura:** **nunca** un spinner encima del texto de un botón. El patrón es
`disabled` mientras carga + el **icono se cambia por `IonSpinner`** + la etiqueta
se **oculta** (o se sustituye por progreso), de modo que solo quede el spinner.

- **`RefreshButton`** (`components/ui/RefreshButton.jsx`) para refrescar:
  `IonButton` con icono que gira + label que se colapsa; **ancho estable** (sin
  brinco) y anti-spam con debounce.
- **`LqBtn`** (`components/ui/LqBtn.jsx`) para cualquier acción con carga
  (guardar parcela, calcular dimensionamiento): `disabled` + icono→`IonSpinner`,
  con prop `keepLabel` para mostrar progreso ("Calculando… 2.3 s").
- **Pull-to-refresh** en móvil con `IonRefresher` + `IonRefresherContent` (es el
  gesto esperado en Android/iOS); el `RefreshButton` queda para escritorio y
  como alternativa accesible.
- Todo botón de refrescar **muestra la palabra** ("Actualizar"), no es solo-ícono
  mudo; si por espacio va solo-ícono, lleva `aria-label`.
- **Carga de sección/tabla:** skeletons (`IonSkeletonText`, ver §9) o un
  `IonSpinner` centrado con altura fija — nunca un spinner dentro de un chip o
  botón.
- Acción destructiva → `IonAlert` de confirmación con `color="danger"` en el
  botón de confirmar.
- **FAB** (`IonFab` `vertical="bottom"` `horizontal="end"`) para la acción
  primaria de creación en móvil; en escritorio, botón en la cabecera de sección.

---

## 7. Formularios

- **Labels flotantes nativos de Ionic 8:** `labelPlacement="floating"` en
  `IonInput`/`IonSelect`/`IonTextarea`, dentro de `IonItem` (o `fill="outline"`
  cuando el campo va suelto). No se reinventa el label con un `<span>` propio.
- **Validación:** `errorText` / `helperText` del propio `IonInput` + clases
  `ion-invalid ion-touched`. El mensaje va en **español, humano** ("La superficie
  debe ser mayor a 0 ha"), nunca el código crudo del backend.
- **Teclados correctos en móvil** (Capacitor): `type="number"`
  `inputmode="decimal"` para superficie/profundidad, `inputmode="numeric"` para
  enteros, `autocapitalize="off"` para coordenadas. Esto no es cosmético: es lo
  que hace usable la app en Android/iOS.
- **Unidades siempre visibles**: `slot="end"` con `IonNote` ("ha", "m", "kWh/m²·d"),
  no metidas en el placeholder.
- **Selección de ubicación:** el mapa es el input primario; el resultado se
  confirma con `CoordinateChips` (mono) + municipio detectado. Un punto inválido
  (fuera de Yucatán o sobre agua) se rechaza con un aviso de error
  (`avisoError`/`presentarAviso` con `color: 'danger'`, ver §9.1) y mensaje
  explicando por qué.
- **El servidor es la verdad:** lo que se muestra antes de llamar a
  `/api/calculos` es PREVIEW; el dimensionamiento definitivo lo calcula el
  backend. Los validadores del cliente solo dan forma (tipos/rangos).

---

## 8. Responsive / móvil (y escritorio)

- **Móvil primero.** El diseño se piensa a 360 px y se expande; nunca al revés.
- **Layout con `IonGrid`/`IonRow`/`IonCol`** y sus breakpoints
  (`size="12"` `sizeMd="6"` `sizeLg="4"`), o flex con `gap`. Nada de floats.
- **Visibilidad por breakpoint con los helpers de Ionic** (`ion-hide-md-down`,
  `ion-hide-lg-up`), no un `@media { display:none }` propio.
- **Lógica en JS por plataforma:** `PlatformContext` (nativo vs. web) y, para
  breakpoints, `useBreakpoint()` en `src/hooks/`. No leer `window.innerWidth`
  suelto dentro de un componente.
- **Navegación:**
  - Móvil → `IonTabs` inferior (`MainTabs.jsx`), iconos filled/outline según ruta.
  - Escritorio → navegación lateral/superior (`theme/desktop-nav.css`), con el
    contenido a **ancho máximo legible** (~1100 px) y centrado; una app móvil
    estirada a 2560 px se ve rota.
- **Bottom-sheets:** los pickers y paneles secundarios se hacen con `IonModal`
  usando `breakpoints={[0, 0.5, 0.9]}` + `initialBreakpoint` (sheet nativo, con
  handle y swipe-to-close incluidos). **No** se implementa un sheet propio.
  En escritorio el mismo `IonModal` puede ir centrado (sin breakpoints).
- **Safe areas obligatorias** (notch, barra de gestos): usar
  `padding: var(--ion-safe-area-top)` / `--ion-safe-area-bottom` en overlays y
  contenido posicionado sobre el mapa. Es lo que separa una app Capacitor bien
  hecha de una web embebida.
- **Objetivos táctiles ≥ 44 px** en móvil, aunque el botón sea `size="small"`.
- **Alturas fijas** en escritorio para que la lista no salte entre
  carga/datos/vacío; en móvil fluye (`min-height: 0`).

---

## 9. Estados: vacío, carga, error/offline

- **Vacío:** patrón centrado con círculo-icono + título + subtítulo + acción:
  ```jsx
  <div className="empty lq-enter">
    <span className="empty__ic"><IonIcon icon={leafOutline} /></span>
    <h3 className="empty__title">Aún no tienes parcelas</h3>
    <IonNote className="empty__sub">
      Registra tu primera parcela para calcular su sistema de riego solar.
    </IonNote>
    <IonButton fill="outline" onClick={crear}>Registrar parcela</IonButton>
  </div>
  ```
  El círculo usa `--tint-primary` / `--tint-primary-fg`.
- **Carga:** `IonSkeletonText animated` con la **forma real** del contenido
  (`components/LoadingSkeletons.jsx`) y **altura fija**, para que no colapse ni
  salte al llegar los datos. La petición se dispara **después** de la animación
  de entrada (§11).
- **Offline/error:** componente `OfflineEmpty` con mensaje humano en español y
  botón "Reintentar". Los errores se normalizan a `{ status, error }` en español;
  el aviso (§9.1) es para lo efímero, el estado vacío para el fallo persistente.
- **Sin conexión es un caso real** (milpa, campo abierto): toda pantalla que
  dependa de la API define qué muestra sin red, y el dato cacheado se marca con
  un chip "Datos guardados" en vez de fingir que está fresco.

### 9.1 Avisos (toasts): Sileo, no `IonToast`

**Todos** los avisos de la app van por **Sileo** con la piel del sistema — no
se usa `IonToast`, `useIonToast` ni `toastController`.

- **API única:** `utils/avisos.js`. `avisoOk` / `avisoError` / `avisoInfo`
  para lo normal, `presentarAviso(opciones)` con las mismas opciones que un
  toast de Ionic (`message`, `header`, `color`, `duration`, `buttons`) cuando
  hace falta algo propio. Para esperas largas, `crearAvisoDeEspera`
  (`utils/avisosTrabajo.js`): solo aparece si la espera pasa del umbral y
  muere con quien la creó — nunca un "cargando" que se queda girando.
- **Contexto → estado:** `success` → éxito, `danger` → error, `warning` →
  atención; lo demás, información. Mensaje corto → cabe en la píldora; largo
  → título por estado y el texto se despliega debajo.
- **Botones:** el primero que no sea "Cerrar" es la acción (un botón). El
  "Cerrar" (`AVISO_DESCARTABLE`) es una **tachita** en la píldora, junto al
  título, con área táctil de 44 px y Enter/Espacio (deslizar también quita,
  pero no se descubre mirando). Nunca un botón ancho de "Cerrar".
- **Caducan siempre:** Sileo pausa los temporizadores con el puntero encima
  usando una marca global que se atasca si un aviso desaparece bajo el cursor;
  `presentarAviso` lo vigila por su cuenta y quita cada aviso al cumplir su
  tiempo en cuanto el puntero no está encima.
- **Uno a la vez, en cola:** Sileo solo despliega uno por posición y el
  desplegado taparía a los demás.
- **Por encima de todo:** el contenedor va en un portal a `body`, fuera de
  `ion-app`, así que se ve sobre los modales (que viven dentro de `ion-app`
  con z-index 20000+).
- **Dónde salen: SIEMPRE arriba al centro**, en toda la app, también sobre el
  mapa grande (`components/ui/AvisosTrabajo.jsx`). Antes salían abajo en el
  mapa y arriba en lo demás, decidido por contexto y recolocado al abrir o
  cerrar un modal; que el aviso cambiara de lado según la pantalla se leía
  como inconsistente. Pedido explícito: "todos en el top".
- **Sólidos e invertidos** (`theme/sileo-simdes.css`): la "superficie
  inversa" de Material — tinta oscura de la marca en claro y superficie clara
  en oscuro y deep. La superficie mate de las losetas, casi del tono de la
  página, no se despegaba del fondo. Sin bloque por tema: Ionic intercambia
  `--ion-color-dark`/`--ion-color-light` en las paletas oscuras, así que
  "fondo = dark, tinta = light" ya es la inversa en todas; los tonos de estado
  se mezclan con la tinta para quedar legibles sobre cualquiera de las dos.
- **Las esquinas, las de la app**: Sileo dibuja la píldora con 16 px de radio
  sobre 40 de alto, casi una cápsula. En la piel **Material (Android y
  escritorio) va a 8** — `--radius-sm`, el mismo radio que las tarjetas y los
  controles del mapa que tiene al lado; con el doble de radio que todo lo
  demás se leía "pegado de otra aplicación". **iOS se queda en 16**: ahí los
  avisos del sistema son cápsulas (§14). Se pasa con `options={{ roundness }}`
  al `Toaster` (el radio de la píldora lo dibuja un SVG, no se puede tocar por
  CSS); la tachita y el botón siguen la misma regla, esos sí por CSS.
- **Sin el filtro *gooey* de fábrica** (`theme/sileo-simdes.css`): Sileo
  cuelga del `<svg>` de la píldora un `feGaussianBlur` + `feColorMatrix` +
  `feComposite` para fundir píldora y cuerpo como dos gotas. Aquí va
  `filter: none` — la app no usa liquid glass (§1.8) y esa cadena se
  rasteriza en cada cuadro (reportado: "su blur es muy pesado, siento el mapa
  lento"). Colores solo por tokens, movimiento solo escala y opacidad.
- **No tocar `--sileo-width`/`--sileo-height`:** Sileo dibuja la píldora en un
  SVG de 350 × 40 fijos en su JS; con otra medida el icono y el texto quedan
  fuera de la píldora.
- **"Ver en avisos":** el aviso de un documento terminado lleva el botón que
  cierra los modales abiertos y abre el panel de avisos. Se pide con
  `accionVerAvisos()` (`utils/avisos.js`); el CÓMO lo registra
  `components/MainTabs.jsx` con `alPedirAvisos`, mismo reparto que
  `alPedirCuenta` — este módulo no conoce el router.
- **Estado de carga del mapa ≠ aviso, y ≠ Sileo**: lo que el mapa está
  trayendo ahora mismo es una **leyenda**, no un toast —
  `components/EstadoCargaMapa.jsx`, un div hermano del mapa (como
  `LeyendaVegetacion`), alimentado por `utils/cargaMapa.js`. Empezó siendo un
  toast y los tres defectos que se reportaron salían de eso: los avisos van
  en un portal a `body`, así que se colocaban contra la VENTANA (encima del
  raíl de escritorio, y también sobre el modal de detalle, donde no pinta
  nada), y la píldora arrastraba el filtro SVG encima del mapa. **Regla: lo
  que pertenece al mapa se monta DENTRO del mapa.**
  Va abajo a la izquierda, a la derecha de la columna de créditos; sin botón,
  sin tachita, sin caducidad y sin filtros: se va solo cuando deja de ser
  cierto. Tres reglas para que no estorbe: no aparece si el trabajo dura
  menos de 600 ms, varios trabajos a la vez son **una** línea con el resto
  contado (`+2`), y se marca con `marcarCarga(clave, texto)` → `fin()`.

---

## 10. Mapas (MapLibre dentro del sistema)

`MapView.jsx` es el único envoltorio de MapLibre; nadie instancia el mapa por su
cuenta.

- **Los controles flotantes sobre el mapa son componentes Ionic** (`IonFab`,
  `IonChip`, `IonCard`), posicionados con CSS propio y respetando safe areas.
  El CSS propio se limita a posicionar; el aspecto sale de los tokens.
- **El estilo del mapa acompaña al tema:** las capas base (`mapBaseLayers.js`)
  tienen variante clara y oscura, y cambian cuando `ThemeContext` cambia.
- **Nada de `backdrop-filter: blur()` sobre el mapa.** Es el peor caso posible
  de §1.8: el fondo se redibuja en cada cuadro mientras se hace paneo, zoom o se
  gira la cámara, así que el desenfoque se recalcula entero 60 veces por segundo
  y por cada elemento que lo lleve. Los controles, rótulos, paneles y leyendas
  flotantes se hacen **translúcidos con alfa** y un filo interior. Se ven igual y
  no cuestan nada.
- **Marcador de punto: `--map-marker` (terracota mate).** La imagen satelital es
  mayormente **verde** (vegetación), así que un marcador verde (secondary) se
  camufla. Se usa un terracota mate, cálido y de alto contraste contra el verde,
  **theme-independiente** (como el resto del mapa) y **distinto del `danger`**,
  que semánticamente significa "error", no "aquí está tu parcela".
- **Trazos/relleno de zonas** sí usan la paleta según su significado
  (pozo/agua en `--ion-color-primary`, aviso en `--ion-color-danger`). Nada de
  `#ff0000`.
- **MapLibre no resuelve `var()`** — ni en el `paint` de una capa ni en las
  opciones de `Marker`. Se leen los tokens ya calculados con
  `getComputedStyle(...).getPropertyValue('--token')` (helper `token()` en
  `MapView`), nunca hex sueltos en el componente. El único hex admitido es el
  **fallback** del propio `token(nombre, fallback)`, por si el token no resuelve.
- **El relieve (hillshade) va sobre imagen satelital/topográfica**, que no
  cambia con el tema: su sombra/luz salen de `--map-shade` / `--map-highlight`
  (bloque invariante de `variables.css`, iguales en claro y oscuro), no de los
  colores de marca.
- **El mapa acompaña el cambio de tema en vivo**: un `MutationObserver` sobre la
  clase de `<html>` reaplica hillshade, marcador y botones de capa cuando el
  usuario alterna claro/oscuro (MapLibre ya construyó el estilo con los valores
  viejos).
- **Lindero de parcela: `--map-dibujo` CLARO con filo `--map-dibujo-filo`
  OSCURO** (`--ion-color-light`/`--ion-color-dark` de la paleta). Es la línea
  catastral: el núcleo claro se lee sobre dosel y foto oscura, el filo sobre
  suelo claro y la Ciudad 3D. Descartados por historial: ámbar (= maíz), azul
  (= tubería), magenta (= el rojo de "prohibido"), verde y amarillo (pedido).
  El ROJO queda reservado a lo que no se puede: trazo que se cruza, que pisa
  otra parcela o la ciudad.
- **Zona prohibida (`dibujo-conflicto`):** el validador del backend
  (`gis/suelo_urbano.py`) devuelve TODOS los motivos como piezas con altura.
  A ras de suelo (calzada, zona histórica, mancha urbana), malla rayada roja
  que parpadea a saltos (~0.55 s, no una animación continua; quieta con
  "reducir movimiento"); edificios e infraestructura, levantados en rojo a su
  altura, porque en la Ciudad 3D su propio volumen tapaba el rojo del suelo.
  Un trazo en zona prohibida SE PUEDE mover, rotar y ajustar (así se saca de
  ahí); lo que no se puede es dimensionar, y el backend lo rechaza igual.
- Mini-mapa en card: `interactive={false}`, altura fija, sin controles.
- La atribución de MapLibre **no se oculta** (requisito de licencia); se estiliza
  con `--text-subtle`.

### 10.1 Modo "marcar parcela" (medición en mecates)

El trazado de parcelas es un **MODO**, no una acción suelta, porque se apropia
del toque del mapa —que en reposo sirve para leer coordenadas—. Reglas que
salieron de construirlo:

- **La unidad que se enseña primero es el MECATE** (cuadro de 20 × 20 m =
  400 m²), no la hectárea ni el metro cuadrado. En la milpa la tierra se piensa
  y se habla en mecates. El área formal va debajo y en tono apagado: hace falta
  para el dimensionamiento, no para que el usuario decida.
- **Dos lecturas no comparten la franja inferior.** Los chips de coordenadas y
  el panel de trazado se excluyen mutuamente; en modo dibujo manda el panel.
- **El panel de trazado va abajo y centrado**, no en una esquina: es el control
  activo mientras se traza y en móvil esa es la zona del pulgar. Las esquinas se
  reservan para lo que solo informa.
- **Las validaciones del punto son las MISMAS que las del lector de
  coordenadas** (dentro de Yucatán, no sobre agua) y se aplican ANTES de aceptar
  la esquina. Sin eso se podían trazar parcelas en el mar.
- **El área se calcula proyectando a metros con los coeficientes WGS84**, nunca
  sobre lng/lat planos —a esta latitud eso infla la superficie un 6.4%— ni con
  el exceso esférico, que introduce un sesgo sistemático de +0.45%. Ver
  `utils/mecates.js`.
- **Un anillo que se cruza no se puede cerrar.** No encierra una superficie que
  signifique nada, así que se pinta en `danger`, se explica el problema y se
  bloquea el cierre, en vez de enseñar una cifra falsa.

---

## 11. Animaciones de entrada (contrato resumido)

> **Cambio decidido con el usuario (2026-09-24):** fuera el desenfoque de las
> entradas. Sobre algo QUIETO (un texto, una tarjeta, una sección, una
> etiqueta que se intercambia) el `blur → 0` se leía como pantalla borrosa, no
> como movimiento, y molestaba en cada entrada ("quita el desenfoque,
> prefiero otra animación de movimiento de React Bits"). Esta sección revoca
> el "cero translate" de las entradas y el token `--fx-blur` (retirado).

**El feel:** lo que llega SUBE un poco y aparece, como `AnimatedContent` y
`SplitText` de React Bits.
1. **Subida corta** (`--lq-subida`, 10 px) + opacidad + una escala casi
   imperceptible (0.99). Hojas y barras ancladas abajo suben un poco más;
   lo anclado arriba (popover) baja 6 px.
2. **Cero desenfoque en lo que está quieto.** Tampoco en los intercambios de
   etiqueta (botones de mecha, mantener, deslizar, la campana, el selector, el
   título de los avisos de Sileo): ahí la etiqueta RUEDA (la nueva sube desde
   abajo, la vieja se va hacia arriba).
3. **El desenfoque solo en lo que de verdad se desplaza**, donde da sensación
   de velocidad: el globo `WarmTooltip` cuando pasa de un botón a otro
   deslizándose de lado. Su aparición ya no lleva desenfoque.
4. **Texto palabra por palabra:** `bits/SplitText` (antes `BlurText`): cada
   palabra sube 0.45 em y aparece, escalonada.
5. **Curvas:** entrada ease-out (0.5 s, `cubic-bezier(0.22, 0.61, 0.36, 1)`);
   salida corta y directa (0.3 s).
6. **Opacidad acompaña**, no protagoniza. `rotate` del spinner, permitido.
7. Con "Reducir movimiento" o gama baja, nada se mueve.

> **Solo Material.** El liquid glass es identidad de la piel Material. En
> iOS lo apaga entero `theme/ios-overlays.css` (§14.5): el contenido usa la
> transición nativa de iOS. Estas clases, por tanto, solo animan en `html.md`.

**Clases globales** (`src/theme/liquid-glass.css`, importada en `main.jsx`):

| Clase | Uso |
|---|---|
| `lq-enter` | entrada de un bloque/card (blur→0 + fade + escala sutil) |
| `lq-stagger` | contenedor cuyos hijos entran escalonados (listas de cards) |
| `lq-pop` | overlays anclados (popover, menú de preferencias) |
| `lq-fade` | cross-fade entre estados |
| `lq-sheet` | bottom-sheet anclado abajo |

**Orden:** animación primero, datos después → disparar el `fetch` en el
`didPresent`/`onIonModalDidPresent` o tras la entrada, no durante.

**Transiciones de página** las maneja Ionic (`IonRouterOutlet`); no se anima la
navegación a mano. **`animated` del `IonRouterOutlet` y `setupIonicReact` se
apagan** cuando el usuario activa "reducir movimiento" (ya cableado en
`main.jsx` + `MainTabs`).

**Receta de panel anclado abajo** (`transform-origin: bottom center`, sin
`translate`, escala uniforme):
```css
@keyframes lq-sheet-in {
  0%   { opacity: 0; transform: scale(0.96);  filter: blur(var(--fx-blur, 10px)); }
  60%  { opacity: 1; transform: scale(1.005); filter: blur(0); } /* respira */
  100% {             transform: scale(1);     filter: blur(0); } /* asienta */
}
```
El borde inferior queda clavado por el `transform-origin`; el panel **se enfoca
en su sitio**, no se desliza desde fuera de la pantalla.

**Reduced motion:** todo lo elástico va envuelto en
`@media (prefers-reduced-motion: reduce)` dejando solo un fade corto; además
`AccessibilityContext` aplica `.ax-reduce-motion` (ver `theme/accessibility.css`).

---

## 12. Accesibilidad

Las preferencias del usuario viven en `AccessibilityContext` y se aplican con
clases en `<html>`. **Toda pantalla nueva debe seguir funcionando con las cuatro
activadas a la vez.**

| Preferencia | Cómo se aplica | Qué debe respetar tu componente |
|---|---|---|
| Escala de texto | `font-size` de la raíz | **medidas en `rem`**, nunca `px` fijos para texto; contenedores que crezcan (sin `height` fija en cajas de texto) |
| Alto contraste | `.ion-palette-high-contrast` (+ `-dark`) | usar tokens; `--fx-blur: 0` obligatorio |
| Negrita | `.ax-bold` | no fijar `font-weight` inline que lo pise |
| Reducir movimiento | `.ax-reduce-motion` + `animated: false` de Ionic | fallback a fade corto o nada |

Además:

- **Semántica y lectores de pantalla:** `aria-label` en todo botón-icono,
  `aria-hidden="true"` en iconos decorativos, `role`/`aria-live` en toasts y
  estados de carga. Ionic ya trae la semántica correcta en sus componentes —
  otra razón para no reinventarlos con `<div>`.
- **Contraste:** los pares base/contrast de §2.2 están elegidos para cumplir
  WCAG AA en texto normal. Si se agrega un color de dominio (§2.5), **hay que
  verificar el par** antes de usarlo.
- **Foco visible** en escritorio: no eliminar el outline; si se personaliza, usar
  `--border-strong` con `outline-offset`.
- **Objetivos táctiles** cómodos (≥ 44 px) y acciones a ancho completo en móvil
  estrecho.
- **Textos en español, humanos**, sin códigos crudos ni jerga del backend
  (`ProyectoDimensionamiento` → "propuesta").

---

## 13. Checklist antes de dar por buena una pantalla

- [ ] ¿Todo lo que Ionic ya resuelve está hecho con `ion-*` (no `<div>` custom)?
- [ ] ¿Cero `·` / `—` / `|` / ` + ` decorativos? (descripciones vía `chainTokens`/`chainText`)
- [ ] ¿Folios/IDs con `.id-tag` y coordenadas en `--font-mono`?
- [ ] ¿Colores/radios/sombras SOLO por tokens de `variables.css`? (cero hex y cero `style` inline con color)
- [ ] ¿Se personalizó Ionic por **sus variables** (`--background`, `--color`) o `::part()`, sin hackear el shadow DOM?
- [ ] ¿El color vive en chips/tags, no en franjas ni bordes de acento?
- [ ] ¿Estados (viable/revisar/error) como chips tintados, no texto gris?
- [ ] ¿Se ve bien en **claro, oscuro y alto contraste**, probado con el toggle?
- [ ] ¿Botones de carga con `LqBtn`/`RefreshButton` (icono→spinner, label oculta)?
- [ ] ¿**Cero `translate`** fuera de navegación y gestos (§1.4)? El movimiento es solo `scale` + `blur` + opacidad; el hover de cards solo por sombra
- [ ] ¿Los componentes de `bits/` respetan reducir movimiento y gama baja (§16)?
- [ ] ¿Layout con `IonGrid` + visibilidad con `ion-hide-*` (no `@media display:none`)?
- [ ] ¿Móvil: se apila limpio a 360 px, sheets con `IonModal` + breakpoints, safe areas respetadas, táctiles ≥ 44 px?
- [ ] ¿Escritorio: ancho máximo legible, no una tira estirada?
- [ ] ¿Entrada `lq-enter`/`lq-stagger`; datos después de la animación?
- [ ] ¿Respeta `prefers-reduced-motion`, `--fx-blur` y la escala de texto (todo en `rem`)?
- [ ] ¿La translucidez se logra con **alfa** y no con `backdrop-filter: blur()`? (§1.8 — y sobre el mapa, nunca)
- [ ] ¿Estados vacío/carga(skeleton)/offline cubiertos, con altura fija sin salto?
- [ ] ¿Textos en español, humanos y sin códigos crudos?
- [ ] ¿Se ve bien en **los dos modos** (iOS y Material)? Se alternan con `MODO_UI` en `main.jsx` (§14)
- [ ] ¿Se ve bien en **las dos paletas** (SIMDES Default y SIMDES Deep)? Se alternan en Preferencias › Tema (§15). Nada que dependa de un color hardcodeado se rompe al cambiar
- [ ] ¿El CSS específico de un modo está acotado con `html.ios` / `html.md`, y el de Material en `theme/material.css`?
- [ ] ¿Contenido acorde al alcance: **dimensionamiento, propuestas y climatología** — nunca telemetría en vivo?

---

## 14. Dos diseños nativos: iOS y Material 3

SIMDES no estira un solo diseño a las dos plataformas: mantiene **dos pieles
completas**. Un usuario de Android debe sentir una app de Android.

### 14.1 Cómo se elige el modo

```js
// main.jsx — el único sitio donde se decide.
const MODO_UI = 'md';          // 'ios' | 'md'
setupIonicReact({ mode: MODO_UI, … });
```

Ionic escribe entonces `<html class="md" mode="md">` (o `"ios"`), y esa clase es
el gancho de todo el CSS específico de modo.

> **Ionic lee `mode` UNA SOLA VEZ**, en `setupIonicReact`. Después los
> componentes ya montados no cambian de piel. Por eso el modo es una constante
> de arranque y **cambiarlo exige recargar**: no existe forma soportada de
> alternarlo en caliente, así que no lo intentes con un `useState` ni lo
> expongas como un ajuste de Preferencias que prometa aplicarse al vuelo.

### 14.2 Dónde va cada cosa

| Archivo | Alcance | Qué contiene |
|---|---|---|
| `theme/variables.css` | ambos modos | **tokens**: color, sombra, tipografía. No depende del modo |
| `theme/info-patterns.css` | ambos, salvo lo marcado | patrones propios (`.chain`, `.panel`, `.empty`…) |
| `theme/material.css` | **solo `html.md`** | la piel Material 3 completa |
| `theme/ios-overlays.css` | **solo `html.ios`** | menús nativos de iOS (§14.5) |
| `index.css` | global | ajustes globales; los específicos de un modo van acotados |

**Regla dura:** si una regla solo vale para un modo, **se acota**. Las dos que
existen hoy, y por qué:

```css
/* SOLO iOS: el margin-top de 29px del ion-label es del CSS iOS de Ionic
   (info-patterns.css). En Material el list-header tiene otra caja. */
html.ios ion-list-header { … }

/* SOLO Material: los IonSegmentButton de MD traen min-width: 90px y mayúsculas
   (index.css §5.3 a.2). En iOS no hace falta. */
html.md ion-toolbar.toolbar-segment ion-segment-button { … }
```

Ojo con encadenar clases: **`md`/`ios` y `ion-palette-*` van en el `<html>`,
pero `ax-bold`/`ax-reduce-motion` van en el `<body>`**. `html.md.ax-reduce-motion`
no matchea nunca; hay que escribir `html.md body.ax-reduce-motion`.

### 14.3 Qué cambia en Material (y qué no)

**No cambia:** los colores. La paleta CICY, los tints y las reglas de contraste
de §2 son idénticas en ambos modos. Tampoco cambia el contenido, ni los
patrones de §3 (nada de separadores decorativos en ninguna plataforma), ni las
reglas de accesibilidad de §12.

**Sí cambia la forma**, que es donde iOS y Material de verdad se distinguen:

| Elemento | iOS | Material 3 |
|---|---|---|
| Escala de forma | `sm 8 / md 12 / lg 16` | `sm 12 / md 16 / lg 20` |
| Separación de superficies | borde hairline de 1px | **elevación** (sombra), sin borde |
| Listas | `inset`, tarjeta redondeada a 16px | **ancho completo** con borde arriba/abajo |
| Cabecera de sección | título grande y grueso | **overline** pequeño en `--ion-color-primary` |
| Barra de navegación | cápsula flotante de vidrio + pastilla deslizante (§14.6) | icono + label, sin pastilla |
| Botones | radio medio | **píldora completa**, sin mayúsculas |
| FAB | círculo | **cuadrado de esquinas redondeadas** |
| Barra superior | borde inferior | elevación, sin borde |
| Menús/overlays (action sheet, alerta, select) | **nativos del sistema** (§14.5) | personalizados con el tema |

> **Trampa del `ion-tab-bar`.** Su `:host` trae `height: 56px` **y
> `contain: strict`**. `strict` incluye *size containment*: el elemento se
> dimensiona como si no tuviera contenido, así que poner `height: auto` para que
> la barra crezca **la colapsa a 0 y desaparece por completo**. Para que la
> altura automática funcione hay que bajar el contain a
> `contain: layout style paint` (se conserva el rendimiento, se pierde solo el
> `size`). Merece la pena frente a fijar otra altura en px, porque así la barra
> acompaña la escala de texto de Accesibilidad.

> **Trampa del `ion-tab-button`.** Su `:host` añade `--padding-start/end: 12px`
> **por su cuenta**. Si además le pones padding a la píldora del icono, los dos
> se suman: 5 pestañas pedían ~430px y la barra se desbordaba en cualquier
> teléfono. Hay que poner el padding del botón a `0` (el aire lo da la píldora),
> añadir `min-width: 0` para que flex pueda encogerlo por debajo del contenido,
> y hacer el padding de la píldora fluido —
> `clamp(0.5rem, 4vw, 1.25rem)` — para que 5 pestañas quepan desde 320px.

Como los radios son **tokens**, Material los redefine una vez en `html.md` y
todo el sistema (cards, chips, paneles, sheets, mini-mapas) sigue la escala
nueva sin tocar un solo componente. Ese es el motivo de que §2 insista en no
hardcodear: **una piel entera se cambia en un bloque de siete líneas**.

### 14.5 En iOS los menús nativos NO se personalizan

iOS trata sus overlays del sistema (action sheet, alerta, `IonSelect`, picker)
como componentes **del sistema**, poco personalizables por convención: incluso
apps con marca fuerte los muestran con colores y animación de iOS. Android
(Material) sí admite personalizarlos.

Por eso, **solo en `html.ios`** (`theme/ios-overlays.css`):

- **Color nativo.** `ion-action-sheet`, `ion-alert`, `ion-picker`, `ion-popover`
  y `ion-select-popover` resetean sus tokens a los del sistema iOS: superficie
  clara `#ffffff` / oscura `#1c1c1e`, **acción en azul iOS** (`#007aff` /
  `#0a84ff`), **destructivo en rojo iOS** (`#ff3b30` / `#ff453a`). No usan la
  paleta del tema (ni el navy de Deep). La variante oscura cubre tanto el modo
  oscuro de Default como Deep (que fuerza `.ion-palette-dark`). Alto contraste
  gana por encima (vuelve a la paleta de accesibilidad).
- **Barra de navegación nativa.** El invariante pone
  `--ion-toolbar-background: surface-solid` (y Deep lo pone navy); en iOS eso no
  es nativo. En `html.ios` la `ion-header ion-toolbar` restaura los **defaults de
  iOS de Ionic** (`--ion-color-step-50` / `-150`): superficie del sistema
  (gris claro / oscuro), theme-aware pero nativa — **también borra el navy de
  Deep en iOS**. El toolbar de **segmentos** (contenido) no se toca.
- **Sin liquid glass, en toda la app.** El liquid glass (enfoque blur + escala)
  es identidad de **Material**. En **iOS se apaga por completo** — no solo en los
  overlays: también en las páginas. Todas las clases `lq-*` quedan neutralizadas
  bajo `html.ios`, y el contenido aparece con la transición **nativa** de iOS
  (push de página, present de overlay). El `.lq-glass` (cristal esmerilado)
  también pasa a superficie sólida. En Material (`html.md`) el liquid glass se
  mantiene.

**Qué NO se toca:** los avisos (Sileo, §9.1) conservan su color semántico (un
aviso de éxito es verde a propósito). Y todo esto es de **iOS**: en Material (`html.md`) los
overlays siguen personalizados con el tema y con liquid glass.

> **`AvisoModal` cambia de componente según la piel.** Es el rechazo de una
> acción del usuario (punto fuera de Yucatán / sobre agua), y la convención de
> cada plataforma para "no puedes hacer eso" es distinta, así que **no es el
> mismo componente con otro CSS: son dos componentes**.
>
> - **iOS → `IonAlert`.** Alerta centrada del sistema, con los colores nativos
>   que ya les da este archivo. Es la forma que espera un usuario de iPhone.
> - **Material → hoja propia** con el patrón `.empty` (§9) agrandado: icono
>   grande + título + subtítulo + CTA de ancho completo.
>
> **El icono se pierde en iOS**, y eso es una concesión consciente: existe por
> alfabetización baja (debe entenderse sin leer), pero un aviso con icono
> grande no es vocabulario de iOS. La consecuencia práctica: **el texto tiene
> que sostenerse solo** — frase corta, concreta y sin jerga.
>
> Para elegir la rama se mira la **piel**, con `esModoIOS()` de
> `utils/platform.js`, **no** `isIOS()`: ese pregunta por el aparato y en un
> navegador de escritorio es `false` aunque `MODO_UI` sea `'ios'`.

### 14.6 Transición direccional entre pestañas (excepción a §1.4)

La barra de pestañas lleva una pastilla arrastrable (`components/TabPill.jsx`),
**solo en la piel iOS**: la cápsula de vidrio es identidad de esa plataforma y en
Material desentona, así que allí la pestaña activa se marca como marca Ionic por
defecto. No se oculta con CSS — el componente ni se monta (`esModoIOS() &&` en
`MainTabs.jsx`), y así fuera de iOS no corren ni el portal, ni el bucle de físicas
por rAF, ni el gesto, ni el observador de layout.

Al arrastrarla, la página entrante **entra por el lado hacia el que se arrastró**:
a la derecha, desde la derecha; a la izquierda, desde la izquierda. Eso exige
`transform: translateX`, que §1.4 prohíbe en el resto de la app. Es la **única**
excepción y vive acotada en `utils/transicionTabs.js`.

Por qué se aceptó: una transición de PÁGINA tiene que decir de dónde viene el
contenido, y eso no se comunica con escala ni con opacidad. La prohibición sigue
íntegra para todo lo demás — hover, focus, elevación de cards, entradas liquid
glass. Para mover cualquier otra cosa, la respuesta sigue siendo no.

**Tres trampas de Ionic que costó encontrar. No las deshagas:**

1. **`IonTabs` no anima entre pestañas por defecto.** Verificado en navegador:
   ni un `transitionstart` ni un solo `transform` durante el cambio — es el
   comportamiento nativo de iOS. Por eso hace falta una animación PROPIA;
   pasarle `'forward'`/`'back'` al router no bastaba.
2. **La dirección `'root'` fuerza `duration: 0`.** El `StackManager` de Ionic
   anula la duración cuando la dirección es `'root'` o `'none'`, así que el
   `animationBuilder` se llamaba pero no se veía nada. Hay que pasar
   `'forward'`/`'back'` como **dirección**.
3. **La acción tiene que ser `'replace'`, nunca `'push'`.** Con `'push'` se crean
   entradas de historial dentro del outlet de pestañas, que Ionic no gestiona
   como pila: se duplican páginas, dejan de marcarse `ion-page-hidden` y quedan
   cabeceras huérfanas con la barra de carga encendida para siempre (medido:
   4 `.ion-page` visibles a la vez y 2 barras colgadas). Cambiar de pestaña es
   **conmutar**, no apilar.

Con "Reducir movimiento" (Accesibilidad) o `prefers-reduced-motion` del sistema,
la transición cae a un cruce de opacidad sin desplazamiento
(`cruzarEntrePestanas`).

### 14.4 Al añadir una pantalla

1. Escríbela una vez, con tokens y componentes de Ionic. En la mayoría de los
   casos **funciona en los dos modos sin tocar nada** — Ionic ya adapta alturas,
   tipografía, ripples y formas de sus componentes.
2. Ábrela en los dos modos (cambiando `MODO_UI` en `main.jsx`) antes de
   darla por buena.
3. Si algo se rompe en uno solo, **arréglalo acotado**, nunca con una regla
   global que "compense" para los dos. La compensación global es lo que produce
   diseños que no se sienten nativos en ninguna plataforma.


---

## 15. Temas (paletas intercambiables)

Un **tema** (o "paleta") es un juego COMPLETO de tokens de color — distinto del
modo **claro/oscuro** (§2.1) y del modo **iOS/Material** (§14). Son tres ejes
independientes que se combinan:

```
tema (paleta)   ×   modo (claro/oscuro)   ×   skin (iOS/Material)
   default              claro/oscuro            ios/md
   deep (dark-native)   —fijo oscuro—           ios/md
```

Hay dos temas:

| Tema | `data-theme` | Naturaleza | Identidad |
|---|---|---|---|
| **SIMDES Default** | `default` | CICY, mate; claro + oscuro | verde-gris desaturado (§2.2) |
| **SIMDES Deep** | `deep` | Yucatán Milpa, **dark-native** | navy + azul acción, superficie casi negra |

### 15.1 Cómo funciona

`ThemeContext` guarda la paleta (`theme-paleta` en localStorage) y pone
`data-theme="<paleta>"` en `<html>`. Los tokens de cada paleta viven en
`variables.css`, seleccionados por ese atributo:

- **Default** — los bloques CICY de siempre, ahora con
  `:not([data-theme="deep"])` para que **no compitan** cuando Deep está activo
  (no matchean, no es cuestión de especificidad).
- **Deep** — un único bloque `html[data-theme="deep"]:not(.ion-palette-high-contrast)`,
  dark-native.

> **Deep es dark-native:** al seleccionarlo, `ThemeContext` fuerza
> `dark = true` (y añade `.ion-palette-dark`, para que las reglas de COMPONENTE
> de Ionic vayan en oscuro; los COLORES los pone Deep). El selector
> claro/oscuro de Preferencias se deshabilita mientras Deep está activo
> (`paletaFijaModo`).

**El alto contraste gana siempre:** los dos temas llevan
`:not(.ion-palette-high-contrast)`, así que la paleta de accesibilidad de Ionic
se impone sobre cualquiera de ellos.

### 15.2 Reglas al añadir/editar un tema

1. **Solo tokens.** Un tema se define **entero** en `variables.css` (marca,
   dominio, fondo/texto, steps, superficies, texto, bordes, tints, sombras,
   cromo). Como todo lo demás lee tokens, **cambiar de tema no toca ni un
   componente**. Si algo se ve mal al cambiar de tema, es que hay un color
   hardcodeado — se corrige llevándolo a token.
2. **Auditar a AA** (§2.4.1) con el fondo del propio tema. Deep se auditó igual
   que CICY; todos los pares base/contrast pasan 4.5:1.
3. **Acento claro + texto oscuro en dark-native.** Igual que en CICY oscuro
   (§2.4.1 B): en Deep, `primary`/`secondary`/`tertiary` son claros y llevan
   texto oscuro en los rellenos, para que además lean como icono sobre el fondo
   casi negro. El "Action Blue #005F87" del brief es el ancla oscura (≈`-shade`);
   la base se aclaró a `#1685BA` para que cumpla AA y se vea sobre negro.
4. **Elevación por luminancia.** Las cards (`--surface-solid`) deben quedar
   **más claras** que el fondo (`--ion-background-color`) para leerse elevadas,
   en cualquier tema (ratio ≳ 1.15). En Deep: fondo `#0A1112`, card `#18211F`.
5. **Cromo con color propio ≠ tokens de contenido.** Deep pinta la **barra
   superior** en navy (`--ion-toolbar-background: #004D6E`, blanco 9.18:1). La
   **tab bar inferior se queda en la superficie oscura**: sus colores de estado
   están afinados para superficie, no para navy — pintarla navy exigiría un
   juego de tokens "sobre navy" aparte, que se dejó fuera de alcance. Ojo: como
   `--ion-toolbar-background` afecta a **todos** los toolbars, el toolbar de
   segmentos (§5.3) fija su `--background` a `--surface-solid` para no volverse
   navy.

---

## 16. Componentes de React Bits (`src/components/bits/`)

Adaptados de [React Bits](https://reactbits.dev) (variante JS + CSS), decididos
con el usuario. **De Ionic queda el armazón** —router, páginas y su scroll,
`IonHeader`/`IonToolbar`/`IonContent`/`IonFooter`, `IonModal`, alertas y hojas
de acción (con la piel del kit, ver `theme/overlays-bits.css`), `IonIcon`— y
**todo lo demás es del kit**: listas, filas, botones, campos, selectores,
cargas y esqueletos. Nada de *liquid glass*, nada de fondos animados.

**Reglas comunes (valen para cualquier componente nuevo de aquí):**

1. **Tokens, cero hex.** Lo que se pinta en `<canvas>` lee su token en
   ejecución con `colorDeToken` (`utils/movimiento.js`), así sigue al tema.
2. **Reducir movimiento y gama baja apagan la animación.** En JS,
   `animacionesActivas()`; en CSS, `.ax-reduce-motion`,
   `@media (prefers-reduced-motion: reduce)` y `.bits-gama-baja` (la pone
   `main.jsx` en `<html>`). El componente sigue funcionando, quieto.
3. **API de Ionic donde sustituye a uno de Ionic** (`checked`,
   `onIonChange(e)`/`onIonInput(e)` con `e.detail`, `slot`, `aria-label`),
   para que el cambio en cada pantalla sea de una línea.
4. **Efectos como capa DENTRO del elemento**, no envolviéndolo: no cambian
   márgenes ni vuelven a montar lo de dentro.
5. **`translate` solo en navegación y gestos** (§1.4).
6. **Mate.** Nada de brillos que sigan al cursor (el filo especular de
   SpecularButton se quitó a pedido), nada de vidrio ni de reflejos
   blancuzcos en los iconos, nada de desenfoque en las entradas (la cifra que
   cuenta se tiene que ver).
7. **Alto contraste**: sin degradados ni texto a medio tono.
8. **Gestos**: lo que se arrastra dentro del menú, el Dock o un carrusel corta
   `touchstart`/`touchmove` nativos (si no, el gesto del menú de Ionic se los
   lleva). En táctil, elegir es un TOQUE: pasar el dedo por encima no elige.

### 16.1 Qué va dónde

| Necesidad | Componente | Notas |
|---|---|---|
| Navegación principal | `Dock` | Parámetros del original (distancia 200, base 50, aumento 70, resorte `{0.1, 150, 12}`). Teléfono: flota abajo, SOLO los destinos (sin «+»: trazar es "Marcar parcela" en el mapa); lupa con ratón o **manteniendo y arrastrando** el dedo; la etiqueta es HIJA del icono. Escritorio: barra lateral con el «+» (más chico que los destinos) y, al pie, Avisos, Preferencias, Mi perfil. Tumbado (poco alto): sin «+» y los iconos se encogen hasta caber |
| Secciones de una pantalla | `RubberSegment` (`pestanas ancho`) | Indicador elástico que se arrastra; se desliza de lado si no caben; insignia con `EtiquetaSeccion` (`Counter`). **Solo para secciones**, no para elegir opciones |
| Elegir una entre pocas, corta y visible | `JellyRadio` (pastillas) | Zonas, tema, filtro por proyecto, modo del toque, tipo de cuenta. Se deslizan de lado si no caben |
| Elegir una opción con nombre (y descripción) | `GrupoRadio` + `OpcionRadio` | Casillas en filas: escenario, método de riego, suelo, goteros, lluvia. **No un control segmentado** |
| Interruptor / casilla | `SquishSwitch` / `SpringCheck` | |
| Desplegable | `GlideSelect` (+ `Opcion`) | Con ratón: bajar-recorrer-soltar. Con el dedo: toque. El menú mide su contenido y se ancla por el lado en que cabe |
| Cifra ajustable | `ScrubField` | Tamaño de texto, separación y ancho mojado, piezas de accesorios. Arrastrar el rótulo o escribir |
| Valor por pasos con recorrido | `WakeSlider` | Opacidad de la capa: regla de barras finas, pista y perilla |
| Listas | `Lista` + `Fila` (+ `CabeceraLista`) | Losetas de AnimatedList; con `acciones`, `SwipeRow`. En pantalla angosta, una fila con casilla no lleva además icono |
| Paneles de datos y formularios | `Seccion`, `SeccionTitulo`, `Renglon`, `Rotulo`, `Nota`, `Campo` | Sustituyen a `IonList`/`IonItem`/`IonLabel`/`IonNote`/`IonInput`/`IonTextarea` con la misma forma (`slot="start"`/`"end"`). El renglón ENVUELVE: el texto nunca baja de 12rem y las acciones del final bajan a otra línea. `Campo` sin `label` es solo el control (para meterlo en el `<label>` de quien lo usa) y con `multilinea` crece con lo escrito |
| Filas que entran y salen de una lista | `FilaAnimada` / `FilasAnimadas` | Un `Renglon` con alto y opacidad animados |
| Plegable | `<details class="plegable">` | Nativo, con el renglón del kit. Si lo abre un interruptor, `.desplegable` controlado (no un acordeón que haya que bloquear) |
| Botones | `Boton` (`LqBtn` es una capa fina encima) | `principal`/`secundario`/`claro`/`peligro`, tintas `--tinta-peligro/-aviso/-exito`; `destacado` = AGUA (una ola que corre por el fondo y una gota que abre un anillo; quieta con reducir movimiento o gama baja), solo si se puede pulsar — sustituyó al StarBorder a pedido ("más acorde a la temática del proyecto"); `adorno` = algo vivo tras el texto, fuera del recorte |
| Deslizar acciones de una fila | `SwipeRow` | Nunca una acción que pida confirmación (la fila se va antes de que el diálogo conteste) |
| A la papelera | `FuseButton` | Se deshace mientras arde la mecha |
| Borrar para siempre | `HoldButton` | Mantener pulsado. Lo que tiene par (parcela ⇄ proyecto) sigue su diálogo (`utils/confirmarBorradoPar.js`) |
| Un gesto deliberado que manda algo al servidor | `SlideCommit` | Volver a generar un documento, actualizar un producto |
| Mandar a hacer algo que tarda | `SlingButton` | Generar el documento |
| Estado de algo | `StatusMark` | Proyecto, documento (con progreso), trazado de la parcela |
| Trabajo en curso con pasos | `ProgresoTrabajo` (`ThoughtLine` + `StatusMark`), `CallChip` | Documento generándose, búsquedas del bot |
| Cifras | `KpiCard` en `RejillaKpi` (`SpotlightCard` + `GlassIcon` mate + `CountUp`) | Hoja a ras del borde, rejilla intrínseca |
| Contador que cambia | `Counter` | Insignias, avisos, paginador |
| Uno de varios contenidos, de uno en uno | `Carousel` | Consejos de riego |
| Cargando | `LatticeLoader`; esqueletos de `LoadingSkeletons` (`Hueso`) | Los esqueletos usan las MISMAS piezas que lo que va a llegar |
| Etiqueta de un botón de solo icono | `WarmTooltip` | Panel de trazado, tarjeta de parcela |
| Lo seleccionado / nuevo | `BorderGlow` | Filo fijo, sin barrido |
| Saludo | `BlurText` | |
| Retroalimentación de un toque | `ClickSpark` (`data-chispa`) | Un lienzo global |
| Estado vacío | `ListaVacia` (con `Waves`) | |
| Avisos (toasts) | **Sileo** (`components/ui/AvisosTrabajo.jsx`, `theme/sileo-simdes.css`) | Pedido explícito: se quedan en Sileo. Sólidos e invertidos, siempre arriba, radio 14 (§9.1) |

### 16.2 Distribución

**Rejillas intrínsecas, no columnas por punto de corte.** Cada bloque dice su
ancho mínimo legible y caben los que caben:
`grid-template-columns: repeat(auto-fit | auto-fill, minmax(min(100%, Xrem), 1fr))`
— tarjetas de parcela 20rem, cifras 10.5rem, secciones de Mi Resumen 26rem —,
y `columns: 24rem` para las páginas de varias secciones. Así el teléfono, la
tableta, el escritorio y un monitor ancho salen solos, sin mantener
`@media` por pantalla. En el teléfono el cromo de arriba es compacto (barra
de 48 px, saludo en una línea) y el pie de un modal no pasa de dos filas.

### 16.3 El mapa

El HUD es UNA barra de lectura (`.hud-lectura`/`.hud-dato`, filetes entre
datos, acciones al final) y los controles son celdas con el mismo lenguaje
(radio 12, filo claro). La franja de arriba (`.map-hud-arriba`) lleva la
lectura y «Marcar parcela» en la MISMA fila; si la lectura no cabe entera, el
botón baja a la segunda fila (la del buscador), a la derecha. Las celdas
bajan a 32/30 px en pantallas bajas. Pedir "nueva parcela" estando ya en el
mapa se atiende al momento (`onPedidoDibujo`), no solo al entrar a la vista.

**Acceso y registro:** una SpotlightCard con `Campo` (icono dentro,
placeholder) y `Boton`; sin animaciones que pasen solas (lo que se mueve
responde a un gesto).

### 16.4 Alineación, filtros y esqueletos

- **Todo lo que va bajo la barra de secciones se alinea a 16 px** del borde
  y a 16 px de la barra (`.pagina-columnas`). Una fila de pastillas
  (`.filtro-pildoras` con `JellyRadio`) saca fuera el aire que el grupo se
  reserva para hincharse (margen negativo con `--jr-pad-x/y`): a ras queda
  el borde de la pastilla, no el del aire.
- **Lo que un filtro cambia entra por el lado del que viene**
  (`components/Filtrado.jsx` + `.filtrado` en `theme/segmentos.css`): las
  pastillas son una fila, como las pestañas, así que el contenido llega desde
  la derecha o la izquierda con la misma `seg-entra`. El envoltorio es
  `display: contents` para no romper las columnas del escritorio; la primera
  pintura no anima (la pestaña ya entra).
- **Esqueletos solo con `Hueso`** (`LoadingSkeletons`), nunca
  `ion-skeleton-text`; varias líneas van en `.esqueleto__textos`, y cada
  esqueleto tiene la SILUETA de lo que llega (el tablero de Operación reserva
  su misma rejilla).
- **Hoja de cifras vs. tarjetas:** `RejillaKpi` a ras del borde es para la
  CABECERA de una página (Mi Resumen, Administración, clima); en medio del
  contenido (Mi Perfil, cifras del último proyecto) va `tarjetas`, con su
  margen y su filo.

- **Renglón con pie** (`className="renglon--pie"`): en una sección de
  menos de 40rem (consulta de contenedor sobre `.seccion`) las acciones
  `slot="end"` pasan a un pie a lo ancho, alineadas al inicio, con la
  destructiva (mecha / mantener pulsado) a la derecha. Cabecera · contenido ·
  pie, como una tarjeta. Catálogo y Candidatos lo usan. Un `<>…</>` con
  varias acciones `slot="end"` se reparte hijo por hijo.
- **El cuerpo de un renglón** nunca baja del 45 % del ancho (`.renglon__cuerpo`)
  ni del 60 % el texto: la flecha y un botón siempre caben en la línea.
- **Listas paginadas en el servidor** (`utils/paginacion.js`): tras quitar
  filas se vuelve a pedir la página (las de abajo suben) o se retrocede si
  la actual se vació. Nunca se recorta el arreglo en memoria.
- **Selección masiva en tarjetas** (Mis Parcelas): la tarjeta entera es la
  casilla; sus acciones se apagan y dejan pasar el toque; la casilla sobre
  la foto es una celda del HUD, no un disco negro.
- **Invitados** (Administración → Usuarios): solo se eliminan. El backend
  rechaza editarlos y darlos de alta o baja (403); la fila no es pulsable.
- **Selects en táctil:** `GlideSelect` no discrimina el `click` por
  `pointerType` (iOS Safari lo reporta como `mouse` tras un toque); recuerda
  si el gesto ya se atendió al bajar.
- **Dock:** en el teléfono vertical lleva el «+» tras Mis Parcelas; tumbado
  (raíl corto) no lo lleva y va sin lupa ni "mantener pulsado". La chispa de
  un click sintético sale del centro del botón.
- **Arrastre del menú de Preferencias:** se apaga para el toque que nace
  sobre algo que ya se desliza de lado (pestañas, pastillas, carrusel,
  gráfica, lienzo, cualquier caja con desplazamiento horizontal real).

- **Créditos del mapa** (`CREDITOS` en `components/mapBaseLayers.js`): van
  solo las fuentes que la app SIRVE en producción (lo que solo se usó para
  validar —INIFAP, NOAA GSOD— queda fuera). Al integrar una fuente nueva,
  su crédito entra en el mismo cambio; las de licencia CC-BY (WorldCover,
  ERA5, Open-Meteo, ETH) llevan la atribución que pide su licencia. Un
  `Renglon` no es enlace: el crédito se abre con `window.open`.

- **Gestos en táctil (reglas duras):**
  - El panel de Preferencias se arrastra desde el **cuarto izquierdo** de la
    pantalla: a pantalla completa chocaba con todo lo que se desliza, y
    pegado al borde choca con el gesto nativo de "atrás" de iOS. Además, un
    filtro en `pointerdown` (CAPTURA — Ionic arma su gesto ahí, antes de
    `touchstart`) apaga el arrastre cuando el toque nace sobre algo con
    gesto propio o con desplazamiento lateral real, y dentro del panel.
  - **Desplazar gana a arrastrar** cuando ambos caben en el mismo sitio: en
    una tira de pestañas que no cabe, el dedo la mueve (no arrastra el
    indicador) y no se captura el puntero — capturarlo cancela el
    desplazamiento táctil en Safari. La pestaña activa se trae a la vista
    sola.
  - Un menú flotante (`GlideSelect`) **se cierra** cuando su disparador se va
    de la vista; con un desplazamiento corto solo se recoloca.
  - Las pastillas (`JellyRadio`) crecen **hacia la derecha** (origen a la
    izquierda y empuje en un solo sentido): así el borde de la fila queda
    siempre en la línea del contenido (16 px).
  - Un control que se arrastra lleva `touch-action: none` en su blanco, o el
    navegador se lleva el gesto para desplazar la página.
  - Los selectores (`GlideSelect`) se abren al bajar y se recorren **sin
    levantar el dedo** (o el botón del ratón), soltando sobre la opción; un
    toque corto deja el menú abierto para elegir con un segundo toque.
- **Tamaños táctiles y escala de texto:** lo que es blanco del dedo no se
  mide solo en `rem` — la escala de texto encoge la raíz y al 80 % los
  controles del mapa quedaban en 29 px. Van con suelo: `max(36px, 2.25rem)`.
- **El scroll no se mueve solo, en ningún contenedor** (`utils/anclaScroll.js`,
  instalado una vez desde `main.jsx`; sustituye al `useConservarScroll` por
  componente, que dejaba fuera lo que encogía fuera de su bloque). Un ancla
  por cada `ion-content` (páginas, hojas, panel): cuando el contenido encoge
  por debajo de donde estás mirando —cambiar de pestaña o de pastilla, una
  lista que se vacía al recargar, un panel que se cierra—, añade al final un
  ESPACIADOR que mide justo lo que falta y devuelve la posición, en el
  `ResizeObserver` (tras el layout, antes de pintar). Si el encogimiento vino
  de un layout forzado desde código, el aviso de `scroll` llega primero: se
  reconoce porque la posición y el TOPE bajan a la vez (tú al subir no
  cambias el tope) y se compensa ahí. El espaciador solo crece cuando el
  contenido encoge; al desplazarte solo encoge. Medido cuadro a cuadro: 0
  cuadros movidos en 4 cambios de pestaña y 3 de pastilla.
  **Nada de `scrollIntoView({block:'center'})` al pulsar algo**: la pantalla
  se centraba sola al abrir filas de Usuarios y Catálogo. Si algo que se abre
  puede quedar fuera de vista, `block: 'nearest'` (solo lo justo, y nada si
  ya se ve).

#### Gestos táctiles, a nivel global

- **La causa raíz de "gana el scroll": `body { touch-action: manipulation }`
  de Ionic.** En Chrome, con `manipulation` en cualquier nodo EN o POR ENCIMA
  del contenedor que desplaza (`body`, `html`, `ion-app`, el propio
  `ion-content`), todo toque que nace dentro de una página llega **no
  cancelable**: el navegador desplaza sin esperar y cualquier
  `preventDefault()` se ignora, tenga el control el oyente que tenga.
  Medido con toques reales (CDP): `touchstart.cancelable` = false y la página
  se desplaza 120–160 px pese al `preventDefault`. Con `body: auto` → true y
  0 px. `index.css` lo deja en `auto` y baja el `manipulation` a los hijos de
  `ion-content` (dentro del contenido no rompe nada y conserva el "sin zoom
  por doble toque"). **No vuelvas a poner `manipulation` en body, html,
  ion-app ni ion-content.**
- **Mantener y deslizar = el gesto del Dock** (`hooks/useMantenerYDeslizar.js`),
  en `RubberSegment`, `JellyRadio` y `GlideSelect`. Toque corto: el clic de
  siempre. Dedo QUIETO 220 ms: el control se enciende y sigue al dedo; al
  soltar se elige lo que quedó debajo (y se cancela el clic sintético). Si el
  dedo se mueve antes, es un desplazamiento y se cede entero al navegador
  (nativo, con su inercia); excepción: un control que no tiene nada que
  desplazar en ese eje arma al acto al arrastrar de lado (`armarDeLado`). Con
  el dedo pegado al filo de una caja que desplaza, la caja corre sola.
  Dos reglas para cualquier gesto nuevo:
  1. El `touchmove` **no pasivo** se engancha AL MONTAR, en el propio
     elemento. Añadido después de que el dedo bajó (en un efecto al abrirse
     algo) llega tarde: el navegador ya decidió que era un desplazamiento.
     Y nunca en `document`: haría que TODO desplazamiento esperase al hilo
     principal.
  2. Eventos `touch`, no de puntero: iOS cancela el puntero (`pointercancel`)
     en cuanto sospecha un desplazamiento.
- **Las tiras que no caben se desplazan en NATIVO.** Hubo un gestor global
  (`utils/arrastreLateral.js`) que movía `scrollLeft` a mano: se retiró. Su
  `touchmove` bloqueante en `document` frenaba todo el scroll de la app, y
  lo que intentaba arreglar era en realidad lo de `manipulation` de arriba.
- **`RubberSegment`**: el ratón conserva su arrastre del indicador; el dedo va
  por el gesto de arriba (el indicador se "levanta" con más tinte de marca y
  sigue al dedo; al soltar se asienta en la ranura más cercana).
- **`JellyRadio`**: la gelatina PREVISUALIZA la pastilla bajo el dedo y se
  elige al soltar: elegir en cada paso haría que un filtro cargara datos por
  cada pastilla que el dedo cruza.
- **`GlideSelect`**: ya no abre al BAJAR el dedo (un desplazamiento que
  empezaba encima del campo lo abría). Toque = abrir; mantener = abrir y
  recorrer sin levantar; con la lista larga, el filo la hace correr. Ojo: el
  que desplaza es `.glide-select__menu`, no `.glide-select__lista`.
- **El panel de Preferencias**: regla de BASE (la de Android e iOS) = el
  gesto cubre toda la pantalla, solo con tacto, y se apaga ENTERO mientras
  hay un mapa interactivo montado (`utils/mapaAbierto.js`). Encima, un VETO
  por toque sobre lo que ya usa el arrastre (pestañas, pastillas,
  deslizadores, filas deslizables, el Dock, lienzos, gráficas con lectura,
  hojas y diálogos, `[data-gesto-propio]` y cualquier ancestro que se
  desplace de lado). El veto **solo apaga**: nunca enciende lo que la base
  tiene apagado (así se rompió el mapa: al soltar lo rearmaba a ciegas). Se
  aplica síncrono sobre el `ion-menu` (`menuController.swipeGesture` es
  asíncrono) y en `pointerdown` + `touchstart` en captura. Nada de vetar
  contenedores enteros (`.mecates-grid` dejó toda Mis Parcelas sin gesto).

#### Textos, hojas y avatar

- **§3.1 en TODO lo que se ve**, también lo que llega del backend (mensajes de
  la API, criterios del catálogo, la memoria de cálculo y el PDF). Auditado
  con un analizador de sintaxis (Babel en el frontend, `ast` en Python) que
  saca solo textos visibles y cadenas, no comentarios: 23 textos del frontend
  y 12 del backend corregidos. El "sin dato" es texto real (`Sin dato`,
  `Sin riego`, `No aplica`), nunca `—`.
- **Hojas que suben desde abajo:** solo las esquinas de ARRIBA redondeadas
  (`--border-radius: 20px 20px 0 0`); abajo van pegadas al borde.
- **`.aviso` es la tarjeta de Notificaciones.** El contenido de la hoja de
  aviso es `.aviso-hoja`: con el mismo nombre se pintaba como una tarjeta
  redondeada flotando dentro de la hoja.
- **Avatar:** nunca una imagen externa de respaldo. Sin foto, o si la foto no
  carga, las iniciales de `bits/Avatar` (`ui/AvatarImg` lo resuelve solo).
- **Medidas en `rem`** en los controles con texto (la campana `BellToggle`):
  en `px` no seguían la escala de texto de Accesibilidad.

#### Ubicación

- La pregunta vive en el **mapa grande**, una vez (`PreguntaUbicacion`). Solo
  si nunca se decidió y el permiso está por preguntar; con el permiso ya dado
  se guarda en silencio; bloqueado, no se pregunta. "No, gracias" se guarda
  en la cuenta (`usuario.ubicacion_decision = 'rechazada'`) y no vuelve en
  ningún dispositivo.
- Se guarda el **punto real** (`usuario.ubicacion`) y de él el municipio, en
  una sola petición (`PATCH /api/auth/me` con `{ubicacion: {lat, lng}}`). El
  mapa abre ahí en cualquier dispositivo. Se refresca solo si te moviste más
  de 300 m; el botón de ubicación del mapa también la guarda (tocarlo es
  consentir).
- La otra puerta, contextual: al **marcar una parcela** sin ubicación, una
  línea en el panel de trazado ("Empezar en mi ubicación"), una vez por
  sesión y descartable.
- El **banner** de siempre (`AvisoUbicacion`), arriba del contenido de Mis
  parcelas, Mi resumen, Mi perfil y Administración. Sale mientras la cuenta
  no tenga punto; su "Ahora no" cierra solo esta visita. El "No, gracias" de
  la hoja del mapa lo calla también (decidido con el usuario: banner y hoja,
  y el "no" firme es el de la hoja).
- Vale también para el **invitado** (`perfilSesion` en AuthContext; `perfil`
  es solo el de una cuenta): tiene fila en el servidor, y su punto y su
  decisión pasan a su cuenta al registrarse.

#### Invitado

- Se llama **"Invitado"**, no "Sin cuenta": sí tiene sesión, con sus
  parcelas y sus cálculos; lo que no tiene es una cuenta que los conserve.
- A un invitado **nunca se le pide "guardar"**: no puede. Su cálculo se
  presenta como "Tu cálculo está listo", con su documento a mano y **"Crear
  mi cuenta"** para conservarlo. Tarjeta, detalle y mapa grande enseñan el
  cálculo más nuevo aunque no esté guardado (el precálculo manda sobre lo
  guardado: guardar lo descarta, así que si existe es posterior).
- Crear la cuenta se ofrece CON la sesión puesta (`pedirRegistro`): su fila
  se convierte en la cuenta y todo se queda. **"Salir"** y **"Ya tengo
  cuenta"** dicen antes que lo hecho como invitado ya no se podrá recuperar.

#### Cabecera y panel (§16, decidido con el usuario)

- **`bits/Cabecera`** sustituye a `IonToolbar`/`IonTitle`/`IonButtons` en
  TODAS las cabeceras (páginas y hojas); de Ionic queda `IonHeader`.
  `inicio` / `titulo` / `fin` / `debajo` (buscador) / `cargando` (línea fina
  propia) / `variante` ("pagina" h1, "hoja" h2). En reposo se funde con el
  fondo; al desplazar el contenido aparece la separación: elevación en
  Material, filete y fondo casi opaco (alfa, no `blur`) en iOS. En la piel
  iOS, título al centro y "Large Title" (`.titulo-grande` en el contenido).
- **La barra principal lleva tu avatar a la izquierda** (`bits/Avatar`:
  foto, iniciales o silueta de invitado) que abre el panel, como en X.
  Sustituye al menú "…" y al icono de Mi perfil. Sus iconos van en tinta de
  texto; en las hojas, "Listo" conserva su color de acción y la papelera su
  tinta de peligro.
- **El panel** (PreferenciasMenu): SIEMPRE empuja la pantalla, en todas las
  plataformas (pedido: "no me gusta que el panel esté sobre el contenido") —
  animación de menú registrada en Ionic (`menuController.registerAnimation
  ('empuje')`): la pantalla se desplaza 1:1 con el dedo con esquinas de 28 px
  y sombra, y el panel aparece por debajo con paralaje; la franja que queda a
  la vista lo cierra al tocarla. La pantalla empujada lleva fondo opaco (la
  cabecera es transparente en reposo). Con NUESTRO lenguaje, no el de X:
  cabecera "Preferencias · Listo", tu cuenta en una `SpotlightCard` (avatar,
  nombre, correo, rol; lleva a Mi perfil) y las secciones de siempre con su
  título en versalitas. "Salir" es la fila de peligro con su confirmación
  (`useLogoutConfirm`), no un FuseButton.
- **La chispa del Dock** (`ClickSpark`) se dibuja en coordenadas del LIENZO,
  no de la ventana: el lienzo vive en la pantalla que el panel empuja, y con
  el panel abierto salía corrida su ancho.
- **Etiquetas del raíl** en su propia capa (portal en `ion-app`, `z-index`
  950: sobre el contenido, bajo los modales), siguiendo al icono cuadro a
  cuadro: en el raíl compacto (`--desborda`, con `overflow-y: auto`) la
  etiqueta hija del icono quedaba recortada.
- **Tirar para actualizar** (`bits/Actualizar`): el mismo aviso para el dedo
  (el gesto es el `IonRefresher`, sin `IonRefresherContent`) y para la rueda.
  Aro que se llena, flecha abajo que da media vuelta al pasar el umbral,
  aro girando al cargar y "Actualizado" con palomita al terminar.
- **Lo que informa sobre el mapa va en la capa más baja** (`.carga-mapa`,
  `z-index: 6`): en 900 empataba con los paneles del mapa y, al ir después en
  el DOM, les ganaba.

### 16.5 El tablero de Operación (`components/graficas/Operacion.jsx`)

Un tablero, no una pizarra de tarjetas iguales: rejilla de 12 columnas por
**consulta de contenedor** (8 + 4 en escritorio, pares en tableta, apilado en
teléfono); cabecera con periodo y hora; tres losetas de cifra (icono mate,
`CountUp`, variación como pastilla con flecha, chispa a lo ancho que se lee
al apuntar); **Lectura del mes** —hallazgos en frases con tono (aviso / va
bien / dato), generados de los datos— y **Catálogo y pendientes** con acceso
a su pestaña; la gráfica grande de altas por mes (serie elegida con
`JellyRadio`, mes en curso destacado con su cifra); rankings con puesto,
cuenta, cuota y barra; y la nube superficie/potencia con lectura por
cercanía (guías a los ejes con su valor); **Actividad reciente** (las últimas
entradas de la auditoría) al pie. Las gráficas se dibujan **al tamaño
real del hueco** (ResizeObserver), no con `viewBox` escalado. Todo dato entra
animado (crecer, trazar, brotar) y se apaga con reducir movimiento. Dataviz:
magnitud en un tono, identidad solo en los estados, texto en tinta de texto.
