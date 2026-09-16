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
| ~~`DENUE_TOKEN`~~ | — | **Retirado**: los negocios salen de nuestra base y llegan al mapa como `31_negocios.pmtiles` (`backend/scripts/denue_pmtiles.py`); ya no se consulta la API de INEGI |
| `REPORTES_DIR` | `/var/lib/simdes/reportes` | Dónde se guardan los PDF. Es un volumen con nombre, no un directorio del host: los contenedores corren como `appuser` (uid 1001) y no pueden escribir en rutas del host. El punto de montaje se crea en el Dockerfile **con su dueño**, que es lo que el volumen hereda al estrenarse |
| `ML_CLIENT_ID` / `ML_CLIENT_SECRET` | vacías | API de Mercado Libre para verificar precios del catálogo. Sin ellas, esa parte se salta sin romper nada |

> **¿Vas a desplegar con GitFlow (push a `main`)?** Estas mismas variables se
> ponen como *Secrets* de GitHub, no en un `.env` a mano — ver §8, que
> incluye el paso a paso de dónde hacer clic y qué NO hacer con las
> opcionales.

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
| **Negocios (DENUE)** | `scripts/denue_carga.py` → tabla; `scripts/denue_pmtiles.py` → `31_negocios.pmtiles` | **Automático, mensual** |

DENUE vive en Postgres: lo recarga la tarea Celery `actualizar_denue` el día 3
de cada mes a las 04:00. No descarga de entrada — pregunta la fecha de
publicación con un `HEAD` y solo baja el archivo si cambió. INEGI publica un par
de veces al año. Tras recargar la tabla, la misma tarea regenera
`31_negocios.pmtiles` (lo que pinta el mapa y lo que se descarga sin conexión).
Para eso el worker (uid 1001) necesita escribir en `backend/scripts/data/relieve`:
`sudo chgrp 1001 backend/scripts/data/relieve && sudo chmod g+ws backend/scripts/data/relieve`.
Si no puede, la tarea devuelve `recargado_sin_teselas` y el archivo se genera a
mano: `python3 backend/scripts/denue_pmtiles.py` (con `DATABASE_URL`).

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

Esto es lo MANUAL, entrando por SSH uno mismo. Si ya está armado el
despliegue automático (§9), el primer clone también lo puede hacer el propio
servidor con su Deploy Key — pero aun así hace falta pasar por aquí una vez
para el certificado TLS (§6) y el usuario de mínimos privilegios (§8.1), que
no los pone ningún workflow.

```bash
# En el servidor
git clone <repo> /opt/simdes && cd /opt/simdes
rm -f docker-compose.override.yml          # ⚠️ es solo de desarrollo

cp docs/deploy-config-REFERENCIA.local.md /root/   # referencia
nano .env                                   # §1.1
touch frontend/.env                         # §1.3 (puede ir vacío)

./scripts/deploy.sh --dry-run              # valida sin tocar nada
./scripts/deploy.sh                        # despliega — ya siembra el catálogo
                                            # y los municipios solo (flask seed-db,
                                            # guardado a que corra una única vez)

# ── Primera carga de datos (a mano, UNA vez) ────────────────────────────
# `flask seed-db` (arriba, dentro de deploy.sh) pone municipios, pozos y el
# catálogo base — pero NO precios de tiendas, NI clima real por municipio
# (NASA POWER), NI negocios (DENUE): eso lo traen las tareas de Celery, que
# de por sí solo corren solas por su calendario (mensual/semanal/diario,
# app/tasks.py::beat_schedule) — es decir, en una base recién sembrada se
# quedarían vacías hasta el próximo día 1, lunes, etc.
#
# Se disparan a mano UNA vez, aquí, para no esperar al calendario. Todas
# son idempotentes — si ya hay datos, no hacen nada — así que repetir esto
# por accidente no rompe nada, solo tarda.
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"

# Clima por municipio — PONE LA APP EN MANTENIMIENTO mientras corre (puede
# tardar varios minutos, un municipio a la vez contra la API de NASA).
$COMPOSE exec simdes-worker celery -A app.tasks.celery_app call sync_climatology_nasa_power

# Negocios (DENUE) — no pone la app en mantenimiento (TRUNCATE+INSERT en
# una transacción, ver el docstring de actualizar_denue en app/tasks.py).
$COMPOSE exec simdes-worker celery -A app.tasks.celery_app call actualizar_denue

# Precios: recorre los enlaces de compra YA existentes del catálogo.
$COMPOSE exec simdes-worker celery -A app.tasks.celery_app call verificar_precios_catalogo

# Tiendas nuevas por producto. `solo_sin_enlaces=false` (igual que la
# corrida semanal de Beat) para que también busque en productos que ya
# tienen 1-2 tiendas, no solo en los que no tienen ninguna — la primera vez
# conviene la cobertura completa.
$COMPOSE exec simdes-worker celery -A app.tasks.celery_app call buscar_tiendas_catalogo \
    --kwargs='{"solo_sin_enlaces": false}'

# Fichas técnicas: confirma specs contra el PDF del fabricante donde hay
# ficha_tecnica_url.
$COMPOSE exec simdes-worker celery -A app.tasks.celery_app call validar_fichas_catalogo
```

