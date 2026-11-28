"""Home Depot como fuente directa del bot (app/scraping/homedepot.py).

Las respuestas de mentira copian la forma real de su API (28-nov-2026): la
búsqueda con el perfil «con precio» y las existencias por tienda.
"""
from app.scraping import homedepot as hd

BUSQUEDA = {"contents": [
    {"partNumber": "201712", "name": "BOMBA DE AGUA PERIFÉRICA 0.5 HP 20 L/MIN", "manufacturer": "EVANS",
     "shortDescription": "Bomba periférica de 0.5 HP", "seo": {"href": "/p/bomba-periferica-201712"},
     "price": [{"usage": "Display", "value": "955"}, {"usage": "Offer", "value": "859.0", "field1": {"LP": "955"}}]},
    {"partNumber": "147925", "name": "BOMBA SUMERGIBLE SOLAR 1 HP", "manufacturer": "MUNICH",
     "seo": {"href": "/p/bomba-sumergible-solar-147925"},
     "price": [{"usage": "Display", "value": "0.0"}, {"usage": "Offer", "value": ""}]},
    {"partNumber": "", "name": "sin número de parte", "seo": {"href": "/p/x"}},
]}
EXISTENCIAS = {"InventoryAvailability": [
    {"physicalStoreName": "8696", "availableQuantity": "23.0", "inventoryStatus": "Available"},
    {"physicalStoreName": "8743", "availableQuantity": "21.0", "inventoryStatus": "Available"},
    {"physicalStoreName": "8795", "availableQuantity": "0.0", "inventoryStatus": "Available"},
    {"physicalStoreName": "8675", "availableQuantity": "5.0", "inventoryStatus": "Unavailable"},
]}


def _api(pedidas):
    def responder(url):
        pedidas.append(url)
        if "inventoryavailability" in url:
            return EXISTENCIAS if "201712" in url else {"InventoryAvailability": []}
        return BUSQUEDA
    return responder


def test_la_busqueda_pide_el_precio_de_merida_y_lo_lee(monkeypatch):
    pedidas = []
    monkeypatch.setattr(hd, "_json", _api(pedidas))
    productos = hd.buscar("bomba periferica")
    assert "profileName=HCL_V2_findProductsBySearchTermWithPrice" in pedidas[0]
    assert "physicalStoreId=8696" in pedidas[0] and "marketId=230" in pedidas[0]
    assert [p["sku"] for p in productos] == ["201712", "147925"], "sin número de parte no entra"
    assert productos[0]["precio_mxn"] == 859.0, "el de oferta, no el de lista"
    assert productos[0]["url"] == "https://www.homedepot.com.mx/p/bomba-periferica-201712"
    assert productos[0]["marca"] == "Evans"
    assert productos[1]["precio_mxn"] is None, "precio 0 o vacío = sin precio, no $0"


def test_existencias_solo_las_tiendas_con_piezas(monkeypatch):
    monkeypatch.setattr(hd, "_json", _api([]))
    assert hd.existencias("201712") == {"Canek": 23, "Mérida": 21}
    assert hd.señas_de({"Canek": 23, "Mérida": 21}) == "Home Depot: 23 en Canek, 21 en Mérida"
    assert hd.señas_de({}) == "Home Depot: sin existencias en las tiendas de la península"


def test_candidatos_con_peninsula_y_sin_repetir(monkeypatch):
    monkeypatch.setattr(hd, "_json", _api([]))
    monkeypatch.setattr(hd, "CONSULTAS", {"bomba": ("bomba solar", "bomba sumergible")})
    vistos = set()
    cs = hd.candidatos("bomba", vistos=vistos)
    assert len(cs) == 1, "la sumergible no tiene precio en Mérida y la segunda consulta no repite"
    periferica = cs[0]
    assert periferica["en_peninsula"] is True and periferica["señas_ubicacion"].startswith("Home Depot: 23 en Canek")
    assert periferica["precio_mxn"] == 859.0 and periferica["moneda"] == "MXN"
    assert periferica["tienda"] == "homedepot.com.mx" and periferica["pais_origen"] == "MX"
    assert periferica["url"] in vistos


def test_buscar_candidatos_trae_home_depot_solo_en_la_primera_consulta(app, monkeypatch):
    from app.scraping import busqueda_abierta as ba
    monkeypatch.setattr(hd, "_json", _api([]))
    monkeypatch.setattr(hd, "CONSULTAS", {"bomba": ("bomba solar",)})
    monkeypatch.setattr(ba, "CONSULTAS_POR_TIPO", {"bomba": ["una", "dos"]})
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda t: [])
    monkeypatch.setattr(ba, "_buscar_y_procesar", lambda *a, **k: [])
    with app.app_context():
        primera = list(ba.buscar_candidatos("bomba", solo_indice=0, con_relacionados=False))
        segunda = list(ba.buscar_candidatos("bomba", solo_indice=1, con_relacionados=False))
    assert [c["tienda"] for c in primera] == ["homedepot.com.mx"]
    assert segunda == []


def test_si_home_depot_falla_la_busqueda_sigue(app, monkeypatch):
    from app.scraping import busqueda_abierta as ba

    def revienta(*a, **k):
        raise RuntimeError("se cayó su API")
    monkeypatch.setattr(hd, "candidatos", revienta)
    monkeypatch.setattr(ba, "CONSULTAS_POR_TIPO", {"bomba": ["una"]})
    monkeypatch.setattr(ba, "_marcas_conocidas", lambda t: [])
    monkeypatch.setattr(ba, "_buscar_y_procesar", lambda *a, **k: [{"url": "https://web.mx/b", "tienda": "web.mx"}])
    with app.app_context():
        assert [c["tienda"] for c in ba.buscar_candidatos("bomba", con_relacionados=False)] == ["web.mx"]
