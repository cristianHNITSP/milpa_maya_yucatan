"""Umbrales de operación del propio sistema.

No son supuestos del cálculo ni parámetros de ingeniería: son decisiones
sobre cómo se comporta el software. Por eso no van a
`calculos.parametro`, que es la tabla que un agrónomo puede discutir.
"""

# Cuántas revisiones seguidas hay que encontrar un producto agotado
# antes de marcarlo. Con una sola bastaba y el bot marcó siete bombas de
# golpe —tres de ellas confirmadas disponibles el día anterior— porque
# una tienda tuvo un mal día. Tres visitas es lo que el criterio de
# surtido pide: "si escasea CONSTANTEMENTE".
VISITAS_PARA_MARCAR_AGOTADO: int = 3

# Cada cuántos minutos el worker rehace el resumen del panel. Diez es la
# escala a la que cambia lo que el panel enseña; nadie mira un panel
# esperando ver aparecer una fila.
MINUTOS_REFRESCO_PANEL: int = 10

# Gracia antes de recalcular en vivo. MAYOR que el periodo del worker a
# propósito: si fuera igual, el resumen se consideraría vencido justo
# antes de cada pasada y la petición que cayera en ese hueco pagaría el
# cálculo entero sin necesidad.
MINUTOS_PANEL_VENCIDO: int = MINUTOS_REFRESCO_PANEL * 3

# Tope de módulos que el selector considera para un arreglo. No es un
# límite físico: es lo que separa una propuesta razonable de uno de esos
# resultados con 60 paneles que nadie va a montar en una milpa.
NUM_PANELES_MAX: int = 16

# Cuántas parcelas dimensionadas puede tener un agricultor a la vez.
#
# No es una limitación técnica: es el alcance del piloto. Cada
# dimensionamiento guardado arrastra su documento, su trazado y su
# histórico mensual, y el piloto se acordó para un puñado de parcelas por
# usuario, no para un catálogo.
#
# Se cuenta sobre PROYECTOS, no sobre parcelas: trazar el terreno es libre
# —dibujar no cuesta nada y es lo que engancha— y lo que se acota es
# dimensionar, que es lo que consume cálculo, documento y revisión.
#
# Vive aquí y no en el código que lo aplica para que subirlo sea cambiar un
# número en un sitio; el frontend lee su propio gemelo en
# `src/data/limites.js`, y los dos apuntan a este comentario.
MAX_PROYECTOS_POR_USUARIO: int = 12

# Cuánto puede tardar un documento antes de darlo por perdido.
#
# Un PDF de propuesta tarda segundos, no minutos: si lleva diez, no está
# tardando, está caído. El número existe porque el `try/except` de la tarea
# NO cubre todos los fallos — un error al DESPACHARLA (firma cambiada, worker
# desfasado) ocurre antes de entrar a la función, así que la red de seguridad
# de dentro nunca corre.
#
# Pasó: cinco reportes se quedaron en 'generando' durante días con un
# TypeError en el worker, y nadie se enteró porque nada los vigilaba. La
# pantalla decía "generando el documento…" indefinidamente.
MINUTOS_REPORTE_COLGADO: int = 10

# ── Pozo lejos del cultivo ──────────────────────────────────────────────
#
# Metros de tubería antes de llegar al PRIMER mecate sembrado a partir de los
# cuales se avisa. Esa tubería no riega nada: se compra, se entierra y le
# quita presión a la bomba. Mismo radio que el aviso del paso "Marca tu pozo"
# (`RADIO_AVISO_LEJOS_M` en CuadriculaPozo.jsx), para que la pantalla y la
# propuesta digan lo mismo.
DISTANCIA_POZO_LEJOS_M: float = 60.0
