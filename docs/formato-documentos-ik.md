# Formato de los documentos SIMDES (estilo "IK Product Manager User Manual")

Este documento congela, en un solo sitio, las reglas de diseño que siguen
**todos** los documentos formales que genera o que se han generado a mano
para el proyecto (la propuesta de riego en PDF, el manual de usuario en
DOCX, y cualquier documento nuevo que se le sume, como el de requisitos e
infraestructura). Existe para que el criterio no se pierda entre
conversaciones: si alguien —humano o modelo— tiene que armar un documento
nuevo para SIMDES, este archivo es la fuente de verdad de cómo se ve.

## 1. De dónde sale

El punto de partida fue una "radiografía forense" del manual real de un
producto comercial (*IK Product Manager User Manual*, PDF de 133 páginas,
generado en Adobe InDesign) — se midió su retícula, su escala tipográfica y
su ritmo vertical directamente de la geometría del PDF (cajas de texto y
vectores), no a ojo. Esa disciplina —pocos estilos, consistentes en cientos
de páginas, con compensaciones ópticas deliberadas— es lo que se copió. Los
**colores** NO se copiaron: los del original eran rojo/gris/negro de esa
marca; aquí se sustituyeron uno a uno por los tokens de la paleta de SIMDES
(`frontend/src/theme/variables.css`), con la misma regla de "tres colores y
ya" que tenía el original.

## 2. La retícula (igual en PDF y en DOCX)

| | Valor |
|---|---|
| Tamaño de página | Carta — 215.9 × 279.4 mm |
| Margen lateral (izq/der) | 15 mm |
| Margen superior | 29 mm (deja sitio al encabezado corriente y su filete) |
| Margen inferior | 22 mm (deja sitio al folio y la etiqueta de capítulo) |
| Ancho de caja de texto | 185.9 mm |
| Orientación | Vertical, una sola columna, sin sangrado |

## 3. Paleta — tres colores y ya

Los mismos tokens que usa la app (nunca hex inventados a mano para un
documento):

| Rol | Token de la app | Hex | Contraste sobre blanco (WCAG AA pide 4.5:1) |
|---|---|---|---|
| Primario / marca | `--ion-color-primary` | `#235C74` (AZUL) | 7.5 — pasa |
| Texto fuerte | `--text-strong` | `#121A1C` (TINTA) | 17 — pasa |
| Texto discreto / notas | `--text-muted` | `#6E7372` (GRIS) | 4.8 — pasa |
| Superficie elevada | `--surface-raised` | `#FAFBF6` (GRIS_SUAVE) | — decorativo |
| Verde de marca (solo la hoja del logotipo, NUNCA texto) | `--ion-color-milpa` | `#637F45` (MILPA) | 4.46 — **no pasa**, por eso no se usa en texto |
| Avisos | `--ion-color-warning` | `#9A5B12` (NARANJA) | 5.4 — pasa |
| Filetes decorativos | `--border` | `#D2D4D0` (FILO) | — decorativo, nunca texto |

Regla dura: **si un color no pasa 4.5:1 sobre blanco, no lleva texto
encima.** Es la lección que la radiografía original sacó del rojo a 8 pt del
documento que se analizó, que sí incumplía esa regla — aquí no se repite.

## 4. Tipografía

Una sola familia tipográfica, tres pesos, nada más — sin cursivas, sin
versalitas falsas, sin texto justificado.

- **Web / PDF / DOCX:** Inter (Light / Regular / Bold), TTF embebidos en
  `backend/app/reportes/recursos/fuentes/`. Si faltan los archivos, el PDF
  cae a Helvetica en vez de fallar (ver `_registrar_fuentes()` en
  `generador.py`) — sale con otra letra, pero sale.

| Rol | Peso | Tamaño | Interlineado | Color |
|---|---|---|---|---|
| Título de portada | Light | 40 pt (PDF) / 40 pt Light (DOCX) | — | AZUL |
| Subtítulo de portada | Regular | 14–15 pt | 18 pt | GRIS |
| H1 — capítulo | Bold | 18 pt | — | AZUL |
| Encabezado corriente | Light | 18 pt | — | AZUL |
| H2 — sección N.N | Regular | 14 pt | 17 pt | AZUL |
| Cuerpo | Regular | 11 pt | 13.2 pt (120 %) | TINTA |
| Nota / pie de figura | Regular | 9 pt | 11.5 pt | GRIS |
| Aviso | Regular | 10 pt | 12.5 pt | NARANJA |
| Rótulo (subtítulo en texto corrido) | Bold | 11 pt | 13.2 pt | TINTA |
| Folio de página | Bold | 8 pt | — | AZUL |
| Etiqueta de capítulo (pie) | Light | 15 pt | — | AZUL |

**Sin justificar, con bandera derecha** — ningún párrafo del cuerpo se
justifica, ni en el PDF ni en el DOCX.

## 5. Encabezado y pie de página

Idéntico criterio en los dos formatos:

- **Encabezado:** el nombre del documento (p. ej. "SIMDES, propuesta de
  riego solar" o "SIMDES, manual de usuario" — cada documento lleva el
  suyo), en Inter Light 18 pt AZUL, con un filete horizontal de 0.5 pt AZUL
  justo debajo.
- **Pie:** el número de folio a la izquierda (Bold 8 pt AZUL) y el nombre
  del capítulo actual a la derecha (Light 15 pt AZUL). **Sin filete
  inferior** — la asimetría (filete arriba, nada abajo) es deliberada,
  viene del original.
