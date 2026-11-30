"""Anexo IV (IA): ¿se puede automatizar la revisión de candidatos del bot de tiendas?

Lee candidatos.csv y catalogo_altas.csv (solo CSV; no toca base ni producción) y
compara dos clasificadores de tres salidas (auto_aprobar, auto_descartar,
revisar_humano): solo reglas, y reglas + similitud TF-IDF.

    python3 backend/scripts/ia_experimento.py [carpeta_anexo]

Fugas que se evitan o se declaran:
  - Cada candidato solo se compara con el catálogo dado de alta ANTES de su
    `encontrado_en` (el IDF de ese catálogo previo, también).
  - cos_cand compara con candidatos encontrados antes (duplicados); su IDF sale
    del texto de todos los candidatos del tipo, sin etiquetas.
  - Las etiquetas (estado) son de PLATA: salieron de reglas (nota_revision);
    se reporta el resultado por origen de la etiqueta.
"""
import csv
import importlib.util
import json
import math
import os
import random
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.catalogo.campos import CAMPOS_DEL_MOTOR  # noqa: E402  (puro: sus modelos se importan perezosamente)
from app.scraping.similitud import Indice  # noqa: E402

try:
    from app.scraping.clasificar import clasificar
except ImportError:  # ponytail: clasificar.py aún no está en esta rama; se carga del checkout principal
    _ruta = os.environ.get("IA_CLASIFICAR",
                           "/home/pomostropo/Documentos/milpa_maya_yucatan/backend/app/scraping/clasificar.py")
    _spec = importlib.util.spec_from_file_location("clasificar_ia", _ruta)
    _m = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(_m)
    clasificar = _m.clasificar

BASE = ("/tmp/claude-1000/-home-pomostropo-Documentos-milpa-maya-yucatan/"
        "2520892d-1fd2-4357-a3db-bbafa2538561/scratchpad/anexo")
SEMILLA = 20261129
APR, DESC, HUM = "auto_aprobar", "auto_descartar", "revisar_humano"


# ---------------------------------------------------------------- estadística

def wilson(k, n, z=1.96):
    """Intervalo de Wilson para una proporción k/n (95 % con z=1.96)."""
    if n == 0:
        return (0.0, 1.0)
    p, z2 = k / n, z * z
    centro = (p + z2 / (2 * n)) / (1 + z2 / n)
    mitad = z * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / (1 + z2 / n)
    return (max(0.0, centro - mitad), min(1.0, centro + mitad))


def kappa(a, b, z=1.96):
    """Kappa de Cohen entre dos listas de etiquetas, con IC 95 % (error estándar
    asintótico simple: sqrt(po(1-po) / (n (1-pe)²)))."""
    n = len(a)
    po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in set(a) | set(b))
    if pe == 1:
        return (1.0 if po == 1 else 0.0, 0.0, 1.0)
    k = (po - pe) / (1 - pe)
    se = math.sqrt(po * (1 - po) / (n * (1 - pe) ** 2))
    return (k, k - z * se, k + z * se)


def dividir_estratificado(filas, clave, semilla=SEMILLA):
    """50/50 por estrato: (ajuste, prueba). Dentro de cada estrato se baraja con
    la semilla y la mitad (redondeada hacia abajo) va a ajuste."""
    rng = random.Random(semilla)
    estratos = {}
    for f in filas:
        estratos.setdefault(clave(f), []).append(f)
    ajuste, prueba = [], []
    for k in sorted(estratos):
        g = estratos[k][:]
        rng.shuffle(g)
        m = len(g) // 2
        ajuste += g[:m]
        prueba += g[m:]
    return ajuste, prueba


def muestra_proporcional(filas, clave, total, semilla=SEMILLA):
    """Muestra estratificada proporcional (resto mayor). Devuelve (filas, conteo por estrato)."""
    rng = random.Random(semilla)
    estratos = {}
    for f in filas:
        estratos.setdefault(clave(f), []).append(f)
    cuota = {k: total * len(g) / len(filas) for k, g in estratos.items()}
    asign = {k: min(int(q), len(estratos[k])) for k, q in cuota.items()}
    faltan = total - sum(asign.values())
    for k in sorted(cuota, key=lambda k: (-(cuota[k] - int(cuota[k])), str(k))):
        if faltan <= 0:
            break
        if asign[k] < len(estratos[k]):
            asign[k] += 1
            faltan -= 1
    sel = []
    for k in sorted(estratos):
        g = estratos[k][:]
        rng.shuffle(g)
        sel += g[:asign[k]]
    return sel, {k: (asign[k], len(estratos[k])) for k in sorted(estratos)}


