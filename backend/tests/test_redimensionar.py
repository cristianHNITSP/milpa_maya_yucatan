"""Redimensionar una parcela, y qué cuesta — SIMDES.

Y de paso lo que el barbecho hace (y no hace): un mecate marcado "sin usar"
se guarda entero pero no consume agua.
"""
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Usuario
from app.calculos.models import ProyectoDimensionamiento
from app.calculos.reparto import area_sembrada_ha, reparto_por_cultivo
from app.parcelas.models import Parcela, ParcelaCelda

# Campo abierto de Oxkutzcab: la parcela no puede caer sobre calles ni
# edificios (gis/suelo_urbano.py); el punto de antes, -89.41/20.31, estaba
# en el pueblo.
LNG, LAT, D = -89.398, 20.286, 0.0002


def _cuadro(i):
    return [[LNG + i * D, LAT], [LNG + (i + 1) * D, LAT],
            [LNG + (i + 1) * D, LAT + D], [LNG + i * D, LAT + D]]


def _anillo(n):
    return [[LNG, LAT], [LNG + n * D, LAT], [LNG + n * D, LAT + D],
            [LNG, LAT + D], [LNG, LAT]]


@pytest.fixture
def cliente(app):
    """Cliente autenticado con un usuario propio, y limpieza al terminar."""
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        marca = uuid4().hex[:12]
        u = Usuario(username=f"prueba-redim-{marca}",
                    email=f"prueba-redim-{marca}@example.invalid",
                    password_hash="x")
        db.session.add(u)
        db.session.commit()
        uid = u.id

        tok = create_access_token(identity=str(uid), additional_claims={"nivel": 9})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c, uid, {"X-CSRF-TOKEN": get_csrf_token(tok)}

        # En orden, por las claves foráneas.
        ids = [p.id for p in Parcela.query.filter_by(usuario_id=uid)]
        if ids:
            ProyectoDimensionamiento.query.filter(
                ProyectoDimensionamiento.parcela_id.in_(ids)).delete(
                    synchronize_session=False)
            ParcelaCelda.query.filter(
                ParcelaCelda.parcela_id.in_(ids)).delete(synchronize_session=False)
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def _crear(c, H, celdas, n=3, nombre="prueba"):
    r = c.post("/api/gis/parcelas", headers=H, json={
        "nombre": nombre,
        "geometry": {"type": "Polygon", "coordinates": [_anillo(n)]},
        "cultivo_id": 1, "metodo_riego_id": 1, "celdas": celdas,
    })
    assert r.status_code == 201, r.get_data(as_text=True)
    return r.get_json()["parcela"]["id"]


def test_un_mecate_sin_usar_se_guarda_pero_no_pide_agua(app, cliente):
    """Las dos mitades importan.

    Que no pida agua es lo que evita regar el barbecho —un 40 % sin
    sembrar inflaba la demanda un 67 %—, y que SÍ se guarde es lo que
    permite sembrarlo el año que viene sin volver a trazar la parcela: la
    celda conserva su geometría, su área y su clave, solo con
    `cultivo_id` en NULL.
    """
    c, _, H = cliente
    with app.app_context():
        pid = _crear(c, H, {
            "0,0": {"cultivo_id": 1, "esquinas": _cuadro(0)},
            "1,0": {"cultivo_id": 6, "esquinas": _cuadro(1)},
            "2,0": {"cultivo_id": None, "esquinas": _cuadro(2)},   # sin usar
        })
        p = db.session.get(Parcela, pid)

        celdas = {c_.clave_celda: c_ for c_
                  in ParcelaCelda.query.filter_by(parcela_id=pid)}
        assert len(celdas) == 3, "la celda sin usar también se guarda"
        sin_usar = celdas["2,0"]
        assert sin_usar.cultivo_id is None
        assert sin_usar.geom is not None, "conserva su geometría"
        assert float(sin_usar.area_m2) > 0, "y su superficie"

        reparto = reparto_por_cultivo(p)
        assert {r.cultivo_id for r in reparto} == {1, 6}, "el barbecho no es un cultivo"
        # Dos tercios sembrados de tres mecates iguales.
        assert area_sembrada_ha(reparto) == pytest.approx(
            float(p.area_m2) / 10_000 * 2 / 3, rel=1e-3)


def test_redimensionar_poda_los_mecates_que_quedan_fuera(app, cliente):
    """Y lo DICE, en vez de que se descubra mirando.

    El reparto no se puede conservar por clave: las claves salen de
    `vertices[0]`, así que mover el trazo mueve el ancla y "2,0" del trazo
    nuevo no es el mismo terreno que "2,0" del viejo. Se conserva por
    geometría.
    """
    c, _, H = cliente
    with app.app_context():
        pid = _crear(c, H, {
            f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i)} for i in range(3)
        })
        area_antes = float(db.session.get(Parcela, pid).area_m2)

        # Encoger a dos tercios: el tercer mecate queda fuera.
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={
            "geometry": {"type": "Polygon", "coordinates": [_anillo(2)]},
        })
        assert r.status_code == 200
        cuerpo = r.get_json()
        assert cuerpo["trazo_cambio"] is True
        assert cuerpo["mecates_perdidos"] == 1

        db.session.expire_all()
        p = db.session.get(Parcela, pid)
        assert float(p.area_m2) < area_antes
        assert ParcelaCelda.query.filter_by(parcela_id=pid).count() == 2


def test_redimensionar_deja_obsoleto_el_dimensionamiento(app, cliente):
    """Se calculó sobre otra superficie: ya no vale.

    Se marca en vez de borrarse — el agricultor puede querer ver lo que
    tenía antes de rehacerlo. Y 'obsoleto', no 'borrador': borrador es
    "todavía no se ha calculado", y esto es lo contrario.
    """
    c, uid, H = cliente
    with app.app_context():
        pid = _crear(c, H, {"0,0": {"cultivo_id": 1, "esquinas": _cuadro(0)}})
        pr = ProyectoDimensionamiento(
            parcela_id=pid, usuario_id=uid, nombre_proyecto="x",
            metodo_demanda="x", estado_proyecto="calculado")
        db.session.add(pr)
        db.session.commit()
        pr_id = pr.id

        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={
            "geometry": {"type": "Polygon", "coordinates": [_anillo(2)]},
        })
        assert r.status_code == 200
        assert r.get_json()["proyecto_obsoleto"] is True

        db.session.expire_all()
        assert db.session.get(
            ProyectoDimensionamiento, pr_id).estado_proyecto == "obsoleto"
        assert db.session.get(Parcela, pid).estado_parcela == "borrador"


def test_editar_sin_tocar_el_trazo_no_avisa_de_nada(app, cliente):
    """Editar manda el MISMO polígono, y eso no debe contar como cambio.

    Si contara, cada edición de nombre soltaría el aviso de "hay que volver
    a dimensionar" y dejaría el proyecto obsoleto sin razón.
    """
    c, _, H = cliente
    with app.app_context():
        pid = _crear(c, H, {"0,0": {"cultivo_id": 1, "esquinas": _cuadro(0)}})
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                    json={"nombre": "otro nombre"})
        assert r.status_code == 200
        assert "trazo_cambio" not in r.get_json()
