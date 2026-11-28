"""
Rutas del módulo de cálculo — SIMDES.

Expone el motor de dimensionamiento fotovoltaico vía API REST.
Integra los tres paradigmas (DOC1 SCC-1019):
  • Funcional : calculos.engine — funciones puras + serie_mensual (generador)
  • Lógico    : calculos.selector — resolución SLD sobre catálogo de componentes
  • OO/REST   : este Blueprint — encapsula acceso a datos y respuesta JSON

Endpoints:
  GET  /api/calculos/dimensionar          — simulación al vuelo (sin persistencia)
  POST /api/calculos/proyectos/guardar    — persiste un resultado en la BD vinculado a parcela
  GET  /api/calculos/catalogo/bombas      — lista bombas activas del catálogo
  GET  /api/calculos/catalogo/paneles     — lista paneles solares activos
  GET  /api/calculos/catalogo/controladores — lista controladores activos
  GET  /api/calculos/proyectos            — proyectos guardados del usuario
  POST /api/calculos/proyectos/<id>/guardar — persiste resultado en BD
"""
import logging
from datetime import datetime, timedelta, timezone

from app import data as _d

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from app.common.audit import log_accion
from app.common.paginacion import paginar
from app.common.error_handlers import safe_500

from app import db, limiter
from app.auth.models import Usuario
from app.calculos.brain import dimensionar_proyecto
from app.data import dias_del_mes
from app.calculos.models import ProyectoDimensionamiento, ProyectoZona, ResultadoCalculo
from app.calculos.contraste import contrastar
from app.calculos.memoria import construir as _memoria
from app.calculos.modelos_parametro import ESCENARIOS, ParametroIngenieria
from app.calculos.queries import (
    SinDatosClimaticos, obtener_clima_coordenadas, obtener_clima_municipio,
    obtener_profundidad_coordenadas, profundidad_de_municipio,
)
from app.catalogo.models import Bomba, Controlador, PanelSolar
from app.common.decorators import (
    NIVEL_ADMIN, es_invitado, investigador_required, rechazo_de_invitado)
from app.common.maintenance import check_maintenance
from app.common.masivo import ErrorFila, ejecutar_masivo, ids_del_cuerpo
from app.gis.models import Municipio
from app.parcelas.models import Parcela


logger = logging.getLogger(__name__)

calculos_bp = Blueprint("calculos", __name__)


@calculos_bp.errorhandler(SinDatosClimaticos)
def _sin_clima(error):
    """Sin clima cerca no se dimensiona: 503, no 500 ni una propuesta.

    En el blueprint y no como un `try/except` en cada ruta a propósito: la
    excepción nace hondo (`queries.obtener_clima_coordenadas`, llamada desde
    `brain.dimensionar_proyecto`) y sale por varios caminos —dimensionar,
    guardar, consultar el clima de un punto—. Envolviendo cada uno, el que
    se añadiera mañana devolvería un 500 sin que nadie lo notara.

    Es hermano de `faltantes_del_sistema`, que atrapa el caso de la TABLA
    vacía; este atrapa el otro: hay climatología cargada, pero ninguna
    estación lo bastante cerca de ESTA parcela. Misma forma de respuesta
    para que la pantalla los enseñe igual, y mismo criterio: no es que la
    petición esté mal, es que el servicio no puede contestar de esta.
    """
    current_app.logger.warning("Sin clima para dimensionar: %s", error)
    return jsonify({
        "error": "Por ahora no podemos calcular en esa ubicación",
        "faltantes": [{
            "clave": "clima",
            "que": "No hay datos del clima cerca de esa parcela",
            "quien": ("Se cargan al sistema desde el panel. Mientras tanto "
                      "puedes probar con una ubicación distinta."),
        }],
    }), 503


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/dimensionar — Simulación al vuelo
# ─────────────────────────────────────────────────────────────

# ─────────────────────────────────────────────────────────────
# El tope de proyectos del piloto
#
# Se cuenta sobre PROYECTOS y no sobre parcelas a propósito: trazar el
# terreno es libre —dibujar no cuesta y es lo que engancha— y lo que se
# acota es dimensionar, que es lo que consume cálculo, documento y
# revisión.
#
# Y se comprueba ANTES de dimensionar, no solo al guardar. Dejar calcular
# para negarlo al guardar sería lo peor de las dos: el usuario mide su
# parcela, ve su propuesta, y descubre el límite justo cuando cree haber
# terminado.
#
# Una parcela que YA tiene proyecto no cuenta: redimensionarla reemplaza
# el suyo, no crea uno nuevo (ver `guardar_proyecto`).
# ─────────────────────────────────────────────────────────────

def _materiales_de_riego(distribucion: dict) -> list[dict]:
    """Qué se compra para regar, por método.

    Una lista y no un dict porque una parcela puede llevar DOS métodos —el
    riego mixto— y entonces hay aspersores y cinta a la vez, cada uno con
    su cantidad. Aplanar eso a un solo bloque perdería justo lo que hay que
    ir a comprar.
    """
    if not distribucion:
        return []
    partes = distribucion.get("partes") or {distribucion.get("metodo"): distribucion}
    salida = []
    for clave, parte in partes.items():
        if not parte:
            continue
        salida.append({
            "metodo": clave,
            # Aspersión cuenta PIEZAS y su marco; goteo, METROS de cinta y
            # la separación entre líneas. No son la misma unidad y forzarlas
            # a una sola las volvería incomparables.
            "piezas": parte.get("piezas"),
            "marco_m": parte.get("marco_m"),
            # El marco es la mediana de lo que pide cada aspersor que
            # cumple, no una medida exacta. El rango viaja con él para
            # poder decirlo al enseñarlo (ver `tuberia.py`).
            "marco_min_m": parte.get("marco_min_m"),
            "marco_max_m": parte.get("marco_max_m"),
            "metros": parte.get("metros_comprados"),
            "separacion_m": parte.get("separacion_cintas_m"),
            "sectores": parte.get("sectores"),
        })
    return salida


# Qué precio de cada categoría se guardó en la instantánea.
_PRECIO_GUARDADO = {
    "paneles": "costo_arreglo_mxn",
    "conduccion": "costo_total_mxn",
    "aspersores": "costo_total_mxn",
    "goteo": "costo_total_mxn",
    "estructura": "costo_total_mxn",
    "laterales": "costo_total_mxn",
}


def _congelar_precios(cumplen: dict) -> list[dict]:
    """De dónde salió cada precio, tal como estaba HOY.

    La pantalla enseña, bajo la propuesta, las tiendas de cada equipo con su
    enlace: es lo que permite ir a comprobar una cifra en vez de creérsela.
    Ese dato vivía solo mientras la propuesta estaba abierta, y al guardarla
    se perdía. La única copia quedaba en el PDF, así que un documento
    impreso, extraviado o borrado se llevaba con él toda la trazabilidad —
    reportado exactamente así.

    Se guarda una FOTO y no los ids para volver a consultar en vivo. El
    catálogo cambia: los precios suben, las tiendas retiran productos, un
    enlace deja de existir. Consultado en vivo dentro de seis meses, ese
    enlace enseñaría otro precio y no explicaría el número que se guardó.
    Lo que hay que poder decir es "esto costaba esto, aquí, este día".

    `ProyectoProducto` ya guarda qué productos cumplieron y a qué precio
    entraron; esto es lo otro, las TIENDAS, que es la parte auditable.
    """
    congelado = []
    for categoria, productos in (cumplen or {}).items():
        clave = _PRECIO_GUARDADO.get(categoria)
        for prod in productos or []:
            enlaces = [
                {
                    "tienda": e.get("tienda"),
                    "url": e.get("url"),
                    "telefono": e.get("telefono"),
                    "precio_mxn": e.get("precio_mxn"),
                    "moneda": e.get("moneda"),
                }
                for e in (prod.get("enlaces") or [])
                if e.get("activo", True) and (e.get("url") or e.get("telefono"))
            ]
            if not enlaces:
                continue
            # El precio con el que ESTE producto entró en la cuenta, para
            # que la foto explique el total y no haya que rehacerlo.
            usado = ((prod.get(clave) if clave else None)
                     or prod.get("precio_referencia_mxn")
                     or prod.get("precio_mxn"))
            # Las categorías que se compran POR CANTIDAD (tubería,
            # aspersores, goteo, estructura) traen `costo_total_mxn`: el
            # precio de cubrir la parcela, no el de una pieza. Ahí no hay
            # tiendas que promediar, así que la cifra típica es la misma.
            #
            # Poner al lado la mediana UNITARIA sería enfrentar dos números
            # que no son comparables —"aspersores $1,025" contra "$512.5"
            # cuando el primero son nueve piezas y el segundo una—, que es
            # exactamente el error que este archivo ya documenta en
            # `_PRECIO_DE_CATEGORIA` y que costó una lista que no cuadraba.
            tipico = usado if clave else (prod.get("precio_tipico_mxn") or usado)
            congelado.append({
                "categoria": categoria,
                "producto_id": prod.get("id"),
                "marca": prod.get("marca"),
                "modelo": prod.get("modelo"),
                "precio_usado_mxn": usado,
                "precio_tipico_mxn": tipico,
                "enlaces": enlaces,
            })
    return congelado


def _asociar_productos(proyecto, cumplen: dict, zona_id: int | None = None,
                       reemplazar: bool = True) -> None:
    """Deja en el proyecto TODO lo que cumplió, sin jerarquía.

    ── Una zona, un juego de equipo ────────────────────────────────────

    `zona_id` es el `ProyectoZona.id` al que pertenecen estas filas. Con
    varios pozos, cada uno compra SU bomba, SU controlador y SUS paneles,
    así que el proyecto guarda N juegos distinguidos por esa columna. `None`
    es el caso de un solo sistema: una parcela, un juego — el 99%.

    Sin esto, `proyecto_zona_id` no se escribía nunca. Dos daños: en la base
    no había dos bombas por ningún lado (solo el juego del cálculo que
    ignoraba las zonas, una bomba que no riega ninguna zona real), y como
    esa columna entró en `uq_proyecto_producto` y todas las filas quedaban
    en NULL, el índice dejó de imponer nada — en Postgres dos NULL no
    chocan. Justo el índice cuya rotura se documenta más abajo.

    `reemplazar=False` AÑADE sin borrar lo anterior, para poder llamar a
    esto una vez por zona: el borrado lo hace la primera (o quien llama,
    antes del bucle).

    Se borra lo anterior y se vuelve a escribir: recalcular un proyecto
    cambia los requisitos, así que lo que cumplía antes puede no cumplir
    ahora, y dejar filas viejas mezcladas con nuevas daría una lista que no
    corresponde a ningún cálculo.

    El precio que se guarda es el que ENTRÓ en la estimación, que no
    siempre es el del producto suelto: para paneles es el del arreglo
    completo, y para cinta o tubería el de cubrir la parcela. Guardar el
    unitario obligaría a rehacer la cuenta para explicar el total, y en esa
    segunda cuenta es donde aparecen las discrepancias.

    ── Por qué el borrado es explícito y con `flush`, no `.clear()` ─────

    `productos.clear()` parecía suficiente: la relación tiene
    `delete-orphan`, así que las filas viejas quedan marcadas para borrar.
    Pero el borrado y el alta caían en el MISMO flush, y la unidad de
    trabajo de SQLAlchemy emite los INSERT antes que los DELETE — así que
    la fila nueva chocaba contra la vieja, que todavía no se había ido, en
    el índice `uq_proyecto_producto (proyecto_id, categoria, producto_id)`.

    No es un caso raro: `guardar_proyecto` REUTILIZA el proyecto de la
    parcela a propósito (una propuesta por parcela, la más reciente), así
    que basta con volver a calcular y guardar la misma parcela para que
    los mismos productos vuelvan a cumplir y el índice reviente. Se
    reprodujo así, en vivo, con un 500.

    Con el DELETE explícito y un `flush` en medio, las filas viejas ya no
    están cuando entran las nuevas. Es la misma solución que esta función
    tiene al lado para `ResultadoCalculo` (ver `guardar_proyecto`), que
    reemplaza igual y por el mismo motivo.
    """
    from app.calculos.models import ProyectoProducto

    if reemplazar and proyecto.id is not None:
        # `is not None` y no `es_nuevo`: un proyecto recién creado todavía
        # no tiene id (se asigna al flush), y filtrar por `None` borraría
        # cero filas de todas formas — pero pedirlo sería sugerir que aquí
        # puede haber algo que borrar, y no lo hay.
        ProyectoProducto.query.filter_by(proyecto_id=proyecto.id).delete()
        # El DELETE tiene que llegar a la BD ANTES de que se arme el INSERT
        # de abajo. Sin esto los dos viajan en el mismo flush y vuelve el
        # choque, que es justo lo que se está arreglando.
        db.session.flush()
        # La colección en memoria todavía trae los objetos que se acaban de
        # borrar; sin expirarla, `append` los conservaría al lado de los
        # nuevos y el flush siguiente intentaría reinsertarlos.
        db.session.expire(proyecto, ["productos"])
        proyecto.productos.clear()

    for categoria, productos in (cumplen or {}).items():
        clave = _PRECIO_GUARDADO.get(categoria)
        for prod in productos or []:
            if prod.get("id") is None:
                continue
            precio = prod.get(clave) if clave else None
            if precio is None:
                precio = prod.get("precio_referencia_mxn", prod.get("precio_mxn"))
            proyecto.productos.append(ProyectoProducto(
                categoria=categoria,
                producto_id=int(prod["id"]),
                proyecto_zona_id=zona_id,
                piezas=prod.get("piezas"),
                precio_referencia_mxn=precio,
                precio_unitario_mxn=prod.get(
                    "precio_referencia_mxn", prod.get("precio_mxn")),
            ))


def _costos_por_partida(propuesta: dict) -> dict:
    """El desglose que el documento enseña, partida por partida.

    Cada renglón es la MEDIANA de su categoría, no el precio de un producto.
    Sumadas dan el total; la incertidumbre no se suma así (ver
    `estimacion.sumar`), por eso va aparte y no como una partida más.
    """
    estimado = propuesta.get("costo_estimado") or {}
    partidas = {c.get("etiqueta"): c.get("mediana_mxn")
                for c in estimado.get("categorias") or []}
    partidas["total_mxn"] = estimado.get("total_mxn")
    return partidas


def _faltante_de_catalogo(consulta, clave: str, que_falta: str, seccion: str,
                          extra_activo=None) -> dict | None:
    """Si `consulta` (un modelo del catálogo) no tiene nada USABLE, el
    faltante —diciendo si hay ejemplares apagados o en la papelera que se
    pueden reactivar o restaurar— o `None` si hay con qué.

    Usable = activo, fuera de la papelera, no descontinuado, y lo que pida
    `extra_activo` (p. ej. un emisor con su presión). Antes solo se
    preguntaba si EXISTÍA una fila: con todas las bombas en la papelera la
    revisión decía que todo estaba listo y el cálculo salía sin bomba.
    """
    modelo = consulta.column_descriptions[0]["entity"]
    usables = consulta.filter(modelo.activo.is_(True), modelo.deleted_at.is_(None))
    if hasattr(modelo, "descontinuado"):
        usables = usables.filter(modelo.descontinuado.is_(False))
    if extra_activo is not None:
        usables = usables.filter(extra_activo)
    if usables.first() is not None:
        return None
    en_papelera = consulta.filter(modelo.deleted_at.isnot(None)).count()
    apagados = consulta.filter(modelo.deleted_at.is_(None)).count()
    partes = []
    if apagados:
        partes.append(f"{apagados} desactivado{'s' if apagados != 1 else ''} o incompleto"
                      f"{'s' if apagados != 1 else ''}")
    if en_papelera:
        partes.append(f"{en_papelera} en la papelera")
    quien = (f"Hay {' y '.join(partes)} en Catálogo → {seccion}: actívalo, complétalo o "
             "restáuralo, o agrega uno nuevo." if partes
             else f"Agrega uno en Catálogo → {seccion}.")
    return {"clave": clave, "que": que_falta, "quien": quien,
            "seccion": seccion, "recuperable": bool(partes)}


def _faltantes_de_metodos(metodos) -> list[dict]:
    """Para cada método que usa la parcela: que el método esté activo y que
    haya al menos un emisor (aspersor o cinta) con el que calcular.

    Reportado: con «Aspersión» apagado por accidente el asistente dejó de
    ofrecerlo sin decir por qué.
    """
    from app.calculos.brain import _MATERIAL_EMISOR
    from app.catalogo.models import Tuberia
    from app.parcelas.models import MetodoRiego

    faltan = []
    for clave in sorted(set(metodos or [])):
        metodo = MetodoRiego.query.filter_by(clave=clave).first()
        nombre = getattr(metodo, "nombre", None) or clave
        if metodo is None:
            faltan.append({"clave": f"metodo_{clave}", "seccion": "Métodos de riego",
                           "que": f"El método «{nombre}» no está en el catálogo",
                           "quien": "Agrégalo en Catálogo → Métodos de riego.",
                           "recuperable": False})
            continue
        if metodo.deleted_at is not None or not metodo.activo:
            donde = "en la papelera" if metodo.deleted_at is not None else "desactivado"
            faltan.append({"clave": f"metodo_{clave}", "seccion": "Métodos de riego",
                           "que": f"El método «{nombre}» está {donde}",
                           "quien": ("Restáuralo y actívalo" if metodo.deleted_at is not None
                                     else "Actívalo") + " en Catálogo → Métodos de riego.",
                           "recuperable": True})
        material = _MATERIAL_EMISOR.get(clave)
        if material:
            # Los de la propuesta de siempre: con presión, ni pesados ni de
            # solo la alternativa (ver `presion_emisor_del_catalogo`).
            emisor = _faltante_de_catalogo(
                Tuberia.query.filter(Tuberia.material == material),
                f"emisor_{clave}",
                (f"No hay aspersores activos para regar por {nombre.lower()}"
                 if material == "aspersor"
                 else f"No hay cinta de goteo activa para regar por {nombre.lower()}"),
                "Tubería", extra_activo=(
                    Tuberia.presion_operacion_m.isnot(None) & Tuberia.pesado.is_(False)
                    & Tuberia.solo_alternativa.is_(False)))
            if emisor:
                faltan.append(emisor)
    return faltan


def _metodos_de(parcela) -> list[str]:
    """Las claves de método que usan los cultivos de la parcela."""
    from app.calculos.reparto import metodos_presentes, reparto_por_cultivo
    try:
        return metodos_presentes(reparto_por_cultivo(parcela))
    except Exception:  # sin reparto aún: no hay métodos que revisar
        return []


