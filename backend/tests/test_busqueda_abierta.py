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


# ─────────────────────────────────────────────────────────────
# Listados, producto buscado, bloqueo, divisas, ficha enlazada y capacidad.
# Sin red ni base: las páginas son las REALES de tests/fixtures/tiendas.
# ─────────────────────────────────────────────────────────────
from pathlib import Path

import pytest
from celery.exceptions import SoftTimeLimitExceeded

import app.scraping.busqueda_abierta as ba
from app.scraping.busqueda_abierta import (
    Bitacora, _marca_modelo_de, coincide_producto, similitud_de_modelo,
)

_FIX = Path(__file__).parent / "fixtures" / "tiendas"
_URL_AGRO = "https://agrogomasonline.com/tuberias-de-goteo/8344-tub-c-gotero-autoc-2-2-l-h-a-75-16mm-500mts-.html"
_URL_LISTADO = "https://www.turiego.es/cinta-riego-por-goteo-1354-c.html"
_URL_FICHA = "https://www.turiego.es/cinta-de-riego-azud-sprint-cpt-o-16-mm-en-12-mil-espesor-0-30-mm-43495-p.html"


def _html(nombre):
    return (_FIX / nombre).read_text(encoding="utf-8")


@pytest.fixture
def web(monkeypatch):
    """Una web falsa: {url: html | error}. Devuelve la lista de URLs abiertas."""
    class Web(dict):
        abiertas: list

    paginas, abiertas = Web(), []
    paginas.abiertas = abiertas

    def obtener_html(url, *a, **k):
        abiertas.append(url)
        p = paginas.get(url, "error de red")
        return (p, None) if not p.startswith("error") and not p.startswith("la tienda") else (None, p)

    monkeypatch.setattr("app.scraping.cliente.obtener_html", obtener_html)
    # Nunca red real: el PDF enlazado se pide solo si la prueba lo concede.
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes",
                        lambda url, bytes_max=None: (None, "error de red: sin red en pruebas"))
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda tipo: [])
    monkeypatch.setattr("app.scraping.divisas.a_pesos",
                        lambda monto, moneda: (round(monto * 20, 2), 20.0, None) if moneda == "EUR"
                        else (monto, 1.0, None) if moneda == "MXN" else (None, None, None))
    return paginas


def _buscador(monkeypatch, urls):
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda consulta, max_resultados_por_motor=8: [{"href": u, "title": ""} for u in urls])


def test_un_listado_nunca_es_candidato_se_abren_sus_productos_y_se_dice(web, monkeypatch):
    web[_URL_LISTADO] = _html("turiego_cinta_goteo_listado.html")
    from app.scraping.extractor import enlaces_de_productos
    hijos = enlaces_de_productos(web[_URL_LISTADO], _URL_LISTADO, 12)
    for h in hijos:
        web[h] = _html("turiego_cinta_azud_ficha.html")  # cualquier ficha real
    _buscador(monkeypatch, [_URL_LISTADO])
    pasos = []
    b = Bitacora(avisar=lambda p, t: pasos.append(t))

    candidatos = ba._buscar_y_procesar("cinta de goteo", set(), tipo_producto="tuberia", bitacora=b)

    assert _URL_LISTADO not in [c["url"] for c in candidatos]
    assert sorted(c["url"] for c in candidatos) == sorted(hijos)
    assert "Listado en turiego.es: 12 productos por revisar" in pasos
    assert web.abiertas[0] == _URL_LISTADO and set(web.abiertas[1:]) == set(hijos)


def test_productos_por_listado_de_la_capacidad_limita_los_que_se_abren(web, monkeypatch):
    web[_URL_LISTADO] = _html("turiego_cinta_goteo_listado.html")
    from app.scraping.extractor import enlaces_de_productos
    for h in enlaces_de_productos(web[_URL_LISTADO], _URL_LISTADO, 12):
        web[h] = _html("turiego_cinta_azud_ficha.html")
    _buscador(monkeypatch, [_URL_LISTADO])
    pasos = []
    c = ba._buscar_y_procesar("x", set(), tipo_producto="tuberia", capacidad={"productos_por_listado": 3},
                              bitacora=Bitacora(avisar=lambda p, t: pasos.append(t)))
    assert len(c) == 3
    assert "Listado en turiego.es: 3 productos por revisar" in pasos


