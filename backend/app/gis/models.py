from datetime import datetime, timezone

from geoalchemy2 import Geometry

from app import db


# ─────────────────────────────────────────────────────────────
# gis.pais
# ─────────────────────────────────────────────────────────────

class Pais(db.Model):
    __tablename__ = "pais"
    __table_args__ = (
        db.Index("ix_pais_geom", "geom", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    iso_alpha2 = db.Column(db.CHAR(2), unique=True, nullable=False)
    iso_alpha3 = db.Column(db.CHAR(3), unique=True, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)

    estados = db.relationship("Estado", back_populates="pais")

    def __repr__(self):
        return f"<Pais {self.iso_alpha2}>"


# ─────────────────────────────────────────────────────────────
# gis.estado
# ─────────────────────────────────────────────────────────────

class Estado(db.Model):
    __tablename__ = "estado"
    __table_args__ = (
        db.UniqueConstraint("pais_id", "cve_ent", name="uq_estado_pais_cve"),
        db.Index("ix_estado_nombre", "nombre"),
        db.Index("ix_estado_activo", "activo"),
        db.Index("ix_estado_geom", "geom", postgresql_using="gist"),
        db.Index("ix_estado_centroide", "centroide", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    pais_id = db.Column(
        db.Integer, db.ForeignKey("gis.pais.id"), nullable=False, default=1
    )
    cve_ent = db.Column(db.SmallInteger, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    abreviatura = db.Column(db.String(10), nullable=True)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    activo = db.Column(db.Boolean, nullable=False, default=True)

    pais = db.relationship("Pais", back_populates="estados")
    municipios = db.relationship("Municipio", back_populates="estado")

    def __repr__(self):
        return f"<Estado {self.nombre}>"


# ─────────────────────────────────────────────────────────────
# gis.municipio
# ─────────────────────────────────────────────────────────────

class Municipio(db.Model):
    __tablename__ = "municipio"
    __table_args__ = (
        db.Index("ix_municipio_estado_id", "estado_id"),
        db.Index("ix_municipio_cve_ent", "cve_ent"),
        db.Index("ix_municipio_nomgeo", "nomgeo"),
        db.Index("ix_municipio_geom", "geom", postgresql_using="gist"),
        db.Index("ix_municipio_centroide", "centroide", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=False
    )
    cvegeo = db.Column(db.String(10), unique=True, nullable=False)
    cve_ent = db.Column(db.SmallInteger, nullable=False)
    cve_mun = db.Column(db.SmallInteger, nullable=False)
    nomgeo = db.Column(db.String(150), nullable=False)
    geom = db.Column(Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True)
    centroide = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    area_km2 = db.Column(db.Numeric(10, 2), nullable=True)
    et0_anual = db.Column(db.Numeric(10, 2), nullable=True)  # ET0 acumulada anual (mm)

    estado = db.relationship("Estado", back_populates="municipios")

    def __repr__(self):
        return f"<Municipio {self.nomgeo}>"


# ─────────────────────────────────────────────────────────────
# gis.fuente_dato_climatico
# ─────────────────────────────────────────────────────────────

class FuenteDatoClimatico(db.Model):
    __tablename__ = "fuente_dato_climatico"
    __table_args__ = ({"schema": "gis"},)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(50), unique=True, nullable=False)
    nombre = db.Column(db.String(200), nullable=False)
    url = db.Column(db.String(500), nullable=True)
    resolucion_espacial = db.Column(db.String(50), nullable=True)
    fecha_descarga = db.Column(db.Date, nullable=True)
    version = db.Column(db.String(20), nullable=True)
    notas = db.Column(db.Text, nullable=True)

    def __repr__(self):
        return f"<FuenteDatoClimatico {self.clave}>"


# ─────────────────────────────────────────────────────────────
# gis.irradiacion_municipio
# ─────────────────────────────────────────────────────────────

class IrradiacionMunicipio(db.Model):
    __tablename__ = "irradiacion_municipio"
    __table_args__ = (
        db.UniqueConstraint(
            "municipio_id", "fuente_id", "anio", "mes",
            name="uq_irradiacion_mun_fuente_anio_mes",
        ),
        db.Index("ix_irradiacion_municipio_id", "municipio_id"),
        db.Index("ix_irradiacion_fuente_id", "fuente_id"),
        db.Index("ix_irradiacion_anio", "anio"),
        db.Index("ix_irradiacion_mes", "mes"),
        db.Index("ix_irradiacion_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=False
    )
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=False
    )
    anio = db.Column(db.SmallInteger, nullable=True)
    x = db.Column(db.Float, nullable=False)
    y = db.Column(db.Float, nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    mes = db.Column(db.SmallInteger, nullable=False)
    valor = db.Column(db.Numeric(5, 2), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")

    def __repr__(self):
        return f"<IrradiacionMunicipio mun={self.municipio_id} anio={self.anio} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# gis.evaporacion_municipio
# ─────────────────────────────────────────────────────────────

class EvaporacionMunicipio(db.Model):
    __tablename__ = "evaporacion_municipio"
    __table_args__ = (
        db.UniqueConstraint(
            "municipio_id", "fuente_id", "anio", "mes",
            name="uq_evaporacion_mun_fuente_anio_mes",
        ),
        db.Index("ix_evaporacion_municipio_id", "municipio_id"),
        db.Index("ix_evaporacion_fuente_id", "fuente_id"),
        db.Index("ix_evaporacion_anio", "anio"),
        db.Index("ix_evaporacion_mes", "mes"),
        db.Index("ix_evaporacion_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=False
    )
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=False
    )
    anio = db.Column(db.SmallInteger, nullable=True)
    x = db.Column(db.Float, nullable=False)
    y = db.Column(db.Float, nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    mes = db.Column(db.SmallInteger, nullable=False)
    valor = db.Column(db.Numeric(6, 1), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")

    def __repr__(self):
        return f"<EvaporacionMunicipio mun={self.municipio_id} anio={self.anio} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# gis.pozo
# ─────────────────────────────────────────────────────────────

class Pozo(db.Model):
    __tablename__ = "pozo"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('pozo_perforado','noria','cenote','manantial')",
            name="ck_pozo_tipo",
        ),
        db.Index("ix_pozo_estado_id", "estado_id"),
        db.Index("ix_pozo_municipio_id", "municipio_id"),
        db.Index("ix_pozo_tipo", "tipo"),
        db.Index("ix_pozo_activo", "activo"),
        db.Index("ix_pozo_localidad", "localidad"),
        db.Index("ix_pozo_ubicacion", "ubicacion", postgresql_using="gist"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=False
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=True
    )
    numero_externo = db.Column(db.String(50), nullable=True)
    localidad = db.Column(db.String(150), nullable=False)
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=False)
    tipo = db.Column(db.String(50), nullable=False)
    fuente_id = db.Column(
        db.Integer, db.ForeignKey("gis.fuente_dato_climatico.id"), nullable=True
    )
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

    estado = db.relationship("Estado")
    municipio = db.relationship("Municipio")
    fuente = db.relationship("FuenteDatoClimatico")
    mediciones = db.relationship("PozoMedicion", back_populates="pozo")

    def __repr__(self):
        return f"<Pozo {self.id} {self.tipo} {self.localidad}>"


# ─────────────────────────────────────────────────────────────
# gis.pozo_medicion
# ─────────────────────────────────────────────────────────────

class PozoMedicion(db.Model):
    __tablename__ = "pozo_medicion"
    __table_args__ = (
        db.UniqueConstraint("pozo_id", "fecha_medicion", name="uq_pozo_medicion"),
        db.Index("ix_pozo_medicion_pozo_id", "pozo_id"),
        db.Index("ix_pozo_medicion_fecha", "fecha_medicion"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    pozo_id = db.Column(
        db.BigInteger, db.ForeignKey("gis.pozo.id", ondelete="CASCADE"), nullable=False
    )
    fecha_medicion = db.Column(db.Date, nullable=False)
    nivel_estatico_m = db.Column(db.Numeric(6, 2), nullable=True)
    nivel_dinamico_m = db.Column(db.Numeric(6, 2), nullable=True)
    caudal_lps = db.Column(db.Numeric(8, 2), nullable=True)
    calidad_dato = db.Column(db.String(20), nullable=True)
    observaciones = db.Column(db.Text, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    pozo = db.relationship("Pozo", back_populates="mediciones")

    def __repr__(self):
        return f"<PozoMedicion pozo={self.pozo_id} fecha={self.fecha_medicion}>"


# ─────────────────────────────────────────────────────────────
# gis.historico_et0_municipio
# ─────────────────────────────────────────────────────────────

class HistoricoET0(db.Model):
    __tablename__ = "historico_et0_municipio"
    __table_args__ = (
        db.Index("ix_historico_et0_municipio_id", "municipio_id"),
        {"schema": "gis"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False
    )
    valor_et0_anual = db.Column(db.Numeric(10, 2), nullable=False)
    anio_referencia = db.Column(db.SmallInteger, nullable=False)
    configuracion_calculo = db.Column(db.JSON, nullable=True)  # Metadata de la fórmula
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    municipio = db.relationship("Municipio")

# ─────────────────────────────────────────────────────────────
# gis.precipitacion_chirps
# ─────────────────────────────────────────────────────────────

class PrecipitacionCHIRPS(db.Model):
    """Lluvia mensual de CHIRPS v2.0, por municipio.

    Tabla propia y no una columna más en la climatología por una razón
    práctica: CHIRPS se publica como rásteres globales mensuales de 14 MB,
    y la serie 2015-2024 son 1.7 GB. Bajarlos dentro de la tarea que ya
    llama a NASA y a ERA5 convertiría una ingesta de once minutos en otra
    cosa. Y es un dato que no cambia — es la climatología de una ventana
    fija — así que se carga una vez con `scripts/cargar_chirps.py` y la
    ingesta la lee de aquí.

    Por qué CHIRPS y no NASA POWER: POWER acierta tierra adentro (+2.0 %
    sobre 83 municipios) pero se va un +14.7 % en los 23 costeros, donde
    su celda mezcla mar y tierra. Medido también contra pluviómetros de
    NOAA, que dicen lo mismo y señalan el mismo municipio extremo. Ver
    `services/lluvia_observada.py`.

    Fuente: Funk, C. et al. (2015), *Scientific Data* 2:150066,
    doi:10.1038/sdata.2015.66. CHIRPS combina satélite infrarrojo con
    pluviómetros de superficie: no es un tercer satélite, es satélite
    corregido con estaciones.
    """
    __tablename__ = "precipitacion_chirps"
    __table_args__ = (
        db.UniqueConstraint("municipio_id", "mes", name="uq_chirps_municipio_mes"),
        db.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_chirps_mes"),
        db.Index("ix_chirps_municipio", "municipio_id"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False)
    mes = db.Column(db.SmallInteger, nullable=False)
    # TASA diaria, igual que el resto del motor. CHIRPS publica el total
    # del mes; la conversión se hace al cargar, con el calendario real.
    precipitacion_mm_dia = db.Column(db.Numeric(6, 3), nullable=False)
    anio_inicio = db.Column(db.SmallInteger, nullable=False)
    anio_fin = db.Column(db.SmallInteger, nullable=False)
    # Cuántos rásteres entraron de verdad en el promedio. Si un mes se
    # quedó corto, el número lo dice en vez de esconderlo en la media.
    meses_usados = db.Column(db.SmallInteger, nullable=False)

    municipio = db.relationship("Municipio")


# ─────────────────────────────────────────────────────────────
# gis.climatologia_et0_municipio
# ─────────────────────────────────────────────────────────────

class ClimatologiaET0(db.Model):
    __tablename__ = "climatologia_et0_municipio"
    __table_args__ = (
        db.UniqueConstraint("municipio_id", "mes", name="uq_climatologia_et0_mes"),
        db.Index("ix_climatologia_eto_municipio_id", "municipio_id"),
        {"schema": "gis"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False
    )
    mes = db.Column(db.SmallInteger, nullable=False)  # 1-12

    # ── TASAS DIARIAS, no totales del mes ────────────────────────────────
    #
    # Estas dos columnas se llamaban `valor` y `precipitacion` y guardaban
    # el total de un mes FICTICIO de 30 días: la ingesta multiplicaba la
    # tasa diaria por 30 y el motor volvía a dividir entre 30. Se
    # cancelaban —el dimensionamiento salía bien— pero el par vivía en dos
    # archivos sin nada que lo atara, y arreglar un solo lado dejaba
    # febrero 6.7 % corto. Medido: 7 de los 106 municipios tienen margen
    # suficientemente estrecho para que ese sesgo cambie cuál es su mes
    # crítico.
    #
    # Guardando la TASA, el calendario aparece una sola vez y solo donde
    # significa algo (`app.data.dias_del_mes`), y el nombre de la columna
    # dice lo que contiene. No es un detalle de estilo: este proyecto ya
    # tuvo un valor mensual guardado en una columna llamada `eto_mm_dia`,
    # y el documento acabó enseñando «ET0 171.25 mm/d» — más de cinco
    # metros de agua al mes.
    #
    # Tres decimales y no dos: al reescalar por 30, la segunda cifra
    # decimal del total mensual cae en la tercera de la tasa diaria.
    et0_mm_dia = db.Column(db.Numeric(6, 3), nullable=False)
    precipitacion_mm_dia = db.Column(db.Numeric(6, 3), nullable=True)

    # ── Los insumos con los que se calculó esa ET0 ───────────────────────
    #
    # Hasta aquí la tabla guardaba el RESULTADO y nada más, así que la
    # única forma de auditar un número era volver a llamar a la NASA y
    # confiar en que devolviera lo mismo. Guardando los insumos, cada fila
    # se puede recalcular a mano, y —lo que de verdad importa— las
    # anomalías quedan a la vista en la base: el viento de 0.01 m/s de
    # Valladolid (WS2M dentro del dosel, contra 1.23 m/s de WS10M) vivió un
    # año sin que nadie pudiera verlo, porque nunca se escribió.
    #
    # `viento_10m_ms` y `viento_2m_ms` se guardan LOS DOS a propósito: la
    # razón entre ambos es la que delata el dosel, y perder uno de los dos
    # es perder la evidencia.
    #
    # Nullable: las filas migradas de antes no tienen insumos, y un NULL
    # es la marca honesta de «esta fila no es auditable». Rellenarlos con
    # ceros o con promedios sería inventar la auditoría.
    t_max_c = db.Column(db.Numeric(5, 2), nullable=True)
    t_min_c = db.Column(db.Numeric(5, 2), nullable=True)
    t_media_c = db.Column(db.Numeric(5, 2), nullable=True)
    rh_pct = db.Column(db.Numeric(5, 2), nullable=True)
    viento_10m_ms = db.Column(db.Numeric(5, 3), nullable=True)
    viento_2m_ms = db.Column(db.Numeric(5, 3), nullable=True)

    # El viento de ERA5 (ECMWF), que es el que ENTRA en Penman-Monteith
    # desde el método v3. Los dos de NASA se conservan arriba, ya sin
    # usarse, por la misma razón por la que se guardaron: son la evidencia.
    #
    # Los tres juntos en un renglón cuentan la historia entera. Valladolid,
    # abril: WS2M 0.012 (viento DENTRO del dosel), WS10M 1.282 (la mitad de
    # lo que ve ERA5) y ERA5 ~2.7. Medido sobre 43 municipios y 10 años,
    # POWER da el viento un 52 % más bajo mientras temperatura, humedad y
    # radiación concuerdan dentro del 3 %. Ver `app/services/clima_era5.py`.
    viento_10m_era5_ms = db.Column(db.Numeric(5, 3), nullable=True)

    # Cuál de los dos se usó: 'era5' (lo normal) o 'nasa' (degradado,
    # cuando Open-Meteo no contestó). Por fila, mismo criterio que
    # `fuente_clima`: durante una re-ingesta conviven las dos clases.
    fuente_viento = db.Column(db.String(16), nullable=True)

    # De dónde salió la lluvia: 'chirps' (lo normal desde el método v5) o
    # 'nasa_power' (degradado, si el municipio no tiene CHIRPS cargado).
    # POWER acierta tierra adentro (+2.0 %) pero se va un +14.7 % en la
    # costa, donde su celda mezcla mar y tierra. Ver la migración
    # `d5b82e04c917` y `services/lluvia_observada.py`.
    fuente_lluvia = db.Column(db.String(16), nullable=True)

    rs_mj_m2_dia = db.Column(db.Numeric(6, 3), nullable=True)

    # La altitud REAL del municipio, del modelo digital de elevación que
    # ERA5 devuelve con cada respuesta. Entra en la presión atmosférica
    # (FAO-56 ec. 7). Iba clavada en 10 m para los 106; la península va de
    # 1 m en Progreso a ~200 en la sierrita de Ticul, y Valladolid está a
    # 24. Mueve 0.27 % de ET0 por cada 100 m — poco, pero es un supuesto
    # que sobra teniendo el dato.
    altitud_m = db.Column(db.Numeric(6, 1), nullable=True)

    # De qué endpoint salió la fila: "daily" (lo bueno), "climatology"
    # (degradado) o "migracion" (lo que ya estaba). Va en la fila y no en
    # una variable global porque durante una re-ingesta conviven las tres
    # clases, y la regla dura del proceso —una fila `daily` no se
    # sobrescribe con una `climatology`— necesita saberlo POR FILA.
    fuente_clima = db.Column(db.String(32), nullable=True)

    # La versión del método con el que se calculó. Es la puerta de la
    # re-ingesta: la tarea compara esto contra VERSION_CLIMATOLOGIA_ACTUAL
    # y vuelve a pedir los municipios que se quedaron atrás. Sin esta
    # columna, el filtro era «¿tiene fila de este año?», y con 2026 ya
    # completo, corregir la física no habría cambiado NADA hasta enero de
    # 2027 —desplegado y creyendo que sí.
    version_metodo = db.Column(db.SmallInteger, nullable=False, server_default="1")

    municipio = db.relationship("Municipio")

    def __repr__(self):
        return (f"<ClimatologiaET0 mun={self.municipio_id} mes={self.mes} "
                f"et0={self.et0_mm_dia} mm/d v{self.version_metodo}>")
