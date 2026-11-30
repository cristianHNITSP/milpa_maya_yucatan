"""Similitud de nombres de producto (Anexo IV de IA): TF-IDF, coseno y Jaccard.

Los valores esperados del ejemplo D1..D4 se calcularon a mano (ver comentarios),
no con el módulo. Sin base de datos ni red.
"""
import math

import pytest

from app.scraping.similitud import (
    Indice, coseno, idf, jaccard, normalizar, tf, tfidf, tokens,
)

D1 = "Bomba solar sumergible Grundfos SQFlex 3A-10"
D2 = "Bomba agua Grundfos SQFlex 3A-10"
D3 = "Bomba sumergible Grundfos SP 14"
D4 = "Panel solar 550W monocristalino"
CORPUS = [D1, D2, D3, D4]
TOK = [tokens(d) for d in CORPUS]


def test_normalizar_nombres_reales():
    assert normalizar("Bomba Solar Sumergible SQFlex 1.2-3") == "bomba solar sumergible sqflex 1 2 3"
    assert normalizar('GRUNDFOS 96834838 Bomba solar completa sumergible pozo 3" SQF-1,2-3 AISI304') == \
        "grundfos 96834838 bomba solar completa sumergible pozo 3 sqf 1 2 3 aisi304"
    assert normalizar("Panel Solar 555W Monocristalino PERC") == "panel solar 555w monocristalino perc"
    assert normalizar("  Señal  Ñandú  Árbol ") == "senal nandu arbol"


def test_tokens_conserva_codigos_y_quita_vacias():
    assert tokens("Bomba de agua para el pozo y la casa") == ["bomba", "agua", "pozo", "casa"]
    assert tokens("Panel 550W 3A 10 SQF") == ["panel", "550w", "3a", "10", "sqf"]
    assert tokens("the pump of a well", quitar_vacias=False) == ["the", "pump", "of", "a", "well"]
    assert tokens("the pump of a well") == ["pump", "well"]


def test_tokens_del_ejemplo():
    assert TOK[0] == ["bomba", "solar", "sumergible", "grundfos", "sqflex", "3a", "10"]
    assert TOK[1] == ["bomba", "agua", "grundfos", "sqflex", "3a", "10"]
    assert TOK[2] == ["bomba", "sumergible", "grundfos", "sp", "14"]
    assert TOK[3] == ["panel", "solar", "550w", "monocristalino"]


def test_jaccard_ejemplo():
    # D1∩D2 = {bomba, grundfos, sqflex, 3a, 10} = 5 ; |D1∪D2| = 7+6-5 = 8 -> 0.6250
    assert jaccard(TOK[0], TOK[1]) == pytest.approx(0.6250, abs=1e-4)
    # D1∩D3 = {bomba, sumergible, grundfos} = 3 ; unión = 7+5-3 = 9 -> 0.3333
    assert jaccard(TOK[0], TOK[2]) == pytest.approx(0.3333, abs=1e-4)
    # D1∩D4 = {solar} = 1 ; unión = 7+4-1 = 10 -> 0.1000
    assert jaccard(TOK[0], TOK[3]) == pytest.approx(0.1000, abs=1e-4)


def test_idf_ejemplo():
    # N = 4. df: bomba 3, grundfos 3, sqflex 2, solar 2, 3a 2, 10 2, panel 1
    w = idf(TOK)
    assert w["bomba"] == pytest.approx(0.2877, abs=1e-4)      # ln(4/3)
    assert w["grundfos"] == pytest.approx(0.2877, abs=1e-4)   # ln(4/3)
    assert w["sqflex"] == pytest.approx(0.6931, abs=1e-4)     # ln(4/2)
    assert w["solar"] == pytest.approx(0.6931, abs=1e-4)
    assert w["3a"] == pytest.approx(0.6931, abs=1e-4)
    assert w["10"] == pytest.approx(0.6931, abs=1e-4)
    assert w["panel"] == pytest.approx(1.3863, abs=1e-4)      # ln(4/1)


def test_tf():
    assert tf(["a", "b", "a", "c"]) == {"a": 0.5, "b": 0.25, "c": 0.25}
    assert tf([]) == {}


