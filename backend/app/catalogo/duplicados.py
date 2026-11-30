"""Aviso de «posible duplicado» para la revisión de candidatos.

Solo avisa: no aprueba, no descarta ni liga nada. El técnico decide.
"""
from app.scraping.similitud import Indice

# Anexo IV de IA: con coseno TF-IDF >= 0.95 sobre «marca modelo» acertó 16 de 16
# en la parte de prueba (precisión 1.0).
UMBRAL_DUPLICADO = 0.95


def _nombre(x):
    return f"{x.marca or ''} {x.modelo or ''}".strip()


def posibles_duplicados(candidatos, productos_por_tipo, umbral=UMBRAL_DUPLICADO):
    """{candidato_id: {id, marca, modelo, coseno}} del producto activo más parecido
    (mismo tipo) cuyo coseno llegue al umbral. `productos_por_tipo`: {tipo: [productos]}."""
    indices, salida = {}, {}
    for c in candidatos:
        prods = productos_por_tipo.get(c.tipo_producto)
        texto = _nombre(c)
        if not prods or not texto:
            continue
        if c.tipo_producto not in indices:
            indices[c.tipo_producto] = Indice([_nombre(p) for p in prods])
        i, cos, _ = indices[c.tipo_producto].mas_parecidos(texto, 1)[0]
        if cos >= umbral:
            p = prods[i]
            salida[c.id] = {"id": p.id, "marca": p.marca, "modelo": p.modelo, "coseno": round(cos, 3)}
    return salida
