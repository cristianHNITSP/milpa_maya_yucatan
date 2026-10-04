"""«Otra forma de regar»: la aspersión a más presión como ALTERNATIVA.

Lo que no puede romperse: el cálculo de siempre no cambia (ni ve los
aspersores `solo_alternativa`), los umbrales salen de `calculos.parametro` y
no del código, y la elección se guarda por zona sin dar por vencidas las
propuestas guardadas de quien no la tocó.
"""
import pytest

from app import db
from app.calculos.desde_parcela import alternativa_aspersion, motivos_alternativa
from tests.test_zonas_de_riego import D, LAT, LNG, _anillo, _cuadro, cliente  # noqa: F401

PARAMS = {"alternativa_aspersion_turnos": 8, "alternativa_aspersion_por_turno": 2,
          "alternativa_aspersion_por_ha": 40}


def _resultado(piezas, sectores, por_turno, area_ha=0.5):
    """Lo mínimo de un `dimensionar_proyecto` para `resumen_aspersion`."""
    return {
        "distribucion": {"metodo": "aspersion", "piezas": piezas, "sectores": sectores,
                         "aspersores_por_turno": por_turno, "marco_m": 12.0,
                         "cumplen": [{"marca": "Truper", "modelo": "ASP-3/4BR"}]},
        "hidraulica": {"cdt_calculada_m": 38.0, "caudal_diseno_m3h": 4.0,
                       "desglose_presion": {"emisor_m": 21.09}},
        "propuesta": {"potencia_fv_kwp": 2.0, "costo_total_mxn": 60000,
                      "cumplen": {"bombas": [{"modelo": "X"}]}},
    }


# ── Los umbrales ────────────────────────────────────────────────────────

def test_cada_umbral_es_un_motivo_y_sin_parametro_no_cuenta():
    resumen = {"turnos": 9, "por_turno": 2, "por_ha": 69.4}
    assert [m["motivo"] for m in motivos_alternativa(resumen, PARAMS)] == ["turnos", "por_turno", "por_ha"]
    # Justo en el tope no se pasa (más de 8 turnos, más de 40 por ha).
    assert motivos_alternativa({"turnos": 8, "por_turno": 3, "por_ha": 40}, PARAMS) == []
    # Sin la fila en la base no hay número escrito en el código que la supla.
    assert motivos_alternativa(resumen, {}) == []


def test_un_parametro_editado_mueve_el_criterio():
    resumen = {"turnos": 9, "por_turno": 3, "por_ha": 30}
    assert motivos_alternativa(resumen, PARAMS)
    assert motivos_alternativa(resumen, {**PARAMS, "alternativa_aspersion_turnos": 12}) == []


# ── Cuándo se ofrece ────────────────────────────────────────────────────

def _con_parametros(monkeypatch, params):
    import app.calculos.parametros as p
    monkeypatch.setattr(p, "cargar", lambda escenario=None: params)


def test_se_ofrece_si_pasa_un_umbral_y_pide_menos_aspersores(monkeypatch):
    _con_parametros(monkeypatch, PARAMS)
    pedidos = []

    def calcular(alta):
        pedidos.append(alta)
        return _resultado(16, 16, 1)

    alt = alternativa_aspersion(_resultado(25, 9, 3), calcular, False, "neutro", 0.36)
    assert pedidos == [True], "la otra forma es la de MÁS presión"
    assert alt["usando_alta"] is False
    assert alt["actual"]["piezas"] == 25 and alt["otra"]["piezas"] == 16
    assert alt["actual"]["por_ha"] == pytest.approx(69.4, abs=0.1)
    assert alt["actual"]["modelos"] == ["Truper ASP-3/4BR"]


def test_sin_umbral_pasado_ni_se_calcula(monkeypatch):
    _con_parametros(monkeypatch, PARAMS)

    def calcular(alta):
        raise AssertionError("no debía calcular la alternativa")

    assert alternativa_aspersion(_resultado(10, 3, 4), calcular, False, "neutro", 0.5) is None


def test_si_no_ahorra_aspersores_no_se_ofrece(monkeypatch):
    _con_parametros(monkeypatch, PARAMS)
    alt = alternativa_aspersion(_resultado(25, 9, 3), lambda a: _resultado(25, 9, 3),
                                False, "neutro", 0.36)
    assert alt is None


def test_ya_elegida_siempre_se_ofrece_volver(monkeypatch):
    _con_parametros(monkeypatch, {})
    alt = alternativa_aspersion(_resultado(16, 16, 1), lambda a: _resultado(25, 9, 3),
                                True, "neutro", 0.36)
    assert alt["usando_alta"] is True and alt["motivos"] == []
    assert alt["otra"]["piezas"] == 25


# ── Contra la base ──────────────────────────────────────────────────────

def test_un_aspersor_solo_alternativa_no_entra_al_calculo_de_siempre(app):
    from app.calculos.brain import presion_emisor_del_catalogo
    from app.catalogo.models import Tuberia

    with app.app_context():
        normal_antes, modelos_antes = presion_emisor_del_catalogo("aspersion")
        canon = Tuberia(modelo="Cañón de prueba solo alternativa", material="aspersor",
                        diametro_interior_mm=38.1, longitud_tramo_m=1, caudal_lph=6000,
                        alcance_m=20, presion_operacion_m=150, activo=True,
                        solo_alternativa=True)
        db.session.add(canon)
        db.session.commit()
        try:
            normal, modelos = presion_emisor_del_catalogo("aspersion")
            assert (normal, modelos) == (normal_antes, modelos_antes)
            _, modelos_alta = presion_emisor_del_catalogo("aspersion", alta=True)
            assert canon.modelo in modelos_alta
        finally:
            db.session.delete(canon)
            db.session.commit()


