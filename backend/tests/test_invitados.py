"""Dimensionar sin cuenta, y quedarse con el trabajo al registrarse.

Lo que se protege aquí no es cada endpoint por separado, sino la PROMESA
que se le hace a alguien que entra sin cuenta: puedes calcular tu parcela,
y si luego te registras no pierdes nada. Esa promesa cruza tres módulos
(auth, gis, calculos) y ninguno de ellos la sostiene solo, así que se
prueba de punta a punta.
"""
from sqlalchemy import or_, text

from app import db
from app.auth.models import Usuario, UsuarioRol
from app.parcelas.models import Parcela

# Un cuadro cualquiera cerca de Valladolid: sirve para crear la parcela,
# que es lo que se está probando. Lo que se siembre dentro da igual aquí.
GEOMETRIA = {
    "type": "Polygon",
    # Campo abierto de Valladolid (no el centro: ver gis/suelo_urbano.py).
    "coordinates": [[[-88.216, 20.668], [-88.215, 20.668],
                     [-88.215, 20.669], [-88.216, 20.669],
                     [-88.216, 20.668]]],
}


def _csrf(cliente):
    """La cabecera CSRF que el navegador manda solo y el cliente no.

    Las cookies JWT van con doble envío: el valor viaja en su propia cookie
    y hay que repetirlo en la cabecera. Sin esto todo contesta 401 y las
    pruebas parecerían decir que un invitado no puede hacer nada.
    """
    for (_dominio, _ruta, nombre), galleta in cliente._cookies.items():
        if nombre == "csrf_access_token":
            return {"X-CSRF-TOKEN": galleta.value}
    return {}


def _limpiar(ids):
    """Estas pruebas escriben de verdad: dejan usuario y parcela."""
    if not ids:
        return
    for parcela in Parcela.query.filter(Parcela.usuario_id.in_(ids)).all():
        db.session.execute(
            text("DELETE FROM parcelas.parcela_celda WHERE parcela_id = :i"),
            {"i": parcela.id})
        db.session.delete(parcela)
    db.session.execute(
        text("DELETE FROM audit.auditoria WHERE usuario_id = ANY(:i)"), {"i": ids})
    db.session.execute(
        text("DELETE FROM sesion WHERE usuario_id = ANY(:i)"), {"i": ids})
    UsuarioRol.query.filter(UsuarioRol.usuario_id.in_(ids)).delete(
        synchronize_session=False)
    for usuario in Usuario.query.filter(Usuario.id.in_(ids)).all():
        db.session.delete(usuario)
    db.session.commit()


def test_un_invitado_dimensiona_pero_no_guarda(app):
    """Puede trazar hasta `MAX_PARCELAS_INVITADO` y calcular; una más, o
    guardar, le pide cuenta."""
    from app.gis.routes import MAX_PARCELAS_INVITADO
    cliente = app.test_client()
    creados = []
    try:
        respuesta = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
        assert respuesta.status_code == 201
        usuario_id = respuesta.get_json()["user"]["id"]
        creados.append(usuario_id)
        assert respuesta.get_json()["user"]["rol"] == "invitado"

        # Cada una en su sitio (encimadas las rechazaría el traslape).
        def geometria(i):
            dx = i * 0.002
            return {"type": "Polygon", "coordinates": [[
                [x + dx, y] for x, y in GEOMETRIA["coordinates"][0]]]}

        # Hasta el tope, sí.
        parcela_id = None
        for i in range(MAX_PARCELAS_INVITADO):
            r = cliente.post("/api/gis/parcelas",
                             json={"nombre": f"Mi milpa {i}", "geometry": geometria(i)},
                             headers=_csrf(cliente))
            assert r.status_code == 201, r.get_json()
            parcela_id = parcela_id or r.get_json()["parcela"]["id"]

        # Una más, no. Sin cuenta, una sesión sería almacenamiento ilimitado
        # que además no se puede reclamar a nadie. Dice el tope (la guía lo
        # usa para explicar que borre una o cree su cuenta).
        otra = cliente.post("/api/gis/parcelas",
                            json={"nombre": "Otra", "geometry": geometria(MAX_PARCELAS_INVITADO)},
                            headers=_csrf(cliente))
        assert otra.status_code == 409
        assert otra.get_json()["necesita_cuenta"] is True
        assert otra.get_json()["limite_parcelas"] == MAX_PARCELAS_INVITADO

        # Guardar el proyecto tampoco. 409 y no 403: le falta un paso que
        # puede dar ahora mismo, no es una puerta cerrada.
        guardar = cliente.post("/api/calculos/proyectos/guardar",
                               json={"parcela_id": parcela_id, "resultado": {"x": 1}},
                               headers=_csrf(cliente))
        assert guardar.status_code == 409
        assert guardar.get_json()["necesita_cuenta"] is True
    finally:
        _limpiar(creados)


