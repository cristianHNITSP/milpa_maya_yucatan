import uuid as _uuid
from datetime import datetime, timezone

from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app import db
from app.data.riego import separacion_por_tierra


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
            "curva_kc": self.curva_kc(),
        }

    def curva_kc(self) -> dict:
        """La curva de Kc que usa el motor, para DIBUJARLA en la guía.

        `puntos`: los vértices `[día desde la siembra, Kc]` de la curva de
        FAO-56 (inicio, fin de la etapa inicial, de desarrollo, de la media
        y del ciclo), evaluados con `engine.kc_del_dia` — la misma función
        que dimensiona, así que lo que se ve es lo que se calcula.

        Con la misma condición del motor (`brain.py`/`engine.py`): las
        cuatro duraciones presentes y distintas de cero. Si falta alguna,
        `puntos` es None y `falta` dice cuáles: el motor usa entonces el Kc
        medio plano los doce meses, y eso tiene que verse, no pasar callado.
        """
        from app.calculos.desde_parcela import etapas_de
        from app.calculos.engine import kc_del_dia

        etapas = etapas_de(self)
        if etapas is None:
            return {"puntos": None, "falta": ["kc_medio"], "kc_plano": None}
        duraciones = ("dias_inicial", "dias_desarrollo", "dias_media", "dias_final")
        falta = [k for k in duraciones if not etapas.get(k)]
        if falta:
            return {"puntos": None, "falta": falta, "kc_plano": etapas["kc_medio"]}
        di, dd, dm, df = (int(etapas[k]) for k in duraciones)
        args = (etapas["kc_inicial"], etapas["kc_medio"], etapas["kc_final"], di, dd, dm, df)
        cortes = [0, di, di + dd, di + dd + dm]
        puntos = [[d, round(kc_del_dia(d, *args), 4)] for d in cortes]
        # El último vértice es el FIN del tramo final, que por definición
        # llega a kc_final (al día siguiente ya no hay planta: Kc 0).
        puntos.append([di + dd + dm + df, etapas["kc_final"]])
        return {"puntos": puntos, "falta": [], "kc_plano": None,
                "etapas": [di, dd, dm, df]}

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
    # CUÁNDO se siembra, como ventana (`TemporadaSiembra`). Nula = «no sé /
    # todo el año»: el Kc medio los doce meses, el peor caso, que es lo que
    # el cálculo hacía siempre. Una `fecha_siembra` exacta manda sobre esto.
    temporada_siembra_id = db.Column(
        db.Integer, db.ForeignKey("parcelas.temporada_siembra.id"), nullable=True)

    # ── El otro eje: de gotero a gotero, a lo largo de la manguera ──────
    #
    # Espejo exacto del par de arriba, y separado a propósito. Los dos ejes
    # alimentan cosas distintas —el de cintas va a la fracción mojada y a
    # los metros que se compran; el de goteros al caudal por metro, hoy
    # supuesto en 3.33 L/h·m (`data/riego.py::CAUDAL_CINTA`)— así que
    # guardarlos en el mismo campo con una bandera dejaría que una
    # respuesta a la pregunta equivocada rompiera las dos.
    separacion_goteros_m = db.Column(db.Numeric(5, 3), nullable=True)
    gotero_preset_id = db.Column(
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
    # ¿El pozo ya existía (True) o hay que perforarlo (False)? NULL = no se
    # dijo. Solo estadística y auditoría: NO entra al cálculo ni a la huella
    # de las propuestas (`por_zona._sin_derivados` lo quita).
    pozo_existente = db.Column(db.Boolean, nullable=True)
    # La zona eligió "Usar esta" en la tarjeta de aspersión a más presión:
    # se dimensiona con el punto ALTO de la ficha de cada aspersor (y los
    # `solo_alternativa`). Ver desde_parcela.py::calcular_escenario.
    aspersion_alta = db.Column(db.Boolean, nullable=False, default=False,
                               server_default="false")
    # La zona eligió "Usar aspersores pesados" (cañones): se dimensiona solo
    # con los `pesado` del catálogo. Manda sobre `aspersion_alta`.
    aspersion_pesada = db.Column(db.Boolean, nullable=False, default=False,
                                 server_default="false")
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

    def _textura_efectiva_dict(self):
        t, origen = self.textura_efectiva()
        return {"id": t.id, "clave": t.clave, "nombre": t.nombre, "origen": origen} if t else None

    def textura_efectiva(self):
        """`(TexturaSuelo | None, origen)`: la que ELIGIÓ quien la trazó
        (`'elegida'`), o si no dijo nada la que estima el mapa de suelos bajo
        el terreno (`'mapa'`, gis/suelo.py: automática, ~250 m). `(None, None)`
        si tampoco hay dato."""
        if self.textura_suelo is not None:
            return self.textura_suelo, "elegida"
        if self.geom is None:
            return None, None
        from geoalchemy2.shape import to_shape

        from app.gis.sitio import resumen_suelo
        resumen = resumen_suelo(to_shape(self.geom))
        if resumen and resumen.get("textura"):
            fila = TexturaSuelo.query.filter_by(clave=resumen["textura"], activo=True).first()
            if fila:
                return fila, "mapa"
        return None, None
    temporada_siembra = db.relationship("TemporadaSiembra")
    separacion_preset = db.relationship(
        "SeparacionCintaPreset", foreign_keys=[separacion_preset_id])
    gotero_preset = db.relationship(
        "SeparacionCintaPreset", foreign_keys=[gotero_preset_id])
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
    # Zona 2 en adelante — ver ParcelaZona y todas_las_zonas() más abajo.
    zonas_extra = db.relationship(
        "ParcelaZona", back_populates="parcela",
        cascade="all, delete-orphan", lazy="selectin",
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
            "temporada_siembra_id": self.temporada_siembra_id,
            "temporada_siembra": (self.temporada_siembra.nombre
                                  if self.temporada_siembra else None),
            "separacion_preset_id": self.separacion_preset_id,
            "separacion_preset": self.separacion_preset.nombre if self.separacion_preset else None,
            # La medida del preset, para decir "elegiste X, cada 50 cm".
            "separacion_preset_m": (_num(self.separacion_preset.separacion_m)
                                    if self.separacion_preset else None),
            "separacion_goteros_m": _num(self.separacion_goteros_m),
            "gotero_preset_id": self.gotero_preset_id,
            "gotero_preset": self.gotero_preset.nombre if self.gotero_preset else None,
            "gotero_preset_m": _num(self.gotero_preset.separacion_m) if self.gotero_preset else None,
            "textura_suelo": self.textura_suelo.nombre if self.textura_suelo else None,
            # Lo que de verdad se usa al calcular: la elegida o, sin elegir,
            # la del mapa de suelos (automática).
            "textura_efectiva": self._textura_efectiva_dict(),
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
            "aspersion_alta": self.aspersion_alta,
            "aspersion_pesada": self.aspersion_pesada,
            "pozo_existente": self.pozo_existente,
            "vertices": self._vertices_lnglat(),
            "area_m2": float(self.area_m2) if self.area_m2 else None,
            "perimetro_m": float(self.perimetro_m) if self.perimetro_m else None,
            "estado_parcela": self.estado_parcela,
            "rejilla_meta": self.rejilla_meta,
            "red_conduccion": self.red_conduccion,
            # Todas las zonas, la 1 incluida, en la MISMA forma — ver
            # ZonaVista.to_dict(). Con una sola zona (el caso normal hoy)
            # esto trae un elemento; el frontend la pinta igual como
            # "Zona 1" siempre visible, según lo pedido.
            "zonas": [z.to_dict() for z in self.todas_las_zonas()],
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

    def todas_las_zonas(self) -> list["ZonaVista"]:
        """La Zona 1 (esta misma parcela) + cada `ParcelaZona`, como una
        lista uniforme de `ZonaVista` — para que quien dimensiona/traza no
        tenga que tratar "las columnas de la parcela" y "las filas de
        parcela_zona" como dos casos distintos. Siempre trae al menos una
        (la 1), incluso en una parcela recién trazada sin pozo."""
        zonas = [ZonaVista(
            numero=1, punto_equipo=self.punto_equipo,
            orientacion_equipo_grados=self.orientacion_equipo_grados,
            red_conduccion=self.red_conduccion,
            red_borrada_en=None,
            fila_bd=None,
            parcela_id=self.id,
            aspersion_alta=self.aspersion_alta,
            aspersion_pesada=self.aspersion_pesada,
            pozo_existente=self.pozo_existente,
        )]
        for z in sorted(self.zonas_extra, key=lambda z: z.numero):
            zonas.append(ZonaVista(
                numero=z.numero, punto_equipo=z.punto_equipo,
                orientacion_equipo_grados=z.orientacion_equipo_grados,
                red_conduccion=z.red_conduccion,
                red_borrada_en=z.red_borrada_en,
                fila_bd=z,
                parcela_id=self.id,
                aspersion_alta=z.aspersion_alta,
                aspersion_pesada=z.aspersion_pesada,
                pozo_existente=z.pozo_existente,
            ))
        return zonas

    def podar_sin_tuberia(self) -> None:
        """Quita de cada red los mecates «sin tubería» que ya NO son de su
        zona.

        `sin_tuberia` es de la RED de una zona, pero los mecates cambian de
        zona (reparto automático, ajuste a mano, borrar una zona). Sin podar,
        la lista conservaba claves que ya eran de otra bomba: la pantalla
        avisaba «2 mecates de la Zona 1 se quedaron sin tubería» de mecates
        que la Zona 2 sí riega, y si alguno volvía a la 1 reaparecía sin
        tubería sin que nadie lo hubiera pedido. Se llama en cada escritura
        que mueve mecates de zona; `ZonaVista.celdas_sin_tuberia` filtra
        además al leer, por si una escritura vieja quedó sin podar.
        """
        claves_por_zona: dict[int, set[str]] = {}
        for clave, numero in db.session.query(
                ParcelaCelda.clave_celda, ParcelaCelda.zona_numero
        ).filter(ParcelaCelda.parcela_id == self.id):
            claves_por_zona.setdefault(int(numero or 1), set()).add(clave)

        def _podada(red, numero):
            if not isinstance(red, dict) or not red.get("sin_tuberia"):
                return None
            validas = [c for c in red["sin_tuberia"]
                       if c in claves_por_zona.get(numero, set())]
            if len(validas) == len(red["sin_tuberia"]):
                return None
            return {**red, "sin_tuberia": validas}

        nueva = _podada(self.red_conduccion, 1)
        if nueva is not None:
            self.red_conduccion = nueva
        for z in self.zonas_extra:
            nueva = _podada(z.red_conduccion, z.numero)
            if nueva is not None:
                z.red_conduccion = nueva


class ZonaVista:
    """Una zona ya resuelta —sea la 1 (columnas de `Parcela`) o una de
    `ParcelaZona`— con el MISMO contrato para quien la consume. `fila_bd` es
    `None` para la zona 1 (no tiene fila propia) o la instancia de
    `ParcelaZona` para las demás, por si hace falta escribir en ella."""

    def __init__(self, *, numero, punto_equipo, orientacion_equipo_grados,
                red_conduccion, red_borrada_en, fila_bd, parcela_id=None,
                aspersion_alta=False, aspersion_pesada=False, pozo_existente=None):
        self.numero = numero
        self.punto_equipo = punto_equipo
        self.orientacion_equipo_grados = orientacion_equipo_grados
        self.red_conduccion = red_conduccion
        self.red_borrada_en = red_borrada_en
        self.fila_bd = fila_bd
        self.parcela_id = parcela_id
        self.aspersion_alta = bool(aspersion_alta)
        self.aspersion_pesada = bool(aspersion_pesada)
        self.pozo_existente = pozo_existente

    def _claves_propias(self) -> set[str] | None:
        """Las `clave_celda` que hoy son de esta zona. `None` sin parcela
        (una `ZonaVista` armada a mano en una prueba)."""
        if self.parcela_id is None:
            return None
        return {c for (c,) in db.session.query(ParcelaCelda.clave_celda).filter(
            ParcelaCelda.parcela_id == self.parcela_id,
            ParcelaCelda.zona_numero == self.numero)}

    def punto_equipo_lnglat(self):
        if self.punto_equipo is None:
            return None
        from geoalchemy2.shape import to_shape
        try:
            p = to_shape(self.punto_equipo)
        except Exception:
            return None
        return [p.x, p.y]

    def celdas_sin_tuberia(self) -> set[str]:
        """`clave_celda` de los mecates a los que esta red NO llega, porque
        el agricultor quitó esa conexión a mano en el paso 4.

        Con dos bombas muy juntas el reparto automático es ambiguo por
        definición —ninguna distancia decide— así que tiene que haber una
        forma de mandar a mano. Un mecate de aquí no lo riega ESTA bomba, y
        por tanto su agua no entra en su dimensionado.

        Se guarda dentro de `red_conduccion` y no en el mecate porque es
        una propiedad de esta RED: el mismo mecate puede quedar fuera del
        alcance de un pozo y dentro del de otro.
        """
        marcadas = set((self.red_conduccion or {}).get("sin_tuberia") or ())
        if not marcadas:
            return marcadas
        # Solo las que SIGUEN siendo de esta zona: un mecate que pasó a otra
        # bomba ya no es "sin tubería" de esta. Ver `Parcela.podar_sin_tuberia`.
        propias = self._claves_propias()
        return marcadas if propias is None else marcadas & propias

    def to_dict(self) -> dict:
        red = self.red_conduccion
        if isinstance(red, dict) and red.get("sin_tuberia"):
            red = {**red, "sin_tuberia": sorted(self.celdas_sin_tuberia())}
        return {
            "numero": self.numero,
            "punto_equipo": self.punto_equipo_lnglat(),
            "orientacion_equipo_grados": (
                float(self.orientacion_equipo_grados)
                if self.orientacion_equipo_grados is not None else None),
            "red_conduccion": red,
            "red_borrada": self.red_borrada_en is not None,
            # Solo cuando se eligió: esto entra en la huella de las propuestas
            # guardadas (`por_zona.firma_de_instalacion`), y una clave nueva
            # SIEMPRE presente las daría a todas por desactualizadas sin que
            # nada hubiera cambiado.
            **({"aspersion_alta": True} if self.aspersion_alta else {}),
            **({"aspersion_pesada": True} if self.aspersion_pesada else {}),
            # Solo cuando se dijo. Va al frontend, NO al cálculo
            # (`por_zona._sin_derivados` lo quita de la huella).
            **({"pozo_existente": self.pozo_existente} if self.pozo_existente is not None else {}),
        }


# ─────────────────────────────────────────────────────────────
# parcelas.parcela_zona — Zona 2 en adelante (la 1 es la parcela misma)
# ─────────────────────────────────────────────────────────────

class ParcelaZona(db.Model):
    """Un pozo/bomba MÁS en la misma parcela, con su propia tubería.

    La Zona 1 nunca tiene fila aquí — son las columnas de siempre en
    `Parcela` (`punto_equipo`/`orientacion_equipo_grados`/`red_conduccion`),
    sin tocar: así ninguna parcela existente cambia con esta tabla. Desde
    la Zona 2 en adelante, cada una es una fila con las MISMAS tres
    columnas. Ver `Parcela.todas_las_zonas()`.
    """
    __tablename__ = "parcela_zona"
    __table_args__ = (
        db.CheckConstraint("numero >= 2", name="ck_parcela_zona_numero"),
        db.UniqueConstraint("parcela_id", "numero", name="uq_parcela_zona_numero"),
        db.Index("ix_parcela_zona_parcela_id", "parcela_id"),
        {"schema": "parcelas"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    parcela_id = db.Column(
        db.BigInteger, db.ForeignKey("parcelas.parcela.id", ondelete="CASCADE"),
        nullable=False,
    )
    numero = db.Column(db.SmallInteger, nullable=False)
    punto_equipo = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    orientacion_equipo_grados = db.Column(db.Numeric(5, 1), nullable=True)
    # ¿El pozo ya existía (True) o hay que perforarlo (False)? NULL = no se
    # dijo. Solo estadística y auditoría: NO entra al cálculo ni a la huella
    # de las propuestas (`por_zona._sin_derivados` lo quita).
    pozo_existente = db.Column(db.Boolean, nullable=True)
    red_conduccion = db.Column(JSONB, nullable=True)
    # Puesta = el agricultor borró la tubería de ESTA zona a mano; el
    # recálculo no se la vuelve a trazar sola (pedido explícito). Se limpia
    # sola en cuanto alguien pide "Volver a trazar la tubería" o mueve el
    # pozo de esta zona.
    red_borrada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # Igual que `Parcela.aspersion_alta` (la zona 1): la zona eligió "Usar esta" en la tarjeta de aspersión a más presión:
    # se dimensiona con el punto ALTO de la ficha de cada aspersor (y los
    # `solo_alternativa`). Ver desde_parcela.py::calcular_escenario.
    aspersion_alta = db.Column(db.Boolean, nullable=False, default=False,
                               server_default="false")
    # La zona eligió "Usar aspersores pesados" (cañones): se dimensiona solo
    # con los `pesado` del catálogo. Manda sobre `aspersion_alta`.
    aspersion_pesada = db.Column(db.Boolean, nullable=False, default=False,
                                 server_default="false")
    created_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    parcela = db.relationship("Parcela", back_populates="zonas_extra")

    def __repr__(self):
        return f"<ParcelaZona parcela={self.parcela_id} numero={self.numero}>"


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
    # A qué ZONA de riego pertenece este mecate — 1 por omisión: toda celda
    # que no declara otra cosa es de la Zona 1, que es la parcela misma (ver
    # ParcelaZona más abajo). Nunca NULL: una celda siempre es de alguna
    # zona, aunque la parcela solo tenga una.
    zona_numero = db.Column(db.SmallInteger, nullable=False, default=1,
                            server_default="1")
    # Se reasignó A MANO (arrastrando el mecate a otra zona en el paso 4).
    # La asignación automática por cercanía (trazado.py::asignar_zonas) NO
    # toca las celdas fijadas — es el "ajuste manual" pedido.
    zona_fijada = db.Column(db.Boolean, nullable=False, default=False,
                            server_default=db.text("false"))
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
            "zona_numero": self.zona_numero,
            # Si el agricultor movió ESTE mecate a mano. Se publica para
            # que la pantalla pueda distinguirlo de uno repartido solo —
            # sin esto el frontend no tenía forma de saber cuáles había
            # tocado, ni de devolverlos tal cual al guardar, así que el
            # ajuste manual no podía ni verse ni conservarse.
            "zona_fijada": bool(self.zona_fijada),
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


class TemporadaSiembra(db.Model):
    """Cuándo se siembra: una VENTANA de fechas, no un día.

    Sin ella el cálculo supone lo peor: el cultivo crecido y bebiendo al
    máximo justo en el mes más seco (Kc medio los doce meses). Con ella, el
    motor prueba cada fecha de la ventana con la curva de FAO-56 y se queda
    con la PEOR (`brain.dimensionar_proyecto`): quien siembra solo con las
    lluvias no paga una bomba para abril, y aun así su sistema aguanta la
    siembra más exigente de su temporada.

    La ventana puede cruzar el año (octubre a marzo): `fin` antes que
    `inicio` en el calendario quiere decir «del año siguiente».
    """
    __tablename__ = "temporada_siembra"
    __table_args__ = (
        db.CheckConstraint("inicio_mes BETWEEN 1 AND 12 AND fin_mes BETWEEN 1 AND 12",
                           name="ck_temporada_mes"),
        db.CheckConstraint("inicio_dia BETWEEN 1 AND 31 AND fin_dia BETWEEN 1 AND 31",
                           name="ck_temporada_dia"),
        {"schema": "parcelas"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    # En los términos del agricultor ("con las primeras lluvias").
    como_se_reconoce = db.Column(db.String(300), nullable=True)
    inicio_mes = db.Column(db.SmallInteger, nullable=False)
    inicio_dia = db.Column(db.SmallInteger, nullable=False)
    fin_mes = db.Column(db.SmallInteger, nullable=False)
    fin_dia = db.Column(db.SmallInteger, nullable=False)
    fuente = db.Column(db.String(400), nullable=True)
    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def ventana(self) -> dict:
        """Lo que el motor necesita (sin la base): ver `brain`."""
        return {
            "clave": self.clave,
            "nombre": self.nombre,
            "inicio": (self.inicio_mes, self.inicio_dia),
            "fin": (self.fin_mes, self.fin_dia),
        }

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "inicio": f"{self.inicio_mes:02d}-{self.inicio_dia:02d}",
            "fin": f"{self.fin_mes:02d}-{self.fin_dia:02d}",
            "fuente": self.fuente,
        }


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

    # De dónde salió `ancho_mojado_m`. NULLABLE y SIN valor por omisión a
    # propósito: hoy los tres anchos (0.45 / 0.75 / 1.10) no están anclados
    # a ninguna fuente citable, y un NULL es la marca honesta de eso.
    # Rellenarlo con "FAO-56" sin haberlo comprobado sería fabricar la
    # auditoría, que es peor que no tenerla.
    #
    # Importa más de lo que parece: este número es el numerador de la
    # fracción mojada, y de las 13 parcelas del sistema NINGUNA ha medido
    # su banda húmeda — o sea que hoy todo el goteo se dimensiona con
    # estos tres valores.
    fuente = db.Column(db.String(400), nullable=True)

    # El nombre maya y su equivalencia internacional, de la clasificación
    # publicada para todo el estado (Palma-López & Bautista 2019). Es lo
    # que hace que la pregunta y la referencia hablen el mismo idioma: el
    # agricultor piensa en kankab o en akalche, no en «franco-arcilloso»,
    # y la WRB es lo que permite citar el suelo fuera de la península.
    #
    # Ojo con lo que anclan y lo que no: la CLASIFICACIÓN, no el
    # `ancho_mojado_m`. Ver la migración `c1f7a5e230b6` para por qué ese
    # número sigue sin fuente y por qué no se le puso una prestada.
    nombre_maya = db.Column(db.String(60), nullable=True)
    equivalencia_wrb = db.Column(db.String(80), nullable=True)

    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "ancho_mojado_m": _num(self.ancho_mojado_m),
            # Cada cuánto conviene una cinta en esta tierra (lo usa el
            # cálculo cuando la separación no se mide ni se elige).
            "separacion_cintas_m": separacion_por_tierra(self.ancho_mojado_m),
            "nombre_maya": self.nombre_maya,
            "equivalencia_wrb": self.equivalencia_wrb,
            "fuente": self.fuente,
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
    __table_args__ = (
        db.CheckConstraint("eje IN ('entre_cintas', 'entre_goteros')",
                           name="ck_separacion_preset_eje"),
        {"schema": "parcelas"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(30), unique=True, nullable=False)
    nombre = db.Column(db.String(80), nullable=False)
    como_se_reconoce = db.Column(db.String(300), nullable=True)

    # QUÉ mide `separacion_m`, y esto no es etiquetado: es enrutamiento.
    #
    #   'entre_cintas'  — de una manguera a la siguiente. Va al denominador
    #                     de la fracción mojada Y a los metros de cinta que
    #                     hay que comprar.
    #   'entre_goteros' — de un gotero al siguiente A LO LARGO de la misma
    #                     manguera. Va al caudal por metro, que dimensiona
    #                     la bomba.
    #
    # Son magnitudes de órdenes distintos (0.30-3.00 m contra 0.10-1.00 m)
    # que alimentan consumidores distintos, y confundirlas rompe las dos
    # cosas a la vez: un 0.30 guardado como separación de cintas da una
    # fracción mojada de 1.0 —«se riega todo»— y 2.5 veces la cinta de más.
    # Por eso el eje es una columna y los dos ejes son campos separados en
    # la parcela, no un mismo campo con una bandera.
    eje = db.Column(db.String(20), nullable=False)

    separacion_m = db.Column(db.Numeric(5, 3), nullable=False)

    # Igual que en `TexturaSuelo`: de dónde sale el número, o NULL si no
    # se puede citar. Ver el comentario largo de allí.
    fuente = db.Column(db.String(400), nullable=True)

    orden = db.Column(db.SmallInteger, nullable=False, default=0)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "clave": self.clave,
            "nombre": self.nombre,
            "como_se_reconoce": self.como_se_reconoce,
            "eje": self.eje,
            "separacion_m": _num(self.separacion_m),
            "fuente": self.fuente,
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
        # El otro eje, con su propio rango: de gotero a gotero nunca pasa
        # de un metro. Un valor mayor aquí es casi siempre una separación
        # de CINTAS contestada a la pregunta equivocada.
        db.CheckConstraint(
            "separacion_goteros_m IS NULL OR "
            "(separacion_goteros_m > 0 AND separacion_goteros_m <= 1)",
            name="ck_parcela_cultivo_separacion_goteros"),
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
    # El eje de goteros, también por cultivo: un bloque de hortaliza puede
    # llevar cinta de goteros juntos y el maíz de al lado la común.
    separacion_goteros_m = db.Column(db.Numeric(5, 3), nullable=True)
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
