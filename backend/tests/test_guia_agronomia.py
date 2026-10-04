"""Las guías del panel (Agronomía): lo que leen tiene que ser lo que calcula
el motor, y ningún parámetro puede quedar sin explicar."""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db


@pytest.fixture
def tecnico(app):
    with app.app_context():
        tok = create_access_token(identity="2", additional_claims={"nivel": 50})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


def test_cada_parametro_del_calculo_tiene_su_ficha(app):
    from app.calculos.modelos_parametro import ParametroFicha, ParametroIngenieria
    with app.app_context():
        claves = {c for (c,) in db.session.query(ParametroIngenieria.clave).distinct()}
        fichas = {f.clave: f for f in ParametroFicha.query.all()}
        assert claves - set(fichas) == set(), "un técnico vería esas claves sin explicar"
        for f in fichas.values():
            assert f.nombre and f.grupo and f.efecto
            # Un rango sin de dónde sale sería inventado.
            if f.rango_min is not None or f.rango_max is not None:
                assert f.rango_fuente


def test_la_guia_trae_fichas_y_los_derivados_del_motor(app, tecnico):
    from app.calculos.parametros import cargar, eficiencia_panel
    r = tecnico.get("/api/calculos/parametros")
    assert r.status_code == 200, r.get_data(as_text=True)
    datos = r.get_json()
    lluvia = next(p for p in datos["parametros"] if p["clave"] == "lluvia_efectiva")
    assert lluvia["ficha"]["nombre"] == "Lluvia efectiva"
    assert set(lluvia["escenarios"]) == {"neutro", "estudio"}
    with app.app_context():
        for esc in ("neutro", "estudio"):
            assert datos["derivados"]["eficiencia_panel"][esc] == pytest.approx(eficiencia_panel(cargar(esc)), abs=1e-6)
    # Y la lista de edición también trae el nombre, para su título.
    plano = tecnico.get("/api/calculos/parametros?plano=1").get_json()["parametros"]
    assert all(p["ficha"] for p in plano)


def test_la_curva_de_kc_es_la_del_motor():
    from app.calculos.engine import kc_del_dia
    from app.parcelas.models import Cultivo

    maiz = Cultivo(nombre="Maíz prueba", kc_inicial=0.3, kc_medio=1.2, kc_final=0.35,
                   dias_inicial=20, dias_desarrollo=35, dias_media=40, dias_final=30)
    curva = maiz.curva_kc()
    assert curva["falta"] == [] and curva["etapas"] == [20, 35, 40, 30]
    assert curva["puntos"] == [[0, 0.3], [20, 0.3], [55, 1.2], [95, 1.2], [125, 0.35]]
    # Entre vértices, la recta de la gráfica es la del motor.
    for dia in (30, 40, 100, 110):
        (d0, k0), (d1, k1) = next((a, b) for a, b in zip(curva["puntos"], curva["puntos"][1:]) if a[0] <= dia < b[0])
        recta = k0 + (k1 - k0) * (dia - d0) / (d1 - d0)
        assert recta == pytest.approx(kc_del_dia(dia, 0.3, 1.2, 0.35, 20, 35, 40, 30), abs=1e-9)


def test_sin_una_etapa_se_dice_que_el_kc_queda_plano():
    from app.parcelas.models import Cultivo
    sin_final = Cultivo(nombre="Sin etapa", kc_medio=1.05, dias_inicial=20, dias_desarrollo=30,
                        dias_media=25, dias_final=None)
    curva = sin_final.curva_kc()
    assert curva["puntos"] is None
    assert curva["falta"] == ["dias_final"] and curva["kc_plano"] == 1.05
    assert Cultivo(nombre="Sin Kc").curva_kc()["falta"] == ["kc_medio"]


# ── "Así cambiaría tu parcela" (POST /api/calculos/parametros/simular) ──

def _parcela_sembrada(app):
    """Una parcela con algo sembrado, de quien sea: la prueba la simula como
    su dueño."""
    from app.calculos.reparto import reparto_por_cultivo
    from app.parcelas.models import Parcela
    with app.app_context():
        for p in (Parcela.query.filter(Parcela.deleted_at.is_(None))
                  .order_by(Parcela.updated_at.desc()).limit(60)):
            if reparto_por_cultivo(p):
                return p.id, p.usuario_id
    pytest.skip("hace falta una parcela sembrada")


def _como(app, usuario_id, nivel=50):
    with app.app_context():
        tok = create_access_token(identity=str(usuario_id), additional_claims={"nivel": nivel})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


def test_simular_compara_sin_guardar_nada(app):
    from app.calculos.modelos_parametro import ParametroIngenieria
    pid, dueno = _parcela_sembrada(app)
    c = _como(app, dueno)
    with app.app_context():
        guardado = float(ParametroIngenieria.query.filter_by(
            clave="perdida_suciedad", escenario="neutro").one().valor)

    r = c.post("/api/calculos/parametros/simular", json={
        "clave": "perdida_suciedad", "escenario": "neutro", "valor": guardado + 0.1, "parcela_id": pid})
    if r.status_code == 422:
        pytest.skip(r.get_json()["error"])
    assert r.status_code == 200, r.get_data(as_text=True)
    d = r.get_json()
    assert d["valor_actual"] == pytest.approx(guardado)
    # Más suciedad, panel que rinde menos: más paneles. El agua no se mueve.
    assert d["nuevo"]["potencia_fv_kwp"] > d["antes"]["potencia_fv_kwp"]
    assert d["nuevo"]["agua_m3_dia"] == pytest.approx(d["antes"]["agua_m3_dia"])
    with app.app_context():
        db.session.expire_all()
        assert float(ParametroIngenieria.query.filter_by(
            clave="perdida_suciedad", escenario="neutro").one().valor) == pytest.approx(guardado), \
            "simular no puede tocar la base"


def test_simular_valida_lo_que_recibe(app):
    pid, dueno = _parcela_sembrada(app)
    c = _como(app, dueno)
    url = "/api/calculos/parametros/simular"
    assert c.post(url, json={"clave": "lluvia_efectiva", "escenario": "otro", "valor": 0.5}).status_code == 400
    assert c.post(url, json={"clave": "no_existe", "escenario": "neutro", "valor": 1}).status_code == 404
    assert c.post(url, json={"clave": "lluvia_efectiva", "escenario": "neutro", "valor": 1.5}).status_code == 400
    assert c.post(url, json={"clave": "lluvia_efectiva", "escenario": "neutro", "valor": "x"}).status_code == 400
    # La parcela de otro, no (salvo admin).
    otro = _como(app, dueno + 100000)
    r = otro.post(url, json={"clave": "lluvia_efectiva", "escenario": "neutro", "valor": 0.6, "parcela_id": pid})
    assert r.status_code == 403
