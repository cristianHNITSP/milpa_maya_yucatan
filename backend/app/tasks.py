"""
Definición de tareas asíncronas con Celery para el sistema SIMDES.
Incluye el proceso ETL de actualización climática optimizado y escalable.
"""

import json
import os
import logging
import re
import time
import uuid
from celery import Celery, group, chord
from celery.exceptions import SoftTimeLimitExceeded
from celery.schedules import crontab
from celery.signals import task_failure
import sqlalchemy as sa
from sqlalchemy import text
from datetime import date, datetime, timezone

from app import create_app, db
from app.gis.models import Municipio, HistoricoET0, ClimatologiaET0, IrradiacionMunicipio, FuenteDatoClimatico
from app.gis._helpers import FUENTE_IRRADIACION_PREFERIDA
from app.auth.models import TokenBlocklist
from app.data import dias_del_mes
from app.common.maintenance import set_maintenance_mode
from app.common.eventos import publicar, DESTINO_TODOS
from app.gis.ingesta_clima import (
    FUENTE_DIARIA,
    SerieDiariaNoDisponible,
    SinDatosDeNASA,
    obtener_clima,
)
from app.services.weather import NASAWeatherClient

# Configuración de Celery
REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://simdes-redis:6379/0")
celery_app = Celery("simdes_tasks", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.broker_connection_retry_on_startup = True
# Tareas largas (bot de tiendas, PDF): cada proceso toma UNA a la vez. Con el
# prefetch por omisión (4) un PDF quedaba reservado detrás de un trozo del
# bot sin que `capacidad.en_cola()` lo viera en la cola.
celery_app.conf.worker_prefetch_multiplier = 1
# Sin tope global: tareas como verificar_precios_catalogo, revisar_costos_de_proyectos o
# sync_climatology_nasa_power son largas por naturaleza y un corte a los 10 min las mataría.
# El DoS de pypdf lo cubre el tope de 20 s por PDF (scraping/pdf.py); las tareas que leen PDFs
# (bot, guardar_ficha_candidato, aprender_de_correccion, validar_fichas_catalogo) llevan el suyo.
# El servidor corre en UTC por defecto (Docker), sin esto los `crontab(...)`
# de más abajo se evalúan en UTC y hay que estar convirtiendo mentalmente
# cada hora a la hora real de Yucatán — con esto, los horarios del
# beat_schedule de abajo SÍ son hora de Mérida tal cual están escritos.
celery_app.conf.timezone = "America/Merida"


# ── Latido del worker ────────────────────────────────────────────────────
#
# El API necesita saber si hay un worker vivo para decirlo en pantalla (el
# worker estuvo 10 días caído y las búsquedas se quedaban "en la cola" sin
# aviso). El `control.ping` de Celery no sirve: con la cola cargada el
# proceso principal no contesta a tiempo y da "muerto" estando vivo.
#
# Aquí, al arrancar, un hilo aparte escribe la hora cada 20 s en una llave
# que caduca a los 60 s. No pasa por la cola, así que una fila larga no lo
# atrasa; si el proceso muere (por memoria, por ejemplo), la llave caduca
# sola y el API lo sabe en menos de un minuto.
LLAVE_LATIDO = "simdes:asistente:latido"
LATIDO_CADA_S = 20
LATIDO_VIDA_S = 60


def _latir():
    import redis
    cliente = redis.from_url(REDIS_URL, socket_timeout=2)
    while True:
        try:
            cliente.set(LLAVE_LATIDO, int(time.time()), ex=LATIDO_VIDA_S)
        except Exception:  # noqa: BLE001  # nosec B110  # sin Redis, el latido falta y eso ES la señal
            pass
        time.sleep(LATIDO_CADA_S)


def worker_vivo() -> bool | None:
    """¿Late el worker? True / False; None si no se pudo preguntar (sin Redis).
    Para que la pantalla diga «está apagado» en vez de dejar algo «en fila» para siempre."""
    import redis
    try:
        return redis.from_url(REDIS_URL, socket_timeout=1).get(LLAVE_LATIDO) is not None
    except Exception:  # noqa: BLE001 — sin Redis tampoco hay worker que atienda
        return None


from celery.signals import worker_ready  # noqa: E402


@worker_ready.connect
def _al_arrancar_el_worker(**_):
    import threading
    threading.Thread(target=_latir, name="latido", daemon=True).start()


# Logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Cuánto se avisa ANTES de bloquear, para quien ya está usando la app en ese
# momento (ver PantallaMantenimiento.jsx en el frontend, que escucha este
# aviso). No es cortesía sin más: entrar en mantenimiento a media edición
# —una parcela a medio trazar, un formulario a medio llenar— tira ese
# trabajo sin avisar. Un minuto alcanza para guardar o terminar el gesto en
# curso; no tanto como para que alguien empiece algo nuevo pensando que hay
# tiempo de sobra.
SEGUNDOS_AVISO_MANTENIMIENTO = 60


# ── La puerta de la re-ingesta ──────────────────────────────────────────
#
# Bitácora del método con el que se calcula la climatología. Cuando cambia
# la FÍSICA —no el código alrededor— este número sube, y la tarea vuelve a
# pedir a la NASA todo municipio que se haya quedado en una versión
# anterior.
#
#   1 — Penman-Monteith FAO-56 sobre el endpoint `climatology`, con el
#       viento WS2M tal cual y el factor de nubosidad fijo en 0.8.
#   5 — La lluvia pasa a CHIRPS v2.0 (satélite corregido con
#       pluviómetros) en vez de NASA POWER. Medido dos veces: contra
#       pluviómetros de NOAA (mediana −3.8 %, pero Progreso +62 %) y
#       contra CHIRPS sobre los 106 municipios (interior +2.0 %, costa
#       +14.7 %, Progreso +84 %). POWER acierta tierra adentro y falla en
#       el litoral, donde su celda mezcla mar y tierra; y su campo sale
#       demasiado liso (rango 919-1315 mm contra 586-1485 de CHIRPS: no
#       había ni un municipio seco). La lluvia se RESTA de la demanda, así
#       que sobrestimarla pide menos agua de la necesaria.
#   4 — La altitud deja de ser 10 m clavados para los 106 municipios y
#       sale del modelo digital de elevación que ERA5 devuelve con cada
#       respuesta (Progreso 1 m, Valladolid 24, Ticul 28). Entra en la
#       presión atmosférica de FAO-56 (ec. 7) y mueve 0.27 % de ET0 por
#       cada 100 m: poco, pero era un supuesto que sobraba teniendo el
#       dato gratis en una respuesta que ya se pedía.
#   3 — El viento pasa a ERA5 (ECMWF, vía Open-Meteo). Medido contra ERA5
#       sobre 43 municipios y los mismos 10 años, el viento de NASA POWER
#       sale 52 % bajo mientras temperatura (±0.5 %), humedad (+1.0 %) y
#       radiación (+2.6 %) concuerdan. Y ese solo insumo explica todo el
#       desajuste de nivel: cambiando ÚNICAMENTE el viento, la ET0 anual
#       sube 8.5 % y queda a −0.5 % de la que publica ERA5. Importa la
#       dirección — estábamos 9.2 % BAJOS, y bajo es menos agua y bomba
#       más chica. Ver `app/services/clima_era5.py`.
#   2 — Sobre la serie DIARIA 2015-2024 (`daily`), con el viento a 10 m
#       trasladado a 2 m por la ec. 47 y el factor de nubosidad calculado
#       de Rs/Rso. Corrige tres cosas medidas: que WS2M tierra adentro es
#       viento dentro del dosel (Valladolid 0.01 contra 1.23 m/s de
#       WS10M), que el 0.8 clavado sobreestimaba Rnl entre 10 % y 32 %, y
#       que T2M_MAX/MIN del endpoint `climatology` son extremos absolutos
#       y no las medias mensuales que pide FAO-56.
#
# Por qué existe esto: el filtro era «¿tiene fila de HistoricoET0 de este
# año?». Con 2026 ya completo para los 106 municipios, corregir la física y
# desplegar habría dado «Nada que actualizar» todos los días hasta enero de
# 2027 — con el código nuevo corriendo y los números viejos en la base.
# Cambiar la fórmula sin poder re-ingerir es no cambiarla.
VERSION_CLIMATOLOGIA_ACTUAL = 5


MESES_DEL_ANIO = 12


def necesita_actualizacion(
    tiene_historico: bool,
    filas_climatologia: int,
    version_min: int | None,
    version_actual: int = None,
) -> bool:
    """¿Hay que volver a pedirle este municipio a la NASA?

    Función aparte y pura porque es la decisión que dejó de aplicarse la
    física corregida durante un año entero, y una decisión así tiene que
    poder probarse sin Celery, sin red y sin base de datos.

    Tres motivos, y los tres tienen que estar:
      a) no hay histórico del año en curso — el único que había antes;
      b) alguna fila se calculó con un método anterior al vigente;
      c) le faltan meses (ingesta a medias, corte de red a mitad).
    """
    if version_actual is None:
        version_actual = VERSION_CLIMATOLOGIA_ACTUAL
    if not tiene_historico:
        return True
    if filas_climatologia < MESES_DEL_ANIO:
        return True
    return version_min is not None and version_min < version_actual

@celery_app.task(name="sync_climatology_nasa_power")
def sync_climatology_nasa_power():
    """
    Tarea Orquestadora:
    Identifica municipios que requieren actualización y utiliza un CHORD
    para ejecutar una tarea de cierre al finalizar todos.
    """
    app = create_app()
    with app.app_context():
        logger.info("Iniciando Orquestación de Actualización Climática...")

        try:
            # Se calcula ANTES de tocar el modo mantenimiento: si no hay
            # nada que actualizar (caso normal, salvo el primer día del
            # mes o el primer despliegue), no tiene sentido avisar de un
            # corte que no va a pasar.
            municipios = Municipio.query.all()
            anio_actual = datetime.now().year

            tasks_to_run = []

            # Cuántas filas de climatología tiene cada municipio Y con qué
            # versión mínima. Una sola consulta en vez de 106×2.
            estado_clima = {
                fila.municipio_id: (fila.filas, fila.version_min)
                for fila in db.session.execute(text(
                    "SELECT municipio_id, COUNT(*) AS filas, "
                    "       MIN(version_metodo) AS version_min "
                    "FROM gis.climatologia_et0_municipio "
                    "GROUP BY municipio_id"
                ))
            }

            for mun in municipios:
                registro = HistoricoET0.query.filter_by(
                    municipio_id=mun.id,
                    anio_referencia=anio_actual
                ).first()

                filas, version_min = estado_clima.get(mun.id, (0, None))

                # Tres motivos para volver a pedirle este municipio a la
                # NASA, y los tres tienen que estar. El primero era el
                # único que había, y por sí solo dejaba la física nueva
                # sin aplicar hasta el cambio de año:
                #   a) no hay histórico del año en curso (el de siempre);
                #   b) alguna de sus filas se calculó con un método viejo;
                #   c) le faltan meses (ingesta a medias, corte de red).
                if necesita_actualizacion(bool(registro), filas, version_min):
                    tasks_to_run.append(update_municipio_climatology.s(mun.id))

            if not tasks_to_run:
                logger.info(
                    "Todos los municipios están al día para %s con el método v%s.",
                    anio_actual, VERSION_CLIMATOLOGIA_ACTUAL,
                )
                return "Nada que actualizar."

            # Aviso PREVIO, a quien ya está dentro — ver el comentario de
            # SEGUNDOS_AVISO_MANTENIMIENTO. `DESTINO_TODOS`: cualquier
            # sesión autenticada, no solo el panel (a diferencia de
            # PANEL_CAMBIO, esto le importa a cualquier rol usando la app).
            publicar("MANTENIMIENTO_PROXIMO",
                     {"segundos": SEGUNDOS_AVISO_MANTENIMIENTO},
                     destino=DESTINO_TODOS)
            time.sleep(SEGUNDOS_AVISO_MANTENIMIENTO)

            set_maintenance_mode(True)

            # USAR CHORD: Ejecuta el grupo de tareas y AL FINAL la tarea de notificación
            workflow = chord(tasks_to_run)(notify_climatology_finished.s())
            logger.info(f"Se han encolado {len(tasks_to_run)} tareas. Esperando el cierre global...")

        except Exception as e:
            logger.error(f"Error en orquestación: {str(e)}")
            set_maintenance_mode(False)

@celery_app.task(name="notify_climatology_finished")
def notify_climatology_finished(results=None):
    """
    Tarea de Cierre: Se ejecuta solo cuando TODOS los municipios han terminado.
    """
    logger.info("======================================================")
    logger.info("PROCESO GLOBAL CLIMÁTICO FINALIZADO CON ÉXITO")
    logger.info(f"Se procesaron todos los municipios pendientes.")
    logger.info("======================================================")
    set_maintenance_mode(False)
    return "Actualización completa."

@celery_app.task(
    name="update_municipio_climatology",
    bind=True,
    max_retries=3,
    default_retry_delay=60, # Reintentar tras 1 minuto si falla
    rate_limit="10/m"       # Máximo 10 peticiones por minuto a la NASA
)
def update_municipio_climatology(self, municipio_id):
    """
    Tarea Atómica: Procesa un solo municipio.
    """
    app = create_app()
    nasa_client = NASAWeatherClient()
    
    with app.app_context():
        mun = Municipio.query.get(municipio_id)
        if not mun:
            return f"Municipio ID {municipio_id} no encontrado."

        try:
            # 1. Obtener Coordenadas
            res_coords = db.session.execute(text(
                "SELECT ST_X(centroide) as lon, ST_Y(centroide) as lat "
                "FROM gis.municipio WHERE id = :id"
            ), {"id": mun.id}).fetchone()
            
            lat = float(res_coords.lat) if res_coords and res_coords.lat else 20.97
            lon = float(res_coords.lon) if res_coords and res_coords.lon else -89.62

            # 2. Consultar NASA — cascada `daily` → `climatology`, con la
            # fuente que ganó. Ver `app/gis/ingesta_clima.py` para por qué
            # la vía diaria es la preferida y qué se midió antes de
            # elegirla. Si ninguna sirve, levanta `SinDatosDeNASA` y NO se
            # escribe nada: dejar los números viejos con el sello del
            # método nuevo es la peor de las tres salidas.
            # El respaldo `climatology` solo en el ÚLTIMO intento. Un
            # tropiezo pasajero de la API dejaría al municipio en la vía
            # degradada para siempre, porque la puerta de re-ingesta lo ve
            # al día y no vuelve a pedirlo. Ver `obtener_clima`.
            ultimo_intento = self.request.retries >= self.max_retries
            filas_clima, fuente_clima = obtener_clima(
                nasa_client, lat, lon, permitir_respaldo=ultimo_intento,
                municipio_id=mun.id)

            # Fuente de irradiación NASA POWER — reaprovecha ALLSKY_SFC_SW_DWN,
            # que esta misma rutina YA pide para calcular ET0 (ver más abajo),
            # así que actualizar irradiación no cuesta ni una petición extra a
            # la NASA. Reemplaza EN USO a la irradiación del seed (INIFAP, de
            # hace años, con posible sesgo): esa fuente no se borra —
            # raster_irradiacion()/raster_aptitud() ahora prefieren esta y
            # solo caen al seed si esta aún no tiene datos (instalación nueva,
            # antes de la primera corrida). Se busca/crea una sola vez por
            # tarea; si dos tareas corren en paralelo la primera vez y chocan
            # por la unicidad de `clave`, el reintento normal de la tarea
            # (bind=True, max_retries=3) la vuelve a encontrar ya creada.
            fuente_nasa = FuenteDatoClimatico.query.filter_by(clave=FUENTE_IRRADIACION_PREFERIDA).first()
            if not fuente_nasa:
                fuente_nasa = FuenteDatoClimatico(
                    clave=FUENTE_IRRADIACION_PREFERIDA,
                    nombre="Irradiación Solar NASA POWER (ALLSKY_SFC_SW_DWN)",
                    url="https://power.larc.nasa.gov",
                    notas="Se actualiza junto con ET0 en la misma rutina anual. Sustituye en uso a INIFAP-IRRAD (seed), que se conserva sin borrar pero deja de consultarse.",
                )
                db.session.add(fuente_nasa)
                db.session.flush()

            # 3. Persistir los 12 meses
            et0_anual_acumulada = 0.0

            for fila in filas_clima:
                mes = fila["mes"]
                et0_dia = fila["et0_mm_dia"]
                rs_mj = fila["rs_mj_m2_dia"]

                # El total del año, con los días que cada mes tiene DE
                # VERDAD. Sumar doce meses de 30 daba un año de 360 días:
                # 1.4 % de agua de menos, todos los años.
                et0_anual_acumulada += et0_dia * dias_del_mes(mes)

                clima_mes = ClimatologiaET0.query.filter_by(
                    municipio_id=mun.id, mes=mes
                ).first()

                # LA REGLA DURA: una fila `daily` no se sobrescribe con una
                # `climatology`. Sin esto, un mal día de la API degrada un
                # municipio bueno y nadie se entera — que es, palabra por
                # palabra, la historia de cómo el viento ≈ 0 sobrevivió un
                # año. Solo aplica cuando la fila existente ya está en la
                # versión vigente: si es de un método anterior, hay que
                # reemplazarla aunque sea a la vía degradada.
                if (
                    clima_mes is not None
                    and fuente_clima != FUENTE_DIARIA
                    and clima_mes.fuente_clima == FUENTE_DIARIA
                    and clima_mes.version_metodo >= VERSION_CLIMATOLOGIA_ACTUAL
                ):
                    logger.warning(
                        "%s mes %s: se conserva la fila `daily` existente en vez "
                        "de degradarla a `%s`.", mun.nomgeo, mes, fuente_clima,
                    )
                    continue

                if not clima_mes:
                    clima_mes = ClimatologiaET0(municipio_id=mun.id, mes=mes)
                    db.session.add(clima_mes)

                # PRECTOTCORR viene en mm/día: antes se multiplicaba por 30
                # para guardarlo como mensual. Ahora se guarda tal cual.
                clima_mes.et0_mm_dia = et0_dia
                clima_mes.precipitacion_mm_dia = fila["precipitacion_mm_dia"]

                # Los insumos, para que la fila se pueda auditar sin volver
                # a llamar a la NASA y sin confiar en que devuelva lo
                # mismo. Ver `gis.models.ClimatologiaET0`.
                clima_mes.t_max_c = fila["t_max_c"]
                clima_mes.t_min_c = fila["t_min_c"]
                clima_mes.t_media_c = fila["t_media_c"]
                clima_mes.rh_pct = fila["rh_pct"]
                clima_mes.viento_2m_ms = fila["viento_2m_ms"]
                clima_mes.viento_10m_ms = fila["viento_10m_ms"]
                clima_mes.viento_10m_era5_ms = fila["viento_10m_era5_ms"]
                clima_mes.fuente_viento = fila["fuente_viento"]
                clima_mes.fuente_lluvia = fila.get("fuente_lluvia")
                clima_mes.rs_mj_m2_dia = rs_mj
                clima_mes.altitud_m = fila.get("altitud_m")
                clima_mes.fuente_clima = fuente_clima
                clima_mes.version_metodo = VERSION_CLIMATOLOGIA_ACTUAL


                # Irradiación del mismo dato NASA (rs_mj), en las mismas
                # unidades que ya usa la tabla (HSP = kWh/m²/día — el resto
                # del sistema, incluida la interpolación del mapa, espera
                # esa unidad): 1 kWh/m² = 3.6 MJ/m².
                # anio=None (no un año puntual): se ACTUALIZA in-place cada
                # corrida, igual criterio que el seed — es "la mejor
                # estimación disponible hoy", no una serie histórica por año.
                if rs_mj is not None:
                    irrad_hsp = rs_mj / 3.6
                    irrad_mes = IrradiacionMunicipio.query.filter_by(
                        municipio_id=mun.id, fuente_id=fuente_nasa.id, anio=None, mes=mes,
                    ).first()
                    if not irrad_mes:
                        irrad_mes = IrradiacionMunicipio(
                            municipio_id=mun.id, fuente_id=fuente_nasa.id, anio=None, mes=mes,
                            x=lon, y=lat, ubicacion=f"SRID=4326;POINT({lon} {lat})",
                            valor=irrad_hsp,
                        )
                        db.session.add(irrad_mes)
                    else:
                        irrad_mes.valor = irrad_hsp
                        irrad_mes.x = lon
                        irrad_mes.y = lat
                        irrad_mes.ubicacion = f"SRID=4326;POINT({lon} {lat})"

            # 4. Histórico y Actualización Principal
            historico = HistoricoET0(
                municipio_id=mun.id,
                valor_et0_anual=et0_anual_acumulada,
                anio_referencia=datetime.now().year,
                configuracion_calculo={
                    "metodo": "FAO-56",
                    "fuente": "NASA POWER Service",
                    "endpoint": fuente_clima,
                    "version_metodo": VERSION_CLIMATOLOGIA_ACTUAL,
                }
            )
            db.session.add(historico)
            mun.et0_anual = et0_anual_acumulada
            
            db.session.commit()
            return (
                f"Municipio {mun.nomgeo} actualizado desde `{fuente_clima}` "
                f"(método v{VERSION_CLIMATOLOGIA_ACTUAL}): "
                f"{et0_anual_acumulada:.1f} mm/año"
            )

        except SerieDiariaNoDisponible as e:
            # Todavía no se baja al respaldo: se reintenta la vía buena.
            db.session.rollback()
            logger.warning("Reintentando la serie diaria de %s: %s", mun.nomgeo, e)
            raise self.retry(exc=e)

        except SinDatosDeNASA as e:
            # Ninguna de las dos vías sirvió. Se reintenta como cualquier
            # otro fallo, pero se registra aparte: no es un error de red
            # cualquiera, es "NASA respondió y no traía nada usable", y esa
            # distinción es la que dice si hay que revisar la API o el
            # municipio.
            db.session.rollback()
            logger.error("Sin datos de NASA para %s: %s", mun.nomgeo, e)
            raise self.retry(exc=e)

        except Exception as e:
            db.session.rollback()
            logger.error(f"Error procesando {mun.nomgeo}: {str(e)}")
            # Reintentar la tarea si es un error de conexión
            raise self.retry(exc=e)

@celery_app.task(name="purgar_token_blocklist")
def purgar_token_blocklist():
    """Elimina entradas de la blocklist cuya expiración ya pasó.

    Mantiene la tabla acotada: como cada token tiene TTL fijo (1h),
    no tiene sentido conservar JTIs más allá de su `expira_en`.
    """
    app = create_app()
    with app.app_context():
        ahora = datetime.now(timezone.utc)
        borrados = TokenBlocklist.query.filter(TokenBlocklist.expira_en < ahora).delete(
            synchronize_session=False
        )
        db.session.commit()
        logger.info("Blocklist purgada: %s tokens expirados eliminados", borrados)
        return borrados


@celery_app.task(name="purgar_diagnostico_cliente")
def purgar_diagnostico_cliente():
    """Resume el rendimiento del cliente por día (audit.rendimiento_diario, que NO se purga) y borra lo caduco:
    muestras crudas a los 90 días y fallos a los 180 (app/diagnostico/rendimiento.py)."""
    from app.diagnostico import rendimiento
    app = create_app()
    with app.app_context():
        muestras, fallos = rendimiento.purgar()
        logger.info("Diagnóstico del cliente purgado: %s muestras y %s fallos caducos", muestras, fallos)
        return muestras, fallos


@celery_app.task(name="caducar_invitados")
def caducar_invitados():
    """Cierra las sesiones de invitado que ya vencieron. NO las borra.

    Quien dimensiona sin cuenta deja una fila de usuario y su parcela, con
    una fecha de caducidad (30 días, ver `DIAS_INVITADO` en auth/routes.py).
    Al pasar esa fecha se DESACTIVA: no puede volver a entrar y no cuenta
    como usuario vivo, pero la fila y su trabajo siguen ahí.

    ── Por qué desactivar y no borrar ──────────────────────────────────

    Tres razones, y ninguna es de comodidad:

      · Las ESTADÍSTICAS. Cuánta gente dimensionó sin llegar a registrarse
        es de las cosas más útiles que puede decir este sistema sobre su
        propio alcance. Borrando, cada corrida de esta rutina restaría a
        ese número hacia atrás y las cifras del año pasado cambiarían
        solas.
      · La AUDITORÍA. Hay registros que apuntan a este `usuario_id`, y
        borrar la fila los deja hablando de alguien que no existe.
      · Y se puede ADJUDICAR. Si la persona vuelve y se registra con la
        misma sesión, su fila se convierte en la cuenta y recupera lo que
        hizo. Eso sigue siendo posible con la fila desactivada; con la fila
        borrada, no.

    Decisión explícita del proyecto: "se desactiva, no se borra".
    """
    from app.auth.models import Usuario

    app = create_app()
    with app.app_context():
        ahora = datetime.now(timezone.utc)
        caducados = Usuario.query.filter(
            Usuario.es_invitado.is_(True),
            Usuario.activo.is_(True),
            Usuario.invitado_expira_en.isnot(None),
            Usuario.invitado_expira_en < ahora,
        ).all()
        for usuario in caducados:
            usuario.activo = False
        db.session.commit()
        logger.info("Invitados caducados y desactivados: %s", len(caducados))
        return len(caducados)


# Cuánto se espera antes de borrar a un invitado que no dejó NADA. La sesión
# dura 5 h (HORAS_SESION_INVITADO en auth/routes.py); un día de margen basta
# para no tocar a nadie que siga en medio de algo, y evita que la tabla se
# llene de filas de "abrí la app, miré y me fui".
DIAS_GRACIA_INVITADO_VACIO = 1


@celery_app.task(name="purgar_invitados_vacios")
def purgar_invitados_vacios():
    """Borra —de verdad, no desactiva— a los invitados que no dimensionaron
    nada.

    `caducar_invitados` (arriba) DESACTIVA a los 30 días y conserva la fila
    porque puede tener trabajo que adjudicar, auditoría que la nombra y
    aporta a las estadísticas de alcance. Nada de eso aplica a un invitado
    VACÍO: sin parcela, sin proyecto y sin reporte no hay qué adjudicar ni
    qué contar más allá de "alguien abrió la app". Y son la enorme mayoría
    —medido: 121 de 123— así que dejarlos 30 días llena la tabla para nada.

    Seguro de borrar porque:
      · No hay dato personal en la fila (usuario/email sintéticos con uuid,
        sin nombre/teléfono/consentimiento — ver sesion_invitado()).
      · `sesion` y `usuario_rol` tienen FK ON DELETE CASCADE.
      · `audit.auditoria` tiene ON DELETE SET NULL: el registro de "abrió
        sesión de invitado" queda, sin apuntar a una fila que ya no está.
      · `parcelas.parcela`, `calculos.proyecto_dimensionamiento` y
        `reportes.reporte` son ON DELETE NO ACTION — el filtro NOT EXISTS de
        abajo es lo que garantiza que solo entren filas que Postgres deja
        borrar. Un invitado CON trabajo ni siquiera se considera aquí.
    """
    from datetime import datetime, timezone, timedelta

    from app.auth.models import Usuario
    from app.parcelas.models import Parcela
    from app.calculos.models import ProyectoDimensionamiento
    from app.reportes.models import Reporte

    app = create_app()
    with app.app_context():
        corte = datetime.now(timezone.utc) - timedelta(days=DIAS_GRACIA_INVITADO_VACIO)
        vacios = (
            Usuario.query
            .filter(
                Usuario.es_invitado.is_(True),
                Usuario.adjudicado_en.is_(None),
                Usuario.created_at < corte,
                ~Parcela.query.filter(Parcela.usuario_id == Usuario.id).exists(),
                ~ProyectoDimensionamiento.query.filter(
                    ProyectoDimensionamiento.usuario_id == Usuario.id).exists(),
                ~Reporte.query.filter(Reporte.usuario_id == Usuario.id).exists(),
            )
            .all()
        )
        ids = [u.id for u in vacios]
        if ids:
            Usuario.query.filter(Usuario.id.in_(ids)).delete(synchronize_session=False)
            db.session.commit()
        logger.info("Invitados vacíos purgados: %s", len(ids))
        return len(ids)


# La que abre la pantalla del panel (MESES_TENDENCIA en panel/routes.py).
VENTANA_POR_DEFECTO_PANEL = 12

# Cuántas revisiones seguidas hay que encontrar un producto agotado antes
# de marcarlo. Lo dice el criterio 5 de catalogo/criterios.py: "un modelo
# perfecto que lleva TRES VISITAS agotado no es una opción, es una espera".
# Con la rutina diaria son tres días seguidos, que ya no es ruido.
VISITAS_PARA_MARCAR_AGOTADO = 3


@celery_app.task(name="refrescar_panel")
def refrescar_panel():
    """Rehace el resumen precalculado del panel.

    El panel agregaba las tablas enteras en cada visita — medido con
    500 000 proyectos, 1,6 s por carga y por persona, subiendo en línea
    recta con los datos. Ahora se calcula aquí, una vez, y la pantalla lee
    (ver app/panel/resumen.py).

    Solo se rehacen las ventanas que alguien ha pedido alguna vez, más la
    de doce meses, que es la que abre la pantalla. Precalcular las treinta
    y seis posibles sería trabajo para nadie.
    """
    from app.panel import resumen as resumen_panel

    app = create_app()
    with app.app_context():
        pedidas = [f[0] for f in db.session.execute(
            text("SELECT meses FROM panel.resumen")).all()]
        ventanas = sorted({VENTANA_POR_DEFECTO_PANEL, *pedidas})
        hechas = {}
        for meses in ventanas:
            _, calculado_en = resumen_panel.refrescar(meses)
            hechas[meses] = calculado_en.isoformat()
        logger.info("Resumen del panel rehecho: %s", hechas)
        return hechas


@celery_app.task(name="enviar_correo_registro")
def enviar_correo_registro(usuario_id):
    """Avisa por correo que se registró una cuenta con esa dirección.

    Sin MAIL_USERNAME configurado se omite (solo log): el registro no debe
    fallar ni bloquearse por falta de credenciales SMTP en desarrollo.
    """
    app = create_app()
    with app.app_context():
        from flask_mail import Message
        from app import mail
        from app.auth.models import Usuario

        usuario = Usuario.query.get(usuario_id)
        if not usuario or not app.config.get("MAIL_USERNAME"):
            logger.info("Correo de registro omitido (sin MAIL_USERNAME o usuario %s inexistente)", usuario_id)
            return
        msg = Message(
            "Te registraste en SIMDES",
            recipients=[usuario.email],
            body=(
                f"Se creó una cuenta en SIMDES con el correo {usuario.email}.\n\n"
                "Si no fuiste tú, puedes ignorar este mensaje."
            ),
        )
        mail.send(msg)
        logger.info("Correo de registro enviado a %s", usuario.email)


@celery_app.task(name="revisar_costos_de_proyectos")
def revisar_costos_de_proyectos(umbral_pct: float = 15.0):
    """¿Sigue valiendo el costo que se le enseñó a cada quien?

    Una propuesta guarda el costo del día en que se calculó. Los precios se
    mueven —la tarea de arriba los actualiza a diario— y una propuesta de
    hace tres meses puede estar enseñando una cifra que ya no es de nadie,
    sin que el agricultor tenga forma de saberlo.

    Antes no pasaba nada porque el costo era el de UN equipo elegido, y si
    ese equipo cambiaba de precio el cambio era de uno. Ahora el costo es la
    mediana de una categoría entera: se mueve cuando se mueve el mercado, y
    eso sí merece avisarse.

    ── Qué hace, y qué NO ──────────────────────────────────────────────

    Recalcula la mediana de cada categoría con los precios de HOY, sobre los
    mismos productos que se asociaron al proyecto, y compara con lo que se
    guardó. No vuelve a dimensionar ni cambia el costo: eso lo decide el
    usuario pulsando "Calcular", porque recalcular puede cambiar también qué
    productos cumplen y sería otro proyecto.

    Lo único que hace es dejar la marca `desviacion` dentro de
    `costo_estimado`, para que la pantalla pueda decir "los precios se
    movieron un 18 % desde que se calculó esto" y ofrecer el botón.

    El umbral en 15 % y no en cualquier movimiento: un catálogo vivo se mueve
    un poco todas las semanas, y un aviso que sale siempre deja de leerse.
    """
    from app.calculos import estimacion
    from app.calculos.models import ProyectoDimensionamiento, ProyectoProducto
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia

    app = create_app()
    with app.app_context():
        # El precio de hoy de cada producto, en una sola pasada por tabla.
        # Consultar producto a producto multiplicaría las visitas a la base
        # por el número de proyectos.
        POR_CATEGORIA = {
            "bombas": Bomba, "paneles": PanelSolar,
            "controladores": Controlador, "conduccion": Tuberia,
            "aspersores": Tuberia, "goteo": Tuberia, "estructura": Tuberia,
        }
        precios: dict = {}
        for Modelo in {Bomba, PanelSolar, Controlador, Tuberia}:
            for fila in Modelo.query.all():
                precios[(Modelo.__tablename__, fila.id)] = fila.precio_mxn

        proyectos = (ProyectoDimensionamiento.query
                     .filter(ProyectoDimensionamiento.costo_estimado.isnot(None))
                     .filter(ProyectoDimensionamiento.deleted_at.is_(None))
                     .all())

        avisados = 0
        for proyecto in proyectos:
            guardado = proyecto.costo_estimado or {}
            por_categoria: dict[str, list] = {}
            for pp in proyecto.productos:
                Modelo = POR_CATEGORIA.get(pp.categoria)
                if Modelo is None:
                    continue
                hoy = precios.get((Modelo.__tablename__, pp.producto_id))
                antes = pp.precio_unitario_mxn
                if hoy is None or not antes or not pp.precio_referencia_mxn:
                    # Sin el unitario de entonces no hay contra qué comparar:
                    # se salta en vez de inventar un movimiento. Pasa con los
                    # proyectos calculados antes de que se guardara.
                    continue
                # El total del sistema con ese producto, movido en la misma
                # proporción en que se movió su precio unitario. Se hace así
                # y no multiplicando piezas por el precio de hoy porque para
                # los paneles el total lleva dentro el costo de montaje, que
                # no cambia con el mercado.
                por_categoria.setdefault(pp.categoria, []).append(
                    float(pp.precio_referencia_mxn) * float(hoy) / float(antes))

            if not por_categoria:
                continue
            total_hoy = sum(estimacion.mediana(v) or 0.0
                            for v in por_categoria.values())
            total_antes = float(guardado.get("total_mxn") or 0)
            if total_antes <= 0:
                continue

            desvio = abs(total_hoy - total_antes) / total_antes * 100.0
            tenia_marca = bool(guardado.get("desviacion"))

            # ── Un dict NUEVO, no una mutación ──────────────────────────
            #
            # `costo_estimado` es JSONB y SQLAlchemy detecta el cambio
            # comparando el valor anterior con el nuevo. Mutar el dict que
            # ya está en el atributo y luego reasignar una copia no sirve de
            # nada: los dos lados de la comparación son el mismo objeto ya
            # modificado, salen iguales, y el UPDATE no se emite. Comprobado
            # aquí mismo: la tarea contaba el aviso y la fila no cambiaba.
            nuevo = {k: v for k, v in guardado.items() if k != "desviacion"}
            if desvio >= umbral_pct:
                nuevo["desviacion"] = {
                    "pct": round(desvio, 1),
                    "total_hoy_mxn": round(total_hoy, 2),
                    "revisado_en": datetime.now(timezone.utc).isoformat(),
                }
                avisados += 1
            elif not tenia_marca:
                # Ni se desvía ni tenía aviso: nada que escribir.
                continue
            # Si volvió a su sitio, `nuevo` ya va sin la marca: dejarla
            # puesta sería pedir que recalculen algo que ya no hace falta.
            proyecto.costo_estimado = nuevo

        db.session.commit()
        logger.info("revisar_costos_de_proyectos: %s de %s proyectos con "
                    "desviación de más del %.0f %%",
                    avisados, len(proyectos), umbral_pct)
        return {"proyectos": len(proyectos), "avisados": avisados}


@celery_app.task(name="verificar_precios_catalogo")
def verificar_precios_catalogo():
    """Revisa una vez al día si los precios del catálogo (bombas, paneles,
    controladores) cambiaron, y detecta descuentos.

    Recorre TODOS los enlaces de compra de cada producto
    (`catalogo.enlace_producto`: Amazon, Mercado Libre, el distribuidor
    local...), no una sola URL — cada tienda guarda su propio precio, que
    es lo que permite comparar entre ellas. El `precio_mxn` del producto
    queda como derivado: el más barato de sus enlaces.

    No es un scraper masivo: es una verificación puntual por producto
    (ver `app/scraping/cliente.py` para las medidas de buen comportamiento
    — pausa aleatoria, respeto de robots.txt, sin reintentos contra
    bloqueos activos). Sitios con protección anti-bot fuerte (Amazon en
    particular) fallarán la mayoría de las veces — eso se registra como
    `exito=False` en `HistorialPrecio.error`, no se intenta evadir la
    protección.

    Varios productos del catálogo comparten la misma `proveedor_url`
    (páginas de categoría del distribuidor, no de un SKU específico —
    ej. los 5 modelos GRUNDFOS SQF apuntan todos a la misma página de
    Comegasa). Para esos casos: (a) solo se pide la página UNA vez por
    URL, no una vez por producto — más respetuoso con el sitio, y (b) el
    precio encontrado NUNCA se atribuye a ninguno de los productos que
    comparten esa URL ni puede disparar una alerta de descuento, porque
    no hay forma de saber a cuál de los SKU corresponde ese precio (una
    prueba real mostró que si se atribuye igual, genera descuentos falsos
    de hasta 90%).

    Cada intento (éxito o fallo) queda en `catalogo.historial_precio` con
    su duración individual; al final se loguea la duración total de la
    corrida completa, para poder ver "cuánto tarda" en los logs de
    `simdes-worker`.
    """
    app = create_app()
    with app.app_context():
        from app.catalogo.models import (
            Bomba, PanelSolar, Controlador, Tuberia, HistorialPrecio, EnlaceProducto,
            enlace_en_pesos, enlaces_de, precios_confiables,
        )
        from app.scraping.cliente import obtener_html
        from app.scraping.divisas import a_pesos
        from app.scraping.extractor import (
            # `extraer_precio` faltaba y se usa más abajo, en la rama de URL
            # compartida entre varios productos: ahí reventaba con NameError.
            # Bug latente — esa rama solo corre cuando dos productos apuntan
            # a la misma página.
            extraer_precio, extraer_precio_con_moneda, precio_de_lista,
            vigencia_de_oferta,
        )
        from app.scraping.mercadolibre import item_id_de_url, precio_de_item

        inicio_total = datetime.now(timezone.utc)
        modelos = [
            ("bomba", Bomba),
            ("panel_solar", PanelSolar),
            ("controlador", Controlador),
            # La tubería entró al catálogo después que las demás y con
            # varios diámetros sin precio a propósito (ver la migración
            # e92c5a71f80d): es justo el hueco que esta tarea llena.
            ("tuberia", Tuberia),
        ]

        # Se recorren los ENLACES, no los productos: cada producto puede
        # tener varias tiendas (Amazon, Mercado Libre, el distribuidor
        # local) y cada una su propio precio, que es lo que permite
        # comparar. Antes solo existía `proveedor_url`, una por producto.
        #
        # Se salta el producto inactivo o soft-eliminado: no tiene caso
        # gastar peticiones contra sitios de terceros por algo que ya no se
        # le ofrece a nadie.
        pendientes: list[tuple[str, object, object]] = []
        conteo_url: dict[str, int] = {}
        for tipo_producto, Modelo in modelos:
            productos = {
                p.id: p for p in Modelo.query.filter(
                    Modelo.activo.is_(True),
                    Modelo.deleted_at.is_(None),
                ).all()
            }
            if not productos:
                continue
            enlaces = EnlaceProducto.query.filter(
                EnlaceProducto.tipo_producto == tipo_producto,
                EnlaceProducto.producto_id.in_(list(productos)),
                EnlaceProducto.activo.is_(True),
                EnlaceProducto.url.isnot(None),
            ).all()
            for enlace in enlaces:
                pendientes.append((tipo_producto, productos[enlace.producto_id], enlace))
                conteo_url[enlace.url] = conteo_url.get(enlace.url, 0) + 1

        cache_por_url: dict[str, tuple[float | None, str | None, str | None]] = {}

        total_ok = 0
        total_fallo = 0
        total_descuentos = 0
        total_ambiguos = 0
        # Enlaces que no llevan al producto —búsquedas, portadas de tienda,
        # páginas de categoría— y productos que se encontraron agotados.
        # Revisión de 2026-08-27: de 32 enlaces, 15 no eran ficha, y en dos
        # tiendas comprobadas la página enlazada no publicaba precio alguno.
        # Pedirlas es gastar una petición contra un tercero para leer un
        # precio que no está ahí.
        sin_ficha: list[str] = []
        agotados: list[str] = []
        # Productos cuyo precio de referencia hay que recalcular al final
        # (el más barato de sus enlaces pudo cambiar) — {(tipo, id): producto}.
        tocados: dict[tuple[str, int], object] = {}

        for tipo_producto, producto, enlace in pendientes:
            url = enlace.url

            # Un enlace que no es ficha no se visita: no hay precio que
            # leer y la petición se gasta igual. Se anota para que alguien
            # lo corrija, que es lo único que lo arregla.
            if not enlace.enlace_es_ficha():
                sin_ficha.append(f"{enlace.tienda}: {url}")
                continue

            # Un enlace de ML apunta a UNA publicación concreta, así que
            # nunca es ambiguo aunque otro producto use la misma URL — se
            # resuelve por id de publicación, no por el contenido de una
            # página compartida.
            item_ml = item_id_de_url(url)
            url_compartida = conteo_url[url] > 1 and not item_ml
            detalle_ml = None
            precio_original = None
            vigencia = None
            moneda_enlace = "MXN"
            cambio = None
            fecha_cambio = None
            inicio = datetime.now(timezone.utc)

            # `html` se inicializa AQUÍ, antes de las ramas: solo una de
            # ellas lo asigna, y leerlo más abajo sin esto daría NameError
            # justo en el camino de Mercado Libre (que no descarga HTML).
            html = None
            if url_compartida:
                # No se pide la página por cada producto que la comparte
                # — se usa/guarda una sola vez y se reutiliza el mismo
                # resultado solo para el registro histórico, nunca para
                # atribuir precio.
                if url not in cache_por_url:  # noqa: SIM401 — se guarda tupla, no valor simple
                    html, error = obtener_html(url)
                    precio_pagina, metodo_pagina = (None, None)
                    if html is not None:
                        precio_pagina, metodo_pagina = extraer_precio(html)
                    cache_por_url[url] = (precio_pagina, metodo_pagina, error)
                precio_nuevo, metodo, error = None, None, (
                    "URL compartida con otros %d enlace(s) del catálogo — "
                    "no se puede saber a cuál SKU corresponde el precio de "
                    "la página, no se atribuye" % (conteo_url[url] - 1)
                )
                total_ambiguos += 1
            elif item_ml:
                # Mercado Libre por su API OFICIAL, no scrapeando: ML
                # bloquea el scraping, y evadir su protección va contra sus
                # términos y se rompe cada vez que la cambian. La API da el
                # mismo dato de forma estable y permitida — además del
                # precio de LISTA, con el que el descuento se puede afirmar
                # de verdad en vez de deducirlo comparando contra la
                # captura anterior.
                precio_nuevo, detalle_ml, error = precio_de_item(item_ml)
                metodo = "api_ml" if precio_nuevo is not None else None
            else:
                html, error = obtener_html(url)
                precio_nuevo, metodo = (None, None)
                if html is not None:
                    # Se lee el precio CON su moneda. Si la tienda publica
                    # en dólares o euros, no se descarta: se guarda tal
                    # cual y se convierte a pesos dejando registrado el
                    # tipo de cambio y la fecha. Lo único prohibido es
                    # suponer que un número sin moneda son pesos — así
                    # entraron USD 2,875 de una Grundfos como si fueran
                    # $2,875 MXN.
                    bruto, moneda_pag, metodo = extraer_precio_con_moneda(html, url)
                    # Hasta cuándo vale el precio, si la tienda lo publica
                    # (schema.org/Offer::priceValidUntil). Casi ninguna lo
                    # pone, y por eso el campo también se captura a mano.
                    vigencia = vigencia_de_oferta(html)
                    if bruto is None:
                        error = "no se encontró un precio reconocible en la página"
                    elif not moneda_pag:
                        precio_nuevo, metodo = None, None
                        error = ("la página no declara moneda y su dominio no la sugiere; "
                                 "no se atribuye precio para no suponer pesos")
                    else:
                        precio_original = bruto
                        moneda_enlace = moneda_pag
                        precio_nuevo, cambio, fecha_cambio = a_pesos(bruto, moneda_pag)
                        if precio_nuevo is None:
                            error = (f"precio {bruto} {moneda_pag} sin tipo de cambio disponible; "
                                     "se guarda en su moneda sin equivalente en pesos")

            # ── ¿Está agotado? ──────────────────────────────────────
            # El criterio 5 de catalogo/criterios.py: un modelo perfecto
            # que lleva tres visitas agotado no es una opción, es una
            # espera. Se marca en el producto para que el dictamen lo vea,
            # y se quita solo en cuanto vuelva a haber existencias.
            if html:
                bajo = html.lower()
                agotado = any(f in bajo for f in (
                    "agotado", "sin existencias", "no disponible",
                    "out of stock", "sold out", "temporalmente sin stock",
                ))
                # TRES visitas seguidas, no una. En una tienda esas
                # palabras salen por todos lados —productos relacionados
                # agotados, un "avísame cuando vuelva", el texto de un
                # filtro— y encontrarlas no prueba nada sobre ESTE
                # producto. La primera versión de esto marcó siete bombas
                # de golpe, incluidas tres que se acababan de confirmar
                # disponibles. Y marcar mal no es inocuo: el criterio 5
                # hace FALLAR a un producto sin existencias recurrentes.
                if agotado:
                    producto.visitas_agotado = (producto.visitas_agotado or 0) + 1
                    if producto.visitas_agotado >= VISITAS_PARA_MARCAR_AGOTADO \
                            and not producto.riesgo_stock:
                        producto.riesgo_stock = True
                        agotados.append(
                            f"{getattr(producto, 'clave', None) or producto.modelo} "
                            f"({enlace.tienda}, {producto.visitas_agotado} visitas)"
                        )
                else:
                    # Volvió a haber: la cuenta se reinicia y la marca se
                    # levanta. Dejarla puesta convertiría un aviso en una
                    # condena.
                    producto.visitas_agotado = 0
                    if producto.riesgo_stock and not (getattr(producto, "nota_stock", None)):
                        producto.riesgo_stock = False

            duracion_ms = int((datetime.now(timezone.utc) - inicio).total_seconds() * 1000)

            # El precio anterior es el DE ESTA TIENDA, no el del producto:
            # comparar el precio de Amazon contra el precio más barato del
            # producto (que puede venir de otra tienda) inventaría
            # "descuentos" que en realidad son solo la diferencia normal
            # entre dos comercios.
            precio_anterior = float(enlace.precio_mxn) if enlace.precio_mxn is not None else None
            # Solo 'jsonld'/'meta' (datos estructurados publicados por la
            # propia tienda) son confiables para marcar un descuento —
            # 'texto' (regex sobre HTML visible) puede capturar cifras
            # que no son el precio del producto (p. ej. un aviso de envío
            # gratis) y NUNCA debe disparar una alerta de descuento sola.
            # Tampoco 'jsonld'/'meta' son infalibles: una prueba real
            # capturó un `itemprop="price"` de un elemento equivocado de
            # la página (no el precio del producto). Como filtro de
            # sensatez adicional: una caída >50% en un solo día es más
            # probable que sea un error de extracción que un descuento
            # real — se guarda el precio para referencia pero no se
            # marca como descuento.
            # ── Descuento: SOLO lo que la tienda publica como tal ───────
            #
            # Antes esto comparaba el precio de hoy contra EL QUE NOSOTROS
            # teníamos guardado y llamaba "descuento" a la diferencia. No lo
            # es: eso es que cambió el precio, o que la captura anterior
            # estaba mal. Dejó un caso real de libro — una AQUA PAK con
            # "−31.51 %" porque nuestro registro decía $8,799 y la página
            # cobraba $6,026, cuando la tienda anunciaba 21 % sobre un precio
            # de lista de $7,653. Ni el porcentaje ni la referencia eran de
            # la tienda; los habíamos inventado nosotros.
            #
            # Ahora un descuento existe si —y solo si— la tienda publica un
            # precio de lista por encima del vigente. Si no lo publica, no
            # hay oferta, aunque el precio haya bajado: la bajada se guarda
            # igual en el historial, que es donde pertenece.
            descuento_detectado = False
            descuento_pct = None
            precio_lista_pub = None
            metodo_lista = None

            if precio_nuevo is not None and detalle_ml and detalle_ml.get("precio_lista_mxn"):
                # Mercado Libre lo entrega por API junto al precio vigente:
                # el caso más sólido, la tienda afirmándolo hoy.
                if detalle_ml["precio_lista_mxn"] > precio_nuevo:
                    precio_lista_pub = float(detalle_ml["precio_lista_mxn"])
                    metodo_lista = "api_ml"
            elif precio_nuevo is not None and html is not None:
                precio_lista_pub, metodo_lista = precio_de_lista(html, precio_nuevo)

            if precio_lista_pub:
                descuento_detectado = True
                descuento_pct = round((1 - precio_nuevo / precio_lista_pub) * 100, 2)
                # El "precio anterior" del historial pasa a ser el de LISTA,
                # no nuestra captura de ayer: es contra lo que se mide la
                # oferta y es lo que hay que poder enseñar como tachado.
                precio_anterior = precio_lista_pub

            # `error` dobla como nota general: cuando exito=True normalmente
            # es None, salvo el caso de caída de precio implausible de
            # arriba, que sí queremos conservar aunque el precio se haya
            # extraído "con éxito" — es información, no un fallo de red.
            registro = HistorialPrecio(
                tipo_producto=tipo_producto,
                producto_id=producto.id,
                # De qué enlace concreto es la captura. Sin esto, un
                # producto con cinco tiendas dejaba un historial en el que
                # no se sabía cuál de ellas había bajado de precio.
                enlace_id=enlace.id,
                origen="rutina",
                descuento_vigente_hasta=enlace.descuento_vigente_hasta,
                tienda=enlace.tienda,
                url=url,
                precio_mxn=precio_nuevo,
                precio_anterior_mxn=precio_anterior,
                metodo_extraccion=metodo,
                descuento_detectado=descuento_detectado,
                descuento_pct=descuento_pct,
                exito=precio_nuevo is not None,
                error=error if precio_nuevo is None or error else None,
                duracion_ms=duracion_ms,
            )
            db.session.add(registro)

            # El precio verificado se guarda EN EL ENLACE — es lo que hace
            # que la comparación entre tiendas del catálogo sea un dato
            # real y no una captura manual que envejece.
            # LO QUE ESCRIBE UNA PERSONA MANDA.
            #
            # Un enlace de origen 'manual' lo capturó alguien —muchas veces
            # confirmando el precio por teléfono con el distribuidor, que es
            # más fiable que lo que diga una página—. La rutina NO lo
            # sobrescribe: anota lo que vio en `precio_observado_*` para que
            # se pueda enseñar "la tienda ahora marca $X" y que una persona
            # decida. El historial (`historial_precio`) se guarda igual, así
            # que la lectura no se pierde.
            #
            # Antes la corrida machacaba cualquier enlace y un precio
            # confirmado a mano desaparecía sin que nadie se enterara.
            # ── De quién es el descuento ────────────────────────────────
            # La regla "lo que escribe una persona manda" protege el PRECIO,
            # que muchas veces se confirmó por teléfono. Un descuento
            # PUBLICADO por la tienda es otra cosa: es un hecho de la tienda,
            # no una captura humana, y dejarlo congelado haría que una oferta
            # terminada siguiera anunciándose para siempre en un enlace
            # manual.
            #
            # Se distingue por `descuento_metodo`: si lo puso la rutina
            # (shopify/jsonld_lista/meta_lista/api_ml) puede actualizarlo y
            # darlo por terminado; si está vacío o lo escribió una persona,
            # no se toca.
            _METODOS_RUTINA = {"shopify", "jsonld_lista", "meta_lista", "api_ml"}
            descuento_es_de_la_rutina = enlace.descuento_metodo in _METODOS_RUTINA

            def _aplicar_descuento():
                """Escribe (o cierra) el descuento del enlace. Se llama desde
                las dos ramas — manual y automática — porque la propiedad del
                descuento no depende del origen del precio."""
                if descuento_detectado:
                    enlace.descuento_pct = descuento_pct
                    enlace.descuento_precio_antes_mxn = precio_lista_pub
                    enlace.descuento_metodo = metodo_lista
                    enlace.descuento_termino_en = None
                    if vigencia:
                        try:
                            enlace.descuento_vigente_hasta = date.fromisoformat(vigencia)
                        except ValueError:
                            # Fecha en formato que no se entiende: mejor sin
                            # vigencia que con una inventada.
                            pass
                elif enlace.descuento_pct is not None and descuento_es_de_la_rutina:
                    # SE ACABÓ: la tienda ya no publica precio de lista.
                    # No se borra el porcentaje —se marca CUÁNDO terminó— así
                    # el técnico ve "tuvo 21 % hasta el 3 de septiembre" en vez
                    # de un campo vacío, y `descuento_vigente()` ya devuelve
                    # False, así que deja de anunciarse como oferta viva.
                    enlace.descuento_termino_en = date.today()
                    logger.info(
                        "Descuento TERMINADO: %s#%s (%s) tenía %s%% y la tienda ya no "
                        "publica precio de lista",
                        tipo_producto, producto.id, enlace.tienda, enlace.descuento_pct,
                    )
                    db.session.add(HistorialPrecio(
                        tipo_producto=tipo_producto, producto_id=producto.id,
                        enlace_id=enlace.id, tienda=enlace.tienda, url=url,
                        precio_mxn=precio_nuevo,
                        precio_anterior_mxn=enlace.descuento_precio_antes_mxn,
                        descuento_detectado=False,
                        descuento_pct=enlace.descuento_pct,
                        origen="rutina", exito=True,
                        error="fin de la promoción: la tienda dejó de publicar precio de lista",
                    ))

            if precio_nuevo is not None and enlace.origen == "manual":
                _aplicar_descuento()
                if enlace.precio_mxn is None:
                    # Enlace manual SIN precio: aquí no hay nada que
                    # respetar, así que se rellena. Es ayuda, no pisar.
                    enlace.precio_mxn = precio_nuevo
                    enlace.moneda = moneda_enlace
                    enlace.precio_original = precio_original if precio_original is not None else precio_nuevo
                    enlace.tipo_cambio = cambio if cambio is not None else 1.0
                    enlace.tipo_cambio_fecha = fecha_cambio
                    enlace.precio_verificado_en = datetime.now(timezone.utc)
                    # Se rellenó un precio que faltaba: el más barato del
                    # producto pudo cambiar, hay que recalcularlo.
                    tocados[(tipo_producto, producto.id)] = producto
                else:
                    enlace.precio_observado_mxn = precio_nuevo
                    enlace.precio_observado_en = datetime.now(timezone.utc)
                    if abs(float(enlace.precio_mxn) - precio_nuevo) > 0.01:
                        logger.info(
                            "Enlace manual %s#%s (%s): la tienda marca $%.2f y el catálogo tiene $%.2f "
                            "— NO se sobrescribe, queda como sugerencia",
                            tipo_producto, producto.id, enlace.tienda,
                            precio_nuevo, float(enlace.precio_mxn),
                        )
            elif precio_nuevo is not None:
                enlace.precio_mxn = precio_nuevo
                enlace.moneda = moneda_enlace
                enlace.precio_original = precio_original if precio_original is not None else precio_nuevo
                enlace.tipo_cambio = cambio if cambio is not None else 1.0
                enlace.tipo_cambio_fecha = fecha_cambio
                enlace.precio_verificado_en = datetime.now(timezone.utc)
                _aplicar_descuento()
                tocados[(tipo_producto, producto.id)] = producto

            db.session.commit()

            if precio_nuevo is not None:
                total_ok += 1
                if descuento_detectado:
                    total_descuentos += 1
                    logger.info(
                        "Descuento publicado: %s#%s de lista $%.2f a $%.2f (%s%%, %s, método=%s)",
                        tipo_producto, producto.id, precio_anterior, precio_nuevo,
                        descuento_pct, enlace.tienda, metodo_lista,
                    )
            else:
                total_fallo += 1
                logger.info(
                    "Verificación de precio fallida: %s#%s (%s) — %s",
                    tipo_producto, producto.id, enlace.tienda, error,
                )

        # El `precio_mxn` del producto es un derivado: el más barato de sus
        # enlaces activos. Se recalcula al final (no dentro del bucle) para
        # que un producto con 3 tiendas se actualice UNA vez, ya con las
        # tres verificadas.
        for (tipo_producto, _pid), producto in tocados.items():
            # Solo los que CONSTAN en pesos. Un enlace en dólares guarda
            # el número SIN convertir en `precio_mxn` (36.00 USD del riel
            # Aluminex), así que ganaba este `min` por ser el más chico y
            # se publicaba como precio del producto — de ahí bajaba al
            # presupuesto. Ver `enlace_en_pesos` en catalogo/models.py.
            # Y sin fichas de otra página ni lecturas atípicas: ver
            # `precios_confiables` en catalogo/models.py.
            precios = precios_confiables(enlaces_de(tipo_producto, producto.id))
            if precios and producto.precio_mxn != min(precios):
                logger.info(
                    "Precio de referencia actualizado: %s#%s $%s -> $%s (el más barato de %d tienda(s))",
                    tipo_producto, producto.id, producto.precio_mxn, min(precios), len(precios),
                )
                producto.precio_mxn = min(precios)
        db.session.commit()

        # Productos sin una sola tienda que surta la península. El criterio
        # 1 dice que el catálogo existe para decirle a alguien DÓNDE
        # comprar; uno que solo se consigue en Sevilla no cumple eso, por
        # buenas que sean sus especificaciones.
        sin_cobertura = [
            f"{tipo}#{p.id}"
            for tipo, Modelo in modelos
            for p in Modelo.query.filter(
                Modelo.activo.is_(True), Modelo.deleted_at.is_(None)).all()
            if not any(e.envia_peninsula for e in enlaces_de(tipo, p.id))
        ]

        db.session.commit()
        duracion_total_s = (datetime.now(timezone.utc) - inicio_total).total_seconds()
        logger.info(
            "verificar_precios_catalogo terminó en %.1fs — %s ok, %s fallidos "
            "(%s por URL ambigua), %s descuentos, %s enlaces que no son ficha, "
            "%s agotados, %s sin cobertura en la península",
            duracion_total_s, total_ok, total_fallo, total_ambiguos,
            total_descuentos, len(sin_ficha), len(agotados), len(sin_cobertura),
        )
        if sin_ficha:
            logger.warning(
                "Enlaces que no llevan al producto (no se pudo verificar su "
                "precio): %s", "; ".join(sin_ficha[:20]),
            )
        if agotados:
            logger.warning("Marcados sin existencias: %s", "; ".join(agotados[:20]))
        return {
            "duracion_s": duracion_total_s,
            "ok": total_ok,
            "fallidos": total_fallo,
            "ambiguos_url_compartida": total_ambiguos,
            "descuentos": total_descuentos,
            # Lo que el bot no pudo hacer, y por qué. Un resumen que solo
            # cuenta los éxitos deja el catálogo pudriéndose en silencio.
            "enlaces_sin_ficha": sin_ficha,
            "agotados": agotados,
            "sin_cobertura_peninsula": sin_cobertura,
        }
@celery_app.task(name="verificar_candidatos_pendientes")
def verificar_candidatos_pendientes(ids: list[int] | None = None):
    """Vuelve a comprobar los candidatos 'pendiente': ¿el link sigue vivo?
    ¿cambió el precio? ¿la tienda anuncia un descuento?

    `descubrir_productos_candidatos` solo comprueba una URL UNA vez, al
    momento de encontrarla — igual que pasaba con `EnlaceProducto` antes de
    que existiera `verificar_precios_catalogo`. Reportado tal cual: "veo
    muchos que tienen el link, pero está muerto, de dónde sacaste la info si
    el link está caído". La tienda pudo cerrar meses después de que el bot
    lo encontró; sin esta tarea, nadie se entera hasta que alguien hace clic
    a mano.

    Mismas funciones de extracción que ya usa `verificar_precios_catalogo`
    — no hay mecanismo nuevo que inventar, solo aplicarlo también aquí.

    NO auto-descarta nada: un humano ya tiene este candidato en su cola de
    revisión. Un enlace que dejó de responder se marca (`enlace_activo =
    False`) para que se vea en la lista, no para que desaparezca solo.

    Solo candidatos 'pendiente' — los aprobados ya los cubre
    `verificar_precios_catalogo` (se volvieron `EnlaceProducto`), y los
    descartados no le importan a nadie. Semanal, no diaria: un link no se
    cae de un día para otro, y cada corrida es tráfico de salida contra
    sitios de terceros.
    """
    app = create_app()
    with app.app_context():
        from app.catalogo.models import ProductoCandidato, registrar_evento_candidato
        from app.scraping.cliente import obtener_html
        from app.scraping.divisas import a_pesos
        from app.scraping.extractor import (
            extraer_precio_con_moneda, precio_de_lista, puntaje_pagina_producto,
            vigencia_de_oferta, clasificar_fuente,
        )

        inicio_total = datetime.now(timezone.utc)
        # Tope por corrida — mismo espíritu que `LIMITE_POR_TIPO` en
        # busqueda_abierta.py: los candidatos con verificación más antigua
        # (o nunca verificados, `enlace_verificado_en IS NULL` primero) se
        # atienden antes, así que con el tiempo la tarea alcanza a todos en
        # vez de repetir siempre los mismos primeros de la lista.
        TOPE_POR_CORRIDA = 80
        # `ids`: solo esos (para releer a demanda o por tandas), sin el tope por corrida.
        consulta = ProductoCandidato.query.filter_by(estado="pendiente")
        if ids:
            candidatos = consulta.filter(ProductoCandidato.id.in_(ids)).all()
        else:
            candidatos = (consulta
                          .order_by(ProductoCandidato.enlace_verificado_en.asc().nulls_first())
                          .limit(TOPE_POR_CORRIDA)
                          .all())

        total_vivos = 0
        total_muertos = 0
        total_descuentos = 0
        total_precios = 0
        nuevos_muertos: list[str] = []

        def _verificar_url(url: str) -> dict:
            """Re-fetch de una URL — misma extracción que usa
            `verificar_precios_catalogo`, pero devuelta como dict porque
            aquí se llama tanto para el origen del candidato como para cada
            fuente de `fuentes_adicionales`."""
            if (url or "").lower().split("?")[0].endswith(".pdf"):
                # Un PDF no es HTML: con el tope de HTML (15 MB) un catálogo grande salía «muerto».
                from app.scraping.cliente import obtener_bytes
                crudo, error = obtener_bytes(url)
                if crudo is None:
                    return {"activo": False, "error": error}
                return {"activo": True, "puntaje": 0, "precio_mxn": None, "tipo_fuente": "ficha_pdf"}
            html, error = obtener_html(url)
            if not html:
                return {"activo": False, "error": error}
            puntaje = puntaje_pagina_producto(html, url)
            bruto, moneda_pag, _metodo = extraer_precio_con_moneda(html, url)
            precio_mxn = tipo_cambio = None
            if bruto is not None and moneda_pag:
                precio_mxn, tipo_cambio, _fecha = a_pesos(bruto, moneda_pag)
            precio_lista_pub, metodo_lista = (None, None)
            if precio_mxn is not None:
                precio_lista_pub, metodo_lista = precio_de_lista(html, precio_mxn)
            vigencia = vigencia_de_oferta(html) if precio_lista_pub else None
            return {
                "activo": True, "puntaje": puntaje, "precio_mxn": precio_mxn,
                "precio_original": bruto, "moneda": moneda_pag, "tipo_cambio": tipo_cambio,
                "tipo_fuente": clasificar_fuente(url, html, bruto),
                "precio_lista_pub": precio_lista_pub, "metodo_lista": metodo_lista,
                "vigencia": vigencia,
            }

        for candidato in candidatos:
            # Se guarda ANTES de sobreescribir — el historial de eventos
            # (`registrar_evento_candidato`) solo tiene sentido para
            # TRANSICIONES ("pasó de vivo a muerto"), no para repetir "sigue
            # muerto" cada semana que la tarea lo revisita.
            activo_antes = candidato.enlace_activo
            tenia_descuento_antes = candidato.descuento_pct is not None

            try:
                resultado = _verificar_url(candidato.url)
            except Exception:  # noqa: BLE001
                # Una página rara (en prod, un atributo que BeautifulSoup+lxml no sabe leer) tumbaba la
                # corrida ENTERA y la verificación semanal nunca pasaba de ahí. Se anota y se sigue.
                logger.warning("No se pudo verificar el candidato #%s: %s", candidato.id, candidato.url, exc_info=True)
                db.session.rollback()
                candidato.enlace_verificado_en = datetime.now(timezone.utc)
                db.session.commit()
                continue
            candidato.enlace_verificado_en = datetime.now(timezone.utc)
            candidato.enlace_activo = resultado["activo"]

            if not resultado["activo"]:
                total_muertos += 1
                nuevos_muertos.append(f"{candidato.tipo_producto}#{candidato.id}: {candidato.url}")
                logger.info(
                    "Candidato #%s (%s) enlace muerto: %s — %s",
                    candidato.id, candidato.tipo_producto, candidato.url, resultado.get("error"),
                )
                if activo_antes is not False:
                    registrar_evento_candidato(
                        candidato.id, "enlace_muerto",
                        f"El enlace de origen dejó de responder: {resultado.get('error') or 'sin detalle'}",
                    )
            else:
                total_vivos += 1
                if resultado.get("tipo_fuente"):
                    candidato.tipo_fuente = resultado["tipo_fuente"]
                # Los que ya eran un PDF antes de que su enlace contara como documento.
                if candidato.tipo_fuente == "ficha_pdf":
                    _registrar_documentos(candidato, _extraer_documentos(
                        {"url": candidato.url, "titulo_pagina": candidato.titulo_pagina}))
                # Antes solo se miraba si seguía vivo y si había descuento: un candidato que
                # llegó sin precio se quedaba sin él aunque la página ya lo mostrara (en prod,
                # 312 de 716 pendientes; en una muestra de 30, la mitad tenía precio legible).
                if candidato.precio_mxn is None and resultado.get("precio_mxn"):
                    candidato.precio_mxn = resultado["precio_mxn"]
                    candidato.precio_original = resultado.get("precio_original")
                    candidato.moneda = resultado.get("moneda")
                    candidato.tipo_cambio = resultado.get("tipo_cambio")
                    total_precios += 1
                    registrar_evento_candidato(candidato.id, "precio_actualizado",
                                               f"Se encontró el precio en la página: ${resultado['precio_mxn']:,.2f}.")
                if activo_antes is False:
                    registrar_evento_candidato(candidato.id, "enlace_recuperado",
                                                "El enlace de origen volvió a responder.")
                if resultado.get("puntaje", 0) < 2:
                    logger.info(
                        "Candidato #%s (%s) sigue vivo pero ya no parece ficha de "
                        "producto (puntaje %s): %s",
                        candidato.id, candidato.tipo_producto, resultado["puntaje"], candidato.url,
                    )
                if resultado.get("precio_lista_pub"):
                    candidato.descuento_precio_antes_mxn = resultado["precio_lista_pub"]
                    candidato.descuento_metodo = resultado["metodo_lista"]
                    candidato.descuento_pct = round(
                        (1 - resultado["precio_mxn"] / resultado["precio_lista_pub"]) * 100, 2)
                    if resultado.get("vigencia"):
                        try:
                            candidato.descuento_vigente_hasta = date.fromisoformat(resultado["vigencia"])
                        except ValueError:
                            pass
                    total_descuentos += 1
                    logger.info(
                        "Descuento publicado en candidato #%s (%s): de $%.2f a $%.2f (%s%%, %s)",
                        candidato.id, candidato.tipo_producto, resultado["precio_lista_pub"],
                        resultado["precio_mxn"], candidato.descuento_pct, resultado["metodo_lista"],
                    )
                    if not tenia_descuento_antes:
                        registrar_evento_candidato(
                            candidato.id, "descuento_detectado",
                            f"{candidato.tienda}: de ${resultado['precio_lista_pub']:.2f} a "
                            f"${resultado['precio_mxn']:.2f} ({candidato.descuento_pct}%).",
                        )

            # Cada fuente activa (no borrada por un humano) se re-verifica
            # igual — es la misma promesa que el origen: si se enseña un
            # link, tiene que seguir llevando a algún lado.
            fuentes = candidato.fuentes_adicionales or []
            cambiaron_fuentes = False
            for fuente in fuentes:
                if fuente.get("activo") is False:
                    continue
                try:
                    resultado_fuente = _verificar_url(fuente.get("url") or "")
                except Exception:  # noqa: BLE001 — misma razón que arriba
                    logger.warning("No se pudo verificar una fuente de #%s", candidato.id, exc_info=True)
                    continue
                fuente["verificado_en"] = datetime.now(timezone.utc).isoformat()
                if resultado_fuente["activo"]:
                    fuente.pop("enlace_muerto_en", None)
                else:
                    fuente["enlace_muerto_en"] = date.today().isoformat()
                cambiaron_fuentes = True
            if cambiaron_fuentes:
                # JSONB: hay que reasignar la lista entera para que
                # SQLAlchemy detecte el cambio (mismo patrón que los
                # endpoints de enlaces en catalogo/routes.py).
                candidato.fuentes_adicionales = fuentes

            db.session.commit()
            _encolar_documentos(candidato)

        duracion_total_s = (datetime.now(timezone.utc) - inicio_total).total_seconds()
        logger.info(
            "verificar_candidatos_pendientes terminó en %.1fs — %s de %s vivos, "
            "%s muertos, %s descuentos detectados, %s precios encontrados",
            duracion_total_s, total_vivos, len(candidatos), total_muertos, total_descuentos, total_precios,
        )
        if nuevos_muertos:
            logger.warning("Candidatos con enlace muerto: %s", "; ".join(nuevos_muertos[:20]))
        return {
            "duracion_s": duracion_total_s,
            "revisados": len(candidatos),
            "vivos": total_vivos,
            "muertos": total_muertos,
            "descuentos": total_descuentos,
            "precios": total_precios,
        }


# Configuración de Celery Beat — horarios en hora de Mérida/Yucatán
# (celery_app.conf.timezone = "America/Merida", arriba). Antes no había
# timezone configurada y Celery evaluaba estos crontab en UTC (el
# contenedor Docker corre en UTC por defecto) — "03:00" terminaba siendo
# las 21:00 del día anterior en Yucatán, no las 3 AM que sugiere el número.
celery_app.conf.beat_schedule = {
    "verificacion-climatica-mensual": {
        "task": "sync_climatology_nasa_power",
        "schedule": crontab(minute=0, hour=0, day_of_month='1'), # El día 1 de cada mes, medianoche hora de Mérida
    },
    "purga-token-blocklist-diaria": {
        "task": "purgar_token_blocklist",
        "schedule": crontab(minute=0, hour=3),  # cada día 03:00 hora de Mérida
    },
    "purga-diagnostico-cliente-diaria": {
        "task": "purgar_diagnostico_cliente",
        "schedule": crontab(minute=30, hour=3),  # cada día 03:30 hora de Mérida
    },
    # A la misma hora tranquila: no corre prisa, nadie espera por esto y
    # una sesión de invitado que sobreviva unas horas de más no molesta a
    # nadie. Lo que importa es que no sobrevivan meses.
    "caducar-invitados-diaria": {
        "task": "caducar_invitados",
        "schedule": crontab(minute=15, hour=3),  # cada día 03:15 hora de Mérida
    },
    # Aparte de caducar (que solo desactiva a los 30 días): esta BORRA a los
    # invitados que no dejaron parcela/proyecto/reporte, un día después de
    # creados. Son casi todos — sin esto la tabla crece sin freno.
    "purgar-invitados-vacios-diaria": {
        "task": "purgar_invitados_vacios",
        "schedule": crontab(minute=20, hour=3),  # cada día 03:20 hora de Mérida
    },
    "verificacion-precios-catalogo-diaria": {
        "task": "verificar_precios_catalogo",
        "schedule": crontab(minute=0, hour=5),  # cada día 05:00 hora de Mérida
    },
    # Semanal y no diaria: un producto no se descatalogá de un día para
    # otro, y cada corrida pide la ficha de cada producto a sitios de
    # terceros — hacerlo a diario sería molestarlos sin ganar nada.
    # Lunes 05:30, después de los precios para no solaparse.
    # Día 3 de cada mes a las 04:00. Barata: normalmente solo hace un HEAD y
    # se sale (ver el docstring de actualizar_denue). El día 3 y no el 1 por
    # si INEGI publica a principios de mes y tarda en propagar.
    "actualizacion-denue-mensual": {
        "task": "actualizar_denue",
        "schedule": crontab(minute=0, hour=4, day_of_month="3"),
    },
    # Cada diez minutos: es la escala a la que cambia lo que el panel
    # enseña. Nadie mira un panel esperando ver aparecer una fila, y
    # recalcular más seguido sería gastar por gusto (ver panel/resumen.py).
    "refresco-panel": {
        "task": "refrescar_panel",
        "schedule": crontab(minute="*/10"),
    },
    "validacion-fichas-catalogo-semanal": {
        "task": "validar_fichas_catalogo",
        "schedule": crontab(minute=30, hour=5, day_of_week=1),
    },
    # ── La búsqueda de tiendas, que existía y nunca corría ──────────────
    #
    # `buscar_tiendas_catalogo` estaba escrita, probada y fuera de esta
    # lista: sólo se podía lanzar a mano, así que en la práctica no se
    # lanzaba. Un producto que aparecía en una tienda nueva no lo sabía
    # nadie, y las referencias del documento envejecían solas.
    #
    # `solo_sin_enlaces=False` a propósito. Con el valor por defecto (True)
    # sólo mira productos con menos de dos tiendas, así que uno que ya
    # tiene dos nunca descubre la tercera — y encontrar más tiendas del
    # mismo producto es justo para lo que sirve esta tarea.
    #
    # Domingo 06:00, después de precios (05:00 diario) y de fichas (lunes
    # 05:30) para no solaparse. Semanal y no diaria por lo mismo que la
    # validación de fichas: cada corrida pide páginas a sitios de terceros,
    # y un producto no cambia de tienda de un día para otro.
    # Justo después de la verificación de precios de las 05:00: si algo se
    # movió, que el aviso esté puesto antes de que nadie abra la aplicación.
    "revision-costos-proyectos-diaria": {
        "task": "revisar_costos_de_proyectos",
        "schedule": crontab(minute=30, hour=5),
    },
    "busqueda-tiendas-semanal": {
        "task": "buscar_tiendas_catalogo",
        "schedule": crontab(minute=0, hour=6, day_of_week=0),
        "kwargs": {"solo_sin_enlaces": False},
    },
    # Semanal, justo después de la búsqueda de tiendas (06:00 el mismo
    # domingo) para no competir por los 2 vCPU del servidor con ella a la
    # vez — mismo criterio de secuenciar tareas semanales que el resto de
    # este bloque. Un candidato 'pendiente' puede llevar meses sin que
    # nadie lo revise; sin esto, su link nunca se vuelve a comprobar desde
    # el día en que el bot lo encontró.
    "verificacion-candidatos-semanal": {
        "task": "verificar_candidatos_pendientes",
        "schedule": crontab(minute=30, hour=6, day_of_week=0),
    },
    # Mensual y no semanal como la de arriba: esta busca en TODA la web
    # (ddgs), no solo en las tiendas ya conocidas — más lenta y más ruido
    # que filtrar. Un modelo nuevo de bomba/panel/controlador no aparece
    # en el mercado todas las semanas. Día 1, 07:00 — después de la
    # actualización climática (00:00, el mismo día) para no competir por
    # los 2 vCPU del servidor con ella a la vez.
    "descubrimiento-candidatos-mensual": {
        "task": "descubrir_productos_candidatos",
        "schedule": crontab(minute=0, hour=7, day_of_month="1"),
    },
    # Cada cinco minutos: la mitad del plazo que considera colgado un
    # documento, para que ninguno espere mucho más de ese plazo. Es barata
    # —una consulta indexada por estado que casi siempre devuelve cero— y lo
    # que evita es que un fallo se quede callado durante días.
    "rescate-reportes-colgados": {
        "task": "rescatar_reportes_colgados",
        "schedule": crontab(minute="*/5"),
    },
}


def _emisores_sin_presion(leer_pagina=None) -> tuple[int, int]:
    """Emisores ACTIVOS sin presión de operación: se captura de su ficha si
    el extractor la reconoce; si no, se DESACTIVAN con la nota de por qué.

    La presión del emisor (`catalogo.tuberia.presion_operacion_m`) es lo
    que fija la bomba. Un gotero o aspersor activo sin ese dato no puede
    proponerse, y dejarlo activo era un fallo silencioso: el dimensionador
    lo apartaba con un aviso que nadie leía. Queda en el catálogo, visible,
    y vuelve a activarse en cuanto alguien capture la presión (el
    formulario ya no deja activarlo sin ella). Corre dentro de
    `validar_fichas_catalogo` cada semana; `leer_pagina` se inyecta en las
    pruebas para no tocar la red.

    Devuelve (capturados, desactivados).
    """
    from app.catalogo.models import Tuberia
    from app.scraping.extraccion_specs import presion_operacion_de_texto
    leer = leer_pagina or _texto_de_pagina
    capturados = apagados = 0
    for emisor in Tuberia.query.filter(
            Tuberia.material.in_(("cinta_goteo", "aspersor")), Tuberia.activo.is_(True),
            Tuberia.deleted_at.is_(None), Tuberia.presion_operacion_m.is_(None)).all():
        url = emisor.ficha_tecnica_url or (emisor.specs_fuente if str(emisor.specs_fuente or "").startswith("http") else None)
        texto = ""
        if url:
            try:
                texto = leer(url) or ""
            except Exception:   # noqa: BLE001 — sin ficha legible: se trata como sin dato
                texto = ""
        presion = presion_operacion_de_texto(texto) if texto else None
        hoy = datetime.now(timezone.utc).date()
        if presion is not None:
            emisor.presion_operacion_m = presion
            emisor.specs_fuente = ((emisor.specs_fuente or "") + f" Presión de operación {presion} m.c.a. leída de la ficha ({hoy}).")[:500]
            capturados += 1
            logger.info("Emisor %s '%s': presión de operación %.2f m leída de su ficha", emisor.id, emisor.modelo, presion)
            continue
        emisor.activo = False
        emisor.specs_fuente = ((emisor.specs_fuente or "") + f" DESACTIVADO {hoy}: sin presión de operación en la ficha; capturarla para reactivar.")[:500]
        apagados += 1
        logger.warning("Emisor %s '%s' desactivado: sin presión de operación en su ficha", emisor.id, emisor.modelo)
    if capturados or apagados:
        db.session.commit()
    return capturados, apagados


def _texto_de_pagina(url: str) -> str | None:
    """El texto legible de una ficha, sea PDF o HTML — el mismo camino que
    recorre `validar_fichas_catalogo` producto a producto, en una función
    para poder pedirlo suelto."""
    from app.scraping.cliente import obtener_bytes, obtener_html
    if url.lower().split("?")[0].endswith(".pdf"):
        crudo, _ = obtener_bytes(url)
        return _texto_de_pdf(crudo) if crudo is not None else None
    html, _ = obtener_html(url)
    if html is None:
        return None
    from bs4 import BeautifulSoup
    return BeautifulSoup(html, "html.parser").get_text(" ", strip=True)


def _texto_de_pdf(crudo: bytes) -> str | None:
    """Texto de una ficha técnica en PDF, o None si no se pudo leer o no hay
    texto real (escaneado, cifrado, corrupto). Recibe BYTES, no texto: ver
    `scraping.cliente.obtener_bytes`. La lectura vive en `scraping/pdf.py`."""
    from app.scraping.pdf import texto_legible_de_pdf
    return texto_legible_de_pdf(crudo)


@celery_app.task(name="validar_fichas_catalogo", soft_time_limit=10800, time_limit=11100)  # 3 h holgadas; lee PDFs
def validar_fichas_catalogo():
    """Comprueba que lo que dice el catálogo siga siendo cierto — no solo el
    precio, sino el producto.

    Qué revisa, por cada producto con `ficha_tecnica_url` o `specs_fuente`:
      · Que la página siga existiendo. Un 404/410 en la ficha oficial del
        fabricante es la señal más clara de que el modelo se descatalogó.
      · Que el MODELO siga apareciendo en ella. Un distribuidor que
        reemplaza una generación por otra deja la URL viva pero con otro
        producto — y el catálogo se quedaría recomendando algo que ya no
        está en esa página.
      · Señales explícitas de fin de vida ("descontinuado", "agotado",
        "producto no disponible").

    Qué NO hace: sobrescribir especificaciones con lo que lea de la página.
    Extraer specs de HTML arbitrario es justo lo que ya falló con los
    precios (el extractor llegó a tomar el "$1,000" de un aviso de envío
    gratis). Aquí se MARCA lo dudoso y se deja el dato como está, para que
    una persona decida — sobrescribir a ciegas corrompería el catálogo sin
    que nadie se entere.

    `descontinuado` solo se activa solo con la señal fuerte (404/410 en la
    ficha del FABRICANTE). Lo demás queda en el log para revisión.
    """
    app = create_app()
    with app.app_context():
        from app.catalogo.models import Bomba, PanelSolar, Controlador, Tuberia
        from app.scraping.cliente import obtener_bytes, obtener_html

        SEÑALES_FIN = (
            "descontinuado", "discontinued", "producto no disponible",
            "ya no está disponible", "fuera de línea", "end of life",
        )

        inicio_total = datetime.now(timezone.utc)
        revisados = 0
        marcados = 0
        sospechosos = 0
        sin_ficha = 0

        for tipo_producto, Modelo in (("bomba", Bomba), ("panel_solar", PanelSolar),
                                      ("controlador", Controlador), ("tuberia", Tuberia)):
            productos = Modelo.query.filter(
                Modelo.deleted_at.is_(None),
                Modelo.descontinuado.is_(False),
            ).all()
            for producto in productos:
                url = producto.ficha_tecnica_url or producto.specs_fuente
                if not url:
                    sin_ficha += 1
                    continue

                revisados += 1
                # Las fichas técnicas son PDFs y hay que bajarlas como
                # binario; una página de producto normal, como texto.
                es_pdf = url.lower().split("?")[0].endswith(".pdf")
                if es_pdf:
                    crudo, error = obtener_bytes(url)
                    html = _texto_de_pdf(crudo) if crudo is not None else None
                    if crudo is not None and html is None:
                        logger.info(
                            "No se pudo leer el PDF de %s#%s (%s) — se deja sin validar",
                            tipo_producto, producto.id, producto.modelo,
                        )
                        continue
                else:
                    html, error = obtener_html(url)

                if html is None:
                    # Solo un 404/410 sobre la ficha del fabricante se toma
                    # como "ya no existe". Un timeout o un bloqueo anti-bot
                    # dicen algo del servidor, no del producto.
                    if error and ("404" in error or "410" in error) and producto.ficha_tecnica_url == url:
                        producto.descontinuado = True
                        producto.specs_verificadas_en = datetime.now(timezone.utc)
                        marcados += 1
                        logger.info(
                            "Descontinuado por ficha inexistente: %s#%s %s — %s",
                            tipo_producto, producto.id, producto.modelo, error,
                        )
                    else:
                        logger.info(
                            "No se pudo validar %s#%s (%s) — %s",
                            tipo_producto, producto.id, producto.modelo, error,
                        )
                    continue

                texto = html.lower()
                modelo = (producto.modelo or "").lower().strip()
                # Se compara contra el modelo sin separadores: las fichas
                # escriben "TSM-NE19R" y el catálogo a veces "TSM NE19R".
                compacto = "".join(c for c in modelo if c.isalnum())
                texto_compacto = "".join(c for c in texto if c.isalnum())
                modelo_presente = bool(compacto) and compacto in texto_compacto
                fin_de_vida = next((s for s in SEÑALES_FIN if s in texto), None)

                producto.specs_verificadas_en = datetime.now(timezone.utc)
                if not modelo_presente or fin_de_vida:
                    sospechosos += 1
                    logger.info(
                        "Revisar %s#%s '%s': %s (%s)",
                        tipo_producto, producto.id, producto.modelo,
                        "el modelo ya no aparece en su ficha" if not modelo_presente
                        else f"la página dice '{fin_de_vida}'",
                        url,
                    )
                db.session.commit()

        capturados_presion, apagados_sin_presion = _emisores_sin_presion()

        duracion = (datetime.now(timezone.utc) - inicio_total).total_seconds()
        logger.info(
            "validar_fichas_catalogo terminó en %.1fs — %s revisados, %s marcados descontinuados, "
            "%s por revisar a mano, %s sin ficha registrada, %s emisores con presión capturada, "
            "%s emisores desactivados por no traerla",
            duracion, revisados, marcados, sospechosos, sin_ficha, capturados_presion, apagados_sin_presion,
        )
        return {
            "duracion_s": duracion,
            "revisados": revisados,
            "marcados_descontinuados": marcados,
            "por_revisar": sospechosos,
            "sin_ficha": sin_ficha,
            "emisores_presion_capturada": capturados_presion,
            "emisores_desactivados_sin_presion": apagados_sin_presion,
        }



def _señas_de_tuberia(t) -> list[str]:
    """Lo que identifica un tubo en una página de tienda.

    Ver `scraping/tiendas.py::confirma_tuberia` para por qué no sirve el
    modelo. El diámetro se busca en pulgadas porque así se anuncia en
    México, aunque en la base mande el interior en milímetros.
    """
    señas = []
    material = {"pvc": "pvc", "pead": "polietileno", "poliducto": "poliducto",
                "manguera": "manguera", "cinta_goteo": "cinta de goteo",
                "aspersor": "aspersor", "estructura": "estructura metálica"}
    if t.material:
        señas.append(material.get(t.material, t.material))
    # Los EMISORES no se identifican por diámetro y clase de presión sino
    # por lo que entregan: una cinta se pide por su separación de goteros
    # y su rollo, un aspersor por su alcance. Buscar "1/2 pulgadas RD-26"
    # de un aspersor no encontraría nada.
    if t.material in ("cinta_goteo", "aspersor"):
        if t.caudal_lph:
            señas.append(f"{float(t.caudal_lph):g} l/h")
        if t.alcance_m and float(t.alcance_m) > 0:
            señas.append(f"{float(t.alcance_m):g} m")
        return señas
    if t.diametro_nominal_pulg is not None:
        pulg = float(t.diametro_nominal_pulg)
        # 1.25 se anuncia como "1 1/4", no como "1.25".
        entero, resto = int(pulg), pulg - int(pulg)
        fraccion = {0.25: " 1/4", 0.5: " 1/2", 0.75: " 3/4"}.get(round(resto, 2), "")
        señas.append(f"{entero}{fraccion}")
    if t.clase_presion:
        señas.append(t.clase_presion)
    return señas


# ── Helpers de descubrimiento, a nivel de módulo ─────────────────────────
#
# Vivían como funciones anidadas DENTRO de `descubrir_productos_candidatos`
# (la corrida mensual, las cinco categorías). Se sacan aquí para que
# `_descubrir_candidatos_nuevos` —la MISMA pasada, pero de una sola
# categoría a la vez— pueda usarlas también: el botón "Buscar" por
# categoría (ver catalogo/routes.py::buscar_candidatos_de_categoria) es
# justo eso, la pasada 1 de siempre pero con `tipos_producto=[tipo]` en
# vez de las cinco.


def _producto_relacionado_de_candidato(tipo_producto: str, candidato: dict) -> int | None:
    """¿El título de la página menciona el modelo de un producto que
    ya está en el catálogo? Coincidencia de TEXTO, no de significado
    — es una seña para el técnico, no un veredicto: sigue quedando en
    'pendiente' de todas formas."""
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
    from app.scraping.tiendas import _normalizar

    modelos_por_tipo = {
        "bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia,
    }
    texto = _normalizar(
        f"{candidato.get('titulo_pagina') or ''} {candidato.get('modelo') or ''}"
    )
    if not texto:
        return None
    Modelo = modelos_por_tipo.get(tipo_producto)
    if Modelo is None:
        return None
    for producto in Modelo.query.filter(Modelo.deleted_at.is_(None)).all():
        modelo_norm = _normalizar(producto.modelo or "")
        # Mínimo 4 caracteres: por debajo de eso cualquier modelo
        # corto ("V80", "S4") aparecería dentro de textos que no
        # tienen nada que ver, y el "posible duplicado" dejaría de
        # significar algo.
        if len(modelo_norm) >= 4 and modelo_norm in texto:
            return producto.id
    return None


def _completitud_candidato(c) -> int:
    """Cuántos de los datos que de verdad importan trae un candidato —
    sirve tanto para un dict recién encontrado como para una fila ya
    en la base. Más alto = más útil para decidir sin salir a la
    página. Se usa para reabrir un DESCARTADO: si una corrida
    posterior lo encuentra con más de esto que cuando se descartó, sí
    merece revisión otra vez."""
    val = (lambda campo: c.get(campo)) if isinstance(c, dict) else (lambda campo: getattr(c, campo, None))
    puntos = sum(1 for campo in ("marca", "modelo", "precio_mxn") if val(campo))
    puntos += len(val("specs_detectadas") or {})
    return puntos


def _candidato_hermano_de(tipo_producto: str, candidato: dict):
    """Un candidato PENDIENTE del mismo tipo que es el MISMO producto (no la
    misma URL) — encontrado en otra tienda, no uno nuevo.

    Antes exigía marca y modelo normalizados IDÉNTICOS, y el mismo producto
    escrito distinto en dos tiendas ("SP3000 1 HP" y "Bomba SP-3000 1HP")
    quedaba como dos candidatos. Ahora usa el mismo criterio que la búsqueda
    de más tiendas (`busqueda_abierta.coincide_producto`: misma marca y modelo
    con similitud suficiente) en AMBOS sentidos, para no fundir productos
    distintos que comparten marca ("SP3000" no es "SP4000")."""
    from app.catalogo.models import ProductoCandidato
    from app.scraping.busqueda_abierta import coincide_producto
    from app.scraping.tiendas import _normalizar

    marca = candidato.get("marca") or ""
    modelo = candidato.get("modelo") or ""
    if len(_normalizar(modelo)) < 4 or not _normalizar(marca):
        return None

    def texto(m, mod, titulo):
        return " ".join(p for p in (m, mod, titulo) if p)

    mio = texto(marca, modelo, candidato.get("titulo_pagina"))
    for c in ProductoCandidato.query.filter_by(
        tipo_producto=tipo_producto, estado="pendiente",
    ).all():
        if not _normalizar(c.marca or "") or len(_normalizar(c.modelo or "")) < 4:
            continue
        if (coincide_producto(marca, modelo, texto(c.marca, c.modelo, c.titulo_pagina))
                and coincide_producto(c.marca, c.modelo, mio)):
            return c
    return None


# Lo que una tienda extra conserva de su página (JSONB: solo tipos de JSON).
_CLAVES_DE_FUENTE = ("specs_detectadas", "marca", "modelo", "titulo_pagina",
                     "precio_original", "moneda", "tipo_cambio", "pais_origen",
                     "ficha_pdf_url", "documentos")


def _como_fuente_de(url_, tienda_, precio_, encontrado_en_, datos_=None):
    # `id` propio (no la URL): permite deshabilitar/eliminar una
    # fuente sin depender de que la URL sea única entre entradas, y
    # es lo que usan los endpoints de enlaces del candidato (ver
    # `_fuente_de` en catalogo/routes.py). `activo` en `True` porque
    # esto es lo que la rutina acaba de encontrar, todavía sin que
    # nadie la revise.
    import uuid as _uuid_local
    return {
        "id": _uuid_local.uuid4().hex,
        "url": url_, "tienda": tienda_,
        "precio_mxn": float(precio_) if precio_ is not None else None,
        "encontrado_en": encontrado_en_.isoformat() if hasattr(encontrado_en_, "isoformat") else encontrado_en_,
        "agregado_a_mano": False,
        "activo": True,
        # Lo que esa página dice del equipo (specs, marca, modelo): el panel
        # compara las tiendas dato por dato y deja elegir el bueno. Antes se
        # perdía y de cada tienda extra solo quedaban la URL y el precio.
        **{k: v for k, v in (datos_ or {}).items()
           if k in _CLAVES_DE_FUENTE and v},
    }


# Lo que A (scraping) puede ceder de más en cada candidato. Viene de una página
# ajena: se sanea antes de tocar la base, porque un valor que no cabe en su
# columna haría perder el candidato entero en `confirmar`.
_CAMPOS_DIVISA_Y_FICHA = ("precio_original", "moneda", "tipo_cambio", "pais_origen",
                          "ficha_pdf_url")


def _sanear_divisa_y_ficha(candidato: dict) -> None:
    """Deja en `candidato` solo valores que caben en su columna (se mutan)."""
    def numero(clave, limite):
        valor = candidato.get(clave)
        try:
            ok = valor is not None and 0 < float(valor) < limite
        except (TypeError, ValueError):
            ok = False
        if not ok:
            candidato.pop(clave, None)

    numero("precio_original", 1e10)  # Numeric(12, 2)
    numero("tipo_cambio", 1e6)       # Numeric(12, 6)
    for clave, largo in (("moneda", 3), ("pais_origen", 2)):
        valor = candidato.get(clave)
        if isinstance(valor, str) and len(valor.strip()) == largo and valor.strip().isalpha():
            candidato[clave] = valor.strip().upper()
        else:
            candidato.pop(clave, None)
    ficha = candidato.get("ficha_pdf_url")
    if not (isinstance(ficha, str) and ficha.startswith(("http://", "https://")) and len(ficha) <= 500):
        candidato.pop("ficha_pdf_url", None)


def _aplicar_divisa_y_ficha(fila, candidato: dict) -> None:
    """Copia a la fila los campos nuevos que el candidato SÍ trae (el que no
    los trae no borra lo que la fila ya tenía)."""
    # Otra ficha = hay que volver a bajarla.
    if candidato.get("ficha_pdf_url") and candidato["ficha_pdf_url"] != fila.ficha_pdf_url:
        fila.ficha_pdf_ruta = None
    for campo in _CAMPOS_DIVISA_Y_FICHA:
        if campo in candidato:
            setattr(fila, campo, candidato[campo])


MAX_DOCUMENTOS_POR_CANDIDATO = 12


def _kw_si_acepta(funcion, **kw) -> dict:
    """Solo los argumentos con nombre que `funcion` declara (o todos si
    acepta **kwargs). Deja pasar parámetros nuevos del extractor sin romper si
    todavía no los trae.

    ponytail: mirar la firma es un puente; cuando `buscar_candidatos` y
    `buscar_mas_tiendas` declaren `aprendidas` se puede pasar directo."""
    import inspect
    try:
        params = inspect.signature(funcion).parameters
    except (TypeError, ValueError):
        return {}
    if any(p.kind is inspect.Parameter.VAR_KEYWORD for p in params.values()):
        return kw
    return {k: v for k, v in kw.items() if k in params}


def _extraer_documentos(candidato: dict) -> list[dict]:
    """Saca de `candidato` la clave `documentos` ([{url, tipo, titulo}]) y la
    deja saneada, con la ficha PDF (`ficha_pdf_url`) como un documento más de
    tipo 'ficha'. Viene de una página ajena: solo http(s), sin repetir URL,
    tipo dentro de la lista y todo cabiendo en su columna."""
    from app.catalogo.models import TIPOS_DE_DOCUMENTO

    crudos = candidato.pop("documentos", None)
    lista = [d for d in crudos if isinstance(d, dict)] if isinstance(crudos, (list, tuple)) else []
    if candidato.get("ficha_pdf_url"):
        lista.append({"url": candidato["ficha_pdf_url"], "tipo": "ficha"})
    # El candidato ES un PDF (la hoja técnica de un fabricante): su propio enlace es su
    # documento. Sin esto no había nada que abrir en el visor (reportado).
    if str(candidato.get("url") or "").lower().split("?")[0].endswith(".pdf"):
        lista.insert(0, {"url": candidato["url"], "tipo": "ficha",
                         "titulo": candidato.get("titulo_pagina") or "Ficha técnica"})
    vistos, salida = set(), []
    for d in lista:
        url = d.get("url")
        if not (isinstance(url, str) and url.startswith(("http://", "https://"))
                and len(url) <= 500) or url in vistos:
            continue
        vistos.add(url)
        titulo = d.get("titulo")
        titulo = re.sub(r"\s+", " ", titulo).strip()[:300] if isinstance(titulo, str) else None
        salida.append({"url": url, "titulo": titulo or None,
                       "tipo": d.get("tipo") if d.get("tipo") in TIPOS_DE_DOCUMENTO else "otro"})
        if len(salida) >= MAX_DOCUMENTOS_POR_CANDIDATO:
            break
    return salida


def _registrar_documentos(fila, documentos: list[dict]) -> None:
    """Suma a `fila` los documentos que aún no tiene (por URL). Sin commit: lo
    hace quien llama, junto con el resto del candidato."""
    from app.catalogo.models import CandidatoDocumento

    tiene = {d.url for d in fila.documentos}
    for d in documentos:
        if d["url"] not in tiene:
            tiene.add(d["url"])
            fila.documentos.append(CandidatoDocumento(**d))


def _encolar_documentos(fila) -> None:
    """Pide guardar los documentos que falten, en otra tarea. Sin broker no
    pasa nada: la próxima vez que se encuentre se vuelve a pedir."""
    if not any(not d.ruta for d in fila.documentos):
        return
    try:
        guardar_ficha_candidato.delay(fila.id)
    except Exception:  # noqa: BLE001
        logger.warning("No se pudo encolar los documentos del candidato %s", fila.id, exc_info=True)


def _como_documentos(fila) -> list[dict]:
    return [{"url": d.url, "tipo": d.tipo, "titulo": d.titulo} for d in fila.documentos]


@celery_app.task(name="guardar_ficha_candidato", soft_time_limit=540, time_limit=600)
def guardar_ficha_candidato(candidato_id: int):
    """Baja y guarda TODOS los documentos pendientes de un candidato
    (catalogo/fichas.py: deduplicados por sha256 y comprimidos).

    Aparte de la búsqueda a propósito: bajar un PDF y comprimirlo es lo más
    pesado en memoria que hace el bot, y no debe comerle el presupuesto de
    tiempo a la búsqueda ni tumbarla si algo falla. Cada documento se
    confirma al guardarse, así que lo ya bajado no se pierde si el siguiente
    falla o se acaba el tiempo (ése se reintenta la próxima vez que el bot
    encuentre el candidato)."""
    from app.catalogo.fichas import directorio, ficha_es_del_producto, guardar_ficha
    from app.catalogo.models import CandidatoDocumento, ProductoCandidato

    app = create_app()
    with app.app_context():
        candidato = db.session.get(ProductoCandidato, candidato_id)
        if candidato is None:
            return {"estado": "nada_que_hacer"}
        # Candidatos de antes de la tabla de documentos: su ficha vive en las
        # dos columnas viejas.
        if candidato.ficha_pdf_url and all(d.url != candidato.ficha_pdf_url for d in candidato.documentos):
            candidato.documentos.append(CandidatoDocumento(
                url=candidato.ficha_pdf_url, tipo="ficha", ruta=candidato.ficha_pdf_ruta))
            db.session.commit()
        pendientes = [d for d in candidato.documentos if not d.ruta]
        if not pendientes:
            return {"estado": "nada_que_hacer"}
        guardadas, hubo_error, rutas = 0, False, []
        for doc in pendientes:
            try:
                nombre = guardar_ficha(doc.url)
            except SoftTimeLimitExceeded:
                logger.warning("Los documentos del candidato %s tardaron demasiado", candidato_id)
                return {"estado": "tardo", "guardadas": guardadas}
            except Exception:  # noqa: BLE001 — un documento malo no es un fallo del sistema
                logger.exception("No se pudo guardar el documento %s del candidato %s", doc.id, candidato_id)
                db.session.rollback()
                hubo_error = True
                continue
            if nombre is None:
                continue
            doc.ruta, doc.sha256 = nombre, nombre.rsplit(".", 1)[0]
            try:
                doc.bytes = (directorio() / nombre).stat().st_size
            except OSError:
                doc.bytes = None
            # Un PDF que la propia página del candidato enlaza es la ficha que la tienda declara; uno hallado
            # por búsqueda (su url ES la del candidato) debe nombrar la marca o el modelo, o no es «ficha».
            if (doc.tipo == "ficha" and doc.url == candidato.url and (candidato.marca or candidato.modelo)
                    and not ficha_es_del_producto(nombre, candidato.marca, candidato.modelo)):
                logger.info("Documento %s del candidato %s no nombra «%s» ni «%s»: no es su ficha",
                            doc.id, candidato_id, candidato.marca, candidato.modelo)
                doc.tipo = "otro"
            elif doc.url == candidato.ficha_pdf_url:
                candidato.ficha_pdf_ruta = nombre
            db.session.commit()
            guardadas += 1
            rutas.append(nombre)
        if guardadas:
            return {"estado": "guardada", "ruta": rutas[0], "guardadas": guardadas}
        return {"estado": "error" if hubo_error else "sin_ficha"}


@celery_app.task(name="aprender_de_correccion", soft_time_limit=120, time_limit=150)
def aprender_de_correccion(candidato_id: int, cambios: dict, usuario_id: int | None = None):
    """Aprende de una corrección hecha a mano («Guardar corrección»).

    `cambios` es {campo: valor_correcto}. Se vuelve a leer la página del
    candidato (con el cliente que respeta robots.txt) y, por cada campo, el
    extractor dice cómo estaba escrito ese valor (`aprender_de_texto`). Lo que
    devuelva se sanea y se guarda en `catalogo.forma_aprendida` o suma una
    vez a `veces` si ya estaba. Nada de esto toca el candidato ni el catálogo."""
    from urllib.parse import urlparse

    from app.catalogo import formas
    from app.catalogo.models import ProductoCandidato

    app = create_app()
    with app.app_context():
        candidato = db.session.get(ProductoCandidato, candidato_id)
        if candidato is None or not isinstance(cambios, dict) or not cambios:
            return {"estado": "nada_que_hacer"}
        try:
            from app.scraping.extraccion_specs import aprender_de_texto
        except ImportError:
            logger.warning("El extractor no sabe aprender todavía (falta aprender_de_texto)")
            return {"estado": "sin_extractor"}
        try:
            texto = _texto_de_pagina(candidato.url)
        except SoftTimeLimitExceeded:
            return {"estado": "tardo"}
        if not texto:
            return {"estado": "sin_pagina"}
        texto = texto[:500_000]
        saneadas = []
        for campo, valor in list(cambios.items())[:30]:
            try:
                crudas = aprender_de_texto(texto, candidato.tipo_producto, campo, valor)
            except SoftTimeLimitExceeded:
                raise
            except Exception:  # noqa: BLE001 — un campo raro no tumba a los demás
                logger.exception("aprender_de_texto falló con el campo %s", campo)
                continue
            buenas = [f for f in (formas.sanear(c, candidato.tipo_producto, str(campo))
                                  for c in (crudas or [])) if f]
            saneadas += buenas[:formas.MAX_FORMAS_POR_CAMPO]
        tocadas = formas.guardar(
            saneadas, candidato_id=candidato.id, usuario_id=usuario_id,
            dominio=urlparse(candidato.url).hostname)
        db.session.commit()
        return {"estado": "listo", "formas": tocadas}


def _descubrir_candidatos_nuevos(tipos_producto: list[str], bitacora=None,
                                 segundos_max: float | None = None,
                                 **busqueda) -> dict:
    """La pasada 1 de `descubrir_productos_candidatos`, parametrizada por
    QUÉ categorías procesar — para poder correr UNA sola a demanda (botón
    "Buscar" por categoría) sin repetir las cinco. Asume que YA hay un
    `app.app_context()` abierto (lo abren quien llama: la tarea mensual y
    la tarea por categoría, cada una la suya).

    'estructura' NO se manda aquí nunca: no pasa por esta cola (ver el
    comentario grande de la cuarta pasada, más abajo en
    `descubrir_productos_candidatos`) — quien arma `tipos_producto` es
    responsable de excluirla.

    `bitacora`, si se pasa, va a `buscar_candidatos` — la tarea mensual no
    la manda (nadie mirando), la de categoría sí (ver
    `buscar_candidatos_de_categoria_tarea`).

    `segundos_max` es el presupuesto de reloj de la búsqueda web; se pasa
    tal cual a `buscar_candidatos`, que deja de pedir páginas al agotarse.

    ── Se guarda CONFORME pasan, no al final ───────────────────────────

    Había un solo `db.session.commit()` por categoría, DESPUÉS de agotar
    la búsqueda entera. Con `buscar_candidatos` devolviendo la lista
    completa (ya no: es generador), eso significaba que nada llegaba a la
    base hasta el último segundo — y cuando la tarea moría por tiempo
    (`SoftTimeLimitExceeded`, medido: 8 minutos buscando 'bomba' y cero
    filas guardadas) la sesión se iba atrás y se perdía todo lo que ya
    estaba encontrado y validado.

    Ahora cada candidato se confirma en su propia transacción en cuanto
    pasa. El coste es un `commit` por candidato en vez de uno por
    categoría; a este volumen (decenas por corrida, no miles) no se nota,
    y lo que compra es que una búsqueda interrumpida conserve TODO lo que
    alcanzó a encontrar. Reportado tal cual: "lo óptimo es meterlos
    conforme pasen pruebas y luego hasta el mero final dar un resumen".

    Si un candidato suelto falla al guardarse (una URL larguísima, un dato
    raro), se deshace SOLO ese y la corrida sigue: antes un
    `IntegrityError` al final tiraba la categoría completa.
    """
    from app.catalogo.models import (
        EnlaceProducto, ProductoCandidato, registrar_evento_candidato,
    )
    from app.scraping.busqueda_abierta import buscar_candidatos

    _producto_relacionado = _producto_relacionado_de_candidato
    _completitud = _completitud_candidato
    _candidato_hermano = _candidato_hermano_de
    _como_fuente = _como_fuente_de

    nuevos = 0
    actualizados = 0
    omitidos_conocidos = 0
    fuentes_sumadas = 0
    reingresados = 0
    # Para el promedio móvil de segundos por página (catalogo/capacidad.py).
    inicio_corrida = time.monotonic()

    # Cada rama del bucle acaba en `continue` o en el `add` del final, y
    # todas tienen que confirmarse igual. En vez de repetir el `commit` en
    # los siete sitios, se confirma al CERRAR cada vuelta.
    def confirmar(que: str) -> bool:
        """Cierra la transacción de ESTE candidato. `False` si no se pudo —
        se deshace solo él y la corrida sigue."""
        try:
            db.session.commit()
            return True
        except Exception:  # noqa: BLE001 — un candidato malo no tira la corrida
            db.session.rollback()
            logger.exception("No se pudo guardar el candidato (%s)", que)
            return False

    for tipo_producto in tipos_producto:
        # `**busqueda` reenvía lo del troceado (`solo_indice`, `vistos`,
        # `relacionados`, `con_relacionados`) sin que esta función tenga que
        # saber de tareas de Celery: ver `buscar_candidatos`.
        # Lo que el bot aprendió de las correcciones de las personas (todo lo
        # que no esté rechazado), para que el extractor lo use.
        from app.catalogo.formas import formas_para
        extra_busqueda = _kw_si_acepta(buscar_candidatos, aprendidas=formas_para(tipo_producto))
        for candidato in buscar_candidatos(tipo_producto, bitacora=bitacora,
                                           segundos_max=segundos_max, **extra_busqueda, **busqueda):
            url = candidato["url"]
            tipo = candidato.pop("tipo_producto", tipo_producto)  # R3/R4 pueden cambiarlo
            _sanear_divisa_y_ficha(candidato)
            documentos = _extraer_documentos(candidato)

            # Ya es un enlace de un producto que SÍ está en el
            # catálogo — no es un candidato nuevo, es justo lo que
            # `buscar_tiendas_catalogo` ya mantiene al día.
            if EnlaceProducto.query.filter_by(url=url).first():
                omitidos_conocidos += 1
                continue

            candidato["producto_relacionado_id"] = _producto_relacionado(
                tipo, candidato,
            )

            existente = ProductoCandidato.query.filter_by(
                tipo_producto=tipo, url=url,
            ).first()
            if existente:
                # Uno 'aprobado' no se toca nunca por aquí: ya se
                # integró al catálogo real, revisitarlo no tiene caso.
                #
                # Uno 'descartado' se REABRE si esta pasada trae más
                # datos que los que había cuando se descartó — la
                # persona lo rechazó por incompleto o dudoso, no
                # porque el producto en sí estuviera mal, y con más
                # con qué decidir merece que se le vuelva a preguntar.
                # `nota_revision` (el motivo del descarte original) NO
                # se toca, así queda como historial junto al aviso de
                # "reingresado". Si NO trae más, se deja tal cual —
                # reabrir sin nada nuevo sería la misma pregunta ya
                # contestada.
                if existente.estado == "descartado" and _completitud(candidato) > _completitud(existente):
                    for campo in ("marca", "modelo", "titulo_pagina", "specs_detectadas",
                                  "tienda", "precio_mxn", "producto_relacionado_id",
                                  "en_peninsula", "envia_zona_rural", "señas_ubicacion",
                                  "consulta_busqueda", "tipo_fuente"):
                        setattr(existente, campo, candidato.get(campo))
                    _aplicar_divisa_y_ficha(existente, candidato)
                    existente.estado = "pendiente"
                    existente.reingresado = True
                    reingresados += 1
                    registrar_evento_candidato(
                        existente.id, "reingresado",
                        "Se volvió a encontrar con más datos que cuando se descartó.",
                    )
                    _registrar_documentos(existente, documentos)
                    if confirmar(url):
                        _encolar_documentos(existente)
                    continue
                if existente.estado != "pendiente":
                    continue
                for campo in ("marca", "modelo", "titulo_pagina", "specs_detectadas",
                              "tienda", "precio_mxn", "producto_relacionado_id",
                              "en_peninsula", "envia_zona_rural", "señas_ubicacion",
                              "consulta_busqueda"):
                    setattr(existente, campo, candidato.get(campo))
                _aplicar_divisa_y_ficha(existente, candidato)
                actualizados += 1
                _registrar_documentos(existente, documentos)
                if confirmar(url):
                    _encolar_documentos(existente)
                continue

            # ── ¿Ya es candidato, pero en otra tienda? ───────────────
            # Mismo producto, URL nueva: no abre un candidato aparte
            # (eso obligaría a revisar dos veces lo mismo) — se suma
            # como fuente. Gana como fila PRINCIPAL el precio más
            # bajo conocido (así el técnico ve de entrada la mejor
            # opción, no la que llegó primero); la que pierde queda
            # archivada en `fuentes_adicionales`, no se descarta.
            hermano = _candidato_hermano(tipo, candidato)
            if hermano:
                precio_nuevo = candidato.get("precio_mxn")
                precio_actual = float(hermano.precio_mxn) if hermano.precio_mxn is not None else None
                gana_el_nuevo = precio_nuevo is not None and (
                    precio_actual is None or precio_nuevo < precio_actual
                )
                fuentes = list(hermano.fuentes_adicionales or [])
                if gana_el_nuevo:
                    fuentes.append(_como_fuente(
                        hermano.url, hermano.tienda, hermano.precio_mxn, hermano.encontrado_en,
                        {"specs_detectadas": hermano.specs_detectadas, "marca": hermano.marca,
                         "modelo": hermano.modelo, "titulo_pagina": hermano.titulo_pagina,
                         "precio_original": (float(hermano.precio_original)
                                             if hermano.precio_original is not None else None),
                         "moneda": hermano.moneda,
                         "tipo_cambio": (float(hermano.tipo_cambio)
                                         if hermano.tipo_cambio is not None else None),
                         "pais_origen": hermano.pais_origen,
                         "ficha_pdf_url": hermano.ficha_pdf_url,
                         "documentos": _como_documentos(hermano)},
                    ))
                    for campo in ("marca", "modelo", "titulo_pagina", "specs_detectadas",
                                  "tienda", "url", "precio_mxn", "producto_relacionado_id",
                                  "en_peninsula", "envia_zona_rural", "señas_ubicacion",
                                  "consulta_busqueda"):
                        setattr(hermano, campo, candidato.get(campo))
                    # El precio ganador trae SU moneda y SU ficha: se copian
                    # completos (o se vacían) para no mezclar dos tiendas.
                    for campo in _CAMPOS_DIVISA_Y_FICHA:
                        setattr(hermano, campo, candidato.get(campo))
                    hermano.ficha_pdf_ruta = None
                elif not any(f.get("url") == url for f in fuentes):
                    # No duplicar la misma URL si ya se había archivado
                    # en una corrida anterior.
                    fuentes.append(_como_fuente(
                        url, candidato.get("tienda"), candidato.get("precio_mxn"),
                        datetime.now(timezone.utc), {**candidato, "documentos": documentos},
                    ))
                hermano.fuentes_adicionales = fuentes
                # Los documentos de la otra tienda cuelgan del mismo candidato.
                _registrar_documentos(hermano, documentos)
                fuentes_sumadas += 1
                registrar_evento_candidato(
                    hermano.id, "fuente_agregada",
                    f"Se volvió a encontrar en {candidato.get('tienda') or 'otra tienda'}.",
                )
                if confirmar(url):
                    _encolar_documentos(hermano)
                continue

            fila_nueva = ProductoCandidato(tipo_producto=tipo, **candidato)
            db.session.add(fila_nueva)
            if confirmar(url):
                nuevos += 1
                _registrar_documentos(fila_nueva, documentos)
                if confirmar(url):
                    _encolar_documentos(fila_nueva)
                # El recuento EN VIVO: es lo que convierte la barra en
                # "van 7 productos nuevos" en vez de un porcentaje que no
                # dice si está sirviendo de algo.
                if bitacora is not None:
                    bitacora.hallado(nuevos, candidato.get("titulo_pagina")
                                     or candidato.get("modelo") or url)

        # Y una confirmación de cierre por si la última vuelta salió por un
        # `continue` sin pasar por `confirmar` (actualizados, fuentes
        # sumadas, reingresados: esos tocan filas que ya existen).
        confirmar(f"cierre de {tipo_producto}")

    # ponytail: `revisadas` se reinicia en cada lote de páginas, así que con
    # varios lotes cuenta de menos y los segundos por página salen de más:
    # el error va hacia el lado prudente (el servidor se ve más lento).
    if bitacora is not None:
        from app.catalogo import capacidad
        capacidad.anotar_corrida(time.monotonic() - inicio_corrida, bitacora.revisadas)

    return {
        "nuevos": nuevos, "actualizados": actualizados,
        "fuentes_sumadas": fuentes_sumadas, "reingresados": reingresados,
        "omitidos_conocidos": omitidos_conocidos,
    }


# Sin límite, esta tarea colgó DE VERDAD: encoló a las 17:23, encontró 118
# candidatos reales en sus primeros ~36 minutos y después no volvió a
# escribir nada — más de 3 horas sin avanzar, comprobado contra
# `encontrado_en` de la última fila. Mismo tipo de fallo que ya tapó
# `SEGUNDOS_BUSQUEDA_TIENDAS` para "Buscar más tiendas": `ddgs` abre sus
# propios backends y uno se puede quedar leyendo para siempre.
#
# Cuatro pasadas (descubrir, fichas que faltan, más tiendas de lo que ya
# existe, estructura) hacen que esta tarea sea, por diseño, mucho más
# larga que cualquier búsqueda de un producto o una categoría sola —
# cincuenta minutos es generoso a propósito: no es urgente (corre una vez
# al mes) y lo que hay que evitar es matarla a medio camino de un trabajo
# que sí está avanzando, no acotarla fino.
SEGUNDOS_DESCUBRIR_CANDIDATOS = 3000
SEGUNDOS_DESCUBRIR_CANDIDATOS_DURO = 3300


@celery_app.task(name="descubrir_productos_candidatos",
                 soft_time_limit=SEGUNDOS_DESCUBRIR_CANDIDATOS,
                 time_limit=SEGUNDOS_DESCUBRIR_CANDIDATOS_DURO)
def descubrir_productos_candidatos():
    """Busca en la web ABIERTA (no solo las tiendas conocidas) productos
    que ni siquiera están en el catálogo todavía — bombas/paneles/
    controladores que nadie había registrado, por categoría y ubicación
    (Península de Yucatán, o fuera de ella si declara envíos amplios/zona
    rural). Ver app/scraping/busqueda_abierta.py para el cómo y el porqué
    de no meterlos directo al catálogo real.

    Distinta de `buscar_tiendas_catalogo`: esa verifica tiendas para
    productos que YA existen en Bomba/PanelSolar/Controlador; esta
    descubre productos que podrían no existir todavía — pero SI reconoce
    marca+modelo de un producto que ya está en el catálogo, no lo trata
    como "nuevo": lo enlaza (`producto_relacionado_id`) para que la
    revisión sea "¿actualizo la ficha de esto?" y no "¿doy de alta un
    duplicado?".
    """
    from app.catalogo.models import (
        Bomba, Controlador, EnlaceProducto, PanelSolar, ProductoCandidato, Tuberia, enlaces_de,
    )
    from app.scraping.busqueda_abierta import CONSULTAS_POR_TIPO, buscar_candidatos
    from app.scraping.tiendas import _normalizar

    # Usado por las pasadas 2/3 de aquí abajo (fichas que faltan, más
    # tiendas para lo que ya existe) — la 1 ya no lo necesita, la resuelve
    # `_descubrir_candidatos_nuevos` por su cuenta.
    MODELOS_POR_TIPO = {
        "bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia,
    }

    app = create_app()
    with app.app_context():
        # Las cinco categorías salvo 'estructura' — ver `_descubrir_candidatos_nuevos`.
        resultado_pase_1 = _descubrir_candidatos_nuevos(
            [t for t in CONSULTAS_POR_TIPO if t != "estructura"])
        nuevos = resultado_pase_1["nuevos"]
        actualizados = resultado_pase_1["actualizados"]
        omitidos_conocidos = resultado_pase_1["omitidos_conocidos"]
        fuentes_sumadas = resultado_pase_1["fuentes_sumadas"]
        reingresados = resultado_pase_1["reingresados"]

        # ── Segunda pasada: fichas técnicas que faltan ──────────────────
        # Distinto de lo de arriba: aquí no se busca un producto NUEVO, se
        # completa un dato que falta de uno que YA se sabe que existe. No
        # importa de qué sitio salga el PDF —fabricante, distribuidor, un
        # foro— solo tenerlo (ver buscar_ficha_tecnica). Se ofrece como el
        # MISMO tipo de candidato (con `producto_relacionado_id` puesto),
        # así que pasa por la misma revisión del técnico, no por un
        # camino aparte.
        fichas_encontradas = 0
        from app.scraping.busqueda_abierta import buscar_ficha_tecnica
        for tipo_producto, Modelo in MODELOS_POR_TIPO.items():
            sin_ficha = Modelo.query.filter(
                Modelo.deleted_at.is_(None),
                Modelo.descontinuado.is_(False),
                Modelo.ficha_tecnica_url.is_(None),
            ).all()
            for producto in sin_ficha:
                hallazgo = buscar_ficha_tecnica(producto.marca, producto.modelo, tipo_producto)
                if not hallazgo:
                    continue
                url = hallazgo["url"]
                # Misma clave única (tipo_producto, url) que el resto —
                # si la propia ficha ya se había sugerido antes (para
                # OTRO producto, o en una corrida anterior sin resolver),
                # no se duplica.
                if ProductoCandidato.query.filter_by(tipo_producto=tipo_producto, url=url).first():
                    continue
                # `ficha_tecnica_url` SIEMPRE va (es lo mínimo que se
                # encontró); lo que `hallazgo["specs"]` haya podido leer
                # de adentro se suma — así el técnico ve la URL Y, si se
                # pudo, la potencia/carga/etc. ya rellenas, no solo el link.
                db.session.add(ProductoCandidato(
                    tipo_producto=tipo_producto,
                    marca=producto.marca,
                    modelo=producto.modelo,
                    titulo_pagina=f"Ficha técnica sugerida para {producto.marca or ''} {producto.modelo}".strip(),
                    tienda=re.sub(r"^https?://(www\.)?", "", url).split("/")[0],
                    url=url,
                    producto_relacionado_id=producto.id,
                    specs_detectadas={"ficha_tecnica_url": url, **hallazgo["specs"]},
                    consulta_busqueda="ficha técnica",
                ))
                fichas_encontradas += 1
            db.session.commit()

        # ── Tercera pasada: más tiendas para productos que YA existen ───
        # `buscar_tiendas_catalogo` ya hace esto, pero solo contra
        # `tiendas.py::TIENDAS` (una lista fija) — aquí es la web abierta,
        # así que cubre tiendas que esa lista no tiene motivo para
        # conocer. Dirigido por producto (marca+modelo exactos), no por
        # categoría — es la diferencia con la primera pasada de arriba.
        #
        # Priorizados los que MENOS tiendas tienen (mismo criterio que
        # `solo_sin_enlaces` de buscar_tiendas_catalogo: un producto con
        # una sola tienda no tiene con qué comparar precio) y acotado a
        # LIMITE_POR_TIPO productos por tipo — no todo el catálogo en una
        # sola corrida, mismo motivo de siempre: el servidor tiene 2 vCPU.
        # Nunca se llegó a declarar pese a que el comentario de arriba ya
        # explicaba por qué hacía falta — la tercera pasada tronaba con
        # `NameError: name 'LIMITE_POR_TIPO' is not defined` en cuanto
        # llegaba aquí (confirmado en vivo contra producción: las dos
        # primeras pasadas corrían completas —88 candidatos guardados— y
        # la tarea entera se marcaba FAILURE justo en este punto). 5 por
        # tipo × 4 tipos = 20 productos como máximo por corrida, mismo
        # criterio de "no todo el catálogo de una vez" del comentario.
        LIMITE_POR_TIPO = 5
        tiendas_encontradas = 0
        from app.catalogo.formas import formas_para
        from app.scraping.busqueda_abierta import buscar_mas_tiendas
        filas_con_documentos = []
        for tipo_producto, Modelo in MODELOS_POR_TIPO.items():
            productos = (Modelo.query
                        .filter(Modelo.deleted_at.is_(None), Modelo.descontinuado.is_(False))
                        .all())
            # Ordenados por cuántos enlaces YA tienen (los que tienen
            # menos, primero) — se calcula en Python y no en SQL: son
            # pocos productos por tipo (decenas, no miles) y hacerlo aquí
            # evita un JOIN/subconsulta más solo para ordenar.
            productos.sort(key=lambda p: len(enlaces_de(tipo_producto, p.id)))
            for producto in productos[:LIMITE_POR_TIPO]:
                for candidato in buscar_mas_tiendas(
                        producto.marca, producto.modelo, tipo_producto,
                        **_kw_si_acepta(buscar_mas_tiendas,
                                        aprendidas=formas_para(tipo_producto))):
                    url = candidato["url"]
                    tipo = candidato.pop("tipo_producto", tipo_producto)
                    if tipo != tipo_producto:
                        continue  # se reclasificó: es otro equipo, no otra tienda de ESTE producto
                    if EnlaceProducto.query.filter_by(url=url).first():
                        continue
                    if ProductoCandidato.query.filter_by(tipo_producto=tipo, url=url).first():
                        continue
                    candidato["producto_relacionado_id"] = producto.id
                    _sanear_divisa_y_ficha(candidato)
                    documentos = _extraer_documentos(candidato)
                    fila_nueva = ProductoCandidato(tipo_producto=tipo, **candidato)
                    _registrar_documentos(fila_nueva, documentos)
                    db.session.add(fila_nueva)
                    filas_con_documentos.append(fila_nueva)
                    tiendas_encontradas += 1
            db.session.commit()
            for fila_nueva in filas_con_documentos:
                _encolar_documentos(fila_nueva)
            filas_con_documentos.clear()

        # ── Cuarta pasada: estructura de montaje, DIRECTO al catálogo ────
        #
        # El resto de esta tarea guarda `ProductoCandidato` porque un dato
        # mal leído de una página ajena ahí sería un sistema de riego real
        # mal dimensionado — hace falta que un técnico lo confirme antes.
        # Un perfil metálico no tiene ese riesgo: es un material genérico
        # con un precio y un largo de tramo, no un modelo de equipo con
        # specs eléctricas que validar contra requisitos. Por eso entra
        # directo a `catalogo.tuberia` (`material='estructura'`, mismo
        # modelo que tubería/manguera/cinta, distinguido por esa columna):
        # cada corrida suma perfiles nuevos y nunca vuelve sobre los que ya
        # cargó, sin cola de revisión, sin verificación de descuento y sin
        # que la tarea diaria de precios (`verificar_precios_catalogo`) lo
        # toque — esa tarea recorre `EnlaceProducto`, y aquí no se crea
        # ninguno.
        #
        # El único resguardo es no duplicar: por URL (`proveedor_url`,
        # dentro de esta corrida y de corridas anteriores) y por
        # marca+modelo ya cargados — `modelo` además es UNIQUE a nivel de
        # toda la tabla `catalogo.tuberia` (cualquier material), así que el
        # de aquí también cuenta contra pvc/aspersor/etc.
        estructura_nuevos = 0
        estructura_omitidos = 0
        existentes = Tuberia.query.filter(Tuberia.deleted_at.is_(None)).all()
        urls_conocidas = {t.proveedor_url for t in existentes if t.proveedor_url}
        modelos_conocidos = {_normalizar(t.modelo or "") for t in existentes}
        pares_marca_modelo = {
            (_normalizar(t.marca or ""), _normalizar(t.modelo or ""))
            for t in existentes if t.material == "estructura"
        }
        for candidato in buscar_candidatos("estructura"):
            url = candidato["url"]
            if url in urls_conocidas:
                estructura_omitidos += 1
                continue
            precio = candidato.get("precio_mxn")
            # Sin precio no aporta nada: `estructura()` en
            # `calculos/tuberia.py` filtra por `costo_total_mxn`, que sale
            # None sin este dato — cargarlo igual solo ensuciaría el
            # catálogo con una fila que nunca puede aparecer en un
            # presupuesto.
            if precio is None:
                estructura_omitidos += 1
                continue
            tramo = (candidato.get("specs_detectadas") or {}).get("longitud_tramo_m")
            # `longitud_tramo_m` es NOT NULL y > 0 en el modelo — sin un
            # largo reconocido, no hay con qué construir la fila.
            if not tramo or float(tramo) <= 0:
                estructura_omitidos += 1
                continue
            marca_norm = _normalizar(candidato.get("marca") or "")
            modelo_texto = (candidato.get("modelo") or candidato.get("titulo_pagina")
                            or "Perfil metálico")[:200]
            modelo_norm = _normalizar(modelo_texto)
            if (marca_norm, modelo_norm) in pares_marca_modelo or modelo_norm in modelos_conocidos:
                estructura_omitidos += 1
                continue
            db.session.add(Tuberia(
                marca=candidato.get("marca"),
                modelo=modelo_texto,
                material="estructura",
                # No aplica a un perfil (no es un tubo con interior), pero
                # la columna es NOT NULL y > 0 — mismo respaldo que ya usa
                # el único perfil cargado a mano (Aluminex NXT-RX-4200).
                diametro_interior_mm=1.0,
                longitud_tramo_m=float(tramo),
                precio_mxn=precio,
                proveedor=candidato.get("tienda"),
                proveedor_url=url,
            ))
            urls_conocidas.add(url)
            modelos_conocidos.add(modelo_norm)
            pares_marca_modelo.add((marca_norm, modelo_norm))
            estructura_nuevos += 1
        db.session.commit()

        logger.info(
            "Descubrimiento de candidatos: %d nuevos, %d actualizados, %d fuentes sumadas a "
            "candidatos existentes, %d reingresados (descartados con más datos), %d ya en "
            "catálogo, %d fichas técnicas sugeridas, %d tiendas nuevas sugeridas, "
            "%d perfiles de estructura nuevos (%d omitidos, sin cola de revisión)",
            nuevos, actualizados, fuentes_sumadas, reingresados, omitidos_conocidos,
            fichas_encontradas, tiendas_encontradas, estructura_nuevos, estructura_omitidos,
        )
        return {"nuevos": nuevos, "actualizados": actualizados, "fuentes_sumadas": fuentes_sumadas,
                "reingresados": reingresados,
                "fichas_encontradas": fichas_encontradas, "tiendas_encontradas": tiendas_encontradas,
                "omitidos_conocidos": omitidos_conocidos,
                "estructura_nuevos": estructura_nuevos, "estructura_omitidos": estructura_omitidos}


# Una categoría entera tarda más que un producto solo: varias consultas de
# texto (hasta 4 por tipo, ver CONSULTAS_POR_TIPO) y hasta
# LIMITE_POR_TIPO=30 páginas visitadas, cada una con su pausa de cortesía a
# robots.txt. Ocho minutos es holgado — la búsqueda de un producto solo
# (8-11 páginas) tardó hasta 66 s medida en vivo; esto visita varias veces
# más. El límite duro va un minuto por detrás del blando, para que alcance
# a publicar el aviso final antes de que Celery mate el proceso.
SEGUNDOS_BUSQUEDA_CATEGORIA = 480
SEGUNDOS_BUSQUEDA_CATEGORIA_DURO = 540

# ── El presupuesto PROPIO de la búsqueda, por debajo del de Celery ───────
#
# Los dos límites de arriba son de Celery: cuando saltan, MATAN la tarea a
# mitad de lo que estuviera haciendo. Medido en los logs del worker, eso
# pasaba de verdad:
#
#     15:31:20  Task buscar_candidatos_de_categoria received
#     15:39:19  raised unexpected: SoftTimeLimitExceeded()
#
# Ocho minutos y la categoría 'bomba' terminada en error. Morir así es lo
# peor de los dos mundos: la pantalla recibe "falló" sin saber qué se
# alcanzó a hacer, y antes ni siquiera quedaba nada guardado.
#
# Este presupuesto es de la búsqueda misma (`busqueda_abierta`): al
# agotarse deja de abrir páginas y TERMINA sola, con su resumen y con todo
# lo encontrado ya en la base. Va 60 s por debajo del límite blando porque
# se comprueba antes de cada página, y lo más que puede pasarse es lo que
# tarde la página que ya empezó: 12 s de espera (`cliente._TIMEOUT_S`) más
# su procesado.
SEGUNDOS_PRESUPUESTO_CATEGORIA = SEGUNDOS_BUSQUEDA_CATEGORIA - 60


# ── Una consulta por clic ────────────────────────────────────────────────
#
# La búsqueda de una categoría son ~10 consultas de texto (4 genéricas +
# una por marca ya en el catálogo, `consultas_de`) y cada una abre hasta 8
# páginas con 12 s de espera. Primero fue UNA tarea de ~7 minutos que se
# estrellaba contra su límite (`SoftTimeLimitExceeded` a los 479 s,
# medido); después una CADENA de tareas, una por consulta, que se
# encolaban solas. La cadena arregló el tope pero desde la pantalla era
# lo mismo: 12-15 minutos con la barra subiendo a 95 % y volviendo a 15 %
# diez veces seguidas (`revisando` reinicia el porcentaje por lote), sin
# nada que la parara. Reportado tal cual: "se pone a buscar infinitamente
# y no hay nada que lo detenga; lo óptimo es que haga, busque, encuentre
# y ya, listo — yo debo ser quien vuelve a dar para seguir buscando".
#
# Ahora cada clic hace UNA consulta y termina (~1 min), con su recuento y
# su "consulta 4 de 10". La memoria entre clics (qué consulta toca, las
# URLs ya visitadas y los links por expandir) vive en Redis por categoría
# (`_cursor_categoria`), no en los argumentos de una tarea siguiente que
# ya no existe. Al agotar las consultas se hace la coda de relacionados y
# el cursor vuelve al principio: el siguiente clic empieza otra vuelta.
SEGUNDOS_PASO_CATEGORIA = 600
SEGUNDOS_PASO_CATEGORIA_DURO = 660

# ── Nada de muertes: el paso se corta SOLO y la tarea se vuelve a encolar ──
#
# Con 150/180 s el worker de producción mató la tarea a las 14:48 y a las
# 14:56 ("Hard time limit (180s) exceeded for buscar_categoria_paso ...
# exited with signal 9"): las búsquedas se quedaban «corriendo» o «Se
# perdió». Ahora los límites de Celery son una red que NO debería tocarse:
#
#   · El presupuesto cooperativo sale de `capacidad_actual()` (de 110 s con
#     el servidor apretado a 420 s con holgura) y está más de 3 minutos por
#     debajo del límite blando.
#   · Al agotarse, con consultas o páginas por hacer, el paso hace lo mismo
#     que una pausa de la persona: guarda el cursor SIN avanzarlo y devuelve
#     a `vistos` lo que no abrió. La diferencia es que NO se queda en pausa:
#     se encola otra vez con la misma `busqueda_id`, sin que nadie pulse nada,
#     mientras la fila siga «corriendo» (si la pausaron o la cancelaron, manda
#     la persona).
#   · Si aun así llega `SoftTimeLimitExceeded`, se trata igual: cursor sin
#     avanzar y a la cola. No se da la consulta por hecha.
#
# Freno de seguridad: un paso que no logra abrir ni una página (buscador
# caído, tienda que no responde) se encolaría sin fin. Tras estos
# re-encolados seguidos de la MISMA consulta se da por hecha y se sigue.
_REENCOLADOS_MAX = 12

# Cuánto se recuerda por dónde iba una categoría entre clics. Una semana:
# quien busca tubería hoy y sigue mañana no vuelve a la consulta 1; quien
# lo deja un mes empieza de cero, que con buscadores que cambian es lo
# que toca. Redis caído = cursor en cero, la búsqueda sigue funcionando.
_CURSOR_CATEGORIA_S = 7 * 24 * 3600


def _cursor_categoria(tipo_producto: str) -> dict:
    """`{indice, vistos, relacionados}` de la categoría, o vacío."""
    from app.common.eventos import _obtener_cliente
    cliente = _obtener_cliente()
    if cliente is None:
        return {}
    try:
        crudo = cliente.get(f"simdes:busqueda-categoria:{tipo_producto}")
        return json.loads(crudo) if crudo else {}
    except Exception:  # noqa: BLE001
        logger.debug("No se pudo leer el cursor de %s", tipo_producto, exc_info=True)
        return {}


def _guardar_cursor_categoria(tipo_producto: str, cursor: dict | None) -> None:
    """`None` borra: la vuelta terminó y la próxima empieza de cero."""
    from app.common.eventos import _obtener_cliente
    cliente = _obtener_cliente()
    if cliente is None:
        return
    clave = f"simdes:busqueda-categoria:{tipo_producto}"
    try:
        if cursor is None:
            cliente.delete(clave)
        else:
            cliente.set(clave, json.dumps(cursor), ex=_CURSOR_CATEGORIA_S)
    except Exception:  # noqa: BLE001
        logger.debug("No se pudo guardar el cursor de %s", tipo_producto, exc_info=True)


def _bitacora_con_presupuesto(presupuesto_s: float, **kw):
    """Una `Bitacora` que se declara «en pausa» sola al agotarse el presupuesto.

    Así el presupuesto corta por el MISMO sitio que la pausa de la persona
    (antes de abrir la página siguiente, y devolviendo a `vistos` lo que no
    se abrió: ver `busqueda_abierta._buscar_y_procesar`), y no por el camino
    de «sin tiempo», que daría las páginas por perdidas. `sin_presupuesto`
    distingue las dos pausas: la de la persona se queda esperando; esta se
    vuelve a encolar sola."""
    from app.scraping.busqueda_abierta import Bitacora
    hasta = time.monotonic() + presupuesto_s

    class _BitacoraConPresupuesto(Bitacora):
        sin_presupuesto = False

        def pidio_pausa(self) -> bool:
            if not self.pausada and time.monotonic() >= hasta:
                self.pausada = self.sin_presupuesto = True
                self.paso(-1, "Sigo con lo que falta en un momento, sin que hagas nada")
            return self.pausada or super().pidio_pausa()

    return _BitacoraConPresupuesto(**kw)


@celery_app.task(name="buscar_categoria_paso",
                 soft_time_limit=SEGUNDOS_PASO_CATEGORIA,
                 time_limit=SEGUNDOS_PASO_CATEGORIA_DURO)
def buscar_categoria_paso(tipo_producto: str, usuario_id: int, indice: int | None = None,
                          vistos: list | None = None,
                          relacionados: list | None = None,
                          acumulado: dict | None = None,
                          busqueda_id: int | None = None):
    """UNA consulta de la búsqueda de categoría — la que toque según el
    cursor en Redis— y termina. NO encola la siguiente: la pide el
    siguiente clic (ver el comentario grande de arriba).

    Los tres últimos argumentos solo existen para que un trozo que quedó
    en cola de la versión encadenada (con `indice`/`vistos`/`relacionados`
    en los argumentos) se ejecute igual con este código, una vez, y ya no
    siga encadenando. Un clic nuevo llega sin ellos.
    """
    from app.scraping.busqueda_abierta import Bitacora, consultas_de

    clave = f"categoria:{tipo_producto}"
    app = create_app()
    with app.app_context():
        # El candado que tomó la ruta dura lo que tarda un trozo más su
        # espera en cola; se renueva aquí por si esperó mucho en cola.
        from app.catalogo.routes import _CANDADO_BUSQUEDA_S
        from app.common.candado import renovar
        renovar(f"busqueda-tiendas:{clave}", _CANDADO_BUSQUEDA_S)

        # La fila en la base manda (app/catalogo/busquedas.py): si la
        # pausaron mientras esperaba en la cola, se queda en pausa sin
        # trabajar; si ya terminó (o la cerró el rescate), no se hace nada.
        from app.catalogo import busquedas
        from app.common.candado import soltar
        decision = busquedas.arrancar(busqueda_id)
        if decision != "sigue":
            if decision == "pausar":
                busquedas.confirmar_pausa(busqueda_id)
            soltar(f"busqueda-tiendas:{clave}")
            return {"clave": clave, "estado": decision}

        consultas = consultas_de(tipo_producto)
        cursor = (_cursor_categoria(tipo_producto) if indice is None
                  else {"indice": indice, "vistos": vistos or [],
                        "relacionados": relacionados or []})
        indice = int(cursor.get("indice") or 0)
        if indice >= len(consultas):
            # Cursor de una versión con más marcas, o corrupto: de cero.
            indice, cursor = 0, {}
        vistos_set = set(cursor.get("vistos") or [])
        pendientes = list(cursor.get("relacionados") or [])
        reencolados = int(cursor.get("reencolados") or 0)
        ultimo = indice >= len(consultas) - 1

        # Qué consulta es y cuántas quedan: va en cada aviso, que es lo
        # que la pantalla enseña junto al botón ("4 de 10 — toca Buscar
        # para seguir"). `iniciada_en` es la hora del servidor con la que
        # se sella `encontrado_en`, para que Candidatos pueda enseñar
        # solo LO DE ESTE clic (`?desde=`).
        extra = {"tipo_producto": tipo_producto, "destino": "candidatos",
                 "consulta": indice + 1, "consultas": len(consultas),
                 "quedan": max(len(consultas) - indice - 1, 0),
                 "iniciada_en": datetime.now(timezone.utc).isoformat()}
        extra["busqueda_id"] = busqueda_id
        # Lo que el servidor aguanta AHORA (catalogo/capacidad.py): cuántos
        # resultados y productos por consulta y cuánto tiempo trabajar antes
        # de devolver el hilo. El presupuesto lo lleva la bitácora (ver
        # `_bitacora_con_presupuesto`), así que a `buscar_candidatos` no se le
        # pasa `segundos_max`: su camino de «sin tiempo» perdería las páginas.
        from app.catalogo.capacidad import capacidad_actual
        capacidad = capacidad_actual()
        bitacora = _bitacora_con_presupuesto(
            capacidad["segundos_presupuesto"],
            avisar=_avisador(clave, usuario_id, extra),
            pausa=(lambda: busquedas.estado_de(busqueda_id) == "pausando") if busqueda_id else None)
        resultado: dict = {}
        try:
            resultado = _descubrir_candidatos_nuevos(
                [tipo_producto], bitacora=bitacora,
                capacidad=capacidad,
                solo_indice=indice, vistos=vistos_set, relacionados=pendientes,
                # Los relacionados son la coda de la categoría: los hace la
                # última consulta de la vuelta, no cada una.
                con_relacionados=ultimo)
        except SoftTimeLimitExceeded:
            # Llegó al límite de Celery (no debería: el presupuesto es 3
            # minutos menor). Lo guardado SIGUE guardado; la consulta NO se
            # da por hecha: sigue por el camino del presupuesto agotado.
            logger.warning("La consulta %s de la categoría %s llegó al límite de Celery",
                           indice + 1, tipo_producto)
            db.session.rollback()
            bitacora.pausada = bitacora.sin_presupuesto = True
        except Exception as exc:  # noqa: BLE001
            logger.exception("Falló la consulta %s de la categoría %s",
                             indice + 1, tipo_producto)
            _terminar_busqueda(clave, usuario_id, {
                **extra,
                "error": _motivo_humano(exc, SEGUNDOS_PASO_CATEGORIA)
                         + " Lo que alcanzó a encontrar YA quedó en Candidatos.",
            })
            raise

        # ── En pausa: la consulta NO avanza ─────────────────────────────
        # Lo guardado ya está en la base; las páginas sin abrir volvieron a
        # la fila (`_buscar_y_procesar`), y el cursor se queda en ESTA
        # consulta con lo ya visto. Reanudar = encolar este mismo trozo.
        if bitacora.pausada:
            estado_fila = busquedas.estado_de(busqueda_id) if busqueda_id else "corriendo"
            pidio_la_persona = not bitacora.sin_presupuesto or estado_fila == "pausando"
            if pidio_la_persona:
                _guardar_cursor_categoria(tipo_producto, {
                    "indice": indice, "vistos": sorted(vistos_set), "relacionados": pendientes})
                if busquedas.confirmar_pausa(busqueda_id):
                    _avisador(clave, usuario_id, extra)(-1, "En pausa: lo encontrado ya quedó en Candidatos")
                    soltar(f"busqueda-tiendas:{clave}")
                else:
                    # La reanudaron justo mientras se detenía: se sigue.
                    buscar_categoria_paso.delay(tipo_producto, usuario_id, busqueda_id=busqueda_id)
                return {**extra, **resultado, "estado": "pausada"}
            if estado_fila == "corriendo" and reencolados < _REENCOLADOS_MAX:
                # Se acabó el presupuesto con la consulta a medias: cursor SIN
                # avanzar y otra vez a la cola, solo. Lo ya guardado sigue
                # guardado y lo que no se abrió volvió a `vistos`.
                _guardar_cursor_categoria(tipo_producto, {
                    "indice": indice, "vistos": sorted(vistos_set), "relacionados": pendientes,
                    "reencolados": reencolados + 1})
                buscar_categoria_paso.delay(tipo_producto, usuario_id, busqueda_id=busqueda_id)
                return {**extra, **resultado, "estado": "continua"}
            # Ya no hay a quién devolverle el hilo (la fila no sigue corriendo,
            # o el freno de seguridad saltó): se da la consulta por hecha.
            logger.warning("La consulta %s de %s se da por hecha sin terminar (fila %s, %s re-encolados)",
                           indice + 1, tipo_producto, estado_fila, reencolados)

        # El cursor avanza SIEMPRE que la consulta se hizo (o se agotó su
        # tiempo): un clic = una consulta. Al cerrar la vuelta se borra.
        _guardar_cursor_categoria(tipo_producto, None if ultimo else {
            "indice": indice + 1, "vistos": sorted(vistos_set),
            "relacionados": pendientes})

        diagnostico = bitacora.resumen()
        diagnostico["nuevos"] = resultado.get("nuevos", 0)
        diagnostico.update({k: extra[k] for k in ("consulta", "consultas", "quedan")})
        _terminar_busqueda(clave, usuario_id, {
            **extra, **resultado,
            "nuevos": resultado.get("nuevos", 0),
            "diagnostico": diagnostico,
        })
        return {**extra, **resultado}


# La tarea `buscar_candidatos_de_categoria` (una sola, de ~7 minutos para
# toda la categoría) se retiró, y después la cadena de trozos que la
# sustituyó dejó de encadenar (ver arriba). `SEGUNDOS_BUSQUEDA_CATEGORIA`
# se conserva: es el tope de reloj de la CATEGORÍA completa, y de él sale
# el mensaje de "tardó demasiado" que `_motivo_humano` sabe explicar.


@celery_app.task(name="buscar_tiendas_catalogo")
def buscar_tiendas_catalogo(limite_productos: int = 0, solo_sin_enlaces: bool = True):
    """Busca cada producto del catálogo en TODAS las tiendas conocidas y
    registra dónde aparece y a qué precio.

    Resuelve el problema de fondo del catálogo: cada producto tenía una
    sola tienda, así que la comparación de precios no tenía con qué
    comparar. Aquí se recorren las tiendas de `app/scraping/tiendas.py`
    (sitemap → fichas candidatas por marca → confirmar modelo en la
    página → extraer precio).

    El precio es SIEMPRE del día: la petición se hace en vivo en cada
    corrida y queda sellada en `precio_verificado_en`. No hay caché de
    precios de por medio.

    Lo que NO hace:
      · No inventa un enlace si no confirmó el modelo EN la página. Una
        coincidencia de marca en el slug no basta — así es como se
        acabaría registrando "bomba Grundfos" apuntando a otra bomba
        Grundfos distinta.
      · No toca los enlaces que ya existen; solo agrega los que faltan
        (se identifica por URL).
      · No evade ningún bloqueo. Una tienda que responde 403 se registra
        como fallida y se sigue con la siguiente.

    Args:
        limite_productos: 0 = todos. Un número los limita, para probar.
        solo_sin_enlaces: True = solo productos con menos de 2 tiendas
            (los que de verdad necesitan comparación).
    """
    app = create_app()
    with app.app_context():
        from app.catalogo.models import (
            Bomba, PanelSolar, Controlador, Tuberia, EnlaceProducto, enlaces_de,
        )
        from app.scraping.cliente import obtener_html
        from app.scraping.extractor import extraer_precio
        from app.scraping.tiendas import (
            TIENDAS, candidatos, confirma_modelo, confirma_tuberia, indice_de_productos,
        )

        inicio = datetime.now(timezone.utc)

        # El índice de cada tienda se baja UNA vez por corrida y se
        # reutiliza para los 56 productos — bajarlo por producto sería
        # multiplicar por 56 el trabajo que se le pide a la tienda.
        indices: dict[str, list[str]] = {}
        for clave in TIENDAS:
            urls, error = indice_de_productos(clave)
            indices[clave] = urls
            logger.info(
                "Índice de %s: %s fichas%s",
                TIENDAS[clave]["nombre"], len(urls), f" (error: {error})" if error else "",
            )

        nuevos = 0
        revisados = 0
        sin_hallazgo = 0

        for tipo_producto, Modelo in (("bomba", Bomba), ("panel_solar", PanelSolar),
                                      ("controlador", Controlador), ("tuberia", Tuberia)):
            productos = Modelo.query.filter(
                Modelo.deleted_at.is_(None),
                Modelo.descontinuado.is_(False),
            ).all()
            for producto in productos:
                existentes = enlaces_de(tipo_producto, producto.id)
                if solo_sin_enlaces and len(existentes) >= 2:
                    continue
                if limite_productos and revisados >= limite_productos:
                    break
                revisados += 1
                ya_registradas = {e.url for e in existentes if e.url}
                hallazgos = 0

                # Una tubería no se confirma por modelo: ver
                # `_señas_de_tuberia`.
                señas = (_señas_de_tuberia(producto)
                         if tipo_producto == "tuberia" else None)
                busqueda = (" ".join(señas) if señas else (producto.modelo or ""))

                for clave, tienda in TIENDAS.items():
                    for url in candidatos(indices.get(clave, []), producto.marca or "", busqueda):
                        if url in ya_registradas:
                            continue
                        html, error = obtener_html(url)
                        confirmado = (confirma_tuberia(html, señas) if señas
                                      else confirma_modelo(html, producto.modelo or ""))
                        if not html or not confirmado:
                            continue
                        precio, metodo = extraer_precio(html)
                        db.session.add(EnlaceProducto(
                            tipo_producto=tipo_producto,
                            producto_id=producto.id,
                            tienda=tienda["nombre"],
                            url=url,
                            precio_mxn=precio,
                            precio_verificado_en=datetime.now(timezone.utc) if precio else None,
                            # Lo encontró la rutina, así que ella lo puede
                            # seguir actualizando. Los que captura una
                            # persona nacen 'manual' (el valor por defecto)
                            # y quedan protegidos de la corrida.
                            origen="rutina",
                        ))
                        nuevos += 1
                        hallazgos += 1
                        logger.info(
                            "Encontrado %s#%s '%s' en %s — precio %s (%s)",
                            tipo_producto, producto.id, producto.modelo,
                            tienda["nombre"], precio, metodo or "sin precio legible",
                        )
                        break  # una ficha por tienda basta

                if hallazgos == 0:
                    sin_hallazgo += 1
                db.session.commit()

        duracion = (datetime.now(timezone.utc) - inicio).total_seconds()
        logger.info(
            "buscar_tiendas_catalogo terminó en %.1fs — %s productos revisados, "
            "%s enlaces nuevos, %s sin hallazgo",
            duracion, revisados, nuevos, sin_hallazgo,
        )
        return {
            "duracion_s": duracion,
            "revisados": revisados,
            "enlaces_nuevos": nuevos,
            "sin_hallazgo": sin_hallazgo,
        }


@celery_app.task(name="actualizar_denue")
def actualizar_denue():
    """Recarga el DENUE de Yucatán, pero SOLO si INEGI publicó algo nuevo.

    Frecuencia y por qué: INEGI libera DENUE para todo el país de una vez, y
    lo hace un par de veces al año (comprobado: los archivos de Yucatán,
    CDMX y Aguascalientes tienen la MISMA fecha de publicación). Así que:

      · Diario o semanal sería tirar 10 MB y 37 s de recarga para volver a
        cargar exactamente lo mismo, decenas de veces por cada publicación
        real.
      · Anual (como el clima) se quedaría corto: si INEGI publica en mayo y
        la tarea corre en enero, el catálogo de negocios se queda medio año
        desactualizado.

    El punto medio es MENSUAL, y barato: la tarea no descarga nada de
    entrada — pregunta por la fecha de publicación con un HEAD (una petición
    diminuta) y solo si cambió respecto a la última vez baja el archivo y
    recarga la tabla. O sea el trabajo pesado ocurre las ~2 veces al año que
    de verdad hay datos nuevos, y las otras 10 corridas cuestan una cabecera
    HTTP.

    A diferencia del clima, esto NO pone la app en mantenimiento: la recarga
    usa TRUNCATE + INSERT dentro de una transacción, así que quien consulte
    el mapa mientras tanto sigue viendo los negocios de antes hasta que la
    transacción cierra.
    """
    # Necesario para invocar denue_carga.py; justificación de B603/B607 más
    # abajo, junto al propio subprocess.run.
    import subprocess  # nosec B404
    import sys
    import tempfile
    import urllib.request
    from pathlib import Path

    from sqlalchemy import text

    URL = "https://www.inegi.org.mx/contenidos/masiva/denue/denue_31_csv.zip"
    CLAVE_META = "denue:publicado"

    try:
        req = urllib.request.Request(URL, method="HEAD",
                                     headers={"User-Agent": "SIMDES-milpa-maya-yucatan/1.0"})
        # `URL` es un literal fijo, sin nada dinámico de por medio; no hay
        # entrada que pueda cambiar esquema ni dominio.
        with urllib.request.urlopen(req, timeout=60) as resp:  # nosec B310
            publicado = resp.headers.get("Last-Modified", "")
    except Exception as exc:  # noqa: BLE001
        logger.warning("No se pudo consultar la fecha de publicación de DENUE: %s", exc)
        return {"estado": "sin_respuesta", "error": str(exc)}

    app = create_app()
    with app.app_context():
        anterior = db.session.execute(
            text("SELECT valor FROM gis.metadato WHERE clave = :c"), {"c": CLAVE_META},
        ).scalar() or ""

    if publicado and publicado == anterior:
        logger.info("DENUE sin cambios (publicado %s) — no se descarga nada", publicado)
        return {"estado": "sin_cambios", "publicado": publicado}

    logger.info("DENUE nuevo (%s, antes %s) — descargando y recargando", publicado, anterior or "nunca")
    guion = Path(__file__).resolve().parent.parent / "scripts" / "denue_carga.py"
    # Directorio TEMPORAL, no `scripts/data/`: dentro del contenedor esta
    # tarea corre como `appuser` (uid 1001) y ese directorio pertenece al
    # host (uid 1000) — falla con `Permission denied`, comprobado al
    # ejecutarla. El CSV es solo un intermedio; lo que se conserva es la
    # tabla, así que un temporal es exactamente lo que corresponde.
    with tempfile.TemporaryDirectory(prefix="denue-") as tmp:
        # `sys.executable` y no la cadena "python" (B607): así se invoca
        # exactamente el mismo intérprete que ya está corriendo esta tarea
        # —el de este venv/contenedor—, sin depender de qué "python" resuelva
        # el PATH en ese momento. Args en lista y `shell=False` (por
        # defecto): B603 pide confirmar que la entrada no es de fuera, y no
        # lo es — `guion` sale de `Path(__file__)` (ruta fija del propio
        # paquete) y `tmp` lo genera `tempfile`, ninguno de los dos llega
        # desde una petición ni de un usuario.
        res = subprocess.run(  # noqa: S603  # nosec B603
            [sys.executable, str(guion), "--destino", tmp],
            capture_output=True, text=True, timeout=1800,
        )
    if res.returncode != 0:
        logger.error("La recarga de DENUE falló: %s", res.stderr[-800:])
        return {"estado": "fallo", "error": res.stderr[-800:]}

    with app.app_context():
        db.session.execute(text("""
            INSERT INTO gis.metadato (clave, valor, actualizado_en)
            VALUES (:c, :v, now())
            ON CONFLICT (clave) DO UPDATE SET valor = :v, actualizado_en = now()
        """), {"c": CLAVE_META, "v": publicado})
        db.session.commit()
    logger.info("DENUE recargado. %s", res.stdout.strip().splitlines()[-1] if res.stdout else "")

    # Las teselas de negocios que pinta el mapa (y que se descargan para usar
    # sin conexión) salen de la tabla recién cargada. Sin esto el mapa
    # seguiría mostrando el DENUE anterior; con el archivo nuevo, los clientes
    # con la descarga hecha reciben el aviso de actualización (ETag distinto).
    # Un fallo aquí no deshace la recarga: se informa aparte.
    generador = Path(__file__).resolve().parent.parent / "scripts" / "denue_pmtiles.py"
    with tempfile.TemporaryDirectory(prefix="negocios-") as tmp:
        teselas = subprocess.run(  # noqa: S603  # nosec B603
            [sys.executable, str(generador), "--tmp-dir", tmp,
             "--salida-dir", app.config["RELIEVE_DATA_DIR"]],
            capture_output=True, text=True, timeout=1800,
        )
    if teselas.returncode != 0:
        # El caso típico en el servidor: el contenedor (uid 1001) sin permiso
        # de escritura en el directorio de datos que sirve nginx.
        logger.error("DENUE recargado, pero no se regeneraron sus teselas: %s", teselas.stderr[-800:])
        return {"estado": "recargado_sin_teselas", "publicado": publicado, "error": teselas.stderr[-800:]}
    return {"estado": "recargado", "publicado": publicado}


# ═══════════════════════════════════════════════════════════════════════════
# Documento de propuesta (PDF)
# ═══════════════════════════════════════════════════════════════════════════

@celery_app.task(name="rescatar_reportes_colgados")
def rescatar_reportes_colgados():
    """Marca como fallidos los documentos que llevan demasiado 'generando'.

    ── Por qué hace falta si la tarea ya captura sus errores ───────────

    Porque el `try/except` de `generar_reporte_proyecto` solo cubre los
    fallos DENTRO de la función. Un fallo al DESPACHARLA —una firma que
    cambió y un worker que todavía no la tiene, que es exactamente lo que
    pasó— revienta antes de entrar, así que esa red nunca se despliega.

    Y el resultado no fue un error visible sino algo peor: cinco filas se
    quedaron en 'generando' durante días, con la pantalla diciendo
    "generando el documento…" para siempre. Un fallo que se anuncia se
    arregla; uno que se queda esperando, no.

    Esto es la red de FUERA: no sabe por qué falló, pero sabe que un PDF
    que tarda diez minutos no está tardando, está caído.
    """
    from datetime import timedelta

    from app.common.eventos import publicar
    from app.data import MINUTOS_REPORTE_COLGADO
    from app.reportes.models import Reporte

    app = create_app()
    with app.app_context():
        limite = datetime.now(timezone.utc) - timedelta(
            minutes=MINUTOS_REPORTE_COLGADO)
        colgados = Reporte.query.filter(
            Reporte.estado == "generando",
            Reporte.created_at < limite,
        ).all()
        if not colgados:
            return 0

        for reporte in colgados:
            reporte.estado = "error"
            reporte.error_mensaje = (
                f"El documento no llegó a generarse en "
                f"{MINUTOS_REPORTE_COLGADO} minutos. Vuelve a pedirlo; si "
                f"sigue fallando, avisa a soporte.")
            logger.error(
                "Reporte %s del proyecto %s colgado en 'generando' desde %s "
                "— marcado como error", reporte.id, reporte.proyecto_id,
                reporte.created_at)

        db.session.commit()

        # El aviso va DESPUÉS del commit: si se publicara antes y el commit
        # fallara, el usuario recibiría un aviso de algo que no ocurrió.
        for reporte in colgados:
            try:
                publicar("REPORTE_LISTO",
                         {"reporte_id": reporte.id,
                          "proyecto_id": reporte.proyecto_id,
                          "estado": "error"},
                         usuario_id=int(reporte.usuario_id))
            except Exception:  # noqa: BLE001
                # Sin Redis el aviso se pierde, pero la fila ya quedó en
                # 'error': al recargar se ve. Lo que no puede es tumbar el
                # rescate de los demás.
                logger.exception("No se pudo avisar del reporte %s", reporte.id)

        return len(colgados)


@celery_app.task(name="generar_reporte_proyecto", bind=True, max_retries=2)
def generar_reporte_proyecto(self, proyecto_id: int, usuario_id: str,
                             tipo: str = "propuesta",
                             reporte_id: int | None = None,
                             escenario: str = "neutro",
                             zona_numero: int | None = None,
                             solo_escenario: str | None = None,
                             paleta: str | None = None):
    """Genera el documento y, si falla, lo deja dicho.

    La generación en sí está en `_generar_reporte`. Esto solo es la red:
    un fallo aquí no puede quedarse en silencio, porque del otro lado hay
    alguien esperando un documento.
    """
    try:
        return _generar_reporte(self, proyecto_id, usuario_id, tipo, reporte_id,
                                escenario, zona_numero, solo_escenario, paleta)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Falló la generación del reporte del proyecto %s",
                         proyecto_id)
        _marcar_reporte_con_error(reporte_id, usuario_id, proyecto_id, str(exc))
        raise