def test_los_productos_de_un_listado_respetan_sin_tiempo(web, monkeypatch):
    web[_URL_LISTADO] = _html("turiego_cinta_goteo_listado.html")
    _buscador(monkeypatch, [_URL_LISTADO])
    b = Bitacora(avisar=lambda *_: None)
    c = ba._buscar_y_procesar("x", set(), tipo_producto="tuberia", bitacora=b,
                              sin_tiempo=lambda: len(web.abiertas) >= 1)
    assert c == [] and web.abiertas == [_URL_LISTADO]
    assert b.motivos.get("sin_tiempo") == 1


def test_un_listado_sin_nada_que_abrir_se_cuenta_como_no_es_ficha(web, monkeypatch):
    web[_URL_LISTADO] = _html("turiego_cinta_goteo_listado.html")
    from app.scraping.extractor import enlaces_de_productos
    vistos = set(enlaces_de_productos(web[_URL_LISTADO], _URL_LISTADO, 12))  # ya vistos
    _buscador(monkeypatch, [_URL_LISTADO])
    b = Bitacora()
    assert ba._buscar_y_procesar("x", vistos, tipo_producto="tuberia", bitacora=b) == []
    assert b.motivos == {"no_es_ficha": 1}


def test_candidato_real_de_agrogomasonline_trae_euros_pesos_pais_y_precio_del_rollo(web, monkeypatch):
    web[_URL_AGRO] = _html("agrogomasonline_tuberia_75.html")
    _buscador(monkeypatch, [_URL_AGRO])
    [c] = ba._buscar_y_procesar("tubo", set(), tipo_producto="tuberia")
    # 0,24 €/m × 500 m = 120 € el TRAMO; × 20 (cambio falso) = 2 400 pesos.
    # precio_original × tipo_cambio = precio_mxn, siempre.
    assert (c["precio_original"], c["moneda"], c["tipo_cambio"], c["pais_origen"]) == (120.0, "EUR", 20.0, "ES")
    assert c["precio_mxn"] == c["precio_original"] * c["tipo_cambio"] == 2400.0
    s = c["specs_detectadas"]
    assert (s["caudal_lph"], s["separacion_emisores_m"], s["diametro_nominal_mm"], s["longitud_tramo_m"]) == (
        2.2, 0.75, 16.0, 500.0)
    assert s["precio_referencia_por_metro_mxn"] == 4.8 and s["precio_calculado_de_por_metro"] is True
    assert c["ficha_pdf_url"] is None


def test_sin_tipo_de_cambio_se_guarda_la_moneda_original_y_nada_en_pesos(web, monkeypatch):
    web[_URL_AGRO] = _html("agrogomasonline_tuberia_75.html")
    _buscador(monkeypatch, [_URL_AGRO])
    monkeypatch.setattr("app.scraping.divisas.a_pesos", lambda m, mon: (None, None, None))
    [c] = ba._buscar_y_procesar("tubo", set(), tipo_producto="tuberia")
    assert c["precio_mxn"] is None and c["tipo_cambio"] is None and c["precio_original"] == 0.24 * 500
    assert c["moneda"] == "EUR"


def test_pagina_mexicana_con_signo_de_pesos_queda_en_mxn(web, monkeypatch):
    url = "https://tienda.com.mx/producto/bomba-x"
    web[url] = ('<html><body><script type="application/ld+json">{"@type":"Product","name":"Bomba X",'
                '"offers":{"price":"4999"}}</script><button class="add-to-cart">Comprar</button></body></html>')
    _buscador(monkeypatch, [url])
    [c] = ba._buscar_y_procesar("x", set(), tipo_producto="bomba")
    assert (c["precio_mxn"], c["moneda"], c["tipo_cambio"], c["pais_origen"]) == (4999.0, "MXN", 1.0, "MX")


