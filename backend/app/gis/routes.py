import math
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify, current_app
from flask_jwt_extended import jwt_required, get_jwt_identity, get_jwt

from app import cache, limiter
from app.auth.llaves import acceso_raster, identidad_limite, limite_raster

from app import db
from app.parcelas.models import Parcela, ParcelaCelda, ParcelaCultivo
from app.common.audit import log_accion
from app.gis.services import (
    calcular_area_ha,
    analizar_superposicion,
    buffer_parcela,
    estadisticas_cultivo,
)
from app.gis.interpolacion import (
    clima_punto,
    layer_irradiacion_geojson,
    layer_pozos_geojson,
)
from app.gis.raster import (
    raster_irradiacion,
    raster_evaporacion,
    raster_nivel_freatico,
    raster_aptitud,
    raster_precipitacion,
    raster_et0,
)
from app.gis.analisis import (
    sjoin_parcelas_municipios,
    parcelas_cerca_pozos,
    stats_por_municipio,
    parcelas_con_clima,
    score_parcelas_en_raster,
    correlacion_clima,
)
from app.common.paginacion import paginar
from app.common.decorators import (
    admin_required, es_invitado, rechazo_de_invitado, NIVEL_ADMIN)
from app.common.maintenance import check_maintenance
from app.common.error_handlers import safe_500
from app.common.masivo import ErrorFila, ejecutar_masivo, ids_del_cuerpo
from app.gis.schemas import validar_geometry

gis_bp = Blueprint("gis", __name__)


# ---------------------------------------------------------------------------
# CRUD de parcelas
# ---------------------------------------------------------------------------

# Cuánto se encoge la siembra antes de comprobar si la tubería la parte.
# El recorrido va por las ORILLAS de los mecates a propósito, y esas orillas
# son parte del polígono sembrado: sin encogerlo, correr pegado a la linde
# contaba como atravesar el cultivo.
HOLGURA_ORILLA_M = 0.5


