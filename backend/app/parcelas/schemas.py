"""
Validación de los catálogos agronómicos — SIMDES.

Cultivo y método de riego no son un catálogo más: su `kc_medio`,
`aprovechamiento` y `presion_m` entran DIRECTO al dimensionamiento. Un Kc de
12 en vez de 1.2 desplaza el déficit, la potencia, el número de paneles y el
costo de la propuesta que se le entrega a alguien.

Por eso los rangos de aquí no son decorativos, y son los tres que de verdad
acotan la física:

    kc               0 a 3    — FAO-56 no pasa de ~1.3 ni en el pico de un
                               cultivo denso; se deja hasta 3 por si acaso,
                               pero un 12 se rechaza.
    aprovechamiento  0 a 1    — es una FRACCIÓN. Un 90 en vez de 0.90 haría
                               que el déficit se dividiera entre 90.
    presion_m        0 a 200  — metros de columna de agua. Por encima de eso
                               no hay emisor de riego, hay otra cosa.
"""
from marshmallow import Schema, fields, validate

_LARGO_CLAVE = validate.Length(min=1, max=30)
_LARGO_NOMBRE = validate.Length(min=1, max=100)
# Ver la cabecera: no es un rango cosmético.
_RANGO_KC = validate.Range(min=0, max=3)


class CultivoCreateSchema(Schema):
    # `clave` NO es un campo de este esquema — se deriva del `nombre` en la
    # propia ruta (`_clave_de`, app/parcelas/routes.py), nunca del cliente.
    # Si el cuerpo trae una, Marshmallow la descarta sola (comportamiento
    # por defecto ante campos desconocidos: EXCLUDE). Reportado tal cual:
    # "la clave interna se genera sola [...] y si se intenta bypasear aun
    # así se valida y entra bien en el backend como dicta el nombre".
    nombre = fields.Str(required=True, validate=_LARGO_NOMBRE)
    nombre_cientifico = fields.Str(validate=validate.Length(max=120), allow_none=True)
    # `kc_medio` es el que consume el cálculo; inicial y final quedan para
    # cuando el motor use la curva completa del ciclo.
    kc_inicial = fields.Float(validate=_RANGO_KC, allow_none=True)
    kc_medio = fields.Float(validate=_RANGO_KC, allow_none=True)
    kc_final = fields.Float(validate=_RANGO_KC, allow_none=True)
    profundidad_raiz_m = fields.Float(validate=validate.Range(min=0, max=10), allow_none=True)
    ciclo_dias = fields.Int(validate=validate.Range(min=1, max=730), allow_none=True)
    # Las cuatro etapas de FAO-56. El tope de 400 días por etapa deja pasar
    # a un pastizal, que vive en etapa media casi todo el año, sin dejar
    # pasar un valor absurdo de captura.
    dias_inicial = fields.Int(validate=validate.Range(min=0, max=400), allow_none=True)
    dias_desarrollo = fields.Int(validate=validate.Range(min=0, max=400), allow_none=True)
    dias_media = fields.Int(validate=validate.Range(min=0, max=400), allow_none=True)
    dias_final = fields.Int(validate=validate.Range(min=0, max=400), allow_none=True)
    descripcion = fields.Str(validate=validate.Length(max=500), allow_none=True)
    color = fields.Str(validate=validate.Length(max=20), allow_none=True)
    activo = fields.Bool()


class CultivoUpdateSchema(CultivoCreateSchema):
    # Mismo esquema pero sin obligatorios: una edición parcial manda solo lo
    # que cambia.
    nombre = fields.Str(validate=_LARGO_NOMBRE)


class MetodoRiegoCreateSchema(Schema):
    clave = fields.Str(required=True, validate=_LARGO_CLAVE)
    nombre = fields.Str(required=True, validate=_LARGO_NOMBRE)
    aprovechamiento = fields.Float(validate=validate.Range(min=0, max=1), allow_none=True)
    presion_m = fields.Float(validate=validate.Range(min=0, max=200), allow_none=True)
    # El desglose de esa presión. Mismo tope: los tres son cargas en metros
    # de columna de agua, y por encima de 200 m no es riego parcelario.
    presion_emisor_m = fields.Float(validate=validate.Range(min=0, max=200), allow_none=True)
    perdida_filtrado_m = fields.Float(validate=validate.Range(min=0, max=200), allow_none=True)
    perdida_distribucion_m = fields.Float(validate=validate.Range(min=0, max=200), allow_none=True)
    activo = fields.Bool()


class MetodoRiegoUpdateSchema(MetodoRiegoCreateSchema):
    clave = fields.Str(validate=_LARGO_CLAVE)
    nombre = fields.Str(validate=_LARGO_NOMBRE)
