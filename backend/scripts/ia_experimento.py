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
import json
import math
import os
import random
import re
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.catalogo.campos import CAMPOS_DEL_MOTOR  # noqa: E402  (puro: sus modelos se importan perezosamente)
from app.scraping.clasificar import clasificar  # noqa: E402
from app.scraping.similitud import Indice, jaccard, normalizar, tokens  # noqa: E402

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


def _es_codigo(s):
    return (any(ch.isalpha() for ch in s) and any(ch.isdigit() for ch in s)) or (s.isdigit() and len(s) >= 2)


def codigos(modelo):
    """Códigos de modelo de un nombre: cada fragmento separado por espacios, sin
    guiones, puntos ni comas internos («SQF-1,2-3» -> sqf123, «3A-10» -> 3a10), si tiene
    letra y dígito o es un número de 2+ cifras; más las uniones de hasta 4 tokens
    contiguos («JP 4-54» -> jp4, jp454, 454)."""
    cods = set()
    for frag in (modelo or "").split():
        f = normalizar(frag).replace(" ", "")
        if _es_codigo(f):
            cods.add(f)
    tk = tokens(modelo, quitar_vacias=False)
    for i in range(len(tk)):
        for j in range(i + 1, min(i + 4, len(tk))):
            s = "".join(tk[i:j + 1])
            if _es_codigo(s):
                cods.add(s)
    return cods


def rasgos(candidatos, altas):
    """Añade a cada candidato: origen, origen_etiqueta, regla, compl, precio,
    cos_prev, jac_prev, cos_cand y los de D-2: cod_prev, prod_cos / prod_cod (producto previo
    más parecido por coseno / por códigos), referencia (producto_relacionado_id con alta previa),
    prod_ref (ese producto)."""
    por_tipo_altas = {}
    for a in sorted(altas, key=lambda a: _fecha(a["created_at"])):
        a["_cod"] = codigos(a["modelo"])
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
        c["cos_prev"] = c["jac_prev"] = c["cod_prev"] = 0.0
        c["prod_cos"] = c["prod_cod"] = c["prod_ref"] = None
        prev = por_tipo_altas.get(t, [])[:n_prev]
        if n_prev:
            if (t, n_prev) not in indices:
                indices[(t, n_prev)] = Indice([_texto(a) for a in prev])
            i, c["cos_prev"], c["jac_prev"] = indices[(t, n_prev)].mas_parecidos(_texto(c), k=1)[0]
            c["prod_cos"] = prev[i]
            cc, marca = codigos(c["modelo"]), normalizar(c["marca"])
            for a in prev:      # misma marca normalizada; sin marca, sin filtro
                if marca and normalizar(a["marca"]) != marca:
                    continue
                j = jaccard(cc, a["_cod"])
                if j > c["cod_prev"]:
                    c["cod_prev"], c["prod_cod"] = j, a
        rel = c["producto_relacionado_id"]
        c["prod_ref"] = next((a for a in prev if a["id"] == rel), None) if rel else None
        c["referencia"] = c["prod_ref"] is not None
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


# --------------------------------------------- D-2: duplicado del catálogo
# Referencia RUIDOSA: `producto_relacionado_id` significa «relacionado», no siempre «el mismo»
# (ECO-WORTHY 594 -> HYUNDAI, AQUA PAK 05N -> FIX15E). Los candidatos sin referencia se cuentan
# como no duplicados aunque algunos lo sean.

UMBRALES = [0.01] + [i / 20 for i in range(1, 21)]


def predice_dup(r, uc, ud):
    """Duplicado si cos_prev >= uc o cod_prev >= ud (un umbral None no se usa)."""
    return (uc is not None and r["cos_prev"] >= uc) or (ud is not None and r["cod_prev"] >= ud)


def dup_metricas(filas, uc, ud, z=1.96):
    tp = sum(predice_dup(r, uc, ud) and r["referencia"] for r in filas)
    fp = sum(predice_dup(r, uc, ud) and not r["referencia"] for r in filas)
    fn = sum(not predice_dup(r, uc, ud) and r["referencia"] for r in filas)
    prec = tp / (tp + fp) if tp + fp else None
    rec = tp / (tp + fn) if tp + fn else None
    f1 = 2 * prec * rec / (prec + rec) if prec and rec else (0.0 if prec is not None and rec is not None else None)
    return {"umbral_cos": uc, "umbral_cod": ud, "n": len(filas), "positivos": tp + fn, "TP": tp, "FP": fp, "FN": fn,
            "TN": len(filas) - tp - fp - fn, "precision": prec, "wilson_precision": wilson(tp, tp + fp, z),
            "exhaustividad": rec, "wilson_exhaustividad": wilson(tp, tp + fn, z), "f1": f1}