def _validar_red_conduccion(parcela_id, cruda):
    """La red que traza la interfaz, comprobada antes de guardarla.

    Devuelve `(red_limpia, None)` o `(None, respuesta_de_error)`.

    ── Por qué se valida si la calcula la interfaz ─────────────────────

    El recorrido lo traza el navegador (`utils/redConduccion.js`) porque
    tiene que responder mientras se arrastra el pozo. Pero lo que llega por
    la red es lo que el CLIENTE dice, y de este número sale la pérdida de
    carga: aceptar una longitud a ciegas es dejar que cualquiera pida una
    bomba más chica —o más cara— con una petición a mano.

    No se recalcula la ruta (esa decisión es de la interfaz, y recalcularla
    daría dos respuestas distintas para el mismo dibujo). Se comprueba que
    lo que mandan sea COHERENTE, que es lo que sí se puede verificar sin
    volver a decidir:

      1. La FORMA: tramos de al menos dos puntos, coordenadas numéricas y
         dentro de rango, con un tope de vértices para que un cliente no
         pueda mandar un millón de puntos y tumbar el servidor.
      2. El LARGO declarado contra el que sale de la propia geometría. Si
         no cuadran, manda la geometría — es lo que se dibuja y lo que se
         puede auditar mirando el mapa.
      3. Que ningún tramo CRUCE un mecate sembrado. Es la regla que hace
         que el recorrido sea legítimo: se va por las orillas justamente
         para no partir la siembra, y saltarse eso sería obtener una red
         más corta (y una bomba más chica) atravesando el cultivo.
    """
    from sqlalchemy import text

    if cruda in (None, {}, []):
        return None, None  # quitarla es válido: se vuelve al respaldo

    if not isinstance(cruda, dict):
        return None, (jsonify({"error": "La red de conducción no tiene la forma esperada"}), 400)

    tramos = cruda.get("tramos")
    if not isinstance(tramos, list) or not tramos:
        return None, (jsonify({"error": "La red de conducción no trae tramos"}), 400)

    MAX_TRAMOS = 200
    MAX_PUNTOS = 2000
    total_puntos = 0
    limpios = []
    for tramo in tramos[:MAX_TRAMOS]:
        if not isinstance(tramo, list) or len(tramo) < 2:
            return None, (jsonify({"error": "Un tramo de la red no tiene dos puntos"}), 400)
        puntos = []
        for punto in tramo:
            if (not isinstance(punto, (list, tuple)) or len(punto) != 2
                    or not all(isinstance(v, (int, float)) for v in punto)):
                return None, (jsonify({"error": "La red trae un punto que no es una coordenada"}), 400)
            lng, lat = float(punto[0]), float(punto[1])
            if not (-180 <= lng <= 180 and -90 <= lat <= 90):
                return None, (jsonify({"error": "La red trae una coordenada fuera del mundo"}), 400)
            puntos.append([lng, lat])
        total_puntos += len(puntos)
        if total_puntos > MAX_PUNTOS:
            return None, (jsonify({"error": "La red de conducción trae demasiados puntos"}), 400)
        limpios.append(puntos)

    # Los mecates que esta red deja fuera a propósito. Se validan contra
    # las claves que EXISTEN en la parcela: una clave inventada no puede
    # quedarse guardada excluyendo a nada, sería basura silenciosa.
    sin_tuberia = []
    crudas_sin = cruda.get("sin_tuberia")
    if crudas_sin:
        if not isinstance(crudas_sin, list):
            return None, (jsonify({
                "error": "sin_tuberia debe ser una lista de claves de mecate",
            }), 400)
        existentes = {
            f[0] for f in db.session.execute(text(
                "SELECT clave_celda FROM parcelas.parcela_celda "
                " WHERE parcela_id = :p"), {"p": parcela_id}).all()
        }
        sin_tuberia = sorted({
            str(c) for c in crudas_sin[:2000] if str(c) in existentes
        })

    # ── El largo, medido sobre la geometría que mandaron ────────────────
    lat_ref = limpios[0][0][1]
    r = math.radians(lat_ref)
    m_lat = 111132.92 - 559.82 * math.cos(2 * r) + 1.175 * math.cos(4 * r)
    m_lng = 111412.84 * math.cos(r) - 93.5 * math.cos(3 * r)
    largos = [
        sum(math.hypot((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
            for a, b in zip(tramo, tramo[1:]))
        for tramo in limpios
    ]
    largo = sum(largos)

    # ── A qué bloque va cada ramal, y qué número lleva cada mecate ──────
    #
    # La interfaz numera los bloques por el ORDEN EN QUE EL AGUA LLEGA (ver
    # `redConduccion.js`), y eso se guarda para que el mapa, el documento y
    # una revisión en campo digan los mismos números. Se acepta el destino
    # de cada ramal —que es una decisión de trazo, no un dato que se pueda
    # comprobar aquí sin rehacer la ruta—, pero NO su longitud: esa se
    # recalcula de la geometría de su propio tramo, igual que el total.
    ramales_crudos = cruda.get("ramales")
    ramales = None
    if isinstance(ramales_crudos, list) and len(ramales_crudos) == len(limpios):
        ramales = []
        for r, metros in zip(ramales_crudos, largos):
            bloque = r.get("bloque") if isinstance(r, dict) else None
            if bloque is not None and not isinstance(bloque, int):
                return None, (jsonify({
                    "error": "El número de bloque de un ramal no es un entero",
                }), 400)
            ramales.append({"bloque": bloque, "longitud_m": round(metros, 2)})

    bloques_crudo = cruda.get("bloque_de_celda")
    bloque_de_celda = None
    if isinstance(bloques_crudo, dict):
        if not all(isinstance(v, int) for v in bloques_crudo.values()):
            return None, (jsonify({
                "error": "La numeración de bloques trae un valor que no es un entero",
            }), 400)
        bloque_de_celda = {str(k): int(v) for k, v in bloques_crudo.items()}

    # ── Que no cruce siembra ────────────────────────────────────────────
    #
    # En PostGIS y no en Python: la unión de los mecates sembrados ya está
    # en la base.
    #
    # Se mide cuántos METROS comparte la tubería con el INTERIOR de la
    # siembra.
    #
    # Dos correcciones aprendidas a golpes, las dos vale la pena dejar
    # escritas porque las dos parecían bien:
    #
    #   1. `ST_Crosses` no sirve: da FALSO cuando la línea queda DENTRO del
    #      polígono, que es justo el atajo a impedir. Comprobado en vivo,
    #      una diagonal de esquina a esquina de un mecate sembrado lo
    #      pasaba. Por eso se mide longitud compartida y no un predicado.
    #
    #   2. Y hay que medir contra el INTERIOR, con la siembra encogida, no
    #      contra el polígono cerrado. El recorrido va POR LAS ORILLAS de
    #      los mecates a propósito —es todo el diseño: la zanja se abre por
    #      las calles entre cuadros—, y esas orillas PERTENECEN al polígono
    #      sembrado. Midiendo contra el polígono entero, cada metro que la
    #      tubería corre pegada a una linde contaba como cultivo partido:
    #      el validador rechazaba la ruta que calcula el propio motor. Se
    #      reprodujo así, en una parcela real.
    #
    # `HOLGURA_ORILLA_M` es cuánto se encoge la siembra antes de medir: por
    # debajo de eso, ir pegado a la linde es ir por la linde. Medio metro
    # es menos que el ancho de la zanja y menos que el error de un trazo
    # sobre satélite, así que no deja pasar nada que de verdad parta un
    # cuadro.
    # ── Por qué YA NO se comprueba que no cruce la siembra ──────────────
    #
    # Aquí vivía una regla que rechazaba (422) cualquier red que compartiera
    # metros con el interior de los mecates sembrados. Tenía sentido cuando
    # la tubería solo iba de la bomba al BORDE de la siembra: meterse por
    # dentro solo podía ser un atajo para acortar el recorrido y pedir una
    # bomba más chica.
    #
    # Ese ya no es el trazado. Ahora la red llega A CADA MECATE (ver
    # `ruta_de_conduccion`), y para eso tiene que recorrer la siembra por
    # fuerza: la línea de distribución pasa entre cuadros contiguos, y la
    # linde entre dos mecates sembrados es interior a la mancha. La regla
    # rechazaba la ruta que calcula el propio motor — se reprodujo así, con
    # la parcela 12916.
    #
    # No se sustituye por una versión más fina ("que vaya por las orillas")
    # porque comprobar eso exige rehacer aquí la retícula de mecates, o sea
    # una TERCERA implementación del mismo cálculo. Este proyecto ya pagó
    # caro tener dos.
    #
    # Lo que protegía de verdad sigue en pie: la longitud NO se acepta como
    # la manda el cliente, se recalcula de la geometría (arriba). Un atajo
    # por dentro del cultivo no abarata la bomba mintiendo — describe otro
    # recorrido, y se cobra exactamente lo que mide.
    codos = sum(max(0, len(tramo) - 2) for tramo in limpios)
    return {
        "tramos": limpios,
        # El sentido del agua NO se guarda aparte: es el orden de los puntos
        # de cada tramo, que van de donde viene el agua hacia donde va. Un
        # campo suelto que dijera lo mismo podría contradecir la geometría.
        "ramales": ramales,
        "bloque_de_celda": bloque_de_celda,
        # El largo sale de la GEOMETRÍA, no de lo que declaró el cliente:
        # es lo que se puede comprobar mirando el mapa.
        "longitud_m": round(largo, 2),
        "codos": codos,
        "bloques": len(limpios),
        # ── Los mecates a los que esta red NO llega, a propósito ────────
        #
        # "Eliminar una conexión" del paso 4: con dos bombas muy juntas el
        # reparto automático es ambiguo por definición —ninguna distancia
        # decide—, así que hace falta poder decir a mano "a este mecate no
        # le tiendo tubería desde este pozo". Su agua NO entra en el
        # dimensionado de esta bomba: la bomba se calcula para lo que de
        # verdad riega.
        #
        # Vive en la red y no en el mecate porque es una propiedad de ESTA
        # red: el mismo mecate puede quedar fuera del alcance de un pozo y
        # dentro del de otro. Y de paso sobrevive al PATCH de celdas, que
        # las borra y las recrea.
        "sin_tuberia": sin_tuberia,
    }, None


def _construir_celdas(parcela_id: int, celdas_payload: dict,
                      zonas_previas: dict | None = None):
    """Arma las filas `ParcelaCelda` a partir de `{clave: {cultivo_id, esquinas}}`.

    `esquinas` son los vértices reales que YA calcula el frontend
    (celdasMecate/microceldasBorde en rejillaMecates.js) — este backend no
    recalcula geometría de rejilla, solo la persiste tal cual llega. Un
    mecate "sin usar" manda `cultivo_id: null`.

    Devuelve `(filas, error)` — mismo protocolo que `_punto_equipo_wkt`:
    `error` ya viene armado como `(jsonify(...), 400)`, quien llama solo
    hace `return error`. Antes `cultivo_id` se guardaba tal cual llegara,
    sin comprobar que existiera: con una parcela de cien mecates pintados,
    un solo `cultivo_id` inventado (o de un catálogo viejo, ya borrado)
    hacía fallar el COMMIT entero con un IntegrityError — perdiendo el
    reparto completo por un solo dato malo, con un 500 que no decía cuál.
    Se valida en LOTE (un `IN` por los ids distintos, no una consulta por
    celda) porque una parcela grande repite el mismo puñado de cultivos en
    decenas de mecates.

    ── Las zonas no se pierden al guardar ──────────────────────────────

    `zonas_previas` es `{clave_celda: (zona_numero, zona_fijada)}` tal como
    estaba antes de reemplazar el reparto. Hace falta porque el PATCH de
    celdas BORRA todas las filas y las vuelve a crear (el frontend manda el
    objeto `celdas` completo, no un parche), y estas filas nacían sin zona:
    cada guardado de la parcela devolvía todos los mecates a la zona 1 y
    borraba el ajuste manual, sin decir nada. Con dos pozos eso es perder
    el reparto entero por volver a entrar a editar.

    Las claves son estables entre guardados —mismo trazo, misma ancla de
    rejilla (el primer vértice del polígono)— así que preservar por clave
    es exacto. Un mecate que antes no existía nace en la zona 1 sin fijar,
    que es lo mismo que hace la columna por omisión.

    Y si el payload trae `zona_numero`/`zona_fijada` en una celda, MANDA
    sobre lo preservado: ese es el camino del ajuste manual ("muevo este
    mecate a la zona 1"), que hasta ahora no tenía por dónde llegar.
    """
    from shapely.geometry import shape as shapely_shape
    from app.parcelas.models import Cultivo

    payload = celdas_payload or {}
    ids_pedidos = {
        info.get("cultivo_id") for info in payload.values()
        if info.get("cultivo_id") is not None
    }
    ids_validos = set()
    if ids_pedidos:
        try:
            ids_normalizados = {int(cid) for cid in ids_pedidos}
        except (TypeError, ValueError):
            return None, (jsonify({
                "error": "cultivo_id debe ser un número entero",
            }), 400)
        ids_validos = {
            row.id for row in Cultivo.query.filter(Cultivo.id.in_(ids_normalizados)).all()
        }
        faltantes = ids_normalizados - ids_validos
        if faltantes:
            return None, (jsonify({
                "error": f"cultivo_id inexistente: {sorted(faltantes)}",
            }), 400)

    previas = zonas_previas or {}
    filas = []
    for clave, info in payload.items():
        esquinas = info.get("esquinas")
        if not esquinas or len(esquinas) < 3:
            continue
        anillo = [*esquinas, esquinas[0]]  # GeoJSON exige el anillo cerrado
        geom_wkt = shapely_shape({"type": "Polygon", "coordinates": [anillo]}).wkt
        area_ha = calcular_area_ha({"type": "Polygon", "coordinates": [anillo]})
        cultivo_id = info.get("cultivo_id")
        # Lo que pide el payload, si lo pide; si no, lo que ya tenía esta
        # misma clave; y si es un mecate nuevo, la zona 1 sin fijar.
        zona_antes, fijada_antes = previas.get(str(clave), (1, False))
        zona_pedida = info.get("zona_numero")
        fijada_pedida = info.get("zona_fijada")
        filas.append(ParcelaCelda(
            parcela_id=parcela_id,
            clave_celda=str(clave),
            cultivo_id=int(cultivo_id) if cultivo_id is not None else None,
            geom=f"SRID=4326;{geom_wkt}",
            area_m2=round(area_ha * 10_000, 2),
            zona_numero=int(zona_pedida) if zona_pedida is not None else zona_antes,
            zona_fijada=(bool(fijada_pedida) if fijada_pedida is not None
                         else fijada_antes),
        ))
    # ── Un reparto que no se puede construir NO borra el que había ──────
    #
    # Quien llama BORRA todas las filas y pone estas (el reparto se
    # reemplaza completo, ver `actualizar_parcela`). Una celda sin
    # `esquinas` se salta con el `continue` de arriba, así que un payload
    # con la forma de LECTURA —`{clave: {cultivo_id, zona_numero, ...}}`,
    # que es lo que devuelve `to_dict(incluir_celdas=True)` sin
    # `?esquinas=1`— se salta TODAS: la parcela se quedaba sin un solo
    # mecate pintado y el endpoint contestaba 200.
    #
    # El frontend siempre manda `esquinas`, así que hoy no pasa; pero es
    # una pérdida de datos silenciosa a un parámetro de distancia, y se
    # descubrió justo así, mandando de vuelta lo que la lista devuelve.
    # Mejor 400 diciendo qué falta.
    if payload and not filas:
        return None, (jsonify({
            "error": "Ninguna celda traía `esquinas`: el reparto no se puede "
                     "guardar así. Cada celda va como "
                     "{clave: {cultivo_id, esquinas: [[lng, lat], ...]}}. "
                     "Si vienes de GET /api/gis/parcelas, pide `?esquinas=1`.",
        }), 400)
    return filas, None


# Radio máximo para atribuir un municipio a un punto. Fuera de eso no se
# atribuye ninguno: mejor sin municipio que uno inventado.
RADIO_MUNICIPIO_M = 50_000


def municipio_de_wkt(punto_wkt: str):
    """El municipio de un punto, POR CONTENCIÓN — no por centroide más cercano.

    `gis.municipio.geom` ya trae el polígono real (Marco Geoestadístico 2020
    de INEGI, cargado por scripts/cargar_limites_municipales.py): antes
    estaba NULL en las 106 filas y esta función se conformaba con "¿de qué
    centroide quedo más cerca?", que en un municipio alargado —hay varios
    así en la costa— puede señalar al vecino equivocado cerca de la
    frontera. Con el polígono, la pregunta que se hace es la que
    corresponde: `ST_Contains`.

    El respaldo de "el más cercano dentro de 50 km" se conserva para el
    puñado de puntos que caen JUSTO fuera de cualquier polígono —el límite
    de INEGI es una simplificación de la costa real, y un punto sobre un
    manglar o una duna puede quedar a unos metros de la línea sin estar
    dentro de ninguno—. Es el mismo criterio de siempre, ahora como
    excepción y no como regla.

    Vive aquí y no dentro de `crear_parcela` porque lo usan dos caminos: guardar
    una parcela y resolver dónde está el usuario (endpoint /municipio-en).
    Duplicarlo habría dejado dos criterios que se separan con el tiempo.
    """
    from geoalchemy2 import Geography

    from app.gis.models import Municipio

    punto = db.func.ST_GeomFromEWKT(f"SRID=4326;{punto_wkt}")

    contenido = (
        Municipio.query
        .filter(Municipio.geom.isnot(None))
        .filter(db.func.ST_Contains(Municipio.geom, punto))
        .first()
    )
    if contenido is not None:
        return contenido

    return (
        Municipio.query
        .filter(Municipio.centroide.isnot(None))
        .filter(db.func.ST_DWithin(
            db.cast(Municipio.centroide, Geography),
            db.cast(punto, Geography), RADIO_MUNICIPIO_M))
        .order_by(Municipio.centroide.op("<->")(punto))
        .first()
    )


# Parcelas que puede tener a la vez quien entra sin cuenta (ver `crear`).
MAX_PARCELAS_INVITADO = 3


@gis_bp.get("/municipio-en")
def municipio_en():
    """Qué municipio corresponde a un punto. `?lat=&lng=`.

    Lo pide el mapa cuando alguien concede su ubicación: con las coordenadas del
    navegador no basta, hace falta el municipio para guardarlo en el perfil y
    para que Mi Resumen sepa de qué zona enseñar el clima.

    Sin autenticación, igual que el resto de `/api/gis`: la respuesta es un dato
    público del estado (qué municipio hay en tal punto), no información de nadie.
    """
    try:
        lat = float(request.args["lat"])
        lng = float(request.args["lng"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "Se requieren lat y lng numéricos."}), 400

    municipio = municipio_de_wkt(f"POINT({lng} {lat})")
    if not municipio:
        # Fuera del radio: no se inventa uno. Que el cliente sepa que no hay
        # respuesta es mejor que darle el municipio de Yucatán más cercano a
        # alguien que abrió la app en otro estado.
        return jsonify({"municipio": None}), 200
    return jsonify({
        "municipio": {"id": municipio.id, "nombre": municipio.nomgeo},
    }), 200


@gis_bp.get("/parcelas")
@jwt_required()
def listar_parcelas():
    """
    Lista las parcelas del usuario actual (o todas si es admin).
    ---
    get:
      summary: Lista parcelas
      tags: [Parcelas]
      security:
        - BearerAuth: []
      parameters:
        - in: query
          name: esquinas
          schema:
            type: boolean
          description: Si es "1", incluye los vértices de cada mecate (payload más pesado).
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcelas:
                    type: array
                    items:
                      $ref: '#/components/schemas/ParcelaSchema'
    """
    claims = get_jwt()
    identity = int(get_jwt_identity())

    if claims.get("nivel", 0) >= NIVEL_ADMIN:
        query = Parcela.query
    else:
        query = Parcela.query.filter_by(usuario_id=identity)

    # ?eliminados=1 invierte el filtro — es la vista de "Parcelas
    # eliminadas" (mismo criterio que catalogo/routes.py y
    # /api/auth/admin/usuarios). Antes eliminar_parcela hacía DELETE
    # directo (sin deleted_at que filtrar); ahora es soft delete, así que
    # sin este filtro una parcela "eliminada" seguiría apareciendo aquí.
    if request.args.get("eliminados") == "1":
        query = query.filter(Parcela.deleted_at.isnot(None))
    else:
        query = query.filter(Parcela.deleted_at.is_(None))

    # `ids=3,7`: solo esas, con la MISMA forma enriquecida que la lista. Es el
    # delta del cliente (utils/parcelasGuardadas.js::refrescarParcelas): tras
    # guardar UNA parcela se pedía la lista entera otra vez. El filtro va
    # DESPUÉS del de dueño, así que no abre nada que la lista no abriera ya.
    ids_pedidos = request.args.get("ids")
    if ids_pedidos is not None:
        try:
            ids_filtro = [int(v) for v in ids_pedidos.split(",") if v.strip()][:100]
        except ValueError:
            return jsonify({"error": "ids debe ser una lista de números"}), 400
        query = query.filter(Parcela.id.in_(ids_filtro))

    # ?q= — el mismo buscador de Mis Parcelas (frontend/PanelDeBusqueda.jsx)
    # que antes filtraba en el navegador sobre la lista COMPLETA ya
    # descargada. Con `?pagina=` de verdad (ver más abajo) eso deja de ser
    # posible: el navegador solo tiene la página que pidió, así que buscar
    # tiene que hacerlo quien SÍ ve la tabla entera — el servidor.
    #
    # Nombre, municipio y el cultivo principal son columnas directas de
    # Parcela (con `outerjoin`, no `join`: una parcela sin municipio/cultivo
    # asignado todavía no debe desaparecer de resultados que no la buscan
    # por eso). El reparto por celda es aparte —una parcela con varios
    # cultivos sembrados no tiene "el" cultivo en una sola columna— así que
    # se busca con una subconsulta sobre `parcela_celda`, igual que el
    # frontend recorría `p.reparto` antes.
    #
    # Sin acentos en los dos lados: el frontend normalizaba con
    # `normalizarBusqueda` (quita acentos y mayúsculas) porque nadie escribe
    # "Maíz" con tilde en un buscador — sin esto, moverlo al servidor
    # dejaría de encontrar "Maíz" al buscar "maiz".
    #
    # `translate()`, NO la extensión `unaccent`: la primera versión de esto
    # pedía `unaccent`, que hace falta activar con una migración aparte
    # (`CREATE EXTENSION`) — y en cuanto no está corrida, cada búsqueda
    # revienta con 500 (`function unaccent(...) does not exist`), reportado
    # tal cual. `translate()` es una función NATIVA de Postgres (viene con
    # cualquier instalación, sin extensión ni migración) que cambia
    # carácter por carácter — de sobra para los acentos españoles que
    # importan aquí (nombres de municipio, cultivo, parcela).
    q = (request.args.get("q") or "").strip()
    if q:
        from app.gis.models import Municipio
        from app.parcelas.models import Cultivo

        DESDE = "áéíóúÁÉÍÓÚñÑüÜ"
        HACIA = "aeiouAEIOUnNuU"

        def sin_acentos(col):
            return db.func.lower(db.func.translate(col, DESDE, HACIA))

        patron = f"%{q}%"
        patron_norm = db.func.lower(db.func.translate(patron, DESDE, HACIA))
        query = (
            query
            .outerjoin(Municipio, Parcela.municipio_id == Municipio.id)
            .outerjoin(Cultivo, Parcela.cultivo_id == Cultivo.id)
            .filter(db.or_(
                sin_acentos(Parcela.nombre).ilike(patron_norm),
                sin_acentos(Municipio.nomgeo).ilike(patron_norm),
                sin_acentos(Cultivo.nombre).ilike(patron_norm),
                Parcela.id.in_(
                    db.session.query(ParcelaCelda.parcela_id)
                    .join(Cultivo, ParcelaCelda.cultivo_id == Cultivo.id)
                    .filter(sin_acentos(Cultivo.nombre).ilike(patron_norm))
                ),
            ))
        )

    # ?con_propuesta=1|0 — las pestañas "Con propuesta" / "Sin propuesta" de
    # Mis parcelas, en el servidor (antes se recortaba en el navegador). Con
    # propuesta = tiene un proyecto de dimensionamiento vivo (no en papelera).
    con_propuesta = request.args.get("con_propuesta")
    if con_propuesta in ("0", "1"):
        from app.calculos.models import ProyectoDimensionamiento as _PD
        tiene = db.session.query(_PD.id).filter(
            _PD.parcela_id == Parcela.id, _PD.deleted_at.is_(None)).exists()
        query = query.filter(tiene if con_propuesta == "1" else ~tiene)

    # Carga ANTICIPADA de lo que `to_dict` recorre por parcela. Sin esto era
    # N+1: medido, 62 consultas para una página de 7 parcelas (cultivos,
    # celdas, zonas y el cultivo, cada uno por parcela). `selectinload` hace
    # UNA consulta por relación para toda la página.
    from sqlalchemy.orm import selectinload, joinedload
    query = query.options(
        selectinload(Parcela.overrides_cultivo),
        selectinload(Parcela.celdas),
        selectinload(Parcela.zonas_extra),
        joinedload(Parcela.cultivo),
    )
    parcelas, meta = paginar(query.order_by(Parcela.created_at.desc()))

    incluir_esquinas = request.args.get("esquinas") == "1"

    # El proyecto dimensionado de cada parcela: el trazado para dibujar la
    # vista previa, y el RESULTADO para que la tarjeta pueda decir lo que
    # costó.
    #
    # Lo segundo faltaba y era el defecto: `parcelasGuardadas.js` dejaba
    # `propuesta` en `undefined` porque nadie se la mandaba, así que una
    # parcela con su proyecto calculado y guardado seguía diciendo "Falta
    # dimensionar" — y al lado, el chip de estado decía "Dimensionado". Dos
    # cosas contradictorias en la misma tarjeta.
    #
    # UNA consulta para toda la página, no una por tarjeta: con la lista
    # paginada de diez en diez, hacerlo dentro del bucle serían diez viajes
    # a la base para pintar diez recuadros.
    from app.calculos.models import ProyectoDimensionamiento, escenarios_ligeros
    from app.calculos.modelos_parametro import VERSION_CAPACIDADES_ACTUAL
    from app.calculos.por_zona import precalculos_vigentes, resumen_para_lista
    ids = [p.id for p in parcelas]
    # Las que tienen un cálculo hecho y SIN GUARDAR que sigue valiendo: la
    # tarjeta lo dice, en vez de que parezca que se perdió al cerrar.
    precalculos = precalculos_vigentes(parcelas)
    proyectos = {}
    if ids:
        proyectos = {
            pr.parcela_id: pr
            for pr in ProyectoDimensionamiento.query
            .filter(ProyectoDimensionamiento.parcela_id.in_(ids),
                    ProyectoDimensionamiento.deleted_at.is_(None))
            .all()
        }

    salida = []
    for p in parcelas:
        d = p.to_dict(incluir_celdas=True, incluir_esquinas=incluir_esquinas)
        pre = precalculos.get(p.id)
        d["precalculo_en"] = pre.get("calculado_en") if pre else None
        # Sus cifras y su dibujo: la tarjeta y el mapa grande enseñan el
        # cálculo MÁS NUEVO, como ya hace el detalle. Un precálculo vigente
        # siempre es más nuevo que lo guardado: guardar lo descarta.
        resumen_pre = resumen_para_lista(pre) if pre else None
        # El dibujo (equipo, tubería y emisores de TODAS sus zonas) va en `trazado`, no repetido dentro
        # de `precalculo`. Antes solo había dibujo con la propuesta GUARDADA: lo calculado por un
        # invitado (que no guarda) nunca salía en el mapa grande (reportado con capturas).
        trazado_pre = resumen_pre.pop("trazado", None) if resumen_pre else None
        d["precalculo"] = resumen_pre
        pr = proyectos.get(p.id)
        trazado_pr = None
        if pr:
            # Con varias zonas, el de cada pozo: el trazado propio del proyecto es el de UNA bomba.
            trazado_pr = (_trazado_de_zonas(pr) if len(pr.zonas or []) > 1 else None) or pr.trazado or _trazado_de_zonas(pr)
        d["trazado"] = trazado_pre or trazado_pr
        # `None` cuando no se ha dimensionado nunca. La pantalla distingue
        # eso de `estado == 'obsoleto'`, que es "se dimensionó y dejó de
        # valer" — son situaciones distintas y piden mensajes distintos.
        #
        # ── Y "dejó de valer" ya no es solo el trazo ───────────────────
        #
        # `estado_proyecto` se pone a 'obsoleto' aquí mismo al cambiar el
        # TRAZO, y nada más. Todo lo demás que mueve el cálculo —el pozo de
        # la Zona 1, el de las zonas 2+, la orientación del equipo, la
        # tubería, anexar o quitar una zona, repartir los mecates, repintar
        # los cultivos— dejaba la propuesta marcada como vigente, con su
        # bomba, su CDT y su costo viejos en pantalla.
        #
        # `entradas_cambiaron()` lo resuelve comparando la huella guardada
        # con la de ahora (ver `firma_entradas` en calculos/models.py), así
        # que no hay camino de escritura que se pueda olvidar. Se refleja
        # en el MISMO campo `estado` que la pantalla ya sabe leer: para
        # quien mira, "se dimensionó y dejó de valer" es una sola cosa,
        # sea el trazo o el pozo lo que se movió.
        # `pr` es None en una parcela que no se ha dimensionado nunca: el
        # diccionario de abajo cuelga de un `if pr else None` que está al
        # final, así que esta línea corre igual y tiene que aguantarlo.
        obsoleto_por_entradas = bool(pr and pr.entradas_cambiaron())
        # ¿Cambiaron las REGLAS (un parámetro del cálculo o el Kc de uno de sus
        # cultivos) después de calcularla? No la invalida —el trazo sigue siendo
        # el mismo—, pero su dueño debe saber que conviene volver a calcular.
        cambio_reglas = None
        if pr:
            from app.calculos.cambios_reglas import cambio_posterior
            # Los cultivos salen de las celdas ya cargadas (sin otra consulta por parcela).
            cultivo_ids = {c.cultivo_id for c in p.celdas if c.cultivo_id} or {p.cultivo_id}
            cambio_reglas = cambio_posterior(pr, cultivo_ids)
        d["propuesta"] = {
            "proyecto_id": pr.id,
            "estado": "obsoleto" if obsoleto_por_entradas else pr.estado_proyecto,
            # Aparte del `estado`, para poder decir POR QUÉ dejó de valer
            # sin que la pantalla tenga que adivinarlo.
            "entradas_cambiaron": obsoleto_por_entradas,
            "reglas_cambiaron": cambio_reglas is not None,
            "reglas_cambiaron_en": cambio_reglas.isoformat() if cambio_reglas else None,
            "costo_total_mxn": float(pr.costo_total_mxn) if pr.costo_total_mxn is not None else None,
            # `num_paneles` se fue con el equipo elegido: cuántos módulos
            # son depende de cuál se compre. La potencia es lo firme.
            "potencia_fv_kwp": float(pr.potencia_fv_kwp) if pr.potencia_fv_kwp is not None else None,
            "deficit_m3_dia": float(pr.deficit_m3_dia) if pr.deficit_m3_dia is not None else None,
            "cdt_m": float(pr.cdt_m) if pr.cdt_m is not None else None,
            "actualizado_en": pr.updated_at.isoformat() if pr.updated_at else None,
            # Junto con `actualizado_en`: la diferencia entre los dos es lo
            # que distingue "recién calculado por primera vez" (los dos
            # iguales) de "se recalculó al menos una vez desde entonces"
            # (`actualizado_en` corrió, `creado_en` no) — ver el porqué
            # largo en parcelasGuardadas.js::normalizar (frontend), que es
            # quien decide "Calculado" vs "Recalculado" en el chip.
            "creado_en": pr.created_at.isoformat() if pr.created_at else None,
            # Se guardaban (`campos_de_resultado`, calculos/routes.py) pero
            # nunca salían de aquí — este dict se arma a mano y no llama a
            # `ProyectoDimensionamiento.to_dict()`, así que agregar esas
            # claves ahí no alcanzaba para que llegaran a esta lista, que es
            # la que de verdad consume el frontend (`parcelasGuardadas.js`).
            # Reportado tal cual: "Tubería al pozo: Sin dato" en un proyecto
            # con el pozo ya marcado — el dato SÍ estaba en la fila
            # (`materiales.conduccion.metros`), solo nunca viajaba hasta acá.
            "materiales": pr.materiales,
            # De dónde salió cada precio, congelado el día del cálculo, y el
            # mismo costo a precio normal. Se guardan en la fila
            # (`calculos/models.py`) pero este listado arma SU propio
            # `propuesta`, así que sin nombrarlos aquí no llegaban a la
            # pantalla: los enlaces a las tiendas volvían a desaparecer al
            # cerrar la propuesta, que es justo lo que se acababa de
            # arreglar. El mismo hueco que ya tuvieron `materiales` y
            # `profundidad_pozo_m` — el dato estaba guardado y no viajaba.
            "precios_referencia": pr.precios_referencia,
            "costo_tipico": pr.costo_tipico,
            "profundidad_pozo_m": (
                float(pr.profundidad_pozo_m) if pr.profundidad_pozo_m is not None else None
            ),
            "origen_profundidad": pr.origen_profundidad,
            # Mismo hueco que las tres de arriba: "HSP promedio" y "Lo que
            # la bomba tiene que dar" salían en blanco ("Sin dato
            # disponible"/"Sin dato") en cualquier parcela ya guardada, no
            # solo recién calculada — el número SÍ estaba guardado
            # (`hsp_promedio`, `requisitos.carga_min_m`/`caudal_min_m3h`),
            # simplemente esta lista no lo traía.
            "hsp_promedio": float(pr.hsp_promedio) if pr.hsp_promedio is not None else None,
            "precipitacion_mm_promedio": (
                float(pr.precipitacion_mm_promedio) if pr.precipitacion_mm_promedio is not None else None
            ),
            "requisitos": pr.requisitos,
            # Los escenarios extra, completos, para poder alternar la vista
            # en la tarjeta sin volver a calcular — ver
            # ProyectoDimensionamiento.to_dict() para la forma exacta.
            "escenario": pr.escenario,
            "escenarios_calculados": escenarios_ligeros(pr.escenarios_calculados),
            # Varias zonas: el proyecto no tiene un sistema propio que
            # enseñar. La pantalla lo necesita para no buscarlo.
            "multizona": any(isinstance(v, dict) and v.get("_agregado")
                             for v in (pr.escenarios_calculados or {}).values()),
            # Si hay con qué armar la memoria de cálculo. Va el BOOLEANO y
            # no la memoria: son varios kB por fila para una pestaña que se
            # abre de vez en cuando, y este listado trae todas las parcelas
            # del usuario. Se pide entera en
            # `GET /calculos/proyectos/<id>/memoria` al abrirla.
            #
            # Sin esto la pantalla no podía distinguir "no hay memoria" de
            # "no te la mandé", y avisaba de que la propuesta se había
            # calculado antes de que el sistema guardara el detalle en
            # propuestas recién hechas, con su detalle guardado.
            "memoria_disponible": pr.memoria_disponible,
            # Derivado, no guardado: si se guardó con una versión del motor
            # más vieja, la vista de "estudio" puede no existir todavía.
            "desactualizado": (pr.version_capacidades or 0) < VERSION_CAPACIDADES_ACTUAL,
            # El desglose por pozo de la propuesta guardada. Mismo hueco que
            # ya tuvieron `materiales`, `precios_referencia` y
            # `profundidad_pozo_m`: este dict se arma A MANO y no llama a
            # `ProyectoDimensionamiento.to_dict()`, así que publicarlo allí
            # no bastaba para que llegara a esta lista, que es la que de
            # verdad consume el frontend (`parcelasGuardadas.js`).
            #
            # Sin esto, una parcela de dos pozos tenía que recalcular las
            # zonas al vuelo cada vez que se abría su detalle para poder
            # enseñarlas, aunque ya estuvieran guardadas. Lista vacía en el
            # caso normal, un solo sistema.
            #
            # Va SIN `escenarios_calculados` por zona: son varios kB por
            # zona y por fila, y este listado trae todas las parcelas del
            # usuario — el mismo criterio que `memoria_disponible`, unas
            # líneas arriba. Quien necesite el detalle de una zona lo pide
            # por `/zonas/dimensionar?detalle=1`.
            "zonas": [
                {k: v for k, v in z.to_dict().items()
                 if k != "escenarios_calculados"}
                for z in sorted(pr.zonas, key=lambda z: z.numero)
            ],
        } if pr else None
        salida.append(d)
    return jsonify({"parcelas": salida, "meta": meta}), 200


def _trazado_de_zonas(proyecto) -> dict | None:
    """El dibujo de TODAS las zonas de un proyecto, fundido en una colección.

    Con varias zonas el proyecto no tiene un trazado propio (no hay una
    bomba de la parcela): la miniatura y el mapa enseñan el de cada pozo."""
    capas = {"equipo": [], "emisores": []}
    from app.calculos.por_zona import con_zona
    for zf in sorted(proyecto.zonas, key=lambda z: z.numero):
        for nombre in capas:
            capas[nombre].extend(con_zona(((zf.trazado or {}).get(nombre) or {}).get("features"), zf.numero))
    if not capas["equipo"] and not capas["emisores"]:
        return None
    return {nombre: {"type": "FeatureCollection", "features": feats}
            for nombre, feats in capas.items()}


def _aplicar_overrides_cultivo(parcela, crudo):
    """Escribe el override por cultivo. `None` si fue bien, o la respuesta de error.

    Extraído para que el ALTA y la edición usen el MISMO código. Estaba
    solo en el PATCH, así que una parcela creada con el riego ya elegido
    por cultivo lo perdía en silencio: el alta lo mandaba y nadie lo leía.

    REEMPLAZO TOTAL, igual que las celdas: mandar el objeto entero es lo
    que la pantalla tiene a mano, y un parche por cultivo obligaría a
    inventar cómo se borra una fila.
    """
    if not isinstance(crudo, dict):
        return jsonify({"error": "overrides_cultivo debe ser un objeto"}), 400
    # Se valida CADA clave antes de tocar la base — mismo motivo que el
    # reparto de celdas (ver `_construir_celdas`): antes `int(cultivo_id)`
    # se aplicaba tal cual, sin comprobar que ese cultivo existiera, así
    # que una sola clave inventada reventaba el COMMIT a medio reemplazo
    # (la fila vieja ya borrada, la nueva nunca llegó a insertarse).
    for cultivo_id in crudo:
        if _cultivo_o_none(cultivo_id) is False:
            return jsonify({"error": f"cultivo_id {cultivo_id} no existe"}), 400
    ParcelaCultivo.query.filter_by(parcela_id=parcela.id).delete()
    for cultivo_id, campos in crudo.items():
        campos = campos or {}
        fila = ParcelaCultivo(parcela_id=parcela.id,
                              cultivo_id=int(cultivo_id))
        # Cada eje con SU rango, y ahí está la gracia: de gotero a gotero
        # nunca pasa de un metro, así que un 0.75 en ese campo es casi
        # siempre una separación de CINTAS contestada a la pregunta
        # equivocada — y si se colara, daría una fracción mojada de 1.0
        # («se riega todo») más 2.5 veces la cinta de más. Revienta aquí.
        for campo, tope in (("separacion_cintas_m", 20),
                            ("separacion_goteros_m", 1),
                            ("ancho_mojado_m", 20)):
            valor = campos.get(campo)
            if valor is None:
                continue
            try:
                valor = float(valor)
            except (TypeError, ValueError):
                return jsonify({"error": f"{campo} debe ser un número"}), 400
            if not (0 < valor <= tope):
                return jsonify({
                    "error": f"{campo} va en METROS y entre 0 y {tope}",
                }), 400
            setattr(fila, campo, valor)
        siembra = campos.get("fecha_siembra")
        if siembra:
            from datetime import date as _d2
            try:
                fila.fecha_siembra = _d2.fromisoformat(str(siembra))
            except ValueError:
                return jsonify({
                    "error": "fecha_siembra debe ser ISO (AAAA-MM-DD)",
                }), 400
        # Con qué se riega ESTE cultivo. La parcela sigue siendo un
        # solo sistema: la bomba se dimensiona a la presión mayor y los
        # sectores no mezclan método, así que cada uno riega en su
        # turno y no hacen falta reguladores de presión.
        metodo = campos.get("metodo_riego_id")
        if metodo is not None:
            from app.parcelas.models import MetodoRiego
            vivo = MetodoRiego.query.filter_by(
                id=int(metodo), activo=True).filter(
                MetodoRiego.deleted_at.is_(None)).first()
            if vivo is None:
                return jsonify({
                    "error": f"metodo_riego_id {metodo} no está activo",
                }), 400
            fila.metodo_riego_id = vivo.id

        # Una fila con todos los campos vacíos no dice nada: sería una
        # herencia escrita a mano, y confundiría al leerla.
        if any((fila.separacion_cintas_m, fila.separacion_goteros_m,
                fila.ancho_mojado_m, fila.fecha_siembra, fila.metodo_riego_id)):
            db.session.add(fila)
    return None


@gis_bp.post("/parcelas/validar-suelo")
@jwt_required()
def validar_suelo_parcela():
    """
    ¿Se puede trazar aquí? La misma regla que al guardar (gis/suelo_urbano.py).
    ---
    post:
      summary: Valida que un trazo no caiga sobre la ciudad
      description: >
        La pantalla lo pregunta mientras se marcan las esquinas, para avisar
        antes de guardar. No sustituye a la validación del alta: crear,
        redibujar, restaurar y dimensionar la aplican igual.
      tags: [Parcelas]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: "`{ok: true}` o `{ok: false, error, motivo, zonas}`"
        '400':
          description: GeoJSON inválido
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    from shapely.geometry import shape
    from app.gis.sitio import avisos_de_parcela, resumen_suelo
    from app.gis.suelo_urbano import conflicto_suelo, mensaje_suelo
    geom = shape(geojson_geom)
    # Sugerencias del sitio (no impiden nada, no tocan el cálculo): viajan
    # con la respuesta para que el trazado las enseñe sin otra consulta.
    avisos = avisos_de_parcela(geom)
    sobre_ciudad = conflicto_suelo(geom)
    if not sobre_ciudad:
        return jsonify({"ok": True, "avisos": avisos, "suelo": resumen_suelo(geom)})
    return jsonify({"ok": False, **mensaje_suelo(sobre_ciudad), "avisos": avisos})


@gis_bp.post("/parcelas/validar-equipo")
@jwt_required()
def validar_equipo_parcela():
    """
    ¿Puede ir ahí la zona del equipo de cada zona? (gis/recinto_equipo.py)
    ---
    post:
      summary: Valida el recinto del equipo (bomba, controlador y paneles)
      description: >
        La pantalla lo pregunta en el paso del pozo. Cuerpo: `geometry` (el
        trazo), `parcela_id` opcional (la que se edita, para no compararla
        consigo misma) y `equipos: [{numero, punto_equipo, orientacion_equipo_grados}]`.
        No sustituye a la validación de crear y editar: la aplican igual.
      tags: [Parcelas]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: "`{ok, conflictos: [{numero, codigo, motivo, texto, error, recinto, zonas?}]}`"
        '400':
          description: Cuerpo inválido
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    forma, _, error = _forma_del_trazo(geojson_geom)
    if error is not None:
        return error
    equipos = data.get("equipos")
    if not isinstance(equipos, list) or not 1 <= len(equipos) <= 10:
        return jsonify({"error": "equipos va de 1 a 10 zonas"}), 400
    usuario_id, excluir = int(get_jwt_identity()), None
    if data.get("parcela_id") is not None:
        try:
            parcela, error = _duena_o_403(int(data["parcela_id"]))
        except (TypeError, ValueError):
            return jsonify({"error": "parcela_id inválido"}), 400
        if error:
            return error
        usuario_id, excluir = parcela.usuario_id, parcela.id
    from app.gis.recinto_equipo import conflicto_equipo, vertices_de
    vertices, conflictos = vertices_de(forma), []
    for e in equipos:
        if not isinstance(e, dict):
            return jsonify({"error": "Cada equipo es {numero, punto_equipo, orientacion_equipo_grados}"}), 400
        _, error = _punto_equipo_wkt(e.get("punto_equipo"))
        if error or e.get("punto_equipo") is None:
            return error or (jsonify({"error": "Falta punto_equipo"}), 400)
        rumbo, error = _orientacion_o_none(e.get("orientacion_equipo_grados"))
        if error:
            return error
        try:
            numero = int(e.get("numero") or 1)
        except (TypeError, ValueError):
            return jsonify({"error": "numero inválido"}), 400
        punto = (float(e["punto_equipo"][0]), float(e["punto_equipo"][1]))
        c = conflicto_equipo(usuario_id, vertices, punto, rumbo, excluir_id=excluir, numero=numero)
        if c:
            conflictos.append(c)
    return jsonify({"ok": not conflictos, "conflictos": conflictos})


@gis_bp.get("/parcelas/<int:parcela_id>/sitio")
@jwt_required()
def sitio_de_parcela(parcela_id: int):
    """
    Lo que el sitio dice de esta parcela (gis/sitio.py): suelo estimado
    (arcilla, arena, pH y la tierra del catálogo que más se le parece),
    sugerencias del terreno y, si ya tiene pozo, las de su punto. SUGERENCIAS
    aproximadas: no entran al cálculo, salvo la tierra automática.
    ---
    get:
      tags: [Parcelas]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: "`{suelo, avisos, avisos_pozo}`"
        '403':
          description: No es tu parcela
    """
    parcela, error = _duena_o_403(parcela_id)
    if error:
        return error
    from geoalchemy2.shape import to_shape
    from app.gis.sitio import avisos_de_parcela, avisos_de_pozo, resumen_suelo
    geom = to_shape(parcela.geom)
    punto = to_shape(parcela.punto_equipo) if parcela.punto_equipo is not None else None
    return jsonify({
        "suelo": resumen_suelo(geom),
        "avisos": avisos_de_parcela(geom),
        "avisos_pozo": avisos_de_pozo(punto.x, punto.y) if punto else [],
    })


@gis_bp.post("/pozo/avisos-sitio")
@jwt_required()
def avisos_sitio_pozo():
    """
    Sugerencias del sitio para donde irá el pozo (gis/sitio.py).
    ---
    post:
      summary: Qué dice el sitio de un punto para el pozo
      tags: [Parcelas]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: "`{avisos: [{clave, prioridad, titulo, texto}]}`"
        '400':
          description: Punto inválido
    """
    data = request.get_json(silent=True) or {}
    try:
        lon, lat = float(data["lng"]), float(data["lat"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "Falta el punto (lng, lat)"}), 400
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        return jsonify({"error": "Punto fuera de rango"}), 400
    from app.gis.sitio import avisos_de_pozo
    return jsonify({"avisos": avisos_de_pozo(lon, lat)})


def _fijar_temporada(parcela, crudo):
    """Pone la temporada de siembra (o la quita con None). Devuelve la
    respuesta de error si el id no es de una temporada activa."""
    if crudo is None:
        parcela.temporada_siembra_id = None
        return None
    from app.parcelas.models import TemporadaSiembra
    try:
        fila = TemporadaSiembra.query.filter_by(id=int(crudo), activo=True).first()
    except (TypeError, ValueError):
        fila = None
    if fila is None:
        return jsonify({"error": f"temporada_siembra_id {crudo} no existe"}), 400
    parcela.temporada_siembra_id = fila.id
    return None


@gis_bp.post("/parcelas")
@jwt_required()
def crear_parcela():
    """
    Crea una nueva parcela.
    ---
    post:
      summary: Crea parcela
      tags: [Parcelas]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ParcelaInputSchema'
      responses:
        '201':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcela:
                    $ref: '#/components/schemas/ParcelaSchema'
        '400':
          description: Request inválido
    """
    identity = int(get_jwt_identity())
    data = request.get_json(silent=True) or {}

    geojson_geom = data.get("geometry")
    nombre = data.get("nombre") if isinstance(data.get("nombre"), str) else ""
    nombre = nombre.strip()

    if not geojson_geom or not nombre:
        return jsonify({"error": "nombre y geometry (GeoJSON) son requeridos"}), 400
    if len(nombre) > 200:
        return jsonify({"error": "El nombre es demasiado largo (máximo 200 letras)."}), 400

    # ── Candado corto contra el doble envío ──────────────────────────────
    #
    # Reportado con evidencia de log real: dos POST idénticos, 201 y 201,
    # de la MISMA sesión — un segundo aparte una vez, siete segundos la
    # otra. Dos parcelas iguales, mismo nombre, mismo trazo. La causa de
    # fondo era el frontend (un doble toque en "Guardar" sin nada que lo
    # bloqueara, ya corregido en NuevaParcelaModal.jsx), pero esto es la
    # segunda barrera: si algo del lado del cliente vuelve a fallar —una
    # reconexión que reintenta, un doble toque que se cuele por otro
    # camino—, aquí se corta también.
    #
    # La clave lleva el CONTENIDO (nombre + geometría), no solo el
    # usuario: un candado por usuario a secas habría bloqueado crear DOS
    # parcelas DISTINTAS seguidas, que es un caso real y legítimo (varias
    # parcelas trazadas una tras otra en la misma sesión).
    import hashlib
    import json

    from app.common.candado import tomar

    huella = hashlib.sha256(
        f"{nombre}|{json.dumps(geojson_geom, sort_keys=True)}".encode()
    ).hexdigest()
    if not tomar(f"crear-parcela:{identity}:{huella}", 8):
        return jsonify({
            "error": "Esta parcela ya se está guardando. Espera un momento.",
        }), 409

    # ── Un invitado, pocas parcelas (`MAX_PARCELAS_INVITADO`) ───────────
    #
    # Quien dimensiona sin cuenta puede hacerlo con SU terreno, no con
    # veinte. Eran UNA, y la guía de la primera vez ya gasta una de
    # práctica: no quedaba para la de verdad (reportado). Tres. El límite no es técnico: sin él, una sesión sin registrar es
    # un almacenamiento gratuito e ilimitado que además no se puede
    # reclamar a nadie, y las estadísticas de "dimensionó sin cuenta"
    # dejarían de contar personas para contar intentos.
    #
    # Se cuentan las suyas y no las borradas: si borra una, hace sitio.
    # `limite_parcelas` le dice al frontend que el remedio también es
    # borrar (la guía lo explica y se suspende).
    if es_invitado():
        if _invitado_sin_lugar(identity):
            return rechazo_de_invitado(
                f"tener más de {MAX_PARCELAS_INVITADO} parcelas",
                limite_parcelas=MAX_PARCELAS_INVITADO,
                # Corto: el aviso lleva además su botón «Crear cuenta».
                detalle="Borra una en Mis parcelas o crea tu cuenta.")

    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400

    geom_shapely, area_ha, error = _forma_del_trazo(geojson_geom)
    if error is not None:
        return error
    geom_wkt = geom_shapely.wkt
    centroide_wkt = geom_shapely.centroid.wkt

    # Sin encimarse con otra parcela del mismo agricultor (ver gis/traslape.py).
    from app.gis.traslape import mensaje_traslape, traslape_con_otras
    encimada = traslape_con_otras(identity, geom_wkt)
    if encimada:
        return jsonify(mensaje_traslape(encimada)), 409
    # Ni sobre la ciudad: calles, edificios, infraestructura, sitios
    # históricos o suelo construido (ver gis/suelo_urbano.py).
    from app.gis.suelo_urbano import conflicto_suelo, mensaje_suelo
    sobre_ciudad = conflicto_suelo(geom_shapely)
    if sobre_ciudad:
        return jsonify(mensaje_suelo(sobre_ciudad)), 409

    # El frontend manda el municipio como NOMBRE (geocodificación inversa
    # del centro del trazado, ver utils/lugarCercano.js), no como id — se
    # resuelve aquí contra gis.municipio. Sin match (nombre raro, o el
    # geocodificador dio algo que no es un municipio de Yucatán) se guarda
    # sin municipio_id en vez de rechazar la parcela entera por esto.
    municipio_id = data.get("municipio_id")
    municipio_nombre = data.get("municipio")
    if not municipio_id and municipio_nombre:
        from app.gis.models import Municipio
        municipio = Municipio.query.filter(
            db.func.lower(Municipio.nomgeo) == municipio_nombre.strip().lower(),
        ).first()
        municipio_id = municipio.id if municipio else None

    # Si el nombre no casó —o no vino— se resuelve por GEOMETRÍA: el
    # municipio que contiene el centroide del trazado. Es más fiable que el
    # nombre, porque la geocodificación inversa devuelve el POBLADO, que
    # muchas veces no se llama como el municipio.
    #
    # Antes no había este respaldo y el frontend mandaba 'Yucatán' cuando
    # no sabía. Yucatán es el estado: no casa contra ningún `nomgeo`, así
    # que la parcela se guardaba sin municipio y sin avisar — de ahí la #32,
    # con el mismo centroide que la #31 pero sin ubicación en la tarjeta.
    if not municipio_id:
        # Por CENTROIDE MÁS CERCANO, no por contención: los 106 municipios
        # de gis.municipio tienen `geom` en NULL —solo se cargaron los
        # centroides—, así que un ST_Contains no casaría nunca y este
        # respaldo no serviría de nada. Con el operador <-> el índice GiST
        # de `centroide` sí entra.
        #
        # Es una aproximación: el centroide más cercano no siempre es el
        # municipio que te contiene, sobre todo en los alargados. Para
        # elegir el clima del dimensionamiento alcanza —los municipios de
        # Yucatán miden decenas de km y las series climáticas son
        # regionales—, pero se acota a 50 km para no asignar un municipio
        # de Yucatán a una parcela trazada en otro estado.
        municipio = municipio_de_wkt(centroide_wkt)
        municipio_id = municipio.id if municipio else None

    # Dónde va el pozo/equipo, si el paso "Marca tu pozo" del alta lo trae.
    # Misma validación que el PATCH de después (`_punto_equipo_wkt`) — no
    # es obligatorio en el alta: sin él, `/dimensionar` cae al respaldo de
    # siempre hasta que se marque, igual que una parcela vieja sin este dato.
    punto_equipo_wkt, error = _punto_equipo_wkt(data.get("punto_equipo"))
    if error is not None:
        return error
    # Rumbo del bloque de equipo, si se eligió un preset ("|"/"_"/diagonal)
    # junto con el punto — mismo criterio: opcional, mismo validador que el
    # PATCH de después.
    orientacion, error = _orientacion_o_none(data.get("orientacion_equipo_grados"))
    if error is not None:
        return error
    pozo_existente, error = _pozo_existente_o_none(data.get("pozo_existente"))
    if error is not None:
        return error
    # La zona del equipo, como parte del área (ver gis/recinto_equipo.py).
    if punto_equipo_wkt is not None:
        error = _equipo_409(identity, geom_shapely, data.get("punto_equipo"), orientacion)
        if error is not None:
            return error

    # Qué tan lejos está el pozo, si en "Marca tu pozo" no se marcó y se
    # eligió una distancia en su lugar. Mismo rango que el PATCH.
    longitud_tuberia = _numero_o_none(data.get("longitud_tuberia_m"), 0, 2000)
    if longitud_tuberia is False:
        return jsonify({"error": "longitud_tuberia_m va entre 0 y 2000 metros",
                        "detalle": {"longitud_tuberia_m": ["Entre 0 y 2000 m."]}}), 400

    cultivo_id = _cultivo_o_none(data.get("cultivo_id"))
    if cultivo_id is False:
        return jsonify({"error": f"cultivo_id {data.get('cultivo_id')} no existe"}), 400
    # SIN `metodo_riego_id` a nivel parcela: la técnica de riego es del
    # MECATE, por el cultivo que lleva (`overrides_cultivo`, más abajo).
    # Una parcela es geometría y no siembra nada. Lo que llegue con esa
    # clave en el cuerpo se ignora en vez de rechazarse: el atajo de
    # "regar todos los cultivos igual" ya manda los overrides de todos, y
    # cortar aquí rompería a un cliente viejo sin ganar nada.

    parcela = Parcela(
        nombre=nombre,
        usuario_id=identity,
        geom=f"SRID=4326;{geom_wkt}",
        centroide=f"SRID=4326;{centroide_wkt}",
        area_m2=round(area_ha * 10_000, 2),
        cultivo_id=cultivo_id,
        ciclo_riego=data.get("ciclo_riego"),
        municipio_id=municipio_id,
        punto_equipo=punto_equipo_wkt,
        orientacion_equipo_grados=orientacion,
        pozo_existente=pozo_existente,
        longitud_tuberia_m=longitud_tuberia,
        # Nace 'borrador': existe el terreno, pero nadie ha corrido aún el
        # cálculo del sistema de riego (ver ProyectoDimensionamiento).
        estado_parcela=data.get("estado_parcela", "borrador"),
        # "angulo": giro de la rejilla en radianes (0 = alineada norte-sur,
        # de siempre) — puesto por "Rotar el trazo" en el frontend (ver
        # utils/rejillaMecates.js::fabricarConversion). Sin guardarlo, al
        # reabrir la parcela la rejilla se reconstruiría sin girar y ya no
        # coincidiría con los mecates reales de `celdas`.
        rejilla_meta={"expandidas": data.get("expandidas", []), "angulo": data.get("angulo", 0)},
    )
    db.session.add(parcela)
    db.session.flush()  # necesita parcela.id para las celdas

    celdas_nuevas, error = _construir_celdas(parcela.id, data.get("celdas"))
    if error is not None:
        db.session.rollback()
        return error
    for celda in celdas_nuevas:
        db.session.add(celda)

    # El riego por cultivo, si el alta lo trae. Va en la MISMA transacción
    # que la parcela y sus celdas: es una entrada del cálculo, y una
    # parcela guardada sin él dimensionaría con supuestos que el agricultor
    # ya había corregido en la pantalla anterior.
    if "overrides_cultivo" in data:
        error = _aplicar_overrides_cultivo(
            parcela, data.get("overrides_cultivo") or {})
        if error is not None:
            db.session.rollback()
            return error

    # El eje de goteros, si el asistente lo trae. Mismo criterio que el
    # riego por cultivo: es una entrada del cálculo y se pregunta en el
    # alta, así que no puede quedarse fuera de la parcela recién creada y
    # obligar a entrar al detalle para volver a contestarlo.
    #
    # Se guarda la FK, nunca el número: el preset se resuelve al leer
    # (`separacion_con_origen`), así que corregir el catálogo corrige todas
    # las parcelas en vez de dejar copias viejas.
    if data.get("gotero_preset_id") is not None:
        from app.parcelas.models import SeparacionCintaPreset
        fila = SeparacionCintaPreset.query.filter_by(
            id=int(data["gotero_preset_id"]), activo=True,
            eje="entre_goteros").first()
        if fila is None:
            db.session.rollback()
            return jsonify({
                "error": f"gotero_preset_id {data['gotero_preset_id']} no "
                         f"existe o no es del eje de goteros"}), 400
        parcela.gotero_preset_id = fila.id

    # Cuándo se siembra, si el asistente lo preguntó. Sin él, «no sé /
    # todo el año» (el peor caso).
    if data.get("temporada_siembra_id") is not None:
        error = _fijar_temporada(parcela, data["temporada_siembra_id"])
        if error is not None:
            db.session.rollback()
            return error

    # El tendido de la tubería, AL FINAL y no junto a `punto_equipo`: se
    # valida contra los mecates sembrados (que no los cruce), y esos acaban
    # de insertarse arriba. Un `flush` para que PostGIS los vea dentro de
    # esta misma transacción, sin comprometerla todavía.
    if data.get("red_conduccion"):
        db.session.flush()
        red, error = _validar_red_conduccion(parcela.id, data.get("red_conduccion"))
        if error is not None:
            db.session.rollback()
            return error
        from app.calculos.trazado import marcar_manguera
        parcela.red_conduccion = marcar_manguera(parcela, red)

    db.session.commit()
    return jsonify({"parcela": parcela.to_dict(incluir_celdas=True)}), 201


# Piezas del mismo tipo en la conducción de una parcela. Es un tope de
# cordura, no una regla de ingeniería: un tendido de pozo a milpa lleva
# unas pocas piezas por tipo, y quien mande cien está tecleando mal o
# probando qué aguanta la API. Cada pieza suma su K a la pérdida de carga
# y con ella a la bomba que se propone, así que un número absurdo no se
# queda en absurdo: se convierte en una compra.
_MAX_ACCESORIOS = 50


# El tope de la pantalla (client/src/mapa/mecates.js, MAX_MECATES_PARCELA):
# 2500 mecates de 400 m². Con 1 % de holgura: la pantalla mide el área con
# otra fórmula y en el borde podría dar 99.9 ha donde aquí sale 100.05.
MAX_AREA_PARCELA_M2 = 2500 * 400 * 1.01


def _forma_del_trazo(geojson_geom):
    """`(forma, area_ha, None)` o `(None, None, respuesta_400)`.

    Lo mismo que bloquea la pantalla al trazar (NuevaParcela.jsx,
    `errorTrazo`): un polígono, sin orillas cruzadas y no más grande que el
    tope. Aquí también, para que una petición a mano no se lo salte.
    Va después de `validar_geometry` (estructura y rango de coordenadas).
    """
    from shapely.geometry import shape

    def mal(texto, codigo="trazo_invalido"):
        return None, None, (jsonify({"error": texto, "codigo": codigo}), 400)

    if geojson_geom.get("type") != "Polygon":
        return mal("El trazo tiene que ser un polígono (Polygon).")
    try:
        forma = shape(geojson_geom)
        area_ha = calcular_area_ha(geojson_geom)
    except (ValueError, TypeError):
        return mal("El trazo necesita al menos tres esquinas.")
    if not forma.is_valid:
        return mal("Dos orillas del trazo se cruzan: mueve una esquina.", "trazo_cruzado")
    if area_ha * 10_000 > MAX_AREA_PARCELA_M2:
        return mal("Es demasiado grande: el máximo son 2,500 mecates (100 ha).", "trazo_enorme")
    if area_ha <= 0:
        return mal("El trazo no tiene superficie.")
    return forma, area_ha, None


def _equipo_409(usuario_id, forma, punto, orientacion, excluir_id=None, numero=None):
    """El 409 si la zona del equipo cae donde no se puede (gis/recinto_equipo.py)."""
    from app.gis.recinto_equipo import conflicto_equipo, vertices_de
    c = conflicto_equipo(usuario_id, vertices_de(forma), (float(punto[0]), float(punto[1])),
                         orientacion, excluir_id=excluir_id, numero=numero)
    return (jsonify(c), 409) if c else None


def _cambio_equipo(guardado, nuevo):
    """¿Cambió el punto o el rumbo? Comparar con holgura de coma flotante."""
    if guardado is None or nuevo is None:
        return guardado is not nuevo
    return any(abs(float(a) - float(b)) > 1e-9 for a, b in zip(guardado, nuevo))


def _equipo_de_patch(parcela, fila, data, forma=None, excluir_id=None, numero=None):
    """El 409 del equipo para un PATCH/POST de `fila` (la parcela o una
    zona), con lo que cambie en `data` encima de lo guardado; o None.

    `forma` es el trazo nuevo si viene; si no, el guardado de `parcela`.
    """
    from geoalchemy2.shape import to_shape
    guardado = to_shape(fila.punto_equipo) if fila.punto_equipo is not None else None
    guardado = (guardado.x, guardado.y) if guardado is not None else None
    punto = data.get("punto_equipo", guardado)
    rumbo_guardado = fila.orientacion_equipo_grados
    rumbo = data.get("orientacion_equipo_grados", rumbo_guardado)
    if punto is None:
        return None
    try:
        punto = (float(punto[0]), float(punto[1]))
        rumbo = None if rumbo in (None, "") else float(rumbo)
    except (TypeError, ValueError, IndexError):
        return None  # el validador de cada campo da su 400 después
    if rumbo is not None and not 0 <= rumbo < 360:
        return None  # rumbo fuera de rango: también es del validador (400), no del sitio (409)
    cambio = (forma is not None or _cambio_equipo(guardado, punto)
              or _cambio_equipo(None if rumbo_guardado is None else (rumbo_guardado,),
                                None if rumbo is None else (rumbo,)))
    if not cambio:
        return None
    if forma is None:
        forma = to_shape(parcela.geom)
    return _equipo_409(parcela.usuario_id, forma, punto, rumbo, excluir_id=excluir_id, numero=numero)


def _punto_equipo_wkt(crudo):
    """`[lng, lat]` -> WKT, o `(None, (respuesta_json, 400))` si no vale.

    Compartida entre `crear_parcela` (paso "Marca tu pozo" del alta) y
    `actualizar_parcela_trazada` (moverlo después) — la misma validación
    en los dos sitios, no una copia que se puede desincronizar. El error
    se devuelve YA armado como tupla `(jsonify(...), 400)`: quien llama
    solo hace `return error` tal cual, sin recordar el código de estado.
    """
    if crudo is None:
        return None, None
    try:
        lng, lat = float(crudo[0]), float(crudo[1])
    except (TypeError, ValueError, IndexError):
        return None, (jsonify({"error": "punto_equipo debe ser [lng, lat]"}), 400)
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        return None, (jsonify({
            "error": "punto_equipo fuera de rango: ¿lng y lat al revés?",
        }), 400)
    return f"SRID=4326;POINT({lng} {lat})", None


def _orientacion_o_none(crudo):
    """Rumbo en grados -> `(valor, None)`, o `(None, (respuesta_json, 400))`.

    Mismo patrón que `_punto_equipo_wkt`: compartida entre `crear_parcela`
    y `actualizar_parcela_trazada`. `None`/'' borra la orientación (vuelve
    al cálculo automático), no es un error.
    """
    if crudo is None or crudo == "":
        return None, None
    try:
        grados = float(crudo)
    except (TypeError, ValueError):
        return None, (jsonify({
            "error": "orientacion_equipo_grados debe ser un número",
        }), 400)
    if not (0 <= grados < 360):
        return None, (jsonify({
            "error": "orientacion_equipo_grados va de 0 a 360 (0 = Norte, "
                     "sentido horario)",
        }), 400)
    return grados, None


def _pozo_existente_o_none(crudo):
    """`true`/`false`/`null` -> `(valor, None)`, o `(None, (respuesta, 400))`.
    Booleano estricto: un "false" en texto sería verdadero."""
    if crudo is None or isinstance(crudo, bool):
        return crudo, None
    return None, (jsonify({"error": "pozo_existente tiene que ser true, false o null"}), 400)


def _numero_o_none(crudo, minimo, maximo):
    """Número dentro de rango, None si viene vacío, False si no vale.

    False como "inválido" y no una excepción porque quien llama tiene que
    responder un 400 con el motivo, y `None` ya significa otra cosa: que se
    está borrando el dato a propósito.
    """
    if crudo is None or crudo == "":
        return None
    try:
        valor = float(crudo)
    except (TypeError, ValueError):
        return False
    return valor if minimo < valor <= maximo else False


# ── `cultivo_id`: existe de verdad, o se rechaza ───────────────────────
#
# Antes se asignaban tal cual llegaran (`parcela.cultivo_id =
# data.get("cultivo_id")`), sin comprobar nada — a diferencia de
# `textura_suelo_id`/`separacion_preset_id`/`accesorios_preset_id` unas
# líneas más abajo (`actualizar_parcela`) y de `metodo_riego_id` dentro de
# `_aplicar_overrides_cultivo`, que SÍ validan contra la base con este
# mismo protocolo. Un id inventado no lo rechazaba nadie aquí: pasaba
# todo esto y recién reventaba en el COMMIT como un IntegrityError de la
# restricción de clave foránea — un 500 genérico (el handler global lo
# atrapa, así que no se filtra nada, pero tampoco dice qué pasó) en vez de
# un 400 con el motivo real. Mismo protocolo de tres estados que
# `_numero_o_none`: `None` = no se pidió ninguno, `False` = el id no vale.
def _cultivo_o_none(crudo):
    """`Cultivo` no tiene `activo` ni `deleted_at` (es un catálogo simple,
    ver parcelas/models.py): basta con que exista la fila."""
    if crudo is None or crudo == "":
        return None
    try:
        cid = int(crudo)
    except (TypeError, ValueError):
        return False
    from app.parcelas.models import Cultivo
    return cid if db.session.get(Cultivo, cid) is not None else False


# Sin `_metodo_riego_o_none`: existía para validar el método a nivel
# parcela, que ya no existe. La misma comprobación (que el método esté
# activo y no dado de baja) sigue haciéndose para el override de CADA
# cultivo, en línea, dentro de `_aplicar_overrides_cultivo`.



@gis_bp.patch("/parcelas/<int:parcela_id>")
@jwt_required()
def actualizar_parcela(parcela_id: int):
    """
    Actualiza una parcela existente — nombre, método de riego, estado, el
    reparto de cultivo por mecate y, si se manda `geometry`, el TRAZO.

    ── Redimensionar cuesta el reparto, y hay que decirlo ──────────────

    Durante un tiempo el trazo era intocable ("si cambia el trazado, es
    una parcela nueva"), y eso dejaba a un agricultor que se equivocó por
    una esquina sin más salida que volver a empezar. Pero permitirlo tiene
    una consecuencia que no se ve y que hay que declarar:

    Las claves de los mecates ("12,7") no son identificadores sueltos: se
    calculan desde `vertices[0]`, que es el ancla de la rejilla (ver
    `celdasMecate` en utils/rejillaMecates.js). Mover el trazo mueve el
    ancla, y con ella TODA la numeración — el mecate "12,7" del trazo
    nuevo no es el mismo terreno que el "12,7" del viejo.

    Así que el reparto no se puede conservar por clave: sería repartir
    cultivos sobre mecates equivocados y nadie lo notaría, porque el mapa
    se vería lleno de color igual. Se conserva por GEOMETRÍA — cada celda
    vieja se queda si su terreno sigue dentro del trazo nuevo— y lo que
    caiga fuera se pierde. La respuesta dice cuántos, para que la pantalla
    pueda avisar en vez de que el agricultor lo descubra mirando.

    Y el dimensionamiento guardado deja de valer: se calculó sobre otra
    superficie. Se marca como recalculable en vez de borrarlo — el
    agricultor puede querer ver lo que tenía antes de rehacerlo.
    ---
    patch:
      summary: Actualiza parcela
      tags: [Parcelas]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: parcela_id
          schema:
            type: integer
          required: true
      responses:
        '200':
          description: OK
        '403':
          description: Sin permisos
        '404':
          description: Parcela no encontrada
    """
    claims = get_jwt()
    identity = int(get_jwt_identity())
    data = request.get_json(silent=True) or {}

    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        return jsonify({"error": "Parcela no encontrada"}), 404
    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos para editar esta parcela"}), 403

    # ── El trazo, si se manda ──────────────────────────────────────────
    #
    # Va PRIMERO: si el trazo cambia, las celdas que vengan en esta misma
    # petición tienen que medirse contra el polígono nuevo, no contra el
    # viejo. Ver el bloque de la docstring para por qué el reparto no se
    # puede conservar por clave.
    mecates_perdidos = 0
    trazo_cambio = False
    forma = None
    if "geometry" in data and data.get("geometry"):
        nueva_geom = data.get("geometry")
        err = validar_geometry(nueva_geom)
        if err:
            return jsonify({"error": err}), 400
        forma, _, error = _forma_del_trazo(nueva_geom)
        if error is not None:
            return error

    if forma is not None:
        # El trazo nuevo tampoco puede encimarse con otra parcela (ver
        # gis/traslape.py) — contra las del DUEÑO, aunque edite un admin.
        from app.gis.traslape import mensaje_traslape, traslape_con_otras
        encimada = traslape_con_otras(parcela.usuario_id, forma.wkt, excluir_id=parcela.id)
        if encimada:
            return jsonify(mensaje_traslape(encimada)), 409
        # Ni sobre la ciudad (ver gis/suelo_urbano.py).
        from app.gis.suelo_urbano import conflicto_suelo, mensaje_suelo
        sobre_ciudad = conflicto_suelo(forma)
        if sobre_ciudad:
            return jsonify(mensaje_suelo(sobre_ciudad)), 409

    # La zona del equipo (gis/recinto_equipo.py), ANTES de tocar nada de la
    # fila: si el trazo, el pozo o el rumbo cambian, el recinto con los
    # valores finales tiene que poder ir ahí. Solo si algo de eso cambia:
    # editar el nombre de una parcela de antes de la regla no se bloquea.
    error = _equipo_de_patch(parcela, parcela, data, forma, excluir_id=parcela.id)
    if error is not None:
        return error

    if forma is not None:
        parcela.geom = f"SRID=4326;{forma.wkt}"
        parcela.centroide = f"SRID=4326;{forma.centroid.wkt}"
        area_ha = calcular_area_ha(nueva_geom)
        parcela.area_m2 = round(area_ha * 10_000, 2)
        parcela.rejilla_meta = {"expandidas": data.get("expandidas", []), "angulo": data.get("angulo", 0)}
        trazo_cambio = True

        # Las celdas que ya no caben. Se comparan por GEOMETRÍA —su
        # centroide contra el polígono nuevo— y no por clave, porque las
        # claves se recalculan desde el ancla y con el trazo movido dejan
        # de señalar el mismo terreno.
        #
        # Solo si esta petición NO trae celdas nuevas: cuando las trae, el
        # bloque de más abajo las reemplaza enteras y podarlas aquí sería
        # trabajo tirado.
        if "celdas" not in data:
            fuera = [
                c for c in ParcelaCelda.query.filter_by(parcela_id=parcela.id)
                if db.session.scalar(
                    db.select(db.func.ST_Contains(
                        db.func.ST_GeomFromEWKT(f"SRID=4326;{forma.wkt}"),
                        db.func.ST_Centroid(c.geom)))) is False
            ]
            mecates_perdidos = len(fuera)
            for c in fuera:
                db.session.delete(c)

        # El dimensionamiento guardado se calculó sobre otra superficie:
        # deja de valer. Se marca en vez de borrarse — el agricultor puede
        # querer ver lo que tenía antes de rehacerlo.
        from app.calculos.models import ProyectoDimensionamiento
        (ProyectoDimensionamiento.query
         .filter_by(parcela_id=parcela.id, deleted_at=None)
         .update({"estado_proyecto": "obsoleto"}))
        parcela.estado_parcela = "borrador"

    if "nombre" in data:
        nombre = (data.get("nombre") or "").strip()
        if not nombre:
            return jsonify({"error": "nombre no puede quedar vacío"}), 400
        parcela.nombre = nombre
    if "cultivo_id" in data:
        cultivo_id = _cultivo_o_none(data.get("cultivo_id"))
        if cultivo_id is False:
            return jsonify({"error": f"cultivo_id {data.get('cultivo_id')} no existe"}), 400
        parcela.cultivo_id = cultivo_id
    if "ciclo_riego" in data:
        parcela.ciclo_riego = data.get("ciclo_riego")
    if "estado_parcela" in data:
        parcela.estado_parcela = data.get("estado_parcela")

    # ── Lo que el cálculo necesita saber de la parcela ──────────────────
    # Validado aquí y no solo por el CHECK de la base: un 400 con el motivo
    # es más útil que un 500 con una violación de restricción.
    if "fecha_siembra" in data:
        crudo = data.get("fecha_siembra")
        if not crudo:
            parcela.fecha_siembra = None
        else:
            from datetime import date as _date
            try:
                parcela.fecha_siembra = _date.fromisoformat(str(crudo))
            except ValueError:
                return jsonify({
                    "error": "fecha_siembra debe ser una fecha ISO (AAAA-MM-DD)",
                }), 400
    if "criterio_riego" in data:
        criterio = (data.get("criterio_riego") or "").strip()
        if criterio not in ("reposicion_total", "auxilio"):
            return jsonify({
                "error": "criterio_riego debe ser 'reposicion_total' o 'auxilio'",
            }), 400
        parcela.criterio_riego = criterio
    # `fraccion_riego` se aceptaba con ese nombre; ahora es
    # `fraccion_auxilio`, porque solo describe el riego de auxilio —la
    # fracción MOJADA sale de la geometría y se multiplica aparte. Se
    # admiten los dos nombres para no romper a quien ya integraba.
    if "fraccion_auxilio" in data or "fraccion_riego" in data:
        crudo = data.get("fraccion_auxilio", data.get("fraccion_riego"))
        if crudo is None:
            parcela.fraccion_auxilio = None
        else:
            try:
                fraccion = float(crudo)
            except (TypeError, ValueError):
                return jsonify({"error": "fraccion_auxilio debe ser un número"}), 400
            if not (0 < fraccion <= 1):
                return jsonify({
                    "error": "fraccion_auxilio va entre 0 y 1: es qué parte del "
                             "déficit se repone",
                }), 400
            parcela.fraccion_auxilio = fraccion

    # ── La geometría del goteo, para no teclear la fracción ────────────
    #
    # Con estos dos medidos, la fracción MOJADA se CALCULA
    # (calculos/desde_parcela.py::fraccion_mojada) y lo capturado a mano
    # deja de usarse. Es el parámetro más sensible del modelo: el que
    # reconcilia nuestro resultado con el informe de Valladolid. Un número
    # tecleado ahí no dice de dónde salió; dos medidas con cinta métrica,
    # sí.
    if "textura_suelo_id" in data:
        # De aquí sale el ancho de banda húmeda SUGERIDO cuando no hay
        # medida — que es el caso normal, porque quien todavía no tiene
        # riego no puede medir la banda de un sistema que no existe. Se
        # admite `null` para volver a "no lo sé".
        tid = data.get("textura_suelo_id")
        if tid is None:
            parcela.textura_suelo_id = None
        else:
            from app.parcelas.models import TexturaSuelo
            fila = TexturaSuelo.query.filter_by(id=int(tid), activo=True).first()
            if fila is None:
                return jsonify({"error": f"textura_suelo_id {tid} no existe"}), 400
            parcela.textura_suelo_id = fila.id

    if "temporada_siembra_id" in data:
        # Cuándo se siembra. `null` vuelve a «no sé / todo el año», el
        # peor caso (ver `TemporadaSiembra`).
        error = _fijar_temporada(parcela, data.get("temporada_siembra_id"))
        if error is not None:
            return error

    if "separacion_preset_id" in data:
        # Respaldo de `separacion_cintas_m` cuando ni el cultivo sugiere
        # una ni hay medida — mismo criterio que `textura_suelo_id`
        # arriba. Se admite `null` para volver a "no lo sé".
        sid = data.get("separacion_preset_id")
        if sid is None:
            parcela.separacion_preset_id = None
        else:
            from app.parcelas.models import SeparacionCintaPreset
            fila = SeparacionCintaPreset.query.filter_by(
                id=int(sid), activo=True, eje="entre_cintas").first()
            if fila is None:
                return jsonify({
                    "error": f"separacion_preset_id {sid} no existe o no es "
                             f"del eje de cintas"}), 400
            parcela.separacion_preset_id = fila.id

    if "gotero_preset_id" in data:
        # El otro eje. Mismo patrón que el de cintas, tabla compartida,
        # pero solo se admiten los presets de SU eje: aceptar aquí uno de
        # cintas (0.75 m entre líneas) sería guardar un espaciamiento de
        # goteros imposible y romper el caudal por metro.
        gid = data.get("gotero_preset_id")
        if gid is None:
            parcela.gotero_preset_id = None
        else:
            from app.parcelas.models import SeparacionCintaPreset
            fila = SeparacionCintaPreset.query.filter_by(
                id=int(gid), activo=True, eje="entre_goteros").first()
            if fila is None:
                return jsonify({
                    "error": f"gotero_preset_id {gid} no existe o no es del "
                             f"eje de goteros"}), 400
            parcela.gotero_preset_id = fila.id

    if "accesorios_preset_id" in data:
        # Respaldo de `accesorios` cuando la parcela no los lista a mano.
        # Mismo criterio y misma forma que los dos de arriba.
        aid = data.get("accesorios_preset_id")
        if aid is None:
            parcela.accesorios_preset_id = None
        else:
            from app.parcelas.models import AccesoriosPreset
            fila = AccesoriosPreset.query.filter_by(id=int(aid), activo=True).first()
            if fila is None:
                return jsonify({"error": f"accesorios_preset_id {aid} no existe"}), 400
            parcela.accesorios_preset_id = fila.id

    # El tope va por CAMPO y no compartido: de gotero a gotero nunca pasa
    # de un metro, y ese límite es justo lo que caza el error que este
    # diseño existe para impedir — contestar la separación de cintas en la
    # casilla de los goteros. Con un tope común de 20 m, un 0.75 ahí
    # entraría tan tranquilo y daría un caudal por metro casi tres veces
    # menor del real.
    for campo, etiqueta, tope in (
        ("separacion_cintas_m", "separación entre cintas", 20),
        ("separacion_goteros_m", "separación entre goteros", 1),
        ("ancho_mojado_m", "ancho de la banda húmeda", 20),
    ):
        if campo in data:
            crudo = data.get(campo)
            if crudo is None:
                setattr(parcela, campo, None)
                continue
            try:
                valor = float(crudo)
            except (TypeError, ValueError):
                return jsonify({"error": f"{campo} debe ser un número"}), 400
            if not (0 < valor <= tope):
                return jsonify({
                    "error": f"{campo} va en METROS: {etiqueta} de {valor} m "
                             "no es plausible. ¿Se capturó en centímetros?",
                }), 400
            setattr(parcela, campo, valor)

    # ── Dónde se planta el equipo ──────────────────────────────────────
    #
    # La geometría del TRAZO no se toca aquí (cambiarlo es otra parcela),
    # pero este punto sí: es un dato de operación, no del dibujo, y se
    # marca después de haber ido al terreno.
    if "punto_equipo" in data:
        punto_wkt, error = _punto_equipo_wkt(data.get("punto_equipo"))
        if error is not None:
            return error
        parcela.punto_equipo = punto_wkt
        # Quitar el pozo se lleva la red por delante. El recorrido guardado
        # ARRANCA en ese punto: sin pozo es geometría huérfana, y el motor
        # la seguiría prefiriendo para medir la conducción
        # (`_longitud_conduccion_real`) — o sea que una parcela sin pozo
        # marcado diría que su tubería está "medida" de un trazo que ya no
        # existe. Se detectó porque una prueba que limpiaba el estado dejó
        # de cumplirse al añadir esta tercera fuente.
        #
        # Al MOVER el pozo no se borra aquí: la interfaz manda la red nueva
        # en el mismo PATCH y la escribe unas líneas más abajo. Si no la
        # mandara, la vieja se queda, y eso también es lo correcto: sigue
        # siendo el último recorrido que alguien dibujó a propósito.
        if punto_wkt is None:
            parcela.red_conduccion = None

    if "orientacion_equipo_grados" in data:
        rumbo, error = _orientacion_o_none(data.get("orientacion_equipo_grados"))
        if error is not None:
            return error
        parcela.orientacion_equipo_grados = rumbo
    if "pozo_existente" in data:
        existente, error = _pozo_existente_o_none(data["pozo_existente"])
        if error is not None:
            return error
        parcela.pozo_existente = existente

    # "Usar esta" / "Volver" en la tarjeta de aspersión a más presión de la
    # zona 1. Booleano estricto: un "false" en texto sería verdadero.
    if "aspersion_alta" in data:
        if not isinstance(data["aspersion_alta"], bool):
            return jsonify({"error": "aspersion_alta tiene que ser true o false"}), 400
        parcela.aspersion_alta = data["aspersion_alta"]
    # "Usar aspersores pesados" / "Volver" (cañones). Igual de estricto.
    if "aspersion_pesada" in data:
        if not isinstance(data["aspersion_pesada"], bool):
            return jsonify({"error": "aspersion_pesada tiene que ser true o false"}), 400
        parcela.aspersion_pesada = data["aspersion_pesada"]

    # El tendido de la conducción que trazó la interfaz. Se comprueba antes
    # de guardarlo —forma, largo y que no parta la siembra— porque de ese
    # número sale la pérdida de carga: ver `_validar_red_conduccion`.
    if "red_conduccion" in data:
        red, error = _validar_red_conduccion(parcela.id, data.get("red_conduccion"))
        if error is not None:
            return error
        from app.calculos.trazado import marcar_manguera
        parcela.red_conduccion = marcar_manguera(parcela, red)

    # ── El override por cultivo ────────────────────────────────────────
    #
    # Vacío en el caso normal: la milpa lleva un solo sistema de cintas y
    # todo se hereda de la parcela. Se manda como
    # {cultivo_id: {separacion_cintas_m, ancho_mojado_m, fecha_siembra}}.
    #
    # REEMPLAZO TOTAL, igual que las celdas: mandar el objeto entero es lo
    # que la pantalla tiene a mano, y un parche por cultivo obligaría a
    # inventar cómo se borra una fila.
    if "overrides_cultivo" in data:
        error = _aplicar_overrides_cultivo(
            parcela, data.get("overrides_cultivo") or {})
        if error is not None:
            return error

    # ── La conducción: lo que Darcy-Weisbach necesita de esta parcela ───
    if "longitud_tuberia_m" in data:
        parcela.longitud_tuberia_m = _numero_o_none(
            data.get("longitud_tuberia_m"), 0, 2000)
        if parcela.longitud_tuberia_m is False:
            return jsonify({
                "error": "longitud_tuberia_m va entre 0 y 2000 metros",
            }), 400
    if "diametro_tuberia_pulg" in data:
        parcela.diametro_tuberia_pulg = _numero_o_none(
            data.get("diametro_tuberia_pulg"), 0, 12)
        if parcela.diametro_tuberia_pulg is False:
            return jsonify({
                "error": "diametro_tuberia_pulg va entre 0 y 12 pulgadas",
            }), 400
    if "accesorios" in data:
        accesorios = data.get("accesorios")
        if accesorios in (None, {}):
            parcela.accesorios = None
        elif not isinstance(accesorios, dict):
            return jsonify({
                "error": 'accesorios es un objeto: {"te": 1, "codo_90": 2}',
            }), 400
        else:
            # Se validan contra el catálogo real: un accesorio que no está
            # en calculos.accesorio_k tiene factor K desconocido, y sumaría
            # cero sin que nadie lo note.
            from app.calculos.modelos_parametro import AccesorioK
            conocidos = {a.clave for a in AccesorioK.query.filter_by(activo=True).all()}
            desconocidos = sorted(set(accesorios) - conocidos)
            if desconocidos:
                return jsonify({
                    "error": f"Accesorios que no existen: {', '.join(desconocidos)}. "
                             f"Los válidos son: {', '.join(sorted(conocidos))}.",
                }), 400
            try:
                limpios = {k: int(v) for k, v in accesorios.items()}
            except (TypeError, ValueError):
                return jsonify({
                    "error": "La cantidad de cada accesorio es un número entero",
                }), 400
            # Con tope. Sin él, `{"valvula_globo": 99999}` pasaba la
            # validación y entraba tal cual al cálculo: cada pieza suma su
            # K a la pérdida de carga, así que un número absurdo infla la
            # CDT y con ella la bomba que se propone comprar. Nadie tiende
            # cincuenta codos entre el pozo y la parcela; el que lo mande
            # se equivocó de campo o está probando el límite, y en los dos
            # casos la respuesta correcta es la misma.
            fuera = sorted(k for k, v in limpios.items() if v > _MAX_ACCESORIOS)
            if fuera:
                return jsonify({
                    "error": f"Demasiados accesorios de un tipo "
                             f"({', '.join(fuera)}). El máximo por tipo es "
                             f"{_MAX_ACCESORIOS}.",
                }), 400
            if any(v < 0 for v in limpios.values()):
                return jsonify({
                    "error": "La cantidad de un accesorio no puede ser negativa",
                }), 400
            parcela.accesorios = {k: v for k, v in limpios.items() if v > 0} or None
    if "expandidas" in data:
        # "angulo" no viaja siempre en este PATCH (parcial, solo reparto) —
        # si no viene, se conserva el que ya tenía la parcela en vez de
        # pisarlo con 0, o un simple guardado de reparto borraría el giro
        # de la rejilla que puso "Rotar el trazo".
        angulo_previo = (parcela.rejilla_meta or {}).get("angulo", 0)
        parcela.rejilla_meta = {
            "expandidas": data.get("expandidas", []),
            "angulo": data.get("angulo", angulo_previo),
        }

    # El reparto se reemplaza completo, no se parchea celda por celda: es
    # justo como el frontend lo maneja (todo el objeto `celdas` a la vez,
    # ver NuevaParcelaModal.jsx::guardarDeVerdad).
    if "celdas" in data:
        # A qué zona pertenecía cada mecate ANTES de reemplazarlos, para no
        # perder el reparto ni el ajuste manual al volver a escribirlos.
        # Ver `_construir_celdas`: sin esto, guardar la parcela devolvía
        # todos los mecates a la zona 1 en silencio.
        zonas_previas = {
            c_.clave_celda: (c_.zona_numero, c_.zona_fijada)
            for c_ in ParcelaCelda.query.filter_by(parcela_id=parcela.id)
        }
        celdas_nuevas, error = _construir_celdas(
            parcela.id, data.get("celdas"), zonas_previas)
        if error is not None:
            # Antes de la primera escritura: si el reparto que se manda no
            # vale, la parcela existente (nombre, trazo, lo demás que ya
            # se tocó arriba en esta misma petición) tampoco se guarda —
            # todo o nada, no un reparto a medio reemplazar.
            db.session.rollback()
            return error
        ParcelaCelda.query.filter_by(parcela_id=parcela.id).delete()
        for celda in celdas_nuevas:
            db.session.add(celda)

    if "celdas" in data or "red_conduccion" in data:
        # Un mecate pudo cambiar de zona o salir del trazo: la lista de
        # "sin tubería" de cada red no puede quedarse con claves ajenas.
        db.session.flush()
        parcela.podar_sin_tuberia()
    db.session.commit()
    salida = {"parcela": parcela.to_dict(incluir_celdas=True)}
    if trazo_cambio:
        # Para que la pantalla lo pueda AVISAR en vez de que el agricultor
        # descubra mirando que le faltan mecates pintados.
        salida["trazo_cambio"] = True
        salida["mecates_perdidos"] = mecates_perdidos
        salida["proyecto_obsoleto"] = True
    return jsonify(salida), 200


# ─────────────────────────────────────────────────────────────
# Zonas de riego: "Anexar otra infraestructura" — un pozo/bomba MÁS en la
# misma parcela. La Zona 1 son las columnas de siempre en `Parcela`
# (nunca se tocan aquí); estos cuatro endpoints manejan la Zona 2 en
# adelante. Ver ParcelaZona/ZonaVista en parcelas/models.py.
# ─────────────────────────────────────────────────────────────

def _duena_o_403(parcela_id):
    """`(parcela, None)` o `(None, (respuesta, código))`. Mismo criterio de
    dueño/admin que el resto de mutaciones de parcela."""
    claims = get_jwt()
    identity = int(get_jwt_identity())
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela or parcela.deleted_at is not None:
        return None, (jsonify({"error": "Parcela no encontrada"}), 404)
    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return None, (jsonify({"error": "Sin permisos sobre esta parcela"}), 403)
    return parcela, None


@gis_bp.post("/parcelas/<int:parcela_id>/zonas")
@jwt_required()
def crear_zona(parcela_id: int):
    """Anexa una zona nueva (numero = la siguiente disponible, empezando
    en 2 — la 1 es la parcela misma). `punto_equipo` es opcional: se puede
    crear la zona vacía y marcar el pozo después, igual que la 1."""
    parcela, error = _duena_o_403(parcela_id)
    if error:
        return error
    data = request.get_json(silent=True) or {}

    punto_wkt = None
    if "punto_equipo" in data and data["punto_equipo"] is not None:
        punto_wkt, error_punto = _punto_equipo_wkt(data["punto_equipo"])
        if error_punto:
            return error_punto
    # El rumbo viaja con el pozo: la zona del equipo se valida con los dos
    # a la vez (un PATCH de después la validaría primero con el automático).
    orientacion, error_or = _orientacion_o_none(data.get("orientacion_equipo_grados"))
    if error_or:
        return error_or

    from app.parcelas.models import ParcelaZona
    siguiente = (db.session.query(db.func.coalesce(db.func.max(ParcelaZona.numero), 1))
                .filter_by(parcela_id=parcela_id).scalar() + 1)
    if punto_wkt is not None:
        from geoalchemy2.shape import to_shape
        error = _equipo_409(parcela.usuario_id, to_shape(parcela.geom), data["punto_equipo"],
                            orientacion, excluir_id=parcela.id, numero=siguiente)
        if error is not None:
            return error
    zona = ParcelaZona(parcela_id=parcela_id, numero=siguiente, punto_equipo=punto_wkt,
                       orientacion_equipo_grados=orientacion)
    db.session.add(zona)
    db.session.commit()
    return jsonify({"parcela": parcela.to_dict()}), 201


@gis_bp.patch("/parcelas/<int:parcela_id>/zonas/<int:numero>")
@jwt_required()
def actualizar_zona(parcela_id: int, numero: int):
    """Mueve el pozo de esta zona, fija su orientación, elige su forma de
    regar por aspersión (`aspersion_alta`), guarda su tubería trazada, o la
    borra a mano (`red_conduccion: null` con
    `red_borrada: true` — el recálculo NO la vuelve a trazar sola hasta que
    se pida "Volver a trazar", pedido explícito).

    La Zona 1 se actualiza por el PATCH normal de la parcela
    (`actualizar_parcela`, arriba) — sus columnas ya existían antes de que
    hubiera zonas, y este endpoint es solo para la 2 en adelante.
    """
    parcela, error = _duena_o_403(parcela_id)
    if error:
        return error
    if numero < 2:
        return jsonify({"error": "La Zona 1 se edita con PATCH /parcelas/<id>"}), 400

    from app.parcelas.models import ParcelaZona
    zona = ParcelaZona.query.filter_by(parcela_id=parcela_id, numero=numero).first()
    if not zona:
        return jsonify({"error": f"No existe la zona {numero} en esta parcela"}), 404

    data = request.get_json(silent=True) or {}
    from datetime import datetime, timezone

    # La zona del equipo, con el pozo y el rumbo finales (gis/recinto_equipo.py).
    error = _equipo_de_patch(parcela, zona, data, excluir_id=parcela.id, numero=numero)
    if error is not None:
        return error

    if "punto_equipo" in data:
        punto_wkt, error_punto = _punto_equipo_wkt(data["punto_equipo"])
        if error_punto:
            return error_punto
        zona.punto_equipo = punto_wkt
        # Mover el pozo deja de considerar borrada su tubería. Es lo que
        # `ParcelaZona.red_borrada_en` documenta ("se limpia sola … o mueve
        # el pozo de esta zona") y el código no hacía: quien borraba la
        # tubería a mano y luego movía el pozo se quedaba sin trazo para
        # siempre, porque el recálculo seguía viendo la marca de borrado.
        # Una tubería que salía del pozo viejo no dice nada del nuevo.
        zona.red_borrada_en = None
    if "orientacion_equipo_grados" in data:
        orientacion, error_or = _orientacion_o_none(data["orientacion_equipo_grados"])
        if error_or:
            return error_or
        zona.orientacion_equipo_grados = orientacion
    if "pozo_existente" in data:
        existente, error_pe = _pozo_existente_o_none(data["pozo_existente"])
        if error_pe:
            return error_pe
        zona.pozo_existente = existente
    if "aspersion_alta" in data:
        if not isinstance(data["aspersion_alta"], bool):
            return jsonify({"error": "aspersion_alta tiene que ser true o false"}), 400
        zona.aspersion_alta = data["aspersion_alta"]
    if "aspersion_pesada" in data:
        if not isinstance(data["aspersion_pesada"], bool):
            return jsonify({"error": "aspersion_pesada tiene que ser true o false"}), 400
        zona.aspersion_pesada = data["aspersion_pesada"]
    if "red_conduccion" in data:
        if data["red_conduccion"] is None:
            zona.red_conduccion = None
            if data.get("red_borrada"):
                zona.red_borrada_en = datetime.now(timezone.utc)
        else:
            red_limpia, error_red = _validar_red_conduccion(parcela_id, data["red_conduccion"])
            if error_red:
                return error_red
            from app.calculos.trazado import marcar_manguera
            zona.red_conduccion = marcar_manguera(parcela, red_limpia, numero)
            zona.red_borrada_en = None  # una red nueva de verdad reactiva el trazo automático
            db.session.flush()
            parcela.podar_sin_tuberia()
    db.session.commit()
    return jsonify({"parcela": parcela.to_dict()}), 200


@gis_bp.delete("/parcelas/<int:parcela_id>/zonas/<int:numero>")
@jwt_required()
def eliminar_zona(parcela_id: int, numero: int):
    """Quita una zona. Sus mecates vuelven a la Zona 1 (nunca quedan sin
    zona) y pierden su `zona_fijada`, para que la próxima asignación
    automática los pueda repartir de verdad."""
    parcela, error = _duena_o_403(parcela_id)
    if error:
        return error
    if numero < 2:
        return jsonify({"error": "La Zona 1 no se puede eliminar"}), 400

    from app.parcelas.models import ParcelaZona, ParcelaCelda
    zona = ParcelaZona.query.filter_by(parcela_id=parcela_id, numero=numero).first()
    if not zona:
        return jsonify({"error": f"No existe la zona {numero} en esta parcela"}), 404

    ParcelaCelda.query.filter_by(parcela_id=parcela_id, zona_numero=numero).update(
        {"zona_numero": 1, "zona_fijada": False})
    db.session.delete(zona)
    db.session.flush()
    # La colección en memoria todavía trae la zona que se acaba de borrar;
    # sin expirarla, `todas_las_zonas()` la sigue viendo y el reparto de
    # abajo devuelve los mecates a una zona que ya no existe.
    db.session.expire(parcela, ["zonas_extra"])
    # Y se vuelve a repartir. Devolverlos a la zona 1 es solo para que
    # nadie quede sin zona: con una zona 3 viva, esos mecates pueden estar
    # pegados a SU pozo y se quedaban en la 1 —regados desde el otro
    # extremo— hasta que alguien entrara a repartir a mano.
    from app.calculos.trazado import asignar_zonas
    for clave, zona_numero in asignar_zonas(parcela).items():
        ParcelaCelda.query.filter_by(
            parcela_id=parcela_id, clave_celda=clave).update(
                {"zona_numero": zona_numero})
    db.session.flush()
    parcela.podar_sin_tuberia()
    db.session.commit()
    return jsonify({"parcela": parcela.to_dict()}), 200


@gis_bp.post("/parcelas/<int:parcela_id>/zonas/reasignar")
@jwt_required()
def reasignar_zonas(parcela_id: int):
    """Reparte los mecates entre las zonas por cercanía SOBRE LA TUBERÍA
    (`trazado.asignar_zonas`), y aplica el resultado. Las celdas que el
    agricultor ya reasignó a mano (`zona_fijada`) no se tocan — es el
    "ajuste manual" sobre el reparto automático.

    Body opcional `{"fijar": [{"clave": "12,7", "zona_numero": 1}, ...]}` —
    mueve esas celdas a esa zona y las marca fijadas ANTES de correr la
    asignación, en el mismo viaje: es lo que hace "este mecate lo riega la
    otra bomba".

    Antes `fijar` era una lista de claves a secas y solo ponía
    `zona_fijada = True`, dejando el `zona_numero` que la celda ya tenía.
    O sea que fijaba la zona EQUIVOCADA: blindaba contra el reparto
    automático la asignación vieja, justo la que el agricultor estaba
    intentando cambiar. El docstring daba por hecho un "PATCH de celdas
    por zona" que no existía. Se acepta también la forma vieja (una cadena
    suelta) por compatibilidad: ahí sí es "solo fija lo que ya tiene".
    """
    parcela, error = _duena_o_403(parcela_id)
    if error:
        return error
    data = request.get_json(silent=True) or {}
    fijar = data.get("fijar") or []
    if fijar:
        from app.parcelas.models import ParcelaCelda
        for entrada in fijar:
            if isinstance(entrada, str):
                clave, zona_pedida = entrada, None
            else:
                clave = entrada.get("clave")
                zona_pedida = entrada.get("zona_numero")
            if not clave:
                continue
            valores = {"zona_fijada": True}
            if zona_pedida is not None:
                valores["zona_numero"] = int(zona_pedida)
            ParcelaCelda.query.filter_by(
                parcela_id=parcela_id, clave_celda=str(clave),
            ).update(valores, synchronize_session=False)
        db.session.flush()

    from app.calculos.trazado import asignar_zonas
    from app.parcelas.models import ParcelaCelda
    cambios = asignar_zonas(parcela)
    for clave, zona_numero in cambios.items():
        ParcelaCelda.query.filter_by(parcela_id=parcela_id, clave_celda=clave).update(
            {"zona_numero": zona_numero})
    db.session.flush()
    parcela.podar_sin_tuberia()
    db.session.commit()
    return jsonify({"parcela": parcela.to_dict(incluir_celdas=True), "cambios": len(cambios)}), 200


def _dar_de_baja_parcela(parcela_id: int, *, actor_id: int, actor_nivel: int,
                         con_proyecto: bool = False) -> int:
    """El soft delete de una parcela. Aparte del endpoint por-id para que el
    borrado MASIVO (ver `eliminar_parcelas_varias`) corra esta misma regla
    fila por fila, sin reescribirla.

    ── `con_proyecto`: arrastrar el cálculo, en la misma pasada ─────────

    Una parcela y su dimensionamiento son dos filas y dos pantallas, pero
    para quien las usa son una sola cosa: el terreno y lo que se calculó
    para él. Borrar la parcela dejaba el proyecto VIVO y sin parcela que
    mirar — medido en la base del piloto: 3 proyectos del usuario 2
    apuntando a parcelas que ya estaban en la papelera, todavía en la lista
    de Proyectos y con sus documentos.

    Reportado tal cual: "anexar en Mis Parcelas una opción para eliminar
    tanto la parcela como el proyecto calculado de una vez en una sola
    pasada […] mejorar ese flujo que es bastante molesto estar cambiando y
    cambiando entre menús".

    Por omisión `False`: quien solo quiere quitar el terreno de la lista y
    conservar el cálculo sigue pudiendo. Lo elige la pantalla, y el
    servidor devuelve CUÁNTOS proyectos se llevó para que el aviso lo
    pueda decir sin adivinar.
    """
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela or parcela.deleted_at is not None:
        raise ErrorFila("Parcela no encontrada", 404)
    if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos para eliminar esta parcela", 403)

    if es_invitado():
        # Un invitado no tiene papelera (ni pantalla para verla): lo que
        # borra se borra del todo, con su cálculo: en la papelera quedaría
        # sin forma de recuperarla ni de purgarla.
        parcela.deleted_at = datetime.now(timezone.utc)
        return _purgar_parcela(parcela_id, actor_id=actor_id,
                               actor_nivel=actor_nivel, con_proyecto=True)

    parcela.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="PARCELA_BAJA", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id,
    )
    return _bajar_proyectos_de(parcela, actor_id=actor_id) if con_proyecto else 0


def _bajar_proyectos_de(parcela, *, actor_id: int) -> int:
    """Manda a la papelera los dimensionamientos VIVOS de esta parcela.

    Devuelve cuántos. Misma transacción que la parcela a propósito: si el
    proyecto se fuera en una petición aparte, un fallo de red entre las dos
    dejaría exactamente el estado que esto viene a evitar (parcela en la
    papelera, cálculo vivo y huérfano).

    En plural porque el modelo no lo impide: hoy hay uno por parcela
    (`guardar_proyecto` REEMPLAZA el existente), pero contarlos es más
    barato que asumirlo.
    """
    from app.calculos.models import ProyectoDimensionamiento

    vivos = (ProyectoDimensionamiento.query
             .filter_by(parcela_id=parcela.id, deleted_at=None).all())
    ahora = datetime.now(timezone.utc)
    for pr in vivos:
        pr.deleted_at = ahora
        log_accion(
            accion="PROYECTO_BAJA", tabla_afectada="calculos.proyecto_dimensionamiento",
            registro_id=pr.id, usuario_id=actor_id,
        )
    return len(vivos)


@gis_bp.delete("/parcelas/<int:parcela_id>")
@jwt_required()
def eliminar_parcela(parcela_id: int):
    """
    Elimina una parcela (soft delete — recuperable, ver /restaurar).
    ---
    delete:
      summary: Eliminar parcela
      tags: [Parcelas]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: parcela_id
          schema:
            type: integer
          required: true
          description: ID de la parcela
      responses:
        '200':
          description: Parcela eliminada exitosamente
        '403':
          description: Sin permisos para eliminar
        '404':
          description: Parcela no encontrada
    """
    # `?con_proyecto=1` — "y su cálculo también". Ver
    # `_dar_de_baja_parcela`. Se cuenta ANTES de dar de baja la parcela
    # para poder decir cuántos se fueron: después ya están marcados.
    con_proyecto = request.args.get("con_proyecto") == "1"
    proyectos = 0
    try:
        proyectos = _dar_de_baja_parcela(
            parcela_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_proyecto=con_proyecto,
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    # `proyectos` para que el aviso diga lo que de verdad pasó ("la parcela
    # y su cálculo") en vez de una frase fija que puede ser mentira cuando
    # la parcela no tenía ninguno.
    return jsonify({"message": "Parcela eliminada", "proyectos": proyectos}), 200


@gis_bp.post("/parcelas/eliminar-varios")
@jwt_required()
def eliminar_parcelas_varias():
    """Soft delete de varias parcelas de una vez — mismo permiso que una
    sola (dueño o admin), corrido fila por fila en su propio SAVEPOINT
    (ver `common/masivo.py`) para que una que no sea tuya no tumbe al resto
    del lote."""
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    # `{"ids": [...], "con_proyecto": true}` — la misma opción que el
    # endpoint por-id, para que seleccionar veinte y seleccionar una hagan
    # lo mismo. Reportado: "tanto si selecciono uno como si selecciono
    # varios".
    datos = request.get_json(silent=True) or {}
    con_proyecto = bool(datos.get("con_proyecto"))

    # Se cuenta DENTRO del lote, fila por fila, y no con un `IN` de antes:
    # una fila puede fallar (no es tuya, ya estaba en la papelera) y su
    # SAVEPOINT se deshace, así que un conteo previo prometería cálculos
    # que siguen vivos. El aviso tiene que poder decir el número exacto.
    llevados = []

    def baja(pid):
        llevados.append(_dar_de_baja_parcela(
            pid, actor_id=actor_id, actor_nivel=actor_nivel,
            con_proyecto=con_proyecto))

    resultado = ejecutar_masivo(ids, baja)
    return jsonify({**resultado, "proyectos": sum(llevados)}), 200


def _invitado_sin_lugar(usuario_id) -> bool:
    """¿Ya tiene `MAX_PARCELAS_INVITADO` vivas? Toma el candado por usuario
    (hasta el commit de ESTA transacción) para que dos altas a la vez no
    pasen las dos el conteo; el que inserta debe hacerlo en la misma
    transacción."""
    from app.common.cupo import candado_de_usuario, parcelas_vivas
    candado_de_usuario(usuario_id)
    return parcelas_vivas(usuario_id) >= MAX_PARCELAS_INVITADO


def _restaurar_parcela(parcela_id: int, *, actor_id: int, actor_nivel: int,
                       con_proyecto: bool = False) -> int:
    """Aparte del endpoint por-id para que el restaurado MASIVO (ver
    `restaurar_parcelas_varias`) reutilice esta misma regla fila por fila.

    `con_proyecto` es el espejo del borrado: si el par se fue junto, tiene
    que poder volver junto. Sin esto, recuperar una parcela la devolvía sin
    su dimensionamiento y había que ir a Proyectos a rescatarlo aparte —
    exactamente el salto entre menús que se quería quitar.

    Devuelve cuántos proyectos volvieron.
    """
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        raise ErrorFila("Parcela no encontrada", 404)
    if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos para restaurar esta parcela", 403)
    if parcela.deleted_at is None:
        raise ErrorFila("Esta parcela no está eliminada", 400)
    # Mientras estuvo en la papelera pudo trazarse otra encima: restaurarla
    # sería meter por la puerta de atrás lo que el alta impide.
    from app.gis.traslape import mensaje_traslape, traslape_de_parcela
    encimada = traslape_de_parcela(parcela)
    if encimada:
        raise ErrorFila(mensaje_traslape(encimada, "restaurarla")["error"], 409)
    # Ni sobre la ciudad (gis/suelo_urbano.py): una parcela de antes de la
    # regla no vuelve por la papelera.
    from app.gis.suelo_urbano import conflicto_de_parcela, mensaje_suelo
    sobre_ciudad = conflicto_de_parcela(parcela)
    if sobre_ciudad:
        raise ErrorFila(mensaje_suelo(sobre_ciudad, "restaurarla")["error"], 409)

    # Restaurar vuelve a contar para el cupo del DUEÑO (proyectos del piloto y
    # parcelas del invitado), sin excepción de admin: candado y, si rebasa, 409.
    from app.common.cupo import antes_de_restaurar, despues_de_restaurar
    antes = antes_de_restaurar(parcela.usuario_id)
    parcela.deleted_at = None
    log_accion(
        accion="PARCELA_RESTAURAR", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id,
    )
    if not con_proyecto:
        despues_de_restaurar(parcela.usuario_id, antes)
        return 0
    from app.calculos.models import ProyectoDimensionamiento
    # Solo los que están EN LA PAPELERA: uno vivo no hay que tocarlo, y
    # `deleted_at.isnot(None)` lo deja explícito en vez de depender de que
    # asignar `None` a uno que ya lo tiene sea inocuo.
    caidos = (ProyectoDimensionamiento.query
              .filter(ProyectoDimensionamiento.parcela_id == parcela.id,
                      ProyectoDimensionamiento.deleted_at.isnot(None))
              .all())
    for pr in caidos:
        pr.deleted_at = None
        log_accion(
            accion="PROYECTO_RESTAURAR", tabla_afectada="calculos.proyecto_dimensionamiento",
            registro_id=pr.id, usuario_id=actor_id,
        )
    despues_de_restaurar(parcela.usuario_id, antes)
    return len(caidos)


@gis_bp.post("/parcelas/<int:parcela_id>/restaurar")
@jwt_required()
def restaurar_parcela(parcela_id: int):
    # `?con_proyecto=1` — "y su cálculo también". Espejo del borrado: si el
    # par se fue junto, vuelve junto. Ver `_restaurar_parcela`.
    con_proyecto = request.args.get("con_proyecto") == "1"
    proyectos = 0
    try:
        proyectos = _restaurar_parcela(
            parcela_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_proyecto=con_proyecto,
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        db.session.rollback()  # lo medio restaurado no debe quedar en la sesión
        cuerpo = {"error": str(exc), **getattr(exc, "extra", {})}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"parcela": db.session.get(Parcela, parcela_id).to_dict(),
                    "proyectos": proyectos}), 200


@gis_bp.post("/parcelas/restaurar-varios")
@jwt_required()
def restaurar_parcelas_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    datos = request.get_json(silent=True) or {}
    con_proyecto = bool(datos.get("con_proyecto"))
    vueltos = []

    def restaurar(pid):
        vueltos.append(_restaurar_parcela(
            pid, actor_id=actor_id, actor_nivel=actor_nivel,
            con_proyecto=con_proyecto))

    resultado = ejecutar_masivo(ids, restaurar)
    return jsonify({**resultado, "proyectos": sum(vueltos)}), 200


def _purgar_parcela(parcela_id: int, *, actor_id: int, actor_nivel: int,
                    con_proyecto: bool = False) -> int:
    """Hard delete real — exige que ya esté soft-eliminada.
    `proyecto_dimensionamiento` referencia con ON DELETE NO ACTION
    (verificado en vivo contra la BD, no asumido): si esta parcela tiene
    un proyecto de dimensionamiento guardado, se avisa con 409 en vez de
    dejar que Postgres reviente con un IntegrityError crudo.
    `parcela_celda` sí es CASCADE real y sin relación ORM declarada en
    Parcela, así que ese borrado lo resuelve la propia base de datos
    limpio, sin el rodeo que hizo falta para usuario_rol/sesion en
    auth/routes.py.

    Aparte del endpoint por-id por el mismo motivo que `_dar_de_baja_parcela`:
    el borrado MASIVO reutiliza esta función letra por letra.

    ── `con_proyecto`: purgar el par, sin el 409 ───────────────────────

    Ese 409 obligaba a un recorrido de cuatro pasos por dos pantallas:
    mandar la parcela a la papelera, ir a Proyectos, purgar el proyecto,
    volver a Mis Parcelas y purgar la parcela. Reportado tal cual:
    "bastante molesto estar cambiando y cambiando entre menús".

    Con `con_proyecto`, el proyecto se purga AQUÍ, antes de la parcela y en
    la misma transacción — que además es el único orden que la clave ajena
    (`ON DELETE NO ACTION`) acepta. El 409 sigue existiendo para quien NO
    lo pide: purgar un cálculo sin querer no puede ser el camino por
    omisión.

    Devuelve cuántos proyectos se purgaron.
    """
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        raise ErrorFila("Parcela no encontrada", 404)
    if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos para eliminar esta parcela", 403)
    if parcela.deleted_at is None:
        raise ErrorFila("Primero hay que eliminar la parcela (soft delete) antes de purgarla", 400)

    from app.calculos.models import ProyectoDimensionamiento
    purgados = 0
    if con_proyecto:
        # Primero los proyectos: la clave ajena es `ON DELETE NO ACTION`,
        # así que la parcela no se puede ir mientras alguno la referencie.
        # Se purgan TODOS los suyos, en papelera o no — el usuario pidió
        # borrar el par del todo, y dejar uno vivo apuntando a una parcela
        # inexistente sería peor que el 409 que esto sustituye.
        # La MISMA receta que usa `_purgar_proyecto`, no una copia: borrar
        # la fila de un proyecto tiene una trampa (los `resultado_calculo`
        # con `proyecto_id` NOT NULL y relación ORM) y duplicarla ya
        # falló una vez con `NotNullViolation`. Ver
        # `calculos/routes.py::purgar_fila_proyecto`.
        from app.calculos.routes import purgar_fila_proyecto
        for pr in ProyectoDimensionamiento.query.filter_by(parcela_id=parcela.id).all():
            if pr.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
                raise ErrorFila(
                    "Sin permisos para borrar el proyecto de esta parcela", 403)
            purgar_fila_proyecto(pr, actor_id=actor_id)
            purgados += 1
        db.session.flush()

    proyecto = ProyectoDimensionamiento.query.filter_by(
        parcela_id=parcela.id).first()
    if proyecto:
        # CUÁL es el proyecto, no solo que hay uno. Decir "elimina ese
        # proyecto primero" sin nombrarlo deja al usuario buscándolo por la
        # aplicación; con esto la pantalla puede ofrecerle ir directo.
        raise ErrorFila(
            f"«{parcela.nombre}» no se puede borrar del todo: su proyecto "
            f"«{proyecto.nombre_proyecto or proyecto.id}» todavía existe. "
            "Borra el proyecto primero, o deja la parcela solo eliminada.",
            409,
            bloqueado_por={
                "tipo": "proyecto",
                "id": proyecto.id,
                "nombre": proyecto.nombre_proyecto or f"Proyecto {proyecto.id}",
                "ruta": "/miresumen",
            },
        )

    log_accion(
        accion="PARCELA_BAJA_PERMANENTE", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id, datos_antes=parcela.to_dict(),
    )
    db.session.delete(parcela)
    return purgados


@gis_bp.delete("/parcelas/<int:parcela_id>/permanente")
@jwt_required()
def eliminar_parcela_permanente(parcela_id: int):
    con_proyecto = request.args.get("con_proyecto") == "1"
    proyectos = 0
    try:
        proyectos = _purgar_parcela(
            parcela_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_proyecto=con_proyecto,
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Parcela eliminada permanentemente",
                    "proyectos": proyectos}), 200


