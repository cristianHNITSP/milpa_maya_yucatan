"""
Servicio de interpolación espacial IDW (Inverse Distance Weighting).

Utiliza PostGIS (ST_Distance con geography) para obtener los N puntos más
cercanos a una coordenada y aplica IDW en Python para estimar el valor
en ese punto. No requiere GeoPandas — sólo SQLAlchemy raw SQL + PostGIS.

Datasets soportados:
  - gis.irradiacion_municipio  → irradiación solar HSP por mes
  - gis.evaporacion_municipio  → evaporación mensual (mm)
  - gis.pozo + pozo_medicion   → nivel freático estático (m)
"""

from sqlalchemy import text

from app import db
from app.data import dias_del_mes
from app.gis._helpers import FUENTE_IRRADIACION_PREFERIDA

# ── Mapeo de meses ────────────────────────────────────────────────────────────

NOMBRES_MES = {
    1: "Enero",    2: "Febrero",   3: "Marzo",
    4: "Abril",    5: "Mayo",      6: "Junio",
    7: "Julio",    8: "Agosto",    9: "Septiembre",
    10: "Octubre", 11: "Noviembre", 12: "Diciembre",
}


# ── Algoritmo IDW ────────────────────────────────────────────────────────────

# Hasta dónde se puede estirar una estación antes de que deje de hablar del
# sitio que se pregunta. Los municipios de Yucatán tienen sus centroides a
# unos 20-40 km unos de otros, así que a 60 km todavía hay dos o tres
# vecinos con algo que decir; más allá, el promedio ya no describe esa
# parcela, describe el estado entero.
#
# Sin este tope, IDW NUNCA se rendía: pedía los 6 municipios más cercanos
# sin condición de distancia, de modo que un punto en medio del Pacífico
# recibía un promedio ponderado de Yucatán y el motor lo dimensionaba tan
# tranquilo, con su bomba y su costo. Un dato de más de 60 km no es un
# respaldo prudente, es una cifra que nadie midió aquí — y de estas salen
# los litros y la bomba. Se prefiere fallar.
MAX_DISTANCIA_INTERPOLACION_M = 60_000.0


def _idw(puntos: list[tuple[float, float]], poder: int = 2) -> float | None:
    """
    Inverse Distance Weighting.

    Args:
        puntos: lista de (valor, distancia_m)
        poder: exponente de distancia (2 = estándar)

    Returns:
        Valor interpolado, o None si no hay ningún punto lo bastante cerca
        (ver `MAX_DISTANCIA_INTERPOLACION_M`) — quien llama lo convierte en
        un aviso de "no podemos calcular aquí", nunca en un número.
    """
    if not puntos:
        return None
    # Si algún punto coincide exactamente con la ubicación consultada
    for v, d in puntos:
        if d < 1.0:
            return round(v, 4)
    puntos = [(v, d) for v, d in puntos if d <= MAX_DISTANCIA_INTERPOLACION_M]
    if not puntos:
        return None
    pesos = [1.0 / (d ** poder) for _, d in puntos]
    total = sum(pesos)
    valor = sum(v * w for (v, _), w in zip(puntos, pesos)) / total
    return round(valor, 4)


# ── Interpoladores individuales ──────────────────────────────────────────────

def interpolar_irradiacion(lat: float, lon: float, mes: int, n: int = 6) -> float | None:
    """
    IDW de irradiación solar (HSP/día) para el mes indicado.
    Usa los N municipios más cercanos al punto (lat, lon).
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    # PREFIERE la fuente NASA (rutina anual, ver app/tasks.py) — sin este
    # filtro, los N-más-cercanos podían mezclar puntos de esa fuente con
    # puntos del seed (INIFAP, desactualizado), según cuál cayera más cerca
    # geográficamente, no según cuál fuente es la vigente.
    sql_preferida = text("""
        SELECT im.valor::float AS valor,
               ST_Distance(
                   ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                   im.ubicacion::geography
               ) AS dist_m
        FROM gis.irradiacion_municipio im
        JOIN gis.fuente_dato_climatico f ON f.id = im.fuente_id
        WHERE im.valor IS NOT NULL AND im.mes = :mes AND f.clave = :clave
        ORDER BY dist_m
        LIMIT :n
    """)
    rows = db.session.execute(
        sql_preferida, {"lat": lat, "lon": lon, "n": n, "mes": mes, "clave": FUENTE_IRRADIACION_PREFERIDA},
    ).fetchall()

    if not rows:
        sql_respaldo = text("""
            SELECT valor::float AS valor,
                   ST_Distance(
                       ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                       ubicacion::geography
                   ) AS dist_m
            FROM gis.irradiacion_municipio
            WHERE valor IS NOT NULL AND mes = :mes
            ORDER BY dist_m
            LIMIT :n
        """)
        rows = db.session.execute(sql_respaldo, {"lat": lat, "lon": lon, "n": n, "mes": mes}).fetchall()

    return _idw([(r.valor, r.dist_m) for r in rows])


def interpolar_evaporacion(lat: float, lon: float, mes: int, n: int = 6) -> float | None:
    """
    IDW de evaporación mensual (mm) para el mes indicado.
    Usa los N municipios más cercanos con datos de evaporación.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    sql = text("""
        SELECT valor::float AS valor,
               ST_Distance(
                   ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                   ubicacion::geography
               ) AS dist_m
        FROM gis.evaporacion_municipio
        WHERE valor IS NOT NULL AND mes = :mes
        ORDER BY dist_m
        LIMIT :n
    """)
    rows = db.session.execute(sql, {"lat": lat, "lon": lon, "n": n, "mes": mes}).fetchall()
    return _idw([(r.valor, r.dist_m) for r in rows])


