# deploy-config-REFERENCIA.local.md ⚠️ LOCAL — no subir con secretos reales

Todo lo que hace falta para poner SIMDES en producción: qué variables
existen, cuáles revientan el arranque si faltan, y qué pasos da el
despliegue.

**Este archivo, tal como está en el repo, NO contiene secretos** — solo dice
cuáles son y de dónde salen. Si le pegas los valores reales del servidor,
deja de ser publicable: renómbralo a `deploy-config.local.md` (que está en
`.gitignore`) y no lo commitees.

---

## 0. Un vistazo

| | |
|---|---|
| Levantar | `./scripts/deploy.sh` |
| Validar sin tocar nada | `./scripts/deploy.sh --dry-run` |
| Compose de producción | `docker-compose.yml` + `docker-compose.prod.yml` + `--profile prod` |
| Puertos expuestos | **solo 80 y 443** (Nginx). Nada más sale al exterior |
| Migraciones | las aplica `deploy.sh`; saltar con `SIN_MIGRAR=1` |
| Si falla | revierte solo a las imágenes anteriores |

**Regla de oro:** `docker-compose.override.yml` es SOLO desarrollo y Docker
Compose lo carga por su cuenta. En el servidor **no debe existir** — si
está, publica Postgres y el servidor de Vite saltándose Nginx y TLS.
`deploy.sh` se niega a arrancar si lo encuentra.

---

## 1. Variables de entorno

### 1.1 `.env` en la raíz — obligatorias

Sin estas el despliegue no arranca. `deploy.sh` las comprueba antes de tocar
nada, y el backend además revienta al inicializarse
(`backend/config.py::ProductionConfig` no les da valor por defecto: es
fail-fast a propósito, para que una app mal configurada no se quede sirviendo
a medias).

| Variable | Qué es | Cómo generarla |
|---|---|---|
| `SECRET_KEY` | Firma de sesiones de Flask | `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `JWT_SECRET_KEY` | Firma de los JWT. **Distinta** de la anterior | igual que arriba |
| `DATABASE_URL` | `postgresql://USUARIO:CLAVE@simdes-db:5432/BASE` | el host es el nombre del contenedor, no `localhost` |
| `POSTGRES_USER` | Usuario que crea el contenedor de Postgres | — |
| `POSTGRES_PASSWORD` | Su contraseña | `openssl rand -base64 32` |
| `POSTGRES_DB` | Nombre de la base | — |
| `CORS_ORIGINS` | Dominios permitidos, separados por coma | `https://tu-dominio` |
| `DOMINIO` | El dominio público, **sin** `https://` | `simdes.ejemplo.mx` |

> `DATABASE_URL` debe coincidir con los tres `POSTGRES_*`: son la misma base
> vista desde dos sitios. Si no cuadran, el API arranca y falla en la primera
> consulta.

> `DOMINIO` alimenta el `server_name` de Nginx **y** la prueba de humo, así que
> tiene que ser el mismo valor que el host de `CORS_ORIGINS` (allí con esquema,
> aquí sin él). No tiene valor por defecto a propósito: un default tipo
> `localhost` haría que el smoke pasara contra un `server_name` que en el
> dominio real no responde — justo el fallo que esa prueba existe para atrapar.

#### Cómo llega el dominio a Nginx

`backend/nginx/nginx.conf` **ya no existe en el repo**: ahora es
`nginx.conf.template` y se monta en `/etc/nginx/templates/`. La imagen oficial
de Nginx corre `envsubst` sobre todo lo que hay ahí al arrancar, así que
`${SIMDES_DOMINIO}` queda resuelto antes de que Nginx lea nada.

El detalle que importa: `docker-compose.yml` fija
`NGINX_ENVSUBST_FILTER: "^SIMDES_"`. **Sin ese filtro, `envsubst` sustituiría
también las variables PROPIAS de Nginx** (`$host`, `$remote_addr`,
`$proxy_add_x_forwarded_for`…), que quedarían vacías y dejarían la
configuración inservible — el proxy perdería el `Host` y el `X-Forwarded-For`.
Por eso toda variable nuestra en la plantilla lleva el prefijo `SIMDES_`.