def _parcela_por_aspersion(c, H, n=12):
    celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i, 7)} for i in range(n)}
    r = c.post("/api/gis/parcelas", headers=H, json={
        "nombre": "prueba-alternativa", "cultivo_id": 1,
        "geometry": {"type": "Polygon", "coordinates": [_anillo(n, 7)]},
        "celdas": celdas,
        "overrides_cultivo": {"1": {"metodo_riego_id": 2}},   # 2 = aspersión
        "punto_equipo": [LNG - 0.0005, LAT + 21 * D],
    })
    assert r.status_code == 201, r.get_data(as_text=True)
    return r.get_json()["parcela"]["id"]


def test_la_eleccion_se_guarda_por_zona_y_cambia_el_calculo(app, cliente):  # noqa: F811
    from app.calculos.por_zona import calcular_zonas, firma_de_instalacion
    from app.parcelas.models import Parcela

    c, _, H = cliente
    with app.app_context():
        pid = _parcela_por_aspersion(c, H)
        parcela = db.session.get(Parcela, pid)
        # Sin elegir nada, la zona no lleva la clave: la huella de las
        # propuestas guardadas de siempre no se mueve.
        assert "aspersion_alta" not in parcela.todas_las_zonas()[0].to_dict()
        firma_antes = firma_de_instalacion(parcela)

        # Booleano estricto: "true" en texto no cuela.
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"aspersion_alta": "true"})
        assert r.status_code == 400
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"aspersion_alta": True})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["parcela"]["aspersion_alta"] is True

        db.session.expire_all()
        parcela = db.session.get(Parcela, pid)
        assert firma_de_instalacion(parcela) != firma_antes, "elegir invalida lo guardado"
        zona = calcular_zonas(parcela)["zonas"][0]
        res = zona["resultados"]["neutro"]
        assert res["aspersion_alta"] is True
        # El emisor sale de la presión ALTA de la ficha (90 psi = 63.28 m).
        assert res["hidraulica"]["desglose_presion"]["emisor_m"] > 60
        alt = res["alternativa_aspersion"]
        assert alt and alt["usando_alta"] is True, "ya elegida, se ofrece volver"
        assert alt["otra"]["piezas"] > alt["actual"]["piezas"]


def test_zona_extra_acepta_la_eleccion(app, cliente):  # noqa: F811
    from app.parcelas.models import ParcelaZona

    c, _, H = cliente
    with app.app_context():
        pid = _parcela_por_aspersion(c, H)
        r = c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
                   json={"punto_equipo": [LNG + 13 * D, LAT + 21 * D]})
        assert r.status_code == 201, r.get_data(as_text=True)
        r = c.patch(f"/api/gis/parcelas/{pid}/zonas/2", headers=H, json={"aspersion_alta": 1})
        assert r.status_code == 400
        r = c.patch(f"/api/gis/parcelas/{pid}/zonas/2", headers=H, json={"aspersion_alta": True})
        assert r.status_code == 200, r.get_data(as_text=True)
        db.session.expire_all()
        assert ParcelaZona.query.filter_by(parcela_id=pid, numero=2).one().aspersion_alta is True


# ── El catálogo: la tabla se escribe desde el formulario ────────────────

@pytest.fixture
def investigador(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


def test_la_tabla_del_catalogo_se_guarda_como_numeros_y_ordenada(app, investigador):
    from app.catalogo.models import Tuberia

    base = {"modelo": "prueba-curva-aspersor", "material": "aspersor",
            "diametro_interior_mm": 19, "caudal_lph": 1300, "alcance_m": 10,
            "presion_operacion_m": 21.09, "solo_alternativa": True}
    try:
        r = investigador.post("/api/catalogo/tuberias", json={
            **base, "curva_operacion": [
                {"presion_m": "63.28", "alcance_m": 14, "caudal_lph": 2550},
                {"presion_m": 21.09, "alcance_m": "10", "caudal_lph": 1300}]})
        assert r.status_code == 201, r.get_data(as_text=True)
        t = r.get_json()["tuberia"]
        assert t["solo_alternativa"] is True
        assert t["curva_operacion"] == [
            {"presion_m": 21.09, "alcance_m": 10.0, "caudal_lph": 1300.0},
            {"presion_m": 63.28, "alcance_m": 14.0, "caudal_lph": 2550.0}]

        # Una fila a medias no entra; una tabla vacía es no tener tabla.
        r = investigador.patch(f"/api/catalogo/tuberias/{t['id']}", json={
            "curva_operacion": [{"presion_m": 30, "alcance_m": 10}]})
        assert r.status_code == 400
        r = investigador.patch(f"/api/catalogo/tuberias/{t['id']}", json={"curva_operacion": []})
        assert r.status_code == 200 and r.get_json()["tuberia"]["curva_operacion"] is None
    finally:
        with app.app_context():
            Tuberia.query.filter_by(modelo=base["modelo"]).delete()
            db.session.commit()
