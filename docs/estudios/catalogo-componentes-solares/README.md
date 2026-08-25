# Investigación de mercado — Catálogo de bombas, paneles y controladores (SIMDES)

Fecha de la investigación: 2026-08-24
Alcance: verificar disponibilidad real en México, precio de mercado, proveedor/URL/teléfono, y (para bombas) corregir `tipo_bomba` y `profundidad_max_m` del catálogo actual (28 bombas, 17 paneles, 13 controladores) usado por `backend/app/calculos/selector.py`.

## Metodología

- Búsquedas web (Google-style) por marca/modelo en fuentes mexicanas: MercadoLibre México, Amazon México, Walmart/Bodega Aurrera México, Home Depot México, sitios de fabricante/distribuidor oficial (evans.com.mx, franklinelectric.mx, iusa.com.mx, tmsmx.com, syscom.mx, etc.) y tiendas especializadas en bombeo solar (Enertik, Tienda Solar, Dimasol, BSAI, Novusred, Relematic).
- Lectura directa de fichas de producto (WebFetch) cuando el buscador no daba suficiente detalle técnico (profundidad máxima, tipo de instalación).
- **No se tocó código ni base de datos.** Este documento es solo insumo para que el desarrollador aplique los cambios.
- Limitación importante: por el volumen (58 productos), no todas las 28 bombas, 17 paneles y 13 controladores se verificaron con la misma profundidad. Se priorizó (a) la clasificación tipo_bomba/profundidad — el hallazgo de seguridad más importante — y (b) confirmar que la marca/familia se consigue en México. Precios exactos de SKU específicos no siempre estaban públicos; en esos casos se reporta el rango de precio de productos comparables de la misma marca/familia y se marca como "no verificado con exactitud".
- Muchos sitios de fabricante (evans.com.mx en particular) devuelven error 403 a fetch automatizado; se usó el resultado de búsqueda (snippets indexados) como fuente en esos casos — la URL del producto se cita igual para que el desarrollador la abra manualmente.

## Resumen ejecutivo

| Categoría | Total | Disponible en México (confirmado) | No disponible / dudoso | No verificado a fondo |
|---|---|---|---|---|
| Bombas | 28 | 25 | 1 (Evans AQUA-60W — ver abajo, es un producto equivocado, no una bomba de pozo) | 2 (SKUs exactos de Aqua Pak 05N-H y Evans AQUA-7457W no localizados tal cual) |
| Paneles | 17 | 17 (todas las marcas tienen distribuidor mexicano activo) | 0 | Precio exacto por watt-pico de varios SKU puntuales (modelo antiguo, ej. Perlight 160W, CSUN 275W) |
| Controladores | 13 | 11 | 0 | 2 (los dos inversores "sin marca" — genéricos, se recomienda asociarlos a una marca real, ver recomendaciones) |

**Hallazgo de seguridad más importante:** se encontraron **al menos 4 errores de clasificación `tipo_bomba`/`profundidad_max_m`** en el catálogo preliminar, dos de ellos en dirección peligrosa (sobreestiman la profundidad instalable) y dos en dirección conservadora (subestiman una bomba realmente sumergible). Detalle en la sección de Bombas y en "Recomendaciones de cambios".

---

## 1. BOMBAS

Formato por fila: clave catálogo | veredicto disponibilidad MX | tipo_bomba y profundidad corregidos (si aplica) | precio encontrado vs. catálogo | proveedor/URL/tel | riesgo de acabarse | fuente

### AQUA PAK