Comprobado en la imagen real: con el filtro puesto, `server_name` sale
sustituido, las 12 variables de Nginx sobreviven intactas y `nginx -t` pasa.

### 1.2 `.env` — opcionales

| Variable | Por defecto | Para qué |
|---|---|---|
| `FLASK_ENV` | lo fija `docker-compose.prod.yml` | Si lo pones a mano en `.env`, **gana el `.env`**. `deploy.sh` aborta si no es `production`: con `development` la app queda con DEBUG activo, cookies sin `Secure` y CORS abierto |
| `CODE_VOLUME` | `./backend` | **Solo desarrollo.** Qué se monta sobre `/app` para recargar en caliente. En producción no se monta nada: corre la imagen |
| `ENABLE_SWAGGER` | `false` | Documentación de la API. En producción, apagada |
| `ENABLE_ADMIN_PANEL` | `false` | Panel Flask-Admin, en **`/interno`** (no `/admin`: esa es la del panel de la app Ionic). Si se enciende, **restringir `/interno` por IP** en su bloque de `nginx.conf.template` |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | vacías | Correo saliente |
| `DENUE_TOKEN` | `PRUEBA` | **Ya no lo usa el mapa**: los negocios salen de nuestra base (§4). Queda para la función antigua de la API de INEGI |
| `REPORTES_DIR` | `/var/lib/simdes/reportes` | Dónde se guardan los PDF. Es un volumen con nombre, no un directorio del host: los contenedores corren como `appuser` (uid 1001) y no pueden escribir en rutas del host. El punto de montaje se crea en el Dockerfile **con su dueño**, que es lo que el volumen hereda al estrenarse |
| `ML_CLIENT_ID` / `ML_CLIENT_SECRET` | vacías | API de Mercado Libre para verificar precios del catálogo. Sin ellas, esa parte se salta sin romper nada |

### 1.3 `frontend/.env` — obligatorio que EXISTA

`docker-compose.yml` lo declara en `env_file`, así que sin el archivo Compose
ni siquiera compone. **Puede estar vacío.**

Las `VITE_*` se resuelven **al compilar**, no en ejecución — por eso viajan
como `build.args`, no como variables del contenedor.

| Variable | Nota |
|---|---|
| `VITE_API_BASE_URL` | **Déjala vacía en producción.** Vacío = mismo origen, que es lo correcto cuando Nginx sirve la app y el API bajo el mismo dominio |
| `VITE_GOOGLE_MAPS_API_KEY` | Solo para la vista "Foto 3D". Sin ella, esa base no aparece |
| `VITE_CESIUM_ION_TOKEN` | Opcional |

---

## 2. Qué hace `deploy.sh`

1. **Comprobaciones previas** — override ausente, `.env` y `frontend/.env`
   presentes, secretos completos, `FLASK_ENV` correcto. Todo esto **antes**
   de tocar lo que está corriendo: un despliegue que se cae a la mitad es
   peor que uno que no empieza.
2. **Anota las imágenes actuales** para poder volver.
3. **Construye y levanta** con la capa de producción.
4. **Migra** (`flask db upgrade`). Va después de levantar (necesita la base
   viva) y antes de verificar: una migración pendiente deja la app
   respondiendo 500 en cuanto alguien toca la tabla que falta.

   Las migraciones **viajan dentro de la imagen**. No siempre fue así:
   `backend/.dockerignore` excluía `migrations/versions/`, de modo que la
   imagen de producción no traía ninguna (comprobado: 24 en el repo, 0 en la
   imagen). Alembic sin revisiones no da error — "actualiza" a cero y sigue.
   Pasaba desapercibido porque el bind-mount del código reponía lo que
   faltaba; al quitar ese mount, el fallo habría sido una base sin migrar.
