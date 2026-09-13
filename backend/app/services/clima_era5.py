"""Viento de ERA5 (ECMWF), servido por Open-Meteo.

── Por qué una segunda fuente de clima ─────────────────────────────────

Todo lo demás se le pide a NASA POWER y concuerda. Comparando insumo por
insumo contra ERA5 sobre los mismos municipios y el mismo periodo
(2015-2024):

    T max        32.22 °C   contra  32.37    −0.5 %
    T min        22.45 °C   contra  22.34    +0.5 %
    Humedad      74.36 %    contra  73.65    +1.0 %
    Radiación    19.68 MJ   contra  19.18    +2.6 %
    Viento 10 m   1.30 m/s  contra   2.73   −52.3 %

El viento es la mitad, y es el único que se sale. La prueba de que eso
explica TODO el desajuste: cambiando solo el viento —los mismos datos
nuestros de temperatura, humedad y radiación, la misma ecuación nuestra—
la ET0 anual sube un 8.5 % y queda a −0.5 % de la que publica ERA5.

Y el nivel importa hacia dónde: nuestra ET0 salía 9.2 % POR DEBAJO de
ERA5 y por debajo del rango publicado para la península (Roa-Fuentes
et al. 2013: 1457-2023 mm/año; Graniel et al. 1999: 1700 en costa). Una
ET0 baja es menos agua, bomba más chica y un cultivo que no recibe lo que
pide — el error que sí importa.

Referencia de cordura: FAO-56 recomienda u2 = 2 m/s como valor por
omisión mundial cuando no hay medición. ERA5 da 2.04 m/s a 2 m en
Yucatán; NASA POWER da 0.97.

── Lo que NO se hace ───────────────────────────────────────────────────

No se cambia todo a ERA5. Temperatura, humedad y radiación de POWER
concuerdan dentro del 3 % y llevan un año en producción; cambiarlas sería
mover lo que no está roto. Se cambia el viento y solo el viento, y se
guardan los dos valores en la fila para que la diferencia siga siendo
visible en la base.
"""

import logging

import requests

logger = logging.getLogger(__name__)

URL_ARCHIVO = "https://archive-api.open-meteo.com/v1/archive"

# Open-Meteo entrega el viento en km/h.
KMH_A_MS = 1 / 3.6


class ClienteERA5:
    """Solo lo que hace falta: la serie diaria de viento a 10 m."""

    def punto(self, lat: float, lon: float) -> dict | None:
        """Lo que ERA5 sabe del SITIO, no del tiempo: su elevación.

        Open-Meteo devuelve la altitud del modelo digital de elevación en
        cada respuesta, y la estábamos tirando. Penman-Monteith la usa
        para la presión atmosférica (ec. 7) y hasta ahora iba clavada en
        10 m para los 106 municipios — Valladolid está a 24.

        Mueve poco (0.27 % de ET0 por cada 100 m) pero es un supuesto que
        sobra teniendo el dato, y la península llega a ~200 m en la
        sierrita de Ticul.
        """
        try:
            respuesta = requests.get(URL_ARCHIVO, params={
                "latitude": lat, "longitude": lon,
                "start_date": "2024-01-01", "end_date": "2024-01-02",
                "daily": "et0_fao_evapotranspiration", "timezone": "UTC",
            }, timeout=60)
            respuesta.raise_for_status()
            datos = respuesta.json()
        except Exception as exc:                       # noqa: BLE001
            logger.warning("ERA5 no devolvió el punto (%s, %s): %s", lat, lon, exc)
            return None
        elevacion = datos.get("elevation")
        return {"altitud_m": float(elevacion)} if elevacion is not None else None

    def viento_diario(
        self, lat: float, lon: float, anio_inicio: int, anio_fin: int
    ) -> dict[str, float] | None:
        """`{"YYYYMMDD": viento a 10 m en m/s}` o `None` si no se pudo.

        Las claves se devuelven en el formato de NASA POWER (`YYYYMMDD`) y
        no en el de Open-Meteo (`YYYY-MM-DD`) a propósito: quien las usa
        las cruza con la serie de POWER día por día, y hacer la traducción
        aquí evita que cada llamador invente la suya.
        """
        try:
            respuesta = requests.get(URL_ARCHIVO, params={
                "latitude": lat,
                "longitude": lon,
                "start_date": f"{anio_inicio}-01-01",
                "end_date": f"{anio_fin}-12-31",
                "daily": "wind_speed_10m_mean",
                # UTC, igual que la serie diaria de POWER con la que se
                # cruza. Con husos distintos, un día de aquí no sería el
                # mismo día de allá.
                "timezone": "UTC",
            }, timeout=180)
            respuesta.raise_for_status()
            diario = respuesta.json()["daily"]
        except Exception as exc:                       # noqa: BLE001
            logger.warning("ERA5 no devolvió viento en (%s, %s): %s", lat, lon, exc)
            return None

        salida = {}
        for fecha, valor in zip(diario["time"], diario["wind_speed_10m_mean"]):
            if valor is None:
                continue
            salida[fecha.replace("-", "")] = valor * KMH_A_MS

        if not salida:
            logger.warning("ERA5 devolvió una serie de viento vacía en (%s, %s)", lat, lon)
            return None
        return salida
