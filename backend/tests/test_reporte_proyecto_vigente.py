"""Un documento cuyo proyecto ya no existe no ofrece "Volver a generar".

Al recalcular una parcela el proyecto viejo se borra; su documento seguía
ofreciendo regenerarse y acababa en 404 "Proyecto no encontrado" (reportado).
El listado dice `proyecto_vigente` y la pantalla esconde el botón.
"""
from datetime import datetime, timezone

from app import db
from app.calculos.models import ProyectoDimensionamiento

from test_propuesta_deja_de_valer import _calcular_y_guardar
from test_zonas_de_riego import LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def _vigente(c, H, prid):
    lista = c.get("/api/reportes", headers=H).get_json()["reportes"]
    return [r["proyecto_vigente"] for r in lista if r["proyecto_id"] == prid]


def test_proyecto_borrado_deja_de_ser_regenerable(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        prid = _calcular_y_guardar(c, H, pid)
        r = c.post(f"/api/reportes/proyectos/{prid}", headers=H,
                   json={"tipo": "propuesta", "forzar": True})
        assert r.status_code in (200, 202), r.get_data(as_text=True)
        assert _vigente(c, H, prid) and all(_vigente(c, H, prid))

        db.session.get(ProyectoDimensionamiento, prid).deleted_at = datetime.now(timezone.utc)
        db.session.commit()
        assert _vigente(c, H, prid) and not any(_vigente(c, H, prid))