5. **Verifica en dos niveles**, y esto no es ceremonia:
   - *Salud*: el API llega a `healthy`.
   - *Humo*: HTTP real a través de Nginx — que `/` sirva la app y
     `/api/health` responda.

   La segunda existe por un fallo real de este proyecto: Nginx **no tenía
   ningún `location /`**. El API respondía perfecto, el health-check habría
   pasado, y el dominio devolvía 404. Un despliegue así se habría dado por
   bueno.
6. **Revierte solo** si algo falla.

---

## 3. Cómo queda el stack

```
Internet ──► 443 ──► simdes-nginx ──┬── /            ──► simdes-frontend (Nginx + estáticos)
                                    ├── /api/        ──► simdes-api (Gunicorn 4×2)
                                    ├── /interno     ──► simdes-api (Flask-Admin, solo admin)
                                    ├── /ws          ──► simdes-hub (WebSocket)
                                    ├── /api/relieve ──► archivos PMTiles (Range requests)
                                    └── /metrics     ──► simdes-api

                     simdes-worker ──► Celery (tareas)
                     simdes-beat   ──► planificador
                     simdes-hub    ──► avisos en vivo (sin puerto publicado)
                     simdes-db     ──► PostGIS      (sin puerto publicado)
                     simdes-redis  ──► caché/broker (sin puerto publicado)
```

**El hub es un proceso aparte del API a propósito.** Gunicorn corre workers
síncronos y un WebSocket vive horas: meterlo dentro obligaría a cambiar a
gevent y parchear psycopg2, tocando el camino de todas las peticiones. Y con
4 workers (4 procesos) un evento nacido en uno no vería los sockets de los
otros, así que haría falta un pub/sub igualmente. Usa la misma imagen del
backend, solo con otro comando, y por el socket viajan avisos —"esto cambió,
revalida"—, nunca datos: esos siguen yendo por HTTP. Detalle completo en
`backend/hub/servidor.py`.

`CORS_ORIGINS` es también su lista de orígenes permitidos: el handshake de un
WebSocket **no** respeta la política del mismo origen, así que comprobar
`Origin` es la única barrera contra que una página ajena abra un socket con la
sesión de quien la visite. Si esa variable está mal, el hub rechaza todo con
403 y la app funciona pero sin avisos en vivo.

Topes de memoria en `docker-compose.prod.yml`: API 1 GB, Postgres 1.5 GB,
worker 768 MB, beat 256 MB, frontend y Nginx 128 MB cada uno.

**Nada de código se monta por volumen en producción** — ni backend ni
frontend. Lo que corre es la imagen que se construyó y se verificó; montar el
árbol del host encima la dejaría de adorno y haría que lo desplegado no sea
necesariamente lo que se construyó. El bind-mount de `/app` existe solo en
`docker-compose.override.yml`, que es de desarrollo y no debe llegar al
servidor.

El frontend se **proxea**, no se monta como volumen: el target `prod` de
`frontend/Dockerfile` ya compila con Vite y sirve con su propio Nginx (gzip
+ caché de `/assets/` de un año). Montar el `dist` obligaría a compilar en el
servidor y a duplicar ese cacheado aquí.

---

## 4. Datos que NO viajan en las imágenes

Se sirven por volumen (`backend/scripts/data/`), y por eso están excluidos
del build (`backend/.dockerignore`) — sin esa exclusión el contexto eran
14 GB y las imágenes 19.2 GB.

| Dato | Cómo se genera | Cada cuánto |
|---|---|---|
| Relieve (DEM) | `scripts/inegi_cem.py` | Una vez |
| **PDF de propuesta** | los genera Celery bajo demanda | volumen `reportes_data` |
| Calles, agua, océano, rótulos, POI | `scripts/osm_calles.py --clave 31` | Ocasional |
| Edificios | `scripts/overture_edificios.py` | Ocasional |
| **Negocios (DENUE)** | `scripts/denue_carga.py` | **Automático, mensual** |

DENUE vive en Postgres, no en archivos: lo recarga la tarea Celery
`actualizar_denue` el día 3 de cada mes a las 04:00. No descarga de entrada —
pregunta la fecha de publicación con un `HEAD` y solo baja el archivo si
cambió. INEGI publica un par de veces al año.

