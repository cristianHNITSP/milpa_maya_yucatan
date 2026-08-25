from flask import Blueprint, jsonify

from app.parcelas.models import Cultivo, MetodoRiego
from app.common.error_handlers import safe_500

parcelas_bp = Blueprint("parcelas", __name__)


# ---------------------------------------------------------------------------
# Catálogos — sin auth: hasta un invitado trazando una parcela los necesita
# (el pintor de mecates y el selector de método de riego se pintan antes de
# que exista sesión, ver frontend/src/components/PintorMecates.jsx).
# ---------------------------------------------------------------------------

@parcelas_bp.get("/cultivos")
def listar_cultivos():
    """
    Catálogo de cultivos (Kc + color de chip).
    ---
    get:
      summary: Lista cultivos activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        cultivos = Cultivo.query.filter_by(activo=True).order_by(Cultivo.nombre).all()
        return jsonify({"cultivos": [c.to_dict() for c in cultivos]}), 200
    except Exception:
        return safe_500("listar_cultivos")


@parcelas_bp.get("/metodos-riego")
def listar_metodos_riego():
    """
    Catálogo de métodos de riego (técnica + aprovechamiento).
    ---
    get:
      summary: Lista métodos de riego activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        metodos = MetodoRiego.query.filter_by(activo=True).order_by(MetodoRiego.nombre).all()
        return jsonify({"metodos_riego": [m.to_dict() for m in metodos]}), 200
    except Exception:
        return safe_500("listar_metodos_riego")