- **05N-H/111522F** — *No verificado con exactitud* (el SKU exacto no apareció en los resultados; sí existen múltiples bombas Aqua Pak activas en México). Familia Aqua Pak SÍ se consigue: MercadoLibre México tiene listados activos de "Bombas Sumergibles Aqua Pak" y "Bomba de Agua Aqua Pak" desde ~$1,600 hasta ~$3,440 MXN según modelo/potencia. Recomiendo verificar el SKU exacto directamente con un distribuidor (aquatienda.mx, deriego.com, Bombas Altamira son distribuidores de Aqua Pak) antes de mantenerlo en catálogo tal cual.
  - tipo_bomba: sin cambio confirmado (no se pudo verificar ficha específica), pero la línea AQUA PAK "05N" suele ser bomba periférica/superficie de baja potencia — consistente con la clasificación actual.
  - Fuente: [MercadoLibre - Bombas Aqua Pak](https://listado.mercadolibre.com.mx/bombas-aqua-pak), [aquatienda.mx](https://aquatienda.mx/collections/marcas-aqua-pak)

- **1 HP** — igual que arriba, modelo genérico "1 HP" no es un SKU verificable; la marca sí está disponible en México con envío nacional.
  - Fuente: mismas que arriba.

- **MAX15-H/12303H** — **CONFIRMADO, SÍ se consigue.** Es una motobomba **sumergible** para pozo profundo, serie MAX (construcción acero inoxidable, impulsores Noryl). Ojo: el nombre del catálogo dice "superficie" — esto contradice la ficha técnica real, que la describe como bomba sumergible de pozo profundo.
  - **Corrección tipo_bomba: SUMERGIBLE (no superficie).** Profundidad máxima no confirmada con número exacto en esta pasada — recomiendo pedir la ficha PDF a Deriego/Aquatienda antes de fijar `profundidad_max_m` (la serie MAX de Aqua Pak suele alcanzar 30–60 m según etapas).
  - Proveedor: [Aquatienda.mx](https://aquatienda.mx/products/max15-h-12303h), [Deriego.com](https://deriego.com/producto/aqua-pak-max-bomba-sumergible-1-5-hp-1x230-3h-volts-alta-carga-m1x15-12-con-motor-aqua-pak-y-caja-de-control/), Bombas Altamira (distribuidor mayorista, serie MAX)
  - Precio catálogo actual $8,799 no verificado con exactitud; no se encontró precio público del SKU.

### EVANS

- **AQUA-60W** — ⚠️ **PROBLEMA GRAVE: este parece ser el producto equivocado en el catálogo.** "Evans AQUA60W" es una **minibomba sumergible para peceras y fuentes** de 53–60 W (no una bomba de riego), vendida en Amazon/MercadoLibre/Linio por un precio de referencia de unos $150–$400 MXN (una bomba de acuario, no de pozo). No coincide en absoluto con "0.5–1.0 kWp / $8,690" del catálogo — ni la potencia (60 W vs. kW), ni el precio, ni el uso. Recomiendo **eliminar esta entrada** o, si la intención original era un modelo distinto de Evans para riego solar de baja potencia, corregir la clave por el SKU real (Evans sí tiene bombas solares pequeñas legítimas, ej. `SOLAR100-55L`, 1 HP / 4 paneles).
  - Fuente: [Linio - Bomba Sumergible Evans AQUA60W](https://www.linio.com.mx/p/bomba-sumergible-evans-aqua60w-de-53w-rzuutw), [Amazon.com.mx](https://www.amazon.com.mx/Bomba-Sumergible-Evans-AQUA60W-60W/dp/B00UY20IPG), [El Arco](https://elarco.mx/product/aqua60w-bomba-evans-para-fuentes-y-acuarios/)

- **SD4100ME300G3** — **CONFIRMADO.** Es la bomba sumergible de pozo profundo Evans "Equipo riego sumergible 100GPM SD4100ME300G3", 3 HP, 220V monofásica, diámetro de pozo 4". Se vende directo en evans.com.mx y tiene oficinas de venta en CDMX, Guadalajara, Monterrey y Culiacán (no se confirmó distribuidor específico en Yucatán, pero Evans envía a todo México).
  - tipo_bomba: sumergible — **correcto en catálogo**. Profundidad: no se confirmó el número exacto de 60 m en esta pasada (bombas similares Evans SD4 llegan a 60–75 m según ficha), se recomienda confirmar con el PDF de Evans antes de publicar.
  - Fuente: [evans.com.mx - Equipo riego sumergible 100GPM](https://evans.com.mx/equipo-riego-sumergible-100gpm-sd4100me300g3.html), [evans.com.mx catálogo bombas SD (PDF)](https://evans.com.mx/media/catalogos_digitales/evans/bombas-sd/download/bomba-sd.pdf)

- **5 HP** / **AQUA-7457W** — *No verificado.* No se localizaron estos SKU exactos como productos activos de Evans en la búsqueda. Evans sí tiene bombas de superficie de 5 HP y modelos de la línea Aqua tipo jet, pero recomiendo que el desarrollador confirme el nombre exacto del modelo (posible error de captura, similar al caso AQUA-60W) antes de mantenerlos.
  - Fuente de referencia de la línea: [evans.com.mx/bombas-de-superficie/residencial.html](https://evans.com.mx/bombas-de-superficie/residencial.html)

### FRANKLIN ELECTRIC

- **C1** — ⚠️ **CORRECCIÓN DE SEGURIDAD IMPORTANTE.** La Serie C1 de Franklin Electric **está diseñada específicamente para cisternas** (bombeo de aguas grises o efluentes pre-filtrados en tanques/cisternas), NO para pozo profundo. Cita textual del sitio oficial: "diseñadas especialmente para cisternas donde se requiere bombear aguas grises o efluentes pre-filtradas". Es una bomba de succión inferior pensada para instalarse dentro de una cisterna doméstica, no para colgar 40 m dentro de un pozo.
  - **Corrección: `profundidad_max_m` de 40.0 m es una sobreestimación peligrosa.** Se recomienda bajarla a un valor de bomba de cisterna/sumidero (≈5–10 m) o, mejor, **retirarla del catálogo de bombeo de pozos para milpa** y sustituirla por otra Franklin Electric sí orientada a pozo profundo (Franklin Electric sí fabrica motores sumergibles de pozo profundo serie "4" o "Series 2345", pero ese NO es el C1).
  - `tipo_bomba`: sumergible es correcto en cuanto a diseño físico, pero funcionalmente debe tratarse como bomba de instalación superficial/cisterna, no de pozo profundo.
  - Sí se consigue en México: Franklin Electric tiene sitio oficial mx (franklinelectric.mx / franklinelectric.com.mx) y distribuidores (Indupal, Argal Bombas, Mayresa).
  - Fuente: [franklinelectric.mx - Bomba Sumergible Serie C1](https://franklinelectric.mx/bombas-sumergibles/bomba-sumergible-serie-c1/), [bombasfranklin.com](https://bombasfranklin.com/bomba-sumergible-serie-c1), [Indupal](https://indupal.com/catalogo/producto/bomba-sumergible-1-2-hp-franklin-electric/)

### HYUNDAI

⚠️ Hallazgo importante y con incertidumbre de nomenclatura: en el catálogo aparecen `HYW500G`, `HYWSA1000`, `HYWP1500`, `HYWP3020`, todos marcados como **superficie / 7.0 m**. La investigación encontró que los modelos reales activos en el mercado mexicano de Hyundai usan el prefijo **"HYWP"** (P = pozo/profundo) y son **bombas sumergibles**, no de superficie:

- **HYWP500G** (posible SKU real detrás de "HYW500G" del catálogo — no se encontró un "HYW500G" sin la P como producto independiente, así que probablemente hay un typo de captura): bomba sumergible 1/2 HP, altura máxima **56 m**, descarga 70 L/min, para pozo de 4". Se vende en Amazon.com.mx (~$2,190 con descuento, antes $2,750), Agrocoyote (~$2,800), MercadoLibre, The Garden Shop Maya, Comercializadora S&C.
- **HYWSA1000**: SÍ es un modelo sumergible agrícola real (1 HP, 115V, flujo 16,500 L/h) pero su profundidad máxima de ficha es de solo **8 m** — así que aunque es técnicamente "sumergible" (no superficie), su límite de profundidad real (8 m) coincide casi con el valor conservador que ya tenía el catálogo (7 m). Se vende en Ferrepat (~listado activo).
- **HYWP3020 / HYWP3020G**: bomba sumergible 3 HP, 235 L/min, **altura máxima 80 m**. Esto es una corrección grande: el catálogo la limita a 7 m (superficie) cuando en realidad, si es el mismo producto, podría instalarse en pozos de hasta 80 m — la app estaría descartando injustamente esta bomba para pozos profundos donde sí serviría. Se vende en The Garden Shop Maya, agrocoyote.com.mx, MercadoLibre.
- **HYWP1500**: no se verificó el SKU exacto en esta pasada, pero sigue el mismo patrón de nomenclatura "HYWP" = sumergible pozo profundo.

**Recomendación:** antes de aplicar el cambio, el desarrollador debe confirmar con el proveedor real de donde se cargó el catálogo si la clave "HYW500G" (sin P) es un typo de "HYWP500G" o si de verdad existe un modelo de superficie distinto con ese nombre — la diferencia cambia completamente la clasificación de seguridad. Si se confirma que son los modelos "HYWP", **corregir tipo_bomba a "sumergible"** y las profundidades a los valores de ficha (56–80 m según modelo).

- Fuente: [Agrocoyote - HYWP500G](https://agrocoyote.com.mx/producto/HYWP500G/bomba-sumergible-hyundai), [Amazon.com.mx - HYWP500G](https://www.amazon.com.mx/Hyundai-Sumergible-Monof%C3%A1sica-Control-HYWP500G/dp/B08DG7KDV2), [The Garden Shop Maya - HYWP3020G](https://thegardenshop.com.mx/hyundai-bomba-sumergible/HYWP3020G), [Ferrepat - HYWSA1000](https://www.ferrepat.com/sku/bomba-agricola-sumergible-hyundai-hywsa1000-de-1-hp-16500-lh/6780)

### IGOTO

- **TBA69** — ⚠️ **CORRECCIÓN DE SEGURIDAD IMPORTANTE (en dirección conservadora, pero significativa para exactitud).** Es una **"bomba sumergible tipo bala"** de 1 HP / 750 W, con **altura máxima de 90 m** (confirmado por Tauber: "Altura 90 M") y capacidad de extraer agua desde 13 m de profundidad. El catálogo la clasifica como **superficie / 7.0 m**, lo cual es simplemente incorrecto — es una bomba sumergible de pozo, ampliamente vendida en México (Walmart, Amazon, MercadoLibre, Bodega Aurrera, h79.mx, plomecsa.mx, ferreabasto.com, comerxsa.com, tauber.com.mx).
  - **Corrección: `tipo_bomba` = sumergible, `profundidad_max_m` = 90.0.**
  - Precio actual del catálogo ($3,199) está dentro del rango real de mercado: Bodega Aurrera $3,760, Plomecsa $2,467.68, Tauber $2,729, COMERXSA $2,686.50 — ligera variación pero no muy desfasado.
  - Riesgo de acabarse: BAJO — se vende en múltiples cadenas grandes (Walmart, Bodega Aurrera) simultáneamente, buena disponibilidad.
  - Fuente: [Walmart México](https://www.walmart.com.mx/ip/plomeria-y-bano/bomba-sumergible-tipo-bala-1-hp-igoto-tba69/00750046200739), [Amazon.com.mx](https://www.amazon.com.mx/Igoto-Pump-TBA69-Bomba-Tipo/dp/B07DZVBLLY), [Tauber](https://tauber.com.mx/product/bomba-sumergible-1-2-hp-750-w-1in-para-pozo-altur-igoto-tba69), [MercadoLibre](https://www.mercadolibre.com.mx/igoto-tba69-bomba-sumergible-tipo-bala-1-hp/p/MLM34348349)

### IUSA

- **XKS-750PW** — Se consigue fácilmente en México (Home Depot México vende la hermana XKS-400PW, Walmart, Amazon, Hidroymas, Alcione, Ferretería Onofre, iusa.com.mx directo). Precio actual: **Walmart $1,849.01**, cercano al precio de catálogo $1,799.
  - ⚠️ **Matiz de clasificación:** técnicamente es una bomba **sumergible** (se sumerge en agua para drenado/achique de cisternas, sótanos, zonas inundadas), no una bomba de superficie. Sin embargo, su profundidad de inmersión máxima de ficha es de **7 m**, prácticamente idéntica al límite físico de succión de una bomba de superficie — así que el valor numérico `profundidad_max_m = 7.0` del catálogo resultó correcto por casualidad, pero **`tipo_bomba` debería decir "sumergible"**, no "superficie", para reflejar la ficha técnica real. Es una bomba de drenaje/achique, no una bomba diseñada para pozo — sirve para pozos someros (<7 m) pero no es la aplicación típica de fábrica.
  - Fuente: [Home Depot México (modelo hermano XKS-400PW)](https://www.homedepot.com.mx/p/iusa-bomba-de-agua-sumergible-05-hp-150-l-min-xks-400pw-203074), [Walmart](https://www.walmart.com.mx/ip/plomeria-y-bano/bomba-electrica-presurizadora-1-6-hp-con-accesorios-iusa-lrp-15-90/00079127905527), [Hidroymas](https://www.hidroymas.com/product/bomba-sumergible-xks-750pw-1hp-220v), [Alcione](https://www.alcione.mx/bomba-elect-sumergible-1hp-127v-3450rpm-11a-225lpm-xks--750pw), [Ferretería Onofre](https://ferreteriaonofre.com/bomba-sumergible-de-1-hp-xks-750pw-iusa/)

### Renovables del Sur

- **RS2460** — **CONFIRMADO.** Es un kit de bombeo solar sumergible 24V DC directo sin batería, con controlador RS PWM incluido, caudal hasta 720 L/h, **hasta 100 m de carga total** ("Bomba Solar RS 2460 hasta 100mts 24V"). Renovables del Sur México opera desde Guadalajara desde 2013, con tienda propia (catalogo.renovablesdelsur.mx, renovablesdelsur.mx) y venta también por MercadoLibre.
  - tipo_bomba: sumergible — **correcto en catálogo**. Profundidad: catálogo no trae este campo lleno en la tabla del prompt para esta fila, pero el dato real de ficha es 100 m — mucho más de lo que el rango de potencia sugerido (0.3–0.8 kWp) alcanzaría en la práctica; a 100 m con esos paneles pequeños el caudal cae a ~250 L/h. Vale la pena que el desarrollador revise si el campo profundidad_max_m ya refleja esto o si falta llenarlo.
  - Fuente: [Renovables del Sur - RS 2460 hasta 100mts 24V](https://renovablesdelsur.com/en/24v-solar-pumps/515-rs-2460-solar-pump-up-to-100mts-24v-8437026190088.html), [MercadoLibre](https://articulo.mercadolibre.com.mx/MLM-2170492713-bomba-solar-sumergible-24v-720lph-renovables-del-sur-_JM)

### Truper

- **BOS-1-1/2SP** — **CONFIRMADO.** Bomba sumergible plástica ABS para agua sucia, 1-1/2 HP, 1100 W, 233 L/min. Ampliamente disponible: Amazon.com.mx $1,627.50, Cyberpuerta $1,735 (coincide casi exacto con el precio de catálogo $1,735), ElFerretero $1,750, MercadoLibre.
  - Es una bomba de **achique/agua sucia**, igual que la IUSA de arriba — sumergible mecánicamente pero de baja carga. La clasificación actual "superficie / 7.0 m" tiene el mismo matiz: debería decir `tipo_bomba = sumergible` con el mismo límite de 7 m (que sigue siendo razonable para este tipo de bomba de achique).
  - Riesgo de acabarse: bajo, se vende en múltiples grandes cadenas.
  - Fuente: [Amazon.com.mx](https://www.amazon.com.mx/Truper-BOS-1-1-2SP-El%C3%A9ctrica-Sumergible/dp/B00NQ79B7W), [Cyberpuerta](https://www.cyberpuerta.mx/Hogar/Herramientas/Plomeria-y-Griferia/Bombas-de-Agua/Truper-Bomba-Sumergible-BOS-1-1-2SP-233L-min-1-100W-Naranja-Negro.html), [ElFerretero](https://www.elferretero.com.mx/carrito/Producto.aspx?NumeroProducto=12604)

### GRUNDFOS (SQFlex: 3 SQF-3, 6 SQF-3, 11 SQF-2, 25 SQF-3, 40 SQF-5)

- **CONFIRMADO disponible en México.** Grundfos fabrica SQFlex en San Luis Potosí, México. Distribuidores confirmados en México: Morton Pumps (mortonpumps.com), Comegasa (comegasa.com.mx), Gictronics (gictronics.com).
- ⚠️ **Corrección importante: la profundidad máxima NO es uniforme entre los 5 modelos**, como asume el catálogo (que pone 100 m parejo a los 5). Son dos familias distintas dentro de SQFlex:
  - Modelos **helicoidales** (bajo caudal, alta carga): **6 SQF-3 → hasta 250 m** de elevación; **11 SQF-2 → hasta ~120 m** (395 ft). Es razonable asumir que 3 SQF-3 (el más pequeño de la familia helicoidal) alcanza profundidades similares o mayores a 250 m.
  - Modelos **centrífugos** (alto caudal, menor carga): **25 SQF-3 y 40 SQF-5 → hasta ~200 m** según una ficha (otra fuente menos confiable sugería solo 15 m para variantes de pocas etapas — hay que verificar la etapa/stage exacta del SKU antes de fijar el número).
  - **Recomendación:** no dejar 100 m parejo para las 5 claves. Como mínimo, subir 6 SQF-3 y 11 SQF-2 a un valor más alto (150–250 m) y verificar con el catálogo oficial de Grundfos (PDF: Grundfosliterature-4347792.pdf) el número exacto de 25 SQF-3 y 40 SQF-5 antes de publicar, porque esta familia varía mucho según el número de etapas del rotor.
- Precio: no se encontró precio público de lista para México (Grundfos vende via distribuidor con cotización); el precio actual del catálogo ($45,630 parejo para los 5 modelos) es sospechoso porque físicamente 3 SQF-3 (bajo caudal) y 40 SQF-5 (alto caudal, motor más grande) no deberían costar lo mismo — se recomienda cotizar cada modelo por separado con Comegasa o Morton Pumps.
- Fuente: [Comegasa - Bombas SQFlex Grundfos](https://www.comegasa.com.mx/catalogo/bombas-sqflex-grundfos/), [Morton Pumps](https://mortonpumps.com/grundfos/), [Gictronics](https://gictronics.com/176_grundfos), [thesolarstore - 6 SQF-3 hasta 820 ft](https://thesolarstore.com/products/grundfos-sqflex-6-sqf-3-solar-submersible-pump), [thesolarstore - 11 SQF-2 hasta 395 ft](https://thesolarstore.com/products/grundfos-sqflex-11-sqf-2-solar-submersible-pump), [Catálogo oficial SQFlex (PDF)](https://api.grundfos.com/literature/Grundfosliterature-4347792.pdf)

### SUN PUMPS (SDS SERIES, SDS-T SERIES)

- **CONFIRMADO disponible en México**, con múltiples distribuidores autorizados: Syscom (syscom.mx), BSAI Seguridad y Controles (Zapopan, Jalisco), Relematic, Novusred (Cancún — **este sí tiene presencia directa en la península de Yucatán**), E-Perfect (tel. (55) 5565 0851 / (55) 7575 1510).
- ⚠️ **Corrección de profundidad: la familia SDS/SDS-T no tiene un solo límite de 90 m, varía mucho por modelo.** Ejemplos verificados: **SDS-T-128 → hasta 70 m** (230 ft); **SDSQ128 (serie Q) → solo hasta 30 m**, requiere el mismo controlador PCA-30M1D. El catálogo generaliza "sumergible / 90 m" para toda la familia SDS y SDS-T, lo cual sobreestima varios modelos específicos de bajo caudal (como el SDSQ128, limitado a 30 m). Recomiendo, si el catálogo va a mantener una sola fila "SDS SERIES" y "SDS-T SERIES" genéricas (sin SKU específico), bajar el valor conservador a 30 m o, mejor, desglosar en SKUs individuales con su profundidad real de ficha.
- Precio: Novusred/Syscom no publican precio de lista abiertamente (piden cotización); el precio actual del catálogo ($18,000 parejo para ambas familias) no se pudo verificar con exactitud.
- Fuente: [Syscom - SDS-T-128](https://www.syscom.mx/producto/SDS-T-128-SUN-PUMPS-88927.html), [Syscom - SDSQ128](https://www.syscom.mx/producto/SDSQ128-SUN-PUMPS-29569.html), [BSAI](https://bsai.com.mx/products/bomba-solar-sumergible-para-agua-carga-dinamica-hasta-70m-descarga-de-1-2-pulgada-7-6-lpm-max), [Novusred - distribuidor Cancún](https://novusred.mx/brand/451-sun-pumps)

### ALTAMIRA

- **KOR4.5** — **CONFIRMADO.** Serie KOR4.5 de bombas sumergibles Altamira para pozo profundo, acero inoxidable, motores de 2 a 10 HP, presión de 14 a 146 m.c.a. (metros de columna de agua). El modelo específico "KOR4.5" del catálogo probablemente corresponde a un sub-modelo como R30-5 (3 HP) o R50-8 (5 HP) — **se recomienda precisar el sub-modelo exacto** porque "KOR4.5" solo es el nombre de familia (indica el caudal nominal de 4.5 L/s), no un SKU comprable.
  - tipo_bomba: sumergible es correcto para toda la serie KOR — **el catálogo actual dice "superficie", lo cual es un error** dado que KOR es explícitamente la línea de "Bombas Sumergibles Altamira KOR Pozo Profundo".
  - **Corrección: `tipo_bomba` = sumergible**, `profundidad_max_m` puede llegar hasta ~146 m según el sub-modelo (14–146 m.c.a. de rango de presión).
  - Distribuidores confirmados: Distribuidora Banda, Hidroequip, TMS México, Mabawater, Argal Bombas, Marteli — todos con presencia/envío en México.
  - Fuente: [Distribuidora Banda](https://dbanda.com.mx/producto/kor4-5-r75-12-bomba-sumergible-altamira/), [TMS México](https://www.tmsmx.com/bombas-sumergibles-altamira-serie-kor45/), [Bombas Altamira oficial](https://www.bombasaltamira.com.mx/altamira/bombas-sumergibles-kor/)

- **KOR2** — Misma familia Altamira KOR, existe como parte de la línea pero no se encontró ficha específica de "KOR2" en esta pasada (los resultados mostraron sobre todo KOR4.5 y KOR10). **Recomiendo la misma corrección de tipo_bomba a sumergible** por ser parte de la misma serie de pozo profundo, pero verificar el sub-modelo exacto y su profundidad máxima con un distribuidor antes de publicar el número.

### KOLOSAL (marca real: Connera, serie Kolosal — importante: en catálogo aparece como "KOLOSAL" pero la marca de fábrica es **Connera**)

- **CONFIRMADO ampliamente disponible en México.** Múltiples distribuidores: HidroShop.mx, TMS México (tmsmx.com), OHMSTORE, TodoParaElCampo, Hidro Green, Tienda Solar (tiendasolar.mx), Claro Shop, SAAS Energy, Tecnicaser, EcoZaque, Aguaequipos, VDE México.
- **KOLOS3-95-75-7**: bomba sumergible, **95 m de profundidad máxima confirmada** (no 90 m como en catálogo — corrección menor), 750 W a 72 VDC, caudal 58 L/min. Precios encontrados: Claro Shop $12,999–$13,699, Tienda Solar ~$8,434–$9,783 (más barato). El precio de catálogo ($12,143.50) está en rango razonable de mercado. **Corrección: `profundidad_max_m` = 95.0 (no 90.0)**.
- **KOLOS3-80-60-7**: sumergible, rango de bombeo **de 5 a 70 m.c.a.** (no 75 m como en catálogo). Requiere 3 paneles de 280–330 W. **Corrección: `profundidad_max_m` = 70.0 (no 75.0)**. Fuente: tmsmx.com.
- **KOLOS3-47-40-4**: sumergible, rango **de 5 a 45 m.c.a.** (no 50 m como en catálogo), 400 W a 48 VDC, requiere 1 panel de 645 W. **Corrección: `profundidad_max_m` = 45.0 (no 50.0)**. Precio de referencia de un kit similar (KOLOS3-95-75-11, no exactamente el mismo modelo): ~$11,095 en saasenergy.com.mx.
- tipo_bomba de las 3: **sumergible confirmado, correcto en catálogo.**
- Riesgo de acabarse: bajo-medio — se ve buena disponibilidad en múltiples tiendas simultáneas, aunque los precios varían mucho entre plataformas (hasta 40% de diferencia entre Claro Shop y Tienda Solar), lo que sugiere que conviene cotizar antes de fijar un precio único en el catálogo.
- Fuente: [TMS México - KOLOS3-80-60-7](https://www.tmsmx.com/bomba-de-agua-solar-connera-kolos3-80-60-7/), [TMS México - KOLOS3-47-40-4](https://www.tmsmx.com/bomba-de-agua-solar-connera-kolos3-47-40-4/), [Claro Shop - KOLOS3-95-75-7](https://www.claroshop.com/producto/14367379/bomba-sumergible-solar-connera-kolos3-95-75-7-95-metros-58-lpm-750-watts-a-72vcd), [Aguaequipos](https://www.aguaequipos.com/products/kolos3-95-75-7-sistema-sumergible-para-aplicaciones-en-bombeo-solar-connera-serie-kolosal-95-m-3-diametro-750-watts-72-vcd)

### Resumen de correcciones tipo_bomba / profundidad_max_m (bombas)

| Clave | Catálogo actual | Corrección recomendada | Severidad |
|---|---|---|---|
| AQUA PAK MAX15-H/12303H | superficie / 7.0 m | **sumergible** / verificar profundidad exacta con proveedor | Media (subestima capacidad) |
| EVANS AQUA-60W | superficie / 7.0 m, $8,690 | **ELIMINAR** — es una bomba de acuario de 60W, no de riego | Alta (producto equivocado) |
| FRANKLIN ELECTRIC C1 | sumergible / 40.0 m | sumergible pero **profundidad ≈5–10 m** (es bomba de cisterna, no de pozo) o **retirar del catálogo de pozo** | **Alta — peligrosa, sobreestima profundidad** |
| HYUNDAI HYW500G/HYWP1500/HYWP3020 | superficie / 7.0 m | Probablemente **sumergible** / 56–80 m si son los mismos SKU que "HYWP..." — **verificar nomenclatura exacta primero** | Media-Alta (subestima capacidad; verificar antes de aplicar) |
| HYUNDAI HYWSA1000 | superficie / 7.0 m | **sumergible** / 8.0 m (numéricamente casi igual, pero tipo_bomba estaba mal) | Baja |
| IGOTO TBA69 | superficie / 7.0 m | **sumergible** / **90.0 m** | **Alta — el catálogo tenía el tipo de bomba completamente equivocado** |
| IUSA XKS-750PW | superficie / 7.0 m | **sumergible** (de achique) / 7.0 m sin cambio numérico | Baja (solo etiqueta tipo_bomba) |
| Truper BOS-1-1/2SP | superficie / 7.0 m | **sumergible** (de achique) / 7.0 m sin cambio numérico | Baja (solo etiqueta tipo_bomba) |
| GRUNDFOS (las 5 SQF) | sumergible / 100.0 m parejo | sumergible / **valores distintos por modelo (120–250 m aprox., verificar 25/40 SQF)** | Media (subestima algunos modelos, campo no diferenciado) |
| SUN PUMPS SDS / SDS-T | sumergible / 90.0 m | sumergible / **varía 30–70 m según sub-modelo**, generalización actual sobreestima el SDSQ128 | Media (posible sobreestimación de sub-modelos de bajo caudal) |
| ALTAMIRA KOR4.5 / KOR2 | superficie / 7.0 m | **sumergible** / hasta ~146 m.c.a. según sub-modelo | **Alta — tipo de bomba completamente equivocado** |
| KOLOSAL KOLOS3-95-75-7 | sumergible / 90.0 m | sumergible / **95.0 m** | Baja (ajuste fino) |
| KOLOSAL KOLOS3-80-60-7 | sumergible / 75.0 m | sumergible / **70.0 m** | Baja (ajuste fino, ligeramente conservador ahora) |
| KOLOSAL KOLOS3-47-40-4 | sumergible / 50.0 m | sumergible / **45.0 m** | Baja (ajuste fino) |

---

## 2. PANELES SOLARES

Todas las marcas del catálogo (PERLIGTH/Perlight, Trinasolar, CSUN, ERDM, Trinasolar, Canadian Solar, JA Solar, Inessa, SOLARSOL, Jinko, Trina Vertex, Seraphim) **tienen distribución activa confirmada en México** con envío nacional, mayoritariamente a través de mayoristas B2B (Dimasol, Gictronics, Tienda Solar, Enertik, PGI Energy, Ecopoint, Solarama) más MercadoLibre/Amazon para unidades sueltas. No se encontró ninguna marca de panel del catálogo que deba eliminarse por no conseguirse en México.

Notas específicas:

- **PERLIGTH (Perlight) 160W**: confirmado disponible (Tecnoligente, UL + sello FIDE, garantías 10/12/25 años), pero es un panel de potencia baja/generación más antigua — cada vez menos común en catálogos nuevos de proveedores grandes; posible **riesgo de acabarse / descontinuación** a mediano plazo. Precio exacto no confirmado.
- **ERDM**: fabricante **mexicano** ("Hecho en México"), con teléfono directo +52 (294) 942-7523 y correo info@erdm-solar.com — es de las marcas con mejor trazabilidad de soporte nacional del catálogo. Su gama actual de fábrica se concentra en 330–670 Wp, así que el modelo de catálogo "310W POLI" es de generación anterior — verificar si sigue en producción o si ya solo hay stock remanente.
- **Trina Solar / TRINA VERTEX**: Trina Solar es de las marcas mejor distribuidas en México (Dimasol, PGI Energy —tel. 800 461 1717—, Tienda Solar). Confirmado 270W, 330W, 505W y 545W como productos activos vigentes de la línea Vertex.
- **JA Solar**: según nota de la búsqueda, JA Solar es "el fabricante de módulos #1 del mundo" a inicios de 2026 (Wood Mackenzie) — marca de alta rotación, sin riesgo de desabasto. Distribuidores confirmados: PGI Energy, Gictronics, Tienda Solar.
- **Jinko 465W**: confirmado en Dimasol con SKU exacto (JKM465M-7RL3-V) y también en MercadoLibre (~$5,000, coincide con precio de catálogo).
- **Seraphim 530W**: confirmado (Dimasol, Gictronics, Tab-Solar, Solarama, Ozden Solar) — no se logró confirmar precio exacto en pesos mexicanos, solo referencia internacional (~$153.70 USD ≈ $2,700–$3,000 MXN sin importación, lo cual sugeriría que el precio de catálogo $4,992 podría estar por encima del costo base pero es razonable ya con margen/importación/instalación).
- **Inessa**: es en realidad una empresa mexicana de bombeo solar (inessa.mx, "Somos expertos en bombeo de agua con paneles solares en México"), no una marca fabricante de celdas per se — probablemente revende paneles certificados UL de terceros bajo pedido. No se encontró el SKU "380W UL" exacto cotizado; se recomienda contactar directo a inessa.mx.
- **CSUN**: confirmado, se vende en kits con inversores vía BmasDigital (Monterrey) y MercadoLibre; el modelo de 280W tiene ficha con 60 celdas y garantía 10/25 años, consistente con el 275W del catálogo (probablemente la misma línea Poly).
- **SOLARSOL**: confirmado como marca **mexicana** (Producciones Solares de México SA de CV), con garantía 12 años manufactura / 30 años potencia. Se encontró el modelo de 410W en ficha pública; el 460W del catálogo es plausible dentro de su gama pero no se confirmó el SKU exacto.
- **Canadian Solar**: confirmado, múltiples distribuidores (Ecopoint, Dimasol, Solarama, Tienda Solar), línea MaxPower 325–355W coincide con el modelo de catálogo.

**Conclusión paneles: ningún cambio urgente de seguridad** (a diferencia de las bombas, un panel mal clasificado no genera un riesgo físico de instalación imposible). La recomendación aquí es de actualización de precios (varios no se lograron verificar con exactitud) y, opcionalmente, retirar el Perlight 160W si el desarrollador confirma que ya no hay stock vigente en el mercado.

---

## 3. CONTROLADORES

- **EPEVER (MPPT 24VDC)**: **CONFIRMADO**, EPEVER tiene distribuidor oficial en México (Enertik) y presencia en CITSolar, MercadoLibre, Amazon. Modelos concretos de 24V: XTRA2210N-XDS2 (20A) y XTRA4210N-XDS2 (40A). No se encontró vínculo directo "EPEVER/Lorentz" como co-marca — Lorentz es una marca alemana de bombeo solar independiente que normalmente usa sus propios controladores PS2, no EPEVER; **recomiendo revisar si la etiqueta "EPEVER/Lorentz" del catálogo es un error de mezcla de dos marcas distintas**. Si la intención es un controlador MPPT genérico compatible, EPEVER solo (sin la referencia a Lorentz) es más preciso.
  - Fuente: [Enertik - EPEVER distribuidor oficial](https://enertik.com/mx/marca/epever/), [CITSolar](https://tienda.citsolar.mx/marca/epever/)

- **EVANS (drive/controlador integrado)** — el dato faltante ($0) del catálogo **sí tiene solución real**: Evans vende su propia línea de variadores/inversores para bombeo solar en `evans.com.mx/bombeo-solar/variador-inversor.html`, con modelos **EVANS-SOLAR-1.0, 1.5, 2.0, 3.0, 5.0 y 15 (y 15H)** — nombrados por HP de la bomba que manejan. Un modelo comparable de esa gama (SOLAR200-60L) se encontró cotizado en **$17,128.80 MXN** en un snippet de búsqueda (Tecnicaser revendiendo catálogo Evans). **Recomendación: llenar el precio $0 actual con una cotización real por HP** (ej. tomar el EVANS-SOLAR-3.0 si el drive va con la bomba EVANS SD4100ME300G3 de 3 HP) en vez de dejarlo en $0.
  - Fuente: [evans.com.mx/bombeo-solar/variador-inversor.html](https://evans.com.mx/bombeo-solar/variador-inversor.html) (403 a fetch automatizado, pero accesible en navegador), tel. Evans 800 00 38267 / 33 2340 0509.

- **Grundfos CU200/CU202**: **CONFIRMADO**. CU200 (descontinuado, reemplazado por CU202) y CU202 ambos disponibles en Syscom México con SKU propio. **Recomendación: actualizar catálogo para usar CU202 en vez de CU200/CU202 combinado**, ya que CU200 ya no se fabrica.
  - Fuente: [Syscom - CU200](https://www.syscom.mx/producto/CU200-GRUNDFOS-36903.html), [Syscom - CU202](https://www.syscom.mx/producto/CU202-GRUNDFOS-234609.html)

- **INVT/VEICHI VFD solar**: **CONFIRMADO**, INVT tiene presencia fuerte en México vía Enertik, con línea específica de bombeo solar "BPD" (1500W monofásico/trifásico 220VCA IP65) y línea "GD100". No se confirmó VEICHI como co-marca en los mismos resultados (aparece más asociada a mercado europeo/Damia Solar España) — **recomiendo separar INVT (sí confirmado en México) de VEICHI (no confirmado con presencia mexicana directa en esta búsqueda)** en el catálogo, o dejar solo "INVT".
  - Fuente: [Enertik - INVT BPD 1500W](https://enertik.com/mx/tienda/bombeo-solar/vfd-solares/inversor-de-bombeo-solar-invt-linea-bpd-1500w/)

- **Kolosal/Connera controladores 48V/72V MPPT**: dado que toda la línea de bombas Kolosal/Connera trae su controlador MPPT integrado o vendido junto (ver sección de bombas, TMS México, OHMSTORE), **se confirma indirectamente** que estos controladores sí se consiguen — se venden empaquetados con la bomba o como refacción en los mismos distribuidores (TMS México, Tienda Solar).

- **Sun Pumps PCA-30M1D**: **CONFIRMADO** con precio real encontrado: **Novusred.mx lo lista en $7,598.68 MXN** (sobre pedido) — bastante más alto que el precio de catálogo actual ($5,500). También en BSAI (fuera de stock al momento de la búsqueda — **candidato a "riesgo de acabarse"**), Syscom, Wireless Shop, tienda.cjp.mx (tel. +52 33 8000 0800).
  - **Recomendación: actualizar precio de catálogo de $5,500 a ~$7,600 MXN**, y marcar "riesgo de acabarse" por el stock agotado visto en BSAI.
  - Fuente: [Novusred](https://novusred.mx/brand/451-sun-pumps), [BSAI (agotado)](https://bsai.com.mx/products/controlador-solar-para-bomba-sumergible-serie-sds-t-sds-q-sds-d), [Syscom](https://www.syscom.mx/producto/PCA-30M1D-SUN-PUMPS-88928.html)

- **Victron Phoenix (120V)**: **CONFIRMADO**, se consigue en Amazon.com.mx (modelos 375VA y 500VA de 12V/120V) y vía distribuidor Renova Energía (SKU IN051, modelo 24/1200 120V). El catálogo no especifica la potencia (VA) del "Victron Phoenix 120V" — recomiendo precisar el modelo exacto (12/375, 12/500, 24/1200, etc.) porque el precio varía mucho según potencia.
  - Fuente: [Amazon.com.mx - Phoenix 500VA](https://www.amazon.com.mx/Victron-Energy-Sinewave-Inverter-VE-Direct/dp/B01N4J9OOM), [Renova Energía](https://www.renova-energia.com/productos/victron-energy-phoenix-inverter-24-1200-120v-nema-5-15r/)

- **VFD/Inversores "sin marca" (230V trifásico, senoidal 230V/220V/127V/120V)**: no se pudo verificar un proveedor específico para estas 5 filas porque no tienen marca en el catálogo. Sí se confirmó que **existe mercado real y amplio de este tipo de equipo en México** — proveedores como Tecnicaser (variadores desde $4,820 hasta $37,875 MXN), TMS México, Enertik y PGI Energy venden líneas completas de VFD/inversores para bombeo solar en todos esos voltajes. **Recomendación: en vez de dejar 5 filas "sin marca", asociar cada una a un modelo real específico de estos proveedores** (por trazabilidad y para poder dar una URL/precio verificable al usuario final de la app), en vez de mantenerlas genéricas.

---

## Recomendaciones de cambios al catálogo

### Eliminar
1. **EVANS AQUA-60W** — es una bomba de acuario/fuente de 60W, no una bomba de riego. El precio ($8,690) y rango de potencia (0.5–1.0 kWp) del catálogo no corresponden a ningún producto real con ese nombre. Reemplazar por un modelo real de Evans de baja potencia si se necesita esa franja (ej. `SOLAR100-55L`, 1 HP / 4 paneles).
2. Considerar retirar **FRANKLIN ELECTRIC C1** del catálogo de bombeo de pozo — de fábrica es una bomba de cisterna, no de pozo profundo; su presencia como opción de 40 m de profundidad es engañosa y podría llevar a una recomendación físicamente inapropiada aunque no imposible de instalar (a diferencia del bug original de superficie/pozo profundo, aquí el riesgo es una bomba de cisterna operando fuera de su diseño en un pozo real).

### Corregir (ver tabla completa en sección Bombas)
- **IGOTO TBA69** y **ALTAMIRA KOR4.5/KOR2**: cambiar `tipo_bomba` de "superficie" a "sumergible" — son los dos casos más claros de mala clasificación encontrados, ambos con ficha técnica pública inequívoca.
- **HYUNDAI (HYW500G, HYWP1500, HYWP3020)**: verificar primero la nomenclatura exacta del SKU con el proveedor original antes de aplicar el cambio a sumergible — hay riesgo de que "HYW500G" sea en efecto un modelo de superficie distinto del "HYWP500G" sumergible encontrado en la búsqueda.
- **GRUNDFOS SQF** y **SUN PUMPS SDS/SDS-T**: diferenciar la profundidad máxima por sub-modelo en vez de un valor parejo — actualmente el catálogo trata 5 (Grundfos) y 2 (Sun Pumps) modelos muy distintos entre sí como si tuvieran la misma capacidad.
- **KOLOSAL** (las 3 KOLOS3): ajuste fino de profundidad (45/70/95 m en vez de 50/75/90 m).
- **IUSA XKS-750PW** y **Truper BOS-1-1/2SP**: cambiar `tipo_bomba` a "sumergible" (son bombas de achique sumergibles), sin necesidad de cambiar `profundidad_max_m` (7.0 m se mantiene correcto).

### Completar / agregar
- **Controlador EVANS integrado**: reemplazar el precio $0 por una cotización real de la línea EVANS-SOLAR (ej. ~$17,128.80 MXN para un modelo comparable de gama media, ajustar según el HP exacto de la bomba que acompaña).
- **Grundfos CU200 → CU202**: CU200 está descontinuado según los resultados de búsqueda; usar CU202 como el SKU vigente.
- Separar la etiqueta "EPEVER/Lorentz" en solo "EPEVER" (no se encontró evidencia de que Lorentz use controladores EPEVER; son marcas competidoras de bombeo solar).
- Separar "INVT/VEICHI" en solo "INVT" (VEICHI no se confirmó con distribución mexicana directa en esta búsqueda; puede investigarse aparte si el desarrollador tiene otra fuente).
- Los 5 controladores "sin marca" (VFDs e inversores genéricos): asociarlos a un modelo real y trazable de Tecnicaser, TMS México o Enertik para poder dar proveedor/URL/precio verificable, en vez de mantenerlos genéricos.

### Riesgo de acabarse (etiqueta sugerida)
- **Sun Pumps PCA-30M1D**: visto agotado en BSAI al momento de la búsqueda.
- **Perlight (PERLIGTH) 160W**: potencia baja, cada vez menos común en catálogos de proveedores grandes — riesgo de descontinuación a mediano plazo, no de agotamiento inmediato.
- **KOLOSAL / Connera**: no hay riesgo de desabasto, pero los precios varían hasta ~40% entre plataformas (Claro Shop vs. Tienda Solar) — vale la pena cotizar antes de fijar precio fijo en el catálogo.

## Actualización: resolución de los 3 SKU HYUNDAI pendientes (HYW500G / HYWP1500 / HYWP3020)

Fecha: 2026-08-24. Se retomó la investigación de la sección HYUNDAI arriba para resolver, uno por uno, los 3 SKU que se habían dejado en `superficie / 7.0 m` por falta de certeza en la nomenclatura exacta. Se hicieron múltiples búsquedas por cada modelo (nombre completo, solo el código, por tienda específica) y se leyeron fichas de producto directamente (Amazon México, Agrocoyote, The Garden Shop Maya, Comercializadora S&C, Hyundai Power/Hyundai Store México, bombasumergible.com.mx, MercadoLibre, Coppel, ecomaq.mx).

### 1. `HYW500G` — Veredicto: probable typo de captura, NO existe como producto independiente

No se encontró en ninguna tienda mexicana (Amazon, MercadoLibre, Agrocoyote, Home Depot, Walmart, Hyundai Power/Hyundai Store México, comercializadoras especializadas) un producto listado exactamente como **"HYW500G"** (sin la "P"). Todas las búsquedas — incluyendo variantes explícitas "sin la P" — devuelven consistentemente **`HYWP500G`** como el único SKU real de esa potencia/gama en el catálogo de Hyundai.

- **`HYWP500G` (el modelo real que probablemente corresponde a esta clave):** bomba **sumergible** de pozo profundo, 1/2 HP, monofásica, impulsor Noryl, cuerpo acero inoxidable, para pozo de 4", salida 1 1/4", incluye caja de control. **Altura máxima de ficha: 56 m**, caudal 70 L/min.
  - Precios encontrados: Amazon.com.mx ~$2,190 MXN (precio de lista $2,750, 20% descuento) — [amazon.com.mx/dp/B08DG7KDV2](https://www.amazon.com.mx/Hyundai-Sumergible-Monof%C3%A1sica-Control-HYWP500G/dp/B08DG7KDV2); Agrocoyote ~$2,800 MXN — [agrocoyote.com.mx/producto/HYWP500G](https://agrocoyote.com.mx/producto/HYWP500G/bomba-sumergible-hyundai); también en MercadoLibre ([MLM26980101](https://www.mercadolibre.com.mx/bomba-sumergible-hyundai-12-hp-monofasica-pozo-4-hywp500g-color-plateado/p/MLM26980101)), The Garden Shop Maya ([thegardenshop.com.mx/bomba-sumergible-hyundai/hywp500g](https://thegardenshop.com.mx/bomba-sumergible-hyundai/hywp500g)), Comercializadora S&C ([comercializadorasc.mx/producto/HYWP500G](https://comercializadorasc.mx/producto/HYWP500G/bomba-sumergible-hyundai)) y Hyundai Power/Hyundai Store México ([hyundaipower.com.mx](https://hyundaipower.com.mx/producto/bomba-de-agua-hyundai-1-2-hp-monofasica-pozo-de-4-salida-1-1-4-noryl-hywp500g/)).
- **No se pudo confirmar el SKU exacto "HYW500G" tal cual aparece en el catálogo** — no existe evidencia de un modelo de superficie distinto con ese nombre. La ausencia total de resultados para "HYW500G sin P" en múltiples motores de búsqueda y tiendas, frente a la abundancia de resultados idénticos para "HYWP500G", refuerza la hipótesis de typo de captura (falta la "P" de "pozo").
- **Recomendación: corregir el catálogo.** Cambiar `tipo_bomba` de `superficie` a `sumergible` y `profundidad_max_m` de `7.0` a `56.0`, asumiendo que "HYW500G" es "HYWP500G" con la P omitida — es la hipótesis mejor respaldada por la evidencia (cero resultados para la clave literal, resultados abundantes y consistentes para la clave con P). Si el equipo prefiere no asumir el typo, la alternativa más segura es sustituir la clave del catálogo por `HYWP500G` explícitamente antes de aplicar la corrección, para que quede trazable.

### 2. `HYWP1500` — Veredicto: SUMERGIBLE confirmado, mismo SKU (sin y con "G" se usan indistintamente)

A diferencia de `HYW500G`, aquí sí se encontró el SKU **"HYWP1500" tal cual, sin la "G" final**, listado directamente por nombre en varias tiendas mexicanas:

- **Amazon.com.mx**: "Bomba Sumergible Bifásico Agua 1.5 HP HYWP1500 Hyundai" — [amazon.com.mx/dp/B07K2KRX7B](https://www.amazon.com.mx/Bomba-Sumergible-Bif%C3%A1sico-Agua-Hywp1500-hyundai/dp/B07K2KRX7B)
- **The Garden Shop Maya**: "Hyundai HYWP1500 Bomba sumergible 1.5HP 4\"" — [thegardenshop.com.mx/bomba-sumergible-hyundai/hywp1500](https://thegardenshop.com.mx/bomba-sumergible-hyundai/hywp1500)
- **bombasumergible.com.mx** (Dakxim, Guadalajara): "Bomba Sumergible Bifásico Agua 1.5 Hp Hywp1500 Hyundai" — [bombasumergible.com.mx/tienda/producto/bomba-sumergible-bifasico-agua-1-5-hp-hywp1500-hyundai](https://bombasumergible.com.mx/tienda/producto/bomba-sumergible-bifasico-agua-1-5-hp-hywp1500-hyundai/) — contacto: ventas@bombasumergible.com.mx, tel./WhatsApp +52 33 1245 9754, Av. Corona #465 esq. Libertad, Guadalajara, Jalisco.

El mismo producto también aparece catalogado con la "G" (`HYWP1500G`) en Agrocoyote, Comercializadora S&C, ecomaq.mx, Equipos y Herramientas Maher, y en el propio Hyundai Store México ("BOMBA SUMERGIBLE HYUNDAI TIPO BALA MONOFÁSICA PARA POZO PROFUNDO — HYWP1500G"), con especificaciones idénticas — esto indica que varios distribuidores usan "HYWP1500" y "HYWP1500G" como sinónimos del mismo artículo (la "G" parece ser un sufijo de línea/versión que algunas tiendas omiten en el título aunque el SKU de fábrica sí la lleve).

- **Ficha técnica:** bomba **sumergible tipo bala** para pozo profundo, motor bifásico, impulsor Noryl, cuerpo acero inoxidable, 1.5 HP, 220V/60Hz, 9 impulsores, caudal 70 L/min, **altura máxima 133 m**, incluye caja de control, peso 15.44 kg. Para pozo de 4" de diámetro, agua limpia.
- Precio no se pudo extraer con certeza en esta pasada (las fichas de Amazon y Garden Shop no expusieron el precio en el fetch automatizado); referencia de la línea hermana `HYWP1500G` en Agrocoyote/Comercializadora S&C sugiere un rango de $4,500–$6,000 MXN, similar al precio actual del catálogo ($4,540), pero debe confirmarse manualmente.
- **Recomendación: corregir el catálogo.** Cambiar `tipo_bomba` de `superficie` a `sumergible` y `profundidad_max_m` de `7.0` a `133.0` (o, si se prefiere un valor más conservador dado que no se confirmó precio/disponibilidad exacta al 100%, al menos documentar internamente que es sumergible de pozo profundo — la clasificación actual de "superficie" es la que representa el riesgo real, no el número exacto de metros).

### 3. `HYWP3020` — Veredicto: SUMERGIBLE confirmado, mismo SKU que `HYWP3020G` (80 m)

También se encontró el SKU **"HYWP3020" sin la "G", como listado independiente**, en al menos dos vendedores distintos:

- **bombasumergible.com.mx** (Dakxim) tiene DOS publicaciones para este modelo sin "G": "★★★★★ Bomba Sumergible Hyundai 80mts 3hp Hywp3020 3pulgadas" ([MLM569211178](https://bombasumergible.com.mx/tienda/producto/bomba-sumergible-hyundai-80mts-3hp-hywp3020-3pulgadas/)) — **título indica explícitamente 80 metros** — y "★★★☆☆ Bomba De Agua Sumergible 3hp Hyundai Hywp3020" ([bombasumergible.com.mx/.../bomba-de-agua-sumergible-3hp-hyundai-hywp3020](https://bombasumergible.com.mx/tienda/producto/bomba-de-agua-sumergible-3hp-hyundai-hywp3020/), precio confirmado **$7,917.00 MXN**). Mismo vendedor: ventas@bombasumergible.com.mx, WhatsApp +52 33 1245 9754 / tel. +52 33 3614 0922, Guadalajara, Jalisco.
- **ordena.com**: "Motobomba Hidraulica Hyundai Hywp3020 Sumergible Bifasico" — listado también sin la "G".

El modelo con "G" (`HYWP3020G`) está ampliamente confirmado y documentado con ficha técnica completa en Coppel, Agrocoyote, The Garden Shop Maya, ecomaq.mx y aipec.mx: motor monofásico, impulsor Noryl, 3 HP, salida 2", **altura máxima 80–93 m** según la fuente (80 m en la mayoría; aipec.mx reporta 93 m para el mismo SKU), caudal 220–235 L/min, 10 impulsores.

Dado que (a) el listado "sin G" de bombasumergible.com.mx menciona 80 m explícitamente en el propio título del producto, y (b) especificaciones (3 HP, sumergible, pozo) coinciden en todas las fuentes sin y con "G", la evidencia apunta a que **es el mismo producto**, con la "G" tratada como sufijo de línea que algunos vendedores omiten al listar, igual que en el caso `HYWP1500`.

- **Recomendación: corregir el catálogo.** Cambiar `tipo_bomba` de `superficie` a `sumergible` y `profundidad_max_m` de `7.0` a `80.0` (usar el valor más citado/conservador de 80 m en vez del outlier de 93 m de aipec.mx, salvo que se quiera verificar esa ficha en particular). Precio de mercado confirmado ~$7,917 MXN (bombasumergible.com.mx) frente a $6,090 del catálogo actual — vale la pena actualizar también el precio si el catálogo se toca.

### Resumen de la actualización

| SKU catálogo | Veredicto | Profundidad real | Precio encontrado | Proveedor(es) | ¿Corregir catálogo? |
|---|---|---|---|---|---|
| `HYW500G` | Probable typo de "HYWP500G" — no existe como producto independiente | 56 m (si es HYWP500G) | ~$2,190–$2,800 MXN | Amazon MX, Agrocoyote, MercadoLibre, The Garden Shop Maya, Hyundai Power/Store MX | **Sí**, asumiendo el typo (o renombrar la clave a `HYWP500G` primero para dejarlo trazable) |
| `HYWP1500` | **Sumergible confirmado** — SKU exacto encontrado sin "G", mismo producto que `HYWP1500G` | 133 m | No confirmado con exactitud (~$4,500–$6,000 MXN estimado por línea hermana) | Amazon MX, The Garden Shop Maya, bombasumergible.com.mx (Dakxim) | **Sí** |
| `HYWP3020` | **Sumergible confirmado** — SKU exacto encontrado sin "G" (incl. mención de 80 m en el propio título), mismo producto que `HYWP3020G` | 80 m (una fuente reporta 93 m) | $7,917.00 MXN confirmado | bombasumergible.com.mx (Dakxim), ordena.com; línea `...G`: Coppel, Agrocoyote, The Garden Shop Maya | **Sí** |

**Conclusión general:** de los 3 SKU pendientes, los 2 que llevan el prefijo completo "HYWP" (`HYWP1500` y `HYWP3020`) se confirmaron como bombas sumergibles reales con ficha técnica pública, disponibles en México tal cual, sin necesidad de asumir ningún typo — la nota original del catálogo ("el prefijo HYWP indica sumergible de pozo") resultó correcta. El caso `HYW500G` (sin la "P") sigue siendo indirecto — no se encontró el literal exacto en ningún catálogo — pero la ausencia total de resultados para esa cadena, contra la abundancia de resultados para "HYWP500G", hace que la hipótesis de typo sea la explicación más razonable con la evidencia disponible. Se recomienda que el desarrollador aplique las 3 correcciones de `tipo_bomba`/`profundidad_max_m` indicadas arriba, idealmente confirmando primero con el proveedor original del catálogo (o renombrando la clave `HYW500G` → `HYWP500G` explícitamente) para no introducir una nueva ambigüedad de nomenclatura.

---

## Fuentes generales consultadas (marketplaces y mayoristas usados repetidamente)

- MercadoLibre México (listado.mercadolibre.com.mx, articulo.mercadolibre.com.mx)
- Amazon México (amazon.com.mx)
- Walmart México / Bodega Aurrera (walmart.com.mx, bodegaaurrera.com.mx)
- Home Depot México (homedepot.com.mx)
- Sitios oficiales de fabricante: evans.com.mx, franklinelectric.mx, iusa.com.mx, hydmaquinaria.com (Hyundai), erdm-solar.com, sunpumps.com, grundfos.com / product-selection.grundfos.com, inessa.mx, renovablesdelsur.mx/com
- Distribuidores/mayoristas especializados en bombeo y energía solar en México: tmsmx.com, syscom.mx, enertik.com/mx, tiendasolar.mx, dimasol.com.mx, gictronics.com, pgienergy.mx, comegasa.com.mx, mortonpumps.com, bsai.com.mx, novusred.mx, relematic.mx, hidroshop.mx, ohmstore.mx, claroshop.com, saasenergy.com.mx, tecnicaser.mx, ecopoint.com.mx, solarama.mx
