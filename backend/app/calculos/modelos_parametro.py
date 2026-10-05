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
#   7  la climatología y la hidráulica se corrigen a la vez, y las dos
#      mueven las cifras. Un proyecto de la 6 dice una CDT y unos paneles
#      que el motor de hoy no firma:
#        · La ET0 deja de guardarse como el total de un mes FICTICIO de 30
#          días y pasa a ser la TASA diaria. El dimensionamiento de un mes
#          no cambia (el déficit escala con los mismos días), pero el
#          volumen ANUAL sí: sumar doce meses de 30 daba un año de 360, un
#          1.4 % de agua de menos todos los años.
#        · Penman-Monteith usa ahora el viento a 10 m trasladado a 2 m por
#          la ec. 47 de FAO-56, en vez del WS2M de NASA — que tierra
#          adentro es viento DENTRO del dosel (Valladolid 0.01 m/s contra
#          1.23 de WS10M, una razón de 0.008 que ningún perfil produce).
#        · El factor de nubosidad deja de estar clavado en 0.8 y se calcula
#          de Rs/Rso (FAO-56 ec. 39). El real va de 0.544 a 0.720 en
#          Yucatán: el 0.8 sobreestimaba la pérdida de onda larga entre
#          10 % y 32 %, o sea una ET0 sistemáticamente corta.
#        · La climatología se calcula sobre la serie DIARIA 2015-2024 y no
#          sobre promedios mensuales, porque `T2M_MAX/MIN` del endpoint
#          `climatology` son extremos absolutos y no las medias que pide
#          FAO-56, y porque la ecuación no es lineal en T.
#        · La fricción deja de cobrarse sobre la SUMA de todos los tramos
#          de la red y pasa a usar el camino que el agua recorre de verdad
#          (`trazado.camino_hidraulico_mas_largo`). En una parcela con red
#          ramificada son 103.96 m en vez de 163.96, o sea otra CDT.
#      Medido en Valladolid: la ET0 de abril sube de 131 a 155 mm/mes. En
#      una parcela de 0.5 ha eso son 4 paneles donde antes salían 4 o 5
#      según el caso — la propuesta tiene que poder decir POR QUÉ subió, y
#      esta bitácora es donde está escrito.
#   8  la fracción mojada deja de recortar la demanda los doce meses.
#      Multiplicaba TODA la demanda por `fw`, y FAO-56 no dice eso: la
#      ec. 60 la aplica a `Kc ini` («Kc ini = fw · Kc ini»), y el texto
#      añade que «Kc mid is less affected by wetting frequency than is
#      Kc ini». La razón física es que mojar menos superficie reduce la
#      EVAPORACIÓN del suelo, no la transpiración: la planta bebe del
#      bulbo húmedo tenga o no mojado el pasillo de al lado.
#
#      Ahora `fw` corrige la CURVA de Kc y solo en la etapa inicial y el
#      desarrollo (`engine.factor_mojado_del_dia`); `fraccion_riego` se
#      queda con el auxilio, que es manejo — el nombre vuelve a ser
#      cierto. Medido sobre las 13 parcelas del sistema, 22 casos
#      (dos escenarios cada una):
#
#        fw = 1.0 o sin dato   8 parcelas   sin cambio, ni un decimal
#        fw = 0.9375           3 parcelas   +6.7 % de agua
#        fw = 0.75             1 parcela    +46.5 % / +33.3 %
#        fw = 0.5625           1 parcela    +77.8 %
#
#      Y UN mes crítico voltea: la 12711 pasa de marzo a abril en el
#      escenario prudente. Era el riesgo que había que contar y no
#      suponer — la corrección cambia la FORMA del perfil mensual, no
#      solo su escala, así que el mes que dimensiona puede cambiar y con
#      él el equipo entero, de golpe y no de a poco.
#
#      La dirección importa: sube. Recortar la transpiración en etapa
#      media no abarataba el sistema, dejaba el cultivo sin agua justo en
#      el mes que lo dimensiona. Un sobrecosto se discute; una bomba que
#      no alcanza en mayo, no.
#   9  zonas de riego: una parcela puede tener MÁS de un pozo/bomba. No es
#      un cambio de física —`brain.dimensionar_proyecto` sigue siendo la
#      misma llamada, ahora una vez por zona en vez de una por parcela—
#      pero SÍ cambia qué significa `ProyectoDimensionamiento`: antes era
#      el resultado, ahora es el AGREGADO (suma) de sus `ProyectoZona`. Un
#      proyecto calculado con la versión 8 no tiene filas en `proyecto_zona`
#      y no se puede comparar zona por zona con uno nuevo — de ahí el
#      salto de versión, aunque el número de una parcela de un solo pozo
#      no cambie ni un decimal.
#  10  el caudal de la bomba respeta al emisor y todo se guarda por zona.
#      Con aspersión la bomba no puede dar menos de lo que pide UN aspersor
#      (`tuberia.caudal_minimo_de_turno`): antes salían más turnos que
#      aspersores y ninguno recibía su caudal, y sube la potencia de las
#      parcelas chicas por aspersión. Y cada zona —también la única de una
#      parcela de un pozo— guarda sus dos escenarios en `proyecto_zona`; con
#      varias zonas el proyecto ya no guarda el cálculo de una bomba
#      imaginaria que riega todo, sino el agregado.
#  11  cada zona dice su riego y su horario completos. La cinta trae cada
#      cuánto va un gotero y cuántos son; la propuesta avisa cuando el pozo
#      queda lejos del cultivo (tubería que no riega); y el horario solo
#      cuenta el agua que sale con presión, con el horario de cada turno y
#      qué hacer si llovió.
VERSION_CAPACIDADES_ACTUAL = 11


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