def _generar_reporte(self, proyecto_id: int, usuario_id: str,
                     tipo: str, reporte_id: int | None,
                     escenario: str = "neutro",
                     # "Separar por zona" (guardar_proyecto/routes.py): este
                     # documento es de UNA sola zona, no el combinado de
                     # siempre. `None` (por omisión) es el camino de
                     # siempre para toda parcela de una sola bomba, y
                     # también el documento COMBINADO de una parcela con
                     # varias.
                     zona_numero: int | None = None,
                     # Solo un escenario ('neutro' prudente | 'estudio'
                     # optimista); `None` = los dos en un documento (pedido:
                     # "dar la opción de generar cuál escenario quiero y la
                     # opción de generar ambos en uno solo").
                     solo_escenario: str | None = None,
                     paleta: str | None = None):
    """Construye el PDF de un proyecto y registra la fila en reportes.reporte.

    Corre en el worker y no en la petición: ver la cabecera de
    app/reportes/routes.py. Al terminar publica REPORTE_LISTO dirigido al
    usuario que lo pidió — solo a él: un documento de la parcela de alguien
    no se le anuncia a la plataforma entera.

    El permiso NO se comprueba aquí. Aquí ya no hay JWT ni petición; lo
    verificó la ruta antes de encolar. Repetirlo con los datos que llegan
    por el mensaje sería confiar en el propio mensaje, que es justo lo que
    no se puede hacer.

    ── Todo desde lo guardado ──────────────────────────────────────────

    Cada zona guarda su resultado completo en los dos escenarios, con el
    equipo que cumplía y sus precios (`por_zona.calculo_de_proyecto`). El
    documento se arma de ahí sin recalcular el motor ni volver a preguntarle
    al catálogo: así el papel y la pantalla dicen lo mismo, y la lista de
    compra suma lo mismo en los dos. Los dos escenarios van siempre en el
    mismo documento; `escenario` solo sigue viajando para la fila de
    `Reporte`.
    """
    from app.calculos.models import ProyectoDimensionamiento, ProyectoZona
    from app.calculos.por_zona import calculo_de_proyecto, zonas_con_datos
    from app.common.eventos import publicar
    from app.reportes import generador
    from app.reportes.models import Reporte

    app = create_app()
    with app.app_context():
        def avanzar(pct: int, paso: str) -> None:
            """Deja dicho por dónde va, y lo publica.

            Cada paso hace su commit: si la tarea muere a mitad, lo último
            que se supo queda en la base. Un progreso que solo vive en
            memoria no sirve para nada cuando el proceso se cae, que es
            justo cuando hace falta saber dónde se quedó.

            Nunca tumba la generación: el documento importa más que la
            barra. Si el commit del progreso falla, se sigue.
            """
            if not reporte_id:
                return
            try:
                fila = db.session.get(Reporte, reporte_id)
                if fila is None:
                    return
                fila.progreso = pct
                fila.paso = paso[:80]
                db.session.commit()
                publicar("REPORTE_PROGRESO",
                     {"reporte_id": reporte_id, "proyecto_id": proyecto_id,
                      "progreso": pct, "paso": paso},
                     usuario_id=int(usuario_id))
            except Exception:  # noqa: BLE001
                logger.debug("No se pudo anotar el progreso del reporte %s",
                             reporte_id, exc_info=True)
                db.session.rollback()

        avanzar(5, "Buscando el proyecto")
        proyecto = ProyectoDimensionamiento.query.filter(
            ProyectoDimensionamiento.id == proyecto_id,
            ProyectoDimensionamiento.deleted_at.is_(None),
        ).first()
        if proyecto is None:
            logger.warning("Reporte cancelado: proyecto %s no existe", proyecto_id)
            return {"estado": "sin_proyecto", "proyecto_id": proyecto_id}

        avanzar(30, "Leyendo el cálculo de cada zona")
        zonas = zonas_con_datos(calculo_de_proyecto(proyecto))
        # Cuántos pozos tiene la PARCELA, no cuántos se pudieron calcular:
        # una zona sin mecates sembrados no guarda fila y el documento
        # declararía menos pozos de los que hay en el terreno.
        zonas_totales = (len(proyecto.parcela.zonas_extra) + 1
                         if proyecto.parcela is not None else len(zonas))
        proyecto_zona_id = None
        if zona_numero is not None:
            zonas = [z for z in zonas if z["numero"] == zona_numero]
            fila_zona = (ProyectoZona.query
                         .filter_by(proyecto_id=proyecto.id, numero=zona_numero)
                         .first())
            if fila_zona is None or not zonas:
                raise ValueError(
                    f"La zona {zona_numero} no está calculada para este proyecto.")
            proyecto_zona_id = fila_zona.id
        if not zonas:
            # Un proyecto de antes de que se guardara el resultado completo.
            # Inventar el documento con números de hoy no sería el suyo.
            raise ValueError(
                "Este proyecto no guardó el resultado de su cálculo. Vuelve a "
                "dimensionar la parcela para generar el documento.")

        if solo_escenario:
            zonas = [{**z, "resultados": {k: v for k, v in z["resultados"].items()
                                          if k == solo_escenario} or z["resultados"]}
                     for z in zonas]
        avanzar(60, "Dibujando el documento")
        contenido = generador.construir_pdf(
            proyecto, zonas, tipo=tipo, zona_numero=zona_numero,
            zonas_totales=zonas_totales, paleta=paleta)
        avanzar(90, "Guardando el archivo")
        ruta, sha = generador.escribir(proyecto, contenido, zona=zona_numero)

        # La fila ya existe desde que se encoló, en estado `generando`:
        # así un documento en curso se ve desde cualquier dispositivo. Aquí
        # solo se completa. Si por lo que sea no llegó (una tarea encolada
        # antes de este cambio), se crea.
        reporte = (db.session.get(Reporte, reporte_id) if reporte_id else None)
        if reporte is None:
            reporte = Reporte(proyecto_id=proyecto.id,
                              usuario_id=int(usuario_id), tipo=tipo,
                              escenario=escenario)
            db.session.add(reporte)
        # `None` = documento combinado (o parcela de una sola zona); con
        # `zona_numero` es el separado de ESA zona, ver el interruptor
        # "separar por zona" en calculos/routes.py.
        reporte.proyecto_zona_id = proyecto_zona_id
        # Con el escenario en el título solo si trae UNO: por omisión trae
        # los dos.
        reporte.titulo = (
            ("Detalle técnico" if tipo == "tecnico" else "Propuesta")
            + (f" ({generador.nombre_escenario(solo_escenario).lower()})" if solo_escenario else "")
            + (f", zona {zona_numero}" if zona_numero is not None else "")
            + f": {proyecto.nombre_proyecto or proyecto.id}")
        reporte.archivo_url = str(ruta)
        reporte.tamano_bytes = len(contenido)
        reporte.hash_archivo = sha
        reporte.estado = "listo"
        reporte.generado_en = datetime.now(timezone.utc)
        # 100 y el paso en blanco: un "generando el documento…" que se queda
        # colgado al 90 se lee como que algo falló.
        reporte.progreso = 100
        reporte.paso = None
        reporte.error_mensaje = None
        db.session.commit()

        logger.info("Reporte %s generado (%s bytes) para proyecto %s",
                    reporte.id, len(contenido), proyecto_id)

        # Después del commit, nunca antes: si se avisara primero, el cliente
        # podría pedir el reporte antes de que su fila existiera.
        publicar("REPORTE_LISTO",
                 {"reporte_id": reporte.id, "proyecto_id": proyecto.id},
                 usuario_id=int(usuario_id))
        # El panel cuenta reportes generados, así que también le toca
        # revalidar — a los de nivel investigador, no a todo el mundo.
        publicar("PANEL_CAMBIO", {"motivo": "reporte"})

        return {"estado": "listo", "reporte_id": reporte.id,
                "bytes": len(contenido)}


