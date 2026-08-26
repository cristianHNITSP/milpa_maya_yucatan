"""
Agregados del panel de administración — SIMDES.

Un solo endpoint que devuelve TODO lo que pinta el panel. La alternativa
—un endpoint por tarjeta— haría ocho peticiones para dibujar una pantalla,
cada una con su handshake, su verificación de JWT y su viaje a Postgres, y
además dejaría la pantalla en estados incoherentes mientras unas responden
y otras no (los KPIs de una carga y las gráficas de otra).

Todo es `COUNT`/`SUM`/`GROUP BY` sobre tablas que ya tienen los datos: aquí
no se guarda nada ni se calcula nada que no se pueda recomputar. Por eso es
GET puro y se puede cachear sin miedo.

Regla que atraviesa el archivo: **`deleted_at IS NULL` en todo**. Un panel
que cuenta lo borrado miente, y miente hacia arriba, que es la dirección
que nadie audita.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request
from sqlalchemy import text

from app import db
from app.common.decorators import investigador_required

panel_bp = Blueprint("panel", __name__)

# Cuántos meses cubre la serie de tendencia. 12 para que se vea el ciclo
# agrícola completo: en Yucatán la temporada de secas y la de lluvias
# cambian por completo la demanda, y una ventana más corta las confunde
# con una tendencia de uso de la plataforma.
MESES_TENDENCIA = 12

# Tope de filas en los cortes por categoría. Sin él, "parcelas por
# municipio" devolvería los 106 municipios de Yucatán y la gráfica de
# barras sería ilegible; el resto se agrupa en "Otros" para que la suma
# siga cuadrando con el KPI.
TOPE_CATEGORIAS = 8

# Cuántos movimientos de auditoría se listan. Es la vista de "qué pasó
# hace un momento", no el log completo — ese vive en su propia pantalla.
TOPE_AUDITORIA = 12


def _filas(sql: str, **params) -> list[dict]:
    """Ejecuta y devuelve dicts. SQL directo y no ORM a propósito: son
    agregaciones puras, y expresarlas con el ORM obligaría a traer las
    filas a Python para contarlas ahí (justo lo que Postgres hace mejor)."""
    return [dict(f._mapping) for f in db.session.execute(text(sql), params)]


def _uno(sql: str, **params):
    return db.session.execute(text(sql), params).scalar()


def _con_otros(filas: list[dict], clave: str, valor: str = "cantidad") -> list[dict]:
    """Deja las TOPE_CATEGORIAS primeras y suma el resto en 'Otros'.

    Se hace en Python y no con un `LIMIT` en SQL porque el `LIMIT` tiraría
    la cola en silencio: la gráfica sumaría menos que el KPI de al lado y
    no habría forma de saber por qué. Aquí la cola sigue estando, agrupada.
    """
    if len(filas) <= TOPE_CATEGORIAS:
        return filas
    cabeza = filas[:TOPE_CATEGORIAS]
    resto = sum(f[valor] or 0 for f in filas[TOPE_CATEGORIAS:])
    if resto:
        cabeza.append({clave: f"Otros ({len(filas) - TOPE_CATEGORIAS})", valor: resto})
    return cabeza


def _serie_meses(filas: list[dict], meses: int) -> list[dict]:
    """Rellena los meses sin datos con cero.

    Sin esto, una gráfica de tendencia con huecos une marzo con junio por
    una recta y aparenta un crecimiento sostenido que nunca ocurrió. El
    mes vacío es un dato ('no hubo altas'), no una ausencia de dato.
    """
    por_mes = {f["mes"]: f["cantidad"] for f in filas}
    hoy = datetime.now(timezone.utc).replace(day=1)
    salida = []
    for i in range(meses - 1, -1, -1):
        # Retroceder i meses sin dateutil: se calcula sobre el total de
        # meses transcurridos para no encadenar restas de 30 días, que
        # desplazan el mes en febrero y en los de 31.
        total = hoy.year * 12 + (hoy.month - 1) - i
        etiqueta = f"{total // 12:04d}-{total % 12 + 1:02d}"
        salida.append({"mes": etiqueta, "cantidad": por_mes.get(etiqueta, 0)})
    return salida


def _regresion_lineal(puntos: list[tuple[float, float]]) -> dict | None:
    """Mínimos cuadrados ordinarios, a mano.

    Sin scipy: son cuatro sumatorias y meter una dependencia de 30 MB para
    esto no se justifica. Devuelve None cuando la recta no significaría
    nada —menos de 3 puntos, o todas las x iguales (pendiente infinita)—
    en vez de un número que el panel dibujaría como si fuera un hallazgo.
    """
    n = len(puntos)
    if n < 3:
        return None
    sx = sum(p[0] for p in puntos)
    sy = sum(p[1] for p in puntos)
    sxx = sum(p[0] * p[0] for p in puntos)
    sxy = sum(p[0] * p[1] for p in puntos)
    syy = sum(p[1] * p[1] for p in puntos)
    denom = n * sxx - sx * sx
    if abs(denom) < 1e-12:
        return None
    pendiente = (n * sxy - sx * sy) / denom
    interseccion = (sy - pendiente * sx) / n
    # r²: cuánto de la variación explica la recta. Se devuelve SIEMPRE
    # junto a la pendiente para que la UI pueda decir "esta recta no
    # explica nada" en vez de presentarla como una relación establecida.
    var_y = n * syy - sy * sy
    r2 = ((n * sxy - sx * sy) ** 2) / (denom * var_y) if abs(var_y) > 1e-12 else 0.0
    return {
        "pendiente": round(pendiente, 6),
        "interseccion": round(interseccion, 6),
        "r2": round(r2, 4),
        "n": n,
    }


@panel_bp.get("/estadisticas")
@investigador_required
def estadisticas():
    """Agregados del panel. Admin y técnico (nivel ≥ investigador).

    `?meses=` ajusta la ventana de la tendencia (1–36). Fuera de rango se
    recorta en lugar de fallar: es un parámetro de presentación, y tumbar
    la pantalla entera por un valor raro en la query sería desproporcionado.
    """
    try:
        meses = int(request.args.get("meses", MESES_TENDENCIA))
    except (TypeError, ValueError):
        meses = MESES_TENDENCIA
    meses = max(1, min(36, meses))
    desde = datetime.now(timezone.utc) - timedelta(days=31 * meses)

    # ── KPIs ────────────────────────────────────────────────────────────
    # Nótese `COALESCE` en las sumas: SUM sobre cero filas devuelve NULL,
    # no 0, y el panel pintaría "null kWp" en una instalación recién
    # estrenada — que es justo cuando peor sienta.
    kpis = {
        "usuarios": _uno("SELECT COUNT(*) FROM usuario WHERE deleted_at IS NULL"),
        "usuarios_activos": _uno(
            "SELECT COUNT(*) FROM usuario WHERE deleted_at IS NULL AND activo"
        ),
        "parcelas": _uno("SELECT COUNT(*) FROM parcelas.parcela WHERE deleted_at IS NULL"),
        "proyectos": _uno(
            "SELECT COUNT(*) FROM calculos.proyecto_dimensionamiento WHERE deleted_at IS NULL"
        ),
        "reportes": _uno("SELECT COUNT(*) FROM reportes.reporte"),
        "superficie_ha": float(
            _uno(
                "SELECT COALESCE(SUM(area_m2), 0) / 10000.0 FROM parcelas.parcela "
                "WHERE deleted_at IS NULL"
            )
            or 0
        ),
        "potencia_fv_kwp": float(
            _uno(
                "SELECT COALESCE(SUM(potencia_fv_kwp), 0) "
                "FROM calculos.proyecto_dimensionamiento WHERE deleted_at IS NULL"
            )
            or 0
        ),
        "inversion_mxn": float(
            _uno(
                "SELECT COALESCE(SUM(costo_total_mxn), 0) "
                "FROM calculos.proyecto_dimensionamiento WHERE deleted_at IS NULL"
            )
            or 0
        ),
        "hsp_promedio": _uno(
            "SELECT ROUND(AVG(hsp_promedio), 2) "
            "FROM calculos.proyecto_dimensionamiento "
            "WHERE deleted_at IS NULL AND hsp_promedio IS NOT NULL"
        ),
        # ET0 de la región: promedio ponderado por dónde hay parcelas, no
        # sobre los 106 municipios del estado. Un promedio estatal incluiría
        # la costa y el oriente, donde no trabaja nadie de esta plataforma, y
        # daría un número que no describe a ningún usuario.
        "et0_region": _uno("""
            SELECT ROUND(AVG(m.et0_anual)::numeric, 2)
              FROM gis.municipio m
             WHERE m.et0_anual IS NOT NULL
               AND EXISTS (SELECT 1 FROM parcelas.parcela p
                            WHERE p.municipio_id = m.id AND p.deleted_at IS NULL)
        """),
        "catalogo": {
            "bombas": _uno("SELECT COUNT(*) FROM catalogo.bomba WHERE deleted_at IS NULL"),
            "paneles": _uno(
                "SELECT COUNT(*) FROM catalogo.panel_solar WHERE deleted_at IS NULL"
            ),
            "controladores": _uno(
                "SELECT COUNT(*) FROM catalogo.controlador WHERE deleted_at IS NULL"
            ),
        },
    }
    # Decimal → float: jsonify no serializa Decimal y devolvería un 500 en
    # cuanto hubiera un solo proyecto con HSP.
    for clave in ("hsp_promedio", "et0_region"):
        kpis[clave] = float(kpis[clave]) if kpis[clave] is not None else None

    # ── Cortes por categoría (barras y pastel) ──────────────────────────
    proyectos_por_estado = _filas("""
        SELECT estado_proyecto AS estado, COUNT(*) AS cantidad
          FROM calculos.proyecto_dimensionamiento
         WHERE deleted_at IS NULL
         GROUP BY estado_proyecto
         ORDER BY cantidad DESC
    """)

    # LEFT JOIN y no INNER: una parcela sin cultivo asignado existe y debe
    # contarse. Con INNER desaparecería del corte y la gráfica sumaría
    # menos que el KPI de parcelas, sin explicación visible.
    por_cultivo = _filas("""
        SELECT COALESCE(c.nombre, 'Sin cultivo') AS cultivo, COUNT(*) AS cantidad
          FROM parcelas.parcela p
          LEFT JOIN parcelas.cultivo c ON c.id = p.cultivo_id
         WHERE p.deleted_at IS NULL
         GROUP BY 1
         ORDER BY cantidad DESC
    """)

    por_municipio = _filas("""
        SELECT COALESCE(m.nomgeo, 'Sin municipio') AS municipio, COUNT(*) AS cantidad
          FROM parcelas.parcela p
          LEFT JOIN gis.municipio m ON m.id = p.municipio_id
         WHERE p.deleted_at IS NULL
         GROUP BY 1
         ORDER BY cantidad DESC
    """)

    por_rol = _filas("""
        SELECT r.nombre AS rol, COUNT(DISTINCT u.id) AS cantidad
          FROM usuario u
          JOIN usuario_rol ur ON ur.usuario_id = u.id
          JOIN rol r ON r.id = ur.rol_id
         WHERE u.deleted_at IS NULL
         GROUP BY r.nombre
         ORDER BY cantidad DESC
    """)

    # ── Tendencias ──────────────────────────────────────────────────────
    # `to_char(created_at, 'YYYY-MM')` y no EXTRACT: agrupar por año y mes
    # por separado obliga a recomponer la etiqueta en Python y a ordenar
    # por dos columnas; en texto ISO el orden lexicográfico ya es el
    # cronológico.
    altas_parcelas = _serie_meses(_filas("""
        SELECT to_char(created_at, 'YYYY-MM') AS mes, COUNT(*) AS cantidad
          FROM parcelas.parcela
         WHERE deleted_at IS NULL AND created_at >= :desde
         GROUP BY 1 ORDER BY 1
    """, desde=desde), meses)

    altas_proyectos = _serie_meses(_filas("""
        SELECT to_char(created_at, 'YYYY-MM') AS mes, COUNT(*) AS cantidad
          FROM calculos.proyecto_dimensionamiento
         WHERE deleted_at IS NULL AND created_at >= :desde
         GROUP BY 1 ORDER BY 1
    """, desde=desde), meses)

    # ── Regresión: superficie vs. potencia propuesta ────────────────────
    # La relación que el técnico quiere ver de un vistazo: cuántos kWp
    # acaba pidiendo cada hectárea. La pendiente es kWp/ha y sirve para
    # detectar un dimensionamiento que se sale de la nube.
    dispersion = _filas("""
        SELECT area_ha::float AS x, potencia_fv_kwp::float AS y,
               id, nombre_proyecto AS nombre
          FROM calculos.proyecto_dimensionamiento
         WHERE deleted_at IS NULL
           AND area_ha IS NOT NULL AND potencia_fv_kwp IS NOT NULL
           AND area_ha > 0
         ORDER BY area_ha
    """)
    regresion = _regresion_lineal([(f["x"], f["y"]) for f in dispersion])

    auditoria = _filas("""
        SELECT a.accion, a.tabla_afectada, a.created_at,
               -- NULLIF(...,'') porque el nombre existe pero puede estar
               -- vacío: COALESCE solo salta NULL y dejaría la fila sin
               -- autor visible, con el email a un lado sin usarse.
               COALESCE(
                   NULLIF(TRIM(CONCAT_WS(' ', u.nombre, u.apellido_paterno)), ''),
                   u.email, 'sistema'
               ) AS usuario
          FROM audit.auditoria a
          LEFT JOIN usuario u ON u.id = a.usuario_id
         ORDER BY a.created_at DESC
         LIMIT :tope
    """, tope=TOPE_AUDITORIA)
    for f in auditoria:
        f["created_at"] = f["created_at"].isoformat() if f["created_at"] else None

    return jsonify({
        "kpis": kpis,
        "proyectos_por_estado": proyectos_por_estado,
        "por_cultivo": _con_otros(por_cultivo, "cultivo"),
        "por_municipio": _con_otros(por_municipio, "municipio"),
        "por_rol": por_rol,
        "tendencias": {
            "meses": meses,
            "parcelas": altas_parcelas,
            "proyectos": altas_proyectos,
        },
        "dispersion_area_potencia": {
            "puntos": dispersion,
            "regresion": regresion,
        },
        "auditoria": auditoria,
        "generado_en": datetime.now(timezone.utc).isoformat(),
    }), 200
