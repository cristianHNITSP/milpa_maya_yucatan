"""Documentos de cada candidato (varios) y formas aprendidas del extractor

Revision ID: f5c8d3b0a729
Revises: e4b7c2a9d618
Create Date: 2026-11-26 10:00:00.000000

Escrita a mano (como las demás: autogenerate trae ruido de PostGIS).

  catalogo.candidato_documento  los documentos (ficha, manual, curva...) de cada candidato.
                                Única por (candidato_id, url). `ruta` es relativa a FICHAS_DIR.
                                producto_tipo/producto_id se llenan al aprobar el candidato.
  catalogo.forma_aprendida      etiquetas y unidades que el bot aprendió de las correcciones
                                de una persona, revisables a mano. Única por
                                (tipo_producto, campo, clase, forma).

Los ficha_pdf_url / ficha_pdf_ruta que ya existían pasan a la tabla nueva como documento de tipo
'ficha'. Las dos columnas se CONSERVAN (compatibilidad); el downgrade solo quita las tablas nuevas,
y como las columnas viejas siguen ahí no se pierde la ficha.
"""
from alembic import op
import sqlalchemy as sa

revision = "f5c8d3b0a729"
down_revision = "e4b7c2a9d618"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "candidato_documento",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("candidato_id", sa.Integer(), nullable=False),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False, server_default="otro"),
        sa.Column("titulo", sa.String(300), nullable=True),
        sa.Column("ruta", sa.String(300), nullable=True),
        sa.Column("bytes", sa.BigInteger(), nullable=True),
        sa.Column("sha256", sa.String(64), nullable=True),
        sa.Column("producto_tipo", sa.String(20), nullable=True),
        sa.Column("producto_id", sa.Integer(), nullable=True),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["candidato_id"], ["catalogo.producto_candidato.id"],
                                name="fk_candidato_documento_candidato", ondelete="CASCADE"),
        sa.CheckConstraint("tipo IN ('ficha','manual','curva','certificado','catalogo','otro')",
                           name="ck_candidato_documento_tipo"),
        sa.UniqueConstraint("candidato_id", "url", name="uq_candidato_documento_url"),
        schema="catalogo",
    )
    op.create_index("ix_candidato_documento_candidato_id", "candidato_documento", ["candidato_id"],
                    schema="catalogo")

    op.create_table(
        "forma_aprendida",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("tipo_producto", sa.String(20), nullable=False),
        sa.Column("campo", sa.String(60), nullable=False),
        sa.Column("clase", sa.String(10), nullable=False),
        sa.Column("forma", sa.String(200), nullable=False),
        sa.Column("factor", sa.Float(), nullable=True),
        sa.Column("ejemplo", sa.String(300), nullable=True),
        sa.Column("estado", sa.String(10), nullable=False, server_default="aprendida"),
        sa.Column("candidato_id", sa.Integer(), nullable=True),
        sa.Column("usuario_id", sa.Integer(), nullable=True),
        sa.Column("dominio", sa.String(120), nullable=True),
        sa.Column("veces", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("creada_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("revisada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revisada_por", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("clase IN ('etiqueta','unidad')", name="ck_forma_aprendida_clase"),
        sa.CheckConstraint("estado IN ('aprendida','aprobada','rechazada')", name="ck_forma_aprendida_estado"),
        sa.UniqueConstraint("tipo_producto", "campo", "clase", "forma", name="uq_forma_aprendida_forma"),
        schema="catalogo",
    )
    op.create_index("ix_forma_aprendida_tipo_estado", "forma_aprendida", ["tipo_producto", "estado"],
                    schema="catalogo")

    # Las fichas que ya estaban guardadas en las columnas viejas. El nombre del archivo ES el sha256.
    op.execute("""
        INSERT INTO catalogo.candidato_documento (candidato_id, url, tipo, ruta, sha256)
        SELECT id, ficha_pdf_url, 'ficha', ficha_pdf_ruta,
               CASE WHEN ficha_pdf_ruta ~ '^[0-9a-f]{64}\\.pdf$' THEN left(ficha_pdf_ruta, 64) END
        FROM catalogo.producto_candidato
        WHERE ficha_pdf_url IS NOT NULL
        ON CONFLICT (candidato_id, url) DO NOTHING
    """)


def downgrade():
    op.drop_index("ix_forma_aprendida_tipo_estado", table_name="forma_aprendida", schema="catalogo")
    op.drop_table("forma_aprendida", schema="catalogo")
    op.drop_index("ix_candidato_documento_candidato_id", table_name="candidato_documento", schema="catalogo")
    op.drop_table("candidato_documento", schema="catalogo")
