"""Los fallos del cliente llegan al log del servidor (app/diagnostico)."""


def test_un_fallo_del_cliente_queda_en_el_log(client, caplog):
    r = client.post("/api/diagnostico/fallos", json={
        "donde": "página: Mapa", "mensaje": "x is undefined\n[falso renglón]",
        "pila": "a" * 9000, "ruta": "/map", "extra": "no se registra"})
    assert r.status_code == 204
    linea = next(m for m in caplog.messages if m.startswith("[fallo-cliente]"))
    assert "página: Mapa" in linea and "/map" in linea
    assert "\n" not in linea, "sin saltos de línea que falseen renglones del log"
    assert "no se registra" not in linea
    assert "a" * 4001 not in linea, "la pila va topada"


def test_sin_mensaje_o_sin_json_no_se_registra(client):
    assert client.post("/api/diagnostico/fallos", json={"donde": "x"}).status_code == 400
    assert client.post("/api/diagnostico/fallos", data="no es json").status_code == 400
