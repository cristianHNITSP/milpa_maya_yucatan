from datetime import datetime, timezone

from geoalchemy2 import Geometry

from app import db


# ─────────────────────────────────────────────────────────────
# gis.pais
# ─────────────────────────────────────────────────────────────

class Pais(db.Model):
    __tablename__ = "pais"
    __table_args__ = (
        db.Index("ix_pais_geom", "geom", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    iso_alpha2 = db.Column(db.CHAR(2), unique=True, nullable=False)
    iso_alpha3 = db.Column(db.CHAR(3), unique=True, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)

    estados = db.relationship("Estado", back_populates="pais")

    def __repr__(self):
        return f"<Pais {self.iso_alpha2}>"


# ─────────────────────────────────────────────────────────────
# gis.estado
# ─────────────────────────────────────────────────────────────

class Estado(db.Model):
    __tablename__ = "estado"
    __table_args__ = (
        db.UniqueConstraint("pais_id", "cve_ent", name="uq_estado_pais_cve"),
        db.Index("ix_estado_nombre", "nombre"),
        db.Index("ix_estado_activo", "activo"),
        db.Index("ix_estado_geom", "geom", postgresql_using="gist"),
        db.Index("ix_estado_centroide", "centroide", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    pais_id = db.Column(
        db.Integer, db.ForeignKey("gis.pais.id"), nullable=False, default=1
    )
    cve_ent = db.Column(db.SmallInteger, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    abreviatura = db.Column(db.String(10), nullable=True)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    pais = db.relationship("Pais", back_populates="estados")
    municipios = db.relationship("Municipio", back_populates="estado")

    def __repr__(self):
        return f"<Estado {self.nombre}>"


# ─────────────────────────────────────────────────────────────
# gis.municipio
# ─────────────────────────────────────────────────────────────

class Municipio(db.Model):
    __tablename__ = "municipio"
    __table_args__ = (
        db.Index("ix_municipio_estado_id", "estado_id"),
        db.Index("ix_municipio_cve_ent", "cve_ent"),
        db.Index("ix_municipio_nomgeo", "nomgeo"),
        db.Index("ix_municipio_geom", "geom", postgresql_using="gist"),
        db.Index("ix_municipio_centroide", "centroide", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=False
    )
    cvegeo = db.Column(db.String(10), unique=True, nullable=False)
    cve_ent = db.Column(db.SmallInteger, nullable=False)
    cve_mun = db.Column(db.SmallInteger, nullable=False)
    nomgeo = db.Column(db.String(150), nullable=False)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    area_km2 = db.Column(db.Numeric(10, 2), nullable=True)
    et0_anual = db.Column(db.Numeric(10, 2), nullable=True)  # ET0 acumulada anual (mm)

    estado = db.relationship("Estado", back_populates="municipios")

    def __repr__(self):
        return f"<Municipio {self.nomgeo}>"


# ─────────────────────────────────────────────────────────────
# gis.fuente_dato_climatico
# ─────────────────────────────────────────────────────────────

class FuenteDatoClimatico(db.Model):
    __tablename__ = "fuente_dato_climatico"
    __table_args__ = ({"schema": "gis"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(50), unique=True, nullable=False)
    nombre = db.Column(db.String(200), nullable=False)
    url = db.Column(db.String(500), nullable=True)
    resolucion_espacial = db.Column(db.String(50), nullable=True)
    fecha_descarga = db.Column(db.Date, nullable=True)
    version = db.Column(db.String(20), nullable=True)
    notas = db.Column(db.Text, nullable=True)

    def __repr__(self):
        return f"<FuenteDatoClimatico {self.clave}>"


# ─────────────────────────────────────────────────────────────
# gis.irradiacion_municipio
# ─────────────────────────────────────────────────────────────

class IrradiacionMunicipio(db.Model):
    __tablename__ = "irradiacion_municipio"
    __table_args__ = (
        db.UniqueConstraint(
            "municipio_id", "fuente_id", "anio", "mes",
            name="uq_irradiacion_mun_fuente_anio_mes",
        ),
        db.Index("ix_irradiacion_municipio_id", "municipio_id"),
        db.Index("ix_irradiacion_fuente_id", "fuente_id"),
        db.Index("ix_irradiacion_anio", "anio"),
        db.Index("ix_irradiacion_mes", "mes"),
        db.Index("ix_irradiacion_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=False
    )
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=False
    )
    anio = db.Column(db.SmallInteger, nullable=True)
    x = db.Column(db.Float, nullable=False)
    y = db.Column(db.Float, nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    mes = db.Column(db.SmallInteger, nullable=False)
    valor = db.Column(db.Numeric(5, 2), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")

    def __repr__(self):
        return f"<IrradiacionMunicipio mun={self.municipio_id} anio={self.anio} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# gis.evaporacion_municipio
# ─────────────────────────────────────────────────────────────

class EvaporacionMunicipio(db.Model):
    __tablename__ = "evaporacion_municipio"
    __table_args__ = (
        db.UniqueConstraint(
            "municipio_id", "fuente_id", "anio", "mes",
            name="uq_evaporacion_mun_fuente_anio_mes",
        ),
        db.Index("ix_evaporacion_municipio_id", "municipio_id"),
        db.Index("ix_evaporacion_fuente_id", "fuente_id"),
        db.Index("ix_evaporacion_anio", "anio"),
        db.Index("ix_evaporacion_mes", "mes"),
        db.Index("ix_evaporacion_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=False
    )
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=False
    )
    anio = db.Column(db.SmallInteger, nullable=True)
    x = db.Column(db.Float, nullable=False)
    y = db.Column(db.Float, nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    mes = db.Column(db.SmallInteger, nullable=False)
    valor = db.Column(db.Numeric(6, 1), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")

    def __repr__(self):
        return f"<EvaporacionMunicipio mun={self.municipio_id} anio={self.anio} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# gis.pozo
# ─────────────────────────────────────────────────────────────

class Pozo(db.Model):
    __tablename__ = "pozo"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('pozo_perforado','noria','cenote','manantial')",
            name="ck_pozo_tipo",
        ),
        db.Index("ix_pozo_estado_id", "estado_id"),
        db.Index("ix_pozo_municipio_id", "municipio_id"),
        db.Index("ix_pozo_tipo", "tipo"),
        db.Index("ix_pozo_activo", "activo"),
        db.Index("ix_pozo_localidad", "localidad"),
        db.Index("ix_pozo_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=False
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=True
    )
    numero_externo = db.Column(db.String(50), nullable=True)
    localidad = db.Column(db.String(150), nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=False)
    tipo = db.Column(db.String(50), nullable=False)
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=True
    )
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

    estado = db.relationship("Estado")
    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")
    mediciones = db.relationship("PozoMedicion", back_populates="pozo")

    def __repr__(self):
        return f"<Pozo {self.id} {self.tipo} {self.localidad}>"


# ─────────────────────────────────────────────────────────────
# gis.pozo_medicion
# ─────────────────────────────────────────────────────────────

class PozoMedicion(db.Model):
    __tablename__ = "pozo_medicion"
    __table_args__ = (
        db.UniqueConstraint("pozo_id", "fecha_medicion", name="uq_pozo_medicion"),
        db.Index("ix_pozo_medicion_pozo_id", "pozo_id"),
        db.Index("ix_pozo_medicion_fecha", "fecha_medicion"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    pozo_id = db.Column(
        db.BigInteger, db.ForeignKey("gis.pozo.id", ondelete="CASCADE"), nullable=False
    )
    fecha_medicion = db.Column(db.Date, nullable=False)
    nivel_estatico_m = db.Column(db.Numeric(6, 2), nullable=True)
    nivel_dinamico_m = db.Column(db.Numeric(6, 2), nullable=True)
    caudal_lps = db.Column(db.Numeric(8, 2), nullable=True)
    calidad_dato = db.Column(db.String(20), nullable=True)
    observaciones = db.Column(db.Text, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    pozo = db.relationship("Pozo", back_populates="mediciones")

    def __repr__(self):
        return f"<PozoMedicion pozo={self.pozo_id} fecha={self.fecha_medicion}>"


# ─────────────────────────────────────────────────────────────
# gis.historico_et0_municipio
# ─────────────────────────────────────────────────────────────

class HistoricoET0(db.Model):
    __tablename__ = "historico_et0_municipio"
    __table_args__ = (
        db.Index("ix_historico_et0_municipio_id", "municipio_id"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False
    )
    valor_et0_anual = db.Column(db.Numeric(10, 2), nullable=False)
    anio_referencia = db.Column(db.SmallInteger, nullable=False)
    configuracion_calculo = db.Column(db.JSON, nullable=True)  # Metadata de la fórmula
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")

# ─────────────────────────────────────────────────────────────
# gis.climatologia_et0_municipio
# ─────────────────────────────────────────────────────────────

class ClimatologiaET0(db.Model):
    __tablename__ = "climatologia_et0_municipio"
    __table_args__ = (
        db.UniqueConstraint("municipio_id", "mes", name="uq_climatologia_et0_mes"),
        db.Index("ix_climatologia_eto_municipio_id", "municipio_id"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False
    )
    mes = db.Column(db.SmallInteger, nullable=False)  # 1-12
    valor = db.Column(db.Numeric(6, 2), nullable=False) # mm/mes (ET0)
    precipitacion = db.Column(db.Numeric(6, 2), nullable=True) # mm/mes (Lluvia)
    
    municipio = db.relationship("Municipio")

    def __repr__(self):
        return f"<ClimatologiaET0 mun={self.municipio_id} mes={self.mes} val={self.valor}>"
