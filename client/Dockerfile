# Cliente nuevo (client/) — build de producción servido por Nginx.
# Node fijado igual que el resto del proyecto (ver CVE de Brotli en la nota del
# antiguo frontend/Dockerfile). En desarrollo NO se usa: ahí corre Vite desde
# docker-compose.override.yml (simdes-client).
FROM node:24.22.1-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG APP_VERSION=
ENV APP_VERSION=$APP_VERSION
RUN npm run build

FROM nginx:alpine AS prod
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
