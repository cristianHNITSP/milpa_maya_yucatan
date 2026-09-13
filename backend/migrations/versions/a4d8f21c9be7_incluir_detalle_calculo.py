"""Preferencia del usuario: incluir el detalle del cálculo en el documento

`incluir_detalle_calculo` en `usuario` — si el PDF que se genera al
guardar una propuesta (POST /api/calculos/proyectos/guardar) lleva el
anexo con cada fórmula y los valores que entraron en ella (tipo
"tecnico" en reportes.reporte) o no (tipo "propuesta", el default).

Vive en la base porque es del USUARIO, no del dispositivo: se pidió
explícito que sea persistente entre proyectos futuros. El checkbox que
lo prende/apaga vive en MecateDetalleModal.jsx, no en MiResumenPage.jsx
(esa pantalla es para REGENERAR el documento de un proyecto ya
guardado, un caso distinto).

Revision ID: a4d8f21c9be7
Revises: f4a92b1c8de3
"""
from alembic import op
import sqlalchemy as sa


revision = "a4d8f21c9be7"
down_revision = "f4a92b1c8de3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "usuario",
        sa.Column(
            "incluir_detalle_calculo", sa.Boolean(),
            nullable=False, server_default=sa.text("false"),
        ),
    )


def downgrade():
    op.drop_column("usuario", "incluir_detalle_calculo")
