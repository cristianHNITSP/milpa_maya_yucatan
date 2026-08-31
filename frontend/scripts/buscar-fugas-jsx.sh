#!/usr/bin/env bash
# ── Código que se pinta como TEXTO en la pantalla ───────────────────────────
#
# Un ternario sin llaves dentro de JSX NO es un error de sintaxis:
#
#     <div>                          <div>
#       cargando ? (         vs        {cargando ? (
#         <Lista />                       <Lista />
#       ) : null                       ) : null}
#     </div>                         </div>
#
# El de la izquierda compila igual de bien y pinta la cadena "cargando ? (" en
# la pantalla del usuario. Ni `vite build` ni ESLint lo ven: para ellos es
# texto perfectamente válido, como cualquier otro rótulo.
#
# Pasó de verdad al partir la pestaña de Proyectos en dos columnas: el usuario
# vio el código fuente de la aplicación intercalado entre sus proyectos, y lo
# reportó con captura. Las dos herramientas del proyecto daban verde.
#
# Esto compila cada .jsx y busca, entre las cadenas del resultado, cualquiera
# que se parezca a código: un identificador seguido de `? (` o de `.length ===`.
set -euo pipefail
cd "$(dirname "$0")/.."

salida=$(mktemp -d)
trap 'rm -rf "$salida"' EXIT

# shellcheck disable=SC2046
npx --yes esbuild $(find src -name '*.jsx') \
    --loader:.jsx=jsx --jsx=automatic --outdir="$salida" --outbase=src \
    --log-level=error

fugas=$(grep -rhoE '"[^"]{0,80}[a-zA-Z_$][a-zA-Z0-9_$]*[[:space:]]*(\?[[:space:]]*\(|\.length[[:space:]]*===)[^"]{0,80}"' \
        "$salida" | sort -u || true)

if [ -n "$fugas" ]; then
    echo "Hay código pintándose como texto en la pantalla:"
    echo "$fugas" | sed 's/^/  /'
    echo
    echo 'Suele ser un ternario al que le faltan las llaves: {cond ? (...) : (...)}'
    exit 1
fi

echo "sin fugas en $(find src -name '*.jsx' | wc -l) archivos .jsx"
