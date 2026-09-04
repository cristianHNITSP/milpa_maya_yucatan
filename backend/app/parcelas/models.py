import uuid as _uuid
from datetime import datetime, timezone

from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app import db


def _num(valor):
    """Numeric de Postgres -> float, dejando pasar el nulo."""
    return float(valor) if valor is not None else None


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
    # Color del chip con el que se pinta este cultivo en el pintor de
    # mecates (PintorMecates.jsx) — antes vivía SOLO en el frontend
    # (utils/cultivos.js), hardcodeado junto al Kc. Se guarda aquí para que
    # el catálogo completo (Kc + color) salga de un único sitio.
    color = db.Column(db.String(7), nullable=True)
    # ── Duración de las etapas del ciclo (FAO-56, tabla 11) ─────────────
    # Sin ellas los tres Kc no sirven de nada: el cálculo usaba kc_medio
    # los doce meses, o sea maíz a pleno desarrollo en enero. Con las
    # cuatro duraciones y la fecha de siembra de la parcela se arma la
    # curva de Kc (engine.py::kc_del_mes).
    dias_inicial = db.Column(db.SmallInteger, nullable=True)
    dias_desarrollo = db.Column(db.SmallInteger, nullable=True)
    dias_media = db.Column(db.SmallInteger, nullable=True)
    dias_final = db.Column(db.SmallInteger, nullable=True)
    # Qué método le conviene a este cultivo, y por qué en una frase.
    #
    # NO decide nada: solo alimenta el aviso que se enseña cuando la
    # parcela riega todo con un método y algún cultivo pediría otro. NULL
    # = no se sabe, y entonces no se avisa nada — que es mejor que
    # inventar una recomendación.
    metodo_riego_sugerido_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.metodo_riego.id"), nullable=True)
    motivo_metodo_riego = db.Column(db.String(200), nullable=True)
    # Qué separación entre cintas pide su marco de siembra: una cinta por
    # hilera. Es lo que se le PROPONE a quien todavía no tiene riego y por
    # tanto no puede medir nada.
    separacion_cintas_sugerida_m = db.Column(db.Numeric(5, 3), nullable=True)
    marco_siembra_nota = db.Column(db.String(200), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    # Papelera. `activo` y `deleted_at` NO son lo mismo y por eso son dos
    # columnas: desactivar lo saca del selector pero lo deja a la vista de
    # quien administra; eliminar lo manda a la papelera, de donde solo se
    # sale restaurando o para siempre.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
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
            # `activo` faltaba, y la UI lo lee para pintar el estado: sin él
            # todos los cultivos salían marcados como inactivos.
            "activo": self.activo,
            # Qué método le conviene y por qué. Solo alimenta el aviso —no
            # decide nada— y va en NULL para lo que no se sepa, que es
            # mejor que inventar una recomendación agronómica.
            "metodo_riego_sugerido_id": self.metodo_riego_sugerido_id,
            "motivo_metodo_riego": self.motivo_metodo_riego,
            # Lo que se le PROPONE a quien todavía no tiene riego: una cinta
            # por hilera, y la hilera la fija el marco de siembra.
            "separacion_cintas_sugerida_m": _num(self.separacion_cintas_sugerida_m),
            "marco_siembra_nota": self.marco_siembra_nota,
            "kc_final": float(self.kc_final) if self.kc_final else None,
            "ciclo_dias": self.ciclo_dias,
            "dias_inicial": self.dias_inicial,
            "dias_desarrollo": self.dias_desarrollo,
            "dias_media": self.dias_media,
            "dias_final": self.dias_final,
            "color": self.color,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
        }

    def __repr__(self):
        return f"<Cultivo {self.clave}>"


# ─────────────────────────────────────────────────────────────
# parcelas.metodo_riego
# ─────────────────────────────────────────────────────────────

