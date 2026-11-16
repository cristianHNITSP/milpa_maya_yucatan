#!/usr/bin/env bash
# ============================================================================
# deploy.sh — corre EN EL SERVIDOR. Levanta o actualiza el stack de SIMDES.
#
# Verifica en DOS niveles y, si algo falla, REVIERTE a las imágenes anteriores:
#
#   1) Salud   — el API queda `healthy` (el proceso vive y su /api/health
#                responde).
#   2) Humo    — comportamiento HTTP REAL a través de Nginx: que la SPA se
#                sirva en `/` y que el API conteste en `/api/health`. Esto
#                atrapa fallos de RUTEO que el health-check no ve — por
#                ejemplo el que tenía este proyecto: Nginx no tenía ningún
#                `location /`, así que el API respondía perfecto y el dominio
#                devolvía 404. Con solo el health-check, ese despliegue
#                habría pasado por bueno.
#
# Uso:
#     ./scripts/deploy.sh              # despliega
#     ./scripts/deploy.sh --dry-run    # valida todo SIN tocar nada
#
# Variables (del entorno o del .env del servidor):
#     APP_DIR        ruta del proyecto en el servidor   (default: /opt/simdes)
#     DOMINIO        dominio público. Obligatorio, sale del .env — es el mismo
#                    que Nginx pone en `server_name`
#     SIN_MIGRAR=1   salta `flask db upgrade`
#     AVISO_SEGUNDOS cuenta atrás que ve quien está dentro antes del corte (default: 60; 0 = sin aviso)
# ============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
# El dominio NO tiene valor por defecto: sale del .env y es el mismo que usa
# Nginx en su `server_name`. Un default tipo "localhost" haría que la prueba
# de humo pasara con una configuración que en el dominio real da 404 — que es
# justo el fallo que esa prueba existe para atrapar.
DOMINIO="${DOMINIO:-}"
DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

cd "$APP_DIR"

# La versión que se va a desplegar (el commit). Entra al build del cliente y al hub, y el hub la dice en la
# bienvenida de cada conexión: así cualquier pestaña abierta se entera de que salió una versión nueva.
APP_VERSION="$(git rev-parse --short HEAD 2>/dev/null || echo "")"
export APP_VERSION

# Todo lo que diga este despliegue queda también en deploy.log (junto al repo, fuera de git): los contenedores se
# recrean y con ellos sus logs, así que sin esto no hay forma de saber después si el aviso previo salió.
exec > >(tee -a "$APP_DIR/deploy.log") 2>&1
printf '\n===== %s despliegue de %s =====\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "${APP_VERSION:-sin-commit}"

COMPOSE=(docker compose
  -f docker-compose.yml
  -f docker-compose.prod.yml
  --profile prod)

