# Plan: Anexo IV, Inteligencia Artificial (SCC-1012), entregas 1 a 3

Fuente de lo comprometido: `CICY/09_Noveno-Semestre_Dual-Residencia/02_Anexos/Noveno semestre/Anexo IV/ANEXO_IV_Planeacion_Final_Entrega_{1,2,3}.pdf` (fila «Inteligencia Artificial»).
Formato a seguir: `Evidencias desarrolladas (Entrega 1-2-3)/ANEXO_IV_Evidencias_Consolidadas_Pentesting_Forense.pdf` (secciones numeradas por entrega, figuras y tablas APA, índice con enlaces, sin rayas ni puntos medios).
Estado: PLANEADO, sin ejecutar (pedido del usuario, 29-nov-2026).

## Qué se entrega

Un solo documento `ANEXO_IV_Evidencias_Consolidadas_Inteligencia_Artificial.docx` y `.pdf`, con las tres entregas dentro, en `Anexo IV/Evidencias desarrolladas (Entrega 1-2-3)/`. Más el código en una rama de desarrollo (`feat/similitud-ia`) que se integra a `main` solo si el dictamen de la entrega 3 lo justifica.

| Entrega | Lo comprometido | Evidencia |
|---|---|---|
| 1. Análisis y fundamentación | PLN para comparar textos (corpus, palabras vacías, Jaccard, TF, IDF, TF-IDF, coseno) con ejemplos calculados a mano; análisis del procedimiento actual de revisión de candidatos y qué decisiones del técnico se pueden automatizar; corpus y preprocesamiento; criterios de factibilidad; tamaño de muestra (95 %, ±7 %); diagrama de la propuesta | Fundamentación con ejemplos de cálculo, diagrama del procedimiento y de la propuesta, tabla de corpus, cálculo del tamaño de muestra |
| 2. Desarrollo (rama) | Construir y preprocesar el corpus; Jaccard y TF-IDF con coseno; verificar contra los cálculos manuales; reglas que combinen similitud, specs extraídas y criterios de admisión; correr el bot hasta reunir la muestra | Módulo de similitud y clasificación, pruebas unitarias, registro del crecimiento de la muestra, tabla de resultados preliminares |
| 3. Validación y dictamen | Etiquetar la muestra con la decisión del técnico; dividir en ajuste y prueba; ajustar umbrales; precisión, exhaustividad, falsos positivos con IC 95 %; nivel de automatización (total, parcial o no factible); factibilidad de pgvector; decisión de integración | Tabla comparativa con IC, dictamen de automatización, dictamen de pgvector, informe de resultados y limitaciones, registro de la decisión de integración |

## Decisiones de diseño

- **Similitud sin dependencias nuevas.** Jaccard, TF, IDF, TF-IDF y coseno en Python puro con numpy (ya instalado). Nada de scikit-learn: el lock de pip lleva hashes y, además, escribirlo a mano es lo que la materia evalúa. Las pruebas repiten los ejemplos calculados a mano del documento, número por número.
- **Qué se clasifica.** Para cada candidato, tres decisiones que hoy toma la revisión: (a) ¿es equipo de riego solar del tipo que dice? (no es kit, listado ni accesorio); (b) ¿es el mismo producto que uno del catálogo? (duplicado o actualización); (c) ¿trae lo que el cálculo pide? (aprobable). La similitud de textos resuelve (a) y (b); (c) ya lo resuelven las reglas (`clasificar.py`, `completitud.py`, coherencia física).
- **Corpus congelado.** Una instantánea de producción (catálogo de 234 productos y 1,045 candidatos con decisión y motivo) exportada a CSV con su huella SHA-256, para que los números del anexo se puedan reproducir. Se toma DESPUÉS de que termine el completado del catálogo.
- **Etiquetas honestas.** Las 1,045 decisiones del 28 y 29 de noviembre las tomaron las reglas y la revisión fila por fila de Claude, no un técnico. Para que «etiquetado por el técnico» sea cierto: el técnico confirma una submuestra aleatoria estratificada y se mide el acuerdo (kappa de Cohen con IC 95 %). Si el acuerdo es alto, el resto se usa como etiqueta con esa limitación declarada; si no, el técnico etiqueta la muestra de prueba completa.
- **pgvector solo en local.** Prueba en un contenedor `pgvector/pgvector:pg16` aparte; nunca en producción. Se mide el tiempo de consulta del vecino más cercano frente a numpy en memoria, con el tamaño real del corpus y con uno sintético 10 y 100 veces mayor.
- **Gráficas y documento en el equipo local.** matplotlib y python-docx están en el host, no en el contenedor. Paleta verde del proyecto, como el anexo de pentest.

## Tareas

