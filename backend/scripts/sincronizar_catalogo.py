#!/usr/bin/env python3
"""Lleva el catálogo de un entorno a otro SIN pisar lo que ya hay.

    # en el origen (dev):
    docker exec simdes-api python scripts/sincronizar_catalogo.py exportar > catalogo.json
    # en el destino (producción):
    docker exec -i simdes-api python scripts/sincronizar_catalogo.py importar [--dry-run] < catalogo.json

── Regla ───────────────────────────────────────────────────────────────
Pedido tal cual: "manda los datos del catálogo que tengo en dev a
producción; ojo, si existe no los pongas, o en todo caso ponlos si hacen
falta datos para complementar".

  · Un producto que NO existe en el destino (por marca+modelo; la tubería
    por modelo, que es único) se da de ALTA con todos sus campos.
  · Uno que YA existe solo se COMPLEMENTA: se rellenan los campos que en el
    destino están vacíos (NULL) y en el origen no. Nunca se sobreescribe un
    valor presente — el precio, el stock y las fechas de verificación del
    destino son suyos, los mueven sus propias tareas.
  · `id`, fechas y contadores de las tareas no viajan.

Idempotente: correrlo dos veces no cambia nada la segunda.
"""
import argparse
import json
import sys
from datetime import date, datetime
from decimal import Decimal

sys.path.insert(0, "/app")
from app import create_app, db  # noqa: E402
from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia  # noqa: E402

TABLAS = [("bomba", Bomba), ("panel_solar", PanelSolar), ("controlador", Controlador), ("tuberia", Tuberia)]
NO_VIAJAN = {"id", "created_at", "updated_at", "deleted_at", "visitas_agotado", "specs_verificadas_en"}


def _clave(modelo, fila):
    """La identidad de un producto: `clave` cuando la tabla la tiene (bomba:
    'MARCA | MODELO' de siembra, única y estable aunque el modelo se
    reescriba a mano), el modelo en la tubería (único), y marca+modelo en
    el resto."""
    if hasattr(fila, "clave") and getattr(fila, "clave", None):
        return ("clave", fila.clave)
    return (fila.modelo,) if modelo is Tuberia else (fila.marca, fila.modelo)


def _clave_de_dict(modelo, fila):
    if fila.get("clave"):
        return ("clave", fila["clave"])
    return (fila["modelo"],) if modelo is Tuberia else (fila.get("marca"), fila["modelo"])


def _columnas(modelo):
    return [c.name for c in modelo.__table__.columns if c.name not in NO_VIAJAN]


def _plano(v):
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    return v


def exportar():
    app = create_app()
    salida = {}
    with app.app_context():
        for nombre, modelo in TABLAS:
            filas = modelo.query.filter(modelo.deleted_at.is_(None)).order_by(modelo.id).all()
            salida[nombre] = [{c: _plano(getattr(f, c)) for c in _columnas(modelo)} for f in filas]
    json.dump(salida, sys.stdout, ensure_ascii=False, indent=1)


def importar(dry_run: bool):
    datos = json.load(sys.stdin)
    app = create_app()
    with app.app_context():
        for nombre, modelo in TABLAS:
            altas = complementados = iguales = 0
            existentes = {_clave(modelo, f): f for f in modelo.query.all()}
            for fila in datos.get(nombre, []):
                clave = _clave_de_dict(modelo, fila)
                obj = existentes.get(clave)
                if obj is None:
                    if not dry_run:
                        db.session.add(modelo(**{k: v for k, v in fila.items() if k in _columnas(modelo)}))
                    altas += 1
                    print(f"  [alta        ] {nombre}: {' '.join(str(x) for x in clave)}")
                    continue
                rellenos = []
                for k, v in fila.items():
                    if k not in _columnas(modelo) or v is None:
                        continue
                    if getattr(obj, k, None) is None:
                        if not dry_run:
                            setattr(obj, k, v)
                        rellenos.append(k)
                if rellenos:
                    complementados += 1
                    print(f"  [complementa ] {nombre}: {' '.join(str(x) for x in clave)} ← {', '.join(rellenos)}")
                else:
                    iguales += 1
            print(f"{nombre}: {altas} altas, {complementados} complementados, {iguales} ya completos"
                  f"{' (DRY RUN)' if dry_run else ''}")
        if not dry_run:
            db.session.commit()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("accion", choices=["exportar", "importar"])
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    if args.accion == "exportar":
        exportar()
    else:
        importar(args.dry_run)
