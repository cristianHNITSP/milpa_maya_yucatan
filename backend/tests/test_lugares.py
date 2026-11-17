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


def test_busca_negocios_del_denue_sin_espacios_y_por_cercania(app, client):
    """Reportado: «carwash anita» no salía aunque su ícono sí. Contra la tabla
    real (la de desarrollo trae el DENUE completo); ver gis/lugares.py."""
    from sqlalchemy import text

    from app import db
    from app.gis import lugares
    lugares._consultar.cache_clear()
    with app.app_context():
        if not db.session.execute(text("SELECT count(*) FROM gis.denue_negocio")).scalar():
            pytest.skip("gis.denue_negocio vacía")
    for consulta in ("carwash anita", "CAR WASH ANITA", "anita carwash"):
        r = client.get(f"/api/gis/lugares?q={consulta}").get_json()
        negocio = next(x for x in r if x["clase"] == "negocio")
        assert negocio["nombre"] == "Car Wash Anita" and negocio["municipio"] == "Progreso", (consulta, r)
        assert negocio["actividad"].startswith("Lavado")
    # Sin acentos también, y comodines de LIKE tratados como texto.
    assert any(x["clase"] == "negocio" for x in client.get("/api/gis/lugares?q=panaderia").get_json())
    assert client.get("/api/gis/lugares?q=%25%25%25").status_code == 200
    # Entre iguales, el más cercano a lo que se mira.
    cerca_progreso = [x["municipio"] for x in client.get("/api/gis/lugares?q=oxxo&cerca=-89.66,21.28").get_json()
                      if x["clase"] == "negocio"]
    cerca_merida = [x["municipio"] for x in client.get("/api/gis/lugares?q=oxxo&cerca=-89.62,20.97").get_json()
                    if x["clase"] == "negocio"]
    assert cerca_progreso[0] == "Progreso" and cerca_merida[0] == "Mérida"
    assert client.get("/api/gis/lugares?q=oxxo&cerca=abc").status_code == 400
    assert client.get("/api/gis/lugares?q=oxxo&cerca=500,20").status_code == 400


def test_giro_de_los_negocios_del_denue():
    """El ícono fino (gis/denue.py::GIROS_DENUE), con su prioridad."""
    from app.gis.denue import giro_de, sql_giro
    casos = {
        "Elaboración de tortillas de maíz y molienda de nixtamal": "tortilleria",
        "Comercio al por mayor de medicamentos veterinarios y alimentos para animales, excepto mascotas": "veterinaria",
        "Hojalatería y pintura de automóviles y camiones": "taller",
        "Lavado y lubricado de automóviles y camiones": "lavado",
        "Fabricación de redes y otros productos de cordelería": "artesanias",
        "Farmacias sin minisúper": "farmacia",
        "Comercio al por menor en tiendas de abarrotes, ultramarinos y misceláneas": "abarrotes",
        "Asociaciones y organizaciones religiosas": "iglesia",
        "Bufetes jurídicos": None,
    }
    for actividad, giro in casos.items():
        assert giro_de(actividad) == giro, actividad
    assert sql_giro().startswith("CASE WHEN") and sql_giro().endswith(" END")


def test_principales_para_rotular_el_mapa_de_lejos(app, client):
    """El mapa a zoom de estado rotula con esto (el archivo de rótulos empieza
    en z10): solo ciudades, villas y pueblos, de mayor a menor importancia."""
    _con_datos(app)
    r = client.get("/api/gis/lugares/principales")
    assert r.status_code == 200
    lista = r.get_json()
    assert lista and lista[0]["nombre"] == "Mérida"
    assert {x["clase"] for x in lista} <= {"city", "town", "village"}
    rangos = [{"city": 0, "town": 1, "village": 2}[x["clase"]] for x in lista]
    assert rangos == sorted(rangos)
    assert set(lista[0]) == {"nombre", "clase", "poblacion", "lng", "lat"}


def test_el_candado_no_cruza_el_fork_tomado():
    """gunicorn con preload: si el master tenía el candado del índice (hilo `calentar`) al hacer fork, el worker
    nacía con él tomado y el buscador se colgaba para siempre."""
    from app.gis import lugares

    with lugares._candado:
        pid = os.fork()
        if pid == 0:  # hijo
            os._exit(0 if lugares._candado.acquire(timeout=2) else 1)
    _, estado = os.waitpid(pid, 0)
    assert os.waitstatus_to_exitcode(estado) == 0
