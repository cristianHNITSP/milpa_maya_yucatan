import math
from datetime import date, datetime, timezone

from sqlalchemy.dialects.postgresql import JSONB

from app import db
from app.scraping.extractor import MARCAS_BUSQUEDA, MARCAS_LISTADO, url_es_ficha


# ─────────────────────────────────────────────────────────────
# catalogo.tuberia
# ─────────────────────────────────────────────────────────────

class Tuberia(db.Model):
    """Conducción principal: lo que lleva el agua del pozo a la parcela.

    Faltaba, y se notaba: la longitud, el diámetro y los accesorios eran
    tres constantes en `engine.py` con los valores de la parcela de
    Valladolid, iguales para los 106 municipios. El cálculo de fricción
    existía —Darcy-Weisbach con Churchill— pero corría siempre sobre la
    misma tubería imaginaria, sin marca, sin precio y sin forma de
    cotizarla.

    ── El caudal NO se guarda como dato ─────────────────────────────

    Sería tentador poner un `caudal_max_m3h` por tubo, pero una tubería
    no tiene caudal máximo: tiene un diámetro, y el caudal que admite
    sale de qué velocidad se acepte dentro. Guardarlo como número suelto
    sería inventar una constante más, justo lo que se acaba de quitar del
    motor.

    Así que se guarda el DIÁMETRO INTERIOR en milímetros —que es el dato
    físico, y el que no aparece en el nombre comercial: un tubo de 2" no
    mide 50.8 mm por dentro— y el caudal se deriva:

        A = pi * (d_int/2)^2
        Q = v * A

    con el límite de velocidad como parámetro de escenario, no como
    constante. La literatura de riego maneja 0.6 a 2.0 m/s en conducción;
    por encima de 1.5 el golpe de ariete deja de ser despreciable y el
    desgaste sube. De ahí los dos escenarios:

        neutro    1.5 m/s   prudente, margen contra golpe de ariete
        estudio   2.0 m/s   el límite alto de la literatura

    `velocidad_max_m_s` en `calculos.parametro`, editable como el resto.

    ── Precio por metro ─────────────────────────────────────────────

    Se guarda el precio del TRAMO y su longitud, porque así es como se
    vende y así es como se verifica contra la ficha del proveedor. El
    precio por metro es una propiedad calculada — si se guardaran los dos
    podrían contradecirse.
    """
    __tablename__ = "tuberia"
    __table_args__ = (
        # 'aspersor' y 'estructura' los agregó una migración posterior a
        # esta declaración, y la BD real ya los acepta — este `IN` se
        # había quedado con los 5 originales, desincronizado de la BD.
        # Sin arreglarlo, un `flask db migrate` autogenerado intentaría
        # "corregir" la BD de vuelta a solo 5 valores, rompiendo cualquier
        # fila de aspersor/estructura ya cargada.
        db.CheckConstraint(
            "material IN ('pvc','pead','poliducto','manguera','cinta_goteo',"
            "'aspersor','estructura')",
            name="ck_tuberia_material",
        ),
        db.CheckConstraint("diametro_interior_mm > 0", name="ck_tuberia_diametro"),
        db.CheckConstraint("longitud_tramo_m > 0", name="ck_tuberia_tramo"),
        db.Index("ix_tuberia_marca", "marca"),
        db.Index("ix_tuberia_material", "material"),
        db.Index("ix_tuberia_activo", "activo"),
        db.Index("ix_tuberia_deleted_at", "deleted_at"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Datos que el asistente estimo (no vienen de ficha): {campo: {valor, metodo, n, por, en}}.
    estimados = db.Column(JSONB, nullable=False, default=dict, server_default="{}")
    marca = db.Column(db.String(100), nullable=True)
    modelo = db.Column(db.String(200), unique=True, nullable=False)
    material = db.Column(db.String(20), nullable=False)
    # Nominal es el nombre comercial ("2 pulgadas"); interior es el que
    # entra en Darcy. No coinciden y confundirlos falsea la fricción.
    diametro_nominal_pulg = db.Column(db.Numeric(5, 2), nullable=True)
    diametro_interior_mm = db.Column(db.Numeric(6, 2), nullable=False)
    # Clase de presión tal como la nombra el fabricante (RD-26, RD-32.5,
    # cédula 40, PN-10) y su equivalente numérico para poder compararlas.
    clase_presion = db.Column(db.String(30), nullable=True)
    presion_max_kg_cm2 = db.Column(db.Numeric(5, 2), nullable=True)
    # Rugosidad absoluta, para cuando se quiera dejar la hipótesis de
    # pared lisa: PVC y PEAD ~0.0015 mm, acero galvanizado ~0.15 mm.
    rugosidad_mm = db.Column(db.Numeric(6, 4), nullable=True)
    longitud_tramo_m = db.Column(db.Numeric(7, 2), nullable=False,
                                 server_default="6")
    # Un EMISOR no se define por su diámetro sino por lo que entrega y
    # hasta dónde llega. La cinta de goteo moja donde está (alcance 0);
    # un aspersor moja un círculo.
    caudal_lph = db.Column(db.Numeric(8, 2), nullable=True)
    alcance_m = db.Column(db.Numeric(5, 2), nullable=True)
    # Presión NOMINAL DE OPERACIÓN del emisor, en metros de columna de agua:
    # la que pide la ficha para dar `caudal_lph` y `alcance_m`. No es
    # `presion_max_kg_cm2` (la que AGUANTA): un gotero aguanta 1 kg/cm² y
    # trabaja a 0.7-1.0 bar; un aspersor de impacto aguanta 6 y trabaja a 2.
    # Es la que entra al CDT (calculos/brain.py::caracteristicas_riego):
    # antes la presión del emisor era una constante por método, y el
    # producto que de verdad se compra no pintaba nada en la bomba.
    presion_operacion_m = db.Column(db.Numeric(5, 2), nullable=True)
    # Qué fracción del diámetro mojado se usa como separación. Depende
    # del PATRÓN de reparto del emisor —uno de baja presión tira poco al
    # borde y necesita más encimado— así que es del producto, no del
    # sistema. Sin valor, manda el parámetro del escenario.
    traslape = db.Column(db.Numeric(4, 3), nullable=True)
    # La tabla de la ficha: a más presión el aspersor llega más lejos y
    # traga más agua. `[{presion_m, alcance_m, caudal_lph}, ...]`. Los tres
    # campos de arriba siguen siendo el punto con el que se calcula siempre
    # (el bajo, el más conservador); la tabla solo alimenta la alternativa
    # de "a más presión" (calculos/tuberia.py::al_punto_alto).
    curva_operacion = db.Column(JSONB, nullable=True)
    # Solo entra al calcular la ALTERNATIVA a más presión (un cañón, por
    # ejemplo): la propuesta de siempre no lo ve. Ver calculos/brain.py.
    solo_alternativa = db.Column(db.Boolean, nullable=False, default=False,
                                 server_default="false")
    # "Aspersor pesado" (cañón): solo entra al calcular con aspersores
    # pesados, y en ese cálculo solo entran ellos. Ver calculos/brain.py y
    # la migración d5b8e2c7a913.
    pesado = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)

    proveedor = db.Column(db.String(200), nullable=True)
    proveedor_telefono = db.Column(db.String(50), nullable=True)
    proveedor_url = db.Column(db.String(500), nullable=True)
    riesgo_stock = db.Column(db.Boolean, nullable=False, default=False,
                             server_default="false")
    visitas_agotado = db.Column(db.SmallInteger, nullable=False, default=0,
                                server_default="0")
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc))
    ficha_tecnica_url = db.Column(db.String(500), nullable=True)
    garantia_anios = db.Column(db.Integer, nullable=True)
    specs_fuente = db.Column(db.String(500), nullable=True)
    specs_verificadas_en = db.Column(db.DateTime(timezone=True), nullable=True)
    descontinuado = db.Column(db.Boolean, nullable=False, default=False,
                              server_default="false")
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    # ── Derivados ────────────────────────────────────────────────
    def precio_por_metro(self) -> float | None:
        if self.precio_mxn is None or not self.longitud_tramo_m:
            return None
        return round(float(self.precio_mxn) / float(self.longitud_tramo_m), 2)

    def area_interior_m2(self) -> float:
        radio_m = float(self.diametro_interior_mm) / 1000.0 / 2.0
        return math.pi * radio_m ** 2

    def caudal_max_m3h(self, velocidad_max_m_s: float = 1.5) -> float:
        """Lo que admite a la velocidad que se le acepte. Ver el docstring
        de la clase: no es una propiedad del tubo, es una decisión."""
        return round(self.area_interior_m2() * velocidad_max_m_s * 3600.0, 3)

    def to_dict(self, enlaces=None, velocidad_max_m_s: float = 1.5, candidatos_pendientes: int = 0) -> dict:
        base = {
            "id": self.id,
            "estimados": self.estimados or {},
            "marca": self.marca,
            "modelo": self.modelo,
            "material": self.material,
            "diametro_nominal_pulg": (float(self.diametro_nominal_pulg)
                                      if self.diametro_nominal_pulg is not None else None),
            "diametro_interior_mm": float(self.diametro_interior_mm),
            "clase_presion": self.clase_presion,
            "presion_max_kg_cm2": (float(self.presion_max_kg_cm2)
                                   if self.presion_max_kg_cm2 is not None else None),
            "rugosidad_mm": (float(self.rugosidad_mm)
                             if self.rugosidad_mm is not None else None),
            "longitud_tramo_m": float(self.longitud_tramo_m),
            "caudal_lph": (float(self.caudal_lph)
                           if self.caudal_lph is not None else None),
            "alcance_m": (float(self.alcance_m)
                          if self.alcance_m is not None else None),
            "presion_operacion_m": (float(self.presion_operacion_m)
                                    if self.presion_operacion_m is not None else None),
            "traslape": (float(self.traslape)
                         if self.traslape is not None else None),
            "curva_operacion": self.curva_operacion,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "precio_por_metro_mxn": self.precio_por_metro(),
            # Derivado, no guardado. Viaja con la velocidad que lo produjo
            # para que nadie lo lea como una propiedad del tubo.
            "caudal_max_m3h": self.caudal_max_m3h(velocidad_max_m_s),
            "velocidad_supuesta_m_s": velocidad_max_m_s,
            "proveedor": self.proveedor,
            "proveedor_telefono": self.proveedor_telefono,
            "proveedor_url": self.proveedor_url,
            "riesgo_stock": self.riesgo_stock,
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            "ficha_tecnica_url": self.ficha_tecnica_url,
            "garantia_anios": self.garantia_anios,
            "specs_fuente": self.specs_fuente,
            "specs_verificadas_en": (self.specs_verificadas_en.isoformat()
                                     if self.specs_verificadas_en else None),
            "descontinuado": self.descontinuado,
            "solo_alternativa": self.solo_alternativa,
            "pesado": self.pesado,
        }
        base.update(resumen_enlaces("tuberia", self.id, self.precio_mxn, enlaces, candidatos_pendientes))
        return base


# ─────────────────────────────────────────────────────────────
# catalogo.controlador  (definido antes de bomba por la FK)
# ─────────────────────────────────────────────────────────────