def interpolar_precipitacion(lat: float, lon: float, mes: int, n: int = 6) -> float | None:
    """
    IDW de la TASA DIARIA de precipitación (mm/día) para el mes indicado.

    Igual que `interpolar_et0`: la tabla guarda la tasa, no el total del mes.
    Quien necesite el volumen del mes lo multiplica por `app.data.dias_del_mes`.
    Usa los N municipios más cercanos con datos de precipitación.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    sql = text("""
        SELECT precipitacion_mm_dia::float AS valor,
               ST_Distance(
                   ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                   m.centroide::geography
               ) AS dist_m
        FROM gis.climatologia_et0_municipio c
        JOIN gis.municipio m ON m.id = c.municipio_id
        WHERE c.precipitacion_mm_dia IS NOT NULL AND c.mes = :mes
        ORDER BY dist_m
        LIMIT :n
    """)
    rows = db.session.execute(sql, {"lat": lat, "lon": lon, "n": n, "mes": mes}).fetchall()
    return _idw([(r.valor, r.dist_m) for r in rows])


def interpolar_et0(lat: float, lon: float, mes: int, n: int = 6) -> float | None:
    """IDW de la TASA DIARIA de ET0 (mm/día) para el mes indicado.

    Devolvía el total de un mes de 30 días; ahora devuelve la tasa, que es
    lo que la tabla guarda desde que se quitó el par ×30/÷30 (ver
    `gis.models.ClimatologiaET0`). Quien necesite el volumen del mes lo
    multiplica por `app.data.dias_del_mes`.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    sql = text("""
        SELECT et0_mm_dia::float AS valor,
               ST_Distance(
                   ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                   m.centroide::geography
               ) AS dist_m
        FROM gis.climatologia_et0_municipio c
        JOIN gis.municipio m ON m.id = c.municipio_id
        WHERE c.et0_mm_dia IS NOT NULL AND c.mes = :mes
        ORDER BY dist_m
        LIMIT :n
    """)
    rows = db.session.execute(sql, {"lat": lat, "lon": lon, "n": n, "mes": mes}).fetchall()
    return _idw([(r.valor, r.dist_m) for r in rows])


def interpolar_nivel_freatico(lat: float, lon: float, n: int = 8) -> float | None:
    """
    IDW del nivel estático freático (m) usando la última medición de cada pozo.
    Usa los N pozos más cercanos con nivel estático registrado.
    """
    sql = text("""
        WITH ultima_medicion AS (
            SELECT
                pm.pozo_id,
                pm.nivel_estatico_m::float AS nivel,
                ROW_NUMBER() OVER (
                    PARTITION BY pm.pozo_id
                    ORDER BY pm.fecha_medicion DESC
                ) AS rn
            FROM gis.pozo_medicion pm
            WHERE pm.nivel_estatico_m IS NOT NULL
        ),
        pozos_con_nivel AS (
            SELECT
                u.nivel,
                ST_Distance(
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                    p.ubicacion::geography
                ) AS dist_m
            FROM gis.pozo p
            JOIN ultima_medicion u ON u.pozo_id = p.id AND u.rn = 1
            WHERE p.activo = true
        )
        SELECT nivel, dist_m
        FROM pozos_con_nivel
        ORDER BY dist_m
        LIMIT :n
    """)
    rows = db.session.execute(sql, {"lat": lat, "lon": lon, "n": n}).fetchall()
    return _idw([(r.nivel, r.dist_m) for r in rows])


# ── Consulta combinada (uso principal desde el frontend) ─────────────────────

