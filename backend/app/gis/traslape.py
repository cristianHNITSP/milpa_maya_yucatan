"""Que una parcela no se encime con otra del MISMO agricultor.

Reportado: "al trazar, que las parcelas se vean entre ellas, para validar que
no pueda trazar o dimensionar sobre una parcela que ya tracé; validación en
backend y frontend para que no se pueda bypasear".

La pantalla lo impide mientras se traza (utils/traslapeParcelas.js), pero la
regla que de verdad cuenta vive aquí: el mismo trozo de tierra en dos
parcelas se dimensionaría dos veces —dos bombas y dos cuentas de agua para el
mismo mecate— y ningún cliente, ni el móvil ni una petición a mano, puede
saltársela. Se aplica al CREAR, al REDIBUJAR el trazo, al RESTAURAR de la
papelera y antes de DIMENSIONAR (para las que ya se encimaban antes de que
existiera la regla).

Solo contra las parcelas del mismo usuario y vivas: las de otra persona no se
pueden ver (decir "se encima con la de otro" ya sería revelar dónde está), y
lo que está en la papelera no ocupa terreno hasta que se restaura.

Tocarse por el lindero NO es encimarse: dos parcelas vecinas comparten
orilla. Se tolera hasta `TOLERANCIA_M2` de área común, que absorbe el ruido
de coma flotante de dos trazos marcados sobre la misma línea.
"""
from sqlalchemy import text

from app import db

TOLERANCIA_M2 = 1.0


def traslape_con_otras(usuario_id: int, geom_wkt: str, excluir_id: int | None = None) -> dict | None:
    """La parcela viva del usuario con la que más se encima `geom_wkt`, o None.

    `{id, nombre, m2}`, con `m2` el área común en metros cuadrados.
    """
    fila = db.session.execute(text("""
        WITH nueva AS (SELECT ST_MakeValid(ST_GeomFromText(:w, 4326)) AS g)
        SELECT p.id, p.nombre,
               ST_Area(ST_Intersection(ST_MakeValid(p.geom::geometry), nueva.g)::geography) AS m2
          FROM parcelas.parcela p, nueva
         WHERE p.usuario_id = :u
           AND p.deleted_at IS NULL
           AND (CAST(:ex AS bigint) IS NULL OR p.id <> CAST(:ex AS bigint))
           AND ST_Intersects(p.geom::geometry, nueva.g)
         ORDER BY m2 DESC
         LIMIT 1
    """), {"w": geom_wkt, "u": int(usuario_id), "ex": excluir_id}).first()
    if not fila or fila.m2 is None or float(fila.m2) <= TOLERANCIA_M2:
        return None
    return {"id": int(fila.id), "nombre": fila.nombre, "m2": round(float(fila.m2), 1)}


def traslape_de_parcela(parcela) -> dict | None:
    """Lo mismo, para una parcela ya guardada (contra las demás del dueño)."""
    wkt = db.session.execute(text(
        "SELECT ST_AsText(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
        {"i": parcela.id}).scalar()
    if not wkt:
        return None
    return traslape_con_otras(parcela.usuario_id, wkt, excluir_id=parcela.id)


def mensaje_traslape(t: dict, accion: str = "trazar") -> dict:
    """El cuerpo del 409: qué parcela estorba y cuánto."""
    m2 = t["m2"]
    cuanto = f"{m2:,.0f} m²" if m2 >= 10 else f"{m2:.1f} m²"
    return {
        "error": (f"No se puede {accion} aquí: se encima {cuanto} con tu parcela "
                  f"«{t['nombre']}». Un mismo terreno no puede estar en dos parcelas; "
                  "mueve las esquinas para que solo se toquen por la orilla."),
        "codigo": "traslape",
        "parcela_id": t["id"],
        "parcela_nombre": t["nombre"],
        "traslape_m2": m2,
    }
