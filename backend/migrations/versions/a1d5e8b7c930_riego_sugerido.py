"""qué proponerle a quien todavía NO tiene riego

`separacion_cintas_m` y `ancho_mojado_m` no son propiedades del terreno: son
del sistema de goteo que se va a instalar. Pedírselas a un agricultor que
todavía no tiene riego es pedirle que mida algo que no existe — y eso es
exactamente lo que hacía la pantalla, con dos campos vacíos que decían "sin
medir".

Lo que sí se puede es PROPONERLAS, porque las dos salen de cosas que ya se
saben:

  · La separación entre cintas sale del MARCO DE SIEMBRA del cultivo: una
    cinta por hilera. Va en `cultivo` porque es del cultivo.

  · El ancho de la banda húmeda sale de cómo el SUELO reparte el agua: en
    uno arenoso el agua baja casi recta y moja una franja estrecha; en uno
    arcilloso se extiende de lado. Va en una tabla propia porque es del
    terreno, no del cultivo, y porque el agricultor sabe reconocer su suelo
    aunque no sepa la cifra.

Los valores son rangos de referencia (FAO-56 §7 para la banda húmeda,
marcos de siembra de la milpa peninsular para la separación). No sustituyen
una medida real: en cuanto alguien mida, su número manda.

Revision ID: a1d5e8b7c930
Revises: f7a913c4e206
"""
import sqlalchemy as sa
from alembic import op

revision = "a1d5e8b7c930"
down_revision = "f7a913c4e206"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("cultivo", sa.Column("separacion_cintas_sugerida_m",
                                       sa.Numeric(5, 3), nullable=True),
                  schema="parcelas")
    op.add_column("cultivo", sa.Column("marco_siembra_nota",
                                       sa.String(200), nullable=True),
                  schema="parcelas")

    op.create_table(
        "textura_suelo",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(30), nullable=False, unique=True),
        sa.Column("nombre", sa.String(80), nullable=False),
        # Cómo lo reconoce quien lo trabaja, no cómo lo llama un laboratorio.
        sa.Column("como_se_reconoce", sa.String(300), nullable=True),
        sa.Column("ancho_mojado_m", sa.Numeric(5, 3), nullable=False),
        sa.Column("orden", sa.SmallInteger, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default="true"),
        schema="parcelas",
    )
    op.add_column("parcela", sa.Column("textura_suelo_id", sa.Integer,
                                       nullable=True), schema="parcelas")
    op.create_foreign_key("fk_parcela_textura_suelo", "parcela", "textura_suelo",
                          ["textura_suelo_id"], ["id"],
                          source_schema="parcelas", referent_schema="parcelas")

    op.execute("""
        INSERT INTO parcelas.textura_suelo
            (clave, nombre, como_se_reconoce, ancho_mojado_m, orden)
        VALUES
            ('arenoso', 'Arenoso o muy pedregoso',
             'El agua se va rápido y casi no encharca. Se desmorona en la mano '
             || 'y se siente áspero. En Yucatán, el kankab delgado sobre laja.',
             0.45, 1),
            ('franco', 'Intermedio',
             'El agua tarda un poco en irse. Apretado en la mano se junta pero '
             || 'se rompe al moverlo. Es el más común en la milpa.',
             0.75, 2),
            ('arcilloso', 'Pesado o barroso',
             'El agua encharca y tarda. Mojado se pega y se puede moldear; '
             || 'seco se agrieta. El akalche de las hondonadas.',
             1.10, 3)
    """)

    # Marco de siembra de la milpa peninsular: una cinta por hilera.
    op.execute("""
        UPDATE parcelas.cultivo SET
            separacion_cintas_sugerida_m = 0.80,
            marco_siembra_nota = 'Una cinta por hilera de maíz. En milpa la '
                || 'hilera va de 75 a 90 cm.'
         WHERE clave = 'maiz'
    """)
    op.execute("""
        UPDATE parcelas.cultivo SET
            separacion_cintas_sugerida_m = 0.60,
            marco_siembra_nota = 'El frijol va más junto que el maíz: la hilera '
                || 'ronda los 60 cm.'
         WHERE clave = 'frijol'
    """)
    op.execute("""
        UPDATE parcelas.cultivo SET
            separacion_cintas_sugerida_m = 1.50,
            marco_siembra_nota = 'La calabaza necesita marco amplio para la guía: '
                || 'de 1.5 a 2 m entre hileras.'
         WHERE clave = 'calabaza'
    """)


def downgrade():
    op.drop_constraint("fk_parcela_textura_suelo", "parcela",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("parcela", "textura_suelo_id", schema="parcelas")
    op.drop_table("textura_suelo", schema="parcelas")
    op.drop_column("cultivo", "marco_siembra_nota", schema="parcelas")
    op.drop_column("cultivo", "separacion_cintas_sugerida_m", schema="parcelas")
