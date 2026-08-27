"""calculos: la eficiencia de riego también es parte del escenario

Revision ID: f2b6e91d443a
Revises: e9c47b2d105f
Create Date: 2026-08-27 13:15:00.000000

El escenario `estudio` existe para reproducir el modelo del informe de
Valladolid y poder contrastarlo, no para ser un neutro con dos cifras
cambiadas. Le faltaba la tercera, y es la que más agua mueve.

El informe mete los 14 m³ NETOS del cultivo directo en la energía
hidráulica, sin dividirlos entre la eficiencia del sistema de riego. Eso
equivale a suponer un goteo perfecto, del 100 %. Con el 0.90 que dice
`parcelas.metodo_riego.aprovechamiento`, para que la planta reciba 14 m³
la bomba tiene que sacar 15.56.

Es un error de ingeniería suyo —así lo dice el análisis— pero el escenario
tiene que copiarlo igual: si no, no estamos contrastando su modelo,
estamos contrastando una versión mejorada que nadie calculó.

`eficiencia_riego` con valor 0 significa "no forzar nada, usa la del
método de riego". Cero es imposible como eficiencia real —sería dividir
entre cero— así que no hay ambigüedad posible.

    neutro   0.00  ->  la de la base (goteo 0.90)
    estudio  1.00  ->  como el informe: sin dividir
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f2b6e91d443a'
down_revision = 'e9c47b2d105f'
branch_labels = None
depends_on = None

DESCRIPCION = (
    "Eficiencia del sistema de riego que IMPONE el escenario. 0 = no "
    "impone ninguna y se usa la del método (parcelas.metodo_riego."
    "aprovechamiento), que es lo correcto. El escenario del estudio pone "
    "1.00 porque el informe no divide entre la eficiencia: asume riego "
    "perfecto."
)
FUENTE = (
    "neutro: la del método, de la base. estudio: 1.00 implícita en el "
    "informe de Valladolid, que usa el volumen neto del cultivo."
)


def upgrade():
    tabla = sa.table(
        'parametro',
        sa.column('clave', sa.String), sa.column('escenario', sa.String),
        sa.column('valor', sa.Numeric), sa.column('unidad', sa.String),
        sa.column('fuente', sa.String), sa.column('descripcion', sa.Text),
        schema='calculos',
    )
    op.bulk_insert(tabla, [
        {"clave": "eficiencia_riego", "escenario": "neutro", "valor": 0.00,
         "unidad": "fracción", "fuente": FUENTE, "descripcion": DESCRIPCION},
        {"clave": "eficiencia_riego", "escenario": "estudio", "valor": 1.00,
         "unidad": "fracción", "fuente": FUENTE, "descripcion": DESCRIPCION},
    ])


def downgrade():
    op.execute("DELETE FROM calculos.parametro WHERE clave = 'eficiencia_riego'")
