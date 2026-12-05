"""Las ilustraciones del PDF, servidas a la app como SVG (reportes/ilustraciones.py).

Se prueba lo que la app necesita: que salgan con la sesión y solo con ella,
que cada quien vea las de sus parcelas (o un técnico las de cualquiera), que
lo pedido se valide contra una lista y que la respuesta sea un SVG que el
navegador no reinterprete.
"""
import gzip
import re

from flask_jwt_extended import create_access_token

from app.reportes.generador import PALETAS_VALIDAS
# Mismas parcelas de prueba y cliente con limpieza que las pruebas de zonas.
from test_zonas_de_riego import LAT, LNG, _crear_parcela_en_fila, _guardar, cliente  # noqa: F401


def _es_svg(r):
    cuerpo = r.get_data()
    if r.headers.get("Content-Encoding") == "gzip":
        cuerpo = gzip.decompress(cuerpo)
    texto = cuerpo.decode("utf-8")
    return texto.lstrip().startswith(("<svg", "<?xml")) and "</svg>" in texto


def _otro(app, nivel):
    """Un cliente con un token de otro usuario (que no existe en la base: el
    permiso se decide por el id y el nivel del token)."""
    c = app.test_client()
    c.set_cookie("access_token_cookie",
                 create_access_token(identity="999999999", additional_claims={"nivel": nivel}),
                 domain="localhost")
    return c


def test_sin_sesion_no_hay_dibujo(app):
    c = app.test_client()
    assert c.get("/api/reportes/ilustraciones/sistema").status_code == 401
    assert c.get("/api/reportes/proyectos/1/ilustraciones/sistema").status_code == 401
    assert c.get("/api/reportes/parcelas/1/ilustraciones/sistema").status_code == 401


def test_genericas_en_las_tres_paletas(app, cliente):
    c, _, _ = cliente
    for nombre in ("sistema", "riego"):
        for paleta in PALETAS_VALIDAS:
            r = c.get(f"/api/reportes/ilustraciones/{nombre}?paleta={paleta}")
            assert r.status_code == 200, (nombre, paleta, r.status_code)
            assert r.headers["Content-Type"] == "image/svg+xml; charset=utf-8"
            assert r.headers["X-Content-Type-Options"] == "nosniff"
            csp = r.headers["Content-Security-Policy"]
            assert "default-src 'none'" in csp and "script-src" not in csp, csp
            assert r.headers["Cache-Control"].startswith("private")
            assert _es_svg(r)
    # La forma angosta (el globo de la bienvenida en el teléfono).
    r = c.get("/api/reportes/ilustraciones/sistema?forma=angosta")
    assert r.status_code == 200 and _es_svg(r)
    # El riego angosto: los dos trozos apilados, más alto que ancho.
    r = c.get("/api/reportes/ilustraciones/riego?forma=angosta")
    assert r.status_code == 200 and _es_svg(r)
    txt = r.get_data(as_text=True)
    m = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', txt)
    assert m and float(m.group(2)) > float(m.group(1)) / 1.2, m and m.groups()
    assert "Aspersión" in txt and "Goteo" in txt
    # Comprimido cuando el navegador lo acepta: sin eso pesa ~300 KB.
    r = c.get("/api/reportes/ilustraciones/sistema", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("Content-Encoding") == "gzip" and _es_svg(r)


def test_lo_pedido_se_valida(app, cliente):
    c, _, _ = cliente
    assert c.get("/api/reportes/ilustraciones/plano").status_code == 404, "solo sistema y riego son genéricas"
    assert c.get("/api/reportes/ilustraciones/..%2F..%2Fetc").status_code == 404
    assert c.get("/api/reportes/ilustraciones/sistema?paleta=roja").status_code == 400
    assert c.get("/api/reportes/ilustraciones/sistema?forma=enorme").status_code == 400


def test_las_de_una_zona_guardada(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        proyecto_id = _guardar(c, H, pid)["proyecto_id"]
        base = f"/api/reportes/proyectos/{proyecto_id}/ilustraciones"

        for paleta in PALETAS_VALIDAS:
            r = c.get(f"{base}/sistema?zona=1&paleta={paleta}")
            assert r.status_code == 200 and _es_svg(r), (paleta, r.status_code)
        for nombre in ("agua_mes", "sol", "horas_pico", "apagado"):
            r = c.get(f"{base}/{nombre}?zona=1&escenario=estudio")
            assert r.status_code == 200 and _es_svg(r), (nombre, r.status_code)
        # Riega por goteo: no hay plano de aspersores que dibujar.
        assert c.get(f"{base}/plano?zona=1").status_code == 404
        assert c.get(f"{base}/sistema?zona=7").status_code == 404
        assert c.get(f"{base}/riego").status_code == 404, "el de riego es genérico, no de zona"
        assert c.get(f"{base}/sistema?escenario=otro").status_code == 400

        # Lo de otro: 404 (no se dice qué ids existen), salvo para un técnico.
        assert _otro(app, 9).get(f"{base}/sistema").status_code == 404
        assert _otro(app, 9).get(f"/api/reportes/parcelas/{pid}/ilustraciones/sistema").status_code == 404
        assert _otro(app, 50).get(f"{base}/sistema").status_code == 200

        # Por la parcela: sin precálculo vigente, su última propuesta (el «Probar con»).
        r = c.get(f"/api/reportes/parcelas/{pid}/ilustraciones/sistema")
        assert r.status_code == 200 and _es_svg(r)


def test_tiene_tope_de_peticiones(app, cliente):
    """Dibujar cuesta CPU: 60 por minuto y luego 429 (el limitador se limpia
    antes de cada prueba, ver conftest)."""
    c, _, _ = cliente
    codigos = [c.get("/api/reportes/ilustraciones/riego").status_code for _ in range(61)]
    assert codigos[:60] == [200] * 60 and codigos[60] == 429, codigos[-3:]