class MetodoRiego(db.Model):
    """Técnica de aplicación de agua (goteo, aspersión, ...) — DISTINTO de
    `Parcela.ciclo_riego` (que es el régimen temporal/continuo del ciclo,
    no la técnica). Antes vivía hardcodeado en el frontend
    (`RIEGOS` en NuevaParcelaModal.jsx), sin ningún valor de eficiencia
    asociado.
    """
    __tablename__ = "metodo_riego"
    __table_args__ = ({"schema": "parcelas"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    # Fracción del agua aplicada que de verdad aprovecha el cultivo (0-1) —
    # "cuánto se aprovecha", el dato que hoy no existe en ningún lado.
    aprovechamiento = db.Column(db.Numeric(3, 2), nullable=True)
    # Presión de trabajo del emisor, en metros de columna de agua: lo que
    # hay que sumarle a la profundidad del pozo para que gotero o aspersor
    # funcionen. Vivía en calculos/engine.py::_PRESION_RIEGO, o sea que la
    # mitad de la caracterización del método estaba en la base y la otra
    # mitad en el código — y no coincidían.
    presion_m = db.Column(db.Numeric(5, 2), nullable=True)
    # ── El desglose de esa presión ───────────────────────────────────────
    # `presion_m` era un solo número y para goteo decía 10.00 m. Medido en
    # el caso de Valladolid, la presión del riego es el 50 % de la carga
    # dinámica total: pesa más que el pozo. Y un número solo no dejaba
    # discutirlo — no se sabía si eran el gotero, el filtro o el conjunto.
    presion_emisor_m = db.Column(db.Numeric(5, 2), nullable=True)
    perdida_filtrado_m = db.Column(db.Numeric(5, 2), nullable=True)
    perdida_distribucion_m = db.Column(db.Numeric(5, 2), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)
    # Papelera. `activo` y `deleted_at` NO son lo mismo y por eso son dos
    # columnas: desactivar lo saca del selector pero lo deja a la vista de
    # quien administra; eliminar lo manda a la papelera, de donde solo se
    # sale restaurando o para siempre.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True, index=True)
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
            "aprovechamiento": float(self.aprovechamiento) if self.aprovechamiento is not None else None,
            "presion_m": float(self.presion_m) if self.presion_m is not None else None,
            "presion_emisor_m": _num(self.presion_emisor_m),
            "perdida_filtrado_m": _num(self.perdida_filtrado_m),
            "perdida_distribucion_m": _num(self.perdida_distribucion_m),
            "activo": self.activo,
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
        }

    def __repr__(self):
        return f"<MetodoRiego {self.clave}>"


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
            "estado_parcela IN ('borrador','activo','evaluacion','inactivo')",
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
    # SIN `metodo_riego_id`. La técnica de riego es del MECATE, por el
    # cultivo que lleva pintado (`ParcelaCultivo.metodo_riego_id`): una
    # parcela es geometría, una delimitación del terreno, y no siembra nada
    # por sí misma, así que no puede tener un método. La columna existió
    # como atajo de "regar todos los cultivos igual" y acabó compitiendo
    # con el reparto real: una parcela con el atajo viejo en 'goteo' y sus
    # mecates en aspersión se calculaba como goteo. Ver la migración que la
    # quita y `desde_parcela._metodo_de`.
    #
    # `ciclo_riego`, abajo, es otra cosa (régimen temporal/continuo) y se
    # queda.
    ciclo_riego = db.Column(db.String(20), nullable=True)
    # Desde cuándo contar el ciclo del cultivo. Con ella y las duraciones
    # de `Cultivo`, el Kc deja de ser el medio los doce meses y sigue la
    # curva de FAO-56. Nula a propósito en lo ya trazado: sin fecha, el
    # cálculo se comporta como siempre y nada cambia por un despliegue.
    fecha_siembra = db.Column(db.Date, nullable=True)
    # ── Qué se persigue al regar ────────────────────────────────────────
    # Reponer todo el déficit del cultivo y dar un riego de auxilio para
    # que no se muera en la sequía son dos objetivos distintos, con dos
    # sistemas distintos detrás. El cálculo hacía siempre el primero sin
    # decirlo; es la diferencia que quedaba con el informe de Valladolid
    # después de normalizar todo lo demás.
    criterio_riego = db.Column(db.String(20), nullable=False,
                               default="reposicion_total",
                               server_default="reposicion_total")
    # Solo aplica con criterio 'auxilio'.
    # Qué parte del déficit se repone A PROPÓSITO. Es manejo, no física:
    # la fracción MOJADA (que sale de la geometría de abajo) siempre
    # aplica en goteo y se multiplica con esta.
    fraccion_auxilio = db.Column(db.Numeric(3, 2), nullable=True)
    # Geometría del goteo. Con las dos, la fracción MOJADA se calcula en vez
    # de teclearse — ver calculos/desde_parcela.py::fraccion_mojada.
    separacion_cintas_m = db.Column(db.Numeric(5, 3), nullable=True)
    ancho_mojado_m = db.Column(db.Numeric(5, 3), nullable=True)
    # El suelo de la parcela. De él sale el ancho de banda húmeda SUGERIDO
    # cuando no hay medida: quien todavía no tiene riego no puede medir la
    # banda de un sistema que no existe, pero sí sabe si su tierra encharca.
    textura_suelo_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.textura_suelo.id"), nullable=True)
    # Separación de cintas de RESPALDO, cuando ni el cultivo sugiere una
    # (`Cultivo.separacion_cintas_sugerida_m`) ni hay medida a mano
    # (`separacion_cintas_m`, abajo). Mismo criterio que `textura_suelo_id`.
    separacion_preset_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.separacion_cinta_preset.id"), nullable=True)
    # ── La conducción de ESTA parcela ───────────────────────────────────
    # Darcy-Weisbach calculaba todas con los mismos 24 m de 2" y una "Te",
    # que son los de la instalación de Valladolid porque es la única
    # medida. Una parcela con 300 m de manguera salía con la pérdida de
    # una de 24. Sin llenar, se siguen usando esos valores por omisión y
    # la propuesta lo dice.
    longitud_tuberia_m = db.Column(db.Numeric(7, 2), nullable=True)
    diametro_tuberia_pulg = db.Column(db.Numeric(4, 2), nullable=True)
    # {"te": 1, "codo_90": 2} — JSONB y no columnas de conteo: cada
    # instalación tiene los suyos y añadir un tipo no debe costar una
    # migración. Los factores K viven en calculos.accesorio_k.
    accesorios = db.Column(JSONB, nullable=True)
    # Accesorios de RESPALDO cuando nadie los listó a mano en `accesorios`.
    # Mismo criterio que `separacion_preset_id`: el preset no manda sobre
    # el dato real, solo evita caer al supuesto fijo de siempre.
    accesorios_preset_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.accesorios_preset.id"), nullable=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=True
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=True
    )
    geom = db.Column(Geometry(geometry_type="POLYGON", srid=4326), nullable=False)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    # Dónde está la boca del pozo: el ancla de los sprites del equipo
    # (bomba, controlador, arreglo, estructura). Va aparte de `pozo_id`
    # porque el pozo puede no estar en el catálogo y aun así hay que
    # saber en qué punto del terreno se para el sistema. NULL = no se ha
    # marcado, y entonces el trazado dibuja los emisores pero no el
    # equipo, en vez de suponer el centroide y colocarlo donde no está.
    punto_equipo = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    # Rumbo del bloque de equipo (bomba→controlador→arreglo), en grados
    # desde el norte y sentido horario (0=Norte, 90=Este, 180=Sur,
    # 270=Oeste) — la convención de una brújula. NULL = automático:
    # `trazado.py::sprites_equipo` calcula la salida más corta del trazo
    # (`_direccion_hacia_fuera`), que da un ángulo recto en el eje LOCAL
    # del bloque pero casi nunca alineado con el norte del mapa, así que
    # en pantalla se ve diagonal aunque sea ortogonal por dentro. Este
    # campo deja fijarlo a mano a uno de los ocho rumbos ("|"/"_"/diagonal
    # en el asistente), para que el bloque quede alineado con el mapa que
    # el agricultor está mirando.
    orientacion_equipo_grados = db.Column(db.Numeric(5, 1), nullable=True)
    # ── El tendido de la conducción, tal como lo trazó la interfaz ───────
    #
    # `{"tramos": [[[lng, lat], ...], ...], "longitud_m", "codos", "bloques"}`.
    # Lo calcula el paso "Marca tu pozo" mientras se arrastra el marcador
    # (utils/redConduccion.js) porque esperar al servidor en cada movimiento
    # no da esa respuesta; aquí se guarda para que el motor dimensione con EL
    # MISMO tendido que el agricultor vio, no con uno recalculado que podría
    # diferir en unos metros y cambiar la bomba.
    #
    # NO se acepta a ciegas: `gis/routes.py` comprueba la forma, que el largo
    # declarado cuadre con la geometría y que ningún tramo cruce un mecate
    # sembrado. Ver `_validar_red_conduccion` allí.
    red_conduccion = db.Column(JSONB, nullable=True)
    area_m2 = db.Column(db.Numeric(12, 2), nullable=True)
    perimetro_m = db.Column(db.Numeric(10, 2), nullable=True)
    # 'borrador': parcela trazada, sin ProyectoDimensionamiento todavía —
    # nace así (ver gis/routes.py::crear_parcela). Es el mismo concepto que
    # `estadoProyecto: 'Borrador'` que el frontend guardaba suelto.
    estado_parcela = db.Column(db.String(20), nullable=False, default="borrador")
    # `distancia_pozo_m` y `altura_bombeo_m` vivieron aquí y se fueron:
    # ninguna de las dos entraba al cálculo. La distancia real del pozo a
    # la parcela se mide de la geometría (`desde_parcela::
    # _longitud_conduccion_real`, con `punto_equipo`), y la carga que la
    # bomba tiene que vencer es la CDT que calcula el motor, no una altura
    # tecleada. Estaban vacías en todas las parcelas.
    pozo_id = db.Column(
        db.BigInteger, db.ForeignKey("gis.pozo.id"), nullable=True
    )
    # Metadata de reconstrucción visual de la rejilla de mecates — NO es
    # dato de negocio (a diferencia de `celdas`/`ParcelaCelda`, que sí
    # tienen geometría y cultivo real): solo qué mecates se partieron a
    # mano en el pintor (frontend/src/utils/rejillaMecates.js). El ancla de
    # la rejilla no hace falta guardarla aparte — es el primer vértice de
    # `geom`.
    rejilla_meta = db.Column(JSONB, nullable=True)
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
    textura_suelo = db.relationship("TexturaSuelo")
    separacion_preset = db.relationship("SeparacionCintaPreset")
    accesorios_preset = db.relationship("AccesoriosPreset")
    estado = db.relationship("Estado", foreign_keys=[estado_id])
    municipio = db.relationship("Municipio", foreign_keys=[municipio_id])
    pozo = db.relationship("Pozo", foreign_keys=[pozo_id])
    # Vacío en el caso normal: la milpa lleva un solo sistema de cintas.
    overrides_cultivo = db.relationship(
        "ParcelaCultivo", cascade="all, delete-orphan", lazy="selectin")
    celdas = db.relationship(
        "ParcelaCelda", back_populates="parcela",
        cascade="all, delete-orphan",
    )

    def _centroide_lnglat(self) -> list[float] | None:
        """[lng, lat] del centroide — lo necesita el frontend para el
        mini-mapa de cada tarjeta (MecateCard.jsx::parcela.coords)."""
        if not self.centroide:
            return None
        from geoalchemy2.shape import to_shape
        punto = to_shape(self.centroide)
        return [punto.x, punto.y]

    def _vertices_lnglat(self) -> list:
        """Anillo exterior del polígono, abierto (sin el punto de cierre
        repetido) — mismo formato que `vertices` en el frontend
        (MapPage.jsx). Hace falta para "Editar parcela": sin esto no había
        forma de recuperar el trazo original, solo el centroide."""
        from geoalchemy2.shape import to_shape
        poligono = to_shape(self.geom)
        coords = list(poligono.exterior.coords)
        # El anillo de Shapely repite el primer punto al final para cerrar
        # — se quita, porque `vertices[0]` es el ancla de la rejilla de
        # mecates (utils/rejillaMecates.js) y duplicarlo la desalinearía.
        if len(coords) > 1 and coords[0] == coords[-1]:
            coords = coords[:-1]
        return [[x, y] for x, y in coords]

    def _punto_equipo_lnglat(self):
        """[lng, lat] o None. Mismo formato que `centroide`.

        Tolera que el atributo sea todavía la cadena EWKT —recién asignado
        y antes del refresco— en vez de reventar: se sirve en cada GET de
        la lista y no puede tumbarla por una escritura a medio camino.
        """
        if self.punto_equipo is None:
            return None
        from geoalchemy2.shape import to_shape
        try:
            p = to_shape(self.punto_equipo)
        except Exception:
            return None
        return [p.x, p.y]

    def to_dict(self, incluir_celdas: bool = False, incluir_esquinas: bool = False) -> dict:
        data = {
            "id": self.id,
            "uuid": str(self.uuid),
            "usuario_id": self.usuario_id,
            "nombre": self.nombre,
            "cultivo_id": self.cultivo_id,
            "cultivo": self.cultivo.nombre if self.cultivo else None,
            "ciclo_riego": self.ciclo_riego,
            "fecha_siembra": self.fecha_siembra.isoformat() if self.fecha_siembra else None,
            "criterio_riego": self.criterio_riego,
            "fraccion_auxilio": _num(self.fraccion_auxilio),
            "separacion_cintas_m": _num(self.separacion_cintas_m),
            "ancho_mojado_m": _num(self.ancho_mojado_m),
            "textura_suelo_id": self.textura_suelo_id,
            "separacion_preset_id": self.separacion_preset_id,
            "separacion_preset": self.separacion_preset.nombre if self.separacion_preset else None,
            "textura_suelo": self.textura_suelo.nombre if self.textura_suelo else None,
            "longitud_tuberia_m": _num(self.longitud_tuberia_m),
            "diametro_tuberia_pulg": _num(self.diametro_tuberia_pulg),
            "accesorios": self.accesorios,
            "accesorios_preset_id": self.accesorios_preset_id,
            "accesorios_preset": (self.accesorios_preset.nombre
                                  if self.accesorios_preset else None),
            "estado_id": self.estado_id,
            "municipio_id": self.municipio_id,
            "municipio": self.municipio.nomgeo if self.municipio else None,
            "centroide": self._centroide_lnglat(),
            "punto_equipo": self._punto_equipo_lnglat(),
            "orientacion_equipo_grados": (
                float(self.orientacion_equipo_grados)
                if self.orientacion_equipo_grados is not None else None),
            "vertices": self._vertices_lnglat(),
            "area_m2": float(self.area_m2) if self.area_m2 else None,
            "perimetro_m": float(self.perimetro_m) if self.perimetro_m else None,
            "estado_parcela": self.estado_parcela,
            "rejilla_meta": self.rejilla_meta,
            "red_conduccion": self.red_conduccion,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
        }
        # Vacío en el caso normal. Se manda siempre porque la pantalla de
        # riego necesita saber si hay override para pintarlo distinto, y
        # son a lo sumo tres filas.
        # El reparto de cultivos con su superficie, tal como lo ve el
        # motor. Va desde el backend y NO se deriva en el cliente: una
        # segunda agregación sobre `celdas` puede divergir de esta, y ya
        # pasó una vez (el `kcPonderado` del frontend pisaba el reparto
        # del backend y seis fases quedaban invisibles).
        data["reparto"] = _reparto_serializable(self)
        data["overrides_cultivo"] = {
            str(o.cultivo_id): o.to_dict() for o in self.overrides_cultivo
        }
        if incluir_celdas:
            data["celdas"] = {
                c.clave_celda: c.to_dict(incluir_esquinas=incluir_esquinas)
                for c in self.celdas
            }
        return data

    def __repr__(self):
        return f"<Parcela {self.nombre}>"


