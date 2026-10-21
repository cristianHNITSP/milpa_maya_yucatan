"""Texto del documento de requisitos e infraestructura, en el formato IK.
Mismo contenido que docs/requisitos-e-infraestructura.md, con las tablas y
los dos gráficos como imágenes reales en vez de bloques ```mermaid (Word no
los interpreta)."""
from pathlib import Path

AQUI = Path(__file__).parent


def escribir(m):
    # ── 1 ────────────────────────────────────────────────────────────────
    m.capitulo("Resumen ejecutivo")
    m.parrafo("**Fecha del corte: 15 de septiembre de 2026.** Todos los precios de este "
              "documento se verificaron ese día contra las páginas oficiales de cada "
              "proveedor (o, donde la página oficial no publicaba el dato, contra "
              "rastreadores de precios de terceros — se marca cada caso). Los precios "
              "en la nube cambian sin aviso: antes de comprometer presupuesto, confirma "
              "la cifra en la calculadora oficial del proveedor.")
    m.nota("Tipo de cambio usado en las columnas en pesos: 1 USD ≈ 17.15 MXN "
           "(promedio de mercado, 15 de septiembre de 2026 — fluctúa a diario, "
           "úsalo solo como referencia).")
    m.lista([
        "**Cliente (navegador o app):** el sistema ya se autoajusta al aparato "
        "(`capacidadDispositivo.js`), pero necesita **WebGL2** sí o sí (mapa en 3D "
        "con MapLibre GL + Three.js) y funciona razonablemente desde **2 GB de RAM / "
        "2 núcleos**; para la experiencia completa en 3D el propio motor de la app "
        "apunta a **8 GB / 4 núcleos**.",
        "**Servidor (hoy):** un solo droplet de DigitalOcean, **2 vCPU / 4 GB RAM / "
        "80 GB SSD** en Nueva York (NYC1), con los 10 contenedores del stack. Medido "
        "en vivo: **~350 MB de RAM en operación normal**, con picos de **~600 MB** al "
        "generar 4 documentos PDF a la vez — ese pico ya roza el límite que "
        "`docker-compose.prod.yml` le puso al worker (768 MB), y el droplet solo tiene "
        "2 vCPU, así que **hoy el sistema solo puede generar ~2 documentos en paralelo** "
        "antes de que el resto se encole.",
        "**Para el piloto actual** (parcelas medidas: de 19 a 645 celdas, base de datos "
        "completa en 261 MB), el droplet de 4 GB alcanza con margen.",
        "**El primer cuello de botella no es CPU ni RAM: es disco.** Los datos del mapa "
        "pesan **~493 MB** ya recortados en PMTiles — y los archivos de origen sin "
        "recortar pesan **más de 20 GB**. Esos archivos de origen no deben vivir en el "
        "mismo droplet que atiende usuarios.",
        "**Recomendación corta:** DigitalOcean sigue siendo la opción más simple para "
        "este stack. Hetzner es notablemente más barato por el mismo cómputo si se "
        "acepta menos pulido operativo. AWS solo compensa su complejidad cuando el "
        "equipo ya vive en AWS o necesita sus servicios administrados particulares.",
    ])

    # ── 2 ────────────────────────────────────────────────────────────────
    m.capitulo("Requisitos mínimos del cliente")
    m.seccion("Navegador / web")
    m.tabla(["", "Mínimo", "Recomendado"], [
        ["RAM del dispositivo", "2 GB (navigator.deviceMemory ≈ 2)", "8 GB o más"],
        ["Núcleos de CPU", "2", "4 u 8"],
        ["GPU / gráficos", "WebGL2 obligatorio (MapLibre GL 5.24 + Three.js 0.185)",
         "GPU dedicada o integrada reciente"],
        ["Navegador", "Chrome/Edge/Firefox/Safari con WebGL2 (~3 años)", "Última versión estable"],
        ["Heap de JS en uso", "—", "40–80 MB, según la pantalla"],
        ["Datos transferidos, 1ª visita", "—", "22–45 MB por sesión (se cachea después)"],
    ], [42, 74, 70])
    m.parrafo("El propio código del cliente clasifica el aparato en una escala de 0 a "
              "1 —`CAPACIDAD` en `capacidadDispositivo.js`— donde **2 núcleos + 2 GB = 0** "
              "(el piso: menos densidad de árboles, menos chunks a la vez, caché más chica) "
              "y **8 núcleos + 8 GB = 1** (el techo: todo al máximo). No hay un mínimo "
              "«duro» que bloquee la entrada —el sistema se degrada solo— pero por debajo "
              "de 2 GB de RAM el navegador puede matar la pestaña antes de que la app "
              "llegue a degradarse por sí sola.")

    m.seccion("App móvil (Android / iOS, vía Capacitor)")
    m.tabla(["", "Mínimo declarado en el proyecto"], [
        ["Android", "minSdkVersion 24 → Android 7.0 (Nougat) o superior"],
        ["iOS", "IPHONEOS_DEPLOYMENT_TARGET 15.0 → iOS 15 o superior"],
        ["Capacitor / Ionic", "Capacitor 8.3, Ionic React 8.8, React 19.2"],
    ], [55, 131])
    m.parrafo("Mismo requisito de WebGL2 que la web: es el mismo código, empaquetado en "
              "un WebView.")

    # ── 3 ────────────────────────────────────────────────────────────────
    m.capitulo("Lo que el propio sistema midió, en vivo")
    m.parrafo("Medido el 14–15 de septiembre de 2026 contra la instancia real —no una "
              "estimación de laboratorio.")

    m.seccion("Contenedores, en reposo")
    m.tabla(["Contenedor", "RAM en uso", "Límite en producción"], [
        ["simdes-api (Flask + Gunicorn, 4 workers)", "188 MB", "1024 MB"],
        ["simdes-worker (Celery)", "22 MB → 596 MB con 4 PDF a la vez", "768 MB"],
        ["simdes-beat (planificador)", "10 MB", "256 MB"],
        ["simdes-db (Postgres + PostGIS)", "25 MB → 74 MB bajo carga", "1536 MB"],
        ["simdes-redis", "5 MB", "256 MB"],
        ["simdes-frontend (Nginx + build estático)", "123 MB", "128 MB"],
        ["simdes-nginx (borde)", "—", "128 MB"],
    ], [76, 66, 44])
    m.nota("Suma de límites de producción ≈ 4.0 GB — el droplet actual de 4 GB es del "
           "tamaño justo del techo teórico si todo se saturara a la vez. En la práctica "
           "nunca pasa, pero deja poco margen de sorpresa.")

    m.seccion("Cálculo y generación de documentos")
    m.tabla(["Operación", "Parcela pequeña (19–48 celdas)", "Parcela grande (645 celdas)"], [
        ["Calcular el dimensionamiento", "0.0–0.4 s", "1.16 s (mediana de 3 corridas)"],
        ["Traer el detalle de una zona", "< 0.1 s", "0.04 s, 312 KB"],
        ["Traer el horario de riego", "< 0.1 s", "0.05 s, 288 KB"],
        ["Generar un documento PDF", "6 s por documento", "6 s por documento"],
        ["4 documentos a la vez", "—", "596 MB de RAM, 301 % de CPU: satura los 2 vCPU"],
    ], [58, 62, 66])
    m.parrafo("La base de datos completa pesa **261 MB**; las tablas más grandes son "
              "`proyecto_dimensionamiento` (129 MB) y `denue_negocio` (negocios, 97 MB). "
              "Crece de forma predecible con el número de proyectos guardados, no con el "
              "tráfico.")

    m.seccion("Datos del mapa (archivos estáticos, no base de datos)")
    m.tabla(["Capa", "Tamaño servido (PMTiles)"], [
        ["Dosel / vegetación", "216 MB"], ["Edificios (ciudad 3D)", "154 MB"],
        ["Relieve (DEM, 15 m)", "48.6 MB"], ["Uso de suelo", "37.8 MB"],
        ["Calles", "14.6 MB"], ["Negocios (DENUE)", "11.4 MB"],
        ["Humedales", "7.9 MB"], ["Agua", "2.2 MB"],
        ["**Total servido**", "**≈ 493 MB**"],
    ], [110, 76])
    m.parrafo("Los archivos de **origen** (antes de recortarlos a PMTiles) pesan mucho "
              "más: el TIFF de dosel sin comprimir son 7.9 GB, el de uso de suelo 7.1 GB, "
              "el DEM 1.9 GB — **más de 20 GB en total**. Sirven para regenerar las capas "
              "si cambia el criterio de recorte; no tienen por qué vivir en el droplet "
              "que atiende usuarios, y hoy sí viven ahí. Es el primer punto a mover a "
              "almacenamiento de objetos (Spaces, S3) cuando el disco empiece a apretar.")

    # ── 4 ────────────────────────────────────────────────────────────────
    m.capitulo("Comparativa de proveedores")
    m.parrafo("15 de septiembre de 2026.")

    m.seccion("DigitalOcean — Droplets Básicos «Regular» (precio oficial)")
    m.tabla(["RAM", "vCPU", "SSD", "Transferencia", "USD/mes", "MXN/mes aprox."], [
        ["1 GB", "1", "25 GB", "1,000 GiB", "$6.00", "$103"],
        ["2 GB", "1", "50 GB", "2,000 GiB", "$12.00", "$206"],
        ["4 GB", "2", "80 GB", "4,000 GiB", "$24.00", "$412"],
        ["8 GB", "4", "160 GB", "5,000 GiB", "$48.00", "$823"],
        ["16 GB", "8", "320 GB", "6,000 GiB", "$96.00", "$1,646"],
    ], [22, 16, 22, 30, 26, 30])
    m.parrafo("**El droplet actual** (`debian-s-2vcpu-4gb-amd-nyc1`) es la variante "
              "**Premium AMD** de 4 GB, no la «Regular» de la tabla de arriba —tiene "
              "mejor CPU por núcleo. La propia página de precios de DigitalOcean ya no "
              "publica una tabla aparte para Premium AMD Básico; dos rastreadores de "
              "precios independientes la estiman entre **$26 y $28 USD/mes** "
              "(~$446–$480 MXN) para esa combinación exacta. Confírmalo en el panel de "
              "facturación de DigitalOcean —es la cifra que menos certeza tiene de todo "
              "este documento, precisamente porque no está en la página oficial.")
    m.nota("Excedente de transferencia: $0.01 USD/GiB, agrupado entre todos los droplets "
           "de la cuenta. Entrada de datos siempre gratis.")
    m.subtitulo("Servicios administrados que ya calzan con este stack")
    m.tabla(["Servicio", "Plan más chico", "Precio"], [
        ["Postgres administrado", "1 GB RAM / 1 vCPU, 10–30 GB de disco",
         "$15.15 USD/mes ($260 MXN) + $0.215/GiB extra"],
        ["Redis/Valkey administrado", "1 GB RAM / 1 vCPU, 10 GB de disco", "$15.00 USD/mes ($257 MXN)"],
        ["Spaces (S3 + CDN)", "250 GiB + 1 TiB de transferencia",
         "$5.00 USD/mes ($86 MXN); extra a $0.02/GiB y $0.01/GiB"],
        ["Respaldos del droplet", "—", "20 % (semanal) o 30 % (diario) del precio del droplet"],
    ], [44, 62, 80])
    m.parrafo("Spaces es, hoy mismo, el destino obvio para los 20 GB de TIFF de origen: "
              "por $5/mes sobra espacio y transferencia para sacarlos del droplet sin "
              "tocar nada del código (ya es compatible con S3).")

    m.seccion("AWS")
    m.parrafo("AWS no tiene un equivalente uno a uno de «droplet»: hay que elegir entre "
              "**Lightsail** (más parecido a un droplet, todo incluido) o **EC2 armado a "
              "mano** (más piezas, más control, factura más impredecible).")
    m.subtitulo("Lightsail — instancias Linux, todo incluido (precio oficial)")
    m.tabla(["RAM", "vCPU", "SSD", "Transferencia", "USD/mes", "MXN/mes"], [
        ["0.5 GB", "2", "20 GB", "1 TB", "$5.00", "$86"],
        ["1 GB", "2", "40 GB", "2 TB", "$7.00", "$120"],
        ["2 GB", "2", "60 GB", "3 TB", "$12.00", "$206"],
        ["4 GB", "2", "80 GB", "4 TB", "$24.00", "$412"],
        ["8 GB", "2", "160 GB", "5 TB", "$44.00", "$755"],
        ["16 GB", "4", "320 GB", "6 TB", "$84.00", "$1,441"],
    ], [22, 16, 22, 26, 24, 36])
    m.parrafo("Excedente de transferencia (fuera de EE. UU. puede variar): **$0.09 "
              "USD/GB** — 9 veces más caro que el excedente de DigitalOcean. Base de "
              "datos Postgres administrada de Lightsail, el plan más chico: **$15 "
              "USD/mes** (1 GB RAM / 1 núcleo / 40 GB SSD).")
    m.subtitulo("EC2 + EBS + RDS, armado a mano (para comparar «AWS nativo»)")
    m.tabla(["Pieza", "Especificación", "USD/mes"], [
        ["Cómputo: t4g.medium (Graviton, us-east-1)", "2 vCPU / 4 GiB", "$24.53"],
        ["Disco: EBS gp3, 80 GB", "$0.08/GB", "$6.40"],
        ["Transferencia saliente (excedente)", "—", "$0.09/GB"],
        ["RDS Postgres db.t4g.micro (opcional)", "2 vCPU / 1 GiB, solo cómputo", "$11.68"],
        ["**Total sin RDS** (self-host, como hoy)", "", "**≈ $31 USD/mes ($532 MXN)**"],
        ["**Total con RDS administrado**", "", "**≈ $45 USD/mes ($772 MXN)**"],
    ], [92, 60, 34])
    m.parrafo("AWS no incluye el disco en el precio de cómputo (a diferencia de "
              "DigitalOcean, Lightsail y Hetzner) y cobra la salida de datos por separado "
              "desde el primer GB —con un mapa que transfiere 22–45 MB por sesión y capas "
              "PMTiles de cientos de MB, ese cobro por transferencia es el que más se "
              "puede disparar sin avisar.")

    m.seccion("Hetzner (más barato, con matices)")
    m.parrafo("No estaba en el stack actual, pero es la referencia obligada de precio en "
              "2026: **CX22, 2 vCPU compartidas / 4 GB RAM / 40 GB SSD NVMe / 20 TB de "
              "transferencia incluida — €3.79/mes (≈ $4.59 USD, ≈ $79 MXN)**. Tiene "
              "ubicación en EE. UU. (Ashburn, Virginia), con latencia razonable hacia "
              "México.")
    m.nota("El matiz: Hetzner subió precios hasta 3.1× en junio de 2026 en algunos "
           "planes —la volatilidad de precio es mayor que en DigitalOcean, y su soporte, "
           "sus servicios administrados y su integración con lo que ya tienes montado "
           "(Spaces, backups con un clic) son menos maduros. Es la opción correcta si el "
           "presupuesto manda por encima de todo y el equipo puede operar la parte que "
           "DigitalOcean hoy resuelve por ti.")

    m.seccion("Comparación visual")
    m.figura(str(AQUI / "grafico_costos.png"),
             pie="Misma clase, 2 vCPU / 4 GB RAM. La barra azul es el droplet en uso hoy.")

    # ── 5 ────────────────────────────────────────────────────────────────
    m.capitulo("Recomendación por cantidad de usuarios")
    m.parrafo("Se asume el patrón de uso ya medido: sesiones de mapa con 22–45 MB de "
              "transferencia, cálculos de 0.3–1.2 s, y documentos PDF de 6 s cada uno que "
              "saturan CPU cuando se piden varios a la vez. La concurrencia real "
              "(usuarios *al mismo tiempo*) suele ser un 5–10 % del total mensual en una "
              "app de este tipo —agrícola, de uso esporádico.")
    m.tabla(["Usuarios/mes", "Concurrencia", "Servidor sugerido", "USD/mes", "MXN/mes"], [
        ["Hasta ~30 (piloto)", "1–3 a la vez", "El droplet actual, 2 vCPU / 4 GB", "$27–28", "~$470"],
        ["~30–150", "3–15 a la vez", "DO Premium AMD 8 GB / 4 vCPU", "~$54", "~$926"],
        ["~150–500", "15–50 a la vez", "API+DB 8 GB + worker Celery aparte (4 GB) "
         "+ Postgres administrado", "~$70–90", "~$1,200–1,540"],
        ["500+", "50+ a la vez", "Réplica de lectura, varios droplets de API tras "
         "balanceador, worker aparte", "a medida", "—"],
    ], [34, 26, 78, 24, 24])
    m.parrafo("A 500+ usuarios el diseño de una sola base de datos y un solo worker deja "
              "de alcanzar sin importar el proveedor: ahí ya no se compara precio de "
              "droplet, se arma presupuesto por pieza con la calculadora oficial.")
    m.figura(str(AQUI / "diagrama_decision.png"))

    # ── 6 ────────────────────────────────────────────────────────────────
    m.capitulo("Qué vigilar antes de escalar")
    m.pasos([
        "**Concurrencia de Celery = núcleos del droplet.** El worker no tiene un límite "
        "de concurrencia fijado en el código; toma por defecto el número de vCPU de la "
        "máquina donde corre. Con 2 vCPU eso son 2 documentos en paralelo antes de "
        "encolar —es la primera señal de que hace falta más CPU, no más RAM.",
        "**Los TIFF de origen (20+ GB) no deberían vivir en el droplet de producción.** "
        "Es la ganancia más barata y más inmediata de este documento: muévelos a Spaces "
        "(u otro S3) y el droplet actual gana meses de margen de disco sin gastar un "
        "peso más en cómputo.",
        "**El bundle de JavaScript del frontend pesa 4.37 MB sin comprimir** (1.15 MB "
        "con gzip) en un solo archivo —Vite ya avisa al compilar que conviene dividirlo "
        "en partes más chicas. No es un problema de servidor, es tiempo de carga en el "
        "cliente, y empeora en conexiones rurales lentas —justo el contexto de esta app.",
        "**La base de datos crece con los proyectos guardados, no con las visitas.** A "
        "261 MB para el piloto, no es la variable que va a obligar a subir de plan "
        "primero —el CPU del worker lo será antes.",
    ])

    # ── 7 ────────────────────────────────────────────────────────────────
    m.capitulo("Fuentes")
    m.parrafo("Todas verificadas el 15 de septiembre de 2026.")
    m.lista([
        "DigitalOcean, tabla oficial de Droplets Básicos — digitalocean.com/pricing/droplets",
        "DigitalOcean, documentación de precios (facturación por segundo desde el 1 de "
        "enero de 2026, respaldos) — docs.digitalocean.com/products/droplets/details/pricing",
        "Estimado de precio Premium AMD 4 GB (rastreador de terceros) — "
        "pcr.cloud-mercato.com/providers/digitalocean/flavors/s-2vcpu-4gb-amd",
        "Segundo estimado de precio Premium AMD (rastreador de terceros, 1 de mayo de "
        "2026) — infratally.com/articles/digitalocean-droplet-pricing-guide-2026",
        "DigitalOcean, Bases de Datos Administradas — digitalocean.com/pricing/managed-databases",
        "DigitalOcean, Spaces — digitalocean.com/pricing/spaces-object-storage",
        "AWS Lightsail, precios oficiales — aws.amazon.com/lightsail/pricing",
        "AWS EC2, t4g.medium bajo demanda, us-east-1, dato del 8 de septiembre de 2026 "
        "(rastreador de terceros sobre precios públicos de AWS) — "
        "economize.cloud/resources/aws/pricing/ec2/t4g.medium",
        "AWS RDS, db.t4g.micro Postgres, us-east-1 (rastreador de terceros) — "
        "infratally.com/articles/aws-rds-pricing-explained-2026",
        "AWS EBS, precio de gp3 y transferencia saliente (rastreador de terceros) — "
        "cloudzero.com/blog/ebs-pricing",
        "Hetzner Cloud, plan CX22 y aumento de precios de junio 2026 — "
        "hetzner.com/pressroom/new-cx-plans · northflank.com/blog/hetzner-cloud-price-increases",
        "Tipo de cambio USD→MXN, 15 de septiembre de 2026 (mercado, fluctúa a diario) — "
        "investing.com/currencies/usd-mxn · xe.com",
        "Todas las cifras de la sección 3 salen de medir en vivo el stack de este "
        "repositorio el 14–15 de septiembre de 2026: docker stats, consultas a "
        "pg_total_relation_size, y una carga de prueba real contra los endpoints de "
        "/api/calculos y /api/reportes.",
    ])


def contraportada(m):
    m.contraportada([
        ("Soporte", "soporte@simdes.mx"),
        ("Sitio web", "simdes.mx"),
        ("SIMDES · Milpa Maya Yucatán", "Centro de Investigación Científica de Yucatán"),
    ])
