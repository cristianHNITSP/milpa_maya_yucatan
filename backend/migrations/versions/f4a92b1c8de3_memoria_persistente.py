"""calculos: el detalle del cálculo pasa a persistir de verdad

Revision ID: f4a92b1c8de3
Revises: e83c1a45d70f

`escenarios_calculados` guarda el resultado completo del motor, y de ahí
sale la memoria de cálculo —las doce iteraciones, cada fórmula con sus
valores sustituidos— que ven el documento técnico y la pantalla de
detalle.

El problema: no se estaba guardando siempre. De los proyectos vivos,
cinco tenían el JSON `null` y tres solo el escenario alterno. O sea que
para la mayoría no había con qué reconstruir el cálculo, y la memoria
salía vacía justo donde más falta hace: en una propuesta ya entregada.

── Por qué NO se guarda la memoria ya armada ───────────────────────────

Sería un dato derivado duplicado, y este proyecto ya sabe cómo acaba eso:
una copia esperando a divergir. Si mañana se corrige un texto o se añade
un paso, los proyectos viejos seguirían enseñando la versión antigua sin
que nada avise. Lo que tiene que persistir es la FUENTE —el resultado del
motor— y la memoria se arma al leer, siempre con el código de hoy sobre
los números de aquel día.

── Lo que hace esta migración ──────────────────────────────────────────

Normaliza el JSON `null` a NULL de verdad. Parece cosmético y no lo es:
con `null` dentro, `jsonb_typeof` devuelve 'null' y cualquier consulta que
pregunte por las claves revienta —pasó al auditar esto—. Un NULL de SQL
dice «no hay»; un `null` de JSON dice «hay un valor, y es nulo», que es
otra cosa y ninguna consulta lo espera.

Los proyectos anteriores no se pueden rellenar: haría falta recalcularlos,
y recalcular hoy daría otros números que los que se entregaron. Se quedan
sin memoria y el documento lo dice con todas sus letras, que es lo honesto.

Create Date: 2026-09-06
"""
from alembic import op

revision = "f4a92b1c8de3"
down_revision = "e83c1a45d70f"
branch_labels = None
depends_on = None

TABLA = "calculos.proyecto_dimensionamiento"


def upgrade():
    op.execute(f"""
        UPDATE {TABLA} SET escenarios_calculados = NULL
         WHERE escenarios_calculados IS NOT NULL
           AND jsonb_typeof(escenarios_calculados) <> 'object'
    """)
    op.execute(f"""
        COMMENT ON COLUMN {TABLA}.escenarios_calculados IS
        'Resultado COMPLETO del motor por escenario: {{"neutro": {{...}}, "estudio": {{...}}}}. '
        'Es la fuente de la memoria de cálculo (app/calculos/memoria.py), que se '
        'arma al leer y nunca se guarda derivada. Tiene que contener SIEMPRE el '
        'escenario del propio proyecto: sin él no hay cómo reconstruir su cálculo.'
    """)


def downgrade():
    op.execute(f"COMMENT ON COLUMN {TABLA}.escenarios_calculados IS NULL")