@gis_bp.post("/parcelas/eliminar-varios/permanente")
@jwt_required()
def eliminar_parcelas_permanente_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    datos = request.get_json(silent=True) or {}
    con_proyecto = bool(datos.get("con_proyecto"))
    purgados = []

    def purgar(pid):
        purgados.append(_purgar_parcela(
            pid, actor_id=actor_id, actor_nivel=actor_nivel,
            con_proyecto=con_proyecto))

    resultado = ejecutar_masivo(ids, purgar)
    return jsonify({**resultado, "proyectos": sum(purgados)}), 200


# ---------------------------------------------------------------------------
# Análisis GIS
# ---------------------------------------------------------------------------

@gis_bp.post("/analysis/area")
@jwt_required()
def calcular_area():
    """
    Calcula el área en hectáreas de una geometría GeoJSON.
    ---
    post:
      summary: Calcular área
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                geometry:
                  type: object
                  description: GeoJSON Geometry
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  area_ha:
                    type: number
        '400':
          description: geometry requerida
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    area = calcular_area_ha(geojson_geom)
    return jsonify({"area_ha": area}), 200


@gis_bp.post("/analysis/buffer")
@jwt_required()
def generar_buffer():
    """
    Genera un buffer alrededor de una geometría.
    ---
    post:
      summary: Generar buffer
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                geometry:
                  type: object
                  description: GeoJSON Geometry
                distancia_m:
                  type: number
                  default: 50
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  buffer_geometry:
                    type: object
                    description: GeoJSON Geometry resultante
        '400':
          description: geometry requerida
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    distancia_m = float(data.get("distancia_m", 50))
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    distancia_m = max(0.0, min(distancia_m, 100_000.0))   # clamp anti-DoS
    buffer_geom = buffer_parcela(geojson_geom, distancia_m)
    return jsonify({"buffer_geometry": buffer_geom}), 200


