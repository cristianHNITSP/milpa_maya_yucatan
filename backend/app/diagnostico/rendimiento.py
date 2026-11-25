"""Rendimiento del cliente: validación del lote, guardado y lectura (resumen, historial, crudo).

El cliente (client/src/lib/telemetria.js) manda cada ~45 s un lote con hasta unas decenas de muestras y, por
sesión, el aparato completo. Todo vive en `audit` (el volumen de la base sobrevive a los despliegues).

Reglas de este módulo:
  * Público (también invitados y sin sesión), así que NADA se confía: cada campo se valida contra un esquema
    cerrado, las claves desconocidas se descartan y los textos van topados.
  * PARCIAL a propósito: un campo inválido se descarta y se anota en `_invalidos` de esa muestra; nunca se
    rechaza el lote entero por un campo. Un dato que el navegador no da llega como
    `{"fuente": "desconocido", "motivo": "..."}` y se guarda tal cual (un faltante no es un cero).
  * Sin datos personales: el esquema no tiene sitio para coordenadas, cuentas, correos ni nombres.
"""
import json
import math
import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app import db

# ── Topes ────────────────────────────────────────────────────────────────────
MAX_CUERPO = 64 * 1024        # bytes
MAX_MUESTRAS = 12             # por lote (el cliente manda a lo más LOTE_MAX = 12; más es abuso)
MAX_FILAS_SESION = 600        # una sesión real son ~6 muestras/min: 600 ≈ 1.6 h activas; más no se guarda
MAX_FILAS_DIA = 200_000       # tope global diario: llenar la base desde fuera topa aquí (responde 204 sin guardar)
MAX_RANGO_DIAS = 92           # lecturas: rango máximo
VERSION_RE = re.compile(r"^[\w.+-]{1,40}$")
MERIDA = ZoneInfo("America/Merida")
RETENCION_MUESTRAS_DIAS = 90  # crudo
RETENCION_FALLOS_DIAS = 180   # historial de errores
SESION_RE = re.compile(r"^[A-Za-z0-9_-]{8,40}$")

# Tipos de hoja del esquema
N, B, S, LS, LN, DS = "n", "b", "s", "ls", "ln", "ds"
_MAL = object()


def limpio(s):
    """Sin NUL ni sustitutos sueltos: PostgreSQL los rechaza (en texto y en jsonb) y el INSERT entero fallaba."""
    return s.replace("\x00", "").encode("utf-8", "replace").decode("utf-8")


def _texto(v, tope):
    return limpio(v[:tope]).replace("\n", " ").replace("\r", " ") if isinstance(v, str) else _MAL