def test_ficha_pdf_enlazada_se_abre_y_las_specs_de_la_pagina_mandan(web, monkeypatch):
    web[_URL_FICHA] = _html("turiego_cinta_azud_ficha.html")
    _buscador(monkeypatch, [_URL_FICHA])
    pdf = "https://www.turiego.es/media/fichas_tecnicas/azud/CINTA_GOTEO_AZUD_SPRINT.pdf"
    pedidos = []

    def obtener_bytes(url, bytes_max=None):
        pedidos.append((url, bytes_max))
        return b"%PDF", None

    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", obtener_bytes)
    monkeypatch.setattr("app.scraping.pdf.texto_legible_de_pdf",
                        lambda crudo: "Caudal 9.9 l/h. Diametro 99 mm. Presion de trabajo 1 bar. rollo de 2200 m")
    [c] = ba._buscar_y_procesar("x", set(), tipo_producto="tuberia", capacidad={"bytes_max_pdf": 1234})
    assert c["ficha_pdf_url"] == pdf and pedidos == [(pdf, 1234)]
    assert c["specs_detectadas"]["caudal_lph"] != 9.9       # la página lo trae y manda
    assert c["specs_detectadas"]["presion_operacion_m"]     # solo el PDF lo trae


def test_ficha_pdf_enlazada_sin_texto_no_tumba_el_candidato_y_dice_por_que(web, monkeypatch):
    web[_URL_FICHA] = _html("turiego_cinta_azud_ficha.html")
    _buscador(monkeypatch, [_URL_FICHA])
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes",
                        lambda url, bytes_max=None: (None, "el archivo pesa más de 1 MB que se aceptan descargar"))
    b = Bitacora()
    [c] = ba._buscar_y_procesar("x", set(), tipo_producto="tuberia", bitacora=b)
    assert c["ficha_pdf_url"] and b.motivos == {"muy_pesado": 1}


def test_403_y_429_se_descartan_como_bloqueada_con_su_mensaje_en_vivo(web, monkeypatch):
    web["https://t.mx/p"] = "la tienda respondió 403 (posible bloqueo anti-bot)"
    web["https://u.mx/p"] = "error de red: caída"
    _buscador(monkeypatch, ["https://t.mx/p", "https://u.mx/p"])
    pasos = []
    b = Bitacora(avisar=lambda p, t: pasos.append(t))
    assert ba._buscar_y_procesar("x", set(), bitacora=b) == []
    assert b.motivos == {"bloqueada": 1, "no_abrio": 1}
    assert "Descartada t.mx: la tienda bloqueó la consulta" in pasos
    assert "Descartada u.mx: no abrió" in pasos


def test_buscar_mas_tiendas_descarta_otro_producto_y_acepta_el_mismo(web, monkeypatch):
    mismo = "https://bien.mx/producto/pedrollo-sp3000-1hp"
    otro = "https://mal.mx/producto/pedrollo-sp4000-2hp"
    pagina = ('<html><body><script type="application/ld+json">{"@type":"Product","name":"%s",'
              '"brand":{"name":"Pedrollo"},"offers":{"price":"3000","priceCurrency":"MXN"}}</script>'
              '<button class="add-to-cart">Comprar</button></body></html>')
    web[mismo] = pagina % "Bomba Pedrollo SP3000 1 HP"
    web[otro] = pagina % "Bomba Pedrollo SP4000 2 HP"
    _buscador(monkeypatch, [mismo, otro])
    pasos = []
    b = Bitacora(avisar=lambda p, t: pasos.append(t))
    encontrados = ba.buscar_mas_tiendas("Pedrollo", "SP3000 1 HP", "bomba", bitacora=b)
    assert [c["url"] for c in encontrados] == [mismo]
    assert b.motivos["otro_producto"] == 1
    assert "Descartada mal.mx: es otro producto" in pasos


def test_la_misma_marca_con_otro_modelo_es_otro_producto():
    assert coincide_producto("Pedrollo", "SP3000", "Bomba Pedrollo SP3000 solar")
    assert not coincide_producto("Pedrollo", "SP3000", "Bomba Pedrollo SP4000 solar")
    assert not coincide_producto("Grundfos", "SP3000", "Bomba Pedrollo SP3000 solar")


