"""parcelas: la separación de CINTAS y la de GOTEROS dejan de ser la misma cosa

Revision ID: f2a840cd61b7
Revises: e5c73b19d8a0

Hasta aquí solo existía «separación», y significaba de una manguera a la
siguiente. Pero en goteo hay DOS separaciones, y no son intercambiables:

  · entre CINTAS   — de una manguera a la otra. Va al denominador de la
                     fracción mojada Y a los metros de cinta que se compran.
  · entre GOTEROS  — de un gotero al siguiente a lo largo de la MISMA
                     manguera. Va al caudal por metro (hoy supuesto en
                     3.33 L/h·m), que dimensiona la bomba.

── Por qué dos columnas y no una con bandera ───────────────────────────

Porque el error que hay que impedir es que alguien conteste a la pregunta
equivocada, y una bandera no lo impide: lo registra. Si un espaciamiento
de goteros de 0.30 m entra como separación de cintas, pasan dos cosas a la
vez y ninguna avisa:

  · la fracción mojada da 0.75/0.30 → recortada a 1.0, o sea «se riega
    toda la superficie», que es la descripción de la aspersión;
  · y los metros de cinta a comprar salen 2.5 veces de más.

Con dos columnas y dos rangos (cintas 0.30-3.00 m, goteros 0.10-1.00 m) un
valor en el campo equivocado REVIENTA en vez de calcularse.

── Lo existente ────────────────────────────────────────────────────────

`eje` es NOT NULL y SIN `server_default`: la migración escribe
'entre_cintas' en las seis filas con un UPDATE explícito, porque eso es lo
que significan hoy. Es una afirmación sobre datos conocidos, no un valor
por omisión esperando a que alguien lo mire.

Los seis presets de goteros que se siembran vienen con `como_se_reconoce`
en términos de campo —cuántos goteros hay en un metro de manguera, que es
algo que se cuenta agachándose— y no con la textura del suelo, que es lo
que el agricultor no sabe nombrar.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "f2a840cd61b7"
down_revision = "e5c73b19d8a0"
branch_labels = None
depends_on = None

ESQUEMA = "parcelas"

# clave, nombre, como_se_reconoce, separacion_m, orden, fuente
GOTEROS = (
    ("goteros_10", "Goteros muy juntos",
     "En un metro de manguera cuentas unos 10 goteros. Se usa en tierra "
     "muy arenosa, donde el agua baja recta y no se abre de lado.",
     0.100, 11, None),
    ("goteros_15", "Goteros juntos",
     "Unos 7 goteros en cada metro de manguera.", 0.150, 12, None),
    ("goteros_20", "Separación de hortaliza",
     "Unos 5 goteros en cada metro. Es lo común en hortaliza de traspatio.",
     0.200, 13, None),
    ("goteros_30", "La más común",
     "Poco más de 3 goteros en cada metro. Es la que trae la cinta que más "
     "se consigue en la región.",
     0.300, 14, "Cinta del catálogo del sistema: goteros cada 30 cm a 1.0 L/h"),
    ("goteros_40", "Goteros separados",
     "Entre 2 y 3 goteros en cada metro.", 0.400, 15, None),
    ("goteros_50", "Goteros muy separados",
     "2 goteros en cada metro. Solo si la tierra es pesada y el agua se "
     "abre mucho de lado.",
     0.500, 16, None),
)


def upgrade():
    op.add_column("separacion_cinta_preset",
                  sa.Column("eje", sa.String(20), nullable=True), schema=ESQUEMA)
    # Lo que ya estaba SIGNIFICA entre cintas. Se afirma, no se supone.
    op.execute(f"UPDATE {ESQUEMA}.separacion_cinta_preset SET eje = 'entre_cintas'")
    op.alter_column("separacion_cinta_preset", "eje", nullable=False, schema=ESQUEMA)
    op.create_check_constraint(
        "ck_separacion_preset_eje", "separacion_cinta_preset",
        "eje IN ('entre_cintas', 'entre_goteros')", schema=ESQUEMA)

    for clave, nombre, como, sep, orden, fuente in GOTEROS:
        op.execute(sa.text(
            f"INSERT INTO {ESQUEMA}.separacion_cinta_preset "
            "(clave, nombre, como_se_reconoce, eje, separacion_m, fuente, orden, activo) "
            "VALUES (:c, :n, :r, 'entre_goteros', :s, :f, :o, true) "
            "ON CONFLICT (clave) DO NOTHING"
        ).bindparams(c=clave, n=nombre, r=como, s=sep, f=fuente, o=orden))

    op.add_column("parcela", sa.Column("separacion_goteros_m", sa.Numeric(5, 3),
                                       nullable=True), schema=ESQUEMA)
    op.add_column("parcela", sa.Column("gotero_preset_id", sa.Integer(),
                                       nullable=True), schema=ESQUEMA)
    op.create_foreign_key("fk_parcela_gotero_preset", "parcela",
                          "separacion_cinta_preset", ["gotero_preset_id"], ["id"],
                          source_schema=ESQUEMA, referent_schema=ESQUEMA)

    op.add_column("parcela_cultivo", sa.Column("separacion_goteros_m",
                                               sa.Numeric(5, 3), nullable=True),
                  schema=ESQUEMA)
    op.create_check_constraint(
        "ck_parcela_cultivo_separacion_goteros", "parcela_cultivo",
        "separacion_goteros_m IS NULL OR "
        "(separacion_goteros_m > 0 AND separacion_goteros_m <= 1)",
        schema=ESQUEMA)


def downgrade():
    op.drop_constraint("ck_parcela_cultivo_separacion_goteros", "parcela_cultivo",
                       schema=ESQUEMA)
    op.drop_column("parcela_cultivo", "separacion_goteros_m", schema=ESQUEMA)
    op.drop_constraint("fk_parcela_gotero_preset", "parcela", schema=ESQUEMA)
    op.drop_column("parcela", "gotero_preset_id", schema=ESQUEMA)
    op.drop_column("parcela", "separacion_goteros_m", schema=ESQUEMA)
    op.execute(
        f"DELETE FROM {ESQUEMA}.separacion_cinta_preset WHERE eje = 'entre_goteros'")
    op.drop_constraint("ck_separacion_preset_eje", "separacion_cinta_preset",
                       schema=ESQUEMA)
    op.drop_column("separacion_cinta_preset", "eje", schema=ESQUEMA)
