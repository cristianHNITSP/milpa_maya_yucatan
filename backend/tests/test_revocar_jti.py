"""Revocar un token dos veces no revienta.

Visto en los registros: `POST /api/auth/logout` devolvía 500 con
`UniqueViolation` en `token_blocklist_jti_key` cuando dos peticiones con el
mismo token (dos pestañas que salen a la vez, o dos 401 que piden renovar a
la vez) pasaban juntas la comprobación de la lista de revocación.
`revocar_jti` hace `INSERT … ON CONFLICT DO NOTHING`.
"""
import uuid
from datetime import datetime, timedelta, timezone


def test_revocar_dos_veces_es_idempotente(app):
    from app import db
    from app.auth.models import TokenBlocklist
    from app.auth.utils import revocar_jti

    jti = str(uuid.uuid4())
    expira = datetime.now(timezone.utc) + timedelta(hours=1)
    with app.app_context():
        try:
            assert revocar_jti(jti, None, expira) is True
            # La segunda, como la de la petición que llega a la vez: sin error.
            assert revocar_jti(jti, None, expira) is False
            db.session.commit()
            assert TokenBlocklist.query.filter_by(jti=jti).count() == 1
        finally:
            TokenBlocklist.query.filter_by(jti=jti).delete()
            db.session.commit()


def test_salir_con_un_token_ya_revocado_no_da_500(app):
    """El caso de la carrera, en serie: el jti ya está en la lista cuando
    llega el `logout` (la otra petición ganó). La comprobación de la lista
    lo rechaza como token revocado —401—, nunca 500."""
    from flask_jwt_extended import create_access_token, decode_token, get_csrf_token

    from app import db
    from app.auth.models import TokenBlocklist
    from app.auth.utils import revocar_jti

    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        jti = decode_token(tok)["jti"]
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        try:
            primero = c.post("/api/auth/logout")
            assert primero.status_code == 200
            # Y otra revocación del mismo jti (la petición gemela): tampoco
            # revienta.
            assert revocar_jti(jti, 1, datetime.now(timezone.utc) + timedelta(hours=1)) is False
            db.session.commit()
            segundo = c.post("/api/auth/logout")
            assert segundo.status_code in (200, 401)
        finally:
            TokenBlocklist.query.filter_by(jti=jti).delete()
            db.session.commit()
