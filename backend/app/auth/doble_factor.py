"""Doble factor y recuperación de cuenta SIN servicios externos.

· TOTP (RFC 6238, el de las apps Google Authenticator, Aegis, Authy, Contraseñas de Apple…): hecho con la
  biblioteca estándar. 6 dígitos, paso de 30 s, SHA-1 (lo que esperan todas las apps). Se acepta el paso actual y
  el anterior y el siguiente (relojes con unos segundos de desvío) y un paso YA usado no vale otra vez.
· El secreto de cada usuario se guarda CIFRADO (Fernet) con una clave derivada de `TOTP_CLAVE` o, si no hay, de
  SECRET_KEY. Cambiar esa clave deja sin efecto los secretos guardados: los usuarios tendrían que volver a activar.
· Códigos de recuperación: 10 de un solo uso, de 60 bits, guardados solo como hash. Valen para entrar sin la app y
  para poner una contraseña nueva sin correo.
· El desafío del login (entre la contraseña y el segundo factor) es un token firmado que vence en 5 minutos.
"""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from flask import current_app
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

PASO_S = 30
DIGITOS = 6
VENTANA = 1  # pasos de tolerancia a cada lado
CODIGOS_POR_JUEGO = 10
DESAFIO_VIDA_S = 300
EMISOR = "SIMDES"


# ── TOTP ────────────────────────────────────────────────────────────────────
def nuevo_secreto() -> str:
    """20 bytes al azar en base32 (160 bits, lo que recomienda el RFC)."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _hotp(secreto: str, contador: int) -> str:
    clave = base64.b32decode(secreto + "=" * (-len(secreto) % 8), casefold=True)
    mac = hmac.new(clave, struct.pack(">Q", contador), hashlib.sha1).digest()
    i = mac[-1] & 0x0F
    numero = (struct.unpack(">I", mac[i:i + 4])[0] & 0x7FFFFFFF) % (10 ** DIGITOS)
    return str(numero).zfill(DIGITOS)


def paso_actual(ahora: float | None = None) -> int:
    return int((time.time() if ahora is None else ahora) // PASO_S)


def verificar_totp(secreto: str, codigo: str, *, ultimo_paso: int | None = None,
                   ahora: float | None = None) -> int | None:
    """El paso que coincide (para guardarlo y no aceptarlo dos veces) o None."""
    codigo = "".join(c for c in (codigo or "") if c.isdigit())
    if len(codigo) != DIGITOS:
        return None
    actual = paso_actual(ahora)
    for paso in range(actual - VENTANA, actual + VENTANA + 1):
        if ultimo_paso is not None and paso <= ultimo_paso:
            continue
        if hmac.compare_digest(_hotp(secreto, paso), codigo):
            return paso
    return None


def uri_otpauth(secreto: str, cuenta: str) -> str:
    """El enlace que escanea el QR (o que se toca en el iPhone) para dar de alta la cuenta en la app."""
    return (f"otpauth://totp/{quote(EMISOR)}:{quote(cuenta)}?secret={secreto}"
            f"&issuer={quote(EMISOR)}&algorithm=SHA1&digits={DIGITOS}&period={PASO_S}")


# ── Cifrado del secreto en reposo ───────────────────────────────────────────
def _fernet():
    from cryptography.fernet import Fernet
    base = current_app.config.get("TOTP_CLAVE") or current_app.config["SECRET_KEY"]
    llave = base64.urlsafe_b64encode(hashlib.sha256(f"simdes-totp:{base}".encode()).digest())
    return Fernet(llave)


def cifrar(secreto: str) -> str:
    return _fernet().encrypt(secreto.encode()).decode()


def descifrar(cifrado: str) -> str | None:
    from cryptography.fernet import InvalidToken
    try:
        return _fernet().decrypt(cifrado.encode()).decode()
    except InvalidToken:
        return None


# ── Códigos de recuperación ────────────────────────────────────────────────
_ALFABETO = "ABCDEFGHJKMNPQRSTVWXYZ23456789"  # sin 0/O/1/I/L/U: se dictan y se copian sin confundirse


def _normalizar(codigo: str) -> str:
    return "".join(c for c in (codigo or "").upper() if c.isalnum())


def hash_codigo(codigo: str) -> str:
    """SHA-256: el código ya tiene 60 bits de azar, no hace falta un hash lento."""
    return hashlib.sha256(f"simdes-rec:{_normalizar(codigo)}".encode()).hexdigest()


def generar_codigos(n: int = CODIGOS_POR_JUEGO) -> list[str]:
    def uno():
        c = "".join(secrets.choice(_ALFABETO) for _ in range(12))
        return f"{c[:4]}-{c[4:8]}-{c[8:]}"
    return [uno() for _ in range(n)]


def parece_codigo_de_recuperacion(codigo: str) -> bool:
    return len(_normalizar(codigo)) == 12


# ── Desafío del login ──────────────────────────────────────────────────────
def _serializador():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="simdes-2fa-desafio")


def crear_desafio(usuario_id: int, recordar: bool) -> str:
    return _serializador().dumps({"u": usuario_id, "r": bool(recordar), "n": secrets.token_hex(4)})


def leer_desafio(token: str) -> dict | None:
    try:
        return _serializador().loads(token, max_age=DESAFIO_VIDA_S)
    except (BadSignature, SignatureExpired):
        return None
