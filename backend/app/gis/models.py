from app import db
from geoalchemy2 import Geometry
from datetime import datetime, timezone


class Parcela(db.Model):
    __tablename__ = "parcelas"

    id = db.Column(db.Integer, primary_key=True)
    nombre = db.Column(db.String(120), nullable=False)
    propietario_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    # PostGIS geometry: polígono en WGS84 (EPSG:4326)
    geom = db.Column(Geometry(geometry_type="POLYGON", srid=4326), nullable=False)
    area_ha = db.Column(db.Float)          # calculado por PostGIS al insertar
    cultivo = db.Column(db.String(80))
    status = db.Column(db.String(40), default="activa")
    notas = db.Column(db.Text)
    created_at = db.Column(
        db.DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    propietario = db.relationship("User", backref="parcelas")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "nombre": self.nombre,
            "propietario_id": self.propietario_id,
            "area_ha": self.area_ha,
            "cultivo": self.cultivo,
            "status": self.status,
            "notas": self.notas,
            "created_at": self.created_at.isoformat(),
        }

    def __repr__(self) -> str:
        return f"<Parcela {self.nombre}>"