Ver el progreso/resultado de cualquiera de estas (todas corren en segundo plano en
`simdes-worker`, `celery call` solo las encola):
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f simdes-worker
```

---

## 8. Despliegue automático (GitFlow / GitHub Actions)

Push a `main` → `.github/workflows/deploy.yml` entra por SSH al servidor y
corre `deploy.sh`. Dos claves SSH **distintas**, cada una en su sentido, y
ninguna de las dos es la personal de quien administra el servidor:

```
GitHub Actions ──(DEPLOY_SSH_KEY)──► servidor (usuario `deploy`)
                                          │
                                          └──(github_deploy_key, EN el servidor)──► GitHub (clona el repo)
```

- **Actions → servidor**: la clave vive como *Secret* de GitHub
  (`DEPLOY_SSH_KEY`) y su mitad pública está en
  `/home/deploy/.ssh/authorized_keys` del servidor. Es lo que deja que el
  workflow entre.
- **Servidor → GitHub**: una **Deploy Key** (de solo lectura), generada
  **en el propio servidor** con `ssh-keygen` — su privada nunca sale de ahí,
  nunca es un Secret de GitHub. Es lo que deja que el servidor clone el repo
  privado sin que nadie tenga que pegar un token cada vez.

Las dos claves se generan una sola vez, al preparar el servidor — no en
cada despliegue.

### 8.1 El usuario `deploy`, no `root`

Todo lo de arriba corre como un usuario de mínimos privilegios:

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy       # sin esto no puede correr `docker compose`
chown -R deploy:deploy /opt/simdes
```

`docker` en vez de `sudo`: quien está en ese grupo puede tanto como `root`
en la práctica (montar cualquier ruta del host en un contenedor lo permite),
pero es exactamente lo que hace falta para desplegar y nada más — no hay
`sudo` de por medio que además abra el resto del sistema.

Con `deploy` ya funcionando, la clave personal deja de hacer falta para el
día a día — solo para entrar como `root` en una emergencia (ver §8.3).

### 8.2 Crear las dos claves

```bash
# En TU máquina, para Actions → servidor:
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ./deploy_key -N ""
# La PRIVADA (./deploy_key) va al Secret DEPLOY_SSH_KEY (paso siguiente).
# La PÚBLICA (./deploy_key.pub) se pega en el servidor:
#   /home/deploy/.ssh/authorized_keys
# y se borra de tu máquina — ya cumplió su trabajo.

# EN EL SERVIDOR, para servidor → GitHub:
ssh-keygen -t ed25519 -C "deploy@servidor (solo lectura)" -f ~/.ssh/github_deploy_key -N ""
cat >> ~/.ssh/config <<'EOF'
Host github.com
    HostName github.com
    User git
    IdentityFile ~/.ssh/github_deploy_key
    IdentitiesOnly yes
EOF
cat ~/.ssh/github_deploy_key.pub   # esta es la que se pega en GitHub (siguiente paso)

# ⚠️ PASO QUE FALTA SI SOLO SE HACE LO DE ARRIBA — y que la primera vez
# (este mismo proyecto) costó un despliegue fallido descubrirlo:
#
# El servidor todavía no confía en la huella SSH de github.com. La PRIMERA
# vez que alguien corre `git fetch`/`clone` contra github.com, OpenSSH
# pregunta "are you sure you want to continue connecting (yes/no)?" — algo
# que responder a mano una sola vez, en una sesión interactiva, funciona
# sin drama. Pero el workflow de GitHub Actions corre el `git fetch` DENTRO
# de un script no interactivo (por SSH desde el runner): no hay nadie para
# responder "yes", así que OpenSSH se niega y sale con
# "Host key verification failed" — que además IMPRIME COMO SI el problema
# fuera la conexión Actions→servidor (falla adentro de esa sesión SSH), y
# hace perder tiempo mirando ahí cuando el problema real es un salto más
# adentro: servidor→GitHub.
#
# Se soluciona UNA vez, aquí mismo, antes de que el workflow lo necesite:
ssh-keyscan -t ed25519,rsa github.com >> ~/.ssh/known_hosts
chmod 600 ~/.ssh/known_hosts

# Verificar que quedó bien es non-negociable, no un "debería funcionar":
# comparar la huella contra la que GitHub PUBLICA oficialmente
# (docs.github.com → Authentication → "GitHub's SSH key fingerprints"),
# porque `ssh-keyscan` por sí solo no protege de una huella falsa si la
# red estuviera intervenida — solo evita la pregunta interactiva, no
# verifica identidad.
#   ED25519: SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU
#   RSA:     SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s
ssh-keygen -lf ~/.ssh/known_hosts | grep github

# Y la prueba de fuego: esto tiene que saludar por nombre AL REPO, no solo
# a la cuenta — confirma que la Deploy Key quedó alcanzada al repo correcto.
ssh -T git@github.com
#   "Hi usuario/repo! You've successfully authenticated, but GitHub does
#   not provide shell access." ← el mensaje bueno, con TU repo en él.
```

