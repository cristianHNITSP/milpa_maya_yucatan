"""Esquemas de validación — módulo catalogo (CRUD de Bomba/PanelSolar/
Controlador desde la app Ionic, panel de administración).

Un Create y un Update (parcial) por modelo — mismo patrón que
`PerfilUpdateSchema`/`AdminEditarUsuarioSchema` en auth/schemas.py: Update
no exige ningún campo, se actualiza solo lo que llega.
"""
import re

from marshmallow import Schema, ValidationError, fields, validate, validates_schema


class BombaCreateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    clave = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    marca = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    modelo = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    alimentacion = fields.Str(required=True, validate=validate.Length(min=1, max=50))
    tipo_motor = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    # Mismo CheckConstraint que ya existe en la BD (catalogo/models.py) —
    # se valida aquí también para fallar con 400 claro, no un 500 de Postgres.
    tipo_bomba = fields.Str(validate=validate.OneOf(["sumergible", "superficie"]), allow_none=True)
    profundidad_max_m = fields.Float(allow_none=True)
    controlador_recomendado = fields.Str(validate=validate.Length(max=200), allow_none=True)
    controlador_id = fields.Int(allow_none=True)
    fv_min_kwp = fields.Float(allow_none=True)
    fv_max_kwp = fields.Float(allow_none=True)
    protecciones = fields.Str(allow_none=True)
    observaciones = fields.Str(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool(load_default=False)
    activo = fields.Bool(load_default=True)
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    caudal_max_m3h = fields.Float(allow_none=True)
    carga_max_m = fields.Float(allow_none=True)
    potencia_hp = fields.Float(allow_none=True)
    diametro_descarga_pulg = fields.Float(allow_none=True)

class BombaUpdateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    clave = fields.Str(validate=validate.Length(min=1, max=100))
    marca = fields.Str(validate=validate.Length(min=1, max=100))
    modelo = fields.Str(validate=validate.Length(min=1, max=100))
    alimentacion = fields.Str(validate=validate.Length(min=1, max=50))
    tipo_motor = fields.Str(validate=validate.Length(min=1, max=100))
    tipo_bomba = fields.Str(validate=validate.OneOf(["sumergible", "superficie"]), allow_none=True)
    profundidad_max_m = fields.Float(allow_none=True)
    controlador_recomendado = fields.Str(validate=validate.Length(max=200), allow_none=True)
    controlador_id = fields.Int(allow_none=True)
    fv_min_kwp = fields.Float(allow_none=True)
    fv_max_kwp = fields.Float(allow_none=True)
    protecciones = fields.Str(allow_none=True)
    observaciones = fields.Str(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool()
    activo = fields.Bool()
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    caudal_max_m3h = fields.Float(allow_none=True)
    carga_max_m = fields.Float(allow_none=True)
    potencia_hp = fields.Float(allow_none=True)
    diametro_descarga_pulg = fields.Float(allow_none=True)

class PanelSolarCreateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    marca = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    modelo = fields.Str(required=True, validate=validate.Length(min=1, max=100))
    potencia_w = fields.Int(required=True)
    tipo_celda = fields.Str(validate=validate.Length(max=50), allow_none=True)
    voltaje_mpp_v = fields.Float(allow_none=True)
    corriente_mpp_a = fields.Float(allow_none=True)
    voltaje_oc_v = fields.Float(allow_none=True)
    corriente_sc_a = fields.Float(allow_none=True)
    eficiencia_pct = fields.Float(allow_none=True)
    area_m2 = fields.Float(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool(load_default=False)
    activo = fields.Bool(load_default=True)
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    num_celdas = fields.Int(allow_none=True)
    largo_mm = fields.Int(allow_none=True)
    ancho_mm = fields.Int(allow_none=True)
    espesor_mm = fields.Int(allow_none=True)
    peso_kg = fields.Float(allow_none=True)
    coef_temp_pmax_pct = fields.Float(allow_none=True)

class PanelSolarUpdateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    marca = fields.Str(validate=validate.Length(min=1, max=100))
    modelo = fields.Str(validate=validate.Length(min=1, max=100))
    potencia_w = fields.Int()
    tipo_celda = fields.Str(validate=validate.Length(max=50), allow_none=True)
    voltaje_mpp_v = fields.Float(allow_none=True)
    corriente_mpp_a = fields.Float(allow_none=True)
    voltaje_oc_v = fields.Float(allow_none=True)
    corriente_sc_a = fields.Float(allow_none=True)
    eficiencia_pct = fields.Float(allow_none=True)
    area_m2 = fields.Float(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool()
    activo = fields.Bool()
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    num_celdas = fields.Int(allow_none=True)
    largo_mm = fields.Int(allow_none=True)
    ancho_mm = fields.Int(allow_none=True)
    espesor_mm = fields.Int(allow_none=True)
    peso_kg = fields.Float(allow_none=True)
    coef_temp_pmax_pct = fields.Float(allow_none=True)

class ControladorCreateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    marca = fields.Str(validate=validate.Length(max=100), allow_none=True)
    modelo = fields.Str(required=True, validate=validate.Length(min=1, max=200))
    # Mismo CheckConstraint que ya existe en la BD (catalogo/models.py).
    tipo = fields.Str(required=True, validate=validate.OneOf(["inversor", "vfd", "mppt", "directo_dc"]))
    voltaje_entrada_v = fields.Str(validate=validate.Length(max=50), allow_none=True)
    voltaje_salida_v = fields.Str(validate=validate.Length(max=50), allow_none=True)
    potencia_max_w = fields.Int(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool(load_default=False)
    activo = fields.Bool(load_default=True)
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    corriente_max_a = fields.Float(allow_none=True)
    eficiencia_pct = fields.Float(allow_none=True)
    proteccion_ip = fields.Str(validate=validate.Length(max=10), allow_none=True)
    fases = fields.Str(validate=validate.Length(max=20), allow_none=True)

class ControladorUpdateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    marca = fields.Str(validate=validate.Length(max=100), allow_none=True)
    modelo = fields.Str(validate=validate.Length(min=1, max=200))
    tipo = fields.Str(validate=validate.OneOf(["inversor", "vfd", "mppt", "directo_dc"]))
    voltaje_entrada_v = fields.Str(validate=validate.Length(max=50), allow_none=True)
    voltaje_salida_v = fields.Str(validate=validate.Length(max=50), allow_none=True)
    potencia_max_w = fields.Int(allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool()
    activo = fields.Bool()


# ─────────────────────────────────────────────────────────────
# Enlaces de compra (catalogo.enlace_producto)
# ─────────────────────────────────────────────────────────────
#
# Varios por producto — Amazon, Mercado Libre, el distribuidor local. Es lo
# que permite comparar precios entre tiendas; ver catalogo/models.py.
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()
    corriente_max_a = fields.Float(allow_none=True)
    eficiencia_pct = fields.Float(allow_none=True)
    proteccion_ip = fields.Str(validate=validate.Length(max=10), allow_none=True)
    fases = fields.Str(validate=validate.Length(max=20), allow_none=True)


# Un registro = una tienda = un enlace. Se rechazan los nombres que
# enumeran varias, porque el registro tiene UN solo `url` y entonces el
# nombre miente sobre a dónde lleva. Lo que sobre va en `nota`.
_SEPARADORES_TIENDA = re.compile(r"\s/\s|\s+y\s+|,\s")


def _una_sola_tienda(valor: str) -> None:
    if valor and _SEPARADORES_TIENDA.search(valor):
        raise ValidationError(
            "Escribe UNA sola tienda: este enlace lleva a una, y poner varias "
            "hace que el nombre no corresponda con el enlace. Lo demás va en «nota»."
        )


class EnlaceCreateSchema(Schema):
    tienda = fields.Str(required=True,
                        validate=[validate.Length(min=1, max=200), _una_sola_tienda])
    # La URL no es obligatoria a propósito: un distribuidor local de un
    # pueblo puede no tener sitio web y aun así ser dónde comprarlo — para
    # ese caso está `telefono`.
    url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    principal = fields.Bool()
    activo = fields.Bool()
    # El descuento se puede capturar A MANO además de que lo ponga la tarea:
    # la mayoría de las tiendas anuncian la promoción en el texto y no en el
    # marcado, así que un técnico que la ve tiene que poder registrarla.
    # `descuento_vigente_hasta` es lo que evita seguir enseñando una oferta
    # de hace tres semanas como si estuviera viva.
    descuento_pct = fields.Float(allow_none=True)
    descuento_precio_antes_mxn = fields.Float(allow_none=True)
    descuento_vigente_hasta = fields.Date(allow_none=True)
    moneda = fields.Str(validate=validate.Length(equal=3), allow_none=True)
    nota = fields.Str(validate=validate.Length(max=300), allow_none=True)



class EnlaceUpdateSchema(Schema):
    tienda = fields.Str(validate=[validate.Length(min=1, max=200), _una_sola_tienda])
    url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    precio_mxn = fields.Float(allow_none=True)
    principal = fields.Bool()
    activo = fields.Bool()

    # El descuento se puede capturar A MANO además de que lo ponga la tarea:
    # la mayoría de las tiendas anuncian la promoción en el texto y no en el
    # marcado, así que un técnico que la ve tiene que poder registrarla.
    # `descuento_vigente_hasta` es lo que evita seguir enseñando una oferta
    # de hace tres semanas como si estuviera viva.
    descuento_pct = fields.Float(allow_none=True)
    descuento_precio_antes_mxn = fields.Float(allow_none=True)
    descuento_vigente_hasta = fields.Date(allow_none=True)
    moneda = fields.Str(validate=validate.Length(equal=3), allow_none=True)
    nota = fields.Str(validate=validate.Length(max=300), allow_none=True)


# ─────────────────────────────────────────────────────────────
# Tubería
#
# `diametro_interior_mm` es obligatorio y `caudal` no existe a propósito:
# el caudal de una tubería no es un dato suyo, sale del diámetro y de la
# velocidad que se acepte. Ver catalogo/models.py::Tuberia.
# ─────────────────────────────────────────────────────────────

class PuntoCurvaSchema(Schema):
    """Una fila de la tabla de la ficha de un aspersor (ver
    catalogo/models.py::Tuberia.curva_operacion)."""
    presion_m = fields.Float(required=True, validate=validate.Range(min=0.1, max=200))
    alcance_m = fields.Float(required=True, validate=validate.Range(min=0, min_inclusive=False, max=200))
    caudal_lph = fields.Float(required=True, validate=validate.Range(min=0, min_inclusive=False))


class TuberiaCreateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    modelo = fields.Str(required=True, validate=validate.Length(min=1, max=200))
    # 'estructura' faltaba en esta lista (y en las dos de abajo) aunque la
    # BD ya la acepta desde su migración — ver el comentario del mismo
    # desajuste en catalogo/models.py::Tuberia. Sin arreglarlo, dar de alta
    # o editar un accesorio de material 'estructura' desde el formulario
    # normal se rechazaba con 400, y solo colaba por otra vía (candidato
    # aprobado, o a mano en la base).
    material = fields.Str(required=True, validate=validate.OneOf(["pvc", "pead", "poliducto", "manguera", "cinta_goteo", "aspersor", "estructura"]))
    diametro_interior_mm = fields.Float(
        required=True, validate=validate.Range(min=0, min_inclusive=False))
    longitud_tramo_m = fields.Float(
        load_default=6.0, validate=validate.Range(min=0, min_inclusive=False))
    activo = fields.Bool(load_default=True)
    marca = fields.Str(validate=validate.Length(max=100), allow_none=True)
    diametro_nominal_pulg = fields.Float(allow_none=True)
    clase_presion = fields.Str(validate=validate.Length(max=30), allow_none=True)
    presion_max_kg_cm2 = fields.Float(allow_none=True)
    rugosidad_mm = fields.Float(allow_none=True)
    caudal_lph = fields.Float(allow_none=True)
    alcance_m = fields.Float(allow_none=True)
    # Presión nominal de operación del emisor (m.c.a.), de su ficha. Entra al
    # CDT: un emisor activo sin ella no se propone (calculos/tuberia.py).
    presion_operacion_m = fields.Float(allow_none=True, validate=validate.Range(min=0.1, max=200))
    # Fracción del diámetro mojado usada como separación (aspersores).
    traslape = fields.Float(allow_none=True, validate=validate.Range(min=0.3, max=1.0))
    # La tabla de la ficha y si solo entra a la alternativa a más presión.
    curva_operacion = fields.List(fields.Nested(PuntoCurvaSchema), allow_none=True)
    solo_alternativa = fields.Bool()
    pesado = fields.Bool()
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool()
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()


    @validates_schema
    def _emisor_activo_con_presion(self, data, **kwargs):
        """Un gotero o aspersor que se da de alta ACTIVO tiene que traer su
        presión de operación: es lo que fija la bomba, y sin ella el
        dimensionador lo aparta (no lo propone). Que lo diga el formulario,
        no el cálculo dos pantallas después."""
        if data.get("material") in ("cinta_goteo", "aspersor") and data.get("activo", True) \
                and data.get("presion_operacion_m") is None:
            raise ValidationError(
                "Un gotero o aspersor activo necesita su presión de operación (m.c.a.) de la ficha.",
                field_name="presion_operacion_m")


class TuberiaUpdateSchema(Schema):
    estimados = fields.Dict(allow_none=True)
    modelo = fields.Str(validate=validate.Length(min=1, max=200))
    diametro_interior_mm = fields.Float(
        validate=validate.Range(min=0, min_inclusive=False))
    longitud_tramo_m = fields.Float(
        validate=validate.Range(min=0, min_inclusive=False))
    activo = fields.Bool()
    marca = fields.Str(validate=validate.Length(max=100), allow_none=True)
    material = fields.Str(validate=validate.OneOf(["pvc", "pead", "poliducto", "manguera", "cinta_goteo", "aspersor", "estructura"]))
    diametro_nominal_pulg = fields.Float(allow_none=True)
    clase_presion = fields.Str(validate=validate.Length(max=30), allow_none=True)
    presion_max_kg_cm2 = fields.Float(allow_none=True)
    rugosidad_mm = fields.Float(allow_none=True)
    caudal_lph = fields.Float(allow_none=True)
    alcance_m = fields.Float(allow_none=True)
    # Presión nominal de operación del emisor (m.c.a.), de su ficha. Entra al
    # CDT: un emisor activo sin ella no se propone (calculos/tuberia.py).
    presion_operacion_m = fields.Float(allow_none=True, validate=validate.Range(min=0.1, max=200))
    # Fracción del diámetro mojado usada como separación (aspersores).
    traslape = fields.Float(allow_none=True, validate=validate.Range(min=0.3, max=1.0))
    # La tabla de la ficha y si solo entra a la alternativa a más presión.
    curva_operacion = fields.List(fields.Nested(PuntoCurvaSchema), allow_none=True)
    solo_alternativa = fields.Bool()
    pesado = fields.Bool()
    precio_mxn = fields.Float(allow_none=True)
    proveedor = fields.Str(validate=validate.Length(max=200), allow_none=True)
    proveedor_telefono = fields.Str(validate=validate.Length(max=50), allow_none=True)
    proveedor_url = fields.Str(validate=validate.Length(max=500), allow_none=True)
    riesgo_stock = fields.Bool()
    ficha_tecnica_url = fields.Url(validate=validate.Length(max=500), allow_none=True)
    garantia_anios = fields.Int(allow_none=True)
    specs_fuente = fields.Str(validate=validate.Length(max=500), allow_none=True)
    descontinuado = fields.Bool()

