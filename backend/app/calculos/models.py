import uuid as _uuid
from datetime import datetime, timezone

from sqlalchemy.dialects.postgresql import JSONB, UUID

from app import db


# ─────────────────────────────────────────────────────────────
# calculos.proyecto_dimensionamiento
# ─────────────────────────────────────────────────────────────

class ProyectoDimensionamiento(db.Model):
    __tablename__ = "proyecto_dimensionamiento"
    __table_args__ = (
        db.CheckConstraint(
            "estado_proyecto IN ('borrador','calculado','aprobado','instalado')",
            name="ck_proyecto_estado",
        ),
        db.Index("ix_proyecto_parcela_id", "parcela_id"),
        db.Index("ix_proyecto_usuario_id", "usuario_id"),
        db.Index("ix_proyecto_estado_proyecto", "estado_proyecto"),
        db.Index("ix_proyecto_deleted_at", "deleted_at"),
        db.Index("ix_proyecto_bomba_id", "bomba_id"),
        db.Index("ix_proyecto_panel_id", "panel_id"),
        db.Index("ix_proyecto_controlador_id", "controlador_id"),
        db.Index("ix_proyecto_controlador_id", "controlador_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    uuid = db.Column(UUID(as_uuid=True), unique=True, nullable=False, default=_uuid.uuid4)
    parcela_id = db.Column(
        db.BigInteger, db.ForeignKey("parcelas.parcela.id"), nullable=False
    )
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id"), nullable=False
    )
    nombre_proyecto = db.Column(db.String(200), nullable=True)
    metodo_demanda = db.Column(db.String(50), nullable=False, default="referencia")
    area_ha = db.Column(db.Numeric(8, 4), nullable=True)
    deficit_m3_dia = db.Column(db.Numeric(8, 2), nullable=True)
    cdt_m = db.Column(db.Numeric(6, 2), nullable=True)
    perdidas_friccion_m = db.Column(db.Numeric(6, 2), nullable=True)
    potencia_hidraulica_w = db.Column(db.Numeric(8, 2), nullable=True)
    potencia_fv_kwp = db.Column(db.Numeric(6, 2), nullable=True)
    hsp_promedio = db.Column(db.Numeric(4, 2), nullable=True)
    num_paneles = db.Column(db.SmallInteger, nullable=True)
    bomba_id = db.Column(
        db.Integer, db.ForeignKey("catalogo.bomba.id", ondelete="SET NULL"), nullable=True
    )
    panel_id = db.Column(
        db.Integer, db.ForeignKey("catalogo.panel_solar.id", ondelete="SET NULL"), nullable=True
    )
    controlador_id = db.Column(
        db.Integer, db.ForeignKey("catalogo.controlador.id", ondelete="SET NULL"), nullable=True
    )

    calibre_cable_awg = db.Column(db.SmallInteger, nullable=True)
    costo_total_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    estado_proyecto = db.Column(db.String(20), nullable=False, default="borrador")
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
    # Cuándo su dueño vio el aviso de que la parcela quedó dimensionada.
    # NULL = sin ver. En la BASE y no en el navegador por lo mismo que
    # `reporte.leido_en`: un aviso que solo vive en el evento del socket
    # se pierde si la app estaba cerrada.
    visto_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # El GeoJSON de dónde va cada emisor y cada pieza del equipo, tal como
    # salió del dimensionado que se guardó.
    #
    # Se PERSISTE en vez de recalcularse porque la vista previa de Mis
    # Parcelas lo necesita para cada tarjeta de la lista: rehacerlo al vuelo
    # sería correr el motor entero —balance, Darcy, selección— una vez por
    # parcela solo para dibujar. Y además sería MENTIRA: enseñaría un
    # trazado con los precios y el catálogo de hoy, no el del proyecto que
    # el agricultor guardó.
    trazado = db.Column(JSONB, nullable=True)
    # Con qué supuestos se calculó esto ('neutro' | 'estudio'), y qué daría
    # el otro. Un dimensionamiento no es un número: es un número BAJO UNOS
    # SUPUESTOS, y sin decir cuáles el documento no se puede juzgar.
    #
    # `comparacion` es un resumen —kWp, paneles, costo— y no el cálculo
    # entero: para contrastar bastan tres cifras, y guardar dos resultados
    # completos por proyecto es pagar disco por algo que nadie lee.
    escenario = db.Column(db.String(20), nullable=True)
    # Lo hondo que está el agua, y de dónde salió ese número. Casi nunca se
    # mide: se interpola de los pozos de CONAGUA cercanos. Un dato y su
    # procedencia valen más que el dato solo — 4.45 m medidos y 4.45 m
    # interpolados llevan a la misma bomba pero no merecen la misma
    # confianza, y quien va a comprarla tiene que poder distinguirlo.
    profundidad_pozo_m = db.Column(db.Numeric(6, 2), nullable=True)
    origen_profundidad = db.Column(db.String(20), nullable=True)
    comparacion = db.Column(JSONB, nullable=True)
    # De qué se compone el total: bomba, paneles, controlador, conducción,
    # emisores y estructura. Se guarda el DESGLOSE y no solo la suma porque
    # una cifra sola no se puede juzgar — y porque sin él el documento no
    # podía decir con verdad qué queda fuera del monto.
    costos = db.Column(JSONB, nullable=True)
    # De qué se compone cada partida: cuántos aspersores y a qué marco,
    # cuántos metros de cinta, de tubería y de riel. Un monto sin la
    # cantidad que lo produce no se puede comprobar ni comprar — al llegar
    # a la tienda hace falta saber que son 5 aspersores y 1,067 m de cinta,
    # no "$4,720 de emisores".
    materiales = db.Column(JSONB, nullable=True)
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    parcela = db.relationship("Parcela")
    usuario = db.relationship("Usuario")
    bomba = db.relationship("Bomba")
    panel = db.relationship("PanelSolar")
    controlador = db.relationship("Controlador")

    resultados = db.relationship("ResultadoCalculo", back_populates="proyecto")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "uuid": str(self.uuid),
            "parcela_id": self.parcela_id,
            "usuario_id": self.usuario_id,
            "nombre_proyecto": self.nombre_proyecto,
            "metodo_demanda": self.metodo_demanda,
            "area_ha": float(self.area_ha) if self.area_ha else None,
            "deficit_m3_dia": float(self.deficit_m3_dia) if self.deficit_m3_dia else None,
            "cdt_m": float(self.cdt_m) if self.cdt_m else None,
            "potencia_fv_kwp": float(self.potencia_fv_kwp) if self.potencia_fv_kwp else None,
            "num_paneles": self.num_paneles,
            "bomba": f"{self.bomba.marca} {self.bomba.modelo}" if self.bomba else None,
            "panel": f"{self.panel.marca} {self.panel.modelo}" if self.panel else None,
            "hsp_promedio": float(self.hsp_promedio) if self.hsp_promedio else None,
            "costo_total_mxn": float(self.costo_total_mxn) if self.costo_total_mxn else None,
            "estado_proyecto": self.estado_proyecto,
            "created_at": self.created_at.isoformat(),
        }

    def __repr__(self):
        return f"<ProyectoDimensionamiento {self.id} {self.estado_proyecto}>"


