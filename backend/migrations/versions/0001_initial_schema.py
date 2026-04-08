"""Esquema inicial: gis, parcelas, catalogo, calculos, reportes, audit

Revision ID: 0001
Revises:
Create Date: 2026-04-06

Tablas (en orden de dependencia FK):
  Schemas no-public: gis, parcelas, catalogo, calculos, reportes, audit
  public: rol, permiso, rol_permiso, usuario, usuario_rol, sesion
  gis:    pais, estado, municipio, fuente_dato_climatico,
          irradiacion_municipio, evaporacion_municipio, pozo, pozo_medicion
  parcelas: cultivo, parcela
  catalogo: controlador, bomba, panel_solar, tuberia
  calculos: proyecto_dimensionamiento, resultado_calculo, dato_referencia_mensual
  reportes: reporte
  audit:    auditoria
"""
from alembic import op
import sqlalchemy as sa
import geoalchemy2

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    # ── Schemas ──────────────────────────────────────────────
    for schema in ("gis", "parcelas", "catalogo", "calculos", "reportes", "audit"):
        op.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")

    # Extensión PostGIS (idempotente)
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")

    # ── public.rol ───────────────────────────────────────────
    op.create_table(
        "rol",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(50), nullable=False),
        sa.Column("nombre", sa.String(100), nullable=False),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column("nivel", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("es_sistema", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
        sa.CheckConstraint("nivel BETWEEN 0 AND 100", name="ck_rol_nivel"),
    )
    op.create_index("ix_rol_nivel", "rol", ["nivel"])

    # ── public.permiso ────────────────────────────────────────
    op.create_table(
        "permiso",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(100), nullable=False),
        sa.Column("nombre", sa.String(150), nullable=False),
        sa.Column("modulo", sa.String(50), nullable=False),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
    )
    op.create_index("ix_permiso_modulo", "permiso", ["modulo"])

    # ── public.rol_permiso ────────────────────────────────────
    op.create_table(
        "rol_permiso",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("rol_id", sa.Integer(), nullable=False),
        sa.Column("permiso_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["rol_id"], ["rol.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["permiso_id"], ["permiso.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("rol_id", "permiso_id", name="uq_rol_permiso"),
    )
    op.create_index("ix_rol_permiso_rol_id", "rol_permiso", ["rol_id"])
    op.create_index("ix_rol_permiso_permiso_id", "rol_permiso", ["permiso_id"])

    # ── gis.pais ──────────────────────────────────────────────
    op.create_table(
        "pais",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("iso_alpha2", sa.CHAR(2), nullable=False),
        sa.Column("iso_alpha3", sa.CHAR(3), nullable=False),
        sa.Column("nombre", sa.String(100), nullable=False),
        sa.Column("geom", geoalchemy2.types.Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("iso_alpha2"),
        sa.UniqueConstraint("iso_alpha3"),
        schema="gis",
    )
    op.create_index("ix_pais_geom", "pais", ["geom"], schema="gis", postgresql_using="gist")

    # ── gis.estado ────────────────────────────────────────────
    op.create_table(
        "estado",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("pais_id", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("cve_ent", sa.SmallInteger(), nullable=False),
        sa.Column("nombre", sa.String(100), nullable=False),
        sa.Column("abreviatura", sa.String(10), nullable=True),
        sa.Column("geom", geoalchemy2.types.Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True),
        sa.Column("centroide", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["pais_id"], ["gis.pais.id"]),
        sa.UniqueConstraint("pais_id", "cve_ent", name="uq_estado_pais_cve"),
        schema="gis",
    )
    op.create_index("ix_estado_nombre", "estado", ["nombre"], schema="gis")
    op.create_index("ix_estado_activo", "estado", ["activo"], schema="gis")
    op.create_index("ix_estado_geom", "estado", ["geom"], schema="gis", postgresql_using="gist")
    op.create_index("ix_estado_centroide", "estado", ["centroide"], schema="gis", postgresql_using="gist")

    # ── gis.municipio ─────────────────────────────────────────
    op.create_table(
        "municipio",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("estado_id", sa.Integer(), nullable=False),
        sa.Column("cvegeo", sa.String(10), nullable=False),
        sa.Column("cve_ent", sa.SmallInteger(), nullable=False),
        sa.Column("cve_mun", sa.SmallInteger(), nullable=False),
        sa.Column("nomgeo", sa.String(150), nullable=False),
        sa.Column("geom", geoalchemy2.types.Geometry(geometry_type="MULTIPOLYGON", srid=4326), nullable=True),
        sa.Column("centroide", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("area_km2", sa.Numeric(10, 2), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("cvegeo"),
        sa.ForeignKeyConstraint(["estado_id"], ["gis.estado.id"]),
        schema="gis",
    )
    op.create_index("ix_municipio_estado_id", "municipio", ["estado_id"], schema="gis")
    op.create_index("ix_municipio_cve_ent", "municipio", ["cve_ent"], schema="gis")
    op.create_index("ix_municipio_nomgeo", "municipio", ["nomgeo"], schema="gis")
    op.create_index("ix_municipio_geom", "municipio", ["geom"], schema="gis", postgresql_using="gist")
    op.create_index("ix_municipio_centroide", "municipio", ["centroide"], schema="gis", postgresql_using="gist")

    # ── gis.fuente_dato_climatico ─────────────────────────────
    op.create_table(
        "fuente_dato_climatico",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(50), nullable=False),
        sa.Column("nombre", sa.String(200), nullable=False),
        sa.Column("url", sa.String(500), nullable=True),
        sa.Column("resolucion_espacial", sa.String(50), nullable=True),
        sa.Column("fecha_descarga", sa.Date(), nullable=True),
        sa.Column("version", sa.String(20), nullable=True),
        sa.Column("notas", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
        schema="gis",
    )

    # ── public.usuario ────────────────────────────────────────
    op.create_table(
        "usuario",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.dialects.postgresql.UUID(as_uuid=True), nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("username", sa.String(150), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("email_verificado", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("nombre", sa.String(150), nullable=True),
        sa.Column("apellido_paterno", sa.String(100), nullable=True),
        sa.Column("apellido_materno", sa.String(100), nullable=True),
        sa.Column("telefono", sa.String(20), nullable=True),
        sa.Column("organizacion", sa.String(200), nullable=True),
        sa.Column("pais_id", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("estado_id", sa.Integer(), nullable=True),
        sa.Column("municipio_id", sa.Integer(), nullable=True),
        sa.Column("ubicacion", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("avatar_url", sa.String(500), nullable=True),
        sa.Column("idioma", sa.String(10), nullable=False, server_default="'es-MX'"),
        sa.Column("zona_horaria", sa.String(50), nullable=False, server_default="'America/Merida'"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("bloqueado_hasta", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ultimo_login", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.UniqueConstraint("username"),
        sa.UniqueConstraint("email"),
        sa.ForeignKeyConstraint(["pais_id"], ["gis.pais.id"]),
        sa.ForeignKeyConstraint(["estado_id"], ["gis.estado.id"]),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"]),
    )
    op.create_index("ix_usuario_activo", "usuario", ["activo"])
    op.create_index("ix_usuario_deleted_at", "usuario", ["deleted_at"])
    op.create_index("ix_usuario_pais_id", "usuario", ["pais_id"])
    op.create_index("ix_usuario_estado_id", "usuario", ["estado_id"])
    op.create_index("ix_usuario_municipio_id", "usuario", ["municipio_id"])
    op.create_index("ix_usuario_ubicacion", "usuario", ["ubicacion"], postgresql_using="gist")

    # ── public.usuario_rol ────────────────────────────────────
    op.create_table(
        "usuario_rol",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("rol_id", sa.Integer(), nullable=False),
        sa.Column("estado_id", sa.Integer(), nullable=True),
        sa.Column("municipio_id", sa.Integer(), nullable=True),
        sa.Column("asignado_por", sa.BigInteger(), nullable=True),
        sa.Column("valido_desde", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("valido_hasta", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["rol_id"], ["rol.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["estado_id"], ["gis.estado.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["asignado_por"], ["usuario.id"], ondelete="SET NULL"),
        sa.UniqueConstraint("usuario_id", "rol_id", "estado_id", "municipio_id", name="uq_usuario_rol_ambito"),
    )
    op.create_index("ix_usuario_rol_usuario_id", "usuario_rol", ["usuario_id"])
    op.create_index("ix_usuario_rol_rol_id", "usuario_rol", ["rol_id"])
    op.create_index("ix_usuario_rol_estado_id", "usuario_rol", ["estado_id"])
    op.create_index("ix_usuario_rol_municipio_id", "usuario_rol", ["municipio_id"])

    # ── public.sesion ─────────────────────────────────────────
    op.create_table(
        "sesion",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("refresh_token_hash", sa.String(255), nullable=False),
        sa.Column("ip_origen", sa.dialects.postgresql.INET(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column("expira_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revocada", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("refresh_token_hash"),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_sesion_usuario_id", "sesion", ["usuario_id"])
    op.create_index("ix_sesion_expira_en", "sesion", ["expira_en"])

    # ── gis.irradiacion_municipio ─────────────────────────────
    op.create_table(
        "irradiacion_municipio",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("municipio_id", sa.Integer(), nullable=False),
        sa.Column("fuente_id", sa.Integer(), nullable=False),
        sa.Column("anio", sa.SmallInteger(), nullable=True),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("ubicacion", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("iene", sa.Numeric(5, 2), nullable=True),
        sa.Column("ifeb", sa.Numeric(5, 2), nullable=True),
        sa.Column("imar", sa.Numeric(5, 2), nullable=True),
        sa.Column("iabr", sa.Numeric(5, 2), nullable=True),
        sa.Column("imay", sa.Numeric(5, 2), nullable=True),
        sa.Column("ijun", sa.Numeric(5, 2), nullable=True),
        sa.Column("ijul", sa.Numeric(5, 2), nullable=True),
        sa.Column("iago", sa.Numeric(5, 2), nullable=True),
        sa.Column("isep", sa.Numeric(5, 2), nullable=True),
        sa.Column("ioct", sa.Numeric(5, 2), nullable=True),
        sa.Column("inov", sa.Numeric(5, 2), nullable=True),
        sa.Column("idic", sa.Numeric(5, 2), nullable=True),
        sa.Column("promedio_anual", sa.Numeric(5, 2), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"]),
        sa.ForeignKeyConstraint(["fuente_id"], ["gis.fuente_dato_climatico.id"]),
        sa.UniqueConstraint("municipio_id", "fuente_id", "anio", name="uq_irradiacion_mun_fuente_anio"),
        schema="gis",
    )
    op.create_index("ix_irradiacion_municipio_id", "irradiacion_municipio", ["municipio_id"], schema="gis")
    op.create_index("ix_irradiacion_fuente_id", "irradiacion_municipio", ["fuente_id"], schema="gis")
    op.create_index("ix_irradiacion_anio", "irradiacion_municipio", ["anio"], schema="gis")
    op.create_index("ix_irradiacion_ubicacion", "irradiacion_municipio", ["ubicacion"], schema="gis", postgresql_using="gist")

    # ── gis.evaporacion_municipio ─────────────────────────────
    op.create_table(
        "evaporacion_municipio",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("municipio_id", sa.Integer(), nullable=False),
        sa.Column("fuente_id", sa.Integer(), nullable=False),
        sa.Column("anio", sa.SmallInteger(), nullable=True),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("ubicacion", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("eene", sa.Numeric(6, 1), nullable=True),
        sa.Column("efeb", sa.Numeric(6, 1), nullable=True),
        sa.Column("emar", sa.Numeric(6, 1), nullable=True),
        sa.Column("eabr", sa.Numeric(6, 1), nullable=True),
        sa.Column("emay", sa.Numeric(6, 1), nullable=True),
        sa.Column("ejun", sa.Numeric(6, 1), nullable=True),
        sa.Column("ejul", sa.Numeric(6, 1), nullable=True),
        sa.Column("eago", sa.Numeric(6, 1), nullable=True),
        sa.Column("esep", sa.Numeric(6, 1), nullable=True),
        sa.Column("eoct", sa.Numeric(6, 1), nullable=True),
        sa.Column("enov", sa.Numeric(6, 1), nullable=True),
        sa.Column("edic", sa.Numeric(6, 1), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"]),
        sa.ForeignKeyConstraint(["fuente_id"], ["gis.fuente_dato_climatico.id"]),
        sa.UniqueConstraint("municipio_id", "fuente_id", "anio", name="uq_evaporacion_mun_fuente_anio"),
        schema="gis",
    )
    op.create_index("ix_evaporacion_municipio_id", "evaporacion_municipio", ["municipio_id"], schema="gis")
    op.create_index("ix_evaporacion_fuente_id", "evaporacion_municipio", ["fuente_id"], schema="gis")
    op.create_index("ix_evaporacion_anio", "evaporacion_municipio", ["anio"], schema="gis")
    op.create_index("ix_evaporacion_ubicacion", "evaporacion_municipio", ["ubicacion"], schema="gis", postgresql_using="gist")

    # ── gis.pozo ──────────────────────────────────────────────
    op.create_table(
        "pozo",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("estado_id", sa.Integer(), nullable=False),
        sa.Column("municipio_id", sa.Integer(), nullable=True),
        sa.Column("numero_externo", sa.String(50), nullable=True),
        sa.Column("localidad", sa.String(150), nullable=False),
        sa.Column("ubicacion", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=False),
        sa.Column("tipo", sa.String(50), nullable=False),
        sa.Column("fuente_id", sa.Integer(), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["estado_id"], ["gis.estado.id"]),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"]),
        sa.ForeignKeyConstraint(["fuente_id"], ["gis.fuente_dato_climatico.id"]),
        sa.CheckConstraint(
            "tipo IN ('pozo_perforado','noria','cenote','manantial')",
            name="ck_pozo_tipo",
        ),
        schema="gis",
    )
    op.create_index("ix_pozo_estado_id", "pozo", ["estado_id"], schema="gis")
    op.create_index("ix_pozo_municipio_id", "pozo", ["municipio_id"], schema="gis")
    op.create_index("ix_pozo_tipo", "pozo", ["tipo"], schema="gis")
    op.create_index("ix_pozo_activo", "pozo", ["activo"], schema="gis")
    op.create_index("ix_pozo_localidad", "pozo", ["localidad"], schema="gis")
    op.create_index("ix_pozo_ubicacion", "pozo", ["ubicacion"], schema="gis", postgresql_using="gist")

    # ── gis.pozo_medicion ─────────────────────────────────────
    op.create_table(
        "pozo_medicion",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("pozo_id", sa.BigInteger(), nullable=False),
        sa.Column("fecha_medicion", sa.Date(), nullable=False),
        sa.Column("nivel_estatico_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("nivel_dinamico_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("caudal_lps", sa.Numeric(8, 2), nullable=True),
        sa.Column("calidad_dato", sa.String(20), nullable=True),
        sa.Column("observaciones", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["pozo_id"], ["gis.pozo.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("pozo_id", "fecha_medicion", name="uq_pozo_medicion"),
        schema="gis",
    )
    op.create_index("ix_pozo_medicion_pozo_id", "pozo_medicion", ["pozo_id"], schema="gis")
    op.create_index("ix_pozo_medicion_fecha", "pozo_medicion", ["fecha_medicion"], schema="gis")

    # ── parcelas.cultivo ──────────────────────────────────────
    op.create_table(
        "cultivo",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(30), nullable=False),
        sa.Column("nombre", sa.String(100), nullable=False),
        sa.Column("nombre_cientifico", sa.String(150), nullable=True),
        sa.Column("kc_inicial", sa.Numeric(4, 2), nullable=True),
        sa.Column("kc_medio", sa.Numeric(4, 2), nullable=True),
        sa.Column("kc_final", sa.Numeric(4, 2), nullable=True),
        sa.Column("profundidad_raiz_m", sa.Numeric(4, 2), nullable=True),
        sa.Column("ciclo_dias", sa.SmallInteger(), nullable=True),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
        schema="parcelas",
    )

    # ── parcelas.parcela ──────────────────────────────────────
    op.create_table(
        "parcela",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.dialects.postgresql.UUID(as_uuid=True), nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("nombre", sa.String(200), nullable=False),
        sa.Column("cultivo_id", sa.Integer(), nullable=True),
        sa.Column("ciclo_riego", sa.String(20), nullable=True),
        sa.Column("estado_id", sa.Integer(), nullable=True),
        sa.Column("municipio_id", sa.Integer(), nullable=True),
        sa.Column("geom", geoalchemy2.types.Geometry(geometry_type="POLYGON", srid=4326), nullable=False),
        sa.Column("centroide", geoalchemy2.types.Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("area_m2", sa.Numeric(12, 2), nullable=True),
        sa.Column("perimetro_m", sa.Numeric(10, 2), nullable=True),
        sa.Column("estado_parcela", sa.String(20), nullable=False, server_default="'activo'"),
        sa.Column("distancia_pozo_m", sa.Numeric(8, 2), nullable=True),
        sa.Column("altura_bombeo_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("pozo_id", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"]),
        sa.ForeignKeyConstraint(["cultivo_id"], ["parcelas.cultivo.id"]),
        sa.ForeignKeyConstraint(["estado_id"], ["gis.estado.id"]),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"]),
        sa.ForeignKeyConstraint(["pozo_id"], ["gis.pozo.id"]),
        sa.CheckConstraint("ciclo_riego IN ('temporal','continuo')", name="ck_parcela_ciclo_riego"),
        sa.CheckConstraint("estado_parcela IN ('activo','evaluacion','inactivo')", name="ck_parcela_estado"),
        schema="parcelas",
    )
    op.create_index("ix_parcela_usuario_id", "parcela", ["usuario_id"], schema="parcelas")
    op.create_index("ix_parcela_cultivo_id", "parcela", ["cultivo_id"], schema="parcelas")
    op.create_index("ix_parcela_estado_id", "parcela", ["estado_id"], schema="parcelas")
    op.create_index("ix_parcela_municipio_id", "parcela", ["municipio_id"], schema="parcelas")
    op.create_index("ix_parcela_estado_parcela", "parcela", ["estado_parcela"], schema="parcelas")
    op.create_index("ix_parcela_deleted_at", "parcela", ["deleted_at"], schema="parcelas")
    op.create_index("ix_parcela_geom", "parcela", ["geom"], schema="parcelas", postgresql_using="gist")
    op.create_index("ix_parcela_centroide", "parcela", ["centroide"], schema="parcelas", postgresql_using="gist")

    # ── catalogo.controlador ──────────────────────────────────
    op.create_table(
        "controlador",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("marca", sa.String(100), nullable=True),
        sa.Column("modelo", sa.String(200), nullable=False),
        sa.Column("tipo", sa.String(50), nullable=False),
        sa.Column("voltaje_entrada_v", sa.String(50), nullable=True),
        sa.Column("voltaje_salida_v", sa.String(50), nullable=True),
        sa.Column("potencia_max_w", sa.Integer(), nullable=True),
        sa.Column("precio_mxn", sa.Numeric(10, 2), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("modelo"),
        sa.CheckConstraint(
            "tipo IN ('inversor','vfd','mppt','directo_dc')",
            name="ck_controlador_tipo",
        ),
        schema="catalogo",
    )
    op.create_index("ix_controlador_marca", "controlador", ["marca"], schema="catalogo")
    op.create_index("ix_controlador_tipo", "controlador", ["tipo"], schema="catalogo")
    op.create_index("ix_controlador_activo", "controlador", ["activo"], schema="catalogo")

    # ── catalogo.bomba ────────────────────────────────────────
    op.create_table(
        "bomba",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(100), nullable=False),
        sa.Column("marca", sa.String(100), nullable=False),
        sa.Column("modelo", sa.String(100), nullable=False),
        sa.Column("alimentacion", sa.String(50), nullable=False),
        sa.Column("tipo_motor", sa.String(100), nullable=False),
        sa.Column("controlador_recomendado", sa.String(200), nullable=True),
        sa.Column("controlador_id", sa.Integer(), nullable=True),
        sa.Column("fv_min_kwp", sa.Numeric(5, 2), nullable=True),
        sa.Column("fv_max_kwp", sa.Numeric(5, 2), nullable=True),
        sa.Column("protecciones", sa.Text(), nullable=True),
        sa.Column("observaciones", sa.Text(), nullable=True),
        sa.Column("precio_mxn", sa.Numeric(10, 2), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
        sa.ForeignKeyConstraint(["controlador_id"], ["catalogo.controlador.id"], ondelete="SET NULL"),
        schema="catalogo",
    )
    op.create_index("ix_bomba_marca", "bomba", ["marca"], schema="catalogo")
    op.create_index("ix_bomba_tipo_motor", "bomba", ["tipo_motor"], schema="catalogo")
    op.create_index("ix_bomba_activo", "bomba", ["activo"], schema="catalogo")
    op.create_index("ix_bomba_controlador_id", "bomba", ["controlador_id"], schema="catalogo")

    # ── catalogo.panel_solar ──────────────────────────────────
    op.create_table(
        "panel_solar",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("marca", sa.String(100), nullable=False),
        sa.Column("modelo", sa.String(100), nullable=False),
        sa.Column("potencia_w", sa.Integer(), nullable=False),
        sa.Column("tipo_celda", sa.String(50), nullable=True),
        sa.Column("voltaje_mpp_v", sa.Numeric(6, 2), nullable=True),
        sa.Column("corriente_mpp_a", sa.Numeric(6, 2), nullable=True),
        sa.Column("voltaje_oc_v", sa.Numeric(6, 2), nullable=True),
        sa.Column("corriente_sc_a", sa.Numeric(6, 2), nullable=True),
        sa.Column("eficiencia_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("area_m2", sa.Numeric(5, 2), nullable=True),
        sa.Column("precio_mxn", sa.Numeric(10, 2), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("modelo"),
        schema="catalogo",
    )
    op.create_index("ix_panel_solar_marca", "panel_solar", ["marca"], schema="catalogo")
    op.create_index("ix_panel_solar_potencia_w", "panel_solar", ["potencia_w"], schema="catalogo")
    op.create_index("ix_panel_solar_activo", "panel_solar", ["activo"], schema="catalogo")

    # ── catalogo.tuberia ──────────────────────────────────────
    op.create_table(
        "tuberia",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("clave", sa.String(20), nullable=False),
        sa.Column("nombre", sa.String(50), nullable=False),
        sa.Column("diametro_mm", sa.Numeric(6, 2), nullable=True),
        sa.Column("coef_hazen_williams", sa.Numeric(5, 1), nullable=True),
        sa.Column("presion_max_bar", sa.Numeric(5, 2), nullable=True),
        sa.Column("precio_m_mxn", sa.Numeric(8, 2), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("clave"),
        schema="catalogo",
    )
    op.create_index("ix_tuberia_diametro_mm", "tuberia", ["diametro_mm"], schema="catalogo")

    # ── calculos.proyecto_dimensionamiento ────────────────────
    op.create_table(
        "proyecto_dimensionamiento",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("uuid", sa.dialects.postgresql.UUID(as_uuid=True), nullable=False, server_default=sa.text("gen_random_uuid()")),
        sa.Column("parcela_id", sa.BigInteger(), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("nombre_proyecto", sa.String(200), nullable=True),
        sa.Column("metodo_demanda", sa.String(50), nullable=False, server_default="'referencia'"),
        sa.Column("area_ha", sa.Numeric(8, 4), nullable=True),
        sa.Column("deficit_m3_dia", sa.Numeric(8, 2), nullable=True),
        sa.Column("cdt_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("perdidas_friccion_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("potencia_hidraulica_w", sa.Numeric(8, 2), nullable=True),
        sa.Column("potencia_fv_kwp", sa.Numeric(6, 2), nullable=True),
        sa.Column("hsp_promedio", sa.Numeric(4, 2), nullable=True),
        sa.Column("num_paneles", sa.SmallInteger(), nullable=True),
        sa.Column("bomba_id", sa.Integer(), nullable=True),
        sa.Column("panel_id", sa.Integer(), nullable=True),
        sa.Column("controlador_id", sa.Integer(), nullable=True),
        sa.Column("tuberia_id", sa.Integer(), nullable=True),
        sa.Column("calibre_cable_awg", sa.SmallInteger(), nullable=True),
        sa.Column("costo_total_mxn", sa.Numeric(12, 2), nullable=True),
        sa.Column("estado_proyecto", sa.String(20), nullable=False, server_default="'borrador'"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("uuid"),
        sa.ForeignKeyConstraint(["parcela_id"], ["parcelas.parcela.id"]),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"]),
        sa.ForeignKeyConstraint(["bomba_id"], ["catalogo.bomba.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["panel_id"], ["catalogo.panel_solar.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["controlador_id"], ["catalogo.controlador.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["tuberia_id"], ["catalogo.tuberia.id"], ondelete="SET NULL"),
        sa.CheckConstraint(
            "estado_proyecto IN ('borrador','calculado','aprobado','instalado')",
            name="ck_proyecto_estado",
        ),
        schema="calculos",
    )
    op.create_index("ix_proyecto_parcela_id", "proyecto_dimensionamiento", ["parcela_id"], schema="calculos")
    op.create_index("ix_proyecto_usuario_id", "proyecto_dimensionamiento", ["usuario_id"], schema="calculos")
    op.create_index("ix_proyecto_estado_proyecto", "proyecto_dimensionamiento", ["estado_proyecto"], schema="calculos")
    op.create_index("ix_proyecto_deleted_at", "proyecto_dimensionamiento", ["deleted_at"], schema="calculos")

    # ── calculos.resultado_calculo ────────────────────────────
    op.create_table(
        "resultado_calculo",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("proyecto_id", sa.BigInteger(), nullable=False),
        sa.Column("mes", sa.SmallInteger(), nullable=False),
        sa.Column("irradiancia_kwh_m2", sa.Numeric(5, 2), nullable=True),
        sa.Column("evaporacion_mm", sa.Numeric(6, 1), nullable=True),
        sa.Column("eto_mm_dia", sa.Numeric(5, 2), nullable=True),
        sa.Column("deficit_hidrico_m3", sa.Numeric(8, 2), nullable=True),
        sa.Column("energia_requerida_kwh", sa.Numeric(8, 2), nullable=True),
        sa.Column("energia_disponible_kwh", sa.Numeric(8, 2), nullable=True),
        sa.Column("balance_energetico", sa.Numeric(8, 2), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["proyecto_id"], ["calculos.proyecto_dimensionamiento.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("proyecto_id", "mes", name="uq_resultado_proyecto_mes"),
        sa.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_resultado_mes"),
        schema="calculos",
    )
    op.create_index("ix_resultado_proyecto_id", "resultado_calculo", ["proyecto_id"], schema="calculos")

    # ── calculos.dato_referencia_mensual ──────────────────────
    op.create_table(
        "dato_referencia_mensual",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("municipio_id", sa.Integer(), nullable=True),
        sa.Column("mes", sa.SmallInteger(), nullable=False),
        sa.Column("nombre_mes", sa.String(20), nullable=False),
        sa.Column("irradiancia_hsp", sa.Numeric(5, 2), nullable=True),
        sa.Column("deficit_05ha_m3", sa.Numeric(6, 1), nullable=True),
        sa.Column("deficit_equiv_mm", sa.Numeric(5, 2), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["municipio_id"], ["gis.municipio.id"], ondelete="SET NULL"),
        sa.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_dato_ref_mes"),
        schema="calculos",
    )
    op.create_index("ix_dato_ref_municipio_id", "dato_referencia_mensual", ["municipio_id"], schema="calculos")

    # ── reportes.reporte ──────────────────────────────────────
    op.create_table(
        "reporte",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("proyecto_id", sa.BigInteger(), nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=False),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("titulo", sa.String(200), nullable=True),
        sa.Column("archivo_url", sa.String(500), nullable=False),
        sa.Column("tamano_bytes", sa.Integer(), nullable=True),
        sa.Column("hash_archivo", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["proyecto_id"], ["calculos.proyecto_dimensionamiento.id"]),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"]),
        sa.CheckConstraint("tipo IN ('propuesta','tecnico','resumen')", name="ck_reporte_tipo"),
        schema="reportes",
    )
    op.create_index("ix_reporte_proyecto_id", "reporte", ["proyecto_id"], schema="reportes")
    op.create_index("ix_reporte_usuario_id", "reporte", ["usuario_id"], schema="reportes")
    op.create_index("ix_reporte_tipo", "reporte", ["tipo"], schema="reportes")

    # ── audit.auditoria ───────────────────────────────────────
    op.create_table(
        "auditoria",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("usuario_id", sa.BigInteger(), nullable=True),
        sa.Column("accion", sa.String(50), nullable=False),
        sa.Column("tabla_afectada", sa.String(100), nullable=False),
        sa.Column("registro_id", sa.String(50), nullable=True),
        sa.Column("datos_antes", sa.dialects.postgresql.JSONB(), nullable=True),
        sa.Column("datos_despues", sa.dialects.postgresql.JSONB(), nullable=True),
        sa.Column("ip_origen", sa.dialects.postgresql.INET(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["usuario_id"], ["usuario.id"], ondelete="SET NULL"),
        schema="audit",
    )
    op.create_index("ix_auditoria_usuario_id", "auditoria", ["usuario_id"], schema="audit")
    op.create_index("ix_auditoria_accion", "auditoria", ["accion"], schema="audit")
    op.create_index("ix_auditoria_tabla_afectada", "auditoria", ["tabla_afectada"], schema="audit")
    op.create_index("ix_auditoria_registro_id", "auditoria", ["registro_id"], schema="audit")
    op.create_index("ix_auditoria_created_at", "auditoria", ["created_at"], schema="audit")

    # ── Datos precargados ─────────────────────────────────────
    # México como único país inicial
    op.execute(
        "INSERT INTO gis.pais (iso_alpha2, iso_alpha3, nombre) "
        "VALUES ('MX', 'MEX', 'México') ON CONFLICT DO NOTHING"
    )

    # Roles base del sistema
    op.execute("""
        INSERT INTO rol (clave, nombre, nivel, es_sistema) VALUES
          ('superadmin', 'Super Administrador', 100, true),
          ('admin',      'Administrador',        80, true),
          ('tecnico',    'Técnico',               50, true),
          ('agricultor', 'Agricultor',            20, true),
          ('lectura',    'Solo Lectura',           0, true)
        ON CONFLICT (clave) DO NOTHING
    """)

    # Cultivos base
    op.execute("""
        INSERT INTO parcelas.cultivo (clave, nombre) VALUES
          ('maiz',      'Maíz / Milpa'),
          ('horta',     'Hortalizas'),
          ('frutal',    'Frutales'),
          ('pastizal',  'Pastizal')
        ON CONFLICT (clave) DO NOTHING
    """)


def downgrade():
    # Eliminar en orden inverso de dependencias
    op.drop_table("auditoria", schema="audit")
    op.drop_table("reporte", schema="reportes")
    op.drop_table("dato_referencia_mensual", schema="calculos")
    op.drop_table("resultado_calculo", schema="calculos")
    op.drop_table("proyecto_dimensionamiento", schema="calculos")
    op.drop_table("tuberia", schema="catalogo")
    op.drop_table("panel_solar", schema="catalogo")
    op.drop_table("bomba", schema="catalogo")
    op.drop_table("controlador", schema="catalogo")
    op.drop_table("parcela", schema="parcelas")
    op.drop_table("cultivo", schema="parcelas")
    op.drop_table("pozo_medicion", schema="gis")
    op.drop_table("pozo", schema="gis")
    op.drop_table("evaporacion_municipio", schema="gis")
    op.drop_table("irradiacion_municipio", schema="gis")
    op.drop_table("sesion")
    op.drop_table("usuario_rol")
    op.drop_table("usuario")
    op.drop_table("fuente_dato_climatico", schema="gis")
    op.drop_table("municipio", schema="gis")
    op.drop_table("estado", schema="gis")
    op.drop_table("pais", schema="gis")
    op.drop_table("rol_permiso")
    op.drop_table("permiso")
    op.drop_table("rol")
    for schema in ("audit", "reportes", "calculos", "catalogo", "parcelas", "gis"):
        op.execute(f"DROP SCHEMA IF EXISTS {schema} CASCADE")
