# Dimensionamiento de Valladolid — informe de verificación

Réplica completa de la parcela demostrativa de la UNO de Valladolid con el
motor de SIMDES: milpa de maíz y calabaza (Kc ponderado 1.10), riego por
goteo, municipio 102.

Versión navegable con el mismo contenido:
[`dimensionamiento-valladolid.html`](./dimensionamiento-valladolid.html)

Generado el 2026-08-28 contra las migraciones `c60d8f21a495` … `f83b1d02c7e4`.

---

## 1. Desviación contra los CSV de origen

Comparación fila por fila de `LOGICA DE NEGOCIO Y BASE DE DATOS` contra la
base. Todos los pares, no una muestra.

| Serie | Pares | Idénticos | Error medio | Máximo | ¿La usa el motor? |
|---|---:|---:|---:|---:|---|
| Evaporación CONAGUA | 552 | **552** | 0.0000 | 0.0000 | no — solo el contraste |
| Irradiación INIFAP | 1 272 | **1 272** | 0.0000 | 0.0000 | no — referencia |
| Pozos CONAGUA | 224 | **224** | 0.0000 | 0.0000 | **sí** |
| Irradiación NASA POWER | 1 272 | 12 | 0.468 kWh/m² | 1.39 | **sí** |

Los tres archivos entregados se reproducen **exactamente**. La única
diferencia que queda no es un error nuestro sino otra fuente: el motor toma
la irradiación de NASA POWER, que difiere un 8.53 % de media de la de
INIFAP. Esa diferencia es estacional y se concentra en invierno; **en abril,
el mes crítico que manda el dimensionamiento, se separan 0.095 kWh/m²
(1.5 %)**, así que no cambia el resultado.

**Decisión recomendada:** quedarse con NASA. Se refresca sola cada mes
(tarea `sync_climatology_nasa_power`, día 1), es reproducible, y en los
meses que deciden el tamaño coincide con INIFAP. INIFAP queda como la
referencia para reproducir el informe original.

## 2. Los dos escenarios

Quince parámetros en `calculos.parametro`, editables desde el panel sin
desplegar. Los que difieren entre escenarios:

| Parámetro | Neutro (prudente) | Optimista (del estudio) |
|---|---:|---:|
| Lluvia efectiva | 0.50 | 0.90 |
| Pérdida por suciedad | 0.10 | 0.04 |
| Eficiencia de riego | la del método (0.90) | 1.00 |
| Velocidad máxima en tubería | 1.5 m/s | 2.0 m/s |
| Montaje por módulo | $1,400 | $900 |

En la API valen los dos nombres: `optimista` e `informe` llevan al del
estudio; `pesimista` y `prudente` al neutro. Antes pedir `optimista`
devolvía el neutro **en silencio**.

## 3. Contra el informe (diseño de 0.5 ha)

| Concepto | Informe | Neutro | Optimista | Δ neutro | Δ optimista |
|---|---:|---:|---:|---:|---:|
| Agua, m³/día | 14.00 | 22.74 | 17.67 | +62.4 % | +26.2 % |
| CDT, m | 45.98 | 43.41 | 43.10 | −5.6 % | −6.3 % |
| Paneles de 530 W | 3.21 | 4.49 | **3.25** | +40 % | **+1.2 %** |
| Redondeado | 4 | 5 | **4** | — | — |

### Lo que no se pudo reconciliar

Con los datos ya idénticos a los suyos, aplicando su método declarado
—evaporación menos precipitación— a abril salen **26.32 m³/día**, no 14.
Para llegar a su cifra hace falta un factor de **0.532** que el informe no
documenta.

La explicación más plausible es una **fracción mojada**: en goteo no se
humedece toda la superficie, y FAO-56 maneja 0.3–0.7 justamente para eso.
Si es eso, no es un error del informe sino un supuesto sin escribir — pero
cambia la lectura: nuestro modelo neutro está más cerca de aplicar el
método del informe al pie de la letra que su propia cifra publicada.

