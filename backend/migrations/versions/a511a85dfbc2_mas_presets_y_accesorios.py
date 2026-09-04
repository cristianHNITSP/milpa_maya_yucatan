"""Más opciones en los presets que ya existían, y presets de accesorios

Dos cosas, del mismo tipo.

1. Las tablas de presets nacieron con tres filas cada una y se quedaban
   cortas: entre "hilera angosta" (0.30 m) e "hilera media" (0.75 m) hay
   un salto donde cae bastante hortaliza real, y entre 0.75 y 1.50 cabe
   justo el marco de milpa amplio (0.90 m) que menciona el propio
   asistente. Se rellenan los huecos sin mover las que ya estaban, que
   pueden estar elegidas en parcelas vivas.

2. Los accesorios de la conducción (tés, codos, válvulas) no los da
   ningún catálogo: hay que suponerlos. Hoy se suponía `{"te": 1}` para
   cualquier instalación (`data/riego.py::ACCESORIOS_DEFECTO`), que es
   optimista: una línea bombeada lleva además, casi siempre, un check
   para que la bomba no se descebe y una válvula para poder cerrarla. Ese
   supuesto de menos hace que la CDT calculada salga baja, y una CDT baja
   elige una bomba que se queda corta. En vez de cambiar el número fijo
   por otro número fijo, se ofrecen opciones en lenguaje llano según cómo
   va el tendido, que es lo que el agricultor sí sabe contestar.

Los tres llevan filtro de malla. No es opcional en la práctica: el agua
de pozo trae arenilla y sin filtro se tapan los goteros, que es la avería
que mata una instalación de goteo. Y pesa: su K es 4.0, el segundo mayor
de la tabla después de la válvula de globo, así que omitirlo era
justamente subestimar la pérdida en la pieza que más pierde.

Las cantidades son ESTIMACIONES de instalación típica, no una medición.
Por eso la tabla se administra desde Flask-Admin: un técnico que conozca
el tendido real de la zona puede corregirlas sin tocar código.

Revision ID: a511a85dfbc2
Revises: f28f3fbb5451
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "a511a85dfbc2"
down_revision = "f28f3fbb5451"
branch_labels = None
depends_on = None


# Las claves nuevas, juntas, para que upgrade y downgrade no se
# desincronicen al editar una lista y olvidar la otra.
_SEPARACIONES_NUEVAS = ("cama_doble", "milpa_amplia", "marco_frutal")
_TEXTURAS_NUEVAS = ("franco_arenoso", "franco_arcilloso")


def upgrade():
    # ── 1. Huecos entre las separaciones que ya había ───────────────────
    op.execute("""
        INSERT INTO parcelas.separacion_cinta_preset
            (clave, nombre, como_se_reconoce, separacion_m, orden)
        VALUES
            ('cama_doble', 'Cama de dos hileras',
             'Dos hileras juntas sobre la misma cama y un paso ancho entre '
             || 'cama y cama. Común en hortaliza de traspatio.', 0.50, 2),
            ('milpa_amplia', 'Hilera de milpa amplia',
             'Milpa sembrada holgada, con paso para entrar a deshierbar '
             || 'sin pisar la planta.', 0.90, 4),
            ('marco_frutal', 'Marco de frutal joven',
             'Árboles jóvenes o guía muy separada, con mucha tierra sin '
             || 'sembrar entre línea y línea.', 1.20, 5)
    """)
    # Reordenar las que ya estaban para que la lista quede de menor a
    # mayor separación: angosta 0.30, cama_doble 0.50, media 0.75,
    # milpa_amplia 0.90, marco_frutal 1.20, ancha 1.50. Sin esto, 'media'
    # se quedaba en el 2 empatada con 'cama_doble' y el orden entre las dos
    # lo decidía el azar.
    op.execute("UPDATE parcelas.separacion_cinta_preset "
               "SET orden = 3 WHERE clave = 'media'")
    op.execute("UPDATE parcelas.separacion_cinta_preset "
               "SET orden = 6 WHERE clave = 'ancha'")

    # ── 2. Texturas intermedias ─────────────────────────────────────────
    #
    # Las tres que había saltan de 0.45 a 0.75 a 1.10, y en medio están
    # justo las dos mezclas más frecuentes. Se describen por lo que el
    # agricultor nota al regar, no por su nombre de laboratorio.
    op.execute("""
        INSERT INTO parcelas.textura_suelo
            (clave, nombre, como_se_reconoce, ancho_mojado_m, orden)
        VALUES
            ('franco_arenoso', 'Ligero, tira a arenoso',
             'El agua se va rápido pero alcanza a encharcar un momento. '
             || 'Apretado en la mano se junta y se desmorona enseguida.',
             0.60, 2),
            ('franco_arcilloso', 'Intermedio, tira a barroso',
             'Tarda en filtrar y se siente pegajoso mojado, pero no llega '
             || 'a agrietarse al secar como el barro puro.', 0.90, 4)
    """)
    op.execute("UPDATE parcelas.textura_suelo SET orden = 3 WHERE clave = 'franco'")
    op.execute("UPDATE parcelas.textura_suelo SET orden = 5 WHERE clave = 'arcilloso'")

    # ── 3. Accesorios de la conducción ──────────────────────────────────
    op.create_table(
        "accesorios_preset",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(30), unique=True, nullable=False),
        sa.Column("nombre", sa.String(80), nullable=False),
        sa.Column("como_se_reconoce", sa.String(300), nullable=True),
        # Mismo formato que `Parcela.accesorios`: {tipo: cantidad}, con los
        # tipos de `data/riego.py::FACTOR_K`. Un tipo que no esté en esa
        # tabla suma 0, así que no rompe nada, pero tampoco cuenta.
        sa.Column("accesorios", postgresql.JSONB, nullable=False),
        sa.Column("orden", sa.SmallInteger, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default=sa.true()),
        schema="parcelas",
    )
    op.add_column("parcela",
                  sa.Column("accesorios_preset_id", sa.Integer, nullable=True),
                  schema="parcelas")
    op.create_foreign_key(
        "fk_parcela_accesorios_preset", "parcela", "accesorios_preset",
        ["accesorios_preset_id"], ["id"],
        source_schema="parcelas", referent_schema="parcelas")

    # `::jsonb` explícito en los tres: sin el cast, una cadena partida con
    # `||` llega como `text` y Postgres no la convierte sola, así que la
    # tercera fila reventaba mientras las dos primeras (literales enteros)
    # pasaban. Mejor el cast en todas que depender de cómo quedó escrita
    # cada cadena.
    op.execute("""
        INSERT INTO parcelas.accesorios_preset
            (clave, nombre, como_se_reconoce, accesorios, orden)
        VALUES
            ('recto', 'Del pozo a la parcela, derecho',
             'La tubería va casi en línea recta, sin rodear nada.',
             ('{"te": 1, "valvula_compuerta": 1, "check": 1, '
              || '"filtro_malla": 1}')::jsonb, 1),
            ('una_vuelta', 'Con una vuelta',
             'La tubería tiene que rodear algo una vez, una casa, un '
             || 'árbol o una cerca, antes de llegar.',
             ('{"te": 1, "codo_90": 2, "valvula_compuerta": 1, "check": 1, '
              || '"filtro_malla": 1}')::jsonb, 2),
            ('varias_vueltas', 'Con varias vueltas',
             'El tendido da rodeos, sube y baja o va bordeando el terreno '
             || 'en vez de cruzarlo.',
             ('{"te": 2, "codo_90": 4, "codo_45": 2, "valvula_compuerta": 1, '
              || '"check": 1, "filtro_malla": 1}')::jsonb, 3)
    """)


def downgrade():
    op.drop_constraint("fk_parcela_accesorios_preset", "parcela",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("parcela", "accesorios_preset_id", schema="parcelas")
    op.drop_table("accesorios_preset", schema="parcelas")

    # Se sueltan las parcelas que hubieran elegido una de las nuevas antes
    # de borrarla, o la FK lo impediría.
    claves = "','".join(_SEPARACIONES_NUEVAS)
    op.execute(f"""
        UPDATE parcelas.parcela SET separacion_preset_id = NULL
         WHERE separacion_preset_id IN (
            SELECT id FROM parcelas.separacion_cinta_preset
             WHERE clave IN ('{claves}'))
    """)
    op.execute(f"DELETE FROM parcelas.separacion_cinta_preset "
               f"WHERE clave IN ('{claves}')")
    op.execute("UPDATE parcelas.separacion_cinta_preset "
               "SET orden = 2 WHERE clave = 'media'")
    op.execute("UPDATE parcelas.separacion_cinta_preset "
               "SET orden = 3 WHERE clave = 'ancha'")

    claves_t = "','".join(_TEXTURAS_NUEVAS)
    op.execute(f"""
        UPDATE parcelas.parcela SET textura_suelo_id = NULL
         WHERE textura_suelo_id IN (
            SELECT id FROM parcelas.textura_suelo WHERE clave IN ('{claves_t}'))
    """)
    op.execute(f"DELETE FROM parcelas.textura_suelo WHERE clave IN ('{claves_t}')")
    op.execute("UPDATE parcelas.textura_suelo SET orden = 2 WHERE clave = 'franco'")
    op.execute("UPDATE parcelas.textura_suelo SET orden = 3 WHERE clave = 'arcilloso'")
