"""Freno a los registros masivos, sin servicios externos ni claves.

Capas (de la más barata a la más cara para quien automatiza):
  1. Tope por IP: lo pone `limiter` en app/__init__.py (por minuto, por hora y por día).
  2. Campo trampa (`sitio_web`): una persona no lo ve; un bot que llena todo, sí.
  3. Prueba de trabajo: el navegador resuelve un cálculo pequeño (≈1 s) antes de registrar. A una persona le cuesta
     un segundo; a quien crea miles de cuentas, miles de segundos de CPU. Cada reto vale una sola vez y vence.
  4. Tope global: si en una hora se registran demasiadas cuentas, se frena a todos y queda en la bitácora.
  5. El correo: dominio de los que se desechan, erratas típicas (gmial.com) y que el dominio tenga servidor de
     correo (consulta MX/A al DNS). Un dominio que no existe no recibe correo.
Nada de esto confirma que el BUZÓN exista (eso solo lo prueba un correo que llegue); filtra lo obvio.
"""
import hashlib
import secrets

from flask import current_app
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

DIFICULTAD_BITS = 16          # ≈65 mil intentos de media: menos de un segundo en un teléfono
RETO_VIDA_S = 600
TOPE_GLOBAL_POR_HORA = 60

DESECHABLES = frozenset("""
mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org guerrillamail.biz guerrillamailblock.com
sharklasers.com grr.la 10minutemail.com 10minutemail.net 20minutemail.com tempmail.com temp-mail.org temp-mail.io
tempmail.net tempail.com tempr.email throwawaymail.com yopmail.com yopmail.fr yopmail.net trashmail.com trashmail.net
trashmail.de dispostable.com getnada.com nada.email maildrop.cc fakeinbox.com mintemail.com mohmal.com emailondeck.com
spamgourmet.com spambox.us mytemp.email burnermail.io discard.email discardmail.com e4ward.com getairmail.com
harakirimail.com incognitomail.com inboxbear.com mailcatch.com mailnesia.com mailsac.com mailtothis.com moakt.com
mt2015.com mytrashmail.com objectmail.com owlymail.com proxymail.eu rcpt.at safetymail.info schrott-email.de
sneakemail.com sogetthis.com spam4.me spamfree24.org tempinbox.com tempomail.fr throwam.com tmailinator.com
trbvm.com wegwerfmail.de wegwerfmail.net zoemail.net 33mail.com anonbox.net anonymbox.com binkmail.com bobmail.info
bugmenot.com chammy.info dayrep.com deadaddress.com despam.it dingbone.com fakemailgenerator.com fudgerub.com
gishpuppy.com jetable.org mailmetrash.com mailnull.com notmailinator.com nowmymail.com putthisinyourspamdatabase.com
quickinbox.com receiveee.com safe-mail.net suremail.info tempemail.net temporaryemail.net thankyou2010.com
""".split())

ERRATAS = {
    "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com",
    "gmail.con": "gmail.com", "gmail.co": "gmail.com", "gmaill.com": "gmail.com", "gmil.com": "gmail.com",
    "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "hotmail.con": "hotmail.com", "hitmail.com": "hotmail.com",
    "outlok.com": "outlook.com", "outlook.con": "outlook.com", "outllok.com": "outlook.com",
    "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.con": "yahoo.com", "yahoo.com.m": "yahoo.com.mx",
    "icloud.con": "icloud.com", "iclod.com": "icloud.com",
}


# ── Prueba de trabajo ──────────────────────────────────────────────────────
def _serializador():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="simdes-reto-registro")


def crear_reto() -> dict:
    # `id` va aparte para que el navegador no tenga que abrir el token; al verificar, el servidor lo saca del token firmado.
    identificador = secrets.token_hex(8)
    return {"reto": _serializador().dumps({"i": identificador}), "id": identificador, "dificultad": DIFICULTAD_BITS}


def _bits_en_cero(digest: bytes) -> int:
    n = 0
    for b in digest:
        if b == 0:
            n += 8
            continue
        n += 8 - b.bit_length()
        break
    return n


def verificar_prueba(reto: str, nonce) -> bool:
    """¿El reto es nuestro, está vigente, no se usó y el nonce lo resuelve?"""
    try:
        datos = _serializador().loads(str(reto or ""), max_age=RETO_VIDA_S)
    except (BadSignature, SignatureExpired):
        return False
    nonce = str(nonce if nonce is not None else "")[:20]
    if not nonce.isdigit():
        return False
    if _bits_en_cero(hashlib.sha256(f"{datos['i']}:{nonce}".encode()).digest()) < DIFICULTAD_BITS:
        return False
    return _gastar_reto(datos["i"])


def _redis():
    from app.common.maintenance import redis_client
    return redis_client


def _gastar_reto(identificador: str) -> bool:
    """Un reto vale UNA vez. Sin Redis no se puede comprobar: se deja pasar (el tope por IP sigue ahí)."""
    try:
        return bool(_redis().set(f"simdes:reto:{identificador}", "1", nx=True, ex=RETO_VIDA_S + 60))
    except Exception:  # noqa: BLE001  # nosec B110 (sin Redis no se puede anotar el reto)
        current_app.logger.warning("No se pudo anotar el reto de registro en Redis")
        return True


def tope_global_alcanzado() -> bool:
    """Cuenta los registros de la hora; pasado el tope se frena a todos (y queda en el log)."""
    import time
    clave = f"simdes:registros:{int(time.time() // 3600)}"
    try:
        r = _redis()
        n = r.incr(clave)
        if n == 1:
            r.expire(clave, 7200)
        if n > TOPE_GLOBAL_POR_HORA:
            current_app.logger.warning("Tope global de registros superado: %s en la hora", n)
            return True
    except Exception:  # noqa: BLE001  # nosec B110 (sin Redis no hay tope global; queda el de IP)
        pass
    return False


# ── El correo ──────────────────────────────────────────────────────────────
def _dominio_con_correo(dominio: str) -> bool | None:
    """True si el dominio tiene servidor de correo (MX, o un A como respaldo), False si NO existe, None si no se
    pudo saber (red caída, DNS lento): ahí no se bloquea a nadie."""
    try:
        import dns.exception
        import dns.resolver
    except ImportError:
        return None
    r = dns.resolver.Resolver()
    r.lifetime = r.timeout = 3.0
    try:
        r.resolve(dominio, "MX")
        return True
    except dns.resolver.NXDOMAIN:
        return False
    except dns.resolver.NoAnswer:
        try:
            r.resolve(dominio, "A")
            return True
        except dns.resolver.NoAnswer:
            return False
        except dns.exception.DNSException:
            return None
    except dns.exception.DNSException:
        return None


def revisar_correo(email: str) -> str | None:
    """Un mensaje para quien se registra si el correo no sirve; None si pasa."""
    dominio = email.rsplit("@", 1)[-1].lower().strip()
    if dominio in ERRATAS:
        return f"¿Quisiste escribir @{ERRATAS[dominio]}?"
    if dominio in DESECHABLES or any(dominio.endswith("." + d) for d in DESECHABLES):
        return "Ese correo es de los que se desechan. Usa uno que revises."
    if _dominio_con_correo(dominio) is False:
        return "Ese dominio no existe o no recibe correo. Revisa cómo lo escribiste."
    return None