# -------------------------------------------------------------------- rasgos

def origen_de(c):
    if c["en_peninsula"] == "t":
        return "peninsula"
    if c["pais_origen"] not in ("", "MX") or c["moneda"] not in ("", "MXN"):
        return "extranjero"
    return "nacional"


def origen_etiqueta(c):
    n = c["nota_revision"]
    if c["estado"] == "aprobado":
        return "aprobado"
    for clave, frag in (("sin_datos", "sin los datos"), ("fuera_de_rango", "fuera de rango"),
                        ("pagina_tienda", "la página de la tienda"), ("revision_manual", "revisión manual"),
                        ("articulo_o_listado", "articulo_o_listado"),
                        ("controlador_de_baterias", "controlador_de_baterias")):
        if frag in n:
            return clave
    return "otro"


def completitud(tipo, specs):
    """Fracción de los campos indispensables del motor (CAMPOS_DEL_MOTOR, verdadero
    o condicional) que aparecen con valor en specs_detectadas."""
    ind = [k for k, v in CAMPOS_DEL_MOTOR.get(tipo, {}).items() if v["indispensable"]]
    return sum(specs.get(k) is not None for k in ind) / len(ind) if ind else 1.0


def _fecha(s):
    return datetime.fromisoformat(s)


def _texto(f):
    return f"{f.get('marca') or ''} {f.get('modelo') or ''}"


def rasgos(candidatos, altas):
    """Añade a cada candidato: origen, origen_etiqueta, regla, compl, precio,
    cos_prev, jac_prev, cos_cand."""
    por_tipo_altas = {}
    for a in sorted(altas, key=lambda a: _fecha(a["created_at"])):
        por_tipo_altas.setdefault(a["tipo"], []).append(a)
    fechas_altas = {t: [_fecha(a["created_at"]) for a in v] for t, v in por_tipo_altas.items()}
    indices = {}                      # (tipo, n_previos) -> Indice
    por_tipo_cand = {}
    for c in candidatos:
        c["_t"] = _fecha(c["encontrado_en"])
        por_tipo_cand.setdefault(c["tipo_producto"], []).append(c)
    for c in candidatos:
        t = c["tipo_producto"]
        specs = json.loads(c["specs_detectadas"] or "null") or {}
        c["origen"], c["origen_etiqueta"] = origen_de(c), origen_etiqueta(c)
        c["regla"] = clasificar(c["titulo_pagina"] or c["modelo"], t)["accion"]
        c["compl"] = completitud(t, specs)
        c["precio"] = bool(c["precio_mxn"]) and float(c["precio_mxn"]) > 0
        n_prev = sum(f < c["_t"] for f in fechas_altas.get(t, []))
        c["n_catalogo_previo"] = n_prev
        c["cos_prev"] = c["jac_prev"] = 0.0
        if n_prev:
            if (t, n_prev) not in indices:
                indices[(t, n_prev)] = Indice([_texto(a) for a in por_tipo_altas[t][:n_prev]])
            _, c["cos_prev"], c["jac_prev"] = indices[(t, n_prev)].mas_parecidos(_texto(c), k=1)[0]
    for t, grupo in por_tipo_cand.items():
        ind = Indice([_texto(c) for c in grupo])
        for i, c in enumerate(grupo):
            antes = [j for j, o in enumerate(grupo) if (o["_t"], int(o["id"])) < (c["_t"], int(c["id"]))]
            sims = {j: s for j, s, _ in ind.mas_parecidos(_texto(c), k=len(grupo))}
            c["cos_cand"] = max((sims[j] for j in antes), default=0.0)
    return candidatos


# ------------------------------------------------------------- clasificador

def decidir(r, p, sim=False):
    """Salida de tres valores. `p`: c_desc, c_apr, req_precio, desc_regla
    (no|descartar|todas), sin_extranjero; con `sim`: cos_apr, cos_desc, dup."""
    if p["desc_regla"] == "todas" and r["regla"] != "nada":
        return DESC
    if p["desc_regla"] == "descartar" and r["regla"] == "descartar":
        return DESC
    if sim and r["cos_cand"] >= p["dup"]:
        return DESC
    if p["req_precio"] and not r["precio"]:
        return DESC
    if r["compl"] < p["c_desc"]:
        return DESC
    if sim and r["cos_prev"] < p["cos_desc"]:
        return DESC
    if (r["compl"] >= p["c_apr"] and r["regla"] == "nada" and (r["precio"] or not p["req_precio"])
            and not (p["sin_extranjero"] and r["origen"] == "extranjero")
            and (not sim or r["cos_prev"] >= p["cos_apr"])):
        return APR
    return HUM


