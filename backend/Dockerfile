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

COPY . .

# ─────────────────────────────────────────────
# DEV — Flask dev server con recarga automática
# ─────────────────────────────────────────────
FROM base AS dev

ENV FLASK_ENV=development \
    FLASK_DEBUG=1

EXPOSE 5000

CMD ["flask", "run", "--host=0.0.0.0", "--port=5000", "--reload"]

# ─────────────────────────────────────────────
# PROD — Gunicorn con workers síncronos
# ─────────────────────────────────────────────
FROM base AS prod

ENV FLASK_ENV=production

EXPOSE 5000

CMD ["gunicorn", "run:app", \
     "--bind", "0.0.0.0:5000", \
     "--workers", "4", \
     "--threads", "2", \
     "--timeout", "120", \
     "--access-logfile", "-", \
     "--error-logfile", "-"]
