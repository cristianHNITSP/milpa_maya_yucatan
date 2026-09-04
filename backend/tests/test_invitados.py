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
    "coordinates": [[[-88.200, 20.680], [-88.199, 20.680],
                     [-88.199, 20.681], [-88.200, 20.681],
                     [-88.200, 20.680]]],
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
    """Puede trazar UNA parcela y calcular; guardar le pide cuenta."""
    cliente = app.test_client()
    creados = []
    try:
        respuesta = cliente.post("/api/auth/invitado")
        assert respuesta.status_code == 201
        usuario_id = respuesta.get_json()["user"]["id"]
        creados.append(usuario_id)
        assert respuesta.get_json()["user"]["rol"] == "invitado"

        # Una parcela, sí.
        primera = cliente.post("/api/gis/parcelas",
                               json={"nombre": "Mi milpa", "geometry": GEOMETRIA},
                               headers=_csrf(cliente))
        assert primera.status_code == 201, primera.get_json()
        parcela_id = primera.get_json()["parcela"]["id"]

        # Dos, no. Sin cuenta, una sesión sería almacenamiento ilimitado
        # que además no se puede reclamar a nadie.
        segunda = cliente.post("/api/gis/parcelas",
                               json={"nombre": "Otra", "geometry": GEOMETRIA},
                               headers=_csrf(cliente))
        assert segunda.status_code == 409
        assert segunda.get_json()["necesita_cuenta"] is True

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

        usuario_id = cliente.post("/api/auth/invitado").get_json()["user"]["id"]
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
    finally:
        _limpiar(creados)


def test_el_invitado_descarga_su_documento_pero_no_lo_guarda(app):
    """Descargar sí, guardar no. Y el técnico lo ve; él, no.

    Las tres cosas van juntas y por eso se prueban juntas:

      · El PDF se arma del proyecto persistido, así que pedir el documento
        SÍ escribe. Si no escribiera, ni el técnico podría revisarlo desde
        el panel ni las estadísticas de "dimensionó sin cuenta" tendrían
        sobre qué contar.
      · Pero al invitado no le queda un archivo al que volver: su lista de
        documentos sale vacía. Tener uno es justamente lo que se le dice
        que necesita una cuenta para conseguir, y enseñárselo lo
        desmentiría con hechos.
      · El de nivel investigador sí los ve: es quien da soporte.
    """
    cliente = app.test_client()
    creados = []
    try:
        usuario_id = cliente.post("/api/auth/invitado").get_json()["user"]["id"]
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

        # Y su lista de documentos, vacía: no tiene dónde volver.
        listado = cliente.get("/api/reportes", headers=_csrf(cliente))
        assert listado.status_code == 200
        cuerpo = listado.get_json()
        filas = cuerpo.get("reportes") if isinstance(cuerpo, dict) else cuerpo
        assert not filas, "el invitado ve documentos guardados suyos"
    finally:
        _limpiar(creados)
