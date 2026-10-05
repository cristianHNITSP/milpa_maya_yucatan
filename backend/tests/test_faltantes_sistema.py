"""Lo que le falta al sistema para calcular se dice con su arreglo: si hay
algo apagado o en la papelera para recuperar, o si hay que agregar uno."""
from datetime import datetime, timezone

from app import db


def test_un_metodo_apagado_y_sus_emisores_se_dicen_con_su_arreglo(app):
    from app.calculos.routes import faltantes_del_sistema
    from app.catalogo.models import Tuberia
    from app.parcelas.models import MetodoRiego
    with app.app_context():
        try:
            asp = MetodoRiego.query.filter_by(clave="aspersion").first()
            asp.activo = False
            for t in Tuberia.query.filter_by(material="cinta_goteo").all():
                t.deleted_at = datetime.now(timezone.utc)
            db.session.flush()
            faltan = {f["clave"]: f for f in faltantes_del_sistema(metodos=["aspersion", "goteo"])}
            assert "desactivado" in faltan["metodo_aspersion"]["que"]
            assert faltan["metodo_aspersion"]["recuperable"] is True
            assert "papelera" in faltan["emisor_goteo"]["quien"] and faltan["emisor_goteo"]["recuperable"]
            # Sin métodos que revisar, nada de eso aparece.
            assert not any(k.startswith(("metodo_", "emisor_")) for k in
                           (f["clave"] for f in faltantes_del_sistema(metodos=None)))
        finally:
            db.session.rollback()


def test_la_lista_de_metodos_dice_cuales_no_estan_disponibles(app):
    from app.parcelas.models import MetodoRiego
    with app.app_context():
        try:
            MetodoRiego.query.filter_by(clave="aspersion").first().activo = False
            db.session.flush()
            r = app.test_client().get("/api/parcelas/metodos-riego")
            nd = r.get_json()["no_disponibles"]
            assert {"clave": "aspersion", "nombre": "Aspersión", "motivo": "desactivado"} in nd
            # Manual y microaspersión están fuera a propósito: no se avisan.
            assert not any(m["clave"] in ("manual", "microaspersion") for m in nd)
        finally:
            db.session.rollback()