### 8.3 Dónde pegar cada cosa, paso a paso

**A. La Deploy Key, en GitHub → Settings → Deploy keys → Add deploy key**
Título libre; el contenido es `github_deploy_key.pub` del servidor (§8.2).
**NO** marcar "Allow write access" — solo necesita leer.

**B. Los Secrets, en GitHub → Settings → Secrets and variables → Actions
→ New repository secret**, uno por fila:

| Secret | De dónde sale |
|---|---|
| `DEPLOY_HOST` | la IP o el dominio del servidor |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | la PRIVADA de §8.2 (todo el archivo, con `BEGIN`/`END`) |
| `SECRET_KEY`, `JWT_SECRET_KEY`, `DATABASE_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `CORS_ORIGINS`, `DOMINIO` | igual que §1.1 |

**C. Las opcionales de §1.2/§1.3 (`MAIL_*`, `ML_CLIENT_*`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_CESIUM_ION_TOKEN`) — NO LAS CREES si no tienes el valor real todavía.**

Esto no es una preferencia, es cómo hay que hacerlo: GitHub no deja crear un
Secret con valor vacío, así que la tentación es rellenar con algo tipo `-`
o un espacio. **Eso rompe el "se salta solo" que documentan §1.2/§1.3** —
`app.config.get("MAIL_USERNAME")` en Python es `True` para CUALQUIER texto
no vacío, `"-"` incluido, así que el backend deja de saltarse el envío de
correo y en cambio INTENTA mandarlo con una credencial inválida (falla,
pero ensucia logs sin necesidad).

Si el Secret simplemente **no existe**, `${{ secrets.MAIL_USERNAME }}` se
resuelve solo a texto vacío cuando el workflow corre — sin error — y el
`.env` del servidor queda con `MAIL_USERNAME=` (vacío de verdad), que es
justo lo que hace que el backend lo salte limpio. Cuando algún día tengas
el valor real, ahí sí se crea el Secret con ese valor.

### 8.4 Qué hace el workflow en cada push

0. **Primero corre el CI** (`ci.yml`: Bandit, pip-audit, pytest, build de
   Docker). El despliegue (`deploy.yml`) es un job MÁS de ese mismo
   workflow, llamado con `needs: test-and-security` — si el CI falla, el
   job de despliegue ni arranca. A propósito NO se usa un `workflow_run`
   entre dos workflows separados: ese trigger no reacciona a la misma
   corrida en la que se agrega, así que la primera vez que se toca hay que
   despertarlo a mano una vez — con `needs:` dentro del mismo workflow no
   hay ese hueco.
1. Entra por SSH al servidor como `deploy` (con `DEPLOY_SSH_KEY`).
2. **Regenera `.env` y `frontend/.env` desde los Secrets**, en cada
   despliegue — no confía en lo que haya quedado escrito a mano de una vez
   anterior. Rotar un secreto es cambiarlo en GitHub y volver a desplegar,
   sin entrar por SSH.
3. `git fetch && git reset --hard origin/main` — con la Deploy Key del
   propio servidor (§8.2), no con nada que venga de GitHub Actions.
4. `./scripts/deploy.sh` — el mismo script de §2, sin diferencia con
   correrlo a mano.

`concurrency` en el workflow evita que dos pushes seguidos disparen dos
despliegues a la vez sobre el mismo servidor.

