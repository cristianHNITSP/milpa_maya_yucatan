# ─────────────────────────────────────────────
# BASE — dependencias comunes
# ─────────────────────────────────────────────
FROM python:3.12-slim AS base

# Dependencias del sistema necesarias para GDAL/GeoPandas
RUN apt-get update && apt-get install -y --no-install-recommends \
    gdal-bin \
    libgdal-dev \
    libgeos-dev \
    libproj-dev \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

ENV GDAL_VERSION=3.6.2 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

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
    mkdir -p /var/lib/simdes/reportes && \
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
CMD ["flask", "run", "--host=0.0.0.0", "--port=5000", "--reload"]

# ─────────────────────────────────────────────
# PROD — Gunicorn con workers síncronos
# ─────────────────────────────────────────────
FROM base AS prod

ENV FLASK_ENV=production

EXPOSE 5000

USER appuser
CMD ["gunicorn", "run:app", \
     "--bind", "0.0.0.0:5000", \
     "--workers", "4", \
     "--threads", "2", \
     "--timeout", "120", \
     "--access-logfile", "-", \
     "--error-logfile", "-"]
