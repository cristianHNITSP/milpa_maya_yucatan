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


def test_un_documento_no_bloquea_el_borrado_de_su_proyecto(app, db):
    """Se podía borrar el proyecto sólo tras borrar sus documentos.

    Estaba al revés. El documento es lo que el agricultor SE LLEVÓ —lo
    imprimió, se lo enseñó a alguien— y el proyecto es el cálculo que lo
    produjo. Obligar a destruir el papel para poder tirar el borrador no
    protegía nada, y además dejaba al usuario sin poder limpiar su lista.

    Ahora el documento se queda huérfano: conserva su archivo, su título y su
    peso, y se sigue descargando. Lo único que pierde es de dónde salió.
    """
    from sqlalchemy import text

    from app.calculos.routes import _purgar_proyecto
    from app.calculos.models import ProyectoDimensionamiento
    from app.reportes.models import Reporte

    with app.app_context():
        # Se CREA el proyecto en vez de tomar prestado uno existente. La
        # prueba termina purgándolo —es lo que comprueba— así que pedir
        # "el primero que haya" iba vaciando la tabla a cada corrida: la
        # segunda vez ya se saltaba por falta de proyectos, y una prueba que
        # deja de correr sola no protege nada.
        fila = db.session.execute(text(
            "SELECT id, usuario_id FROM parcelas.parcela "
            "WHERE deleted_at IS NULL LIMIT 1")).first()
        if fila is None:
            import pytest
            pytest.skip("no hay parcelas en la base de pruebas")
        parcela_id, usuario_id = fila

        proyecto = ProyectoDimensionamiento(
            parcela_id=parcela_id, usuario_id=usuario_id,
            nombre_proyecto="Proyecto de prueba (borrado)",
            metodo_demanda="referencia", estado_proyecto="borrador",
            deleted_at=None)
        db.session.add(proyecto)
        db.session.flush()
        proyecto_id = proyecto.id

        reporte = Reporte(proyecto_id=proyecto_id, usuario_id=usuario_id,
                          tipo="propuesta", titulo="Documento de prueba",
                          estado="listo", tamano_bytes=1234)
        db.session.add(reporte)
        db.session.execute(text(
            "UPDATE calculos.proyecto_dimensionamiento SET deleted_at = now() "
            "WHERE id = :i"), {"i": proyecto_id})
        db.session.commit()
        reporte_id = reporte.id

        # Antes esto levantaba un ErrorFila 409.
        _purgar_proyecto(proyecto_id, actor_id=usuario_id, actor_nivel=9)
        db.session.commit()

        assert db.session.get(ProyectoDimensionamiento, proyecto_id) is None

        vivo = db.session.get(Reporte, reporte_id)
        assert vivo is not None, "el documento tiene que sobrevivir"
        assert vivo.proyecto_id is None, "y quedarse huérfano, no apuntar al vacío"
        assert vivo.tamano_bytes == 1234, "con su archivo intacto"

        # Y se sigue pudiendo pintar: la pantalla lee estos campos y con el
        # proyecto ausente salían None en vez de reventar.
        d = vivo.to_dict()
        assert d["proyecto_id"] is None
        assert d["parcela_id"] is None and d["parcela_nombre"] is None
        assert d["titulo"] == "Documento de prueba"

        db.session.delete(vivo)
        db.session.commit()
