"""Tubería hasta la orilla del bloque, manguera dentro de los mecates.

Reportado: "dentro de los mecates es zona de manguera y no tubería". La red
se cuelga de cada mecate y todo su metraje se cotizaba como conducción.
"""
from app import db  # noqa: F401
from app.calculos.trazado import partir_red, ruta_de_conduccion, sprites_equipo
from app.parcelas.models import Parcela

from test_zonas_de_riego import D, LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def test_la_red_se_parte_en_tuberia_hasta_el_bloque_y_manguera_dentro(app, cliente):
    c, _, H = cliente
    with app.app_context():
        # 4 mecates seguidos (un solo bloque) y el pozo fuera, a la izquierda.
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        p = db.session.get(Parcela, pid)
        red = p.red_conduccion or ruta_de_conduccion(p)
        partes = partir_red(p, red)

        assert partes["tuberia_m"] > 0, "del pozo a la orilla es tubería"
        assert partes["manguera_m"] > 0, "entre mecates del mismo bloque es manguera"
        assert partes["tuberia_m"] + partes["manguera_m"] == \
            round(sum(r["longitud_m"] for r in red["ramales"]), 2)
        # El tronco que sale del pozo cruza tierra sin sembrar: nunca manguera.
        assert red["tramos"][0] in partes["tramos_tuberia"]


def test_cada_zona_dibuja_su_propia_red(app, cliente):
    """La zona 2 dibujaba la red de la zona 1 (la de `Parcela`)."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        p = db.session.get(Parcela, pid)
        zona2 = next(z for z in p.todas_las_zonas() if z.numero == 2)
        # Cada zona con su red GUARDADA, como la deja el asistente: el fallo
        # estaba en cuál de las guardadas se dibujaba.
        from app.calculos.trazado import _claves_de_zona
        p.red_conduccion = ruta_de_conduccion(p, celdas_incluidas=_claves_de_zona(p, 1))
        zona2.fila_bd.red_conduccion = ruta_de_conduccion(
            p, desde=zona2.punto_equipo_lnglat(), celdas_incluidas=_claves_de_zona(p, 2))
        db.session.flush()
        zona2 = next(z for z in p.todas_las_zonas() if z.numero == 2)

        dibujo = sprites_equipo(p, {}, None, None, zona=zona2) or {}
        lineas = [f for f in dibujo.get("features", [])
                  if f["properties"].get("tipo") in ("tuberia", "manguera_red")]
        assert lineas, "la zona 2 tiene red dibujada"
        dibujado = sum(f["properties"]["longitud_m"] or 0 for f in lineas)
        propia = (zona2.red_conduccion or {}).get("longitud_m")
        if propia:
            assert abs(dibujado - propia) < 0.05
        tuberia = next(f for f in lineas if f["properties"]["tipo"] == "tuberia")
        arranque = tuberia["geometry"]["coordinates"][0][0]
        pozo2 = zona2.punto_equipo_lnglat()
        assert abs(arranque[0] - pozo2[0]) < 1e-6 and abs(arranque[1] - pozo2[1]) < 1e-6, \
            "la tubería sale del pozo de la zona 2, no del de la zona 1"
