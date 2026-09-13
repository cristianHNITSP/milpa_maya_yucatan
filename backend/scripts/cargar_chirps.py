"""Carga la climatología de lluvia de CHIRPS v2.0 por municipio.

    docker exec simdes-api python scripts/cargar_chirps.py [--anios 2015 2024]

── Qué hace y por qué es un script y no una tarea ──────────────────────

Baja los rásteres mensuales globales de CHIRPS, extrae el valor en el
centroide de cada municipio y guarda la media mensual como TASA DIARIA en
`gis.precipitacion_chirps`.

No vive en la ingesta diaria porque son 14 MB por mes: la serie de diez
años son 1.7 GB, y la tarea que ya llama a NASA y a ERA5 no puede cargar
con eso. Y no hace falta: es la climatología de una ventana fija, así que
se corre una vez y se vuelve a correr solo si se cambia la ventana.

── Por qué CHIRPS y no NASA POWER ──────────────────────────────────────

POWER acierta tierra adentro y falla en el litoral, y está medido dos
veces por caminos distintos:

    contra pluviómetros de NOAA (5 estaciones, día a día)
        mediana −3.8 %, pero Progreso +62.1 %

    contra CHIRPS (106 municipios, 116 meses)
        interior +2.0 %, costa +14.7 %, Progreso +84 %

Las dos señalan el mismo patrón y el mismo municipio extremo. Y el campo
de POWER sale demasiado liso: su rango era 919-1315 mm contra 586-1485 de
CHIRPS — no había ni un municipio seco, cuando el review del acuífero
(Bauer-Gottwein et al. 2011) reporta 550-1500 mm con TRMM.

Importa la dirección: la lluvia se RESTA de la demanda, así que
sobrestimarla hace que el sistema pida menos agua de la necesaria.

Fuente: Funk, C. et al. (2015). «The climate hazards infrared
precipitation with stations». *Scientific Data* 2:150066.
doi:10.1038/sdata.2015.66
"""

import argparse
import gzip
import os
import shutil
import subprocess
import sys

import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app, db                      # noqa: E402
from app.data import dias_del_mes                   # noqa: E402
from sqlalchemy import text                         # noqa: E402

URL = ("https://data.chc.ucsb.edu/products/CHIRPS-2.0/global_monthly/tifs/"
       "chirps-v2.0.{anio}.{mes:02d}.tif.gz")
CACHE = "/tmp/chirps"

# CHIRPS marca el «sin dato» con un negativo grande. Cualquier valor bajo
# cero es ausencia, no una lluvia negativa.
SIN_DATO = 0.0


def descargar(anio: int, mes: int) -> str | None:
    """Devuelve la ruta local del ráster, bajándolo si hace falta."""
    os.makedirs(CACHE, exist_ok=True)
    destino = f"{CACHE}/chirps_{anio}_{mes:02d}.tif"
    if os.path.exists(destino) and os.path.getsize(destino) > 1_000_000:
        return destino
    gz = destino + ".gz"
    try:
        with requests.get(URL.format(anio=anio, mes=mes), stream=True, timeout=900) as r:
            r.raise_for_status()
            with open(gz, "wb") as f:
                for trozo in r.iter_content(1 << 20):
                    f.write(trozo)
        with gzip.open(gz, "rb") as e, open(destino, "wb") as s:
            shutil.copyfileobj(e, s)
        os.remove(gz)
        return destino
    except Exception as exc:                       # noqa: BLE001
        print(f"  {anio}-{mes:02d}: no se pudo bajar ({type(exc).__name__})")
        return None


def leer_puntos(tif: str, puntos: list[tuple[float, float]]) -> list[float | None]:
    """Todos los puntos en UNA llamada.

    `gdallocationinfo` acepta las coordenadas por la entrada estándar.
    Un proceso por punto serían diez mil procesos para nada.
    """
    entrada = "\n".join(f"{lon} {lat}" for lat, lon in puntos)
    salida = subprocess.run(
        ["gdallocationinfo", "-valonly", "-wgs84", tif],
        input=entrada, capture_output=True, text=True, timeout=1800)
    valores: list[float | None] = []
    for linea in salida.stdout.splitlines():
        try:
            v = float(linea.strip())
        except ValueError:
            valores.append(None)
            continue
        valores.append(v if v >= SIN_DATO else None)
    return valores + [None] * (len(puntos) - len(valores))


def main(anio_inicio: int, anio_fin: int) -> None:
    app = create_app()
    with app.app_context():
        municipios = db.session.execute(text(
            "SELECT id, nomgeo, ST_Y(centroide)::float lat, ST_X(centroide)::float lon "
            "FROM gis.municipio ORDER BY id")).fetchall()
        puntos = [(m.lat, m.lon) for m in municipios]
        print(f"municipios: {len(municipios)}   ventana: {anio_inicio}-{anio_fin}")

        # {(municipio_id, mes): [totales mensuales de cada año]}
        acumulado: dict[tuple[int, int], list[float]] = {}
        for anio in range(anio_inicio, anio_fin + 1):
            for mes in range(1, 13):
                tif = descargar(anio, mes)
                if not tif:
                    continue
                for m, v in zip(municipios, leer_puntos(tif, puntos)):
                    if v is not None:
                        acumulado.setdefault((m.id, mes), []).append(v)
            print(f"  {anio} listo", flush=True)

        escritas = 0
        for (municipio_id, mes), totales in acumulado.items():
            if not totales:
                continue
            # CHIRPS da el TOTAL del mes; el motor trabaja en tasas.
            tasa = (sum(totales) / len(totales)) / dias_del_mes(mes)
            db.session.execute(text("""
                INSERT INTO gis.precipitacion_chirps
                    (municipio_id, mes, precipitacion_mm_dia, anio_inicio,
                     anio_fin, meses_usados)
                VALUES (:mid, :mes, :v, :ini, :fin, :n)
                ON CONFLICT (municipio_id, mes) DO UPDATE SET
                    precipitacion_mm_dia = EXCLUDED.precipitacion_mm_dia,
                    anio_inicio = EXCLUDED.anio_inicio,
                    anio_fin = EXCLUDED.anio_fin,
                    meses_usados = EXCLUDED.meses_usados
            """), {"mid": municipio_id, "mes": mes, "v": round(tasa, 3),
                   "ini": anio_inicio, "fin": anio_fin, "n": len(totales)})
            escritas += 1
        db.session.commit()
        print(f"\nfilas escritas: {escritas}")

        resumen = db.session.execute(text("""
            SELECT count(DISTINCT municipio_id) munis, min(meses_usados) n_min,
                   avg(precipitacion_mm_dia * 365)::float anual
              FROM gis.precipitacion_chirps""")).first()
        print(f"municipios con lluvia CHIRPS: {resumen.munis}   "
              f"años por mes (mínimo): {resumen.n_min}   "
              f"media anual: {resumen.anual:.0f} mm")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--anios", nargs=2, type=int, default=[2015, 2024],
                   metavar=("INICIO", "FIN"))
    args = p.parse_args()
    main(*args.anios)
