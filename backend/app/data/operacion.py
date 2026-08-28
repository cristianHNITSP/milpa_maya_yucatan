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
