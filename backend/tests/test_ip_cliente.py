"""La IP del cliente detrás de nginx (ProxyFix, app/__init__.py).

Sin esto `request.remote_addr` era la IP interna de nginx para todos: la
auditoría guardaba 172.18.x.x y el limitador de login contaba a todo el
mundo como una sola IP.
"""
from flask import request


def test_ip_del_cliente_y_no_la_de_nginx_ni_una_inventada():
    # Un `app` propio: el del fixture es de sesión y, tras su primera
    # petición, Flask ya no deja añadirle rutas.
    from app import create_app
    app = create_app("default")
    app.add_url_rule("/__ip", "__ip", lambda: request.remote_addr)
    c = app.test_client()
    nginx = {"REMOTE_ADDR": "172.18.0.7"}
    assert c.get("/__ip", headers={"X-Forwarded-For": "201.150.10.20"},
                 environ_base=nginx).get_data(as_text=True) == "201.150.10.20"
    # Lo que el cliente ponga a la IZQUIERDA no cuenta: nginx añade la real al final.
    assert c.get("/__ip", headers={"X-Forwarded-For": "6.6.6.6, 201.150.10.20"},
                 environ_base=nginx).get_data(as_text=True) == "201.150.10.20"
