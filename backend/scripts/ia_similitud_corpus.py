"""Anexo IV (IA): por cada candidato del bot, el producto del catálogo más parecido.

Solo lee dos CSV y escribe otro; no toca base de datos ni producción.

    python3 backend/scripts/ia_similitud_corpus.py [candidatos.csv] [catalogo.csv] [salida.csv]
"""
import csv
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.scraping.similitud import Indice  # noqa: E402

BASE = ("/tmp/claude-1000/-home-pomostropo-Documentos-milpa-maya-yucatan/"
        "2520892d-1fd2-4357-a3db-bbafa2538561/scratchpad/anexo/corpus")


def _texto(fila):
    return f"{fila.get('marca') or ''} {fila.get('modelo') or ''}"


def main(cand, cat, salida):
    with open(cand, newline="", encoding="utf-8") as f:
        candidatos = list(csv.DictReader(f))
    with open(cat, newline="", encoding="utf-8") as f:
        catalogo = list(csv.DictReader(f))

    # Un índice por tipo de producto: el IDF se calcula con el catálogo de ese tipo.
    por_tipo = {}
    for p in catalogo:
        por_tipo.setdefault(p["tipo"], []).append(p)
    indices = {t: Indice([_texto(p) for p in ps]) for t, ps in por_tipo.items()}

    with open(salida, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "tipo", "estado", "mejor_producto_id", "coseno", "jaccard"])
        for c in candidatos:
            t = c["tipo_producto"]
            if t not in indices:
                w.writerow([c["id"], t, c["estado"], "", "", ""])
                continue
            i, cos, jac = indices[t].mas_parecidos(_texto(c), k=1)[0]
            w.writerow([c["id"], t, c["estado"], por_tipo[t][i]["id"], f"{cos:.4f}", f"{jac:.4f}"])
    print(f"{len(candidatos)} candidatos -> {salida}")


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0] if a else f"{BASE}/candidatos.csv",
         a[1] if len(a) > 1 else f"{BASE}/catalogo.csv",
         a[2] if len(a) > 2 else f"{BASE}/similitud_salida.csv")