@gis_bp.post("/analysis/superposicion")
@jwt_required()
@admin_required
def detectar_superposicion():
    """
    Detecta superposiciones entre múltiples parcelas.
    ---
    post:
      summary: Detectar superposiciones
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                parcelas:
                  type: array
                  items:
                    type: object
                    description: Objeto de parcela con geometry
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  conflictos:
                    type: array
                    items:
                      type: object
                  total:
                    type: integer
        '400':
          description: Se necesitan al menos 2 parcelas
    """
    data = request.get_json(silent=True) or {}
    parcelas = data.get("parcelas", [])
    if len(parcelas) < 2:
        return jsonify({"error": "Se necesitan al menos 2 parcelas"}), 400
    if len(parcelas) > 500:
        return jsonify({"error": "Demasiadas parcelas (máx 500)"}), 400
    for i, p in enumerate(parcelas):
        geom = p.get("geometry") if isinstance(p, dict) else None
        if not geom:
            return jsonify({"error": f"Parcela #{i}: geometry faltante"}), 400
        err = validar_geometry(geom)
        if err:
            return jsonify({"error": f"Parcela #{i}: GeoJSON inválido", "detalle": err}), 400
    conflictos = analizar_superposicion(parcelas)
    return jsonify({"conflictos": conflictos, "total": len(conflictos)}), 200