def test_al_registrarse_conserva_su_trabajo(app):
    """La fila del invitado SE CONVIERTE en la cuenta. No se copia nada.

    Es lo que hace que la promesa sea cierta: la parcela, su proyecto y su
    auditoría ya cuelgan de ese `usuario_id` y no se mueven. Si alguien
    cambiara esto por "crear cuenta nueva y copiar", lo que se quedara atrás
    —hoy, o el día que se añada una tabla— sería trabajo perdido en
    silencio, y esta prueba lo caza.
    """
    cliente = app.test_client()
    creados = []
    correo = "invitado.que.se.registra@ejemplo.invalido"
    try:
        Usuario.query.filter(or_(Usuario.email == correo,
                                 Usuario.username.like("invitadoqueseregistra%"))).delete(
            synchronize_session=False)
        db.session.commit()

        usuario_id = cliente.post("/api/auth/invitado", json={"acepta_terminos": True}).get_json()["user"]["id"]
        creados.append(usuario_id)
        cliente.post("/api/gis/parcelas",
                     json={"nombre": "Mi milpa", "geometry": GEOMETRIA},
                     headers=_csrf(cliente))

        registro = cliente.post("/api/auth/register", json={
            "email": correo,
            "nombre": "Juan",
            "password": "Contrasena123!",
            "acepta_datos": True,
        }, headers=_csrf(cliente))
        assert registro.status_code == 201, registro.get_json()

        nuevo = registro.get_json()["user"]
        assert nuevo["id"] == usuario_id, "se creó una cuenta nueva en vez de adjudicar"
        assert nuevo["rol"] == "agricultor", "se quedó con el rol de invitado"

        usuario = db.session.get(Usuario, usuario_id)
        db.session.refresh(usuario)
        assert usuario.es_invitado is False
        assert usuario.adjudicado_en is not None
        # Ya no es temporal: nada la va a barrer.
        assert usuario.invitado_expira_en is None
        assert Parcela.query.filter_by(
            usuario_id=usuario_id, deleted_at=None).count() == 1
        # Ya es cuenta: lleva su propio hash, no el de relleno que comparten
        # los invitados (ver test_invitados_comparten_el_hash_de_relleno).
        from app.auth.utils import hash_relleno, verify_password
        assert usuario.password_hash != hash_relleno()
        assert verify_password("Contrasena123!", usuario.password_hash)
    finally:
        _limpiar(creados)


