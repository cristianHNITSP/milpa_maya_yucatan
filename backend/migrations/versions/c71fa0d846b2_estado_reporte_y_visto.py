"""reportes: «generando» y «error» dejan de ser invisibles

Revision ID: c71fa0d846b2
Revises: b6c40f9e2a81
Create Date: 2026-08-29 18:00:00.000000

La fila de `reportes.reporte` se creaba AL TERMINAR, así que un documento
en curso no existía para nadie: no se veía desde otro dispositivo, y uno
que fallaba no dejaba rastro —ni fila, ni aviso, ni nada—. El usuario se
quedaba esperando un documento que nunca iba a llegar, sin forma de
saberlo.

Se añade `estado` (generando | listo | error) y la fila pasa a crearse al
ENCOLAR. Con eso el aviso puede decir «generando…» y cambiar solo a
«listo» cuando llegue el evento, y un fallo se ve.

`archivo_url` pasa a ser nullable: un documento en curso todavía no tiene
archivo, y la columna era obligatoria solo porque la fila nacía al final.

`error_mensaje` guarda el porqué. No se enseña crudo al agricultor —no le
sirve un traceback— pero sin él, quien da soporte tiene que ir a los
registros del worker para saber qué pasó.

── Y en el proyecto, `visto_en` ────────────────────────────────────────

Misma lección que ya está escrita en `useAvisosReportes`: un aviso que
solo vive en el evento del socket se pierde si la app está cerrada.
`reporte.leido_en` resolvió eso para los documentos; `visto_en` hace lo
mismo para «tu parcela ha sido dimensionada», que hasta ahora no existía
como aviso.
"""
from alembic import op
import sqlalchemy as sa

revision = 'c71fa0d846b2'
down_revision = 'b6c40f9e2a81'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("reporte",
                  sa.Column("estado", sa.String(20), nullable=False,
                            server_default="listo"),
                  schema="reportes")
    # Un reporte GENERÁNDOSE todavía no tiene archivo. La columna era NOT
    # NULL porque la fila solo nacía al terminar; ahora nace antes.
    op.alter_column("reporte", "archivo_url", nullable=True, schema="reportes")
    op.add_column("reporte", sa.Column("error_mensaje", sa.String(500)),
                  schema="reportes")
    op.create_check_constraint(
        "ck_reporte_estado", "reporte",
        "estado IN ('generando', 'listo', 'error')", schema="reportes")
    op.create_index("ix_reporte_estado", "reporte", ["estado"],
                    schema="reportes")
    # Las filas que ya existen SÍ están listas: se creaban al terminar.
    op.execute("UPDATE reportes.reporte SET estado = 'listo'")

    op.add_column("proyecto_dimensionamiento",
                  sa.Column("visto_en", sa.DateTime(timezone=True)),
                  schema="calculos")
    op.execute("""
        COMMENT ON COLUMN calculos.proyecto_dimensionamiento.visto_en IS
        'Cuando su dueno vio el aviso de que la parcela quedo dimensionada. '
        'NULL = sin ver. Vive en la BASE y no en el navegador por lo mismo '
        'que reporte.leido_en: un aviso que solo esta en el evento del '
        'socket se pierde si la app estaba cerrada.'
    """)


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "visto_en", schema="calculos")
    op.execute("DELETE FROM reportes.reporte WHERE archivo_url IS NULL")
    op.alter_column("reporte", "archivo_url", nullable=False, schema="reportes")
    op.drop_index("ix_reporte_estado", "reporte", schema="reportes")
    op.drop_constraint("ck_reporte_estado", "reporte", schema="reportes",
                       type_="check")
    op.drop_column("reporte", "error_mensaje", schema="reportes")
    op.drop_column("reporte", "estado", schema="reportes")