def _marcar_reporte_con_error(reporte_id: int | None, usuario_id: str,
                              proyecto_id: int, motivo: str) -> None:
    """Deja constancia de un documento que no salió.

    Antes un fallo no dejaba NADA —ni fila, ni aviso— y el usuario se
    quedaba esperando un documento que nunca iba a llegar, sin forma de
    saberlo. Con la fila en `error` al menos se ve, y quien da soporte
    tiene el motivo sin ir a los registros del worker.
    """
    if not reporte_id:
        return
    from app.common.eventos import publicar
    from app.reportes.models import Reporte

    app = create_app()
    with app.app_context():
        reporte = db.session.get(Reporte, reporte_id)
        if reporte is None:
            return
        reporte.estado = "error"
        reporte.error_mensaje = motivo[:500]
        db.session.commit()
        publicar("REPORTE_LISTO",
                 {"reporte_id": reporte.id, "proyecto_id": proyecto_id,
                  "estado": "error"},
                 usuario_id=int(usuario_id))


@task_failure.connect
def _reporte_que_no_llego_a_empezar(sender=None, exception=None, args=None,
                                    kwargs=None, **_):
    """La red de `generar_reporte_proyecto` que su propio `try` no puede ser.

    Si la tarea revienta ANTES de entrar a su cuerpo —un mensaje con más
    argumentos de los que acepta el worker, que es lo que pasó cuando el API
    empezó a mandar la zona y el worker seguía con el código anterior—, no
    hay `except` que la atrape. `rescatar_reportes_colgados` la marcaba al
    cabo de 10 minutos, y mientras tanto el aviso decía "Preparando tu
    propuesta… 0 %" sin moverse. Con la señal de fallo de Celery se marca en
    el mismo segundo.

    Solo toca filas que siguen en 'generando': un fallo de DENTRO ya lo dejó
    en 'error' `_marcar_reporte_con_error`, y avisar dos veces es ruido.
    """
    if getattr(sender, "name", None) != "generar_reporte_proyecto":
        return
    args, kwargs = list(args or ()), dict(kwargs or {})
    nombres = ("proyecto_id", "usuario_id", "tipo", "reporte_id")
    valores = {n: (args[i] if i < len(args) else kwargs.get(n))
               for i, n in enumerate(nombres)}
    if not valores["reporte_id"] or valores["usuario_id"] is None:
        return
    from app.reportes.models import Reporte

    app = create_app()
    with app.app_context():
        reporte = db.session.get(Reporte, valores["reporte_id"])
        if reporte is None or reporte.estado != "generando":
            return
    _marcar_reporte_con_error(
        valores["reporte_id"], valores["usuario_id"], valores["proyecto_id"],
        f"El documento no pudo empezar a generarse ({type(exception).__name__}). "
        "Vuelve a pedirlo; si sigue fallando, avisa a soporte.")


