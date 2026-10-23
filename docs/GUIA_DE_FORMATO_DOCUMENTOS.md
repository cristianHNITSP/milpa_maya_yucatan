# GUÍA DE FORMATO DE DOCUMENTOS — Proyecto Milpa Maya / SIGRIEGO

**Cómo usarla:** al pedir un documento nuevo, di: "Usa la GUÍA DE FORMATO del proyecto (estilo IEEE 830)". Todo lo de abajo se aplica sin repetirlo.

---

## 0. Dos sistemas de diseño: «instituto» vs «programa»

Hay **dos** formatos de documento, y se eligen con una palabra:

- **«instituto»** → usar **ESTE** formato (el de esta guía): IEEE 830, verde institucional `#1A6B5A`, Arial, con membretado CICY. Es para los documentos del **instituto / TecNM**: residencia, PED, Anexo IV, informes de seguridad, especificaciones.
- **«programa»** → usar el **diseño tipo IK multimedia con los colores de la app SIMDES** (el sistema de documentos que ya existe). Es para los documentos del **programa / producto**: manual de usuario y similares. Su formato y su motor viven en `docs/formato-documentos-ik.md` y `docs/plantilla-docx/` — NO se aplica lo de esta guía ahí.

Si no se dice ninguna palabra, por defecto es **«instituto»** (esta guía).

---

Fuente de estos valores: medidos directamente sobre `IEEE830MilpaMayaYucatan.pdf` (colores por muestreo de píxeles; tamaños de letra por extracción del PDF). Un punto (pt) = 1/72 de pulgada.

---

## 1. Idea general (en simple)
- Documento técnico, limpio y ordenado, con **un solo color de marca: verde institucional**.
- Los títulos principales van en una **barra verde con letra blanca**; los subtítulos, en verde con una línea fina debajo.
- Numeración que se anida: 1 → 1.1 → 1.1.1.
- Todo lo que sea lista de datos va en **tabla** con encabezado verde.
- Letra **Arial** en todo el documento.
- Cada hoja lleva el **membretado institucional** (logos arriba y abajo).

## 2. Hoja y márgenes
- Tamaño Carta (Letter): 21.59 x 27.94 cm.
- Márgenes izquierdo y derecho: 2.5 cm.
- Arriba y abajo: lo define el membretado (logos de "Ciencia y Tecnología / CICY" arriba, y "2026 año de Margarita Maza" con la dirección abajo). El texto empieza debajo del logo, a unos 4 cm del borde superior, y termina antes del pie.
- El membretado es una imagen de página completa puesta como fondo en cada hoja. Si el texto se encima con los logos, aumentar el margen superior o inferior, no mover la imagen.

## 3. Paleta de colores
| Uso | Color |
|---|---|
| Verde institucional: barras de título, títulos 2, línea bajo títulos, encabezado de tablas, título de portada | `#1A6B5A` |
| Texto normal y títulos de nivel 3 | `#1A1A1A` |
| Subtítulo de portada (cursiva) y "Página N" | `#4A4A4A` |
| Fondo de celdas-etiqueta (tabla de portada) | `#E8F4F1` |
| Bordes de tablas | `#CCCCCC` |
| Letra sobre fondo verde | Blanco `#FFFFFF` |
| Texto del pie dentro del membretado | Vino `#4D1729` |
| Hipervínculos (índice y enlaces) | `#0462C1` |

## 4. Títulos
| Nivel | Ejemplo | Tamaño | Estilo |
|---|---|---|---|
| Título 1 | `1. Introducción` | 14 pt | Negrita, **blanca sobre barra verde `#1A6B5A`** (la barra ocupa todo el ancho del texto) |
| Título 2 | `1.1 Propósito del Documento` | 13 pt | Negrita, verde `#1A6B5A`, con **línea fina verde debajo** |
| Título 3 | `3.1.1 RF-01 — Gestión de Usuarios` | 11 pt | Negrita, `#1A1A1A`, sin línea |

- Cada Título 1 empieza en hoja nueva.
- Usar los estilos reales de Word (Título 1, 2, 3) para que la tabla de contenido se genere sola.
- "Tabla de Contenido" usa el mismo estilo que Título 1 (barra verde).

## 5. Texto del cuerpo
- Arial 11 pt, color `#1A1A1A`, **justificado**.
- Interlineado: unos 17 pt entre líneas (equivale a aprox. 1.3 líneas en Word).
- Espacio entre párrafos: unos 10 pt.
- Sangría de primera línea (1.27 cm) **solo en el primer párrafo después de un título**; los demás párrafos van sin sangría.
- Viñetas: `•`, con sangría de unos 0.64 cm desde el margen.

