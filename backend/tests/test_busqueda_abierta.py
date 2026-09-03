"""`_marca_confiable`: solo se acepta una marca adivinada si coincide (con
margen de tipeo) con una marca que YA existe en el catálogo real."""
from app.scraping.busqueda_abierta import _marca_confiable, _marcas_conocidas


def test_marca_desconocida_no_es_confiable(app):
    with app.app_context():
        assert _marca_confiable("Zzzznoexiste123", "bomba") is False


def test_marca_vacia_no_es_confiable(app):
    with app.app_context():
        assert _marca_confiable(None, "bomba") is False
        assert _marca_confiable("", "bomba") is False


def test_marca_conocida_del_catalogo_es_confiable(app):
    with app.app_context():
        conocidas = _marcas_conocidas("bomba")
        if not conocidas:
            return  # sin marcas en el catálogo de prueba, nada que contrastar
        assert _marca_confiable(conocidas[0], "bomba") is True
