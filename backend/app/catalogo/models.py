from datetime import datetime, timezone

from app import db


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
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    marca = db.Column(db.String(100), nullable=True)
    modelo = db.Column(db.String(200), unique=True, nullable=False)
    tipo = db.Column(db.String(50), nullable=False)
    voltaje_entrada_v = db.Column(db.String(50), nullable=True)
    voltaje_salida_v = db.Column(db.String(50), nullable=True)
    potencia_max_w = db.Column(db.Integer, nullable=True)
    precio_mxn = db.Column(db.Numeric(10, 2), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    bombas = db.relationship("Bomba", back_populates="controlador")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "marca": self.marca,
            "modelo": self.modelo,
            "tipo": self.tipo,
            "potencia_max_w": self.potencia_max_w,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "activo": self.activo,
        }

    def __repr__(self):
        return f"<Controlador {self.modelo}>"


# ─────────────────────────────────────────────────────────────
# catalogo.bomba
# ─────────────────────────────────────────────────────────────

class Bomba(db.Model):
    __tablename__ = "bomba"
    __table_args__ = (
        db.Index("ix_bomba_marca", "marca"),
        db.Index("ix_bomba_tipo_motor", "tipo_motor"),
        db.Index("ix_bomba_activo", "activo"),
        db.Index("ix_bomba_controlador_id", "controlador_id"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(100), unique=True, nullable=False)
    marca = db.Column(db.String(100), nullable=False)
    modelo = db.Column(db.String(100), nullable=False)
    alimentacion = db.Column(db.String(50), nullable=False)
    tipo_motor = db.Column(db.String(100), nullable=False)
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

    controlador = db.relationship("Controlador", back_populates="bombas")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "marca": self.marca,
            "modelo": self.modelo,
            "alimentacion": self.alimentacion,
            "tipo_motor": self.tipo_motor,
            "fv_min_kwp": float(self.fv_min_kwp) if self.fv_min_kwp else None,
            "fv_max_kwp": float(self.fv_max_kwp) if self.fv_max_kwp else None,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "controlador_id": self.controlador_id,
            "activo": self.activo,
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
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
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
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "marca": self.marca,
            "modelo": self.modelo,
            "potencia_w": self.potencia_w,
            "tipo_celda": self.tipo_celda,
            "eficiencia_pct": float(self.eficiencia_pct) if self.eficiencia_pct else None,
            "precio_mxn": float(self.precio_mxn) if self.precio_mxn else None,
            "activo": self.activo,
        }

    def __repr__(self):
        return f"<PanelSolar {self.marca} {self.modelo} {self.potencia_w}W>"


# ─────────────────────────────────────────────────────────────
# catalogo.tuberia
# ─────────────────────────────────────────────────────────────

class Tuberia(db.Model):
    __tablename__ = "tuberia"
    __table_args__ = (
        db.Index("ix_tuberia_diametro_mm", "diametro_mm"),
        {"schema": "catalogo"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(20), unique=True, nullable=False)
    nombre = db.Column(db.String(50), nullable=False)
    diametro_mm = db.Column(db.Numeric(6, 2), nullable=True)
    coef_hazen_williams = db.Column(db.Numeric(5, 1), nullable=True)
    presion_max_bar = db.Column(db.Numeric(5, 2), nullable=True)
    precio_m_mxn = db.Column(db.Numeric(8, 2), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "diametro_mm": float(self.diametro_mm) if self.diametro_mm else None,
            "coef_hazen_williams": float(self.coef_hazen_williams) if self.coef_hazen_williams else None,
            "presion_max_bar": float(self.presion_max_bar) if self.presion_max_bar else None,
            "precio_m_mxn": float(self.precio_m_mxn) if self.precio_m_mxn else None,
            "activo": self.activo,
        }

    def __repr__(self):
        return f"<Tuberia {self.clave}>"
