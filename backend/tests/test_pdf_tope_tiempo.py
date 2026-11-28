"""Un PDF hostil no puede colgar al worker: el análisis de UN PDF tiene tope."""
import time

from app.catalogo import fichas
from app.scraping import pdf as pdf_mod
from test_fichas_pdf import _pdf


def test_parser_lento_se_corta_en_el_tope(monkeypatch):
    monkeypatch.setattr(pdf_mod, "TOPE_SEGUNDOS", 1)

    class Lento:  # simula el PDF que hace girar al parser
        def __init__(self, *a, **k):
            while True:
                pass
    monkeypatch.setattr("pypdf.PdfReader", Lento)
    t = time.monotonic()
    assert pdf_mod.texto_legible_de_pdf(b"%PDF-1.4 hostil") is None
    assert time.monotonic() - t < 5


def test_comprimir_lento_se_corta_en_el_tope(monkeypatch):
    monkeypatch.setattr(pdf_mod, "TOPE_SEGUNDOS", 1)

    class Lento:
        def __init__(self, *a, **k):
            while True:
                pass
    monkeypatch.setattr("pypdf.PdfReader", Lento)
    t = time.monotonic()
    try:
        fichas._comprimir(b"%PDF-1.4 hostil")
        assert False, "debió cortarse"
    except pdf_mod.PdfLento:
        pass
    assert time.monotonic() - t < 5


def test_pdf_normal_sigue_leyendose():
    assert "Bomba solar" in pdf_mod.texto_legible_de_pdf(_pdf())


def test_celery_tiene_tope_por_omision():
    from app.tasks import celery_app
    assert celery_app.conf.task_soft_time_limit == 600
    assert celery_app.conf.task_time_limit == 660