@gis_bp.get("/analysis/estadisticas")
@jwt_required()
@admin_required
def estadisticas():
    """
    Calcula estadísticas de los cultivos en la base de datos (sólo admin).
    ---
    get:
      summary: Estadísticas de cultivos
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                description: Stats result
    """
    parcelas = Parcela.query.with_entities(
        Parcela.cultivo, Parcela.area_ha
    ).filter(Parcela.deleted_at.is_(None)).all()
    data = [{"cultivo": p.cultivo, "area_ha": p.area_ha} for p in parcelas]
    stats = estadisticas_cultivo(data)
    return jsonify(stats), 200


# ---------------------------------------------------------------------------
# Layers (GeoJSON FeatureCollection)
# ---------------------------------------------------------------------------

@gis_bp.get("/layers/parcelas")
@jwt_required()
def layer_parcelas():
    """Devuelve las parcelas del usuario actual como GeoJSON FeatureCollection (todas si admin)."""
    from geoalchemy2.shape import to_shape
    from shapely.geometry import mapping

    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) >= NIVEL_ADMIN:
        parcelas = Parcela.query.filter(Parcela.deleted_at.is_(None)).all()
    else:
        parcelas = Parcela.query.filter_by(usuario_id=identity).filter(Parcela.deleted_at.is_(None)).all()
    features = []
    for p in parcelas:
        geom = to_shape(p.geom)
        features.append(
            {
                "type": "Feature",
                "geometry": mapping(geom),
                "properties": p.to_dict(),
            }
        )
    return jsonify({"type": "FeatureCollection", "features": features}), 200


