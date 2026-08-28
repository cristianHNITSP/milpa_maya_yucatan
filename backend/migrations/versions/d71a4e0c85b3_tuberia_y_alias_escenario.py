"""calculos: la tubería por omisión sale del código y entra a la tabla

Revision ID: d71a4e0c85b3
Revises: c60d8f21a495
Create Date: 2026-08-28 11:20:00.000000

Auditando qué entra de verdad al cálculo salió que tres valores que
mueven la CDT seguían viviendo en `engine.py`:

    LONGITUD_TUBERIA_DEFECTO      24.0 m
    DIAMETRO_TUBERIA_DEFECTO_PULG  2.0 pulgadas
    ACCESORIOS_DEFECTO             una Te

Son sobrescribibles por parcela —las columnas existen desde la fase 5—
pero **ninguna parcela los tiene puestos**: 0 de 2. O sea que hoy TODOS
los dimensionamientos del estado corren con la tubería de la parcela de
Valladolid, que es de donde salieron esos números, y no hay forma de
cambiarlo sin desplegar.

Pesan poco —fricción más accesorios son ~1.05 m de una CDT de 42-43 m,
un 2.4 %— pero la inconsistencia sí importa: la lluvia efectiva, el
abatimiento, las eficiencias y hasta el costo de montaje se editan desde
el panel, y estos tres no. Que un supuesto sea chico no es razón para
esconderlo.

Pasan a `calculos.parametro` con el mismo valor que tenían, así que el
comportamiento no cambia al desplegar. `engine.py` conserva sus
constantes como último respaldo para cuando no hay base (pruebas
unitarias), igual que hace `parametros._RESPALDO`.

El orden de precedencia queda, de más fuerte a más débil:

    lo que diga la parcela  >  la tabla de parámetros  >  el código
"""
from alembic import op
import sqlalchemy as sa

revision = 'd71a4e0c85b3'
down_revision = 'c60d8f21a495'
branch_labels = None
depends_on = None

PARAMS = [
    ("longitud_tuberia_m", 24.0, "m",
     "Informe de Valladolid: 24 m de tuberia/manguera principal.",
     "Longitud de la conduccion cuando la parcela no la declara. Entra en "
     "Darcy-Weisbach. Si la parcela tiene su propia longitud, manda la "
     "parcela."),
    ("diametro_tuberia_pulg", 2.0, "pulgadas",
     "Informe de Valladolid: tuberia principal de 2\" (50 mm).",
     "Diametro interno de la conduccion cuando la parcela no lo declara. "
     "Pesa mucho: la perdida va con la quinta potencia inversa del "
     "diametro, asi que media pulgada menos multiplica la friccion."),
    ("accesorios_te", 1.0, "piezas",
     "Informe de Valladolid: una union tipo Te, K = 1.7.",
     "Cuantas Te se asumen cuando la parcela no lista sus accesorios. Los "
     "factores K viven aparte, en calculos.accesorio_k."),
]


def upgrade():
    for clave, valor, unidad, fuente, desc in PARAMS:
        for escenario in ("neutro", "estudio"):
            op.execute(sa.text("""
                INSERT INTO calculos.parametro
                    (clave, escenario, valor, unidad, fuente, descripcion,
                     actualizado_en)
                VALUES (:c, :e, :v, :u, :f, :d, NOW())
                ON CONFLICT (clave, escenario) DO UPDATE
                   SET valor = EXCLUDED.valor, actualizado_en = NOW()
            """).bindparams(c=clave, e=escenario, v=valor, u=unidad,
                            f=fuente, d=desc))


def downgrade():
    op.execute("DELETE FROM calculos.parametro WHERE clave IN "
               "('longitud_tuberia_m', 'diametro_tuberia_pulg', 'accesorios_te')")
