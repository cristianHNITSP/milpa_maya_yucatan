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

# Qué tan nuevo es lo que un `ProyectoDimensionamiento` sabe hacer —no la
# parcela, el PROYECTO guardado: sube en uno cada vez que el motor gana
# algo que un proyecto ya guardado no puede tener sin volver a calcularse.
# Un proyecto con `version_capacidades` menor a esta constante se lee como
# `desactualizado` (ver `ProyectoDimensionamiento.to_dict`), calculado en
# el momento de leer, no marcado a mano con una migración de datos — así
# la próxima vez que esto suba, todo lo guardado antes vuelve a salir
# desactualizado solo por comparar dos números, sin tocar la base.
#
#   1  el original: un solo escenario persistido, sin `escenarios_calculados`.
#   2  guarda además el mapa `escenarios_calculados` (ver calculos/models.py)
#      con el resultado completo de cada escenario extra que se pidió al
#      guardar — lo que hace posible generar el PDF de "estudio" sin
#      recalcular al vuelo.
#   3  tres cambios que mueven las CIFRAS, no solo lo que se guarda, así que
#      un proyecto de la versión 2 dice números que el motor de hoy ya no
#      firmaría:
#        · La tubería de conducción se mide EN ESCUADRA y no en diagonal
#          (`trazado.py::longitud_tuberia_en_escuadra`). Es más larga, así
#          que sube la fricción y con ella la CDT — y la CDT es la que elige
#          la bomba.
#        · El equipo ya no se destierra fuera de la parcela por caer dentro
#          del trazo: solo esquiva la SIEMBRA (`_metros_para_liberar`), así
#          que el trazado guardado antes planta las piezas en otro sitio.
#        · Se persiste `precipitacion_mm_promedio`; los proyectos viejos lo
#          tienen en NULL y no pueden enseñarlo sin recalcular.
#   4  la red de tubería la traza la interfaz y se GUARDA con la parcela
#      (`Parcela.red_conduccion`): llega a cada bloque sembrado en vez de al
#      borde del polígono, y de su geometría salen los metros y los codos
#      (`accesorios_de_red`). Un proyecto de la 3 cobra otra longitud y otras
#      piezas, así que su CDT y su bomba son otras.
#   5  el costo se guarda con su trazabilidad y con las dos lecturas:
#        · `precios_referencia`, la foto de qué tienda y a qué precio salió
#          cada equipo el día del cálculo. Los proyectos anteriores no la
#          tienen, y sin ella no se puede comprobar una cifra: se perdía al
#          cerrar la propuesta y solo quedaba en el PDF.
#        · `costo_tipico`, el mismo total a precio normal en vez de al de la
#          tienda más barata de cada equipo. Sin él la propuesta enseña un
#          piso donde parece decir lo que cuesta.
#   6  dos correcciones de FÍSICA. No cambian lo que se guarda: cambian los
#      números, y bastante, así que un proyecto de la 5 dice una CDT que el
#      motor de hoy no firma.
#        · El paréntesis de Churchill. El 1.8 estaba FUERA del corchete
#          (`1.8 * log10(Re/7)**-2` en vez de `(1.8 * log10(Re/7))**-2`),
#          y daba un factor de fricción unas 5.8 veces mayor: a Re ≈ 39 000,
#          0.128 donde la física da 0.022 (Blasius, fuente independiente,
#          da 0.0225). Sobre una parcela real eso son 5.4 m de fricción en
#          vez de 0.9, o sea una CDT de 40.5 m donde son 36.1 — un 11 % de
#          más, y la CDT es la que elige la bomba.
#        · El factor de conversión a kWh deja de ser el 367 redondeado y se
#          deriva de la física (3.6e6/(ρ·g) = 367.3469). Son 0.094 %, poco,
#          pero mueve la cifra igual.
VERSION_CAPACIDADES_ACTUAL = 6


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
