from datetime import datetime, timezone

from sqlalchemy.dialects.postgresql import JSONB, INET

from app import db


class Auditoria(db.Model):
    __tablename__ = "auditoria"
    __table_args__ = (
        db.Index("ix_auditoria_usuario_id", "usuario_id"),
        db.Index("ix_auditoria_accion", "accion"),
        db.Index("ix_auditoria_tabla_afectada", "tabla_afectada"),
        db.Index("ix_auditoria_registro_id", "registro_id"),
        db.Index("ix_auditoria_created_at", "created_at"),
        {"schema": "audit"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id", ondelete="SET NULL"), nullable=True
    )
    accion = db.Column(db.String(50), nullable=False)
    tabla_afectada = db.Column(db.String(100), nullable=False)
    registro_id = db.Column(db.String(50), nullable=True)
    datos_antes = db.Column(JSONB, nullable=True)
    datos_despues = db.Column(JSONB, nullable=True)
    ip_origen = db.Column(INET, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    usuario = db.relationship("Usuario")

    def __repr__(self):
        return f"<Auditoria {self.accion} {self.tabla_afectada} {self.registro_id}>"