class ParametroFicha(db.Model):
    """Lo que explica un parámetro y NO depende del escenario: su nombre para
    una persona, de qué tema es, qué mueve si sube y qué rango se espera.

    Una fila por clave (los valores siguen en `ParametroIngenieria`, uno por
    escenario). El rango solo existe donde la fuente lo da: sin él, la guía
    del panel no dibuja banda en vez de inventarla. Ver la migración
    b7d3f1a9c2e4.
    """

    __tablename__ = "parametro_ficha"
    __table_args__ = (
        db.CheckConstraint("rango_min IS NULL OR rango_max IS NULL OR rango_min <= rango_max",
                           name="ck_parametro_ficha_rango"),
        {"schema": "calculos"},
    )

    clave = db.Column(db.String(40), primary_key=True)
    nombre = db.Column(db.String(80), nullable=False)
    grupo = db.Column(db.String(40), nullable=False)
    orden = db.Column(db.SmallInteger, nullable=False, default=0, server_default="0")
    rango_min = db.Column(db.Numeric(10, 4), nullable=True)
    rango_max = db.Column(db.Numeric(10, 4), nullable=True)
    rango_fuente = db.Column(db.Text, nullable=True)
    afecta = db.Column(db.String(60), nullable=True)
    efecto = db.Column(db.Text, nullable=True)

    def to_dict(self) -> dict:
        def num(v):
            return float(v) if v is not None else None
        return {
            "clave": self.clave, "nombre": self.nombre, "grupo": self.grupo,
            "orden": self.orden, "rango_min": num(self.rango_min),
            "rango_max": num(self.rango_max), "rango_fuente": self.rango_fuente,
            "afecta": self.afecta, "efecto": self.efecto,
        }

    def __repr__(self):
        return f"<ParametroFicha {self.clave}>"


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


class NotaPresupuesto(db.Model):
    """Una línea de "Este presupuesto no incluye": lo que el cálculo no
    cotiza porque no hay con qué (conexiones, mano de obra, pozo, trámites,
    IVA, apoyos). La leen el documento y la app; se edita desde el panel.
    Ver la migración c3e9a7b2d415."""

    __tablename__ = "nota_presupuesto"
    __table_args__ = {"schema": "calculos"}

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    texto = db.Column(db.Text, nullable=False)
    orden = db.Column(db.Integer, nullable=False, default=0, server_default="0")
    activo = db.Column(db.Boolean, nullable=False, default=True, server_default=db.true())


def notas_presupuesto() -> list[str]:
    """Los textos activos, en su orden. Vacía si la tabla aún no existe."""
    try:
        return [n.texto for n in NotaPresupuesto.query.filter_by(activo=True)
                .order_by(NotaPresupuesto.orden, NotaPresupuesto.id)]
    except Exception:  # base sin la migración: sin lista, no sin documento
        db.session.rollback()
        return []