El parámetro existe (`parcela.fraccion_riego`) y **queda en 1.0**. Con
0.616 el neutro daría exactamente 14 m³/día. No se fijó: es criterio
agronómico sobre el marco de plantación de la milpa, no un ajuste para
hacer cuadrar un número.

## 4. Los cuatro sistemas

Todo sale de la base: precio de ficha verificada, tubería elegida por costo
total, montaje del parámetro del escenario.

| | 0.5 ha neutro | 0.5 ha optimista | 1600 m² neutro | 1600 m² optimista |
|---|---:|---:|---:|---:|
| Agua m³/día | 22.74 | 17.67 | 7.28 | 5.65 |
| CDT m | 43.41 | 43.10 | 43.02 | 42.85 |
| Potencia FV | 2.381 kWp | 1.722 kWp | 0.755 kWp | 0.548 kWp |
| Bomba | HYUNDAI HYWP1500 | HYWP1500 | HYWP500G | HYWP500G |
| Paneles | 5 × TRINA 505 W | 4 × TRINA 505 W | 2 × TRINA 505 W | 2 × TRINA 505 W |
| Área de panel | 11.94 m² | 9.56 m² | 4.78 m² | 4.78 m² |
| Peso | 131.5 kg | 105.2 kg | 52.6 kg | 52.6 kg |
| Controlador | Inversor 220 V | Inversor 220 V | EPEVER IP2000-21PLUS | EPEVER IP2000-21PLUS |
| Tubería | Amanco 2″ RD-26 ×4 | 2″ ×4 | Cresco 1½″ ×4 | 1½″ ×4 |
| **Bomba** | $4,540.00 | $4,540.00 | $2,682.00 | $2,682.00 |
| **Paneles** | $15,514.95 | $12,411.96 | $6,205.98 | $6,205.98 |
| **Controlador** | $6,500.00 | $6,500.00 | $4,500.00 | $4,500.00 |
| **Tubería** | $1,111.68 | $1,111.68 | sin precio | sin precio |
| **Montaje** | $7,000.00 | $3,600.00 | $2,800.00 | $1,800.00 |
| **TOTAL** | **$34,666.63** | **$28,163.64** | **$16,187.98** | **$15,187.98** |

Dos huecos declarados: el tubo de 1½″ no tiene precio verificado (los
totales de 1600 m² se quedan cortos en unos $620 estimados) y el inversor
de 220 V entra a $6,500 sin SKU confirmado. Los dos están marcados para que
el bot los complete; ninguno es un número inventado.

## 5. La tubería

Antes era un supuesto en el código —24 m de 2″, iguales para los 106
municipios, sin marca ni precio—. Ahora es un producto del catálogo, y el
diámetro se elige por costo completo:

| Diámetro (0.5 ha optimista) | Fricción | CDT | Tubo | Veredicto |
|---|---:|---:|---:|---|
| 1″ (el más barato) | 16.03 m | 58.81 m | $532 | peor |
| **2″** | **0.54 m** | **43.10 m** | $1,112 | **mejor** |

Quince metros de carga todos los días durante veinte años por ahorrarse
$580 una vez. Para media hectárea el sistema elige **2″**, que es lo que
instalaron en Valladolid — pero llegando ahí por costo y no por supuesto.

**El caudal no se guarda** en `catalogo.tuberia`, a propósito: una tubería
no tiene caudal máximo, tiene diámetro interior, y el caudal sale de la
velocidad que se acepte, que la decide el escenario.

## 6. Defectos corregidos

| Qué estaba mal | Efecto medido |
|---|---|
| El clima de la semilla no salía de los CSV (4 de 152 filas coincidían) | Kp del contraste 0.876 → 0.845, dentro del rango FAO |
| La tubería vivía en el código y ninguna parcela la declaraba | 106 municipios con la conducción de Valladolid |
| `escenario=optimista` caía al neutro en silencio | devolvía el prudente sin avisar |
| La bomba se elegía contra la potencia requerida, no la instalada | 1600 m²: $62,973 → $24,780 |
| El panel se elegía sin ver qué bomba dejaba entrar | 1600 m²: $59,605 → $15,188 |
| La fricción usaba el diámetro supuesto, no el que se compra | la subestimaba — el lado peligroso |
| El total omitía la tubería y el montaje | el presupuesto mentía por los dos lados |