def _rejilla(sim):
    for c_desc in (0.0, 0.25, 0.5, 0.75, 1.0):
        for c_apr in (0.5, 0.75, 1.0, 1.01):  # 1.01 = nunca aprobar solo
            for req in (True, False):
                for dr in ("no", "descartar", "todas"):
                    for se in (False, True):
                        base = dict(c_desc=c_desc, c_apr=c_apr, req_precio=req, desc_regla=dr, sin_extranjero=se)
                        if not sim:
                            yield base
                            continue
                        for ca in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5):
                            for cd in (0.0, 0.05, 0.1, 0.15, 0.2):
                                for dup in (0.8, 0.9, 0.95, 1.01):
                                    yield {**base, "cos_apr": ca, "cos_desc": cd, "dup": dup}


def pares(filas, salidas):
    return [(f["estado"], s, f["id"]) for f, s in zip(filas, salidas)]


def metricas(par, z=1.96):
    """par: [(verdad 'aprobado'|'descartado', salida, id)]."""
    n = len(par)
    out = {"n": n}
    mat = {s: {"aprobado": 0, "descartado": 0} for s in (APR, DESC, HUM)}
    for v, s, _ in par:
        mat[s][v] += 1
    out["matriz"] = mat
    out["cobertura"] = (n - sum(mat[HUM].values())) / n if n else 0.0
    for s, v in ((APR, "aprobado"), (DESC, "descartado")):
        dec, tp = sum(mat[s].values()), mat[s][v]
        total = sum(mat[x][v] for x in mat)
        prec = tp / dec if dec else None
        rec = tp / total if total else None
        f1 = 2 * prec * rec / (prec + rec) if prec and rec else (0.0 if dec and total else None)
        out[s] = {"n_auto": dec, "aciertos": tp, "precision": prec, "wilson95": wilson(tp, dec, z),
                  "exhaustividad": rec, "f1": f1}
    out["falsos_aprobados"] = [i for v, s, i in par if s == APR and v == "descartado"]
    return out


def ajustar(ajuste, sim, minimo=0.95):
    """Rejilla en AJUSTE: máxima cobertura con precisión ≥ `minimo` en cada salida
    automática (una salida vacía cumple). Desempate: primer hallazgo de la rejilla."""
    mejor = None
    for p in _rejilla(sim):
        m = metricas(pares(ajuste, [decidir(r, p, sim) for r in ajuste]))
        if any(m[s]["precision"] is not None and m[s]["precision"] < minimo for s in (APR, DESC)):
            continue
        if mejor is None or m["cobertura"] > mejor[0]:
            mejor = (m["cobertura"], p)
    return mejor[1], mejor[0]


# ---------------------------------------------------------------------- main