def ajustar_dup(ajuste, modo, minimo=0.90):
    """Rejilla de umbrales en AJUSTE: máximo F1 con precisión ≥ `minimo`. Devuelve (uc, ud)
    o None si ninguno cumple. modo: cos | cod | or."""
    mejor = None
    for uc in (UMBRALES if modo in ("cos", "or") else [None]):
        for ud in (UMBRALES if modo in ("cod", "or") else [None]):
            m = dup_metricas(ajuste, uc, ud)
            if m["precision"] is None or m["precision"] < minimo or not m["f1"]:
                continue
            if mejor is None or (m["f1"], m["precision"]) > mejor[0]:
                mejor = ((m["f1"], m["precision"]), (uc, ud))
    return mejor[1] if mejor else None


def duplicados(ajuste, prueba):
    out = {"nota": "referencia ruidosa: producto_relacionado_id = relacionado, no siempre el mismo; "
                   "sin referencia cuenta como no duplicado",
           "referencias": {"ajuste": sum(r["referencia"] for r in ajuste),
                           "prueba": sum(r["referencia"] for r in prueba),
                           "con_producto_relacionado_id_total": sum(bool(r["producto_relacionado_id"])
                                                                   for r in ajuste + prueba)}}
    elegidos = {}
    for modo in ("cos", "cod", "or"):
        u = ajustar_dup(ajuste, modo)
        elegidos[modo] = u
        out[modo] = {"umbrales_ajuste": u,
                     "ajuste": dup_metricas(ajuste, *u) if u else None,
                     "prueba": dup_metricas(prueba, *u) if u else dup_metricas(prueba, None, None)}
    return out, elegidos


def filas_discordantes(prueba, u_or, u_cos, u_cod):
    """TODOS los casos de PRUEBA donde la predicción (cos OR cod) y la referencia no coinciden."""
    filas = []
    for r in prueba:
        pred = predice_dup(r, *u_or) if u_or else False
        if pred == r["referencia"]:
            continue
        p = r["prod_ref"] or r["prod_cod"] or r["prod_cos"]
        filas.append({"id": r["id"], "tipo": r["tipo_producto"], "estado": r["estado"], "marca": r["marca"],
                      "modelo": r["modelo"], "marca_producto": p["marca"] if p else "",
                      "modelo_producto": p["modelo"] if p else "",
                      "producto_mostrado": "relacionado" if r["prod_ref"] else ("mas_parecido_cod" if r["prod_cod"] else "mas_parecido_cos"),
                      "cos": f"{r['cos_prev']:.4f}", "cod": f"{r['cod_prev']:.4f}",
                      "referencia": int(r["referencia"]), "pred_or": int(pred),
                      "pred_cos": int(bool(u_cos) and predice_dup(r, *u_cos)),
                      "pred_cod": int(bool(u_cod) and predice_dup(r, *u_cod))})
    return filas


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
    for c in ajuste:
        c["particion"] = "ajuste"
    for c in prueba:
        c["particion"] = "prueba"
    _escribir(f"{base}/resultados/rasgos_todos.csv", sorted(cand, key=lambda c: int(c["id"])),
              ["id", "tipo_producto", "origen", "estado", "origen_etiqueta", "particion", "regla", "compl", "precio",
               "cos_prev", "jac_prev", "cos_cand", "cod_prev", "encontrado_en"])
    res["d2_duplicado_catalogo"], elegidos = duplicados(ajuste, prueba)
    _escribir(f"{base}/resultados/duplicados_discordantes.csv",
              filas_discordantes(prueba, elegidos["or"], elegidos["cos"], elegidos["cod"]),
              ["id", "tipo", "estado", "marca", "modelo", "marca_producto", "modelo_producto", "producto_mostrado",
               "cos", "cod", "referencia", "pred_or", "pred_cos", "pred_cod"])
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
