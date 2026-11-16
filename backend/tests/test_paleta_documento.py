"""El documento sale con los colores de la paleta que el usuario tiene elegida."""
from app.reportes import generador


def test_la_paleta_cambia_los_colores_y_los_estilos_de_texto():
    try:
        generador.usar_paleta("selva")
        assert generador.AZUL.hexval().upper().endswith("4C7A26")
        assert generador.EST["h1"].textColor == generador.AZUL, "los títulos siguen a la paleta"
        generador.usar_paleta("deep")
        assert generador.AZUL.hexval().upper().endswith("116F9C")
        generador.usar_paleta("no-existe")  # una paleta desconocida cae a la de siempre
        assert generador.AZUL.hexval().upper().endswith("235C74")
    finally:
        generador.usar_paleta("default")


def test_paletas_validas_son_las_de_la_app():
    assert set(generador.PALETAS_VALIDAS) == {"default", "selva", "deep"}
