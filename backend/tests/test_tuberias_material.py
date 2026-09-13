"""El recurso "Accesorios" (tabla `tuberia`, endpoint `/api/catalogo/
tuberias`) guarda más que tubos: manguera, cinta de goteo, aspersores y
estructura de montaje, todos bajo `material` (`ck_tuberia_material` en
catalogo/models.py). Dos cosas se arreglan aquí:

  1. El schema de alta/edición rechazaba 'estructura' con 400 aunque la
     BD y el formulario del frontend ya lo aceptaban — desajuste real,
     reproducido: había una fila 'estructura' en la base que solo pudo
     entrar por otra vía (candidato aprobado, o a mano).
  2. El listado no se podía filtrar por material — reportado: "anexar
     filtrado lazy mangueras, tuberia, accesorios, infraestructura".
"""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token


@pytest.fixture
def investigador(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


def test_el_schema_de_alta_acepta_estructura():
    from app.catalogo.schemas import TuberiaCreateSchema
    errores = TuberiaCreateSchema().validate({
        "modelo": "prueba-estructura-schema",
        "material": "estructura",
        "diametro_interior_mm": 1,
    })
    assert errores == {}


def test_el_schema_de_edicion_acepta_estructura():
    from app.catalogo.schemas import TuberiaUpdateSchema
    errores = TuberiaUpdateSchema().validate({"material": "estructura"})
    assert errores == {}


def test_el_filtro_de_material_solo_trae_ese_material(app, investigador):
    from app import db
    from app.catalogo.models import Tuberia

    with app.app_context():
        fila = Tuberia(modelo="prueba-filtro-aspersor", material="aspersor",
                       diametro_interior_mm=1, caudal_lph=100, alcance_m=5)
        db.session.add(fila)
        db.session.commit()
        fila_id = fila.id

    try:
        resp = investigador.get("/api/catalogo/tuberias?material=aspersor&por_pagina=200")
        assert resp.status_code == 200
        filas = resp.get_json()["tuberias"]
        assert any(f["id"] == fila_id for f in filas)
        assert all(f["material"] == "aspersor" for f in filas)
    finally:
        with app.app_context():
            db.session.query(Tuberia).filter_by(id=fila_id).delete()
            db.session.commit()


def test_un_material_que_no_existe_se_ignora_y_no_revienta(investigador):
    # No hay 400 ni 500 por un valor raro en la query string: se comporta
    # como "sin filtro", igual que un `tipo_producto` inválido en Candidatos.
    resp = investigador.get("/api/catalogo/tuberias?material=inventado")
    assert resp.status_code == 200