# ═══════════════════════════════════════════════════════════════════════════
# "Buscar más tiendas", a demanda
# ═══════════════════════════════════════════════════════════════════════════
#
# Esta búsqueda tarda segundos: consulta a varios motores y luego abre cada
# resultado uno por uno, con su pausa entre peticiones (cliente.py respeta
# robots.txt y no mashea a nadie), y alguno es una ficha en PDF que hay que
# descargar y leer entera.
#
# Vivía DENTRO de la petición HTTP. Funcionaba —el paso a paso ya salía por
# el bus de eventos, aparte de la respuesta— pero ocupaba un worker de
# gunicorn todo ese rato: con cuatro workers, cuatro búsquedas simultáneas
# dejaban el API sin atender a nadie más. Y una búsqueda que tarda más que
# el tiempo de espera del proxy se perdía entera aunque el trabajo se
# hubiera hecho.
#
# Aquí abajo corre en el worker. La ruta valida, encola y contesta 202; el
# resultado llega por donde ya llegaba el progreso.

def _avisador(clave: str, usuario_id: int, extra: dict):
    """El `avisar` de la bitácora, atado al bus de eventos.

    SOLO a quien pulsó el botón: el trabajo de un técnico no se le anuncia
    al panel entero.
    """
    import time
    ultimo = [0.0]

    def avisar(pct: int, paso: str) -> None:
        publicar("BUSQUEDA_TIENDAS_PROGRESO",
                 {"clave": clave, "progreso": pct, "paso": paso, **extra},
                 usuario_id=usuario_id)
        # Y en Redis: quien cierra la hoja (o recarga) y vuelve, ve por dónde iba.
        from app.catalogo.busquedas import anotar_paso
        anotar_paso(extra.get("busqueda_id"), pct, paso)
        # El latido de la fila (sin él, el rescate la daría por muerta) y el
        # candado de la búsqueda: un paso ahora puede durar varios minutos,
        # más de lo que dura el candado que tomó la ruta.
        if time.monotonic() - ultimo[0] >= 10:
            ultimo[0] = time.monotonic()
            from app.catalogo.routes import _CANDADO_BUSQUEDA_S
            from app.common.candado import renovar
            renovar(f"busqueda-tiendas:{clave}", _CANDADO_BUSQUEDA_S)
            if extra.get("busqueda_id"):
                from app.catalogo.busquedas import latir
                latir(extra["busqueda_id"])
    return avisar