def test_el_invitado_descarga_su_documento_pero_no_guarda_el_proyecto(app):
    """Su documento sí; su proyecto guardado, no.

    La primera versión de esta prueba afirmaba que la lista de documentos
    del invitado sale VACÍA, y estaba mal: si el documento no aparece en
    ninguna lista, no se puede descargar, y descargarlo es justo lo que se
    le promete. Además se perdía la barra de "generando", así que desde la
    pantalla el proceso parecía muerto.

    Pasaba en verde porque esta parcela de prueba no llega a generar
    documento (no tiene cultivos), así que la lista salía vacía por otro
    motivo. Una afirmación falsa que nadie caza porque el caso ni se
    ejecuta es peor que no tener prueba.

    Lo que de verdad separa a un invitado de una cuenta es GUARDAR el
    proyecto —eso sigue contestando 409— y que su sesión caduca. No
    esconderle lo que acaba de generar.
    """
    cliente = app.test_client()
    creados = []
    try:
        usuario_id = cliente.post("/api/auth/invitado", json={"acepta_terminos": True}).get_json()["user"]["id"]
        creados.append(usuario_id)
        parcela = cliente.post("/api/gis/parcelas",
                               json={"nombre": "Mi milpa", "geometry": GEOMETRIA},
                               headers=_csrf(cliente))
        parcela_id = parcela.get_json()["parcela"]["id"]

        # Guardar "de verdad" sigue pidiendo cuenta.
        guardar = cliente.post("/api/calculos/proyectos/guardar",
                               json={"parcela_id": parcela_id, "resultado": {"x": 1}},
                               headers=_csrf(cliente))
        assert guardar.status_code == 409

        # Pedir SU DOCUMENTO no. Aquí no se comprueba que el cálculo salga
        # bien (esta parcela de prueba no tiene cultivos, y eso lo cubren
        # las pruebas del motor): lo que se comprueba es que ya NO se le
        # cierra la puerta por ser invitado.
        documento = cliente.post("/api/calculos/proyectos/guardar",
                                 json={"parcela_id": parcela_id, "resultado": {"x": 1},
                                       "solo_documento": True},
                                 headers=_csrf(cliente))
        assert documento.status_code != 409, "se le negó su propio documento"

        # Y su lista de documentos le RESPONDE: es de donde sale la barra
        # de progreso mientras se genera y el botón para descargarlo. Que
        # esté vacía o no depende de si esta parcela llegó a generar uno;
        # lo que esta prueba fija es que la API no se lo niegue.
        listado = cliente.get("/api/reportes", headers=_csrf(cliente))
        assert listado.status_code == 200, (
            "sin poder listar sus documentos, el invitado no puede ver el "
            "progreso ni descargar lo que se le prometió")
    finally:
        _limpiar(creados)


def test_el_invitado_borra_de_verdad_sin_papelera(app):
    """Sin papelera ni pantalla para verla: borrar es borrar del todo."""
    cliente = app.test_client()
    creados = []
    try:
        r = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
        assert r.status_code == 201
        creados.append(r.get_json()["user"]["id"])
        r = cliente.post("/api/gis/parcelas",
                         json={"nombre": "Para borrar", "geometry": GEOMETRIA},
                         headers=_csrf(cliente))
        assert r.status_code == 201, r.get_json()
        parcela_id = r.get_json()["parcela"]["id"]

        r = cliente.delete(f"/api/gis/parcelas/{parcela_id}?con_proyecto=1",
                           headers=_csrf(cliente))
        assert r.status_code == 200, r.get_json()
        assert db.session.get(Parcela, parcela_id) is None
    finally:
        _limpiar(creados)


def test_pozo_existente_se_guarda_y_no_acepta_texto(app):
    """Es un dato del sitio: true/false/null, y vuelve en la parcela."""
    cliente = app.test_client()
    creados = []
    try:
        r = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
        creados.append(r.get_json()["user"]["id"])
        r = cliente.post("/api/gis/parcelas",
                         json={"nombre": "Con pozo", "geometry": GEOMETRIA, "pozo_existente": True},
                         headers=_csrf(cliente))
        assert r.status_code == 201, r.get_json()
        assert r.get_json()["parcela"]["pozo_existente"] is True
        parcela_id = r.get_json()["parcela"]["id"]

        r = cliente.patch(f"/api/gis/parcelas/{parcela_id}",
                          json={"pozo_existente": "false"}, headers=_csrf(cliente))
        assert r.status_code == 400
        r = cliente.patch(f"/api/gis/parcelas/{parcela_id}",
                          json={"pozo_existente": False}, headers=_csrf(cliente))
        assert r.status_code == 200, r.get_json()
        assert r.get_json()["parcela"]["pozo_existente"] is False
    finally:
        _limpiar(creados)


