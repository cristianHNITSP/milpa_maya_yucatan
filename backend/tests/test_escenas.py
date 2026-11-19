"""Las escenas del PDF: el contorno de los mecates y que los dibujos se armen
con cualquier paleta y tipo de bomba."""
from reportlab.graphics import renderPDF

from app.reportes import escenas, generador


def test_contorno_sin_rayas_internas_con_celdas_de_distinto_tamano():
    # Una celda grande a la izquierda y dos chicas a la derecha: el lado
    # compartido (x = 10) está partido en dos del lado de las chicas.
    grande = [(0, 0), (10, 0), (10, 10), (0, 10)]
    abajo = [(10, 0), (20, 0), (20, 5), (10, 5)]
    arriba = [(10, 5), (20, 5), (20, 10), (10, 10)]
    bordes = escenas.bordes_exteriores([grande, abajo, arriba])
    assert not any(a[0] == b[0] == 10 for a, b in bordes), "salió el lado interno"
    assert round(sum(abs(a[0] - b[0]) + abs(a[1] - b[1]) for a, b in bordes)) == 60


def test_escenas_se_arman_en_todas_las_paletas():
    mat = {"tuberia_m": 102, "tuberia_diametro_mm": 31.8, "aspersores": 2, "marco_m": 12,
           "alcance_m": 10, "cinta_m": 3000, "separacion_cintas_m": 0.6, "separacion_goteros_m": 0.5}
    try:
        for paleta in generador.PALETAS_VALIDAS:
            generador.usar_paleta(paleta)
            for tipo in ("sumergible", "superficie", "ambas", None):
                renderPDF.drawToString(escenas.sistema(4.4, mat, 510, abatimiento_m=1, kwp=1.283,
                                                       tipo_bomba=tipo))
            renderPDF.drawToString(escenas.sistema(None, {}, 510))  # sin datos también sale
            renderPDF.drawToString(escenas.riego(510))
    finally:
        generador.usar_paleta("default")
