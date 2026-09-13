"""Cliente de NASA POWER.

Encapsula la configuración, las peticiones HTTP y —sobre todo— el manejo
de datos faltantes, que es donde este módulo había estado fallando en
silencio.
"""

import logging
import os
from datetime import date
from typing import Dict, Optional

import requests

logger = logging.getLogger(__name__)


class DatoNASAFaltante(RuntimeError):
    """Un parámetro que se pidió no vino, o vino como nulo (-999).

    Existe para que el llamador NO pueda seguir adelante con un cero. Es la
    misma doctrina que este proyecto ya escribió en
    `calculos/queries.py::SinDatosClimaticos`: si falta el dato, se para;
    no se inventa un valor plausible.
    """


# ── Qué se le pide a la NASA ────────────────────────────────────────────
#
# CONSTANTE DEL MÓDULO, no variable de entorno, y esto es una corrección,
# no una preferencia de estilo.
#
# Se leía de `NASA_POWER_PARAMETERS`. El `.env` desplegado tiene la lista
# vieja —sin WS10M—, así que pedir el viento a 10 m no habría llegado
# nunca: la respuesta simplemente no traería la clave, `get_monthly_value`
# devolvía 0.0 sin decir nada, y Penman-Monteith se comía el cero tan
# tranquilo. Ese es EXACTAMENTE el mecanismo por el que el viento ≈ 0 de
# los municipios de tierra adentro pasó un año inadvertido.
#
# La lista de parámetros no es configuración de despliegue: es parte de la
# fórmula. Cambiarla cambia el resultado, así que vive junto al código que
# la usa y viaja con él.
PARAMETROS_CLIMA = (
    "T2M",                 # temperatura media a 2 m (°C)
    "T2M_MAX",             # máxima a 2 m (°C)
    "T2M_MIN",             # mínima a 2 m (°C)
    "RH2M",                # humedad relativa a 2 m (%)
    "WS2M",                # viento a 2 m (m/s) — DENTRO del dosel tierra adentro
    "WS10M",               # viento a 10 m (m/s) — el que sirve, vía FAO-56 ec. 47
    "ALLSKY_SFC_SW_DWN",   # radiación solar en superficie (MJ/m²/día)
    "PRECTOTCORR",         # precipitación corregida (mm/día)
)

# `WS2M` se sigue pidiendo aunque no se use para calcular: guardarlo junto
# a `WS10M` es lo que deja la anomalía del dosel visible en la base. Ver
# `gis.models.ClimatologiaET0`.

_HOST = os.getenv("NASA_POWER_HOST", "https://power.larc.nasa.gov")

URL_CLIMATOLOGIA = f"{_HOST}/api/temporal/climatology/point"
URL_DIARIO = f"{_HOST}/api/temporal/daily/point"

# El valor nulo estándar de la NASA. No es un número: es «no hay dato».
NULO_NASA = -999.0


class NASAWeatherClient:
    """Cliente para la API de NASA POWER."""

    def __init__(self):
        self.parameters = ",".join(PARAMETROS_CLIMA)
        self.community = os.getenv("NASA_POWER_COMMUNITY", "AG")

    # ── Endpoints ───────────────────────────────────────────────────────

    def get_climatology(self, lat: float, lon: float) -> Optional[Dict]:
        """Climatología mensual (promedios de largo plazo) de un punto.

        Ojo con lo que devuelve: en este endpoint `T2M_MAX` y `T2M_MIN`
        son EXTREMOS ABSOLUTOS del periodo, no las medias mensuales de
        máximas y mínimas que pide FAO-56. Comprobado: la fila `ANN` vale
        el máximo de los doce meses (40.43), no su promedio (37.16).
        Por eso `get_daily` es la vía preferida.
        """
        return self._pedir(URL_CLIMATOLOGIA, {
            "parameters": self.parameters,
            "community": self.community,
            "longitude": lon,
            "latitude": lat,
            "format": "JSON",
        })

    def get_daily(
        self, lat: float, lon: float, anio_inicio: int, anio_fin: int
    ) -> Optional[Dict]:
        """Serie DIARIA de un punto, de `anio_inicio` a `anio_fin` inclusive.

        Se prefiere a `get_climatology` por tres razones, y ninguna es
        ahorrar una llamada:

        1. `T2M_MAX` diario ES la máxima de ese día. No hay agregación que
           interpretar, ni que confiar en que el endpoint la haga bien.
        2. FAO-56 prefiere promediar la ET0 DIARIA a calcularla de medias
           mensuales: la ecuación no es lineal en T.
        3. Produce mm/día de forma nativa, que es justo lo que la tabla
           guarda.

        Devuelve `{parametro: {"YYYYMMDD": valor}}`.
        """
        return self._pedir(URL_DIARIO, {
            "parameters": self.parameters,
            "community": self.community,
            "longitude": lon,
            "latitude": lat,
            "start": date(anio_inicio, 1, 1).strftime("%Y%m%d"),
            "end": date(anio_fin, 12, 31).strftime("%Y%m%d"),
            "format": "JSON",
        })

    def _pedir(self, url: str, params: dict) -> Optional[Dict]:
        try:
            logger.info(
                "Consultando NASA POWER (%s) para Lat: %s, Lon: %s",
                url.rsplit("/", 2)[-2], params["latitude"], params["longitude"],
            )
            respuesta = requests.get(url, params=params, timeout=60)
            respuesta.raise_for_status()
            return respuesta.json().get("properties", {}).get("parameter", {})
        except requests.exceptions.RequestException as e:
            logger.error("Error en la petición a NASA POWER: %s", e)
            return None
        except (KeyError, ValueError):
            logger.error("Formato de respuesta de NASA POWER inesperado")
            return None

    # ── Lectura de valores ──────────────────────────────────────────────

    @staticmethod
    def get_monthly_value(data: Dict, parameter: str, month_key: str) -> float | None:
        """Extrae un valor de la respuesta. `None` si no hay dato.

        Devolvía `0.0` para el parámetro ausente, para el mes ausente y
        para el `-999` de la NASA — tres cosas distintas colapsadas en un
        número que Penman-Monteith acepta sin protestar. Un viento de 0.0
        m/s no es «no sé»: es una ET0 concreta y demasiado baja.

        Ahora devuelve `None` y el llamador decide. `exigir_valor` es la
        forma corta de decidir «esto no puede faltar».
        """
        if not isinstance(data, dict):
            return None
        valor = data.get(parameter, {}).get(month_key)
        if valor is None:
            return None
        try:
            valor = float(valor)
        except (ValueError, TypeError):
            return None
        return None if valor == NULO_NASA else valor

    @classmethod
    def exigir_valor(cls, data: Dict, parameter: str, month_key: str) -> float:
        """Como `get_monthly_value`, pero revienta en vez de devolver `None`.

        Para los insumos sin los cuales la ET0 no significa nada. Fallar
        aquí cuesta un reintento de Celery; no fallar cuesta un año de
        números malos que nadie mira.
        """
        valor = cls.get_monthly_value(data, parameter, month_key)
        if valor is None:
            raise DatoNASAFaltante(
                f"NASA POWER no devolvió {parameter} para la clave {month_key!r}. "
                f"Parámetros solicitados: {','.join(PARAMETROS_CLIMA)}"
            )
        return valor