### 8.5 El resto de "servidor seguro"

Esto no es parte del *workflow* pero sí de tenerlo listo para recibirlo —
se hace una sola vez, a mano, al preparar el servidor:

- **SSH solo por clave, nunca por contraseña** — ni para `deploy` ni para
  `root`. En `/etc/ssh/sshd_config`:
  ```
  PermitRootLogin prohibit-password
  PasswordAuthentication no
  ```
  `sshd -t` para validar sintaxis ANTES de `systemctl reload ssh` (nunca
  `restart`, y nunca sin probar antes: un error aquí puede dejar el
  servidor inalcanzable). Probar con una conexión NUEVA en otra terminal
  antes de cerrar la que ya se tiene abierta.
- **`fail2ban`** en `sshd`, jail mínima:
  ```
  # /etc/fail2ban/jail.local
  [DEFAULT]
  bantime  = 1h
  findtime = 10m
  maxretry = 3
  [sshd]
  enabled = true
  ```
  Un jail para Nginx (`nginx-limit-req`) queda pendiente aparte: sus logs
  van al volumen Docker `nginx_logs` (con nombre, no una ruta del host), y
  fail2ban corre en el host — hace falta cambiar ese volumen a un
  bind-mount en `docker-compose.yml` antes de poder activarlo.
- **Certificado real**, antes de que Nginx pida nada (puerto 80 libre,
  Docker todavía sin arrancar):
  ```
  certbot certonly --standalone --agree-tos -m TU-CORREO -d TU-DOMINIO
  cp /etc/letsencrypt/live/TU-DOMINIO/{fullchain,privkey}.pem \
     /opt/simdes/backend/nginx/certs/
  ```
  Y un hook de renovación, porque certbot renueva en
  `/etc/letsencrypt/live/...` pero el compose monta la COPIA de
  `backend/nginx/certs` — sin esto, la renovación automática (~90 días)
  deja el contenedor sirviendo el certificado viejo hasta que alguien se
  dé cuenta a mano:
  ```bash
  # /etc/letsencrypt/renewal-hooks/deploy/simdes-recopiar.sh (ejecutable)
  #!/bin/sh
  set -e
  DOM=TU-DOMINIO
  DEST=/opt/simdes/backend/nginx/certs
  cp /etc/letsencrypt/live/$DOM/fullchain.pem $DEST/fullchain.pem
  cp /etc/letsencrypt/live/$DOM/privkey.pem $DEST/privkey.pem
  chmod 644 $DEST/fullchain.pem; chmod 600 $DEST/privkey.pem
  cd /opt/simdes && docker compose -f docker-compose.yml \
    -f docker-compose.prod.yml --profile prod restart simdes-nginx
  ```

---

## 9. Qué revisar cuando algo falla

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
| El mapa sin negocios | ¿Existe `backend/scripts/data/relieve/31_negocios.pmtiles`? Si no, `denue_pmtiles.py`. Y `SELECT COUNT(*) FROM gis.denue_negocio` — si es 0, antes `denue_carga.py` |
| El workflow de GitHub falla en el paso de SSH | `DEPLOY_HOST`/`DEPLOY_USER`/`DEPLOY_SSH_KEY` — revisar que la PRIVADA completa (con `BEGIN`/`END`) esté en el Secret, y que su pública esté en `authorized_keys` de `deploy` en el servidor (§8.2/§8.3) |
| El workflow entra por SSH pero `git fetch`/`git reset` falla en el servidor | Falta la Deploy Key del servidor en GitHub → Settings → Deploy keys (§8.3-A), o se generó una nueva `github_deploy_key` sin actualizar la de GitHub |
| El workflow falla con **"Host key verification failed"** aunque la Deploy Key SÍ está bien puesta en GitHub | Ojo, el mensaje engaña: parece que falló la conexión Actions→servidor, pero en realidad esa sesión SSH sí entró — el fallo real es un salto más adentro, cuando el SERVIDOR intenta `git fetch` a github.com y no tiene su huella en `~/.ssh/known_hosts` (nadie puede responder el "yes" interactivo en un script no interactivo). Se soluciona una vez, como `deploy`, con `ssh-keyscan -t ed25519,rsa github.com >> ~/.ssh/known_hosts` (detalle completo y verificación de huella en §8.2) — y ya olvidado, no se repite en despliegues siguientes |
| No se puede entrar por SSH con contraseña (a propósito) | `PasswordAuthentication no` es intencional (§8.5) — entrar con la clave de `deploy` o, en emergencia, con la clave personal como `root` |
