"""Doble factor TOTP, códigos de recuperación y recuperar la contraseña sin correo.

Con una cuenta desechable por prueba (se borra al terminar). Lo que se garantiza: el TOTP cumple el RFC 6238, un
código no sirve dos veces, el segundo factor cuenta para el mismo bloqueo que la contraseña, y recuperar con un
código cambia la clave y cierra las sesiones abiertas.
"""
from uuid import uuid4

import pytest

from app import db, limiter
from app.auth import doble_factor as df
from app.auth.models import Sesion, Usuario
from app.auth.routes import MAX_INTENTOS_FALLIDOS
from app.auth.utils import hash_password

CLAVE = "Correcta-prueba-123"


# ── Sin base de datos ──────────────────────────────────────────────────────
def test_totp_cumple_los_vectores_del_rfc_6238():
    s = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # "12345678901234567890"
    assert df._hotp(s, 59 // 30) == "287082"          # 94287082 a 6 dígitos
    assert df._hotp(s, 1111111109 // 30) == "081804"  # 07081804 a 6 dígitos


def test_un_paso_ya_usado_no_vale_y_hay_tolerancia_de_un_paso():
    s = df.nuevo_secreto()
    ahora = 1_800_000_000
    codigo = df._hotp(s, df.paso_actual(ahora))
    assert df.verificar_totp(s, codigo, ahora=ahora) == df.paso_actual(ahora)
    assert df.verificar_totp(s, codigo, ahora=ahora, ultimo_paso=df.paso_actual(ahora)) is None
    assert df.verificar_totp(s, codigo, ahora=ahora + 30) is not None
    assert df.verificar_totp(s, codigo, ahora=ahora + 120) is None


def test_los_codigos_de_recuperacion_son_distintos_y_se_normalizan():
    c = df.generar_codigos()
    assert len(set(c)) == 10 and all(df.parece_codigo_de_recuperacion(x) for x in c)
    assert df.hash_codigo(c[0]) == df.hash_codigo(c[0].lower().replace("-", " "))


def test_el_desafio_vence_y_no_se_puede_falsificar(app):
    assert df.leer_desafio("inventado") is None
    t = df.crear_desafio(7, True)
    assert df.leer_desafio(t)["u"] == 7


# ── Con la base ────────────────────────────────────────────────────────────
@pytest.fixture
def cuenta(app):
    limiter.reset()  # el tope de 10 logins por minuto es de la IP: entre pruebas no debe acumularse
    from flask_jwt_extended import create_access_token, get_csrf_token
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-2fa-{marca}", email=f"prueba-2fa-{marca}@example.invalid",
                password_hash=hash_password(CLAVE))
    db.session.add(u)
    db.session.commit()
    uid = u.id
    tok = create_access_token(identity=str(uid), additional_claims={"nivel": 9})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    yield c, uid, u.email
    db.session.rollback()
    db.session.query(Usuario).filter_by(id=uid).delete()
    db.session.commit()


def _activar(c):
    r = c.post("/api/auth/2fa/totp/iniciar", json={"password": CLAVE})
    assert r.status_code == 200
    secreto = r.get_json()["secreto"]
    r = c.post("/api/auth/2fa/totp/activar", json={"codigo": df._hotp(secreto, df.paso_actual())})
    assert r.status_code == 200
    return secreto, r.get_json()["codigos"]


def test_activar_pide_la_contrasena_y_un_codigo_correcto(cuenta):
    c, uid, _ = cuenta
    assert c.post("/api/auth/2fa/totp/iniciar", json={"password": "mala"}).status_code == 403
    assert c.post("/api/auth/2fa/totp/iniciar", json={"password": CLAVE}).status_code == 200
    assert c.post("/api/auth/2fa/totp/activar", json={"codigo": "000000"}).status_code == 401
    assert c.get("/api/auth/2fa").get_json()["totp_activo"] is False


def test_con_doble_factor_el_login_no_da_sesion_hasta_el_segundo_paso(app, cuenta):
    c, uid, email = cuenta
    secreto, codigos = _activar(c)
    assert len(codigos) == 10
    nuevo = app.test_client()
    r = nuevo.post("/api/auth/login", json={"identificador": email, "password": CLAVE})
    assert r.status_code == 200 and r.get_json()["requiere_2fa"] is True
    assert "access_token_cookie" not in (r.headers.get("Set-Cookie") or "")
    desafio = r.get_json()["desafio"]
    assert nuevo.post("/api/auth/login/2fa", json={"desafio": desafio, "codigo": "123456"}).status_code == 401
    r = nuevo.post("/api/auth/login/2fa", json={"desafio": desafio, "codigo": codigos[0]})
    assert r.status_code == 200 and "access_token_cookie" in "".join(r.headers.getlist("Set-Cookie"))
    # El mismo código de recuperación no sirve dos veces.
    assert nuevo.post("/api/auth/login/2fa", json={"desafio": desafio, "codigo": codigos[0]}).status_code == 401


def test_un_codigo_totp_no_se_acepta_dos_veces(app, cuenta):
    c, uid, email = cuenta
    secreto, _ = _activar(c)
    from app.auth.models import Usuario2FA
    paso = db.session.get(Usuario2FA, uid).ultimo_paso
    otro = app.test_client()
    d = otro.post("/api/auth/login", json={"identificador": email, "password": CLAVE}).get_json()["desafio"]
    # El código del mismo paso con el que se activó ya está gastado.
    assert otro.post("/api/auth/login/2fa", json={"desafio": d, "codigo": df._hotp(secreto, paso)}).status_code == 401


def test_adivinar_el_segundo_factor_bloquea_la_cuenta(app, cuenta):
    c, uid, email = cuenta
    _activar(c)
    otro = app.test_client()
    d = otro.post("/api/auth/login", json={"identificador": email, "password": CLAVE}).get_json()["desafio"]
    for _ in range(MAX_INTENTOS_FALLIDOS - 1):
        assert otro.post("/api/auth/login/2fa", json={"desafio": d, "codigo": "000000"}).status_code == 401
    assert otro.post("/api/auth/login/2fa", json={"desafio": d, "codigo": "000000"}).status_code == 423


def test_recuperar_con_codigo_cambia_la_clave_y_cierra_las_sesiones(app, cuenta):
    c, uid, email = cuenta
    _, codigos = _activar(c)
    db.session.add(Sesion(usuario_id=uid, refresh_token_hash="x", expira_en=db.func.now()))
    db.session.commit()
    anon = app.test_client()
    assert anon.post("/api/auth/recuperacion/con-codigo",
                     json={"identificador": email, "codigo": codigos[1], "password_nueva": "corta"}).status_code == 400
    assert anon.post("/api/auth/recuperacion/con-codigo",
                     json={"identificador": email, "codigo": "AAAA-BBBB-CCCC", "password_nueva": "OtraClave#2026ok"}).status_code == 401
    r = anon.post("/api/auth/recuperacion/con-codigo",
                  json={"identificador": email, "codigo": codigos[1], "password_nueva": "OtraClave#2026ok"})
    assert r.status_code == 200
    db.session.expire_all()
    assert not Sesion.query.filter_by(usuario_id=uid, revocada=False).count()
    # La clave vieja ya no entra; la nueva sí (pide el segundo paso porque el TOTP sigue activo).
    assert app.test_client().post("/api/auth/login", json={"identificador": email, "password": CLAVE}).status_code == 401
    r = app.test_client().post("/api/auth/login", json={"identificador": email, "password": "OtraClave#2026ok"})
    assert r.status_code == 200 and r.get_json()["requiere_2fa"] is True
    # Y el código gastado no recupera otra vez.
    assert anon.post("/api/auth/recuperacion/con-codigo",
                     json={"identificador": email, "codigo": codigos[1], "password_nueva": "Tercera#Clave2026"}).status_code == 401


def test_desactivar_pide_clave_y_un_segundo_factor(cuenta):
    c, uid, _ = cuenta
    secreto, codigos = _activar(c)
    assert c.post("/api/auth/2fa/totp/desactivar", json={"password": "mala", "codigo": codigos[0]}).status_code == 403
    assert c.post("/api/auth/2fa/totp/desactivar", json={"password": CLAVE, "codigo": "000000"}).status_code == 401
    assert c.post("/api/auth/2fa/totp/desactivar", json={"password": CLAVE, "codigo": codigos[0]}).status_code == 200
    assert c.get("/api/auth/2fa").get_json()["totp_activo"] is False