# ─────────────────────────────────────────────────────────────
# parcelas.parcela_celda
# ─────────────────────────────────────────────────────────────

class ParcelaCelda(db.Model):
    """Reparto de cultivo por mecate (20×20 m, o micromecate si el usuario
    lo partió a mano en el pintor). `geom`/`area_m2` son el polígono real
    de ESTA celda —no un cuadro asumido de 400 m²—: los mecates que tocan
    el borde de la parcela quedan más chicos (ver
    frontend/src/utils/rejillaMecates.js::microceldasBorde), así que el
    área real importa para el balance hídrico por cultivo.
    """
    __tablename__ = "parcela_celda"
    __table_args__ = (
        db.UniqueConstraint("parcela_id", "clave_celda", name="uq_parcela_celda_clave"),
        db.Index("ix_parcela_celda_parcela_id", "parcela_id"),
        db.Index("ix_parcela_celda_cultivo_id", "cultivo_id"),
        db.Index("ix_parcela_celda_geom", "geom", postgresql_using="gist"),
        {"schema": "parcelas"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    parcela_id = db.Column(
        db.BigInteger,
        db.ForeignKey("parcelas.parcela.id", ondelete="CASCADE"),
        nullable=False,
    )
    # Clave tal cual la genera rejillaMecates.js ("col,fila" para un mecate
    # entero; para micromecates, un sufijo por cada partición manual que se
    # le aplicó: ":0".."3" en cuadrantes, ":h0"/":h1" o ":v0"/":v1" a la
    # mitad, ":h0".."h3" o ":v0".."v3" en 4 franjas — ver PRESETS_PARTICION
    # y subdividirCelda() ahí) — opaca para el backend, solo se usa para
    # emparejar con el frontend.
    clave_celda = db.Column(db.String(40), nullable=False)
    # NULL = mecate marcado "sin usar" (no consume agua, pero sí cuenta
    # para la superficie de la parcela).
    cultivo_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.cultivo.id"), nullable=True
    )
    # `spatial_index=False`: el índice GiST ya está declarado a mano arriba
    # (`ix_parcela_celda_geom`, en `__table_args__`) — sin esto, GeoAlchemy2
    # asume que quiere crear TAMBIÉN su propio índice automático
    # (`idx_parcela_celda_geom`), duplicado del mismo dato. La migración que
    # creó esta tabla ya lo excluyó a mano; esto hace que el modelo
    # coincida con lo que de verdad hay en la base, para que un futuro
    # `flask db migrate` no lo vuelva a proponer.
    geom = db.Column(Geometry(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=False)
    area_m2 = db.Column(db.Numeric(10, 2), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    parcela = db.relationship("Parcela", back_populates="celdas")
    cultivo = db.relationship("Cultivo")

    def to_dict(self, incluir_esquinas: bool = False) -> dict:
        data = {
            "cultivo_id": self.cultivo_id,
            "area_m2": float(self.area_m2) if self.area_m2 is not None else None,
        }
        if incluir_esquinas:
            from geoalchemy2.shape import to_shape
            data["esquinas"] = list(to_shape(self.geom).exterior.coords)
        return data

    def __repr__(self):
        return f"<ParcelaCelda {self.clave_celda} parcela={self.parcela_id}>"


# ─────────────────────────────────────────────────────────────
# parcelas.parcela_cultivo — lo que se sale de la norma
# ─────────────────────────────────────────────────────────────

def _reparto_serializable(parcela) -> list[dict]:
    """Los cultivos de la parcela con su superficie, para la pantalla.

    Import perezoso: `calculos.reparto` importa de aquí, así que hacerlo
    arriba cerraría el círculo.
    """
    from app.calculos.reparto import reparto_por_cultivo
    return [
        {
            "cultivo_id": c.cultivo_id,
            "clave": c.clave,
            "nombre": c.nombre,
            "area_ha": c.area_ha,
            "metodo_riego_id": c.metodo_riego_id,
            "metodo_riego": c.metodo_riego_clave,
            "metodo_sugerido": c.metodo_sugerido_clave,
            "motivo_metodo": c.motivo_metodo,
        }
        for c in reparto_por_cultivo(parcela)
    ]


class TexturaSuelo(db.Model):
    """Cómo reparte el agua el suelo — para proponer el ancho de banda húmeda.

    El ancho de la banda húmeda no es del cultivo ni del emisor: es del
    SUELO. En uno arenoso el agua baja casi recta y moja una franja
    estrecha; en uno arcilloso se extiende de lado. Por eso vive aquí y no
    en `cultivo`.

    `como_se_reconoce` es la columna que hace esto usable: un agricultor
    sabe si su tierra encharca o se le va el agua, pero no va a saber si es
    "franco-arcilloso". La pregunta tiene que estar en sus términos.
    """
    __tablename__ = "textura_suelo"
    __table_args__ = {"schema": "parcelas"}

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    como_se_reconoce = db.Column(db.String(300), nullable=True)
    ancho_mojado_m = db.Column(db.Numeric(5, 3), nullable=False)
    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "ancho_mojado_m": _num(self.ancho_mojado_m),
        }


class SeparacionCintaPreset(db.Model):
    """De cuánto en cuánto va la cinta de goteo, cuando nadie la midió NI
    el cultivo trae una sugerida (`Cultivo.separacion_cintas_sugerida_m`).

    Antes ese caso caía siempre a un `0.75` fijo
    (`parametros.separacion_cintas_defecto_m`), sin ninguna opción — un
    solo número para cualquier siembra, cualquier textura de suelo.
    Mismo patrón que `TexturaSuelo`: presets en lenguaje llano, con la
    opción de medir a mano siempre disponible por encima (ver
    `RiegoMedidoPanel.jsx`/`ParcelaCultivo.separacion_cintas_m`) — esto
    es solo el ÚLTIMO respaldo, no una fuente por encima del cultivo o de
    la medida real.
    """
    __tablename__ = "separacion_cinta_preset"
    __table_args__ = {"schema": "parcelas"}

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    como_se_reconoce = db.Column(db.String(300), nullable=True)
    separacion_m = db.Column(db.Numeric(5, 3), nullable=False)
    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "separacion_m": _num(self.separacion_m),
        }


class AccesoriosPreset(db.Model):
    """Qué lleva la tubería en el camino del pozo a la parcela.

    Tés, codos y válvulas frenan el agua, y ese freno entra en la CDT que
    la bomba tiene que vencer (`engine.py::perdidas_por_friccion`, con los
    K de `data/riego.py::FACTOR_K`). No los da ningún catálogo: dependen
    de cómo se tienda la manguera en ESE terreno, así que hay que
    suponerlos.

    Antes se suponía `{"te": 1}` para cualquier instalación
    (`ACCESORIOS_DEFECTO`), y eso se queda corto: una línea bombeada lleva
    casi siempre un check para que la bomba no se descebe y una válvula
    para poder cerrarla. Suponer de menos baja la CDT, y una CDT baja
    elige una bomba que no alcanza.

    Mismo patrón que `TexturaSuelo` y `SeparacionCintaPreset`: opciones en
    lenguaje llano, preguntando por lo que el agricultor sí sabe (si la
    tubería va derecha o da vueltas) y no por el conteo de piezas. Las
    cantidades son estimaciones de instalación típica, y por eso la tabla
    se administra desde Flask-Admin: quien conozca el tendido real de la
    zona las corrige sin tocar código.
    """
    __tablename__ = "accesorios_preset"
    __table_args__ = {"schema": "parcelas"}

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    como_se_reconoce = db.Column(db.String(300), nullable=True)
    # {tipo: cantidad}. Los tipos válidos son las claves de
    # `calculos.accesorio_k` (tabla, no la constante `FACTOR_K` de
    # `data/riego.py`, que solo es el respaldo si la tabla no se puede
    # leer: la de BD tiene más, `filtro_malla` y `reduccion` entre ellas).
    # Mismo formato que `Parcela.accesorios`, para que uno pueda sustituir
    # al otro sin traducción.
    accesorios = db.Column(JSONB, nullable=False)
    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "accesorios": self.accesorios,
        }