## 7. Decisiones abiertas

- **La fracción mojada de la milpa.** Hoy en 1.0. Debería salir del marco
  de plantación y la separación de cintas.
- **Qué escenario proponerle a un agricultor.** Recomendado el neutro: pide
  un panel más y sobra un 24 % las horas observadas en campo, que es lo que
  se le pide a un modelo prudente cuando quien paga no puede quedarse corto.
- **Hueco de catálogo entre 0.6 y 0.8 kWp**: no hay bomba asequible en esa
  banda. El motor lo esquiva subiendo el arreglo, que es correcto, pero
  conviene dar de alta una sumergible chica.
- **Dos precios por confirmar:** el tubo de 1½″ y el SKU del inversor
  monofásico de 220 V con VEIKONG (Mérida, 999 913 5844).

## 8. Resuelto después de la primera versión de este informe

### La fracción mojada ya no se elige: se mide

Era el punto más delicado —con 0.616 el escenario neutro daría exactamente
los 14 m³/día del informe— y estaba como un número suelto. Un valor elegido
para que cuadre un resultado es un ajuste, no un supuesto.

Ahora sale de la geometría del riego, que se mide con cinta métrica:

    fw = ancho de la banda húmeda / separación entre cintas

`parcela.separacion_cintas_m` y `parcela.ancho_mojado_m` son las dos
columnas nuevas; `fraccion_riego` pasa a ser su consecuencia. El origen
viaja en la respuesta: `geometria`, `capturada` o `reposicion_total`.

**Lo que ahora se puede ir a verificar al campo:** el informe implica una
fracción de 0.532. Con una banda húmeda de 0.40 m —lo típico de una cinta
de bajo caudal en suelo kárstico— eso significa **cintas cada 0.75 m**.

| Separación | Banda | fw | Lectura |
|---:|---:|---:|---|
| 0.60 m | 0.40 m | 0.667 | el informe subestimaría |
| **0.75 m** | 0.40 m | **0.533** | **coincide con lo que implica el informe** |
| 1.20 m | 0.40 m | 0.333 | el informe sobrestimaría |

Ningún valor se fijó: las columnas entran vacías y el sistema sigue en
reposición total (1.0) hasta que alguien mida la parcela.

### Se ofrecen los dos escenarios, completos

La respuesta traía cuatro cifras del escenario contrario — servía para
decir «entre 4 y 5 paneles», no para cotizar el otro. Ahora `escenarios`
trae los dos enteros, cada uno con su selección de equipo y su costo
desglosado, para poner los dos presupuestos lado a lado y que el agricultor
elija.

| | Neutro | Optimista |
|---|---:|---:|
| Agua | 22.74 m³/d | 17.67 m³/d |
| Potencia | 2.381 kWp | 1.722 kWp |
| Paneles | 5 × TRINA 505 W | 4 × TRINA 505 W |
| **Total** | **$35,344.44** | **$28,841.45** |

**Recomendación:** presentar los dos y recomendar el **neutro**. Pide un
panel más y sobra un 24 % las horas observadas en campo, que es lo que se
le pide a un modelo prudente cuando quien paga no puede quedarse corto.
Pero la decisión es del agricultor y ahora tiene los dos números.

### Tres datos de catálogo confirmados

- **VEIKONG VFD500-20T00150-PV** — el inversor monofásico de 220 V que
  faltaba para las bombas de 1.5 HP: 2 HP / 1.5 kW, 200-400 VDC, 4 A,
  **$7,177.81**, 7 en existencia. Cierra el controlador que llevaba desde
  su alta sin modelo. Mostrador en Mérida, 999 913 5844.
