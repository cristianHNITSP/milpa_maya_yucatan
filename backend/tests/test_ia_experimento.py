"""Pruebas chicas del experimento de IA (Anexo IV): Wilson, kappa, división y clasificador."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
from ia_experimento import (  # noqa: E402
    APR, DESC, HUM, ajustar, completitud, decidir, dividir_estratificado, kappa, metricas,
    muestra_proporcional, origen_de, pares, wilson,
)


def test_wilson_valores_conocidos():
    lo, hi = wilson(8, 10)            # Wilson 95 % para 8/10: (0.4902, 0.9433)
    assert (round(lo, 4), round(hi, 4)) == (0.4902, 0.9433)
    lo, hi = wilson(0, 10)            # (0, 0.2775)
    assert lo == 0.0 and round(hi, 4) == 0.2775
    assert wilson(0, 0) == (0.0, 1.0)
    lo, hi = wilson(10, 10)
    assert hi == 1.0 and round(lo, 4) == 0.7225


def test_kappa_a_mano():
    # 20 sí-sí, 5 sí-no, 10 no-sí, 15 no-no: po=0.70, pe=0.5*0.6+0.5*0.4=0.50 -> k=0.4
    a = ["s"] * 25 + ["n"] * 25
    b = ["s"] * 20 + ["n"] * 5 + ["s"] * 10 + ["n"] * 15
    k, lo, hi = kappa(a, b)
    assert k == pytest.approx(0.4)
    se = (0.7 * 0.3 / (50 * 0.25)) ** 0.5            # 0.1296
    assert (lo, hi) == (pytest.approx(0.4 - 1.96 * se), pytest.approx(0.4 + 1.96 * se))


def test_kappa_acuerdo_perfecto_y_azar():
    assert kappa(["s", "n", "s", "n"], ["s", "n", "s", "n"])[0] == 1.0
    assert kappa(["s", "s", "n", "n"], ["s", "n", "s", "n"])[0] == 0.0   # po=0.5 = pe


def _filas():
    return [{"id": i, "tipo": t, "origen": o}
            for i, (t, o) in enumerate([("bomba", "nacional")] * 10 + [("bomba", "extranjero")] * 7
                                       + [("panel", "nacional")] * 5 + [("panel", "peninsula")] * 1)]


def test_division_estratificada():
    clave = lambda f: (f["tipo"], f["origen"])  # noqa: E731
    aj, pr = dividir_estratificado(_filas(), clave, semilla=1)
    assert len(aj) + len(pr) == 23 and not {f["id"] for f in aj} & {f["id"] for f in pr}
    for k, n in {("bomba", "nacional"): 10, ("bomba", "extranjero"): 7,
                 ("panel", "nacional"): 5, ("panel", "peninsula"): 1}.items():
        assert sum(clave(f) == k for f in aj) == n // 2
        assert sum(clave(f) == k for f in pr) == n - n // 2
    assert [f["id"] for f in aj] == [f["id"] for f in dividir_estratificado(_filas(), clave, semilla=1)[0]]
    assert [f["id"] for f in aj] != [f["id"] for f in dividir_estratificado(_filas(), clave, semilla=2)[0]]


def test_muestra_proporcional():
    clave = lambda f: (f["tipo"], f["origen"])  # noqa: E731
    sel, conteo = muestra_proporcional(_filas(), clave, 10, semilla=1)
    assert len(sel) == 10 and len({f["id"] for f in sel}) == 10
    assert sum(a for a, _ in conteo.values()) == 10
    assert conteo[("bomba", "nacional")][0] == 4      # 10 * 10/23 = 4.35
    assert all(a <= n for a, n in conteo.values())


def r(**kw):
    base = dict(regla="nada", compl=1.0, precio=True, origen="nacional", cos_prev=0.5, cos_cand=0.0, estado="aprobado", id=0)
    return {**base, **kw}


P = dict(c_desc=0.5, c_apr=1.0, req_precio=True, desc_regla="descartar", sin_extranjero=False,
         cos_apr=0.3, cos_desc=0.1, dup=0.9)


def test_clasificador_reglas():
    assert decidir(r(), P) == APR
    assert decidir(r(regla="descartar"), P) == DESC
    assert decidir(r(regla="kit"), P) == HUM            # un kit no se descarta (desc_regla='descartar') ni se aprueba solo
    assert decidir(r(regla="kit"), {**P, "desc_regla": "todas"}) == DESC
    assert decidir(r(precio=False), P) == DESC
    assert decidir(r(compl=0.25), P) == DESC
    assert decidir(r(compl=0.75), P) == HUM
    assert decidir(r(origen="extranjero"), {**P, "sin_extranjero": True}) == HUM


def test_clasificador_similitud():
    assert decidir(r(cos_cand=0.95), P, sim=True) == DESC      # duplicado de un candidato anterior
    assert decidir(r(cos_prev=0.05), P, sim=True) == DESC      # no se parece a nada del catálogo
    assert decidir(r(cos_prev=0.2), P, sim=True) == HUM
    assert decidir(r(cos_cand=0.95), P, sim=False) == APR      # sin similitud no se mira


def test_metricas_y_matriz():
    par = [("aprobado", APR, 1), ("aprobado", APR, 2), ("descartado", APR, 3),
           ("descartado", DESC, 4), ("descartado", DESC, 5), ("aprobado", HUM, 6)]
    m = metricas(par)
    assert m["cobertura"] == pytest.approx(5 / 6)
    assert m[APR]["precision"] == pytest.approx(2 / 3) and m[APR]["exhaustividad"] == pytest.approx(2 / 3)
    assert m[DESC]["precision"] == 1.0 and m[DESC]["exhaustividad"] == pytest.approx(2 / 3)
    assert m["falsos_aprobados"] == [3]
    assert m["matriz"][HUM] == {"aprobado": 1, "descartado": 0}


def test_ajustar_respeta_precision_minima():
    filas = [r(id=i, estado="aprobado") for i in range(10)] + \
            [r(id=10 + i, estado="descartado", precio=False, compl=0.0) for i in range(10)]
    p, cob = ajustar(filas, sim=False)
    m = metricas(pares(filas, [decidir(x, p) for x in filas]))
    assert cob == 1.0 and m[APR]["precision"] >= 0.95 and m[DESC]["precision"] >= 0.95


def test_origen_y_completitud():
    base = dict(en_peninsula="f", pais_origen="MX", moneda="MXN")
    assert origen_de(base) == "nacional"
    assert origen_de({**base, "en_peninsula": "t"}) == "peninsula"
    assert origen_de({**base, "moneda": "EUR"}) == "extranjero"
    assert origen_de({**base, "pais_origen": "ES"}) == "extranjero"
    assert completitud("panel_solar", {"potencia_w": 550}) == 0.5       # potencia_w y ancho_mm indispensables
    assert completitud("panel_solar", {}) == 0.0


def test_evaluar_tecnico_hoja_chica():
    from ia_evaluar_tecnico import evaluar, simular
    llave = [{"id": str(i), "estado": "aprobado" if i < 4 else "descartado"} for i in range(10)]
    pred = [{"id": str(i), "s": APR if i < 3 else DESC} for i in range(10)]
    hoja = [{"id": str(i), "decision_tecnico": "aprobar" if i < 4 else "descartar", "motivo": ""}
            for i in range(10)]
    hoja[9]["decision_tecnico"] = ""                     # una fila sin decisión
    res = evaluar(hoja, llave, pred, variante="s")
    assert res["con_decision"] == 9 and res["sin_decision"] == 1
    assert res["kappa"]["valor"] == 1.0 and res["desacuerdos_id"] == []
    m = res["clasificador_vs_tecnico"]
    assert m[APR]["precision"] == 1.0 and m[APR]["exhaustividad"] == pytest.approx(3 / 4)
    assert m[DESC]["precision"] == pytest.approx(5 / 6)   # el id 3 lo descarta el clasificador y el técnico lo aprueba
    flip = simular([dict(h) for h in hoja], llave, tasa=1.0, semilla=1)
    assert all(f["decision_tecnico"] != ("aprobar" if int(f["id"]) < 4 else "descartar") for f in flip)


def test_codigos_de_modelo():
    from ia_experimento import codigos
    assert {"jp454", "jp4", "454"} <= codigos("JP 4-54")
    assert "sqf123" in codigos("SQF-1,2-3")
    assert "3a10" in codigos("Bomba Grundfos SQFlex 3A-10")
    assert "sqflex" not in codigos("Bomba Grundfos SQFlex 3A-10")      # sin dígito no es código
    assert "10" in codigos("modelo 10") and "7" not in codigos("modelo 7")  # número de 2+ cifras
    assert codigos("") == set()


def test_duplicados_metricas_y_ajuste():
    from ia_experimento import ajustar_dup, dup_metricas, predice_dup

    def f(cos, cod, ref):
        return {"cos_prev": cos, "cod_prev": cod, "referencia": ref}
    filas = [f(0.9, 0.0, True), f(0.8, 0.5, True), f(0.2, 0.9, True), f(0.85, 0.0, False),
             f(0.1, 0.0, False), f(0.3, 0.1, False)]
    assert predice_dup(filas[2], 0.5, 0.5) and not predice_dup(filas[4], 0.5, 0.5)
    m = dup_metricas(filas, 0.5, None)          # predice las filas 0, 1 y 3
    assert (m["TP"], m["FP"], m["FN"], m["TN"]) == (2, 1, 1, 2)
    assert m["precision"] == pytest.approx(2 / 3) and m["exhaustividad"] == pytest.approx(2 / 3)
    assert ajustar_dup(filas, "cos", minimo=0.90) == (0.9, None)   # solo cos>=0.9 (fila 0) llega a 0.90 de precisión
    assert ajustar_dup(filas, "cos", minimo=1.01) is None
    uc, ud = ajustar_dup(filas, "or", minimo=0.90)
    assert dup_metricas(filas, uc, ud)["precision"] >= 0.90
