#!/usr/bin/env bash
# Volver a las imágenes de un despliegue anterior (las guarda deploy.sh, las
# de los últimos DESPLIEGUES_GUARDADOS).
#
#   ./scripts/rollback.sh                    lista los despliegues guardados
#   ./scripts/rollback.sh deploy-…-<commit>  vuelve a ese
#
# OJO: solo cambia el CÓDIGO. Las migraciones de base de datos que trajo el
# despliegue que se deja NO se deshacen; si alguna rompe al código viejo,
# hay que bajarla a mano (`flask db downgrade <revisión>`) antes.
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile prod)

if [[ -z "${1:-}" ]]; then
    echo "Despliegues guardados (el más nuevo arriba):"
    docker images --format '{{.Tag}}' | grep '^deploy-' | sort -ru
    exit 0
fi
marca="$1"
for svc in $("${COMPOSE[@]}" config --services); do
    cid="$("${COMPOSE[@]}" ps -q "$svc" 2>/dev/null || true)"
    [[ -n "$cid" ]] || continue
    nombre="$(docker inspect -f '{{.Config.Image}}' "$cid")"
    repo="${nombre%%:*}"
    if docker image inspect "$repo:$marca" >/dev/null 2>&1; then
        docker tag "$repo:$marca" "$nombre"
        echo "  $svc → $marca"
    fi
done
"${COMPOSE[@]}" up -d --no-build
"${COMPOSE[@]}" up -d --force-recreate --no-deps simdes-nginx
echo "Listo: corriendo $marca."
