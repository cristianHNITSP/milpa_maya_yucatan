"""Tipo de cambio a pesos — para no tirar un precio solo por venir en otra
moneda.

El extractor rechazaba todo lo que no fuera MXN. Eso evitó el error grave
(guardar USD 2,875 como si fueran $2,875 MXN), pero perdía información
útil: una tienda de EE. UU. que publica USD 2,875 SÍ está diciendo algo
—unos $48,700 MXN al cambio de hoy— y eso vale para comparar cuando no hay
proveedor mexicano con precio publicado.

Ahora se guardan las dos cosas: el precio como lo publica la tienda con su
moneda, y su equivalente en pesos con el tipo de cambio y la fecha que se
usaron. Así el número comparable existe y además se puede auditar de dónde
salió.

Fuente: open.er-api.com — gratuita, sin registro ni API key (importa: el
proyecto no debe depender de una credencial que alguien tenga que ir a
tramitar). Se consulta una vez por corrida y se guarda en memoria del
proceso.
"""
import json
import re
import time
import urllib.request
from datetime import date

from celery.exceptions import SoftTimeLimitExceeded

FUENTE = "https://open.er-api.com/v6/latest/{base}"

# Cambios del día, por moneda base. {'USD': (16.94897, date(2026,8,25))}
_cache: dict[str, tuple[float, date]] = {}

# Si la fuente no contesta no se vuelve a preguntar en cada producto (cada
# intento cuesta hasta el timeout): se recuerda el fallo unos minutos.
_FALLO_TTL_S = 600
_fallos: dict[str, float] = {}


def a_pesos(monto: float, moneda: str) -> tuple[float | None, float | None, date | None]:
    """(monto_en_mxn, tipo_de_cambio, fecha) o (None, None, None).

    Si `moneda` ya es MXN devuelve el monto tal cual con cambio 1.0 — así
    quien llame no tiene que distinguir el caso.
    """
    moneda = (moneda or "MXN").upper().strip()
    if moneda == "MXN":
        return monto, 1.0, date.today()
    if not re.fullmatch(r"[A-Z]{3}", moneda):
        # La moneda sale de una página ajena y se pega a la URL de la fuente:
        # solo códigos ISO, nada que pueda cambiar la ruta.
        return None, None, None

    hoy = date.today()
    guardado = _cache.get(moneda)
    if guardado and guardado[1] == hoy:
        return round(monto * guardado[0], 2), guardado[0], guardado[1]

    if _fallos.get(moneda, 0) > time.monotonic():
        return None, None, None

    try:
        req = urllib.request.Request(
            FUENTE.format(base=moneda),
            headers={"User-Agent": "SIMDES-milpa-maya-yucatan/1.0"},
        )
        # `FUENTE` es un literal fijo ("https://open.er-api.com/v6/latest/
        # {base}"): solo el ÚLTIMO segmento de ruta viene de fuera (`moneda`),
        # así que el esquema y el dominio nunca pueden cambiar — no hay forma
        # de que esto termine pidiendo file:// ni otra cosa.
        with urllib.request.urlopen(req, timeout=10) as resp:  # nosec B310
            data = json.loads(resp.read().decode())
    except SoftTimeLimitExceeded:
        raise
    except Exception:
        # Sin tipo de cambio NO se adivina: se devuelve None y quien llame
        # guarda el precio en su moneda original sin equivalente en pesos.
        # Inventar una tasa sería repetir el error que se está corrigiendo.
        _fallos[moneda] = time.monotonic() + _FALLO_TTL_S
        return None, None, None

    tasa = (data.get("rates") or {}).get("MXN")
    if not tasa:
        _fallos[moneda] = time.monotonic() + _FALLO_TTL_S
        return None, None, None

    _cache[moneda] = (float(tasa), hoy)
    return round(monto * float(tasa), 2), float(tasa), hoy