def test_el_modelo_de_la_tuberia_compara_numeros_con_su_unidad():
    buscado = "TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)"
    assert similitud_de_modelo(buscado, "Tubo c/gotero autoc 2.2 L/H a 75 16 mm 500 mts") == 1.0
    assert similitud_de_modelo(buscado, "TUB. C/GOTERO AUTOC. 2,2 l/h A 100 16mm (500mts)") < 0.85


def test_un_sku_largo_que_solo_esta_en_la_pagina_tambien_coincide():
    assert coincide_producto("Evans", "SD4100ME300G3", "Bomba solar sumergible",
                             "ficha de la Evans SD4100ME300G3 oficial")


def test_marca_conocida_en_cualquier_lugar_del_titulo(monkeypatch):
    conocidas = ["Pedrollo", "Franklin Electric", "Franklin"]
    assert _marca_modelo_de("Bomba solar sumergible Pedrollo SP3000 1 HP", conocidas) == (
        "Pedrollo", "Bomba solar sumergible SP3000 1 HP")
    assert _marca_modelo_de("Bomba Franklin Electric 2 HP", conocidas)[0] == "Franklin Electric"
    # Una subcadena no es la marca: "Pedrolloso" no es Pedrollo.
    assert _marca_modelo_de("Bomba Pedrolloso 2 HP", conocidas)[0] is None
    assert _marca_modelo_de("PEDRO bomba", None) == ("PEDRO", "bomba")  # sin catálogo: lo de siempre


def test_capacidad_resultados_por_motor_y_candidatos_por_tipo(monkeypatch):
    pedidos = []
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda consulta, max_resultados_por_motor=8: pedidos.append(max_resultados_por_motor) or [])
    ba._buscar_y_procesar("x", set())
    ba._buscar_y_procesar("x", set(), capacidad={"resultados_por_motor": 3})
    assert pedidos == [8, 3]

    monkeypatch.setattr(ba, "CONSULTAS_POR_TIPO", {"bomba": ["a", "b", "c"]})
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda t: [])
    n = iter(range(100))
    monkeypatch.setattr(ba, "_buscar_y_procesar",
                        lambda c, v, **k: [{"url": f"https://t.mx/{next(n)}"}, {"url": f"https://t.mx/{next(n)}"}])
    assert len(list(ba.buscar_candidatos("bomba", con_relacionados=False))) == 6
    assert len(list(ba.buscar_candidatos("bomba", con_relacionados=False,
                                         capacidad={"candidatos_por_tipo": 3}))) == 3


def test_la_capacidad_llega_a_buscar_y_procesar(monkeypatch):
    monkeypatch.setattr(ba, "CONSULTAS_POR_TIPO", {"bomba": ["a"]})
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda t: [])
    recibido = {}
    monkeypatch.setattr(ba, "_buscar_y_procesar",
                        lambda c, v, **k: recibido.update(k) or [])
    list(ba.buscar_candidatos("bomba", con_relacionados=False, capacidad={"productos_por_listado": 5}))
    assert recibido["capacidad"] == {"productos_por_listado": 5}


def test_soft_time_limit_cruza_la_bitacora_y_las_specs():
    def avisa(*a):
        raise SoftTimeLimitExceeded()

    with pytest.raises(SoftTimeLimitExceeded):
        Bitacora(avisar=avisa).paso(10, "x")
    with pytest.raises(SoftTimeLimitExceeded):
        Bitacora(pausa=avisa).pidio_pausa()
    from app.scraping import extraccion_specs
    original = extraccion_specs._POR_TIPO["tuberia"]
    extraccion_specs._POR_TIPO["tuberia"] = avisa
    try:
        with pytest.raises(SoftTimeLimitExceeded):
            extraccion_specs.extraer_specs("texto", "tuberia")
    finally:
        extraccion_specs._POR_TIPO["tuberia"] = original


def test_los_descartes_nuevos_tienen_explicacion_y_consejo():
    b = Bitacora()
    for m in ("bloqueada", "otro_producto", "muy_pesado"):
        b.descarta(m)
    r = b.resumen()
    assert len(r["explicacion"]) == 3 and len(r["consejos"]) == 3


# ── Página sin producto y marca = tienda (casos reales) ──────────────────
_URL_NO_ENCONTRADO = "https://www.turiego.es/riego-jardineria/goteo-jardineria/tuberias-goteo/cinta-riego-por-goteo"


