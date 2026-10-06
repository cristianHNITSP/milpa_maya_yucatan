"""El documento se pide con los dos escenarios (por omisión) o con uno.

Pedido: "dar la opción de generar cuál escenario quiero y la opción de
generar ambos en uno solo". El reporte guarda cuál se pidió y no se reutiliza
uno hecho con otro escenario.
"""
from app import db
from app.reportes.models import Reporte

from test_propuesta_deja_de_valer import _calcular_y_guardar
from test_zonas_de_riego import LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def test_escenario_del_documento(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        prid = _calcular_y_guardar(c, H, pid)
        url = f"/api/reportes/proyectos/{prid}"
        assert c.post(url, headers=H, json={"escenario": "nada"}).status_code == 400

        r = c.post(url, headers=H, json={"tipo": "propuesta", "escenario": "neutro"})
        assert r.status_code in (200, 202), r.get_data(as_text=True)
        rid = r.get_json()["reporte_id"]
        assert db.session.get(Reporte, rid).escenario == "neutro"

        # Pedir los dos NO devuelve el de solo prudentes como "ya lo tenías".
        r2 = c.post(url, headers=H, json={"tipo": "propuesta"})
        assert r2.status_code in (200, 202)
        assert r2.get_json()["reporte_id"] != rid
        assert db.session.get(Reporte, r2.get_json()["reporte_id"]).escenario == "ambos"
