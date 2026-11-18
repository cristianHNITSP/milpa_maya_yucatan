"""Con qué parcela probar parámetros y Kc: la de CUALQUIERA, pero solo para el equipo técnico.

Son parcelas ajenas (ubicación y dueño), así que las pruebas de abuso van primero: quién no
puede entrar, qué NO sale en la respuesta y qué deja rastro.
"""
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from app import db
from app.calculos.models import ProyectoDimensionamiento
from app.parcelas.models import Parcela


def _cliente(app, identidad, nivel):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        tok = create_access_token(identity=str(identidad), additional_claims={"nivel": nivel})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


@pytest.fixture
def escena(app):
    """Un técnico, un agricultor con una parcela sembrada y otra en la papelera, y un invitado."""
    from app.auth.models import Usuario
    marca = uuid4().hex[:10]
    with app.app_context():
        tecnico = Usuario(username=f"tec-{marca}", email=f"tec-{marca}@example.invalid", password_hash="x", nombre="Técnica")
        dueno = Usuario(username=f"agr-{marca}", email=f"agr-{marca}@example.invalid", password_hash="x",
                        nombre="Zacarías", apellido_paterno=f"Prueba{marca}")
        invitado = Usuario(username=f"inv-{marca}", email=f"inv-{marca}@invitado.local", password_hash="x", es_invitado=True)
        db.session.add_all([tecnico, dueno, invitado])
        db.session.commit()

        def parcela(nombre, usuario_id, **extra):
            lng, lat = -89.6, 20.9
            anillo = f"{lng} {lat}, {lng + 0.001} {lat}, {lng + 0.001} {lat + 0.001}, {lng} {lat + 0.001}, {lng} {lat}"
            p = Parcela(nombre=nombre, usuario_id=usuario_id, cultivo_id=1, area_m2=100,
                        geom=f"SRID=4326;POLYGON(({anillo}))", centroide=f"SRID=4326;POINT({lng} {lat})", **extra)
            db.session.add(p)
            return p

        suya = parcela(f"Milpa prueba {marca}", dueno.id)
        parcela(f"Borrada prueba {marca}", dueno.id, deleted_at=datetime.now(timezone.utc))
        parcela(f"Invitado prueba {marca}", invitado.id)
        db.session.commit()
        datos = {"marca": marca, "tecnico": tecnico.id, "dueno": dueno.id, "invitado": invitado.id, "parcela": suya.id}
    yield datos
    with app.app_context():
        ids = [datos["tecnico"], datos["dueno"], datos["invitado"]]
        ProyectoDimensionamiento.query.filter(ProyectoDimensionamiento.usuario_id.in_(ids)).delete()
        Parcela.query.filter(Parcela.usuario_id.in_(ids)).delete()
        Usuario.query.filter(Usuario.id.in_(ids)).delete()
        db.session.commit()


def test_un_agricultor_no_puede_listar_parcelas_ajenas(app, escena):
    r = _cliente(app, escena["dueno"], 20).get("/api/calculos/parametros/parcelas")
    assert r.status_code == 403


def test_el_tecnico_ve_la_parcela_de_otro_sin_correos_ni_geometria(app, escena):
    r = _cliente(app, escena["tecnico"], 50).get(f"/api/calculos/parametros/parcelas?q=prueba {escena['marca']}")
    assert r.status_code == 200, r.get_json()
    cuerpo = r.get_json()
    nombres = [p["nombre"] for p in cuerpo["parcelas"]]
    assert f"Milpa prueba {escena['marca']}" in nombres
    # Ni la de la papelera ni la del invitado.
    assert not any("Borrada" in n or "Invitado" in n for n in nombres)
    texto = r.get_data(as_text=True)
    assert "@example.invalid" not in texto and "@invitado.local" not in texto
    fila = next(p for p in cuerpo["parcelas"] if p["nombre"].startswith("Milpa"))
    assert fila["propietario"].startswith("Zacarías")
    assert fila["es_mia"] is False
    assert not {"geom", "centroide", "email", "correo"} & set(fila)


def test_se_busca_tambien_por_el_dueno_y_sin_acentos(app, escena):
    r = _cliente(app, escena["tecnico"], 50).get(f"/api/calculos/parametros/parcelas?q=zacarias prueba{escena['marca']}")
    assert any(p["nombre"].startswith("Milpa") for p in r.get_json()["parcelas"])


def test_un_comodin_no_barre_la_tabla(app, escena):
    r = _cliente(app, escena["tecnico"], 50).get("/api/calculos/parametros/parcelas?q=%25")
    assert r.status_code == 200
    # «%» se busca como letra: ninguna parcela de prueba se llama así.
    assert not any(escena["marca"] in p["nombre"] for p in r.get_json()["parcelas"])


def test_la_busqueda_y_la_pagina_van_acotadas(app, escena):
    c = _cliente(app, escena["tecnico"], 50)
    assert c.get("/api/calculos/parametros/parcelas?q=" + "x" * 81).status_code == 400
    assert c.get("/api/calculos/parametros/parcelas?por_pagina=9999").get_json()["meta"]["por_pagina"] == 50
    assert c.get("/api/calculos/parametros/parcelas?pagina=abc").status_code == 400