def _leer(ruta):
    with open(ruta, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _escribir(ruta, filas, campos):
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    with open(ruta, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, campos, extrasaction="ignore")
        w.writeheader()
        w.writerows(filas)


def _specs_legibles(c):
    s = json.loads(c["specs_detectadas"] or "null") or {}
    return "; ".join(f"{k}={v}" for k, v in s.items() if not k.startswith("precio_kit") and k != "reclasificado_de")


def evaluar(prueba, params):
    """Métricas de PRUEBA: global, por tipo, por origen, por origen de la etiqueta."""
    res = {}
    for nombre, sim in (("solo_reglas", False), ("reglas_mas_similitud", True)):
        sal = [decidir(r, params[nombre], sim) for r in prueba]
        for r, s in zip(prueba, sal):
            r["salida_" + nombre] = s
        v = {"parametros": params[nombre], "global": metricas(pares(prueba, sal))}
        for campo, clave in (("por_tipo", "tipo_producto"), ("por_origen", "origen")):
            v[campo] = {}
            for val in sorted({r[clave] for r in prueba}):
                idx = [i for i, r in enumerate(prueba) if r[clave] == val]
                v[campo][val] = metricas(pares([prueba[i] for i in idx], [sal[i] for i in idx]))
        v["por_origen_etiqueta"] = {}
        for val in sorted({r["origen_etiqueta"] for r in prueba}):
            g = [(r, s) for r, s in zip(prueba, sal) if r["origen_etiqueta"] == val]
            v["por_origen_etiqueta"][val] = {
                "n": len(g), **{s: sum(x == s for _, x in g) for s in (APR, DESC, HUM)},
                "aciertos_auto": sum((s == APR) == (r["estado"] == "aprobado") for r, s in g if s != HUM)}
        # subconjunto sin etiquetas derivadas de reglas (aprobados, revisión manual, página de tienda, otro)
        g = [(r, s) for r, s in zip(prueba, sal)
             if r["origen_etiqueta"] in ("aprobado", "revision_manual", "pagina_tienda", "otro")]
        v["sin_etiquetas_de_regla"] = metricas(pares([r for r, _ in g], [s for _, s in g]))
        res[nombre] = v
    return res


def main(base=BASE):
    cand = _leer(f"{base}/corpus/candidatos.csv")
    altas = _leer(f"{base}/corpus/catalogo_altas.csv")
    rasgos(cand, altas)
    ajuste, prueba = dividir_estratificado(cand, lambda c: (c["tipo_producto"], c["origen"]))
    params, cob_ajuste = {}, {}
    for nombre, sim in (("solo_reglas", False), ("reglas_mas_similitud", True)):
        params[nombre], cob_ajuste[nombre] = ajustar(ajuste, sim)
    res = {"semilla": SEMILLA,
           "conteos": {"total": len(cand), "ajuste": len(ajuste), "prueba": len(prueba),
                       "origen": _cuenta(cand, "origen"), "origen_etiqueta": _cuenta(cand, "origen_etiqueta"),
                       "estado_ajuste": _cuenta(ajuste, "estado"), "estado_prueba": _cuenta(prueba, "estado")},
           "cobertura_en_ajuste": cob_ajuste, "prueba": evaluar(prueba, params)}

    dias = {}
    for c in cand:
        d = dias.setdefault(c["encontrado_en"][:10], {"aprobado": 0, "descartado": 0})
        d[c["estado"]] += 1
    acum, filas, a, d_ = 0, [], 0, 0
    for dia in sorted(dias):
        a += dias[dia]["aprobado"]
        d_ += dias[dia]["descartado"]
        filas.append({"fecha": dia, "nuevos_aprobado": dias[dia]["aprobado"], "nuevos_descartado": dias[dia]["descartado"],
                      "acum_aprobado": a, "acum_descartado": d_, "acum_total": a + d_})
    res["crecimiento"] = filas
    _escribir(f"{base}/resultados/crecimiento.csv", filas, list(filas[0]))
    campos = ["id", "tipo_producto", "origen", "estado", "origen_etiqueta", "regla", "compl", "precio",
              "cos_prev", "jac_prev", "cos_cand", "salida_solo_reglas", "salida_reglas_mas_similitud"]
    _escribir(f"{base}/resultados/prueba_predicciones.csv", prueba, campos)
    with open(f"{base}/resultados/resultados.json", "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)

    # hoja del técnico: 166 de PRUEBA, estratos tipo × origen × estado, sin la etiqueta
    muestra, conteo = muestra_proporcional(prueba, lambda c: (c["tipo_producto"], c["origen"], c["estado"]), 166)
    random.Random(SEMILLA).shuffle(muestra)
    hoja = [{"n": i, "id": c["id"], "tipo": c["tipo_producto"], "marca": c["marca"], "modelo": c["modelo"],
             "titulo_pagina": c["titulo_pagina"], "tienda": c["tienda"], "url": c["url"],
             "precio_mxn": c["precio_mxn"], "moneda": c["moneda"], "specs_clave": _specs_legibles(c),
             "decision_tecnico": "", "motivo": "", "notas": ""} for i, c in enumerate(muestra, 1)]
    _escribir(f"{base}/etiquetado/muestra_tecnico.csv", hoja, list(hoja[0]))
    _escribir(f"{base}/etiquetado/llave_estado.csv",
              [{"n": h["n"], "id": c["id"], "estado": c["estado"], "origen_etiqueta": c["origen_etiqueta"]}
               for h, c in zip(hoja, muestra)], ["n", "id", "estado", "origen_etiqueta"])
    res["muestra_tecnico"] = {"n": len(muestra), "por_estrato": {"|".join(k): v for k, v in conteo.items()}}
    with open(f"{base}/resultados/resultados.json", "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: res[k] for k in ("conteos", "cobertura_en_ajuste")}, ensure_ascii=False, indent=1))


def _cuenta(filas, campo):
    c = {}
    for f in filas:
        c[f[campo]] = c.get(f[campo], 0) + 1
    return dict(sorted(c.items()))


if __name__ == "__main__":
    main(*(sys.argv[1:2]))
