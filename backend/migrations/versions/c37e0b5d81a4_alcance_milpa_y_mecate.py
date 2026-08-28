"""parcelas: solo la milpa y solo los dos riegos que se usan. Y el mecate.

Revision ID: c37e0b5d81a4
Revises: b26d9f4a03c1
Create Date: 2026-08-28 20:00:00.000000

── Se acota el alcance a lo que el proyecto es ─────────────────────────

CULTIVOS. El catálogo ofrecía siete. El proyecto es de milpa maya, y la
milpa es tres cultivos sembrados juntos —maíz, frijol y calabaza—, la
tríada que en Yucatán se siembra en el mismo hoyo. Hortalizas, frutales,
pastizal y chile habanero se DESACTIVAN: no se borran, siguen con su Kc
y sus etapas cargadas por si el alcance crece, pero dejan de ofrecerse
en el pintor y de proponerse en el cálculo.

Ofrecer un cultivo que nadie del proyecto va a sembrar no es
generosidad: es una opción más donde equivocarse, con un Kc que nadie
ha validado para esta región.

MÉTODOS DE RIEGO. Igual: quedan goteo y aspersión, que son los que se
instalan. Microaspersión y manual se desactivan.

Ojo con el manual: su `aprovechamiento` es 0.60 y su presión 2 m, así
que era la opción que hacía parecer barato un sistema que en la práctica
nadie va a montar con bombeo solar. Desactivarlo quita una salida falsa.

Ninguna parcela existente se rompe: la desactivación oculta el catálogo
de las listas, pero las parcelas que ya referencian un cultivo o un
método lo conservan (las FK son NO ACTION y el backend cuenta las
referencias antes de dejar borrar).

── El mecate ───────────────────────────────────────────────────────────

En Yucatán la tierra no se mide en hectáreas, se mide en mecates: 20 × 20
metros, 400 m². La parcela de Valladolid son "4 mecates" en el informe,
y media hectárea son 12.5 mecates.

Entra como parámetro para que las propuestas puedan hablar en la unidad
en la que el agricultor piensa, y para que el cálculo de cinta y de
sectores se pueda expresar por mecate. No cambia ninguna cuenta: 400 m²
son 400 m² se llamen como se llamen.
"""
from alembic import op
import sqlalchemy as sa

revision = 'c37e0b5d81a4'
down_revision = 'b26d9f4a03c1'
branch_labels = None
depends_on = None

MILPA = ("Maíz / Milpa", "Frijol", "Calabaza")
RIEGOS = ("goteo", "aspersion")


def upgrade():
    op.execute(sa.text("""
        UPDATE parcelas.cultivo SET activo = false
         WHERE nombre NOT IN :milpa
    """).bindparams(sa.bindparam("milpa", value=MILPA, expanding=True)))
    op.execute(sa.text("""
        UPDATE parcelas.metodo_riego SET activo = false
         WHERE clave NOT IN :riegos
    """).bindparams(sa.bindparam("riegos", value=RIEGOS, expanding=True)))

    for escenario in ("neutro", "estudio"):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro
                (clave, escenario, valor, unidad, fuente, descripcion, actualizado_en)
            VALUES ('area_mecate_m2', :e, 400, 'm2', :f, :d, NOW())
            ON CONFLICT (clave, escenario) DO UPDATE SET valor = EXCLUDED.valor
        """).bindparams(e=escenario,
            f="Unidad tradicional de superficie en Yucatan: 20 x 20 m.",
            d="Superficie de un mecate. En Yucatan la tierra se mide asi, no "
              "en hectareas: la parcela de Valladolid son 4 mecates y media "
              "hectarea son 12.5. Sirve para expresar la propuesta en la "
              "unidad en que el agricultor piensa; no cambia ninguna cuenta."))


def downgrade():
    op.execute("UPDATE parcelas.cultivo SET activo = true")
    op.execute("UPDATE parcelas.metodo_riego SET activo = true")
    op.execute("DELETE FROM calculos.parametro WHERE clave = 'area_mecate_m2'")
