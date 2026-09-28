"""gis/lugares.py: el buscador local de pueblos, comisarías y colonias."""
import os

import pytest

from app.gis.lugares import normalizar


def test_normalizar_quita_acentos_mayusculas_y_espacios():
    assert normalizar("  Kanasín   Périférico ") == "kanasin periferico"


def _con_datos(app):
    with app.app_context():
        if not os.path.exists(os.path.join(app.config["RELIEVE_DATA_DIR"], "31_rotulos.pmtiles")):
            pytest.skip("sin 31_rotulos.pmtiles en RELIEVE_DATA_DIR")


def test_busca_comisarias_pueblos_y_erratas(app, client):
    _con_datos(app)
    for consulta, esperado in (("sierra papacal", "Sierra Papacal"), ("SIERRA PAPCAL", "Sierra Papacal"),
                               ("xcanatun", "Xcanatún"), ("kanasin", "Kanasín")):
        r = client.get(f"/api/gis/lugares?q={consulta}")
        assert r.status_code == 200
        nombres = [x["nombre"] for x in r.get_json()]
        assert nombres and nombres[0] == esperado, f"«{consulta}» → {nombres[:3]}"
    uno = client.get("/api/gis/lugares?q=kanasin").get_json()[0]
    assert set(uno) == {"nombre", "clase", "municipio", "lng", "lat"} and 20 < uno["lat"] < 22


def test_entradas_invalidas(app, client):
    _con_datos(app)
    assert client.get("/api/gis/lugares?q=a").get_json() == []
    assert client.get("/api/gis/lugares?q=kanasin&limite=x").status_code == 400
    assert len(client.get("/api/gis/lugares?q=san&limite=99").get_json()) <= 25
