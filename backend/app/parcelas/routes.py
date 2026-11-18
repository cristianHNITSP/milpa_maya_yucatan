import re
import unicodedata
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from marshmallow import ValidationError

from app import db
from app.parcelas.models import (
    Cultivo, MetodoRiego, Parcela, ParcelaCelda, ParcelaCultivo,
)
from app.parcelas.schemas import (
    CultivoCreateSchema, CultivoUpdateSchema,
    MetodoRiegoCreateSchema, MetodoRiegoUpdateSchema,
)
from app.common.audit import log_accion
from app.common.paginacion import paginar
from app.common.decorators import investigador_required
from app.common.error_handlers import safe_500
from app.common.masivo import ids_del_cuerpo

_cultivo_create = CultivoCreateSchema()
_cultivo_update = CultivoUpdateSchema()
_metodo_create = MetodoRiegoCreateSchema()
_metodo_update = MetodoRiegoUpdateSchema()

parcelas_bp = Blueprint("parcelas", __name__)


def _clave_de(nombre: str) -> str:
    """La `clave` interna de un cultivo (o método de riego) sale SIEMPRE del
    nombre, nunca de lo que mande el cliente — reportado tal cual: "la clave
    interna se genera sola [...] y si se intenta bypasear aun así se valida
    y entra bien en el backend como dicta el nombre". El frontend la
    deshabilita y la enseña como vista previa (ver CatalogoItemPanel.jsx),
    pero la verdad vive aquí: nada de lo que llegue en `data['clave']` se
    usa jamás para crear o editar un cultivo.

    `engine.py::cargar()` y el resto del motor buscan por esta clave, así
    que tiene que quedar sin espacios ni acentos — minúsculas, guion bajo,
    solo [a-z0-9_].
    """
    sin_acentos = unicodedata.normalize("NFKD", nombre or "").encode("ascii", "ignore").decode("ascii")
    return re.sub(r"_+", "_", re.sub(r"[^a-z0-9]+", "_", sin_acentos.lower())).strip("_")


# ---------------------------------------------------------------------------
# Papelera de los catálogos agronómicos
# ---------------------------------------------------------------------------
#
# Tres estados, no dos, porque son tres cosas distintas:
#
#   activo=False   se retira del selector — nadie más lo elige al trazar una
#                  parcela — pero sigue a la vista de quien administra y las
#                  parcelas que ya lo usan lo siguen teniendo.
#   deleted_at     papelera: desaparece también de la administración. Se
#                  recupera entero, con su Kc o su aprovechamiento intactos.
#   /permanente    ya no existe. Solo desde la papelera, y solo si nada lo
#                  referencia.
#
# El orden importa: un método que todavía usan parcelas ajenas no se puede
# borrar de verdad, y decirlo con un número ("3 parcelas lo usan") es más
# útil que un 500 con violación de llave foránea.


def _sin_papelera(consulta, modelo):
    """Aplica el filtro de papelera según `?eliminados=1`."""
    if request.args.get("eliminados") == "1":
        return consulta.filter(modelo.deleted_at.isnot(None))
    return consulta.filter(modelo.deleted_at.is_(None))


def _referencias_de(modelo, registro_id: int) -> int:
    """Cuántas filas apuntan a este registro.

    Las FK son NO ACTION (ver migración a4d9f1c37b52): borrar una fila
    referenciada revienta en la base. Se cuenta antes para responder 409 con
    la razón en vez de un 500 sin explicación.
    """
    if modelo is Cultivo:
        return (Parcela.query.filter_by(cultivo_id=registro_id).count()
                + ParcelaCelda.query.filter_by(cultivo_id=registro_id).count())
    # Un método de riego lo usa el CULTIVO de la parcela, no la parcela: una
    # parcela es geometría y no siembra nada. Antes se contaba
    # `Parcela.metodo_riego_id`, que ya no existe — y mientras existió, esta
    # cuenta daba 0 para un método usado por todos los mecates de una
    # parcela que no tuviera puesto el atajo de "regar todo igual", así que
    # dejaba borrar un método que sí estaba en uso.
    return ParcelaCultivo.query.filter_by(metodo_riego_id=registro_id).count()