def _numero(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or abs(v) > 1e12:
        return _MAL
    return round(v, 4) if isinstance(v, float) else v


def _hoja(v, tipo):
    if tipo == N:
        return _numero(v)
    if tipo == B:
        return v if isinstance(v, bool) else _MAL
    if tipo == S:
        return _texto(v, 160)
    if tipo == LS:
        if not isinstance(v, list):
            return _MAL
        return [x for x in (_texto(i, 80) for i in v[:40]) if x is not _MAL]
    if tipo == LN:
        if not isinstance(v, list):
            return _MAL
        return [x for x in (_numero(i) for i in v[:4]) if x is not _MAL]
    if tipo == DS:  # diccionario texto → texto (los motivos de lo que no se pudo leer)
        if not isinstance(v, dict):
            return _MAL
        return {str(k)[:40]: str(x)[:120] for k, x in list(v.items())[:30]}
    return _MAL


def _desconocido(v):
    """`{fuente: 'desconocido', motivo}`: el dato no existe en este navegador. Vale para cualquier hoja o grupo."""
    if isinstance(v, dict) and v.get("fuente") == "desconocido":
        return {"fuente": "desconocido", "motivo": str(v.get("motivo", ""))[:120]}
    return None


def limpiar(valor, esquema, ruta, invalidos):
    """Devuelve el valor limpio, o _MAL. `esquema` es un tipo de hoja o un dict (grupo) de claves permitidas."""
    marca = _desconocido(valor)
    if marca is not None:
        return marca
    if isinstance(esquema, dict):
        if not isinstance(valor, dict):
            invalidos.append(ruta)
            return _MAL
        salida = {}
        for clave, sub in esquema.items():
            if clave not in valor:
                continue
            v = limpiar(valor[clave], sub, f"{ruta}.{clave}" if ruta else clave, invalidos)
            if v is not _MAL:
                salida[clave] = v
        return salida
    if esquema == "lienzos":  # lista de {c, w, h}
        if not isinstance(valor, list):
            invalidos.append(ruta)
            return _MAL
        return [x for x in (limpiar(i, {"c": S, "w": N, "h": N}, ruta, invalidos) for i in valor[:8]) if x is not _MAL]
    v = _hoja(valor, esquema)
    if v is _MAL:
        invalidos.append(ruta)
    return v


# ── Esquema de la muestra (espejo de client/src/lib/telemetria.js → armarMuestra) ──
ESQUEMA_MUESTRA = {
    "t": N, "ruta": S,
    "mapa": {"z": N, "incl": N, "rumbo": N, "base": S, "en3d": B, "capas": LS, "moviendo": B, "teselasListas": B,
             "modo": S, "motivo": S, "teselasCargando": N},  # modo/motivo/teselasCargando: el mapa básico (Leaflet, sin WebGL)
    "tres": {"llamadas": N, "triangulos": N, "triMax": N, "geometrias": N, "texturas": N},
    "arboles": {"dibujados": N, "techo": N, "permitidos": N, "raleo": N, "preset": S, "lod": N},
    "cuadros": {"n": N, "fps": N, "medMs": N, "p95Ms": N, "maxMs": N, "metaHz": N},
    "carga": {"cpuMs": N, "gpuMs": N, "presupuestoMs": N, "cpuPct": N, "cpuPctP95": N, "gpuPct": N, "gpuPctP95": N},
    "gobierno": {"holgura": N, "detalle": N, "ritmo": N, "escala": N, "arboles": N, "automatico": B,
                 "decision": S, "cambios": N, "cambiosPor": S},
    "resolucion": {"dprAparato": N, "dprMapa": N, "dprMapaMin": N, "bajaPct": N, "bajaMaxPct": N,
                   "escalaMovimiento": N, "lienzoCss": LN, "lienzoPx": LN, "pantallaFisica": LN,
                   "viewport": LN, "lienzos": "lienzos"},
    "hilo": {"largas": N, "largasMaxMs": N, "largasPct": N, "loaf": N, "loafMaxMs": N, "loafPct": N},
    "memoria": {"usadoMB": N, "limiteMB": N},
    "sistema": {"presion": S, "perdidas": N, "visibleS": N,
                "bateria": {"nivel": N, "carga": B},
                "red": {"tipo": S, "rtt": N, "bajada": N, "ahorro": B}},
    "trabajo": {"workers": S},
    "salud": {"generadas": N, "perdidas": N, "fallidos": N, "ultimoCodigo": N, "enCola": N,
              "errores": LS, "desconocidos": DS},
}

# El aparato (equipo): grupos permitidos; adentro, un saneado genérico (profundidad y tamaños topados).
GRUPOS_EQUIPO = ("sistema", "navegador", "aparato", "ram", "cpu", "gpu", "webgpu", "vram", "pantalla",
                 "almacenamiento", "red", "energia", "preferencias", "app", "salud")


def _generico(v, profundidad=0):
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        n = _numero(v)
        return None if n is _MAL else n
    if isinstance(v, str):
        return limpio(v[:200]).replace("\n", " ")
    if profundidad >= 4:
        return None
    if isinstance(v, list):
        return [_generico(x, profundidad + 1) for x in v[:60]]
    if isinstance(v, dict):
        return {limpio(str(k)[:48]): _generico(x, profundidad + 1) for k, x in list(v.items())[:48]}
    return None


def limpiar_equipo(equipo):
    if not isinstance(equipo, dict):
        return None
    limpio = {g: _generico(equipo[g]) for g in GRUPOS_EQUIPO if g in equipo}
    return limpio or None


def limpiar_muestra(m):
    invalidos = []
    if not isinstance(m, dict):
        return None
    limpia = limpiar(m, ESQUEMA_MUESTRA, "", invalidos)
    if limpia is _MAL or not limpia:
        return None
    if invalidos:
        limpia["_invalidos"] = invalidos[:12]
    return limpia


def validar_lote(datos):
    """(lote_limpio, motivo_de_rechazo). El lote se rechaza solo si NO se puede atribuir o NO trae nada;
    lo inválido DENTRO de una muestra se descarta campo por campo."""
    if not isinstance(datos, dict):
        return None, "cuerpo no es un objeto"
    sesion = datos.get("sesion")
    if not isinstance(sesion, str) or not SESION_RE.match(sesion):
        return None, "sesion inválida"
    muestras = datos.get("muestras")
    if not isinstance(muestras, list):
        return None, "muestras no es una lista"
    if len(muestras) > MAX_MUESTRAS:
        return None, f"más de {MAX_MUESTRAS} muestras"
    equipo = limpiar_equipo(datos.get("equipo"))
    limpias = [x for x in (limpiar_muestra(m) for m in muestras) if x is not None]
    if not limpias and equipo is None:
        return None, "ninguna muestra válida ni equipo"
    def corto(clave, tope):
        v = datos.get(clave)
        return limpio(v[:tope]) if isinstance(v, str) and v else None
    version = datos.get("version")
    return {
        "sesion": sesion, "version": version if isinstance(version, str) and VERSION_RE.match(version) else None, "plataforma": corto("plataforma", 40),
        "navegador": corto("navegador", 40), "modelo": corto("modelo", 80),
        "equipo": equipo, "muestras": limpias, "descartadas": len(muestras) - len(limpias),
    }, None


def hay_cupo(sesion):
    """(True, None) si se puede guardar; si no, (False, motivo). Topes contra llenar la base desde fuera: por sesión
    (el id lo elige quien manda) y global del día. Consultas por índice (sesion, creado_en): baratas."""
    por_sesion = db.session.execute(text("SELECT count(*) FROM audit.rendimiento_cliente WHERE sesion = :s"),
                                    {"s": sesion}).scalar()
    if por_sesion >= MAX_FILAS_SESION:
        return False, "sesion llena"
    hoy = datetime.now(MERIDA).replace(hour=0, minute=0, second=0, microsecond=0)
    del_dia = db.session.execute(text("SELECT count(*) FROM audit.rendimiento_cliente WHERE creado_en >= :h"),
                                 {"h": hoy}).scalar()
    if del_dia >= MAX_FILAS_DIA:
        return False, "tope diario"
    return True, None


def guardar_lote(lote):
    base = {k: lote[k] for k in ("sesion", "version", "plataforma", "navegador", "modelo")}
    if lote["equipo"] is not None:
        db.session.execute(text(
            "INSERT INTO audit.rendimiento_cliente (sesion, version, plataforma, navegador, modelo, equipo) "
            "VALUES (:sesion, :version, :plataforma, :navegador, :modelo, CAST(:equipo AS jsonb)) "
            "ON CONFLICT (sesion) WHERE muestra IS NULL DO UPDATE SET equipo = EXCLUDED.equipo, "
            "version = EXCLUDED.version, modelo = EXCLUDED.modelo"),
            {**base, "equipo": json.dumps(lote["equipo"], ensure_ascii=False)})
    if lote["muestras"]:
        db.session.execute(text(
            "INSERT INTO audit.rendimiento_cliente (sesion, version, plataforma, navegador, modelo, muestra) "
            "VALUES (:sesion, :version, :plataforma, :navegador, :modelo, CAST(:muestra AS jsonb))"),
            [{**base, "muestra": json.dumps(m, ensure_ascii=False)} for m in lote["muestras"]])
    db.session.commit()


# ── Lectura ──────────────────────────────────────────────────────────────────
def _num(*ruta, col="muestra"):
    """SQL: el número en `muestra #> ruta`, o NULL si falta o es un `{fuente: 'desconocido'}` (un faltante no es cero).
    Las rutas son constantes de este archivo, nunca texto del usuario."""
    r = "{" + ",".join(str(p) for p in ruta) + "}"
    return f"(CASE WHEN jsonb_typeof({col} #> '{r}') = 'number' THEN ({col} #>> '{r}')::float END)"


def _dato(grupo, clave):
    """SQL: `valor` de un dato del equipo `{valor, fuente}` (NULL si es desconocido)."""
    return f"(h.equipo #>> '{{{grupo},{clave},valor}}')"


def _pct(p, expr):
    return f"percentile_cont({p}) WITHIN GROUP (ORDER BY {expr})"


FPS = _num("cuadros", "fps")


def _agregado_diario(origen="audit.rendimiento_cliente", extra=""):
    """SELECT con las columnas de `audit.rendimiento_diario` (el mismo cálculo la llena y la lee el historial)."""
    return f"""
        SELECT (creado_en AT TIME ZONE 'America/Merida')::date AS dia,
               coalesce(version, '') AS version, coalesce(plataforma, '') AS plataforma, coalesce(modelo, '') AS modelo,
               count(DISTINCT sesion)::int AS sesiones, count(*)::int AS muestras,
               {_pct(0.5, FPS)} AS fps_mediana, {_pct(0.05, FPS)} AS fps_p05,
               {_pct(0.95, _num("cuadros", "p95Ms"))} AS cuadro_p95_ms, max({_num("cuadros", "maxMs")}) AS peor_cuadro_ms,
               {_pct(0.5, _num("carga", "cpuPct"))} AS cpu_pct_mediana, {_pct(0.5, _num("carga", "gpuPct"))} AS gpu_pct_mediana,
               {_pct(0.5, _num("tres", "triangulos"))} AS triangulos_mediana
        FROM {origen}
        WHERE muestra IS NOT NULL {extra}
        GROUP BY 1, 2, 3, 4"""  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros


def _medianoche(t):
    """Inicio del día de Mérida de `t` (los días del resumen son de Mérida)."""
    return t.astimezone(MERIDA).replace(hour=0, minute=0, second=0, microsecond=0)


def resumir_dias(dias_atras):
    """Llena/actualiza `audit.rendimiento_diario` con los últimos `dias_atras` días COMPLETOS (hoy incluido)."""
    desde = _medianoche(datetime.now(timezone.utc) - timedelta(days=dias_atras))
    r = db.session.execute(text(f"""
        INSERT INTO audit.rendimiento_diario (dia, version, plataforma, modelo, sesiones, muestras, fps_mediana, fps_p05,
                                              cuadro_p95_ms, peor_cuadro_ms, cpu_pct_mediana, gpu_pct_mediana, triangulos_mediana)
        {_agregado_diario(extra="AND creado_en >= :desde")}
        ON CONFLICT (dia, version, plataforma, modelo) DO UPDATE SET
            sesiones = EXCLUDED.sesiones, muestras = EXCLUDED.muestras, fps_mediana = EXCLUDED.fps_mediana,
            fps_p05 = EXCLUDED.fps_p05, cuadro_p95_ms = EXCLUDED.cuadro_p95_ms, peor_cuadro_ms = EXCLUDED.peor_cuadro_ms,
            cpu_pct_mediana = EXCLUDED.cpu_pct_mediana, gpu_pct_mediana = EXCLUDED.gpu_pct_mediana,
            triangulos_mediana = EXCLUDED.triangulos_mediana"""), {"desde": desde})  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
    db.session.commit()
    return r.rowcount


def purgar(ahora=None):
    """Resume lo que se va a borrar y borra: muestras > 90 días y fallos > 180 días. El diario no se purga."""
    ahora = ahora or datetime.now(timezone.utc)
    resumir_dias(RETENCION_MUESTRAS_DIAS + 3)  # lo que está por caducar queda resumido antes de borrarse
    # Se borra por días ENTEROS de Mérida: cortar a media jornada dejaba ese día a medias y la siguiente corrida
    # pisaba su resumen bueno con uno parcial.
    muestras = db.session.execute(text("DELETE FROM audit.rendimiento_cliente WHERE creado_en < :t"),
                                  {"t": _medianoche(ahora - timedelta(days=RETENCION_MUESTRAS_DIAS))}).rowcount
    fallos = db.session.execute(text("DELETE FROM audit.fallo_cliente WHERE creado_en < :t"),
                                {"t": ahora - timedelta(days=RETENCION_FALLOS_DIAS)}).rowcount
    db.session.commit()
    return muestras, fallos


def _fecha(txt, defecto):
    if not txt:
        return defecto
    d = datetime.fromisoformat(txt)  # ValueError → 400 en la ruta
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def filtros(args):
    """(desde, hasta, version, plataforma) de la query; ValueError si una fecha no es ISO o el rango pasa de
    MAX_RANGO_DIAS (las lecturas calculan percentiles sobre el rango)."""
    ahora = datetime.now(timezone.utc)
    desde, hasta = _fecha(args.get("desde"), ahora - timedelta(days=7)), _fecha(args.get("hasta"), ahora + timedelta(days=1))
    if hasta - desde > timedelta(days=MAX_RANGO_DIAS + 1):
        raise ValueError(f"rango de más de {MAX_RANGO_DIAS} días")
    return (desde, hasta, (args.get("version") or "")[:40] or None, (args.get("plataforma") or "")[:40] or None)


def patron(mensaje):
    """`mensaje` para ILIKE con `ESCAPE '!'`: el % y el _ de quien busca son letras, no comodines."""
    return "%" + mensaje.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%" if mensaje else None


def resumen(desde, hasta, version=None, plataforma=None):
    """Por modelo/plataforma/navegador: sesiones, muestras, FPS, cuadro, % del presupuesto, resolución y qué aparato es."""
    extra = (" AND version = :version" if version else "") + (" AND plataforma = :plataforma" if plataforma else "")
    filas = db.session.execute(text(f"""
        WITH m AS (
            SELECT sesion, coalesce(plataforma, '') AS plataforma, coalesce(navegador, '') AS navegador,
                   coalesce(modelo, '') AS modelo, muestra
            FROM audit.rendimiento_cliente
            WHERE muestra IS NOT NULL AND creado_en >= :desde AND creado_en < :hasta {extra}),
        h AS (SELECT sesion, equipo FROM audit.rendimiento_cliente
              WHERE muestra IS NULL AND sesion IN (SELECT sesion FROM m)),
        ses AS (SELECT sesion, min(plataforma) AS plataforma, min(navegador) AS navegador, min(modelo) AS modelo,
                       count(*) AS recibidas, max({_num("salud", "generadas")}) AS esperadas FROM m GROUP BY sesion),
        huecos AS (SELECT plataforma, navegador, modelo, sum(recibidas) AS rec, sum(esperadas) AS esp
                   FROM ses GROUP BY 1, 2, 3)
        SELECT m.plataforma, m.navegador, m.modelo,
               mode() WITHIN GROUP (ORDER BY {_dato("sistema", "version")}) AS sistema_version,
               mode() WITHIN GROUP (ORDER BY {_dato("sistema", "versionReal")}) AS sistema_version_real,
               mode() WITHIN GROUP (ORDER BY {_dato("navegador", "version")}) AS navegador_version,
               mode() WITHIN GROUP (ORDER BY {_dato("gpu", "rendererSinMascara")}) AS gpu,
               mode() WITHIN GROUP (ORDER BY {_dato("gpu", "renderer")}) AS gpu_informada,
               mode() WITHIN GROUP (ORDER BY {_dato("ram", "deviceMemoryGB")}) AS ram_gb,
               mode() WITHIN GROUP (ORDER BY {_dato("cpu", "nucleosLogicos")}) AS nucleos,
               mode() WITHIN GROUP (ORDER BY {_dato("pantalla", "refrescoHz")}) AS refresco_hz,
               count(DISTINCT m.sesion)::int AS sesiones, count(*)::int AS muestras,
               {_pct(0.5, FPS)} AS fps_mediana, {_pct(0.05, FPS)} AS fps_p05,
               {_pct(0.95, _num("cuadros", "p95Ms"))} AS cuadro_p95_ms, max({_num("cuadros", "maxMs")}) AS peor_cuadro_ms,
               {_pct(0.5, _num("carga", "cpuMs"))} AS cpu_ms, {_pct(0.5, _num("carga", "gpuMs"))} AS gpu_ms,
               {_pct(0.5, _num("carga", "cpuPct"))} AS cpu_pct_presupuesto, {_pct(0.5, _num("carga", "gpuPct"))} AS gpu_pct_presupuesto,
               {_pct(0.5, _num("tres", "triangulos"))} AS triangulos_mediana, {_pct(0.95, _num("tres", "triangulos"))} AS triangulos_p95,
               {_pct(0.5, _num("resolucion", "lienzoPx", 0))} AS lienzo_px_ancho,
               {_pct(0.5, _num("resolucion", "bajaPct"))} AS resolucion_baja_pct_mediana,
               max({_num("resolucion", "bajaMaxPct")}) AS resolucion_baja_pct_max,
               {_pct(0.5, _num("gobierno", "holgura"))} AS holgura_mediana,
               {_pct(0.5, _num("hilo", "largasPct"))} AS hilo_ocupado_pct_mediana,
               max(huecos.rec)::int AS recibidas, max(huecos.esp)::int AS esperadas
        FROM m LEFT JOIN h USING (sesion)
             LEFT JOIN huecos ON huecos.plataforma = m.plataforma AND huecos.navegador = m.navegador AND huecos.modelo = m.modelo
        GROUP BY m.plataforma, m.navegador, m.modelo
        ORDER BY count(*) DESC LIMIT 200"""),  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
        {"desde": desde, "hasta": hasta, "version": version, "plataforma": plataforma}).mappings().all()
    return [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in f.items()} for f in filas]


