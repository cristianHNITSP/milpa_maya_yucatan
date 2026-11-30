# Retroalimentación para afinar el bot (de la revisión del técnico)

Casos reales que el técnico verificó a mano y el bot aún no entiende. Cada uno debe pasar a `backend/tests/fixtures/citas_reales.jsonl` (clase directa) cuando se afine el bot. El bot NO se lanza hasta que el usuario lo diga.

## Revisión del 29-nov-2026 (bombas 32, 33, 40, 42, 44, 45, 48)

| Frase real | Campo | Valor esperado | Regla que falta |
|---|---|---|---|
| «Altura máxima (m) Veinte» | carga_max_m | 20 | números escritos con letra (veinte, treinta y tres, un centenar de siete) |
| «Máxima velocidad (en altura recomendada min) 16 m3/h» | caudal_max_m3h | 16 | «velocidad» con unidad de caudal es caudal (mala traducción de *flow rate*) |
| «SQF 3A-10 4.500 Lts / hr.max Desde 25 hasta 70 Mts» | caudal_max_m3h | 4.5 | unidad «Lts / hr» y «hr.max» |
| «SQF 3A-10 … Desde 25 hasta 70 Mts» (columna «Rango de trabajo óptimo (Altura)») | carga_max_m | 70 | rango de altura de trabajo: se toma el máximo (decisión del técnico) |
| «Prevalencia máxima 51,8 metros» | carga_max_m | 51.8 | *prevalenza* (italiano) = carga; «Predominio 46 metros» es la nominal, NO la máxima |
| «Elevación máxima 70 metros (230 pies) Sumersión máxima 30 metros (100 pies)» | profundidad_max_m | 30 | «sumersión máxima» = profundidad de inmersión |
| «directa con la energía producida por un panel solar de 200W 24V» | fv_min_kwp / fv_max_kwp | 0.2 | «panel solar de N W» sin «recomienda» |
| «Voltaje doble: 12VCC / 24 VCC nominales» | alimentacion | «12/24 VDC» | VCC = VDC; doble voltaje |
| «Amperaje 4.0 máximo» + «24 VCC» | potencia_hp | 0.13 | potencia = V × A cuando no publican W ni HP (derivado, marcar el método) |
| «BOMBA CENTRIFUGA GRUNDFOS 1 HP 110V 1F» | tipo_motor | «AC monofásico» | «1F»/«monofásica» = AC monofásico; «3F»/«trifásica» = AC trifásico; «sin escobillas»/«brushless» = CD sin escobillas; «centrífuga»/«hidráulica» describen la BOMBA, no el motor |

## Criterios que dio el técnico
- Si la fuente da un rango de altura de trabajo, la carga máxima es el máximo del rango.
- Si la fuente da kWp de paneles y kW del motor, no se mezclan: kWp va al rango FV, kW a la potencia.
- Si el nombre de la tienda y la ficha discrepan en potencia, gana la página del producto (IUSA híbrida: 2.5 HP).

## Revisión del 29-nov-2026, paneles y accesorios

| Caso real | Qué salió mal | Regla que falta |
|---|---|---|
| Silicon Valen SV430: «con hasta el 87.40% de potencia hasta 30 años … eficiencia del 22%» | eficiencia_pct = 87.4 | «% de potencia hasta N años» / «garantía lineal» es GARANTÍA, nunca eficiencia; la eficiencia de panel vive entre 10 y 25 % (candado físico) |
| LLGCP 260 W: «ISC: 4,825A» | corriente_sc_a = 4825 | coma decimal: «4,825A» con unidad de corriente y 3 decimales es 4.825; candado: Isc de un panel < 25 A |
| Austa 410 W (eltejadosolar) | la tienda enlaza como ficha la Longi Hi-MO X6 LR5-54HTH (420-440 W) | criterio del técnico: si la tienda pone esa ficha en el producto, es su ficha. Tomar los datos mecánicos de la serie (1722×1134×30, 20.8 kg, 108 celdas); los eléctricos solo si la ficha tiene la columna de esa potencia |
| Seraphim «530 STC» (captura manual del 27-ago) | sus enlaces eran una página de categoría de Home Depot y un Seraphim de 550 W; parecía no existir | el producto SÍ existe (técnico): «530 STC» es la potencia, no el modelo. Buscar por marca + potencia («Seraphim 530W ficha técnica») cuando el modelo sea solo una cifra; la ficha real era Ficha-Tecnica-Seraphim-530w.pdf (SRP-530-BMA-HV) |
| Riel Aluminext NXT-RX (ficha PDF de pura imagen) | `guardar_ficha` descarta PDFs sin texto («sin texto legible») | con OCR disponible, un PDF de imagen es ficha válida: guardarlo si `%PDF` y el OCR da texto |
| Cinta Golden Tree: «presión de trabajo recomendada 0,7 - 1,0 bar» | (bien: 10.2 m) | rango de presión de trabajo: el técnico prefiere el máximo (conservador) |
| Riel: `diametro_interior_mm` NOT NULL en la base | relleno 1 mm en una estructura | el valor no aplica; la ficha ya lo oculta por material. Si se rehace la columna, que admita NULL en estructura |

## Del Anexo IV de IA (29-nov-2026)

| Caso real | Qué salió mal | Regla que falta |
|---|---|---|
| Candidato 1050 «Grundfos Pompe» / «Bomba autoaspirante Grundfos JP 4-54» frente al catálogo «GRUNDFOS» / «Bomba centrífuga autocebante JP 4-54» | la marca escrita distinto impidió comparar los códigos de modelo; no se reconoció como duplicado | normalizar la marca a su raíz conocida («Grundfos Pompe», «GRUNDFOS México» → grundfos) antes de comparar códigos |
| Aviso de duplicado | coseno TF-IDF ≥ 0.95 contra el catálogo previo: 16 de 16 aciertos en la prueba | mostrar «posible duplicado» en la revisión del candidato (no decide solo) |
| Aprobación automática | precisión 0.80 con 5 casos; no cumple 0.95 | la aprobación sigue siendo del técnico; el clasificador solo ordena la cola |