def _a_papelera(modelo, registro_id, clave_json, accion, tabla):
    registro = db.session.get(modelo, registro_id)
    if registro is None or registro.deleted_at is not None:
        return jsonify({"error": "No encontrado"}), 404

    antes = registro.to_dict()
    registro.deleted_at = datetime.now(timezone.utc)
    # Se desactiva junto con el borrado: mientras está en la papelera no
    # tiene por qué seguir siendo elegible si alguien la restaura sin
    # mirar. Restaurar lo devuelve a la lista, desactivado, y reactivarlo
    # es un paso aparte y consciente.
    registro.activo = False
    log_accion(accion=accion, tabla_afectada=tabla, registro_id=registro.id,
               usuario_id=int(get_jwt_identity()),
               datos_antes=antes, datos_despues=registro.to_dict())
    db.session.commit()
    return jsonify({clave_json: registro.to_dict()}), 200


def _restaurar(modelo, registro_id, clave_json, accion, tabla):
    registro = db.session.get(modelo, registro_id)
    if registro is None:
        return jsonify({"error": "No encontrado"}), 404
    if registro.deleted_at is None:
        return jsonify({"error": "No está en la papelera"}), 400

    antes = registro.to_dict()
    registro.deleted_at = None
    log_accion(accion=accion, tabla_afectada=tabla, registro_id=registro.id,
               usuario_id=int(get_jwt_identity()),
               datos_antes=antes, datos_despues=registro.to_dict())
    db.session.commit()
    return jsonify({clave_json: registro.to_dict()}), 200


def _permanente(modelo, registro_id, accion, tabla, sustantivo):
    registro = db.session.get(modelo, registro_id)
    if registro is None:
        return jsonify({"error": "No encontrado"}), 404
    if registro.deleted_at is None:
        # Nadie salta el paso intermedio por accidente: primero papelera.
        return jsonify({
            "error": f"Primero manda el {sustantivo} a la papelera.",
        }), 400

    usos = _referencias_de(modelo, registro_id)
    if usos:
        return jsonify({
            "error": (
                f"No se puede borrar: {usos} "
                f"{'parcela lo usa' if usos == 1 else 'parcelas lo usan'}. "
                f"Déjalo en la papelera o desactívalo."
            ),
            "referencias": usos,
        }), 409

    antes = registro.to_dict()
    log_accion(accion=accion, tabla_afectada=tabla, registro_id=registro.id,
               usuario_id=int(get_jwt_identity()), datos_antes=antes)
    db.session.delete(registro)
    db.session.commit()
    return jsonify({"eliminado": True, "id": registro_id}), 200


def _ejecutar_papelera_masivo(ids: list[int], fn) -> dict:
    """Corre `fn(id)` —una de `_a_papelera`/`_permanente`, ya aplicadas a
    un modelo con `functools.partial` o un lambda— una vez por id.

    Las dos ya hacen su propio `commit()` por fila, así que aquí solo se
    junta el resultado: un id con 404/409 no aborta a los demás, se cuenta
    aparte. `db.session.rollback()` en el `except` es por higiene ante una
    excepción de verdad (no un 4xx esperado, que no deja nada a medio
    escribir) — sin él, la sesión quedaría sucia para el siguiente id del
    lote."""
    ok: list[int] = []
    fallidos: list[dict] = []
    for item_id in ids:
        try:
            respuesta, status = fn(item_id)
        except Exception:
            db.session.rollback()
            fallidos.append({"id": item_id, "error": "No se pudo procesar."})
            continue
        if status < 400:
            ok.append(item_id)
        else:
            fallidos.append({"id": item_id, "error": (respuesta.get_json() or {}).get("error", "No se pudo.")})
    return {"ok": ok, "fallidos": fallidos}