def _terminar_busqueda(clave: str, usuario_id: int, extra: dict) -> None:
    """El aviso final. Es lo que la pantalla espera para dejar de pintar la
    barra y enseñar el recuento, así que tiene que salir SIEMPRE — también
    cuando la búsqueda revienta. Sin él, el botón se queda en "Buscando…"
    para siempre y no hay forma de saber que ya no hay nadie trabajando.
    """
    from app.common.candado import soltar
    soltar(f"busqueda-tiendas:{clave}")
    # Sin nada encontrado PORQUE los buscadores bloquearon, la búsqueda no «terminó sin novedades»: no se pudo hacer.
    diag = extra.get("diagnostico") or {}
    motivos = diag.get("motivos") or {}
    if not extra.get("error") and not diag.get("encontrados") and motivos.get("buscadores_bloqueados"):
        directo = (" También se probó directo en las tiendas conocidas y Home Depot, sin encontrar el producto."
                   if motivos.get("via_tiendas_directas") else "")
        extra = {**extra, "error": "No se pudo buscar: los buscadores bloquearon al servidor por un rato "
                                   "(demasiadas búsquedas seguidas). No es que no haya tiendas; intenta en una hora."
                                   + directo}
    # El aviso queda en la base (catalogo.busqueda_tiendas): la campana lo
    # enseña después aunque se recargue, se cambie de aparato o la
    # siguiente búsqueda de la misma clave arranque.
    fila = None
    try:
        from app.catalogo.busquedas import terminar
        fila = terminar(clave, usuario_id, extra)
    except Exception:  # noqa: BLE001 — el aviso final sale aunque la base falle
        from app import db
        db.session.rollback()
        logger.exception("No se pudo guardar el final de la búsqueda %s", clave)
    publicar("BUSQUEDA_TIENDAS_LISTA", {"clave": clave, **extra,
                                        **({"busqueda": fila.to_dict()} if fila else {})},
             usuario_id=usuario_id)


