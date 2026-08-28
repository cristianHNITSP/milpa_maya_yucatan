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
# El valor exacto es 3.6e6/(ρ·g) = 367.3469 con g = 9.8. Se usa 367
# REDONDEADO, y hay que saberlo: son 0.094 % de menos. Se conserva
# porque es el número que usa el informe de Valladolid, y cambiarlo
# metería una diferencia artificial en la única comparación externa que
# tiene el sistema. Si algún día se deja de comparar contra él, esto
# debería pasar a `JOULES_POR_KWH / (DENSIDAD_AGUA * GRAVEDAD)`.
FACTOR_CONVERSION_KWH: float = 367.0