# ---------------------------------------------------------------------------
# Catálogos — sin auth: hasta un invitado trazando una parcela los necesita
# (el pintor de mecates y el selector de método de riego se pintan antes de
# que exista sesión, ver frontend/src/components/PintorMecates.jsx).
# ---------------------------------------------------------------------------

@parcelas_bp.get("/cultivos")
def listar_cultivos():
    """
    Catálogo de cultivos (Kc + color de chip).
    ---
    get:
      summary: Lista cultivos activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        # Sin `activo=True` fijo: la pantalla de administración necesita ver
        # también los retirados para poder reactivarlos. El pintor de mecates
        # no manda el parámetro y sigue recibiendo solo los activos.
        consulta = _sin_papelera(Cultivo.query, Cultivo)
        if request.args.get("todos") != "1":
            consulta = consulta.filter_by(activo=True)
        cultivos, meta = paginar(consulta.order_by(Cultivo.nombre))
        return jsonify({"cultivos": [c.to_dict() for c in cultivos], "meta": meta}), 200
    except Exception:
        return safe_500("listar_cultivos")


@parcelas_bp.get("/temporadas-siembra")
def listar_temporadas_siembra():
    """
    Cuándo se siembra, como ventanas de fechas. Sin elegir ninguna el
    cálculo usa el peor caso (todo el año). Ver `TemporadaSiembra`.
    ---
    get:
      summary: Lista temporadas de siembra
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    from app.parcelas.models import TemporadaSiembra
    filas = (TemporadaSiembra.query.filter_by(activo=True)
             .order_by(TemporadaSiembra.orden).all())
    return jsonify({"temporadas": [t.to_dict() for t in filas]}), 200


@parcelas_bp.get("/texturas-suelo")
def listar_texturas_suelo():
    """
    Tipos de suelo, con el ancho de banda húmeda que corresponde a cada uno.

    Existe para poder PROPONER en vez de pedir una medida imposible: el
    ancho de la banda húmeda es del sistema de goteo que se va a instalar,
    así que quien todavía no tiene riego no puede medirlo. Lo que sí sabe
    es si su tierra encharca o se le va el agua — de ahí sale la
    estimación. Ver `TexturaSuelo` en parcelas/models.py.
    ---
    get:
      summary: Lista tipos de suelo
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    from app.parcelas.models import TexturaSuelo
    filas = (TexturaSuelo.query.filter_by(activo=True)
             .order_by(TexturaSuelo.orden).all())
    return jsonify({"texturas": [t.to_dict() for t in filas]}), 200


@parcelas_bp.get("/separaciones-preset")
def listar_separaciones_preset():
    """
    Separaciones de cinta de respaldo, para cuando ni el cultivo sugiere
    una ni hay medida a mano. Ver `SeparacionCintaPreset` en
    parcelas/models.py.
    ---
    get:
      summary: Lista presets de separación de cintas
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    from app.parcelas.models import SeparacionCintaPreset

    consulta = SeparacionCintaPreset.query.filter_by(activo=True)

    # `?eje=entre_cintas|entre_goteros`. SIN filtro devuelve todo, para no
    # romper a quien ya llamaba antes de que el eje existiera; quien pinta
    # una pregunta concreta pide el suyo, o enseñaría las dos listas
    # revueltas y con órdenes de magnitud distintos.
    eje = request.args.get("eje")
    if eje:
        if eje not in ("entre_cintas", "entre_goteros"):
            return jsonify({
                "error": "eje debe ser 'entre_cintas' o 'entre_goteros'"}), 400
        consulta = consulta.filter_by(eje=eje)

    filas = consulta.order_by(SeparacionCintaPreset.orden).all()
    return jsonify({"separaciones": [s.to_dict() for s in filas]}), 200