# ---------------------------------------------------------------------------
# Interpolación climática (IDW)
# ---------------------------------------------------------------------------

@gis_bp.get("/interpolacion/clima")
@jwt_required()
@check_maintenance
def interpolacion_clima():
    """
    Interpolación climática puntual (IDW)
    ---
    get:
      summary: Interpolar clima en un punto
      tags: [GIS - Interpolación]
      parameters:
        - in: query
          name: lat
          required: true
          schema: {type: number, format: float}
          description: Latitud WGS84
        - in: query
          name: lon
          required: true
          schema: {type: number, format: float}
          description: Longitud WGS84
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
          description: Mes del año
      responses:
        '200':
          description: Resultado de la interpolación
          content:
            application/json:
              schema:
                type: object
                properties:
                  lat: {type: number}
                  lon: {type: number}
                  mes: {type: integer}
                  nombre_mes: {type: string}
                  irradiacion_hsp: {type: number, description: "kWh/m²/día"}
                  evaporacion_mm: {type: number, description: "mm/mes"}
                  nivel_freatico_m: {type: number, description: "m profundidad"}
        '400':
          description: Parímetros inválidos o fuera de Yucatán
    """
    try:
        lat = float(request.args["lat"])
        lon = float(request.args["lon"])
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetros requeridos: lat (float), lon (float), mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    # Bbox aproximado de Yucatán
    if not (19.5 <= lat <= 21.7 and -91.0 <= lon <= -87.4):
        return jsonify({"error": "Coordenadas fuera del estado de Yucatán"}), 400

    try:
        resultado = clima_punto(lat, lon, mes)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(resultado), 200