class ParcelaCultivo(db.Model):
    """Override por cultivo de lo que normalmente es de la parcela entera.

    La milpa maya se siembra de una vez y con un solo sistema de cintas,
    así que lo normal es que esta tabla esté VACÍA y todo se herede de la
    parcela. Existe para lo que sí pasa a veces: un bloque de maíz con
    cintas cada 0.75 m y otro de calabaza cada 1.20, o una resiembra
    escalonada.

    Todo nullable y fila ausente = hereda. Nada aquí puede cambiar el
    comportamiento de una parcela que no tenga su fila.
    """
    __tablename__ = "parcela_cultivo"
    __table_args__ = (
        db.CheckConstraint(
            "separacion_cintas_m IS NULL OR "
            "(separacion_cintas_m > 0 AND separacion_cintas_m <= 20)",
            name="ck_parcela_cultivo_separacion"),
        db.CheckConstraint(
            "ancho_mojado_m IS NULL OR "
            "(ancho_mojado_m > 0 AND ancho_mojado_m <= 20)",
            name="ck_parcela_cultivo_ancho"),
        db.Index("ix_parcela_cultivo_parcela_id", "parcela_id"),
        {"schema": "parcelas"},
    )

    parcela_id = db.Column(
        db.BigInteger, db.ForeignKey("parcelas.parcela.id", ondelete="CASCADE"),
        primary_key=True)
    cultivo_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.cultivo.id"), primary_key=True)
    separacion_cintas_m = db.Column(db.Numeric(5, 3), nullable=True)
    ancho_mojado_m = db.Column(db.Numeric(5, 3), nullable=True)
    fecha_siembra = db.Column(db.Date, nullable=True)
    # Con qué se riega ESTE cultivo. NULL = el de la parcela, que es el
    # caso normal.
    #
    # Sigue siendo UN solo sistema: una bomba, un arreglo, una conducción.
    # Lo que cambia es que los sectores no pueden mezclar método —cada uno
    # riega en su turno— y así la bomba entrega la presión que toca sin
    # necesidad de reguladores. Ver `presion_del_reparto` en brain.py.
    metodo_riego_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.metodo_riego.id"), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc))

    cultivo = db.relationship("Cultivo")

    def to_dict(self) -> dict:
        return {
            "cultivo_id": self.cultivo_id,
            "cultivo": self.cultivo.nombre if self.cultivo else None,
            "separacion_cintas_m": _num(self.separacion_cintas_m),
            "ancho_mojado_m": _num(self.ancho_mojado_m),
            "fecha_siembra": (self.fecha_siembra.isoformat()
                              if self.fecha_siembra else None),
            "metodo_riego_id": self.metodo_riego_id,
        }
