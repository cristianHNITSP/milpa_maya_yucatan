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

import re
import unicodedata
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request
from sqlalchemy import text

from app import db, limiter
from app.common.decorators import investigador_required
from app.panel import resumen as resumen_panel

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

# Punto por punto hasta aquí; por encima, la nube se agrega en rejilla.
# El número sale de lo que un ojo distingue: en una caja de 320x200 px, dos
# mil puntos ya se pisan unos a otros y el mil uno no aporta nada que el mil
# no dijera. Lo que sí cambia por encima es el precio: la consulta traía
# TODAS las filas, y medido con 500 000 proyectos eran 1,2 s de base de
# datos y 37 MB de JSON para dibujar una nube que se ve igual.
TOPE_PUNTOS_DISPERSION = 2000

# Rejilla de agregación: 60 columnas por 40 filas es más resolución de la
# que tiene la caja en píxeles, así que la nube conserva su forma.
REJILLA_X, REJILLA_Y = 60, 40

# Cuántos movimientos de auditoría se listan. Es la vista de "qué pasó
# hace un momento", no el log completo — ese vive en su propia pantalla.
TOPE_AUDITORIA = 10


SQL_AUDITORIA = """
        SELECT a.accion, a.tabla_afectada, a.created_at, a.datos_despues->>'seccion' AS seccion,
               -- NULLIF(...,'') porque el nombre existe pero puede estar
               -- vacío: COALESCE solo salta NULL y dejaría la fila sin
               -- autor visible, con el email a un lado sin usarse.
               COALESCE(
                   NULLIF(TRIM(CONCAT_WS(' ', u.nombre, u.apellido_paterno)), ''),
                   u.email, 'sistema'
               ) AS usuario
          FROM audit.auditoria a
          LEFT JOIN usuario u ON u.id = a.usuario_id
         WHERE TRUE{filtro}
         ORDER BY a.created_at DESC
         LIMIT :tope OFFSET :salto
    """


# ── Ámbitos de auditoría ─────────────────────────────────────────────────────
# Filtrar por ámbito se hace AQUÍ y no en el cliente. Con el filtro en el
# cliente, el servidor mandaba las últimas entradas y el navegador las repartía
# en pestañas, y eso deja de funcionar en cuanto los datos son reales: medido
# sobre la base, 323 movimientos de los que 275 son accesos. Las últimas 10 son
# 10 accesos, así que las bajas de tienda, de bomba y de parcela que SÍ existen
# no llegaban nunca a la pantalla. Subir el tope tampoco lo arregla: los accesos
# copan cualquier ventana.
#
# Con el filtro en SQL, pedir "Catálogo" trae los últimos movimientos DE
# CATÁLOGO, haya habido mil accesos entremedias o ninguno.
#
# OJO con el guion bajo: en LIKE es un COMODÍN de un carácter, no un literal.
# Escaparlo como `[_]` es sintaxis de SQL Server; Postgres lo lee al pie de la
# letra y buscaría acciones que empiecen por "CATALOGO[_]", que no existen (lo
# comprobé: tres ámbitos contaban cero teniendo movimientos de sobra). Aquí se
# escapa con barra invertida, y por eso las cadenas son crudas.
#
# Los prefijos son los mismos que traduce el cliente
# (frontend/src/pages/data/auditoria.data.js). Son dos sitios: aquí hace falta
# SQL y allí el texto legible. Si añades un ámbito, va en los dos.
AMBITOS_AUDITORIA = {
    "sesion": ("LOGIN%", "LOGOUT", "REGISTER", r"CAMBIO\_PASSWORD", r"CERRAR\_OTRAS\_SESIONES"),
    "usuarios": (r"ADMIN\_%",),
    "catalogo": (r"CATALOGO\_%",),
    "parcelas": (r"PARCELA\_%",),
    "proyectos": (r"PROYECTO\_%",),
    "reportes": (r"REPORTE\_%",),
    "navegacion": (r"SECCION\_VISTA",),
}