def test_un_no_encontrado_disfrazado_de_200_se_descarta_como_no_es_ficha(web, monkeypatch):
    web[_URL_NO_ENCONTRADO] = _html("turiego_no_encontrado.html")
    # El título del BUSCADOR no debe colarse como modelo.
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda c, max_resultados_por_motor=8: [{"href": _URL_NO_ENCONTRADO, "title": "Cinta riego por goteo"}])
    pasos = []
    b = Bitacora(avisar=lambda p, t: pasos.append(t))
    assert ba._buscar_y_procesar("cinta", set(), tipo_producto="tuberia", bitacora=b) == []
    assert b.motivos == {"no_es_ficha": 1}
    assert "Descartada turiego.es: no es la ficha de un producto" in pasos


def test_la_marca_no_es_el_nombre_de_la_tienda_y_el_modelo_sale_de_la_pagina(web, monkeypatch):
    web[_URL_AGRO] = _html("agrogomasonline_tuberia_75.html")
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda c, max_resultados_por_motor=8: [{"href": _URL_AGRO, "title": "Tubería de goteo barata"}])
    [c] = ba._buscar_y_procesar("tubo", set(), tipo_producto="tuberia")
    assert c["marca"] is None
    assert c["modelo"] == "TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)"


def test_si_la_marca_es_la_tienda_se_usa_la_marca_conocida_del_titulo(web, monkeypatch):
    web[_URL_AGRO] = _html("agrogomasonline_tuberia_75.html").replace(
        '"name": "TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)",\n    "description"',
        '"name": "Tubo Netafim 2,2 l/h A 75 16mm (500mts)",\n    "description"')
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda tipo: ["Netafim", "Rivulis"])
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda c, max_resultados_por_motor=8: [{"href": _URL_AGRO, "title": ""}])
    [c] = ba._buscar_y_procesar("tubo", set(), tipo_producto="tuberia")
    assert c["marca"] == "Netafim"


def test_texto_visible_quita_el_marco_del_sitio():
    html = ("<nav>Aspersores</nav><main><article><header><h1>Tubería PE 100</h1></header>"
            "<p>Tubo de polietileno</p></article></main><footer>Aspersores y goteros</footer>")
    t = ba._texto_visible(html)
    assert "Tubería PE 100" in t and "Tubo de polietileno" in t
    assert "Aspersores" not in t


def test_texto_visible_sin_main_no_queda_vacio():
    assert "Bomba" in ba._texto_visible("<header>Bomba de superficie</header>")


def test_marco_con_menu_de_bombas_no_decide_tipo_bomba():
    from app.scraping.extraccion_specs import extraer_specs
    html = ("<nav>Bombas sumergibles</nav><main><h1>Bomba de superficie 1 HP</h1></main>")
    assert extraer_specs(ba._texto_visible(html), "bomba")["tipo_bomba"] == "superficie"


# ── Retroalimentación del técnico (29-nov-2026): modelo que es solo una potencia ──

@pytest.mark.parametrize("marca,modelo,esperado", [
    ("Seraphim", "530 STC", "Seraphim 530W ficha técnica pdf"), ("Seraphim", "460W", "Seraphim 460W ficha técnica pdf"),
    ("Longi", "550 Wp", "Longi 550W ficha técnica pdf"),
    ("Seraphim", "SRP-530-BMA-HV", None), ("Seraphim", "SQF 1.2-3", None), (None, "530 STC", None),
])
def test_consulta_por_potencia_solo_cuando_el_modelo_es_una_cifra_con_unidad(marca, modelo, esperado):
    assert ba.consulta_por_potencia(marca, modelo) == esperado


def test_buscar_ficha_tecnica_prueba_marca_y_potencia_primero(monkeypatch):
    consultas = []
    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda c, max_resultados_por_motor=8: consultas.append(c) or
                        ([{"href": "https://x.example/Ficha-Tecnica-Seraphim-530w.pdf"}] if "530W" in c else []))
    assert ba.buscar_ficha_tecnica("Seraphim", "530 STC")["url"].endswith("Seraphim-530w.pdf")
    assert consultas[0] == "Seraphim 530W ficha técnica pdf" and len(consultas) == 2
