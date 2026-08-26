from datetime import datetime, timezone

from app import db


class Reporte(db.Model):
    __tablename__ = "reporte"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('propuesta','tecnico','resumen')",
            name="ck_reporte_tipo",
        ),
        db.Index("ix_reporte_proyecto_id", "proyecto_id"),
        db.Index("ix_reporte_usuario_id", "usuario_id"),
        db.Index("ix_reporte_tipo", "tipo"),
        {"schema": "reportes"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id"),
        nullable=False,
    )
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id"), nullable=False
    )
    tipo = db.Column(db.String(30), nullable=False)
    titulo = db.Column(db.String(200), nullable=True)
    archivo_url = db.Column(db.String(500), nullable=False)
    tamano_bytes = db.Column(db.Integer, nullable=True)
    hash_archivo = db.Column(db.String(64), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    # Baja reversible, como el resto del sistema. El archivo en disco NO se
    # borra al dar de baja: si se restaura, el documento tiene que seguir
    # descargándose. Solo el borrado definitivo toca el disco.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    proyecto = db.relationship("ProyectoDimensionamiento")
    usuario = db.relationship("Usuario")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "proyecto_id": self.proyecto_id,
            "usuario_id": self.usuario_id,
            "tipo": self.tipo,
            "titulo": self.titulo,
            "archivo_url": self.archivo_url,
            "tamano_bytes": self.tamano_bytes,
            "created_at": self.created_at.isoformat(),
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
        }

    def __repr__(self):
        return f"<Reporte {self.id} {self.tipo}>"