# Las «ventanas» de la bitácora (como las de tmux): la misma bitácora vista de otra forma.
# Van en el SERVIDOR para que cada una traiga lo suyo entero, con su total, y no solo lo
# que ya estaba cargado. Mismos criterios que el tono del cliente (`leerAccion` en
# client/src/lib/panel.js): aviso, baja o grave = pide atención.
VISTAS_AUDITORIA = {
    "atencion": (r"%EDITAR%", r"%BAJA%", r"%DESCARTAR%", r"%PURGAR%", r"%ELIMINAR%",
                 r"%TOGGLE\_ACTIVO%", "LOGIN\\_FAIL", "LOGIN\\_LOCK", "CAMBIO\\_PASSWORD",
                 "CERRAR\\_OTRAS\\_SESIONES", "CATALOGO\\_VERSION\\_RESTAURAR"),
    # Lo que cambió las reglas: el catálogo, las cuentas, los parámetros, los cultivos y los
    # métodos de riego (probar un parámetro no cambia nada: no entra).
    "cambios": (r"ADMIN\_%", r"CATALOGO\_%", r"CULTIVO\_%", r"METODO\_RIEGO\_%",
                "PARAMETRO\\_EDITAR", "PARAMETRO\\_CREAR", "PARAMETRO\\_ELIMINAR"),
}


def _condicion_vista(vista):
    """(SQL, params) de una ventana; cadena vacía = la bitácora entera. Mismo cuidado que
    `_condicion_ambito`: `vista` solo elige una llave de un diccionario cerrado."""
    patrones = VISTAS_AUDITORIA.get(vista)
    if not patrones:
        return "", {}
    trozos, params = [], {}
    for i, patron in enumerate(patrones):
        clave = "vis%d" % i
        trozos.append("a.accion LIKE :" + clave)
        params[clave] = patron
    return " AND (" + " OR ".join(trozos) + ")", params


# Buscar en TODA la bitácora (no solo en lo cargado). El texto que se lee ("eliminó una
# parcela") lo arma el cliente desde el código de la acción, así que el cliente manda también
# los CÓDIGOS cuyo texto dice lo buscado (`acciones`); aquí se cruza con eso y con quién lo
# hizo, sin importar acentos. Todo parametrizado: nada de lo que llega entra como SQL.
_QUIEN_SQL = ("lower(translate(COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.nombre, u.apellido_paterno)), ''),"
              " u.email, 'sistema'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))")
_CODIGO_ACCION = re.compile(r"^[A-Z0-9_]{1,64}$")


def _condicion_busqueda(q, acciones):
    """(SQL, params) para el texto buscado; cadena vacía = sin búsqueda."""
    q = (q or "").strip()[:80]
    if not q:
        return "", {}
    limpio = unicodedata.normalize("NFD", q.lower())
    limpio = "".join(c for c in limpio if unicodedata.category(c) != "Mn")
    patron = "%" + limpio.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    codigos = [c for c in (acciones or [])[:60] if _CODIGO_ACCION.match(c)]
    trozos = [_QUIEN_SQL + " LIKE :busq", "lower(a.accion) LIKE :busq"]
    params = {"busq": patron}
    if codigos:
        trozos.append("a.accion = ANY(:busq_acciones)")
        params["busq_acciones"] = codigos
    return " AND (" + " OR ".join(trozos) + ")", params


def _condicion_ambito(ambito):
    """(SQL, params) para acotar por ámbito. Cadena vacía = sin filtro."""
    patrones = AMBITOS_AUDITORIA.get(ambito)
    if not patrones:
        return "", {}
    # Parametrizado, nunca interpolado: `ambito` viene de la query string.
    trozos, params = [], {}
    for i, patron in enumerate(patrones):
        clave = "amb%d" % i
        trozos.append("a.accion LIKE :" + clave)
        params[clave] = patron
    return " AND (" + " OR ".join(trozos) + ")", params


