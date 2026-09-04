"""Física y conversiones. Lo único que de verdad no se discute.

Nada de esto va a la base porque nadie tiene derecho a editarlo desde un
panel: cambiar la gravedad no es configurar el sistema, es romperlo.
"""

# m/s². Se usa 9.8 y no 9.80665 porque es el valor con el que el informe
# de Valladolid hizo sus cuentas, y la comparación contra él tiene que
# ser justa. La diferencia es de 0.007 %.
GRAVEDAD: float = 9.8

# m²/s, agua a 25 °C. Entra en el número de Reynolds.
VISCOSIDAD_CINEMATICA: float = 1e-6

# kg/m³
DENSIDAD_AGUA: float = 1000.0

PULGADA_EN_M: float = 0.0254
JOULES_POR_KWH: float = 3.6e6

# m⁴/kWh — el factor que convierte volumen x carga en energía:
#
#     E(kWh) = V(m³) · H(m) / FACTOR
#
# DERIVADO, no escrito: 3.6e6/(ρ·g) = 367.3469 con g = 9.8.
#
# Antes estaba el 367 redondeado, a propósito, para igualar el número que
# usa el informe de Valladolid y que la comparación contra él fuera
# "justa". Se cambió al llegar el momento de comparar de verdad, porque
# el razonamiento estaba al revés: ajustar nuestra constante para que
# coincida con la de la referencia es justo lo que impide afirmar que
# nuestro resultado es independiente. Si los dos números salen parecidos
# después de haber copiado el redondeo, el parecido no prueba nada.
#
# Ahora el factor sale de la física y la diferencia contra el informe
# —0.094 %, porque él redondea 367.35 a 367— es una discrepancia MEDIDA y
# explicable, que es lo que se puede defender. Derivarlo además lo ata a
# `GRAVEDAD`: si algún día se cambia la gravedad, esto se mueve solo en
# vez de quedarse mintiendo.
FACTOR_CONVERSION_KWH: float = JOULES_POR_KWH / (DENSIDAD_AGUA * GRAVEDAD)
