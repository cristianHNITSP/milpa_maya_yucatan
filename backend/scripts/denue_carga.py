#!/usr/bin/env python3
"""Descarga el DENUE completo de Yucatán y lo carga en nuestra base.

Por qué, en corto: la API en vivo de INEGI limita por uso y con el token de
demostración nos bloqueaba a los pocos movimientos del mapa — devolvía
`HTTP/1.1 000` a todo durante minutos, incluso llamándola directo. Además
tardaba 2-6 s por consulta. Y el dato NO es vivo: DENUE se publica cada
varios meses.

INEGI ofrece el estado entero en descarga masiva (146,384 negocios de
Yucatán, 10.8 MB). Se baja una vez, se carga aquí, y las consultas del mapa
pasan a ser una búsqueda espacial local de milisegundos, sin límites y sin
depender de que INEGI esté de buenas.

Mismo patrón que ya usan inegi_cem.py (relieve), osm_calles.py (calles) y
overture_edificios.py (edificios): script MANUAL/ocasional, no corre en
Celery beat. Se vuelve a correr cuando INEGI publique una actualización.

Uso:
    docker exec simdes-api python scripts/denue_carga.py
    docker exec simdes-api python scripts/denue_carga.py --solo-cargar   # ya descargado
"""
import argparse
import csv
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text  # noqa: E402

from app import create_app, db  # noqa: E402
from app.gis.denue import _grupo_icono, aplicar_correcciones  # noqa: E402

CLAVE_ENTIDAD = "31"  # Yucatán
URL = f"https://www.inegi.org.mx/contenidos/masiva/denue/denue_{CLAVE_ENTIDAD}_csv.zip"
DESTINO = Path(__file__).parent / "data" / "denue"
# Se inserta por lotes: 146 mil INSERT sueltos tardarían muchísimo y llenarían
# la memoria del proceso con el statement de cada fila.
LOTE = 2000


def descargar(destino: Path = DESTINO) -> Path:
    """Descarga y descomprime. `destino` es parámetro porque la tarea de
    Celery corre DENTRO del contenedor (usuario `appuser`, uid 1001) y ahí
    no puede escribir en `scripts/data/`, que pertenece al host — falla con
    `Permission denied`. Desde Celery se le pasa un directorio temporal; el
    CSV es solo un intermedio, lo que se conserva es la tabla."""
    destino.mkdir(parents=True, exist_ok=True)
    zip_path = destino / f"denue_{CLAVE_ENTIDAD}.zip"
    print(f"Descargando {URL} …")
    req = urllib.request.Request(URL, headers={"User-Agent": "SIMDES-milpa-maya-yucatan/1.0"})
    with urllib.request.urlopen(req, timeout=300) as resp:
        zip_path.write_bytes(resp.read())
    print(f"  {zip_path.stat().st_size / 1_048_576:.1f} MB")
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(destino)
    return zip_path


def csv_del_conjunto(destino: Path = DESTINO) -> Path:
    candidatos = list((destino / "conjunto_de_datos").glob("*.csv"))
    if not candidatos:
        print("No se encontró el CSV; corre sin --solo-cargar", file=sys.stderr)
        sys.exit(1)
    return candidatos[0]