def test_simular_con_la_parcela_de_otro_deja_rastro(app, escena):
    from app.audit.models import Auditoria
    c = _cliente(app, escena["tecnico"], 50)
    r = c.post("/api/calculos/parametros/simular", json={
        "clave": "lluvia_efectiva", "escenario": "neutro", "valor": 0.6, "parcela_id": escena["parcela"]})
    # 200 si se pudo calcular; 422 si a esta parcela de prueba le falta algo para el motor.
    # Lo que importa aquí: NO es 403 (ya no se exige que sea tuya) y queda en la auditoría.
    assert r.status_code in (200, 404, 422), r.get_json()
    if r.status_code == 404:
        pytest.skip("ese parámetro no existe en la base de pruebas")
    with app.app_context():
        rastro = (Auditoria.query.filter_by(accion="PARAMETRO_SIMULAR_AJENA", registro_id=str(escena["parcela"]))
                  .order_by(Auditoria.created_at.desc()).first())
        assert rastro is not None
        assert rastro.usuario_id == escena["tecnico"]


def test_un_agricultor_no_puede_simular(app, escena):
    r = _cliente(app, escena["dueno"], 20).post("/api/calculos/parametros/simular", json={
        "clave": "lluvia_efectiva", "escenario": "neutro", "valor": 0.6, "parcela_id": escena["parcela"]})
    assert r.status_code == 403


def test_una_propuesta_se_marca_solo_si_cambio_un_numero_despues(app):
    """Un valor del escenario que usa la app o el Kc de SU cultivo la marcan; una nota, el
    escenario de estudio o el Kc de otro cultivo, no."""
    from datetime import timedelta
    from types import SimpleNamespace
    from app.audit.models import Auditoria
    from app.calculos import cambios_reglas as cr
    marca = f"prueba-reglas-{uuid4().hex[:8]}"
    with app.app_context():
        antes = datetime.now(timezone.utc) - timedelta(seconds=5)
        propuesta = SimpleNamespace(reglas_en=antes)

        def fila(accion, registro, a, d):
            db.session.add(Auditoria(accion=accion, tabla_afectada=marca, registro_id=str(registro),
                                     datos_antes=a, datos_despues=d))
            db.session.commit()
            cr.olvidar()

        try:
            fila("PARAMETRO_EDITAR", 1, {"valor": 1, "nota": "a", "escenario": "neutro"}, {"valor": 1, "nota": "b", "escenario": "neutro"})
            fila("PARAMETRO_EDITAR", 1, {"valor": 1, "escenario": "seco"}, {"valor": 2, "escenario": "seco"})
            fila("CULTIVO_EDITAR", 999001, {"kc_medio": 1.0}, {"kc_medio": 1.2})
            assert cr.cambio_posterior(propuesta, [999002]) is None
            assert cr.cambio_posterior(propuesta, [999001]) is not None
            assert cr.cambio_posterior(SimpleNamespace(reglas_en=None), [999001]) is None
            fila("PARAMETRO_EDITAR", 1, {"valor": 1, "escenario": "neutro"}, {"valor": 2, "escenario": "neutro"})
            assert cr.cambio_posterior(propuesta, [999002]) is not None
        finally:
            Auditoria.query.filter_by(tabla_afectada=marca).delete()
            db.session.commit()
            cr.olvidar()


def test_las_ventanas_de_la_bitacora_se_filtran_en_el_servidor(app, escena):
    """«atención» y «cambios» traen lo suyo entero (no solo lo cargado) y dicen cuántas hay."""
    import re
    c = _cliente(app, escena["tecnico"], 50)
    todo = c.get("/api/panel/auditoria?por_pagina=10").get_json()
    assert set(todo["auditoria_ventanas"]) == {"todo", "atencion", "cambios"}
    cambios = c.get("/api/panel/auditoria?vista=cambios&por_pagina=50").get_json()
    assert cambios["auditoria_vista"] == "cambios"
    assert all(re.match(r"(ADMIN|CATALOGO|CULTIVO|METODO_RIEGO)_|PARAMETRO_(EDITAR|CREAR|ELIMINAR)$", f["accion"])
               for f in cambios["auditoria"])
    assert len(cambios["auditoria"]) == min(50, cambios["auditoria_ventanas"]["cambios"])
    # Una vista que no existe es la bitácora entera, no un error ni SQL raro.
    assert c.get("/api/panel/auditoria?vista=';drop").get_json()["auditoria_vista"] == "todo"


def test_buscar_en_toda_la_bitacora(app, escena):
    """La búsqueda va al servidor: por quién (sin acentos) y por los códigos que manda el
    cliente; un comodín no barre la tabla y un código raro no entra al SQL."""
    from app.audit.models import Auditoria
    c = _cliente(app, escena["tecnico"], 50)
    with app.app_context():
        db.session.add(Auditoria(accion="PARCELA_ELIMINAR", tabla_afectada="parcelas.parcela",
                                 registro_id="1", usuario_id=escena["dueno"]))
        db.session.commit()
    try:
        r = c.get(f"/api/panel/auditoria?q=zacarias prueba{escena['marca']}").get_json()
        assert [f["accion"] for f in r["auditoria"]] == ["PARCELA_ELIMINAR"]
        assert r["auditoria_ventanas"]["todo"] == 1 and "PARCELA_ELIMINAR" in r["auditoria_acciones"]
        assert all(f["accion"] == "PARCELA_ELIMINAR" for f in
                   c.get("/api/panel/auditoria?q=borro&acciones=PARCELA_ELIMINAR&por_pagina=20").get_json()["auditoria"])
        assert c.get("/api/panel/auditoria?q=%25%25zz%25").get_json()["auditoria"] == []
        assert c.get("/api/panel/auditoria?q=x&acciones=X');DROP").status_code == 200
        assert c.get("/api/panel/auditoria?q=" + "x" * 81).status_code == 400
    finally:
        with app.app_context():
            Auditoria.query.filter_by(usuario_id=escena["dueno"]).delete()
            db.session.commit()
