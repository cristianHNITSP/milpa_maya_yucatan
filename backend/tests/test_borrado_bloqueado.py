"""Borrar: ni revienta con lo que nunca tuvo archivo, ni deja al usuario a ciegas.

Dos fallos reales, los dos con la misma pinta desde fuera —un error en una
operación que en realidad salió bien, o un error que no dice cómo arreglarse—.
"""
from app.common.masivo import ErrorFila
from app.reportes.routes import _borrar_archivos


def test_borrar_un_reporte_sin_archivo_no_revienta(tmp_path):
    """`archivo_url` es NULO en un reporte que falló o que se quedó generando.

    `Path(None)` lanza `TypeError`, y lanzaba FUERA del try y DESPUÉS del
    commit: las filas se borraban de verdad y la petición contestaba 500. El
    usuario veía un error en algo que había funcionado, y al recargar los
    reportes ya no estaban.
    """
    real = tmp_path / "propuesta.pdf"
    real.write_bytes(b"%PDF-1.4")

    # Un lote como los de verdad: uno con archivo, uno que nunca lo tuvo, y
    # uno con la ruta vacía.
    _borrar_archivos([str(real), None, ""])

    assert not real.exists(), "el que sí tenía archivo se borra igual"


def test_una_ruta_ilegible_tampoco_tumba_el_borrado(app, tmp_path):
    """La fila ya no está; lo peor que queda es un archivo huérfano.

    Con contexto de aplicación porque el aviso va al `logger` de Flask, que es
    donde tiene que quedar constancia: un archivo que no se pudo borrar no
    puede pasar en silencio ni tumbar la petición.
    """
    real = tmp_path / "otra.pdf"
    real.write_bytes(b"%PDF-1.4")
    with app.app_context():
        # Un objeto que no es ruta ni cadena: un dato corrupto.
        _borrar_archivos([{"no": "soy una ruta"}, str(real)])
    assert not real.exists(), "el siguiente del lote se borra igual"


def test_el_bloqueo_dice_a_QUE_esta_ligado():
    """Un "no se puede eliminar" sin decir qué lo retiene deja al usuario
    buscándolo a mano por la aplicación."""
    exc = ErrorFila(
        "«Milpa chica» no se puede borrar del todo: su proyecto sigue ahí.",
        409,
        bloqueado_por={"tipo": "proyecto", "id": 12,
                       "nombre": "Milpa chica", "ruta": "/miresumen"},
    )
    assert exc.status == 409
    assert exc.bloqueado_por["id"] == 12
    # La RUTA la decide el backend: es quien sabe qué registro bloquea.
    assert exc.bloqueado_por["ruta"] == "/miresumen"


def test_un_error_normal_no_lleva_bloqueo():
    """Sin `bloqueado_por` la lista de fallos no gana una clave en nulo."""
    exc = ErrorFila("Parcela no encontrada", 404)
    assert exc.bloqueado_por is None