### Fase 0: datos listos (depende del completado del catálogo, en curso)
- [ ] **T0. Instantánea del corpus** (S). Script de solo lectura que exporta catálogo y candidatos (texto, tipo, tienda, país, decisión, motivo, specs) a CSV con SHA-256.
  - Acepta: los conteos cuadran con la base (234 y 1,045 o los que haya); la huella queda en el anexo.
  - Archivos: `backend/scripts/exportar_corpus_ia.py`.

### Fase 1: entrega 1 (puede empezar ya, no depende de la Fase 0 salvo los conteos finales)
- [ ] **T1. Fundamentación con cálculos a mano** (M). Cinco nombres reales de candidatos; tokenización, palabras vacías, Jaccard de un par, TF, IDF, TF-IDF y coseno, paso a paso en tablas.
  - Acepta: cada número es reproducible a mano y queda como caso de prueba de T4.
- [ ] **T2. Procedimiento actual y propuesta** (S). Diagrama del flujo bot, candidato, revisión, catálogo, y cuáles decisiones son automatizables; diagrama de la propuesta.
- [ ] **T3. Corpus, preprocesamiento y muestra** (S). Definición del corpus, normalización (acentos, unidades, códigos de modelo), criterios de factibilidad (umbrales de precisión y exhaustividad que harían factible la automatización, fijados ANTES de medir) y tamaño de muestra: n = 196 sin corrección, n ≈ 164 con corrección por población finita.
  - Acepta: los criterios de factibilidad quedan escritos antes de ver resultados.

### Checkpoint 1: revisión del usuario de la entrega 1.

### Fase 2: entrega 2 (rama `feat/similitud-ia`)
- [ ] **T4. Módulo de similitud** (S). `backend/app/scraping/similitud.py`: tokens, Jaccard, TF, IDF, TF-IDF, coseno, vecino más cercano. Pruebas con los números de T1.
- [ ] **T5. Clasificador** (M). `backend/app/scraping/clasificador_ia.py`: combina similitud con el catálogo, `clasificar.py` y `completitud.py`; devuelve decisión, puntaje y motivo. Umbrales como parámetros.
- [ ] **T6. Experimento preliminar** (M). `backend/scripts/experimento_ia.py` sobre la instantánea: resultados por tipo y origen (Península, nacional, extranjero), crecimiento de la muestra por fecha, tabla preliminar.

### Checkpoint 2: pruebas verdes, resultados preliminares revisados con el usuario.

### Fase 3: entrega 3
- [ ] **T7. Etiquetado del técnico** (S, requiere al usuario). Página o tabla para confirmar la submuestra; cálculo de kappa.
- [ ] **T8. Ajuste y prueba** (M). División estratificada ajuste/prueba; barrido de umbrales en ajuste; métricas en prueba con IC 95 % (Wilson); matriz de confusión; falsos positivos con ejemplos.
- [ ] **T9. pgvector** (S). Contenedor local, carga de vectores, índice, tiempos frente a numpy; dictamen.
- [ ] **T10. Dictamen e integración** (S). Nivel de automatización (la hipótesis del usuario: parcial, con supervisión humana en la aprobación; el bot descubre, filtra, completa datos, busca descuentos y actualizaciones) contrastado con los números; decisión de integrar o no la rama.
- [ ] **T11. Documento** (M). docx y pdf con el formato del consolidado de pentest; figuras verdes; índice con enlaces; revisión con las skills de redacción.

### Checkpoint final: el usuario revisa el documento antes de darlo por entregado.

## Evidencia que ya existe y entra al anexo

- La depuración del 28 y 29 de noviembre: de 254 candidatos que pasaban las reglas, 129 no eran lo que parecían (sostiene la supervisión humana).
- El completado del catálogo (29 de noviembre): reglas de extracción, candados de coherencia y los errores que la revisión humana atrapó (panel con la columna de otra potencia, descarga de 5" que era el pozo, página de marca como fuente). Es evidencia directa de dónde falla la automatización y por qué la revisión importa.

## Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Etiquetas sin técnico | Alto: invalida «revisó el técnico» | T7 con kappa; declararlo como limitación si aplica |
| Muestra desbalanceada (881 descartados contra 164 aprobados) | Medio: la exactitud engaña | Métricas por clase, precisión y exhaustividad, no exactitud sola |
| Fijar criterios después de ver resultados | Alto: sesgo | Criterios de factibilidad escritos en T3 |
| pgvector toca producción | Alto | Solo contenedor local |

## Preguntas abiertas

1. ¿Cuántas decisiones confirma el técnico (el usuario) en T7? Recomendación: 60 al azar, estratificadas por decisión y tipo (unos 20 minutos).
2. ¿Fecha de entrega del anexo?