def clima_punto(lat: float, lon: float, mes: int) -> dict:
    """
    Devuelve los cinco valores climáticos interpolados para un punto y mes dados.

    Returns:
        {
            "lat": float,
            "lon": float,
            "mes": int,
            "nombre_mes": str,
            "irradiacion_hsp": float | None,      # kWh/m²/día
            "evaporacion_mm": float | None,        # mm/mes (cubeta, mes calendario)
            "precipitacion_mm_dia": float | None,  # mm/día
            "precipitacion_mm": float | None,      # mm/mes = tasa × días reales
            "et0_mm_dia": float | None,            # mm/día
            "et0_mm": float | None,                # mm/mes = tasa × días reales
            "dias_mes": int,
            "nivel_freatico_m": float | None,      # metros de profundidad
        }

    ET0 y precipitación se guardan como TASA DIARIA desde que se quitó el par
    ×30/÷30. Aquí se devuelven las dos formas: la tasa, que es el dato, y el
    total del mes con los días REALES del calendario —no 30— para quien lo
    presente en mm/mes. Febrero ya no sale inflado un 7 %.
    """
    dias = dias_del_mes(mes)
    et0_dia = interpolar_et0(lat, lon, mes)
    prec_dia = interpolar_precipitacion(lat, lon, mes)
    return {
        "lat": lat,
        "lon": lon,
        "mes": mes,
        "nombre_mes": NOMBRES_MES.get(mes, ""),
        "dias_mes": dias,
        "irradiacion_hsp": interpolar_irradiacion(lat, lon, mes),
        "evaporacion_mm": interpolar_evaporacion(lat, lon, mes),
        "precipitacion_mm_dia": prec_dia,
        "precipitacion_mm": None if prec_dia is None else round(prec_dia * dias, 2),
        "et0_mm_dia": et0_dia,
        "et0_mm": None if et0_dia is None else round(et0_dia * dias, 2),
        "nivel_freatico_m": interpolar_nivel_freatico(lat, lon),
    }


# ── Helpers para capas GeoJSON (visualización en mapa) ───────────────────────

def layer_irradiacion_geojson(mes: int) -> dict:
    """
    Devuelve un GeoJSON FeatureCollection con un punto por municipio
    y el valor de irradiación HSP para el mes indicado.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    sql = text("""
        SELECT
            m.nomgeo,
            m.cvegeo,
            i.valor::float        AS valor_hsp,
            ST_AsGeoJSON(i.ubicacion)::json AS geom
        FROM gis.irradiacion_municipio i
        JOIN gis.municipio m ON m.id = i.municipio_id
        WHERE i.valor IS NOT NULL AND i.mes = :mes
        ORDER BY m.nomgeo
    """)
    rows = db.session.execute(sql, {"mes": mes}).fetchall()

    features = [
        {
            "type": "Feature",
            "geometry": r.geom,
            "properties": {
                "nomgeo": r.nomgeo,
                "cvegeo": r.cvegeo,
                "valor_hsp": r.valor_hsp,
                "mes": mes,
                "nombre_mes": NOMBRES_MES.get(mes, ""),
            },
        }
        for r in rows
    ]
    return {"type": "FeatureCollection", "features": features}


def layer_pozos_geojson() -> dict:
    """
    Devuelve un GeoJSON FeatureCollection con todos los pozos activos.
    Incluye el último nivel estático registrado.
    """
    sql = text("""
        SELECT
            p.id,
            p.localidad,
            p.tipo,
            p.numero_externo,
            m.nomgeo AS municipio,
            pm.nivel_estatico_m::float AS nivel_m,
            pm.fecha_medicion::text    AS fecha_medicion,
            ST_AsGeoJSON(p.ubicacion)::json AS geom
        FROM gis.pozo p
        LEFT JOIN gis.municipio m ON m.id = p.municipio_id
        LEFT JOIN LATERAL (
            SELECT nivel_estatico_m, fecha_medicion
            FROM gis.pozo_medicion
            WHERE pozo_id = p.id
              AND nivel_estatico_m IS NOT NULL
            ORDER BY fecha_medicion DESC
            LIMIT 1
        ) pm ON true
        WHERE p.activo = true
        ORDER BY p.id
    """)
    rows = db.session.execute(sql).fetchall()

    features = [
        {
            "type": "Feature",
            "geometry": r.geom,
            "properties": {
                "id": r.id,
                "localidad": r.localidad,
                "tipo": r.tipo,
                "numero_externo": r.numero_externo,
                "municipio": r.municipio,
                "nivel_freatico_m": r.nivel_m,
                "fecha_medicion": r.fecha_medicion,
            },
        }
        for r in rows
    ]
    return {"type": "FeatureCollection", "features": features}