def _pagina_pedida():
    """Página 1 en adelante. Ignora lo que no sea número: viene de fuera."""
    try:
        return max(1, int(request.args.get("pagina", 1)))
    except (TypeError, ValueError):
        return 1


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


# ── Filtro común de la nube ────────────────────────────────────────────────
# Un proyecto sin área o sin potencia no es un punto: sería el origen, y el
# origen tira de la recta hacia abajo como si alguien hubiera dimensionado
# cero kWp para cero hectáreas.
_DONDE_DISPERSION = """
    FROM calculos.proyecto_dimensionamiento
   WHERE deleted_at IS NULL
     AND area_ha IS NOT NULL AND potencia_fv_kwp IS NOT NULL
     AND area_ha > 0
"""


def _dispersion():
    """Nube de superficie contra potencia: (puntos, regresion, total, agregado).

    ── Por qué no se traen todas las filas ────────────────────────────────

    Antes esta consulta hacía un SELECT sin LIMIT, serializaba cada proyecto
    a JSON y se los mandaba enteros al navegador para que dibujara un punto
    por fila. Medido con 500 000 proyectos: 1,2 s solo en la base y 37 MB de
    JSON. Con cinco millones no es que tarde: no termina.

    Y era trabajo tirado. Un punto por proyecto solo se distingue mientras
    hay pocos; pasados unos miles, la nube es la misma mancha con más tinta.

    Así que por encima de TOPE_PUNTOS_DISPERSION la nube se agrega en una
    rejilla —cada celda es un punto con la media de los suyos— y por debajo
    se siguen mandando los proyectos uno a uno, con su nombre, que es lo que
    hace útil el tooltip cuando de verdad se puede señalar uno.

    ── Y la recta, en SQL ─────────────────────────────────────────────────

    `regr_slope` / `regr_intercept` / `regr_r2` son de Postgres y salen de la
    MISMA pasada que el conteo. Calcularlas en Python obligaba a tener todas
    las filas en memoria justo cuando lo que se quiere es no tenerlas. Sobre
    los datos REALES, no sobre las celdas: agregada primero, la pendiente
    sería la de las medias, que no es la misma recta.
    """
    resumen = _filas(f"""
        SELECT COUNT(*)::bigint                          AS n,
               MAX(area_ha)::float                       AS max_x,
               MAX(potencia_fv_kwp)::float               AS max_y,
               regr_slope(potencia_fv_kwp, area_ha)      AS pendiente,
               regr_intercept(potencia_fv_kwp, area_ha)  AS interseccion,
               regr_r2(potencia_fv_kwp, area_ha)         AS r2
        {_DONDE_DISPERSION}
    """)[0]

    total = int(resumen["n"] or 0)
    # Menos de tres puntos no son una recta, son una anécdota. Mismo criterio
    # que tenía _regresion_lineal, que esto sustituye.
    regresion = None
    if total >= 3 and resumen["pendiente"] is not None:
        regresion = {
            "pendiente": round(float(resumen["pendiente"]), 6),
            "interseccion": round(float(resumen["interseccion"]), 6),
            "r2": round(float(resumen["r2"] or 0.0), 4),
            "n": total,
        }

    if total <= TOPE_PUNTOS_DISPERSION:
        puntos = _filas(f"""
            SELECT area_ha::float AS x, potencia_fv_kwp::float AS y,
                   id, nombre_proyecto AS nombre
            {_DONDE_DISPERSION}
             ORDER BY area_ha
        """)
        return puntos, regresion, total, False

    # `width_bucket` reparte en celdas de igual ancho; el punto que se dibuja
    # es la MEDIA de la celda y no su centro, para que la nube no se pegue a
    # una cuadrícula visible. `nombre` dice cuántos hay porque el tooltip lo
    # enseña tal cual: un nombre de proyecto aquí sería mentira, son varios.
    puntos = _filas(
        f"""
        SELECT AVG(area_ha)::float          AS x,
               AVG(potencia_fv_kwp)::float  AS y,
               COUNT(*)::int                AS n,
               'c' || width_bucket(area_ha::float, 0, :max_x, :rx)
                   || '-' || width_bucket(potencia_fv_kwp::float, 0, :max_y, :ry) AS id,
               COUNT(*)::text || (CASE WHEN COUNT(*) = 1
                                       THEN ' proyecto' ELSE ' proyectos' END) AS nombre
        {_DONDE_DISPERSION}
         GROUP BY width_bucket(area_ha::float, 0, :max_x, :rx),
                  width_bucket(potencia_fv_kwp::float, 0, :max_y, :ry)
         ORDER BY x
        """,
        max_x=(resumen["max_x"] or 1.0), max_y=(resumen["max_y"] or 1.0),
        rx=REJILLA_X, ry=REJILLA_Y,
    )
    return puntos, regresion, total, True