## 6. Numeración
- Secciones: `1.` → `1.1` → `3.1.1`.
- Requisitos funcionales: `RF-01 — Nombre`; dentro, `RF-01.1`, `RF-01.2`.
- Requisitos no funcionales: `RNF-01 — Nombre`; dentro, `RNF-01.1`.
- Pruebas de aceptación: `PA-01`, `PA-02`, cada una ligada a un RF o RNF.
- Referencias: lista numerada al final (sección 1.4); en el texto se citan como [1], [2], [3].

## 7. Portada
De arriba hacia abajo, todo centrado:
1. Membretado de fondo (logos).
2. **Bloque verde `#1A6B5A`** con:
   - Título en MAYÚSCULAS, Arial 18 pt negrita, blanco (ej.: "ESPECIFICACIÓN DE REQUERIMIENTOS DE SOFTWARE").
   - Subtítulo en Arial 12 pt cursiva, blanco (ej.: "IEEE 830 — Especificación de requerimientos de software").
3. Nombre del proyecto: Arial 20 pt negrita, verde `#1A6B5A`.
4. Subtítulo: Arial 15 pt cursiva, gris `#4A4A4A`.
5. Línea horizontal verde.
6. **Tabla de ficha** de 2 columnas: Proyecto, Versión, Fecha, Institución, Autor, Estado. Columna izquierda con fondo `#E8F4F1`, bordes `#CCCCCC`, texto 10 pt `#1A1A1A`.
7. Pie con "Página 1".

## 8. Tabla de contenido
- Título "Tabla de Contenido" con estilo de Título 1 (barra verde).
- Entradas con **puntos guía** y número de página alineado a la derecha.
- Nivel 1 sin sangría; nivel 2 con unos 0.7 cm de sangría; nivel 3 con otros 0.7 cm más.
- Arial 11 pt, `#1A1A1A`. Cada entrada es un hipervínculo a su página.

## 9. Tablas
- **Encabezado:** fondo `#1A6B5A`, letra blanca, negrita, Arial 10 pt.
- **Cuerpo:** Arial 10 pt, `#1A1A1A`, bordes `#CCCCCC` de 0.5 pt, filas en blanco.
- Descripciones largas justificadas; columnas cortas (ID, Prioridad) alineadas a la izquierda.
- Columnas fijas según el tipo:
  - Requisitos funcionales: ID | Nombre | Descripción | Prioridad (Alta / Media / Baja).
  - No funcionales: ID | Nombre | Criterio de aceptación | Métrica.
  - Glosario: Término | Definición.
  - Plan de pruebas: ID | Requisito | Caso de prueba | Resultado esperado.
  - Historial de revisiones: Ver. | Fecha | Autor | Descripción del cambio.

## 10. Pie de página
- Lo pone el membretado: dirección del CICY (Calle 43 No. 130 x 32 y 34, Chuburná de Hidalgo, CP. 97205, Mérida, Yuc., México. Tel: (52) 99 9942 8330, www.cicy.mx) y una línea vino.
- "Página N": Arial 9 pt, gris `#4A4A4A`, alineado a la derecha, en cada hoja (incluida la portada).

## 11. Orden de las partes (documento tipo IEEE 830)
1. Portada.
2. Tabla de contenido.
3. Apartados previos sin numerar (Objetivo, Problemática, Justificación), si el documento los lleva.
4. 1. Introducción: 1.1 Propósito, 1.2 Alcance, 1.3 Definiciones, 1.4 Referencias, 1.5 Visión general.
5. 2. Descripción general: 2.1 Perspectiva del producto, 2.2 Funciones, 2.3 Usuarios, 2.4 Restricciones, 2.5 Supuestos.
6. 3. Requerimientos específicos: 3.1 Funcionales, 3.2 No funcionales, 3.3 Interfaces, 3.4 Restricciones de diseño, 3.5 Atributos de calidad.
7. 4. Anexos.
8. 5. Historial de revisiones y aprobaciones, con firmas al final.

## 12. Variante para informes internos (sin membretado)
Los informes SIMDES (Seguimiento Metodológico, Seguridad) usan **el mismo verde `#1A6B5A`** y la misma lógica de títulos y tablas, pero sin membretado, con otra tipografía y una portada más sencilla (nombre del sistema en verde, línea, título en mayúsculas, datos de institución y autor al final). Para coherencia entre todos los documentos, usar el formato de las secciones 2 a 10.

## 13. Reglas de contenido que has pedido antes
- No quitar apartados al unificar documentos; completarlos para que sean coherentes.
- Conservar todas las figuras e imágenes.
- Un solo "Resumen" (sin "Resumen ejecutivo").
- Explicar primero en palabras simples y luego lo técnico.

## 14. Qué no se pudo medir al 100 %
- El interlineado y el espacio entre párrafos son valores aproximados (medidos por la distancia entre líneas en el PDF). Si el .docx original dice otra cosa, ese manda.
- Los tamaños están redondeados a puntos enteros.