class Controlador(db.Model):
    __tablename__ = "controlador"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('inversor','vfd','mppt','directo_dc')",
            name="ck_controlador_tipo",
        ),
        db.Index("ix_controlador_marca", "marca"),
        db.Index("ix_controlador_tipo", "tipo"),
        db.Index("ix_controlador_activo", "activo"),
        db.Index("ix_controlador_deleted_at", "deleted_at"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Datos que el asistente estimo (no vienen de ficha): {campo: {valor, metodo, n, por, en}}.
    estimados = db.Column(JSONB, nullable=False, default=dict, server_default="{}")
    marca = db.Column(db.String(100), nullable=True)
    modelo = db.Column(db.String(200), unique=True, nullable=False)
    tipo = db.Column(db.String(50), nullable=False)
    voltaje_entrada_v = db.Column(db.String(50), nullable=True)
    voltaje_salida_v = db.Column(db.String(50), nullable=True)
    potencia_max_w = db.Column(db.Integer, nullable=True)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    # Dónde conseguirlo de verdad — sin esto el catálogo eran solo
    # specs/precio, sin ningún camino real para comprarlo. `proveedor_url`
    # puede ser la ficha del producto o la página general del distribuidor,
    # lo que se haya encontrado. `riesgo_stock`: el proveedor reporta que
    # este modelo se agota seguido — no descalifica el producto (puede
    # seguir siendo la opción más barata), solo avisa que conviene
    # confirmar existencia antes de comprometerse con él.
    proveedor = db.Column(db.String(200), nullable=True)
    proveedor_telefono = db.Column(db.String(50), nullable=True)
    proveedor_url = db.Column(db.String(500), nullable=True)
    riesgo_stock = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    # Revisiones seguidas encontrándolo agotado. Ver
    # tasks.py::VISITAS_PARA_MARCAR_AGOTADO.
    visitas_agotado = db.Column(db.SmallInteger, nullable=False, default=0,
                                server_default="0")
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    # ── Ficha técnica y validación ───────────────────────────────
    # De dónde salió cada dato y cuándo se comprobó. Sin esto el catálogo
    # no podía decir si un registro seguía siendo cierto — y `descontinuado`
    # marca lo que ya no se vende, que resultó ser buena parte de él.
    ficha_tecnica_url = db.Column(db.String(500), nullable=True)
    garantia_anios = db.Column(db.Integer, nullable=True)
    specs_fuente = db.Column(db.String(500), nullable=True)
    specs_verificadas_en = db.Column(db.DateTime(timezone=True), nullable=True)
    descontinuado = db.Column(db.Boolean, nullable=False, default=False, server_default="false")

    corriente_max_a = db.Column(db.Numeric(6, 2), nullable=True)
    eficiencia_pct = db.Column(db.Numeric(5, 2), nullable=True)
    proteccion_ip = db.Column(db.String(10), nullable=True)
    fases = db.Column(db.String(20), nullable=True)

    # Soft delete — mismo patrón que Usuario.deleted_at (auth/models.py):
    # NULL = visible/activo en el catálogo; con fecha = "eliminado", oculto
    # de listados y del dimensionador (calculos/brain.py, calculos/routes.py
    # ya filtran por esto), pero recuperable. Un DELETE de verdad
    # (db.session.delete) es un paso aparte, solo permitido si esta columna
    # ya tiene fecha — ver catalogo/routes.py.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    bombas = db.relationship("Bomba", back_populates="controlador")

    def to_dict(self, enlaces=None, candidatos_pendientes: int = 0) -> dict:
        return {
            "id": self.id,
            "estimados": self.estimados or {},
            "marca": self.marca,
            "modelo": self.modelo,
            "tipo": self.tipo,
            "voltaje_entrada_v": self.voltaje_entrada_v,
            "voltaje_salida_v": self.voltaje_salida_v,
            "potencia_max_w": self.potencia_max_w,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "proveedor": self.proveedor,
            "proveedor_telefono": self.proveedor_telefono,
            "proveedor_url": self.proveedor_url,
            "riesgo_stock": self.riesgo_stock,
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            "ficha_tecnica_url": self.ficha_tecnica_url,
            "garantia_anios": self.garantia_anios,
            "specs_fuente": self.specs_fuente,
            "specs_verificadas_en": self.specs_verificadas_en.isoformat() if self.specs_verificadas_en else None,
            "descontinuado": self.descontinuado,
            "corriente_max_a": float(self.corriente_max_a) if self.corriente_max_a is not None else None,
            "eficiencia_pct": float(self.eficiencia_pct) if self.eficiencia_pct is not None else None,
            "proteccion_ip": self.proteccion_ip,
            "fases": self.fases,
            **resumen_enlaces("controlador", self.id, self.precio_mxn, enlaces, candidatos_pendientes),
        }

    def __repr__(self):
        return f"<Controlador {self.modelo}>"


# ─────────────────────────────────────────────────────────────
# catalogo.bomba
# ─────────────────────────────────────────────────────────────

class Bomba(db.Model):
    __tablename__ = "bomba"
    __table_args__ = (
        db.CheckConstraint(
            "tipo_bomba IN ('sumergible','superficie')",
            name="ck_bomba_tipo_bomba",
        ),
        db.Index("ix_bomba_marca", "marca"),
        db.Index("ix_bomba_tipo_motor", "tipo_motor"),
        db.Index("ix_bomba_activo", "activo"),
        db.Index("ix_bomba_controlador_id", "controlador_id"),
        db.Index("ix_bomba_deleted_at", "deleted_at"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Datos que el asistente estimo (no vienen de ficha): {campo: {valor, metodo, n, por, en}}.
    estimados = db.Column(JSONB, nullable=False, default=dict, server_default="{}")
    clave = db.Column(db.String(100), unique=True, nullable=False)
    marca = db.Column(db.String(100), nullable=False)
    modelo = db.Column(db.String(100), nullable=False)
    alimentacion = db.Column(db.String(50), nullable=False)
    tipo_motor = db.Column(db.String(100), nullable=False)
    # `tipo_bomba` + `profundidad_max_m` — antes NO existían, y
    # seleccionar_bomba() (calculos/selector.py) recomendaba equipo sin
    # tener idea de si alcanzaba el pozo: una bomba de superficie (límite
    # físico de succión ~7-8 m, por presión atmosférica, sin importar la
    # marca) podía "recomendarse" para un pozo de 50 m. `profundidad_max_m`
    # es la profundidad máxima real a la que esa bomba en concreto llega —
    # para sumergibles, la profundidad de instalación/bombeo que soporta el
    # motor; para superficie, el límite físico de succión.
    tipo_bomba = db.Column(db.String(20), nullable=True)
    profundidad_max_m = db.Column(db.Numeric(6, 2), nullable=True)
    controlador_recomendado = db.Column(db.String(200), nullable=True)
    controlador_id = db.Column(
        db.Integer,
        db.ForeignKey("catalogo.controlador.id", ondelete="SET NULL"),
        nullable=True,
    )
    fv_min_kwp = db.Column(db.Numeric(5, 2), nullable=True)
    fv_max_kwp = db.Column(db.Numeric(5, 2), nullable=True)
    protecciones = db.Column(db.Text, nullable=True)
    observaciones = db.Column(db.Text, nullable=True)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    # Dónde conseguirla de verdad — ver el comentario grande junto a estos
    # mismos campos en Controlador, arriba.
    proveedor = db.Column(db.String(200), nullable=True)
    proveedor_telefono = db.Column(db.String(50), nullable=True)
    proveedor_url = db.Column(db.String(500), nullable=True)
    riesgo_stock = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    # Revisiones seguidas encontrándolo agotado. Ver
    # tasks.py::VISITAS_PARA_MARCAR_AGOTADO.
    visitas_agotado = db.Column(db.SmallInteger, nullable=False, default=0,
                                server_default="0")
    # Por qué se marcó. "Agotado tres visitas seguidas" y "el fabricante lo
    # descontinuó" son cosas distintas y piden acciones distintas; un
    # booleano solo no las distingue.
    nota_stock = db.Column(db.String(300), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    # ── Ficha técnica y validación ── (ver Controlador para el porqué)
    ficha_tecnica_url = db.Column(db.String(500), nullable=True)
    garantia_anios = db.Column(db.Integer, nullable=True)
    specs_fuente = db.Column(db.String(500), nullable=True)
    specs_verificadas_en = db.Column(db.DateTime(timezone=True), nullable=True)
    descontinuado = db.Column(db.Boolean, nullable=False, default=False, server_default="false")

    # Curva de la bomba. El sistema YA calcula el caudal requerido
    # (demanda_max_m3_dia) y la carga dinámica total (cdt_m), pero
    # `selector.py` elige por rango de potencia FV y profundidad porque
    # estos dos datos no existían — con ellos la selección puede hacerse
    # contra la capacidad real del equipo.
    caudal_max_m3h = db.Column(db.Numeric(8, 2), nullable=True)
    carga_max_m = db.Column(db.Numeric(8, 2), nullable=True)
    potencia_hp = db.Column(db.Numeric(5, 2), nullable=True)
    diametro_descarga_pulg = db.Column(db.Numeric(4, 2), nullable=True)

    # Soft delete — ver el comentario grande junto a este mismo campo en
    # Controlador, arriba. Los 5 sitios que arman el catálogo para el
    # dimensionador (calculos/brain.py, calculos/routes.py) filtran por
    # `deleted_at IS NULL`.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    controlador = db.relationship("Controlador", back_populates="bombas")

    def to_dict(self, enlaces=None, candidatos_pendientes: int = 0) -> dict:
        return {
            "id": self.id,
            "estimados": self.estimados or {},
            "clave": self.clave,
            "marca": self.marca,
            "modelo": self.modelo,
            "alimentacion": self.alimentacion,
            "tipo_motor": self.tipo_motor,
            "tipo_bomba": self.tipo_bomba,
            "profundidad_max_m": float(self.profundidad_max_m) if self.profundidad_max_m else None,
            "fv_min_kwp": float(self.fv_min_kwp) if self.fv_min_kwp else None,
            "fv_max_kwp": float(self.fv_max_kwp) if self.fv_max_kwp else None,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "proveedor": self.proveedor,
            "proveedor_telefono": self.proveedor_telefono,
            "proveedor_url": self.proveedor_url,
            "riesgo_stock": self.riesgo_stock,
            "nota_stock": self.nota_stock,
            "controlador_id": self.controlador_id,
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            "ficha_tecnica_url": self.ficha_tecnica_url,
            "garantia_anios": self.garantia_anios,
            "specs_fuente": self.specs_fuente,
            "specs_verificadas_en": self.specs_verificadas_en.isoformat() if self.specs_verificadas_en else None,
            "descontinuado": self.descontinuado,
            "caudal_max_m3h": float(self.caudal_max_m3h) if self.caudal_max_m3h is not None else None,
            "carga_max_m": float(self.carga_max_m) if self.carga_max_m is not None else None,
            "potencia_hp": float(self.potencia_hp) if self.potencia_hp is not None else None,
            "diametro_descarga_pulg": float(self.diametro_descarga_pulg) if self.diametro_descarga_pulg is not None else None,
            **resumen_enlaces("bomba", self.id, self.precio_mxn, enlaces, candidatos_pendientes),
        }

    def __repr__(self):
        return f"<Bomba {self.clave}>"


# ─────────────────────────────────────────────────────────────
# catalogo.panel_solar
# ─────────────────────────────────────────────────────────────

class PanelSolar(db.Model):
    __tablename__ = "panel_solar"
    __table_args__ = (
        db.Index("ix_panel_solar_marca", "marca"),
        db.Index("ix_panel_solar_potencia_w", "potencia_w"),
        db.Index("ix_panel_solar_activo", "activo"),
        db.Index("ix_panel_solar_deleted_at", "deleted_at"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Datos que el asistente estimo (no vienen de ficha): {campo: {valor, metodo, n, por, en}}.
    estimados = db.Column(JSONB, nullable=False, default=dict, server_default="{}")
    marca = db.Column(db.String(100), nullable=False)
    modelo = db.Column(db.String(100), unique=True, nullable=False)
    potencia_w = db.Column(db.Integer, nullable=False)
    tipo_celda = db.Column(db.String(50), nullable=True)
    voltaje_mpp_v = db.Column(db.Numeric(6, 2), nullable=True)
    corriente_mpp_a = db.Column(db.Numeric(6, 2), nullable=True)
    voltaje_oc_v = db.Column(db.Numeric(6, 2), nullable=True)
    corriente_sc_a = db.Column(db.Numeric(6, 2), nullable=True)
    eficiencia_pct = db.Column(db.Numeric(5, 2), nullable=True)
    area_m2 = db.Column(db.Numeric(5, 2), nullable=True)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    # Dónde conseguirlo de verdad — ver el comentario grande junto a estos
    # mismos campos en Controlador, arriba.
    proveedor = db.Column(db.String(200), nullable=True)
    proveedor_telefono = db.Column(db.String(50), nullable=True)
    proveedor_url = db.Column(db.String(500), nullable=True)
    riesgo_stock = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    # Revisiones seguidas encontrándolo agotado. Ver
    # tasks.py::VISITAS_PARA_MARCAR_AGOTADO.
    visitas_agotado = db.Column(db.SmallInteger, nullable=False, default=0,
                                server_default="0")
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    # ── Ficha técnica y validación ── (ver Controlador para el porqué)
    ficha_tecnica_url = db.Column(db.String(500), nullable=True)
    garantia_anios = db.Column(db.Integer, nullable=True)
    specs_fuente = db.Column(db.String(500), nullable=True)
    specs_verificadas_en = db.Column(db.DateTime(timezone=True), nullable=True)
    descontinuado = db.Column(db.Boolean, nullable=False, default=False, server_default="false")

    num_celdas = db.Column(db.Integer, nullable=True)
    largo_mm = db.Column(db.Integer, nullable=True)
    ancho_mm = db.Column(db.Integer, nullable=True)
    espesor_mm = db.Column(db.Integer, nullable=True)
    peso_kg = db.Column(db.Numeric(5, 2), nullable=True)
    # Coeficiente de temperatura de Pmax (%/°C, negativo). En Yucatán el
    # panel trabaja muy por encima de los 25 °C de la ficha STC, así que es
    # de los datos que más mueven la producción real.
    coef_temp_pmax_pct = db.Column(db.Numeric(5, 3), nullable=True)

    # Soft delete — ver el comentario grande junto a este mismo campo en
    # Controlador, arriba.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self, enlaces=None, candidatos_pendientes: int = 0) -> dict:
        return {
            "id": self.id,
            "estimados": self.estimados or {},
            "marca": self.marca,
            "modelo": self.modelo,
            "potencia_w": self.potencia_w,
            "tipo_celda": self.tipo_celda,
            "voltaje_mpp_v": float(self.voltaje_mpp_v) if self.voltaje_mpp_v is not None else None,
            "corriente_mpp_a": float(self.corriente_mpp_a) if self.corriente_mpp_a is not None else None,
            "voltaje_oc_v": float(self.voltaje_oc_v) if self.voltaje_oc_v is not None else None,
            "corriente_sc_a": float(self.corriente_sc_a) if self.corriente_sc_a is not None else None,
            "eficiencia_pct": float(self.eficiencia_pct) if self.eficiencia_pct else None,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "proveedor": self.proveedor,
            "proveedor_telefono": self.proveedor_telefono,
            "proveedor_url": self.proveedor_url,
            "riesgo_stock": self.riesgo_stock,
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            "ficha_tecnica_url": self.ficha_tecnica_url,
            "garantia_anios": self.garantia_anios,
            "specs_fuente": self.specs_fuente,
            "specs_verificadas_en": self.specs_verificadas_en.isoformat() if self.specs_verificadas_en else None,
            "descontinuado": self.descontinuado,
            "num_celdas": self.num_celdas,
            # Derivado, no guardado: con largo y ancho ya está dicho.
            # Es lo que hace falta para saber cuánta estructura y cuánto
            # terreno pide el arreglo, que era lo que no se podía decir.
            "area_m2": (round(self.largo_mm * self.ancho_mm / 1_000_000, 3)
                        if self.largo_mm and self.ancho_mm else None),
            "largo_mm": self.largo_mm,
            "ancho_mm": self.ancho_mm,
            "espesor_mm": self.espesor_mm,
            "peso_kg": float(self.peso_kg) if self.peso_kg is not None else None,
            "coef_temp_pmax_pct": float(self.coef_temp_pmax_pct) if self.coef_temp_pmax_pct is not None else None,
            **resumen_enlaces("panel_solar", self.id, self.precio_mxn, enlaces, candidatos_pendientes),
        }

    def __repr__(self):
        return f"<PanelSolar {self.marca} {self.modelo} {self.potencia_w}W>"


# ─────────────────────────────────────────────────────────────
# catalogo.historial_precio
# ─────────────────────────────────────────────────────────────
#
# Una fila por cada intento de verificación de precio (tarea Celery
# `verificar_precios_catalogo`, diaria). Polimórfica a propósito
# (`tipo_producto` + `producto_id` en vez de 3 FK separadas): guarda el
# historial de Bomba/PanelSolar/Controlador en una sola tabla, ya que la
# consulta típica ("¿cómo ha variado el precio de este producto?") no
# necesita un JOIN tipado, solo el par (tipo_producto, producto_id).
class HistorialPrecio(db.Model):
    __tablename__ = "historial_precio"
    __table_args__ = (
        db.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name="ck_historial_precio_tipo_producto",
        ),
        db.Index("ix_historial_precio_producto", "tipo_producto", "producto_id"),
        db.Index("ix_historial_precio_capturado_en", "capturado_en"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tipo_producto = db.Column(db.String(20), nullable=False)
    producto_id = db.Column(db.Integer, nullable=False)
    # De QUÉ enlace es esta captura. Nullable y ON DELETE SET NULL: si el
    # enlace acaba borrándose de verdad, su historial NO se va con él —
    # `tienda` y `url` se guardan aquí mismo, así que la fila sigue
    # diciendo de dónde salió el precio.
    enlace_id = db.Column(
        db.Integer,
        db.ForeignKey("catalogo.enlace_producto.id", ondelete="SET NULL"),
        nullable=True,
    )
    tienda = db.Column(db.String(200), nullable=True)
    url = db.Column(db.String(500), nullable=True)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    precio_anterior_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    # 'jsonld' | 'meta' | 'texto' — ver app/scraping/extractor.py. Solo
    # jsonld/meta son lo bastante confiables para disparar
    # `descuento_detectado`; 'texto' se guarda para referencia pero un
    # descuento nunca se marca solo con ese método (regex sobre HTML
    # visible: capturó "$1,000" de un aviso de envío gratis en una
    # prueba real, no del precio del producto).
    metodo_extraccion = db.Column(db.String(20), nullable=True)
    descuento_detectado = db.Column(db.Boolean, nullable=False, default=False)
    descuento_pct = db.Column(db.Numeric(5, 2), nullable=True)
    # Hasta cuándo valía ESE descuento. Sin esta columna el historial decía
    # "hubo un 31%" sin decir si duró un día o un trimestre, que es la
    # mitad de la información cuando alguien mira ofertas pasadas.
    descuento_vigente_hasta = db.Column(db.Date(), nullable=True)
    # Quién escribió la fila: 'rutina' (verificar_precios_catalogo),
    # 'manual' (una persona, desde la app o Flask-Admin) o 'baja'
    # (instantánea tomada al dar de baja el enlace). Es lo que permite
    # distinguir un precio confirmado por teléfono de uno raspado de una
    # página.
    origen = db.Column(db.String(20), nullable=False, default="rutina",
                       server_default="rutina")
    exito = db.Column(db.Boolean, nullable=False, default=True)
    error = db.Column(db.Text, nullable=True)
    duracion_ms = db.Column(db.Integer, nullable=True)
    capturado_en = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def descuento_vigente(self) -> bool:
        """¿El descuento sigue valiendo hoy?

        Un descuento con fecha pasada no es un descuento: enseñarlo manda a
        alguien a la tienda esperando un precio que ya no existe. Sin fecha
        se da por vigente — hay tiendas que no publican vencimiento — y es
        `precio_verificado_en` quien dice de cuándo es el dato.
        """
        if self.descuento_pct is None:
            return False
        if self.descuento_vigente_hasta is None:
            return True
        return self.descuento_vigente_hasta >= date.today()

    def to_dict(self) -> dict:
        vigente = self.descuento_vigente()
        return {
            "id": self.id,
            "tipo_producto": self.tipo_producto,
            "producto_id": self.producto_id,
            "tienda": self.tienda,
            "url": self.url,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn is not None else None,
            "precio_anterior_mxn": float(self.precio_anterior_mxn) if self.precio_anterior_mxn is not None else None,
            "metodo_extraccion": self.metodo_extraccion,
            "descuento_detectado": self.descuento_detectado,
            "descuento_pct": float(self.descuento_pct) if self.descuento_pct is not None else None,
            "exito": self.exito,
            "error": self.error,
            "duracion_ms": self.duracion_ms,
            "capturado_en": self.capturado_en.isoformat() if self.capturado_en else None,
        }

    def __repr__(self):
        return f"<HistorialPrecio {self.tipo_producto}#{self.producto_id} {self.precio_mxn}>"


# ─────────────────────────────────────────────────────────────
# catalogo.enlace_producto
# ─────────────────────────────────────────────────────────────
#
# Dónde comprar un producto — VARIOS por producto (Amazon, Mercado Libre,
# el distribuidor local...), no uno solo.
#
# Antes esto vivía en tres columnas del propio producto
# (`proveedor`/`proveedor_telefono`/`proveedor_url`), o sea UN solo lugar
# donde conseguirlo. Con eso no había forma de comparar precios entre
# tiendas, que es justo lo que decide una compra real — y el scraper diario
# solo podía verificar esa única URL.
#
# Polimórfica con el MISMO par (tipo_producto, producto_id) que
# `historial_precio` de arriba, a propósito: las dos tablas se consultan
# juntas ("los enlaces de este producto y cómo ha variado el precio de cada
# uno") y compartir la forma de la llave evita traducir entre dos esquemas.
# Las columnas `tienda`/`url` de historial_precio ya anticipaban esto.
class EnlaceProducto(db.Model):
    __tablename__ = "enlace_producto"
    __table_args__ = (
        db.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name="ck_enlace_producto_tipo_producto",
        ),
        db.CheckConstraint(
            "origen IN ('manual','rutina')",
            name="ck_enlace_producto_origen",
        ),
        db.Index("ix_enlace_producto_producto", "tipo_producto", "producto_id"),
        db.Index("ix_enlace_producto_activo", "activo"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tipo_producto = db.Column(db.String(20), nullable=False)
    producto_id = db.Column(db.Integer, nullable=False)
    # Nombre de la tienda tal como se le enseña al agricultor ("Amazon
    # México", "Ferretería Solar Mérida"). Es lo único que ve en la lista de
    # "dónde comprarlo", así que se guarda como texto libre en vez de un
    # catálogo cerrado de tiendas: el distribuidor local de un pueblo no
    # está en ninguna lista.
    tienda = db.Column(db.String(200), nullable=False)
    url = db.Column(db.String(500), nullable=True)
    telefono = db.Column(db.String(50), nullable=True)
    # ── Cómo se compra, no solo dónde ───────────────────────────────────
    # Para un agricultor de Yucatán no es lo mismo una ferretería en
    # Mérida donde entra y se la lleva hoy, que un envío de tres días, que
    # un distribuidor en Guadalajara que tarda dos semanas. El criterio 1
    # de catalogo/criterios.py ya lo decía; faltaba dónde guardarlo.
    # ¿Este enlace lleva a la ficha del producto? Lo pone quien crea el
    # enlace, que es quien abrió la página. La heurística de abajo solo
    # rellena los viejos que nadie ha revisado — adivinar por la URL falló
    # en las dos direcciones: dio por listado las fichas de tmsmx.com y por
    # ficha la categoría de pgienergy.mx, y esa segunda equivocación pisó
    # un precio verificado con uno leído de una lista.
    es_ficha = db.Column(db.Boolean, nullable=True)
    tipo_tienda = db.Column(db.String(12), nullable=True)      # presencial|en_linea|ambas
    plaza = db.Column(db.String(60), nullable=True)            # ciudad del mostrador
    envia_peninsula = db.Column(db.Boolean, nullable=True)
    dias_entrega = db.Column(db.SmallInteger, nullable=True)
    # Precio EN ESTA TIENDA. Es lo que permite comparar — el `precio_mxn`
    # del producto pasa a ser un derivado (el más barato de sus enlaces
    # activos, ver `precio_referencia` más abajo).
    # `precio_mxn` es el número COMPARABLE (todo el sistema ordena por él).
    # Si la tienda publica en otra moneda, aquí va el equivalente y el
    # original queda en `precio_original` + `moneda`, con el tipo de
    # cambio y la fecha usados — para que el número se pueda auditar en
    # vez de aparecer sin explicación. Ver app/scraping/divisas.py.
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    moneda = db.Column(db.String(3), nullable=False, default="MXN", server_default="MXN")
    precio_original = db.Column(db.Numeric(10, 2), nullable=True)
    tipo_cambio = db.Column(db.Numeric(12, 6), nullable=True)
    tipo_cambio_fecha = db.Column(db.Date, nullable=True)
    # Última verificación automática de ESTE enlace (tarea Celery
    # `verificar_precios_catalogo`). `descuento_pct` se copia del último
    # `HistorialPrecio` con descuento confirmado, para no tener que
    # recorrer el historial entero solo para pintar una etiqueta de
    # "-15%" en la lista.
    precio_verificado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    descuento_pct = db.Column(db.Numeric(5, 2), nullable=True)
    # De DÓNDE sale el descuento. Un "−36%" a secas no le dice nada a
    # nadie: hay que poder decir "de $5,772 a $3,955 en Ferrepat, según la
    # propia tienda, el 25 de agosto". El precio de antes y el método van
    # aquí (la tienda ya es `tienda` y la fecha `precio_verificado_en`)
    # en vez de consultarse en `historial_precio`, que obligaría a un
    # JOIN por fila solo para pintar una etiqueta en la lista.
    #
    # `descuento_metodo`: 'api_ml' (Mercado Libre publica su precio de
    # lista — el más sólido, lo afirma la tienda hoy mismo),
    # 'jsonld'/'meta' (datos estructurados de la tienda, comparados contra
    # la captura anterior).
    descuento_precio_antes_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    descuento_metodo = db.Column(db.String(20), nullable=True)
    # Hasta cuándo vale. Con fecha pasada el descuento deja de contar — ver
    # `descuento_vigente()`. NULL = la tienda no publicó vencimiento, que es
    # lo más común; entonces se apoya en `precio_verificado_en` para decir
    # de cuándo es la lectura.
    descuento_vigente_hasta = db.Column(db.Date, nullable=True)
    # ── Procedencia ──────────────────────────────────────────────────────
    # 'manual' = lo capturó una persona en el panel; 'rutina' = lo encontró
    # la búsqueda automática. Lo que escribe una persona MANDA: la tarea de
    # precios no toca los enlaces manuales (ver `verificar_precios_catalogo`).
    origen = db.Column(db.String(10), nullable=False, default="manual", server_default="manual")
    # Lo que la rutina VIO en un enlace manual pero no aplicó. Permite
    # enseñar "la tienda ahora marca $X" y que alguien decida, en vez de
    # machacar el dato bueno o perder la corrección.
    precio_observado_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    precio_observado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # El enlace "oficial" del producto — el que se muestra primero si
    # ninguno tiene precio con el que ordenar. No implica ser el más
    # barato.
    principal = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    activo = db.Column(db.Boolean, nullable=False, default=True, server_default="true")
    # `activo` y `deleted_at` NO son lo mismo, y confundirlos costaría un
    # dato: `activo=False` es "esta tienda existe pero ahora no la
    # ofrecemos" (sigue contando para el historial y se puede reactivar
    # desde el formulario); `deleted_at` es "se dio de baja", sale de todas
    # las listas y solo aparece en la vista de Eliminados.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)
    # Fecha en que la rutina COMPROBÓ que la tienda ya no publica precio de
    # lista. Distinto de `descuento_vigente_hasta`, que es la fecha que la
    # tienda anuncia por adelantado: una es una promesa, esta es un hecho
    # observado. Se conserva con el porcentaje que tuvo, para que el técnico
    # vea "tuvo 21 % hasta el 3 de septiembre" en vez de un campo vacío.
    descuento_termino_en = db.Column(db.Date(), nullable=True)
    # Contexto libre del enlace. `tienda` nombra UNA tienda —la del `url`—
    # y aquí va lo demás: qué es ese comercio, qué otras tiendas venden lo
    # mismo, cómo se confirmó el precio. Existe porque `tienda` se estaba
    # usando de cajón de sastre y acababa diciendo "Aquatienda.mx /
    # Deriego.com (distribuidores Aqua Pak)" para un solo enlace.
    nota = db.Column(db.String(300), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def descuento_vigente(self) -> bool:
        """¿El descuento sigue valiendo hoy?

        Un descuento con fecha pasada no es un descuento: enseñarlo manda a
        alguien a la tienda esperando un precio que ya no existe. Sin fecha
        se da por vigente — hay tiendas que no publican vencimiento — y es
        `precio_verificado_en` quien dice de cuándo es el dato.
        """
        if self.descuento_pct is None:
            return False
        # Si la rutina ya comprobó que la tienda dejó de publicarlo, se acabó,
        # diga lo que diga la fecha anunciada. Un hecho observado pesa más
        # que una promesa.
        if self.descuento_termino_en is not None:
            return False
        if self.descuento_vigente_hasta is None:
            return True
        return self.descuento_vigente_hasta >= date.today()

    # Una URL no sostiene un precio cuando no lleva al producto: ni el
    # sistema puede verificarlo ahí ni la persona que hace clic puede
    # comprobarlo. Se descarta por lo que la URL ES, no por lo que le
    # falta — buscar marcas de "ficha" daba falsos positivos con tiendas
    # que cuelgan el producto de la raíz, como tmsmx.com, cuya ficha sí
    # trae precio y especificaciones completas.
    # Las marcas viven en `app.scraping.extractor` — de ahí también las lee
    # `puntaje_pagina_producto`, así que hay una sola lista, no dos que se
    # puedan desincronizar.
    _MARCAS_BUSQUEDA = MARCAS_BUSQUEDA
    _MARCAS_LISTADO = MARCAS_LISTADO

    def enlace_es_ficha(self) -> bool:
        """¿La URL lleva al producto, o a una lista donde hay que buscarlo?

        Manda lo DECLARADO. La deducción por URL es el respaldo para los
        enlaces que nadie ha revisado todavía, y sirve para hacer
        inventario — no para decidir si se escribe un precio.
        """
        if self.es_ficha is not None:
            return self.es_ficha
        return url_es_ficha(self.url)

    def calidad_precio(self) -> str:
        """De cuánto se puede fiar uno de este precio.

        Nace de una revisión con las páginas delante: de 32 enlaces, 19 no
        eran fichas de producto, y en dos tiendas comprobadas —Comegasa y
        Novusred— la página enlazada no publica precio ninguno. Aun así el
        selector elige por MÍNIMO precio, así que un número de relleno no
        es solo feo en la propuesta: cambia qué equipo se recomienda.

            verificado   se leyó en su ficha, y consta cuándo
            por_revisar  el enlace es ficha, pero nadie lo ha comprobado
            sin_respaldo el enlace no lleva al producto: no hay dónde mirar
        """
        if self.precio_verificado_en is not None:
            return "verificado"
        return "por_revisar" if self.enlace_es_ficha() else "sin_respaldo"

    def precio_lista(self) -> float | None:
        """Lo que costaría sin la oferta.

        Se prefiere el precio tachado que publica la tienda; si solo hay
        porcentaje (capturado a mano), se despeja: lista = vigente / (1-pct).
        Devuelve None cuando no hay oferta — un producto sin descuento no
        tiene "precio antes", y rellenarlo con el precio normal haría que la
        UI enseñara "de $6,026 a $6,026".
        """
        if self.descuento_precio_antes_mxn is not None:
            return float(self.descuento_precio_antes_mxn)
        if self.descuento_pct is None or self.precio_mxn is None:
            return None
        pct = float(self.descuento_pct)
        if not 0 < pct < 100:
            return None
        return round(float(self.precio_mxn) / (1 - pct / 100.0), 2)

    def to_dict(self) -> dict:
        vigente = self.descuento_vigente()
        return {
            "id": self.id,
            "tipo_producto": self.tipo_producto,
            "producto_id": self.producto_id,
            "tienda": self.tienda,
            "url": self.url,
            "telefono": self.telefono,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn is not None else None,
            "moneda": self.moneda,
            "precio_original": float(self.precio_original) if self.precio_original is not None else None,
            "tipo_cambio": float(self.tipo_cambio) if self.tipo_cambio is not None else None,
            "tipo_cambio_fecha": self.tipo_cambio_fecha.isoformat() if self.tipo_cambio_fecha else None,
            "precio_verificado_en": self.precio_verificado_en.isoformat() if self.precio_verificado_en else None,
            "descuento_pct": float(self.descuento_pct) if self.descuento_pct is not None else None,
            "descuento_precio_antes_mxn": float(self.descuento_precio_antes_mxn) if self.descuento_precio_antes_mxn is not None else None,
            "descuento_metodo": self.descuento_metodo,
            "descuento_vigente_hasta": self.descuento_vigente_hasta.isoformat() if self.descuento_vigente_hasta else None,
            "descuento_termino_en": self.descuento_termino_en.isoformat() if self.descuento_termino_en else None,
            # Precio que se pagaría SIN la oferta. Se deriva cuando la tienda
            # publica el porcentaje pero no el precio tachado, para que la UI
            # siempre pueda enseñar "de X a Y" — que es la forma en que un
            # descuento se lee de un vistazo.
            "precio_lista_mxn": self.precio_lista(),
            "nota": self.nota,
            # Derivados, no guardados: dependen de la URL y de la fecha de
            # hoy, así que guardarlos quedaría obsoleto solo.
            "enlace_es_ficha": self.enlace_es_ficha(),
            "es_ficha_declarado": self.es_ficha,
            "calidad_precio": self.calidad_precio(),
            "tipo_tienda": self.tipo_tienda,
            "plaza": self.plaza,
            "envia_peninsula": self.envia_peninsula,
            "dias_entrega": self.dias_entrega,
            # Calculado, no guardado: depende de la fecha de HOY, así que
            # guardarlo quedaría obsoleto solo.
            "descuento_vigente": vigente,
            "origen": self.origen,
            "precio_observado_mxn": float(self.precio_observado_mxn) if self.precio_observado_mxn is not None else None,
            "precio_observado_en": self.precio_observado_en.isoformat() if self.precio_observado_en else None,
            "principal": self.principal,
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
        }

    def __repr__(self):
        return f"<EnlaceProducto {self.tipo_producto}#{self.producto_id} {self.tienda}>"


# tipo_producto -> clase, para resolver el par polimórfico sin repetir el
# mapeo en cada sitio que lo necesita (rutas, tarea de precios, seed).
TIPOS_PRODUCTO = {
    "bomba": "Bomba",
    "panel_solar": "PanelSolar",
    "controlador": "Controlador",
}


def _ordenar_enlaces(enlaces: list["EnlaceProducto"]) -> list["EnlaceProducto"]:
    """Del más barato al más caro; los que no tienen precio van al final (no
    se pueden comparar, pero siguen siendo un lugar donde conseguirlo)."""
    return sorted(
        enlaces,
        key=lambda e: (e.precio_mxn is None, e.precio_mxn or 0, not e.principal),
    )


def enlace_en_pesos(enlace) -> bool:
    """¿El precio de este enlace se puede sumar a un presupuesto en pesos?

    `precio_mxn` se llama así porque debería traer el equivalente en pesos,
    con `precio_original` y `tipo_cambio` guardando de dónde salió. Hay
    filas donde no se convirtió nada: el riel Aluminex NXT-RX-4200 tiene
    `moneda='USD'`, `precio_mxn=36.00` y `tipo_cambio` vacío. Son 36
    DÓLARES metidos en la columna de pesos, y un riel de aluminio de 4.20 m
    a 36 pesos es imposible.

    Vive aquí, suelta y pública, porque son TRES los sitios que suman esa
    columna y solo uno miraba la moneda. Los otros dos —el `precio_mxn` del
    producto, que es el mínimo de sus enlaces, en catalogo/routes.py y en
    tasks.py— dejaban ganar al enlace en dólares por ser el "más barato", y
    el catálogo acababa publicando 36 pesos como precio del riel. De ahí
    pasaba al presupuesto: la estructura de montaje salía por $36 en vez de
    $1,497, y el documento y la pantalla discrepaban según cuál de los dos
    hubiera leído la columna antes de que la rutina la pisara.

    Un precio que no consta en pesos no es un precio barato: es un precio
    que no se puede usar. Se descarta, y quien lo pinte dirá "sin precio en
    pesos" en vez de un número falso. Convertirlo con el tipo de cambio de
    hoy sería inventar un dato que nadie fijó y que cambiaría cada día sin
    que el catálogo se hubiera tocado.
    """
    if enlace.precio_mxn is None:
        return False
    return (enlace.moneda or "MXN") == "MXN" or enlace.tipo_cambio is not None


# Un precio por debajo de esta fracción de la mediana de las demás tiendas
# del MISMO producto no es una ganga: es una lectura equivocada. Pasó con la
# bomba ALTAMIRA KOR2: el JSON-LD de una tienda decía 182 (de un accesorio o
# un anticipo) contra 4,194 y 24,050 de las otras, y ese 182 se volvió el
# precio del producto, el estimado de las bombas y el orden de la lista.
FRACCION_PRECIO_ATIPICO = 0.25


def precios_confiables(enlaces) -> list[float]:
    """Los precios de un producto con los que se puede fijar su referencia.

    · Solo en pesos (`enlace_en_pesos`).
    · Solo de FICHAS del producto si hay alguna: una página de colección
      publica el precio del modelo más barato de la serie, no el de éste.
    · Sin atípicos por debajo: menos de `FRACCION_PRECIO_ATIPICO` de la
      mediana del resto se descarta. Por arriba no se recorta: un precio
      alto de más no esconde la opción barata, uno bajo de más sí la
      inventa.
    """
    en_pesos = [e for e in enlaces if enlace_en_pesos(e)]
    fichas = [e for e in en_pesos if e.enlace_es_ficha()]
    precios = sorted(float(e.precio_mxn) for e in (fichas or en_pesos))
    if len(precios) < 2:
        return precios
    mitad = len(precios) // 2
    mediana = (precios[mitad] if len(precios) % 2
               else (precios[mitad - 1] + precios[mitad]) / 2)
    return [p for p in precios if p >= mediana * FRACCION_PRECIO_ATIPICO] or precios


def enlaces_de(tipo_producto: str, producto_id: int) -> list["EnlaceProducto"]:
    """Enlaces activos de UN producto. Para listas usa `enlaces_por_producto`
    — este hace una consulta por producto (N+1)."""
    return _ordenar_enlaces(
        EnlaceProducto.query.filter_by(
            tipo_producto=tipo_producto, producto_id=producto_id, activo=True
        # Un enlace dado de baja no vuelve a aparecer en el catálogo ni en
        # el resumen de precios del producto. Está en la base para poder
        # restaurarlo y para no perder su historial, no para seguir
        # mandando a nadie a esa tienda.
        ).filter(EnlaceProducto.deleted_at.is_(None)).all()
    )


def enlaces_por_producto(tipo_producto: str, producto_ids: list[int]) -> dict[int, list["EnlaceProducto"]]:
    """Enlaces activos de VARIOS productos en UNA sola consulta, agrupados
    por `producto_id` — para listar el catálogo sin un SELECT por fila."""
    if not producto_ids:
        return {}
    filas = EnlaceProducto.query.filter(
        EnlaceProducto.tipo_producto == tipo_producto,
        EnlaceProducto.producto_id.in_(producto_ids),
        EnlaceProducto.activo.is_(True),
        EnlaceProducto.deleted_at.is_(None),
    ).all()
    agrupado: dict[int, list[EnlaceProducto]] = {}
    for enlace in filas:
        agrupado.setdefault(enlace.producto_id, []).append(enlace)
    return {pid: _ordenar_enlaces(lista) for pid, lista in agrupado.items()}


def candidatos_pendientes_por_producto(tipo_producto: str, producto_ids: list[int]) -> dict[int, int]:
    """Cuántos `ProductoCandidato` pendientes apuntan a cada producto de la
    lista, en UNA sola consulta agrupada — mismo criterio que
    `enlaces_por_producto`, para no disparar un SELECT por fila al listar
    el catálogo."""
    if not producto_ids:
        return {}
    filas = (
        db.session.query(ProductoCandidato.producto_relacionado_id, db.func.count())
        .filter(
            ProductoCandidato.tipo_producto == tipo_producto,
            ProductoCandidato.producto_relacionado_id.in_(producto_ids),
            ProductoCandidato.estado == "pendiente",
        )
        .group_by(ProductoCandidato.producto_relacionado_id)
        .all()
    )
    return {pid: n for pid, n in filas}


def resumen_enlaces(tipo_producto: str, producto_id: int, precio_propio, enlaces=None,
                     candidatos_pendientes: int = 0) -> dict:
    """Fragmento de `to_dict()` común a Bomba/PanelSolar/Controlador: los
    enlaces de compra y lo que se deriva de ellos para poder COMPARAR
    precios (que es lo que el catálogo no mostraba).

    `precio_referencia` es el más barato de los enlaces con precio; si
    ninguno tiene, cae al `precio_mxn` capturado a mano en el producto —
    así el catálogo sigue funcionando igual para un producto al que
    todavía no se le han puesto enlaces.

    `enlaces` se puede pasar ya cargado (ver `enlaces_por_producto`) para
    no disparar una consulta por producto al listar.

    `candidatos_pendientes`: cuántos `ProductoCandidato` en estado
    'pendiente' apuntan a ESTE producto (`producto_relacionado_id`) — lo
    que "Buscar más tiendas" encontró y todavía nadie revisó. Es un
    número DISTINTO de `len(enlaces)`: un enlace es una tienda ya
    aprobada; un candidato pendiente es una tienda encontrada que
    todavía no se decidió. Confundir los dos fue justo lo reportado:
    "sucbaron resultados no se actualizó el número de tienda" — el
    número de tiendas (aprobadas) no tenía por qué moverse solo porque
    la búsqueda encontró algo; lo que faltaba era ESTE otro número,
    aparte. Ver `candidatos_pendientes_por_producto`, más abajo.
    """
    if enlaces is None:
        enlaces = enlaces_de(tipo_producto, producto_id)

    # ── Sólo lo que de verdad está en pesos ─────────────────────────────
    #
    # `precio_mxn` se llama así porque debería traer el equivalente en
    # pesos, con `precio_original` y `tipo_cambio` guardando de dónde salió.
    # Pero hay filas donde no se convirtió nada: el riel Aluminex NXT-RX-4200
    # tiene `moneda='USD'`, `precio_mxn=36.00` y `tipo_cambio` vacío. Son 36
    # DÓLARES metidos en la columna de pesos.
    #
    # Un riel de aluminio de 4.20 m a 36 pesos es imposible, y sumado a un
    # presupuesto lo abarata en unos setecientos. Se colaba en silencio
    # porque nadie mira el campo `moneda` al sumar.
    #
    # Un precio que no consta en pesos no es un precio barato: es un precio
    # que no se puede usar. Se descarta, y quien lo pinte dirá "sin precio en
    # pesos" en vez de un número falso. Convertirlo aquí con un tipo de
    # cambio de hoy sería inventar un dato que nadie fijó y que además
    # cambiaría cada día sin que el catálogo se hubiera tocado.
    def _mediana_precios(valores, propio):
        """La mediana de los precios de tienda, o el propio si no hay.

        Mismo respaldo que `precio_referencia_mxn`: un producto que solo
        tiene precio de catálogo (sin tienda enlazada) sigue valiendo lo que
        dice el catálogo, no `None`.
        """
        xs = sorted(float(v) for v in valores if v is not None)
        if not xs:
            return float(propio) if propio is not None else None
        mitad = len(xs) // 2
        if len(xs) % 2:
            return float(xs[mitad])
        return float((xs[mitad - 1] + xs[mitad]) / 2)

    enlaces_en_pesos = [e for e in enlaces if enlace_en_pesos(e)]
    precios = [e.precio_mxn for e in enlaces_en_pesos]
    # El de REFERENCIA y el típico salen solo de precios confiables: sin
    # páginas de colección si hay fichas, y sin lecturas atípicas por
    # debajo (la KOR2 a $182). Ver `precios_confiables`.
    confiables = precios_confiables(enlaces)
    # Solo descuentos VIGENTES: uno vencido no debe inflar el resumen
    # del producto ni pintarse como oferta en la lista del catálogo.
    con_descuento = [e for e in enlaces if e.descuento_vigente()]
    descuentos = [e.descuento_pct for e in con_descuento]
    # De QUÉ tienda es el mejor descuento. Sin esto la lista enseñaba un
    # "−31.5%" colgado del producto, como si el producto entero estuviera
    # rebajado — y una oferta siempre es de UNA tienda concreta.
    mejor = max(con_descuento, key=lambda e: e.descuento_pct, default=None)
    barato = min(confiables) if confiables else None
    # Lo que costaría el más barato SIN su oferta. Sin esto, el catálogo
    # enseñaba $6,026 a secas cuando ese número era el precio REBAJADO de
    # una promoción — se leía como el precio normal del producto, y al
    # terminar la oferta el catálogo quedaba anunciando un precio que ya
    # nadie cobra. Con los dos números la lista puede decir "oferta: de
    # $7,653 a $6,026", que es la verdad completa.
    enlace_barato = next((e for e in enlaces_en_pesos
                          if barato is not None and float(e.precio_mxn) == barato), None)
    lista_del_barato = (
        enlace_barato.precio_lista()
        if enlace_barato is not None and enlace_barato.descuento_vigente()
        else None
    )
    caro = float(max(precios)) if precios else None
    return {
        "enlaces": [e.to_dict() for e in enlaces],
        # El más barato encontrado, y de qué tienda — es el par que hace
        # falta para pintar "desde $X en Amazon" sin recorrer la lista.
        "precio_referencia_mxn": float(barato) if barato is not None else (
            float(precio_propio) if precio_propio is not None else None
        ),
        "precio_max_mxn": float(caro) if caro is not None else None,
        # El precio TÍPICO de este producto: la mediana de sus tiendas.
        #
        # Existe junto al de referencia (el más barato) porque son dos
        # preguntas distintas y las dos son legítimas: "¿cuánto me costaría
        # buscando bien?" y "¿cuánto cuesta esto normalmente?". El estimado
        # del sistema se calcula con las DOS y las enseña lado a lado, en
        # pantalla y en el documento.
        #
        # Sin esta, todo el costo salía del mínimo de cada producto y luego
        # se hacía la mediana entre productos. Mezclar un mínimo abajo con
        # una mediana arriba sesga el total hacia abajo de forma
        # sistemática, y encima lo hace en un número que se presenta con
        # mediana, MAD y detección de atípicos: parece robusto y arranca de
        # un dato que no lo es.
        "precio_tipico_mxn": _mediana_precios(confiables, precio_propio),
        # Cuánto se ahorra eligiendo el más barato en vez del más caro —
        # 0 (o None) si solo hay una tienda con precio, que es cuando no
        # hay nada que comparar.
        "ahorro_mxn": float(caro - barato) if barato is not None and caro is not None and caro > barato else None,
        "tiendas_con_precio": len(precios),
        "mejor_descuento_pct": float(max(descuentos)) if descuentos else None,
        "mejor_descuento_tienda": mejor.tienda if mejor else None,
        "mejor_descuento_vence": (
            mejor.descuento_vigente_hasta.isoformat()
            if mejor is not None and mejor.descuento_vigente_hasta else None
        ),
        # Lo que costaría el más barato sin su oferta. None cuando ese
        # enlace no está de oferta, que es como la UI sabe si debe enseñar
        # "de X a Y" o un precio a secas.
        "precio_lista_mxn": lista_del_barato,
        "candidatos_pendientes": candidatos_pendientes,
    }





# ─────────────────────────────────────────────────────────────
# catalogo.version_producto
# ─────────────────────────────────────────────────────────────
#
# Respaldo de cada producto ANTES de cada cambio, para poder volver atrás.
#
# La rutina de investigación (scripts/catalogo_investigacion.py) ACTUALIZA
# productos que ya existen. Sin esto, una corrida con un dato mal leído de
# una ficha pisaba el valor bueno sin dejar rastro ni forma de recuperarlo.
#
# Se guarda la FOTO COMPLETA (`to_dict()` en JSONB) y no un diff: restaurar
# es entonces "escribe esto tal cual" en vez de deshacer cambios en orden
# inverso, y una foto vieja se sigue entendiendo aunque el modelo haya
# ganado columnas después.
#
# Distinto de `common.auditoria` (quién hizo qué en el sistema) y de
# `historial_precio` (cómo varió un precio): esto es "cómo era este
# producto el martes, y devuélvemelo así".
class VersionProducto(db.Model):
    __tablename__ = "version_producto"
    __table_args__ = (
        db.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name="ck_version_producto_tipo_producto",
        ),
        db.UniqueConstraint(
            "tipo_producto", "producto_id", "version",
            name="uq_version_producto_consecutivo",
        ),
        db.Index("ix_version_producto_producto", "tipo_producto", "producto_id"),
        db.Index("ix_version_producto_creado_en", "creado_en"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tipo_producto = db.Column(db.String(20), nullable=False)
    producto_id = db.Column(db.Integer, nullable=False)
    version = db.Column(db.Integer, nullable=False)
    datos = db.Column(JSONB, nullable=False)
    motivo = db.Column(db.String(40), nullable=False)
    detalle = db.Column(db.Text, nullable=True)
    usuario_id = db.Column(db.Integer, nullable=True)
    creado_en = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "tipo_producto": self.tipo_producto,
            "producto_id": self.producto_id,
            "version": self.version,
            "motivo": self.motivo,
            "detalle": self.detalle,
            "usuario_id": self.usuario_id,
            "creado_en": self.creado_en.isoformat() if self.creado_en else None,
            "datos": self.datos,
        }

    def __repr__(self):
        return f"<VersionProducto {self.tipo_producto}#{self.producto_id} v{self.version}>"


# Campos que NUNCA se restauran: identidad y rastro de la propia fila.
# Sobrescribir `id` rompería la PK; `created_at` es cuándo nació el
# producto, no cuándo se guardó la foto.
# Se listan TODOS los derivados de `resumen_enlaces`, no solo algunos: lo
# que falte aquí se intentaría escribir como si fuera una columna del
# producto al restaurar una versión. Faltaban tres.
_NO_RESTAURABLES = {
    "id", "created_at", "enlaces", "precio_referencia_mxn", "precio_max_mxn",
    "ahorro_mxn", "tiendas_con_precio", "mejor_descuento_pct",
    "mejor_descuento_tienda", "mejor_descuento_vence", "precio_lista_mxn",
}


def guardar_version(tipo_producto: str, producto, motivo: str,
                    detalle: str | None = None, usuario_id: int | None = None) -> "VersionProducto":
    """Guarda una foto del producto TAL COMO ESTÁ AHORA, antes de cambiarlo.

    Se llama ANTES de tocar el objeto: lo que queda archivado es el estado
    al que se podría volver. El consecutivo se calcula por producto para
    que "restaurar la versión 3" no dependa de ids globales.
    """
    ultima = db.session.query(db.func.max(VersionProducto.version)).filter(
        VersionProducto.tipo_producto == tipo_producto,
        VersionProducto.producto_id == producto.id,
    ).scalar() or 0
    version = VersionProducto(
        tipo_producto=tipo_producto,
        producto_id=producto.id,
        version=ultima + 1,
        # `enlaces=[]` para no arrastrar las tiendas dentro de la foto del
        # producto: los enlaces tienen su propio ciclo de vida y
        # restaurarlos junto con las specs borraría tiendas agregadas
        # después de esa versión.
        datos=producto.to_dict(enlaces=[]),
        motivo=motivo,
        detalle=detalle,
        usuario_id=usuario_id,
    )
    db.session.add(version)
    return version


def restaurar_version(tipo_producto: str, producto, version: "VersionProducto",
                      usuario_id: int | None = None) -> None:
    """Devuelve el producto al estado de `version`.

    Antes de escribir, archiva el estado ACTUAL (motivo 'restauracion') —
    así una restauración equivocada también se puede deshacer, en vez de
    ser el único cambio sin vuelta atrás.
    """
    guardar_version(
        tipo_producto, producto, motivo="restauracion",
        detalle=f"estado previo a restaurar la versión {version.version}",
        usuario_id=usuario_id,
    )
    for campo, valor in version.datos.items():
        if campo in _NO_RESTAURABLES or not hasattr(producto, campo):
            continue
        # Las fechas viajan como texto en JSON; se dejan como están si el
        # modelo espera datetime — restaurar un ISO string en una columna
        # DateTime reventaría al hacer commit.
        if campo.endswith("_at") or campo.endswith("_en"):
            continue
        setattr(producto, campo, valor)


# ─────────────────────────────────────────────────────────────
# catalogo.producto_candidato
# ─────────────────────────────────────────────────────────────
#
# Lo que `descubrir_productos_candidatos` (app/tasks.py) encuentra buscando
# en la web abierta (ddgs) por especificación — NO es lo mismo que
# `EnlaceProducto`, que es una tienda MÁS para un producto que YA está en
# el catálogo. Un candidato puede no corresponder a ningún producto
# existente: puede ser un modelo nuevo que nadie había registrado.
#
# Se queda en 'pendiente' hasta que alguien lo revise — nunca se promueve
# solo a Bomba/PanelSolar/Controlador. Los datos de este catálogo alimentan
# el motor de dimensionamiento (app/calculos), que le dice a una persona
# real cuánta bomba y cuántos paneles necesita para su parcela: una
# especificación mal leída de una página ahí no es un dato de catálogo
# equivocado, es un sistema mal dimensionado en tierra. Lo que raspa un bot
# necesita ojos humanos antes de contar como catálogo de verdad.
class ProductoCandidato(db.Model):
    __tablename__ = "producto_candidato"
    __table_args__ = (
        db.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador','tuberia')",
            name="ck_producto_candidato_tipo_producto",
        ),
        db.CheckConstraint(
            "estado IN ('pendiente','aprobado','descartado')",
            name="ck_producto_candidato_estado",
        ),
        # La misma URL para el mismo tipo de producto no se vuelve a
        # insertar en cada corrida — se actualiza (ver upsert en
        # descubrir_productos_candidatos). Sin esto cada corrida mensual
        # duplicaría todo lo que ya se había encontrado y no se había
        # revisado todavía.
        db.UniqueConstraint("tipo_producto", "url", name="uq_producto_candidato_url"),
        db.Index("ix_producto_candidato_estado", "estado"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Datos que el asistente estimo (no vienen de ficha): {campo: {valor, metodo, n, por, en}}.
    estimados = db.Column(JSONB, nullable=False, default=dict, server_default="{}")
    tipo_producto = db.Column(db.String(20), nullable=False)
    # Texto tal cual salió de la búsqueda/página — no se fuerza a los
    # campos exactos de Bomba/PanelSolar/Controlador porque en este punto
    # todavía no se sabe si es un modelo real ni si sus specs son
    # correctas; eso lo decide quien revisa.
    marca = db.Column(db.String(120), nullable=True)
    modelo = db.Column(db.String(200), nullable=True)
    titulo_pagina = db.Column(db.String(300), nullable=True)
    # Specs sueltas que sí se pudieron leer del título/cuerpo de la
    # búsqueda (potencia, voltaje...) — libres a propósito, JSONB y no
    # columnas: varían por tipo_producto y no hay forma fiable de
    # parsearlas todas desde una página ajena.
    specs_detectadas = db.Column(JSONB, nullable=True)
    tienda = db.Column(db.String(200), nullable=True)
    url = db.Column(db.String(500), nullable=False)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    # Si `descubrir_productos_candidatos` reconoció marca+modelo contra un
    # producto YA existente del mismo tipo, va aquí — no hay FK real
    # (mismo motivo que tipo_producto/producto_id en EnlaceProducto: la
    # tabla destino cambia según `tipo_producto`, y una sola columna no
    # puede apuntar a tres tablas distintas). NULL = de verdad parece un
    # producto nuevo, no visto antes.
    #
    # Es la diferencia entre lo que el técnico ve como "esto ACTUALIZA la
    # ficha de la Bomba #12" (con lo que cambiaría, para comparar antes de
    # aprobar) contra "esto sería un producto NUEVO en el catálogo" — dos
    # decisiones distintas que no deberían verse igual en la revisión.
    producto_relacionado_id = db.Column(db.Integer, nullable=True)
    # Otras tiendas donde se encontró EL MISMO producto (marca+modelo
    # coinciden, distinta URL) — lista de {url, tienda, precio_mxn,
    # encontrado_en}. La fila principal (marca/modelo/tienda/url/
    # precio_mxn de arriba) es la de MEJOR precio conocido hasta ahora;
    # las demás quedan aquí para que el técnico compare sin que cada
    # tienda nueva del mismo producto abra un candidato aparte. Ver el
    # upsert por marca+modelo en app/tasks.py::descubrir_productos_candidatos.
    fuentes_adicionales = db.Column(JSONB, nullable=False, default=list, server_default="[]")
    # Lo que se pudo inferir de dónde despacha esta tienda — ver
    # `app/scraping/busqueda_abierta.py::clasificar_ubicacion`. Ninguno de
    # los dos es un hecho comprobado, es lo que el texto de la página deja
    # entender; por eso el candidato de todas formas espera revisión.
    en_peninsula = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    envia_zona_rural = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    señas_ubicacion = db.Column(db.String(300), nullable=True)
    consulta_busqueda = db.Column(db.String(200), nullable=True)
    # Qué es la página de donde salió: 'tienda' (se puede comprar ahí), 'fabricante'
    # (ficha sin precio ni botón de compra: se cotiza), 'articulo' (blog o guía),
    # 'ficha_pdf' (hoja técnica) o 'listado' (categoría). Pedido: no descartarlos,
    # pero que se vea si es tienda o no. NULL = sin clasificar todavía; la
    # verificación semanal lo llena. Ver `extractor.clasificar_fuente`.
    tipo_fuente = db.Column(db.String(12), nullable=True)
    estado = db.Column(db.String(20), nullable=False, default="pendiente", server_default="pendiente")
    revisado_por = db.Column(db.Integer, nullable=True)
    revisado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    nota_revision = db.Column(db.String(300), nullable=True)
    # Se descartó antes y una corrida POSTERIOR de
    # `descubrir_productos_candidatos` lo volvió a encontrar con más datos
    # (más campos capturados que cuando se descartó) — vuelve a 'pendiente'
    # con esto en `true`, y `nota_revision` conserva el motivo del descarte
    # original para que quien revise vea las dos cosas. Ver el upsert en
    # app/tasks.py.
    reingresado = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    encontrado_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    actualizado_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    # ── Verificación periódica (tarea `verificar_candidatos_pendientes`) ──
    #
    # A diferencia de `EnlaceProducto`, un candidato solo se comprobaba UNA
    # vez, al momento de encontrarlo — nunca después. Reportado tal cual:
    # "veo muchos que tienen el link, pero está muerto, de dónde sacaste la
    # info si el link está caído". La tienda pudo cerrar meses después de
    # que el bot la encontró; sin re-chequeo, nadie se entera.
    #
    # `enlace_activo` distingue tres estados, no dos: `None` = nunca se
    # volvió a comprobar desde que se creó (la mayoría de candidatos viejos,
    # hasta que la tarea semanal los alcance); `True`/`False` = resultado
    # del último chequeo. NO se usa para auto-descartar: un humano ya tiene
    # este candidato en su cola de revisión, y descartarlo por su cuenta
    # sería sorprenderlo con una decisión que no tomó.
    enlace_verificado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    enlace_activo = db.Column(db.Boolean, nullable=True)
    # Mismos campos y mismo criterio que `EnlaceProducto.descuento_*` (ver
    # ahí el porqué: solo datos ESTRUCTURADOS publicados por la tienda,
    # nunca comparar contra lo que nosotros teníamos guardado antes).
    descuento_pct = db.Column(db.Numeric(5, 2), nullable=True)
    descuento_precio_antes_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    descuento_metodo = db.Column(db.String(20), nullable=True)
    descuento_vigente_hasta = db.Column(db.Date, nullable=True)
    # Última vez que un humano pidió "buscar más tiendas" a demanda para
    # ESTE candidato (ver `POST /candidatos/<id>/buscar-mas-tiendas`,
    # catalogo/routes.py) — el freno contra mashear el botón: cada click
    # es una búsqueda real contra los motores de `scraping/motores.py`, no
    # instantánea.
    ultima_busqueda_manual_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # El precio TAL COMO lo publica la tienda (`precio_mxn` ya viene en
    # pesos), con su moneda ISO 4217 y el tipo de cambio con el que se
    # convirtió: así quien revisa ve «USD 120, a 17.20» y no solo un total
    # en pesos que no puede comprobar. `pais_origen` es el país de la tienda
    # (ISO alfa-2). Todos opcionales: una tienda en pesos no trae nada de esto.
    precio_original = db.Column(db.Numeric(12, 2), nullable=True)
    moneda = db.Column(db.String(3), nullable=True)
    tipo_cambio = db.Column(db.Numeric(12, 6), nullable=True)
    pais_origen = db.Column(db.String(2), nullable=True)
    # La ficha técnica en PDF: dónde está en la tienda y, cuando la tarea
    # `guardar_ficha_candidato` ya la bajó y la comprimió, dónde quedó en el
    # disco del servidor (relativa a FICHAS_DIR; no se enseña, se sirve por
    # `GET /candidatos/<id>/ficha`).
    ficha_pdf_url = db.Column(db.String(500), nullable=True)
    ficha_pdf_ruta = db.Column(db.String(300), nullable=True)
    # TODOS los documentos de la tienda (ficha, manual, curva...). Las dos
    # columnas de arriba se conservan por compatibilidad: son la primera ficha.
    # `selectin`: un listado de candidatos no hace una consulta por fila.
    documentos = db.relationship(
        "CandidatoDocumento", order_by="CandidatoDocumento.id", lazy="selectin",
        cascade="all, delete-orphan", passive_deletes=True,
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "estimados": self.estimados or {},
            "tipo_producto": self.tipo_producto,
            "marca": self.marca,
            "modelo": self.modelo,
            "titulo_pagina": self.titulo_pagina,
            "specs_detectadas": self.specs_detectadas,
            "tienda": self.tienda,
            "url": self.url,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn is not None else None,
            "producto_relacionado_id": self.producto_relacionado_id,
            "fuentes_adicionales": self.fuentes_adicionales or [],
            "en_peninsula": self.en_peninsula,
            "envia_zona_rural": self.envia_zona_rural,
            "señas_ubicacion": self.señas_ubicacion,
            "consulta_busqueda": self.consulta_busqueda,
            "tipo_fuente": self.tipo_fuente,
            "estado": self.estado,
            "reingresado": self.reingresado,
            "nota_revision": self.nota_revision,
            "encontrado_en": self.encontrado_en.isoformat() if self.encontrado_en else None,
            "actualizado_en": self.actualizado_en.isoformat() if self.actualizado_en else None,
            "enlace_verificado_en": self.enlace_verificado_en.isoformat() if self.enlace_verificado_en else None,
            "enlace_activo": self.enlace_activo,
            "descuento_pct": float(self.descuento_pct) if self.descuento_pct is not None else None,
            "descuento_precio_antes_mxn": (
                float(self.descuento_precio_antes_mxn)
                if self.descuento_precio_antes_mxn is not None else None
            ),
            "descuento_metodo": self.descuento_metodo,
            "descuento_vigente_hasta": (
                self.descuento_vigente_hasta.isoformat() if self.descuento_vigente_hasta else None
            ),
            "ultima_busqueda_manual_en": (
                self.ultima_busqueda_manual_en.isoformat() if self.ultima_busqueda_manual_en else None
            ),
            "precio_original": float(self.precio_original) if self.precio_original is not None else None,
            "moneda": self.moneda,
            "tipo_cambio": float(self.tipo_cambio) if self.tipo_cambio is not None else None,
            "pais_origen": self.pais_origen,
            "ficha_pdf_url": self.ficha_pdf_url,
            "ficha_pdf_guardada": bool(self.ficha_pdf_ruta),
            "documentos": [d.to_dict() for d in self.documentos],
        }

    def __repr__(self):
        return f"<ProductoCandidato {self.tipo_producto} '{self.modelo}' ({self.estado})>"


TIPOS_DE_DOCUMENTO = ("ficha", "manual", "curva", "certificado", "catalogo", "otro")


class CandidatoDocumento(db.Model):
    """Un documento (ficha técnica, manual, curva...) que la tienda de un
    candidato publica. `ruta` es el archivo ya guardado y comprimido, relativo
    a FICHAS_DIR (ver `catalogo/fichas.py`); vacía mientras no se baja.

    `producto_tipo`/`producto_id` se llenan al APROBAR el candidato: el
    documento queda ligado al producto del catálogo con la misma pareja
    (tipo, id) que usa `EnlaceProducto`, sin FK real por el mismo motivo.
    Con `candidato_id` NULL el documento se anexó directo al producto
    (`fichas.anexar_documento_a_producto`) y no depende de ningún candidato.
    """
    __tablename__ = "candidato_documento"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('ficha','manual','curva','certificado','catalogo','otro')",
            name="ck_candidato_documento_tipo",
        ),
        db.UniqueConstraint("candidato_id", "url", name="uq_candidato_documento_url"),
        db.Index("ix_candidato_documento_candidato_id", "candidato_id"),
        db.Index("uq_candidato_documento_producto_sha", "producto_tipo", "producto_id", "sha256", unique=True,
                 postgresql_where=db.text("candidato_id IS NULL")),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    candidato_id = db.Column(
        db.Integer, db.ForeignKey("catalogo.producto_candidato.id", ondelete="CASCADE"),
        nullable=True,  # NULL = anexado directo a un producto (`anexar_documento_a_producto`)
    )
    url = db.Column(db.String(500), nullable=False)
    tipo = db.Column(db.String(20), nullable=False, default="otro", server_default="otro")
    titulo = db.Column(db.String(300), nullable=True)
    ruta = db.Column(db.String(300), nullable=True)
    bytes = db.Column(db.BigInteger, nullable=True)
    sha256 = db.Column(db.String(64), nullable=True)
    producto_tipo = db.Column(db.String(20), nullable=True)
    producto_id = db.Column(db.Integer, nullable=True)
    creado_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        # Sin `ruta`: es un detalle del disco del servidor; se baja por la ruta
        # GET /candidatos/<id>/documentos/<doc_id>.
        return {
            "id": self.id, "tipo": self.tipo, "titulo": self.titulo,
            "guardado": bool(self.ruta), "url_origen": self.url,
        }


class FormaAprendida(db.Model):
    """Una forma de escribir un dato (una etiqueta, una unidad) que el bot
    aprendió cuando una persona corrigió un candidato. Entra al diccionario
    del extractor mientras no esté 'rechazada'; una persona puede aprobarla o
    rechazarla a mano. Única por (tipo_producto, campo, clase, forma): si se
    vuelve a aprender, `veces` sube."""
    __tablename__ = "forma_aprendida"
    __table_args__ = (
        db.CheckConstraint("clase IN ('etiqueta','unidad')", name="ck_forma_aprendida_clase"),
        db.CheckConstraint("estado IN ('aprendida','aprobada','rechazada')",
                           name="ck_forma_aprendida_estado"),
        db.UniqueConstraint("tipo_producto", "campo", "clase", "forma",
                            name="uq_forma_aprendida_forma"),
        db.Index("ix_forma_aprendida_tipo_estado", "tipo_producto", "estado"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    tipo_producto = db.Column(db.String(20), nullable=False)
    campo = db.Column(db.String(60), nullable=False)
    clase = db.Column(db.String(10), nullable=False)
    forma = db.Column(db.String(200), nullable=False)
    factor = db.Column(db.Float, nullable=True)
    ejemplo = db.Column(db.String(300), nullable=True)
    estado = db.Column(db.String(10), nullable=False, default="aprendida", server_default="aprendida")
    candidato_id = db.Column(db.Integer, nullable=True)
    usuario_id = db.Column(db.Integer, nullable=True)
    dominio = db.Column(db.String(120), nullable=True)
    veces = db.Column(db.Integer, nullable=False, default=1, server_default="1")
    creada_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    revisada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    revisada_por = db.Column(db.Integer, nullable=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id, "tipo_producto": self.tipo_producto, "campo": self.campo,
            "clase": self.clase, "forma": self.forma, "factor": self.factor,
            "ejemplo": self.ejemplo, "estado": self.estado, "veces": self.veces,
            "dominio": self.dominio, "candidato_id": self.candidato_id,
            "creada_en": self.creada_en.isoformat() if self.creada_en else None,
            "revisada_en": self.revisada_en.isoformat() if self.revisada_en else None,
        }


class MotorBusquedaEstado(db.Model):
    """Cuánto se le puede pedir HOY a cada motor de búsqueda del bot de
    candidatos (`app/scraping/motores.py`), sin adivinar un número fijo.

    Antes de esto, subir `LIMITE_POR_TIPO`/`max_resultados` era elegir un
    número a mano y no volver a tocarlo — arriesgando bloqueo por exceso de
    consultas si se pone alto, o dejando candidatos sin encontrar si se
    pone bajo por seguridad. Ahora cada motor EMPIEZA en un límite base y
    se ajusta solo: un fallo de tipo rate-limit lo reduce a la mitad para
    lo que quede de esa corrida (y lo deja guardado para la siguiente);
    una corrida sin fallos lo sube de a poco, hasta el techo configurado
    en `motores.py`. El balance real lo encuentra el uso, no una
    suposición de antemano.
    """
    __tablename__ = "motor_busqueda_estado"
    __table_args__ = {"schema": "catalogo"}

    motor = db.Column(db.String(30), primary_key=True)
    limite_actual = db.Column(db.SmallInteger, nullable=False)
    actualizado_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self):
        return f"<MotorBusquedaEstado {self.motor}={self.limite_actual}>"


class CandidatoEvento(db.Model):
    """Historial de eventos de UN candidato — cuándo el bot (o una
    persona) cambió algo que vale la pena poder ver después.

    Reportado tal cual: "no veo ninguna actualización o una entiqueta que
    diga producto actualizado con fecha en caso de que se buscó más
    información de uno ya existente [...] estaría cool tenerlos y
    organizarlo, nuevamente paginado de 10 en 10 para estas
    actualizaciones con fecha". `ProductoCandidato.actualizado_en` ya
    decía CUÁNDO cambió algo, pero no QUÉ cambió ni había forma de ver
    una lista de esos cambios — esta tabla es esa lista.

    Tabla real y no otra lista JSONB (a diferencia de `fuentes_adicionales`):
    aquí sí hace falta paginar/ordenar por fecha con eficiencia, y el
    volumen crece indefinidamente mientras el candidato siga pendiente.
    """
    __tablename__ = "candidato_evento"
    __table_args__ = (
        db.Index("ix_candidato_evento_candidato_id", "candidato_id"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # Sin FK real declarada a propósito, mismo criterio que
    # `fuentes_adicionales`/`producto_relacionado_id`: si el candidato se
    # aprueba o se borra, el evento queda como registro histórico de lo
    # que pasó, no depende de que la fila siga existiendo.
    candidato_id = db.Column(db.Integer, nullable=False)
    # 'precio_actualizado' | 'fuente_agregada' | 'enlace_muerto' |
    # 'enlace_recuperado' | 'descuento_detectado' | 'specs_actualizadas' |
    # 'reingresado'
    tipo = db.Column(db.String(30), nullable=False)
    detalle = db.Column(db.String(300), nullable=True)
    creado_en = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "tipo": self.tipo,
            "detalle": self.detalle,
            "creado_en": self.creado_en.isoformat() if self.creado_en else None,
        }

    def __repr__(self):
        return f"<CandidatoEvento {self.candidato_id} {self.tipo}>"


def registrar_evento_candidato(candidato_id: int, tipo: str, detalle: str | None = None) -> None:
    """Un evento más en el historial de este candidato. No hace `commit`
    — se agrega a la sesión igual que el resto del cambio que lo motivó,
    para que las dos cosas queden en la misma transacción."""
    db.session.add(CandidatoEvento(candidato_id=candidato_id, tipo=tipo, detalle=(detalle or "")[:300] or None))


class BusquedaTiendas(db.Model):
    """Cada búsqueda del bot de tiendas, de principio a fin: su estado real
    (incluida la PAUSA), lo que encontró y si quien la lanzó ya vio el aviso.

    Existe por dos reportes: los avisos de "el asistente terminó" se perdían
    (vivían en el navegador y la búsqueda siguiente de la misma categoría
    pisaba a la anterior), y la pausa tenía que ser real y a prueba de
    reinicios: el estado y el castigo por pulsar Pausar/Reanudar sin parar
    viven AQUÍ, en una fila con candado, no en el aparato ni en la memoria
    de un proceso. Otro teléfono, otra pestaña o un reinicio del API o del
    worker ven exactamente lo mismo.

    Estados: cola → corriendo ⇄ pausando → pausada → reanudando → corriendo
    … → terminada | error. Solo puede haber UNA viva por clave (índice
    único parcial): es el mismo candado del bot, pero que sobrevive.
    """
    __tablename__ = "busqueda_tiendas"
    VIVOS = ("cola", "corriendo", "pausando", "pausada", "reanudando")
    __table_args__ = (
        db.Index("ix_busqueda_tiendas_usuario", "usuario_id", "creada_en"),
        db.Index("ux_busqueda_tiendas_viva", "clave", unique=True,
                 postgresql_where=db.text("estado IN ('cola','corriendo','pausando','pausada','reanudando')")),
        db.CheckConstraint(
            "estado IN ('cola','corriendo','pausando','pausada','reanudando','terminada','error')",
            name="ck_busqueda_tiendas_estado"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # La del bus de eventos: 'categoria:bomba', 'bombas:12', 'candidato:45'.
    clave = db.Column(db.String(60), nullable=False)
    usuario_id = db.Column(db.Integer, nullable=False)
    estado = db.Column(db.String(12), nullable=False, default="cola")
    titulo = db.Column(db.String(160), nullable=True)
    nuevos = db.Column(db.Integer, nullable=True)
    consulta = db.Column(db.Integer, nullable=True)
    consultas = db.Column(db.Integer, nullable=True)
    quedan = db.Column(db.Integer, nullable=True)
    error = db.Column(db.String(400), nullable=True)
    creada_en = db.Column(db.DateTime(timezone=True), nullable=False,
                          default=lambda: datetime.now(timezone.utc))
    # Latido: lo mueve el worker mientras trabaja; una fila viva sin latido
    # en minutos es un worker que murió (ver busquedas.rescatar_colgadas).
    actualizada_en = db.Column(db.DateTime(timezone=True), nullable=False,
                               default=lambda: datetime.now(timezone.utc))
    terminada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    vista_en = db.Column(db.DateTime(timezone=True), nullable=True)
    oculta_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # La pausa: cuándo cambió por última vez, cuántas veces seguidas (en
    # la ventana corta) y hasta cuándo no se acepta otro cambio.
    pausada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    pausa_cambiada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    pausa_cambios = db.Column(db.SmallInteger, nullable=False, default=0)
    pausa_bloqueada_hasta = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self) -> dict:
        iso = lambda d: d.isoformat() if d else None  # noqa: E731
        return {
            "id": self.id, "clave": self.clave, "estado": self.estado,
            "titulo": self.titulo, "nuevos": self.nuevos,
            "consulta": self.consulta, "consultas": self.consultas, "quedan": self.quedan,
            "error": self.error, "creada_en": iso(self.creada_en),
            "actualizada_en": iso(self.actualizada_en), "terminada_en": iso(self.terminada_en),
            "vista": self.vista_en is not None, "pausada_en": iso(self.pausada_en),
            "pausa_bloqueada_hasta": iso(self.pausa_bloqueada_hasta),
        }
