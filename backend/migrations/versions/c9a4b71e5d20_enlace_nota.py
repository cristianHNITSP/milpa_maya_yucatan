"""catalogo: nota del enlace

Revision ID: c9a4b71e5d20
Revises: b5d1f83c27a0
Create Date: 2026-08-26 09:30:00.000000

Escrita a mano (mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no están modelados).

`tienda` venía usándose como cajón de sastre: 24 de 32 enlaces tenían ahí
VARIAS tiendas y una descripción — "Aquatienda.mx / Deriego.com
(distribuidores Aqua Pak en México)", "Amazon México / Agrocoyote /
MercadoLibre"—, pero el registro tiene UN solo `url`. Se reportó tal cual:
"veo que hay dos links y no me pregunta a cuál me quiero dirigir" y "dos
tiendas las agrupa en una, lo cual es extraño".

No lo son: es un enlace a una tienda, con el nombre de otras pegado al
lado. Peor todavía, en dos casos el nombre y el enlace ni siquiera
coincidían — decían "Comegasa / Morton Pumps (México)" apuntando a
thesolarstore.com, que es de Estados Unidos.

`tienda` pasa a nombrar UNA tienda (la del enlace, comprobada contra el
dominio) y esta columna guarda el texto original. No se tira: ahí hay
contexto real ("distribuidores Aqua Pak en México") y también las pistas
de qué otras tiendas venden lo mismo, que sirven para darlas de alta como
enlaces propios más adelante.
"""
from alembic import op
import sqlalchemy as sa

revision = 'c9a4b71e5d20'
down_revision = 'b5d1f83c27a0'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('enlace_producto',
                  sa.Column('nota', sa.String(length=300), nullable=True),
                  schema='catalogo')


def downgrade():
    op.drop_column('enlace_producto', 'nota', schema='catalogo')
