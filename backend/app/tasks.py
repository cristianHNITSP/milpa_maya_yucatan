"""
Definición de tareas asíncronas con Celery para el sistema SIMDES.
Incluye el proceso ETL de actualización climática optimizado y escalable.
"""

import os
import logging
import re
import time
import uuid
from celery import Celery, group, chord
from celery.schedules import crontab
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
# El servidor corre en UTC por defecto (Docker), sin esto los `crontab(...)`
# de más abajo se evalúan en UTC y hay que estar convirtiendo mentalmente
# cada hora a la hora real de Yucatán — con esto, los horarios del
# beat_schedule de abajo SÍ son hora de Mérida tal cual están escritos.
celery_app.conf.timezone = "America/Merida"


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
            enlace_en_pesos, enlaces_de,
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
            precios = [
                e.precio_mxn for e in enlaces_de(tipo_producto, producto.id)
                if enlace_en_pesos(e)
            ]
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
def verificar_candidatos_pendientes():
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
            vigencia_de_oferta,
        )

        inicio_total = datetime.now(timezone.utc)
        # Tope por corrida — mismo espíritu que `LIMITE_POR_TIPO` en
        # busqueda_abierta.py: los candidatos con verificación más antigua
        # (o nunca verificados, `enlace_verificado_en IS NULL` primero) se
        # atienden antes, así que con el tiempo la tarea alcanza a todos en
        # vez de repetir siempre los mismos primeros de la lista.
        TOPE_POR_CORRIDA = 80
        candidatos = (
            ProductoCandidato.query
            .filter_by(estado="pendiente")
            .order_by(ProductoCandidato.enlace_verificado_en.asc().nulls_first())
            .limit(TOPE_POR_CORRIDA)
            .all()
        )

        total_vivos = 0
        total_muertos = 0
        total_descuentos = 0
        nuevos_muertos: list[str] = []

        def _verificar_url(url: str) -> dict:
            """Re-fetch de una URL — misma extracción que usa
            `verificar_precios_catalogo`, pero devuelta como dict porque
            aquí se llama tanto para el origen del candidato como para cada
            fuente de `fuentes_adicionales`."""
            html, error = obtener_html(url)
            if not html:
                return {"activo": False, "error": error}
            puntaje = puntaje_pagina_producto(html, url)
            bruto, moneda_pag, _metodo = extraer_precio_con_moneda(html, url)
            precio_mxn = None
            if bruto is not None and moneda_pag:
                precio_mxn, _cambio, _fecha = a_pesos(bruto, moneda_pag)
            precio_lista_pub, metodo_lista = (None, None)
            if precio_mxn is not None:
                precio_lista_pub, metodo_lista = precio_de_lista(html, precio_mxn)
            vigencia = vigencia_de_oferta(html) if precio_lista_pub else None
            return {
                "activo": True, "puntaje": puntaje, "precio_mxn": precio_mxn,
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

            resultado = _verificar_url(candidato.url)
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
                resultado_fuente = _verificar_url(fuente.get("url") or "")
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

        duracion_total_s = (datetime.now(timezone.utc) - inicio_total).total_seconds()
        logger.info(
            "verificar_candidatos_pendientes terminó en %.1fs — %s de %s vivos, "
            "%s muertos, %s descuentos detectados",
            duracion_total_s, total_vivos, len(candidatos), total_muertos, total_descuentos,
        )
        if nuevos_muertos:
            logger.warning("Candidatos con enlace muerto: %s", "; ".join(nuevos_muertos[:20]))
        return {
            "duracion_s": duracion_total_s,
            "revisados": len(candidatos),
            "vivos": total_vivos,
            "muertos": total_muertos,
            "descuentos": total_descuentos,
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


def _texto_de_pdf(crudo: bytes) -> str | None:
    """Texto de una ficha técnica en PDF, o None si no se pudo leer.

    Recibe BYTES, no texto: decodificar un PDF a str lo corrompe y pypdf
    falla con "Cannot find Root object in pdf" (comprobado en vivo con la
    ficha de Solarever) — por eso existe `obtener_bytes` en
    app/scraping/cliente.py.
    """
    try:
        import io

        from pypdf import PdfReader

        lector = PdfReader(io.BytesIO(crudo))
        return "\n".join((pagina.extract_text() or "") for pagina in lector.pages)
    except Exception as e:  # PDF escaneado (sin capa de texto), cifrado, corrupto
        logger.info("No se pudo extraer texto del PDF: %s", e)
        return None


@celery_app.task(name="validar_fichas_catalogo")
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

        duracion = (datetime.now(timezone.utc) - inicio_total).total_seconds()
        logger.info(
            "validar_fichas_catalogo terminó en %.1fs — %s revisados, %s marcados descontinuados, "
            "%s por revisar a mano, %s sin ficha registrada",
            duracion, revisados, marcados, sospechosos, sin_ficha,
        )
        return {
            "duracion_s": duracion,
            "revisados": revisados,
            "marcados_descontinuados": marcados,
            "por_revisar": sospechosos,
            "sin_ficha": sin_ficha,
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
    """Un candidato PENDIENTE del mismo tipo con la MISMA marca+modelo
    (no la misma URL) — es el mismo producto encontrado en otra
    tienda, no uno nuevo. Coincidencia estricta (las dos normalizadas
    e IGUALES, no solo una contenida en la otra) para no fundir
    productos distintos que comparten marca — a diferencia de
    `_producto_relacionado_de_candidato`, que sí admite coincidencia parcial
    porque ahí el texto de origen es una página entera, no un campo
    `modelo` ya extraído."""
    from app.catalogo.models import ProductoCandidato
    from app.scraping.tiendas import _normalizar

    marca_norm = _normalizar(candidato.get("marca") or "")
    modelo_norm = _normalizar(candidato.get("modelo") or "")
    if len(modelo_norm) < 4 or not marca_norm:
        return None
    for c in ProductoCandidato.query.filter_by(
        tipo_producto=tipo_producto, estado="pendiente",
    ).all():
        if _normalizar(c.modelo or "") == modelo_norm and _normalizar(c.marca or "") == marca_norm:
            return c
    return None


def _como_fuente_de(url_, tienda_, precio_, encontrado_en_):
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
    }


def _descubrir_candidatos_nuevos(tipos_producto: list[str], bitacora=None) -> dict:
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

    for tipo_producto in tipos_producto:
        for candidato in buscar_candidatos(tipo_producto, bitacora=bitacora):
            url = candidato["url"]

            # Ya es un enlace de un producto que SÍ está en el
            # catálogo — no es un candidato nuevo, es justo lo que
            # `buscar_tiendas_catalogo` ya mantiene al día.
            if EnlaceProducto.query.filter_by(url=url).first():
                omitidos_conocidos += 1
                continue

            candidato["producto_relacionado_id"] = _producto_relacionado(
                tipo_producto, candidato,
            )

            existente = ProductoCandidato.query.filter_by(
                tipo_producto=tipo_producto, url=url,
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
                                  "consulta_busqueda"):
                        setattr(existente, campo, candidato.get(campo))
                    existente.estado = "pendiente"
                    existente.reingresado = True
                    reingresados += 1
                    registrar_evento_candidato(
                        existente.id, "reingresado",
                        "Se volvió a encontrar con más datos que cuando se descartó.",
                    )
                    continue
                if existente.estado != "pendiente":
                    continue
                for campo in ("marca", "modelo", "titulo_pagina", "specs_detectadas",
                              "tienda", "precio_mxn", "producto_relacionado_id",
                              "en_peninsula", "envia_zona_rural", "señas_ubicacion",
                              "consulta_busqueda"):
                    setattr(existente, campo, candidato.get(campo))
                actualizados += 1
                continue

            # ── ¿Ya es candidato, pero en otra tienda? ───────────────
            # Mismo producto, URL nueva: no abre un candidato aparte
            # (eso obligaría a revisar dos veces lo mismo) — se suma
            # como fuente. Gana como fila PRINCIPAL el precio más
            # bajo conocido (así el técnico ve de entrada la mejor
            # opción, no la que llegó primero); la que pierde queda
            # archivada en `fuentes_adicionales`, no se descarta.
            hermano = _candidato_hermano(tipo_producto, candidato)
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
                    ))
                    for campo in ("marca", "modelo", "titulo_pagina", "specs_detectadas",
                                  "tienda", "url", "precio_mxn", "producto_relacionado_id",
                                  "en_peninsula", "envia_zona_rural", "señas_ubicacion",
                                  "consulta_busqueda"):
                        setattr(hermano, campo, candidato.get(campo))
                elif not any(f.get("url") == url for f in fuentes):
                    # No duplicar la misma URL si ya se había archivado
                    # en una corrida anterior.
                    fuentes.append(_como_fuente(
                        url, candidato.get("tienda"), candidato.get("precio_mxn"),
                        datetime.now(timezone.utc),
                    ))
                hermano.fuentes_adicionales = fuentes
                fuentes_sumadas += 1
                registrar_evento_candidato(
                    hermano.id, "fuente_agregada",
                    f"Se volvió a encontrar en {candidato.get('tienda') or 'otra tienda'}.",
                )
                continue

            db.session.add(ProductoCandidato(tipo_producto=tipo_producto, **candidato))
            nuevos += 1

        db.session.commit()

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
        from app.scraping.busqueda_abierta import buscar_mas_tiendas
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
                for candidato in buscar_mas_tiendas(producto.marca, producto.modelo, tipo_producto):
                    url = candidato["url"]
                    if EnlaceProducto.query.filter_by(url=url).first():
                        continue
                    if ProductoCandidato.query.filter_by(tipo_producto=tipo_producto, url=url).first():
                        continue
                    candidato["producto_relacionado_id"] = producto.id
                    db.session.add(ProductoCandidato(tipo_producto=tipo_producto, **candidato))
                    tiendas_encontradas += 1
            db.session.commit()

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