@parcelas_bp.get("/accesorios-preset")
def listar_accesorios_preset():
    """
    Accesorios de la conducción de respaldo, para cuando la parcela no
    los lista a mano. Ver `AccesoriosPreset` en parcelas/models.py.
    ---
    get:
      summary: Lista presets de accesorios de la conducción
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    from app.parcelas.models import AccesoriosPreset
    filas = (AccesoriosPreset.query.filter_by(activo=True)
             .order_by(AccesoriosPreset.orden).all())
    return jsonify({"accesorios": [a.to_dict() for a in filas]}), 200


@parcelas_bp.get("/metodos-riego")
def listar_metodos_riego():
    """
    Catálogo de métodos de riego (técnica + aprovechamiento).
    ---
    get:
      summary: Lista métodos de riego activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        consulta = _sin_papelera(MetodoRiego.query, MetodoRiego)
        if request.args.get("todos") != "1":
            consulta = consulta.filter_by(activo=True)
        metodos, meta = paginar(consulta.order_by(MetodoRiego.nombre))
        # Los que el cálculo sabe usar (tienen emisor en el catálogo) y hoy
        # NO se ofrecen: el asistente lo dice en vez de esconderlos sin
        # explicación. Reportado: «Aspersión» apagado por accidente y el
        # paso de riego solo enseñaba goteo. Manual y microaspersión están
        # fuera a propósito y no cuentan.
        from app.calculos.brain import _MATERIAL_EMISOR
        no_disponibles = [
            {"clave": m.clave, "nombre": m.nombre,
             "motivo": "en la papelera" if m.deleted_at is not None else "desactivado"}
            for m in MetodoRiego.query.filter(MetodoRiego.clave.in_(list(_MATERIAL_EMISOR)))
            if m.deleted_at is not None or not m.activo]
        return jsonify({"metodos_riego": [m.to_dict() for m in metodos], "meta": meta,
                        "no_disponibles": no_disponibles}), 200
    except Exception:
        return safe_500("listar_metodos_riego")


# ---------------------------------------------------------------------------
# Edición de los catálogos agronómicos
# ---------------------------------------------------------------------------
#
# El Kc del cultivo y el aprovechamiento/presión del método de riego son los
# datos que MÁS mueven el resultado del dimensionamiento, y hasta ahora solo
# se podían tocar por SQL o desde el panel de Flask, que es de admin. Quien
# los mantiene es el técnico, desde la app — igual que el resto del catálogo.
#
# `investigador_required` (admin y técnico), como el catálogo de equipos.
# NO hay borrado: se desactiva con `activo`. Un cultivo borrado dejaría
# parcelas apuntando a un id que ya no existe, y esas parcelas son de gente
# que las trazó.

@parcelas_bp.patch("/cultivos/<int:cultivo_id>")
@jwt_required()
@investigador_required
def editar_cultivo(cultivo_id: int):
    cultivo = db.session.get(Cultivo, cultivo_id)
    if cultivo is None:
        return jsonify({"error": "Cultivo no encontrado"}), 404
    if cultivo.deleted_at is not None:
        # Editar algo que está en la papelera es editar algo que ya no
        # existe para nadie más. Primero se restaura.
        return jsonify({"error": "Está en la papelera. Restáuralo primero."}), 409

    data = request.get_json(silent=True) or {}
    try:
        data = _cultivo_update.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    # La identidad no se toca al editar — mismo motivo que `clave`/`escenario`
    # en ParametroIngenieria: el motor busca cultivos por esta clave, y
    # renombrarla desde aquí lo dejaría cayendo a un cultivo distinto (o a
    # ninguno) en silencio. Se descarta lo que mande el cliente, se ignore
    # o no en el formulario.
    data.pop("clave", None)

    antes = cultivo.to_dict()
    for campo, valor in data.items():
        setattr(cultivo, campo, valor)
    log_accion(
        accion="CULTIVO_EDITAR", tabla_afectada="parcelas.cultivo",
        registro_id=cultivo.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=cultivo.to_dict(),
    )
    db.session.commit()
    # Cambió la curva (Kc, días, ciclo o raíz): las propuestas que lo siembran
    # pueden estar desactualizadas. Ver calculos/cambios_reglas.py.
    from app.calculos import cambios_reglas
    if cambios_reglas._cambio(antes, cultivo.to_dict(), cambios_reglas.CAMPOS_CULTIVO):
        from app.common.eventos import publicar
        cambios_reglas.olvidar()
        publicar("REGLAS_CAMBIARON", {"cultivo_id": cultivo.id})
    return jsonify({"cultivo": cultivo.to_dict()}), 200