# Cuánto se le deja a una búsqueda antes de darla por colgada.
#
# Hace falta un tope porque el cuelgue ya pasó: `ddgs` abre sus propios
# backends (Wikipedia, Brave, Google) y una de esas peticiones se quedó
# leyendo para siempre, con la tarea viva y sin avanzar más de 20 minutos.
# Sin `soft_time_limit` Celery no interrumpe nada: la tarea retiene su
# hueco del pool y la pantalla espera un aviso final que no va a llegar.
#
# Cuatro minutos es holgado para lo que tarda de verdad (66 s la búsqueda
# más lenta medida, con ocho páginas y una ficha en PDF). El límite duro va
# 30 s por detrás del blando, para que dé tiempo a publicar el aviso final
# antes de que Celery mate el proceso sin contemplaciones.
#
# Subidos de 240/270 a 600/660 por lo mismo que el paso de categoría
# (`SEGUNDOS_PASO_CATEGORIA`): el límite duro mataba con SIGKILL y la búsqueda
# se quedaba «corriendo». Estas búsquedas son de una sola consulta y no se
# pueden partir, así que el límite es una red y el tiempo de espera por
# silencio de `scraping/cliente.py` es quien las acota.
SEGUNDOS_BUSQUEDA_TIENDAS = 600
SEGUNDOS_BUSQUEDA_TIENDAS_DURO = 660


