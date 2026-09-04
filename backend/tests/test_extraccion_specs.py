"""`extraer_specs` para 'estructura' — lo mínimo que el bot necesita
sacar de un perfil metálico: el largo del tramo (lo único que
`calculos/tuberia.py::estructura()` de verdad usa para cotizar) y, si se
puede, qué forma es."""
from app.scraping.extraccion_specs import extraer_specs


def test_tramo_de_seis_metros_se_reconoce():
    specs = extraer_specs("PTR 2x2 pulgadas, tramo de 6 m, entrega en Mérida.",
                          "estructura")
    assert specs["longitud_tramo_m"] == 6.0


def test_forma_ptr_se_reconoce():
    specs = extraer_specs("Vendo PTR calibre 14, tramo de 6 m.", "estructura")
    assert specs["forma_perfil"] == "ptr"


def test_forma_angulo_se_reconoce():
    specs = extraer_specs("Ángulo de acero de 1 1/2, tramo de 6 m.", "estructura")
    assert specs["forma_perfil"] == "angulo"


def test_sin_tramo_ni_forma_devuelve_vacio():
    assert extraer_specs("Perfil metálico, precio a consultar.", "estructura") == {}
