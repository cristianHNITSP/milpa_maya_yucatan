"""Dimensionar sin cuenta: el invitado

Se puede dimensionar una parcela sin registrarse. Para que eso funcione sin
abrir un agujero en todo lo demás, un invitado NO es un caso especial que
haya que contemplar en cada consulta: es un `Usuario` de verdad, con su fila
y su rol. Así las parcelas, los proyectos, la auditoría y las estadísticas
lo cuentan sin que ninguna de esas partes tenga que enterarse de nada.

Tres columnas y un rol:

  · `es_invitado` — la marca. Se apaga al registrarse.
  · `invitado_expira_en` — el almacenamiento es TEMPORAL. Sin fecha, cada
    persona que abre la aplicación y traza un cuadro deja una fila para
    siempre.
  · `adjudicado_en` — cuándo dejó de ser invitado. Al registrarse NO se
    copia el trabajo a una cuenta nueva: esta misma fila SE CONVIERTE en la
    cuenta. Copiar obligaría a mover parcelas, proyectos, reportes y
    auditoría, y cualquiera que se quedara atrás sería trabajo perdido del
    agricultor. Así no se mueve nada y la traza queda intacta.

El rol `invitado` va en nivel 10: por encima de solo-lectura (0), que ni
siquiera puede dimensionar, y por debajo de agricultor (20), que es quien
guarda de verdad. Lo que un invitado no puede hacer se decide por nivel,
como todo lo demás del sistema.

Revision ID: 8ffeedf79f10
Revises: ed61e9e77941
"""
from alembic import op
import sqlalchemy as sa


revision = "8ffeedf79f10"
down_revision = "ed61e9e77941"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "usuario",
        sa.Column("es_invitado", sa.Boolean(), nullable=False,
                  server_default=sa.false()),
    )
    op.add_column(
        "usuario",
        sa.Column("invitado_expira_en", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "usuario",
        sa.Column("adjudicado_en", sa.DateTime(timezone=True), nullable=True),
    )
    # Para barrer los caducados sin recorrer la tabla entera. Parcial: las
    # cuentas de verdad son la inmensa mayoría de las filas y no tienen nada
    # que hacer en este índice.
    op.create_index(
        "ix_usuario_invitado_expira",
        "usuario",
        ["invitado_expira_en"],
        unique=False,
        postgresql_where=sa.text("es_invitado"),
    )

    # El rol. `es_sistema` porque lo asigna el propio flujo de invitado, no
    # una persona desde el panel, y borrarlo dejaría el flujo sin rol que
    # dar.
    op.execute("""
        INSERT INTO rol (clave, nombre, descripcion, nivel, es_sistema,
                              created_at, updated_at)
        VALUES ('invitado', 'Invitado',
                'Dimensiona sin cuenta. Puede calcular y descargar su '
                'propuesta, no guardarla.',
                10, true, NOW(), NOW())
        ON CONFLICT (clave) DO NOTHING
    """)


def downgrade():
    op.execute("DELETE FROM rol WHERE clave = 'invitado'")
    op.drop_index("ix_usuario_invitado_expira", table_name="usuario")
    op.drop_column("usuario", "adjudicado_en")
    op.drop_column("usuario", "invitado_expira_en")
    op.drop_column("usuario", "es_invitado")
