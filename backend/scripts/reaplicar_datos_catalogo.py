#!/usr/bin/env python3
"""Vuelve a aplicar las migraciones DE DATOS del catálogo sobre la base actual.

    docker exec simdes-api python scripts/reaplicar_datos_catalogo.py [--dry-run]

── Por qué existe ──────────────────────────────────────────────────────
Seis migraciones de Alembic no cambian el esquema: escriben DATOS del
catálogo investigados a mano (medidas de los módulos, distribuidores que
sí venden cada marca, enlaces verificados uno a uno, precios con ficha,
las fichas de Solarever). Alembic las corre UNA vez y las da por hechas.

Eso falla de dos maneras, y las dos pasaron:
  · En una base NUEVA (producción, 2026-09-01) el seed siembra el catálogo
    DESPUÉS de migrar: los UPDATE no encontraron filas y esos datos nunca
    llegaron al servidor.
  · En desarrollo, el seed borraba el catálogo entero ("limpieza previa",
    ya retirada) y lo resembraba en la línea base: todo lo que las
    migraciones habían puesto encima se fue (2026-09-16).

Las migraciones están escritas por marca+modelo (nunca por id), así que
volver a correr su `upgrade()` sobre las filas de hoy las deja como deben
estar. Lo único que hay que apartar es el cambio de esquema que una de
ellas trae (`add_column`, que ya existe) y los INSERT de enlaces sin
guarda, que se deduplican al final.

Idempotente: la segunda corrida no cambia nada.
"""
import argparse
import importlib.util
import sys
from pathlib import Path

sys.path.insert(0, "/app")
from alembic.migration import MigrationContext  # noqa: E402
from alembic.operations import Operations  # noqa: E402
import sqlalchemy as sa  # noqa: E402
from app import create_app, db  # noqa: E402

# Las migraciones que ESCRIBEN datos del catálogo, en el orden de la cadena
# de Alembic (se recalcula abajo a partir de `down_revision`, no a mano).
# Se parte de la primera carga de bombas: las anteriores son el esquema y la
# línea base, que el seed ya siembra.
PRIMERA = "d1f68c05b2ae"
VERSIONS = Path("/app/migrations/versions")


def _cadena_de_datos():
    """Nombres de módulo de las migraciones que tocan datos de `catalogo`,
    desde PRIMERA, en el orden en que Alembic las aplicó."""
    import re
    vers = {}
    for ruta in VERSIONS.glob("*.py"):
        txt = ruta.read_text(encoding="utf-8")
        m_rev = re.search(r"^revision\s*=\s*['\"]([0-9a-f]+)", txt, re.M)
        m_down = re.search(r"^down_revision\s*=\s*['\"]?([0-9a-f]+|None)", txt, re.M)
        if not m_rev or not m_down:
            continue
        toca = bool(re.search(r"(UPDATE|INSERT INTO|DELETE FROM)\s+catalogo\.", txt))
        vers[m_rev.group(1)] = (m_down.group(1), ruta.stem, toca)
    hijos = {down: rev for rev, (down, _, _) in vers.items()}
    orden, cur, dentro = [], "None", False
    while cur in hijos:
        cur = hijos[cur]
        if cur == PRIMERA:
            dentro = True
        if dentro and vers[cur][2]:
            orden.append(vers[cur][1])
    return orden


