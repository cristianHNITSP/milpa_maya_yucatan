"""agronomia: deleted_at (papelera) en cultivo/metodo_riego

Revision ID: a4d9f1c37b52
Revises: e7b2c4a91f80
Create Date: 2026-08-27 09:00:00.000000

Hasta ahora los catálogos agronómicos solo se podían DESACTIVAR: `activo`
los sacaba del selector pero seguían en la lista para siempre. Faltaban
los otros dos pasos que el resto del CRUD ya tiene — papelera
recuperable y borrado definitivo.

A mano, mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no está modelado.

Ojo con el borrado definitivo: parcelas.parcela y parcelas.parcela_celda
referencian estas tablas con NO ACTION (confdeltype='a'), así que un
DELETE de una fila todavía usada revienta con violación de llave
foránea. Por eso la ruta `/permanente` cuenta las referencias primero y
responde 409 en vez de dejar que la base tire un 500 (ver
parcelas/routes.py::_referencias_de).
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a4d9f1c37b52'
down_revision = 'e7b2c4a91f80'
branch_labels = None
depends_on = None

TABLAS = ['cultivo', 'metodo_riego']


def upgrade():
    for tabla in TABLAS:
        op.add_column(
            tabla,
            sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
            schema='parcelas',
        )
        op.create_index(
            f'ix_{tabla}_deleted_at', tabla, ['deleted_at'], schema='parcelas',
        )


def downgrade():
    for tabla in TABLAS:
        op.drop_index(f'ix_{tabla}_deleted_at', table_name=tabla, schema='parcelas')
        op.drop_column(tabla, 'deleted_at', schema='parcelas')