def test_el_aviso_del_sitio_viaja_con_la_validacion(app):
    cliente = app.test_client()
    creados = []
    try:
        r = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
        creados.append(r.get_json()["user"]["id"])
        r = cliente.post("/api/gis/parcelas/validar-suelo",
                         json={"geometry": GEOMETRIA}, headers=_csrf(cliente))
        assert r.status_code == 200
        assert isinstance(r.get_json()["avisos"], list)
        r = cliente.post("/api/gis/pozo/avisos-sitio",
                         json={"lng": -88.2155, "lat": 20.6685}, headers=_csrf(cliente))
        assert r.status_code == 200
        assert isinstance(r.get_json()["avisos"], list)
        r = cliente.post("/api/gis/pozo/avisos-sitio", json={"lng": "x"}, headers=_csrf(cliente))
        assert r.status_code == 400
    finally:
        _limpiar(creados)


def test_invitados_comparten_el_hash_de_relleno(app):
    """Crear un invitado no debe pagar un scrypt propio.

    Antes, cada alta de invitado calculaba su propio hash sobre una
    contraseña aleatoria que nadie iba a usar — correcto para que
    `password_hash` (NOT NULL) no quedara con un valor adivinable, pero
    carísimo en CPU si muchos entran a dimensionar a la vez (medido en
    carga real el 18-nov-2026). Ahora reusa `hash_relleno()`, el mismo que
    ya existía para `verificar_sin_usuario` — un hash por proceso, no uno
    por invitado. Esta prueba cazaría si alguien vuelve a poner un hash
    por invitado sin darse cuenta del costo.
    """
    from app.auth.utils import verify_password
    cliente = app.test_client()
    creados = []
    try:
        a = cliente.post("/api/auth/invitado", json={"acepta_terminos": True}).get_json()["user"]["id"]
        b = cliente.post("/api/auth/invitado", json={"acepta_terminos": True}).get_json()["user"]["id"]
        creados.extend([a, b])
        hash_a = db.session.get(Usuario, a).password_hash
        hash_b = db.session.get(Usuario, b).password_hash
        assert hash_a == hash_b, "cada invitado sigue calculando su propio hash"
        # Sigue sin ser adivinable: nadie conoce la clave de la que sale.
        assert verify_password("cualquier-cosa", hash_a) is False
    finally:
        _limpiar(creados)


def test_sitio_de_la_parcela_propia(app):
    """Sugerencia de tierra bajo la parcela: la clave es del catálogo y solo
    la dueña la ve."""
    cliente = app.test_client()
    creados = []
    try:
        r = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
        creados.append(r.get_json()["user"]["id"])
        r = cliente.post("/api/gis/parcelas", json={"nombre": "Suelo", "geometry": GEOMETRIA},
                         headers=_csrf(cliente))
        parcela_id = r.get_json()["parcela"]["id"]
        r = cliente.get(f"/api/gis/parcelas/{parcela_id}/sitio", headers=_csrf(cliente))
        assert r.status_code == 200, r.get_json()
        assert isinstance(r.get_json()["avisos"], list) and r.get_json()["avisos_pozo"] == []
        suelo = r.get_json()["suelo"]
        assert suelo is not None and 0 <= suelo["arcilla"] <= 100
        assert suelo["textura"] in {"arenoso", "franco_arenoso", "franco", "franco_arcilloso", "arcilloso"}
    finally:
        _limpiar(creados)


def test_sin_aceptar_los_terminos_no_se_entra_como_invitado(app):
    """Entrar sin cuenta exige aceptar términos y aviso (y deja constancia)."""
    cliente = app.test_client()
    assert cliente.post("/api/auth/invitado").status_code == 400
    assert cliente.post("/api/auth/invitado", json={"acepta_terminos": False}).status_code == 400
    r = cliente.post("/api/auth/invitado", json={"acepta_terminos": True})
    assert r.status_code == 201
    usuario = db.session.get(Usuario, r.get_json()["user"]["id"])
    try:
        assert usuario.consentimiento_en is not None
        assert usuario.consentimiento_version
    finally:
        UsuarioRol.query.filter_by(usuario_id=usuario.id).delete()
        db.session.delete(usuario)
        db.session.commit()