def faltantes_del_sistema(municipio_id=None, lat=None, lng=None, metodos=None) -> list[dict]:
    """Qué le falta a la INSTALACIÓN para poder dimensionar. Vacío = todo listo.

    ── Por qué existe ──────────────────────────────────────────────────

    Con la base recién levantada —sin catálogo cargado, sin la climatología
    de NASA, sin los parámetros del escenario— el motor corría igual y se
    caía por dentro con un error que no explicaba nada: el usuario veía
    "Error interno del servidor" al pulsar Calcular. Y peor, en el caso del
    catálogo NO se caía: devolvía una propuesta sin un solo equipo que
    cumpliera y con costo cero, que parece un resultado y no lo es.

    Dimensionar sin datos no está permitido, y decirlo ANTES es lo único
    honesto: son tres cosas que arregla quien administra el sistema (cargar
    catálogo, correr el ETL climático, sembrar parámetros), no el
    agricultor, así que el mensaje nombra la causa y a quién le toca.

    Cada faltante viaja como `{clave, que, quien}` — la misma forma que ya
    usa `datosFaltantes` en el frontend para lo que le falta a la PARCELA,
    para que la pantalla los pueda enseñar en la misma lista sin traducir.
    """
    from app.catalogo.models import Bomba, Controlador, PanelSolar
    from app.calculos.modelos_parametro import ParametroIngenieria
    from app.gis.models import ClimatologiaET0, IrradiacionMunicipio

    faltan: list[dict] = []

    # 1. Catálogo: sin equipo USABLE no hay nada que proponer ni que costear.
    for clave, modelo, plural, seccion in (
            ("catalogo_bombas", Bomba, "bombas", "Bombas"),
            ("catalogo_paneles", PanelSolar, "paneles solares", "Paneles"),
            ("catalogo_controladores", Controlador, "controladores", "Controladores")):
        falta = _faltante_de_catalogo(modelo.query, clave,
                                      f"No hay {plural} activos en el catálogo", seccion)
        if falta:
            faltan.append(falta)

    # 1b. Los métodos que usa la parcela y sus emisores.
    faltan.extend(_faltantes_de_metodos(metodos))

    # 2. Parámetros de ingeniería: eficiencias, factores y respaldos. Sin
    #    ellos el motor cae a constantes del código, que son un respaldo
    #    para que no reviente, no una configuración que alguien eligió.
    if not db.session.query(ParametroIngenieria.id).first():
        faltan.append({
            "clave": "parametros",
            "que": "No hay parámetros de ingeniería cargados",
            "quien": "Los siembra quien administra el sistema (`flask seed-db`).",
        })

    # 3. Clima: de ahí salen los litros.
    #
    #    Se miran las TABLAS y no `obtener_clima_coordenadas`, que nunca
    #    contesta vacío: interpola y, si no encuentra vecinos, cae a unos
    #    valores de respaldo (100 mm de ET0, 0 de lluvia, 5.5 de HSP). Ese
    #    respaldo existe para que una coordenada rara no reviente el motor,
    #    no para fingir que hay datos — preguntándole a ÉL, una base
    #    completamente vacía habría contestado que todo está en orden.
    hay_et0 = db.session.query(ClimatologiaET0.id).first() is not None
    hay_irradiacion = db.session.query(IrradiacionMunicipio.id).first() is not None
    if not hay_et0 or not hay_irradiacion:
        que = ("No hay datos de clima cargados" if not hay_et0
               else "No hay datos de irradiación solar cargados")
        faltan.append({
            "clave": "clima",
            "que": que,
            "quien": "Se cargan con la rutina de NASA POWER (app/tasks.py).",
        })
    # Con las tablas pobladas, que el SITIO concreto tenga cobertura es otra
    # pregunta: la resuelve la interpolación y su respaldo, y el resultado ya
    # viaja marcado con su procedencia (ver `origen_*` en la propuesta).

    return faltan


def campos_de_resultado(resultado: dict, de_parcela: dict) -> dict:
    """Un `resultado` de `calcular_escenario()` → los campos con forma de
    `ProyectoDimensionamiento`, en un dict plano — no los escribe, solo los
    arma. Un solo lugar para "cómo se lee un resultado", en vez de tenerlo
    escrito en `guardar_proyecto` (para el escenario que se persiste de
    verdad) Y otra vez en `tasks.py` (para el que solo se lee al pedir su
    PDF) — la misma clase de duplicación que dejó a `comparacion` roto sin
    que nadie lo notara.

    NO incluye `_asociar_productos` (las filas `ProyectoProducto`): eso es
    persistencia real, solo tiene sentido para el escenario que se guarda
    en la base. El PDF del escenario alterno recibe sus `candidatos`
    directo como argumento (ver `tasks.py::_generar_reporte`), no los lee
    de `proyecto.productos`.
    """
    propuesta = resultado.get("propuesta", {})
    ingenieria = resultado.get("ingenieria", {})
    hidraulica = resultado.get("hidraulica", {})
    agronomia = resultado.get("agronomia", {})
    cond = resultado.get("conduccion") or {}
    estr = resultado.get("estructura") or {}
    dist = resultado.get("distribucion") or {}

    def _f(valor):
        """A `float` de Python, o `None`.

        ── Por qué hace falta ──────────────────────────────────────────

        Parte del motor calcula con NumPy (la interpolación GIS y el
        balance mensual entran con arreglos), así que algunos de estos
        valores llegan como `numpy.float64` y no como `float`. psycopg2
        no sabe adaptar ese tipo: en vez de fallar, mete su `repr`
        —`np.float64(53.23)`— DENTRO del SQL, y Postgres lo lee como el
        esquema "np". El guardado entero reventaba con
        `InvalidSchemaName: schema "np" does not exist`, un mensaje que
        no menciona ni NumPy ni la columna culpable.

        Se normaliza AQUÍ, en el único embudo por el que pasan todos los
        campos numéricos que se persisten, y no columna por columna:
        cualquier cifra nueva que se agregue a este dict queda cubierta
        sin que nadie tenga que acordarse.
        """
        if valor is None:
            return None
        try:
            return float(valor)
        except (TypeError, ValueError):
            return None

    return {
        "cdt_m": _f(hidraulica.get("cdt_calculada_m")),
        "potencia_hidraulica_w": _f(ingenieria.get("potencia_hidraulica_w")),
        "potencia_fv_kwp": _f(ingenieria.get("potencia_fv_kwp")),
        "deficit_m3_dia": _f(ingenieria.get("demanda_max_m3_dia")),
        "hsp_promedio": _f(
            sum(r["hsp"] for r in agronomia.get("desglose_mensual", [])) / 12
            if agronomia.get("desglose_mensual") else 0
        ),
        # Mismo cálculo que `hsp_promedio`, aquí y no solo en el frontend
        # (`resumenClimaticoDe`, dimensionamiento.js): sin guardarlo, "Sin
        # dato disponible" era el único resultado posible al reabrir una
        # parcela ya guardada, porque el desglose mensual completo no viaja
        # de vuelta al frontend en cada carga.
        "precipitacion_mm_promedio": _f(
            sum(r["precipitacion_mm_mes"] for r in agronomia.get("desglose_mensual", [])) / 12
            if agronomia.get("desglose_mensual") else 0
        ),
        "requisitos": propuesta.get("requisitos"),
        "costo_estimado": propuesta.get("costo_estimado"),
        # El mismo costo a precio normal, junto al de la tienda más barata.
        # Los dos, porque los dos se enseñan: el primero solo es un piso.
        "costo_tipico": propuesta.get("costo_tipico"),
        "costo_total_mxn": _f(propuesta.get("costo_total_mxn")),
        "costos": _costos_por_partida(propuesta),
        "materiales": {
            "conduccion": {
                "metros": cond.get("metros_comprados"),
                "diametro_mm": cond.get("diametro_interior_mm"),
                "tramos": cond.get("tramos"),
                # De `hidraulica.origen_longitud_conduccion`, no de
                # `de_parcela` directo: es ahí donde `brain.py` ya resuelve
                # "respaldo" cuando ni el pozo está marcado ni hay medida a
                # mano (`_longitud_conduccion_real` devuelve `None` a
                # propósito) — leer de `de_parcela` daba `None` en ese caso
                # en vez de decir la verdad ("respaldo").
                "origen": hidraulica.get("origen_longitud_conduccion"),
                # La distancia real NO se sabe: se usó el respaldo genérico
                # SOLO para que el diagrama tenga algo que dibujar y para
                # no dejar la CDT peligrosamente baja (fricción en cero).
                # El número entra al cálculo, pero el resultado hay que
                # leerlo como aproximado — la pantalla y el PDF avisan en
                # grande con esta bandera, no lo esconden en un campo que
                # nadie mira.
                "representativo": hidraulica.get("origen_longitud_conduccion") == "respaldo",
            },
            "estructura": {
                "metros": estr.get("metros_necesarios"),
                "origen": estr.get("origen_metros"),
            },
            "riego": _materiales_de_riego(dist),
            "sectores": dist.get("sectores"),
        },
        "trazado": resultado.get("trazado"),
        "escenario": (resultado.get("supuestos") or {}).get("escenario"),
        "profundidad_pozo_m": _f(hidraulica.get("profundidad_estimada_m")),
        "origen_profundidad": hidraulica.get("origen_profundidad"),
        # Con qué procedencia se calculó la conducción ESE DÍA. Ver el
        # comentario del campo en models.py: no se deduce después de la
        # parcela porque la parcela cambia.
        "origen_longitud_conduccion": hidraulica.get("origen_longitud_conduccion"),
        # Solo para el escenario extra: el PDF también necesita el
        # `propuesta.cumplen` para armar sus tablas de candidatos — no es
        # un campo de `ProyectoDimensionamiento`, pero viaja aquí para no
        # tener que volver a mirar `resultado["propuesta"]` en dos sitios.
        "_cumplen": propuesta.get("cumplen") or {},
    }


def dimensionar_zonas(parcela, escenario=None) -> dict:
    """Dimensiona CADA zona de la parcela por separado (la 1 incluida) y
    agrega. `brain.dimensionar_proyecto` no sabe que existen las zonas —se
    le llama una vez por cada una, vía `calcular_escenario`, exactamente
    como ya se le llamaba una vez por parcela.

    Devuelve `{"zonas": [...], "agregado": {...}}`. Cada entrada de
    `zonas` es `{"numero", "vacia"|"incompleta"|None, "resultado",
    "campos"}` — `resultado` es el dict crudo de `calcular_escenario`
    (para el PDF/memoria de esa zona) y `campos` ya viene por
    `campos_de_resultado`, listo para `ProyectoZona`.

    Una zona SIN mecates sembrados (`vacia`) o sin método de riego
    resoluble (`incompleta`) no rompe a las demás: se salta y aporta cero
    al agregado — un pozo recién anexado, todavía sin pintar, no debe
    impedir ver el resultado de los que sí están listos.
    """
    from app.calculos.desde_parcela import calcular_escenario, contexto_de_zona
    from app.calculos.reparto import reparto_por_cultivo

    zonas_salida = []
    for z in parcela.todas_las_zonas():
        # Sin pozo marcado el cálculo NO falla: cae al respaldo fijo de
        # `LONGITUD_TUBERIA_DEFECTO` (24 m, data/riego.py) y sale una bomba,
        # unos paneles y un costo completos, calculados con una tubería
        # genérica que no es la de este terreno. Eso es legítimo como
        # estimación, pero tiene que DECIRSE: sin esta bandera la pantalla
        # presentaba ese número igual que uno medido sobre el trazo real.
        sin_pozo = z.punto_equipo is None
        # Los mecates a los que el agricultor quitó la tubería a mano
        # ("eliminar una conexión", paso 4): están sembrados pero esta
        # bomba no los riega, así que su agua no entra en su dimensionado.
        # La bomba se calcula para lo que de verdad riega.
        sin_tuberia = z.celdas_sin_tuberia()
        reparto_z = reparto_por_cultivo(parcela, zona_numero=z.numero,
                                        excluir=sin_tuberia)
        if not reparto_z:
            zonas_salida.append({"numero": z.numero, "vacia": True, "incompleta": False,
                                 "sin_pozo": sin_pozo,
                                 "mecates_sin_tuberia": len(sin_tuberia),
                                 "resultado": None, "campos": None})
            continue
        ctx = contexto_de_zona(parcela, z, reparto_z)
        if not ctx.get("tipo_riego") or not ctx.get("kc") or not ctx.get("area_ha"):
            zonas_salida.append({"numero": z.numero, "vacia": False, "incompleta": True,
                                 "sin_pozo": sin_pozo,
                                 "mecates_sin_tuberia": len(sin_tuberia),
                                 "resultado": None, "campos": None})
            continue
        resultado = calcular_escenario(
            escenario, municipio_id=ctx["municipio_id"], lat=ctx["lat"], lng=ctx["lng"],
            kc=ctx["kc"], area_ha=ctx["area_ha"], tipo_riego=ctx["tipo_riego"],
            fraccion_riego=ctx["fraccion_riego"], fecha_siembra=ctx["fecha_siembra"],
            etapas_cultivo=ctx["etapas_cultivo"], de_parcela=ctx, reparto=reparto_z,
            parcela_obj=parcela,
            # Lo que hace que el TRAZADO de esta zona sea el suyo: su pozo,
            # sus emisores, sus rótulos de cultivo. Sin esto las N zonas
            # devolvían el mismo dibujo de la parcela entera y "Ver
            # detalles" lo enseñaba N veces superpuesto.
            zona=z,
        )
        campos = campos_de_resultado(resultado, ctx)
        # `campos_de_resultado` no trae `area_ha` (no es parte del
        # resultado del motor, es de la parcela) — aquí sí hace falta:
        # es de ZONA, y `ProyectoZona.area_ha` la necesita para persistir.
        campos["area_ha"] = ctx["area_ha"]
        zonas_salida.append({"numero": z.numero, "vacia": False, "incompleta": False,
                             "sin_pozo": sin_pozo,
                             "mecates_sin_tuberia": len(sin_tuberia),
                             "resultado": resultado, "campos": campos})

    # ── El agregado ──────────────────────────────────────────────────────
    # Suma lo que se SUMA de verdad (demanda, potencia, costo); la CDT no
    # se suma —dos bombas no cargan una sobre la otra— así que el agregado
    # publica la MAYOR, que es la que manda si alguien pregunta "¿qué tan
    # dura es esta parcela?" en un solo número.
    con_datos = [z["campos"] for z in zonas_salida if z["campos"]]
    agregado = {
        "zonas_totales": len(zonas_salida),
        "zonas_con_datos": len(con_datos),
        "deficit_m3_dia": round(sum(c["deficit_m3_dia"] or 0 for c in con_datos), 2) if con_datos else None,
        "potencia_hidraulica_w": round(sum(c["potencia_hidraulica_w"] or 0 for c in con_datos), 2) if con_datos else None,
        "potencia_fv_kwp": round(sum(c["potencia_fv_kwp"] or 0 for c in con_datos), 2) if con_datos else None,
        "costo_total_mxn": round(sum(c["costo_total_mxn"] or 0 for c in con_datos), 2) if con_datos else None,
        "cdt_m": max((c["cdt_m"] for c in con_datos if c["cdt_m"] is not None), default=None),
    }
    return {"zonas": zonas_salida, "agregado": agregado}


def _tope_de_proyectos(usuario_id, parcela_id, bloquear=False):
    """`None` si cabe; si no, la respuesta 409 lista para devolver.

    Cuenta solo proyectos cuya PARCELA sigue viva. Reportado: "si las
    parcelas están en papelera no debería contar como límite" — mandar una
    parcela a la papelera (soft delete, `_dar_de_baja_parcela` en
    gis/routes.py) no toca su proyecto, así que sin este join el proyecto
    seguía "ocupando" el cupo aunque su parcela ya no apareciera en ningún
    lado de la app. El join es a la tabla, no a un id cacheado: si la
    parcela se restaura, el proyecto vuelve a contar solo, sin tocar nada
    aquí.
    """
    from app.data import MAX_PROYECTOS_POR_USUARIO
    from app.calculos.models import ProyectoDimensionamiento as _P
    if bloquear:
        # Candado por usuario hasta el commit/rollback de ESTA transacción:
        # dos peticiones simultáneas contaban 11 y las dos insertaban. La
        # segunda espera aquí y, al contar, ya ve el proyecto de la primera.
        # Hay que llamarlo en la misma transacción que inserta, sin commit
        # entre medias.
        from app.common.cupo import candado_de_usuario
        candado_de_usuario(usuario_id)
    q = _P.query.join(Parcela, Parcela.id == _P.parcela_id).filter(
        _P.usuario_id == int(usuario_id),
        _P.deleted_at.is_(None),
        Parcela.deleted_at.is_(None),
    )
    usados = q.count()
    if usados < MAX_PROYECTOS_POR_USUARIO:
        return None
    if parcela_id is not None and q.filter(_P.parcela_id == parcela_id).first():
        return None
    return jsonify({
        "error": (f"Llegaste al límite de {MAX_PROYECTOS_POR_USUARIO} parcelas "
                  "calculadas del piloto. Elimina alguna para calcular "
                  "otra; el trazo de tus parcelas no se toca."),
        "codigo": "limite_proyectos",
        "limite": MAX_PROYECTOS_POR_USUARIO,
        "usados": usados,
    }), 409


def _bloqueo_para_dimensionar(parcela):
    """`None` si se puede dimensionar esta parcela; si no, el 409 listo.

    El tope del piloto y, además, que no se encime con otra parcela del
    mismo agricultor (gis/traslape.py): una parcela trazada antes de que
    existiera esa regla podía seguir encimada, y dimensionarla contaría dos
    veces el agua del terreno común.
    """
    tope = _tope_de_proyectos(parcela.usuario_id, parcela.id)
    if tope is not None:
        return tope
    from app.gis.traslape import mensaje_traslape, traslape_de_parcela
    encimada = traslape_de_parcela(parcela)
    if encimada:
        return jsonify(mensaje_traslape(encimada, "dimensionar esta parcela")), 409
    # Ni sobre la ciudad (gis/suelo_urbano.py), también las trazadas antes.
    from app.gis.suelo_urbano import conflicto_de_parcela, mensaje_suelo
    sobre_ciudad = conflicto_de_parcela(parcela)
    if sobre_ciudad:
        return jsonify(mensaje_suelo(sobre_ciudad, "dimensionar esta parcela")), 409
    return None


