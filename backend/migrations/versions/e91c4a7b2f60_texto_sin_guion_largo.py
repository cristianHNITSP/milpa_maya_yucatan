"""texto: fuera el guion largo de los datos ya sembrados

Revision ID: e91c4a7b2f60
Revises: a8e5c31f97d4
Create Date: 2026-08-25

El sistema de diseño (docs/SISTEMA-DE-DISENO-REFERENCIA.md §3.1) prohíbe el
guion largo `—` en texto que alguien lee, y permite solo el punto y el punto
medio. Los literales del código ya se corrigieron, pero eso solo arregla lo que
se cree A PARTIR DE AHORA: las filas sembradas antes conservan el guion, y son
justo las que se ven en el catálogo (observaciones de cada bomba, nombre del
proveedor, nombre de la fuente climatológica).

── Por qué barre TODAS las columnas de texto ────────────────────────────────
En vez de una lista escrita a mano de tabla/columna, se recorre el esquema con
el inspector. Una lista a mano envejece: en cuanto alguien añade una columna de
texto, deja de estar cubierta y nadie se entera. Recorrer el esquema no tiene
ese problema, y el filtro es estrecho de todos modos (solo toca filas que
contienen el carácter).

Solo se toca U+2014 (`—`). El guion CORTO de rango, U+2013 (`–`), se queda: en
`'72–144 VDC'` o `'30–300 VDC'` es parte del dato real, que es la excepción que
el propio §3 contempla.

── La transformación ────────────────────────────────────────────────────────
La misma regla que se aplicó a los literales: se corta en frases y la siguiente
arranca en mayúscula.

    "SKU sin confirmar — verificar con proveedor"
    → "SKU sin confirmar. Verificar con proveedor"

Se hace en Python y no con `regexp_replace` en SQL porque hay que poner la
mayúscula, y eso en SQL sale ilegible. Las filas afectadas son pocas (datos de
catálogo), así que traerlas y devolverlas no cuesta nada.
"""
import re

import sqlalchemy as sa
from alembic import op

revision = 'e91c4a7b2f60'
down_revision = 'a8e5c31f97d4'
branch_labels = None
depends_on = None

GUION = '—'

# Columnas que NO son texto para leer, aunque el tipo sea VARCHAR. Una URL con
# un guion largo sería parte de la dirección: romperla la deja inservible.
NO_TOCAR = ('url', 'ficha_tecnica_url', 'proveedor_url', 'password_hash', 'token', 'jti')


def sin_guion_largo(texto):
    """Corta en frases donde había un guion largo."""
    if not texto or GUION not in texto:
        return texto
    partes = [p.strip() for p in re.split(r'\s*' + GUION + r'\s*', texto) if p.strip()]
    if not partes:
        return texto.replace(GUION, '').strip()
    salida = partes[0]
    for p in partes[1:]:
        if salida.endswith('('):
            salida += p
            continue
        if not salida.endswith(('.', ':', ';', ',', '!', '?')):
            salida += '.'
        salida += ' ' + (p[0].upper() + p[1:] if p[:1].islower() else p)
    return salida


# Los NOMBRES DE FUENTE no se cortan en frases: son un rótulo, no una oración,
# y ahí el separador correcto es el punto medio (§3.1: `·` para unir datos
# cortos del mismo rango). Se fijan explícitamente para que la base quede EXACTA
# a los literales de seed.py y app/tasks.py; si se dejaran a la regla genérica
# quedarían con un punto y las dos versiones no coincidirían.
NOMBRES_FUENTE = {
    "Irradiación Solar por Municipio — INIFAP/CNA Yucatán":
        "Irradiación Solar por Municipio · INIFAP/CNA Yucatán",
    "Evaporación Potencial por Municipio — CNA Yucatán":
        "Evaporación Potencial por Municipio · CNA Yucatán",
    "Irradiación Solar — NASA POWER (ALLSKY_SFC_SW_DWN)":
        "Irradiación Solar · NASA POWER (ALLSKY_SFC_SW_DWN)",
}


def upgrade():
    bind = op.get_bind()
    insp = sa.inspect(bind)
    total = 0

    # Primero los rótulos, para que el barrido genérico de después ya no los
    # encuentre (su filtro busca el guion, y aquí ya no queda).
    fuente = sa.table('fuente_dato_climatico', sa.column('nombre'), schema='gis')
    for viejo, nuevo in NOMBRES_FUENTE.items():
        r = bind.execute(sa.update(fuente).where(sa.column('nombre') == viejo).values(nombre=nuevo))
        total += r.rowcount or 0

    for esquema in insp.get_schema_names():
        if esquema in ('information_schema', 'pg_catalog', 'pg_toast'):
            continue
        for tabla in insp.get_table_names(schema=esquema):
            if tabla == 'alembic_version':
                continue
            cols = insp.get_columns(tabla, schema=esquema)
            pk = insp.get_pk_constraint(tabla, schema=esquema).get('constrained_columns') or []
            # Sin clave primaria no hay forma segura de devolver cada fila a su
            # sitio; se deja tal cual antes que arriesgar un UPDATE masivo.
            if len(pk) != 1:
                continue
            textuales = [
                c['name'] for c in cols
                if isinstance(c['type'], (sa.String, sa.Text)) and c['name'] not in NO_TOCAR
            ]
            if not textuales:
                continue

            ref = sa.table(
                tabla,
                sa.column(pk[0]),
                *[sa.column(c) for c in textuales],
                schema=esquema,
            )
            filtro = sa.or_(*[sa.column(c).like('%' + GUION + '%') for c in textuales])
            filas = bind.execute(sa.select(ref).where(filtro)).mappings().all()

            for fila in filas:
                cambios = {}
                for c in textuales:
                    nuevo = sin_guion_largo(fila[c])
                    if nuevo != fila[c]:
                        cambios[c] = nuevo
                if cambios:
                    bind.execute(
                        sa.update(ref).where(sa.column(pk[0]) == fila[pk[0]]).values(**cambios)
                    )
                    total += 1

    print(f'  guion largo retirado de {total} fila(s)')


def downgrade():
    """No se puede deshacer, y fingir que sí sería peor.

    Para revertirlo habría que saber cuáles de los puntos que hay ahora eran
    antes un guion largo, y esa información no queda en ninguna parte. Un
    downgrade que "restaurara" algo estaría inventando. El upgrade no borra
    datos ni cambia el esquema: solo reescribe puntuación, así que quedarse sin
    vuelta atrás no bloquea nada.
    """
    pass
