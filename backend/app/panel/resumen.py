"""
Resumen precalculado del panel — SIMDES.

El panel agregaba las tablas enteras en cada visita: contar, sumar,
promediar y agrupar sobre parcelas y proyectos, unas veinte consultas por
carga y por persona.

Medido en esta misma base, con 500 000 proyectos sintéticos:

    respuesta de /api/panel/estadisticas    1,6 s
    de eso, Postgres agregando              ~1,5 s
    rejilla de la nube de dispersión         677 ms
    tendencia por mes                        254 ms
    cada COUNT / SUM / AVG                    30-75 ms

Sube en línea recta con los datos: cinco millones de proyectos son unos
quince segundos. Y el trabajo se repite idéntico — dos personas abriendo
el panel con un minuto de diferencia hacen el mismo cálculo dos veces.

Así que se calcula UNA vez, fuera de la petición, y la pantalla lee.

── Quién lo rehace ─────────────────────────────────────────────────────

  · el worker, cada `MINUTOS_REFRESCO` minutos (tarea `refrescar_panel`);
  · quien pida el panel y encuentre el resumen vencido o inexistente —
    ahí sí se calcula en vivo, porque es preferible esperar 1,6 s a ver
    un panel vacío.

No se invalida en cada escritura a propósito. Un panel es una foto de
cómo va el sistema, no un saldo bancario: que una parcela dada de alta
hace dos minutos aparezca en la siguiente pasada es correcto, y borrar el
resumen en cada `INSERT` devolvería justo el problema que esto resuelve —
recalcular la tabla entera cada vez que alguien guarda algo.

`calculado_en` viaja en la respuesta para que la pantalla pueda decir de
cuándo son las cifras en vez de fingir que son de ahora mismo.
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from app import db
from app import data as _d

# Cada cuánto lo rehace el worker. Diez minutos porque es la escala a la
# que cambia lo que el panel enseña: cuántas parcelas hay, cuánta potencia
# se ha propuesto. Nadie mira un panel esperando ver aparecer una fila.
MINUTOS_REFRESCO = _d.MINUTOS_REFRESCO_PANEL

# Ventana de gracia antes de recalcular en vivo. Es MAYOR que el periodo
# del worker a propósito: si fuera igual, el resumen se consideraría
# vencido justo antes de cada pasada y la petición que cayera en ese hueco
# pagaría el cálculo entero sin necesidad.
MINUTOS_VENCIDO = _d.MINUTOS_PANEL_VENCIDO


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


def leer(meses: int) -> tuple[dict, datetime] | None:
    """(datos, calculado_en) del resumen guardado, o None si no hay."""
    fila = db.session.execute(
        text("SELECT datos, calculado_en FROM panel.resumen WHERE meses = :m"),
        {"m": meses},
    ).first()
    if fila is None:
        return None
    return fila[0], fila[1]


def guardar(meses: int, datos: dict, duracion_ms: int | None = None) -> datetime:
    calculado_en = _ahora()
    db.session.execute(
        text("""
            INSERT INTO panel.resumen (meses, datos, calculado_en, duracion_ms)
            VALUES (:m, CAST(:d AS jsonb), :c, :ms)
            ON CONFLICT (meses) DO UPDATE
               SET datos = EXCLUDED.datos,
                   calculado_en = EXCLUDED.calculado_en,
                   duracion_ms = EXCLUDED.duracion_ms
        """),
        {"m": meses, "d": _json(datos), "c": calculado_en, "ms": duracion_ms},
    )
    db.session.commit()
    return calculado_en


def _json(datos: dict) -> str:
    import json
    return json.dumps(datos, default=str)


def refrescar(meses: int) -> tuple[dict, datetime]:
    """Recalcula y guarda. Devuelve lo mismo que `leer`."""
    # Importación aquí y no arriba: routes.py importa este módulo, y al
    # revés a nivel de módulo sería un ciclo.
    from app.panel.routes import calcular_agregados

    arranque = time.monotonic()
    datos = calcular_agregados(meses)
    duracion_ms = int((time.monotonic() - arranque) * 1000)
    calculado_en = guardar(meses, datos, duracion_ms)
    return datos, calculado_en


def obtener(meses: int) -> dict:
    """Lo que la ruta devuelve: los agregados, con su fecha de cálculo.

    Del resumen guardado si sigue fresco; si no, se calcula ahora. Un panel
    vacío o una fecha falsa serían peores que la espera.
    """
    guardado = leer(meses)
    if guardado is not None:
        datos, calculado_en = guardado
        if calculado_en > _ahora() - timedelta(minutes=MINUTOS_VENCIDO):
            return _con_sello(datos, calculado_en, en_vivo=False)

    datos, calculado_en = refrescar(meses)
    return _con_sello(datos, calculado_en, en_vivo=True)


def _con_sello(datos: dict, calculado_en: datetime, en_vivo: bool) -> dict:
    # `generado_en` lo pone quien CALCULA; aquí se reescribe con la fecha
    # real del resumen para que la pantalla no crea que las cifras son de
    # este segundo. `en_vivo` dice si hubo que calcularlas en la petición:
    # es la señal de que el worker no está pasando.
    return {**datos,
            "generado_en": calculado_en.isoformat(),
            "en_vivo": en_vivo}