def cargar(ruta_csv: Path) -> tuple[int, int]:
    """(insertados, descartados). Reemplaza el contenido anterior."""
    app = create_app()
    with app.app_context():
        # DELETE y no TRUNCATE, aunque TRUNCATE sea más rápido. Es una
        # decisión de DISPONIBILIDAD, y se llegó a ella midiendo:
        #
        #   · Con `TRUNCATE` + commit inmediato, la tabla quedaba VACÍA los
        #     ~37 s de la carga: quien abriera el mapa en ese rato veía el
        #     pueblo sin un solo negocio (comprobado, `COUNT(*)` = 0 a media
        #     recarga).
        #   · Metiendo el TRUNCATE en la misma transacción tampoco sirve:
        #     TRUNCATE toma un candado ACCESS EXCLUSIVE, así que los SELECT
        #     del mapa se QUEDAN ESPERANDO hasta que confirme. Comprobado
        #     también: con la transacción abierta, un `SELECT COUNT(*)` desde
        #     otra conexión se colgó hasta agotar el tiempo.
        #   · `DELETE` toma ROW EXCLUSIVE, que NO choca con las lecturas.
        #     Gracias a MVCC, las demás conexiones siguen viendo las filas
        #     anteriores hasta el commit y cambian de golpe en ese instante.
        #     Comprobado: con el DELETE sin confirmar, otra conexión leía
        #     los 146,257 registros viejos sin bloquearse.
        #
        # Es más lento de ejecutar, pero corre de madrugada una vez al mes y
        # a nadie le cuesta un segundo de espera. Vale el cambio.
        db.session.execute(text("DELETE FROM gis.denue_negocio"))

        insertados = descartados = 0
        lote: list[dict] = []
        # latin-1: los CSV de INEGI no vienen en UTF-8 y con utf-8 revienta
        # en la primera "ñ".
        with open(ruta_csv, encoding="latin-1", newline="") as f:
            for fila in csv.DictReader(f):
                try:
                    lat = float(fila["latitud"])
                    lng = float(fila["longitud"])
                except (KeyError, TypeError, ValueError):
                    descartados += 1
                    continue
                # Sin nombre no sirve de referencia en el mapa: es lo único
                # que el agricultor va a leer.
                nombre = (fila.get("nom_estab") or "").strip()
                if not nombre:
                    descartados += 1
                    continue

                lote.append({
                    "id_inegi": (fila.get("id") or "").strip()[:20],
                    "nombre": nombre[:300],
                    "actividad": (fila.get("nombre_act") or "").strip()[:300] or None,
                    "categoria": _grupo_icono(fila.get("nombre_act")),
                    "municipio": (fila.get("municipio") or "").strip()[:120] or None,
                    "telefono": (fila.get("telefono") or "").strip()[:60] or None,
                    "www": (fila.get("www") or "").strip()[:300] or None,
                    "lat": lat, "lng": lng,
                })

                if len(lote) >= LOTE:
                    insertados += _volcar(lote)
                    lote.clear()
                    print(f"  {insertados} …", end="\r")

        if lote:
            insertados += _volcar(lote)
        # Los negocios que el DENUE ubica mal (app/gis/denue.py::
        # CORRECCIONES_DENUE): tras cada carga, o la mensual las borraría.
        aplicar_correcciones(lambda sql, p: db.session.execute(text(sql), p))
        db.session.commit()
        return insertados, descartados


def _volcar(lote: list[dict]) -> int:
    # ON CONFLICT DO NOTHING: el archivo de INEGI trae algún `id` repetido y
    # una sola colisión abortaría el lote entero.
    db.session.execute(text("""
        INSERT INTO gis.denue_negocio
            (id_inegi, nombre, actividad, categoria, municipio, telefono, www, punto)
        VALUES
            (:id_inegi, :nombre, :actividad, :categoria, :municipio, :telefono, :www,
             ST_SetSRID(ST_MakePoint(:lng, :lat), 4326))
        ON CONFLICT (id_inegi) DO NOTHING
    """), lote)
    return len(lote)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--solo-cargar", action="store_true", help="Usa el CSV ya descargado")
    ap.add_argument("--destino", default=None,
                    help="Dónde descargar (por defecto scripts/data/denue). "
                         "La tarea de Celery le pasa un temporal, ver descargar().")
    args = ap.parse_args()

    destino = Path(args.destino) if args.destino else DESTINO
    if not args.solo_cargar:
        descargar(destino)
    ruta = csv_del_conjunto(destino)
    print(f"Cargando {ruta.name} …")
    insertados, descartados = cargar(ruta)
    print(f"\nListo: {insertados} negocios cargados, {descartados} descartados "
          f"(sin nombre o sin coordenadas).")


if __name__ == "__main__":
    main()