def _motivo_humano(exc: Exception, segundos_limite: int = SEGUNDOS_BUSQUEDA_TIENDAS) -> str:
    """El fallo en español y sin códigos crudos (§13 del sistema de diseño).

    `str(exc)` de una excepción de psycopg2 o de `requests` es una traza
    para quien programa, no una frase para quien está mirando la pantalla:
    llegó a verse un "value too long for type character varying(200)" en la
    lista del catálogo. El detalle completo queda en el log, que es donde
    sirve.

    `segundos_limite` es el `soft_time_limit` de la tarea que llama —cada
    una tiene el suyo, la búsqueda por categoría dura más que la de un
    producto— para que el mensaje diga el minutaje correcto y no el de
    otra tarea.
    """
    if isinstance(exc, SoftTimeLimitExceeded):
        return ("La búsqueda tardó más de "
                f"{segundos_limite // 60} minutos y se detuvo. "
                "Suele ser un buscador que no responde. Vuelve a intentarlo.")
    return ("La búsqueda falló por un problema del sistema. "
            "Ya quedó registrado para revisarlo.")


@celery_app.task(name="buscar_mas_tiendas_producto",
                 soft_time_limit=SEGUNDOS_BUSQUEDA_TIENDAS,
                 time_limit=SEGUNDOS_BUSQUEDA_TIENDAS_DURO)
