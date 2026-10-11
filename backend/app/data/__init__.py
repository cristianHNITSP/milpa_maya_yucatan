"""Datos del backend que NO viven en la base — un solo lugar para buscarlos.

Existe por una petición concreta y razonable: «en vez de tenerlos
hardcodeados como constantes, ponlos en un data; así si necesitamos
cambiar algo vamos ahí en vez de buscarlo entre archivos». Es el mismo
criterio que ya seguía el frontend con `pages/data/`.

── Qué va aquí y qué NO ────────────────────────────────────────────────

AQUÍ van las constantes que no pueden estar en la base:

  · física y conversiones — la gravedad no se edita desde un panel;
  · valores de ÚLTIMO respaldo, para cuando no hay base disponible
    (una prueba unitaria, una instalación recién creada);
  · umbrales de operación de las tareas del bot, que son decisiones de
    ingeniería del propio sistema y no supuestos del cálculo.

NO va aquí nada que un técnico o un agrónomo tenga derecho a discutir.
Eso vive en `calculos.parametro` y se edita desde el panel sin
desplegar: la lluvia efectiva, las eficiencias, el abatimiento, el costo
de montaje, la velocidad máxima en tubería, la inclinación del arreglo.
La regla para decidir dónde poner un número nuevo es esa: **si alguien
podría querer cambiarlo sin tocar código, va a la base**.

El orden de precedencia, de más fuerte a más débil, es siempre:

    lo que diga la parcela  >  la tabla de parámetros  >  esto

── Cómo se usa ─────────────────────────────────────────────────────────

Los módulos siguen exponiendo sus nombres de siempre (`engine.GRAVEDAD`
sigue existiendo) para no romper importaciones ni pruebas; lo que cambia
es que el VALOR se define aquí y allá solo se reexporta.
"""
from app.data.fisica import (
    GRAVEDAD, VISCOSIDAD_CINEMATICA, DENSIDAD_AGUA, PULGADA_EN_M,
    FACTOR_CONVERSION_KWH, JOULES_POR_KWH,
)
from app.data.riego import (
    LONGITUD_TUBERIA_DEFECTO, DIAMETRO_TUBERIA_DEFECTO_PULG,
    ACCESORIOS_DEFECTO, FACTOR_K, VELOCIDAD_MAX_DEFECTO,
    CAUDAL_CINTA_DEFECTO_LPH_M, CAUDAL_GOTERO_DEFECTO_LPH, TRASLAPE_DEFECTO, SEPARACION_CINTAS_DEFECTO_M,
    FW_MIN, FW_MAX, AREA_MECATE_M2, dias_del_mes, fraccion_mojada,
    FW_GOTEO_FAO_MIN, FW_GOTEO_FAO_MAX, FW_GOTEO_AVISO,
    HOLGURA_COSTO,
    MAX_ALTERNATIVAS,
    HOLGURA_MAXIMA,
)
from app.data.operacion import (
    VISITAS_PARA_MARCAR_AGOTADO, MINUTOS_REFRESCO_PANEL,
    MAX_PROYECTOS_POR_USUARIO, MINUTOS_PANEL_VENCIDO,
    MINUTOS_REPORTE_COLGADO, NUM_PANELES_MAX, DISTANCIA_POZO_LEJOS_M,
)

__all__ = [
    "GRAVEDAD", "VISCOSIDAD_CINEMATICA", "DENSIDAD_AGUA", "PULGADA_EN_M",
    "FACTOR_CONVERSION_KWH", "JOULES_POR_KWH",
    "LONGITUD_TUBERIA_DEFECTO", "DIAMETRO_TUBERIA_DEFECTO_PULG",
    "ACCESORIOS_DEFECTO", "FACTOR_K", "VELOCIDAD_MAX_DEFECTO",
    "CAUDAL_CINTA_DEFECTO_LPH_M", "CAUDAL_GOTERO_DEFECTO_LPH", "TRASLAPE_DEFECTO",
    "SEPARACION_CINTAS_DEFECTO_M", "FW_MIN", "FW_MAX", "AREA_MECATE_M2",
    "fraccion_mojada", "FW_GOTEO_FAO_MIN", "FW_GOTEO_FAO_MAX",
    "FW_GOTEO_AVISO",
    "dias_del_mes",
    "VISITAS_PARA_MARCAR_AGOTADO", "MINUTOS_REFRESCO_PANEL",
    "HOLGURA_COSTO",
    "MAX_ALTERNATIVAS",
    "HOLGURA_MAXIMA",
    "MAX_PROYECTOS_POR_USUARIO", "MINUTOS_PANEL_VENCIDO",
    "MINUTOS_REPORTE_COLGADO", "NUM_PANELES_MAX", "DISTANCIA_POZO_LEJOS_M",
]
