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
            # `obsoleto` faltaba aquí y SÍ estaba en la base: lo pone
            # `gis/routes.py` al cambiar el trazo de una parcela. La
            # restricción de Postgres lo aceptaba y la del modelo no, así
            # que regenerar el esquema desde los modelos habría creado una
            # base que rechaza un estado que la aplicación escribe.
            "estado_proyecto IN ('borrador','calculado','aprobado',"
            "'instalado','obsoleto')",
            name="ck_proyecto_estado",
        ),
        db.Index("ix_proyecto_parcela_id", "parcela_id"),
        db.Index("ix_proyecto_usuario_id", "usuario_id"),
        db.Index("ix_proyecto_estado_proyecto", "estado_proyecto"),
        db.Index("ix_proyecto_deleted_at", "deleted_at"),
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
    # ── Aquí vivían `num_paneles`, `bomba_id`, `panel_id` y
    #    `controlador_id`: el equipo que el sistema elegía ──────────────
    #
    # Se borraron en la migración `sin_equipo_elegido`. SIMDES es una
    # plataforma pública y guardar "para esta parcela, ESTA bomba" es dejar
    # asentado que el Estado escogió la mercancía de un particular. Choca
    # con el artículo 134 constitucional.
    #
    # `num_paneles` se fue por otra razón, además de la misma: no existe un
    # número. Las piezas dependen de la potencia del módulo, así que la
    # cifra sólo tenía sentido junto a un panel elegido.
    #
    # Lo que hay en su lugar: `requisitos` (lo que el sistema tiene que
    # dar, que es lo único que el cálculo afirma) y la tabla
    # `proyecto_producto` (todo lo que cumple, sin jerarquía).
    requisitos = db.Column(JSONB, nullable=True)
    # Mediana por categoría, su dispersión y el rango. Ver
    # app/calculos/estimacion.py.
    costo_estimado = db.Column(JSONB, nullable=True)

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
    productos = db.relationship(
        "ProyectoProducto", back_populates="proyecto",
        cascade="all, delete-orphan", lazy="selectin")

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
            "requisitos": self.requisitos,
            "costo_estimado": self.costo_estimado,
            # Cuántos productos del catálogo cumplen, por categoría. El
            # detalle completo se pide aparte: una lista de proyectos no
            # necesita cargar setenta productos por fila.
            "cumplen_n": self.cuenta_por_categoria(),
            "hsp_promedio": float(self.hsp_promedio) if self.hsp_promedio else None,
            "costo_total_mxn": float(self.costo_total_mxn) if self.costo_total_mxn else None,
            "estado_proyecto": self.estado_proyecto,
            "created_at": self.created_at.isoformat(),
        }

    def cuenta_por_categoria(self) -> dict:
        """Cuántos productos cumplen en cada categoría.

        Se cuenta en Python y no con un `group by` porque `productos` ya
        viene cargado con `selectin`: pedir otra consulta por proyecto
        multiplicaría las visitas a la base al listar.
        """
        cuenta: dict = {}
        for p in self.productos:
            cuenta[p.categoria] = cuenta.get(p.categoria, 0) + 1
        return cuenta

    def __repr__(self):
        return f"<ProyectoDimensionamiento {self.id} {self.estado_proyecto}>"


# ─────────────────────────────────────────────────────────────
# calculos.proyecto_producto
# ─────────────────────────────────────────────────────────────