def buscar_mas_tiendas_producto_tarea(recurso: str, producto_id: int,
                                      usuario_id: int, busqueda_id: int | None = None):
    """Más tiendas para un producto YA aprobado del catálogo real.

    Los hallazgos entran como CANDIDATOS ligados a este producto, no
    directo a sus enlaces: esta es la web abierta, y lo que se lea de una
    página ajena alimenta el motor de dimensionamiento. Mismo criterio que
    la tercera pasada del bot mensual — ver `descubrir_productos_candidatos`
    y la cabecera de scraping/busqueda_abierta.py.
    """
    from sqlalchemy.exc import IntegrityError

    from app.catalogo.models import EnlaceProducto, ProductoCandidato
    from app.catalogo.routes import _resolver_producto
    from app.scraping.busqueda_abierta import Bitacora, buscar_mas_tiendas

    app = create_app()
    with app.app_context():
        clave = f"{recurso}:{producto_id}"
        # `busqueda_id`: la fila en la base. Con ella late (el rescate no la da
        # por muerta) y guarda su bitácora para quien vuelva a abrir la hoja.
        extra = {"recurso": recurso, "producto_id": producto_id,
                 **({"busqueda_id": busqueda_id} if busqueda_id else {})}
        try:
            from app.catalogo.busquedas import arrancar
            arrancar(busqueda_id)
            tipo_producto, producto = _resolver_producto(recurso, producto_id)
            if producto is None:
                # Se borró entre encolar y arrancar. No es un fallo del
                # sistema y no merece un reintento.
                _terminar_busqueda(clave, usuario_id,
                                   {**extra, "error": "El producto ya no existe."})
                return {"estado": "sin_producto"}

            # Las tiendas que este producto YA tiene. Solo las suyas: es lo
            # que hace que el resumen pueda decir "la búsqueda ya está
            # agotada para ese modelo".
            urls_conocidas = {
                e.url for e in EnlaceProducto.query.filter_by(
                    tipo_producto=tipo_producto, producto_id=producto.id,
                ).all() if e.url
            }

            bitacora = Bitacora(avisar=_avisador(clave, usuario_id, extra))
            from app.catalogo.capacidad import capacidad_actual
            from app.catalogo.formas import formas_para
            encontrados = buscar_mas_tiendas(
                producto.marca, producto.modelo, tipo_producto, bitacora=bitacora,
                capacidad=capacidad_actual(),
                **_kw_si_acepta(buscar_mas_tiendas, aprendidas=formas_para(tipo_producto)))
            nuevos = 0
            filas_nuevas = []
            for hallazgo in encontrados:
                url = hallazgo.get("url")
                if not url:
                    continue
                tipo = hallazgo.pop("tipo_producto", tipo_producto)
                if tipo != tipo_producto:
                    # Se reclasificó (un kit de bomba buscando tiendas de un controlador): es otro equipo,
                    # y ligarlo a ESTE producto lo apuntaría a un id de otra tabla.
                    bitacora.descarta("otro_producto", url)
                    continue
                if url in urls_conocidas:
                    # Una tienda que este producto YA tiene no es un fallo:
                    # es la señal de que la búsqueda está agotada para ese
                    # modelo, y el resumen lo dice con esas palabras.
                    bitacora.descarta("ya_conocida")
                    continue
                urls_conocidas.add(url)

                # `uq_producto_candidato_url` es (tipo_producto, url), o sea
                # GLOBAL por tipo, no por producto. Mirar solo los candidatos
                # ligados a ESTE producto dejaba pasar una URL que ya estaba
                # registrada como candidata de otro, y el INSERT reventaba la
                # búsqueda entera: se abrieron ocho páginas y no se guardó
                # ninguna. Se consulta como lo hace el barrido mensual
                # (`descubrir_productos_candidatos`), que sí acierta.
                if ProductoCandidato.query.filter_by(
                        tipo_producto=tipo, url=url).first():
                    bitacora.descarta("ya_registrada")
                    continue

                hallazgo["producto_relacionado_id"] = producto.id
                _sanear_divisa_y_ficha(hallazgo)
                documentos = _extraer_documentos(hallazgo)
                # Cada alta en su punto de retorno: dos búsquedas a la vez
                # sobre productos distintos pueden encontrar la MISMA tienda,
                # y la comprobación de arriba no cierra esa carrera. Con el
                # savepoint, un choque cuesta ese candidato y no los demás.
                try:
                    with db.session.begin_nested():
                        fila_nueva = ProductoCandidato(tipo_producto=tipo, **hallazgo)
                        _registrar_documentos(fila_nueva, documentos)
                        db.session.add(fila_nueva)
                    filas_nuevas.append(fila_nueva)
                    nuevos += 1
                except IntegrityError:
                    logger.info("Candidato ya registrado por otra búsqueda: %s", url)
                    bitacora.descarta("ya_registrada")
            db.session.commit()
            for fila_nueva in filas_nuevas:
                _encolar_documentos(fila_nueva)

            _terminar_busqueda(clave, usuario_id, {
                **extra, "candidatos_nuevos": nuevos,
                "diagnostico": bitacora.resumen()})
            return {"estado": "listo", "candidatos_nuevos": nuevos}
        except Exception as exc:  # noqa: BLE001
            logger.exception("Falló la búsqueda de tiendas de %s#%s",
                             recurso, producto_id)
            db.session.rollback()
            # El aviso va igual: la pantalla tiene que poder dejar de
            # esperar. Ver `_terminar_busqueda`.
            _terminar_busqueda(clave, usuario_id,
                               {**extra, "error": _motivo_humano(exc)})
            raise


_CANCELADA_POR = {
    "descartado": "Producto descartado: búsqueda cancelada.",
    "aprobado": "Producto aprobado: búsqueda cancelada.",
}


@celery_app.task(name="buscar_mas_tiendas_candidato",
                 soft_time_limit=SEGUNDOS_BUSQUEDA_TIENDAS,
                 time_limit=SEGUNDOS_BUSQUEDA_TIENDAS_DURO)
def buscar_mas_tiendas_candidato_tarea(candidato_id: int, usuario_id: int,
                                       busqueda_id: int | None = None):
    """Más tiendas para un candidato pendiente de revisión.

    Los hallazgos se cuelgan de `fuentes_adicionales` del propio candidato
    —no crean candidatos nuevos— porque ya se sabe de qué producto se está
    hablando: lo que falta es dónde más comprarlo.
    """
    import uuid as _uuid

    from app.catalogo.models import ProductoCandidato
    from app.scraping.busqueda_abierta import Bitacora, buscar_mas_tiendas

    app = create_app()
    with app.app_context():
        clave = f"candidato:{candidato_id}"
        extra = {"candidato_id": candidato_id,
                 **({"busqueda_id": busqueda_id} if busqueda_id else {})}
        try:
            from app.catalogo.busquedas import arrancar
            arrancar(busqueda_id)
            candidato = db.session.get(ProductoCandidato, candidato_id)
            if candidato is None or candidato.estado != "pendiente":
                _terminar_busqueda(clave, usuario_id, {
                    **extra,
                    "error": "El candidato ya no está pendiente de revisión."})
                return {"estado": "sin_candidato"}

            ahora = datetime.now(timezone.utc)
            urls_conocidas = {candidato.url} | {
                f.get("url") for f in (candidato.fuentes_adicionales or [])
                if f.get("url")
            }

            # Descartarlo o aprobarlo a media búsqueda la CANCELA: se mira la
            # base antes de abrir cada página (como mucho una vez por segundo,
            # ver Bitacora.pidio_pausa) y, al acabar, otra vez antes de escribir.
            # Reportado: se descartó un candidato y el bot siguió buscándolo
            # 73 s más (prod, candidato 347); si hubiera encontrado tiendas,
            # las habría colgado del descartado.
            def estado_ahora() -> str | None:
                e = db.session.execute(
                    sa.select(ProductoCandidato.estado)
                    .where(ProductoCandidato.id == candidato_id)).scalar()
                db.session.commit()  # suelta la transacción: la siguiente mirada ve lo nuevo
                return e

            bitacora = Bitacora(avisar=_avisador(clave, usuario_id, extra),
                                pausa=lambda: estado_ahora() != "pendiente",
                                al_detener="Cancelando: el candidato ya se revisó")
            # Sin modelo se busca con el título de la página: es lo único
            # que trae la tienda cuando el producto es desconocido, y con
            # eso el bot puede encontrarle sus otras tiendas (y de paso su
            # marca y su modelo). Ver la ruta, que ya solo pide esto.
            from app.catalogo.capacidad import capacidad_actual
            from app.catalogo.formas import formas_para
            encontrados = buscar_mas_tiendas(
                candidato.marca, candidato.modelo or candidato.titulo_pagina,
                candidato.tipo_producto, bitacora=bitacora, capacidad=capacidad_actual(),
                **_kw_si_acepta(buscar_mas_tiendas,
                                aprendidas=formas_para(candidato.tipo_producto)))

            estado = estado_ahora()
            if estado != "pendiente":
                _terminar_busqueda(clave, usuario_id, {
                    **extra, "cancelada": True,
                    "error": _CANCELADA_POR.get(estado, "El candidato ya no está pendiente: búsqueda cancelada.")})
                return {"estado": "cancelada"}
            db.session.refresh(candidato)

            fuentes = list(candidato.fuentes_adicionales or [])
            agregadas = 0
            for hallazgo in encontrados:
                url = hallazgo.get("url")
                if not url or url in urls_conocidas:
                    if url:
                        bitacora.descarta("ya_conocida")
                    continue
                urls_conocidas.add(url)
                _sanear_divisa_y_ficha(hallazgo)
                documentos = _extraer_documentos(hallazgo)
                _registrar_documentos(candidato, documentos)
                if documentos:
                    hallazgo["documentos"] = documentos
                fuentes.append({
                    "id": _uuid.uuid4().hex,
                    "url": url,
                    "tienda": hallazgo.get("tienda"),
                    "precio_mxn": hallazgo.get("precio_mxn"),
                    "encontrado_en": ahora.isoformat(),
                    "agregado_a_mano": False,
                    "activo": True,
                    # Sus datos, para compararla dato por dato con las demás.
                    **{k: hallazgo.get(k) for k in _CLAVES_DE_FUENTE if hallazgo.get(k)},
                })
                agregadas += 1

            candidato.fuentes_adicionales = fuentes
            db.session.commit()
            _encolar_documentos(candidato)

            _terminar_busqueda(clave, usuario_id, {
                **extra, "fuentes_agregadas": agregadas,
                "diagnostico": bitacora.resumen()})
            return {"estado": "listo", "fuentes_agregadas": agregadas}
        except Exception as exc:  # noqa: BLE001
            logger.exception("Falló la búsqueda de tiendas del candidato %s",
                             candidato_id)
            db.session.rollback()
            _terminar_busqueda(clave, usuario_id,
                               {**extra, "error": _motivo_humano(exc)})
            raise
