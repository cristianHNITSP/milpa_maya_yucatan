"""
Definición de tareas asíncronas con Celery para el sistema SIMDES.
Incluye el proceso ETL de actualización climática optimizado y escalable.
"""

import os
import logging
from celery import Celery, group, chord
from celery.schedules import crontab
from sqlalchemy import text
from datetime import datetime, timezone

from app import create_app, db
from app.gis.models import Municipio, HistoricoET0, ClimatologiaET0, IrradiacionMunicipio, FuenteDatoClimatico
from app.gis._helpers import FUENTE_IRRADIACION_PREFERIDA
from app.auth.models import TokenBlocklist
from app.utils.penman import calcular_penman_mensual
from app.common.maintenance import set_maintenance_mode
from app.services.weather import NASAWeatherClient

# Configuración de Celery
REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://simdes-redis:6379/0")
celery_app = Celery("simdes_tasks", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.broker_connection_retry_on_startup = True


# Logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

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
        set_maintenance_mode(True)
        
        try:
            municipios = Municipio.query.all()
            anio_actual = datetime.now().year
            
            # Crear lista de tareas individuales
            tasks_to_run = []
            
            for mun in municipios:
                registro = HistoricoET0.query.filter_by(
                    municipio_id=mun.id, 
                    anio_referencia=anio_actual
                ).first()
                
                if not registro:
                    tasks_to_run.append(update_municipio_climatology.s(mun.id))
            
            if not tasks_to_run:
                logger.info("Todos los municipios ya están actualizados para 2026.")
                set_maintenance_mode(False)
                return "Nada que actualizar."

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

            # 2. Consultar NASA
            data = nasa_client.get_climatology(lat, lon)
            if not data:
                raise Exception(f"No se recibieron datos de NASA para {mun.nomgeo}")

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
                    nombre="Irradiación Solar — NASA POWER (ALLSKY_SFC_SW_DWN)",
                    url="https://power.larc.nasa.gov",
                    notas="Se actualiza junto con ET0 en la misma rutina anual. Sustituye en uso a INIFAP-IRRAD (seed), que se conserva sin borrar pero deja de consultarse.",
                )
                db.session.add(fuente_nasa)
                db.session.flush()

            # 3. Procesar 12 meses
            et0_anual_acumulada = 0.0
            meses_map = {
                1: "JAN", 2: "FEB", 3: "MAR", 4: "APR", 5: "MAY", 6: "JUN",
                7: "JUL", 8: "AUG", 9: "SEP", 10: "OCT", 11: "NOV", 12: "DEC"
            }

            for mes in range(1, 13):
                m_key = meses_map[mes]
                # Si NASA usa claves numéricas "1", "2" en vez de "JAN", "FEB"
                if m_key not in data.get("T2M", {}):
                    m_key = str(mes)
                if m_key not in data.get("T2M", {}):
                    m_key = f"{mes:02d}"

                t_mean = nasa_client.get_monthly_value(data, "T2M", m_key)
                t_max  = nasa_client.get_monthly_value(data, "T2M_MAX", m_key)
                t_min  = nasa_client.get_monthly_value(data, "T2M_MIN", m_key)
                rh     = nasa_client.get_monthly_value(data, "RH2M", m_key)
                u2     = nasa_client.get_monthly_value(data, "WS2M", m_key)
                rs_mj  = nasa_client.get_monthly_value(data, "ALLSKY_SFC_SW_DWN", m_key)
                precip = nasa_client.get_monthly_value(data, "PRECTOTCORR", m_key)
                
                # Calcular ET0
                et0_mes = calcular_penman_mensual(
                    t_min=t_min, t_max=t_max, t_mean=t_mean,
                    rh=rh, u2=u2, rs=rs_mj, lat=lat, alt=10.0,
                    mes=mes, dias_mes=30
                )
                et0_anual_acumulada += et0_mes
                
                # Normalizar lluvia a mm/mes
                precip_mensual = precip * 30

                # Guardar datos mensuales (incluyendo precipitación mensual)
                clima_mes = ClimatologiaET0.query.filter_by(municipio_id=mun.id, mes=mes).first()
                if not clima_mes:
                    clima_mes = ClimatologiaET0(
                        municipio_id=mun.id, 
                        mes=mes, 
                        valor=et0_mes,
                        precipitacion=precip_mensual
                    )
                    db.session.add(clima_mes)
                else:
                    clima_mes.valor = et0_mes
                    clima_mes.precipitacion = precip_mensual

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
                configuracion_calculo={"metodo": "FAO-56", "fuente": "NASA POWER Service"}
            )
            db.session.add(historico)
            mun.et0_anual = et0_anual_acumulada
            
            db.session.commit()
            return f"Municipio {mun.nomgeo} actualizado: {et0_anual_acumulada} mm/año"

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


# Configuración de Celery Beat (Revisión mensual)
celery_app.conf.beat_schedule = {
    "verificacion-climatica-mensual": {
        "task": "sync_climatology_nasa_power",
        "schedule": crontab(minute=0, hour=0, day_of_month='1'), # El día 1 de cada mes a medianoche
    },
    "purga-token-blocklist-diaria": {
        "task": "purgar_token_blocklist",
        "schedule": crontab(minute=0, hour=3),  # cada día 03:00 UTC
    },
}