@celery_app.task(name="buscar_candidatos_de_categoria",
                 soft_time_limit=SEGUNDOS_BUSQUEDA_CATEGORIA,
                 time_limit=SEGUNDOS_BUSQUEDA_CATEGORIA_DURO)
def buscar_candidatos_de_categoria_tarea(tipo_producto: str, usuario_id: int):
    """Descubre candidatos NUEVOS de UNA sola categoría, a demanda — el
    botón "Buscar" de cada categoría en la pestaña Catálogo (ver
    catalogo/routes.py::buscar_candidatos_de_categoria).

    Es la pasada 1 de `descubrir_productos_candidatos` (la corrida
    mensual, las cinco categorías) pero de una nada más, para cuando hace
    falta completar justo esa parte del catálogo sin esperar al día 1 del
    mes ni barrer las demás. Reportado tal cual: "en cada categoría
    anexa un botón que diga solo buscar para esa categoría... en vez de
    buscar en toda la web de todo, solo busca cierto punto".

    Va a Candidatos, no directo al catálogo real — mismo motivo que
    siempre: una especificación mal leída de una página ajena ahí sería
    un sistema de riego real mal dimensionado, hace falta que alguien la
    confirme primero.
    """
    from app.scraping.busqueda_abierta import Bitacora

    # MISMO bus de eventos que "Buscar más tiendas"
    # (BUSQUEDA_TIENDAS_PROGRESO/LISTA, EstadoBusquedaTiendas.jsx del
    # frontend) — no uno propio: es el mismo tipo de espera (encolar,
    # progreso, recuento final) y reusarlo es lo que le da a este botón
    # la MISMA barra de progreso que ya existe, en vez de uno mudo con
    # solo un ícono que gira. Reportado: "no sale barra de progreso...
    # el botón desaparece" — el primer intento avisaba solo con un toast
    # al final y no decía nada mientras tanto.
    clave = f"categoria:{tipo_producto}"
    extra = {"tipo_producto": tipo_producto}
    app = create_app()
    with app.app_context():
        try:
            bitacora = Bitacora(avisar=_avisador(clave, usuario_id, extra))
            resultado = _descubrir_candidatos_nuevos([tipo_producto], bitacora=bitacora)
            diagnostico = bitacora.resumen()
            # El recuento que de verdad importa aquí no es "encontrados"
            # (páginas que llegaron a ser un candidato válido, lo que ya
            # cuenta `Bitacora`) sino CUÁNTOS de esos son nuevos de
            # verdad: la mayoría de las páginas encontradas terminan
            # siendo la MISMA marca+modelo en otra tienda (se suman como
            # fuente) o un producto ya conocido (se actualiza), no una
            # fila nueva.
            diagnostico["nuevos"] = resultado["nuevos"]
            _terminar_busqueda(clave, usuario_id, {**extra, **resultado,
                                                   "diagnostico": diagnostico})
            return resultado
        except Exception as exc:  # noqa: BLE001
            logger.exception("Falló la búsqueda de candidatos de la categoría %s",
                             tipo_producto)
            _terminar_busqueda(clave, usuario_id,
                               {**extra, "error": _motivo_humano(exc, SEGUNDOS_BUSQUEDA_CATEGORIA)})
            raise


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
                             zona_numero: int | None = None):
    """Genera el documento y, si falla, lo deja dicho.

    La generación en sí está en `_generar_reporte`. Esto solo es la red:
    un fallo aquí no puede quedarse en silencio, porque del otro lado hay
    alguien esperando un documento.
    """
    try:
        return _generar_reporte(self, proyecto_id, usuario_id, tipo, reporte_id,
                                escenario, zona_numero)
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
                     zona_numero: int | None = None):
    """Construye el PDF de un proyecto y registra la fila en reportes.reporte.

    Corre en el worker y no en la petición: ver la cabecera de
    app/reportes/routes.py. Al terminar publica REPORTE_LISTO dirigido al
    usuario que lo pidió — solo a él: un documento de la parcela de alguien
    no se le anuncia a la plataforma entera.

    El permiso NO se comprueba aquí. Aquí ya no hay JWT ni petición; lo
    verificó la ruta antes de encolar. Repetirlo con los datos que llegan
    por el mensaje sería confiar en el propio mensaje, que es justo lo que
    no se puede hacer.

    ── `escenario != "neutro"`: sin recalcular ─────────────────────────

    El proyecto persistido SIEMPRE es 'neutro' en sus columnas reales
    (ver `guardar_proyecto`). Para cualquier otro escenario, el dato
    completo ya está en `proyecto.escenarios_calculados[escenario]` desde
    que se guardó — se lee de ahí y se aplican sus campos EN MEMORIA sobre
    el objeto `proyecto` (mismo `campos_de_resultado` que usa
    `guardar_proyecto`), sin `db.session.add`/`commit`. `construir_pdf`
    los lee como atributos del objeto y no distingue si vinieron de la
    base o de aquí. La mutación nunca llega a la base: ver el
    `try/finally` con `rollback()` al final de esta función.
    """
    from types import SimpleNamespace

    from app.calculos.models import ProyectoDimensionamiento, ProyectoZona, ResultadoCalculo
    from app.calculos.selector import equipo_que_cumple
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
    from app.common.eventos import publicar
    from app.reportes import generador
    from app.reportes.models import Reporte

    from app.reportes.models import Reporte as _Reporte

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
                fila = db.session.get(_Reporte, reporte_id)
                if fila is None:
                    return
                fila.progreso = pct
                fila.paso = paso[:80]
                db.session.commit()
                from app.common.eventos import publicar as _pub
                _pub("REPORTE_PROGRESO",
                     {"reporte_id": reporte_id, "proyecto_id": proyecto_id,
                      "progreso": pct, "paso": paso},
                     usuario_id=int(usuario_id))
            except Exception:  # noqa: BLE001
                logger.debug("No se pudo anotar el progreso del reporte %s",
                             reporte_id, exc_info=True)
                db.session.rollback()

        avanzar(5, "Buscando el proyecto")
        proyecto_real = ProyectoDimensionamiento.query.filter(
            ProyectoDimensionamiento.id == proyecto_id,
            ProyectoDimensionamiento.deleted_at.is_(None),
        ).first()
        if proyecto_real is None:
            logger.warning("Reporte cancelado: proyecto %s no existe", proyecto_id)
            return {"estado": "sin_proyecto", "proyecto_id": proyecto_id}

        if escenario == "neutro":
            # Camino de siempre, sin cambios: el proyecto persistido YA es
            # 'neutro' en sus columnas reales.
            proyecto = proyecto_real
            avanzar(20, "Leyendo el balance de agua mes a mes")
            resultados = (ResultadoCalculo.query
                          .filter_by(proyecto_id=proyecto_id)
                          .order_by(ResultadoCalculo.mes).all())
            # De aquí salen el caudal, la profundidad, la conducción y la
            # distribución que se le pasan al catálogo más abajo. Con
            # `.get("neutro")` a secas, los proyectos que solo guardaron el
            # escenario alterno lo perdían todo y el documento salía sin
            # tubería, sin cinta y sin bomba que cumpliera. Ver
            # `detalle_guardado` en calculos/models.py.
            datos, _clave_detalle = proyecto_real.detalle_guardado("neutro")
        else:
            # Sin recalcular: el dato completo ya está guardado desde que
            # se guardó el proyecto (ver `guardar_proyecto`).
            datos = (proyecto_real.escenarios_calculados or {}).get(escenario)
            if datos is None:
                raise ValueError(
                    f"El escenario '{escenario}' no se calculó para este proyecto.")

            avanzar(20, "Leyendo el balance de agua mes a mes")
            from app.calculos.desde_parcela import contexto as contexto_parcela
            from app.calculos.routes import campos_de_resultado

            # Contexto de la parcela solo para saber de dónde salió la
            # distancia de conducción ("marcado"/"medido") — una consulta
            # barata, no el motor de cálculo: no es lo que este bloque
            # evita repetir.
            de_parcela = (contexto_parcela(proyecto_real.parcela)
                         if proyecto_real.parcela else {})
            campos = campos_de_resultado(datos, de_parcela)
            campos.pop("_cumplen", None)

            # Objeto EN MEMORIA, nunca añadido a la sesión — `construir_pdf`
            # lo lee como si fuera el proyecto real (mismos nombres de
            # atributo), pero nada de esto puede llegar a la base: no es
            # una fila de `ProyectoDimensionamiento`, es una copia con los
            # números de OTRO escenario encima.
            proyecto = SimpleNamespace(
                id=proyecto_real.id, uuid=proyecto_real.uuid,
                parcela=proyecto_real.parcela,
                nombre_proyecto=proyecto_real.nombre_proyecto,
                area_ha=proyecto_real.area_ha,
                metodo_demanda=proyecto_real.metodo_demanda,
                estado_proyecto=proyecto_real.estado_proyecto,
                **campos,
                # La tabla de contraste ("con qué supuestos, y qué daría
                # el otro") se voltea: este documento es "estudio", así que
                # lo que se enseña como alterno es el 'neutro' que sí está
                # persistido — reconstruido con lo mínimo que esa tabla
                # necesita (potencia y costo), no el dict completo, que
                # para 'neutro' nunca se guardó por separado (son sus
                # columnas reales).
                escenarios_calculados={
                    "neutro": {
                        "ingenieria": {
                            "potencia_fv_kwp": (
                                float(proyecto_real.potencia_fv_kwp)
                                if proyecto_real.potencia_fv_kwp else None),
                        },
                        "propuesta": {
                            "costo_total_mxn": (
                                float(proyecto_real.costo_total_mxn)
                                if proyecto_real.costo_total_mxn else None),
                        },
                    },
                },
            )

            # `ResultadoCalculo` transitorios: instanciados pero NUNCA
            # `db.session.add()` — son objetos Python normales hasta que
            # alguien los agrega a la sesión, y aquí nadie lo hace.
            resultados = [
                ResultadoCalculo(
                    proyecto_id=proyecto_id, mes=r["mes"],
                    # Mismo mapeo exacto que `guardar_proyecto` (routes.py).
                    # Ya no hay que dividir entre 30: el motor entrega la
                    # tasa diaria y la columna se llama `eto_mm_dia`, así
                    # que por fin el nombre y el contenido coinciden.
                    eto_mm_dia=r["et0_mm_dia"],
                    deficit_hidrico_m3=r["demanda_m3_mes"],
                    irradiancia_kwh_m2=r["hsp"],
                    energia_requerida_kwh=r.get("energia_requerida_kwh"),
                    energia_disponible_kwh=r.get("energia_disponible_kwh"),
                    balance_energetico=r.get("balance_kwh"),
                )
                for r in (datos.get("agronomia") or {}).get("desglose_mensual", [])
            ]

        # Mismos filtros que usa el dimensionador (brain.py): un ítem
        # descontinuado o soft-eliminado no puede aparecer en una propuesta
        # de compra aunque el proyecto se calculara cuando aún existía.
        def _parametros_del_proyecto():
            """Los parámetros del escenario con el que se calculó el proyecto.

            Los lee el reporte por su cuenta porque rearma la propuesta desde
            lo guardado: si tomara los del escenario por omisión, el papel
            cotizaría con supuestos distintos a los de la pantalla.
            """
            from app.calculos.parametros import cargar as cargar_parametros
            return cargar_parametros(getattr(proyecto_real, "escenario", None))

        def _estructura_de_paneles(tuberias, cumplen):
            """Los perfiles y los metros de riel del arreglo.

            Mismo cálculo que hace el motor. Iba sin pasarse, y por eso el
            documento imprimía la estructura vacía y sin metros.
            """
            from app.calculos.tuberia import estructura as calcular_estructura

            return calcular_estructura(
                tuberias, cumplen,
                rieles_por_fila=float(
                    _parametros_del_proyecto().get("rieles_por_fila") or 2.0))

        def _vivos(Modelo):
            return [x.to_dict() for x in Modelo.query.filter_by(activo=True).filter(
                Modelo.deleted_at.is_(None), Modelo.descontinuado.is_(False)).all()]

        def _propuesta_de(*, potencia_hidraulica_w, potencia_fv_kwp,
                          carga_requerida_m, caudal_requerido_m3h,
                          profundidad_pozo_m, conduccion, distribucion,
                          origen_longitud_conduccion):
            """`equipo_que_cumple` contra el catálogo de HOY, para UN
            sistema (un pozo, una bomba) — extraído para poder llamarse una
            vez por PARCELA (el caso de siempre) o una vez por ZONA (parcela
            con varios pozos, ver más abajo). Los escalares son exactamente
            los que antes salían de `proyecto`/`datos` a secas; aquí llegan
            como argumentos y el resto del cálculo no cambia una coma.
            """
            return equipo_que_cumple(
                bombas=_vivos(Bomba),
                paneles=_vivos(PanelSolar),
                controladores=_vivos(Controlador),
                potencia_hidraulica_w=float(potencia_hidraulica_w or 0),
                potencia_fv_kwp=float(potencia_fv_kwp or 0),
                # La CDT que se guardó al calcular el proyecto, no la
                # profundidad del pozo: es lo que la bomba tiene que
                # vencer, y es el criterio con el que se eligió (ver
                # selector.py::carga_alcanza).
                carga_requerida_m=float(carga_requerida_m or 0),
                # Salen del resultado GUARDADO del motor. Si el proyecto es
                # anterior a que eso se guardara, llega `None` y esas
                # categorías vuelven a quedar vacías — pero ahora por falta
                # de dato, que es distinto y el documento ya sabe decirlo.
                caudal_requerido_m3h=float(caudal_requerido_m3h or 0),
                profundidad_pozo_m=float(profundidad_pozo_m or 0),
                conduccion=conduccion,
                distribucion=distribucion,
                # La estructura se pasa como FUNCIÓN, igual que en el
                # motor: los metros de riel dependen del ancho de los
                # módulos, así que no se puede calcular hasta saber qué
                # paneles cumplen.
                estructura_de_paneles=lambda cumplen: _estructura_de_paneles(
                    _vivos(Tuberia), cumplen),
                # El montaje de cada módulo entra en el costo del ARREGLO.
                # Sale del MISMO juego de parámetros que usa el motor
                # (brain.py), leído con el escenario del proyecto — un solo
                # escenario ("neutro") para todas las zonas, no uno por
                # zona: los parámetros de costo no son de zona, son del
                # sistema de precios vigente ese día.
                costo_montaje_por_panel_mxn=float(
                    _parametros_del_proyecto().get(
                        "costo_montaje_por_panel_mxn") or 0.0),
                # De dónde salieron los metros de tubería CUANDO SE CALCULÓ
                # este sistema. Sin esto, el documento nunca podía imprimir
                # la lectura «sin bomba» (ver `sin_bomba` en selector.py).
                origen_longitud_conduccion=origen_longitud_conduccion,
            )

        def _origen_respaldo(origen_guardado, punto_equipo, red_conduccion,
                             longitud_manual=None):
            """`origen_longitud_conduccion` con el mismo respaldo de
            siempre: si no se guardó ninguno Y no hay ni pozo marcado ni
            tubería trazada ni medida a mano, el motor usó el valor fijo de
            referencia — eso es lo que dice "respaldo". Extraído para
            aplicarse igual a la parcela entera y a cada zona.
            """
            if origen_guardado:
                return origen_guardado
            if (punto_equipo is None and not (red_conduccion or {})
                    and longitud_manual is None):
                return "respaldo"
            return None

        avanzar(45, "Buscando en el catálogo lo que cumple")
        propuesta = _propuesta_de(
            potencia_hidraulica_w=proyecto.potencia_hidraulica_w,
            potencia_fv_kwp=proyecto.potencia_fv_kwp,
            carga_requerida_m=proyecto.cdt_m,
            caudal_requerido_m3h=((datos or {}).get("hidraulica") or {}).get("caudal_diseno_m3h"),
            profundidad_pozo_m=((datos or {}).get("hidraulica") or {}).get("profundidad_estimada_m"),
            conduccion=(datos or {}).get("conduccion"),
            distribucion=(datos or {}).get("distribucion"),
            # Los proyectos anteriores a la columna no lo traen; solo para
            # esos se deduce, con la misma regla que usa el motor
            # (`_longitud_conduccion_real`).
            origen_longitud_conduccion=_origen_respaldo(
                proyecto.origen_longitud_conduccion,
                proyecto.parcela.punto_equipo if proyecto.parcela else None,
                proyecto.parcela.red_conduccion if proyecto.parcela else None,
                proyecto.parcela.longitud_tuberia_m if proyecto.parcela else None,
            ),
        )
        cumplen = propuesta.get("cumplen", {})

        # Las columnas salen de lo que el modelo REALMENTE guarda (ver
        # app/catalogo/models.py::to_dict). Poner aquí un campo que no
        # existe no falla: `.get()` devolvería None y la columna saldría
        # llena de guiones, con pinta de dato faltante en vez de error.
        #
        def _fila_bomba(b):
            return [b.get("marca") or "Sin marca",
                    b.get("modelo") or "Sin modelo",
                    b.get("tipo_bomba") or "Sin tipo",
                    # CAUDAL y no potencia en HP: la potencia solo la tienen
                    # 7 de las 26 bombas del catálogo, así que la columna
                    # salía casi entera en «Sin dato». El caudal lo tienen
                    # todas y además es el criterio con el que se eligen —
                    # una bomba se escoge por cuánta agua mueve a qué
                    # altura, no por sus caballos.
                    generador._num(b.get("caudal_max_m3h"), 2, " m³/h", vacio="No publicado"),
                    generador._num(b.get("carga_max_m"), 1, " m", vacio="No publicado"),
                    generador._mxn(b.get("precio_mxn"))]

        def _fila_panel(p):
            return [p.get("marca") or "Sin marca",
                    p.get("modelo") or "Sin modelo",
                    generador._num(p.get("potencia_w"), 0, " W", vacio="No publicado"),
                    p.get("tipo_celda") or "No publicado",
                    generador._num(p.get("eficiencia_pct"), 1, " %", vacio="No publicado"),
                    generador._mxn(p.get("precio_mxn"))]

        def _fila_ctrl(c):
            return [c.get("marca") or "Sin marca",
                    c.get("modelo") or "Sin modelo",
                    c.get("tipo") or "Sin tipo",
                    # Voltaje y no potencia: ver el comentario de la
                    # cabecera en generador.py. Estos los traen los 11.
                    c.get("voltaje_entrada_v") or "No publicado",
                    c.get("voltaje_salida_v") or "No publicado",
                    generador._mxn(c.get("precio_mxn"))]

        # Las N primeras, no todas. Vienen ordenadas por lo que cuesta el
        # CONJUNTO, así que las primeras son las que de verdad compiten con
        # la elegida; una lista de veinte no se compara, se hojea, y
        # ocupaba una página entera del documento sin ayudar a decidir.
        # El catálogo completo sigue en la app.
        from app.data import MAX_ALTERNATIVAS
        def _recorta(lista):
            return list(lista or [])[:MAX_ALTERNATIVAS]

        def _fila_riego(x):
            """Tubería, aspersores, cinta y riel: cuatro categorías de la
            misma tabla del catálogo (`catalogo.tuberia`, separadas por su
            campo `material`), así que comparten forma de fila."""
            return [x.get("marca") or "Sin marca",
                    x.get("modelo") or "Sin modelo",
                    generador._num(x.get("piezas"), 0, vacio="Sin dato"),
                    generador._mxn(x.get("costo_total_mxn"))]

        def _candidatos_de(cumplen):
            return {
                "bombas": [_fila_bomba(b) for b in _recorta(cumplen.get("bombas"))],
                "paneles": [_fila_panel(p) for p in _recorta(cumplen.get("paneles"))],
                "controladores": [_fila_ctrl(c)
                                  for c in _recorta(cumplen.get("controladores"))],
                "conduccion": [_fila_riego(x) for x in _recorta(cumplen.get("conduccion"))],
                "aspersores": [_fila_riego(x) for x in _recorta(cumplen.get("aspersores"))],
                "goteo": [_fila_riego(x) for x in _recorta(cumplen.get("goteo"))],
                "estructura": [_fila_riego(x) for x in _recorta(cumplen.get("estructura"))],
            }

        candidatos = _candidatos_de(cumplen)
        # ── Las REFERENCIAS: de dónde salió cada precio ─────────────────
        #
        # Antes se llamaba "dónde comprarlo" y sólo listaba las tiendas del
        # equipo elegido, con el argumento de que enseñar dónde comprar tres
        # bombas que no va a comprar es ruido. Con equipo elegido tenía
        # sentido; sin él, no: no hay una bomba que vaya a comprar, hay
        # varias que cumplen y la decisión es suya.
        #
        # Y cambia lo que la tabla ES. No es una guía de compra —el Estado
        # no puede mandar a nadie a una tienda— sino la FUENTE del dato: de
        # aquí salió este precio, este día. Es lo que permite comprobar el
        # cálculo, y es la diligencia que pide la Ley Federal de
        # Responsabilidad Patrimonial del Estado.
        def _filas_referencia(productos, etiqueta):
            filas = []
            for prod in _recorta(productos):
                nombre = f"{prod.get('marca') or ''} {prod.get('modelo') or ''}".strip()
                for e in prod.get("enlaces", []) or []:
                    if not e.get("activo", True):
                        continue
                    donde = e.get("tienda") or "Sin tienda"
                    if e.get("plaza"):
                        donde = f"{donde}, {e['plaza']}"
                    # El descuento, sólo si sigue vigente. Uno vencido
                    # anunciado como oferta es una promesa que la tienda ya
                    # no cumple.
                    if e.get("descuento_vigente") and e.get("descuento_pct"):
                        donde = f"{donde}, oferta {e['descuento_pct']:.0f} %"
                    filas.append([
                        etiqueta, nombre,
                        generador._mxn(e.get("precio_mxn")),
                        generador._fecha_corta(e.get("precio_verificado_en")),
                        e.get("url") or e.get("telefono") or "Preguntar en tienda",
                    ])
            return filas

        def _referencias_de(cumplen):
            filas = []
            for clave, etiqueta in (("bombas", "Bomba"), ("paneles", "Panel"),
                                    ("controladores", "Controlador"),
                                    ("conduccion", "Tubería"),
                                    ("aspersores", "Aspersor"),
                                    ("goteo", "Goteo"),
                                    ("estructura", "Estructura")):
                filas += _filas_referencia(cumplen.get(clave), etiqueta)
            return filas

        referencias = _referencias_de(cumplen)

        # ── Zonas de riego: un sistema completo por cada pozo ───────────
        #
        # Con más de una zona, el documento se arma UNA VEZ, con una
        # sección por zona (ver `generador.construir_pdf`) — no un PDF por
        # pozo. Solo aplica al escenario 'neutro': es el único que
        # `guardar_proyecto` persiste por zona (`ProyectoZona.
        # escenarios_calculados`); pedir el documento "estudio" de una
        # parcela con varias zonas sigue dando el agregado de siempre, no
        # se rompe nada, solo no se desglosa todavía.
        def _datos_de_zona(zf, geo_por_numero):
            """Todo lo que `construir_pdf` necesita para UNA zona —
            `{numero, id, proyecto, resultados, candidatos, requisitos,
            costo_estimado, costo_tipico, cumplen}` — a partir de la fila
            `ProyectoZona` ya persistida. Se usa tanto para el documento
            COMBINADO (una entrada por zona en `zonas=`) como para un
            documento SEPARADO de una sola zona (`zona_numero`, ver más
            abajo) — el mismo dato, dos formas de mandárselo a
            `construir_pdf`.
            """
            datos_z = (zf.escenarios_calculados or {}).get("neutro") or {}
            hidraulica_z = datos_z.get("hidraulica") or {}
            geo_z = geo_por_numero.get(zf.numero)
            propuesta_z = _propuesta_de(
                potencia_hidraulica_w=zf.potencia_hidraulica_w,
                potencia_fv_kwp=zf.potencia_fv_kwp,
                carga_requerida_m=zf.cdt_m,
                caudal_requerido_m3h=hidraulica_z.get("caudal_diseno_m3h"),
                profundidad_pozo_m=zf.profundidad_pozo_m,
                conduccion=datos_z.get("conduccion"),
                distribucion=datos_z.get("distribucion"),
                origen_longitud_conduccion=_origen_respaldo(
                    zf.origen_longitud_conduccion,
                    geo_z.punto_equipo if geo_z else None,
                    geo_z.red_conduccion if geo_z else None,
                ),
            )
            cumplen_z = propuesta_z.get("cumplen", {})
            zona_proxy = SimpleNamespace(
                id=proyecto_real.id, uuid=proyecto_real.uuid,
                # `construir_pdf` lee `proyecto.parcela` para la fila
                # "Parcela" de la sección 1 (incluso en un documento SOLO de
                # esta zona) — sin esto la fila 1512512-style del combinado
                # no fallaba (nunca entra en `_secciones_del_sistema` con
                # este proxy si hay `zonas=`), pero el documento SEPARADO sí
                # llama a `construir_pdf(zona_proxy, ...)` directo.
                parcela=proyecto_real.parcela,
                nombre_proyecto=proyecto_real.nombre_proyecto,
                escenario="neutro",
                area_ha=(float(zf.area_ha) if zf.area_ha is not None else None),
                metodo_demanda=proyecto_real.metodo_demanda,
                estado_proyecto=proyecto_real.estado_proyecto,
                deficit_m3_dia=zf.deficit_m3_dia, cdt_m=zf.cdt_m,
                potencia_hidraulica_w=zf.potencia_hidraulica_w,
                potencia_fv_kwp=zf.potencia_fv_kwp,
                hsp_promedio=zf.hsp_promedio,
                costo_total_mxn=zf.costo_total_mxn,
                profundidad_pozo_m=zf.profundidad_pozo_m,
                origen_profundidad=zf.origen_profundidad,
                materiales=zf.materiales,
                escenarios_calculados={"neutro": datos_z},
            )
            # `ResultadoCalculo` transitorios, mismo patrón que el
            # escenario alterno más arriba: nunca `db.session.add`, solo
            # para que `construir_pdf` los lea como si fueran filas reales
            # de la sección 3.
            resultados_z = [
                ResultadoCalculo(
                    proyecto_id=proyecto_real.id, mes=r["mes"],
                    eto_mm_dia=r["et0_mm_dia"],
                    deficit_hidrico_m3=r["demanda_m3_mes"],
                    irradiancia_kwh_m2=r["hsp"],
                    energia_requerida_kwh=r.get("energia_requerida_kwh"),
                    energia_disponible_kwh=r.get("energia_disponible_kwh"),
                    balance_energetico=r.get("balance_kwh"),
                )
                for r in (datos_z.get("agronomia") or {}).get("desglose_mensual", [])
            ]
            return {
                "numero": zf.numero, "id": zf.id,
                "proyecto": zona_proxy,
                "resultados": resultados_z,
                "candidatos": _candidatos_de(cumplen_z),
                "requisitos": propuesta_z.get("requisitos"),
                "costo_estimado": propuesta_z.get("costo_estimado"),
                "costo_tipico": propuesta_z.get("costo_tipico"),
                "referencias": _referencias_de(cumplen_z),
            }

        # `zona_numero`: este documento es SOLO de una zona (interruptor
        # "separar por zona" en guardar_proyecto/routes.py, en vez del
        # combinado de siempre) — un sistema completo, un solo pozo, el
        # mismo formato de documento que una parcela de una zona sola.
        # `proyecto_zona_id` de la fila `Reporte` es lo que distingue este
        # caso del combinado (`None`) al listarlos — ver reportes/models.py.
        proyecto_zona_id = None
        zonas_pdf = None
        # Solo el escenario `neutro` se persiste por zona
        # (`guardar_proyecto`), así que es el único que se puede desglosar.
        # Eso NO se puede dejar en silencio: el documento "optimista" de una
        # parcela de tres pozos presentaba sumas como si fueran un sistema,
        # sin una palabra de que hay tres bombas. Se le dice al generador
        # para que lo diga en el papel.
        multi_zona = (proyecto_real.parcela is not None
                      and bool(proyecto_real.parcela.zonas_extra))
        sin_desglose = multi_zona and escenario != "neutro"
        if escenario == "neutro" and proyecto_real.parcela is not None \
                and proyecto_real.parcela.zonas_extra:
            geo_por_numero = {
                z.numero: z for z in proyecto_real.parcela.todas_las_zonas()}
            if zona_numero is not None:
                zf = (ProyectoZona.query
                      .filter_by(proyecto_id=proyecto_real.id, numero=zona_numero)
                      .first())
                if zf is None:
                    raise ValueError(
                        f"La zona {zona_numero} no está calculada para este proyecto.")
                zona_datos = _datos_de_zona(zf, geo_por_numero)
                proyecto, resultados = zona_datos["proyecto"], zona_datos["resultados"]
                candidatos = zona_datos["candidatos"]
                propuesta = {
                    "requisitos": zona_datos["requisitos"],
                    "costo_estimado": zona_datos["costo_estimado"],
                    "costo_tipico": zona_datos["costo_tipico"],
                }
                referencias = zona_datos["referencias"]
                proyecto_zona_id = zona_datos["id"]
            else:
                filas_zona = (ProyectoZona.query
                              .filter_by(proyecto_id=proyecto_real.id)
                              .order_by(ProyectoZona.numero).all())
                if filas_zona:
                    zonas_pdf = [_datos_de_zona(zf, geo_por_numero) for zf in filas_zona]

        # ── El OTRO escenario, en el MISMO documento ────────────────────
        #
        # Elegir entre "prudente" y "optimista" dejó de ser una pregunta del
        # flujo: el cálculo guarda los dos (ver `guardar_proyecto`) y el
        # documento los trae los dos. Antes se generaba un archivo por
        # escenario y había que pedir cada uno — "eso ya no es una opción,
        # genera los dos".
        #
        # Se arma como una SEGUNDA pasada sobre lo ya guardado, sin tocar el
        # camino de arriba: la vista del escenario propio es la que ya se
        # calculó, y para cada otro se rehace la propuesta desde su dict
        # (nunca se recalcula el motor — `escenarios_calculados` trae el
        # resultado completo).
        def _vista_de_escenario(clave, datos_esc):
            """`{clave, proyecto, resultados, candidatos, …}` de un escenario
            que NO es el de este documento, listo para `construir_pdf`."""
            from app.calculos.desde_parcela import contexto as _ctx
            from app.calculos.routes import campos_de_resultado as _campos

            de_p = _ctx(proyecto_real.parcela) if proyecto_real.parcela else {}
            campos_e = _campos(datos_esc, de_p)
            campos_e.pop("_cumplen", None)
            # Proxy en memoria, NUNCA añadido a la sesión: los mismos
            # nombres de atributo que `ProyectoDimensionamiento` con los
            # números de este escenario encima. Mismo truco que ya se usa
            # más arriba para el escenario alterno y en `_datos_de_zona`.
            proxy = SimpleNamespace(
                id=proyecto_real.id, uuid=proyecto_real.uuid,
                parcela=proyecto_real.parcela,
                nombre_proyecto=proyecto_real.nombre_proyecto,
                area_ha=proyecto_real.area_ha,
                metodo_demanda=proyecto_real.metodo_demanda,
                estado_proyecto=proyecto_real.estado_proyecto,
                escenario=clave,
                **campos_e,
            )
            prop_e = _propuesta_de(
                potencia_hidraulica_w=proxy.potencia_hidraulica_w,
                potencia_fv_kwp=proxy.potencia_fv_kwp,
                carga_requerida_m=proxy.cdt_m,
                caudal_requerido_m3h=((datos_esc.get("hidraulica") or {})
                                      .get("caudal_diseno_m3h")),
                profundidad_pozo_m=((datos_esc.get("hidraulica") or {})
                                    .get("profundidad_estimada_m")),
                conduccion=datos_esc.get("conduccion"),
                distribucion=datos_esc.get("distribucion"),
                origen_longitud_conduccion=_origen_respaldo(
                    proxy.origen_longitud_conduccion,
                    proyecto_real.parcela.punto_equipo if proyecto_real.parcela else None,
                    proyecto_real.parcela.red_conduccion if proyecto_real.parcela else None,
                    proyecto_real.parcela.longitud_tuberia_m if proyecto_real.parcela else None,
                ),
            )
            cumplen_e = prop_e.get("cumplen", {})
            return {
                "clave": clave,
                "proyecto": proxy,
                # Los mensuales del propio escenario, transitorios (nunca
                # `db.session.add`).
                "resultados": [
                    ResultadoCalculo(
                        proyecto_id=proyecto_id, mes=r["mes"],
                        eto_mm_dia=r["et0_mm_dia"],
                        deficit_hidrico_m3=r["demanda_m3_mes"],
                        irradiancia_kwh_m2=r["hsp"],
                        energia_requerida_kwh=r.get("energia_requerida_kwh"),
                        energia_disponible_kwh=r.get("energia_disponible_kwh"),
                        balance_energetico=r.get("balance_kwh"),
                    )
                    for r in ((datos_esc.get("agronomia") or {})
                              .get("desglose_mensual", []))
                ],
                "candidatos": _candidatos_de(cumplen_e),
                "requisitos": prop_e.get("requisitos"),
                "costo_estimado": prop_e.get("costo_estimado"),
                "costo_tipico": prop_e.get("costo_tipico"),
            }

        escenarios_pdf = None
        # Solo en el documento COMBINADO: el separado de una zona es de una
        # zona y de un escenario, y meterle el otro lo volvería a convertir
        # en el documento entero.
        if zona_numero is None:
            guardados = proyecto_real.escenarios_calculados or {}
            otros = [k for k in sorted(guardados)
                     if k != escenario and isinstance(guardados.get(k), dict)]
            if otros:
                escenarios_pdf = [{
                    "clave": escenario,
                    "proyecto": proyecto,
                    "resultados": resultados,
                    "candidatos": candidatos,
                    "requisitos": propuesta.get("requisitos"),
                    "costo_estimado": propuesta.get("costo_estimado"),
                    "costo_tipico": (propuesta.get("costo_tipico")
                                     or getattr(proyecto, "costo_tipico", None)),
                    # El desglose por pozo solo se persiste del 'neutro', así
                    # que va con el escenario que lo tenga y no se inventa
                    # para el otro. El documento lo dice.
                    "zonas": zonas_pdf,
                }]
                for clave in otros:
                    try:
                        escenarios_pdf.append(
                            _vista_de_escenario(clave, guardados[clave]))
                    except Exception:
                        # Un escenario que no se puede rearmar no tumba el
                        # documento: sale el que sí, y el papel avisa.
                        logger.warning(
                            "No se pudo armar el escenario %s del proyecto %s",
                            clave, proyecto_id, exc_info=True)

        avanzar(70, "Dibujando el documento")
        contenido = generador.construir_pdf(
            proyecto, resultados, candidatos,
            requisitos=propuesta.get("requisitos"),
            costo_estimado=propuesta.get("costo_estimado"),
            # A precio normal, no al de la tienda más barata. Del proyecto
            # guardado, que es donde se congeló: el catálogo pudo cambiar
            # desde entonces y el documento tiene que decir lo que se
            # calculó ese día, no lo que costaría hoy.
            costo_tipico=(propuesta.get("costo_tipico")
                          or getattr(proyecto, "costo_tipico", None)),
            referencias=referencias,
            # El tipo ya viajaba hasta aquí y `construir_pdf` lo ignoraba:
            # `TIPOS` estaba declarado y validado, el CHECK de la base lo
            # permitía y el frontend ya podía mandarlo. Solo faltaba que
            # cambiara algo.
            tipo=tipo,
            zonas=zonas_pdf,
            # Para ROTULAR el documento separado de una zona: portada, pie
            # y metadatos. Sin esto el PDF de la zona 2 no lo decía en
            # ninguna página, y solo el nombre del archivo lo distinguía.
            zona_numero=zona_numero,
            zonas_totales=(
                len(proyecto_real.parcela.zonas_extra) + 1
                if proyecto_real.parcela is not None else None),
            sin_desglose_de_zonas=sin_desglose,
            escenarios=escenarios_pdf)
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
        # `zona_numero` es el separado de ESA zona — ver `_datos_de_zona`
        # y el interruptor "separar por zona" en calculos/routes.py.
        reporte.proyecto_zona_id = proyecto_zona_id
        # El escenario SIEMPRE en el título, y en palabras. Antes el
        # prudente no lo decía (salía "Propuesta: X" a secas) y el otro
        # llevaba la clave interna, "Propuesta (estudio): X" — que no
        # significa nada para quien lee. Con los dos documentos en la misma
        # lista, ninguno de los dos casos permitía saber cuál era cuál.
        _CUAL = {"neutro": "prudente", "estudio": "optimista"}
        reporte.titulo = (
            f"Propuesta {_CUAL.get(escenario, escenario)}"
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
    def avisar(pct: int, paso: str) -> None:
        publicar("BUSQUEDA_TIENDAS_PROGRESO",
                 {"clave": clave, "progreso": pct, "paso": paso, **extra},
                 usuario_id=usuario_id)
    return avisar


def _terminar_busqueda(clave: str, usuario_id: int, extra: dict) -> None:
    """El aviso final. Es lo que la pantalla espera para dejar de pintar la
    barra y enseñar el recuento, así que tiene que salir SIEMPRE — también
    cuando la búsqueda revienta. Sin él, el botón se queda en "Buscando…"
    para siempre y no hay forma de saber que ya no hay nadie trabajando.
    """
    from app.common.candado import soltar
    soltar(f"busqueda-tiendas:{clave}")
    publicar("BUSQUEDA_TIENDAS_LISTA", {"clave": clave, **extra},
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
SEGUNDOS_BUSQUEDA_TIENDAS = 240
SEGUNDOS_BUSQUEDA_TIENDAS_DURO = 270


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
    from celery.exceptions import SoftTimeLimitExceeded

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
                                      usuario_id: int):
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
        extra = {"recurso": recurso, "producto_id": producto_id}
        try:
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
            encontrados = buscar_mas_tiendas(producto.marca, producto.modelo,
                                             tipo_producto, bitacora=bitacora)
            nuevos = 0
            for hallazgo in encontrados:
                url = hallazgo.get("url")
                if not url:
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
                        tipo_producto=tipo_producto, url=url).first():
                    bitacora.descarta("ya_registrada")
                    continue

                hallazgo["producto_relacionado_id"] = producto.id
                # Cada alta en su punto de retorno: dos búsquedas a la vez
                # sobre productos distintos pueden encontrar la MISMA tienda,
                # y la comprobación de arriba no cierra esa carrera. Con el
                # savepoint, un choque cuesta ese candidato y no los demás.
                try:
                    with db.session.begin_nested():
                        db.session.add(ProductoCandidato(
                            tipo_producto=tipo_producto, **hallazgo))
                    nuevos += 1
                except IntegrityError:
                    logger.info("Candidato ya registrado por otra búsqueda: %s", url)
                    bitacora.descarta("ya_registrada")
            db.session.commit()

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