# ─────────────────────────────────────────────────────────────
# calculos.resultado_calculo
# ─────────────────────────────────────────────────────────────

class ResultadoCalculo(db.Model):
    __tablename__ = "resultado_calculo"
    __table_args__ = (
        db.UniqueConstraint("proyecto_id", "mes", name="uq_resultado_proyecto_mes"),
        db.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_resultado_mes"),
        db.Index("ix_resultado_proyecto_id", "proyecto_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
        nullable=False,
    )
    mes = db.Column(db.SmallInteger, nullable=False)
    irradiancia_kwh_m2 = db.Column(db.Numeric(5, 2), nullable=True)
    evaporacion_mm = db.Column(db.Numeric(6, 1), nullable=True)
    eto_mm_dia = db.Column(db.Numeric(5, 2), nullable=True)
    deficit_hidrico_m3 = db.Column(db.Numeric(8, 2), nullable=True)
    energia_requerida_kwh = db.Column(db.Numeric(8, 2), nullable=True)
    energia_disponible_kwh = db.Column(db.Numeric(8, 2), nullable=True)
    balance_energetico = db.Column(db.Numeric(8, 2), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    proyecto = db.relationship("ProyectoDimensionamiento", back_populates="resultados")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "proyecto_id": self.proyecto_id,
            "mes": self.mes,
            "irradiancia_kwh_m2": float(self.irradiancia_kwh_m2) if self.irradiancia_kwh_m2 else None,
            "eto_mm_dia": float(self.eto_mm_dia) if self.eto_mm_dia else None,
            "deficit_hidrico_m3": float(self.deficit_hidrico_m3) if self.deficit_hidrico_m3 else None,
            "energia_requerida_kwh": float(self.energia_requerida_kwh) if self.energia_requerida_kwh else None,
            "energia_disponible_kwh": float(self.energia_disponible_kwh) if self.energia_disponible_kwh else None,
            "balance_energetico": float(self.balance_energetico) if self.balance_energetico else None,
        }

    def __repr__(self):
        return f"<ResultadoCalculo proyecto={self.proyecto_id} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# calculos.dato_referencia_mensual
# ─────────────────────────────────────────────────────────────

class DatoReferenciaMensual(db.Model):
    __tablename__ = "dato_referencia_mensual"
    __table_args__ = (
        db.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_dato_ref_mes"),
        db.Index("ix_dato_ref_municipio_id", "municipio_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="SET NULL"), nullable=True
    )
    mes = db.Column(db.SmallInteger, nullable=False)
    nombre_mes = db.Column(db.String(20), nullable=False)
    irradiancia_hsp = db.Column(db.Numeric(5, 2), nullable=True)
    deficit_05ha_m3 = db.Column(db.Numeric(6, 1), nullable=True)
    deficit_equiv_mm = db.Column(db.Numeric(5, 2), nullable=True)

    municipio = db.relationship("Municipio")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "municipio_id": self.municipio_id,
            "mes": self.mes,
            "nombre_mes": self.nombre_mes,
            "irradiancia_hsp": float(self.irradiancia_hsp) if self.irradiancia_hsp else None,
            "deficit_05ha_m3": float(self.deficit_05ha_m3) if self.deficit_05ha_m3 else None,
            "deficit_equiv_mm": float(self.deficit_equiv_mm) if self.deficit_equiv_mm else None,
        }

    def __repr__(self):
        return f"<DatoReferenciaMensual mes={self.mes}>"
