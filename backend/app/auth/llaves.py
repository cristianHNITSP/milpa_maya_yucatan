"""Llaves de API: acceso a los rasters GIS desde fuera de la app.

La app sigue entrando con su sesión (también el invitado). Quien quiera los rasters desde un script crea una llave
en Mi perfil, Seguridad, Acceso a datos. Del secreto solo se guarda el SHA-256 (se muestra una vez, al crearla):
si se filtra la base, las llaves no sirven. Formato: `simdes_<prefijo>_<secreto>`.
"""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import g, jsonify, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from app import db

MAX_LLAVES_ACTIVAS = 5
LIMITE_POR_LLAVE = "1000 per hour"
LIMITE_POR_SESION = "3000 per hour"
LIMITE_ANONIMO = "60 per hour"
_ACTUALIZAR_USO_CADA = timedelta(minutes=1)


class LlaveApi(db.Model):
    __tablename__ = "llave_api"

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    usuario_id = db.Column(db.BigInteger, db.ForeignKey("usuario.id", ondelete="CASCADE"), nullable=False)
    nombre = db.Column(db.String(60), nullable=False)
    prefijo = db.Column(db.String(8), nullable=False)
    llave_hash = db.Column(db.String(64), nullable=False, unique=True)
    creada_en = db.Column(db.DateTime(timezone=True), nullable=False, server_default=db.func.now())
    ultimo_uso_en = db.Column(db.DateTime(timezone=True), nullable=True)
    usos = db.Column(db.BigInteger, nullable=False, default=0, server_default="0")
    revocada_en = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self):
        """Sin el secreto: ni siquiera está en la base."""
        return {"id": self.id, "nombre": self.nombre, "prefijo": self.prefijo,
                "creada_en": self.creada_en.isoformat() if self.creada_en else None,
                "ultimo_uso_en": self.ultimo_uso_en.isoformat() if self.ultimo_uso_en else None,
                "usos": self.usos}


def _hash(llave: str) -> str:
    return hashlib.sha256(llave.encode()).hexdigest()


def generar_llave() -> tuple[str, str, str]:
    """(llave completa, prefijo, hash). El prefijo solo sirve para reconocerla en la lista."""
    prefijo = secrets.token_hex(4)
    llave = f"simdes_{prefijo}_{secrets.token_urlsafe(32)}"
    return llave, prefijo, _hash(llave)


def _llave_de_la_peticion() -> str | None:
    llave = request.headers.get("X-API-Key")
    if not llave:
        auth = request.headers.get("Authorization", "")
        if auth[:7].lower() == "bearer ":
            llave = auth[7:].strip()
    return llave if llave and llave.startswith("simdes_") else None


def _llave_activa(llave: str):
    """La fila si la llave vale (no revocada y con usuario activo), si no None."""
    # Una petición la consulta 3 veces (límite, tipo de límite, acceso): la base se pregunta solo la primera.
    cache = request.environ.setdefault("simdes.llaves_activas", {})  # por petición (g puede vivir más en pruebas)
    h = _hash(llave)
    if h not in cache:
        cache[h] = _buscar_llave_activa(h)
    return cache[h]


def _buscar_llave_activa(h: str):
    from app.auth.models import Usuario
    fila = LlaveApi.query.filter_by(llave_hash=h).first()
    if not fila or fila.revocada_en is not None:
        return None
    usuario = db.session.get(Usuario, fila.usuario_id)
    if not usuario or not usuario.activo or usuario.deleted_at is not None:
        return None
    return fila


def _anotar_uso(fila: LlaveApi):
    """`usos` cuenta los usos reales: cada petición suma en Redis y como mucho una vez por minuto y llave se vuelca
    a la base (un script pidiendo en ráfaga no martilla la base). Sin Redis, suma 1 por volcado."""
    from app.common.maintenance import redis_client
    clave = f"simdes:llave:usos:{fila.id}"
    try:
        redis_client.incr(clave)
    except Exception:  # noqa: BLE001  # nosec B110 (sin Redis se degrada a 1 por minuto)
        pass
    ahora = datetime.now(timezone.utc)
    if fila.ultimo_uso_en and ahora - fila.ultimo_uso_en < _ACTUALIZAR_USO_CADA:
        return
    try:
        pendientes = int(redis_client.getset(clave, 0) or 0)  # getset: sin dormir ni perder usos entre leer y poner a 0
    except Exception:  # noqa: BLE001  # nosec B110
        pendientes = 0
    LlaveApi.query.filter_by(id=fila.id).update(
        {"ultimo_uso_en": ahora, "usos": LlaveApi.usos + max(pendientes, 1)}, synchronize_session=False)
    db.session.commit()


_AYUDA = (
    "Estos datos son de la aplicación SIMDES. Para usarlos desde fuera (un script, una hoja de cálculo) "
    "necesitas una llave de acceso gratuita: créala en Mi perfil, Seguridad, Acceso a datos, y mándala en "
    "la cabecera X-API-Key."
)
_EJEMPLO = 'curl -H "X-API-Key: simdes_xxxxxxxx_..." "https://<este-sitio>/api/gis/raster/precipitacion?mes=6"'


def _no_autorizado(mensaje: str):
    return jsonify({"error": mensaje, "ayuda": _AYUDA, "ejemplo": _EJEMPLO}), 401


def identidad_limite() -> str:
    """Clave del límite de velocidad: por llave o por usuario, no por IP (varios usuarios comparten IP)."""
    from flask_limiter.util import get_remote_address
    llave = _llave_de_la_peticion()
    if llave:
        # Una llave inventada no abre un contador propio: cuenta como anónimo por IP.
        if _llave_activa(llave) is not None:
            return "llave:" + _hash(llave)[:16]
        return "ip:" + get_remote_address()
    try:
        verify_jwt_in_request(optional=True)
        uid = get_jwt_identity()
        if uid:
            return f"usuario:{uid}"
    except Exception:  # nosec B110 - sin sesión válida cuenta como anónimo por IP
        pass
    return "ip:" + get_remote_address()


def limite_raster() -> str:
    clave = identidad_limite()
    return {"llave": LIMITE_POR_LLAVE, "usuario": LIMITE_POR_SESION}.get(clave.split(":")[0], LIMITE_ANONIMO)


def acceso_raster(fn):
    """Sesión válida (cualquier rol, invitado incluido) o llave de API activa. Va ANTES de la caché."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        llave = _llave_de_la_peticion()
        if llave:
            fila = _llave_activa(llave)
            if fila is None:
                return _no_autorizado("La llave de acceso no es válida o fue revocada.")
            g.llave_api_id = fila.id  # antes de anotar: el commit expira la fila y releerla sería otra consulta
            _anotar_uso(fila)
            return fn(*args, **kwargs)
        try:
            verify_jwt_in_request()
        except Exception:
            return _no_autorizado("Falta iniciar sesión o enviar una llave de acceso.")
        return fn(*args, **kwargs)
    return wrapper