def historial(desde, hasta, version=None, mensaje=None):
    """Por versión y por día: errores (agrupados por dónde y mensaje), sesiones y FPS. Los días recientes salen del
    crudo; los viejos, del resumen diario (que no se purga)."""
    corte = date.today() - timedelta(days=2)
    pv = {"desde": desde, "hasta": hasta, "version": version, "corte": corte, "mensaje": patron(mensaje)}
    f_rend = " AND version = :version" if version else ""
    f_fallo = (" AND version = :version" if version else "") + (" AND mensaje ILIKE :mensaje ESCAPE '!'" if mensaje else "")
    reciente = _agregado_diario(extra=f"AND creado_en >= :desde AND creado_en < :hasta {f_rend}")
    por_dia = db.session.execute(text(f"""
        WITH r AS (
            SELECT * FROM ({reciente}) x WHERE dia >= :corte
            UNION ALL
            SELECT dia, version, plataforma, modelo, sesiones, muestras, fps_mediana, fps_p05, cuadro_p95_ms,
                   peor_cuadro_ms, cpu_pct_mediana, gpu_pct_mediana, triangulos_mediana
            FROM audit.rendimiento_diario WHERE dia < :corte AND dia >= CAST(:desde AS date) AND dia <= CAST(:hasta AS date) {f_rend}),
        e AS (SELECT (creado_en AT TIME ZONE 'America/Merida')::date AS dia, coalesce(version, '') AS version, count(*)::int AS errores
              FROM audit.fallo_cliente WHERE creado_en >= :desde AND creado_en < :hasta {f_fallo} GROUP BY 1, 2)
        SELECT coalesce(r2.dia, e.dia) AS dia, coalesce(r2.version, e.version) AS version,
               coalesce(e.errores, 0) AS errores, coalesce(r2.sesiones, 0) AS sesiones, coalesce(r2.muestras, 0) AS muestras,
               r2.fps_mediana, r2.fps_p05, r2.cuadro_p95_ms
        FROM (SELECT dia, version, sum(sesiones)::int AS sesiones, sum(muestras)::int AS muestras,
                     {_pct(0.5, "fps_mediana")} AS fps_mediana, min(fps_p05) AS fps_p05, max(cuadro_p95_ms) AS cuadro_p95_ms
              FROM r GROUP BY 1, 2) r2
        FULL JOIN e ON e.dia = r2.dia AND e.version = r2.version
        ORDER BY 1 DESC, 2 LIMIT 1000"""), pv).mappings().all()  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
    errores = db.session.execute(text(f"""
        SELECT coalesce(version, '') AS version, coalesce(donde, '') AS donde, mensaje, count(*)::int AS n,
               min(creado_en) AS primera_vez, max(creado_en) AS ultima_vez
        FROM audit.fallo_cliente WHERE creado_en >= :desde AND creado_en < :hasta {f_fallo}
        GROUP BY 1, 2, 3 ORDER BY max(creado_en) DESC LIMIT 300"""), pv).mappings().all()  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
    versiones = db.session.execute(text("""
        SELECT version, min(creado_en) AS primera_vez, max(creado_en) AS ultima_vez, count(*)::int AS errores
        FROM audit.fallo_cliente WHERE version IS NOT NULL AND creado_en >= :desde AND creado_en < :hasta GROUP BY 1
        ORDER BY min(creado_en)"""), pv).mappings().all()

    def plano(filas):
        return [{k: (v.isoformat() if hasattr(v, "isoformat") else round(v, 2) if isinstance(v, float) else v)
                 for k, v in f.items()} for f in filas]
    return {"por_dia": plano(por_dia), "errores": plano(errores), "versiones_con_errores": plano(versiones)}


