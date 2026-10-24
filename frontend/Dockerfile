# ─────────────────────────────────────────────
# BASE — dependencias comunes
# ─────────────────────────────────────────────
# Versión FIJADA a propósito (no `node:24-alpine` flotante): un tag inmutable
# hace el build reproducible y deja la actualización como un acto deliberado y
# auditado, en vez de que un `docker build --pull` arrastre solo una versión
# nueva —que podría traer una regresión o, peor, un parche tardío—. 24.22.1 es
# la LTS más nueva (soporte hasta 2028) y ya corrige CVE-2026-111497 (RCE por
# Brotli, aviso de Node del 21-oct-2026). Para subir: cambiar esta línea y
# reconstruir. Node aquí solo corre en BUILD y DEV; prod sirve con nginx.
FROM node:24.22.1-alpine AS base

WORKDIR /app

# `npm ci` (no `npm install`): instala EXACTAMENTE el árbol de package-lock.json
# y aborta si package.json y el lock no concuerdan. Así ninguna dependencia
# "salta" sola a una versión más nueva sin revisar —la vía de los ataques
# recientes a la cadena de suministro de npm— y el build es reproducible.
COPY package*.json ./
RUN npm ci

# ─────────────────────────────────────────────
# DEV — Vite con recarga en caliente (HMR)
# ─────────────────────────────────────────────
FROM base AS dev

COPY . .

EXPOSE 5173

# `--host` (equivale a 0.0.0.0 dentro del contenedor): sin esto Vite se ata
# solo a localhost DEL CONTENEDOR, y ni el propio host ni un teléfono en la
# misma wifi podrían conectar aunque el puerto esté publicado — mismo motivo
# por el que vite.config.js ya trae `server.host: true` para el caso sin
# Docker (aquí se refuerza por línea de comandos, redundante a propósito con
# el config, para que arrancar el contenedor sin editar nada más ya sirva en
# la red local).
CMD ["npm", "run", "dev", "--", "--host"]

# ─────────────────────────────────────────────
# BUILD — genera los estáticos de producción
# ─────────────────────────────────────────────
FROM base AS build

# Vite resuelve `import.meta.env.VITE_*` en BUILD TIME, no en runtime — por
# eso llegan como ARG (pasados en docker-compose.yml bajo build.args), no
# como variables de entorno del contenedor corriendo. Ver frontend/.env para
# la lista completa y qué hace cada una.
ARG VITE_API_BASE_URL
ARG VITE_CESIUM_ION_TOKEN
ARG VITE_GOOGLE_MAPS_API_KEY

COPY . .
RUN npm run build

# ─────────────────────────────────────────────
# PROD — Nginx sirviendo los estáticos ya compilados
# ─────────────────────────────────────────────
FROM nginx:alpine AS prod

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