@celery_app.task(name="buscar_mas_tiendas_candidato",
                 soft_time_limit=SEGUNDOS_BUSQUEDA_TIENDAS,
                 time_limit=SEGUNDOS_BUSQUEDA_TIENDAS_DURO)
def buscar_mas_tiendas_candidato_tarea(candidato_id: int, usuario_id: int):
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
        extra = {"candidato_id": candidato_id}
        try:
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

            bitacora = Bitacora(avisar=_avisador(clave, usuario_id, extra))
            encontrados = buscar_mas_tiendas(candidato.marca, candidato.modelo,
                                             candidato.tipo_producto,
                                             bitacora=bitacora)

            fuentes = list(candidato.fuentes_adicionales or [])
            agregadas = 0
            for hallazgo in encontrados:
                url = hallazgo.get("url")
                if not url or url in urls_conocidas:
                    if url:
                        bitacora.descarta("ya_conocida")
                    continue
                urls_conocidas.add(url)
                fuentes.append({
                    "id": _uuid.uuid4().hex,
                    "url": url,
                    "tienda": hallazgo.get("tienda"),
                    "precio_mxn": hallazgo.get("precio_mxn"),
                    "encontrado_en": ahora.isoformat(),
                    "agregado_a_mano": False,
                    "activo": True,
                })
                agregadas += 1

            candidato.fuentes_adicionales = fuentes
            db.session.commit()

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
