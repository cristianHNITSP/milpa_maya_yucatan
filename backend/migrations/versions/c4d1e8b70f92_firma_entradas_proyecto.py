"""Huella de las entradas con las que se calculó cada dimensionamiento.

── Qué defecto cierra ──────────────────────────────────────────────────────

Un `ProyectoDimensionamiento` no tenía forma de saber si seguía
correspondiendo a su parcela. Lo ÚNICO que lo marcaba obsoleto era cambiar el
TRAZO (`gis/routes.py::actualizar_parcela`), así que todos los demás caminos
que mueven las entradas del cálculo lo dejaban intacto:

  · mover el pozo de la Zona 1 (PATCH /parcelas/<id>)
  · mover el pozo, girar el equipo o redibujar la tubería de una zona 2+
    (PATCH /parcelas/<id>/zonas/<n>)
  · anexar una zona (POST /parcelas/<id>/zonas)
  · quitar una zona (DELETE /parcelas/<id>/zonas/<n>)
  · repartir los mecates entre bombas (POST /parcelas/<id>/zonas/reasignar)
  · repintar los cultivos o cambiarles el método de riego

En todos ellos la pantalla seguía enseñando la bomba, el CDT y el costo
VIEJOS como si valieran. Y peor: como la propuesta contaba como vigente, los
paneles de entrada del detalle ("Riego por cultivo", "Riego medido") se
quedaban bloqueados protegiendo un cálculo que ya no existía.

Reportado tal cual: "al momento de editar los pozos los cálculos anteriores
se invalidan y ya no deben mostrarse, hasta que ya nuevamente calcule".

── Por qué una huella y no un `if` en cada endpoint ────────────────────────

Porque el defecto ERA eso: la invalidación vivía en un solo camino y los
otros seis no la tenían. Con la huella guardada, la comparación se hace al
LEER (`ProyectoDimensionamiento.entradas_cambiaron`), así que no hay endpoint
que se pueda olvidar — ni los que existan mañana. Mismo patrón que
`desactualizado`, que ya se deriva comparando `version_capacidades` contra
`VERSION_CAPACIDADES_ACTUAL` en vez de migrar datos.

── Nullable, y sin backfill ────────────────────────────────────────────────

Los proyectos que ya existen se quedan con `NULL`, y `NULL` NO cuenta como
obsoleto: no se sabe con qué entradas se calcularon, y borrar de la pantalla
un dimensionamiento bueno por no tener su huella sería peor que el defecto
que esto arregla. Se sella en el siguiente guardado. Calcular la huella de
cada proyecto existente aquí sería además una mentira: diría "se calculó con
la parcela tal como está HOY", que es justamente lo que no sabemos.

Revision ID: c4d1e8b70f92
Revises: b3f7a09e5c14
"""
from alembic import op
import sqlalchemy as sa

revision = "c4d1e8b70f92"
down_revision = "b3f7a09e5c14"
branch_labels = None
depends_on = None


def upgrade():
    # 32 caracteres: es el prefijo de un sha256 hexadecimal, el mismo largo
    # que ya usa la firma del precálculo (`por_zona.firma_de_entradas`).
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("firma_entradas", sa.String(length=32), nullable=True),
        schema="calculos",
    )


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "firma_entradas", schema="calculos")
