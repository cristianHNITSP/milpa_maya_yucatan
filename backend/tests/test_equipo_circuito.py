"""El equipo del mapa es un CIRCUITO, no cuatro figuras sueltas.

Un sistema de bombeo solar es una cadena: los módulos alimentan al
controlador, el controlador manda a la bomba y la bomba empuja el agua al
terreno. En el mapa se veía como un montón junto a una esquina —piezas
amontonadas a metro y medio y sin nada que dijera cómo se relacionan—, así
que lo que se fija aquí es que salgan TODAS las piezas, separadas, y sus
conexiones.
"""
from app.calculos.trazado import sprites_equipo
from app.parcelas.models import Parcela

SELECCION = {"bomba": {"modelo": "B"}, "controlador": {"modelo": "C"}}
PANEL = {"ancho_mm": 1100, "marca": "M", "potencia_w": 550}


def _tipos(fc):
    from collections import Counter
    return Counter(f["properties"]["tipo"] for f in fc["features"])


def _parcela(app):
    with app.app_context():
        return Parcela.query.filter(Parcela.deleted_at.is_(None)).first()


def test_dos_paneles_se_dibujan_dos(app):
    """Si el cálculo pide dos módulos, se ven dos.

    Uno solo representando al conjunto deja al agricultor sin saber cuántos
    tiene que comprar ni cuánto sitio necesita.
    """
    with app.app_context():
        p = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if p is None:
            return
        fc = sprites_equipo(p, SELECCION, 2, PANEL)
        assert fc is not None
        assert _tipos(fc)["panel"] == 2


def test_el_circuito_esta_completo(app):
    """Cada módulo al controlador, el controlador a la bomba, la bomba a la
    SIEMBRA (no a la linde: ver `trazado.py::ruta_de_conduccion`)."""
    from sqlalchemy import text
    from app import db as _db

    with app.app_context():
        p = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if p is None:
            return
        t = _tipos(sprites_equipo(p, SELECCION, 2, PANEL))
        assert t["cable_cc"] == 2, "un cable por módulo hasta el controlador"
        assert t["cable_bomba"] == 1

        # La tubería existe siempre que HAYA a dónde llevar el agua. Antes
        # esta prueba la exigía incondicionalmente y eso escondió dos bugs
        # seguidos: primero se dibujaba hacia el borde más cercano (o sea
        # hacia AFUERA, alejándose del cultivo, con el pozo dentro del
        # trazo), y después, al arreglarlo a medias, desaparecía del todo en
        # ese caso. Lo correcto es que llegue a los MECATES, con el pozo
        # dentro o fuera; lo que no puede haber es tubería sin siembra a la
        # que llegar.
        sembrados = _db.session.execute(text(
            "SELECT count(*) FROM parcelas.parcela_celda"
            " WHERE parcela_id = :i AND cultivo_id IS NOT NULL"), {"i": p.id}).scalar()
        if sembrados:
            assert t["tuberia"] == 1, "el agua tiene que llegar a los mecates"
        else:
            assert t.get("tuberia", 0) == 0, "sin siembra no hay a dónde conducir"


def test_las_piezas_no_se_amontonan(app):
    """Separadas de verdad sobre el terreno, no a metro y medio.

    Iban tan juntas que en el mapa se leían como una sola mancha. Estas
    distancias son las de una instalación real: el arreglo se aparta del pozo
    para que no le den sombra el brocal y la caseta.
    """
    import math
    with app.app_context():
        p = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if p is None:
            return
        fc = sprites_equipo(p, SELECCION, 2, PANEL)
        puntos = {f["properties"]["tipo"]: f["geometry"]["coordinates"]
                  for f in fc["features"]
                  if f["geometry"]["type"] == "Point"}
        bomba, panel = puntos["bomba"], puntos["panel"]
        lat = bomba[1]
        # La distancia REAL, no solo la horizontal.
        #
        # Medía `abs(dx)` porque el equipo se desplegaba siempre al este. Ya
        # no: se aleja en la dirección que sale del terreno, que depende de
        # la forma de la parcela, así que un arreglo colocado al norte daba
        # una componente horizontal casi nula y el test fallaba estando todo
        # bien colocado.
        m_lng = 111412.84 * math.cos(math.radians(lat))
        m_lat = 111132.92
        distancia = math.hypot((panel[0] - bomba[0]) * m_lng,
                               (panel[1] - bomba[1]) * m_lat)
        # A ESCALA REAL desde 2026-09-16 (trazado.py, `SEPARACION_ARREGLO_M`
        # = 6 m): el mapa dibuja las piezas con sus metros, así que ya no
        # hay que inflar distancias para que los sprites no se pisen. Lo
        # que hay que garantizar es lo físico: el arreglo fuera del brocal
        # (1.2 m) con sitio para rodearlo, y no en otra parcela.
        assert 5.0 < distancia < 15, (
            f"el arreglo está a {distancia:.1f} m del pozo: debe quedar a los "
            "6 m reales de una instalación (ver SEPARACION_ARREGLO_M), ni "
            "encima del brocal ni a media parcela de distancia."
        )


def test_el_controlador_va_en_linea_con_el_tronco(app):
    """Su cable es un tramo recto del tronco, sin ramal que gire.

    Iba 2 m a un lado y el ramal en ángulo recto se veía en diagonal con la
    cámara inclinada (reportado con foto). Elegido: en línea.
    """
    with app.app_context():
        p = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if p is None:
            return
        fc = sprites_equipo(p, SELECCION, 2, PANEL)
        cable = next(f for f in fc["features"] if f["properties"]["tipo"] == "cable_bomba")
        assert len(cable["geometry"]["coordinates"]) == 2, "del controlador a la bomba, un solo tramo recto"
        bomba = next(f for f in fc["features"] if f["properties"]["tipo"] == "bomba")["geometry"]["coordinates"]
        ctrl = next(f for f in fc["features"] if f["properties"]["tipo"] == "controlador")["geometry"]["coordinates"]
        # Y ese tramo sigue la MISMA recta que los cables de los paneles al
        # llegar al controlador: sus dos últimos puntos, alineados con la bomba.
        cc = next(f for f in fc["features"] if f["properties"]["tipo"] == "cable_cc")["geometry"]["coordinates"]
        a, b = cc[-2], cc[-1]
        assert b == ctrl, "los cables de los paneles terminan en el controlador"
        cruz = (b[0] - a[0]) * (bomba[1] - b[1]) - (b[1] - a[1]) * (bomba[0] - b[0])
        assert abs(cruz) < 1e-12, "bomba, controlador y tronco sobre una recta"