@parcelas_bp.post("/cultivos")
@jwt_required()
@investigador_required
def crear_cultivo():
    data = request.get_json(silent=True) or {}
    try:
        data = _cultivo_create.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
    # Lo que mande el cliente en `clave` no se usa NUNCA — se deriva del
    # nombre aquí mismo, así que da igual si el formulario la deshabilitó
    # o si alguien la fuerza a mano.
    data["clave"] = _clave_de(data["nombre"])
    existente = Cultivo.query.filter_by(clave=data["clave"]).first()
    if existente is not None:
        return jsonify({"error": (
            "Ya existe un cultivo con esa clave, en la papelera. Restáuralo."
            if existente.deleted_at is not None
            else "Ya existe un cultivo con esa clave"
        )}), 409

    cultivo = Cultivo(**data)
    db.session.add(cultivo)
    db.session.flush()
    log_accion(accion="CULTIVO_CREAR", tabla_afectada="parcelas.cultivo",
               registro_id=cultivo.id, usuario_id=int(get_jwt_identity()),
               datos_despues=cultivo.to_dict())
    db.session.commit()
    return jsonify({"cultivo": cultivo.to_dict()}), 201


@parcelas_bp.patch("/metodos-riego/<int:metodo_id>")
@jwt_required()
@investigador_required
def editar_metodo_riego(metodo_id: int):
    metodo = db.session.get(MetodoRiego, metodo_id)
    if metodo is None:
        return jsonify({"error": "Método de riego no encontrado"}), 404
    if metodo.deleted_at is not None:
        # Editar algo que está en la papelera es editar algo que ya no
        # existe para nadie más. Primero se restaura.
        return jsonify({"error": "Está en la papelera. Restáuralo primero."}), 409

    data = request.get_json(silent=True) or {}
    try:
        data = _metodo_update.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    antes = metodo.to_dict()
    for campo, valor in data.items():
        setattr(metodo, campo, valor)
    log_accion(
        accion="METODO_RIEGO_EDITAR", tabla_afectada="parcelas.metodo_riego",
        registro_id=metodo.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=metodo.to_dict(),
    )
    db.session.commit()
    return jsonify({"metodo_riego": metodo.to_dict()}), 200


@parcelas_bp.post("/metodos-riego")
@jwt_required()
@investigador_required
def crear_metodo_riego():
    data = request.get_json(silent=True) or {}
    try:
        data = _metodo_create.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
    existente = MetodoRiego.query.filter_by(clave=data["clave"]).first()
    if existente is not None:
        return jsonify({"error": (
            "Ya existe un método con esa clave, en la papelera. Restáuralo."
            if existente.deleted_at is not None
            else "Ya existe un método con esa clave"
        )}), 409

    metodo = MetodoRiego(**data)
    db.session.add(metodo)
    db.session.flush()
    log_accion(accion="METODO_RIEGO_CREAR", tabla_afectada="parcelas.metodo_riego",
               registro_id=metodo.id, usuario_id=int(get_jwt_identity()),
               datos_despues=metodo.to_dict())
    db.session.commit()
    return jsonify({"metodo_riego": metodo.to_dict()}), 201


# ── Cultivos ───────────────────────────────────────────────────────────────