def _por_pagina_auditoria():
    """Renglones por página: 10 por omisión, hasta 200 (la bitácora del panel pide muchos de una vez)."""
    try:
        return min(200, max(10, int(request.args.get("por_pagina", TOPE_AUDITORIA))))
    except (TypeError, ValueError):
        return TOPE_AUDITORIA


def _auditoria(ambito, pagina, por_pagina=TOPE_AUDITORIA, vista="todo", q="", acciones=None):
    """Una página de auditoría, más las cuentas por ámbito.

    Vive aparte de la vista de estadísticas porque se pide por separado: pasar
    de página no debe recalcular las diez agregaciones del panel (KPIs, cortes,
    tendencias, regresión), que no han cambiado.
    """
    filtro_sql, filtro_params = _condicion_ambito(ambito)
    vista_sql, vista_params = _condicion_vista(vista)
    busq_sql, busq_params = _condicion_busqueda(q, acciones)

    # Cuántas hay en cada ventana DENTRO del ámbito elegido (la barra de ventanas las enseña).
    ventanas = {}
    for clave in ("todo", *VISTAS_AUDITORIA):
        cond, params = _condicion_vista(clave)
        fila = _filas("SELECT count(*) AS n FROM audit.auditoria a LEFT JOIN usuario u ON u.id = a.usuario_id"
                      " WHERE TRUE" + filtro_sql + busq_sql + cond,  # nosec B608  # cláusulas fijas con parámetros
                      **filtro_params, **busq_params, **params)
        ventanas[clave] = fila[0]["n"] if fila else 0

    # Cuentas por ámbito sobre la tabla ENTERA, no sobre lo que se lista. Es lo
    # que hace que las píldoras digan cuánto hay DE VERDAD en vez de cuánto
    # cabía en la ventana, y que un ámbito con movimientos deje de estar
    # escondido solo porque los accesos son más recientes.
    conteos = {}
    for clave in AMBITOS_AUDITORIA:
        cond, params = _condicion_ambito(clave)
        # `cond` no interpola valores: es SINTAXIS SQL fija ("AND (a.accion
        # LIKE :amb0 OR ...)") que sale de _condicion_ambito(), que arma solo
        # placeholders sobre un diccionario cerrado (AMBITOS_AUDITORIA);
        # `clave` únicamente elige una LLAVE de ahí, nunca se mete en la
        # cadena. Los valores de verdad van parametrizados en `params`, vía
        # `text(sql)` + bind params (ver _filas). Nada de lo que llega de la
        # query string acaba dentro del SQL como texto.
        fila = _filas("SELECT count(*) AS n FROM audit.auditoria a WHERE TRUE" + cond, **params)  # nosec B608
        conteos[clave] = fila[0]["n"] if fila else 0
    total = _filas("SELECT count(*) AS n FROM audit.auditoria a")
    conteos["todo"] = total[0]["n"] if total else 0

    filas = _filas(
        SQL_AUDITORIA.format(filtro=filtro_sql + vista_sql + busq_sql),
        tope=por_pagina,
        salto=(pagina - 1) * por_pagina,
        **filtro_params, **vista_params, **busq_params,
    )
    for f in filas:
        f["created_at"] = f["created_at"].isoformat() if f["created_at"] else None

    # Los movimientos por día de los últimos 30, por ámbito: la gráfica de actividad
    # de la bitácora. Solo con la primera página (pasar de página no la cambia).
    por_dia = {}
    if pagina == 1:
        for clave in AMBITOS_AUDITORIA:
            cond, params = _condicion_ambito(clave)
            por_dia[clave] = [
                {"dia": f["dia"].isoformat(), "n": f["n"]}
                for f in _filas(
                    "SELECT date(a.created_at) AS dia, count(*) AS n FROM audit.auditoria a"  # nosec B608
                    " WHERE a.created_at >= now() - interval '30 days'" + cond +  # `cond` sale de _condicion_ambito (cláusulas fijas con parámetros)
                    " GROUP BY 1 ORDER BY 1", **params)
            ]

    return {
        "auditoria": filas,
        "auditoria_ambito": ambito,
        "auditoria_vista": vista if vista in VISTAS_AUDITORIA else "todo",
        "auditoria_ventanas": ventanas,
        "auditoria_busqueda": (q or "").strip()[:80],
        # Los códigos que existen, para que el cliente traduzca lo que se escribe («eliminó») a
        # los códigos que lo dicen (ELIMINAR…). Pocos (decenas) y solo con la primera página.
        "auditoria_acciones": ([f["accion"] for f in _filas("SELECT DISTINCT accion FROM audit.auditoria")]
                               if pagina == 1 else None),
        "auditoria_conteos": conteos,
        "auditoria_por_dia": por_dia,
        "auditoria_pagina": pagina,
        "auditoria_por_pagina": por_pagina,
    }


