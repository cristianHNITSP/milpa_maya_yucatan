#!/usr/bin/env bash
# Certificado autofirmado para la entrada HTTPS + HTTP/2 de desarrollo
# (servicio simdes-edge en docker-compose.override.yml).
#
# Por qué hace falta: los navegadores solo hablan HTTP/2 sobre TLS, y Vite
# vuelve a HTTP/1.1 en cuanto hay `server.proxy`. En HTTP/1.1 el navegador abre
# como mucho 6 conexiones al mismo origen, y el mapa pide decenas de rangos de
# PMTiles a la vez (dosel, uso de suelo, calles, edificios, relieve): al alejar
# la cámara se hacían fila. Además HTTPS es lo que deja usar la geolocalización
# desde el teléfono en la misma wifi (http://<ip> no es contexto seguro).
#
# Incluye localhost, 127.0.0.1 y las IPs de esta máquina en la red local. El
# navegador avisa una vez (autofirmado): se acepta y listo.
#
#   scripts/cert-dev.sh           # genera si no existe
#   scripts/cert-dev.sh --force   # regenera (p. ej. cambió la IP de la wifi)
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=backend/nginx/certs-dev
mkdir -p "$DIR"
if [[ -f "$DIR/fullchain.pem" && "${1:-}" != "--force" ]]; then
    echo "Ya existe $DIR/fullchain.pem (usa --force para regenerar)"
    exit 0
fi
SAN="DNS:localhost,IP:127.0.0.1"
for ip in $(hostname -I 2>/dev/null); do
    [[ "$ip" == *:* || "$ip" == 172.* ]] && continue   # sin IPv6 ni redes de Docker
    SAN="$SAN,IP:$ip"
done
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 825 \
    -keyout "$DIR/privkey.pem" -out "$DIR/fullchain.pem" \
    -subj "/CN=SIMDES desarrollo" -addext "subjectAltName=$SAN" 2>/dev/null
chmod 644 "$DIR/fullchain.pem" "$DIR/privkey.pem"
echo "Certificado en $DIR ($SAN)"