@parcelas_bp.delete("/cultivos/<int:cultivo_id>")
@jwt_required()
@investigador_required
def eliminar_cultivo(cultivo_id: int):
    """Manda el cultivo a la papelera (recuperable)."""
    return _a_papelera(Cultivo, cultivo_id, "cultivo",
                       "CULTIVO_ELIMINAR", "parcelas.cultivo")


@parcelas_bp.post("/cultivos/<int:cultivo_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_cultivo(cultivo_id: int):
    """Lo saca de la papelera, desactivado."""
    return _restaurar(Cultivo, cultivo_id, "cultivo",
                      "CULTIVO_RESTAURAR", "parcelas.cultivo")


@parcelas_bp.post("/cultivos/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_cultivos_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _restaurar(
        Cultivo, i, "cultivo", "CULTIVO_RESTAURAR", "parcelas.cultivo"))
    return jsonify(resultado), 200


@parcelas_bp.delete("/cultivos/<int:cultivo_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_cultivo_permanente(cultivo_id: int):
    """Borrado definitivo. Solo desde la papelera y si nada lo usa."""
    return _permanente(Cultivo, cultivo_id,
                       "CULTIVO_ELIMINAR_PERMANENTE", "parcelas.cultivo", "cultivo")


@parcelas_bp.post("/cultivos/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_cultivos_varios():
    """A la papelera, varios de una vez — mismo `_a_papelera` de siempre."""
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _a_papelera(
        Cultivo, i, "cultivo", "CULTIVO_ELIMINAR", "parcelas.cultivo"))
    return jsonify(resultado), 200


@parcelas_bp.post("/cultivos/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_cultivos_permanente_varios():
    """Borrado definitivo de varios. Solo los que ya estén en la papelera
    y nada los use — los demás se cuentan como fallidos, no tumban al resto."""
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _permanente(
        Cultivo, i, "CULTIVO_ELIMINAR_PERMANENTE", "parcelas.cultivo", "cultivo"))
    return jsonify(resultado), 200


# ── Métodos de riego ───────────────────────────────────────────────────────

@parcelas_bp.delete("/metodos-riego/<int:metodo_id>")
@jwt_required()
@investigador_required
def eliminar_metodo_riego(metodo_id: int):
    """Manda el método a la papelera (recuperable)."""
    return _a_papelera(MetodoRiego, metodo_id, "metodo_riego",
                       "METODO_RIEGO_ELIMINAR", "parcelas.metodo_riego")


@parcelas_bp.post("/metodos-riego/<int:metodo_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_metodo_riego(metodo_id: int):
    """Lo saca de la papelera, desactivado."""
    return _restaurar(MetodoRiego, metodo_id, "metodo_riego",
                      "METODO_RIEGO_RESTAURAR", "parcelas.metodo_riego")


@parcelas_bp.post("/metodos-riego/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_metodos_riego_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _restaurar(
        MetodoRiego, i, "metodo_riego", "METODO_RIEGO_RESTAURAR", "parcelas.metodo_riego"))
    return jsonify(resultado), 200


@parcelas_bp.delete("/metodos-riego/<int:metodo_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_metodo_riego_permanente(metodo_id: int):
    """Borrado definitivo. Solo desde la papelera y si nada lo usa."""
    return _permanente(MetodoRiego, metodo_id, "METODO_RIEGO_ELIMINAR_PERMANENTE",
                       "parcelas.metodo_riego", "método")


@parcelas_bp.post("/metodos-riego/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_metodos_riego_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _a_papelera(
        MetodoRiego, i, "metodo_riego", "METODO_RIEGO_ELIMINAR", "parcelas.metodo_riego"))
    return jsonify(resultado), 200


@parcelas_bp.post("/metodos-riego/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_metodos_riego_permanente_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = _ejecutar_papelera_masivo(ids, lambda i: _permanente(
        MetodoRiego, i, "METODO_RIEGO_ELIMINAR_PERMANENTE", "parcelas.metodo_riego", "método"))
    return jsonify(resultado), 200
