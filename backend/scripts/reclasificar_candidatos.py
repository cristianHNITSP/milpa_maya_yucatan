"""Aplica las reglas por nombre (app/scraping/clasificar.py) a los candidatos
pendientes. Por omisión solo muestra (dry-run); `--aplicar` escribe, tras
guardar un respaldo JSON de las filas que cambia.

    docker exec simdes-api python scripts/reclasificar_candidatos.py [--aplicar]
"""
import argparse
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app, db
from app.catalogo.models import ProductoCandidato
from app.scraping.clasificar import clasificar, como_kit


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--aplicar", action="store_true")
    args = ap.parse_args()
    with create_app().app_context():
        filas = ProductoCandidato.query.filter_by(estado="pendiente").order_by(ProductoCandidato.id).all()
        cambios, cuenta = [], Counter()
        print(f"{'id':>6} {'tipo antes->despues':<32} accion")
        for f in filas:
            nombre = f.titulo_pagina or f.modelo
            r = clasificar(nombre, f.tipo_producto)
            etiqueta = {"descartar": f"descartar ({r['motivo']})"}.get(r["accion"], r["accion"])
            cuenta[etiqueta] += 1
            if r["accion"] == "nada":
                continue
            print(f"{f.id:>6} {f.tipo_producto + '->' + r['tipo']:<32} {etiqueta}  | {(nombre or '')[:70]}")
            cambios.append((f, r))
        print("\n" + "\n".join(f"{n:>5}  {k}" for k, n in cuenta.most_common()), f"\n{len(filas)} pendientes")
        if not args.aplicar:
            return
        ruta = Path(f"respaldo_reclasificar_{datetime.now():%Y%m%d_%H%M%S}.json")
        ruta.write_text(json.dumps([f.to_dict() for f, _ in cambios], default=str, ensure_ascii=False, indent=1))
        print("respaldo:", ruta)
        for f, r in cambios:
            if r["accion"] == "descartar":
                # Mismo estado y nota que catalogo.routes._descartar_candidato_fila
                f.estado = "descartado"
                f.nota_revision = r["motivo"][:300]
                f.revisado_en = datetime.now(timezone.utc)
            else:
                if r["accion"] == "kit":
                    c = {"precio_mxn": f.precio_mxn, "precio_original": getattr(f, "precio_original", None),
                         "moneda": getattr(f, "moneda", None), "specs_detectadas": f.specs_detectadas}
                    if c["precio_mxn"] is not None:
                        c["precio_mxn"] = float(c["precio_mxn"])
                    como_kit(c)
                    f.specs_detectadas, f.precio_mxn = c["specs_detectadas"], None
                # ponytail: no se reabren páginas, las specs no se re-extraen con el tipo nuevo
                if r["tipo"] != f.tipo_producto:
                    if ProductoCandidato.query.filter_by(tipo_producto=r["tipo"], url=f.url).first():
                        print(f"{f.id}: ya existe ({r['tipo']}, misma url), no se cambia el tipo")
                        continue
                    f.specs_detectadas = {**(f.specs_detectadas or {}), "reclasificado_de": f.tipo_producto}
                    f.tipo_producto = r["tipo"]
        db.session.commit()


if __name__ == "__main__":
    main()