@panel_bp.get("/auditoria")
@limiter.limit("120 per minute")
@investigador_required
def auditoria():
    """Una página del registro, filtrada por ámbito.

    Endpoint propio y no un parámetro más de /estadisticas: cambiar de página o
    de ámbito solo necesita esta consulta, y colgarlo de la vista grande obliga
    a recalcular todos los agregados del panel en cada clic.
    """
    q = request.args.get("q", "")
    if len(q) > 80:
        return jsonify({"error": "La búsqueda es de 80 letras como mucho."}), 400
    acciones = [c for c in request.args.get("acciones", "").split(",") if c][:60]
    return jsonify(_auditoria(request.args.get("ambito", "todo"), _pagina_pedida(), _por_pagina_auditoria(),
                              request.args.get("vista", "todo"), q, acciones))


def calcular_agregados(meses: int = MESES_TENDENCIA) -> dict:
    """Todos los agregados del panel MENOS la auditoría.

    Está fuera de la ruta porque el worker la llama también: es lo que se
    precalcula y se guarda en `panel.resumen` (ver panel/resumen.py). Aquí
    dentro no se toca `request`, justo para que pueda correr sin petición.

    La auditoría se queda fuera a propósito: va paginada y por ámbito, o
    sea que cambia con cada petición, y guardar una página concreta en la
    caché sería guardar la de otro.
    """
    meses = max(1, min(36, int(meses or MESES_TENDENCIA)))
    desde = datetime.now(timezone.utc) - timedelta(days=31 * meses)

    # ── KPIs ────────────────────────────────────────────────────────────
    # Nótese `COALESCE` en las sumas: SUM sobre cero filas devuelve NULL,
    # no 0, y el panel pintaría "null kWp" en una instalación recién
    # estrenada — que es justo cuando peor sienta.
    kpis = {
        # Cuentas de VERDAD: sin los invitados. Mezclarlos inflaría la
        # cifra de usuarios con gente que solo probó una vez y nunca dejó
        # un correo — y ese número es el que se enseña como "cuánta gente
        # usa esto".
        "usuarios": _uno(
            "SELECT COUNT(*) FROM usuario WHERE deleted_at IS NULL AND NOT es_invitado"
        ),
        "usuarios_activos": _uno(
            "SELECT COUNT(*) FROM usuario "
            "WHERE deleted_at IS NULL AND activo AND NOT es_invitado"
        ),
        # ── Quién dimensionó SIN CUENTA ─────────────────────────────────
        #
        # El alcance real del sistema no son solo sus cuentas: mucha gente
        # entra, calcula su parcela y se va sin registrarse. Ese número no
        # se veía en ninguna parte y es de lo más útil que puede decir el
        # panel sobre si esto le sirve a alguien.
        #
        # Se cuentan también los CADUCADOS (`activo = false`) y no solo los
        # vivos: dimensionaron igual, y el día que la rutina nocturna los
        # desactive esta cifra no debe bajar sola. Ver `caducar_invitados`
        # en tasks.py, y por eso mismo se desactivan en vez de borrarse.
        "invitados": _uno(
            "SELECT COUNT(*) FROM usuario WHERE deleted_at IS NULL AND es_invitado"
        ),
        # Los que empezaron sin cuenta y acabaron creándola. Es la medida de
        # si el flujo de invitado sirve para algo o solo regala cálculos:
        # `adjudicado_en` solo se pone al convertir una fila de invitado en
        # cuenta (auth/routes.py::register).
        "invitados_registrados": _uno(
            "SELECT COUNT(*) FROM usuario "
            "WHERE deleted_at IS NULL AND adjudicado_en IS NOT NULL"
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
    kpis["hsp_promedio"] = float(kpis["hsp_promedio"]) if kpis["hsp_promedio"] else None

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
    dispersion, regresion, total_dispersion, agregado = _dispersion()

    return {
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
            # Cuántos proyectos hay DE VERDAD detrás de la nube, y si lo que
            # se manda son ellos o celdas de una rejilla. Sin esto la
            # pantalla no puede decir "180 celdas, 500 000 proyectos" y
            # acabaría contando los puntos que le llegaron.
            "total": total_dispersion,
            "agregado": agregado,
        },
        "generado_en": datetime.now(timezone.utc).isoformat(),
    }


@panel_bp.get("/estadisticas")
@investigador_required
def estadisticas():
    """Agregados del panel. Admin y técnico (nivel ≥ investigador).

    `?meses=` ajusta la ventana de la tendencia (1–36). Fuera de rango se
    recorta en lugar de fallar: es un parámetro de presentación, y tumbar
    la pantalla entera por un valor raro en la query sería desproporcionado.

    Los agregados salen de `panel.resumen`, que mantiene el worker. La
    auditoría se calcula aquí, en vivo: va paginada y por ámbito.
    """
    try:
        meses = int(request.args.get("meses", MESES_TENDENCIA))
    except (TypeError, ValueError):
        meses = MESES_TENDENCIA
    meses = max(1, min(36, meses))

    datos = resumen_panel.obtener(meses)

    # ── La auditoría solo si se PIDE ────────────────────────────────────
    #
    # Iba siempre, y no es barata: son varios `count(*)` sobre la tabla de
    # auditoría, uno por ámbito, más la página de filas. Se pagaban en cada
    # carga del panel aunque quien mira esté en Resumen y no llegue a abrir
    # la pestaña — que es lo normal.
    #
    # La pantalla ya la pide aparte al entrar a esa pestaña (`GET
    # /panel/auditoria`), así que aquí solo hace falta para quien la quiera
    # todo de una vez. Se conserva bajo bandera y no se quita del todo
    # porque el endpoint es público para otros consumidores.
    if request.args.get("con_auditoria") == "1":
        datos_auditoria = _auditoria(
            request.args.get("ambito", "todo"), _pagina_pedida())
        return jsonify({**datos, **datos_auditoria}), 200

    return jsonify(datos), 200