@gis_bp.post("/climatologia/resincronizar")
@jwt_required()
@admin_required
def resincronizar_climatologia():
    """
    Fuerza la re-ingesta de la climatología desde NASA POWER (sólo admin).
    ---
    post:
      summary: Resincronizar climatología
      tags: [GIS]
      security:
        - BearerAuth: []
      responses:
        '202':
          description: Tarea encolada
        '503':
          description: Celery no disponible

    No decide nada: encola la MISMA tarea que corre a diario
    (`sync_climatology_nasa_power`), que es la que sabe qué municipios se
    quedaron atrás. Existe porque, sin él, la única forma de disparar una
    re-ingesta tras corregir la física era entrar al contenedor a mano — y
    una corrección que depende de que alguien se acuerde de entrar al
    contenedor es una corrección que no se aplica.

    La tarea entra en modo mantenimiento por su cuenta (avisando antes),
    así que aquí no hay nada que coordinar.
    """
    from sqlalchemy import text

    from app.tasks import VERSION_CLIMATOLOGIA_ACTUAL, sync_climatology_nasa_power

    estado = db.session.execute(text(
        "SELECT COUNT(DISTINCT municipio_id) AS municipios "
        "FROM gis.climatologia_et0_municipio "
        "WHERE version_metodo < :v"
    ), {"v": VERSION_CLIMATOLOGIA_ACTUAL}).fetchone()

    try:
        tarea = sync_climatology_nasa_power.delay()
    except Exception:
        return jsonify({
            "error": "No se pudo encolar la tarea (¿Celery/Redis arriba?)"
        }), 503

    return jsonify({
        "mensaje": "Resincronización encolada.",
        "tarea_id": tarea.id,
        "version_metodo_actual": VERSION_CLIMATOLOGIA_ACTUAL,
        "municipios_desactualizados": estado.municipios if estado else 0,
    }), 202


