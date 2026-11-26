# Plan: bot de tiendas y sus pestañas (25-nov-2026, noche)

Pedido del usuario: el bot y sus pestañas (Catálogo/Candidatos). Lo demás (pastilla FPS, Avisos, Auditoría) lo lleva la otra sesión.

## Diagnóstico (verificado)
- Prod SÍ corre el bot: 340 pendientes, solo 48 con precio. «0 candidatos» en la captura = filtro «Solo con todos sus datos».
- Las búsquedas de paneles mueren por el límite duro de 180 s de Celery (`TimeLimitExceeded(180)`, 14:48 y 14:56). Causa: `except Exception` en scraping se traga `SoftTimeLimitExceeded`, y `RobotFileParser.read()` no tiene timeout.
- robots.txt de CDN con 401/403 => stdlib bloquea todo. RFC 9309 dice que 4xx = sin restricciones.
- La búsqueda por categoría usa `extraer_precio` (solo MXN con «$»). No usa divisas.py. `_a_float` rompe «0,24».
- Los listados (búsquedas de Amazon, categorías de turiego.es) se guardan como ficha o se tiran. Nunca se abren sus productos.
- Los PDF no se guardan. Un PDF escaneado pasa el filtro de «sin texto» (`"\n".join` es truthy).

## Decisiones
- Nada de topes a mano. La capacidad (resultados por motor, productos por listado, presupuesto de tiempo y tamaño de PDF) sale de la carga y la memoria del servidor, medidas en vivo.
- El tiempo de espera es por silencio (timeout de lectura entre bytes), no por duración total. Sin castigar a las tiendas lentas.
- Cuando se acaba el presupuesto, la tarea guarda el cursor y se vuelve a encolar sola. Ya no hay muerte a los 180 s.
- Se respeta robots.txt según RFC 9309.
- Precio en la moneda original + tipo de cambio + MXN. País de origen de la tienda.
- Fichas PDF guardadas en disco (`/var/lib/simdes/fichas`), comprimidas con pypdf + Pillow, en otra tarea.

## Frentes (programadores en paralelo, archivos disjuntos)
- A. Backend scraping: cliente.py, extractor.py, divisas.py, extraccion_specs.py, busqueda_abierta.py, tests.
- B. Backend tareas y datos: tasks.py, catalogo/models.py, migración, catalogo/routes.py (serializar y ruta de la ficha), catalogo/capacidad.py, catalogo/fichas.py, volumen en compose.
- C1. Terminal compartida: log-stream.jsx, terminal.jsx (copiar, sin vaciado brusco, alto fijo, rendimiento).
- C2. Panel del bot: BotTiendas.jsx, webhook-relay.jsx, lib/catalogo.js, FichaProductoExtra.jsx.
- C3. Revisión de candidatos: AdminCatalogo.jsx, JuntarCandidatos.jsx, TextoRecortado.jsx, lib/catalogoCampos.js.

## Punto de control
Estado 26-nov: los 5 frentes terminados y verificados. Falta el «hazlo» para desplegar (migración, imagen con volumen fichas_data, reiniciar worker).

## Ronda 2 (26-nov, pedido del usuario)
- Visor de PDF dentro de la app con pdf.js (build legacy por iOS 16), varios documentos por producto, con carga devl (C3).
- Diccionario único de unidades y sinónimos (es/en/pt), con los factores verificados contra pint. Juntar el mismo producto escrito distinto. Tiendas por producto según capacidad (A).
- Formas aprendidas de las correcciones: el bot las usa y quedan para revisión manual (aprobar/rechazar). Tabla candidato_documento. API del diccionario (B).
- El formulario de catálogo y candidatos dice qué unidad necesita el motor y qué campos usa el cálculo. Vista «Reglas del bot» con la revisión de las formas aprendidas (C4, falta el mapa del motor).
- Estado 26-nov 9 a.m.: ronda 2 terminada y verificada en vivo. Falta el «hazlo» para desplegar (2 migraciones, imagen con volumen fichas_data, reiniciar worker).
