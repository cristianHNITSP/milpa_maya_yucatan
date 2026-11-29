# ─────────────────────────────────────────────
# BASE — dependencias comunes
# ─────────────────────────────────────────────
FROM python:3.12-slim AS base

# Dependencias del sistema necesarias para GDAL/GeoPandas, y OCR de fichas
# técnicas escaneadas (app/scraping/ocr.py: tesseract + pdftoppm de poppler).
# Van por apt y no por pip: el lock de pip lleva hashes y no admite paquetes nuevos.
RUN apt-get update && apt-get install -y --no-install-recommends \
    gdal-bin \
    libgdal-dev \
    libgeos-dev \
    libproj-dev \
    gcc \
    g++ \
    tesseract-ocr \
    tesseract-ocr-spa \
    tesseract-ocr-eng \
    tesseract-ocr-por \
    poppler-utils \
    && rm -rf /var/lib/apt/lists/*

ENV GDAL_VERSION=3.6.2 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Instalación verificada de extremo a extremo: el lock lleva TODO el árbol
# (directas y transitivas) con sha256. requirements.txt sigue siendo la fuente
# legible; el lock se regenera con:
#   pip-compile --generate-hashes --allow-unsafe --strip-extras -o requirements.lock.txt requirements.txt
COPY requirements.txt requirements.lock.txt ./
RUN pip install --no-cache-dir --require-hashes --no-deps -r requirements.lock.txt

# ── Principio de menor privilegio (OWASP / NIST CSF PR.AC-6) ─────────────────
# El proceso de la aplicación nunca corre como root dentro del contenedor.
# UID/GID 1001 — no-login, sin home directory, sin shell interactivo.
RUN groupadd --system --gid 1001 appgroup && \
    useradd  --system --uid 1001 --gid appgroup --no-create-home --shell /bin/false appuser && \
    chown -R appuser:appgroup /app && \
    # Punto de montaje de los PDF generados, creado AQUÍ y con dueño.
    # Cuando Docker estrena un volumen con nombre, copia el contenido y los
    # PERMISOS que el directorio tenga en la imagen. Si no existe, lo crea
    # como root:root y el proceso —que corre como appuser— no puede escribir:
    # la tarea de Celery reventaba con `Permission denied` justo al guardar,
    # después de haber construido el PDF entero.
    mkdir -p /var/lib/simdes/reportes /var/lib/simdes/fichas && \
    chown -R appuser:appgroup /var/lib/simdes

COPY --chown=appuser:appgroup . .

# ─────────────────────────────────────────────
# DEV — Flask dev server con recarga automática
# ─────────────────────────────────────────────
FROM base AS dev

ENV FLASK_ENV=development \
    FLASK_DEBUG=1

EXPOSE 5000

USER appuser
# ── Por qué esto YA NO es `flask run` ───────────────────────────────────────
#
# Primer intento: `flask run --with-threads`. Parecía resuelto (una prueba de
# concurrencia contra `/api/health` salió bien, 6 peticiones en 81ms), pero
# contra la ruta real de teselas (`/api/relieve/*.pmtiles`, con Range
# requests) NO lo estaba: 6 lecturas de RANGOS DISTINTOS del mismo archivo,
# simultáneas, tardaban ~569ms CADA UNA — el mismo número exacto sin importar
# el rango pedido. Medido también en secuencial: 2-27ms por lectura, sin
# problema. La diferencia no es el disco ni el archivo (95 MB, en el bind
# mount de `/app` — se descartó, la lectura sola es rápida): es que
# `--with-threads` usa HILOS dentro de UN SOLO proceso Python, y con el GIL
# de por medio algo en el camino de `send_from_directory`/Range no libera el
# intérprete entre peticiones concurrentes — se serializan igual que sin el
# flag, solo que ahora "en paralelo pero bloqueadas", con el mismo costo fijo
# repetido en cada una.
#
# Gunicorn con varios WORKERS —procesos de verdad, no hilos— evita el GIL
# por completo: cada worker es un intérprete Python aparte, así que 6
# peticiones a la vez SÍ corren en paralelo de verdad. Es el mismo mecanismo
# que ya usa la etapa `prod` de abajo (nunca tuvo este bug) — aquí solo se le
# añade `--reload` para no perder la recarga automática en desarrollo.
#
# ── Y por qué `--reload-engine=poll`, no el automático ──────────────────────
#
# Con el motor por defecto (`auto`, que en Linux elige inotify), se vio en
# vivo un contenedor que se caía SOLO, a medio uso: `Worker reloading:
# /app/app/gis/routes.py modified` disparándose varias veces por segundo sin
# que nadie tocara ese archivo, hasta que el propio proceso maestro recibía
# `SIGTERM` y reiniciaba TODO el servidor — unos 4 segundos de 502 Bad
# Gateway mientras el maestro caía y volvía a levantar. Eso, no ningún bug
# de la capa de árboles, era la causa real de "a veces no cargan, a veces
# sí, sin ningún patrón": cualquier petición que cayera justo en esa
# ventana de 4s fallaba, y los árboles —que piden muchas más teselas por
# vista que cualquier otra capa— eran estadísticamente los más propensos a
# tener AL MENOS una petición cayendo ahí, aunque el bug no fuera suyo en
# absoluto.
#
# inotify sobre un bind mount (`/app` es el código del HOST, no una capa de
# la imagen) es un caso conocido de falsos positivos: el propio mecanismo de
# sincronización del bind mount puede disparar eventos de "archivo
# modificado" sin que el contenido cambie de verdad. `poll` en cambio
# compara el `mtime` real por sondeo periódico — más lento en detectar un
# cambio genuino, pero inmune a ese ruido.
CMD ["gunicorn", "run:app", \
     "--bind", "0.0.0.0:5000", \
     "--workers", "4", \
     "--threads", "2", \
     "--timeout", "120", \
     "--reload", \
     "--reload-engine", "poll", \
     "--access-logfile", "-", \
     "--error-logfile", "-"]

# ─────────────────────────────────────────────
# PROD — Gunicorn con workers síncronos
# ─────────────────────────────────────────────
FROM base AS prod

ENV FLASK_ENV=production

EXPOSE 5000

USER appuser
# Workers, preload y reciclado viven en gunicorn.prod.py (y por qué).
CMD ["gunicorn", "run:app", "-c", "gunicorn.prod.py"]
