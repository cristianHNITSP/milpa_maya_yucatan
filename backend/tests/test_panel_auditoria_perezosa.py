"""La auditoría del panel se pide, no viene siempre.

Iba en cada carga del panel, y no es barata: varios `count(*)` sobre la tabla
de auditoría —uno por ámbito— más la página de filas. Se pagaban aunque quien
mira esté en Resumen y no llegue a abrir la pestaña, que es lo normal.

La pantalla la pide aparte al entrar a esa pestaña. Aquí se fija que el
endpoint del panel no la mande salvo que se le pida, y que siga pudiendo
mandarla para quien la quiera de una vez.
"""


def _cuerpo(app, query=""):
    """La respuesta de `estadisticas` sin pasar por la autenticación.

    Se llama a la vista con una petición simulada: lo que se está fijando es
    QUÉ devuelve según el parámetro, no quién puede pedirlo — eso ya lo cubre
    el decorador de nivel.
    """
    from app.panel import routes
    with app.test_request_context(f"/api/panel/estadisticas{query}"):
        respuesta, _ = routes.estadisticas.__wrapped__()
        return respuesta.get_json()


def test_el_panel_no_trae_la_auditoria_por_omision(app):
    with app.app_context():
        datos = _cuerpo(app)
        assert "auditoria" not in datos, (
            "la auditoría viajaba en cada carga del panel sin que nadie la "
            "estuviera mirando"
        )
        # Y lo que sí tiene que traer sigue estando.
        assert isinstance(datos, dict) and datos, "el panel se quedó sin datos"


def test_con_la_bandera_sigue_viniendo(app):
    """Para quien la quiera todo de una vez: el endpoint es público."""
    with app.app_context():
        datos = _cuerpo(app, "?con_auditoria=1")
        assert "auditoria" in datos
        assert "auditoria_conteos" in datos
        assert "auditoria_pagina" in datos