def test_tfidf_ejemplo():
    w = idf(TOK)
    # D1 (7 términos): tf = 1/7 = 0.142857
    v1 = tfidf(TOK[0], w)
    assert v1["bomba"] == pytest.approx(0.0411, abs=1e-4)       # 0.2877/7
    assert v1["grundfos"] == pytest.approx(0.0411, abs=1e-4)
    for t in ("solar", "sumergible", "sqflex", "3a", "10"):
        assert v1[t] == pytest.approx(0.0990, abs=1e-4)         # 0.6931/7
    # D2 (6 términos): tf = 1/6 = 0.166667
    v2 = tfidf(TOK[1], w)
    assert v2["bomba"] == pytest.approx(0.0479, abs=1e-4)       # 0.2877/6
    assert v2["grundfos"] == pytest.approx(0.0479, abs=1e-4)
    for t in ("sqflex", "3a", "10"):
        assert v2[t] == pytest.approx(0.1155, abs=1e-4)         # 0.6931/6
    assert v2["agua"] == pytest.approx(0.2310, abs=1e-4)        # 1.3863/6


def test_tfidf_termino_fuera_del_idf_vale_cero():
    assert tfidf(["zzz", "bomba"], {"bomba": 0.5})["zzz"] == 0.0


def test_coseno_ejemplo():
    # Con a=ln(4/3)=0.2877, b=ln2=0.6931, c=ln4=1.3863; 1/7 y 1/6 se cancelan en el coseno.
    # D1 = {bomba:a, grundfos:a, solar:b, sumergible:b, sqflex:b, 3a:b, 10:b}  ||D1|| = sqrt(2a²+5b²) = 1.6024
    # D2 = {bomba:a, grundfos:a, agua:c, sqflex:b, 3a:b, 10:b}                 ||D2|| = sqrt(2a²+3b²+c²) = 1.8785
    # D3 = {bomba:a, grundfos:a, sumergible:b, sp:c, 14:c}                     ||D3|| = sqrt(2a²+b²+2c²) = 2.1189
    # D4 = {panel:c, solar:b, 550w:c, monocristalino:c}                        ||D4|| = sqrt(b²+3c²) = 2.4992
    # D1·D2 = 2a²+3b² = 1.6069 -> 1.6069/(1.6024*1.8785) = 0.5338
    # D1·D3 = 2a²+b²  = 0.6460 -> 0.6460/(1.6024*2.1189) = 0.1903
    # D1·D4 = b²      = 0.4805 -> 0.4805/(1.6024*2.4992) = 0.1200
    w = idf(TOK)
    v = [tfidf(t, w) for t in TOK]
    assert coseno(v[0], v[1]) == pytest.approx(0.5338, abs=1e-4)
    assert coseno(v[0], v[2]) == pytest.approx(0.1903, abs=1e-4)
    assert coseno(v[0], v[3]) == pytest.approx(0.1200, abs=1e-4)
    assert coseno(v[0], v[0]) == pytest.approx(1.0)


def test_indice_ordena_d1_d2_d3_d4():
    r = Indice(CORPUS).mas_parecidos(D1, k=4)
    assert [i for i, _, _ in r] == [0, 1, 2, 3]
    assert [round(c, 4) for _, c, _ in r] == [1.0, 0.5338, 0.1903, 0.1200]
    assert [round(j, 4) for _, _, j in r] == [1.0, 0.625, 0.3333, 0.1]


def test_indice_k_recorta():
    assert len(Indice(CORPUS).mas_parecidos(D1, k=2)) == 2


# ---- casos borde ----

def test_textos_vacios():
    assert tokens("") == []
    assert normalizar("") == ""
    assert jaccard([], []) == 0.0
    assert coseno({}, {"a": 1.0}) == 0.0
    assert idf([]) == {}
    r = Indice(CORPUS).mas_parecidos("")
    assert all(c == 0.0 and j == 0.0 for _, c, j in r)


def test_sin_terminos_en_comun():
    assert jaccard(["a", "b"], ["c"]) == 0.0
    assert coseno({"a": 1.0}, {"b": 1.0}) == 0.0


def test_documento_repetido():
    w = idf([["a", "b"], ["a", "b"]])           # en todos los documentos -> ln(1) = 0
    assert w == {"a": 0.0, "b": 0.0}
    r = Indice([D1, D1, D4]).mas_parecidos(D1, k=3)
    assert {r[0][0], r[1][0]} == {0, 1}
    assert r[0][1] == pytest.approx(1.0) and r[1][1] == pytest.approx(1.0)
    assert math.isclose(r[0][2], 1.0)
