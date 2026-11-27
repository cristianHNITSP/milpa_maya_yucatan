"""El listado de usuarios (`GET /api/auth/admin/usuarios`) no distinguía
cuentas registradas de sesiones de invitado — medido en la base real: 31
de 50 filas (62 %) eran invitados cuya sesión no había caducado, ahogando
a las cuentas de verdad en el padrón de administración.

Se agregó `?tipo=` (registrados/invitados/todos), con DEFAULT
'registrados' — mismo criterio que ya usaban los KPIs del panel
(`app/panel/routes.py`), que sí excluían `es_invitado`.
"""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token


@pytest.fixture
def admin(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def un_invitado(app):
    """Una fila de invitado de verdad, con el mismo camino que
    `sesion_invitado()` — no un `Usuario(es_invitado=True)` a mano, que
    podría divergir de lo que ese endpoint de verdad guarda."""
    from app import db
    with app.app_context():
        c = app.test_client()
        resp = c.post("/api/auth/invitado", json={"acepta_terminos": True})
        assert resp.status_code == 201
        usuario_id = resp.get_json()["user"]["id"]
        yield usuario_id
        from app.auth.models import Usuario, UsuarioRol
        # El rol primero: `UsuarioRol.usuario_id` es NOT NULL y sin cascada
        # propia, así que borrar el Usuario antes deja al ORM intentando
        # poner NULL ahí en vez de borrar la fila.
        UsuarioRol.query.filter_by(usuario_id=usuario_id).delete()
        u = db.session.get(Usuario, usuario_id)
        if u is not None:
            db.session.delete(u)
        db.session.commit()


def test_por_defecto_no_trae_invitados(admin, un_invitado):
    resp = admin.get("/api/auth/admin/usuarios")
    assert resp.status_code == 200
    ids = [u["id"] for u in resp.get_json()["usuarios"]]
    assert un_invitado not in ids


def test_tipo_invitados_trae_SOLO_invitados(admin, un_invitado):
    resp = admin.get("/api/auth/admin/usuarios?tipo=invitados")
    assert resp.status_code == 200
    cuerpo = resp.get_json()
    ids = [u["id"] for u in cuerpo["usuarios"]]
    assert un_invitado in ids
    # Nadie que NO sea invitado se cuela en esta vista.
    assert all(u.get("es_invitado") for u in cuerpo["usuarios"]
               if "es_invitado" in u)


def test_tipo_todos_trae_las_dos_clases(admin, un_invitado):
    resp = admin.get("/api/auth/admin/usuarios?tipo=todos&por_pagina=100")
    assert resp.status_code == 200
    ids = [u["id"] for u in resp.get_json()["usuarios"]]
    assert un_invitado in ids
    # Y también hay al menos una cuenta registrada (el propio admin, id 1).
    assert 1 in ids


def test_los_conteos_respetan_el_filtro_de_tipo(admin, un_invitado):
    """Las píldoras de "activos/inactivos/total" cuentan la MISMA consulta
    que la lista, no la tabla entera — igual que ya hacían con el filtro
    de rol (ver el comentario grande junto a `conteo_total` en
    auth/routes.py)."""
    sin_invitados = admin.get("/api/auth/admin/usuarios").get_json()
    con_invitados = admin.get(
        "/api/auth/admin/usuarios?tipo=todos&por_pagina=100").get_json()
    assert con_invitados["conteos"]["total"] > sin_invitados["conteos"]["total"]


# ── Un invitado no se edita ni se da de baja: solo se elimina ───────────────
# Reportado: "deja editar a usuarios invitados… solo eliminarlos". Sin la
# guarda, una sesión anónima podía convertirse en cuenta con rol de verdad.

def test_invitado_lleva_su_bandera_y_su_rol(admin, un_invitado):
    resp = admin.get("/api/auth/admin/usuarios?tipo=invitados")
    fila = next(u for u in resp.get_json()["usuarios"] if u["id"] == un_invitado)
    assert fila["es_invitado"] is True
    assert fila["rol"] == "invitado"


def test_editar_invitado_se_rechaza(admin, un_invitado):
    resp = admin.patch(f"/api/auth/admin/usuarios/{un_invitado}", json={"nombre": "Ya no anónimo", "rol": "agricultor"})
    assert resp.status_code == 403
    assert "invitado" in resp.get_json()["error"].lower()


def test_activar_o_desactivar_invitado_se_rechaza(admin, un_invitado):
    resp = admin.patch(f"/api/auth/admin/usuarios/{un_invitado}/activo", json={"activo": False})
    assert resp.status_code == 403


def test_eliminar_invitado_sigue_permitido(admin, un_invitado):
    resp = admin.delete(f"/api/auth/admin/usuarios/{un_invitado}")
    assert resp.status_code in (200, 204)
