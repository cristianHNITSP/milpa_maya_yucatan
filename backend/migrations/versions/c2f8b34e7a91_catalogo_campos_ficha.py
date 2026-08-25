"""catalogo: campos de ficha técnica y estado de validación

Revision ID: c2f8b34e7a91
Revises: b5e2a71c9d34
Create Date: 2026-08-25 07:40:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Dos cosas que faltaban:

1. FICHA TÉCNICA Y VALIDACIÓN. El catálogo no guardaba de dónde salían sus
   propios datos ni cuándo se habían comprobado, así que no había forma de
   saber si un registro seguía siendo cierto. `ficha_tecnica_url` (el PDF
   del fabricante) es lo que permite VALIDAR las specs, no solo el precio;
   `specs_verificadas_en` / `specs_fuente` dejan el rastro; y
   `descontinuado` marca lo que ya no se vende — que resultó ser buena
   parte del catálogo (paneles policristalinos de 160-380 W, generación
   que los distribuidores mexicanos ya no manejan).

2. SPECS QUE EL DIMENSIONADOR PODRÍA USAR Y NO TENÍA. Hoy
   `calculos/selector.py` elige bomba por rango de potencia FV y
   profundidad del pozo, nada más — aunque el sistema SÍ calcula el caudal
   requerido (`demanda_max_m3_dia`) y la carga dinámica total (`cdt_m`).
   Con `caudal_max_m3h` y `carga_max_m` en el catálogo, esa selección
   puede hacerse contra la curva real de la bomba en vez de aproximarla.
   Las columnas se agregan aquí; usarlas es un cambio aparte en el
   selector.

Todo es ADITIVO y nullable: ningún registro existente se invalida, y el
código que no conozca estas columnas sigue funcionando igual.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c2f8b34e7a91'
down_revision = 'b5e2a71c9d34'
branch_labels = None
depends_on = None

TABLAS = ['bomba', 'panel_solar', 'controlador']

# Comunes a los 3: de dónde salió el dato, cuándo se comprobó y si el
# producto sigue existiendo.
COMUNES = [
    ('ficha_tecnica_url', sa.String(length=500)),
    ('garantia_anios', sa.Integer()),
    ('specs_fuente', sa.String(length=500)),
]

PROPIAS = {
    'bomba': [
        ('caudal_max_m3h', sa.Numeric(precision=8, scale=2)),
        ('carga_max_m', sa.Numeric(precision=8, scale=2)),
        ('potencia_hp', sa.Numeric(precision=5, scale=2)),
        ('diametro_descarga_pulg', sa.Numeric(precision=4, scale=2)),
    ],
    'panel_solar': [
        ('num_celdas', sa.Integer()),
        ('largo_mm', sa.Integer()),
        ('ancho_mm', sa.Integer()),
        ('espesor_mm', sa.Integer()),
        ('peso_kg', sa.Numeric(precision=5, scale=2)),
        # Coeficiente de temperatura de Pmax (%/°C, negativo). En Yucatán
        # un panel trabaja muy por encima de los 25 °C de la ficha STC, así
        # que es de los datos que más mueven la producción real y no
        # estaba en ningún lado.
        ('coef_temp_pmax_pct', sa.Numeric(precision=5, scale=3)),
    ],
    'controlador': [
        ('corriente_max_a', sa.Numeric(precision=6, scale=2)),
        ('eficiencia_pct', sa.Numeric(precision=5, scale=2)),
        ('proteccion_ip', sa.String(length=10)),
        ('fases', sa.String(length=20)),
    ],
}


def upgrade():
    for tabla in TABLAS:
        for nombre, tipo in COMUNES + PROPIAS[tabla]:
            op.add_column(tabla, sa.Column(nombre, tipo, nullable=True), schema='catalogo')
        op.add_column(
            tabla,
            sa.Column('specs_verificadas_en', sa.DateTime(timezone=True), nullable=True),
            schema='catalogo',
        )
        op.add_column(
            tabla,
            sa.Column('descontinuado', sa.Boolean(), nullable=False, server_default='false'),
            schema='catalogo',
        )
        # El dimensionador va a filtrar por esto en cada corrida.
        op.create_index(
            f'ix_{tabla}_descontinuado', tabla, ['descontinuado'], schema='catalogo',
        )


def downgrade():
    for tabla in TABLAS:
        op.drop_index(f'ix_{tabla}_descontinuado', table_name=tabla, schema='catalogo')
        op.drop_column(tabla, 'descontinuado', schema='catalogo')
        op.drop_column(tabla, 'specs_verificadas_en', schema='catalogo')
        for nombre, _ in COMUNES + PROPIAS[tabla]:
            op.drop_column(tabla, nombre, schema='catalogo')