@calculos_bp.get("/dimensionar")
@jwt_required()
@check_maintenance
def dimensionar():
    """
    Simulación de dimensionamiento fotovoltaico sin persistencia.
    Recibe parámetros vía query string.
    ---
    tags:
      - calculos
    summary: Simulación de dimensionamiento al vuelo
    description: >
      Ejecuta el Cerebro de Diseño para dimensionar un sistema de riego solar 
      y selección de equipos basada en las variables proporcionadas. 
      No persiste la información.
    parameters:
      - in: query
        name: municipio_id
        schema:
          type: integer
        description: ID del municipio para extraer clima
      - in: query
        name: lat
        schema:
          type: number
          format: float
        description: Latitud geográfica
      - in: query
        name: lng
        schema:
          type: number
          format: float
        description: Longitud geográfica
      - in: query
        name: area_ha
        schema:
          type: number
          format: float
        required: true
        description: Área de la parcela en hectáreas
      - in: query
        name: kc
        schema:
          type: number
          format: float
        required: true
        description: Coeficiente de cultivo
      - in: query
        name: tipo_riego
        schema:
          type: string
          default: goteo
    responses:
      '200':
        description: Resultado del cálculo
        content:
          application/json:
            schema:
              type: object
              properties:
                status:
                  type: string
                  example: success
                simulacion:
                  type: object
      '400':
        description: Parámetros faltantes
      '422':
        description: Excepciones de dominio
      '500':
        description: Error de servidor
    """
    try:
        # ── Todo puede salir de la parcela ──────────────────────────
        # Sin esto, `criterio_riego`, `fecha_siembra` y la conducción eran
        # tres columnas guardadas que nadie leía: parecía que el cálculo
        # las respetaba y no. Lo que llegue explícito en la query string
        # sigue mandando, para que ningún llamador existente cambie de
        # comportamiento.
        de_parcela: dict = {}
        # None en una simulación suelta (sin parcela guardada): entonces no
        # hay celdas que dibujar ni pozo que marcar, y el trazado se omite.
        parcela = None
        parcela_id = request.args.get("parcela_id", type=int)
        if parcela_id is not None:
            from app.parcelas.models import Parcela
            from app.calculos.desde_parcela import contexto as contexto_parcela
            parcela = db.session.get(Parcela, parcela_id)
            if parcela is None or parcela.deleted_at is not None:
                return jsonify({"error": "Parcela no encontrada"}), 404
            claims = get_jwt()
            if (parcela.usuario_id != int(get_jwt_identity())
                    and claims.get("nivel", 0) < NIVEL_ADMIN):
                return jsonify({"error": "Sin permisos sobre esta parcela"}), 403
            # El tope se mira AQUÍ y no solo al guardar: enterarse del
            # límite después de haber visto la propuesta es lo peor de las
            # dos opciones.
            tope = _bloqueo_para_dimensionar(parcela)
            if tope is not None:
                return tope
            de_parcela = contexto_parcela(parcela)

        municipio_id = request.args.get("municipio_id", type=int)
        lat = request.args.get("lat", type=float)
        lng = request.args.get("lng", type=float)

        # ── Sin datos en el sistema NO se dimensiona ────────────────────
        #
        # Con la base recién levantada el motor corría igual: se caía por
        # dentro (clima) o —peor— devolvía una propuesta sin un solo equipo
        # que cumpliera y con costo cero, que parece un resultado y no lo
        # es. Se corta ANTES y se dice qué falta y a quién le toca, que no
        # es al agricultor. 503 y no 400: no es que la petición esté mal,
        # es que el servicio todavía no está en condiciones de contestar.
        faltan_sistema = faltantes_del_sistema(municipio_id=municipio_id,
                                               lat=lat, lng=lng,
                                               metodos=[m for m in [request.args.get("tipo_riego")] if m])
        if faltan_sistema:
            return jsonify({
                "error": "El sistema todavía no tiene los datos para dimensionar",
                "faltantes": faltan_sistema,
            }), 503

        area_ha = request.args.get("area_ha", type=float)
        kc = request.args.get("kc", type=float)
        cultivo_id = request.args.get("cultivo_id", type=int)
        tipo_riego = request.args.get("tipo_riego")

        if de_parcela:
            municipio_id = municipio_id or de_parcela["municipio_id"]
            if lat is None and lng is None:
                lat, lng = de_parcela["lat"], de_parcela["lng"]
            area_ha = area_ha or de_parcela["area_ha"]
            kc = kc or de_parcela["kc"]
            tipo_riego = tipo_riego or de_parcela["tipo_riego"]
            # ── Sobre una parcela REAL no se inventa el método ────────────
            #
            # `or "goteo"` (abajo) valía para las dos ramas, así que una
            # parcela guardada sin método elegido se dimensionaba como goteo
            # sin decirlo. No fallaba: contestaba. Y goteo y aspersión no
            # comparten ni aprovechamiento ni presión, así que la respuesta
            # era otra bomba y otros paneles — los del sistema que el usuario
            # no eligió. Se prefiere el fallo seguro, igual que ya se hace
            # tres líneas más abajo con `kc`/`area_ha`.
            #
            # El respaldo se queda SOLO para la simulación suelta (sin
            # `parcela_id`), donde quien llama trae `area_ha` y `kc` a mano y
            # está simulando a propósito — mismo criterio que ya rige para el
            # `kc` explícito unas líneas más abajo, y el que documenta el
            # `default: goteo` de esta ruta.
            if not tipo_riego:
                # El método es del MECATE, no de la parcela: una parcela es
                # geometría y no siembra nada. Este mensaje decía "La
                # parcela no tiene método de riego", que además de ser
                # falso mandaba a buscar un ajuste que no debería existir.
                # Lo que de verdad falta es asignárselo a los cultivos.
                return jsonify({
                    "error": "Falta decir con qué se riega cada cultivo. "
                             "Elígelo en «Cómo riegas» antes de calcular.",
                    "falta": "metodo_riego",
                }), 400
            # ── Sin pozo marcado, sin distancia real de tubería: OPCIONAL ──
            #
            # `de_parcela["longitud_tuberia_m"]` ya resolvió, en
            # `desde_parcela.py::contexto`, la medida a mano si la hay o si
            # no la distancia real desde `punto_equipo`
            # (`_longitud_conduccion_real`). `None` cuando NINGUNA de las
            # dos existe — y a diferencia del método de riego (que sí es
            # obligatorio, cambia la eficiencia y la presión del sistema
            # entero), esto no bloquea: quien no sabe la distancia o no
            # puede medirla la salta, y el cálculo cae al respaldo fijo
            # (`LONGITUD_TUBERIA_DEFECTO` en brain.py) — mismo genérico que
            # ya usaba antes de que existiera la posibilidad de marcar el
            # pozo. `origen_longitud_tuberia` en la respuesta sigue
            # distinguiendo 'marcado'/'medido' de 'respaldo', así que la
            # pantalla puede seguir diciendo de dónde salió el número sin
            # que eso le impida calcular.
        tipo_riego = tipo_riego or "goteo"
        # Escenario de supuestos: 'neutro' (prudente, el de omisión) o
        # 'estudio' (los del informe de Valladolid). Ver calculos/parametros.py.
        from app.calculos.parametros import escenario_valido
        escenario = request.args.get("escenario")
        # El reparto de mecates manda sobre el par (kc, area_ha) SALVO que
        # quien llama pida un kc explícito: ahí está simulando a mano y su
        # número gana, como en todo lo demás de esta ruta.
        reparto = (None if request.args.get("kc") is not None
                   else de_parcela.get("reparto"))
        etapas_cultivo = de_parcela.get("etapas_cultivo")
        # Desde cuándo contar el ciclo del cultivo. Sin fecha, Kc fijo:
        # es el comportamiento de siempre y no cambia solo.
        fecha_siembra = de_parcela.get("fecha_siembra")
        crudo_siembra = request.args.get("fecha_siembra")
        if crudo_siembra:
            from datetime import date as _date
            try:
                fecha_siembra = _date.fromisoformat(crudo_siembra)
            except ValueError:
                return jsonify({
                    "error": "fecha_siembra debe ser una fecha ISO (AAAA-MM-DD)",
                }), 400
        # Criterio de riego: 1.0 repone todo el déficit del cultivo; menos
        # es riego de auxilio. Se acota para que un valor raro de la query
        # no produzca una propuesta absurda.
        try:
            fraccion_riego = float(
                request.args.get("fraccion_riego",
                                 de_parcela.get("fraccion_riego", 1.0))
            )
        except (TypeError, ValueError):
            fraccion_riego = 1.0
        fraccion_riego = max(0.05, min(1.0, fraccion_riego))

        # El Kc puede venir dado o RESOLVERSE DESDE LA BASE con el cultivo.
        # Antes solo lo primero: quien llamara a la API tenía que traer el
        # número ya calculado, y la app lo hace (pondera el kc_medio de cada
        # cultivo por la superficie de sus celdas), pero cualquier otro
        # cliente —una prueba, un script, una integración— podía mandar un
        # Kc inventado y el cálculo lo aceptaba sin más.
        #
        # Un `kc` explícito sigue mandando: la app ya trae el ponderado de
        # una parcela con varios cultivos, que es más fino que el de uno solo.
        origen_kc = "parametro"
        if kc is None and cultivo_id is not None:
            from app.parcelas.models import Cultivo
            cultivo = db.session.get(Cultivo, cultivo_id)
            if cultivo is None or cultivo.kc_medio is None:
                return jsonify({
                    "error": f"El cultivo {cultivo_id} no existe o no tiene kc_medio registrado",
                }), 400
            kc = float(cultivo.kc_medio)
            origen_kc = f"bd:{cultivo.clave}"
            # Con las cuatro duraciones cargadas, el cultivo puede aportar
            # su curva de Kc. Solo se usa si además llega `fecha_siembra`:
            # sin saber desde cuándo contar, las etapas no dicen nada.
            etapas_cultivo = {
                "kc_inicial": float(cultivo.kc_inicial or cultivo.kc_medio),
                "kc_medio": float(cultivo.kc_medio),
                "kc_final": float(cultivo.kc_final or cultivo.kc_medio),
                "dias_inicial": cultivo.dias_inicial,
                "dias_desarrollo": cultivo.dias_desarrollo,
                "dias_media": cultivo.dias_media,
                "dias_final": cultivo.dias_final,
            }

        # Validación mínima
        if not area_ha or not kc:
            # Sobre una parcela real el que falta casi siempre es el Kc, y
            # falta por una razón concreta: no hay ningún mecate con cultivo
            # asignado, así que `reparto_por_cultivo` viene vacío y no hay de
            # dónde sacarlo. Decirlo en los términos de la pantalla, no en
            # los de la query string: "Falta area_ha, y kc o cultivo_id para
            # resolverlo" es correcto y no le sirve a nadie que no esté
            # leyendo este archivo.
            if de_parcela and not kc:
                return jsonify({
                    "error": "La parcela no tiene ningún cultivo asignado. "
                             "Dile qué siembras en «Qué siembras» antes de calcular.",
                    "falta": "cultivo",
                }), 400
            return jsonify({
                "error": "Falta area_ha, y kc o cultivo_id para resolverlo",
            }), 400
        
        if not municipio_id and (lat is None or lng is None):
            return jsonify({"error": "Se requiere municipio_id o coordenadas (lat, lng)"}), 400

        # Ejecutar Cerebro de Diseño — mismo helper que usa `guardar_proyecto`,
        # ver `calcular_escenario` en desde_parcela.py.
        from app.calculos.desde_parcela import calcular_escenario
        resultado = calcular_escenario(
            escenario, municipio_id=municipio_id, lat=lat, lng=lng, kc=kc,
            area_ha=area_ha, tipo_riego=tipo_riego,
            fraccion_riego=fraccion_riego, fecha_siembra=fecha_siembra,
            etapas_cultivo=etapas_cultivo, de_parcela=de_parcela,
            reparto=reparto,
            # Solo para el trazado del mapa: la geometría de las celdas y
            # el punto del equipo no caben en escalares.
            parcela_obj=parcela,
        )

        # El OTRO escenario, para poder enseñar el rango. La diferencia
        # entre supuestos vale un panel de cinco en el caso de Valladolid, y
        # esconderla detrás de un número solo es esconder la incertidumbre
        # en vez de nombrarla.
        contrario = "estudio" if escenario_valido(escenario) == "neutro" else "neutro"
        try:
            alterno = calcular_escenario(
                contrario, municipio_id=municipio_id, lat=lat, lng=lng, kc=kc,
                area_ha=area_ha, tipo_riego=tipo_riego,
                fraccion_riego=fraccion_riego, fecha_siembra=fecha_siembra,
                etapas_cultivo=etapas_cultivo, de_parcela=de_parcela,
                reparto=reparto,
            )
            # El resumen de siempre, y además el escenario alterno
            # ENTERO. La comparación con cuatro cifras servía para decir
            # "entre 4 y 5 paneles", pero no para cotizar el otro: al
            # agricultor hay que poder enseñarle los dos presupuestos
            # completos y que elija, no un número y un rango.
            comparacion = {
                "escenario": contrario,
                "potencia_fv_kwp": alterno["ingenieria"]["potencia_fv_kwp"],
                "demanda_max_m3_dia": alterno["ingenieria"]["demanda_max_m3_dia"],
                "cdt_calculada_m": alterno["hidraulica"]["cdt_calculada_m"],
                # El costo del otro escenario, con su rango. Ya no hay
                # "num_paneles" que comparar: la potencia es el requisito y
                # las piezas dependen del módulo.
                "costo_estimado": alterno["propuesta"].get("costo_estimado"),
            }
            escenario_alterno = alterno
        except Exception:
            # El contraste es un añadido: si falla, la propuesta principal
            # sigue sirviendo y no se cae la pantalla por una comparación.
            comparacion = None
            escenario_alterno = None

        # De dónde salió cada número que NO es del clima. La eficiencia del
        # riego y el Kc son los dos parámetros que más mueven el resultado, y
        # hasta ahora no había forma de saber si venían de la base o de una
        # constante escrita en el código — que es justo como se coló durante
        # meses una eficiencia que contradecía a la tabla.
        from app.calculos.brain import caracteristicas_riego
        metodo = caracteristicas_riego(tipo_riego)
        return jsonify({
            "status": "success",
            "simulacion": resultado,
            # La memoria del escenario que se pidió, para que la pantalla
            # pueda enseñar el paso a paso SIN esperar a guardar. Se arma
            # del mismo resultado que va arriba, con el mismo módulo que
            # alimenta el PDF: la app y el papel no pueden decir cosas
            # distintas del mismo cálculo.
            "memoria": _memoria(resultado),
            "comparacion": comparacion,
            # Los DOS escenarios, cada uno completo, para poder poner los
            # dos presupuestos lado a lado. `simulacion` sigue siendo el
            # que se pidió: nada de lo que ya consume esto se rompe.
            "escenarios": {
                resultado["supuestos"]["escenario"]: resultado,
                **({escenario_alterno["supuestos"]["escenario"]: escenario_alterno}
                   if escenario_alterno else {}),
            },
            "parcela": de_parcela.get("_origen"),
            "fuentes": {
                "kc": {"valor": kc, "origen": origen_kc},
                "riego": {
                    "clave": tipo_riego,
                    "nombre": metodo.get("nombre"),
                    "aprovechamiento": metodo.get("aprovechamiento"),
                    "presion_m": metodo.get("presion_m"),
                    # 'bd' o 'respaldo': si algún día sale 'respaldo' es que
                    # ese método no está dado de alta y conviene sembrarlo.
                    "origen": metodo.get("origen"),
                    # Las DOS fracciones por separado, porque se multiplican
                    # y son cosas distintas: la mojada es física (qué parte
                    # de la superficie moja el goteo) y la de auxilio es una
                    # decisión de manejo. `fraccion_riego` en `supuestos` es
                    # el producto de las dos.
                    "fraccion_mojada": de_parcela.get("fraccion_mojada"),
                    "fraccion_auxilio": de_parcela.get("fraccion_auxilio"),
                    "origen_fraccion": de_parcela.get("origen_fraccion_riego"),
                    # El origen de la MOJADA, aparte del compuesto. Se
                    # calculaba en `desde_parcela.contexto` y se tiraba
                    # aquí: `origen_fraccion` es la cadena compuesta
                    # ("geometria-auxilio") y no dice lo único que de
                    # verdad importa saber — si esa geometría se MIDIÓ con
                    # cinta métrica o se estimó del catálogo. Es el dato
                    # más sensible del modelo y era el único cuyo origen
                    # no llegaba a ninguna parte.
                    "origen_fraccion_mojada": de_parcela.get("origen_fraccion_mojada"),
                },
            },
        }), 200

    except ValueError as e:
        # ValueError con mensaje validado: seguro de devolver al cliente
        return jsonify({"error": str(e)}), 422
    except Exception:
        return safe_500("calculos.dimensionar")


