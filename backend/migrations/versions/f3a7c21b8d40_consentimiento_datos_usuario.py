"""consentimiento de datos en usuario

Revision ID: f3a7c21b8d40
Revises: d29a5e0c7143
Create Date: 2026-08-24

La casilla "Acepto que se guarden mis parcelas y mis datos de contacto" existía
solo en el navegador (RegistroPage.jsx): bloqueaba el envío y ahí se acababa.
No viajaba al servidor ni se guardaba, así que la app no podía contestar a
"¿esta persona aceptó?" — y un consentimiento que no se puede probar es, en la
práctica, un consentimiento que no se tiene.

Dos columnas, no un booleano:

  · `consentimiento_en`      — CUÁNDO. Un `true` suelto no dice desde cuándo, y
                               es lo primero que se pregunta.
  · `consentimiento_version` — A QUÉ texto se dijo que sí. El aviso cambia con
                               el tiempo; sin versión, el registro solo prueba
                               que aceptó "algo".

Las dos anulables a propósito: las cuentas que ya existen (y las que crea un
admin desde el panel, que no pasan por el formulario público) no tienen
consentimiento y no se les puede inventar uno. NULL significa exactamente eso
—"no consta"— y es la verdad. Rellenarlas con la fecha de la migración sería
fabricar evidencia.
"""
from alembic import op
import sqlalchemy as sa

revision = 'f3a7c21b8d40'
down_revision = 'd29a5e0c7143'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('usuario', sa.Column('consentimiento_en', sa.DateTime(timezone=True), nullable=True))
    op.add_column('usuario', sa.Column('consentimiento_version', sa.String(20), nullable=True))


def downgrade():
    op.drop_column('usuario', 'consentimiento_version')
    op.drop_column('usuario', 'consentimiento_en')
