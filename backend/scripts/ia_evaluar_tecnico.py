"""Anexo IV (IA): evalúa la hoja llenada por el técnico.

Calcula kappa de Cohen (técnico contra la etiqueta de plata) con IC 95 % y las
métricas del clasificador usando al técnico como verdad (con Wilson).

    python3 backend/scripts/ia_evaluar_tecnico.py hoja.csv [--variante salida_reglas_mas_similitud]
    python3 backend/scripts/ia_evaluar_tecnico.py --simular [tasa_error] [semilla]   # escribe una hoja simulada

Las rutas por defecto son las de ia_experimento.py (etiquetado/ y resultados/).
"""
import argparse
import csv
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
from ia_experimento import BASE, kappa, metricas, wilson  # noqa: E402

DECISION = {"aprobar": "aprobado", "descartar": "descartado"}


def _leer(ruta):
    with open(ruta, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def evaluar(hoja, llave, predicciones, variante="salida_reglas_mas_similitud"):
    """hoja/llave/predicciones: listas de dicts. Las filas sin decisión válida se cuentan aparte."""
    plata = {f["id"]: f["estado"] for f in llave}
    pred = {f["id"]: f[variante] for f in predicciones}
    ok = [h for h in hoja if h["decision_tecnico"].strip().lower() in DECISION]
    tec = [DECISION[h["decision_tecnico"].strip().lower()] for h in ok]
    pl = [plata[h["id"]] for h in ok]
    k, lo, hi = kappa(tec, pl)
    acuerdo = sum(a == b for a, b in zip(tec, pl))
    res = {"filas": len(hoja), "con_decision": len(ok), "sin_decision": len(hoja) - len(ok),
           "acuerdo": {"coinciden": acuerdo, "n": len(ok), "wilson95": wilson(acuerdo, len(ok)) if ok else None},
           "kappa": {"valor": k, "ic95": [lo, hi]} if ok else None,
           "desacuerdos_id": [h["id"] for h, a, b in zip(ok, tec, pl) if a != b]}
    if ok:
        res["clasificador_vs_tecnico"] = metricas([(t, pred[h["id"]], h["id"]) for h, t in zip(ok, tec)])
        res["clasificador_vs_plata_misma_muestra"] = metricas([(p, pred[h["id"]], h["id"]) for h, p in zip(ok, pl)])
    return res


def simular(hoja, llave, tasa, semilla):
    """Decisión del técnico = etiqueta de plata con `tasa` de cambios al azar."""
    rng = random.Random(semilla)
    plata = {f["id"]: f["estado"] for f in llave}
    for h in hoja:
        v = plata[h["id"]]
        if rng.random() < tasa:
            v = "descartado" if v == "aprobado" else "aprobado"
        h["decision_tecnico"] = "aprobar" if v == "aprobado" else "descartar"
        h["motivo"] = "simulado"
    return hoja


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("hoja", nargs="?", default=f"{BASE}/etiquetado/muestra_tecnico.csv")
    ap.add_argument("--llave", default=f"{BASE}/etiquetado/llave_estado.csv")
    ap.add_argument("--predicciones", default=f"{BASE}/resultados/prueba_predicciones.csv")
    ap.add_argument("--variante", default="salida_reglas_mas_similitud")
    ap.add_argument("--simular", nargs="*", metavar=("TASA", "SEMILLA"))
    a = ap.parse_args()
    if a.simular is not None:
        tasa = float(a.simular[0]) if a.simular else 0.1
        sem = int(a.simular[1]) if len(a.simular) > 1 else 7
        hoja = simular(_leer(a.hoja), _leer(a.llave), tasa, sem)
        ruta = f"{BASE}/etiquetado/muestra_tecnico_SIMULADA.csv"
        with open(ruta, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, list(hoja[0]))
            w.writeheader()
            w.writerows(hoja)
        print("hoja simulada:", ruta)
        a.hoja = ruta
    print(json.dumps(evaluar(_leer(a.hoja), _leer(a.llave), _leer(a.predicciones), a.variante),
                     ensure_ascii=False, indent=1))
