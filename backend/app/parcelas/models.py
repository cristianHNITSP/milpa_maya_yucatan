import uuid as _uuid
from datetime import datetime, timezone

from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import UUID

from app import db


# ─────────────────────────────────────────────────────────────
# parcelas.cultivo
# ─────────────────────────────────────────────────────────────

class Cultivo(db.Model):
    __tablename__ = "cultivo"
    __table_args__ = ({"schema": "parcelas"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    nombre_cientifico = db.Column(db.String(150), nullable=True)
    kc_inicial = db.Column(db.Numeric(4, 2), nullable=True)
    kc_medio = db.Column(db.Numeric(4, 2), nullable=True)
    kc_final = db.Column(db.Numeric(4, 2), nullable=True)
    profundidad_raiz_m = db.Column(db.Numeric(4, 2), nullable=True)
    ciclo_dias = db.Column(db.SmallInteger, nullable=True)
    descripcion = db.Column(db.Text, nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    parcelas = db.relationship("Parcela", back_populates="cultivo")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "nombre_cientifico": self.nombre_cientifico,
            "kc_inicial": float(self.kc_inicial) if self.kc_inicial else None,
            "kc_medio": float(self.kc_medio) if self.kc_medio else None,
            "kc_final": float(self.kc_final) if self.kc_final else None,
            "ciclo_dias": self.ciclo_dias,
        }

    def __repr__(self):
        return f"<Cultivo {self.clave}>"


# ─────────────────────────────────────────────────────────────
# parcelas.parcela
# ─────────────────────────────────────────────────────────────

class Parcela(db.Model):
    __tablename__ = "parcela"
    __table_args__ = (
        db.CheckConstraint(
            "ciclo_riego IN ('temporal','continuo')",
            name="ck_parcela_ciclo_riego",
        ),
        db.CheckConstraint(
            "estado_parcela IN ('activo','evaluacion','inactivo')",
            name="ck_parcela_estado",
        ),
        db.Index("ix_parcela_usuario_id", "usuario_id"),
        db.Index("ix_parcela_cultivo_id", "cultivo_id"),
        db.Index("ix_parcela_estado_id", "estado_id"),
        db.Index("ix_parcela_municipio_id", "municipio_id"),
        db.Index("ix_parcela_estado_parcela", "estado_parcela"),
        db.Index("ix_parcela_deleted_at", "deleted_at"),
        db.Index("ix_parcela_geom", "geom", postgresql_using="gist"),
        db.Index("ix_parcela_centroide", "centroide", postgresql_using="gist"),
        {"schema": "parcelas"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    uuid = db.Column(UUID(as_uuid=True), nullable=False, unique=True, default=_uuid.uuid4)
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id"), nullable=False
    )
    nombre = db.Column(db.String(200), nullable=False)
    cultivo_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.cultivo.id"), nullable=True
    )
    ciclo_riego = db.Column(db.String(20), nullable=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=True
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=True
    )
    geom = db.Column(Geometry(geometry_type="POLYGON", srid=4326), nullable=False)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    area_m2 = db.Column(db.Numeric(12, 2), nullable=True)
    perimetro_m = db.Column(db.Numeric(10, 2), nullable=True)
    estado_parcela = db.Column(db.String(20), nullable=False, default="activo")
    distancia_pozo_m = db.Column(db.Numeric(8, 2), nullable=True)
    altura_bombeo_m = db.Column(db.Numeric(6, 2), nullable=True)
    pozo_id = db.Column(
        db.BigInteger, db.ForeignKey("gis.pozo.id"), nullable=True
    )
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
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    usuario = db.relationship("Usuario", foreign_keys=[usuario_id])
    cultivo = db.relationship("Cultivo", back_populates="parcelas")
    estado = db.relationship("Estado", foreign_keys=[estado_id])
    municipio = db.relationship("Municipio", foreign_keys=[municipio_id])
    pozo = db.relationship("Pozo", foreign_keys=[pozo_id])

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "uuid": str(self.uuid),
            "usuario_id": self.usuario_id,
            "nombre": self.nombre,
            "cultivo_id": self.cultivo_id,
            "ciclo_riego": self.ciclo_riego,
            "estado_id": self.estado_id,
            "municipio_id": self.municipio_id,
            "area_m2": float(self.area_m2) if self.area_m2 else None,
            "perimetro_m": float(self.perimetro_m) if self.perimetro_m else None,
            "estado_parcela": self.estado_parcela,
            "distancia_pozo_m": float(self.distancia_pozo_m) if self.distancia_pozo_m else None,
            "altura_bombeo_m": float(self.altura_bombeo_m) if self.altura_bombeo_m else None,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
        }

    def __repr__(self):
        return f"<Parcela {self.nombre}>"