class ProyectoProducto(db.Model):
    """Un producto del catálogo que CUMPLE con los requisitos de un proyecto.

    Una fila por producto y categoría. Todos valen lo mismo: no hay columna
    de orden ni bandera de "elegido", y es a propósito — en el momento en que
    exista una, alguien la va a leer como una recomendación del Estado.

    ── Por qué una tabla y no un JSON en el proyecto ───────────────────

    Se guarda así, y no como una lista dentro de `ProyectoDimensionamiento`,
    por tres cosas que un JSON no da:

      · Se puede preguntar al revés. "¿En cuántos proyectos aparece este
        producto?" es la consulta que hace falta el día que un fabricante
        reclame, o que haya que avisar a quien tenga en su propuesta algo
        que resultó defectuoso. Contra un JSON eso es recorrer la tabla
        entera.
      · La clave foránea es real. Borrar un producto del catálogo no puede
        dejar proyectos apuntando al vacío; con `ondelete="SET NULL"` la
        fila sobrevive con su instantánea de precio y deja de apuntar.
      · El refresco del worker es barato: un `update` por producto en vez de
        reescribir el JSON de cada proyecto que lo mencione.

    ── Instantánea, no espejo ──────────────────────────────────────────

    `precio_referencia_mxn` y `capturado_en` guardan lo que era cierto EL DÍA
    del cálculo, y no se tocan nunca más. Es la diligencia razonable que pide
    la Ley Federal de Responsabilidad Patrimonial del Estado, donde la
    responsabilidad es objetiva y la carga de la prueba la lleva el Estado:
    si alguien reclama, hay que poder enseñar con qué datos se calculó.

    Los ENLACES de tienda, en cambio, se leen vivos del catálogo al mostrar.
    Un enlace congelado manda al agricultor a una página que ya no existe o a
    un precio que ya nadie cobra. Cuando la instantánea y el precio de hoy no
    coinciden, la pantalla lo dice.
    """
    __tablename__ = "proyecto_producto"
    __table_args__ = (
        db.UniqueConstraint("proyecto_id", "categoria", "producto_id",
                            name="uq_proyecto_producto"),
        db.CheckConstraint(
            "categoria IN ('bombas','paneles','controladores','conduccion',"
            "'aspersores','goteo','estructura')",
            name="ck_proyecto_producto_categoria",
        ),
        db.Index("ix_proyecto_producto_proyecto_id", "proyecto_id"),
        # Para la pregunta al revés: en qué proyectos aparece un producto.
        db.Index("ix_proyecto_producto_producto", "categoria", "producto_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
        nullable=False,
    )
    categoria = db.Column(db.String(20), nullable=False)
    # Sin clave foránea a una tabla concreta: las siete categorías salen de
    # cuatro tablas distintas (bomba, panel_solar, controlador y tuberia,
    # que agrupa conducción, aspersores, goteo y estructura por su campo
    # `material`). Una FK polimórfica no existe en Postgres, así que la
    # integridad la mantiene el worker de catálogo al dar de baja.
    producto_id = db.Column(db.Integer, nullable=False)
    # Cuántas piezas de ESTE producto haría falta comprar. Depende del
    # producto y no del proyecto: dos paneles de 550 W o tres de 400 W dan
    # la misma potencia.
    piezas = db.Column(db.Integer, nullable=True)
    # Lo que costaría el sistema con este producto (piezas incluidas), tal
    # como estaba el día del cálculo.
    precio_referencia_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    # Y el precio de UNA pieza, ese mismo día. Guardar sólo el total de
    # arriba no basta para saber después si el mercado se movió: haría falta
    # dividir por las piezas, y para los paneles eso no funciona porque el
    # total lleva dentro el costo de montaje, que no cambia con el precio
    # del módulo. Con el unitario la comparación es directa.
    precio_unitario_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    capturado_en = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    proyecto = db.relationship("ProyectoDimensionamiento",
                               back_populates="productos")

    def to_dict(self) -> dict:
        return {
            "categoria": self.categoria,
            "producto_id": self.producto_id,
            "piezas": self.piezas,
            "precio_referencia_mxn": (float(self.precio_referencia_mxn)
                                      if self.precio_referencia_mxn is not None
                                      else None),
            "precio_unitario_mxn": (float(self.precio_unitario_mxn)
                                    if self.precio_unitario_mxn is not None
                                    else None),
            "capturado_en": self.capturado_en.isoformat(),
        }

    def __repr__(self):
        return f"<ProyectoProducto {self.categoria}:{self.producto_id}>"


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