`deploy.sh` avisa (sin abortar) si falta `backend/scripts/data/relieve`: la
app funciona, pero el mapa se queda sin relieve.

---

## 5. Tareas programadas

Todas en hora de Mérida (`celery_app.conf.timezone`), de madrugada:

| Hora | Tarea | Frecuencia |
|---|---|---|
| 00:00 día 1 | `sync_climatology_nasa_power` | mensual |
| 03:00 | `purgar_token_blocklist` | diaria |
| 04:00 día 3 | `actualizar_denue` | mensual |
| 05:00 | `verificar_precios_catalogo` | diaria |
| 05:30 lunes | `validar_fichas_catalogo` | semanal |

Corren en `simdes-worker`, **proceso aparte del API**: no comparten hilo ni
memoria, así que una tarea pesada no congela a nadie. La recarga de DENUE usa
`DELETE` (no `TRUNCATE`) dentro de una transacción — `TRUNCATE` toma un
candado exclusivo y **bloquearía las consultas del mapa** los ~37 s que dura.

---

## 6. TLS

Los certificados se montan desde `backend/nginx/certs`. El bloque del puerto
80 sirve `/.well-known/acme-challenge/` para la renovación de Let's Encrypt y
redirige el resto a HTTPS.

---

## 7. Primer despliegue

```bash
# En el servidor
git clone <repo> /opt/simdes && cd /opt/simdes
rm -f docker-compose.override.yml          # ⚠️ es solo de desarrollo

cp docs/deploy-config-REFERENCIA.local.md /root/   # referencia
nano .env                                   # §1.1
touch frontend/.env                         # §1.3 (puede ir vacío)

./scripts/deploy.sh --dry-run              # valida sin tocar nada
./scripts/deploy.sh                        # despliega

# Datos del mapa (una vez)
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  exec simdes-api python scripts/denue_carga.py
```

---

## 8. Qué revisar cuando algo falla

| Síntoma | Dónde mirar |
|---|---|
| El dominio da 404 | ¿Existe `location /` en `backend/nginx/nginx.conf.template`? ¿`simdes-frontend` levantó? |
| `/interno` muestra la app en vez del panel de Flask | Falta su `location` en Nginx, o `ENABLE_ADMIN_PANEL` está apagado. Los dos paneles NO comparten URL: `/admin` es el de la app Ionic (técnico), `/interno` el de Flask (admin) |
| El dominio da 404 en el dominio real pero funciona en `localhost` | `DOMINIO` del `.env` ≠ `server_name`. `docker compose exec simdes-nginx grep server_name /etc/nginx/nginx.conf` |
| Nginx no arranca / el proxy pierde el `Host` | Falta `NGINX_ENVSUBST_FILTER=^SIMDES_`: envsubst vació las variables propias de Nginx (§1.1) |
| El dominio da 502 | El frontend no arrancó. `docker compose ... logs simdes-frontend` |
| El API responde 500 en todo | ¿Migraciones aplicadas? ¿Secretos presentes? |
| `flask db upgrade` dice que no hay nada que aplicar, pero faltan tablas | La imagen se construyó sin `migrations/versions/`. `docker compose ... exec simdes-api ls migrations/versions \| wc -l` |
| `invalid spec: :/app: empty section between colons` | Falta `CODE_VOLUME` en el `.env` de desarrollo (en producción no se usa) |
| Se ven Postgres o Vite desde fuera | El `override.yml` se coló al servidor |
| El mapa sin relieve | Falta `backend/scripts/data/relieve` |
| La app va bien pero nada se actualiza solo | El hub. `docker compose ... logs simdes-hub`; si dice "rechazado por origen", falta ese origen en `CORS_ORIGINS` |
| Generar un PDF falla con `Permission denied` | El volumen `reportes_data` se estrenó antes de que el Dockerfile creara el punto de montaje. `docker volume rm <proyecto>_reportes_data` y volver a levantar |
| El mapa sin negocios | `SELECT COUNT(*) FROM gis.denue_negocio` — si es 0, corre `denue_carga.py` |
