"""calculos: el costo de montaje por módulo, para comparar arreglos y no módulos

Revision ID: a38f6b1d02e7
Revises: f27c8a05e3b1
Create Date: 2026-08-28 07:30:00.000000

El selector elegía el panel de `precio_mxn` más bajo. Mientras los
precios del catálogo venían de listados viejos e inflados, el orden nunca
cambiaba y el defecto no se veía. Al corregirlos contra ficha salió:

    para 2.382 kWp        módulos      con montaje
      8 x ERDM   310 W    $14,701.60   $25,901.60
      5 x TRINA  505 W    $15,514.95   $22,514.95   <- el barato de verdad
      5 x JASolar 540 W   $16,455.00   $23,455.00

El módulo más barato por watt daba el arreglo más caro. Ocho paneles
chicos ahorran $813 en módulos y cuestan tres estructuras, tres juegos de
herrajes y tres instalaciones más que cinco grandes.

── De dónde sale la cifra ──────────────────────────────────────────────

Precios de instalación en México 2025-2026, consultados en varias guías
de instaladores (solarhub.mx, dilaesolar.com, soltactic.mx, nxtsolar.mx,
luminaenergy.com.mx):

    mano de obra          $200 - $400 por panel instalado
    estructura de montaje $5,000 - $12,000 por sistema

Para un arreglo chico de 4 a 8 módulos, prorratear la estructura da del
orden de $800 a $1,200 por panel; sumada la mano de obra, entre $1,000 y
$1,600. Se toma:

    neutro   $1,400   el extremo prudente del rango
    estudio  $  900   el optimista, coherente con el resto del escenario

Es un costo MARGINAL por módulo, no un presupuesto: no incluye inversor,
cableado de continua ni obra civil, porque lo que se compara son
alternativas que solo se diferencian en cuántos módulos llevan, y esos
rubros son casi iguales entre ellas.

Va a `calculos.parametro` y no al código —igual que la lluvia efectiva o
el abatimiento— para que se pueda ajustar sin desplegar cuando se tenga
un dato propio de la región, y para que viaje en `supuestos` donde
cualquiera lo pueda discutir.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a38f6b1d02e7'
down_revision = 'f27c8a05e3b1'
branch_labels = None
depends_on = None

# `fuente` es varchar(200): la cita corta va aqui y el detalle en la
# descripcion, que es texto libre.
FUENTE = ("Guias de instaladores MX 2025-2026: mano de obra $200-400 por panel "
          "mas prorrateo de estructura ($5,000-12,000 por sistema) sobre un "
          "arreglo de 4 a 8 modulos.")


def upgrade():
    for escenario, valor in (("neutro", 1400.0), ("estudio", 900.0)):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro
                (clave, escenario, valor, unidad, fuente, descripcion,
                 actualizado_en)
            VALUES ('costo_montaje_por_panel_mxn', :esc, :val, 'MXN/modulo',
                    :fuente, :desc, NOW())
            ON CONFLICT (clave, escenario) DO UPDATE
               SET valor = EXCLUDED.valor, fuente = EXCLUDED.fuente,
                   actualizado_en = NOW()
        """).bindparams(esc=escenario, val=valor, fuente=FUENTE, desc=(
            "Lo que cuesta montar un modulo mas: su parte de estructura, "
            "herrajes, cableado y mano de obra. Hace que el selector compare "
            "el costo del ARREGLO y no el precio del modulo suelto. Es un "
            "costo MARGINAL por modulo, no un presupuesto: excluye inversor, "
            "cableado de continua y obra civil, porque las alternativas que "
            "se comparan solo se diferencian en cuantos modulos llevan y esos "
            "rubros son casi iguales entre ellas.")))


def downgrade():
    op.execute("DELETE FROM calculos.parametro "
               "WHERE clave = 'costo_montaje_por_panel_mxn'")