# ---------------------------------------------------------------------------
# Layers climáticos (GeoJSON para mapa)
# ---------------------------------------------------------------------------

@gis_bp.get("/layers/irradiacion")
@jwt_required()
@check_maintenance
def layer_irradiacion():
    """
    Capa de Irradiación Solar (GeoJSON)
    ---
    get:
      summary: Capa de irradiación por municipios
      tags: [GIS - Capas]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: GeoJSON FeatureCollection
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/FeatureCollection'
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        geojson = layer_irradiacion_geojson(mes)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/layers/pozos")
@jwt_required()
def layer_pozos():
    """
    Capa de Pozos y Niveles Freáticos (GeoJSON)
    ---
    get:
      summary: Listado de pozos con último nivel estático
      tags: [GIS - Capas]
      responses:
        '200':
          description: GeoJSON FeatureCollection
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/FeatureCollection'
    """
    try:
        geojson = layer_pozos_geojson()
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Raster calculadora (grilla IDW sobre Yucatán)
#
# CON SESIÓN O LLAVE DE API: la app los pide con la sesión de quien la usa
# (también el invitado); desde fuera hace falta una llave (Mi perfil,
# Seguridad, Acceso a datos; ver auth/llaves.py). `acceso_raster` va ANTES de
# la caché, o ésta respondería sin revisar. El límite es por llave o por
# usuario (holgado), no el global por IP.
# ---------------------------------------------------------------------------

@gis_bp.get("/raster/irradiacion")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@check_maintenance
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_irrad():
    """
    Grilla IDW de Irradiación Solar
    ---
    get:
      summary: Raster de irradiación (HSP/día)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
          description: Resolución en grados (~11km default)
      responses:
        '200':
          description: GeoJSON con polígonos de la grilla
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))   # clamp: 0.02° (≈2km) → 0.5° (≈55km)

    try:
        geojson = raster_irradiacion(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/raster/evaporacion")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@check_maintenance
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_evap():
    """
    Grilla IDW de Evaporación Mensual
    ---
    get:
      summary: Raster de evaporación (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: GeoJSON con polígonos de la grilla
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_evaporacion(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Análisis espacial (GeoPandas)
# ---------------------------------------------------------------------------

@gis_bp.get("/analisis/parcelas-municipios")
@jwt_required()
@admin_required
def analisis_parcelas_municipios():
    """
    Spatial Join: Parcelas + Municipios
    ---
    get:
      summary: Asignar municipio a cada parcela mediante cruce espacial
      tags: [GIS - Análisis]
      security:
        - Bearer: []
      responses:
        '200':
          description: Listado de parcelas con su municipio detectado
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcelas:
                    type: array
                    items:
                      type: object
                      properties:
                        parcela_id: {type: integer}
                        nombre_parcela: {type: string}
                        municipio_nombre: {type: string}
                  total: {type: integer}
    """
    try:
        resultado = sjoin_parcelas_municipios()
    except Exception as exc:
        return safe_500("GIS endpoint")
    return jsonify({"parcelas": resultado, "total": len(resultado)}), 200


@gis_bp.get("/analisis/pozos-cercanos")
@jwt_required()
def analisis_pozos_cercanos():
    """
    Análisis de Proximidad a Pozos
    ---
    get:
      summary: Buscar parcelas cerca de pozos activos
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: distancia_m
          schema: {type: number, default: 500}
          description: Radio de búsqueda en metros
      responses:
        '200':
          description: OK
    """
    distancia_m = float(request.args.get("distancia_m", 500))
    distancia_m = max(50.0, min(distancia_m, 10_000.0))
    try:
        resultado = parcelas_cerca_pozos(distancia_m)
    except Exception:
        return safe_500("analisis_pozos_cercanos")

    # Filtrar por usuario si no es admin (mismo patrón que /analisis/parcelas-clima)
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        ids_usuario = {p.id for p in Parcela.query.filter_by(usuario_id=identity).filter(Parcela.deleted_at.is_(None)).all()}
        resultado = [r for r in resultado if r.get("parcela_id") in ids_usuario]

    return jsonify({"distancia_m": distancia_m, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/parcelas-clima")
@jwt_required()
def analisis_parcelas_clima():
    """
    Enriquecimiento Climático por Municipio
    ---
    get:
      summary: Obtener datos climáticos del municipio para cada parcela
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: OK
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        resultado = parcelas_con_clima(mes)
    except Exception as exc:
        return safe_500("GIS endpoint")

    # Filtrar por usuario si no es admin
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        from app.parcelas.models import Parcela as _Parcela
        ids_usuario = {p.id for p in _Parcela.query.filter_by(usuario_id=identity).filter(_Parcela.deleted_at.is_(None)).all()}
        resultado = [r for r in resultado if r["parcela_id"] in ids_usuario]

    return jsonify({"mes": mes, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/stats-municipio")
@jwt_required()
@admin_required
def analisis_stats_municipio():
    """
    Estadísticas por Municipio
    ---
    get:
      summary: Agrupación de parcelas y áreas por municipio (Admin)
      tags: [GIS - Análisis]
      security:
        - Bearer: []
      responses:
        '200':
          description: Estadísticas agrupadas
    """
    try:
        resultado = stats_por_municipio()
    except Exception as exc:
        return safe_500("GIS endpoint")
    return jsonify({"stats": resultado}), 200


@gis_bp.get("/raster/aptitud")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_aptitud_view():
    """
    Raster de Aptitud Agrícola Compuesto
    ---
    get:
      summary: Generar mapa de aptitud (0-100) combinando variables
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
        - in: query
          name: w_irrad
          schema: {type: number, default: 0.4}
        - in: query
          name: w_evap
          schema: {type: number, default: 0.3}
        - in: query
          name: w_freatico
          schema: {type: number, default: 0.3}
      responses:
        '200':
          description: Capa GeoJSON de aptitud
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    pesos = {
        "irradiacion":   max(0.0, float(request.args.get("w_irrad",    0.4))),
        "evaporacion":   max(0.0, float(request.args.get("w_evap",     0.3))),
        "nivel_freatico": max(0.0, float(request.args.get("w_freatico", 0.3))),
    }
    if sum(pesos.values()) == 0:
        return jsonify({"error": "Al menos un peso debe ser > 0"}), 400

    try:
        geojson = raster_aptitud(mes, res, pesos)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/analisis/score-raster")
@jwt_required()
def analisis_score_raster():
    """
    Scoring Climático por Parcela (IDW Exacto)
    ---
    get:
      summary: Evaluar variables climáticas en el punto exacto de la parcela
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: OK
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        resultado = score_parcelas_en_raster(mes)
    except Exception as exc:
        return safe_500("GIS endpoint")

    # Filtrar por usuario si no es admin
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        ids_usuario = {p.id for p in Parcela.query.filter_by(usuario_id=identity).filter(Parcela.deleted_at.is_(None)).all()}
        resultado = [r for r in resultado if r["parcela_id"] in ids_usuario]

    return jsonify({"mes": mes, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/correlacion-clima")
@jwt_required()
@admin_required
def analisis_correlacion_clima():
    """
    Correlación Climática (Pearson)
    ---
    get:
      summary: Análisis de correlación entre Irradiación y Evaporación (Admin)
      tags: [GIS - Análisis]
      responses:
        '200':
          description: Estadísticas de correlación global y por municipio
          content:
            application/json:
              schema:
                type: object
                properties:
                  correlacion_global: {type: number}
                  interpretacion: {type: string}
    """
    try:
        resultado = correlacion_clima()
    except Exception as exc:
        return safe_500("GIS endpoint")

    if not resultado:
        return jsonify({"error": "Sin datos suficientes para calcular correlación"}), 404

    return jsonify(resultado), 200


@gis_bp.get("/raster/nivel_freatico")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_freatico():
    """
    Grilla IDW de Nivel Freático
    ---
    get:
      summary: Raster de profundidad acuífero (m)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: GeoJSON con polígonos del acuífero
    """
    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_nivel_freatico(res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/suelo/mapa")
def suelo_mapa():
    """
    Arcilla y arena estimadas (~500 m) en bytes crudos, para pintar el suelo en
    el mapa (gis/suelo.py::mapa_binario). Dato público, como las demás capas.
    ---
    get:
      tags: [GIS - Raster]
      responses:
        '200':
          description: "`<4d2H` + arcilla + arena (application/octet-stream)"
        '404':
          description: Sin el archivo de suelo
    """
    from flask import Response
    from app.gis.suelo import mapa_binario
    cuerpo = mapa_binario()
    if cuerpo is None:
        return jsonify({"error": "Sin datos de suelo"}), 404
    # Con ETag y SIN caducidad fija: un max-age de un día dejaba al navegador con
    # la versión de antes (sin la máscara de ciudad) hasta mañana. Así revalida en
    # cada visita y, si no cambió, contesta 304 sin bajar el ~1 MB.
    respuesta = Response(cuerpo, mimetype="application/octet-stream",
                         headers={"Cache-Control": "public, no-cache"})
    respuesta.add_etag()
    return respuesta.make_conditional(request)


@gis_bp.get("/raster/<any(arcilla,arena,ph,pendiente):capa>")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_suelo_view(capa):
    """
    Grilla de suelo (arcilla, arena, pH) o pendiente, estimada
    ---
    get:
      summary: Raster de suelo o pendiente (~250 m, aproximado)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: GeoJSON con celdas y la grilla completa en metadata.grid
    """
    from app.gis.raster import raster_suelo
    res = max(0.02, min(float(request.args.get("res", 0.1)), 0.5))
    try:
        return jsonify(raster_suelo(capa, res)), 200
    except Exception:
        return safe_500("GIS endpoint")


@gis_bp.get("/raster/precipitacion")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@check_maintenance
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_precip():
    """
    Grilla IDW de Precipitación Mensual
    ---
    get:
      summary: Raster de lluvia (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: Capa de lluvia GeoJSON
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_precipitacion(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/raster/et0")
@limiter.limit(limite_raster, key_func=identidad_limite, override_defaults=True)
@check_maintenance
@acceso_raster
@cache.cached(timeout=3600, query_string=True)
def raster_et0_view():
    """
    Grilla IDW de Evapotranspiración (ET0)
    ---
    get:
      summary: Raster de ET0 mensual (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: Capa de ET0 GeoJSON
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_et0(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Catálogo de municipios — buscador del mapa (frontend/src/utils/buscarLugar.js)
#
# Público a propósito, igual criterio que los rasters de arriba: son 106
# nombres + coordenadas, sin nada sensible, y el buscador del mapa los
# necesita ANTES de que el usuario tenga sesión (el mapa es la pantalla de
# entrada de la app). Caché larga (24h): esta tabla no cambia en producción.
# ---------------------------------------------------------------------------

@gis_bp.get("/lugares/principales")
@check_maintenance
def lugares_principales():
    """
    Ciudades, villas y pueblos de Yucatán para rotular el mapa de lejos
    ---
    get:
      summary: Rótulos de pueblos a zoom de estado (ver gis/lugares.py::principales)
      description: >
        Público como el catálogo de municipios. Ordenados del más importante al
        menos (clase y población): el mapa los rotula en ese orden de prioridad.
      tags: [GIS]
      responses:
        '200':
          description: '[{nombre, clase, poblacion, lng, lat}]'
    """
    from app.gis.lugares import principales
    return jsonify(principales())


@gis_bp.get("/lugares")
@check_maintenance
def buscar_lugares():
    """
    Pueblos, comisarías, localidades y colonias de Yucatán por nombre
    ---
    get:
      summary: Buscador local de lugares (rótulos del mapa, ver gis/lugares.py)
      description: >
        Tolerante a acentos, mayúsculas y erratas. Público, como el catálogo de
        municipios: el buscador del mapa lo usa antes de que haya sesión.
      tags: [GIS]
      parameters:
        - {in: query, name: q, required: true, schema: {type: string}}
        - {in: query, name: limite, schema: {type: integer, default: 10, maximum: 25}}
        - {in: query, name: cerca, schema: {type: string}, description: "lng,lat: entre negocios iguales, primero el más cercano"}
      responses:
        '200':
          description: '[{nombre, clase, municipio, lng, lat}] (clase "negocio" trae además actividad)'
    """
    from app.gis.lugares import buscar
    try:
        limite = max(1, min(25, int(request.args.get("limite", 10))))
    except ValueError:
        return jsonify({"error": "limite debe ser un entero"}), 400
    cerca = None
    if request.args.get("cerca"):
        try:
            lng, lat = (float(v) for v in request.args["cerca"].split(","))
        except ValueError:
            return jsonify({"error": "cerca debe ser lng,lat"}), 400
        if not (-180 <= lng <= 180 and -90 <= lat <= 90):
            return jsonify({"error": "cerca fuera de rango"}), 400
        cerca = (lng, lat)
    consulta = (request.args.get("q") or "")[:80]
    return jsonify(buscar(consulta, limite, cerca))


@gis_bp.get("/municipios")
@check_maintenance
@cache.cached(timeout=86400)
def listar_municipios():
    """
    Catálogo de municipios de Yucatán (nombre + centroide) para el buscador del mapa
    ---
    get:
      summary: Lista de municipios con nombre y coordenadas del centroide
      tags: [GIS]
      responses:
        '200':
          description: '[{clave, nombre, lng, lat}]'
    """
    from geoalchemy2.shape import to_shape
    from app.gis.models import Municipio

    filas = (
        db.session.query(Municipio)
        .filter(Municipio.centroide.isnot(None))
        .order_by(Municipio.nomgeo)
        .all()
    )
    resultado = []
    for m in filas:
        punto = to_shape(m.centroide)
        resultado.append({
            "clave": m.cvegeo,
            "nombre": m.nomgeo,
            "lng": punto.x,
            "lat": punto.y,
        })
    return jsonify(resultado), 200


