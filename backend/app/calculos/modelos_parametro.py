"""
Parámetros de ingeniería del dimensionamiento — SIMDES.

Los números que más mueven el resultado vivían escritos en
`calculos/engine.py`: la lluvia efectiva, las cinco pérdidas del panel y
las eficiencias de bomba y transporte. Nadie podía auditarlos ni
ajustarlos con lo que se ve en campo, y corregir cualquiera de ellos
exigía un despliegue.

Es la misma enfermedad que ya se curó con `parcelas.metodo_riego`, cuando
la eficiencia del código contradecía a la de la tabla y ganaba el código.

── Por qué DOS escenarios y no uno ──────────────────────────────────────

La validación contra el informe de Valladolid dejó claro que varias de
estas cifras no son hechos sino decisiones, y que el informe las tomó más
optimistas que nosotros:

    lluvia efectiva     nosotros 0.50   el informe 0.90
    suciedad del panel  honesto  0.10   el informe 0.04

Ninguna de las dos posturas es indefendible, y la diferencia entre ellas
vale un panel de cinco. Así que el sistema calcula con las dos y enseña el
rango, en vez de esconder la incertidumbre detrás de un número solo.

`neutro` es el de omisión: es el prudente, y proponerle a un agricultor el
sistema optimista es proponerle el que se queda corto.
"""
from __future__ import annotations

from datetime import datetime, timezone

from app import db

ESCENARIO_POR_DEFECTO = "neutro"
ESCENARIOS = ("neutro", "estudio")


class ParametroIngenieria(db.Model):
    """Un número del cálculo, con su unidad y de dónde salió."""

    __tablename__ = "parametro"
    __table_args__ = ({"schema": "calculos"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    # (clave, escenario) es lo único: el mismo parámetro tiene un valor por
    # escenario, y no puede haber dos filas para el mismo par.
    clave = db.Column(db.String(40), nullable=False)
    escenario = db.Column(db.String(20), nullable=False, default=ESCENARIO_POR_DEFECTO)
    valor = db.Column(db.Numeric(10, 4), nullable=False)
    unidad = db.Column(db.String(20), nullable=True)
    # De dónde sale el número. No es adorno: es lo que permite discutirlo.
    # "CICY, tercer informe" y "asumido, sin medición" pesan distinto.
    fuente = db.Column(db.String(200), nullable=True)
    descripcion = db.Column(db.Text, nullable=True)
    actualizado_en = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "escenario": self.escenario,
            "valor": float(self.valor),
            "unidad": self.unidad,
            "fuente": self.fuente,
            "descripcion": self.descripcion,
            "actualizado_en": self.actualizado_en.isoformat() if self.actualizado_en else None,
        }

    def __repr__(self):
        return f"<ParametroIngenieria {self.clave}/{self.escenario}={self.valor}>"


class AccesorioK(db.Model):
    """Factor de pérdida local por accesorio: hl = K·v²/(2g).

    Vivía como un diccionario en `engine.py`. Mismo caso que las
    eficiencias: un número que mueve el resultado y que solo se podía
    corregir desplegando.
    """

    __tablename__ = "accesorio_k"
    __table_args__ = ({"schema": "calculos"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    factor_k = db.Column(db.Numeric(5, 2), nullable=False)
    fuente = db.Column(db.String(200), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id, "clave": self.clave, "nombre": self.nombre,
            "factor_k": float(self.factor_k), "fuente": self.fuente,
            "activo": self.activo,
        }

    def __repr__(self):
        return f"<AccesorioK {self.clave}={self.factor_k}>"