rojo()  { printf '\033[31m%s\033[0m\n' "$*"; }
verde() { printf '\033[32m%s\033[0m\n' "$*"; }
paso()  { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

# ── 1. Comprobaciones previas ───────────────────────────────────────────────
# Todo lo que puede salir mal se comprueba ANTES de tocar nada que esté
# corriendo. Un despliegue que se cae a la mitad es peor que uno que no
# empieza.
paso "Comprobaciones previas"

# El override es SOLO de desarrollo y Docker Compose lo carga por su cuenta:
# si alguien lo copió al servidor, publicaría Postgres y el Vite de
# desarrollo en puertos abiertos, saltándose Nginx y TLS. No es hipotético —
# el propio archivo lleva escrito "En producción, NO copiar al servidor", y
# eso depende de que alguien recuerde un comentario.
if [[ -f docker-compose.override.yml ]]; then
    rojo "✗ Existe docker-compose.override.yml, que es SOLO de desarrollo."
    rojo "  Docker Compose lo carga solo y publicaría Postgres y Vite al exterior."
    rojo "  Bórralo del servidor: rm docker-compose.override.yml"
    exit 1
fi

if [[ ! -f .env ]]; then
    rojo "✗ Falta el archivo .env. Ver docs/deploy-config-REFERENCIA.local.md"
    exit 1
fi

# Fail-fast de secretos. El backend ya revienta al arrancar si faltan
# (backend/config.py::ProductionConfig no les da valor por defecto), pero
# fallar AQUÍ evita bajar el servicio para levantarlo roto.
faltan=()
for var in SECRET_KEY JWT_SECRET_KEY DATABASE_URL POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB CORS_ORIGINS DOMINIO; do
    valor="$(grep -E "^${var}=" .env | tail -1 | cut -d= -f2- || true)"
    [[ -z "${valor// }" ]] && faltan+=("$var")
done
if (( ${#faltan[@]} )); then
    rojo "✗ Faltan variables en .env: ${faltan[*]}"
    rojo "  Ver docs/deploy-config-REFERENCIA.local.md"
    exit 1
fi

# FLASK_ENV lo fija docker-compose.prod.yml, pero si el .env trae otra cosa
# gana el .env y la app arrancaría con la config de desarrollo: DEBUG activo,
# cookies sin Secure y CORS abierto. Es exactamente el fallo silencioso que
# esta capa de producción existe para evitar.
# Se lee del .env para el smoke y para avisar si no coincide con Nginx.
[[ -z "$DOMINIO" ]] && DOMINIO="$(grep -E '^DOMINIO=' .env | tail -1 | cut -d= -f2- || true)"

entorno="$(grep -E '^FLASK_ENV=' .env | tail -1 | cut -d= -f2- || true)"
if [[ -n "$entorno" && "$entorno" != "production" ]]; then
    rojo "✗ El .env fija FLASK_ENV=$entorno; en producción debe ser 'production' o no estar."
    exit 1
fi

# Los datos pesados (relieve, DENUE) se sirven por volumen, no van en la
# imagen. Sin ellos el mapa carga pero sin relieve ni PMTiles propios.
if [[ ! -d backend/scripts/data/relieve ]]; then
    rojo "⚠ No existe backend/scripts/data/relieve: el mapa quedará sin relieve."
    rojo "  Genera o copia los PMTiles antes de dar por bueno el despliegue."
fi

verde "✓ Comprobaciones previas correctas"

if (( DRY_RUN )); then
    paso "Validando la composición (--dry-run)"
    "${COMPOSE[@]}" config >/dev/null
    verde "✓ La composición de producción es válida"
    "${COMPOSE[@]}" config --services | sed 's/^/    /'
    paso "DRY RUN — no se tocó nada"
    exit 0
fi

# ── 2. Guardar a qué volver ─────────────────────────────────────────────────
# Se anotan las imágenes que corren AHORA. Si el despliegue nuevo no pasa las
# verificaciones, se vuelve a estas.
paso "Anotando la versión actual (para poder revertir)"
# `=()` y no un `declare -A ANTERIOR` a secas: un array asociativo
# DECLARADO pero sin ni una clave asignada revienta con "unbound variable"
# al expandirlo (`${ANTERIOR[@]}`, `${!ANTERIOR[@]}`, hasta `${#ANTERIOR[@]}`
# a secas) bajo `set -u` — comprobado en bash 5.2, no es cosa de una versión
# vieja. Inicializarlo con paréntesis vacíos sí lo dispensa.
#
# Y es EXACTAMENTE lo que pasa en el primer despliegue de todos: no hay
# ningún contenedor corriendo, así que el bucle de abajo no mete ni una
# clave. Reventaba en la situación que la propia guía documenta como primer
# paso (§7, "Primer despliegue") — comprobado en vivo contra el droplet real.
declare -A ANTERIOR=()
for svc in $("${COMPOSE[@]}" config --services); do
    cid="$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null || true)"
    if [[ -n "$cid" ]]; then
        ANTERIOR[$svc]="$(docker inspect -f '{{.Image}}' "$cid")"
    fi
done
echo "    ${#ANTERIOR[@]} servicio(s) corriendo actualmente"

revertir() {
    rojo "✗ El despliegue falló — revirtiendo"
    for svc in "${!ANTERIOR[@]}"; do
        docker tag "${ANTERIOR[$svc]}" "simdes-rollback-$svc:latest" 2>/dev/null || true
    done
    "${COMPOSE[@]}" up -d --no-build 2>/dev/null || true
    # Mismo motivo que el paso 5.5 de más abajo: al recrear `simdes-api`
    # (aquí, de vuelta a la versión anterior) le toca una IP nueva, y sin
    # esto Nginx se queda apuntando a la que ya no existe — el rollback
    # "funciona" pero el sitio se queda en 502 hasta que alguien recargue
    # Nginx a mano. Comprobado en vivo: pasó justo así.
    "${COMPOSE[@]}" up -d --force-recreate --no-deps simdes-nginx 2>/dev/null || true
    rojo "  Revertido a la versión anterior. Revisa los logs:"
    rojo "  docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail 80"
    exit 1
}

# ── 3. Construir, avisar y levantar ─────────────────────────────────────────
# Se construye PRIMERO, con la versión vieja sirviendo: el corte dura solo lo
# que tarda en levantarse la nueva, no la construcción.
paso "Construyendo imágenes de producción"
"${COMPOSE[@]}" build || revertir

# Aviso previo y mantenimiento, como la climatología mensual (app/tasks.py):
# `MANTENIMIENTO_PROXIMO` por el hub → la app enseña una cuenta atrás que pide
# guardar; al llegar a 0 queda la pantalla de mantenimiento, que pregunta
# /api/estado/mantenimiento y RECARGA al terminar (baja la versión nueva).
# Va por redis-cli, no por el API: el API es justo lo que se va a recrear.
# AVISO_SEGUNDOS=0 lo salta (un arreglo urgente); sin nada corriendo no hay
# a quién avisar.
AVISO_SEGUNDOS="${AVISO_SEGUNDOS:-60}"
MENSAJE_DESPLIEGUE="Estamos actualizando SIMDES a una versión nueva. En unos minutos vuelve sola; lo que ya guardaste no se pierde."
EN_MANTENIMIENTO=0
redis_cli() { "${COMPOSE[@]}" exec -T simdes-redis redis-cli "$@" >/dev/null; }
quitar_mantenimiento() {
    (( EN_MANTENIMIENTO )) || return 0
    redis_cli SET simdes:status:maintenance false && redis_cli DEL simdes:status:maintenance:mensaje \
        && EN_MANTENIMIENTO=0 && verde "✓ Mantenimiento terminado: la app vuelve sola" \
        || rojo "⚠ No se pudo quitar el mantenimiento: redis-cli SET simdes:status:maintenance false"
}
# Pase lo que pase (revertir, un fallo con set -e), no se queda la app bloqueada.
trap quitar_mantenimiento EXIT
if (( ${#ANTERIOR[@]} )) && (( AVISO_SEGUNDOS > 0 )); then
    paso "Avisando a quien esté dentro (${AVISO_SEGUNDOS} s para guardar)"
    aviso="$(python3 -c 'import json,sys; print(json.dumps({"tipo":"MANTENIMIENTO_PROXIMO","payload":{"segundos":int(sys.argv[1]),"mensaje":sys.argv[2]},"destino":"todos","usuario_id":None},ensure_ascii=False))' "$AVISO_SEGUNDOS" "$MENSAJE_DESPLIEGUE")"
    # PUBLISH devuelve cuántos suscriptores lo recibieron: el hub es 1. Con 0 nadie escuchaba y el aviso no salió.
    recibieron="$("${COMPOSE[@]}" exec -T simdes-redis redis-cli PUBLISH simdes:eventos "$aviso" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$recibieron" =~ ^[0-9]+$ ]] && (( recibieron > 0 )); then
        verde "✓ Aviso previo publicado (lo recibió el hub); se espera ${AVISO_SEGUNDOS} s"
        sleep "$AVISO_SEGUNDOS"
        redis_cli SET simdes:status:maintenance:mensaje "$MENSAJE_DESPLIEGUE"
        redis_cli SET simdes:status:maintenance true && EN_MANTENIMIENTO=1
    else
        rojo "⚠ No se pudo avisar por el hub (suscriptores: ${recibieron:-ninguno}); se despliega sin aviso."
    fi
fi

paso "Levantando el stack"
"${COMPOSE[@]}" up -d --remove-orphans || revertir

# ── 4. Migraciones ──────────────────────────────────────────────────────────
# Después de levantar (necesitan la base viva) y ANTES de verificar: una
# migración pendiente deja la app respondiendo 500 en cuanto alguien toca la
# tabla que falta.
if [[ "${SIN_MIGRAR:-0}" != "1" ]]; then
    paso "Aplicando migraciones"
    "${COMPOSE[@]}" exec -T simdes-api flask db upgrade || revertir
fi

# ── 4.5. Siembra inicial del catálogo (solo la PRIMERA vez) ────────────────
# `flask seed-db` (seed.py) puebla municipios, pozos, climatología de
# referencia y el catálogo (bomba/panel_solar/controlador) — nada de esto
# viene en las migraciones. Sin este paso, un despliegue desde cero deja
# esas tablas vacías, aunque las migraciones terminen "bien".
#
# Guardado a que el catálogo esté VACÍO, y no corrido siempre: seed.py
# BORRA y reinserta bomba/panel_solar/controlador en cada corrida (es su
# propio diseño, para que el catálogo "sea el real"). Correrlo de nuevo en
# un despliegue posterior tiraría cualquier fila que haya llegado después
# por una migración de datos (hay varias: precios reales, fichas
# verificadas, enlaces de tienda) — el catálogo se quedaría más pobre, no
# más al día. Municipios/pozos/climatología SÍ son idempotentes por su
# cuenta (seed.py comprueba antes de insertar), pero como el comando es uno
# solo no se puede correr "una parte sí, la otra no": se sortea con el
# mismo guardado.
paso "Comprobando si hace falta la siembra inicial (municipios, catálogo)"
catalogo_vacio="$("${COMPOSE[@]}" exec -T simdes-api python -c '
from app import create_app, db
from sqlalchemy import text
app = create_app()
with app.app_context():
    print(db.session.execute(text("SELECT COUNT(*) FROM catalogo.controlador")).scalar())
' 2>/dev/null | tr -d "[:space:]")"
if [[ "$catalogo_vacio" == "0" ]]; then
    paso "Catálogo vacío — sembrando (flask seed-db)"
    "${COMPOSE[@]}" exec -T simdes-api flask seed-db || revertir
else
    echo "    Catálogo ya tiene datos ($catalogo_vacio controlador(es)) — no se vuelve a sembrar."
fi

# La climatología (NASA POWER), el DENUE y el resto de tareas periódicas
# (precios, tiendas, fichas del catálogo) NO se disparan aquí. Las maneja
# Celery Beat con su propio calendario (mensual/semanal/diario, ver
# app/tasks.py::beat_schedule) — meterlas en cada despliegue las correría
# de más (golpear NASA/INEGI/las tiendas en cada `git push`, no solo
# cuando hace falta). La primera carga, sobre una base recién sembrada, se
# dispara a mano UNA vez — ver docs/deploy-config-REFERENCIA.local.md.

# ── 5. Verificación 1: salud ────────────────────────────────────────────────
paso "Esperando a que el API esté sano"
sano=0
for _ in $(seq 1 30); do
    estado="$("${COMPOSE[@]}" ps --format json simdes-api 2>/dev/null \
              | python3 -c 'import sys,json
for l in sys.stdin:
    l=l.strip()
    if l:
        print(json.loads(l).get("Health",""))' 2>/dev/null | tail -1)"
    if [[ "$estado" == "healthy" ]]; then sano=1; break; fi
    sleep 3
done
(( sano )) || { rojo "✗ El API no llegó a 'healthy'"; revertir; }
verde "✓ API sano"

# ── 5.5. Recargar Nginx: se le quedó la IP vieja del API ────────────────────
# `docker compose up` recrea `simdes-api` en cada despliegue (imagen nueva),
# y le toca una IP nueva en la red interna de Docker. `simdes-nginx` casi
# nunca se recrea (su imagen/config no cambiaron), así que sigue corriendo
# con sus workers de siempre — y esos resolvieron `proxy_pass
# http://simdes-api:5000` UNA vez, al arrancar. Nginx no vuelve a resolver
# ese nombre solo: se queda apuntando a la IP vieja hasta que se recarga.
#
# Por eso la prueba de salud (arriba, contra el propio contenedor) pasaba
# bien, y la de humo (abajo, a través de Nginx) daba 502 con
# "Connection refused" al conectar a una IP que ya no existe — comprobado
# en el log real de un despliegue: el mismo síntoma, cada vez que
# `simdes-api` se recrea y `simdes-nginx` no.
#
# RECREAR el contenedor (`--force-recreate`), no solo `-s reload`.
#
# Primer intento —correcto a medias— fue re-ejecutar el propio script de
# la imagen que convierte la plantilla (`20-envsubst-on-templates.sh`) por
# `exec` y luego `-s reload`, para que un `location` nuevo en
# `nginx.conf.template` sí llegara a aplicarse (Compose no recrea
# `simdes-nginx` solo porque el archivo montado cambió de contenido: la
# definición del servicio sigue igual). Eso arregla el caso en que el
# archivo se EDITA en el propio sitio — pero `git checkout`/`pull` no
# edita en el sitio: escribe un archivo nuevo y lo renombra encima, así
# que cambia de **inodo**. Un bind mount de un solo archivo (como este)
# sigue el inodo con el que se creó el contenedor, no la ruta — así que
# `exec` seguía leyendo la plantilla VIEJA de dentro del contenedor
# aunque en el host ya estuviera la nueva. Comprobado en vivo contra el
# droplet real: tras un despliegue completo, `docker exec simdes-nginx
# grep teselas/relieve /etc/nginx/templates/nginx.conf.template` no
# encontraba nada, aunque el mismo archivo en disco sí lo tenía —y
# recrear el contenedor (`--force-recreate`) sí lo recogía al instante.
#
# `--force-recreate` de paso también resuelve el otro motivo de este
# paso (la IP nueva de `simdes-api` tras recrearse): un contenedor de
# Nginx recién nacido vuelve a resolver sus `proxy_pass` desde cero, así
# que no hace falta el `-s reload` aparte. El costo es un corte de
# segundo o dos en el puerto 80/443 mientras se recrea —aceptable aquí,
# y ya lo pagan sin aviso todos los demás servicios en cada despliegue.
paso "Recreando Nginx (toma la IP nueva del API y cualquier cambio a la plantilla)"
"${COMPOSE[@]}" up -d --force-recreate --no-deps simdes-nginx || revertir
sleep 1
quitar_mantenimiento

# ── 6. Verificación 2: humo (HTTP real a través de Nginx) ───────────────────
# Lo que de verdad importa: que un navegador reciba la app. El health-check
# del API no habría detectado que Nginx no servía `/`.
paso "Prueba de humo a través de Nginx"
fallos=0
comprobar() {
    local ruta="$1" esperado="$2" descripcion="$3"
    local code
    code="$(curl -sk -o /dev/null -w '%{http_code}' --max-time 15 \
            -H "Host: $DOMINIO" "https://localhost${ruta}" || echo 000)"
    if [[ "$code" == "$esperado" ]]; then
        verde "  ✓ ${descripcion} (${ruta} → $code)"
    else
        rojo  "  ✗ ${descripcion} (${ruta} → $code, se esperaba $esperado)"
        fallos=$((fallos+1))
    fi
}
comprobar "/"            200 "La app se sirve"
comprobar "/api/health"  200 "El API responde"

(( fallos == 0 )) || revertir

paso "Despliegue correcto"
verde "  https://${DOMINIO}"
"${COMPOSE[@]}" ps

# ── Rotación: las imágenes de los últimos N despliegues, nada más ────────
#
# Cada despliegue deja sus imágenes etiquetadas `deploy-AAAAMMDDHHMM-<commit>`
# para poder volver a ellas (ver scripts/rollback.sh), y borra las de
# despliegues más viejos que `DESPLIEGUES_GUARDADOS`. La caché de
# construcción de Docker se recorta a `CACHE_MAX`: crecía sin límite (14.9 GB
# en la droplet el 2026-10-05) y una parte basta para construir rápido.
#
# Va DESPUÉS de dar el despliegue por bueno, y si falla solo avisa: rotar
# nunca debe tumbar ni revertir un despliegue que ya funciona.
DESPLIEGUES_GUARDADOS="${DESPLIEGUES_GUARDADOS:-3}"
CACHE_MAX="${CACHE_MAX:-5gb}"
rotar_imagenes() {
    local marca svc cid nombre repo viejo
    marca="deploy-$(date +%Y%m%d%H%M)-$(git rev-parse --short HEAD 2>/dev/null || echo sin-commit)"
    for svc in $("${COMPOSE[@]}" config --services); do
        cid="$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null || true)"
        [[ -n "$cid" ]] || continue
        nombre="$(docker inspect -f '{{.Config.Image}}' "$cid")"
        repo="${nombre%%:*}"
        # Solo lo que se construye aquí; las imágenes públicas (postgres,
        # redis, nginx…) no cambian con cada despliegue.
        [[ "$repo" == simdes-* && "$repo" != simdes-rollback-* ]] || continue
        docker tag "$(docker inspect -f '{{.Image}}' "$cid")" "$repo:$marca"
        { docker images "$repo" --format '{{.Tag}}' | grep '^deploy-' || true; } \
            | sort -r | tail -n +"$((DESPLIEGUES_GUARDADOS + 1))" \
            | while read -r viejo; do docker rmi "$repo:$viejo" >/dev/null 2>&1 || true; done
    done
    docker image prune -f >/dev/null
    docker builder prune -f --max-used-space "$CACHE_MAX" >/dev/null
}
paso "Rotando imágenes (se guardan las de los últimos ${DESPLIEGUES_GUARDADOS} despliegues)"
if rotar_imagenes; then
    verde "✓ Imágenes de los últimos ${DESPLIEGUES_GUARDADOS} despliegues; caché de construcción de ${CACHE_MAX} como mucho"
else
    rojo "⚠ No se pudo rotar las imágenes (el despliegue sí quedó bien)."
fi
