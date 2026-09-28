"""`GET /api/gis/parcelas?ids=` devuelve solo esas, con la forma de la lista,
y nunca parcelas de otro usuario."""
from app import db
from app.auth.models import Usuario
from app.parcelas.models import Parcela


def _token(app, email):
    from flask_jwt_extended import create_access_token
    with app.app_context():
        u = Usuario.query.filter_by(email=email).first()
        return create_access_token(identity=str(u.id), additional_claims={"nivel": 10}), u.id


def test_filtra_por_ids_y_respeta_al_dueno(app, client):
    with app.app_context():
        otro = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if otro is None:
            return
        dueno = otro.usuario_id
        mias = [p.id for p in Parcela.query.filter_by(usuario_id=dueno, deleted_at=None).limit(2)]
        ajena = Parcela.query.filter(Parcela.usuario_id != dueno, Parcela.deleted_at.is_(None)).first()
        u = db.session.get(Usuario, dueno)
        email = u.email
    tok, _ = _token(app, email)
    client.set_cookie("access_token_cookie", tok, domain="localhost")
    pedir = mias[:1] + ([ajena.id] if ajena else [])
    r = client.get(f"/api/gis/parcelas?ids={','.join(map(str, pedir))}", headers={"Host": "localhost"})
    assert r.status_code == 200
    ids = [p["id"] for p in r.get_json()["parcelas"]]
    assert ids == mias[:1], "solo la pedida y propia; la ajena no se cuela"
    assert "trazado" in r.get_json()["parcelas"][0], "misma forma enriquecida que la lista"
    assert client.get("/api/gis/parcelas?ids=x", headers={"Host": "localhost"}).status_code == 400
