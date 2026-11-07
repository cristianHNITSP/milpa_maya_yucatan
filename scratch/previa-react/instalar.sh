#!/bin/sh
# Instala piezas de devl.dev (y sus dependencias de coss.com/ui) una a una, con reintentos.
for n in "$@"; do
  for i in 1 2 3; do
    case "$n" in *://*) u="$n" ;; *) u="https://devl.dev/r/$n.json" ;; esac
    npx shadcn@latest add "$u" --yes --overwrite >/dev/null 2>&1 && { echo "ok $n"; break; }
    [ $i = 3 ] && echo "FALLO $n"; sleep 2
  done
done
