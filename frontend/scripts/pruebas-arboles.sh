#!/usr/bin/env bash
# Corre todas las pruebas de mesa del motor de árboles (src/utils/__pruebas__),
# con el cargador que permite importar los módulos reales (_vite_en_node.mjs).
# Sale con error si alguna falla, y dice cuál.
set -u
cd "$(dirname "$0")/.."
fallas=0; total=0
for f in src/utils/__pruebas__/*.check.mjs; do
    total=$((total + 1))
    if ! salida=$(node --import ./src/utils/__pruebas__/_vite_en_node.mjs "$f" 2>&1); then
        fallas=$((fallas + 1))
        echo "✗ $f"
        echo "$salida" | grep -m3 -E "FALLÓ|Error" | sed 's/^/    /'
    fi
done
echo "$((total - fallas))/$total pruebas OK"
[ "$fallas" -eq 0 ]
