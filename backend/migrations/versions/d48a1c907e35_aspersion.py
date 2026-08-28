"""catalogo: aspersión — emisores, y el método deja de costearse con cinta

Revision ID: d48a1c907e35
Revises: c37e0b5d81a4
Create Date: 2026-08-28 21:30:00.000000

Al conectar la distribución dentro de la parcela quedó un defecto que
solo se ve corriendo los dos métodos: **una propuesta de aspersión venía
presupuestada con 6 667 m de cinta de goteo**. La función de reparto
elegía cualquier producto de material `cinta_goteo` sin mirar con qué se
va a regar.

Costaba $9,585 de un material que no se iba a usar, y peor: no cotizaba
nada de lo que sí hace falta.

── Qué necesita la aspersión y no estaba ───────────────────────────────

Un emisor no es un tubo. Se define por lo que entrega y hasta dónde
llega, no por su diámetro:

    caudal_lph   litros por hora que tira el emisor
    alcance_m    radio que moja (0 en la cinta: moja donde está)

Con esos dos, el número de aspersores sale de la geometría, igual que
los metros de cinta:

    marco de riego = alcance x factor de traslape
    aspersores = superficie / marco²

El traslape existe porque un aspersor no reparte parejo: moja mucho
cerca y poco en el borde, así que los círculos tienen que encimarse o
quedan zonas secas entre ellos. La literatura de riego usa entre 50 % y
65 % del diámetro como separación; se toma 0.60 y entra como parámetro,
no como constante.

── Specs cargadas, precios no ──────────────────────────────────────────

Aspersor de impacto de 1/2", que es el formato agrícola común en México:
caudal 654-1212 L/h, radio 8-13 m, presión de trabajo 1.75-5 bar. Los
rangos son de ficha de fabricante y son verificables; el PRECIO no se
encontró publicado en un proveedor mexicano —Hydro Environment lo lista
pero su sitio bloquea la lectura automática— así que queda en NULL para
que el bot lo llene. Un hueco declarado antes que un número inventado.

Se cargan dos puntos del rango, no uno: el de baja presión (654 L/h,
8 m) y el de media (1212 L/h, 13 m). A 3 bar los dos caben en la presión
que `metodo_riego.aspersion` ya declara (30 m = 2.94 bar), pero mueven
mucho el conteo: con 8 m de alcance hacen falta 4 veces más aspersores
que con 13.

── La fracción mojada no aplica a aspersión ────────────────────────────

`fraccion_mojada` divide el ancho de la banda húmeda entre la separación
entre cintas. En aspersión no hay bandas: se moja toda la superficie. La
fracción es 1.0 y la geometría de goteo no debe usarse — se corrige en
`desde_parcela.py`.
"""
from alembic import op
import sqlalchemy as sa

revision = 'd48a1c907e35'
down_revision = 'c37e0b5d81a4'
branch_labels = None
depends_on = None

FUENTE = ("Rangos de ficha de aspersor de impacto agricola 1/2\" "
          "(2026-08-28): caudal 654-1212 L/h, radio 8-13 m, presion de "
          "trabajo 1.75-5 bar. PRECIO POR VERIFICAR: no se hallo publicado "
          "en proveedor mexicano.")

ASPERSORES = [
    ("Aspersor de impacto 1/2\" baja presion", 654.0, 8.0, 1.75),
    ("Aspersor de impacto 1/2\" media presion", 1212.0, 13.0, 3.5),
]


def upgrade():
    # Un emisor se define por lo que entrega y hasta donde llega.
    op.add_column("tuberia", sa.Column("caudal_lph", sa.Numeric(8, 2)),
                  schema="catalogo")
    op.add_column("tuberia", sa.Column("alcance_m", sa.Numeric(5, 2)),
                  schema="catalogo")

    op.drop_constraint("ck_tuberia_material", "tuberia",
                       schema="catalogo", type_="check")
    op.create_check_constraint(
        "ck_tuberia_material", "tuberia",
        "material IN ('pvc','pead','poliducto','manguera','cinta_goteo','aspersor')",
        schema="catalogo")

    # La cinta ya cargada: 1 L/h cada 30 cm = 3.33 L/h por metro. Moja
    # donde esta, asi que su alcance es 0.
    op.execute("""
        UPDATE catalogo.tuberia SET caudal_lph = 3.33, alcance_m = 0
         WHERE material = 'cinta_goteo'
    """)

    for modelo, caudal, alcance, bar in ASPERSORES:
        op.execute(sa.text("""
            INSERT INTO catalogo.tuberia
                (modelo, material, diametro_nominal_pulg, diametro_interior_mm,
                 clase_presion, presion_max_kg_cm2, longitud_tramo_m,
                 caudal_lph, alcance_m, specs_fuente, activo, created_at)
            VALUES (:m, 'aspersor', 0.5, 12.7, :cl, :kg, 1, :q, :a, :f,
                    true, NOW())
            ON CONFLICT (modelo) DO NOTHING
        """).bindparams(m=modelo, cl=f"{bar} bar", kg=bar * 1.0197,
                        q=caudal, a=alcance, f=FUENTE))

    for escenario in ("neutro", "estudio"):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro
                (clave, escenario, valor, unidad, fuente, descripcion, actualizado_en)
            VALUES ('traslape_aspersion', :e, 0.60, 'fraccion', :f, :d, NOW())
            ON CONFLICT (clave, escenario) DO UPDATE SET valor = EXCLUDED.valor
        """).bindparams(e=escenario,
            f="Literatura de riego por aspersion: separacion entre 50 % y "
              "65 % del diametro mojado para cobertura uniforme.",
            d="Que fraccion del DIAMETRO mojado se usa como separacion entre "
              "aspersores. Un aspersor moja mucho cerca y poco en el borde, "
              "asi que los circulos tienen que encimarse o quedan zonas "
              "secas. Con 0.60, un aspersor de 13 m de radio se coloca cada "
              "15.6 m."))


def downgrade():
    op.execute("DELETE FROM calculos.parametro WHERE clave = 'traslape_aspersion'")
    op.execute("DELETE FROM catalogo.tuberia WHERE material = 'aspersor'")
    op.drop_constraint("ck_tuberia_material", "tuberia",
                       schema="catalogo", type_="check")
    op.create_check_constraint(
        "ck_tuberia_material", "tuberia",
        "material IN ('pvc','pead','poliducto','manguera','cinta_goteo')",
        schema="catalogo")
    for col in ("caudal_lph", "alcance_m"):
        op.drop_column("tuberia", col, schema="catalogo")
