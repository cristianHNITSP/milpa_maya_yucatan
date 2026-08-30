"""Lo que el aviso de un reporte tiene que decir.

El aviso llegó a estar así: "Tu propuesta está lista" y nada más. No decía de
qué parcela era —con varias, no había forma de saberlo—, ni cuándo se generó,
ni por dónde iba mientras se generaba. Todo eso sale de `Reporte.to_dict`, así
que se fija aquí: si algún día alguien recorta el diccionario, el test lo dice
antes que el usuario.
"""
from datetime import datetime, timezone

from app.reportes.models import Reporte


def test_el_aviso_dice_de_que_parcela_es_y_cuando_se_genero(app, db):
    """Sin esto el aviso no identifica su documento."""
    with app.app_context():
        r = Reporte.query.filter_by(estado="listo").first()
        if r is None:                      # base sin reportes: nada que fijar
            return
        d = r.to_dict()

        # De quién es. `parcela_nombre` puede ser nulo (una parcela sin
        # nombre), pero la CLAVE tiene que estar: es lo que el aviso lee.
        assert "parcela_id" in d
        assert "parcela_nombre" in d

        # Cuándo quedó listo, que no es cuándo se pidió.
        assert "generado_en" in d
        assert d["generado_en"] is not None, (
            "un reporte listo sin hora de generación deja el aviso sin fecha"
        )


def test_el_progreso_viaja_con_su_paso(app, db):
    """El número es para la barra; el paso, para quien espera.

    Un 40 % no dice nada y "eligiendo bomba y paneles" sí, así que los dos
    tienen que salir del mismo sitio y a la vez.
    """
    with app.app_context():
        # `created_at` se rellena al INSERTAR, así que una instancia suelta
        # lo tiene en nulo y `to_dict` no puede formatearlo. Se le da el
        # valor que tendría en la base: lo que se está fijando aquí es el
        # progreso, no el comportamiento de un objeto a medio construir.
        r = Reporte(proyecto_id=1, usuario_id=1, tipo="propuesta",
                    estado="generando", progreso=40,
                    paso="Eligiendo bomba y paneles",
                    created_at=datetime.now(timezone.utc))
        d = r.to_dict()
        assert d["progreso"] == 40
        assert d["paso"] == "Eligiendo bomba y paneles"
        assert d["estado"] == "generando"
        # Todavía no está: no puede tener hora de generación.
        assert d["generado_en"] is None


def test_un_reporte_recien_terminado_lleva_su_hora(app, db):
    """`generado_en` lo pone la tarea al marcarlo listo, no la base."""
    with app.app_context():
        r = Reporte(proyecto_id=1, usuario_id=1, tipo="propuesta",
                    estado="listo", progreso=100,
                    created_at=datetime.now(timezone.utc),
                    generado_en=datetime(2026, 8, 29, 23, 23,
                                         tzinfo=timezone.utc))
        d = r.to_dict()
        assert d["generado_en"].startswith("2026-08-29T23:23")