def _cargar(nombre):
    ruta = VERSIONS / f"{nombre}.py"
    spec = importlib.util.spec_from_file_location(nombre, ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _columna_existe(conn, schema, tabla, col):
    return bool(conn.execute(sa.text(
        "SELECT 1 FROM information_schema.columns WHERE table_schema=:s AND table_name=:t AND column_name=:c"
    ), {"s": schema, "t": tabla, "c": col}).first())


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="Corre todo en una transacción y la deshace")
    args = ap.parse_args()

    app = create_app()
    with app.app_context():
        conn = db.engine.connect()
        trans = conn.begin()
        ctx = MigrationContext.configure(conn)
        ops = Operations(ctx)

        # `op.add_column` solo si la columna no existe: el esquema ya está.
        add_column_real = ops.add_column

        def add_column_si_falta(tabla, columna, schema=None, **kw):
            if _columna_existe(conn, schema or "public", tabla, columna.name):
                print(f"    (columna {schema}.{tabla}.{columna.name} ya existe: se salta)")
                return None
            return add_column_real(tabla, columna, schema=schema, **kw)

        insp = sa.inspect(conn)
        _saltados = []
        _notas = set()

        # ── Migraciones que apuntan POR ID ──────────────────────────────
        #
        # Unas pocas (`d05a6b3e91c4`, `a15c8e3f7902`) dicen `WHERE id = 97`
        # sobre controladores y bombas. Esos ids eran los de la siembra de
        # entonces; en una base resembrada (o en producción, sembrada otro
        # día) las mismas filas tienen otros ids, corridos todos por igual.
        # El corrimiento se mide con un ANCLA: una fila que la siembra crea
        # siempre y cuyo id original consta en la propia migración
        # (controlador 97 = "el VFD trifásico", bomba 206 = GRUNDFOS 6 SQF-3
        # según catalogo.version_producto). Se reescriben los ids de esas
        # sentencias con el corrimiento medido.
        import re as _re
        ANCLAS = {
            "controlador": (97, "SELECT id FROM catalogo.controlador WHERE modelo = 'VFD solar 230V trifásico' OR modelo LIKE 'VFD500-20T00220%' ORDER BY id LIMIT 1"),
            "bomba": (206, "SELECT id FROM catalogo.bomba WHERE marca = 'GRUNDFOS' AND modelo = '6 SQF-3' ORDER BY id LIMIT 1"),
        }
        desplazamiento = {}
        for tabla, (id_original, consulta) in ANCLAS.items():
            fila = conn.execute(sa.text(consulta)).first()
            desplazamiento[tabla] = (fila[0] - id_original) if fila else 0
        print(f"  corrimiento de ids: {desplazamiento}")

        def _remapear_ids(sql_texto):
            """`WHERE id = 97` → id de hoy, solo en sentencias de esas tablas."""
            for tabla, d in desplazamiento.items():
                if d == 0 or f"catalogo.{tabla}" not in sql_texto:
                    continue
                if tabla == "bomba" and "catalogo.controlador" in sql_texto:
                    continue
                sql_texto = _re.sub(r"\bid\s*=\s*(\d+)", lambda m: f"id = {int(m.group(1)) + d}", sql_texto)
                sql_texto = _re.sub(r"\bid\s+IN\s*\(([\d,\s]+)\)",
                                    lambda m: "id IN (" + ", ".join(str(int(x) + d) for x in m.group(1).split(",")) + ")",
                                    sql_texto)
            # `SET controlador_id = '93'` en bombas: es un id de CONTROLADOR.
            dc = desplazamiento.get("controlador", 0)
            if dc and "controlador_id = '" in sql_texto:
                sql_texto = _re.sub(r"controlador_id = '(\d+)'", lambda m: f"controlador_id = '{int(m.group(1)) + dc}'", sql_texto)
            return sql_texto

        def _sin_repetir_nota(sql_texto):
            """Un UPDATE que ANEXA una nota a `specs_fuente` (`|| :nota`) solo
            debe hacerlo si la nota no está ya: así reaplicar es idempotente
            y no se duplican notas ni se pasa de los 500 caracteres."""
            m = _re.search(r"specs_fuente\s*=\s*(?:LEFT\()?COALESCE\(specs_fuente[^|]*\|\|\s*(?:'[^']*'\s*\|\|\s*)?:(\w+)", sql_texto)
            if not m or "WHERE" not in sql_texto.upper():
                return sql_texto
            param = m.group(1)
            return sql_texto.rstrip().rstrip(";") + f" AND (specs_fuente IS NULL OR position(:{param} in specs_fuente) = 0)"

        def _tabla_existe(tabla, schema):
            return insp.has_table(tabla, schema=schema)

        def _indice_existe(nombre, tabla, schema):
            return any(i["name"] == nombre for i in insp.get_indexes(tabla, schema=schema))

        def _restriccion_existe(nombre, tabla, schema):
            # Por el catálogo de Postgres: cubre unique, FK, PK y CHECK a la vez.
            return bool(conn.execute(sa.text(
                "SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid "
                "JOIN pg_namespace n ON n.oid = t.relnamespace "
                "WHERE c.conname = :c AND t.relname = :t AND n.nspname = :s"
            ), {"c": nombre, "t": tabla, "s": schema or "public"}).first())

        class _Op:
            """Lo que la migración ve como `op`: la instancia real, salvo las
            operaciones de ESQUEMA, que aquí comprueban antes si ya están
            hechas (esta base ya migró; solo se quieren los datos)."""
            def __getattr__(self, nombre):
                return getattr(ops, nombre)

            @staticmethod
            def execute(sql, *a, **kw):
                # Cada sentencia en su SAVEPOINT: un INSERT cuyo registro ya
                # existe (la migración lo creó en su día, el seed no lo
                # borra —tuberías, enlaces—) no puede tirar la corrida
                # entera. "Ya está" es exactamente lo que se busca.
                texto = str(getattr(sql, "text", sql))
                # Las notas que se anexan a `specs_fuente`, para poder quitar
                # repeticiones al final (ver más abajo).
                if "specs_fuente" in texto and "||" in texto and hasattr(sql, "_bindparams"):
                    for bp in getattr(sql, "_bindparams", {}).values():
                        if isinstance(bp.value, str) and len(bp.value) > 20:
                            _notas.add(bp.value)
                nuevo_texto = _sin_repetir_nota(_remapear_ids(texto))
                if nuevo_texto != texto:
                    if hasattr(sql, "text"):
                        # Conservar los parámetros ligados de la TextClause.
                        binds = getattr(sql, "_bindparams", {})
                        sql = sa.text(nuevo_texto)
                        if binds:
                            sql = sql.bindparams(*binds.values())
                    else:
                        sql = nuevo_texto
                sp = conn.begin_nested()
                try:
                    r = ops.execute(sql, *a, **kw)
                    sp.commit()
                    return r
                except sa.exc.IntegrityError as e:
                    sp.rollback()
                    if "duplicate key" in str(e.orig).lower() or "unique" in str(e.orig).lower():
                        _saltados.append(str(getattr(sql, "text", sql))[:70].replace("\n", " "))
                        return None
                    raise

            @staticmethod
            def add_column(tabla, columna, schema=None, **kw):
                return add_column_si_falta(tabla, columna, schema=schema, **kw)

            @staticmethod
            def drop_column(*a, **kw):
                return None   # esquema final: no se deshace nada

            @staticmethod
            def create_table(nombre, *cols, schema=None, **kw):
                if _tabla_existe(nombre, schema):
                    return None
                return ops.create_table(nombre, *cols, schema=schema, **kw)

            @staticmethod
            def drop_table(*a, **kw):
                return None

            @staticmethod
            def create_index(nombre, tabla, cols, schema=None, **kw):
                if _tabla_existe(tabla, schema) and _indice_existe(nombre, tabla, schema):
                    return None
                return ops.create_index(nombre, tabla, cols, schema=schema, **kw)

            @staticmethod
            def drop_index(*a, **kw):
                return None

            @staticmethod
            def drop_constraint(nombre, tabla, schema=None, **kw):
                # Nunca: el esquema de hoy es el final de la cadena. Una
                # migración intermedia que quitaba una CHECK para volverla a
                # crear con su lista de entonces dejaría fuera lo que
                # migraciones posteriores añadieron (p. ej. 'estructura' en
                # `material`) y la CHECK vieja rompería sobre las filas de hoy.
                return None

            @staticmethod
            def create_unique_constraint(nombre, tabla, cols, schema=None, **kw):
                if _restriccion_existe(nombre, tabla, schema):
                    return None
                return ops.create_unique_constraint(nombre, tabla, cols, schema=schema, **kw)

            @staticmethod
            def create_check_constraint(nombre, tabla, cond, schema=None, **kw):
                if _restriccion_existe(nombre, tabla, schema):
                    return None
                return ops.create_check_constraint(nombre, tabla, cond, schema=schema, **kw)

            @staticmethod
            def create_foreign_key(nombre, *a, source_schema=None, **kw):
                if nombre and _restriccion_existe(nombre, a[0], source_schema):
                    return None
                return ops.create_foreign_key(nombre, *a, source_schema=source_schema, **kw)

            @staticmethod
            def alter_column(*a, **kw):
                return None   # el esquema ya está; solo se quieren datos

        # `specs_fuente` es varchar(500) y varias migraciones le ANEXAN una
        # nota. En la cadena original cada nota cayó sobre el texto de su
        # momento; reaplicadas todas seguidas sobre una fila que además ya
        # trae fuente, la suma puede pasar de 500 y Postgres aborta la
        # migración entera. Se ensancha a TEXT solo durante la corrida y al
        # final se vuelve a 500 recortando lo que sobre — DDL transaccional,
        # así que el `--dry-run` lo deshace todo.
        for tabla in ("bomba", "panel_solar", "controlador", "tuberia"):
            conn.execute(sa.text(f"ALTER TABLE catalogo.{tabla} ALTER COLUMN specs_fuente TYPE TEXT"))
            # `specs_fuente` se RECONSTRUYE desde cero: es un texto que las
            # migraciones componen anexando nota tras nota en su orden, y
            # partir de lo que haya (una nota ya puesta, un trozo truncado de
            # una corrida anterior) lo duplica o lo corta. Lo que no viene de
            # migraciones lo vuelven a poner después, en este mismo script,
            # las fotos del archivo de versiones y —fuera de él—
            # `catalogo_investigacion.py`.
            conn.execute(sa.text(f"UPDATE catalogo.{tabla} SET specs_fuente = NULL"))

        with Operations.context(ctx):
            for nombre in _cadena_de_datos():
                mod = _cargar(nombre)
                # `from alembic import op` deja el proxy global en el módulo;
                # se le pone el nuestro, que escribe en ESTA conexión.
                mod.op = _Op()
                print(f"  → {nombre}")
                mod.upgrade()

        # ── Lo que `e16b0c94d7a5` marcaba por id de ENLACE, por URL ─────
        #
        # Los ids de enlace no tienen ancla posible (se crean y borran por
        # el camino). Su docstring dice exactamente qué eran: las fichas
        # reales por dominio, los tres enlaces falsos a novusred, el
        # teléfono del catálogo de Comegasa. Se aplica por URL, que es lo
        # que de verdad identifica a un enlace.
        DOMINIOS_FICHA = ("ferrepat", "hidroymas", "cyberpuerta", "homedepot", "procam", "aguaequipos",
                          "tmsmx", "thesolarstore", "greenergy", "solarpoweramerica", "walmart",
                          "solartechmo", "bombasumergible")
        for dom in DOMINIOS_FICHA:
            conn.execute(sa.text("UPDATE catalogo.enlace_producto SET es_ficha = true WHERE url ILIKE :u AND (es_ficha IS DISTINCT FROM true)"),
                         {"u": f"%{dom}%"})
        conn.execute(sa.text("UPDATE catalogo.enlace_producto SET deleted_at = NOW(), activo = false WHERE url ILIKE '%novusred%' AND deleted_at IS NULL"))
        conn.execute(sa.text("UPDATE catalogo.enlace_producto SET telefono = COALESCE(telefono, '(81) 8386 1000') WHERE url ILIKE '%comegasa%'"))

        # ── Lo editado a mano después, desde el archivo de versiones ────
        #
        # `catalogo.version_producto` guarda la foto de cada producto antes de
        # cada cambio a mano (edición, candidato aprobado). La ÚLTIMA foto de
        # cada uno es su estado más reciente conocido: se vuelve a poner sobre
        # la fila de hoy (por marca+modelo, o por id corrido), solo si es
        # posterior a esta migración de datos.
        restaurados = 0
        for tipo, tabla in (("bomba", "bomba"), ("controlador", "controlador"), ("panel_solar", "panel_solar")):
            filas = conn.execute(sa.text(
                "SELECT DISTINCT ON (producto_id) producto_id, datos, creado_en FROM catalogo.version_producto "
                "WHERE tipo_producto = :t AND motivo IN ('edicion', 'candidato_aprobado') "
                "ORDER BY producto_id, creado_en DESC"), {"t": tipo}).fetchall()
            cols = {c["name"] for c in insp.get_columns(tabla, schema="catalogo")}
            for producto_id, datos, _ in filas:
                d = datos if isinstance(datos, dict) else __import__("json").loads(datos)
                objetivo = conn.execute(sa.text(f"SELECT id FROM catalogo.{tabla} WHERE id = :i"),
                                        {"i": producto_id + desplazamiento.get(tabla, 0)}).first()
                if objetivo is None:
                    continue
                campos = {k: v for k, v in d.items() if k in cols and k not in ("id", "created_at", "updated_at", "deleted_at") and v is not None}
                # La foto guarda el id del controlador de ENTONCES: se corre
                # igual que los demás ids, y si no existe no se toca.
                if "controlador_id" in campos:
                    nuevo_ctrl = int(campos["controlador_id"]) + desplazamiento.get("controlador", 0)
                    existe = conn.execute(sa.text("SELECT 1 FROM catalogo.controlador WHERE id = :i"), {"i": nuevo_ctrl}).first()
                    if existe:
                        campos["controlador_id"] = nuevo_ctrl
                    else:
                        campos.pop("controlador_id")
                if not campos:
                    continue
                sets = ", ".join(f"{k} = :{k}" for k in campos)
                conn.execute(sa.text(f"UPDATE catalogo.{tabla} SET {sets} WHERE id = :_id"), {**campos, "_id": objetivo[0]})
                restaurados += 1
        print(f"  productos repuestos desde el archivo de versiones (ediciones a mano): {restaurados}")

        # Deduplicar enlaces que un INSERT sin guarda pudo repetir: se queda
        # el más antiguo de cada (producto, url).
        borrados = conn.execute(sa.text("""
            DELETE FROM catalogo.enlace_producto e
             USING catalogo.enlace_producto d
             WHERE e.tipo_producto = d.tipo_producto AND e.producto_id = d.producto_id
               AND e.url = d.url AND e.id > d.id
        """)).rowcount
        # Y los enlaces que apuntan a productos que ya no existen (los ids
        # viejos de un catálogo borrado): no pueden resolverse nunca.
        huerfanos = 0
        for tp in ("bomba", "panel_solar", "controlador", "tuberia"):
            huerfanos += conn.execute(sa.text(f"""
                DELETE FROM catalogo.enlace_producto e
                 WHERE e.tipo_producto = :tp
                   AND NOT EXISTS (SELECT 1 FROM catalogo.{tp} p WHERE p.id = e.producto_id)
            """), {"tp": tp}).rowcount
        print(f"  sentencias saltadas por registro ya existente: {len(_saltados)}")
        print(f"  enlaces duplicados quitados: {borrados}; enlaces huérfanos quitados: {huerfanos}")

        # ── Notas repetidas en `specs_fuente` ─────────────────────────
        #
        # Una corrida anterior sin la guarda de arriba (o dos corridas de la
        # misma migración) dejaba la misma nota dos veces y luego truncada a
        # 500. Se quita toda repetición de cada nota conocida —también un
        # trozo final truncado de ella— y solo entonces se recorta.
        def _sin_duplicados(texto):
            if not texto:
                return texto
            for nota in sorted(_notas, key=len, reverse=True):
                while texto.count(nota) > 1:
                    i = texto.rfind(nota)
                    texto = texto[:i] + texto[i + len(nota):]
                # Un final que es el principio de una nota que ya está entera.
                if nota in texto:
                    for corte in range(20, len(nota)):
                        pref = nota[:corte]
                        if texto.endswith(pref) and texto.count(pref) > 1:
                            texto = texto[: len(texto) - len(pref)]
                            break
            return texto.strip()
        limpiadas = 0
        for tabla in ("bomba", "panel_solar", "controlador", "tuberia"):
            for fila in conn.execute(sa.text(f"SELECT id, specs_fuente FROM catalogo.{tabla} WHERE specs_fuente IS NOT NULL")).fetchall():
                limpio = _sin_duplicados(fila.specs_fuente)
                if limpio != fila.specs_fuente:
                    conn.execute(sa.text(f"UPDATE catalogo.{tabla} SET specs_fuente = :s WHERE id = :i"), {"s": limpio, "i": fila.id})
                    limpiadas += 1
        print(f"  fuentes con notas repetidas limpiadas: {limpiadas}")

        largas = 0
        for tabla in ("bomba", "panel_solar", "controlador", "tuberia"):
            for fila in conn.execute(sa.text(
                    f"SELECT marca, modelo, length(specs_fuente) AS n, specs_fuente FROM catalogo.{tabla} WHERE length(specs_fuente) > 500")).fetchall():
                print(f"    larga ({fila.n}): {tabla} {fila.marca} {fila.modelo}: …{fila.specs_fuente[440:560]!r}")
            largas += conn.execute(sa.text(
                f"SELECT count(*) FROM catalogo.{tabla} WHERE length(specs_fuente) > 500")).scalar()
            conn.execute(sa.text(f"UPDATE catalogo.{tabla} SET specs_fuente = LEFT(specs_fuente, 500) WHERE length(specs_fuente) > 500"))
            conn.execute(sa.text(f"ALTER TABLE catalogo.{tabla} ALTER COLUMN specs_fuente TYPE VARCHAR(500)"))
        print(f"  fuentes recortadas a 500 caracteres: {largas}")

        resumen = conn.execute(sa.text("""
            SELECT (SELECT count(*) FROM catalogo.panel_solar WHERE largo_mm IS NOT NULL) AS paneles_con_medidas,
                   (SELECT count(*) FROM catalogo.panel_solar WHERE specs_fuente IS NOT NULL) AS paneles_con_fuente,
                   (SELECT count(*) FROM catalogo.bomba WHERE specs_fuente IS NOT NULL) AS bombas_con_fuente,
                   (SELECT count(*) FROM catalogo.enlace_producto) AS enlaces
        """)).first()
        print(f"  resultado: {dict(resumen._mapping)}")
        if args.dry_run:
            trans.rollback()
            print("DRY RUN: deshecho.")
        else:
            trans.commit()
            print("Aplicado.")
        conn.close()


if __name__ == "__main__":
    main()