- **Excepciones:** la portada y la contraportada no llevan encabezado ni
  pie.

## 6. Índice

- Título "Contenido", mismo estilo que un H1.
- Tres niveles de sangría (capítulo / sección / sub-sección), cada uno con
  un **filete fino bajo cada entrada** en gris (`FILO`) en vez de puntos
  guía tradicionales — es el recurso visual más distintivo del formato.
- Cada entrada es un enlace interno (marcador → número de página real,
  vía `PAGEREF` en DOCX o `TOCEntry`/outline en PDF).
- El folio de cada entrada va alineado a la derecha del todo.

## 7. Imágenes

Dos usos, deliberadamente distintos:

1. **Huecos para que la persona pegue su propia captura** (documentación de
   flujo, manuales de usuario): un recuadro punteado con fondo `GRIS_SUAVE`
   y el texto "Anexa aquí imagen de…" en AZUL. Ancho completo de la caja de
   texto siempre; alto según el tamaño (`pantalla` / `media` / `recorte`).
2. **Gráficos reales** (comparativas, diagramas): la imagen se inserta tal
   cual, centrada, a lo ancho de la caja de texto, con un pie de foto
   opcional en Nota (9 pt GRIS).

En los dos casos: **más aire debajo de la imagen que arriba** (18.6 pt
arriba / 23.2 pt abajo en la métrica original) — una sombra o un borde
inferior "come" espacio visual, así que el aire de abajo tiene que ser
mayor para que se vea parejo.

**Trampa ya conocida al insertar imágenes en DOCX con `python-docx`:** el
párrafo que contiene la imagen **no puede heredar el interlineado EXACTO
del cuerpo** (13.2 pt) — Word recorta la imagen a esa altura de línea y solo
se ve una tira del fondo. Hay que poner
`párrafo.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE` en el
párrafo de la imagen. Ya mordió dos veces (el logo del CICY en la
contraportada del manual, y los gráficos del documento de infraestructura)
— si alguna imagen nueva sale "cortada", es esto.

## 8. Tablas

Encabezado con fondo AZUL y texto blanco en negrita; filas alternadas
blanco / `GRIS_SUAVE`; filetes finos `FILO` entre celdas; alineación
derecha para columnas numéricas. Ancho de columnas fijo (no automático) para
que ninguna tabla se salga de la caja de texto.

## 9. Listas

Un solo estilo: viñeta o número + sangría francesa, salto de 13.2 pt dentro
del ítem. Nada de mezclar dos estilos de lista en el mismo documento (el
original mezclaba dos sin criterio; aquí no se repite).

## 10. Portada y contraportada

- **Portada:** logotipo de la app arriba a la izquierda (hoja + "SIM**DES**"),
  título en el tercio central-inferior de la página (no centrado
  verticalmente), subtítulo debajo en gris, y el logotipo del CICY anclado
  al pie.
- **Contraportada:** datos de contacto (soporte, sitio web) y el logotipo
  del CICY, sin encabezado ni pie.

## 11. Dónde vive esto en código

| Documento | Formato | Implementación |
|---|---|---|
| Propuesta de riego (la que descarga el agricultor) | PDF | `backend/app/reportes/generador.py` — constantes de página/paleta en las líneas ~85-118, estilos de párrafo ~159-186 |
| Manual de usuario | DOCX | Motor propio sobre `python-docx` (clase `Manual`: portada, índice, capítulos, tablas, imágenes) — vive en `docs/plantilla-docx/`: `motor.py` (el formato), `contenido.py` (el texto del manual), `generar.py` (portada y versión). Regenerar: `cd docs/plantilla-docx && python3 generar.py ../manual-de-usuario-simdes.docx` (necesita LibreOffice y poppler para paginar en dos pasadas). Para cambiar el manual se edita `contenido.py`, nunca el .docx a mano. Las capturas van en `docs/plantilla-docx/capturas/` y se citan con `m.imagen(que, captura="archivo.png", ancho_mm=…, pie=…)`; sin captura sale un hueco que es una imagen en línea (se reemplaza con «Reemplazar imagen»). Interlineado siempre MÍNIMO (con exacto, Word/OnlyOffice recortan las imágenes) e índice como campo TOC real. |
| Requisitos e infraestructura | DOCX | Mismo motor que el manual, con contenido propio |

Los dos generadores (PDF y DOCX) leen la paleta de colores como **literales
copiados**, no importados del frontend — el worker que genera el PDF no ve
el código del frontend. Si la identidad de la app cambia de color, hay que
tocar los dos sitios a mano; no hay un tercer lugar que sincronice esto
automáticamente.

## 12. Qué NO hacer (errores ya cometidos en el documento original que se
analizó, y que aquí se evitan a propósito)

- No mezclar dos estilos de lista en el mismo documento.
- No mezclar guion normal (`-`) y guion en dash (`–`) en los títulos —
  siempre en dash (`–`, U+2013).
- No usar un color que falle 4.5:1 de contraste para texto, aunque sea
  "la marca".
- No dejar el PDF sin etiquetar (`Tagged: no` en el original) — los
  documentos de SIMDES sí exportan con marcadores/hipervínculos reales, no
  solo destinos nombrados frágiles.
- No poner pie de figura en unas imágenes sí y en otras no dentro del mismo
  documento: aquí el criterio es fijo (ver sección 7).
