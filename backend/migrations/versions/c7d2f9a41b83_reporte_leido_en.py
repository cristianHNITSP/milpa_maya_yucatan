"""reportes: marca de leído en el propio reporte

Revision ID: c7d2f9a41b83
Revises: e91c4a7b2f60
Create Date: 2026-08-27

Añade `leido_en` a `reportes.reporte`: cuándo vio su dueño el documento.
`NULL` significa que todavía no lo ha visto, y eso es lo que cuenta la campana.

── Por qué en la base y no en el navegador ──────────────────────────────────
La primera versión de este aviso guardaba la lista en `localStorage`. Falla en
tres cosas que se notan en cuanto se usa de verdad:

  · Crece sin control, y hay que ponerle un tope inventado.
  · Un reporte que termina con la app cerrada no deja aviso: el evento del
    socket es efímero y no hay quien lo recoja. Al volver a entrar, la propuesta
    está lista y nadie te lo dice.
  · La marca no viaja: leído en el teléfono seguía sin leer en el ordenador, y
    limpiar los datos del navegador lo resucitaba todo.

Con la columna, "sin leer" es una consulta —no un estado que haya que
sincronizar— y el socket pasa a ser una comodidad: avisa en el momento en vez de
al siguiente refresco, y si no está, no se pierde nada.

Todo lo anterior queda como LEÍDO, no como pendiente: son documentos que ya se
descargaron o que llevan ahí desde antes de que existiera el aviso. Dejarlos en
NULL le pondría a cada usuario una campana con un número que no ha ganado nadie.
"""
import sqlalchemy as sa
from alembic import op

revision = 'c7d2f9a41b83'
down_revision = 'c1a8b4d6e930'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'reporte',
        sa.Column('leido_en', sa.DateTime(timezone=True), nullable=True),
        schema='reportes',
    )
    # Lo que ya existía se da por visto (ver la nota de arriba).
    op.execute("UPDATE reportes.reporte SET leido_en = created_at")
    # Índice parcial: la consulta que importa es "los sin leer de este usuario",
    # y son unos pocos entre todos los reportes de la plataforma. Un índice
    # completo sobre la columna ocuparía de más para responder lo mismo.
    op.create_index(
        'ix_reporte_sin_leer',
        'reporte',
        ['usuario_id'],
        unique=False,
        schema='reportes',
        postgresql_where=sa.text('leido_en IS NULL AND deleted_at IS NULL'),
    )


def downgrade():
    op.drop_index('ix_reporte_sin_leer', table_name='reporte', schema='reportes')
    op.drop_column('reporte', 'leido_en', schema='reportes')