@calculos_bp.get("/ocupacion")
@jwt_required()
def ocupacion():
    """Cuántos cálculos de riego corren ahora (el que pregunta incluido).

    Lo consulta la pantalla mientras espera un cálculo, cada par de
    segundos: es un número de Redis, sin tocar la base.
    """
    from app.calculos.ocupacion import cuantos
    return jsonify({"calculando": cuantos()}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/parcelas/<id>/zonas/dimensionar — al vuelo, por zona
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/parcelas/<int:parcela_id>/zonas/dimensionar")
@jwt_required()
def dimensionar_por_zona(parcela_id: int):
    """Simulación al vuelo (sin persistir) de CADA zona de la parcela, más
    el agregado — para "Calcular" cuando hay más de un pozo. Con una sola
    zona (el caso normal hoy) devuelve exactamente un elemento en `zonas`,
    igual de válido que llamar a `/dimensionar?parcela_id=`.

    No es un reemplazo de `/dimensionar`: esa ruta sigue sirviendo el caso
    suelto (sin parcela) y el agregado de una sola parcela tal cual
    siempre lo hizo. Esta es la vista POR ZONA que hacía falta para "Ver
    detalles" y para decidir qué guardar.
    """
    try:
        from app.parcelas.models import Parcela
        parcela = db.session.get(Parcela, parcela_id)
        if parcela is None or parcela.deleted_at is not None:
            return jsonify({"error": "Parcela no encontrada"}), 404
        claims = get_jwt()
        if (parcela.usuario_id != int(get_jwt_identity())
                and claims.get("nivel", 0) < NIVEL_ADMIN):
            return jsonify({"error": "Sin permisos sobre esta parcela"}), 403

        faltan_sistema = faltantes_del_sistema(
            municipio_id=parcela.municipio_id, lat=None, lng=None,
            metodos=_metodos_de(parcela))
        if faltan_sistema:
            return jsonify({
                "error": "El sistema todavía no tiene los datos para dimensionar",
                "faltantes": faltan_sistema,
            }), 503

        escenario = request.args.get("escenario")
        # Anotado como «en curso» (ver calculos/ocupacion.py): quien espera
        # ve cuántos cálculos corren a la vez.
        from app.calculos.ocupacion import en_curso
        with en_curso():
            salida = dimensionar_zonas(parcela, escenario)
        # `resultado` crudo no viaja al cliente completo —es lo que ya
        # pesa `/dimensionar`, con la memoria de cálculo adentro— salvo
        # que se pida explícito con `?detalle=1` (lo usa "Ver detalles").
        detalle = request.args.get("detalle") == "1"
        zonas_json = []
        for z in salida["zonas"]:
            fila = {"numero": z["numero"], "vacia": z["vacia"],
                    "incompleta": z["incompleta"],
                    "sin_pozo": z.get("sin_pozo", False),
                    "mecates_sin_tuberia": z.get("mecates_sin_tuberia", 0)}
            if z["campos"]:
                fila.update({k: v for k, v in z["campos"].items() if k != "_cumplen"})
            if detalle and z["resultado"]:
                fila["resultado"] = z["resultado"]
                # ── La memoria de CADA zona ─────────────────────────────
                #
                # `memoria.construir` es una función pura de un `resultado`,
                # así que no hace falta que sepa de zonas: se le da el de
                # esta y devuelve SU paso a paso. La pantalla escondía la
                # pestaña "Cómo se calculó" al mirar una zona —mejor eso
                # que enseñar la del agregado como si fuera suya— pero
                # esconderla era una limitación, no la respuesta: el dato
                # para construirla ya estaba aquí.
                #
                # Solo bajo `detalle=1`, o sea solo con el detalle abierto:
                # son varios kB por zona y no tienen por qué viajar en cada
                # consulta del reparto.
                fila["memoria"] = _memoria(z["resultado"])
            zonas_json.append(fila)
        return jsonify({"zonas": zonas_json, "agregado": salida["agregado"]}), 200
    except ValueError as e:
        return jsonify({"error": str(e)}), 422
    except Exception:
        return safe_500("calculos.dimensionar_por_zona")


# ─────────────────────────────────────────────────────────────
# El cálculo por zonas (1..N) y su precálculo — ver calculos/por_zona.py
# ─────────────────────────────────────────────────────────────

def _parcela_propia(parcela_id: int):
    """`(parcela, None)` o `(None, respuesta)`. Dueño o admin."""
    parcela = db.session.get(Parcela, parcela_id)
    if parcela is None or parcela.deleted_at is not None:
        return None, (jsonify({"error": "Parcela no encontrada"}), 404)
    if (parcela.usuario_id != int(get_jwt_identity())
            and get_jwt().get("nivel", 0) < NIVEL_ADMIN):
        return None, (jsonify({"error": "Sin permisos sobre esta parcela"}), 403)
    return parcela, None


def _centroide(parcela) -> tuple[float | None, float | None]:
    from sqlalchemy import text
    if parcela.centroide is None:
        return None, None
    fila = db.session.execute(text(
        "SELECT ST_Y(centroide::geometry) lat, ST_X(centroide::geometry) lng "
        "FROM parcelas.parcela WHERE id = :id"), {"id": parcela.id}).first()
    return (float(fila.lat), float(fila.lng)) if fila and fila.lat is not None else (None, None)


@calculos_bp.post("/parcelas/<int:parcela_id>/calculo")
@jwt_required()
@check_maintenance
def calcular_parcela(parcela_id: int):
    """Calcula TODAS las zonas de la parcela con los dos escenarios y deja
    el resultado como precálculo (no guarda proyecto). Devuelve el resumen:
    pestañas, trazado y lista de compra. El detalle de cada zona se pide
    aparte con GET .../calculo/zonas/<n>."""
    from app.calculos import por_zona
    try:
        parcela, error = _parcela_propia(parcela_id)
        if error:
            return error
        tope = _bloqueo_para_dimensionar(parcela)
        if tope is not None:
            return tope
        lat, lng = _centroide(parcela)
        faltan_sistema = faltantes_del_sistema(municipio_id=parcela.municipio_id,
                                               lat=lat, lng=lng, metodos=_metodos_de(parcela))
        if faltan_sistema:
            return jsonify({"error": "El sistema todavía no tiene los datos para dimensionar",
                            "faltantes": faltan_sistema}), 503
        calculo = por_zona.calcular_zonas(parcela)
        if not por_zona.zonas_con_datos(calculo):
            faltas = {z.get("falta") for z in calculo["zonas"] if z.get("falta")}
            if "metodo_riego" in faltas:
                return jsonify({"error": "Falta decir con qué se riega cada cultivo. "
                                         "Elígelo en «Cómo riegas» antes de calcular.",
                                "falta": "metodo_riego"}), 400
            return jsonify({"error": "La parcela no tiene ningún cultivo asignado. "
                                     "Dile qué siembras en «Qué siembras» antes de calcular.",
                            "falta": "cultivo"}), 400
        guardado = por_zona.guardar_precalculo(calculo)
        salida = por_zona.resumen_de_calculo(calculo, origen="precalculo")
        salida["persistido"] = guardado
        return jsonify(salida), 200
    except ValueError as e:
        return jsonify({"error": str(e)}), 422
    except Exception:
        return safe_500("calculos.calcular_parcela")


@calculos_bp.get("/parcelas/<int:parcela_id>/calculo")
@jwt_required()
def precalculo_parcela(parcela_id: int):
    """El precálculo sin guardar de esta parcela, si sigue vigente. `null`
    en `precalculo` cuando no hay o las entradas cambiaron desde entonces."""
    from app.calculos import por_zona
    parcela, error = _parcela_propia(parcela_id)
    if error:
        return error
    calculo = por_zona.leer_precalculo(parcela)
    if calculo is None:
        return jsonify({"precalculo": None}), 200
    return jsonify({"precalculo": por_zona.resumen_de_calculo(calculo, origen="precalculo")}), 200


@calculos_bp.delete("/parcelas/<int:parcela_id>/calculo")
@jwt_required()
def descartar_precalculo(parcela_id: int):
    from app.calculos import por_zona
    parcela, error = _parcela_propia(parcela_id)
    if error:
        return error
    por_zona.borrar_precalculo(parcela.id)
    return jsonify({"ok": True}), 200


def _escenario_de_query():
    from app.calculos.modelos_parametro import ESCENARIOS
    esc = request.args.get("escenario") or "neutro"
    return esc if esc in ESCENARIOS else "neutro"


@calculos_bp.get("/parcelas/<int:parcela_id>/calculo/zonas/<int:numero>")
@jwt_required()
def detalle_zona_precalculo(parcela_id: int, numero: int):
    """Resultado entero, memoria y horario de UNA zona del precálculo."""
    from app.calculos import por_zona
    parcela, error = _parcela_propia(parcela_id)
    if error:
        return error
    calculo = por_zona.leer_precalculo(parcela)
    if calculo is None:
        return jsonify({"error": "El cálculo ya no corresponde a la parcela. Vuelve a calcular.",
                        "codigo": "precalculo_vencido"}), 409
    zona = next((z for z in calculo["zonas"] if z["numero"] == numero), None)
    if zona is None:
        return jsonify({"error": f"No existe la zona {numero}"}), 404
    resultado = (zona.get("resultados") or {}).get(_escenario_de_query())
    if not resultado:
        return jsonify({"error": f"La zona {numero} no tiene cálculo", "zona": zona}), 404
    lat, lng = _centroide(parcela)
    return jsonify({"numero": numero, "escenario": _escenario_de_query(),
                    **por_zona.detalle_de_resultado(resultado, lat=lat, lng=lng)}), 200


def _proyecto_propio(proyecto_id: int):
    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if proyecto is None or proyecto.deleted_at is not None:
        return None, (jsonify({"error": "Proyecto no encontrado"}), 404)
    if (proyecto.usuario_id != int(get_jwt_identity())
            and get_jwt().get("nivel", 0) < NIVEL_ADMIN):
        return None, (jsonify({"error": "Sin permisos sobre este proyecto"}), 403)
    return proyecto, None


@calculos_bp.get("/proyectos/<int:proyecto_id>/zonas")
@jwt_required()
def zonas_de_proyecto(proyecto_id: int):
    from app.calculos import por_zona
    proyecto, error = _proyecto_propio(proyecto_id)
    if error:
        return error
    return jsonify(por_zona.resumen_de_calculo(por_zona.calculo_de_proyecto(proyecto), origen="guardado")), 200


def _zonas_en_escenario(calculo: dict, escenario: str) -> list[dict]:
    salida = []
    for z in calculo.get("zonas") or []:
        res = (z.get("resultados") or {})
        resultado = res.get(escenario) or (next(iter(res.values())) if res else None)
        if resultado:
            salida.append({"numero": z["numero"], "resultado": resultado})
    return salida


@calculos_bp.get("/parcelas/<int:parcela_id>/calculo/horario")
@jwt_required()
def horario_precalculo(parcela_id: int):
    """Cuándo regar, de TODAS las zonas del precálculo, con el sol compartido."""
    from app.calculos import por_zona
    from app.calculos.horario_riego import horario_de_parcela
    parcela, error = _parcela_propia(parcela_id)
    if error:
        return error
    calculo = por_zona.leer_precalculo(parcela)
    if calculo is None:
        return jsonify({"error": "El cálculo ya no corresponde a la parcela. Vuelve a calcular.",
                        "codigo": "precalculo_vencido"}), 409
    lat, lng = _centroide(parcela)
    escenario = _escenario_de_query()
    return jsonify({"escenario": escenario, **horario_de_parcela(
        _zonas_en_escenario(calculo, escenario), lat=lat, lng=lng)}), 200


@calculos_bp.get("/proyectos/<int:proyecto_id>/horario")
@jwt_required()
def horario_proyecto(proyecto_id: int):
    """Cuándo regar, de TODAS las zonas guardadas, con el sol compartido."""
    from app.calculos import por_zona
    from app.calculos.horario_riego import horario_de_parcela
    proyecto, error = _proyecto_propio(proyecto_id)
    if error:
        return error
    lat, lng = _centroide(proyecto.parcela) if proyecto.parcela else (None, None)
    escenario = _escenario_de_query()
    return jsonify({"escenario": escenario, **horario_de_parcela(
        _zonas_en_escenario(por_zona.calculo_de_proyecto(proyecto), escenario),
        lat=lat, lng=lng)}), 200


@calculos_bp.get("/proyectos/<int:proyecto_id>/zonas/<int:numero>")
@jwt_required()
def detalle_zona_proyecto(proyecto_id: int, numero: int):
    from app.calculos import por_zona
    proyecto, error = _proyecto_propio(proyecto_id)
    if error:
        return error
    calculo = por_zona.calculo_de_proyecto(proyecto)
    zona = next((z for z in calculo["zonas"] if z["numero"] == numero), None)
    if zona is None:
        return jsonify({"error": f"El proyecto no tiene zona {numero}"}), 404
    escenario = _escenario_de_query()
    resultado = zona["resultados"].get(escenario)
    if resultado is None and zona["resultados"]:
        # Guardado antes de que se conservaran los dos escenarios: se enseña
        # el que hay, diciéndolo.
        escenario, resultado = next(iter(zona["resultados"].items()))
    if resultado is None:
        return jsonify({"error": f"La zona {numero} no tiene cálculo guardado"}), 404
    lat, lng = _centroide(proyecto.parcela) if proyecto.parcela else (None, None)
    return jsonify({"numero": numero, "escenario": escenario,
                    "escenario_pedido": _escenario_de_query(),
                    **por_zona.detalle_de_resultado(resultado, lat=lat, lng=lng)}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/clima-municipio — Resumen climático anual
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/clima-municipio")
@jwt_required()
def clima_municipio():
    """
    Climatología promedio del municipio (HSP, ET0, precipitación, nivel
    freático) — resumen anual de referencia, no una simulación de riego
    (para eso está /dimensionar). Usado por "Mi Resumen" → Clima.
    ---
    tags:
      - calculos
    summary: Clima promedio de un municipio
    parameters:
      - in: query
        name: municipio_id
        schema:
          type: integer
        description: Si no llega, usa el municipio del perfil del usuario actual.
    responses:
      '200':
        description: Resumen climático
      '400':
        description: Sin municipio (ni en la query ni en el perfil)
      '404':
        description: Sin datos climáticos para ese municipio
    """
    # ── Por coordenadas: el clima de ESTA parcela, no el del municipio ────
    #
    # Con `lat`/`lng` se interpola en el punto exacto (IDW sobre los seis
    # vecinos más cercanos, `gis/interpolacion.py`) — que es EXACTAMENTE lo
    # que va a usar el motor al dimensionar (`brain.py` llama a
    # `obtener_clima_coordenadas` cuando la parcela trae coordenadas). Sin
    # esto, la pantalla previa al cálculo no tenía de dónde sacar el ET0, la
    # precipitación ni la profundidad de la parcela y salía vacía —
    # reportado tal cual: "no sale ET0, no sale precipitación, no sale la
    # profundidad del pozo en el momento previo a calcular".
    lat = request.args.get("lat", type=float)
    lng = request.args.get("lng", type=float)
    if lat is not None and lng is not None:
        datos = obtener_clima_coordenadas(lat, lng)
        if not datos:
            return jsonify({"error": "Sin datos climáticos para esas coordenadas"}), 404
        hsp = sum(d.hsp for d in datos) / len(datos)
        et0_mm_dia = sum(d.et0_mm_dia for d in datos) / len(datos)
        # La lluvia se ENSEÑA en mm/mes ("llueve tanto en abril"), así que
        # aquí sí hay que volver a volumen: tasa por los días de cada mes.
        # Promediar las tasas y rotularlas mm/mes daría una cifra treinta
        # veces menor con la etiqueta de la grande.
        precipitacion_mm = sum(
            d.precipitacion_mm_dia * dias_del_mes(d.mes) for d in datos
        ) / len(datos)
        nivel = obtener_profundidad_coordenadas(lat, lng)
        return jsonify({
            "municipio_id": None,
            "municipio": None,
            "hsp": round(hsp, 2),
            "et0_mm_dia": round(et0_mm_dia, 2),
            "precipitacion_mm": round(precipitacion_mm, 1),
            "nivel_freatico_m": round(nivel, 1) if nivel is not None else None,
            # Siempre interpolado por definición: no hay estación en el punto
            # exacto de una parcela. Decirlo evita que se lea como medido.
            "origen_nivel_freatico": "interpolado" if nivel is not None else None,
            "origen": "coordenadas",
        }), 200

    municipio_id = request.args.get("municipio_id", type=int)
    if municipio_id is None:
        identity = int(get_jwt_identity())
        usuario = db.session.get(Usuario, identity)
        municipio_id = usuario.municipio_id if usuario else None

    if municipio_id is None:
        return jsonify({"error": "Falta municipio_id (o el usuario no tiene municipio en su perfil)"}), 400

    datos = obtener_clima_municipio(municipio_id)
    if not datos:
        return jsonify({"error": "Sin datos climáticos para ese municipio"}), 404

    hsp = sum(d.hsp for d in datos) / len(datos)
    # `DatoClimatico.et0_mm_dia` ya es mm/día. Aquí se dividía entre 30.44
    # —una TERCERA convención de días por mes, distinta del 30 de la
    # ingesta y del 30 del motor— que desapareció con el paso a tasas.
    et0_mm_dia = sum(d.et0_mm_dia for d in datos) / len(datos)
    # En mm/MES, que es como la enseña la pantalla — ver el gemelo de
    # arriba, en la rama de coordenadas.
    precipitacion_mm = sum(
        d.precipitacion_mm_dia * dias_del_mes(d.mes) for d in datos
    ) / len(datos)
    # `obtener_profundidad_pozo` a secas solo acierta si el municipio tiene
    # pozos de CONAGUA DENTRO de sus propios límites (57 de 106) — los otros
    # 49 (comprobado: Baca, Chacsinkín, Cuncunul...) caían siempre a "Sin
    # datos" aunque el motor de cálculo real (`brain.py`, vía
    # `profundidad_de_municipio`) sí tiene un respaldo interpolado de los
    # pozos vecinos para exactamente este caso. Esta pantalla usaba la
    # versión sin respaldo y por eso "Nivel freático" salía vacío mucho más
    # seguido que HSP/ET0/precipitación, que sí tienen su propio respaldo.
    nivel_freatico_m, origen_nivel_freatico = profundidad_de_municipio(municipio_id)
    municipio = db.session.get(Municipio, municipio_id)

    return jsonify({
        "municipio_id": municipio_id,
        "municipio": municipio.nomgeo if municipio else None,
        "hsp": round(hsp, 2),
        "et0_mm_dia": round(et0_mm_dia, 2),
        "precipitacion_mm": round(precipitacion_mm, 1),
        "nivel_freatico_m": round(nivel_freatico_m, 1) if nivel_freatico_m is not None else None,
        "origen_nivel_freatico": origen_nivel_freatico,
        # Mes a mes (los mismos datos de los promedios de arriba): Mi resumen
        # dibuja con esto en qué meses llueve y en cuáles hay más sol, que es
        # lo que decide cuánto hay que regar. Campo nuevo; lo de arriba no cambia.
        "meses": [
            {
                "mes": d.mes,
                "hsp": round(d.hsp, 2),
                "et0_mm_dia": round(d.et0_mm_dia, 2),
                "precipitacion_mm": round(d.precipitacion_mm_dia * dias_del_mes(d.mes), 1),
            }
            for d in sorted(datos, key=lambda d: d.mes)
        ],
    }), 200


# ─────────────────────────────────────────────────────────────
# POST /api/calculos/proyectos/guardar — Persistencia dedicada
# ─────────────────────────────────────────────────────────────

@calculos_bp.post("/proyectos/guardar")
@jwt_required()
@check_maintenance
def guardar_proyecto():
    """
    Persiste un cálculo previo vinculado a una parcela real.
    ---
    tags:
      - calculos
    summary: Guardar proyecto de dimensionamiento
    description: Almacena en la base de datos el resultado del cálculo asociado a una parcela específica del usuario.
    requestBody:
      required: true
      content:
        application/json:
          schema:
            type: object
            required:
              - parcela_id
              - resultado
            properties:
              parcela_id:
                type: integer
              nombre_proyecto:
                type: string
                description: Nombre opcional para el proyecto
              resultado:
                type: object
                description: Objeto retornado por /dimensionar (agronomia, ingenieria, hidraulica, propuesta)
    responses:
      '201':
        description: Proyecto almacenado
        content:
          application/json:
            schema:
              type: object
              properties:
                message:
                  type: string
                proyecto_id:
                  type: integer
      '400':
        description: Faltan datos requeridos (parcela_id, resultado)
      '403':
        description: Sin permisos
      '404':
        description: Parcela inexistente
      '500':
        description: Error al persistir
    """
    data = request.get_json(silent=True) or {}
    identity = int(get_jwt_identity())
    claims = get_jwt()

    parcela_id = data.get("parcela_id")
    # Se sigue exigiendo en el cuerpo (compatibilidad con el frontend
    # actual, que manda el resultado de su última llamada a /dimensionar),
    # pero ver más abajo: NO es lo que se persiste.
    resultado_cliente = data.get("resultado")

    if not all([parcela_id, resultado_cliente]):
        return jsonify({"error": "parcela_id y el resultado del cálculo son requeridos"}), 400

    # ── Guardar es lo que pide una cuenta ───────────────────────────────
    #
    # Un invitado dimensiona y se lleva su propuesta descargada; lo que no
    # hace es dejarla guardada aquí. La diferencia no es un capricho de
    # permisos: un proyecto guardado es algo que alguien va a volver a
    # buscar, y una sesión sin cuenta no tiene a dónde volver.
    #
    # Se corta ANTES de calcular nada. Correr el motor entero para negarse
    # al final gasta el trabajo y, peor, deja al usuario esperando por un
    # "no". El aviso dice que su trabajo se conserva, porque se conserva:
    # la parcela ya está guardada y su fila de usuario SE CONVIERTE en la
    # cuenta al registrarse (ver `adjudicado_en` en auth/models.py).
    #
    # La excepción es pedir SU DOCUMENTO (`solo_documento`). Un invitado
    # puede descargar la propuesta que acaba de calcular —es suya, la hizo
    # con su terreno— y para eso hace falta que el cálculo quede escrito:
    # el PDF se arma del proyecto persistido, el técnico tiene que poder
    # revisarlo desde el panel, y las estadísticas de "dimensionó sin
    # cuenta" cuentan sobre esas filas. Sin escribir nada, ninguna de esas
    # tres cosas es posible.
    #
    # Lo que sigue sin tener es un proyecto GUARDADO al que volver: sus
    # documentos no aparecen en ninguna lista suya (ver `listar` en
    # reportes/routes.py). Descargar sí, guardar no, que es exactamente la
    # diferencia que se le promete en la pantalla de acceso.
    solo_documento = bool(data.get("solo_documento"))
    if es_invitado() and not solo_documento:
        return rechazo_de_invitado("guardar tu proyecto")

    # Qué TIPO de PDF pedir para cada escenario de `generar_reportes` de
    # abajo — "propuesta" (para comprar: números y equipos, sin las
    # fórmulas) o "tecnico" (el mismo cálculo, con el anexo de cada
    # fórmula y los valores que entraron en ella — para revisar, no para
    # comprar). Antes esto solo existía en `/api/reportes/proyectos/<id>`
    # (regenerar un documento de un proyecto YA guardado); pedido
    # explícito: que se pueda elegir aquí mismo, al guardar por primera
    # vez, no solo después desde Mi Resumen.
    tipo_documento = "tecnico" if data.get("detalle_tecnico") else "propuesta"
    # Con qué supuestos sale el documento que se genera aquí (el invitado
    # lo pide al guardar): 'ambos' por omisión o uno solo.
    from app.calculos.modelos_parametro import ESCENARIOS as _ESC
    _esc_doc = data.get("escenario_documento") or "ambos"
    solo_escenario_doc = _esc_doc if _esc_doc in _ESC else None

    # ── Guardar ya NO genera documento ──────────────────────────────────
    #
    # `generar_reportes` era la lista de escenarios de los que hacer PDF, y
    # caía a `["neutro"]`: guardar SIEMPRE encolaba uno. Eran dos acciones
    # pegadas en un botón, y el usuario pidió separarlas — "un botón para
    # guardar el cálculo y luego un botón para generar pdf, nada de guardar
    # y generar". El documento se pide aparte, por
    # `POST /api/reportes/proyectos/<id>` (reportes/routes.py).
    #
    # Se sigue ACEPTANDO la lista para no romper a un cliente viejo que la
    # mande, pero el defecto es no generar nada.
    from app.calculos.modelos_parametro import ESCENARIOS, VERSION_CAPACIDADES_ACTUAL
    generar_reportes = data.get("generar_reportes") or []
    if not isinstance(generar_reportes, list):
        return jsonify({"error": "generar_reportes es una lista de escenarios"}), 400
    desconocidos = sorted(set(generar_reportes) - set(ESCENARIOS))
    if desconocidos:
        return jsonify({
            "error": f"Escenarios que no existen: {', '.join(desconocidos)}. "
                     f"Los válidos son: {', '.join(ESCENARIOS)}.",
        }), 400
    # Sin duplicados y con 'neutro' primero — orden estable, nada que
    # dependa de en qué orden llegó la lista del cliente.
    if generar_reportes:
        generar_reportes = ["neutro"] + sorted(set(generar_reportes) - {"neutro"})

    # Los dos escenarios se calculan y guardan SIEMPRE, por zona: ver
    # `por_zona.calcular_zonas`. `generar_reportes` solo decide documentos.

    # "de hecho deberíamos haber una opción de no generar docs separados
    # si no todo en un solo" — pedido explícito. El combinado (todas las
    # zonas en un documento) es el default y no necesita pedirse; este
    # interruptor es para lo CONTRARIO, un PDF por zona además del
    # combinado. Solo tiene efecto con más de una zona y con 'neutro'
    # entre los escenarios pedidos — ver `_generar_reporte` en tasks.py.
    separar_por_zona = bool(data.get("separar_por_zona"))

    # Validar Parcela y Permisos
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        return jsonify({"error": "Parcela no encontrada"}), 404

    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos sobre esta parcela"}), 403

    # Otra vez, y no por desconfianza del cliente: entre que se dimensionó y
    # que se guarda pudo entrar otro proyecto desde otro dispositivo. La
    # comprobación de `dimensionar` es para no hacer trabajar en balde; esta
    # es la que de verdad sostiene el límite.
    tope = _bloqueo_para_dimensionar(parcela)
    if tope is not None:
        return tope

    # ── El resultado que se GUARDA no sale del cliente ───────────────────
    #
    # Hasta aquí, `resultado_cliente` era justo eso: se tomaba el objeto que
    # mandó el cuerpo de la petición y se escribía en la BD tal cual —
    # costo, potencia, bomba, todo. `/dimensionar` (arriba) valida permisos
    # y cupo pero NO persiste nada; este es el único endpoint que sí
    # escribe, y aceptar cualquier JSON con esa forma como si viniera del
    # motor es dejar que quien tenga el JWT de un usuario (el frontend, un
    # script, una petición repetida a mano) guarde la propuesta que se le
    # ocurra, sin que el servidor la haya calculado nunca.
    #
    # Se recalcula aquí, con el MISMO motor y el MISMO contexto que usaría
    # `/dimensionar?parcela_id=...` — la fuente de verdad es la parcela
    # guardada (su reparto, su clima, su método de riego, su tubería), no
    # el cuerpo de esta petición. `resultado_cliente` ya cumplió su función
    # (obligar a que el frontend haya llamado a /dimensionar antes) y de
    # aquí en adelante se ignora.
    from app.calculos.desde_parcela import contexto as contexto_parcela
    de_parcela = contexto_parcela(parcela)

    # La MISMA guarda que `/dimensionar`, y por lo mismo: guardar es el otro
    # camino por el que se llega al motor, y dejarlo abierto significaría
    # persistir una propuesta calculada sobre supuestos que nadie cargó.
    faltan_sistema = faltantes_del_sistema(
        municipio_id=de_parcela.get("municipio_id"),
        lat=de_parcela.get("lat"), lng=de_parcela.get("lng"),
        metodos=_metodos_de(parcela))
    if faltan_sistema:
        return jsonify({
            "error": "El sistema todavía no tiene los datos para dimensionar",
            "faltantes": faltan_sistema,
        }), 503

    if not de_parcela.get("area_ha") or not de_parcela.get("kc"):
        return jsonify({
            "error": "La parcela no tiene superficie o cultivo suficiente para dimensionar",
        }), 422
    if not de_parcela.get("municipio_id") and (
        de_parcela.get("lat") is None or de_parcela.get("lng") is None
    ):
        return jsonify({"error": "La parcela no tiene municipio ni coordenadas"}), 422
    # Mismo criterio que en /dimensionar, y aquí importa el doble: esto
    # PERSISTE. Guardar un proyecto calculado como goteo para una parcela
    # cuyo método nadie eligió deja el dato inventado escrito en la base, y
    # a partir de ahí ya no se distingue de uno que el usuario sí decidió.
    if not de_parcela.get("tipo_riego"):
        # Mismo arreglo de redacción que en `/dimensionar`: el método es
        # del mecate, no de la parcela.
        return jsonify({
            "error": "Falta decir con qué se riega cada cultivo. "
                     "Elígelo en «Cómo riegas» antes de guardar.",
            "falta": "metodo_riego",
        }), 422
    # La distancia al pozo es OPCIONAL, igual que en `/dimensionar` (ver
    # esa ruta): quien no la sabe la salta, y se guarda con el respaldo
    # fijo. `origen_longitud_tuberia` (más abajo, dentro de `materiales`)
    # sigue diciendo si el número es marcado, medido o de respaldo.

    try:
        # ── El cálculo: del precálculo si sigue vigente, si no se corre ──
        #
        # Una sola forma para 1 o N zonas (`por_zona.calcular_zonas`). Si la
        # pantalla ya calculó y nada cambió desde entonces (misma firma de
        # entradas), se guarda ESE: es el que el usuario vio, lo calculó el
        # servidor, y volver a correr el motor solo gastaría tiempo. Si la
        # firma no casa, se recalcula aquí — lo guardado nunca sale de lo
        # que mande el cliente.
        from app.calculos import por_zona
        # Si no hay precálculo, calcula aquí: cuenta como «en curso» (calculos/ocupacion.py).
        calculo = por_zona.leer_precalculo(parcela)
        if not calculo:
            from app.calculos.ocupacion import en_curso
            with en_curso():
                calculo = por_zona.calcular_zonas(parcela)
        con_datos = por_zona.zonas_con_datos(calculo)
        if not con_datos:
            return jsonify({
                "error": "Ninguna zona de la parcela tiene con qué calcularse: "
                         "revisa qué siembras y cómo riegas cada cultivo.",
            }), 422
    except ValueError as e:
        return jsonify({"error": str(e)}), 422

    try:
        una_zona = len(calculo["zonas"]) == 1
        principal = con_datos[0]["resultados"]["neutro"]

        # Redimensionar REEMPLAZA el proyecto existente de esta parcela, no
        # crea uno nuevo — "Propuestas" es 1 por parcela (la más reciente),
        # no un historial de cada recálculo (decisión explícita, no lo que
        # hacía antes).
        proyecto = ProyectoDimensionamiento.query.filter_by(
            parcela_id=parcela_id, deleted_at=None,
        ).first()
        es_nuevo = proyecto is None
        if es_nuevo:
            # Antes del primer cálculo se miró el tope sin candado (solo
            # para no trabajar en balde); este es el que sostiene el límite.
            tope = _tope_de_proyectos(identity, parcela_id, bloquear=True)
            if tope is not None:
                return tope
            proyecto = ProyectoDimensionamiento(parcela_id=parcela_id, usuario_id=identity)
            db.session.add(proyecto)
        else:
            # Los resultados mensuales del cálculo anterior ya no aplican —
            # se reemplazan junto con el proyecto, no se acumulan.
            ResultadoCalculo.query.filter_by(proyecto_id=proyecto.id).delete()

        proyecto.nombre_proyecto = data.get("nombre_proyecto") or proyecto.nombre_proyecto or f"Proyecto {parcela.nombre or parcela_id}"
        proyecto.metodo_demanda = "fao-56-nasa"
        # Lo que se RIEGA, no el trazo: los mecates en barbecho no piden agua
        # y el proyecto guardaba la superficie del polígono entero (0.64 ha
        # en una parcela con 0.20 sembradas).
        proyecto.area_ha = round(sum(float(z.get("area_ha") or 0) for z in con_datos), 4) or (
            float(parcela.area_m2 / 10_000) if parcela.area_m2 else None)

        from app.calculos.models import ProyectoProducto
        if proyecto.id:
            # Zonas y productos del cálculo anterior: se reemplazan enteros.
            ProyectoZona.query.filter_by(proyecto_id=proyecto.id).delete()
            ProyectoProducto.query.filter_by(proyecto_id=proyecto.id).delete()
            db.session.flush()
            db.session.expire(proyecto, ["productos", "zonas"])

        if una_zona:
            # UN sistema: las columnas del proyecto son las de su única zona,
            # exactamente como siempre.
            campos = campos_de_resultado(principal, {})
            cumplen = campos.pop("_cumplen")
            for clave, valor in campos.items():
                setattr(proyecto, clave, valor)
            _asociar_productos(proyecto, cumplen, reemplazar=False)
            proyecto.precios_referencia = _congelar_precios(cumplen) or None
            proyecto.escenarios_calculados = dict(con_datos[0]["resultados"])
            meses_proyecto = (principal.get("agronomia") or {}).get("desglose_mensual", [])
        else:
            # N sistemas: el proyecto es la SUMA de lo que se suma (agua,
            # potencia, costo) y la MAYOR carga, que es lo que se enseña en
            # la lista de parcelas. No hay un dict del motor para "la
            # parcela": `escenarios_calculados` guarda el agregado marcado
            # con `_agregado` para que nadie lo lea como un sistema.
            agregados = {}
            for clave in por_zona._escenarios():
                resumenes = [por_zona.resumen_de_resultado(z["resultados"][clave])
                             for z in con_datos if clave in z["resultados"]]
                compra = por_zona.compra_consolidada(
                    [{"numero": z["numero"], "area_ha": z.get("area_ha"),
                      "escenarios": {clave: r}} for z, r in zip(con_datos, resumenes)], clave)
                tot = (compra or {}).get("totales") or {}
                agregados[clave] = {
                    "_agregado": True,
                    "zonas": [z["numero"] for z in con_datos],
                    "ingenieria": {
                        "demanda_max_m3_dia": round(sum(r["deficit_m3_dia"] or 0 for r in resumenes), 2),
                        "potencia_fv_kwp": round(sum(r["potencia_fv_kwp"] or 0 for r in resumenes), 3),
                        "potencia_hidraulica_w": round(sum(r["potencia_hidraulica_w"] or 0 for r in resumenes), 2),
                    },
                    "hidraulica": {"cdt_calculada_m": max((r["cdt_m"] or 0 for r in resumenes), default=None)},
                    "propuesta": {
                        "costo_total_mxn": tot.get("costo_total_mxn"),
                        "costo_estimado": {"total_mxn": tot.get("costo_total_mxn"),
                                           "rango_bajo_mxn": tot.get("costo_rango_bajo_mxn"),
                                           "rango_alto_mxn": tot.get("costo_rango_alto_mxn")},
                    },
                    "compra": compra,
                    "supuestos": {"escenario": clave},
                }
            neutro = agregados["neutro"]
            proyecto.deficit_m3_dia = neutro["ingenieria"]["demanda_max_m3_dia"]
            proyecto.potencia_fv_kwp = neutro["ingenieria"]["potencia_fv_kwp"]
            proyecto.potencia_hidraulica_w = neutro["ingenieria"]["potencia_hidraulica_w"]
            proyecto.cdt_m = neutro["hidraulica"]["cdt_calculada_m"]
            proyecto.costo_total_mxn = neutro["propuesta"]["costo_total_mxn"]
            proyecto.costo_estimado = neutro["propuesta"]["costo_estimado"]
            proyecto.costo_tipico = None
            proyecto.escenario = "neutro"
            proyecto.requisitos = None
            proyecto.trazado = None
            proyecto.costos = None
            proyecto.materiales = {"zonas": neutro["compra"]}
            primera = campos_de_resultado(principal, {})
            proyecto.hsp_promedio = primera["hsp_promedio"]
            proyecto.precipitacion_mm_promedio = primera["precipitacion_mm_promedio"]
            proyecto.profundidad_pozo_m = primera["profundidad_pozo_m"]
            proyecto.origen_profundidad = primera["origen_profundidad"]
            proyecto.origen_longitud_conduccion = None
            proyecto.escenarios_calculados = agregados
            precios = []
            for z in con_datos:
                precios.extend(_congelar_precios(
                    ((z["resultados"]["neutro"].get("propuesta") or {}).get("cumplen")) or {}))
            proyecto.precios_referencia = precios or None
            # Los meses del proyecto: el agua y la energía de las zonas
            # sumadas; el sol es el mismo para todas.
            por_mes: dict[int, dict] = {}
            for z in con_datos:
                for m in (z["resultados"]["neutro"].get("agronomia") or {}).get("desglose_mensual", []):
                    acc = por_mes.setdefault(m["mes"], {**m, "demanda_m3_mes": 0.0,
                                                         "energia_requerida_kwh": 0.0,
                                                         "energia_disponible_kwh": 0.0,
                                                         "balance_kwh": 0.0})
                    for k in ("demanda_m3_mes", "energia_requerida_kwh",
                              "energia_disponible_kwh", "balance_kwh"):
                        acc[k] += float(m.get(k) or 0)
            meses_proyecto = [por_mes[k] for k in sorted(por_mes)]

        proyecto.version_capacidades = VERSION_CAPACIDADES_ACTUAL
        # La huella de las entradas con las que se calculó esto. De aquí sale
        # `entradas_cambiaron`, que es lo que deja de enseñar la propuesta
        # cuando alguien mueve un pozo, redibuja la tubería, anexa una zona o
        # repinta los cultivos. Ver la columna en calculos/models.py.
        proyecto.firma_entradas = por_zona.firma_de_instalacion(parcela)
        # Y la hora de las reglas con que se calculó (parámetros y Kc), ver `reglas_en`.
        proyecto.reglas_en = datetime.now(timezone.utc)
        proyecto.estado_proyecto = "calculado"
        db.session.flush()

        # Una fila por zona, SIEMPRE (también con un solo pozo), con los dos
        # escenarios enteros. De aquí lee la pantalla cada pestaña de zona y
        # el documento cada sección, sin recalcular.
        for z in con_datos:
            res_n = z["resultados"]["neutro"]
            campos_z = campos_de_resultado(res_n, {})
            fila_zona = ProyectoZona(
                proyecto_id=proyecto.id,
                numero=z["numero"],
                area_ha=z.get("area_ha"),
                deficit_m3_dia=campos_z.get("deficit_m3_dia"),
                cdt_m=campos_z.get("cdt_m"),
                perdidas_friccion_m=((res_n.get("hidraulica") or {}).get("perdidas") or {}).get("total_m"),
                potencia_hidraulica_w=campos_z.get("potencia_hidraulica_w"),
                potencia_fv_kwp=campos_z.get("potencia_fv_kwp"),
                hsp_promedio=campos_z.get("hsp_promedio"),
                costo_total_mxn=campos_z.get("costo_total_mxn"),
                profundidad_pozo_m=campos_z.get("profundidad_pozo_m"),
                origen_profundidad=campos_z.get("origen_profundidad"),
                origen_longitud_conduccion=campos_z.get("origen_longitud_conduccion"),
                requisitos=campos_z.get("requisitos"),
                costo_estimado=campos_z.get("costo_estimado"),
                trazado=campos_z.get("trazado"),
                materiales=campos_z.get("materiales"),
                escenarios_calculados=dict(z["resultados"]),
            )
            db.session.add(fila_zona)
            db.session.flush()
            if not una_zona:
                _asociar_productos(proyecto, campos_z.get("_cumplen") or {},
                                   zona_id=fila_zona.id, reemplazar=False)

        for r in meses_proyecto:
            db.session.add(ResultadoCalculo(
                proyecto_id=proyecto.id,
                mes=r["mes"],
                # El motor YA entrega mm/día; el agua del mes sí es volumen,
                # con los días que ese mes tiene de verdad.
                eto_mm_dia=r["et0_mm_dia"],
                deficit_hidrico_m3=round(float(r["demanda_m3_mes"]), 2),
                irradiancia_kwh_m2=r["hsp"],
                energia_requerida_kwh=round(float(r.get("energia_requerida_kwh") or 0), 3),
                energia_disponible_kwh=round(float(r.get("energia_disponible_kwh") or 0), 3),
                balance_energetico=round(float(r.get("balance_kwh") or 0), 3),
            ))

        # Guardar deja el proyecto SIN VER: es lo que dispara el aviso
        # «tu parcela ha sido dimensionada». Se pone en cada guardado,
        # también al recalcular, porque un recálculo cambia la propuesta y
        # el dueño tiene que enterarse igual.
        proyecto.visto_en = None
        db.session.commit()
        # Guardado: el precálculo ya no es "algo sin guardar".
        por_zona.borrar_precalculo(parcela.id)

        # El documento arranca solo, sin pedirlo aparte. Guardar y generar
        # eran dos pasos manuales y nadie daba el segundo; ahora el aviso
        # dice «generando…» y cambia a «listo» cuando llega REPORTE_LISTO.
        # Uno por cada escenario pedido en `generar_reportes` — cada uno
        # con su propio `Reporte.escenario`, para poder distinguirlos sin
        # abrir el PDF.
        reportes_por_escenario: dict[str, int] = {}
        try:
            from app.reportes.models import Reporte
            from app.tasks import generar_reporte_proyecto

            for clave in generar_reportes:
                # Los documentos ANTERIORES de ESTE proyecto Y ESTE
                # escenario dejan de valer: se hicieron con otras cifras.
                # A la papelera, no borrados — el archivo sigue en disco y
                # quien tenga el enlace abierto no se queda con un 404 a
                # media descarga. Filtrado por escenario y no por
                # `proyecto_id` a secas: pedir de nuevo el PDF de "estudio"
                # no debe retirar el de "neutro" que sigue vigente.
                #
                # Esto es lo que permite que `/solicitar` no deje pedir un
                # segundo documento del mismo escenario cuando ya hay uno:
                # mientras el proyecto no cambie, el PDF sería idéntico;
                # cuando cambia, el viejo se retira aquí y el siguiente se
                # genera solo.
                (Reporte.query
                 .filter_by(proyecto_id=proyecto.id, escenario=clave,
                           proyecto_zona_id=None)
                 .filter(Reporte.deleted_at.is_(None))
                 .update({"deleted_at": datetime.now(timezone.utc)},
                         synchronize_session=False))

                reporte = Reporte(
                    proyecto_id=proyecto.id, usuario_id=identity,
                    tipo=tipo_documento, escenario=clave, estado="generando",
                    titulo=f"{'Detalle técnico' if tipo_documento == 'tecnico' else 'Propuesta'} "
                           f"({clave}): {proyecto.nombre_proyecto or proyecto.id}")
                db.session.add(reporte)
                db.session.commit()
                reportes_por_escenario[clave] = reporte.id
                generar_reporte_proyecto.delay(proyecto.id, str(identity),
                                               tipo_documento, reporte.id, clave,
                                               solo_escenario=solo_escenario_doc)

            # "separar por zona": además del combinado de arriba, un PDF
            # por cada pozo — mismo mecanismo de papelera/encolado, filtrado
            # por `proyecto_zona_id` (no por escenario a secas, que ya usa
            # el combinado) para que pedir uno no retire al otro.
            if separar_por_zona and parcela.zonas_extra:
                for zf in (ProyectoZona.query
                          .filter_by(proyecto_id=proyecto.id)
                          .order_by(ProyectoZona.numero).all()):
                    (Reporte.query
                     .filter_by(proyecto_id=proyecto.id, escenario="neutro",
                               proyecto_zona_id=zf.id)
                     .filter(Reporte.deleted_at.is_(None))
                     .update({"deleted_at": datetime.now(timezone.utc)},
                             synchronize_session=False))
                    reporte_z = Reporte(
                        proyecto_id=proyecto.id, usuario_id=identity,
                        tipo=tipo_documento, escenario="neutro",
                        proyecto_zona_id=zf.id, estado="generando",
                        titulo=f"{'Detalle técnico' if tipo_documento == 'tecnico' else 'Propuesta'} "
                               f"(zona {zf.numero}): {proyecto.nombre_proyecto or proyecto.id}")
                    db.session.add(reporte_z)
                    db.session.commit()
                    generar_reporte_proyecto.delay(
                        proyecto.id, str(identity), tipo_documento,
                        reporte_z.id, "neutro", zf.numero)
        except Exception:
            # Sin worker o sin Redis el proyecto YA está guardado, que es lo
            # que el usuario pidió. El documento se puede pedir después.
            logger.exception("No se pudo encolar el documento del proyecto %s",
                             proyecto.id)
            db.session.rollback()

        # El de "neutro", si se pidió (que es casi siempre — es el default),
        # sigue siendo EL reporte principal para lo que ya consumía este
        # campo (el aviso, la respuesta) — retrocompatible con cualquier
        # llamador que solo mire `reporte_id`. Los demás van en el mapa.
        reporte_id = reportes_por_escenario.get("neutro") or (
            next(iter(reportes_por_escenario.values()), None))

        # Aviso al dueño, solo a él: la parcela de alguien no se anuncia a
        # la plataforma entera. Y después del commit, nunca antes.
        try:
            from app.common.eventos import publicar
            publicar("PROYECTO_GUARDADO",
                     {"proyecto_id": proyecto.id, "parcela_id": parcela.id,
                      "nombre": proyecto.nombre_proyecto,
                      "reporte_id": reporte_id},
                     usuario_id=identity)
        except Exception:
            logger.exception("No se pudo publicar PROYECTO_GUARDADO")

        mensaje = "Proyecto guardado con éxito" if es_nuevo else "Proyecto recalculado y actualizado"
        return jsonify({"message": mensaje, "proyecto_id": proyecto.id,
                        "reporte_id": reporte_id,
                        "reportes_por_escenario": reportes_por_escenario}), 201 if es_nuevo else 200

    except Exception:
        db.session.rollback()
        return safe_500("calculos.guardar_proyecto")




# ─────────────────────────────────────────────────────────────
# Avisos de «tu parcela ha sido dimensionada»
#
# Mismo reparto que los documentos (`reportes.reporte.leido_en`): la marca
# de visto vive en la BASE, no en el navegador. Un proyecto guardado con
# la app cerrada tiene que seguir avisando al volver a entrar, y leerlo en
# el teléfono tiene que contar en el ordenador. Con la columna, «sin ver»
# es una consulta y no hay nada que sincronizar.
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/proyectos/limite")
@jwt_required()
def limite_proyectos():
    """Cuántas parcelas dimensionadas caben y cuántas van.

    Existe para que la pantalla pueda DECIRLO antes de que alguien lo
    intente. Un botón que se niega en el momento de pulsarlo explica el
    límite tarde; el mismo botón deshabilitado con el motivo al lado lo
    explica a tiempo.
    """
    from app.data import MAX_PROYECTOS_POR_USUARIO
    identity = int(get_jwt_identity())
    # Mismo conteo que `_tope_de_proyectos` (con el que este número tiene
    # que cuadrar SIEMPRE: es el que la pantalla enseña ANTES de intentar
    # dimensionar, y el que el servidor aplica DE VERDAD al intentarlo). Un
    # proyecto cuya parcela está en la papelera no ocupa cupo — ver el
    # comentario grande de `_tope_de_proyectos`.
    usados = ProyectoDimensionamiento.query.join(
        Parcela, Parcela.id == ProyectoDimensionamiento.parcela_id,
    ).filter(
        ProyectoDimensionamiento.usuario_id == identity,
        ProyectoDimensionamiento.deleted_at.is_(None),
        Parcela.deleted_at.is_(None),
    ).count()
    return jsonify({
        "limite": MAX_PROYECTOS_POR_USUARIO,
        "usados": usados,
        "restantes": max(0, MAX_PROYECTOS_POR_USUARIO - usados),
    }), 200


@calculos_bp.get("/proyectos/sin-ver")
@jwt_required()
@check_maintenance
def proyectos_sin_ver():
    """Cuántos y cuáles. El conteo va aparte porque la campana está en
    todas las pantallas y el listado solo en una."""
    identity = int(get_jwt_identity())
    # Solo las columnas que se devuelven, y SIN las relaciones `selectin` del
    # modelo (zonas, productos, parcela): la campana pide esto en TODAS las
    # pantallas y cargaba el proyecto entero —trazado y resultados JSON
    # incluidos— para contar y listar siete campos. Medido: 17 consultas.
    from sqlalchemy.orm import load_only, lazyload
    P = ProyectoDimensionamiento
    ligero = (load_only(P.id, P.parcela_id, P.visto_en, P.nombre_proyecto, P.created_at,
                        P.potencia_fv_kwp, P.costo_total_mxn), lazyload("*"))
    consulta = (ProyectoDimensionamiento.query
                .options(*ligero)
                .filter(ProyectoDimensionamiento.usuario_id == identity,
                        ProyectoDimensionamiento.deleted_at.is_(None),
                        ProyectoDimensionamiento.visto_en.is_(None))
                .order_by(ProyectoDimensionamiento.created_at.desc()))
    # Los no vistos y, detrás, los VISTOS de la última semana: un aviso que
    # ya se leyó sigue en el panel (apagado, sin "Nuevo"), igual que los
    # reportes leídos. Antes desaparecía al cerrar y volver a abrir el
    # panel, y reaparecía "de la nada" al guardar otro (reportado).
    # El conteo `sin_ver` —el de la campana— sigue siendo solo los nuevos.
    recientes = (ProyectoDimensionamiento.query
                 .options(*ligero)
                 .filter(ProyectoDimensionamiento.usuario_id == identity,
                         ProyectoDimensionamiento.deleted_at.is_(None),
                         ProyectoDimensionamiento.visto_en.isnot(None),
                         ProyectoDimensionamiento.visto_en
                         >= datetime.now(timezone.utc) - timedelta(days=7))
                 .order_by(ProyectoDimensionamiento.created_at.desc()))
    proyectos = consulta.limit(20).all()
    if len(proyectos) < 20:
        proyectos += recientes.limit(20 - len(proyectos)).all()

    from app.reportes.models import Reporte
    ultimos = {}
    if proyectos:
        for r in (Reporte.query
                  .filter(Reporte.proyecto_id.in_([p.id for p in proyectos]),
                          Reporte.deleted_at.is_(None))
                  .order_by(Reporte.created_at.desc()).all()):
            # El más reciente de cada proyecto: es el que la pantalla ofrece
            # abrir, y los viejos ya están en la bandeja de documentos.
            ultimos.setdefault(r.proyecto_id, r)

    return jsonify({
        "sin_ver": consulta.count(),
        "proyectos": [{
            "proyecto_id": p.id,
            "parcela_id": p.parcela_id,
            "visto": p.visto_en is not None,
            "nombre": p.nombre_proyecto,
            "creado_en": p.created_at.isoformat(),
            # La potencia, no las piezas: cuántos módulos hacen falta
            # depende de cuál se compre. Ver `requisitos` en el modelo.
            "potencia_fv_kwp": (float(p.potencia_fv_kwp)
                                if p.potencia_fv_kwp is not None else None),
            "costo_total_mxn": (float(p.costo_total_mxn)
                                if p.costo_total_mxn is not None else None),
            # El estado del documento va pegado: sin esto la pantalla
            # tendría que pedir los reportes aparte solo para saber si
            # enseñar «Ver documento» o «Generando…».
            "documento": (ultimos[p.id].to_dict() if p.id in ultimos else None),
        } for p in proyectos],
        # Las propuestas tuyas que el equipo técnico dejó atrás al cambiar un
        # parámetro o el Kc de uno de sus cultivos: la campana avisa que
        # conviene volver a calcular. Ver calculos/cambios_reglas.py.
        "desactualizadas": _desactualizadas_de(identity, ligero),
    }), 200


def _desactualizadas_de(usuario_id: int, ligero) -> list[dict]:
    from sqlalchemy.orm import load_only
    from app.calculos.cambios_reglas import cambio_posterior, ultimos_cambios
    from app.parcelas.models import ParcelaCelda
    c = ultimos_cambios()
    fechas = [f for f in (c["parametros"], *c["cultivos"].values()) if f is not None]
    if not fechas:
        return []
    P = ProyectoDimensionamiento
    # Solo los calculados antes del cambio más reciente (los demás no pueden estar atrás).
    candidatos = (P.query.options(*ligero, load_only(P.reglas_en))
                  .filter(P.usuario_id == usuario_id, P.deleted_at.is_(None), P.reglas_en < max(fechas))
                  .order_by(P.created_at.desc()).limit(20).all())
    if not candidatos:
        return []
    ids = [p.parcela_id for p in candidatos]
    cultivos: dict[int, set] = {}
    for parcela_id, cultivo_id in (db.session.query(ParcelaCelda.parcela_id, ParcelaCelda.cultivo_id)
                                   .filter(ParcelaCelda.parcela_id.in_(ids), ParcelaCelda.cultivo_id.isnot(None))
                                   .distinct()):
        cultivos.setdefault(parcela_id, set()).add(cultivo_id)
    for parcela_id, cultivo_id in db.session.query(Parcela.id, Parcela.cultivo_id).filter(Parcela.id.in_(ids)):
        if parcela_id not in cultivos and cultivo_id:
            cultivos[parcela_id] = {cultivo_id}
    fuera = []
    for p in candidatos:
        en = cambio_posterior(p, cultivos.get(p.parcela_id, ()))
        if en is not None:
            fuera.append({"proyecto_id": p.id, "parcela_id": p.parcela_id, "nombre": p.nombre_proyecto,
                          "cambio_en": en.isoformat()})
    return fuera


@calculos_bp.post("/proyectos/marcar-vistos")
@jwt_required()
@check_maintenance
def marcar_proyectos_vistos():
    """Marca como vistos los que se acaban de enseñar.

    Se marcan los IDs que manda la pantalla y no «todos los del usuario»:
    entre que se pidió la lista y se marcó pudo entrar otro, y borrarlo
    sin que nadie lo hubiera visto es justo lo que un aviso no debe hacer.
    """
    identity = int(get_jwt_identity())
    ids = (request.get_json(silent=True) or {}).get("proyecto_ids") or []
    if not isinstance(ids, list) or not ids:
        return jsonify({"marcados": 0}), 200
    n = (ProyectoDimensionamiento.query
         .filter(ProyectoDimensionamiento.usuario_id == identity,
                 ProyectoDimensionamiento.id.in_([int(i) for i in ids]),
                 ProyectoDimensionamiento.visto_en.is_(None))
         .update({"visto_en": datetime.now(timezone.utc)},
                 synchronize_session=False))
    db.session.commit()
    return jsonify({"marcados": n}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/catalogo/*  — consulta del catálogo
# ─────────────────────────────────────────────────────────────

# ═══════════════════════════════════════════════════════════════════════════
# Parámetros de ingeniería
# ═══════════════════════════════════════════════════════════════════════════
# Los números que más mueven el resultado. Vivían escritos en engine.py y
# ahora se pueden leer, auditar y corregir sin desplegar (ver
# calculos/parametros.py y la migración d5f1a83c62e7).
#
# Lectura abierta a investigador (admin y técnico): saber con qué supuestos
# calcula el sistema no es información sensible, es lo contrario — es lo que
# permite discutir el resultado. La escritura, también investigador: es
# quien mantiene el catálogo agronómico.


@calculos_bp.get("/no-incluye")
@jwt_required()
def no_incluye():
    """Lo que el presupuesto NO cotiza (`calculos.nota_presupuesto`), para
    decirlo junto al costo. Cualquiera con sesión: es parte de leer bien su
    propio presupuesto, también el invitado."""
    from app.calculos.modelos_parametro import notas_presupuesto
    return {"notas": notas_presupuesto()}


@calculos_bp.get("/parametros")
@jwt_required()
@investigador_required
def listar_parametros():
    """Los parámetros de ingeniería, agrupados por clave.

    Se devuelven los dos escenarios juntos y no una lista plana: lo que se
    quiere ver de un parámetro es en qué se diferencian, no dos filas que
    hay que emparejar a ojo.
    """
    try:
        filas = ParametroIngenieria.query.order_by(
            ParametroIngenieria.clave, ParametroIngenieria.escenario,
        ).all()

        # `?plano=1` devuelve una fila por parámetro y escenario, que es lo
        # que necesita una pantalla de edición: cada fila tiene su id y se
        # edita sola. El agrupado de abajo es para LEER —de un parámetro lo
        # que se quiere ver es en qué se diferencian los dos escenarios— y
        # no sirve para editar porque no tiene un id por fila.
        # La ficha de cada clave (nombre, tema, qué mueve, rango esperado):
        # lo que necesita quien LEE el parámetro sin conocer el motor. Ver
        # `ParametroFicha`. Sin ficha, `None`: la pantalla cae a la clave.
        from app.calculos.modelos_parametro import ParametroFicha
        fichas = {f.clave: f.to_dict() for f in ParametroFicha.query.all()}

        if request.args.get("plano") == "1":
            return jsonify({"parametros": [{**f.to_dict(), "ficha": fichas.get(f.clave)}
                                           for f in filas]}), 200

        agrupados: dict[str, dict] = {}
        for f in filas:
            entrada = agrupados.setdefault(f.clave, {
                "clave": f.clave, "unidad": f.unidad,
                "descripcion": f.descripcion, "fuente": f.fuente,
                "ficha": fichas.get(f.clave),
                "escenarios": {},
            })
            entrada["escenarios"][f.escenario] = {
                "id": f.id,
                "valor": float(f.valor),
                "actualizado_en": (f.actualizado_en.isoformat()
                                   if f.actualizado_en else None),
            }
        # Lo que el motor DERIVA de varios parámetros a la vez, calculado con
        # las mismas funciones que usa al dimensionar — la guía no repite
        # las fórmulas.
        from app.calculos.parametros import cargar, eficiencia_panel
        derivados = {"eficiencia_panel": {}, "eficiencia_bombeo": {}}
        for esc in ESCENARIOS:
            p = cargar(esc)
            derivados["eficiencia_panel"][esc] = round(eficiencia_panel(p), 6)
            derivados["eficiencia_bombeo"][esc] = round(p["eta_bomba"] * p["eta_transporte"], 6)
        return jsonify({"parametros": list(agrupados.values()), "derivados": derivados}), 200
    except Exception:
        return safe_500("listar_parametros")


@calculos_bp.post("/parametros")
@jwt_required()
@investigador_required
def crear_parametro():
    """Alta de un parámetro nuevo — para un escenario que todavía no tiene
    esa clave sembrada (una migración vieja, o un parámetro adicional que
    se quiera exponer al cálculo sin esperar a la siguiente).

    `clave` y `escenario` SÍ se fijan aquí, a diferencia de PATCH —editar—,
    donde son la identidad de la fila y no se tocan (ver el porqué en ese
    endpoint): crear es precisamente el momento en que esa identidad nace.

    `escenario` queda limitado a los dos que el motor conoce (`ESCENARIOS`):
    `calculos/parametros.py::cargar` solo consulta esos dos, así que crear
    uno con cualquier otro nombre sería una fila muerta con apariencia de
    dato real — nadie la leería nunca, y tampoco daría error al guardarla.
    """
    datos = request.get_json(silent=True) or {}
    clave = (datos.get("clave") or "").strip()
    escenario = (datos.get("escenario") or "").strip()
    if not clave:
        return jsonify({"error": "Falta la clave"}), 400
    if escenario not in ESCENARIOS:
        return jsonify({"error": f"El escenario tiene que ser uno de: {', '.join(ESCENARIOS)}"}), 400
    try:
        valor = float(datos.get("valor"))
    except (TypeError, ValueError):
        return jsonify({"error": "El valor tiene que ser un número"}), 400

    if ParametroIngenieria.query.filter_by(clave=clave, escenario=escenario).first():
        return jsonify({
            "error": f"Ya existe '{clave}' para el escenario '{escenario}'. Edítalo en vez de crear otro.",
        }), 409

    unidad = (datos.get("unidad") or "").strip()[:20] or None
    # Misma validación que ya aplica PATCH: una fracción fuera de 0–1
    # produce una propuesta sin sentido, y en silencio.
    if unidad == "fracción" and not (0.0 <= valor <= 1.0):
        return jsonify({"error": "Una fracción va entre 0 y 1"}), 400
    if unidad == "m" and not (0.0 <= valor <= 500.0):
        return jsonify({"error": "Una carga en metros va entre 0 y 500"}), 400

    parametro = ParametroIngenieria(
        clave=clave, escenario=escenario, valor=valor, unidad=unidad,
        fuente=(datos.get("fuente") or "").strip()[:200] or None,
        descripcion=(datos.get("descripcion") or "").strip() or None,
    )
    db.session.add(parametro)
    db.session.flush()
    log_accion(
        accion="PARAMETRO_CREAR", tabla_afectada="calculos.parametro",
        registro_id=parametro.id, usuario_id=int(get_jwt_identity()),
        datos_despues=parametro.to_dict(),
    )
    db.session.commit()
    return jsonify({"parametro": parametro.to_dict()}), 201


@calculos_bp.patch("/parametros/<int:parametro_id>")
@jwt_required()
@investigador_required
def editar_parametro(parametro_id: int):
    """Cambia un parámetro. Solo el valor y su fuente.

    La clave y el escenario NO se editan: son la identidad de la fila, y
    renombrar una clave desde aquí dejaría al motor buscando algo que ya no
    existe y cayendo al respaldo en silencio.
    """
    parametro = db.session.get(ParametroIngenieria, parametro_id)
    if parametro is None:
        return jsonify({"error": "Parámetro no encontrado"}), 404

    datos = request.get_json(silent=True) or {}
    if "valor" in datos:
        try:
            valor = float(datos["valor"])
        except (TypeError, ValueError):
            return jsonify({"error": "El valor tiene que ser un número"}), 400
        # Las fracciones son fracciones: una eficiencia de 1.5 o una pérdida
        # negativa producen una propuesta sin sentido, y en silencio.
        if parametro.unidad == "fracción" and not (0.0 <= valor <= 1.0):
            return jsonify({
                "error": f"'{parametro.clave}' es una fracción: tiene que ir entre 0 y 1",
            }), 400
        if parametro.unidad == "m" and not (0.0 <= valor <= 500.0):
            return jsonify({"error": "Una carga en metros va entre 0 y 500"}), 400
        antes = parametro.to_dict()
        parametro.valor = valor
    else:
        antes = parametro.to_dict()

    if "fuente" in datos:
        parametro.fuente = (datos["fuente"] or "").strip()[:200] or None

    if "descripcion" in datos:
        parametro.descripcion = (datos["descripcion"] or "").strip() or None

    log_accion(
        accion="PARAMETRO_EDITAR", tabla_afectada="calculos.parametro",
        registro_id=parametro.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=parametro.to_dict(),
    )
    db.session.commit()
    if antes.get("valor") != parametro.to_dict().get("valor"):
        _avisar_reglas_cambiaron()
    return jsonify({"parametro": parametro.to_dict()}), 200


def _avisar_reglas_cambiaron() -> None:
    """Cambió un número que mueve el cálculo: las propuestas calculadas antes
    pueden estar desactualizadas. A todas las sesiones conectadas (la campana y
    la lista de parcelas se recargan); la marca en sí se deriva al leer, ver
    `calculos/cambios_reglas.py`."""
    from app.calculos import cambios_reglas
    from app.common.eventos import publicar
    cambios_reglas.olvidar()
    publicar("REGLAS_CAMBIARON", {})


def _resumen_simulacion(calculo: dict, escenario: str) -> dict | None:
    """Lo que un técnico quiere comparar de una parcela entera: agua del mes
    crítico, paneles y costo (sumados por zona) y la carga de la bomba más
    exigente."""
    zonas = [r for r in ((z.get("resultados") or {}).get(escenario) for z in calculo["zonas"]) if r]
    if not zonas:
        return None

    def suma(sacar):
        vals = [v for v in (sacar(r) for r in zonas) if v is not None]
        return round(sum(vals), 3) if vals else None

    return {
        "zonas": len(zonas),
        "agua_m3_dia": suma(lambda r: (r.get("ingenieria") or {}).get("demanda_max_m3_dia")),
        "potencia_fv_kwp": suma(lambda r: (r.get("propuesta") or {}).get("potencia_fv_kwp")),
        "cdt_m": max((r["hidraulica"]["cdt_calculada_m"] for r in zonas if r.get("hidraulica")), default=None),
        "costo_total_mxn": suma(lambda r: (r.get("propuesta") or {}).get("costo_total_mxn")),
    }


# ── Con qué parcela probar: la de cualquiera, para el equipo técnico ─────
#
# El laboratorio de parámetros y la curva de Kc solo dejaban probar con las
# parcelas PROPIAS, y un técnico casi nunca tiene las suyas: las parcelas de
# verdad son de los agricultores. Esto deja buscarlas todas.
#
# Lo que se protege (son parcelas ajenas: ubicación y dueño):
#   · Solo nivel investigador o más (`investigador_required`), como el resto
#     del laboratorio. Un agricultor recibe 403.
#   · Lo mínimo para elegir: nombre de la parcela, nombre visible del dueño,
#     municipio, estado, cultivos y sus cifras. NI correo, NI teléfono, NI
#     geometría: para elegir con cuál probar no hacen falta.
#   · Sin las de invitados (sesiones sin cuenta, caducan solas) ni las de la
#     papelera.
#   · La búsqueda se acota (80 caracteres) y sus comodines de LIKE se
#     escapan: `%` o `_` no sirven para barrer la tabla.
#   · Tope de frecuencia por IP: buscar se teclea, pero no se martillea.
_Q_MAX = 80
_POR_PAGINA_MAX = 50


def _escapar_like(texto: str) -> str:
    return texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@calculos_bp.get("/parametros/parcelas")
@limiter.limit("60 per minute")
@jwt_required()
@investigador_required
def parcelas_para_probar():
    """Parcelas de CUALQUIER persona con algo sembrado, para probar con ellas.

    Query: `q` (nombre de la parcela, del dueño o del municipio, sin
    importar acentos), `cultivo_id` (solo las que lo siembran), `pagina`,
    `por_pagina` (≤ 50). Las tuyas primero; luego, las más recientes.
    """
    from app.gis.models import Estado, Municipio
    from app.parcelas.models import Cultivo, ParcelaCelda

    q = (request.args.get("q") or "").strip()
    if len(q) > _Q_MAX:
        return jsonify({"error": f"La búsqueda va hasta {_Q_MAX} caracteres"}), 400
    try:
        pagina = max(1, int(request.args.get("pagina", 1)))
        por_pagina = min(_POR_PAGINA_MAX, max(1, int(request.args.get("por_pagina", 20))))
        cultivo_id = int(request.args["cultivo_id"]) if request.args.get("cultivo_id") else None
    except (TypeError, ValueError):
        return jsonify({"error": "pagina, por_pagina y cultivo_id son números"}), 400
    yo = int(get_jwt_identity())

    sembrada = db.or_(
        Parcela.cultivo_id.isnot(None),
        Parcela.id.in_(db.session.query(ParcelaCelda.parcela_id).filter(ParcelaCelda.cultivo_id.isnot(None))),
    )
    base = (db.session.query(Parcela, Usuario, Municipio.nomgeo, Estado.nombre)
            .join(Usuario, Usuario.id == Parcela.usuario_id)
            .outerjoin(Municipio, Municipio.id == Parcela.municipio_id)
            .outerjoin(Estado, Estado.id == Municipio.estado_id)
            .filter(Parcela.deleted_at.is_(None), Usuario.es_invitado.is_(False), sembrada))
    if cultivo_id is not None:
        base = base.filter(db.or_(
            Parcela.cultivo_id == cultivo_id,
            Parcela.id.in_(db.session.query(ParcelaCelda.parcela_id).filter(ParcelaCelda.cultivo_id == cultivo_id)),
        ))
    if q:
        desde, hacia = "áéíóúÁÉÍÓÚñÑüÜ", "aeiouAEIOUnNuU"
        plano = lambda col: db.func.lower(db.func.translate(col, desde, hacia))  # noqa: E731
        patron = db.func.lower(db.func.translate(f"%{_escapar_like(q)}%", desde, hacia))
        base = base.filter(db.or_(
            plano(Parcela.nombre).ilike(patron, escape="\\"),
            plano(db.func.concat_ws(" ", Usuario.nombre, Usuario.apellido_paterno, Usuario.apellido_materno)).ilike(patron, escape="\\"),
            plano(Municipio.nomgeo).ilike(patron, escape="\\"),
        ))
    total = base.count()
    filas = (base.order_by((Parcela.usuario_id == yo).desc(), Parcela.updated_at.desc())
             .offset((pagina - 1) * por_pagina).limit(por_pagina).all())

    ids = [p.id for p, *_ in filas]
    ultimo = {}
    for pr in (ProyectoDimensionamiento.query.filter(ProyectoDimensionamiento.parcela_id.in_(ids))
               .order_by(ProyectoDimensionamiento.updated_at.desc()) if ids else []):
        ultimo.setdefault(pr.parcela_id, pr)
    from app.calculos.reparto import reparto_por_cultivo
    nombres_cultivo = dict(db.session.query(Cultivo.id, Cultivo.nombre).all())

    def fila(p, u, municipio, estado):
        pr = ultimo.get(p.id)
        cultivos = [c.nombre for c in reparto_por_cultivo(p)] or ([nombres_cultivo[p.cultivo_id]] if p.cultivo_id in nombres_cultivo else [])
        return {
            "id": p.id, "nombre": p.nombre, "es_mia": p.usuario_id == yo,
            # El nombre visible y nada más: ni correo ni teléfono.
            "propietario": " ".join(x for x in (u.nombre, u.apellido_paterno) if x) or "Sin nombre",
            "municipio": municipio, "estado": estado, "cultivos": cultivos,
            "kwp": float(pr.potencia_fv_kwp) if pr and pr.potencia_fv_kwp is not None else None,
            "deficit_m3_dia": float(pr.deficit_m3_dia) if pr and pr.deficit_m3_dia is not None else None,
            "actualizada_en": p.updated_at.isoformat() if p.updated_at else None,
        }

    return jsonify({"parcelas": [fila(*f) for f in filas],
                    "meta": {"total": total, "pagina": pagina, "por_pagina": por_pagina}}), 200


@calculos_bp.post("/parametros/simular")
# Cada llamada calcula la parcela DOS veces (hoy y con el valor nuevo) y la
# curva del laboratorio pide una docena de puntos a la vez: el tope es amplio
# para el uso normal y corta un bucle o un abuso antes de tumbar el API.
@limiter.limit("240 per minute")
@jwt_required()
@investigador_required
def simular_parametro():
    """"Así cambiaría tu parcela": la misma parcela calculada con el valor de
    siempre y con el que se está escribiendo, SIN guardar nada.

    Es la vista previa del panel de edición: antes de cambiar un parámetro
    que mueve la propuesta de todos, quien lo edita ve qué le hace a una
    parcela real (agua, paneles, carga de la bomba, costo). El valor nuevo
    entra como `ajustes` de `dimensionar_proyecto`; la base no se toca.

    Cuerpo: `{clave, escenario, valor, parcela_id?}`. Sin `parcela_id`, la
    parcela propia más reciente que tenga algo sembrado.
    """
    from app.calculos.por_zona import calcular_zonas
    from app.calculos.reparto import reparto_por_cultivo

    datos = request.get_json(silent=True) or {}
    clave = (datos.get("clave") or "").strip()
    escenario = datos.get("escenario")
    if escenario not in ESCENARIOS:
        return jsonify({"error": f"El escenario tiene que ser uno de: {', '.join(ESCENARIOS)}"}), 400
    fila = ParametroIngenieria.query.filter_by(clave=clave, escenario=escenario).first()
    if fila is None:
        return jsonify({"error": "Ese parámetro no existe"}), 404
    try:
        valor = float(datos.get("valor"))
    except (TypeError, ValueError):
        return jsonify({"error": "El valor tiene que ser un número"}), 400
    # Las mismas cotas que al guardar (ver `editar_parametro`).
    if fila.unidad == "fracción" and not (0.0 <= valor <= 1.0):
        return jsonify({"error": f"'{clave}' es una fracción: tiene que ir entre 0 y 1"}), 400
    if fila.unidad == "m" and not (0.0 <= valor <= 500.0):
        return jsonify({"error": "Una carga en metros va entre 0 y 500"}), 400

    if datos.get("parcela_id") is not None:
        # Cualquier parcela, no solo la propia: el laboratorio es para el equipo
        # técnico (ya lo exige `investigador_required`) y las parcelas de verdad
        # son de los agricultores. Nada se guarda, pero mirar la parcela de otra
        # persona deja rastro en la auditoría (quién, cuál, de quién).
        try:
            parcela = db.session.get(Parcela, int(datos["parcela_id"]))
        except (TypeError, ValueError):
            return jsonify({"error": "parcela_id no es válido"}), 400
        if parcela is None or parcela.deleted_at is not None:
            return jsonify({"error": "Parcela no encontrada"}), 404
        if parcela.usuario_id != int(get_jwt_identity()):
            log_accion(accion="PARAMETRO_SIMULAR_AJENA", tabla_afectada="parcelas.parcela",
                       registro_id=parcela.id, usuario_id=int(get_jwt_identity()),
                       datos_despues={"clave": clave, "escenario": escenario, "dueno_id": parcela.usuario_id})
            db.session.commit()
    else:
        parcela = next((p for p in Parcela.query.filter(
            Parcela.usuario_id == int(get_jwt_identity()), Parcela.deleted_at.is_(None))
            .order_by(Parcela.updated_at.desc()).limit(20) if reparto_por_cultivo(p)), None)
        if parcela is None:
            return jsonify({"error": "Para ver el efecto en una parcela, traza y siembra una primero.",
                            "codigo": "sin_parcela"}), 404

    try:
        antes = _resumen_simulacion(calcular_zonas(
            parcela, escenarios=[escenario], con_alternativa=False), escenario)
        nuevo = _resumen_simulacion(calcular_zonas(
            parcela, ajustes={clave: valor}, escenarios=[escenario], con_alternativa=False), escenario)
    except ValueError as exc:
        return jsonify({"error": str(exc), "codigo": "no_calculable"}), 422
    if antes is None or nuevo is None:
        return jsonify({"error": "Esa parcela no tiene zonas que se puedan calcular todavía.",
                        "codigo": "no_calculable"}), 422
    return jsonify({"parcela": {"id": parcela.id, "nombre": parcela.nombre},
                    "escenario": escenario, "clave": clave,
                    "valor_actual": float(fila.valor), "valor_nuevo": valor,
                    "antes": antes, "nuevo": nuevo}), 200


def _eliminar_parametro(parametro_id: int, *, actor_id: int) -> None:
    """Borrado directo, sin papelera: esta tabla no tiene `deleted_at` — no
    hace falta uno. Si la clave borrada es de las que el motor SÍ lee,
    `calculos/parametros.py::cargar` cae sola al valor de respaldo (el
    mismo que siembra la migración) en cuanto la fila desaparece; si es una
    clave que nadie consume, el borrado no cambia nada del cálculo. Es la
    misma razón por la que esta tabla nunca necesitó restaurar/permanente
    como el resto del catálogo: el respaldo YA es la red de seguridad.

    Aparte del endpoint por-id para que el borrado MASIVO (ver
    `eliminar_parametros_varios`) reutilice esta misma función."""
    parametro = db.session.get(ParametroIngenieria, parametro_id)
    if parametro is None:
        raise ErrorFila("Parámetro no encontrado", 404)

    log_accion(
        accion="PARAMETRO_ELIMINAR", tabla_afectada="calculos.parametro",
        registro_id=parametro.id, usuario_id=actor_id, datos_antes=parametro.to_dict(),
    )
    db.session.delete(parametro)


@calculos_bp.delete("/parametros/<int:parametro_id>")
@jwt_required()
@investigador_required
def eliminar_parametro(parametro_id: int):
    try:
        _eliminar_parametro(parametro_id, actor_id=int(get_jwt_identity()))
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Parámetro eliminado"}), 200


@calculos_bp.post("/parametros/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_parametros_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _eliminar_parametro(i, actor_id=actor_id))
    return jsonify(resultado), 200


@calculos_bp.get("/contraste-et0")
@jwt_required()
@investigador_required
def contraste_et0():
    """Contrasta la ET0 de Penman-Monteith con la cubeta clase A.

    `?municipio_id=` para uno solo, con el desglose mes a mes; sin él, el
    resumen de los 46 municipios que tienen las dos series.

    No cambia ningún cálculo: es la segunda opinión sobre la climatología,
    que hasta ahora no tenía ninguna. Ver calculos/contraste.py.
    """
    try:
        return jsonify(contrastar(
            municipio_id=request.args.get("municipio_id", type=int),
            escenario=request.args.get("escenario"),
        )), 200
    except Exception:
        return safe_500("contraste_et0")


@calculos_bp.get("/catalogo/bombas")
@jwt_required()
def listar_bombas():
    """
    Lista bombas activas del catálogo.
    ---
    tags:
      - calculos / catalogo
    summary: Listar bombas solares
    description: Devuelve el listado de bombas solares activas ordenadas por precio.
    responses:
      '200':
        description: Lista de bombas
        content:
          application/json:
            schema:
              type: object
              properties:
                bombas:
                  type: array
                  items:
                    type: object
    """
    bombas = Bomba.query.filter_by(activo=True).filter(Bomba.deleted_at.is_(None), Bomba.descontinuado.is_(False)).order_by(Bomba.precio_mxn)
    bombas, meta = paginar(bombas, lambda x: x.to_dict())
    return jsonify({"bombas": bombas, "meta": meta}), 200


@calculos_bp.get("/catalogo/paneles")
@jwt_required()
def listar_paneles():
    """
    Lista paneles solares activos.
    ---
    tags:
      - calculos / catalogo
    summary: Listar paneles solares
    description: Devuelve la lista de paneles activos ordenados por potencia.
    responses:
      '200':
        description: Lista de paneles
        content:
          application/json:
            schema:
              type: object
              properties:
                paneles:
                  type: array
                  items:
                    type: object
    """
    paneles = PanelSolar.query.filter_by(activo=True).filter(PanelSolar.deleted_at.is_(None), PanelSolar.descontinuado.is_(False)).order_by(PanelSolar.potencia_w)
    paneles, meta = paginar(paneles, lambda x: x.to_dict())
    return jsonify({"paneles": paneles, "meta": meta}), 200


@calculos_bp.get("/catalogo/controladores")
@jwt_required()
def listar_controladores():
    """
    Lista controladores activos.
    ---
    tags:
      - calculos / catalogo
    summary: Listar controladores solares
    description: Devuelve la lista de controladores de bomba activos ordenados por precio.
    responses:
      '200':
        description: Lista de controladores
        content:
          application/json:
            schema:
              type: object
              properties:
                controladores:
                  type: array
                  items:
                    type: object
    """
    ctrl = Controlador.query.filter_by(activo=True).filter(Controlador.deleted_at.is_(None), Controlador.descontinuado.is_(False)).order_by(Controlador.precio_mxn)
    controladores, meta = paginar(ctrl, lambda x: x.to_dict())
    return jsonify({"controladores": controladores, "meta": meta}), 200





# ─────────────────────────────────────────────────────────────
# GET /api/calculos/proyectos  — proyectos del usuario
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/proyectos")
@jwt_required()
def listar_proyectos():
    """
    Listar proyectos del usuario.
    ---
    tags:
      - calculos / proyectos
    summary: Listar mis proyectos guardados
    description: Obtiene todos los proyectos de dimensionamiento vinculados al usuario. Los administradores ven todos.
    responses:
      '200':
        description: Lista de proyectos
        content:
          application/json:
            schema:
              type: object
              properties:
                proyectos:
                  type: array
                  items:
                    type: object
    """
    identity = int(get_jwt_identity())
    claims = get_jwt()

    # ?eliminados=1 invierte el filtro — vista de "Proyectos eliminados"
    # (mismo criterio que catalogo/routes.py, /api/gis/parcelas,
    # /api/auth/admin/usuarios).
    filtro_deleted = ProyectoDimensionamiento.deleted_at.isnot(None) \
        if request.args.get("eliminados") == "1" \
        else ProyectoDimensionamiento.deleted_at.is_(None)

    consulta = ProyectoDimensionamiento.query.filter(filtro_deleted)
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        consulta = consulta.filter_by(usuario_id=identity)

    proyectos, meta = paginar(
        consulta.order_by(ProyectoDimensionamiento.created_at.desc()),
        serializar=lambda p: p.to_dict(),
    )
    return jsonify({"proyectos": proyectos, "meta": meta}), 200


def _dar_de_baja_proyecto(proyecto_id: int, *, actor_id: int, actor_nivel: int,
                          con_parcela: bool = False) -> int:
    """Soft delete de un proyecto — mismo patrón que Parcela/Usuario/
    Catálogo. Aparte del endpoint por-id para que el borrado MASIVO (ver
    `eliminar_proyectos_varios`) reutilice esta misma regla fila por fila.

    ── `con_parcela`: el espejo de `_dar_de_baja_parcela(con_proyecto=…)` ──

    Las dos direcciones existen porque el usuario llega por las dos
    puertas: a veces quiere quitar el terreno de Mis Parcelas y a veces
    quiere quitar el cálculo de Proyectos, y en los dos casos lo normal es
    que se vaya el par. Reportado: "opciones variadas de si elimino un
    proyecto también eliminar su parcela […] que se hagan recíprocas así
    mismo tanto en proyectos como parcelas".

    Devuelve cuántas parcelas se llevó (0 o 1) para que el aviso lo diga.
    Por omisión `False`: borrar el cálculo y conservar el terreno para
    volver a dimensionarlo es un caso legítimo, y es el que había.
    """
    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto or proyecto.deleted_at is not None:
        raise ErrorFila("Proyecto no encontrado", 404)
    if proyecto.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos", 403)

    proyecto.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="PROYECTO_BAJA", tabla_afectada="calculos.proyecto_dimensionamiento",
        registro_id=proyecto.id, usuario_id=actor_id,
    )
    if not con_parcela:
        return 0
    # Misma transacción que el proyecto: en dos peticiones, un fallo de red
    # entre ellas deja medio borrado y es justo el estado que esto evita.
    from app.parcelas.models import Parcela
    parcela = db.session.get(Parcela, proyecto.parcela_id)
    if parcela is None or parcela.deleted_at is not None:
        return 0
    # El permiso se vuelve a comprobar sobre la PARCELA: ser dueño del
    # proyecto no implica serlo del terreno (un admin puede haber calculado
    # sobre la parcela de otro). Sin esto, "borrar también la parcela" sería
    # una vía para tocar filas ajenas.
    if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos para eliminar la parcela de este proyecto", 403)
    parcela.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="PARCELA_BAJA", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id,
    )
    return 1


@calculos_bp.delete("/proyectos/<int:proyecto_id>")
@jwt_required()
def eliminar_proyecto(proyecto_id: int):
    con_parcela = request.args.get("con_parcela") == "1"
    parcelas = 0
    try:
        parcelas = _dar_de_baja_proyecto(
            proyecto_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_parcela=con_parcela,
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
    return jsonify({"message": "Proyecto eliminado", "parcelas": parcelas}), 200


@calculos_bp.post("/proyectos/eliminar-varios")
@jwt_required()
def eliminar_proyectos_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    # `{"ids": [...], "con_parcela": true}` — la misma opción que el
    # endpoint por-id, para que uno y veinte hagan lo mismo. Ver
    # `_dar_de_baja_proyecto`.
    datos = request.get_json(silent=True) or {}
    con_parcela = bool(datos.get("con_parcela"))
    # Contado fila por fila y no con un `IN` previo: una fila que falla
    # deshace su SAVEPOINT, y un conteo de antes prometería parcelas que
    # siguen vivas.
    llevadas = []

    def baja(i):
        llevadas.append(_dar_de_baja_proyecto(
            i, actor_id=actor_id, actor_nivel=actor_nivel, con_parcela=con_parcela))

    resultado = ejecutar_masivo(ids, baja)
    return jsonify({**resultado, "parcelas": sum(llevadas)}), 200


def _restaurar_proyecto(proyecto_id: int, *, actor_id: int, actor_nivel: int,
                        con_parcela: bool = False) -> int:
    """Aparte del endpoint por-id para que el restaurado MASIVO (ver
    `restaurar_proyectos_varios`) reutilice esta misma regla fila por fila."""
    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto:
        raise ErrorFila("Proyecto no encontrado", 404)
    if proyecto.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos", 403)
    if proyecto.deleted_at is None:
        raise ErrorFila("Este proyecto no está eliminado", 400)

    # Restaurar vuelve a contar para el cupo del DUEÑO (sin excepción de admin):
    # candado, y si lo que vuelve rebasa el tope, 409 igual que al calcular.
    from app.common.cupo import antes_de_restaurar, despues_de_restaurar
    antes = antes_de_restaurar(proyecto.usuario_id)
    proyecto.deleted_at = None
    log_accion(
        accion="PROYECTO_RESTAURAR", tabla_afectada="calculos.proyecto_dimensionamiento",
        registro_id=proyecto.id, usuario_id=actor_id,
    )
    if not con_parcela:
        despues_de_restaurar(proyecto.usuario_id, antes)
        return 0
    # Espejo de `_dar_de_baja_proyecto(con_parcela=…)`: si el par se fue
    # junto, vuelve junto. Y hay un motivo más fuerte aquí: un proyecto
    # vivo cuya parcela sigue en la papelera es un huérfano — sale en la
    # lista de Proyectos sin terreno que mirar, que es el estado que se
    # encontró en la base del piloto (3 proyectos así).
    from app.parcelas.models import Parcela
    parcela = db.session.get(Parcela, proyecto.parcela_id)
    if parcela is None or parcela.deleted_at is None:
        despues_de_restaurar(proyecto.usuario_id, antes)
        return 0
    if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos para restaurar la parcela de este proyecto", 403)
    parcela.deleted_at = None
    log_accion(
        accion="PARCELA_RESTAURAR", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id,
    )
    despues_de_restaurar(proyecto.usuario_id, antes)
    return 1


@calculos_bp.post("/proyectos/<int:proyecto_id>/restaurar")
@jwt_required()
def restaurar_proyecto(proyecto_id: int):
    # `?con_parcela=1`. Y aquí hay un motivo extra: un proyecto vivo cuya
    # parcela sigue en la papelera es un huérfano, sale en la lista sin
    # terreno que mirar. Ver `_restaurar_proyecto`.
    con_parcela = request.args.get("con_parcela") == "1"
    parcelas = 0
    try:
        parcelas = _restaurar_proyecto(
            proyecto_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_parcela=con_parcela,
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
    return jsonify({"proyecto": db.session.get(ProyectoDimensionamiento, proyecto_id).to_dict(),
                    "parcelas": parcelas}), 200


@calculos_bp.post("/proyectos/restaurar-varios")
@jwt_required()
def restaurar_proyectos_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    datos = request.get_json(silent=True) or {}
    con_parcela = bool(datos.get("con_parcela"))
    vueltas = []

    def restaurar(i):
        vueltas.append(_restaurar_proyecto(
            i, actor_id=actor_id, actor_nivel=actor_nivel, con_parcela=con_parcela))

    resultado = ejecutar_masivo(ids, restaurar)
    return jsonify({**resultado, "parcelas": sum(vueltas)}), 200


def purgar_fila_proyecto(proyecto, *, actor_id: int) -> None:
    """Borra de verdad la fila de un proyecto y sus resultados.

    SIN comprobaciones: las hace quien llama. Existe porque hay dos
    caminos que necesitan exactamente esto —purgar un proyecto, y purgar
    una parcela arrastrando el suyo (`gis/routes.py::_purgar_parcela`)— y
    el primer intento de duplicarlo se estrelló contra la trampa de abajo.

    ── La trampa ───────────────────────────────────────────────────────

    `resultado_calculo.proyecto_id` es NOT NULL y hay relación ORM
    (`ProyectoDimensionamiento.resultados`). El borrado en bloque de los
    resultados NO avisa al ORM, que sigue creyendo que la colección tiene
    hijos: en el siguiente `flush` intenta desligarlos con
    `UPDATE … SET proyecto_id = NULL` y Postgres lo rechaza
    (`NotNullViolation`). Por eso el `expire` — sin él, el borrado
    funcionaba solo porque nadie hacía `flush` entre medias, y arrastrar la
    parcela obliga a hacerlo.
    """
    log_accion(
        accion="PROYECTO_BAJA_PERMANENTE", tabla_afectada="calculos.proyecto_dimensionamiento",
        registro_id=proyecto.id, usuario_id=actor_id, datos_antes=proyecto.to_dict(),
    )
    ResultadoCalculo.query.filter_by(proyecto_id=proyecto.id).delete()
    db.session.expire(proyecto, ["resultados"])
    db.session.delete(proyecto)


def _purgar_proyecto(proyecto_id: int, *, actor_id: int, actor_nivel: int,
                     con_parcela: bool = False) -> int:
    """Hard delete real — exige que ya esté soft-eliminado.

    Los DOCUMENTOS generados de este proyecto NO lo bloquean: se quedan
    huérfanos y siguen descargándose. Antes sí lo bloqueaban —`reporte`
    referenciaba con ON DELETE NO ACTION y se devolvía un 409— y eso estaba
    al revés: el documento es lo que el agricultor se llevó y el proyecto es
    el borrador que lo produjo. Obligar a destruir el papel para poder tirar
    el borrador no protegía nada. Ver la migración `c9d4a1e70b53`.

    `resultado_calculo` sí es CASCADE real, pero SÍ tiene relación ORM
    (`ProyectoDimensionamiento.resultados`) con columna NOT NULL — mismo
    caso que usuario_rol/sesion en auth/routes.py: se borra en bloque
    antes, fuera de la relación, para no toparse con el intento del ORM
    de poner proyecto_id=NULL antes de dejar cascadear a la BD.

    Aparte del endpoint por-id por el mismo motivo que
    `_dar_de_baja_proyecto`: el borrado MASIVO reutiliza esta función.

    `con_parcela` purga también el terreno, en la misma transacción y en
    este orden (proyecto y luego parcela) — el único que la clave ajena
    acepta. Es el espejo de `_purgar_parcela(con_proyecto=…)`: da igual por
    qué puerta se entre, el par se puede tirar de una vez.

    Devuelve cuántas parcelas se purgaron (0 o 1)."""
    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto:
        raise ErrorFila("Proyecto no encontrado", 404)
    if proyecto.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
        raise ErrorFila("Sin permisos", 403)
    if proyecto.deleted_at is None:
        raise ErrorFila("Primero hay que eliminar el proyecto (soft delete) antes de purgarlo", 400)

    # ── Todo lo que puede decir NO, ANTES de borrar nada ───────────────
    #
    # Las comprobaciones de la parcela iban después de borrar el proyecto,
    # así que un 400 ("la parcela sigue activa") dejaba la transacción con
    # el proyecto ya marcado para borrar. `ejecutar_masivo` deshace su
    # SAVEPOINT y el endpoint por-id no confirma, así que no se perdía
    # nada — pero depender de eso es frágil. Validar primero es lo que
    # hace que un rechazo sea de verdad "no pasó nada".
    from app.parcelas.models import Parcela
    parcela = db.session.get(Parcela, proyecto.parcela_id) if con_parcela else None
    if parcela is not None:
        if parcela.usuario_id != actor_id and actor_nivel < NIVEL_ADMIN:
            raise ErrorFila("Sin permisos para borrar la parcela de este proyecto", 403)
        if parcela.deleted_at is None:
            # Igual que con el proyecto: purgar exige que YA esté en la
            # papelera. Sin esta guarda, "borrar el proyecto del todo" se
            # llevaría de golpe un terreno que sigue en uso en Mis Parcelas.
            raise ErrorFila(
                f"«{parcela.nombre}» sigue activa: mándala a la papelera antes "
                "de borrarla del todo.", 400)
        # Si quedara OTRO proyecto de esta parcela, la clave ajena lo
        # impediría con un IntegrityError crudo. Se dice antes y con nombre.
        otro = ProyectoDimensionamiento.query.filter(
            ProyectoDimensionamiento.parcela_id == parcela.id,
            ProyectoDimensionamiento.id != proyecto_id).first()
        if otro:
            raise ErrorFila(
                f"«{parcela.nombre}» todavía tiene otro proyecto "
                f"(«{otro.nombre_proyecto or otro.id}»): bórralo primero.", 409,
                bloqueado_por={"tipo": "proyecto", "id": otro.id,
                               "nombre": otro.nombre_proyecto or f"Proyecto {otro.id}",
                               "ruta": "/miresumen"})

    purgar_fila_proyecto(proyecto, actor_id=actor_id)
    if parcela is None:
        return 0
    # La parcela DESPUÉS del proyecto y con un `flush` de por medio: su
    # clave ajena es `ON DELETE NO ACTION`, así que mientras el proyecto
    # exista en la transacción la parcela no se puede ir.
    db.session.flush()
    log_accion(
        accion="PARCELA_BAJA_PERMANENTE", tabla_afectada="parcelas.parcela",
        registro_id=parcela.id, usuario_id=actor_id, datos_antes=parcela.to_dict(),
    )
    db.session.delete(parcela)
    return 1


@calculos_bp.delete("/proyectos/<int:proyecto_id>/permanente")
@jwt_required()
def eliminar_proyecto_permanente(proyecto_id: int):
    con_parcela = request.args.get("con_parcela") == "1"
    parcelas = 0
    try:
        parcelas = _purgar_proyecto(
            proyecto_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
            con_parcela=con_parcela,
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
    return jsonify({"message": "Proyecto eliminado permanentemente",
                    "parcelas": parcelas}), 200


@calculos_bp.post("/proyectos/eliminar-varios/permanente")
@jwt_required()
def eliminar_proyectos_permanente_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    datos = request.get_json(silent=True) or {}
    con_parcela = bool(datos.get("con_parcela"))
    purgadas = []

    def purgar(i):
        purgadas.append(_purgar_proyecto(
            i, actor_id=actor_id, actor_nivel=actor_nivel, con_parcela=con_parcela))

    resultado = ejecutar_masivo(ids, purgar)
    return jsonify({**resultado, "parcelas": sum(purgadas)}), 200


@calculos_bp.get("/proyectos/<int:proyecto_id>")
@jwt_required()
def detalle_proyecto(proyecto_id: int):
    """
    Detalle y resultados de un proyecto guardado.
    ---
    tags:
      - calculos / proyectos
    summary: Obtener proyecto
    description: Retorna la información y simulaciones mensuales de un proyecto por ID.
    parameters:
      - in: path
        name: proyecto_id
        schema:
          type: integer
        required: true
        description: ID del proyecto
    responses:
      '200':
        description: Proyecto obtenido
        content:
          application/json:
            schema:
              type: object
      '403':
        description: No pertenece al usuario
      '404':
        description: Proyecto borrado o inexistente
    """
    identity = int(get_jwt_identity())
    claims = get_jwt()

    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto or proyecto.deleted_at:
        return jsonify({"error": "Proyecto no encontrado"}), 404

    if proyecto.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos"}), 403

    resultados = [r.to_dict() for r in proyecto.resultados]
    return jsonify({
        **proyecto.to_dict(incluir_reportes=True),
        "resultados_mensuales": resultados,
        # La memoria de cálculo entera: las doce iteraciones y cada
        # fórmula con sus valores sustituidos. Se arma al leer desde lo
        # guardado (`escenarios_calculados`), nunca se recalcula — ver
        # `calculos/memoria.py`. `None` en los proyectos anteriores a que
        # eso se guardara, y la pantalla lo dice en vez de enseñar una
        # pestaña vacía.
        "memoria": proyecto.memoria(),
    }), 200


@calculos_bp.get("/proyectos/<int:proyecto_id>/memoria")
@jwt_required()
def memoria_proyecto(proyecto_id: int):
    """
    La memoria de cálculo de un proyecto, por escenario.
    ---
    tags:
      - Cálculos
    parameters:
      - in: path
        name: proyecto_id
        required: true
        schema: {type: integer}
      - in: query
        name: escenario
        schema: {type: string}
        description: >
          Cuál de los escenarios guardados explicar. Por omisión, el del
          proyecto.
    responses:
      200: {description: Memoria armada, o `null` si no hay con qué}
      403: {description: Sin permisos}
      404: {description: No existe}
    """
    # Va aparte del detalle del proyecto a propósito: son varios kB de
    # pasos y sustituciones, y la lista de parcelas los pediría por FILA
    # para una pestaña que casi nadie abre. Se piden cuando se abre.
    proyecto = ProyectoDimensionamiento.query.filter(
        ProyectoDimensionamiento.id == proyecto_id,
        ProyectoDimensionamiento.deleted_at.is_(None),
    ).first()
    if proyecto is None:
        return jsonify({"error": "No existe"}), 404
    identity = int(get_jwt_identity())
    claims = get_jwt()
    if proyecto.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos"}), 403

    escenario = (request.args.get("escenario") or "").strip() or None
    _, clave = proyecto.detalle_guardado(escenario)
    return jsonify({
        "memoria": proyecto.memoria(escenario),
        # De qué escenario salió de verdad. Puede NO ser el pedido: los
        # proyectos viejos solo guardaron uno, y la pantalla tiene que
        # poder decirlo en vez de atribuir los pasos al que se pidió.
        "escenario": clave,
    }), 200
