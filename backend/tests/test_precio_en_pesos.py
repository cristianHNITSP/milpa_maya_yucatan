"""Un precio en dólares no se puede sumar a un presupuesto en pesos.

El defecto: `enlace_producto.precio_mxn` guarda el número SIN convertir
cuando la tienda publica en otra moneda —el riel Aluminex NXT-RX-4200 se
vende a $36.00 USD y ahí quedaban 36—. El `precio_mxn` del PRODUCTO es un
derivado, el mínimo de sus enlaces, y los dos sitios que lo recalculan
(`_sincronizar_precio` en catalogo/routes.py y `verificar_precios_catalogo`
en tasks.py) hacían ese mínimo sin mirar la moneda. El enlace en dólares
ganaba siempre por ser el más chico.

Lo caro no fue el número en el catálogo, fue lo que arrastró: la estructura
de montaje de una propuesta pasó de $1,497 a $36 y el total cayó $1,461 sin
que nada hubiera cambiado de verdad. Como el papel se rearma contra el
catálogo del momento y la pantalla enseña lo que se guardó al calcular, los
dos decían cifras distintas del mismo proyecto según de qué lado de la
rutina nocturna se hubiera leído.

La guarda es una y vive en `enlace_en_pesos`. Estas pruebas la fijan y
comprueban que los tres consumidores la aplican.
"""
from types import SimpleNamespace

from app.catalogo.models import enlace_en_pesos


def _enlace(**kw):
    base = {"precio_mxn": 100.0, "moneda": "MXN", "tipo_cambio": None}
    return SimpleNamespace(**{**base, **kw})


def test_pesos_si():
    assert enlace_en_pesos(_enlace())


def test_moneda_vacia_se_toma_como_pesos():
    """Es el valor por omisión de la columna, y la inmensa mayoría."""
    assert enlace_en_pesos(_enlace(moneda=None))


def test_dolares_sin_tipo_de_cambio_no():
    assert not enlace_en_pesos(_enlace(moneda="USD", precio_mxn=36.0))


def test_dolares_convertidos_si():
    """Con `tipo_cambio` puesto, el número YA es el equivalente en pesos."""
    assert enlace_en_pesos(_enlace(moneda="USD", precio_mxn=608.13,
                                   tipo_cambio=16.89))


def test_sin_precio_no():
    assert not enlace_en_pesos(_enlace(precio_mxn=None))


# ── Que los tres consumidores la usen, no solo que exista ────────────────

def _fuente(ruta):
    from pathlib import Path
    return (Path(__file__).resolve().parents[1] / ruta).read_text(encoding="utf-8")


def test_los_dos_sitios_que_derivan_el_precio_filtran_por_moneda():
    """El mínimo de los enlaces se toma solo sobre los que constan en pesos.

    Se comprueba en la fuente porque el defecto era una AUSENCIA: sin el
    filtro nada falla, solo sale un número más barato de lo que existe.
    """
    for ruta in ("app/catalogo/routes.py", "app/tasks.py"):
        texto = _fuente(ruta)
        assert "enlace_en_pesos(e)" in texto, (
            f"{ruta} deriva el precio del producto sin mirar la moneda del "
            "enlace; un precio en dólares volverá a ganar el mínimo")
        assert "e.precio_mxn is not None\n            ]" not in texto


def test_la_estructura_no_prefiere_la_columna_sin_guarda():
    """`estructura` lee el agregado que YA descartó lo que no está en pesos.

    `precio_mxn` (la columna del producto) y `precio_referencia_mxn` (el más
    barato de los enlaces en pesos) deberían coincidir. Cuando no coinciden,
    el bueno es el segundo, porque es el único que aplicó la guarda.
    """
    texto = _fuente("app/calculos/tuberia.py")
    assert 'return p.get("precio_referencia_mxn") or p.get("precio_mxn")' in texto


def test_la_migracion_y_el_codigo_dicen_la_misma_regla():
    """Si una cambia sin la otra, la base y el motor discrepan en silencio."""
    sql = _fuente("migrations/versions/a2c6d81f3e75_precio_en_pesos.py")
    assert "COALESCE(e.moneda, 'MXN') = 'MXN' OR e.tipo_cambio IS NOT NULL" in sql