def sesion_cruda(sesion, limite=2000):
    filas = db.session.execute(text(
        "SELECT id, creado_en, version, plataforma, navegador, modelo, equipo, muestra FROM audit.rendimiento_cliente "
        "WHERE sesion = :s ORDER BY id LIMIT :l"), {"s": sesion, "l": limite}).mappings().all()
    equipo = next((f["equipo"] for f in filas if f["muestra"] is None), None)
    muestras = [{"id": f["id"], "creado_en": f["creado_en"].isoformat(), "version": f["version"], **(f["muestra"] or {})}
                for f in filas if f["muestra"] is not None]
    esperadas = max((m.get("salud", {}).get("generadas", 0) for m in muestras
                     if isinstance(m.get("salud", {}).get("generadas"), (int, float))), default=None)
    return {"sesion": sesion, "equipo": equipo, "recibidas": len(muestras), "esperadas": esperadas, "muestras": muestras}


def fallos_crudos(desde, hasta, version=None, mensaje=None, limite=200):
    extra = (" AND version = :version" if version else "") + (" AND mensaje ILIKE :mensaje ESCAPE '!'" if mensaje else "")
    filas = db.session.execute(text(
        "SELECT id, creado_en, version, version_servidor, donde, mensaje, pila, componentes, ruta, navegador, equipo, sesion "
        f"FROM audit.fallo_cliente WHERE creado_en >= :desde AND creado_en < :hasta {extra} ORDER BY id DESC LIMIT :l"),  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
        {"desde": desde, "hasta": hasta, "version": version, "mensaje": patron(mensaje), "l": limite}).mappings().all()  # nosec B608 - solo se interpolan fragmentos constantes de este archivo; los valores van como parámetros
    return [{k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in f.items()} for f in filas]
