"""El login no delata por TIEMPO qué correos tienen cuenta (OWASP A07).

Sin cuenta contestaba al instante; con cuenta, tras calcular el hash de la
contraseña. Ahora el camino sin cuenta también calcula uno (de relleno), con
los mismos parámetros. Se comprueba la mecánica, no el cronómetro: medir
tiempos en CI es ruido.
"""
import app.auth.utils as utils


def test_sin_cuenta_tambien_se_calcula_un_hash(client, monkeypatch):
    llamadas = []
    original = utils.check_password_hash
    monkeypatch.setattr(utils, "check_password_hash",
                        lambda h, p: llamadas.append(h) or original(h, p))
    r = client.post("/api/auth/login", json={
        "identificador": "nadie-con-esta-cuenta@ejemplo.invalid", "password": "loquesea123"})
    assert r.status_code == 401
    assert r.get_json()["error"] == "Credenciales inválidas", "el mismo mensaje que con contraseña mala"
    assert len(llamadas) == 1, "sin cuenta se verifica contra el hash de relleno"


def test_el_relleno_tiene_los_parametros_de_los_hashes_reales():
    utils.verificar_sin_usuario("x")
    metodo = lambda h: h.split("$", 1)[0]
    assert metodo(utils._hash_relleno) == metodo(utils.hash_password("otra")), \
        "mismo algoritmo y coste: si no, tardaría distinto"
    assert utils.verificar_sin_usuario("cualquiera") is False
