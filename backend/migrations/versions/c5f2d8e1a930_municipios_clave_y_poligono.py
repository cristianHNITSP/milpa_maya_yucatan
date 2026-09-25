"""Clave INEGI y polígono de cada municipio, en la fila de SU nombre.

Revision ID: c5f2d8e1a930
Revises: b3e7a1c9d052
Create Date: 2026-09-24

── El fallo ──────────────────────────────────────────────────────────────
En `gis.municipio`, 28 de las 106 filas tenían la clave INEGI (`cvegeo`) de
OTRO municipio. `nomgeo` y `centroide` iban bien entre sí (el seed los metió
juntos), pero la clave se emparejó por posición entre dos listas ordenadas
con distinto criterio para los acentos: "Mérida" y "Mocochá" se cruzaron,
"Muna" y "Muxupip", "Dzitás" y "Quintana Roo"… Después
`scripts/cargar_limites_municipales.py` cargó cada polígono por CLAVE —bien—
y dejó el polígono de Mérida en la fila que se llama "Mocochá".

Consecuencia medida: el centro de Mérida caía "en Mocochá"; las parcelas de
Mérida resueltas por geometría se guardaron como Mocochá (11 en la base de
desarrollo); `/api/gis/municipio-en` devolvía Mocochá para Mérida.

── El arreglo ────────────────────────────────────────────────────────────
Se mueven la clave y el polígono a la fila cuyo NOMBRE es el de INEGI para
ese polígono (Marco Geoestadístico 2020, `scripts/recursos/
municipios_yucatan.geojson`, ya en el repo). Se mueve esto y no el nombre
porque todo el clima (NASA POWER, CHIRPS, ET0) se cargó desde el
`centroide` y cuelga del `id`: así nombre, centroide, clima, clave y
polígono de cada fila vuelven a ser del mismo municipio sin tocar una sola
fila de clima.

Luego se recalcula el municipio de cada parcela por su centroide (la
geometría manda: si se asignó por nombre ya coincidía, y si se asignó por
polígono estaba mal).
"""
import json
import unicodedata
from pathlib import Path

from alembic import op
import sqlalchemy as sa

revision = "c5f2d8e1a930"
down_revision = "b3e7a1c9d052"
branch_labels = None
depends_on = None

GEOJSON = Path(__file__).resolve().parents[2] / "scripts" / "recursos" / "municipios_yucatan.geojson"


def _norm(nombre: str) -> str:
    sin_acentos = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    return " ".join(sin_acentos.lower().split())


def upgrade():
    con = op.get_bind()
    features = json.loads(GEOJSON.read_text())["features"]
    filas = {
        _norm(nomgeo): id_
        for id_, nomgeo in con.execute(sa.text("SELECT id, nomgeo FROM gis.municipio"))
    }
    faltan = [f["properties"]["NOMGEO"] for f in features if _norm(f["properties"]["NOMGEO"]) not in filas]
    if faltan:
        raise RuntimeError(f"Municipios de INEGI sin fila por nombre: {faltan}")

    # La clave es única: primero se aparta, luego se pone la buena.
    con.execute(sa.text("UPDATE gis.municipio SET cvegeo = 'tmp' || id"))
    for f in features:
        p = f["properties"]
        con.execute(
            sa.text("""
                UPDATE gis.municipio
                   SET cvegeo = :cvegeo,
                       cve_mun = :cve_mun,
                       geom = ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326))
                 WHERE id = :id
            """),
            {
                "cvegeo": p["CVEGEO"],
                "cve_mun": int(p["CVE_MUN"]),
                "geom": json.dumps(f["geometry"]),
                "id": filas[_norm(p["NOMGEO"])],
            },
        )

    # Las parcelas, al municipio que de verdad contiene su centroide.
    con.execute(sa.text("""
        UPDATE parcelas.parcela p
           SET municipio_id = m.id
          FROM gis.municipio m
         WHERE p.centroide IS NOT NULL
           AND ST_Contains(m.geom, p.centroide)
           AND p.municipio_id IS DISTINCT FROM m.id
    """))


def downgrade():
    # Volver a cruzar las claves no tiene sentido: el estado anterior era el
    # error. Se deja sin efecto a propósito.
    pass
