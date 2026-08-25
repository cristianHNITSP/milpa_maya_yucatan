import requests
import logging
import os
from typing import Dict, Optional

logger = logging.getLogger(__name__)

class NASAWeatherClient:
    """
    Cliente especializado para interactuar con la API de NASA POWER.
    Encapsula la configuración, peticiones HTTP y manejo de errores.
    """
    
    def __init__(self):
        # `NASA_POWER_URL` es el nombre canónico (config.py); se acepta el antiguo
        # `NASA_POWER_BASE_URL` para no romper despliegues que ya lo tuvieran.
        self.base_url = (
            os.getenv("NASA_POWER_URL")
            or os.getenv("NASA_POWER_BASE_URL")
            or "https://power.larc.nasa.gov/api/temporal/climatology/point"
        )
        self.parameters = os.getenv("NASA_POWER_PARAMETERS", "T2M,T2M_MAX,T2M_MIN,RH2M,WS2M,ALLSKY_SFC_SW_DWN,PRECTOTCORR")
        self.community = os.getenv("NASA_POWER_COMMUNITY", "AG")

    def get_climatology(self, lat: float, lon: float) -> Optional[Dict]:
        """
        Obtiene la climatología histórica para un punto geográfico.
        """
        params = {
            "parameters": self.parameters,
            "community": self.community,
            "longitude": lon,
            "latitude": lat,
            "format": "JSON"
        }
        
        try:
            logger.info(f"Consultando NASA POWER para Lat: {lat}, Lon: {lon}")
            response = requests.get(self.base_url, params=params, timeout=30)
            response.raise_for_status()
            
            data = response.json()
            return data.get("properties", {}).get("parameter", {})
            
        except requests.exceptions.RequestException as e:
            logger.error(f"Error en la petición a NASA POWER: {e}")
            return None
        except KeyError:
            logger.error("Formato de respuesta de NASA POWER inesperado (KeyError)")
            return None

    @staticmethod
    def get_monthly_value(data: Dict, parameter: str, month_key: str) -> float:
        """
        Extrae un valor mensual de la estructura de datos de la NASA.
        Maneja valores nulos o faltantes.
        """
        try:
            val = data.get(parameter, {}).get(month_key)
            # -999.0 es el valor nulo estándar de la NASA
            if val is None or val == -999.0:
                return 0.0
            return float(val)
        except (ValueError, TypeError):
            return 0.0