- **KOLOS4-60-150-11** — la bomba que Valladolid instaló de verdad, que el
  plan pedía dar de alta desde la fase 6: **$11,882.13** en Tienda Solar.
  Su caudal sigue por confirmar (el fabricante no publica la curva).
- **KOLOS3-47-40-4** está 21 % más barata en Tienda Solar ($8,248.75 contra
  los $10,436.98 que traía). Se añadió la tienda sin pisar el precio.

### Lo que sigue pendiente

- **El tubo de PVC de 1½″ sigue sin precio verificado.** Plomerama lo tiene
  agotado, Termoplus no publica lista y los precios de DepotMX no son
  monótonos con el diámetro ($2,957 el de 1½″ contra $1,411 el de 2″), así
  que son de bulto o mal leídos y no se cargaron. El sistema lo estima por
  escala física y lo marca.
- **El hueco de catálogo entre 0.6 y 0.8 kWp.** El candidato más cercano es
  la Enertik Q4 50M de 400 W / 48 V, pero su sitio bloquea la lectura
  automática y no tengo su caudal ni su rango FV confirmados. No se dio de
  alta: una bomba sin rango FV pasaría todos los filtros por omisión, que
  es peor que no tenerla.

---

## 9. El presupuesto completo, ya con lo que faltaba

El informe de arriba cotizaba cinco renglones. Faltaba el riego mismo: la
`tuberia` que se cotizaba eran los 24 m de **conducción** del pozo a la
parcela, y dentro de la parcela no había nada.

### Los cuatro sistemas

| | 0.5 ha neutro | 0.5 ha optimista | 1600 m² neutro | 1600 m² optimista |
|---|---:|---:|---:|---:|
| Agua m³/día | 22.74 | 17.67 | 7.28 | 5.65 |
| CDT m | 43.41 | 43.10 | 43.66 | 43.26 |
| Potencia FV | 2.381 kWp | 1.722 kWp | 0.766 kWp | 0.553 kWp |
| Área de panel | 11.94 m² | 9.56 m² | 4.78 m² | 4.78 m² |
| Peso del arreglo | 131.5 kg | 105.2 kg | 52.6 kg | 52.6 kg |
| Bomba | HYUNDAI HYWP1500 | HYWP1500 | HYWP500G | HYWP500G |
| Paneles | 5 × TRINA 505 W | 4 × TRINA 505 W | 2 × TRINA 505 W | 2 × TRINA 505 W |
| Controlador | VEIKONG VFD500-20T00150-PV | ídem | EPEVER IP2000-21PLUS | ídem |
| Conducción | Amanco 2″ × 4 | 2″ × 4 | Cresco 1¼″ × 4 | 1¼″ × 4 |
| **Bomba** | $4,540.00 | $4,540.00 | $2,682.00 | $2,682.00 |
| **Paneles** | $15,514.95 | $12,411.96 | $6,205.98 | $6,205.98 |
| **Controlador** | $7,177.81 | $7,177.81 | $4,500.00 | $4,500.00 |
| **Conducción** | $1,111.68 | $1,111.68 | $519.60 | $519.60 |
| **Cinta de goteo** | $9,585.00 | $9,585.00 | $3,195.00 | $3,195.00 |
| **Montaje** | $7,000.00 | $3,600.00 | $2,800.00 | $1,800.00 |
| **TOTAL** | **$44,929.44** | **$35,231.45** | **$19,902.58** | **$18,902.58** |

Inclinación del arreglo: **15°** (neutro) / 20° (optimista). Yucatán está a
20-21° N y las estructuras comerciales se venden con 15, 20 o 30 grados
fijos, así que no es un número inventado: es un ángulo que se compra hecho.

### La tubería, que antes no existía como producto

Todo el catálogo de riego, con precio verificado y su tienda:

| Material | Producto | $/m o pieza | Tienda |
|---|---|---:|---|
| PVC RD-26 1″ | 25.0 mm | $22.19/m | Bedon |
| PVC RD-26 1¼″ | 31.75 mm | $21.65/m | Casa Myers |
| PVC RD-26 1½″ | 38.1 mm | $30.03/m | Casa Myers |
| PVC RD-26 2″ | 51.0 mm | $46.32/m | Casa Myers |
| PVC RD-26 3″ | 76.2 mm | $103.94/m | Casa Myers |
| PVC RD-26 4″ | 101.6 mm | $175.26/m | Casa Myers |
| Poliducto 1″ | rollo 100 m | $17.84/m | Torke |
| Cinta de goteo | Bluedrip 3 050 m | $1.05/m | Ferrepat |
| Aspersor | Truper ASP-3/4BR | $305.00 | El Ferretero, Mundo Tool, Home Depot |
| Aspersor | Truper ASP-1BR | $512.50 | El Ferretero, Home Depot |
| Estructura | Riel Aluminex 4.2 m | $36.00 USD | CITSolar |

**11 de 11 productos activos con precio verificado.** El riel se publica en
dólares y así se guarda, con su moneda en el enlace: no se convierte a un
tipo de cambio que nadie ha fijado.

Un precio se rechazó **con prueba**: DepotMX lista el PVC de 1½″ a
$2,957.83 y su propia ficha dice que pesa 4.8 kg — son $616 por kilo de PVC
cuando el material va a ~$55. No es diferencia de tienda, el número está
mal. Queda documentado en la migración para que nadie lo cargue mañana
creyendo que encontró una fuente.

### Aspersión

Le faltaba todo: el reparto elegía cualquier producto de cinta sin mirar el
método, así que una propuesta de aspersión venía con 6 667 m de cinta de
goteo. Ahora los emisores se describen por lo que entregan —`caudal_lph` y
`alcance_m`— y el conteo sale de geometría:

    marco = alcance × 2 × traslape     →   piezas = superficie / marco²

El caudal y el alcance **dependen de la presión**: el ASP-3/4BR va de
1 300 L/h y 10 m a 30 PSI hasta 2 550 y 14 m a 90. Se guardan los valores a
**42.6 PSI** —los 30 m de columna que declara `metodo_riego.aspersion`—
interpolados, y la fuente lo dice.

### Los tres errores de la misma familia

El motor tenía, en tres lugares distintos, el mismo defecto: optimizar una
pieza sin mirar lo que le hace a la de al lado.

| Dónde | Qué elegía mal | Costo del error |
|---|---|---:|
| Bomba contra potencia requerida, no instalada | GRUNDFOS de 9 m³/h para un sistema de 1.4 | $62,973 → $24,780 |
| Panel sin ver qué bomba deja entrar | el módulo barato forzaba la bomba cara | $59,605 → $15,188 |
| Aspersor de mayor alcance | llegar más lejos es tragar más agua | $12,300 → $9,150 |

Los tres tienen prueba de regresión.

### Alcance del sistema

Cultivos activos: **maíz, frijol y calabaza**. Métodos: **goteo y
aspersión**. Los demás desactivados, no borrados. El mecate (20 × 20 m)
entró como parámetro: media hectárea son 12.5 mecates y la parcela de
Valladolid, 4.

### Dónde viven los datos

`backend/app/data/` — el gemelo del `pages/data/` del frontend — con la
regla escrita: **si alguien podría querer cambiarlo sin tocar código, va a
la base, no ahí**. Solo quedan física (`fisica.py`), respaldos de último
recurso (`riego.py`) y umbrales de operación del software
(`operacion.py`). Precedencia siempre: parcela > tabla de parámetros >
código.

### Lo que sigue abierto

- **Medir la parcela**: separación entre cintas y ancho de banda húmeda.
  Son dos números y una cinta métrica, y cierran la última discrepancia
  grande con el informe.
- **Los cuatro Solarever sin precio**: Solarever no publica lista y PGI ya
  no lista la marca.
- **El caudal de la KOLOS4-60-150-11**: Connera no publica la curva.
- **Estructura solo en línea**: no se halló mostrador en Mérida.
- **Poliducto de 2″ retirado**: las dos URLs de Torke dan 404.
