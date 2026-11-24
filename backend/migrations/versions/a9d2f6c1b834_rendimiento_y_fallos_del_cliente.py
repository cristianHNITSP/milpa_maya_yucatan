"""Rendimiento y fallos del cliente, guardados en la base (esquema audit)

Revision ID: a9d2f6c1b834
Revises: d3a8f1c6e927
Create Date: 2026-11-24 12:00:00.000000

Escrito a mano (como las demás: autogenerate trae ruido de PostGIS).

Por qué en la base y no en el log: `/api/diagnostico/fallos` solo escribía en el log de la API, que se
pierde al recrear los contenedores en cada despliegue. El volumen `pgdata` sí sobrevive, y el historial
(en qué versión empezó algo a fallar o a ir lento) tiene que sobrevivir con él.

  audit.rendimiento_cliente  muestras de rendimiento de cada aparato (y, por sesión, una fila de cabecera
                             con `muestra` NULA y el aparato completo en `equipo`). Cruda: se purga a los 90 días.
  audit.fallo_cliente        los fallos que el navegador reporta. Historial largo: se purga a los 180 días.
  audit.rendimiento_diario   resumen por día, versión, plataforma y modelo. No se purga: el historial largo
                             no depende del crudo.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "a9d2f6c1b834"
down_revision = "d3a8f1c6e927"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "rendimiento_cliente",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("sesion", sa.String(40), nullable=False),
        sa.Column("version", sa.String(40), nullable=True),
        sa.Column("plataforma", sa.String(40), nullable=True),
        sa.Column("navegador", sa.String(40), nullable=True),
        sa.Column("modelo", sa.String(80), nullable=True),
        sa.Column("equipo", JSONB(), nullable=True),
        sa.Column("muestra", JSONB(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        schema="audit",
    )
    op.create_index("ix_rendimiento_cliente_sesion", "rendimiento_cliente", ["sesion"], schema="audit")
    op.create_index("ix_rendimiento_cliente_modelo", "rendimiento_cliente", ["modelo"], schema="audit")
    op.create_index("ix_rendimiento_cliente_creado_en", "rendimiento_cliente", ["creado_en"], schema="audit")
    # Una sola cabecera por sesión (la fila sin muestra): el servidor la reemplaza con ON CONFLICT.
    op.create_index("uq_rendimiento_cliente_cabecera", "rendimiento_cliente", ["sesion"], unique=True,
                    schema="audit", postgresql_where=sa.text("muestra IS NULL"))

    op.create_table(
        "fallo_cliente",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("version", sa.String(40), nullable=True),            # la que construyó el navegador
        sa.Column("version_servidor", sa.String(40), nullable=True),   # APP_VERSION del API al recibirlo
        sa.Column("donde", sa.String(120), nullable=True),
        sa.Column("mensaje", sa.String(500), nullable=False),
        sa.Column("pila", sa.Text(), nullable=True),
        sa.Column("componentes", sa.Text(), nullable=True),
        sa.Column("ruta", sa.String(200), nullable=True),
        sa.Column("navegador", sa.String(200), nullable=True),
        sa.Column("equipo", sa.Text(), nullable=True),
        sa.Column("sesion", sa.String(40), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        schema="audit",
    )
    op.create_index("ix_fallo_cliente_creado_en", "fallo_cliente", ["creado_en"], schema="audit")
    op.create_index("ix_fallo_cliente_version", "fallo_cliente", ["version", "creado_en"], schema="audit")
    op.create_index("ix_fallo_cliente_sesion", "fallo_cliente", ["sesion"], schema="audit")

    op.create_table(
        "rendimiento_diario",
        sa.Column("dia", sa.Date(), nullable=False),
        sa.Column("version", sa.String(40), nullable=False, server_default=""),
        sa.Column("plataforma", sa.String(40), nullable=False, server_default=""),
        sa.Column("modelo", sa.String(80), nullable=False, server_default=""),
        sa.Column("sesiones", sa.Integer(), nullable=False),
        sa.Column("muestras", sa.Integer(), nullable=False),
        sa.Column("fps_mediana", sa.Float(), nullable=True),
        sa.Column("fps_p05", sa.Float(), nullable=True),
        sa.Column("cuadro_p95_ms", sa.Float(), nullable=True),
        sa.Column("peor_cuadro_ms", sa.Float(), nullable=True),
        sa.Column("cpu_pct_mediana", sa.Float(), nullable=True),
        sa.Column("gpu_pct_mediana", sa.Float(), nullable=True),
        sa.Column("triangulos_mediana", sa.Float(), nullable=True),
        sa.PrimaryKeyConstraint("dia", "version", "plataforma", "modelo"),
        schema="audit",
    )


def downgrade():
    op.drop_table("rendimiento_diario", schema="audit")
    op.drop_table("fallo_cliente", schema="audit")
    op.drop_table("rendimiento_cliente", schema="audit")
